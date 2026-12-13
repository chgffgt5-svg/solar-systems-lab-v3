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
import {
  computeSystemSizing,
  evaluateFieldAudit,
  evaluateMaintenanceDecision,
  evaluateSiteSuitability,
  buildHourlyScheduleCsv,
  buildAuditLogCsv
} from './physics/engineeringTools.js';
import {
  evaluateInstantShading,
  computeWinterWindowSafePitch,
  computeAnnualHeatmap12x24,
  computePitchOptimizationCurve,
  computeFourSeasonAudit,
  computePositiveShadeBenefit,
  computeObstacleIsolatedLoss,
  computeFullDayShadowScan
} from './physics/shadingStudio.js';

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
  drawThreeSystemComparisonChart,
  drawRowPitchSchematic,
  drawCashflow25YrChart
} from './charts/charts.js';
import { drawPvIvPvChart } from './charts/pvCurves.js';
import {
  drawAnnualHeatmap12x24,
  drawHorizonObstructionChart,
  drawGcrTradeoffChart,
  drawShadingIvPreview
} from './charts/shadingCharts.js';
import { ScadaOscilloscope } from './charts/scada.js';
import { renderEnergySankey } from './charts/sankey.js';

import { AppStore, getTodayDayOfYear } from './state/store.js';
import { renderDrawerContent } from './ui/drawer.js';
import {
  buildAppShellHTML,
  renderSectionSheet,
  renderChartsModalHTML,
  renderBenchStageHud
} from './ui/panels.js';
import { renderLabReport } from './ui/report.js';
import {
  renderSecretPill,
  renderSecretPopupModal,
  resolveGuideKeyFromElement
} from './ui/secretGuide.js';
import {
  buildPresetSiteRoof,
  evaluateRoofThreeSystemBenchmark
} from './physics/sitePlanner.js';
import { RoofMapController } from './ui/roofMapModal.js';

// Register Offline PWA Service Worker scoped to Vite BASE_URL
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/solar-systems-lab-v3/';
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  });
}

const appEl = document.getElementById('app');
appEl.innerHTML = buildAppShellHTML();

const store = new AppStore();
if (!store.state.siteRoof) {
  store.state.siteRoof = buildPresetSiteRoof('engineering_tripoli');
}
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
const kpiFormulaPopoverEl = document.getElementById('kpi-formula-popover');
const scenariosBackdropEl = document.getElementById('scenarios-backdrop');
const scenariosPopoverEl = document.getElementById('popover-scenarios');
const chartsModalBackdropEl = document.getElementById('charts-modal-backdrop');
const chartsModalEl = document.getElementById('charts-modal');
const benchStageHudEl = document.getElementById('bench-stage-hud');
const roofMapBackdropEl = document.getElementById('roof-map-backdrop');
const roofMapModalEl = document.getElementById('roof-map-modal');
const toastEl = document.getElementById('toast-banner');

let roofMapController = null;

function openRoofMapModal() {
  const s = store.state;
  if (!s.siteRoof) s.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  s.roofMapOpen = true;
  s.drawerOpen = false;
  s.scenariosOpen = false;
  roofMapController?.open(s.siteRoof);
}

function closeRoofMapModal() {
  store.state.roofMapOpen = false;
  roofMapController?.close();
}

function applyRoofSiteSelection(siteSnapshot, { showMessage = true } = {}) {
  if (!siteSnapshot) return;
  const s = store.state;
  s.siteRoof = siteSnapshot;
  s.lat = siteSnapshot.lat;
  s.lon = siteSnapshot.lon;
  s.tzOffset = siteSnapshot.tzOffset ?? inferTimezoneFromLon(siteSnapshot.lon);

  const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
  s.tiltDeg = opt.tilt;
  s.azimuthDeg = siteSnapshot.metrics?.roofAzimuthDeg ?? opt.azimuth;

  if (siteSnapshot.climate) {
    const cf = clamp(siteSnapshot.climate.cloudFactor ?? 0.94, 0.25, 1.0);
    const tAmb = clamp(siteSnapshot.climate.tAmb ?? 27, -5, 50);
    const wind = clamp(siteSnapshot.climate.windSpeed ?? 3.0, 0.2, 16);
    s.params.tAmb = tAmb;
    s.ptcParams.tAmb = tAmb;
    s.pvParams.tAmb = tAmb;
    s.params.windSpeed = wind;
    s.ptcParams.windSpeed = wind;
    s.pvParams.windMs = wind;
    s.params.cloudFactor = cf;
    s.ptcParams.cloudFactor = cf;
    s.pvParams.cloudFactor = cf;
  }

  s.shading.roofAreaM2 = clamp(Math.round(siteSnapshot.metrics?.areaM2 || 150), 40, 2000);
  if (siteSnapshot.obstacleMetrics?.hasShadowImpact) {
    s.shading.obstacleType = 'building';
    s.shading.obstacleHeightM = siteSnapshot.obstacleMetrics.shadingHeightM;
    s.shading.obstacleDistM = siteSnapshot.obstacleMetrics.shadingDistM;
    s.shading.obstacleAzDeg = siteSnapshot.obstacleMetrics.azimuthDeg;
  } else if (!siteSnapshot.obstaclePin) {
    s.shading.obstacleType = 'none';
  }

  store.notify('location');
  if (typeof scene3D !== 'undefined' && scene3D) {
    scene3D._sceneDirty = true;
  }
  if (showMessage) {
    showToast(`✓ تم تطبيق السطح (${Math.round(s.shading.roofAreaM2)} m²) ومناخ الموقع على المنظومة`);
  }
}

function startRoofBenchmark(optionalSiteSnapshot = null) {
  if (optionalSiteSnapshot) {
    applyRoofSiteSelection(optionalSiteSnapshot, { showMessage: false });
  }
  const s = store.state;
  if (!s.siteRoof) s.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  s.shading.scanningDay = false;

  const snap = computeSnapshot(true);
  const safPct = snap.shadingData?.heatmap?.safPct ?? 95;
  const roof = s.siteRoof;
  const res = evaluateRoofThreeSystemBenchmark({
    lat: s.lat,
    lon: s.lon,
    roofAreaM2: roof.metrics?.areaM2 || s.shading.roofAreaM2 || 150,
    usableAreaM2: roof.metrics?.usableAreaM2 || (s.shading.roofAreaM2 || 150) * 0.78,
    lengthM: roof.metrics?.lengthM || 15,
    widthM: roof.metrics?.widthM || 10,
    roofAzimuthDeg: roof.metrics?.roofAzimuthDeg ?? s.azimuthDeg,
    roofHeightM: roof.roofHeightM ?? 12,
    safPct,
    tAmb: s.params.tAmb,
    windSpeed: s.params.windSpeed,
    cloudFactor: s.ptcParams.cloudFactor ?? 0.94,
    tariffUsd: s.sizing.tariffUsd,
    fuelPriceUsd: s.sizing.fuelPriceUsd,
    label: roof.label
  });

  if (s.activeView !== 'compare') {
    store.setView('compare');
  }
  s.benchmark = {
    running: true,
    progress: 0,
    phase: 'flatplate',
    result: res
  };
  if (s.activeSystem !== 'flatplate') {
    store.setSystem('flatplate');
  }
  if (typeof scene3D !== 'undefined' && scene3D) {
    scene3D.setShadingMode(false);
    scene3D.setActiveSystem('flatplate');
    scene3D.resetCameraToFront(s.azimuthDeg);
    scene3D._sceneDirty = true;
  }
  renderBenchStageHud(benchStageHudEl, s);
  rebuildActiveSheet();
}

function finishRoofBenchmark() {
  const s = store.state;
  const res = s.benchmark?.result;
  const winnerId = res?.winnerId || 'pv';
  s.benchmark = {
    running: false,
    progress: 100,
    phase: 'done',
    result: res || null
  };
  if (s.activeSystem !== winnerId) {
    store.setSystem(winnerId);
  }
  if (typeof scene3D !== 'undefined' && scene3D) {
    scene3D.setShadingMode(false);
    scene3D.setActiveSystem(winnerId);
    scene3D.resetCameraToFront(s.azimuthDeg);
    scene3D._sceneDirty = true;
  }
  renderBenchStageHud(benchStageHudEl, s);
  rebuildActiveSheet();
  if (res?.winner) {
    showToast(`🏆 اكتمل الفحص (100%): النظام الأنسب لسطحك هو ${res.winner.nameAr}`);
  }
}

roofMapController = new RoofMapController({
  modalEl: roofMapModalEl,
  backdropEl: roofMapBackdropEl,
  onClose: closeRoofMapModal,
  onConfirmCompare: (siteSnap) => {
    closeRoofMapModal();
    startRoofBenchmark(siteSnap);
  },
  onConfirmShading: (siteSnap) => {
    closeRoofMapModal();
    applyRoofSiteSelection(siteSnap, { showMessage: false });
    store.state.shading.subTab = siteSnap.obstacleMetrics?.hasShadowImpact ? 'obstacles' : 'rows';
    store.setView('shading');
    showToast(`⛅ تم نقل السطح (${Math.round(siteSnap.metrics?.areaM2 || 140)} m²) لاستوديو التظليل 3D`);
  }
});

document.getElementById('btn-open-roof-map')?.addEventListener('click', openRoofMapModal);
benchStageHudEl?.addEventListener('click', (e) => {
  if (e.target.closest('#btn-bench-hud-skip')) {
    finishRoofBenchmark();
  }
});
sectionSheetEl.addEventListener('click', (e) => {
  if (e.target.closest('#btn-sh-open-map, #btn-cmp-open-map')) {
    openRoofMapModal();
  } else if (e.target.closest('#btn-cmp-run-bench, #btn-sh-run-bench')) {
    startRoofBenchmark();
  } else if (e.target.closest('#btn-bench-skip')) {
    finishRoofBenchmark();
  } else if (e.target.closest('#btn-bench-to-shading')) {
    const s = store.state;
    if (s.siteRoof) applyRoofSiteSelection(s.siteRoof, { showMessage: false });
    s.shading.subTab = s.siteRoof?.obstacleMetrics?.hasShadowImpact ? 'obstacles' : 'rows';
    store.setView('shading');
  } else if (e.target.closest('#btn-bench-to-sizing')) {
    const winnerId = store.state.benchmark?.result?.winnerId || store.state.activeSystem;
    if (store.state.activeSystem !== winnerId) {
      store.setSystem(winnerId);
    }
    store.setView('sizing');
  }
});

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

function downloadCsvFile(filename, csvContent) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`✓ تم تصدير ملف Excel بنجاح (${filename})`);
}

function trigger24hCsvDownload() {
  const s = store.state;
  const snap = computeSnapshot(true);
  const csv = buildHourlyScheduleCsv({
    activeSystem: s.activeSystem,
    state: s,
    daily: snap.daily,
    ptcDaily: snap.ptcDaily,
    pvDaily: snap.pvDaily
  });
  downloadCsvFile(`solar-${s.activeSystem}-24h-data.csv`, csv);
}

function drawActiveChartsModal(computed) {
  const s = store.state;
  if (!s.chartsModalOpen) return;

  if (s.activeView === 'shading' && computed.shadingData) {
    const cHm = document.getElementById('modal-sh-heatmap');
    const cHz = document.getElementById('modal-sh-horizon');
    const cTr = document.getElementById('modal-sh-tradeoff');
    if (cHm) drawAnnualHeatmap12x24(cHm, computed.shadingData.heatmap, s.dayOfYear, s.civilHour);
    if (cHz) drawHorizonObstructionChart(cHz, { lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, cfg: s.shading });
    if (cTr) drawGcrTradeoffChart(cTr, computed.shadingData.optCurve, s.shading.pitchM);
    return;
  }

  const sys = s.activeSystem;

  const cDaily = document.getElementById('modal-chart-daily');
  const cPrimary = document.getElementById('modal-chart-primary');
  const sankeyEl = document.getElementById('modal-sankey');

  if (sys === 'concentrator') {
    const pDaily = getPtcDailyCached(s);
    if (cDaily) {
      drawSystemDailyChart(cDaily, {
        hours: pDaily.hours,
        actualW: pDaily.qUsefulW,
        idealW: pDaily.qIdealW,
        irrArr: pDaily.dniArr
      }, s.civilHour, { accent: '#f59e0b', fill: 'rgba(245, 158, 11, 0.25)', labelActual: 'قدرة المركّز Q_u', labelIrr: 'الإشعاع المباشر DNI' });
    }
    if (cPrimary) drawPtcEfficiencyChart(cPrimary, computed.ptcEval.actual, computed.ptcEval.ideal);
    renderEnergySankey(sankeyEl, computed.ptcEval.actual, 'concentrator');
  } else if (sys === 'pv') {
    const pDaily = getPvDailyCached(s);
    if (cPrimary) drawPvIvPvChart(cPrimary, computed.pvEval.actual, computed.pvEval.ideal);
    if (cDaily) {
      drawSystemDailyChart(cDaily, {
        hours: pDaily.hours,
        actualW: pDaily.pAcW,
        idealW: pDaily.pIdealW,
        irrArr: pDaily.gtArr
      }, s.civilHour, { accent: '#22c55e', fill: 'rgba(34, 197, 94, 0.24)', minScale: 450, labelActual: 'القدرة الكهربائية P_ac', labelIrr: 'الإشعاع الساقط G_T' });
    }
    renderEnergySankey(sankeyEl, computed.pvEval.actual, 'pv');
  } else {
    const daily = getDailyCached(s);
    if (cDaily) drawDailyYieldChart(cDaily, daily, s.civilHour);
    if (cPrimary) drawAshraeChart(cPrimary, computed.twin);
    renderEnergySankey(sankeyEl, computed.twin.actual, 'flatplate');
  }
}

function openChartsModal() {
  store.state.chartsModalOpen = true;
  const computed = computeSnapshot(true);
  renderChartsModalHTML(chartsModalEl, store.state, computed);
  chartsModalBackdropEl.classList.add('open');
  chartsModalEl.classList.add('open');

  chartsModalEl.querySelector('#btn-close-charts-modal')?.addEventListener('click', closeChartsModal);
  chartsModalEl.querySelector('#btn-modal-export-csv')?.addEventListener('click', trigger24hCsvDownload);
  // Draw after layout transition settles so canvas gets full CSS width
  requestAnimationFrame(() => drawActiveChartsModal(computed));
}

function closeChartsModal() {
  store.state.chartsModalOpen = false;
  chartsModalBackdropEl.classList.remove('open');
  chartsModalEl.classList.remove('open');
}

chartsModalBackdropEl.addEventListener('click', closeChartsModal);
document.getElementById('btn-open-charts-modal')?.addEventListener('click', openChartsModal);

// Helpers to keep shared environmental parameters synchronized across all 3 systems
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
    if (s.pvFaults.shadingPreset !== 'custom') set.clear();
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
  if (!s.freeCompass) s.azimuthDeg = equatorAzimuth(s.lat);
  s.liveLab.tiltLocked = false;
  s.liveLab.tiltErrorDeg = 0;
  syncLiveLabBadges();
  if (notify) showToast(`تم إيقاف الميل والعودة للزاوية المثالية (${opt.tilt.toFixed(1)}°)`);
}

// Hardware Sensors
const orientationSensor = new OrientationSensorController({
  onUpdate: (data) => {
    const s = store.state;
    if (!s.liveLabOpen) return;
    if (s.activeSystem === 'concentrator') {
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
        ? `✓ تمت معايرة الإضاءة المحيطة (${info.meanLuma} لومن | بؤرة ${info.satPct}%)`
        : '✓ تمت معايرة الخط الأساسي للإضاءة المحيطة'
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

// High-Performance Memoized Caches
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
    s.lat.toFixed(2), s.lon.toFixed(2), s.tzOffset, s.dayOfYear, s.tiltDeg.toFixed(1), Math.round(s.azimuthDeg),
    p.area.toFixed(2), p.massFlow.toFixed(4), p.tInlet.toFixed(1), p.tAmbient.toFixed(1), p.ulBase.toFixed(2), p.windSpeed.toFixed(1),
    f.pumpFail, f.uConfig, f.dust, f.dustLevel.toFixed(2), f.blockedTube, f.blockedIndex
  ].join('|');
  if (key !== cachedDailyKey || !cachedDaily) {
    cachedDailyKey = key;
    cachedDaily = computeDailyPerformance({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear,
      tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, params: s.params, faults: s.faults
    });
  }
  return cachedDaily;
}

function getPtcDailyCached(s) {
  const p = s.ptcParams;
  const f = s.ptcFaults;
  const key = [
    s.lat.toFixed(2), s.lon.toFixed(2), s.tzOffset, s.dayOfYear,
    p.tIn, p.tAmb, p.flowLpm, p.windMs.toFixed(1), p.cloudFactor.toFixed(2),
    f.trackingErrorDeg.toFixed(1), f.vacuumLoss, f.mirrorDust, f.htfPumpFail
  ].join('|');
  if (key !== cachedPtcDailyKey || !cachedPtcDaily) {
    cachedPtcDailyKey = key;
    cachedPtcDaily = computePtcDailyPerformance({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, params: p, faults: f
    });
  }
  return cachedPtcDaily;
}

function getPvDailyCached(s) {
  const p = s.pvParams;
  const f = s.pvFaults;
  const key = [
    s.lat.toFixed(2), s.lon.toFixed(2), s.tzOffset, s.dayOfYear, s.tiltDeg.toFixed(1), Math.round(s.azimuthDeg),
    p.tAmb, p.windMs.toFixed(1), p.invEta.toFixed(3), p.cloudFactor.toFixed(2),
    f.shadingPreset, (f.shadedCells || []).join(','), f.bypassDiodeFail, f.soiling, f.poorVentilation
  ].join('|');
  if (key !== cachedPvDailyKey || !cachedPvDaily) {
    cachedPvDailyKey = key;
    cachedPvDaily = computePvDailyPerformance({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear,
      tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, params: p, faults: f
    });
  }
  return cachedPvDaily;
}

function computeExpectedAtMeasuredIrr(s, measuredIrr) {
  const irrVal = Math.max(10, measuredIrr || 800);
  if (s.activeSystem === 'concentrator') {
    return evaluatePtcWithReference({
      dni: irrVal,
      sun: { E: 0, N: -0.1, U: 0.99, altitudeDeg: 84, azimuthDeg: 180 },
      params: s.ptcParams,
      faults: s.ptcFaults,
      useDirectOverride: true,
      overrideIrradiance: irrVal
    }).ideal.qUseful;
  }
  if (s.activeSystem === 'pv') {
    return evaluatePvWithReference({
      gtTotal: irrVal,
      kTauAlpha: 0.98,
      params: s.pvParams,
      faults: s.pvFaults
    }).ideal.pAc;
  }
  return evaluateTwinAndDiagnostics({
    gtTotal: irrVal,
    kTauAlpha: 0.98,
    params: s.params,
    faults: s.faults
  }).ideal.qUseful;
}

let cachedAnalyticsKey = '';
let cachedAnalytics = null;

// Unified Snapshot Computing All 3 Systems + Sizing & Audit Metrics
function computeSnapshot(includeDaily = false) {
  const s = store.state;
  const cloudFactor = s.ptcParams.cloudFactor ?? 1.0;

  const irr = computeTiltedIrradiance({
    lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: s.civilHour,
    tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cloudFactor
  });

  const effectiveGT = s.liveLabOpen ? s.liveLab.irradiance : irr.gtTotal;
  const effectiveKTau = s.liveLabOpen ? 0.96 : irr.kTauAlpha;

  const twin = evaluateTwinAndDiagnostics({
    gtTotal: effectiveGT, kTauAlpha: effectiveKTau, params: s.params, faults: s.faults
  });

  const ptcEval = evaluatePtcWithReference({
    dni: irr.dni, sun: irr.sun, params: s.ptcParams, faults: s.ptcFaults,
    useDirectOverride: s.liveLabOpen, overrideIrradiance: s.liveLabOpen ? s.liveLab.irradiance : null
  });

  const pvEval = evaluatePvWithReference({
    gtTotal: effectiveGT, kTauAlpha: effectiveKTau, params: s.pvParams, faults: s.pvFaults
  });

  const compareMetrics = {
    fpc: { powerW: twin.actual.qUseful, powerPerM2: twin.actual.qUseful / Math.max(0.1, s.params.area), etaPct: twin.actual.efficiency * 100, tempC: twin.actual.tOutlet },
    ptc: { powerW: ptcEval.actual.qUseful, powerPerM2: ptcEval.actual.qUseful / Math.max(0.1, ptcEval.actual.areaAperture), etaPct: ptcEval.actual.eta * 100, tempC: ptcEval.actual.tOut },
    pv: { powerW: pvEval.actual.pAc, powerPerM2: pvEval.actual.pAc / Math.max(0.1, s.pvParams.area), etaPct: pvEval.actual.etaAc * 100, tempC: pvEval.actual.tCellNominal }
  };

  const sunEvents = includeDaily ? getSunEventsCached(s) : cachedSunEvents || getSunEventsCached(s);
  const daily = includeDaily ? getDailyCached(s) : cachedDaily;
  const ptcDaily = includeDaily ? getPtcDailyCached(s) : cachedPtcDaily;
  const pvDaily = includeDaily ? getPvDailyCached(s) : cachedPvDaily;

  const unitKwh =
    s.activeSystem === 'concentrator'
      ? (ptcDaily?.totalKwh || 22)
      : s.activeSystem === 'pv'
      ? (pvDaily?.totalKwh || 1.9)
      : (daily?.dailyEnergyKwh || 7.2);
  const demandVal =
    s.activeSystem === 'concentrator'
      ? s.sizing.ptcLoadKw
      : s.activeSystem === 'pv'
      ? s.sizing.pvDemandKwh
      : s.sizing.fpcLiters;

  if (!s.audit.measuredInitialized) {
    const expectedInit = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
    s.audit.measuredOut = Math.round(expectedInit * 0.94);
    s.audit.measuredInitialized = true;
  }

  const analyticsKey = [
    s.activeSystem,
    s.lat.toFixed(2),
    s.lon.toFixed(2),
    s.dayOfYear,
    s.tiltDeg.toFixed(1),
    s.azimuthDeg.toFixed(1),
    cloudFactor.toFixed(2),
    s.params.windSpeed.toFixed(1),
    s.params.tAmbient.toFixed(1),
    unitKwh.toFixed(2),
    demandVal,
    s.sizing.tariffUsd,
    s.sizing.fuelPriceUsd,
    s.sizing.autonomyDays,
    s.audit.measuredIrr,
    s.audit.measuredOut,
    s.audit.logs.length,
    s.audit.measuredInitialized ? 1 : 0,
    Math.round(compareMetrics.fpc.powerW),
    Math.round(compareMetrics.ptc.powerW),
    Math.round(compareMetrics.pv.powerW)
  ].join('|');

  if (analyticsKey !== cachedAnalyticsKey || !cachedAnalytics) {
    cachedAnalyticsKey = analyticsKey;
    const sizingRes = computeSystemSizing({
      activeSystem: s.activeSystem,
      lat: s.lat,
      tiltDeg: s.tiltDeg,
      dailyKwhPerUnit: unitKwh,
      demandValue: demandVal,
      tariffUsd: s.sizing.tariffUsd,
      fuelPriceUsd: s.sizing.fuelPriceUsd,
      autonomyDays: s.sizing.autonomyDays
    });

    const expectedAtMeas = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
    const auditRes = evaluateFieldAudit({
      measuredValue: s.audit.measuredOut,
      expectedValue: expectedAtMeas,
      logs: s.audit.logs
    });
    const maintenanceDecision = evaluateMaintenanceDecision({
      activeSystem: s.activeSystem,
      prPct: auditRes.prPct,
      expectedW: expectedAtMeas,
      measuredW: s.audit.measuredOut,
      systemUnits: sizingRes.primaryCount,
      tariffUsd: s.sizing.tariffUsd
    });
    const siteSuitability = evaluateSiteSuitability({
      lat: s.lat,
      lon: s.lon,
      cloudFactor,
      windSpeed: s.params.windSpeed,
      tAmb: s.params.tAmbient,
      compareMetrics
    });

    // Orientation Penalty (%) relative to optimal tilt/azimuth
    const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
    const irrOpt = computeTiltedIrradiance({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: 12.2,
      tiltDeg: opt.tilt, azimuthDeg: opt.azimuth, cloudFactor
    });
    const irrCur = computeTiltedIrradiance({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: 12.2,
      tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cloudFactor
    });
    const orientLossPct = irrOpt.gtTotal > 20 ? clamp(((irrOpt.gtTotal - irrCur.gtTotal) / irrOpt.gtTotal) * 100, 0, 85) : 0;

    cachedAnalytics = { sizingRes, auditRes, maintenanceDecision, siteSuitability, orientLossPct };
  }

  const { sizingRes, auditRes, maintenanceDecision, siteSuitability, orientLossPct } = cachedAnalytics;

  let shadingData = null;
  if (s.activeView === 'shading' || includeDaily) {
    shadingData = getShadingData(s);
  }

  return {
    irr, twin, ptcEval, pvEval, compareMetrics, sunEvents, daily, ptcDaily, pvDaily,
    sizingRes, auditRes, maintenanceDecision, siteSuitability, orientLossPct, shadingData, effectiveGT,
    pvMaxCellTemp: pvSolver.maxCellTemp
  };
}

let cachedShadingAnnualKey = '';
let cachedShadingAnnual = null;

function getShadingData(s) {
  const sh = s.shading;
  const instant = evaluateInstantShading({
    lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: s.civilHour,
    tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
  });

  const annualKey = [
    s.lat.toFixed(2), s.lon.toFixed(2), s.tzOffset, s.tiltDeg.toFixed(1), Math.round(s.azimuthDeg),
    sh.pitchM.toFixed(2), sh.orientationMode, sh.obstacleType, sh.obstacleHeightM.toFixed(1),
    sh.obstacleDistM.toFixed(1), Math.round(sh.obstacleAzDeg)
  ].join('|');

  if (annualKey !== cachedShadingAnnualKey || !cachedShadingAnnual) {
    cachedShadingAnnualKey = annualKey;
    const heatmap = computeAnnualHeatmap12x24({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
    });
    const safePitchWinter = computeWinterWindowSafePitch({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, orientationMode: sh.orientationMode
    });
    const optCurve = computePitchOptimizationCurve({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
    });
    const fourSeasons = computeFourSeasonAudit({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
    });
    const obsLoss = computeObstacleIsolatedLoss({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
    });
    cachedShadingAnnual = { heatmap, safePitchWinter, optCurve, fourSeasons, obsLoss };
  }

  const benefit = computePositiveShadeBenefit({
    lat: s.lat,
    cfg: sh,
    safPct: cachedShadingAnnual.heatmap.safPct
  });

  return {
    instant,
    ...cachedShadingAnnual,
    benefit
  };
}

// Initial warm-start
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
    s.activeView === 'compare' ||
    s.activeView === 'sizing' ||
    s.activeView === 'audit' ||
    s.activeView === 'shading';
  const hasDesktopSheet = s.activeView !== 'monitor';
  const isWideSheet =
    s.activeView === 'report' ||
    s.activeView === 'compare' ||
    s.activeView === 'sizing' ||
    s.activeView === 'audit';
  const mobileSplit = hasInteractiveSheet || (s.liveLabOpen && s.activeView === 'monitor');

  appEl.classList.toggle('split-mobile-panel', mobileSplit);
  appEl.classList.toggle('split-desktop-panel', hasDesktopSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-wide', isWideSheet && !s.panelCompact);
  appEl.classList.toggle('split-desktop-livelab', s.liveLabOpen && s.activeView === 'monitor');
  appEl.classList.toggle('panel-compact', s.panelCompact);

  const key = `${s.activeSystem}_${s.activeView === 'shading'}_${mobileSplit}_${hasDesktopSheet}_${isWideSheet}_${s.liveLabOpen}_${s.panelCompact}`;
  if (reframe || key !== lastSplitKey) {
    lastSplitKey = key;
    window.setTimeout(() => scene3D.resetCameraToFront(store.state.azimuthDeg), 280);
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
    windLabel: 'سرعة الرياح (تُبرّد السيليكون وترفع V_oc والكفاءة)',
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
  const isShading = s.activeView === 'shading';
  const meta = SYSTEM_META[s.activeSystem] || SYSTEM_META.flatplate;

  const hemi = s.lat >= 0 ? 'N' : 'S';
  document.getElementById('gps-label').textContent = `${Math.abs(s.lat).toFixed(1)}°${hemi}`;
  document.getElementById('gps-dot').classList.toggle('live', s.gpsStatus === 'locked');
  document.getElementById('brand-subtitle').textContent = isShading
    ? 'استوديو التظليل والتخطيط الهندسي (Shading Studio)'
    : meta.subtitle;

  const windLbl = document.getElementById('lbl-livelab-wind');
  if (windLbl) windLbl.textContent = meta.windLabel;

  document.querySelectorAll('#system-switcher .sys-tab[data-sys]').forEach((b) => {
    b.classList.toggle('active', !isShading && b.dataset.sys === s.activeSystem);
  });
  document.getElementById('btn-sys-shading')?.classList.toggle('active', isShading);
  document.getElementById('btn-open-charts-modal')?.classList.toggle('active', s.chartsModalOpen);

  const shadingKpis = [
    { lbl: 'الوصول السنوي', sym: 'SAF', unit: '%' },
    { lbl: 'الفقد الكهربائي', sym: 'Loss', unit: '%' },
    { lbl: 'التغطية الأرضية', sym: 'GCR', unit: '%' },
    { lbl: 'العائد المزدوج', sym: 'Dual', unit: '$/yr' }
  ];
  const ids = ['temp', 'power', 'eff', 'irr'];
  ids.forEach((id, idx) => {
    const k = isShading ? shadingKpis[idx] : meta.kpis[idx];
    document.getElementById(`kpi-lbl-${id}`).textContent = k.lbl;
    document.getElementById(`kpi-sym-${id}`).innerHTML = k.sym;
    document.getElementById(`kpi-unit-${id}`).textContent = k.unit;
  });

  // Sync Persistent Sun Control Pill
  const hidePill = s.activeView === 'ar' || s.activeView === 'report' || s.liveLabOpen;
  appEl.classList.toggle('hide-sun-pill', hidePill);
  const btnPlay = document.getElementById('btn-pill-play');
  if (btnPlay) {
    btnPlay.textContent = s.playing24h ? '⏸' : '▶';
    btnPlay.classList.toggle('playing', s.playing24h);
  }
  const pillSlider = document.getElementById('slider-pill-hour');
  if (pillSlider && document.activeElement !== pillSlider) {
    pillSlider.value = clamp(s.civilHour, 5.5, 18.5);
  }
  const pillClock = document.getElementById('val-pill-hour');
  if (pillClock) pillClock.textContent = formatHoursToClock(s.civilHour);
  const btnSeason = document.getElementById('btn-pill-season');
  if (btnSeason) {
    if (s.dayOfYear >= 135 && s.dayOfYear <= 215) btnSeason.textContent = '☀ صيف';
    else if (s.dayOfYear >= 315 || s.dayOfYear <= 45) btnSeason.textContent = '❄ شتاء';
    else btnSeason.textContent = '◐ اعتدال';
  }

  // Sync Scenarios & KPI Formula Popover
  scenariosBackdropEl?.classList.toggle('open', s.scenariosOpen);
  scenariosPopoverEl?.classList.toggle('open', s.scenariosOpen);
  kpiFormulaPopoverEl?.classList.toggle('open', Boolean(s.activeKpiFormula));
  document.querySelectorAll('.kpi-card').forEach((card) => {
    card.classList.toggle('formula-active', s.activeKpiFormula === card.dataset.kpi);
  });

  const tray = document.getElementById('livelab-tray');
  tray.classList.toggle('open', s.liveLabOpen && s.activeView === 'monitor');
  tray.classList.toggle('compact', s.panelCompact && s.liveLabOpen);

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

  if (typeof scene3D !== 'undefined') scene3D._sceneDirty = true;
  syncSplitViewport();
}

function updateKpiFormulaPopover(computed) {
  const s = store.state;
  const key = s.activeKpiFormula;
  if (!key || !kpiFormulaPopoverEl) return;

  const titleEl = document.getElementById('kpi-formula-title');
  const eqEl = document.getElementById('kpi-formula-eq');
  const liveEl = document.getElementById('kpi-formula-live');
  if (!titleEl || !eqEl || !liveEl) return;

  let title = '';
  let eq = '';
  let live = '';

  if (s.activeView === 'shading' && computed.shadingData) {
    const sd = computed.shadingData;
    const L = s.shading.orientationMode === 'landscape' ? 1.06 : 1.81;
    if (key === 'temp') {
      title = 'معادلة معامل الوصول الشمسي السنوي (SAF)';
      eq = 'SAF = [Σ(W_i · (1 - Loss_i)) / Σ(W_i)] × 100%';
      live = `SAF = ${sd.heatmap.safPct.toFixed(1)}% | ساعات التظليل = ${sd.heatmap.shadedHoursYr} h/yr`;
    } else if (key === 'power') {
      title = 'فقد التظليل الكهربائي (توجيه + دايود التمرير)';
      eq = 'Loss_elec = f(f_geom, Portrait | Landscape | Half-Cut)';
      live = `ظل هندسي = ${Math.round(sd.instant.totalGeom * 100)}% ⇒ فقد كهربائي = -${Math.round(sd.instant.arrayElecLoss * 100)}% (${s.shading.orientationMode})`;
    } else if (key === 'eff') {
      title = 'نسبة التغطية الأرضية (GCR)';
      eq = 'GCR = (L_chord / D_pitch) × 100%';
      live = `GCR = (${L.toFixed(2)} m / ${s.shading.pitchM.toFixed(2)} m) × 100 = ${sd.instant.gcrPct.toFixed(0)}%`;
    } else {
      title = 'العائد المزدوج السنوي (الطاقة + ميزة الظل)';
      eq = 'Dual = (E_solar + E_bonus) × Tariff + Water_saved';
      live = `${Math.round(sd.benefit.solarGenKwhYr)} + ${Math.round(sd.benefit.bonusKwhYr)} kWh ⇒ $${Math.round(sd.benefit.totalBenefitUsdYr)}/yr`;
    }
  } else if (s.activeSystem === 'concentrator') {
    const a = computed.ptcEval.actual;
    if (key === 'temp') {
      title = 'حرارة خروج الزيت الحراري (PTC)';
      eq = 'T_out = T_in + Q_u / (ṁ · c_p)';
      live = `T_out = ${a.tIn.toFixed(0)} + ${Math.round(a.qUseful)} / (${a.mDot.toFixed(3)} · 2150) = ${a.tOut.toFixed(1)} °C`;
    } else if (key === 'power') {
      title = 'معادلة Duffie & Beckman للمجمّع المركّز';
      eq = 'Q_u = F_R · [DNI · A_a · η_o - A_r · U_L · (T_in - T_a)]';
      live = `η_o = ${(a.etaOptical * 100).toFixed(1)}%, γ = ${a.gamma.toFixed(2)}, U_L = ${a.ulReceiver.toFixed(1)} ⇒ Q_u = ${Math.round(a.qUseful)} W`;
    } else if (key === 'eff') {
      title = 'كفاءة التحويل الحراري للمركّز (η)';
      eq = 'η = Q_u / (DNI · A_a · cosθ_i)';
      live = `η = ${Math.round(a.qUseful)} W / ${Math.round(a.qIncident)} W = ${(a.eta * 100).toFixed(1)}%`;
    } else {
      title = 'الإشعاع الشمسي المباشر الساقط (DNI)';
      eq = 'DNI_eff = DNI_clear · cloudFactor  |  C = A_a / A_r';
      live = `DNI = ${Math.round(a.dniEff)} W/m² | نسبة التركيز C = ${a.concentrationRatio.toFixed(1)}×`;
    }
  } else if (s.activeSystem === 'pv') {
    const a = computed.pvEval.actual;
    if (key === 'temp') {
      title = 'معادلة Faiman لحرارة الخلايا (تبريد الرياح)';
      eq = 'T_cell = T_a + G_eff / (U_0 + U_1 · v_wind)';
      live = `T_cell = ${s.pvParams.tAmb.toFixed(0)} + ${Math.round(a.gEff)} / (25 + 6.84·${s.pvParams.windMs.toFixed(1)}) = ${a.tCellNominal.toFixed(1)} °C`;
    } else if (key === 'power') {
      title = 'قدرة التيار المتردد للنظام الكهروضوئي (AC)';
      eq = 'P_ac = η_inv · (V_mp · I_mp)';
      live = `P_ac = ${(s.pvParams.invEta * 100).toFixed(1)}% × (${a.vMp.toFixed(1)}V · ${a.iMp.toFixed(2)}A) = ${Math.round(a.pAc)} W`;
    } else if (key === 'eff') {
      title = 'كفاءة التحويل الكهروضوئي (η_ac)';
      eq = 'η_ac = P_ac / (G_T · A_pv)';
      live = `η_ac = ${Math.round(a.pAc)} W / (${Math.round(computed.effectiveGT)} · ${s.pvParams.area}) = ${(a.etaAc * 100).toFixed(1)}%`;
    } else {
      title = 'الإشعاع الفعّال الساقط على الخلايا (G_eff)';
      eq = 'G_eff = G_T · K_τα · τ_dust';
      live = `G_T = ${Math.round(computed.effectiveGT)} W/m² ⇒ G_eff = ${Math.round(a.gEff)} W/m²`;
    }
  } else {
    const act = computed.twin.actual;
    const p = s.params;
    if (key === 'temp') {
      title = 'حرارة خروج الماء من المجمّع المسطّح';
      eq = 'T_out = T_fi + Q_u / (ṁ · c_p)';
      live = `T_out = ${p.tInlet.toFixed(0)} + ${Math.round(act.qUseful)} / (${act.mDot.toFixed(3)} · 4186) = ${act.tOutlet.toFixed(1)} °C`;
    } else if (key === 'power') {
      title = 'معادلة Hottel–Whillier–Bliss';
      eq = 'Q_u = A_c · F_R · [G_T·(τα)_eff·K_τα - U_L·(T_fi - T_a)]';
      live = `F_R = ${act.frEff.toFixed(2)}, U_L = ${act.ul.toFixed(2)} ⇒ Q_u = ${Math.round(act.qUseful)} W`;
    } else if (key === 'eff') {
      title = 'الكفاءة الحرارية اللحظية (ASHRAE 93)';
      eq = 'η = Q_u / (A_c · G_T)';
      live = `η = ${Math.round(act.qUseful)} W / (${p.area.toFixed(1)} · ${Math.round(computed.effectiveGT)}) = ${(act.efficiency * 100).toFixed(1)}%`;
    } else {
      title = 'الإشعاع الشمسي الكلي المائل (G_T)';
      eq = 'G_T = G_b·R_b + G_d·(1+cosβ)/2 + ρ_g·G_h·(1-cosβ)/2';
      live = `G_T = ${Math.round(computed.effectiveGT)} W/m² | معامل السقوط K_τα = ${act.kTauAlpha.toFixed(3)}`;
    }
  }

  titleEl.textContent = title;
  eqEl.textContent = eq;
  liveEl.textContent = live;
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
    dark: 'إظلام / مغطى',
    ambient: s.liveLab.camCalibrated
      ? 'محيطي (مُعايَر ✓)'
      : 'إضاءة محيطة',
    flash: 'إشعاع ذروة ⚡'
  };
  const camBadge = document.getElementById('badge-cam-state');
  camBadge.textContent = camStateMap[s.liveLab.camState] || 'حساس ضوئي';
  camBadge.className =
    s.liveLab.camState === 'flash'
      ? 'sensor-badge locked'
      : s.liveLab.camActive || s.liveLab.camCalibrated
      ? 'sensor-badge on'
      : 'sensor-badge';

  const calBtn = document.getElementById('btn-cam-calibrate');
  if (calBtn) {
    calBtn.textContent = s.liveLab.camCalibrated ? 'مُعايَر ✓ (إعادة)' : 'معايرة الإضاءة المحيطة';
    calBtn.classList.toggle('active', s.liveLab.camCalibrated);
  }

  document.getElementById('btn-sensor-cam').textContent = s.liveLab.camActive ? 'إيقاف الحساس' : 'تفعيل الحساس';
  document.getElementById('val-livelab-irr').textContent = `${Math.round(s.liveLab.irradiance)} W/m²`;

  const micBadge = document.getElementById('badge-mic-status');
  micBadge.textContent = s.liveLab.micBlowing ? 'رياح نشطة ~' : s.liveLab.micActive ? 'يستمع...' : 'متوقف';
  micBadge.className = s.liveLab.micBlowing ? 'sensor-badge locked' : s.liveLab.micActive ? 'sensor-badge on' : 'sensor-badge';
  document.getElementById('btn-sensor-mic').textContent = s.liveLab.micActive ? 'إيقاف الميكروفون' : 'تفعيل الميكروفون';
  document.getElementById('slider-livelab-wind').value = s.params.windSpeed;
  document.getElementById('val-livelab-wind').textContent = `${s.params.windSpeed.toFixed(1)} m/s`;
}

function setTextIfChanged(id, val) {
  const el = document.getElementById(id);
  const str = String(val);
  if (el && el.textContent !== str) el.textContent = str;
}

function updateActiveViewDynamics(computed) {
  const s = store.state;
  const sys = s.activeSystem;
  const { irr, twin, ptcEval, pvEval, compareMetrics, sizingRes, sunEvents, siteSuitability } = computed;

  // Keep Sun Control Pill synced without mutating DOM if unchanged
  const targetPillHr = clamp(s.civilHour, 5.5, 18.5);
  const pillSlider = document.getElementById('slider-pill-hour');
  if (pillSlider && document.activeElement !== pillSlider && Math.abs(Number(pillSlider.value) - targetPillHr) > 0.01) {
    pillSlider.value = targetPillHr;
  }
  setTextIfChanged('val-pill-hour', formatHoursToClock(s.civilHour));

  // 1. Update 4 Hero KPI Cards
  if (s.activeView === 'shading' && computed.shadingData) {
    const sd = computed.shadingData;
    const elecPct = Math.round(sd.instant.arrayElecLoss * 100);
    setTextIfChanged('kpi-temp', sd.heatmap.safPct.toFixed(1));
    setTextIfChanged('kpi-power', elecPct > 0 ? `-${elecPct}` : '0');
    setTextIfChanged('kpi-eff', Math.round(sd.instant.gcrPct));
    setTextIfChanged('kpi-irr', Math.round(sd.benefit.totalBenefitUsdYr || 0).toLocaleString('en-US'));
    document.getElementById('kpi-card-temp').classList.toggle('alert', sd.heatmap.safPct < 80 || elecPct >= 20);
  } else if (sys === 'concentrator') {
    const a = ptcEval.actual;
    const liveRecTemp = ptcSolver.temp[4 * ptcSolver.nx + (ptcSolver.nx - 1)];
    const dispT = s.ptcFaults.htfPumpFail || s.liveLabOpen ? liveRecTemp : a.tOut;
    setTextIfChanged('kpi-temp', dispT.toFixed(0));
    setTextIfChanged('kpi-power', Math.round(a.qUseful));
    setTextIfChanged('kpi-eff', (a.eta * 100).toFixed(0));
    setTextIfChanged('kpi-irr', Math.round(a.dniEff));
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 290 || s.ptcFaults.htfPumpFail);
    if (s.flirEnabled) setTextIfChanged('flir-range-text', `${Math.round(ptcSolver.tMin)}° → ${Math.round(ptcSolver.tMax)}°C`);
  } else if (sys === 'pv') {
    const a = pvEval.actual;
    const dispT = pvSolver.maxCellTemp > a.tCellNominal + 15 ? pvSolver.maxCellTemp : a.tCellNominal;
    setTextIfChanged('kpi-temp', dispT.toFixed(1));
    setTextIfChanged('kpi-power', Math.round(a.pAc));
    setTextIfChanged('kpi-eff', (a.etaAc * 100).toFixed(1));
    setTextIfChanged('kpi-irr', Math.round(computed.effectiveGT));
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 85 || a.hasBypassFailHotspot);
    if (s.flirEnabled) setTextIfChanged('flir-range-text', `${Math.round(pvSolver.tMin)}° → ${Math.round(pvSolver.tMax)}°C`);
  } else {
    const dispTemp = s.liveLabOpen ? solver.liveOutletTemp : twin.actual.tOutlet;
    setTextIfChanged('kpi-temp', dispTemp.toFixed(1));
    setTextIfChanged('kpi-power', Math.round(twin.actual.qUseful));
    setTextIfChanged('kpi-eff', (twin.actual.efficiency * 100).toFixed(0));
    setTextIfChanged('kpi-irr', Math.round(computed.effectiveGT));
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispTemp >= 98 || s.faults.pumpFail);
    if (s.flirEnabled) setTextIfChanged('flir-range-text', `${Math.round(solver.scaleMin)}° → ${Math.round(solver.scaleMax)}°C`);
  }

  // Update KPI Formula Popover if open
  updateKpiFormulaPopover(computed);

  // Keep On-Demand Full-Size Charts Modal live if open!
  if (s.chartsModalOpen) {
    drawActiveChartsModal(computed);
  }

  // 2. Update Open Sheet Controls & Live Readouts
  if (s.activeView === 'sunpath' && !s.panelCompact) {
    const clk = document.getElementById('sunpath-clock');
    if (clk) clk.textContent = `${formatHoursToClock(s.civilHour)} (شمسي: ${formatHoursToClock(irr.sun.solarHour)})`;
    const sliderHr = document.getElementById('slider-hour');
    if (sliderHr && document.activeElement !== sliderHr) sliderHr.value = s.civilHour;

    const kwhVal =
      sys === 'concentrator'
        ? getPtcDailyCached(s).totalKwh.toFixed(2)
        : sys === 'pv'
        ? getPvDailyCached(s).totalKwh.toFixed(2)
        : getDailyCached(s).dailyEnergyKwh.toFixed(2);
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('sum-daily-kwh', `${kwhVal} kWh/d`);
    setTxt('sum-sun-times', `${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}`);
    setTxt('sum-angles', `${Math.round(irr.sun.altitudeDeg)}° | ${Math.round(irr.sun.azimuthDeg)}°`);
    const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
    setTxt('sum-peak', `${Math.round(opt.tilt)}°`);

    const activePerf = sys === 'concentrator' ? ptcEval.actual : sys === 'pv' ? pvEval.actual : twin.actual;
    renderEnergySankey(document.getElementById('sunpath-sankey'), activePerf, sys);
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
      if (idEl) idEl.textContent = `${Math.round(ptcEval.ideal.qUseful)} W`;
      const lsEl = document.getElementById('twin-loss-val');
      if (lsEl) lsEl.textContent = `-${Math.round(lossW)} W | ${(ptcEval.actual.gamma * 100).toFixed(0)}%`;

      const aPtc = ptcEval.actual;
      const optLossW = Math.round((aPtc.qMirrorLoss || 0) + (aPtc.qInterceptSpillage || 0));
      const thmLossW = Math.round(aPtc.qThermalLoss || 0);
      const totSplit = Math.max(1, optLossW + thmLossW);
      const optPct = Math.round((optLossW / totSplit) * 100);
      const optTxt = document.getElementById('ptc-opt-loss-txt');
      const thmTxt = document.getElementById('ptc-thm-loss-txt');
      const optBar = document.getElementById('ptc-opt-loss-bar');
      const thmBar = document.getElementById('ptc-thm-loss-bar');
      if (optTxt) optTxt.innerHTML = `فقد بصري: <strong class="num" style="color:#fbbf24">${optLossW} W</strong>`;
      if (thmTxt) thmTxt.innerHTML = `فقد حراري: <strong class="num" style="color:#fca5a5">${thmLossW} W</strong>`;
      if (optBar) optBar.style.width = `${optPct}%`;
      if (thmBar) thmBar.style.width = `${100 - optPct}%`;

      const diagEl = document.getElementById('fault-diagnostics-list');
      if (diagEl) {
        const list = ptcEval.alerts.length
          ? ptcEval.alerts
          : [{ severity: 'ok', title: 'المركّز PTC يعمل بكفاءة بؤرية مثالية', detail: 'جميع الأشعة المنعكسة تتجمع بدقة على الأنبوب البؤري المفرّغ.' }];
        diagEl.innerHTML = list
          .map((a) => `<div style="border-right:3px solid ${a.severity === 'critical' ? '#ef4444' : a.severity === 'warning' ? '#f59e0b' : '#22c55e'};padding-right:8px;margin-bottom:6px"><div style="font-weight:700;font-size:0.82rem">${a.title}</div><div style="font-size:0.75rem;color:var(--ink-secondary)">${a.detail}</div></div>`)
          .join('');
      }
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
      if (idEl) idEl.textContent = `${Math.round(pvEval.ideal.pAc)} W`;
      const lsEl = document.getElementById('twin-loss-val');
      if (lsEl) lsEl.textContent = `-${Math.round(lossW)} W`;

      const hotSpotTemp = Math.max(pvEval.actual.tCellNominal, pvSolver.maxCellTemp);
      const hasHotspot = hotSpotTemp >= 95 || pvEval.actual.hasBypassFailHotspot;
      const hsAlert = document.getElementById('pv-hotspot-alert');
      const hsTemp = document.getElementById('pv-hotspot-temp');
      if (hsAlert) hsAlert.style.display = hasHotspot ? 'block' : 'none';
      if (hsTemp) hsTemp.textContent = `${hotSpotTemp.toFixed(0)}°C`;

      const diagEl = document.getElementById('fault-diagnostics-list');
      if (diagEl) {
        const list = pvEval.alerts.length
          ? pvEval.alerts
          : [{ severity: 'ok', title: 'اللوح الكهروضوئي سليم عند نقطة القدرة العظمى MPP', detail: `V_mp = ${pvEval.actual.vMp.toFixed(1)} V | I_mp = ${pvEval.actual.iMp.toFixed(2)} A | بدون تظليل أو بقع ساخنة.` }];
        diagEl.innerHTML = list
          .map((a) => `<div style="border-right:3px solid ${a.severity === 'critical' ? '#ef4444' : a.severity === 'warning' ? '#f59e0b' : '#22c55e'};padding-right:8px;margin-bottom:6px"><div style="font-weight:700;font-size:0.82rem">${a.title}</div><div style="font-size:0.75rem;color:var(--ink-secondary)">${a.detail}</div></div>`)
          .join('');
      }
    } else {
      const hv = document.getElementById('fault-health-val');
      const hb = document.getElementById('fault-health-bar');
      if (hv) hv.textContent = `${twin.health}%`;
      if (hb) {
        hb.style.width = `${twin.health}%`;
        hb.style.background = twin.health > 75 ? '#22c55e' : twin.health > 40 ? '#f59e0b' : '#ef4444';
      }
      const idEl = document.getElementById('twin-ideal-val');
      if (idEl) idEl.textContent = `${Math.round(twin.ideal.qUseful)} W`;
      const lsEl = document.getElementById('twin-loss-val');
      if (lsEl) lsEl.textContent = `-${Math.round(twin.deltaQu)} W`;

      const fpcStrip = document.getElementById('fpc-micro-telemetry');
      if (fpcStrip) {
        const actFpc = twin.actual;
        const dT = actFpc.tOutlet - s.params.tInlet;
        const boil = actFpc.isBoiling || actFpc.tOutlet >= 95;
        fpcStrip.innerHTML = `
          <span class="diode-pill ok">ΔT = +${dT.toFixed(1)}°C</span>
          <span class="diode-pill ok">F_R = ${actFpc.frEff.toFixed(2)}</span>
          <span class="diode-pill ${boil ? 'fail' : 'ok'}">${boil ? '⚠ خطر ركود/غليان >95°C' : '✓ استقرار حراري آمن'}</span>
        `;
      }

      const diagEl = document.getElementById('fault-diagnostics-list');
      if (diagEl) {
        diagEl.innerHTML = twin.alerts
          .map((a) => `<div style="border-right:3px solid ${a.severity === 'critical' ? '#ef4444' : a.severity === 'warn' ? '#f59e0b' : '#22c55e'};padding-right:8px;margin-bottom:6px"><div style="font-weight:700;font-size:0.82rem">${a.title}</div><div style="font-size:0.75rem;color:var(--ink-secondary)">${a.cause}</div><div style="font-size:0.73rem;color:var(--copper-bright);margin-top:2px">التوصية: ${a.action}</div></div>`)
          .join('');
      }
    }
  } else if (s.activeView === 'shading' && !s.panelCompact && computed.shadingData) {
    const sh = s.shading;
    const sd = computed.shadingData;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('val-sh-hour', formatHoursToClock(s.civilHour));
    const hrSl = document.getElementById('slider-sh-hour');
    if (hrSl && document.activeElement !== hrSl) hrSl.value = s.civilHour;
    setTxt('sh-pitch-kpi', `${sh.pitchM.toFixed(2)}m | ${sd.safePitchWinter.toFixed(2)}m`);
    setTxt('sh-gcr-kpi', `${sd.instant.gcrPct.toFixed(0)}%`);
    setTxt('sh-saf-kpi', `${sd.heatmap.safPct.toFixed(1)}%`);
    setTxt('sh-elec-kpi', `-${Math.round(sd.instant.arrayElecLoss * 100)}%`);
    setTxt('sh-saf-val', `${sd.heatmap.safPct.toFixed(1)}%`);
    setTxt('sh-loss-val', `-${sd.heatmap.annualShadingLossPct.toFixed(1)}% | ${sd.heatmap.shadedHoursYr}h`);
    setTxt('sh-ben-gen', `${Math.round(sd.benefit.solarGenKwhYr).toLocaleString('en-US')} kWh/yr`);
    setTxt('sh-ben-p1', sd.benefit.primaryMetricVal);
    setTxt('sh-ben-p2', sd.benefit.secondaryMetricVal);
    setTxt('sh-ben-roi', `$${Math.round(sd.benefit.totalBenefitUsdYr).toLocaleString('en-US')}/yr | ${sd.benefit.co2TonsYr.toFixed(1)} t`);
    if (sd.obsLoss?.active) {
      setTxt('sh-obs-loss-pct', `-${sd.obsLoss.lossPct.toFixed(1)}% (${sd.obsLoss.lostHoursYr}h)`);
      setTxt('sh-obs-loss-usd', `-${Math.round(sd.obsLoss.lostKwhYr)} kWh | -$${Math.round(sd.obsLoss.lostUsdYr)}`);
      setTxt('sh-obs-setback', `${sd.obsLoss.setbackM.toFixed(1)} m`);
      const sbBtn = document.getElementById('btn-sh-apply-setback');
      if (sbBtn) sbBtn.textContent = `تطبيق الارتداد الآمن (${sd.obsLoss.setbackM.toFixed(1)}m)`;
    }
    const cShIv = document.getElementById('sh-iv-preview');
    if (cShIv) drawShadingIvPreview(cShIv, sd.instant, sh.orientationMode);
  } else if (s.activeView === 'sizing' && !s.panelCompact) {
    const cCash = document.getElementById('chart-cashflow-25yr');
    if (cCash) drawCashflow25YrChart(cCash, sizingRes);
    const cPitch = document.getElementById('chart-row-pitch');
    if (cPitch) drawRowPitchSchematic(cPitch, sizingRes.rowPitch);
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('sz-count', `${sizingRes.primaryCount} وحدة`);
    setTxt('sz-cap', sizingRes.capacityText);
    setTxt('sz-store', sizingRes.storageText);
    setTxt('sz-area', `${Math.round(sizingRes.areaM2)} m² | ${sizingRes.annualMwh.toFixed(1)} MWh/yr`);
    setTxt('sz-capex', `$${Math.round(sizingRes.capexUsd).toLocaleString('en-US')} | ${sizingRes.paybackYears.toFixed(1)} سنة`);
    setTxt('sz-roi', `$${Math.round(sizingRes.annualSavingsUsd).toLocaleString('en-US')}/yr | -$${Math.round(sizingRes.annualOmUsd)}`);
    setTxt('sz-lcoe', `$${sizingRes.lcoeUsdKwh.toFixed(3)}/kWh (${sizingRes.gridParityPct >= 0 ? 'وفر ' : ''}${Math.round(sizingRes.gridParityPct)}%)`);
    setTxt('sz-irr', `${sizingRes.irrPct.toFixed(1)}% | $${Math.round(sizingRes.npvUsd).toLocaleString('en-US')}`);
    setTxt('sz-net25', `$${Math.round(sizingRes.netProfit25YrUsd).toLocaleString('en-US')}`);
    setTxt('sz-co2', `${sizingRes.co2TonsYr.toFixed(2)} طن/سنة`);
  } else if (s.activeView === 'compare' && !s.panelCompact) {
    if (siteSuitability) {
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('suit-grade-text', siteSuitability.suitabilityGrade);
      setTxt('suit-score-pill', `${siteSuitability.suitabilityScore}%`);
      setTxt('suit-ghi-val', `${siteSuitability.pshDay.toFixed(1)} h/d | ${siteSuitability.annualGhiKwhM2}`);
      setTxt('suit-dni-val', `${siteSuitability.dniSharePct}%`);
      setTxt('suit-best-name', siteSuitability.bestSystemName);
      setTxt('suit-sec-name', siteSuitability.secondarySystemName);
      setTxt('suit-best-reason', siteSuitability.bestReason);
      const wEl = document.getElementById('suit-warnings');
      if (wEl) wEl.innerHTML = siteSuitability.warnings.map((w) => `⚠ ${w}`).join('<br/>');
    }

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
        summary = `<strong>تأثير الأجواء الغائمة (${cloudPct}% غيوم):</strong> هبط أداء <strong>المركّز PTC</strong> بشدة لاعتماده الحصري على الإشعاع المباشر (DNI)، بينما حافظ <strong>المسطّح FPC</strong> و<strong>الكهروضوئي PV</strong> على جزء كبير من الإنتاج من الإشعاع المشتّت.`;
      } else if (windVal >= 7.5) {
        summary = `<strong>تأثير الرياح العالية (${windVal.toFixed(1)} m/s):</strong> ارتفع الفقد الحراري في <strong>المسطّح FPC</strong> فهبطت كفاءته إلى ${compareMetrics.fpc.etaPct.toFixed(1)}%، بينما <strong>بردت خلايا PV</strong> إلى ${compareMetrics.pv.tempC.toFixed(1)}°C فارتفع جهد V_oc وزادت قدرته الكهربائية.`;
      } else {
        summary = `<strong>التقييم التشغيلي:</strong> في الأجواء الصافية يوفر <strong>المركّز PTC</strong> حرارة عمليات صناعية (${compareMetrics.ptc.tempC.toFixed(0)}°C)، ويتفوق <strong>المسطّح FPC</strong> في كفاءة تسخين المياه (${compareMetrics.fpc.etaPct.toFixed(1)}%)، بينما ينتج <strong>النظام PV</strong> قدرة كهربائية صافية (${Math.round(compareMetrics.pv.powerW)} W AC) بكفاءة ${compareMetrics.pv.etaPct.toFixed(1)}%.`;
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
  if (typeof scene3D !== 'undefined') scene3D._sceneDirty = true;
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
  renderDrawerContent(drawerEl, store.state.activeView, store.state.activeSystem, store.state.liveLabOpen);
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
      if (store.state.liveLabOpen) toggleLiveLab(false);
      store.setView(route);
    });
  });

  drawerEl.querySelector('[data-action="open-livelab"]')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    toggleLiveLab(!store.state.liveLabOpen);
    syncDrawer();
  });

  drawerEl.querySelector('[data-action="open-roof-map"]')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    syncDrawer();
    openRoofMapModal();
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
  closeChartsModal();
  closeRoofMapModal();
  scene3D.clearProbe();
  document.getElementById('thermal-probe-pin').classList.remove('visible');
  scada.samples = [];
  cachedEventsKey = '';
  cachedDailyKey = '';
  cachedPtcDailyKey = '';
  cachedPvDailyKey = '';
  cachedShadingAnnualKey = '';
  cachedShadingAnnual = null;
  cachedAnalyticsKey = '';
  cachedAnalytics = null;

  store.resetAll();
  store.state.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  renderBenchStageHud(benchStageHudEl, store.state);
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
  showToast('تمت إعادة تعيين جميع الأنظمة الثلاثة إلى الوضع القياسي ✓');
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
  sectionSheetEl.querySelectorAll('[data-action="open-charts"]').forEach((b) =>
    b.addEventListener('click', openChartsModal)
  );

  if (s.activeView === 'shading') {
    const sh = s.shading;
    sectionSheetEl.querySelectorAll('[data-sh-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.subTab = b.dataset.shTab;
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-sh-pitch')?.addEventListener('input', (e) => {
      sh.pitchM = Number(e.target.value);
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      document.getElementById('val-sh-pitch').textContent = `${sh.pitchM.toFixed(2)} m`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-sh-hour')?.addEventListener('input', (e) => {
      s.civilHour = Number(e.target.value);
      sh.scanningDay = false;
      sh.scanPausedAlert = null;
      document.getElementById('val-sh-hour').textContent = formatHoursToClock(s.civilHour);
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelectorAll('[data-sh-orient]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.orientationMode = b.dataset.shOrient;
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#btn-sh-winter')?.addEventListener('click', () => {
      s.dayOfYear = s.lat >= 0 ? 355 : 172;
      s.civilHour = 9.0;
      sh.scanningDay = false;
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      rebuildActiveSheet();
      showToast('تم ضبط التاريخ على الانقلاب الشتوي الساعة 09:00 صباحاً');
    });
    sectionSheetEl.querySelector('#btn-sh-optimize')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      if (sd.optCurve?.bestPitch) {
        sh.pitchM = Number(sd.optCurve.bestPitch.pitchM.toFixed(2));
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        rebuildActiveSheet();
        showToast(`✓ تم تطبيق المسافة المثالية للعائد (${sh.pitchM.toFixed(2)}m — SAF ${sd.optCurve.bestPitch.safPct.toFixed(1)}%)`);
      }
    });
    sectionSheetEl.querySelector('#btn-sh-scan')?.addEventListener('click', () => {
      if (sh.scanningDay) {
        sh.scanningDay = false;
        rebuildActiveSheet();
      } else {
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        s.playing24h = false;
        s.civilHour = 6.5;
        sh.scanningDay = true;
        rebuildActiveSheet();
        showToast('🔍 جارٍ المسح الكامل لليوم (06:30 – 17:30)...');
      }
    });
    sectionSheetEl.querySelectorAll('[data-jump-hour]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.scanningDay = false;
        s.civilHour = Number(b.dataset.jumpHour);
        updateActiveViewDynamics(computeSnapshot());
        showToast(`تم الانتقال إلى الساعة ${formatHoursToClock(s.civilHour)} لمعاينة الظل 3D`);
      })
    );
    const applyScanFix = (label, mutateFn) => {
      const prevRep = sh.scanReport;
      const prevApplied = prevRep?.appliedFix;
      const sdBefore = getShadingData(s);
      const baseSafPct = prevApplied
        ? prevApplied.fromSafPct
        : prevRep?.beforeAfter?.beforeSafPct ?? sdBefore.heatmap.safPct;
      const baseKwhYr = prevApplied
        ? prevApplied.fromKwhYr
        : prevRep?.beforeAfter?.beforeKwhYr ?? sdBefore.benefit.solarGenKwhYr;

      mutateFn();
      sh.scanPausedAlert = null;
      const nextRep = computeFullDayShadowScan({
        lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear,
        tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh
      });
      const newSafPct = nextRep.beforeAfter.beforeSafPct;
      const newKwhYr = baseKwhYr * (newSafPct / Math.max(1, baseSafPct));
      const gainKwhYr = Math.max(0, newKwhYr - baseKwhYr);
      const gainUsdYr = gainKwhYr * (sh.tariffUsd || 0.14);
      nextRep.appliedFix = {
        label,
        fromSafPct: baseSafPct,
        toSafPct: newSafPct,
        fromKwhYr: baseKwhYr,
        gainKwhYr,
        gainUsdYr
      };
      sh.scanReport = nextRep;
      if (nextRep.peakClear) s.civilHour = 10.0;
      rebuildActiveSheet();
    };

    sectionSheetEl.querySelector('#btn-sh-autofix-rows')?.addEventListener('click', () => {
      const rep = sh.scanReport;
      const targetPitch = rep ? rep.recommendedPitchM : Number(Math.min(5.8, getShadingData(s).safePitchWinter + 0.08).toFixed(2));
      applyScanFix(`ضبط مسافة الصفوف إلى ${targetPitch.toFixed(2)}m`, () => {
        sh.pitchM = targetPitch;
      });
      showToast(`✓ تم تصليح مسافة الصفوف إلى D = ${sh.pitchM.toFixed(2)}m بالمعادلات!`);
    });
    sectionSheetEl.querySelector('#btn-sh-autofix-obs')?.addEventListener('click', () => {
      const rep = sh.scanReport;
      const setback = rep ? rep.recommendedSetbackM : getShadingData(s).obsLoss?.setbackM || sh.obstacleDistM;
      const targetDist = Math.max(sh.obstacleDistM, setback);
      applyScanFix(`ارتداد العائق إلى ${targetDist.toFixed(1)}m`, () => {
        sh.obstacleDistM = targetDist;
      });
      showToast(`✓ تم تطبيق مسافة الارتداد الآمن للعائق (${sh.obstacleDistM.toFixed(1)}m)`);
    });
    sectionSheetEl.querySelector('#btn-sh-switch-land')?.addEventListener('click', () => {
      applyScanFix('التحويل للوضع العرضي Landscape', () => {
        sh.orientationMode = 'landscape';
      });
      showToast('✓ تم التحويل للتوجيه العرضي (Landscape) لحماية السلاسل بـ Bypass Diodes');
    });
    sectionSheetEl.querySelector('#btn-sh-clear-report')?.addEventListener('click', () => {
      sh.scanReport = null;
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-sh-4seasons')?.addEventListener('click', () => {
      sh.showFourSeasons = !sh.showFourSeasons;
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-sh-fix-all-seasons')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      sh.pitchM = Number(Math.min(5.5, sd.safePitchWinter + 0.12).toFixed(2));
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      rebuildActiveSheet();
      showToast(`✓ تم التخلص من ظلال الصفوف في الفصول الأربعة (D = ${sh.pitchM.toFixed(2)}m)`);
    });

    // Tab 2: Obstacles & Safe Setback
    sectionSheetEl.querySelectorAll('[data-sh-obs]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.obstacleType = b.dataset.shObs;
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-sh-obsh')?.addEventListener('input', (e) => {
      sh.obstacleHeightM = Number(e.target.value);
      sh.scanReport = null;
      document.getElementById('val-sh-obsh').textContent = `${sh.obstacleHeightM.toFixed(1)} m`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-sh-obsd')?.addEventListener('input', (e) => {
      sh.obstacleDistM = Number(e.target.value);
      sh.scanReport = null;
      document.getElementById('val-sh-obsd').textContent = `${sh.obstacleDistM.toFixed(1)} m`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-sh-obsaz')?.addEventListener('input', (e) => {
      sh.obstacleAzDeg = Number(e.target.value);
      sh.scanReport = null;
      document.getElementById('val-sh-obsaz').textContent = `${Math.round(sh.obstacleAzDeg)}°`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-sh-apply-setback')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      if (sd.obsLoss?.active) {
        sh.obstacleDistM = clamp(sd.obsLoss.setbackM, 2.5, 20.0);
        sh.scanReport = null;
        rebuildActiveSheet();
        showToast(`✓ تم إبعاد الصفوف عن العائق إلى مسافة الأمان (${sh.obstacleDistM.toFixed(1)}m)`);
      }
    });

    // Tab 3: Positive Dual-Use Shade Benefits
    sectionSheetEl.querySelectorAll('[data-sh-benefit]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.benefitMode = b.dataset.shBenefit;
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-sh-area')?.addEventListener('input', (e) => {
      sh.roofAreaM2 = Number(e.target.value);
      document.getElementById('val-sh-area').textContent = `${sh.roofAreaM2} m²`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-sh-insul')?.addEventListener('click', () => {
      sh.roofInsulated = !sh.roofInsulated;
      rebuildActiveSheet();
    });
  } else if (s.activeView === 'sunpath') {
    sectionSheetEl.querySelector('#slider-hour')?.addEventListener('input', (e) => {
      s.civilHour = Number(e.target.value);
      s.playing24h = false;
      const playBtn = document.getElementById('btn-sun-play');
      if (playBtn) playBtn.textContent = '▶ تشغيل اليوم';
      syncHeaderAndLanding();
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-sun-play')?.addEventListener('click', () => {
      s.playing24h = !s.playing24h;
      document.getElementById('btn-sun-play').textContent = s.playing24h ? '⏸ إيقاف' : '▶ تشغيل اليوم';
      syncHeaderAndLanding();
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
            s.ptcFaults.trackingErrorDeg = Math.abs(s.ptcFaults.trackingErrorDeg) > 0.15 ? 0 : 2.2;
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
        showToast('تمت استعادة الوضع القياسي للمركّز PTC');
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
            if (s.pvFaults.bypassDiodeFail && s.pvFaults.shadingPreset === 'none') {
              s.pvFaults.shadingPreset = 'single_cell';
              showToast('تم تظليل خلية تلقائياً لإظهار البقعة الساخنة في FLIR');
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
        showToast('تمت استعادة الوضع القياسي للنظام الكهروضوئي PV');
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
  } else if (s.activeView === 'sizing') {
    sectionSheetEl.querySelector('#slider-sz-demand')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (sys === 'pv') {
        s.sizing.pvDemandKwh = v;
        document.getElementById('val-sz-demand').textContent = `${v} kWh/day`;
      } else if (sys === 'concentrator') {
        s.sizing.ptcLoadKw = v;
        document.getElementById('val-sz-demand').textContent = `${v} kW_th`;
      } else {
        s.sizing.fpcLiters = v;
        document.getElementById('val-sz-demand').textContent = `${v} L/day`;
      }
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sz-autonomy')?.addEventListener('input', (e) => {
      s.sizing.autonomyDays = Number(e.target.value);
      document.getElementById('val-sz-autonomy').textContent = `${s.sizing.autonomyDays.toFixed(1)} يوم`;
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sz-tariff')?.addEventListener('input', (e) => {
      s.sizing.tariffUsd = Number(e.target.value);
      document.getElementById('val-sz-tariff').textContent = `$${s.sizing.tariffUsd.toFixed(2)}`;
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sz-fuel')?.addEventListener('input', (e) => {
      s.sizing.fuelPriceUsd = Number(e.target.value);
      document.getElementById('val-sz-fuel').textContent = `$${s.sizing.fuelPriceUsd.toFixed(2)}`;
      updateActiveViewDynamics(computeSnapshot(true));
    });
  } else if (s.activeView === 'audit') {
    sectionSheetEl.querySelector('#input-audit-irr')?.addEventListener('input', (e) => {
      s.audit.measuredIrr = clamp(Number(e.target.value) || 50, 50, 1500);
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#input-audit-out')?.addEventListener('input', (e) => {
      s.audit.measuredOut = Math.max(0, Number(e.target.value) || 0);
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-audit-sample-fault')?.addEventListener('click', () => {
      const exp = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
      s.audit.measuredOut = Math.round(exp * 0.76);
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-audit-sample-ok')?.addEventListener('click', () => {
      const exp = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
      s.audit.measuredOut = Math.round(exp * 0.96);
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-audit-log')?.addEventListener('click', () => {
      const snap = computeSnapshot();
      const au = snap.auditRes;
      const now = new Date();
      const tStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      s.audit.logs.push({
        time: tStr,
        system: s.activeSystem.toUpperCase(),
        irr: s.audit.measuredIrr,
        measured: au.measured,
        expected: au.expected,
        prPct: au.prPct,
        deviationPct: au.deviationPct
      });
      rebuildActiveSheet();
      showToast(`✓ تم تسجيل القراءة الميدانية (PR ${au.prPct.toFixed(1)}%)`);
    });
    sectionSheetEl.querySelector('#btn-audit-clear')?.addEventListener('click', () => {
      s.audit.logs = [];
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-export-24h-csv')?.addEventListener('click', trigger24hCsvDownload);
    sectionSheetEl.querySelector('#btn-export-audit-csv')?.addEventListener('click', () => {
      if (!s.audit.logs.length) return;
      downloadCsvFile(`solar-field-audit-log.csv`, buildAuditLogCsv(s.audit.logs));
    });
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

    sectionSheetEl.querySelector('#slider-tamb')?.addEventListener('input', (e) => {
      const t = Number(e.target.value);
      syncAmbientAllSystems(t);
      document.getElementById('val-tamb').textContent = `${t.toFixed(0)}°C`;
      updateActiveViewDynamics(computeSnapshot());
    });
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
    sectionSheetEl.querySelector('#btn-print-report')?.addEventListener('click', () => window.print());
    sectionSheetEl.querySelector('#btn-report-csv')?.addEventListener('click', trigger24hCsvDownload);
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

  if ((s.lat >= 0) !== prevHemi) scene3D.resetCameraToFront(s.azimuthDeg);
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

// Wire Clean 3-System Switcher Bar + Shading Studio Tab
document.querySelectorAll('#system-switcher .sys-tab[data-sys]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const sys = btn.dataset.sys;
    if (store.state.benchmark?.running) {
      store.state.benchmark = {
        ...store.state.benchmark,
        running: false,
        progress: 100,
        phase: 'done'
      };
      renderBenchStageHud(benchStageHudEl, store.state);
    }
    if (store.state.activeView === 'compare' || store.state.activeView === 'shading') {
      store.state.activeView = 'monitor';
    }
    store.state.shading.scanningDay = false;
    store.state.activeSystem = sys;
    store.state.activePopover = null;
    store.state.audit.measuredInitialized = false;
    scene3D.setShadingMode(false);
    scene3D.setActiveSystem(sys);
    scene3D.resetCameraToFront(store.state.azimuthDeg);
    if (store.state.chartsModalOpen) openChartsModal();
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

document.getElementById('btn-sys-shading')?.addEventListener('click', () => {
  if (store.state.activeView === 'shading') {
    store.state.shading.scanningDay = false;
    scene3D.setShadingMode(false);
    store.setView('monitor');
    scene3D.resetCameraToFront(store.state.azimuthDeg);
  } else {
    store.state.flirEnabled = false;
    store.state.activePopover = null;
    store.state.shading.scanPausedAlert = null;
    store.state.shading.scanningDay = false;
    // Jump cleanly to Winter Solstice 09:30 on first entry if currently at midday summer so rows & shadows are immediately meaningful!
    if (store.state.dayOfYear === 172 && Math.abs(store.state.civilHour - 12.2) < 0.2) {
      store.state.dayOfYear = store.state.lat >= 0 ? 355 : 172;
      store.state.civilHour = 9.5;
    }
    scene3D.setShadingMode(true);
    store.setView('shading');
    scene3D.resetCameraToFront(store.state.azimuthDeg);
    showToast('استوديو التظليل والتخطيط 3D — 3 صفوف تفاعلية جاهزة للتحليل');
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
  if (store.state.flirEnabled) showToast('اسحب الخط البرتقالي الفاصل لكشف الكاميرا الحرارية FLIR');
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
  window.addEventListener('pointerup', () => { draggingFlir = false; });
}

// Field Telemetry Tray & Sensor Buttons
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
    if (wasTiltActive) restoreOptimalTilt(false);
  }
  syncHeaderAndLanding();
  syncLiveLabBadges();
}

document.getElementById('btn-close-livelab').addEventListener('click', () => toggleLiveLab(false));
document.getElementById('btn-livelab-compact').addEventListener('click', () => {
  store.state.panelCompact = !store.state.panelCompact;
  syncHeaderAndLanding();
});

// Persistent Sun Control Pill (Works across any screen)
document.getElementById('btn-pill-play')?.addEventListener('click', () => {
  store.state.playing24h = !store.state.playing24h;
  store.state.shading.scanningDay = false;
  syncHeaderAndLanding();
});
document.getElementById('slider-pill-hour')?.addEventListener('input', (e) => {
  store.state.civilHour = Number(e.target.value);
  store.state.playing24h = false;
  store.state.shading.scanningDay = false;
  syncHeaderAndLanding();
  updateActiveViewDynamics(computeSnapshot());
});
document.getElementById('btn-pill-season')?.addEventListener('click', () => {
  const s = store.state;
  if (s.dayOfYear >= 135 && s.dayOfYear <= 215) s.dayOfYear = 80;
  else if (s.dayOfYear >= 315 || s.dayOfYear <= 45) s.dayOfYear = 172;
  else s.dayOfYear = 355;
  s.shading.scanReport = null;
  syncHeaderAndLanding();
  if (s.activeView !== 'monitor') rebuildActiveSheet();
  else updateActiveViewDynamics(computeSnapshot());
});

// Tap-to-Inspect Live KPI Formula Popover
document.querySelectorAll('.kpi-card').forEach((card) => {
  const toggleFormula = () => {
    if (store.state.secretOpen) return;
    const key = card.dataset.kpi;
    store.state.activeKpiFormula = store.state.activeKpiFormula === key ? null : key;
    syncHeaderAndLanding();
    if (store.state.activeKpiFormula) updateKpiFormulaPopover(computeSnapshot());
  };
  card.addEventListener('click', toggleFormula);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFormula();
    }
  });
});
document.getElementById('btn-close-kpi-formula')?.addEventListener('click', () => {
  store.state.activeKpiFormula = null;
  syncHeaderAndLanding();
});

// Engineering Showcase Scenarios Modal
function closeScenariosModal() {
  store.state.scenariosOpen = false;
  syncHeaderAndLanding();
}
function runShowcaseScenario(id) {
  const s = store.state;
  s.scenariosOpen = false;
  s.drawerOpen = false;
  s.activeKpiFormula = null;
  if (s.liveLabOpen) toggleLiveLab(false);

  if (id === 'site_compare') {
    s.shading.scanningDay = false;
    s.playing24h = false;
    s.flirEnabled = false;
    scene3D.setShadingMode(false);
    startRoofBenchmark();
    syncHeaderAndLanding();
    syncDrawer();
    showToast('🚀 جاري تشغيل المقارنة الحية (0→100%) على السطح المحدد...');
  } else if (id === 'pv_hotspot') {
    s.shading.scanningDay = false;
    s.playing24h = false;
    scene3D.setShadingMode(false);
    s.activeSystem = 'pv';
    scene3D.setActiveSystem('pv');
    s.pvFaults.shadingPreset = 'single_cell';
    s.pvFaults.bypassDiodeFail = true;
    s.flirEnabled = true;
    s.flirSplit = 0.55;
    s.civilHour = 12.2;
    s.activeView = 'faults';
    const snap = computeSnapshot(true);
    pvSolver.converge(snap.pvEval.actual, s.pvParams, s.pvFaults, 140);
    scene3D.resetCameraToFront(s.azimuthDeg);
    rebuildActiveSheet();
    syncHeaderAndLanding();
    syncDrawer();
    showToast('🔥 سيناريو النقطة الساخنة: عطل دايود التمرير + كاميرا FLIR');
  } else if (id === 'shading_fix') {
    s.flirEnabled = false;
    s.playing24h = false;
    s.dayOfYear = s.lat >= 0 ? 355 : 172;
    s.shading.subTab = 'rows';
    s.shading.orientationMode = 'portrait';
    s.shading.pitchM = 1.95;
    s.shading.scanReport = null;
    s.civilHour = 6.5;
    s.shading.scanningDay = true;
    scene3D.setShadingMode(true);
    s.activeView = 'shading';
    scene3D.resetCameraToFront(s.azimuthDeg);
    rebuildActiveSheet();
    syncHeaderAndLanding();
    syncDrawer();
    showToast('🔍 جارٍ تشغيل دورة مسح 21 ديسمبر الكاملة...');
  } else if (id === 'cool_roof') {
    s.flirEnabled = false;
    s.playing24h = false;
    s.shading.scanningDay = false;
    s.dayOfYear = 172;
    s.civilHour = 12.5;
    s.shading.subTab = 'benefit';
    s.shading.benefitMode = 'cooling';
    s.shading.roofInsulated = false;
    s.shading.roofAreaM2 = 220;
    scene3D.setShadingMode(true);
    s.activeView = 'shading';
    scene3D.resetCameraToFront(s.azimuthDeg);
    rebuildActiveSheet();
    syncHeaderAndLanding();
    syncDrawer();
    showToast('🏢 سيناريو التبريد السلبي للأسطح المظلّلة (Cool Roof)');
  }
}

document.getElementById('btn-open-scenarios')?.addEventListener('click', () => {
  store.state.scenariosOpen = !store.state.scenariosOpen;
  syncHeaderAndLanding();
});
document.getElementById('btn-close-scenarios')?.addEventListener('click', closeScenariosModal);
scenariosBackdropEl?.addEventListener('click', closeScenariosModal);
scenariosPopoverEl?.querySelectorAll('[data-scenario]').forEach((btn) =>
  btn.addEventListener('click', () => runShowcaseScenario(btn.dataset.scenario))
);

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
  showToast('جارٍ معايرة مستوى الإضاءة المحيطة...');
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
  showToast('تم تفعيل اختبار الذروة القياسي (1580 W/m²)');
});

// Secret Presenter Mode Triggers: Keyboard '333' OR 3 taps on header title
function toggleSecretMode() {
  const s = store.state;
  s.secretOpen = !s.secretOpen;
  s.secretPopupVisible = false;
  s.secretActiveKey = null;
  syncSecretAssistant();
  showToast(s.secretOpen ? 'الوضع السري نشط — اضغط أي زر ليظهر شرحه المنبثق فوراً' : 'تم إيقاف الوضع السري');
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
      seqTimer = setTimeout(() => { seqBuffer = ''; }, 2600);
      if (seqBuffer.endsWith('333')) {
        seqBuffer = '';
        toggleSecretMode();
      }
    } else if (e.key === 'Escape') {
      if (store.state.roofMapOpen) closeRoofMapModal();
      else if (store.state.chartsModalOpen) closeChartsModal();
      else if (store.state.scenariosOpen) closeScenariosModal();
      else if (store.state.activeKpiFormula) {
        store.state.activeKpiFormula = null;
        syncHeaderAndLanding();
      } else if (store.state.secretPopupVisible) {
        store.state.secretPopupVisible = false;
        syncSecretAssistant();
      }
    } else {
      seqBuffer = '';
    }
  });

  let tapCount = 0;
  let tapResetTimer = null;
  document.getElementById('brand-secret-trigger').addEventListener('click', () => {
    tapCount++;
    clearTimeout(tapResetTimer);
    tapResetTimer = setTimeout(() => { tapCount = 0; }, 2600);
    if (tapCount >= 3) {
      tapCount = 0;
      toggleSecretMode();
    }
  });
}

store.subscribe((_, reason) => {
  const isSh = store.state.activeView === 'shading';
  if (!isSh) store.state.shading.scanningDay = false;
  scene3D.setShadingMode(isSh);
  scene3D.setActiveSystem(store.state.activeSystem);
  syncHeaderAndLanding();
  syncDrawer();
  if (reason === 'view' || reason === 'system') rebuildActiveSheet();
});

// Initial UI Sync
syncHeaderAndLanding();
syncLiveLabBadges();
syncDrawer();
syncSecretAssistant();

// Main 60fps Render Loop with 20Hz Thermal Solver Stepping & Shading Full-Day Scan
let lastTime = performance.now();
let thermalAccum = 0;
let uiSyncAccum = 0;
let renderAccum = 0;
let lastRenderMs = 0;
let hasRenderedOnce = false;
let pendingThermalUpload = true;
let lastSceneStateKey = '';
let lastFrameOut = { probeScreen: null, probeUV: null, probeHitName: null };

function tick(now) {
  requestAnimationFrame(tick);
  const rawDt = Math.max(0.005, (now - lastTime) / 1000);
  const wallDt = Math.min(1.5, rawDt);
  const dt = Math.min(0.06, rawDt);
  lastTime = now;
  const elapsed = now / 1000;

  const s = store.state;
  if (s.playing24h) {
    s.civilHour = (s.civilHour + wallDt * 0.45 * s.playSpeed) % 24;
  }

  // Shading Studio Continuous Full-Day Cycle Scan (06:30 -> 17:30)
  if (s.activeView === 'shading' && s.shading.scanningDay) {
    s.civilHour += wallDt * 2.8;
    const pct = Math.max(0, Math.min(100, Math.round(((s.civilHour - 6.5) / 11.0) * 100)));
    const pctEl = document.getElementById('sh-scan-pct');
    const fillEl = document.getElementById('sh-scan-progress-fill');
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (fillEl) fillEl.style.width = `${pct}%`;

    if (s.civilHour >= 17.5) {
      s.shading.scanningDay = false;
      const report = computeFullDayShadowScan({
        lat: s.lat,
        lon: s.lon,
        tzOffset: s.tzOffset,
        dayOfYear: s.dayOfYear,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        cfg: s.shading
      });
      s.shading.scanReport = report;
      s.civilHour = report.worstHour !== null ? report.worstHour : 12.0;
      rebuildActiveSheet();
      showToast(
        report.intervals.length
          ? `⚠ اكتمل المسح الشامل: ${report.intervals.length} فترة تظليل مرصودة`
          : '✓ اكتمل المسح الشامل: اليوم خالٍ تماماً من الظلال!'
      );
    }
  }

  if (!s.siteRoof) {
    s.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  }

  // Live Animated 0% -> 100% 3-System Morphing Roof Benchmark
  if (s.benchmark?.running) {
    s.benchmark.progress = Math.min(100, s.benchmark.progress + wallDt * (100 / 5.4));
    const pct = Math.round(s.benchmark.progress);
    const nextPhase = s.benchmark.progress < 33 ? 'flatplate' : s.benchmark.progress < 66 ? 'concentrator' : 'pv';

    renderBenchStageHud(benchStageHudEl, s);
    const livePctEl = document.getElementById('bench-live-pct');
    const liveBarEl = document.getElementById('bench-live-bar');
    if (livePctEl) livePctEl.textContent = `${pct}%`;
    if (liveBarEl) liveBarEl.style.width = `${pct}%`;

    if (s.benchmark.progress >= 100) {
      finishRoofBenchmark();
    } else if (nextPhase !== s.benchmark.phase) {
      s.benchmark.phase = nextPhase;
      store.setSystem(nextPhase);
      scene3D.setShadingMode(false);
      scene3D.setActiveSystem(nextPhase);
      scene3D._sceneDirty = true;
      renderAccum = 1.5;
      renderBenchStageHud(benchStageHudEl, s);
      rebuildActiveSheet();
    }
  } else if (benchStageHudEl?.classList.contains('open')) {
    renderBenchStageHud(benchStageHudEl, s);
  }

  const computed = computeSnapshot(false);
  const perf = computed.twin.actual;

  thermalAccum += dt;
  if (thermalAccum >= 0.05) {
    if (s.activeView !== 'shading') {
      if (s.activeSystem === 'flatplate') solver.step(thermalAccum, perf, s.params, s.faults, 4);
      else if (s.activeSystem === 'concentrator') ptcSolver.step(thermalAccum, computed.ptcEval.actual, s.ptcParams, s.ptcFaults);
      else if (s.activeSystem === 'pv') pvSolver.step(thermalAccum, computed.pvEval.actual, s.pvParams, s.pvFaults);
    }
    thermalAccum = 0;
    pendingThermalUpload = true;
  }

  renderAccum += wallDt;
  const isSlowGpu = scene3D.isSoftwareWebGL || lastRenderMs > 45;
  const isAnimating =
    s.playing24h ||
    (s.activeView === 'shading' && s.shading.scanningDay) ||
    Boolean(s.benchmark?.running) ||
    s.liveLabOpen ||
    Math.abs(s.explode - (scene3D.collectorMesh?.explodeCurrent ?? 0)) > 0.01;

  const sceneStateKey = [
    s.activeSystem, s.activeView, s.lat.toFixed(1), s.dayOfYear, s.civilHour.toFixed(2),
    s.tiltDeg.toFixed(1), s.azimuthDeg.toFixed(1), s.explode.toFixed(2), s.glassOpacity.toFixed(2),
    s.flirEnabled ? 1 : 0, s.flirSplit.toFixed(2), s.liveLabOpen ? 1 : 0,
    s.params.windSpeed.toFixed(1), s.faults.dust ? 1 : 0, s.faults.uConfig ? 1 : 0,
    s.shading.pitchM, s.shading.roofAreaM2, s.shading.orientationMode, s.shading.obstacleType,
    s.shading.obstacleHeightM, s.shading.obstacleDistM, s.shading.obstacleAzDeg, s.shading.benefitMode
  ].join('|');
  if (sceneStateKey !== lastSceneStateKey) {
    lastSceneStateKey = sceneStateKey;
    scene3D._sceneDirty = true;
  }
  if (isSlowGpu && scene3D.controls.update()) {
    scene3D._sceneDirty = true;
  }

  const slowAnimGap = scene3D.isSoftwareWebGL ? 0.9 : 0.28;
  const slowDirtyGap = scene3D.isSoftwareWebGL ? 0.22 : 0.12;
  const shouldRender =
    !hasRenderedOnce ||
    !isSlowGpu ||
    (isAnimating
      ? renderAccum >= slowAnimGap
      : scene3D._sceneDirty && renderAccum >= slowDirtyGap);

  if (shouldRender) {
    const tR0 = performance.now();
    lastFrameOut = scene3D.renderFrame({
      activeSystem: s.activeSystem,
      shadingMode: s.activeView === 'shading',
      shadingCfg: s.shading,
      instantShading: computed.shadingData?.instant || null,
      dt: Math.min(0.08, Math.max(dt, renderAccum)),
      elapsed, lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: s.civilHour,
      tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      solver, perf, faults: s.faults, params: s.params,
      ptcSolver, ptcPerf: computed.ptcEval.actual, ptcFaults: s.ptcFaults,
      pvSolver, pvPerf: computed.pvEval.actual, pvFaults: s.pvFaults,
      glassOpacity: s.glassOpacity, explode: s.explode, flirEnabled: s.flirEnabled, flirSplit: s.flirSplit,
      liveLabActive: s.liveLabOpen, liveIrradiance: s.liveLab.irradiance, thermalDirty: pendingThermalUpload
    });
    lastRenderMs = performance.now() - tR0;
    renderAccum = 0;
    pendingThermalUpload = false;
    scene3D._sceneDirty = false;
    hasRenderedOnce = true;
  }

  const probePin = document.getElementById('thermal-probe-pin');
  if (lastFrameOut.probeScreen && lastFrameOut.probeScreen.visible && lastFrameOut.probeUV) {
    let tempC = 0;
    let zone = '';
    if (s.activeSystem === 'flatplate') {
      const sample = solver.sampleAt(lastFrameOut.probeUV.u, lastFrameOut.probeUV.v, lastFrameOut.probeHitName);
      tempC = sample.tempC;
      zone = sample.zone;
    } else if (s.activeSystem === 'concentrator') {
      const sample = ptcSolver.sampleAt(lastFrameOut.probeUV.u, lastFrameOut.probeUV.v, lastFrameOut.probeHitName);
      tempC = sample.tempC;
      zone = sample.component;
    } else {
      const sample = pvSolver.sampleAt(lastFrameOut.probeUV.u, lastFrameOut.probeUV.v, computed.pvEval.actual);
      tempC = sample.tempC;
      zone = sample.component;
    }
    probePin.style.left = `${lastFrameOut.probeScreen.x}px`;
    probePin.style.top = `${lastFrameOut.probeScreen.y}px`;
    probePin.classList.add('visible');
    setTextIfChanged('probe-temp', `${tempC.toFixed(1)}°C`);
    setTextIfChanged('probe-zone', zone);
  } else {
    probePin.classList.remove('visible');
  }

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
    if (!s.panelCompact) scada.draw(document.getElementById('scada-canvas'));
  }

  uiSyncAccum += wallDt;
  if (uiSyncAccum >= 0.12) {
    uiSyncAccum = 0;
    updateActiveViewDynamics(computed);
  }
}

requestAnimationFrame(tick);
