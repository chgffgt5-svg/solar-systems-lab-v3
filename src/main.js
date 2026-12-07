import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/print.css';

import {
  equatorAzimuth,
  annualOptimalTilt,
  dailyOptimalOrientation,
  computeTiltedIrradiance,
  computeSunEventsAndArc,
  formatHoursToClock,
  clamp
} from './physics/solar.js';
import {
  evaluateTwinAndDiagnostics,
  computeDailyPerformance
} from './physics/collector.js';
import { ThermalSolver2D } from './physics/thermal2d.js';

import { CollectorScene } from './scene/CollectorScene.js';
import { requestDeviceGPS, inferTimezoneFromLon } from './sensors/gps.js';
import { OrientationSensorController } from './sensors/orientation.js';
import { FrontCameraIrradianceSensor } from './sensors/cameraFlash.js';
import { MicWindSensor } from './sensors/micWind.js';
import { WebARFinder } from './sensors/arFinder.js';

import { drawDailyYieldChart, drawAshraeChart } from './charts/charts.js';
import { ScadaOscilloscope } from './charts/scada.js';
import { renderEnergySankey } from './charts/sankey.js';

import { AppStore, getTodayDayOfYear } from './state/store.js';
import { renderDrawerContent } from './ui/drawer.js';
import { buildAppShellHTML, renderSectionSheet } from './ui/panels.js';
import { renderLabReport } from './ui/report.js';
import {
  renderSecretPill,
  renderSecretPopupModal,
  resolveGuideKeyFromElement
} from './ui/secretGuide.js';

// Register Offline PWA Service Worker scoped to Vite BASE_URL
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/solar-collector-3d-twin/';
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  });
}

const appEl = document.getElementById('app');
appEl.innerHTML = buildAppShellHTML();

const store = new AppStore();
const solver = new ThermalSolver2D();
const scada = new ScadaOscilloscope();

const viewportEl = document.getElementById('viewport-stage');
const sectionSheetEl = document.getElementById('section-sheet');
const drawerEl = document.getElementById('nav-drawer');
const drawerBackdropEl = document.getElementById('drawer-backdrop');
const secretPillEl = document.getElementById('secret-pill');
const secretBackdropEl = document.getElementById('secret-backdrop');
const secretSheetEl = document.getElementById('secret-sheet');
const toastEl = document.getElementById('toast-banner');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

// 3D Scene & Touch Thermal Probe
const scene3D = new CollectorScene(viewportEl, (probeInfo) => {
  const clearBtn = document.getElementById('btn-tool-probe-clear');
  clearBtn.style.display = probeInfo.active ? 'inline-flex' : 'none';
  if (probeInfo.active && store.state.secretOpen) {
    store.state.secretActiveKey = 'probe';
    store.state.secretPopupVisible = true;
    syncSecretAssistant();
  }
});

let arFinder = null;

// Restore optimal tilt/azimuth cleanly when stopping phone tilt sensor
function restoreOptimalTilt(notify = true) {
  const s = store.state;
  const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
  s.tiltDeg = opt.tilt;
  if (!s.freeCompass) {
    s.azimuthDeg = equatorAzimuth(s.lat);
  }
  s.liveLab.tiltLocked = false;
  s.liveLab.tiltErrorDeg = 0;
  syncLiveLabBadges();
  if (notify) {
    showToast(`تم إيقاف الميل والعودة للزاوية المثالية (${opt.tilt.toFixed(1)}°)`);
  }
}

// Hardware Sensors
const orientationSensor = new OrientationSensorController({
  onUpdate: (data) => {
    const s = store.state;
    if (!s.liveLabOpen) return;
    s.tiltDeg = data.tiltDeg;
    if (s.freeCompass) s.azimuthDeg = data.azimuthDeg;
    s.liveLab.tiltLocked = data.locked;
    s.liveLab.tiltErrorDeg = data.errorDeg;
    if (data.justLocked) showToast('تم قفل الزاوية المثالية! ✓');
    syncLiveLabBadges();
  },
  onStatus: (st) => {
    store.state.liveLab.tiltActive = st.active;
    store.state.liveLab.tiltStatus = st.message;
    if (!st.active && !st.supported) showToast(st.message);
    syncLiveLabBadges();
  }
});

const camFlashSensor = new FrontCameraIrradianceSensor({
  onUpdate: (res) => {
    const s = store.state;
    s.liveLab.camState = res.state;
    s.liveLab.irradiance = res.irradiance;
    syncLiveLabBadges();
  },
  onStatus: (st) => {
    store.state.liveLab.camActive = st.active;
    store.state.liveLab.camStatus = st.message;
    if (!st.active && st.message !== 'متوقف') showToast(st.message);
    syncLiveLabBadges();
  },
  onCalibrated: (info) => {
    store.state.liveLab.camCalibrated = true;
    store.state.liveLab.camState = 'ambient';
    store.state.liveLab.irradiance = 340;
    syncLiveLabBadges();
    showToast(
      info.fromLiveCamera
        ? `✓ تمت معايرة ضوء القاعة والسقف (${info.meanLuma} لومن | بؤرة ${info.satPct}%)`
        : '✓ تمت معايرة الخط الأساسي لضوء القاعة (وضع تجريبي)'
    );
  }
});

const micWindSensor = new MicWindSensor({
  onUpdate: (res) => {
    const s = store.state;
    s.params.windSpeed = res.windSpeed;
    s.liveLab.micBlowing = res.blowing;
    syncLiveLabBadges();
  },
  onStatus: (st) => {
    store.state.liveLab.micActive = st.active;
    store.state.liveLab.micStatus = st.message;
    if (!st.active && st.message !== 'متوقف') showToast(st.message);
    syncLiveLabBadges();
  }
});

// High-Performance Memoized Solar Events & Daily Yield Caches
// Eliminates redundant 49-step trig/thermal recalculations 60x/sec on mobile!
let cachedEventsKey = '';
let cachedSunEvents = null;
let cachedDailyKey = '';
let cachedDaily = null;

function getSunEventsCached(s) {
  const key = `${s.lat.toFixed(3)}_${s.lon.toFixed(3)}_${s.tzOffset}_${s.dayOfYear}`;
  if (key !== cachedEventsKey || !cachedSunEvents) {
    cachedEventsKey = key;
    cachedSunEvents = computeSunEventsAndArc({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear
    });
  }
  return cachedSunEvents;
}

function getDailyCached(s) {
  const p = s.params;
  const f = s.faults;
  const key = [
    s.lat.toFixed(2),
    s.lon.toFixed(2),
    s.tzOffset,
    s.dayOfYear,
    s.tiltDeg.toFixed(1),
    Math.round(s.azimuthDeg),
    p.area.toFixed(2),
    p.massFlow.toFixed(4),
    p.tInlet.toFixed(1),
    p.tAmbient.toFixed(1),
    p.ulBase.toFixed(2),
    p.windSpeed.toFixed(1),
    f.pumpFail,
    f.uConfig,
    f.dust,
    f.dustLevel.toFixed(2),
    f.blockedTube,
    f.blockedIndex
  ].join('|');

  if (key !== cachedDailyKey || !cachedDaily) {
    cachedDailyKey = key;
    cachedDaily = computeDailyPerformance({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear,
      tiltDeg: s.tiltDeg,
      azimuthDeg: s.azimuthDeg,
      params: s.params,
      faults: s.faults
    });
  }
  return cachedDaily;
}

// Fast instantaneous snapshot (only computes daily/events when requested or cached)
function computeSnapshot(includeDaily = false) {
  const s = store.state;
  const irr = computeTiltedIrradiance({
    lat: s.lat,
    lon: s.lon,
    tzOffset: s.tzOffset,
    dayOfYear: s.dayOfYear,
    civilHour: s.civilHour,
    tiltDeg: s.tiltDeg,
    azimuthDeg: s.azimuthDeg
  });

  const effectiveGT = s.liveLabOpen ? s.liveLab.irradiance : irr.gtTotal;
  const effectiveKTau = s.liveLabOpen ? 0.96 : irr.kTauAlpha;

  const twin = evaluateTwinAndDiagnostics({
    gtTotal: effectiveGT,
    kTauAlpha: effectiveKTau,
    params: s.params,
    faults: s.faults
  });

  const sunEvents = includeDaily ? getSunEventsCached(s) : cachedSunEvents || getSunEventsCached(s);
  const daily = includeDaily ? getDailyCached(s) : cachedDaily;

  return { irr, twin, sunEvents, daily, effectiveGT };
}

// Initial solver warm-start
{
  const init = computeSnapshot(true);
  solver.converge(init.twin.actual, store.state.params, store.state.faults, 180);
}

let lastSplitKey = '';
function syncSplitViewport(reframe = false) {
  const s = store.state;
  const hasInteractiveSheet =
    s.activeView === 'sunpath' || s.activeView === 'faults' || s.activeView === 'params';
  const hasDesktopSheet = s.activeView !== 'monitor';
  const isWideSheet = s.activeView === 'sunpath' || s.activeView === 'report';
  const mobileSplit = hasInteractiveSheet || (s.liveLabOpen && s.activeView === 'monitor');

  appEl.classList.toggle('split-mobile-panel', mobileSplit);
  appEl.classList.toggle('split-desktop-panel', hasDesktopSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-wide', isWideSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-livelab', s.liveLabOpen && s.activeView === 'monitor');
  appEl.classList.toggle('panel-compact', s.panelCompact);

  const key = `${mobileSplit}_${hasDesktopSheet}_${isWideSheet}_${s.liveLabOpen}_${s.panelCompact}`;
  if (reframe || key !== lastSplitKey) {
    lastSplitKey = key;
    window.setTimeout(() => {
      scene3D.resetCameraToFront(store.state.azimuthDeg);
    }, 280);
  }
}

function syncHeaderAndLanding() {
  const s = store.state;
  const hemi = s.lat >= 0 ? 'N' : 'S';
  document.getElementById('gps-label').textContent = `${Math.abs(s.lat).toFixed(1)}°${hemi}`;
  document.getElementById('gps-dot').classList.toggle('live', s.gpsStatus === 'locked');

  const btnLive = document.getElementById('btn-toggle-livelab');
  const tray = document.getElementById('livelab-tray');
  const dockBarRow = document.querySelector('.dock-bar-row');
  btnLive.classList.toggle('active', s.liveLabOpen);
  tray.classList.toggle('open', s.liveLabOpen && s.activeView === 'monitor');
  tray.classList.toggle('compact', s.panelCompact && s.liveLabOpen);
  dockBarRow.classList.toggle('hidden', s.activeView !== 'monitor' || s.liveLabOpen);

  const compactBtn = document.getElementById('btn-livelab-compact');
  if (compactBtn) compactBtn.textContent = s.panelCompact ? 'توسيع ▴' : 'تصغير للـ 3D ▾';

  document.getElementById('btn-tool-flir').classList.toggle('active', s.flirEnabled);
  document.getElementById('flir-curtain-overlay').classList.toggle('active', s.flirEnabled);
  document.getElementById('flir-legend').classList.toggle('active', s.flirEnabled);
  document.getElementById('flir-divider').style.left = `${(s.flirSplit * 100).toFixed(1)}%`;

  document.getElementById('btn-tool-explode').classList.toggle('active', s.activePopover === 'explode' || s.explode > 0.02);
  document.getElementById('popover-explode').classList.toggle('open', s.activePopover === 'explode');
  document.getElementById('slider-explode').value = Math.round(s.explode * 100);
  document.getElementById('val-explode').textContent = `${Math.round(s.explode * 100)}%`;
  document.getElementById('slider-glass-opacity').value = Math.round(s.glassOpacity * 100);
  document.getElementById('val-glass-opacity').textContent = `${Math.round(s.glassOpacity * 100)}%`;

  syncSplitViewport();
}

function syncLiveLabBadges() {
  const s = store.state;
  const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
  orientationSensor.setTargets(opt.tilt, opt.azimuth, s.freeCompass);

  const tiltBadge = document.getElementById('badge-tilt-status');
  if (s.liveLab.tiltLocked) {
    tiltBadge.textContent = 'قفل مثالي ✓';
    tiltBadge.className = 'sensor-badge locked';
  } else if (s.liveLab.tiltActive) {
    tiltBadge.textContent = `انحراف ${s.liveLab.tiltErrorDeg}°`;
    tiltBadge.className = 'sensor-badge on';
  } else {
    tiltBadge.textContent = `مثالي ${Math.round(opt.tilt)}°`;
    tiltBadge.className = 'sensor-badge';
  }

  document.getElementById('btn-sensor-tilt').textContent = s.liveLab.tiltActive ? 'إيقاف الميل' : 'تفعيل الميل';
  document.getElementById('btn-toggle-compass').textContent = s.freeCompass ? 'بوصلة حرة 360°' : 'مثبت للاستواء';
  document.getElementById('btn-toggle-compass').classList.toggle('active', s.freeCompass);
  document.getElementById('slider-livelab-tilt').value = s.tiltDeg;
  document.getElementById('val-livelab-tilt').textContent = `${s.tiltDeg.toFixed(1)}° | ${Math.round(s.azimuthDeg)}°`;

  const camStateMap = {
    dark: 'ظل / مغطى',
    ambient: s.liveLab.camCalibrated
      ? 'ضوء القاعة (مُعايَر ✓)'
      : s.liveLab.camActive
      ? 'أمامية: ضوء القاعة'
      : 'ضوء القاعة',
    flash: 'فلاش ساطع ⚡'
  };
  const camBadge = document.getElementById('badge-cam-state');
  camBadge.textContent = camStateMap[s.liveLab.camState] || 'كاميرا أمامية';
  camBadge.className =
    s.liveLab.camState === 'flash'
      ? 'sensor-badge locked'
      : s.liveLab.camActive || s.liveLab.camCalibrated
      ? 'sensor-badge on'
      : 'sensor-badge';

  const calBtn = document.getElementById('btn-cam-calibrate');
  if (calBtn) {
    calBtn.textContent = s.liveLab.camCalibrated ? 'مُعايَر ✓ (إعادة)' : 'معايرة ضوء القاعة';
    calBtn.classList.toggle('active', s.liveLab.camCalibrated);
  }

  document.getElementById('btn-sensor-cam').textContent = s.liveLab.camActive ? 'إيقاف الأمامية' : 'فتح الأمامية';
  document.getElementById('val-livelab-irr').textContent = `${Math.round(s.liveLab.irradiance)} W/m²`;

  const micBadge = document.getElementById('badge-mic-status');
  micBadge.textContent = s.liveLab.micBlowing ? 'رياح نشطة ~' : s.liveLab.micActive ? 'يستمع...' : 'متوقف';
  micBadge.className = s.liveLab.micBlowing ? 'sensor-badge locked' : s.liveLab.micActive ? 'sensor-badge on' : 'sensor-badge';
  document.getElementById('btn-sensor-mic').textContent = s.liveLab.micActive ? 'إيقاف الميكروفون' : 'تفعيل الميكروفون';
  document.getElementById('slider-livelab-wind').value = s.params.windSpeed;
  document.getElementById('val-livelab-wind').textContent = `${s.params.windSpeed.toFixed(1)} m/s`;
}

function updateActiveViewDynamics(computed) {
  const s = store.state;
  const { irr, twin, sunEvents } = computed;

  const dispTemp = s.liveLabOpen ? solver.liveOutletTemp : twin.actual.tOutlet;
  document.getElementById('kpi-temp').textContent = dispTemp.toFixed(1);
  document.getElementById('kpi-power').textContent = Math.round(twin.actual.qUseful);
  document.getElementById('kpi-eff').textContent = (twin.actual.efficiency * 100).toFixed(0);
  document.getElementById('kpi-irr').textContent = Math.round(computed.effectiveGT);
  document.getElementById('kpi-card-temp').classList.toggle('alert', dispTemp >= 98 || s.faults.pumpFail);

  if (s.flirEnabled) {
    document.getElementById('flir-range-text').textContent = `${Math.round(solver.scaleMin)}° → ${Math.round(solver.scaleMax)}°C`;
  }

  if (s.activeView === 'sunpath' && !s.panelCompact) {
    const daily = getDailyCached(s);
    const clk = document.getElementById('sunpath-clock');
    if (clk) clk.textContent = `${formatHoursToClock(s.civilHour)} (شمسي: ${formatHoursToClock(irr.sun.solarHour)})`;
    const sliderHr = document.getElementById('slider-hour');
    if (sliderHr && document.activeElement !== sliderHr) sliderHr.value = s.civilHour;

    const kwhEl = document.getElementById('sum-daily-kwh');
    if (kwhEl) kwhEl.textContent = `${daily.dailyEnergyKwh.toFixed(2)} kWh/d`;
    const timesEl = document.getElementById('sum-sun-times');
    if (timesEl) timesEl.textContent = `${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}`;
    const peakEl = document.getElementById('sum-peak');
    if (peakEl) peakEl.textContent = `${Math.round(daily.peakPowerW)} W | ${daily.peakTempC.toFixed(1)}°C`;
    const angEl = document.getElementById('sum-angles');
    const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
    if (angEl) angEl.textContent = `${Math.round(irr.sun.altitudeDeg)}° | ${Math.round(irr.sun.azimuthDeg)}° | ${Math.round(opt.tilt)}°`;

    renderEnergySankey(document.getElementById('sunpath-sankey'), twin.actual);
    const cDaily = document.getElementById('chart-daily');
    if (cDaily) drawDailyYieldChart(cDaily, daily, s.civilHour);
    const cAsh = document.getElementById('chart-ashrae');
    if (cAsh) drawAshraeChart(cAsh, twin);
  } else if (s.activeView === 'faults' && !s.panelCompact) {
    const hv = document.getElementById('fault-health-val');
    const hb = document.getElementById('fault-health-bar');
    if (hv) hv.textContent = `${twin.health}%`;
    if (hb) {
      hb.style.width = `${twin.health}%`;
      hb.style.background = twin.health > 75 ? '#22c55e' : twin.health > 40 ? '#f59e0b' : '#ef4444';
    }
    const idEl = document.getElementById('twin-ideal-val');
    if (idEl) idEl.textContent = `${Math.round(twin.ideal.qUseful)} W (${(twin.ideal.efficiency * 100).toFixed(0)}%)`;
    const lsEl = document.getElementById('twin-loss-val');
    if (lsEl) lsEl.textContent = `-${Math.round(twin.deltaQu)} W`;

    const diagEl = document.getElementById('fault-diagnostics-list');
    if (diagEl) {
      diagEl.innerHTML = twin.alerts
        .map(
          (a) => `
        <div style="border-right:3px solid ${
          a.severity === 'critical' ? '#ef4444' : a.severity === 'warn' ? '#f59e0b' : '#22c55e'
        };padding-right:8px;margin-bottom:6px">
          <div style="font-weight:700;font-size:0.82rem">${a.title}</div>
          <div style="font-size:0.75rem;color:var(--ink-secondary)">${a.cause}</div>
          <div style="font-size:0.73rem;color:var(--copper-bright);margin-top:2px">التوصية: ${a.action}</div>
        </div>`
        )
        .join('');
    }
    const cFAsh = document.getElementById('chart-fault-ashrae');
    if (cFAsh) drawAshraeChart(cFAsh, twin);
  } else if (s.activeView === 'params' && !s.panelCompact) {
    const eqBox = document.getElementById('live-equations-box');
    if (eqBox) {
      const p = s.params;
      const act = twin.actual;
      eqBox.innerHTML = [
        `G_T = ${act.gtTotal.toFixed(1)} W/m²   |   K_τα = ${act.kTauAlpha.toFixed(3)}   |   (τα)_eff = ${act.tauAlphaEff.toFixed(3)}`,
        `h_w = 2.8 + 3.0·(${p.windSpeed.toFixed(1)}) = ${act.hw.toFixed(1)} W/(m²·K)  ⇒  U_L = ${act.ul.toFixed(2)} W/(m²·K)`,
        `Q_u = A_c·F_R·[G_T·(τα)_eff·K_τα - U_L·(T_fi - T_a)] = ${p.area.toFixed(1)}·${act.frEff.toFixed(2)}·[${(act.gtTotal * act.tauAlphaEff * act.kTauAlpha).toFixed(1)} - ${act.ul.toFixed(2)}·(${(p.tInlet - p.tAmbient).toFixed(1)})] = ${act.qUseful.toFixed(1)} W`,
        `T_out = T_fi + Q_u/(ṁ·c_p) = ${act.tOutlet.toFixed(2)} °C   |   η = ${(act.efficiency * 100).toFixed(1)}%`
      ].join('<br/>');
    }
  } else if (s.activeView === 'ar' && arFinder) {
    arFinder.setStateSnapshot(s);
  }
}

function rebuildActiveSheet() {
  const computed = computeSnapshot(true);
  renderSectionSheet(sectionSheetEl, store.state, computed);
  bindSheetEvents();
  if (store.state.activeView === 'report') {
    renderLabReport(document.getElementById('report-preview-mount'), {
      state: store.state,
      ...computed
    });
  }
  if (store.state.activeView === 'ar') {
    startARSession();
  } else if (arFinder) {
    arFinder.stop();
    arFinder = null;
  }
  syncHeaderAndLanding();
  updateActiveViewDynamics(computed);
}

function startARSession() {
  const video = document.getElementById('ar-video');
  const canvas = document.getElementById('ar-canvas');
  const statusEl = document.getElementById('ar-status-text');
  if (!video || !canvas) return;
  if (arFinder) arFinder.stop();
  arFinder = new WebARFinder(video, canvas, (msg) => {
    if (statusEl) statusEl.textContent = msg;
  });
  arFinder.setNorthCalibration(store.state.arCalibOffset);
  arFinder.start(store.state);
}

function syncSecretAssistant() {
  const s = store.state;
  secretPillEl.classList.toggle('open', s.secretOpen);

  if (s.secretOpen) {
    renderSecretPill(secretPillEl, s);
    secretPillEl.querySelector('#btn-secret-mode-run')?.addEventListener('click', () => {
      s.secretMode = 'run_and_explain';
      syncSecretAssistant();
    });
    secretPillEl.querySelector('#btn-secret-mode-only')?.addEventListener('click', () => {
      s.secretMode = 'explain_only';
      syncSecretAssistant();
    });
    secretPillEl.querySelector('#btn-secret-off')?.addEventListener('click', () => {
      s.secretOpen = false;
      s.secretPopupVisible = false;
      syncSecretAssistant();
    });
  }

  const showPopup = s.secretOpen && s.secretPopupVisible && Boolean(s.secretActiveKey);
  secretBackdropEl.classList.toggle('open', showPopup);
  secretSheetEl.classList.toggle('open', showPopup);

  if (showPopup) {
    renderSecretPopupModal(secretSheetEl, s);
    const dismiss = () => {
      s.secretPopupVisible = false;
      syncSecretAssistant();
    };
    secretSheetEl.querySelector('#btn-close-secret-popup')?.addEventListener('click', dismiss);
    secretSheetEl.querySelector('#btn-ok-secret-popup')?.addEventListener('click', dismiss);
  }
}

secretBackdropEl.addEventListener('click', () => {
  store.state.secretPopupVisible = false;
  syncSecretAssistant();
});

function syncDrawer() {
  renderDrawerContent(drawerEl, store.state.activeView);
  drawerEl.classList.toggle('open', store.state.drawerOpen);
  drawerBackdropEl.classList.toggle('open', store.state.drawerOpen);

  drawerEl.querySelector('#btn-close-drawer')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    syncDrawer();
  });
  drawerEl.querySelector('#btn-drawer-reset-all')?.addEventListener('click', performResetAll);

  drawerEl.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const route = btn.getAttribute('data-route');
      store.setView(route);
    });
  });
}

function performResetAll() {
  orientationSensor.stop();
  camFlashSensor.stop();
  micWindSensor.stop();
  if (arFinder) {
    arFinder.stop();
    arFinder = null;
  }
  scene3D.clearProbe();
  document.getElementById('thermal-probe-pin').classList.remove('visible');
  scada.samples = [];
  cachedEventsKey = '';
  cachedDailyKey = '';

  store.resetAll();
  const snap = computeSnapshot(true);
  solver.reset(store.state.params.tInlet);
  solver.converge(snap.twin.actual, store.state.params, store.state.faults, 180);

  rebuildActiveSheet();
  syncDrawer();
  syncLiveLabBadges();
  syncSecretAssistant();
  syncSplitViewport(true);
  showToast('تمت إعادة تعيين كل شيء إلى الوضع الأصلي ✓');
}

function bindSheetEvents() {
  const s = store.state;
  sectionSheetEl.querySelector('[data-action="close-sheet"]')?.addEventListener('click', () => {
    store.setView('monitor');
  });
  sectionSheetEl.querySelector('[data-action="toggle-compact"]')?.addEventListener('click', () => {
    s.panelCompact = !s.panelCompact;
    rebuildActiveSheet();
  });

  if (s.activeView === 'sunpath') {
    sectionSheetEl.querySelector('#slider-hour')?.addEventListener('input', (e) => {
      s.civilHour = Number(e.target.value);
      s.playing24h = false;
      const playBtn = document.getElementById('btn-sun-play');
      if (playBtn) playBtn.textContent = '▶ تشغيل اليوم';
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-sun-play')?.addEventListener('click', () => {
      s.playing24h = !s.playing24h;
      document.getElementById('btn-sun-play').textContent = s.playing24h ? '⏸ إيقاف' : '▶ تشغيل اليوم';
    });
    sectionSheetEl.querySelector('#btn-sun-fit')?.addEventListener('click', () => {
      scene3D.fitFullSunArc(s.azimuthDeg);
    });
    sectionSheetEl.querySelectorAll('[data-speed]').forEach((b) =>
      b.addEventListener('click', () => {
        s.playSpeed = Number(b.dataset.speed);
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#btn-sun-now')?.addEventListener('click', () => {
      const now = new Date();
      s.civilHour = now.getHours() + now.getMinutes() / 60;
      s.dayOfYear = getTodayDayOfYear();
      s.playing24h = false;
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelectorAll('[data-doy]').forEach((b) =>
      b.addEventListener('click', () => {
        s.dayOfYear = Number(b.dataset.doy);
        rebuildActiveSheet();
      })
    );
  } else if (s.activeView === 'faults') {
    sectionSheetEl.querySelectorAll('[data-fault]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const key = btn.dataset.fault;
        s.faults[key] = !s.faults[key];
        const snap = computeSnapshot();
        solver.converge(snap.twin.actual, s.params, s.faults, 90);
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-dust-level')?.addEventListener('input', (e) => {
      s.faults.dustLevel = Number(e.target.value) / 100;
      s.faults.dust = true;
      document.getElementById('val-dust-level').textContent = `${e.target.value}%`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelectorAll('[data-block-idx]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.blockIdx);
        s.faults.blockedIndex = idx;
        s.faults.blockedTube = true;
        const snap = computeSnapshot();
        solver.converge(snap.twin.actual, s.params, s.faults, 90);
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#btn-fault-clear')?.addEventListener('click', () => {
      s.faults.pumpFail = false;
      s.faults.uConfig = false;
      s.faults.dust = false;
      s.faults.blockedTube = false;
      const snap = computeSnapshot();
      solver.converge(snap.twin.actual, s.params, s.faults, 90);
      rebuildActiveSheet();
      showToast('تمت استعادة الحالة الصحية القياسية');
    });
  } else if (s.activeView === 'ar') {
    sectionSheetEl.querySelector('#slider-ar-calib')?.addEventListener('input', (e) => {
      s.arCalibOffset = Number(e.target.value);
      document.getElementById('val-ar-calib').textContent = `${s.arCalibOffset}°`;
      arFinder?.setNorthCalibration(s.arCalibOffset);
    });
    sectionSheetEl.querySelector('#btn-ar-apply-opt')?.addEventListener('click', () => {
      const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
      s.tiltDeg = opt.tilt;
      s.azimuthDeg = opt.azimuth;
      scene3D.resetCameraToFront(s.azimuthDeg);
      showToast(`تم توجيه المجمّع نحو ${Math.round(opt.azimuth)}° وميل ${Math.round(opt.tilt)}°`);
    });
  } else if (s.activeView === 'params') {
    sectionSheetEl.querySelector('#btn-params-gps')?.addEventListener('click', triggerGPS);
    sectionSheetEl.querySelectorAll('[data-geo]').forEach((b) =>
      b.addEventListener('click', () => {
        const [lat, lon, tz] = b.dataset.geo.split(',').map(Number);
        applyLocation(lat, lon, tz, false);
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-lat')?.addEventListener('input', (e) => {
      const lat = Number(e.target.value);
      applyLocation(lat, s.lon, s.tzOffset, false);
      document.getElementById('val-lat').textContent = `${lat.toFixed(2)}°`;
      document.getElementById('slider-tilt').value = s.tiltDeg;
      document.getElementById('val-tilt').textContent = `${s.tiltDeg.toFixed(1)}°`;
      document.getElementById('slider-azimuth').value = s.azimuthDeg;
      document.getElementById('val-azimuth').textContent = `${Math.round(s.azimuthDeg)}°`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-lon')?.addEventListener('input', (e) => {
      s.lon = Number(e.target.value);
      s.tzOffset = inferTimezoneFromLon(s.lon);
      document.getElementById('val-lon').textContent = `${s.lon.toFixed(2)}°`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-tilt')?.addEventListener('input', (e) => {
      s.tiltDeg = Number(e.target.value);
      document.getElementById('val-tilt').textContent = `${s.tiltDeg.toFixed(1)}°`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-azimuth')?.addEventListener('input', (e) => {
      s.azimuthDeg = Number(e.target.value);
      document.getElementById('val-azimuth').textContent = `${Math.round(s.azimuthDeg)}°`;
      scene3D.resetCameraToFront(s.azimuthDeg);
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-apply-annual-opt')?.addEventListener('click', () => {
      s.tiltDeg = annualOptimalTilt(s.lat);
      s.azimuthDeg = equatorAzimuth(s.lat);
      scene3D.resetCameraToFront(s.azimuthDeg);
      rebuildActiveSheet();
      showToast('تم تطبيق الزاوية المثالية نحو خط الاستواء');
    });

    const bindParamSlider = (id, key, labelId, fmt) => {
      sectionSheetEl.querySelector(`#${id}`)?.addEventListener('input', (e) => {
        s.params[key] = Number(e.target.value);
        document.getElementById(labelId).textContent = fmt(s.params[key]);
        updateActiveViewDynamics(computeSnapshot());
      });
    };
    bindParamSlider('slider-area', 'area', 'val-area', (v) => `${v.toFixed(1)} m²`);
    bindParamSlider('slider-flow', 'massFlow', 'val-flow', (v) => `${(v * 60).toFixed(2)} L/min`);
    bindParamSlider('slider-tin', 'tInlet', 'val-tin', (v) => `${v.toFixed(0)}°C`);
    bindParamSlider('slider-tamb', 'tAmbient', 'val-tamb', (v) => `${v.toFixed(0)}°C`);
    bindParamSlider('slider-ul', 'ulBase', 'val-ul', (v) => `${v.toFixed(1)} W/m²·K`);
  } else if (s.activeView === 'report') {
    sectionSheetEl.querySelector('#btn-print-report')?.addEventListener('click', () => {
      window.print();
    });
    const syncMeta = (id, key) => {
      sectionSheetEl.querySelector(`#${id}`)?.addEventListener('input', (e) => {
        s.reportMeta[key] = e.target.value;
        renderLabReport(document.getElementById('report-preview-mount'), {
          state: s,
          ...computeSnapshot(true)
        });
      });
    };
    syncMeta('input-rep-researcher', 'researcher');
    syncMeta('input-rep-title', 'title');
    syncMeta('input-rep-notes', 'notes');
  }
}

function applyLocation(lat, lon, tzOffset, fromGps = false) {
  const s = store.state;
  const prevHemi = s.lat >= 0;
  s.lat = clamp(lat, -66, 66);
  s.lon = clamp(lon, -180, 180);
  s.tzOffset = tzOffset;
  s.azimuthDeg = equatorAzimuth(s.lat);
  s.tiltDeg = annualOptimalTilt(s.lat);
  s.gpsStatus = fromGps ? 'locked' : 'manual';
  s.gpsLabel = `${fromGps ? 'GPS حي' : 'يدوي'}: ${Math.abs(s.lat).toFixed(2)}°${s.lat >= 0 ? 'N' : 'S'}`;

  if ((s.lat >= 0) !== prevHemi) {
    scene3D.resetCameraToFront(s.azimuthDeg);
  }
  syncHeaderAndLanding();
  syncLiveLabBadges();
}

async function triggerGPS() {
  store.state.gpsStatus = 'detecting';
  showToast('جارٍ التقاط موقع الجهاز عبر GPS...');
  try {
    const pos = await requestDeviceGPS();
    applyLocation(pos.lat, pos.lon, pos.tzOffset, true);
    if (store.state.activeView !== 'monitor') rebuildActiveSheet();
    showToast(`تم تحديد الموقع (${pos.lat.toFixed(2)}°, ${pos.lon.toFixed(2)}°) وتوجيه المجمّع تلقائياً`);
  } catch (err) {
    store.state.gpsStatus = 'error';
    showToast(err.message);
  }
}

// On-Demand Pop-up Modal Interceptor for Secret Mode
document.addEventListener(
  'click',
  (e) => {
    if (!store.state.secretOpen) return;
    if (
      secretPillEl.contains(e.target) ||
      secretSheetEl.contains(e.target) ||
      e.target === secretBackdropEl ||
      e.target.closest('#brand-secret-trigger')
    ) {
      return;
    }

    const guideKey = resolveGuideKeyFromElement(e.target);
    if (guideKey) {
      store.state.secretActiveKey = guideKey;
      store.state.secretPopupVisible = true;
      syncSecretAssistant();
      if (store.state.secretMode === 'explain_only') {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  },
  true
);

// Wire Static Chrome & Landing Events
document.getElementById('btn-menu').addEventListener('click', () => {
  store.state.drawerOpen = !store.state.drawerOpen;
  syncDrawer();
});
drawerBackdropEl.addEventListener('click', () => {
  store.state.drawerOpen = false;
  syncDrawer();
});

document.getElementById('btn-header-gps').addEventListener('click', triggerGPS);
document.getElementById('btn-reset-all').addEventListener('click', performResetAll);

document.getElementById('btn-tool-flir').addEventListener('click', () => {
  store.state.flirEnabled = !store.state.flirEnabled;
  if (store.state.flirEnabled) {
    showToast('اسحب الخط البرتقالي الفاصل لكشف الكاميرا الحرارية FLIR');
  }
  syncHeaderAndLanding();
});

document.getElementById('btn-tool-explode').addEventListener('click', () => {
  store.state.activePopover = store.state.activePopover === 'explode' ? null : 'explode';
  syncHeaderAndLanding();
});

document.getElementById('btn-tool-fit-arc').addEventListener('click', () => {
  scene3D.fitFullSunArc(store.state.azimuthDeg);
  showToast('عرض مسار الشمس الكامل (يمكنك التكبير والتبعيد بحرية)');
});

document.getElementById('btn-tool-zoom-in').addEventListener('click', () => {
  scene3D.zoomBy(0.76);
});

document.getElementById('btn-tool-zoom-out').addEventListener('click', () => {
  scene3D.zoomBy(1.32);
});

document.getElementById('btn-tool-probe-clear').addEventListener('click', () => {
  scene3D.clearProbe();
  document.getElementById('thermal-probe-pin').classList.remove('visible');
});

document.getElementById('btn-tool-reset-cam').addEventListener('click', () => {
  scene3D.resetCameraToFront(store.state.azimuthDeg);
  store.state.activePopover = null;
  syncHeaderAndLanding();
});

document.getElementById('slider-explode').addEventListener('input', (e) => {
  const pct = Number(e.target.value);
  store.state.explode = pct / 100;
  document.getElementById('val-explode').textContent = `${pct}%`;
  syncHeaderAndLanding();
});

document.getElementById('slider-glass-opacity').addEventListener('input', (e) => {
  const pct = Number(e.target.value);
  store.state.glassOpacity = pct / 100;
  document.getElementById('val-glass-opacity').textContent = `${pct}%`;
});

// Draggable FLIR Curtain Divider
{
  const divider = document.getElementById('flir-divider');
  let draggingFlir = false;
  divider.addEventListener('pointerdown', (e) => {
    draggingFlir = true;
    divider.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!draggingFlir) return;
    const rect = viewportEl.getBoundingClientRect();
    const ratio = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0.08, 0.92);
    store.state.flirSplit = ratio;
    divider.style.left = `${((e.clientX / Math.max(1, window.innerWidth)) * 100).toFixed(1)}%`;
  });
  window.addEventListener('pointerup', () => {
    draggingFlir = false;
  });
}

// Live Lab Toggle & Sensor Buttons
function toggleLiveLab(open) {
  const s = store.state;
  const wasTiltActive = s.liveLab.tiltActive;
  s.liveLabOpen = open;
  s.panelCompact = false;
  if (open && s.activeView !== 'monitor') {
    s.activeView = 'monitor';
    rebuildActiveSheet();
  }
  if (!open) {
    orientationSensor.stop();
    camFlashSensor.stop();
    micWindSensor.stop();
    if (wasTiltActive) {
      restoreOptimalTilt(false);
    }
  }
  syncHeaderAndLanding();
  syncLiveLabBadges();
}

document.getElementById('btn-toggle-livelab').addEventListener('click', () => {
  toggleLiveLab(!store.state.liveLabOpen);
});
document.getElementById('btn-close-livelab').addEventListener('click', () => toggleLiveLab(false));
document.getElementById('btn-livelab-compact').addEventListener('click', () => {
  store.state.panelCompact = !store.state.panelCompact;
  syncHeaderAndLanding();
});

document.getElementById('btn-sensor-tilt').addEventListener('click', () => {
  if (store.state.liveLab.tiltActive) {
    orientationSensor.stop();
    restoreOptimalTilt(true);
  } else {
    orientationSensor.start();
  }
});
document.getElementById('btn-toggle-compass').addEventListener('click', () => {
  store.state.freeCompass = !store.state.freeCompass;
  if (!store.state.freeCompass) store.state.azimuthDeg = equatorAzimuth(store.state.lat);
  syncLiveLabBadges();
});
document.getElementById('slider-livelab-tilt').addEventListener('input', (e) => {
  store.state.tiltDeg = Number(e.target.value);
  syncLiveLabBadges();
});

document.getElementById('btn-sensor-cam').addEventListener('click', () => {
  if (store.state.liveLab.camActive) camFlashSensor.stop();
  else camFlashSensor.start();
});
document.getElementById('btn-cam-calibrate').addEventListener('click', async () => {
  showToast('جارٍ معايرة ضوء القاعة والسقف...');
  await camFlashSensor.calibrateAmbient();
});
document.getElementById('btn-flash-dark').addEventListener('click', () => {
  store.state.liveLab.camState = 'dark';
  store.state.liveLab.irradiance = 35;
  syncLiveLabBadges();
});
document.getElementById('btn-flash-ambient').addEventListener('click', () => {
  store.state.liveLab.camState = 'ambient';
  store.state.liveLab.irradiance = 340;
  syncLiveLabBadges();
});
document.getElementById('btn-flash-bright').addEventListener('click', () => {
  store.state.liveLab.camState = 'flash';
  store.state.liveLab.irradiance = 1580;
  syncLiveLabBadges();
});

document.getElementById('btn-sensor-mic').addEventListener('click', () => {
  if (store.state.liveLab.micActive) micWindSensor.stop();
  else micWindSensor.start();
});
document.getElementById('btn-mic-gust').addEventListener('click', () => {
  store.state.params.windSpeed = store.state.params.windSpeed > 6 ? 1.5 : 9.8;
  store.state.liveLab.micBlowing = store.state.params.windSpeed > 3;
  syncLiveLabBadges();
});
document.getElementById('slider-livelab-wind').addEventListener('input', (e) => {
  store.state.params.windSpeed = Number(e.target.value);
  store.state.liveLab.micBlowing = store.state.params.windSpeed > 3;
  syncLiveLabBadges();
});

document.getElementById('btn-livelab-sim-preset').addEventListener('click', () => {
  const s = store.state;
  const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
  s.tiltDeg = opt.tilt;
  s.azimuthDeg = opt.azimuth;
  s.liveLab.camState = 'flash';
  s.liveLab.irradiance = 1580;
  s.params.windSpeed = 5.2;
  s.liveLab.micBlowing = true;
  syncLiveLabBadges();
  showToast('تم تفعيل سيناريو الفلاش (1580 W/m²) والرياح والزاوية المثالية');
});

// Secret Presenter Mode Triggers: Keyboard '333' OR 3 taps on header title
function toggleSecretMode() {
  const s = store.state;
  s.secretOpen = !s.secretOpen;
  s.secretPopupVisible = false;
  s.secretActiveKey = null;
  syncSecretAssistant();
  showToast(
    s.secretOpen
      ? 'الوضع السري نشط — اضغط أي زر ليظهر شرحه المنبثق فوراً'
      : 'تم إيقاف الوضع السري'
  );
}

{
  let seqBuffer = '';
  let seqTimer = null;
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === '3' || e.code === 'Digit3' || e.code === 'Numpad3') {
      seqBuffer += '3';
      clearTimeout(seqTimer);
      seqTimer = setTimeout(() => {
        seqBuffer = '';
      }, 2600);
      if (seqBuffer.endsWith('333')) {
        seqBuffer = '';
        toggleSecretMode();
      }
    } else if (e.key === 'Escape' && store.state.secretPopupVisible) {
      store.state.secretPopupVisible = false;
      syncSecretAssistant();
    } else {
      seqBuffer = '';
    }
  });

  let tapCount = 0;
  let tapResetTimer = null;
  document.getElementById('brand-secret-trigger').addEventListener('click', () => {
    tapCount++;
    clearTimeout(tapResetTimer);
    tapResetTimer = setTimeout(() => {
      tapCount = 0;
    }, 2600);
    if (tapCount >= 3) {
      tapCount = 0;
      toggleSecretMode();
    }
  });
}

store.subscribe((_, reason) => {
  syncHeaderAndLanding();
  syncDrawer();
  if (reason === 'view') {
    rebuildActiveSheet();
  }
});

// Initial UI Sync
syncHeaderAndLanding();
syncLiveLabBadges();
syncDrawer();
syncSecretAssistant();

// Main Silky-Smooth 60fps Render Loop with 20Hz Thermal Solver & Memoized Physics
let lastTime = performance.now();
let thermalAccum = 0;
let uiSyncAccum = 0;

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.06, Math.max(0.005, (now - lastTime) / 1000));
  lastTime = now;
  const elapsed = now / 1000;

  const s = store.state;
  if (s.playing24h) {
    s.civilHour = (s.civilHour + dt * 0.45 * s.playSpeed) % 24;
  }

  const computed = computeSnapshot(false);
  const perf = computed.twin.actual;

  // Step 2D FDM thermal solver & upload GPU texture at smooth 20 Hz (cuts mobile CPU/GPU load 3x!)
  thermalAccum += dt;
  let thermalDirty = false;
  if (thermalAccum >= 0.05) {
    solver.step(thermalAccum, perf, s.params, s.faults, 4);
    thermalAccum = 0;
    thermalDirty = true;
  }

  const frameOut = scene3D.renderFrame({
    dt,
    elapsed,
    lat: s.lat,
    lon: s.lon,
    tzOffset: s.tzOffset,
    dayOfYear: s.dayOfYear,
    civilHour: s.civilHour,
    tiltDeg: s.tiltDeg,
    azimuthDeg: s.azimuthDeg,
    solver,
    perf,
    faults: s.faults,
    params: s.params,
    glassOpacity: s.glassOpacity,
    explode: s.explode,
    flirEnabled: s.flirEnabled,
    flirSplit: s.flirSplit,
    liveLabActive: s.liveLabOpen,
    liveIrradiance: s.liveLab.irradiance,
    thermalDirty
  });

  // Update floating 3D Touch Thermal Probe pin using exact hitObjectName
  const probePin = document.getElementById('thermal-probe-pin');
  if (frameOut.probeScreen && frameOut.probeScreen.visible && frameOut.probeUV) {
    const sample = solver.sampleAt(
      frameOut.probeUV.u,
      frameOut.probeUV.v,
      frameOut.probeHitName
    );
    probePin.style.left = `${frameOut.probeScreen.x}px`;
    probePin.style.top = `${frameOut.probeScreen.y}px`;
    probePin.classList.add('visible');
    document.getElementById('probe-temp').textContent = `${sample.tempC.toFixed(1)}°C`;
    document.getElementById('probe-zone').textContent = sample.zone;
  } else {
    probePin.classList.remove('visible');
  }

  // Record & render SCADA trace when Live Lab is expanded
  if (s.liveLabOpen) {
    scada.pushSample(now, {
      gtTotal: computed.effectiveGT,
      tOutlet: solver.liveOutletTemp,
      tPlate: solver.meanPlateTemp,
      windSpeed: s.params.windSpeed
    });
    if (!s.panelCompact) {
      scada.draw(document.getElementById('scada-canvas'));
    }
  }

  uiSyncAccum += dt;
  if (uiSyncAccum >= 0.12) {
    uiSyncAccum = 0;
    updateActiveViewDynamics(computed);
  }
}

requestAnimationFrame(tick);
