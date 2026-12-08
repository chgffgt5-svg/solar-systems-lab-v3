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
import {
  evaluatePtcWithReference,
  computePtcDailyPerformance
} from './physics/concentrator.js';
import { ConcentratorThermalSolver } from './physics/concentratorThermal.js';
import {
  evaluatePvWithReference,
  computePvDailyPerformance,
  PV_COLS,
  PV_ROWS
} from './physics/pv.js';
import { PvThermalSolver } from './physics/pvThermal.js';

import { CollectorScene } from './scene/CollectorScene.js';
import { requestDeviceGPS, inferTimezoneFromLon } from './sensors/gps.js';
import { OrientationSensorController } from './sensors/orientation.js';
import { FrontCameraIrradianceSensor } from './sensors/cameraFlash.js';
import { MicWindSensor } from './sensors/micWind.js';
import { WebARFinder } from './sensors/arFinder.js';

import {
  drawDailyYieldChart,
  drawAshraeChart,
  drawSystemDailyChart,
  drawPtcEfficiencyChart,
  drawThreeSystemComparisonChart
} from './charts/charts.js';
import { drawPvIvPvChart } from './charts/pvCurves.js';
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
const ptcSolver = new ConcentratorThermalSolver();
const pvSolver = new PvThermalSolver();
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

// Helper to keep wind speed synchronized across all 3 solar systems
function syncWindAllSystems(windVal) {
  const s = store.state;
  s.params.windSpeed = windVal;
  s.ptcParams.windMs = windVal;
  s.pvParams.windMs = windVal;
}

function syncAmbientAllSystems(tAmbVal) {
  const s = store.state;
  s.params.tAmbient = tAmbVal;
  s.ptcParams.tAmb = tAmbVal;
  s.pvParams.tAmb = tAmbVal;
}

function syncCloudAllSystems(cloudFactor) {
  const s = store.state;
  s.ptcParams.cloudFactor = cloudFactor;
  s.pvParams.cloudFactor = cloudFactor;
}

// 3D Scene & Unified Touch Thermal Probe (+ Interactive PV Cell-Tap Shading in Faults View!)
const scene3D = new CollectorScene(viewportEl, (probeInfo) => {
  const clearBtn = document.getElementById('btn-tool-probe-clear');
  clearBtn.style.display = probeInfo.active ? 'inline-flex' : 'none';

  const s = store.state;
  if (probeInfo.active && probeInfo.system === 'pv' && s.activeView === 'faults') {
    const col = clamp(Math.floor(probeInfo.u * PV_COLS), 0, PV_COLS - 1);
    const row = clamp(Math.floor(probeInfo.v * PV_ROWS), 0, PV_ROWS - 1);
    const cellIdx = row * PV_COLS + col;
    const set = new Set(s.pvFaults.shadedCells || []);
    if (s.pvFaults.shadingPreset !== 'custom') {
      set.clear();
    }
    if (set.has(cellIdx)) set.delete(cellIdx);
    else set.add(cellIdx);
    s.pvFaults.shadedCells = Array.from(set);
    s.pvFaults.shadingPreset = s.pvFaults.shadedCells.length > 0 ? 'custom' : 'none';
    showToast(
      set.has(cellIdx)
        ? `تم تظليل الخلية (${row + 1}، ${col + 1}) — سلسلة ${Math.floor(col / 2) + 1}`
        : `تم رفع الظل عن الخلية (${row + 1}، ${col + 1})`
    );
    rebuildActiveSheet();
  }

  if (probeInfo.active && s.secretOpen) {
    s.secretActiveKey = 'probe';
    s.secretPopupVisible = true;
    syncSecretAssistant();
  }
});

let arFinder = null;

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
    if (s.activeSystem === 'concentrator') {
      // Map phone tilt deviation around 30° directly to PTC tracking error (-4.5°..+4.5°)
      s.ptcFaults.trackingErrorDeg = clamp((data.tiltDeg - 30) * 0.16, -4.5, 4.5);
    } else {
      s.tiltDeg = data.tiltDeg;
      if (s.freeCompass) s.azimuthDeg = data.azimuthDeg;
    }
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
    syncWindAllSystems(res.windSpeed);
    store.state.liveLab.micBlowing = res.blowing;
    syncLiveLabBadges();
  },
  onStatus: (st) => {
    store.state.liveLab.micActive = st.active;
    store.state.liveLab.micStatus = st.message;
    if (!st.active && st.message !== 'متوقف') showToast(st.message);
    syncLiveLabBadges();
  }
});

// High-Performance Memoized Caches for All 3 Systems
let cachedEventsKey = '';
let cachedSunEvents = null;
let cachedDailyKey = '';
let cachedDaily = null;
let cachedPtcDailyKey = '';
let cachedPtcDaily = null;
let cachedPvDailyKey = '';
let cachedPvDaily = null;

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

function getPtcDailyCached(s) {
  const p = s.ptcParams;
  const f = s.ptcFaults;
  const key = [
    s.lat.toFixed(2),
    s.lon.toFixed(2),
    s.tzOffset,
    s.dayOfYear,
    p.tIn,
    p.tAmb,
    p.flowLpm,
    p.windMs.toFixed(1),
    p.cloudFactor.toFixed(2),
    f.trackingErrorDeg.toFixed(1),
    f.vacuumLoss,
    f.mirrorDust,
    f.htfPumpFail
  ].join('|');
  if (key !== cachedPtcDailyKey || !cachedPtcDaily) {
    cachedPtcDailyKey = key;
    cachedPtcDaily = computePtcDailyPerformance({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear,
      params: p,
      faults: f
    });
  }
  return cachedPtcDaily;
}

function getPvDailyCached(s) {
  const p = s.pvParams;
  const f = s.pvFaults;
  const key = [
    s.lat.toFixed(2),
    s.lon.toFixed(2),
    s.tzOffset,
    s.dayOfYear,
    s.tiltDeg.toFixed(1),
    Math.round(s.azimuthDeg),
    p.tAmb,
    p.windMs.toFixed(1),
    p.invEta.toFixed(3),
    p.cloudFactor.toFixed(2),
    f.shadingPreset,
    (f.shadedCells || []).join(','),
    f.bypassDiodeFail,
    f.soiling,
    f.poorVentilation
  ].join('|');
  if (key !== cachedPvDailyKey || !cachedPvDaily) {
    cachedPvDailyKey = key;
    cachedPvDaily = computePvDailyPerformance({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear,
      tiltDeg: s.tiltDeg,
      azimuthDeg: s.azimuthDeg,
      params: p,
      faults: f
    });
  }
  return cachedPvDaily;
}

// Unified Snapshot Computing All 3 Systems Efficiently
function computeSnapshot(includeDaily = false) {
  const s = store.state;
  const cloudFactor = s.ptcParams.cloudFactor ?? 1.0;

  const irr = computeTiltedIrradiance({
    lat: s.lat,
    lon: s.lon,
    tzOffset: s.tzOffset,
    dayOfYear: s.dayOfYear,
    civilHour: s.civilHour,
    tiltDeg: s.tiltDeg,
    azimuthDeg: s.azimuthDeg,
    cloudFactor
  });

  const effectiveGT = s.liveLabOpen ? s.liveLab.irradiance : irr.gtTotal;
  const effectiveKTau = s.liveLabOpen ? 0.96 : irr.kTauAlpha;

  const twin = evaluateTwinAndDiagnostics({
    gtTotal: effectiveGT,
    kTauAlpha: effectiveKTau,
    params: s.params,
    faults: s.faults
  });

  const ptcEval = evaluatePtcWithReference({
    dni: irr.dni,
    sun: irr.sun,
    params: s.ptcParams,
    faults: s.ptcFaults,
    useDirectOverride: s.liveLabOpen,
    overrideIrradiance: s.liveLabOpen ? s.liveLab.irradiance : null
  });

  const pvEval = evaluatePvWithReference({
    gtTotal: effectiveGT,
    kTauAlpha: effectiveKTau,
    params: s.pvParams,
    faults: s.pvFaults
  });

  const compareMetrics = {
    fpc: {
      powerW: twin.actual.qUseful,
      powerPerM2: twin.actual.qUseful / Math.max(0.1, s.params.area),
      etaPct: twin.actual.efficiency * 100,
      tempC: twin.actual.tOutlet
    },
    ptc: {
      powerW: ptcEval.actual.qUseful,
      powerPerM2: ptcEval.actual.qUseful / Math.max(0.1, ptcEval.actual.areaAperture),
      etaPct: ptcEval.actual.eta * 100,
      tempC: ptcEval.actual.tOut
    },
    pv: {
      powerW: pvEval.actual.pAc,
      powerPerM2: pvEval.actual.pAc / Math.max(0.1, s.pvParams.area),
      etaPct: pvEval.actual.etaAc * 100,
      tempC: pvEval.actual.tCellNominal
    }
  };

  const sunEvents = includeDaily ? getSunEventsCached(s) : cachedSunEvents || getSunEventsCached(s);
  const daily = includeDaily ? getDailyCached(s) : cachedDaily;
  const ptcDaily = includeDaily ? getPtcDailyCached(s) : cachedPtcDaily;
  const pvDaily = includeDaily ? getPvDailyCached(s) : cachedPvDaily;

  return { irr, twin, ptcEval, pvEval, compareMetrics, sunEvents, daily, ptcDaily, pvDaily, effectiveGT };
}

// Initial warm-start of all 3 transient thermal solvers
{
  const init = computeSnapshot(true);
  solver.converge(init.twin.actual, store.state.params, store.state.faults, 180);
  ptcSolver.converge(init.ptcEval.actual, store.state.ptcParams, store.state.ptcFaults, 90);
  pvSolver.converge(init.pvEval.actual, store.state.pvParams, store.state.pvFaults, 90);
}

let lastSplitKey = '';
function syncSplitViewport(reframe = false) {
  const s = store.state;
  const hasInteractiveSheet =
    s.activeView === 'sunpath' ||
    s.activeView === 'faults' ||
    s.activeView === 'params' ||
    s.activeView === 'compare';
  const hasDesktopSheet = s.activeView !== 'monitor';
  const isWideSheet = s.activeView === 'sunpath' || s.activeView === 'report' || s.activeView === 'compare';
  const mobileSplit = hasInteractiveSheet || (s.liveLabOpen && s.activeView === 'monitor');

  appEl.classList.toggle('split-mobile-panel', mobileSplit);
  appEl.classList.toggle('split-desktop-panel', hasDesktopSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-wide', isWideSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-livelab', s.liveLabOpen && s.activeView === 'monitor');
  appEl.classList.toggle('panel-compact', s.panelCompact);

  const key = `${s.activeSystem}_${mobileSplit}_${hasDesktopSheet}_${isWideSheet}_${s.liveLabOpen}_${s.panelCompact}`;
  if (reframe || key !== lastSplitKey) {
    lastSplitKey = key;
    window.setTimeout(() => {
      scene3D.resetCameraToFront(store.state.azimuthDeg);
    }, 280);
  }
}

const SYSTEM_META = {
  flatplate: {
    subtitle: 'المجمّع الحراري المسطّح (Flat Plate — FPC)',
    dockHint: 'انقر على اللوح أو الأنابيب النحاسية لقياس الحرارة بالمسبار',
    windLabel: 'سرعة الرياح (تزيد الفقد الحراري U_t)',
    kpis: [
      { lbl: 'حرارة الخروج', sym: 'T<sub>out</sub>', unit: '°C' },
      { lbl: 'القدرة المفيدة', sym: 'Q<sub>u</sub>', unit: 'W' },
      { lbl: 'الكفاءة اللحظية', sym: 'η', unit: '%' },
      { lbl: 'الإشعاع الساقط', sym: 'G<sub>T</sub>', unit: 'W/m²' }
    ]
  },
  concentrator: {
    subtitle: 'المجمّع الشمسي المركّز (Parabolic Trough — PTC)',
    dockHint: 'انقر على المرآة أو الغلاف الزجاجي أو الأنبوب البؤري للقياس',
    windLabel: 'سرعة الرياح (تأثير ضئيل مع التفريغ — يزيد عند العطل)',
    kpis: [
      { lbl: 'حرارة الزيت', sym: 'T<sub>out</sub>', unit: '°C' },
      { lbl: 'قدرة المركّز', sym: 'Q<sub>u</sub>', unit: 'W' },
      { lbl: 'الكفاءة (η)', sym: 'η', unit: '%' },
      { lbl: 'الإشعاع المباشر', sym: 'DNI', unit: 'W/m²' }
    ]
  },
  pv: {
    subtitle: 'النظام الكهروضوئي (60 خلية سيليكون — PV)',
    dockHint: 'انقر على أي خلية لقياس حرارتها (أو تظليلها داخل صفحة الأعطال)',
    windLabel: 'سرعة الرياح (تُبرّد السيليكون وترفع V_oc والكفاءة!)',
    kpis: [
      { lbl: 'حرارة الخلايا', sym: 'T<sub>cell</sub>', unit: '°C' },
      { lbl: 'القدرة الكهربائية', sym: 'P<sub>ac</sub>', unit: 'W' },
      { lbl: 'كفاءة التحويل', sym: 'η<sub>ac</sub>', unit: '%' },
      { lbl: 'الإشعاع الساقط', sym: 'G<sub>T</sub>', unit: 'W/m²' }
    ]
  }
};

function syncHeaderAndLanding() {
  const s = store.state;
  const meta = SYSTEM_META[s.activeSystem] || SYSTEM_META.flatplate;

  const hemi = s.lat >= 0 ? 'N' : 'S';
  document.getElementById('gps-label').textContent = `${Math.abs(s.lat).toFixed(1)}°${hemi}`;
  document.getElementById('gps-dot').classList.toggle('live', s.gpsStatus === 'locked');
  document.getElementById('brand-subtitle').textContent = meta.subtitle;

  const dockPill = document.getElementById('dock-status-pill');
  if (dockPill) dockPill.textContent = meta.dockHint;
  const windLbl = document.getElementById('lbl-livelab-wind');
  if (windLbl) windLbl.textContent = meta.windLabel;

  // Update System Switcher Active Pills
  document.querySelectorAll('#system-switcher .sys-tab[data-sys]').forEach((b) => {
    b.classList.toggle('active', b.dataset.sys === s.activeSystem && s.activeView !== 'compare');
  });
  document.getElementById('btn-sys-compare')?.classList.toggle('active', s.activeView === 'compare');

  // Update Dynamic KPI Card Labels & Symbols
  const ids = ['temp', 'power', 'eff', 'irr'];
  ids.forEach((id, idx) => {
    const k = meta.kpis[idx];
    document.getElementById(`kpi-lbl-${id}`).textContent = k.lbl;
    document.getElementById(`kpi-sym-${id}`).innerHTML = k.sym;
    document.getElementById(`kpi-unit-${id}`).textContent = k.unit;
  });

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
  const sys = s.activeSystem;
  const { irr, twin, ptcEval, pvEval, compareMetrics, sunEvents } = computed;

  // 1. Update 4 Hero KPI Cards for the Active System
  if (sys === 'concentrator') {
    const a = ptcEval.actual;
    const liveRecTemp = ptcSolver.temp[4 * ptcSolver.nx + (ptcSolver.nx - 1)];
    const dispT = s.ptcFaults.htfPumpFail || s.liveLabOpen ? liveRecTemp : a.tOut;
    document.getElementById('kpi-temp').textContent = dispT.toFixed(0);
    document.getElementById('kpi-power').textContent = Math.round(a.qUseful);
    document.getElementById('kpi-eff').textContent = (a.eta * 100).toFixed(0);
    document.getElementById('kpi-irr').textContent = Math.round(a.dniEff);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 290 || s.ptcFaults.htfPumpFail);
    if (s.flirEnabled) {
      document.getElementById('flir-range-text').textContent = `${Math.round(ptcSolver.tMin)}° → ${Math.round(ptcSolver.tMax)}°C`;
    }
  } else if (sys === 'pv') {
    const a = pvEval.actual;
    const dispT = pvSolver.maxCellTemp > a.tCellNominal + 15 ? pvSolver.maxCellTemp : a.tCellNominal;
    document.getElementById('kpi-temp').textContent = dispT.toFixed(1);
    document.getElementById('kpi-power').textContent = Math.round(a.pAc);
    document.getElementById('kpi-eff').textContent = (a.etaAc * 100).toFixed(1);
    document.getElementById('kpi-irr').textContent = Math.round(computed.effectiveGT);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 85 || a.hasBypassFailHotspot);
    if (s.flirEnabled) {
      document.getElementById('flir-range-text').textContent = `${Math.round(pvSolver.tMin)}° → ${Math.round(pvSolver.tMax)}°C`;
    }
  } else {
    const dispTemp = s.liveLabOpen ? solver.liveOutletTemp : twin.actual.tOutlet;
    document.getElementById('kpi-temp').textContent = dispTemp.toFixed(1);
    document.getElementById('kpi-power').textContent = Math.round(twin.actual.qUseful);
    document.getElementById('kpi-eff').textContent = (twin.actual.efficiency * 100).toFixed(0);
    document.getElementById('kpi-irr').textContent = Math.round(computed.effectiveGT);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispTemp >= 98 || s.faults.pumpFail);
    if (s.flirEnabled) {
      document.getElementById('flir-range-text').textContent = `${Math.round(solver.scaleMin)}° → ${Math.round(solver.scaleMax)}°C`;
    }
  }

  // 2. Update Open Sheet Charts & Live Diagnostics
  if (s.activeView === 'sunpath' && !s.panelCompact) {
    const clk = document.getElementById('sunpath-clock');
    if (clk) clk.textContent = `${formatHoursToClock(s.civilHour)} (شمسي: ${formatHoursToClock(irr.sun.solarHour)})`;
    const sliderHr = document.getElementById('slider-hour');
    if (sliderHr && document.activeElement !== sliderHr) sliderHr.value = s.civilHour;

    if (sys === 'concentrator') {
      const pDaily = getPtcDailyCached(s);
      const a = ptcEval.actual;
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('sum-daily-kwh', `${pDaily.totalKwh.toFixed(2)} kWh/d`);
      setTxt('sum-sun-times', `${a.appliedTrackingDeg.toFixed(1)}° | ${(a.gamma * 100).toFixed(0)}%`);
      setTxt('sum-peak', `${a.concentrationRatio.toFixed(1)}× | ${a.tOut.toFixed(0)}°C`);
      setTxt('sum-angles', `${Math.round(a.dniEff)} W/m² | ${formatHoursToClock(sunEvents.sunriseCivil)}`);
      renderEnergySankey(document.getElementById('sunpath-sankey'), a, 'concentrator');
      const cDaily = document.getElementById('chart-daily');
      if (cDaily) {
        drawSystemDailyChart(cDaily, {
          hours: pDaily.hours,
          actualW: pDaily.qUsefulW,
          idealW: pDaily.qIdealW,
          irrArr: pDaily.dniArr
        }, s.civilHour, { accent: '#f59e0b', fill: 'rgba(245, 158, 11, 0.25)', labelActual: 'قدرة المركّز Q_u', labelIrr: 'الإشعاع المباشر DNI' });
      }
      const cEff = document.getElementById('chart-ashrae');
      if (cEff) drawPtcEfficiencyChart(cEff, ptcEval.actual, ptcEval.ideal);
    } else if (sys === 'pv') {
      const pDaily = getPvDailyCached(s);
      const a = pvEval.actual;
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('sum-daily-kwh', `${pDaily.totalKwh.toFixed(2)} kWh/d`);
      setTxt('sum-sun-times', `${a.vMp.toFixed(1)} V | ${a.iMp.toFixed(2)} A`);
      setTxt('sum-peak', `${a.vOc.toFixed(1)}V | ${a.iSc.toFixed(1)}A | ${(a.fillFactor * 100).toFixed(0)}%`);
      setTxt('sum-angles', `${a.tCellNominal.toFixed(1)}°C | ${(a.performanceRatio * 100).toFixed(0)}%`);
      renderEnergySankey(document.getElementById('sunpath-sankey'), a, 'pv');
      const cIv = document.getElementById('chart-pv-ivpv');
      if (cIv) drawPvIvPvChart(cIv, pvEval.actual, pvEval.ideal);
      const cDaily = document.getElementById('chart-daily');
      if (cDaily) {
        drawSystemDailyChart(cDaily, {
          hours: pDaily.hours,
          actualW: pDaily.pAcW,
          idealW: pDaily.pIdealW,
          irrArr: pDaily.gtArr
        }, s.civilHour, { accent: '#22c55e', fill: 'rgba(34, 197, 94, 0.24)', minScale: 450, labelActual: 'القدرة الكهربائية P_ac', labelIrr: 'الإشعاع الساقط G_T' });
      }
    } else {
      const daily = getDailyCached(s);
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('sum-daily-kwh', `${daily.dailyEnergyKwh.toFixed(2)} kWh/d`);
      setTxt('sum-sun-times', `${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}`);
      setTxt('sum-peak', `${Math.round(daily.peakPowerW)} W | ${daily.peakTempC.toFixed(1)}°C`);
      const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
      setTxt('sum-angles', `${Math.round(irr.sun.altitudeDeg)}° | ${Math.round(irr.sun.azimuthDeg)}° | ${Math.round(opt.tilt)}°`);
      renderEnergySankey(document.getElementById('sunpath-sankey'), twin.actual, 'flatplate');
      const cDaily = document.getElementById('chart-daily');
      if (cDaily) drawDailyYieldChart(cDaily, daily, s.civilHour);
      const cAsh = document.getElementById('chart-ashrae');
      if (cAsh) drawAshraeChart(cAsh, twin);
    }
  } else if (s.activeView === 'faults' && !s.panelCompact) {
    if (sys === 'concentrator') {
      const health = Math.max(0, Math.round(100 - ptcEval.qDropPct));
      const lossW = Math.max(0, ptcEval.ideal.qUseful - ptcEval.actual.qUseful);
      const hv = document.getElementById('fault-health-val');
      const hb = document.getElementById('fault-health-bar');
      if (hv) hv.textContent = `${health}%`;
      if (hb) {
        hb.style.width = `${health}%`;
        hb.style.background = health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444';
      }
      const idEl = document.getElementById('twin-ideal-val');
      if (idEl) idEl.textContent = `${Math.round(ptcEval.ideal.qUseful)} W (${(ptcEval.ideal.eta * 100).toFixed(0)}%)`;
      const lsEl = document.getElementById('twin-loss-val');
      if (lsEl) lsEl.textContent = `-${Math.round(lossW)} W | γ ${(ptcEval.actual.gamma * 100).toFixed(0)}%`;

      const diagEl = document.getElementById('fault-diagnostics-list');
      if (diagEl) {
        const list = ptcEval.alerts.length
          ? ptcEval.alerts
          : [{ severity: 'ok', title: 'المركّز PTC يعمل بكفاءة بؤرية مثالية', detail: 'جميع الأشعة المنعكسة تتجمع بدقة على الأنبوب البؤري المفرّغ.' }];
        diagEl.innerHTML = list
          .map(
            (a) => `
          <div style="border-right:3px solid ${
            a.severity === 'critical' ? '#ef4444' : a.severity === 'warning' ? '#f59e0b' : '#22c55e'
          };padding-right:8px;margin-bottom:6px">
            <div style="font-weight:700;font-size:0.82rem">${a.title}</div>
            <div style="font-size:0.75rem;color:var(--ink-secondary)">${a.detail}</div>
          </div>`
          )
          .join('');
      }
      const cEff = document.getElementById('chart-fault-ashrae');
      if (cEff) drawPtcEfficiencyChart(cEff, ptcEval.actual, ptcEval.ideal);
    } else if (sys === 'pv') {
      const health = Math.max(0, Math.round(100 - pvEval.pDropPct));
      const lossW = Math.max(0, pvEval.ideal.pAc - pvEval.actual.pAc);
      const hv = document.getElementById('fault-health-val');
      const hb = document.getElementById('fault-health-bar');
      if (hv) hv.textContent = `${health}%`;
      if (hb) {
        hb.style.width = `${health}%`;
        hb.style.background = health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444';
      }
      const idEl = document.getElementById('twin-ideal-val');
      if (idEl) idEl.textContent = `${Math.round(pvEval.ideal.pAc)} W (FF ${(pvEval.ideal.fillFactor * 100).toFixed(0)}%)`;
      const lsEl = document.getElementById('twin-loss-val');
      if (lsEl) lsEl.textContent = `-${Math.round(lossW)} W`;

      const diagEl = document.getElementById('fault-diagnostics-list');
      if (diagEl) {
        const list = pvEval.alerts.length
          ? pvEval.alerts
          : [{ severity: 'ok', title: 'اللوح الكهروضوئي سليم عند نقطة القدرة العظمى MPP', detail: `V_mp = ${pvEval.actual.vMp.toFixed(1)} V | I_mp = ${pvEval.actual.iMp.toFixed(2)} A | لا يوجد تظليل أو بقع ساخنة.` }];
        diagEl.innerHTML = list
          .map(
            (a) => `
          <div style="border-right:3px solid ${
            a.severity === 'critical' ? '#ef4444' : a.severity === 'warning' ? '#f59e0b' : '#22c55e'
          };padding-right:8px;margin-bottom:6px">
            <div style="font-weight:700;font-size:0.82rem">${a.title}</div>
            <div style="font-size:0.75rem;color:var(--ink-secondary)">${a.detail}</div>
          </div>`
          )
          .join('');
      }
      const cIv = document.getElementById('chart-fault-pv-ivpv');
      if (cIv) drawPvIvPvChart(cIv, pvEval.actual, pvEval.ideal);
    } else {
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
    }
  } else if (s.activeView === 'compare' && !s.panelCompact) {
    const cBars = document.getElementById('chart-compare-bars');
    if (cBars) drawThreeSystemComparisonChart(cBars, compareMetrics);

    const tbody = document.getElementById('compare-table-body');
    if (tbody) {
      const rows = tbody.querySelectorAll('tr');
      if (rows[1]) {
        rows[1].children[1].textContent = `${Math.round(compareMetrics.fpc.powerW)} W`;
        rows[1].children[2].textContent = `${Math.round(compareMetrics.ptc.powerW)} W`;
        rows[1].children[3].textContent = `${Math.round(compareMetrics.pv.powerW)} W`;
      }
      if (rows[2]) {
        rows[2].children[1].textContent = `${Math.round(compareMetrics.fpc.powerPerM2)} W/m²`;
        rows[2].children[2].textContent = `${Math.round(compareMetrics.ptc.powerPerM2)} W/m²`;
        rows[2].children[3].textContent = `${Math.round(compareMetrics.pv.powerPerM2)} W/m²`;
      }
      if (rows[3]) {
        rows[3].children[1].textContent = `${compareMetrics.fpc.etaPct.toFixed(1)}%`;
        rows[3].children[2].textContent = `${compareMetrics.ptc.etaPct.toFixed(1)}%`;
        rows[3].children[3].textContent = `${compareMetrics.pv.etaPct.toFixed(1)}%`;
      }
      if (rows[4]) {
        rows[4].children[1].textContent = `${compareMetrics.fpc.tempC.toFixed(1)}°C`;
        rows[4].children[2].textContent = `${compareMetrics.ptc.tempC.toFixed(0)}°C`;
        rows[4].children[3].textContent = `${compareMetrics.pv.tempC.toFixed(1)}°C`;
      }
    }

    const vBox = document.getElementById('compare-verdict-box');
    if (vBox) {
      const cloudPct = Math.round((1 - (s.ptcParams.cloudFactor ?? 1)) * 100);
      const windVal = s.params.windSpeed ?? 2.5;
      let summary = '';
      if (cloudPct >= 45) {
        summary = `<strong>استنتاج الطقس الغائم (${cloudPct}% غيوم):</strong> هبط أداء <strong>المركّز PTC</strong> بشدة لأنه يركز الإشعاع المباشر (DNI) فقط، بينما حافظ <strong>المسطّح FPC</strong> و<strong>الكهروضوئي PV</strong> على جزء كبير من إنتاجهما بفضل الاستفادة من الإشعاع المشتّت!`;
      } else if (windVal >= 7.5) {
        summary = `<strong>استنتاج الرياح القوية (${windVal.toFixed(1)} m/s):</strong> ارتفعت خسائر الحمل في <strong>المسطّح FPC</strong> فهبطت كفاءته إلى ${compareMetrics.fpc.etaPct.toFixed(1)}%، بينما <strong>بردت خلايا PV</strong> إلى ${compareMetrics.pv.tempC.toFixed(1)}°C فارتفع جهد V_oc وزادت قدرته الكهربائية!`;
      } else {
        summary = `<strong>الخلاصة الهندسية:</strong> في السماء الصافية يولّد <strong>المركّز PTC</strong> حرارة عالية (${compareMetrics.ptc.tempC.toFixed(0)}°C) للتطبيقات الصناعية والبخار، ويتفوق <strong>المسطّح FPC</strong> في كفاءة تسخين المياه المنزلية (${compareMetrics.fpc.etaPct.toFixed(1)}%)، بينما ينتج <strong>النظام PV</strong> طاقة كهربائية عالية القيمة (${Math.round(compareMetrics.pv.powerW)} W AC) بكفاءة ${compareMetrics.pv.etaPct.toFixed(1)}%.`;
      }
      vBox.innerHTML = summary;
    }
  } else if (s.activeView === 'params' && !s.panelCompact) {
    const eqBox = document.getElementById('live-equations-box');
    if (eqBox) {
      if (sys === 'concentrator') {
        const a = ptcEval.actual;
        eqBox.innerHTML = [
          `DNI = ${a.dniEff.toFixed(1)} W/m²   |   C = A_a/A_r = ${a.concentrationRatio.toFixed(2)}×   |   γ(δθ) = ${a.gamma.toFixed(3)}`,
          `η_o = ρ·γ·τ·α·K(θ) = ${(a.etaOptical * 100).toFixed(1)}%   |   U_L = ${a.ulReceiver.toFixed(1)} W/(m²·K)`,
          `Q_u = F_R·[DNI·A_a·η_o - A_r·U_L·(T_in - T_a)] = ${a.qUseful.toFixed(1)} W`,
          `T_out = ${a.tOut.toFixed(1)} °C   |   T_glass = ${a.tGlassEnvelope.toFixed(1)} °C   |   η = ${(a.eta * 100).toFixed(1)}%`
        ].join('<br/>');
      } else if (sys === 'pv') {
        const a = pvEval.actual;
        eqBox.innerHTML = [
          `G_eff = ${a.gEff.toFixed(1)} W/m²   |   T_cell = T_a + G_eff/(U_0 + U_1·v_w) = ${a.tCellNominal.toFixed(1)} °C`,
          `V_oc = ${a.vOc.toFixed(2)} V   |   I_sc = ${a.iSc.toFixed(2)} A   |   FF = ${(a.fillFactor * 100).toFixed(1)}%`,
          `P_dc = V_mp · I_mp = ${a.vMp.toFixed(1)} V · ${a.iMp.toFixed(2)} A = ${a.pDc.toFixed(1)} W`,
          `P_ac = η_inv · P_dc = ${a.pAc.toFixed(1)} W   |   η_ac = ${(a.etaAc * 100).toFixed(1)}%`
        ].join('<br/>');
      } else {
        const p = s.params;
        const act = twin.actual;
        eqBox.innerHTML = [
          `G_T = ${act.gtTotal.toFixed(1)} W/m²   |   K_τα = ${act.kTauAlpha.toFixed(3)}   |   (τα)_eff = ${act.tauAlphaEff.toFixed(3)}`,
          `h_w = 2.8 + 3.0·(${p.windSpeed.toFixed(1)}) = ${act.hw.toFixed(1)} W/(m²·K)  ⇒  U_L = ${act.ul.toFixed(2)} W/(m²·K)`,
          `Q_u = A_c·F_R·[G_T·(τα)_eff·K_τα - U_L·(T_fi - T_a)] = ${act.qUseful.toFixed(1)} W`,
          `T_out = T_fi + Q_u/(ṁ·c_p) = ${act.tOutlet.toFixed(2)} °C   |   η = ${(act.efficiency * 100).toFixed(1)}%`
        ].join('<br/>');
      }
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
  renderDrawerContent(drawerEl, store.state.activeView, store.state.activeSystem);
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
  cachedPtcDailyKey = '';
  cachedPvDailyKey = '';

  store.resetAll();
  scene3D.setActiveSystem('flatplate');
  const snap = computeSnapshot(true);
  solver.reset(store.state.params.tInlet);
  solver.converge(snap.twin.actual, store.state.params, store.state.faults, 180);
  ptcSolver.reset(store.state.ptcParams.tAmb);
  ptcSolver.converge(snap.ptcEval.actual, store.state.ptcParams, store.state.ptcFaults, 90);
  pvSolver.reset(store.state.pvParams.tAmb);
  pvSolver.converge(snap.pvEval.actual, store.state.pvParams, store.state.pvFaults, 90);

  rebuildActiveSheet();
  syncDrawer();
  syncLiveLabBadges();
  syncSecretAssistant();
  syncSplitViewport(true);
  showToast('تمت إعادة تعيين جميع الأنظمة الثلاثة إلى الوضع الأصلي ✓');
}

function bindSheetEvents() {
  const s = store.state;
  const sys = s.activeSystem;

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
    if (sys === 'concentrator') {
      sectionSheetEl.querySelectorAll('[data-ptc-fault]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const key = btn.dataset.ptcFault;
          if (key === 'defocus') {
            s.ptcFaults.trackingErrorDeg = Math.abs(s.ptcFaults.trackingErrorDeg) > 0.2 ? 0 : 2.2;
          } else {
            s.ptcFaults[key] = !s.ptcFaults[key];
          }
          rebuildActiveSheet();
        })
      );
      sectionSheetEl.querySelector('#slider-ptc-err')?.addEventListener('input', (e) => {
        s.ptcFaults.trackingErrorDeg = Number(e.target.value);
        document.getElementById('val-ptc-err').textContent = `${s.ptcFaults.trackingErrorDeg.toFixed(1)}°`;
        updateActiveViewDynamics(computeSnapshot());
      });
      sectionSheetEl.querySelector('#btn-fault-clear')?.addEventListener('click', () => {
        s.ptcFaults.trackingErrorDeg = 0;
        s.ptcFaults.vacuumLoss = false;
        s.ptcFaults.mirrorDust = false;
        s.ptcFaults.htfPumpFail = false;
        rebuildActiveSheet();
        showToast('تمت استعادة الوضع السليم للمركّز PTC');
      });
    } else if (sys === 'pv') {
      sectionSheetEl.querySelectorAll('[data-pv-fault]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const key = btn.dataset.pvFault;
          if (key === 'toggleShade') {
            s.pvFaults.shadingPreset = s.pvFaults.shadingPreset === 'none' ? 'single_cell' : 'none';
            if (s.pvFaults.shadingPreset === 'none') s.pvFaults.shadedCells = [];
          } else if (key === 'bypassDiodeFail') {
            s.pvFaults.bypassDiodeFail = !s.pvFaults.bypassDiodeFail;
            // Ensure at least 1 shaded cell exists when demonstrating bypass diode Hot-Spot!
            if (s.pvFaults.bypassDiodeFail && s.pvFaults.shadingPreset === 'none') {
              s.pvFaults.shadingPreset = 'single_cell';
              showToast('تم تظليل خلية تلقائياً لإظهار البقعة الساخنة (Hot-Spot) في FLIR!');
            }
          } else {
            s.pvFaults[key] = !s.pvFaults[key];
          }
          rebuildActiveSheet();
        })
      );
      sectionSheetEl.querySelectorAll('[data-shade-preset]').forEach((btn) =>
        btn.addEventListener('click', () => {
          s.pvFaults.shadingPreset = btn.dataset.shadePreset;
          if (s.pvFaults.shadingPreset === 'none') s.pvFaults.shadedCells = [];
          rebuildActiveSheet();
        })
      );
      sectionSheetEl.querySelector('#btn-fault-clear')?.addEventListener('click', () => {
        s.pvFaults.shadingPreset = 'none';
        s.pvFaults.shadedCells = [];
        s.pvFaults.bypassDiodeFail = false;
        s.pvFaults.soiling = false;
        s.pvFaults.poorVentilation = false;
        rebuildActiveSheet();
        showToast('تمت استعادة الوضع السليم للنظام الكهروضوئي PV');
      });
    } else {
      sectionSheetEl.querySelectorAll('[data-fault]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const key = btn.dataset.fault;
          s.faults[key] = !s.faults[key];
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
          rebuildActiveSheet();
        })
      );
      sectionSheetEl.querySelector('#btn-fault-clear')?.addEventListener('click', () => {
        s.faults.pumpFail = false;
        s.faults.uConfig = false;
        s.faults.dust = false;
        s.faults.blockedTube = false;
        rebuildActiveSheet();
        showToast('تمت استعادة الحالة الصحية القياسية');
      });
    }
  } else if (s.activeView === 'compare') {
    sectionSheetEl.querySelector('#slider-cmp-cloud')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      syncCloudAllSystems(clamp(1 - pct / 100, 0.2, 1.0));
      document.getElementById('val-cmp-cloud').textContent = `${pct}%`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-cmp-wind')?.addEventListener('input', (e) => {
      const w = Number(e.target.value);
      syncWindAllSystems(w);
      document.getElementById('val-cmp-wind').textContent = `${w.toFixed(1)} m/s`;
      syncLiveLabBadges();
      updateActiveViewDynamics(computeSnapshot());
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
      showToast(`تم توجيه المجسّم نحو ${Math.round(opt.azimuth)}° وميل ${Math.round(opt.tilt)}°`);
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

    // Shared Ambient Temp Slider
    sectionSheetEl.querySelector('#slider-tamb')?.addEventListener('input', (e) => {
      const t = Number(e.target.value);
      syncAmbientAllSystems(t);
      document.getElementById('val-tamb').textContent = `${t.toFixed(0)}°C`;
      updateActiveViewDynamics(computeSnapshot());
    });

    // Shared Cloudiness Slider (PTC & PV)
    sectionSheetEl.querySelector('#slider-ptc-cloud')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      syncCloudAllSystems(pct / 100);
      document.getElementById('val-ptc-cloud').textContent = `${pct}%`;
      updateActiveViewDynamics(computeSnapshot());
    });

    if (sys === 'concentrator') {
      sectionSheetEl.querySelector('#slider-ptc-tin')?.addEventListener('input', (e) => {
        s.ptcParams.tIn = Number(e.target.value);
        document.getElementById('val-ptc-tin').textContent = `${s.ptcParams.tIn.toFixed(0)}°C`;
        updateActiveViewDynamics(computeSnapshot());
      });
      sectionSheetEl.querySelector('#slider-ptc-flow')?.addEventListener('input', (e) => {
        s.ptcParams.flowLpm = Number(e.target.value);
        document.getElementById('val-ptc-flow').textContent = `${s.ptcParams.flowLpm.toFixed(1)} L/min`;
        updateActiveViewDynamics(computeSnapshot());
      });
    } else if (sys === 'pv') {
      sectionSheetEl.querySelector('#slider-pv-wind')?.addEventListener('input', (e) => {
        const w = Number(e.target.value);
        syncWindAllSystems(w);
        document.getElementById('val-pv-wind').textContent = `${w.toFixed(1)} m/s`;
        syncLiveLabBadges();
        updateActiveViewDynamics(computeSnapshot());
      });
      sectionSheetEl.querySelector('#slider-pv-inv')?.addEventListener('input', (e) => {
        s.pvParams.invEta = Number(e.target.value) / 100;
        document.getElementById('val-pv-inv').textContent = `${(s.pvParams.invEta * 100).toFixed(1)}%`;
        updateActiveViewDynamics(computeSnapshot());
      });
    } else {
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
      bindParamSlider('slider-ul', 'ulBase', 'val-ul', (v) => `${v.toFixed(1)} W/m²·K`);
    }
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
  showToast('جارٍ تحديد الموقع تلقائياً (GPS / الشبكة)...');
  try {
    const pos = await requestDeviceGPS();
    applyLocation(pos.lat, pos.lon, pos.tzOffset, true);
    if (store.state.activeView !== 'monitor') rebuildActiveSheet();
    const srcText =
      pos.source === 'gps'
        ? 'عبر GPS الجهاز'
        : pos.source === 'network'
        ? 'عبر الشبكة (لضعف إشارة GPS داخلياً)'
        : 'من آخر موقع محفوظ';
    showToast(`✓ تم تحديد الموقع ${srcText} (${pos.lat.toFixed(2)}°, ${pos.lon.toFixed(2)}°)`);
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

// Wire 3-System Switcher Bar
document.querySelectorAll('#system-switcher .sys-tab[data-sys]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const sys = btn.dataset.sys;
    const wasCompare = store.state.activeView === 'compare';
    if (wasCompare) {
      store.state.activeView = 'monitor';
    }
    store.state.activeSystem = sys;
    store.state.activePopover = null;
    scene3D.setActiveSystem(sys);
    scene3D.resetCameraToFront(store.state.azimuthDeg);
    rebuildActiveSheet();
    syncDrawer();
    const labels = {
      flatplate: 'المجمّع الحراري المسطّح (Flat Plate)',
      concentrator: 'المجمّع الشمسي المركّز (Parabolic Trough PTC)',
      pv: 'النظام الكهروضوئي (60 خلية — PV System)'
    };
    showToast(`تم التبديل إلى: ${labels[sys]}`);
  });
});

document.getElementById('btn-sys-compare')?.addEventListener('click', () => {
  if (store.state.activeView === 'compare') {
    store.setView('monitor');
  } else {
    store.setView('compare');
  }
});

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

document.getElementById('btn-tool-zoom-in').addEventListener('click', () => scene3D.zoomBy(0.76));
document.getElementById('btn-tool-zoom-out').addEventListener('click', () => scene3D.zoomBy(1.32));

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
  const nextW = store.state.params.windSpeed > 6 ? 1.5 : 10.5;
  syncWindAllSystems(nextW);
  store.state.liveLab.micBlowing = nextW > 3;
  syncLiveLabBadges();
});
document.getElementById('slider-livelab-wind').addEventListener('input', (e) => {
  const w = Number(e.target.value);
  syncWindAllSystems(w);
  store.state.liveLab.micBlowing = w > 3;
  syncLiveLabBadges();
});

document.getElementById('btn-livelab-sim-preset').addEventListener('click', () => {
  const s = store.state;
  const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
  s.tiltDeg = opt.tilt;
  s.azimuthDeg = opt.azimuth;
  s.liveLab.camState = 'flash';
  s.liveLab.irradiance = 1580;
  syncWindAllSystems(5.5);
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
  if (reason === 'view' || reason === 'system') {
    rebuildActiveSheet();
  }
});

// Initial UI Sync
syncHeaderAndLanding();
syncLiveLabBadges();
syncDrawer();
syncSecretAssistant();

// Main Silky-Smooth 60fps Render Loop with 20Hz Thermal Solver Stepping for Active System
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

  // Step active 2D transient thermal solver at smooth 20Hz
  thermalAccum += dt;
  let thermalDirty = false;
  if (thermalAccum >= 0.05) {
    if (s.activeSystem === 'flatplate') {
      solver.step(thermalAccum, perf, s.params, s.faults, 4);
    } else if (s.activeSystem === 'concentrator') {
      ptcSolver.step(thermalAccum, computed.ptcEval.actual, s.ptcParams, s.ptcFaults);
    } else if (s.activeSystem === 'pv') {
      pvSolver.step(thermalAccum, computed.pvEval.actual, s.pvParams, s.pvFaults);
    }
    thermalAccum = 0;
    thermalDirty = true;
  }

  const frameOut = scene3D.renderFrame({
    activeSystem: s.activeSystem,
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
    ptcSolver,
    ptcPerf: computed.ptcEval.actual,
    ptcFaults: s.ptcFaults,
    pvSolver,
    pvPerf: computed.pvEval.actual,
    pvFaults: s.pvFaults,
    glassOpacity: s.glassOpacity,
    explode: s.explode,
    flirEnabled: s.flirEnabled,
    flirSplit: s.flirSplit,
    liveLabActive: s.liveLabOpen,
    liveIrradiance: s.liveLab.irradiance,
    thermalDirty
  });

  // Update floating 3D Touch Thermal Probe pin for the active system
  const probePin = document.getElementById('thermal-probe-pin');
  if (frameOut.probeScreen && frameOut.probeScreen.visible && frameOut.probeUV) {
    let tempC = 0;
    let zone = '';
    if (s.activeSystem === 'flatplate') {
      const sample = solver.sampleAt(frameOut.probeUV.u, frameOut.probeUV.v, frameOut.probeHitName);
      tempC = sample.tempC;
      zone = sample.zone;
    } else if (s.activeSystem === 'concentrator') {
      const sample = ptcSolver.sampleAt(frameOut.probeUV.u, frameOut.probeUV.v, frameOut.probeHitName);
      tempC = sample.tempC;
      zone = sample.component;
    } else {
      const sample = pvSolver.sampleAt(frameOut.probeUV.u, frameOut.probeUV.v, computed.pvEval.actual);
      tempC = sample.tempC;
      zone = sample.component;
    }
    probePin.style.left = `${frameOut.probeScreen.x}px`;
    probePin.style.top = `${frameOut.probeScreen.y}px`;
    probePin.classList.add('visible');
    document.getElementById('probe-temp').textContent = `${tempC.toFixed(1)}°C`;
    document.getElementById('probe-zone').textContent = zone;
  } else {
    probePin.classList.remove('visible');
  }

  // Record & render Live SCADA Oscilloscope when Live Lab is open
  if (s.liveLabOpen) {
    const chTemp =
      s.activeSystem === 'concentrator'
        ? ptcSolver.temp[4 * ptcSolver.nx + (ptcSolver.nx - 1)] * 0.45
        : s.activeSystem === 'pv'
        ? pvSolver.maxCellTemp
        : solver.liveOutletTemp;
    scada.pushSample(now, {
      gtTotal: computed.effectiveGT,
      tOutlet: chTemp,
      tPlate: s.activeSystem === 'pv' ? computed.pvEval.actual.tCellNominal : solver.meanPlateTemp,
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
