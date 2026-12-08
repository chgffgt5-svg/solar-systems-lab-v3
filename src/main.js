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
  buildHourlyScheduleCsv,
  buildAuditLogCsv
} from './physics/engineeringTools.js';
import {
  evaluateInstantShading,
  computeWinterWindowSafePitch,
  computeAnnualHeatmap12x24,
  computePitchOptimizationCurve,
  computeFourSeasonAudit,
  computePositiveShadeBenefit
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
  drawRowPitchSchematic
} from './charts/charts.js';
import { drawPvIvPvChart } from './charts/pvCurves.js';
import {
  drawAnnualHeatmap12x24,
  drawHorizonObstructionChart,
  drawGcrTradeoffChart
} from './charts/shadingCharts.js';
import { ScadaOscilloscope } from './charts/scada.js';
import { renderEnergySankey } from './charts/sankey.js';

import { AppStore, getTodayDayOfYear } from './state/store.js';
import { renderDrawerContent } from './ui/drawer.js';
import { buildAppShellHTML, renderSectionSheet, renderChartsModalHTML } from './ui/panels.js';
import { renderLabReport } from './ui/report.js';
import {
  renderSecretPill,
  renderSecretPopupModal,
  resolveGuideKeyFromElement
} from './ui/secretGuide.js';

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
const chartsPromptBarEl = document.getElementById('charts-prompt-bar');
const chartsModalBackdropEl = document.getElementById('charts-modal-backdrop');
const chartsModalEl = document.getElementById('charts-modal');
const toastEl = document.getElementById('toast-banner');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

// Smart On-Demand Charts Prompt (Non-blocking — lets user pop open full charts after any edit!)
let chartsPromptTimer = null;
function promptShowCharts(message = '📊 تم تحديث القراءات — هل تريد عرض المخططات الآن؟') {
  if (store.state.chartsModalOpen) return;
  store.state.chartsPromptVisible = true;
  store.state.chartsPromptText = message;
  document.getElementById('charts-prompt-text').textContent = message;
  chartsPromptBarEl.classList.add('open');
  if (chartsPromptTimer) clearTimeout(chartsPromptTimer);
  chartsPromptTimer = setTimeout(() => dismissChartsPrompt(), 7500);
}

function dismissChartsPrompt() {
  store.state.chartsPromptVisible = false;
  chartsPromptBarEl.classList.remove('open');
  if (chartsPromptTimer) clearTimeout(chartsPromptTimer);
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
  dismissChartsPrompt();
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
document.getElementById('btn-prompt-open-charts')?.addEventListener('click', openChartsModal);
document.getElementById('btn-prompt-dismiss')?.addEventListener('click', dismissChartsPrompt);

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
    promptShowCharts('📊 تم تعديل التظليل — هل تريد عرض منحنى I–V و P–V؟');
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

  // Sizing Result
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

  // Field Audit Result
  const expectedAtMeas = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
  if (!s.audit.measuredInitialized) {
    s.audit.measuredOut = Math.round(expectedAtMeas * 0.94);
    s.audit.measuredInitialized = true;
  }
  const auditRes = evaluateFieldAudit({
    measuredValue: s.audit.measuredOut,
    expectedValue: expectedAtMeas,
    logs: s.audit.logs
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

  let shadingData = null;
  if (s.activeView === 'shading' || includeDaily) {
    shadingData = getShadingData(s);
  }

  return {
    irr, twin, ptcEval, pvEval, compareMetrics, sunEvents, daily, ptcDaily, pvDaily,
    sizingRes, auditRes, orientLossPct, shadingData, effectiveGT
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
    cachedShadingAnnual = { heatmap, safePitchWinter, optCurve, fourSeasons };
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

  const dockPill = document.getElementById('dock-status-pill');
  if (dockPill) dockPill.textContent = meta.dockHint;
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
    dark: 'إظلام / مغطى',
    ambient: s.liveLab.camCalibrated
      ? 'محيطي (مُعايَر ✓)'
      : s.liveLab.camActive
      ? 'إضاءة محيطة'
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

function updateActiveViewDynamics(computed) {
  const s = store.state;
  const sys = s.activeSystem;
  const { irr, twin, ptcEval, pvEval, compareMetrics, sizingRes, sunEvents } = computed;

  // 1. Update 4 Hero KPI Cards
  if (s.activeView === 'shading' && computed.shadingData) {
    const sd = computed.shadingData;
    const elecPct = Math.round(sd.instant.arrayElecLoss * 100);
    document.getElementById('kpi-temp').textContent = sd.heatmap.safPct.toFixed(1);
    document.getElementById('kpi-power').textContent = elecPct > 0 ? `-${elecPct}` : '0';
    document.getElementById('kpi-eff').textContent = Math.round(sd.instant.gcrPct);
    document.getElementById('kpi-irr').textContent = Math.round(sd.benefit.totalBenefitUsdYr || 0).toLocaleString('en-US');
    document.getElementById('kpi-card-temp').classList.toggle('alert', sd.heatmap.safPct < 80 || elecPct >= 20);
  } else if (sys === 'concentrator') {
    const a = ptcEval.actual;
    const liveRecTemp = ptcSolver.temp[4 * ptcSolver.nx + (ptcSolver.nx - 1)];
    const dispT = s.ptcFaults.htfPumpFail || s.liveLabOpen ? liveRecTemp : a.tOut;
    document.getElementById('kpi-temp').textContent = dispT.toFixed(0);
    document.getElementById('kpi-power').textContent = Math.round(a.qUseful);
    document.getElementById('kpi-eff').textContent = (a.eta * 100).toFixed(0);
    document.getElementById('kpi-irr').textContent = Math.round(a.dniEff);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 290 || s.ptcFaults.htfPumpFail);
    if (s.flirEnabled) document.getElementById('flir-range-text').textContent = `${Math.round(ptcSolver.tMin)}° → ${Math.round(ptcSolver.tMax)}°C`;
  } else if (sys === 'pv') {
    const a = pvEval.actual;
    const dispT = pvSolver.maxCellTemp > a.tCellNominal + 15 ? pvSolver.maxCellTemp : a.tCellNominal;
    document.getElementById('kpi-temp').textContent = dispT.toFixed(1);
    document.getElementById('kpi-power').textContent = Math.round(a.pAc);
    document.getElementById('kpi-eff').textContent = (a.etaAc * 100).toFixed(1);
    document.getElementById('kpi-irr').textContent = Math.round(computed.effectiveGT);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispT >= 85 || a.hasBypassFailHotspot);
    if (s.flirEnabled) document.getElementById('flir-range-text').textContent = `${Math.round(pvSolver.tMin)}° → ${Math.round(pvSolver.tMax)}°C`;
  } else {
    const dispTemp = s.liveLabOpen ? solver.liveOutletTemp : twin.actual.tOutlet;
    document.getElementById('kpi-temp').textContent = dispTemp.toFixed(1);
    document.getElementById('kpi-power').textContent = Math.round(twin.actual.qUseful);
    document.getElementById('kpi-eff').textContent = (twin.actual.efficiency * 100).toFixed(0);
    document.getElementById('kpi-irr').textContent = Math.round(computed.effectiveGT);
    document.getElementById('kpi-card-temp').classList.toggle('alert', dispTemp >= 98 || s.faults.pumpFail);
    if (s.flirEnabled) document.getElementById('flir-range-text').textContent = `${Math.round(solver.scaleMin)}° → ${Math.round(solver.scaleMax)}°C`;
  }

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
  } else if (s.activeView === 'sizing' && !s.panelCompact) {
    const cPitch = document.getElementById('chart-row-pitch');
    if (cPitch) drawRowPitchSchematic(cPitch, sizingRes.rowPitch);
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('sz-count', `${sizingRes.primaryCount} وحدة`);
    setTxt('sz-cap', sizingRes.capacityText);
    setTxt('sz-store', sizingRes.storageText);
    setTxt('sz-area', `${Math.round(sizingRes.areaM2)} m² | ${sizingRes.annualMwh.toFixed(1)} MWh/yr`);
    setTxt('sz-roi', `$${Math.round(sizingRes.annualSavingsUsd).toLocaleString('en-US')}/yr | ${sizingRes.paybackYears.toFixed(1)} سنة`);
    setTxt('sz-co2', `${sizingRes.co2TonsYr.toFixed(2)} طن/سنة`);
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
  closeChartsModal();
  dismissChartsPrompt();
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
        rebuildActiveSheet();
        promptShowCharts('📊 تم تغيير توجيه الصفوف — عرض أثره على مصفوفة 12×24؟');
      })
    );
    sectionSheetEl.querySelector('#btn-sh-winter')?.addEventListener('click', () => {
      s.dayOfYear = s.lat >= 0 ? 355 : 172;
      s.civilHour = 9.0;
      sh.scanningDay = false;
      sh.scanPausedAlert = null;
      rebuildActiveSheet();
      showToast('تم ضبط التاريخ على الانقلاب الشتوي الساعة 09:00 صباحاً');
    });
    sectionSheetEl.querySelector('#btn-sh-optimize')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      if (sd.optCurve?.bestPitch) {
        sh.pitchM = Number(sd.optCurve.bestPitch.pitchM.toFixed(2));
        sh.scanPausedAlert = null;
        rebuildActiveSheet();
        showToast(`✓ تم تطبيق المسافة المثالية للعائد (${sh.pitchM.toFixed(2)}m — SAF ${sd.optCurve.bestPitch.safPct.toFixed(1)}%)`);
        promptShowCharts('📊 تم التحسين التلقائي — عرض منحنى المقايضة GCR ومصفوفة 12×24؟');
      }
    });
    sectionSheetEl.querySelector('#btn-sh-scan')?.addEventListener('click', () => {
      if (sh.scanningDay) {
        sh.scanningDay = false;
        rebuildActiveSheet();
      } else {
        sh.scanPausedAlert = null;
        if (s.civilHour < 7.0 || s.civilHour > 16.8) s.civilHour = 7.2;
        sh.scanningDay = true;
        scanIgnoreUntilHour = s.civilHour + 0.05;
        rebuildActiveSheet();
        showToast('🔍 جارٍ مسح ساعات اليوم — سيتوقف الكاشف تلقائياً عند أول ظل...');
      }
    });
    sectionSheetEl.querySelector('#btn-sh-autofix')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      const alert = sh.scanPausedAlert;
      if (alert && alert.isObs && !alert.isRow) {
        // Move obstacle further or reduce height slightly for demonstration + notify
        sh.obstacleDistM = clamp(sh.obstacleDistM + 3.5, 2.5, 16);
        showToast(`✓ تم إبعاد العائق إلى ${sh.obstacleDistM.toFixed(1)}m لتقليل الظل`);
      } else {
        sh.pitchM = Number(Math.min(5.5, sd.safePitchWinter + 0.1).toFixed(2));
        showToast(`✓ تمت المعالجة التلقائية: توسيع المسافة إلى ${sh.pitchM.toFixed(2)}m (صفر ظل!)`);
      }
      sh.scanPausedAlert = null;
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-sh-resume')?.addEventListener('click', () => {
      sh.scanPausedAlert = null;
      s.civilHour = Math.min(17.3, s.civilHour + 0.6);
      scanIgnoreUntilHour = s.civilHour + 0.35;
      sh.scanningDay = true;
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
      rebuildActiveSheet();
      showToast(`✓ تم التخلص من ظلال الصفوف في الفصول الأربعة (D = ${sh.pitchM.toFixed(2)}m)`);
    });

    // Tab 2: Obstacles
    sectionSheetEl.querySelectorAll('[data-sh-obs]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.obstacleType = b.dataset.shObs;
        sh.scanPausedAlert = null;
        rebuildActiveSheet();
        if (sh.obstacleType !== 'none') {
          promptShowCharts('📊 تم تفعيل العائق 3D — عرض إسقاطه على مخطط الأفق و12×24؟');
        }
      })
    );
    sectionSheetEl.querySelector('#slider-sh-obsh')?.addEventListener('input', (e) => {
      sh.obstacleHeightM = Number(e.target.value);
      document.getElementById('val-sh-obsh').textContent = `${sh.obstacleHeightM.toFixed(1)} m`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-sh-obsd')?.addEventListener('input', (e) => {
      sh.obstacleDistM = Number(e.target.value);
      document.getElementById('val-sh-obsd').textContent = `${sh.obstacleDistM.toFixed(1)} m`;
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#slider-sh-obsaz')?.addEventListener('input', (e) => {
      sh.obstacleAzDeg = Number(e.target.value);
      document.getElementById('val-sh-obsaz').textContent = `${Math.round(sh.obstacleAzDeg)}°`;
      updateActiveViewDynamics(computeSnapshot());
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
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelector('#btn-sun-play')?.addEventListener('click', () => {
      s.playing24h = !s.playing24h;
      document.getElementById('btn-sun-play').textContent = s.playing24h ? '⏸ إيقاف' : '▶ تشغيل اليوم';
      if (s.playing24h) {
        promptShowCharts('📊 المحاكاة اليومية قيد التشغيل — هل تريد إظهار المخططات الحية؟');
      }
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
        promptShowCharts('📊 تم تغيير الفصل الشمسي — عرض المخططات اليومية؟');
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
          promptShowCharts('📊 تم تحديث حالة المركّز — هل تريد عرض منحنى الكفاءة؟');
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
          promptShowCharts('📊 تم تحديث اللوح الكهروضوئي — عرض منحنى I–V و P–V الآن؟');
        })
      );
      sectionSheetEl.querySelectorAll('[data-shade-preset]').forEach((btn) =>
        btn.addEventListener('click', () => {
          s.pvFaults.shadingPreset = btn.dataset.shadePreset;
          if (s.pvFaults.shadingPreset === 'none') s.pvFaults.shadedCells = [];
          rebuildActiveSheet();
          promptShowCharts('📊 تم تغيير نمط التظليل — عرض القمّتين على منحنى P–V؟');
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
          promptShowCharts('📊 تم تحديث حالة المجمّع — عرض منحنى ASHRAE 93؟');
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
          promptShowCharts(`📊 تم سد الأنبوب #${idx + 1} — عرض المخططات الحية؟`);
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

document.getElementById('btn-toggle-livelab').addEventListener('click', () => toggleLiveLab(!store.state.liveLabOpen));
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
      if (store.state.chartsModalOpen) closeChartsModal();
      else if (store.state.secretPopupVisible) {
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
  syncHeaderAndLanding();
  syncDrawer();
  if (reason === 'view' || reason === 'system') rebuildActiveSheet();
});

// Initial UI Sync
syncHeaderAndLanding();
syncLiveLabBadges();
syncDrawer();
syncSecretAssistant();

// Main 60fps Render Loop with 20Hz Thermal Solver Stepping & Shading Auto-Scan
let lastTime = performance.now();
let thermalAccum = 0;
let uiSyncAccum = 0;
let scanIgnoreUntilHour = 0;

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.06, Math.max(0.005, (now - lastTime) / 1000));
  lastTime = now;
  const elapsed = now / 1000;

  const s = store.state;
  if (s.playing24h) {
    s.civilHour = (s.civilHour + dt * 0.45 * s.playSpeed) % 24;
  }

  // Shading Studio Auto-Scan & Pause-on-Shadow Inspector
  if (s.activeView === 'shading' && s.shading.scanningDay) {
    s.civilHour += dt * 1.85;
    if (s.civilHour >= 17.3) {
      s.civilHour = 17.3;
      s.shading.scanningDay = false;
      s.shading.scanPausedAlert = null;
      rebuildActiveSheet();
      showToast('✓ اكتمل مسح اليوم بالكامل — لم يُرصَد أي تظليل إضافي!');
    }
  }

  const computed = computeSnapshot(false);
  const perf = computed.twin.actual;

  // Check if Auto-Scan hit a shadow >= 5% -> Auto-Pause and alert engineer!
  if (
    s.activeView === 'shading' &&
    s.shading.scanningDay &&
    s.civilHour >= scanIgnoreUntilHour &&
    computed.shadingData?.instant?.totalGeom >= 0.05
  ) {
    const inst = computed.shadingData.instant;
    s.shading.scanningDay = false;
    s.shading.scanPausedAlert = {
      hour: s.civilHour,
      cause: inst.cause,
      geomPct: Math.round(inst.totalGeom * 100),
      elecPct: Math.round(inst.arrayElecLoss * 100),
      isRow: inst.rowGeom >= 0.05,
      isObs: inst.obsGeom >= 0.05
    };
    rebuildActiveSheet();
    showToast(`⚠ توقّف الكاشف عند ${formatHoursToClock(s.civilHour)} — ${inst.cause}`);
  }

  thermalAccum += dt;
  let thermalDirty = false;
  if (thermalAccum >= 0.05) {
    if (s.activeView !== 'shading') {
      if (s.activeSystem === 'flatplate') solver.step(thermalAccum, perf, s.params, s.faults, 4);
      else if (s.activeSystem === 'concentrator') ptcSolver.step(thermalAccum, computed.ptcEval.actual, s.ptcParams, s.ptcFaults);
      else if (s.activeSystem === 'pv') pvSolver.step(thermalAccum, computed.pvEval.actual, s.pvParams, s.pvFaults);
    }
    thermalAccum = 0;
    thermalDirty = true;
  }

  const frameOut = scene3D.renderFrame({
    activeSystem: s.activeSystem,
    shadingMode: s.activeView === 'shading',
    shadingCfg: s.shading,
    instantShading: computed.shadingData?.instant || null,
    dt, elapsed, lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: s.civilHour,
    tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
    solver, perf, faults: s.faults, params: s.params,
    ptcSolver, ptcPerf: computed.ptcEval.actual, ptcFaults: s.ptcFaults,
    pvSolver, pvPerf: computed.pvEval.actual, pvFaults: s.pvFaults,
    glassOpacity: s.glassOpacity, explode: s.explode, flirEnabled: s.flirEnabled, flirSplit: s.flirSplit,
    liveLabActive: s.liveLabOpen, liveIrradiance: s.liveLab.irradiance, thermalDirty
  });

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

  uiSyncAccum += dt;
  if (uiSyncAccum >= 0.12) {
    uiSyncAccum = 0;
    updateActiveViewDynamics(computed);
  }
}

requestAnimationFrame(tick);
