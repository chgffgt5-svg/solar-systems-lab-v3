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
  evaluateMultiShading,
  getActiveObstacles,
  getModuleChordLength,
  computeWinterWindowSafePitch,
  computeAnnualHeatmap12x24,
  computePitchOptimizationCurve,
  computeFourSeasonAudit,
  computePositiveShadeBenefit,
  computeObstacleIsolatedLoss,
  computeFullDayShadowScan,
  optimizeFullYearShading
} from './physics/shadingStudio.js';
import {
  computeUnifiedRowPitch,
  computeRoofLayoutScenarios,
  reconcileBenchmarkWithRoofLayout
} from './physics/roofLayout.js';
import {
  fetchMonthlyRadiation,
  buildClearSkyFallbackClimatology,
  simulateAnnualPvYield,
  simulateAnnualFpcYield,
  simulateAnnualPtcYield
} from './physics/radiationApi.js';
import {
  DATA_TAGS,
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  SYSTEM_DEFAULTS,
  getCommercialPvModule,
  getDefaultTariffProfileForLocation
} from './physics/referenceData.js';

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
  drawShadingIvPreview,
  drawRoofLayoutBlueprint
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

// Register UI Shell Cache Service Worker (Maps & NASA radiation API require internet)
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || './';
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  });
}

const appEl = document.getElementById('app');
appEl.innerHTML = buildAppShellHTML();

const store = new AppStore();
const restoredFromSave = store.loadFromStorage();
if (!store.state.siteRoof) {
  store.state.siteRoof = buildPresetSiteRoof('engineering_tripoli');
}
if (!restoredFromSave) {
  applyRoofSiteSelection(store.state.siteRoof, { showMessage: false, persist: false });
  store.state.locationSource = DATA_TAGS.ASSUMPTION;
  store.state.timeSource = DATA_TAGS.ASSUMPTION;
  document.getElementById('welcome-overlay')?.classList.add('open');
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
let radFetchSeq = 0;

function openRoofMapModal() {
  const s = store.state;
  if (!s.siteRoof) s.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  s.roofMapOpen = true;
  s.drawerOpen = false;
  s.scenariosOpen = false;
  s.smartAnalyzerOpen = false;
  roofMapController?.open(s.siteRoof);
}

function closeRoofMapModal() {
  store.state.roofMapOpen = false;
  roofMapController?.close();
}

async function refreshRadiationForCurrentLocation({ forceRefresh = false, silent = true } = {}) {
  const s = store.state;
  const seq = ++radFetchSeq;
  const reqLat = s.lat;
  const reqLon = s.lon;
  const rad = await fetchMonthlyRadiation(reqLat, reqLon, { forceRefresh });
  if (seq !== radFetchSeq || Math.abs(store.state.lat - reqLat) > 0.08 || Math.abs(store.state.lon - reqLon) > 0.08) {
    return;
  }
  s.climateData = rad;
  if (!s.sizing.tariffManual) {
    const defProf = getDefaultTariffProfileForLocation(s.lat, s.lon);
    store.applyTariffProfile(defProf.id, { preserveManual: true });
  }
  cachedAnalyticsKey = '';
  cachedAnalytics = null;
  cachedShadingAnnualKey = '';
  cachedShadingAnnual = null;

  if (s.benchmark?.result && !s.benchmark.running) {
    const updatedRes = computeRoofBenchmarkResult();
    s.benchmark.result = updatedRes;
    s.benchmark.selectedSystemId = updatedRes.winnerId;
  }

  syncHeaderAndLanding();
  if (typeof rebuildActiveSheet === 'function' && s.activeView !== 'monitor') {
    rebuildActiveSheet();
  } else if (typeof updateActiveViewDynamics === 'function') {
    updateActiveViewDynamics(computeSnapshot());
  }
  if (rad.isEstimate && !silent) {
    showToast('⚠ تعذر الوصول لبيانات NASA POWER — تم اعتماد تقدير فلكي محلي');
  }
}

function applyRoofSiteSelection(siteSnapshot, { showMessage = true, persist = true } = {}) {
  if (!siteSnapshot) return;
  const s = store.state;
  s.siteRoof = siteSnapshot;
  s.lat = siteSnapshot.lat;
  s.lon = siteSnapshot.lon;
  s.tzOffset = siteSnapshot.tzOffset ?? inferTimezoneFromLon(siteSnapshot.lon);
  s.locationSource = DATA_TAGS.MAP;
  s.gpsLabel = siteSnapshot.label || `${s.lat.toFixed(2)}°N, ${s.lon.toFixed(2)}°E`;

  s.tiltDeg = annualOptimalTilt(s.lat);
  s.azimuthDeg = siteSnapshot.metrics?.roofAzimuthDeg ?? equatorAzimuth(s.lat);

  if (siteSnapshot.presetFacilityType && persist) {
    s.facilityType = siteSnapshot.presetFacilityType;
    if (siteSnapshot.presetEnergyNeed) s.energyNeed = siteSnapshot.presetEnergyNeed;
    if (siteSnapshot.presetTargetTempC != null) s.targetTempC = siteSnapshot.presetTargetTempC;
  }

  if (!s.sizing.tariffManual) {
    const defProf = getDefaultTariffProfileForLocation(s.lat, s.lon);
    store.applyTariffProfile(defProf.id, { preserveManual: true });
  }

  if (siteSnapshot.climate) {
    const cf = clamp(siteSnapshot.climate.cloudFactor ?? 0.94, 0.25, 1.0);
    const tAmb = clamp(siteSnapshot.climate.tAmb ?? 27, -5, 50);
    const wind = clamp(siteSnapshot.climate.windSpeed ?? 3.0, 0.2, 16);
    s.params.tAmbient = tAmb;
    s.ptcParams.tAmb = tAmb;
    s.pvParams.tAmb = tAmb;
    s.params.windSpeed = wind;
    s.ptcParams.windMs = wind;
    s.pvParams.windMs = wind;
    s.params.cloudFactor = cf;
    s.ptcParams.cloudFactor = cf;
    s.pvParams.cloudFactor = cf;
  }

  s.shading.roofAreaM2 = clamp(Math.round(siteSnapshot.metrics?.areaM2 || 150), 40, 2000);
  s.shading.mode = 'roof';
  s.shading.rowCountManual = null;
  s.shading.scanReport = null;
  if (!s.pinObstacles) s.shading.arraySetbackM = 0;
  s.shading.pitchM = Number(
    computeUnifiedRowPitch({
      lat: s.lat,
      tiltDeg: s.tiltDeg,
      activeSystem: s.activeSystem,
      modulePresetId: s.modulePresetId,
      orientationMode: s.shading.orientationMode
    }).pitchM.toFixed(2)
  );

  if (siteSnapshot.obstacleMetrics?.hasShadowImpact) {
    const mapObs = {
      id: 'map-obs',
      type: 'building',
      label: 'مبنى من الخريطة',
      heightM: siteSnapshot.obstacleMetrics.shadingHeightM,
      distM: siteSnapshot.obstacleMetrics.shadingDistM,
      widthM: 8,
      azDeg: siteSnapshot.obstacleMetrics.azimuthDeg,
      source: siteSnapshot.osmInfo?.source ? DATA_TAGS.MAP : DATA_TAGS.MANUAL
    };
    if (s.pinObstacles) {
      const preserved = (Array.isArray(s.shading.obstacles) ? s.shading.obstacles : []).filter((o) => o && o.id !== 'map-obs');
      s.shading.obstacles = [mapObs, ...preserved].slice(0, 4);
    } else {
      s.shading.obstacles = [mapObs];
    }
    s.shading.selectedObsIndex = 0;
    s.shading.obstacleType = 'building';
    s.shading.obstacleHeightM = mapObs.heightM;
    s.shading.obstacleDistM = mapObs.distM;
    s.shading.obstacleAzDeg = mapObs.azDeg;
    s.shading.obstacleSource = mapObs.source;
  } else if (!s.pinObstacles && !siteSnapshot.obstaclePin) {
    s.shading.obstacles = [];
    s.shading.obstacleType = 'none';
    s.shading.selectedObsIndex = 0;
  }

  store.notify('location');
  if (persist) store.saveToStorage();
  if (typeof scene3D !== 'undefined' && scene3D) {
    scene3D._sceneDirty = true;
  }
  refreshRadiationForCurrentLocation({ silent: true });
  if (showMessage) {
    showToast(`✓ تم تطبيق السطح (${Math.round(s.shading.roofAreaM2)} m²) ومناخ الموقع على المنظومة`);
  }
}

function computeRoofBenchmarkResult() {
  const s = store.state;
  const roof = s.siteRoof || buildPresetSiteRoof('engineering_tripoli');
  const snap = computeSnapshot(true);
  const safPct = snap.shadingData?.heatmap?.safPct ?? 95;
  const roofSrc = s.locationSource === DATA_TAGS.MAP ? DATA_TAGS.MAP : DATA_TAGS.ASSUMPTION;
  const rawRes = evaluateRoofThreeSystemBenchmark({
    lat: s.lat,
    lon: s.lon,
    roofAreaM2: roof.metrics?.areaM2 || s.shading.roofAreaM2 || 150,
    usableAreaM2: roof.metrics?.usableAreaM2 || null,
    lengthM: roof.metrics?.lengthM || 15,
    widthM: roof.metrics?.widthM || 10,
    tiltDeg: s.tiltDeg,
    roofAzimuthDeg: roof.metrics?.roofAzimuthDeg ?? s.azimuthDeg,
    roofHeightM: roof.roofHeightM ?? 12,
    safPct,
    tAmb: s.params.tAmbient,
    windSpeed: s.params.windSpeed,
    cloudFactor: s.ptcParams.cloudFactor ?? 0.94,
    tariffProfileId: s.sizing.tariffProfileId,
    tariffUsd: s.sizing.tariffUsd,
    fuelPriceUsd: s.sizing.fuelPriceUsd,
    co2GridKgPerKwh: s.sizing.co2GridKgPerKwh,
    facilityType: s.facilityType,
    energyNeed: s.energyNeed,
    targetTempC: s.targetTempC,
    modulePresetId: s.modulePresetId,
    orientationMode: s.shading.orientationMode,
    obstacles: getActiveObstacles(s.shading),
    selectedLayoutOption: s.selectedLayoutOption,
    arraySetbackM: s.shading.arraySetbackM || 0,
    monthlyRadiation: s.climateData,
    roofSource: roofSrc,
    label: roof.label
  });

  return reconcileBenchmarkWithRoofLayout({
    baseResult: rawRes,
    roof: {
      areaM2: roof.metrics?.areaM2 || s.shading.roofAreaM2 || 150,
      lengthM: roof.metrics?.lengthM,
      widthM: roof.metrics?.widthM,
      source: s.locationSource === DATA_TAGS.MAP ? DATA_TAGS.MAP : ''
    },
    lat: s.lat,
    tiltDeg: s.tiltDeg,
    modulePresetId: s.modulePresetId,
    orientationMode: s.shading.orientationMode,
    obstacles: getActiveObstacles(s.shading),
    selectedLayoutOption: s.selectedLayoutOption,
    arraySetbackM: s.shading.arraySetbackM || 0,
    tariffUsd: s.sizing.tariffUsd,
    unitDailyYields: {
      flatplate: snap.daily?.totalEnergyKwh || 4.2,
      concentrator: snap.ptcDaily?.totalKwh || 11.5,
      pv: snap.pvDaily?.totalKwh || 2.4
    }
  });
}

function startRoofBenchmark(optionalSiteSnapshot = null) {
  if (optionalSiteSnapshot) {
    applyRoofSiteSelection(optionalSiteSnapshot, { showMessage: false });
  }
  const s = store.state;
  if (!s.siteRoof) s.siteRoof = buildPresetSiteRoof('engineering_tripoli');
  s.shading.scanningDay = false;

  const res = computeRoofBenchmarkResult();

  if (s.activeView !== 'compare') {
    store.setView('compare');
  }
  s.benchmark = {
    running: true,
    progress: 0,
    phase: 'flatplate',
    selectedSystemId: res.winnerId,
    result: res
  };
  if (typeof scene3D !== 'undefined' && scene3D) {
    scene3D.setShadingMode(false);
    scene3D._sceneDirty = true;
  }
  if (benchStageHudEl) {
    benchStageHudEl.classList.remove('visible');
    benchStageHudEl.innerHTML = '';
  }
  rebuildActiveSheet();
}

function finishRoofBenchmark() {
  const s = store.state;
  const res = s.benchmark?.result;
  const winnerId = s.benchmark?.selectedSystemId || res?.winnerId || 'pv';
  s.benchmark = {
    running: false,
    progress: 100,
    phase: 'done',
    selectedSystemId: winnerId,
    result: res || null
  };
  if (benchStageHudEl) {
    benchStageHudEl.classList.remove('visible');
    benchStageHudEl.innerHTML = '';
  }
  rebuildActiveSheet();
  if (res?.winner) {
    showToast(`🏆 اكتمل الفحص (100%): النظام الأنسب مبدئياً هو ${res.winner.nameAr}`);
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
    store.state.shading.subTab = getActiveObstacles(store.state.shading).length > 0 ? 'obstacles' : 'rows';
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
  } else if (e.target.closest('#btn-cmp-run-bench')) {
    startRoofBenchmark();
  } else if (e.target.closest('#btn-bench-skip')) {
    finishRoofBenchmark();
  } else if (e.target.closest('[data-select-bench-sys]')) {
    const selBtn = e.target.closest('[data-select-bench-sys]');
    if (store.state.benchmark) {
      store.state.benchmark.selectedSystemId = selBtn.dataset.selectBenchSys;
      rebuildActiveSheet();
    }
  } else if (e.target.closest('#btn-bench-adopt, #btn-bench-to-shading')) {
    const s = store.state;
    const chosenId = s.benchmark?.selectedSystemId || s.benchmark?.result?.winnerId || s.activeSystem;
    if (s.activeSystem !== chosenId) {
      store.setSystem(chosenId);
    }
    s.shading.mode = 'roof';
    s.shading.rowCountManual = null;
    s.shading.pitchM = Number(
      computeUnifiedRowPitch({
        lat: s.lat,
        tiltDeg: s.tiltDeg,
        activeSystem: chosenId,
        modulePresetId: s.modulePresetId,
        orientationMode: s.shading.orientationMode
      }).pitchM.toFixed(2)
    );
    s.shading.subTab = getActiveObstacles(s.shading).length > 0 ? 'obstacles' : 'rows';
    store.setView('shading');
    const chosenName = s.benchmark?.result?.candidatesById?.[chosenId]?.shortAr || chosenId;
    showToast(`✓ تم اعتماد (${chosenName}) والانتقال إلى التظليل والتوزيع`);
  } else if (e.target.closest('#btn-bench-to-sizing')) {
    const s = store.state;
    const chosenId = s.benchmark?.selectedSystemId || s.benchmark?.result?.winnerId || s.activeSystem;
    if (s.activeSystem !== chosenId) {
      store.setSystem(chosenId);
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
  if (probeInfo.active && probeInfo.system === 'pv' && ((s.activeView === 'om' && s.omTab === 'diag') || s.activeView === 'faults')) {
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
let cachedAnnualUnitKey = '';
let cachedAnnualUnitVal = 1760;

function getAnnualUnitYieldKwh(s) {
  const rad = s.climateData || buildClearSkyFallbackClimatology(s.lat, s.lon, {
    windMs: s.params.windSpeed,
    tAmbBase: s.params.tAmbient,
    cloudFactor: s.ptcParams.cloudFactor ?? 0.94
  });
  const pvMod = getCommercialPvModule(s.modulePresetId);
  const key = [
    s.activeSystem,
    s.lat.toFixed(2),
    s.lon.toFixed(2),
    s.tiltDeg.toFixed(1),
    Math.round(s.azimuthDeg),
    pvMod.id,
    s.targetTempC || 55,
    rad.annualGhiKwhM2,
    rad.annualDniKwhM2,
    rad.source
  ].join('|');

  if (key !== cachedAnnualUnitKey) {
    cachedAnnualUnitKey = key;
    if (s.activeSystem === 'pv') {
      const y = simulateAnnualPvYield({
        lat: s.lat,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        monthly: rad,
        kWp: pvMod.wp / 1000,
        systemLoss: SYSTEM_DEFAULTS.pvSystemLoss,
        safPct: 100,
        gammaPmp: pvMod.gammaPmp
      });
      cachedAnnualUnitVal = { layoutUnitKwh: y.annualKwh, sizingUnitKwh: y.annualKwh / (1 - SYSTEM_DEFAULTS.pvSystemLoss) };
    } else if (s.activeSystem === 'concentrator') {
      const y = simulateAnnualPtcYield({
        lat: s.lat,
        monthly: rad,
        apertureAreaM2: COMMERCIAL_PTC_COLLECTOR.apertureAreaM2,
        count: 1,
        collector: COMMERCIAL_PTC_COLLECTOR,
        tOperatingC: Math.max(100, s.targetTempC || 140),
        safPct: 100
      });
      cachedAnnualUnitVal = { layoutUnitKwh: y.annualKwhTh, sizingUnitKwh: y.annualKwhTh };
    } else {
      const y = simulateAnnualFpcYield({
        lat: s.lat,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        monthly: rad,
        apertureAreaM2: COMMERCIAL_FPC_COLLECTOR.apertureAreaM2,
        count: 1,
        collector: COMMERCIAL_FPC_COLLECTOR,
        tInletC: 20,
        tTargetC: clamp(s.targetTempC || 55, 40, 95),
        safPct: 100
      });
      cachedAnnualUnitVal = { layoutUnitKwh: y.annualKwhTh, sizingUnitKwh: y.annualKwhTh };
    }
  }
  return { ...cachedAnnualUnitVal, rad };
}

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

  const { layoutUnitKwh, sizingUnitKwh, rad: activeRad } = getAnnualUnitYieldKwh(s);
  const obsList = getActiveObstacles(s.shading);
  const obsKey = obsList.map((o) => `${o.type}:${o.heightM}:${o.distM}:${o.azDeg}`).join(',');
  const activeRoofArea = s.shading.mode === 'quick'
    ? (s.shading.roofAreaM2 || 150)
    : (s.siteRoof?.metrics?.areaM2 || s.shading.roofAreaM2 || 150);
  const roofLenM = s.shading.mode === 'quick' ? null : (s.siteRoof?.metrics?.lengthM || null);
  const roofWidM = s.shading.mode === 'quick' ? null : (s.siteRoof?.metrics?.widthM || null);
  const arraySetbackVal = Number(s.shading.arraySetbackM) || 0;

  const roofLayout = computeRoofLayoutScenarios({
    lat: s.lat,
    activeSystem: s.activeSystem,
    tiltDeg: s.tiltDeg,
    orientationMode: s.shading.orientationMode,
    modulePresetId: s.modulePresetId,
    roofAreaM2: activeRoofArea,
    roofLengthM: roofLenM,
    roofWidthM: roofWidM,
    roofSource: s.shading.mode === 'quick' ? DATA_TAGS.MANUAL : (s.siteRoof ? DATA_TAGS.MAP : DATA_TAGS.ASSUMPTION),
    obstacles: obsList,
    customPitchM: s.shading.pitchM,
    customRowCount: s.shading.rowCountManual,
    arraySetbackM: arraySetbackVal,
    unitAnnualKwh: layoutUnitKwh,
    unitDailyKwh: unitKwh,
    tariffUsd: s.sizing.tariffUsd
  });
  s.shading.rowCount = clamp(s.shading.rowCountManual || roofLayout.rowCount || 3, 1, 6);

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
    layoutUnitKwh.toFixed(1),
    demandVal,
    s.sizing.tariffProfileId,
    s.sizing.tariffUsd,
    s.sizing.fuelPriceUsd,
    s.sizing.co2GridKgPerKwh,
    s.sizing.autonomyDays,
    s.audit.measuredIrr,
    s.audit.measuredOut,
    s.audit.logs.length,
    s.audit.measuredInitialized ? 1 : 0,
    Math.round(compareMetrics.fpc.powerW),
    Math.round(compareMetrics.ptc.powerW),
    Math.round(compareMetrics.pv.powerW),
    s.modulePresetId,
    s.selectedLayoutOption,
    s.shading.mode,
    s.shading.pitchM.toFixed(2),
    arraySetbackVal.toFixed(2),
    s.shading.rowCountManual || 0,
    Math.round(activeRoofArea),
    obsKey,
    activeRad.annualGhiKwhM2,
    activeRad.source,
    s.facilityType,
    s.energyNeed,
    s.targetTempC
  ].join('|');

  if (analyticsKey !== cachedAnalyticsKey || !cachedAnalytics) {
    cachedAnalyticsKey = analyticsKey;
    const sizingRes = computeSystemSizing({
      activeSystem: s.activeSystem,
      lat: s.lat,
      lon: s.lon,
      tiltDeg: s.tiltDeg,
      dailyKwhPerUnit: unitKwh,
      annualUnitKwh: sizingUnitKwh,
      demandValue: demandVal,
      tariffUsd: s.sizing.tariffUsd,
      fuelPriceUsd: s.sizing.fuelPriceUsd,
      co2GridKgPerKwh: s.sizing.co2GridKgPerKwh,
      autonomyDays: s.sizing.autonomyDays,
      modulePresetId: s.modulePresetId,
      orientationMode: s.shading.orientationMode,
      roofLayout,
      selectedLayoutOption: s.selectedLayoutOption
    });

    const expectedAtMeas = computeExpectedAtMeasuredIrr(s, s.audit.measuredIrr);
    const auditRes = evaluateFieldAudit({
      measuredValue: s.audit.measuredOut,
      expectedValue: expectedAtMeas,
      logs: s.audit.logs
    });
    const siteSuitability = evaluateSiteSuitability({
      lat: s.lat,
      lon: s.lon,
      cloudFactor,
      windSpeed: s.params.windSpeed,
      tAmb: s.params.tAmbient,
      monthlyRadiation: s.climateData,
      compareMetrics
    });
    const maintenanceDecision = evaluateMaintenanceDecision({
      activeSystem: s.activeSystem,
      prPct: auditRes.prPct,
      expectedW: expectedAtMeas,
      measuredW: s.audit.measuredOut,
      systemUnits: sizingRes.roofSync?.roofMaxUnits || sizingRes.primaryCount,
      tariffUsd: s.sizing.tariffUsd,
      pshDay: siteSuitability.pshDay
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
  compareMetrics._v8Report = {
    roofLayout,
    sizingRes,
    maintRes: maintenanceDecision,
    radiationMeta: activeRad
  };

  let shadingData = null;
  if (s.activeView === 'shading' || includeDaily) {
    shadingData = getShadingData(s, roofLayout, layoutUnitKwh);
  }

  return {
    irr, twin, ptcEval, pvEval, compareMetrics, sunEvents, daily, ptcDaily, pvDaily,
    sizingRes, auditRes, maintenanceDecision, siteSuitability, orientLossPct, shadingData, roofLayout, effectiveGT,
    pvMaxCellTemp: pvSolver.maxCellTemp
  };
}

let cachedShadingAnnualKey = '';
let cachedShadingAnnual = null;

function getShadingData(s, cachedLayout = null, unitAnnualKwh = null) {
  const sh = { ...s.shading, tariffUsd: s.sizing.tariffUsd };
  const sysId = s.activeSystem || 'pv';
  const presetId = s.modulePresetId || 'jinko_440';
  const activeRoofArea = sh.mode === 'quick'
    ? (sh.roofAreaM2 || 150)
    : (s.siteRoof?.metrics?.areaM2 || sh.roofAreaM2 || 150);
  const roofMetrics = sh.mode === 'quick'
    ? { areaM2: activeRoofArea }
    : {
        areaM2: activeRoofArea,
        lengthM: s.siteRoof?.metrics?.lengthM || cachedLayout?.roofLengthM,
        widthM: s.siteRoof?.metrics?.widthM || cachedLayout?.roofWidthM
      };

  const instant = evaluateMultiShading({
    lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, dayOfYear: s.dayOfYear, civilHour: s.civilHour,
    tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh, activeSystem: sysId, modulePresetId: presetId
  });

  const obsKey = getActiveObstacles(sh).map((o) => `${o.type}:${o.heightM}:${o.distM}:${o.azDeg}`).join(',');
  const annualKey = [
    sysId,
    s.lat.toFixed(2), s.lon.toFixed(2), s.tzOffset, s.tiltDeg.toFixed(1), Math.round(s.azimuthDeg),
    sh.pitchM.toFixed(2), Number(sh.arraySetbackM || 0).toFixed(2), sh.rowCount || 3,
    presetId, sh.orientationMode, sh.tariffUsd, Math.round(activeRoofArea),
    Math.round((roofMetrics.lengthM || 0) * 10), Math.round((roofMetrics.widthM || 0) * 10),
    sh.obstacleType, sh.obstacleHeightM.toFixed(1), sh.obstacleDistM.toFixed(1), Math.round(sh.obstacleAzDeg),
    obsKey
  ].join('|');

  if (annualKey !== cachedShadingAnnualKey || !cachedShadingAnnual) {
    cachedShadingAnnualKey = annualKey;
    const heatmap = computeAnnualHeatmap12x24({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      cfg: sh, activeSystem: sysId, modulePresetId: presetId
    });
    const safePitchWinter = computeWinterWindowSafePitch({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      orientationMode: sh.orientationMode, activeSystem: sysId, modulePresetId: presetId
    });
    const optCurve = computePitchOptimizationCurve({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      cfg: sh, activeSystem: sysId, modulePresetId: presetId
    });
    const fourSeasons = computeFourSeasonAudit({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      cfg: sh, activeSystem: sysId, modulePresetId: presetId
    });
    const obsLoss = computeObstacleIsolatedLoss({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      cfg: sh, activeSystem: sysId, modulePresetId: presetId
    });
    const optimization = optimizeFullYearShading({
      lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg,
      activeSystem: sysId, modulePresetId: presetId, cfg: sh, roofMetrics, unitAnnualKwh
    });
    cachedShadingAnnual = { heatmap, safePitchWinter, optCurve, fourSeasons, obsLoss, optimization };
  }

  const benefit = computePositiveShadeBenefit({
    lat: s.lat,
    lon: s.lon,
    cfg: sh,
    safPct: cachedShadingAnnual.heatmap.safPct,
    modulePresetId: presetId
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
    s.activeView === 'om' ||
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
    s.activeView === 'om' ||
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
    subtitle: 'النظام الكهروضوئي (اللوح والـ MPPT — PV)',
    dockHint: 'انقر على أي خلية لقياس حرارتها (أو تظليلها داخل التشغيل والصيانة O&M)',
    windLabel: 'سرعة الرياح (تُبرّد السيليكون وترفع V_oc والكفاءة)',
    kpis: [
      { lbl: 'حرارة الخلايا', sym: 'T<sub>cell</sub>', unit: '°C' },
      { lbl: 'القدرة الكهربائية', sym: 'P<sub>ac</sub>', unit: 'W' },
      { lbl: 'كفاءة التحويل', sym: 'η<sub>ac</sub>', unit: '%' },
      { lbl: 'الإشعاع الساقط', sym: 'G<sub>T</sub>', unit: 'W/m²' }
    ]
  }
};

function syncSmartAnalyzerUI() {
  const s = store.state;
  const open = Boolean(s.smartAnalyzerOpen);
  document.getElementById('btn-smart-analyzer')?.classList.toggle('open', open);
  document.getElementById('smart-analyzer-backdrop')?.classList.toggle('open', open);
  document.getElementById('smart-analyzer-popover')?.classList.toggle('open', open);

  const stepStatus = {
    map: Boolean(s.siteRoof && (s.locationSource === DATA_TAGS.MAP || s.benchmark?.result)),
    compare: Boolean(s.benchmark?.result),
    shading: s.activeView === 'shading' || s.activeView === 'sizing' || s.activeView === 'report' || Boolean(s.shading.scanReport) || (s.shading.arraySetbackM || 0) > 0,
    sizing: s.activeView === 'sizing' || s.activeView === 'report',
    report: s.activeView === 'report'
  };
  const activeStep = s.roofMapOpen ? 'map' : s.activeView;
  const doneCount = Object.values(stepStatus).filter(Boolean).length;
  const badgeEl = document.getElementById('smart-analyzer-badge');
  if (badgeEl) badgeEl.textContent = `${doneCount}/5`;

  const subMap = document.getElementById('an-sub-map');
  if (subMap && s.siteRoof) {
    subMap.textContent = `${s.siteRoof.label} (${Math.round(s.siteRoof.metrics?.areaM2 || s.shading.roofAreaM2)} m²)`;
  }
  const subCmp = document.getElementById('an-sub-compare');
  if (subCmp) {
    subCmp.textContent = s.benchmark?.result?.winner
      ? `الأنسب: ${s.benchmark.result.winner.shortAr} (${s.benchmark.result.winner.score}%)`
      : 'قارن الأنظمة وفق المنشأة والحاجة';
  }
  const subSh = document.getElementById('an-sub-shading');
  if (subSh) {
    subSh.textContent = `D=${s.shading.pitchM.toFixed(2)}m · ارتداد ${(s.shading.arraySetbackM || 0).toFixed(1)}m`;
  }
  const subSz = document.getElementById('an-sub-sizing');
  if (subSz) {
    subSz.textContent = `تعرفة $${s.sizing.tariffUsd.toFixed(3)}/kWh`;
  }

  document.querySelectorAll('#smart-analyzer-steps [data-analyzer-step]').forEach((btn) => {
    const st = btn.dataset.analyzerStep;
    const isActive = activeStep === st;
    const isDone = stepStatus[st];
    btn.classList.toggle('active', isActive);
    btn.classList.toggle('done', !isActive && isDone);
    const chk = document.getElementById(`an-chk-${st}`);
    if (chk) chk.textContent = isDone ? '✓' : isActive ? '●' : '—';
  });

  const cta = document.getElementById('floating-next-cta');
  if (cta) {
    const showNext =
      !s.roofMapOpen &&
      !s.locTimeOpen &&
      !s.chartsModalOpen &&
      !s.drawerOpen &&
      !s.scenariosOpen &&
      !s.smartAnalyzerOpen &&
      !s.panelCompact;
    let nextView = '';
    let nextLabel = '';
    if (showNext && s.activeView === 'compare' && s.benchmark?.result) {
      nextView = 'shading';
      nextLabel = 'التالي: التظليل والتوزيع ←';
    } else if (showNext && s.activeView === 'shading') {
      nextView = 'sizing';
      nextLabel = 'التالي: التحجيم والجدوى ←';
    } else if (showNext && s.activeView === 'sizing') {
      nextView = 'report';
      nextLabel = 'التالي: التقرير الهندسي ←';
    }
    if (nextView) {
      cta.style.display = 'inline-flex';
      cta.dataset.nextView = nextView;
      cta.textContent = nextLabel;
    } else {
      cta.style.display = 'none';
      cta.dataset.nextView = '';
    }
  }
}

function syncHeaderAndLanding() {
  const s = store.state;
  const isShading = s.activeView === 'shading';
  const meta = SYSTEM_META[s.activeSystem] || SYSTEM_META.flatplate;

  const hemi = s.lat >= 0 ? 'N' : 'S';
  const locShort = s.siteRoof?.shortLabel || s.siteRoof?.label || `${Math.abs(s.lat).toFixed(1)}°${hemi}`;
  const gpsLblEl = document.getElementById('gps-label');
  if (gpsLblEl) gpsLblEl.textContent = locShort.split('—')[0].trim();
  const timePillEl = document.getElementById('header-time-pill');
  if (timePillEl) timePillEl.textContent = s.timeSource && s.timeSource !== 'افتراض' ? s.timeSource : formatHoursToClock(s.civilHour);
  document.getElementById('gps-dot')?.classList.toggle('live', s.gpsStatus === 'locked');
  document.getElementById('brand-subtitle').textContent = isShading
    ? 'استوديو التظليل والتوزيع (Shading Studio 2D/3D)'
    : meta.subtitle;

  syncSmartAnalyzerUI();

  if (s.locTimeOpen) syncLocTimeModal();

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
    const L = getModuleChordLength(s.shading.orientationMode, s.activeSystem, s.modulePresetId);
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
  } else if ((s.activeView === 'om' || s.activeView === 'faults') && s.omTab === 'diag' && !s.panelCompact) {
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
    setTxt('sh-pitch-kpi', `${sh.pitchM.toFixed(2)}m`);
    setTxt('sh-gcr-kpi', `${sd.instant.gcrPct.toFixed(0)}%`);
    setTxt('sh-saf-kpi', `${sd.heatmap.safPct.toFixed(1)}%`);
    setTxt('sh-setback-kpi', `${(sh.arraySetbackM || 0).toFixed(1)}m`);
    setTxt('sh-ben-primary', sd.benefit.primaryMetricVal);
    setTxt('sh-ben-usd', `$${Math.round(sd.benefit.totalBenefitUsdYr).toLocaleString('en-US')}/yr`);
    if (sd.obsLoss?.active) {
      const deltaM = sd.optimization?.zeroShadeSolution?.arraySetbackM ?? sd.obsLoss.arraySetbackDeltaM ?? 0;
      const sbBtn = document.getElementById('btn-sh-apply-setback');
      if (sbBtn) sbBtn.textContent = `🛡️ طبّق ارتداد الصفوف للداخل (${deltaM.toFixed(1)} م)`;
    }
    const cBp = document.getElementById('sh-roof-blueprint');
    if (cBp && computed.roofLayout) drawRoofLayoutBlueprint(cBp, computed.roofLayout, s.selectedLayoutOption);
    const cShIv = document.getElementById('sh-iv-preview');
    if (cShIv) drawShadingIvPreview(cShIv, sd.instant, sh.orientationMode);
    const cHm = document.getElementById('sh-heatmap');
    if (cHm) drawAnnualHeatmap12x24(cHm, sd.heatmap, s.dayOfYear, s.civilHour);
    const cHz = document.getElementById('sh-horizon');
    if (cHz) drawHorizonObstructionChart(cHz, { lat: s.lat, lon: s.lon, tzOffset: s.tzOffset, cfg: sh });
    const cTr = document.getElementById('sh-tradeoff');
    if (cTr) drawGcrTradeoffChart(cTr, sd.optCurve, sh.pitchM);
  } else if (s.activeView === 'sizing' && !s.panelCompact) {
    const cCash = document.getElementById('chart-cashflow-25yr');
    if (cCash) drawCashflow25YrChart(cCash, sizingRes);
    const cPitch = document.getElementById('chart-row-pitch');
    if (cPitch) drawRowPitchSchematic(cPitch, sizingRes.rowPitch);
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const tInp = document.getElementById('input-sz-tariff');
    if (tInp && document.activeElement !== tInp) tInp.value = s.sizing.tariffUsd.toFixed(3);
    const tSl = document.getElementById('slider-sz-tariff');
    if (tSl && document.activeElement !== tSl) tSl.value = s.sizing.tariffUsd;
    setTxt('val-sz-tariff', `$${s.sizing.tariffUsd.toFixed(3)}/kWh`);
    const fInp = document.getElementById('input-sz-fuel');
    if (fInp && document.activeElement !== fInp) fInp.value = s.sizing.fuelPriceUsd.toFixed(3);
    const fSl = document.getElementById('slider-sz-fuel');
    if (fSl && document.activeElement !== fSl) fSl.value = s.sizing.fuelPriceUsd;
    setTxt('val-sz-fuel', `$${s.sizing.fuelPriceUsd.toFixed(3)}/L`);
    setTxt('sz-count', `${sizingRes.primaryCount} وحدة`);
    setTxt('sz-cap', sizingRes.capacityText);
    setTxt('sz-store', sizingRes.storageText);
    setTxt('sz-area', `${Math.round(sizingRes.areaM2)} m² | ${sizingRes.annualMwh.toFixed(1)} MWh/yr`);
    setTxt('sz-capex', `$${Math.round(sizingRes.capexUsd).toLocaleString('en-US')} | ${sizingRes.paybackLabel || `${sizingRes.paybackYears.toFixed(1)} سنة`}`);
    setTxt('sz-econ-pb', sizingRes.economicPaybackYears ? `${sizingRes.economicPaybackYears.toFixed(1)} سنة (بدون دعم)` : '—');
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
  renderDrawerContent(drawerEl, store.state);
  drawerEl.classList.toggle('open', store.state.drawerOpen);
  drawerBackdropEl.classList.toggle('open', store.state.drawerOpen);

  drawerEl.querySelector('#btn-drawer-close')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    syncDrawer();
  });
  drawerEl.querySelector('#btn-drawer-clear-saved')?.addEventListener('click', performResetAll);
  drawerEl.querySelector('#btn-toggle-secret')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    toggleSecretMode();
  });

  drawerEl.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('welcome-overlay')?.classList.remove('open');
      const view = btn.getAttribute('data-view');
      const omTab = btn.getAttribute('data-om-tab');
      if (omTab) store.state.omTab = omTab;
      if (store.state.liveLabOpen) toggleLiveLab(false);
      store.setView(view);
    });
  });

  drawerEl.querySelector('[data-action="open-livelab"]')?.addEventListener('click', () => {
    store.state.drawerOpen = false;
    toggleLiveLab(!store.state.liveLabOpen);
    syncDrawer();
  });

  drawerEl.querySelector('[data-action="open-map-drawer"]')?.addEventListener('click', () => {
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
  closeLocTimeModal();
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
  store.state.gpsLabel = 'كلية الهندسة — طرابلس';
  store.state.locationSource = 'افتراض';
  store.state.timeSource = 'افتراض';
  store.saveToStorage();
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
  showToast('تمت إعادة تعيين جميع الأنظمة الثلاثة ومسح البيانات المحفوظة ✓');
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
    const ensureObsList = () => {
      if (!Array.isArray(sh.obstacles)) sh.obstacles = [];
      if (sh.obstacles.length === 0 && sh.obstacleType && sh.obstacleType !== 'none') {
        sh.obstacles.push({
          id: 'obs-1',
          label: sh.obstacleType === 'wall' ? 'جدار / سور' : sh.obstacleType === 'tank' ? 'خزان مياه' : 'مبنى مجاور',
          type: sh.obstacleType,
          heightM: sh.obstacleHeightM || 6,
          distM: sh.obstacleDistM || 7,
          widthM: sh.obstacleWidthM || 6,
          azDeg: sh.obstacleAzDeg ?? 180,
          source: sh.obstacleSource || 'يدوي'
        });
      }
      return sh.obstacles;
    };
    const syncLegacyFromObsList = () => {
      const list = ensureObsList();
      const idx = Math.max(0, Math.min(list.length - 1, Number(sh.selectedObsIndex) || 0));
      sh.selectedObsIndex = idx;
      const activeObs = list[idx];
      if (!activeObs || list.length === 0) {
        sh.obstacleType = 'none';
      } else {
        sh.obstacleType = activeObs.type;
        sh.obstacleHeightM = activeObs.heightM;
        sh.obstacleDistM = activeObs.distM;
        sh.obstacleWidthM = activeObs.widthM;
        sh.obstacleAzDeg = activeObs.azDeg;
        sh.obstacleSource = activeObs.source || 'يدوي';
      }
      store.saveToStorage();
    };

    sectionSheetEl.querySelectorAll('[data-sh-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.mode = b.dataset.shMode === 'quick' ? 'quick' : 'roof';
        store.saveToStorage();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelectorAll('[data-layout-opt]').forEach((b) =>
      b.addEventListener('click', () => {
        s.selectedLayoutOption = b.dataset.layoutOpt === 'option2' ? 'option2' : 'option1';
        store.saveToStorage();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#select-sh-module')?.addEventListener('change', (e) => {
      s.modulePresetId = e.target.value;
      store.saveToStorage();
      rebuildActiveSheet();
    });
    const rowsInputEl = sectionSheetEl.querySelector('#input-sh-rows');
    rowsInputEl?.addEventListener('input', (e) => {
      const v = clamp(Math.round(Number(e.target.value) || 1), 1, 80);
      sh.rowCountManual = v;
      sh.rowCount = clamp(v, 1, 6);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    rowsInputEl?.addEventListener('change', () => rebuildActiveSheet());
    sectionSheetEl.querySelector('#btn-sh-rows-auto')?.addEventListener('click', () => {
      sh.rowCountManual = null;
      store.saveToStorage();
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#btn-sh-next-sizing')?.addEventListener('click', () => {
      store.setView('sizing');
    });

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
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sh-hour')?.addEventListener('input', (e) => {
      s.civilHour = Number(e.target.value);
      s.timeSource = 'يدوي';
      sh.scanningDay = false;
      sh.scanPausedAlert = null;
      document.getElementById('val-sh-hour').textContent = formatHoursToClock(s.civilHour);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot());
    });
    sectionSheetEl.querySelectorAll('[data-sh-orient]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.orientationMode = b.dataset.shOrient;
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        store.saveToStorage();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#btn-sh-winter')?.addEventListener('click', () => {
      s.dayOfYear = s.lat >= 0 ? 355 : 172;
      s.civilHour = 9.0;
      s.timeSource = 'شتاء';
      sh.scanningDay = false;
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      store.saveToStorage();
      rebuildActiveSheet();
      showToast(
        s.lat >= 0
          ? 'تم ضبط التاريخ على الانقلاب الشتوي (21 ديسمبر) الساعة 09:00 صباحاً'
          : 'تم ضبط التاريخ على الانقلاب الشتوي الجنوبي (21 يونيو) الساعة 09:00 صباحاً'
      );
    });
    const runFullYearOptimizer = () => {
      const unitKwh = getAnnualUnitYieldKwh(s);
      const opt = optimizeFullYearShading({
        lat: s.lat,
        lon: s.lon,
        tzOffset: s.tzOffset,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        activeSystem: s.activeSystem,
        modulePresetId: s.modulePresetId,
        cfg: sh,
        roofMetrics: s.siteRoof?.metrics || null,
        unitAnnualKwh: unitKwh
      });
      if (!opt.changed) {
        showToast('✓ التصميم مستقر بالفعل عند أفضل حل ممكن');
        return;
      }
      const sol = opt.zeroShadeSolution;
      sh.pitchM = sol.pitchM;
      sh.arraySetbackM = sol.setbackM ?? sol.arraySetbackM ?? sh.arraySetbackM ?? 0;
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      store.saveToStorage();
      rebuildActiveSheet();
      if (sol.impossibleReasonAr) {
        showToast(`⚠ أفضل حل ضمن حدود السطح: D = ${sh.pitchM.toFixed(2)}m | ارتداد ${(sh.arraySetbackM || 0).toFixed(1)}m`);
      } else {
        showToast(`✓ تم تحسين التظليل بالكامل: D = ${sh.pitchM.toFixed(2)}m | ارتداد ${(sh.arraySetbackM || 0).toFixed(1)}m`);
      }
    };
    const applyOptimizerVariant = (pickFn, toastPrefix) => {
      const unitKwh = getAnnualUnitYieldKwh(s);
      const opt = optimizeFullYearShading({
        lat: s.lat,
        lon: s.lon,
        tzOffset: s.tzOffset,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        activeSystem: s.activeSystem,
        modulePresetId: s.modulePresetId,
        cfg: sh,
        roofMetrics: s.siteRoof?.metrics || null,
        unitAnnualKwh: unitKwh
      });
      const sol = pickFn(opt);
      if (!sol) return;
      if (Number.isFinite(sol.pitchM)) sh.pitchM = sol.pitchM;
      if (Number.isFinite(sol.arraySetbackM)) sh.arraySetbackM = sol.arraySetbackM;
      else if (Number.isFinite(sol.setbackM)) sh.arraySetbackM = sol.setbackM;
      if (sol.orientationMode) sh.orientationMode = sol.orientationMode;
      if (Number.isFinite(sol.tiltDeg)) s.tiltDeg = sol.tiltDeg;
      else if (Number.isFinite(sol.candTilt)) s.tiltDeg = sol.candTilt;
      sh.scanPausedAlert = null;
      sh.scanReport = null;
      store.saveToStorage();
      rebuildActiveSheet();
      const msg = typeof toastPrefix === 'function' ? toastPrefix(sol) : toastPrefix;
      showToast(`${msg} (D = ${sh.pitchM.toFixed(2)}m)`);
    };
    sectionSheetEl.querySelector('#btn-sh-optimize-all')?.addEventListener('click', runFullYearOptimizer);
    sectionSheetEl.querySelector('#btn-sh-optimize')?.addEventListener('click', runFullYearOptimizer);
    sectionSheetEl.querySelector('#btn-sh-apply-econ')?.addEventListener('click', () =>
      applyOptimizerVariant((opt) => opt.economicOptimum, '✓ تم تطبيق الخيار الأمثل اقتصادياً لأعلى عائد سنوي')
    );
    sectionSheetEl.querySelector('#btn-sh-apply-landscape')?.addEventListener('click', () =>
      applyOptimizerVariant((opt) => opt.landscapeAlternative, '✓ تم التحويل للوضع العرضي Landscape')
    );
    sectionSheetEl.querySelector('#btn-sh-apply-lowtilt')?.addEventListener('click', () =>
      applyOptimizerVariant((opt) => opt.lowerTiltAlternative, () => `✓ تم خفض زاوية الميل إلى ${Math.round(s.tiltDeg)}°`)
    );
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
        tiltDeg: s.tiltDeg, azimuthDeg: s.azimuthDeg, cfg: sh,
        activeSystem: s.activeSystem, modulePresetId: s.modulePresetId,
        roofMetrics: s.siteRoof?.metrics || null
      });
      const newSafPct = nextRep.beforeAfter.beforeSafPct;
      const newKwhYr = baseKwhYr * (newSafPct / Math.max(1, baseSafPct));
      const gainKwhYr = Math.max(0, newKwhYr - baseKwhYr);
      const gainUsdYr = gainKwhYr * (s.sizing.tariffUsd ?? sh.tariffUsd ?? 0.011);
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
      store.saveToStorage();
      rebuildActiveSheet();
    };

    sectionSheetEl.querySelector('#btn-sh-autofix-rows')?.addEventListener('click', () => {
      const rep = sh.scanReport;
      const targetPitch = rep ? rep.recommendedPitchM : Number(getShadingData(s).safePitchWinter.toFixed(2));
      applyScanFix(`ضبط مسافة الصفوف إلى ${targetPitch.toFixed(2)}m`, () => {
        sh.pitchM = targetPitch;
      });
      showToast(`✓ تم ضبط مسافة الصفوف إلى D = ${sh.pitchM.toFixed(2)}m بالمعادلات!`);
    });
    sectionSheetEl.querySelector('#btn-sh-autofix-obs')?.addEventListener('click', () => {
      const rep = sh.scanReport;
      const sdNow = getShadingData(s);
      const targetSetback = Number((
        rep?.beforeAfter?.fixedArraySetbackM ??
        sdNow.obsLoss?.arraySetbackDeltaM ??
        sh.arraySetbackM ??
        0
      ).toFixed(1));
      applyScanFix(`ارتداد الصفوف للداخل ${targetSetback.toFixed(1)}m`, () => {
        sh.arraySetbackM = Math.max(sh.arraySetbackM || 0, targetSetback);
      });
      showToast(`✓ تم تطبيق الارتداد الآمن للصفوف للداخل (${sh.arraySetbackM.toFixed(1)}m) دون تحريك المبنى`);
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
    sectionSheetEl.querySelector('#btn-sh-fix-all-seasons')?.addEventListener('click', runFullYearOptimizer);

    // Tab 2: Multi-Obstacles & Safe Setback
    sectionSheetEl.querySelector('#btn-sh-pin-obs')?.addEventListener('click', () => {
      s.pinObstacles = !s.pinObstacles;
      store.saveToStorage();
      rebuildActiveSheet();
      showToast(s.pinObstacles ? '📌 تم تثبيت العوائق (لن تُمسح عند تبديل السطح)' : 'تم إلغاء تثبيت العوائق');
    });
    sectionSheetEl.querySelector('#btn-sh-assume-obs')?.addEventListener('click', () => {
      const list = ensureObsList();
      if (list.length >= 4) {
        showToast('الحد الأقصى 4 عوائق متزامنة');
        return;
      }
      list.push({
        id: `obs-assume-${Date.now()}`,
        label: 'مبنى افتراضي (10م)',
        type: 'building',
        heightM: 10,
        distM: 5.5,
        widthM: 8,
        azDeg: s.lat >= 0 ? 180 : 0,
        source: 'افتراض'
      });
      sh.selectedObsIndex = list.length - 1;
      syncLegacyFromObsList();
      rebuildActiveSheet();
      showToast('✓ تم إضافة مبنى افتراضي (10م) لحساب الحالة (ب)');
    });
    sectionSheetEl.querySelector('#btn-sh-add-obs')?.addEventListener('click', () => {
      const list = ensureObsList();
      if (list.length >= 4) return;
      const presets = [
        { label: 'جدار غربي', type: 'wall', heightM: 4.5, distM: 4.5, widthM: 7, azDeg: 255 },
        { label: 'خزان مياه', type: 'tank', heightM: 5.0, distM: 5.0, widthM: 3.5, azDeg: 135 },
        { label: 'مبنى شرقي', type: 'building', heightM: 8.5, distM: 7.0, widthM: 6, azDeg: 115 }
      ];
      const pick = presets[(list.length - 1) % presets.length];
      list.push({ id: `obs-${Date.now()}`, ...pick, source: 'يدوي' });
      sh.selectedObsIndex = list.length - 1;
      syncLegacyFromObsList();
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelectorAll('[data-sh-select-obs]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.selectedObsIndex = Number(b.dataset.shSelectObs) || 0;
        syncLegacyFromObsList();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelectorAll('[data-sh-del-obs]').forEach((b) =>
      b.addEventListener('click', () => {
        const list = ensureObsList();
        const idx = Number(b.dataset.shDelObs);
        list.splice(idx, 1);
        sh.selectedObsIndex = Math.max(0, Math.min(sh.selectedObsIndex || 0, list.length - 1));
        syncLegacyFromObsList();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelectorAll('[data-sh-obs]').forEach((b) =>
      b.addEventListener('click', () => {
        const nextType = b.dataset.shObs;
        const list = ensureObsList();
        if (nextType === 'none') {
          sh.obstacles = [];
          sh.obstacleType = 'none';
          sh.selectedObsIndex = 0;
        } else if (list.length === 0) {
          list.push({
            id: `obs-${Date.now()}`,
            label: nextType === 'wall' ? 'جدار / سور' : nextType === 'tank' ? 'خزان مياه' : 'مبنى مجاور',
            type: nextType,
            heightM: sh.obstacleHeightM || 6,
            distM: sh.obstacleDistM || 6,
            widthM: 6,
            azDeg: s.lat >= 0 ? 180 : 0,
            source: 'يدوي'
          });
          sh.selectedObsIndex = 0;
        } else {
          const idx = Math.max(0, Math.min(list.length - 1, sh.selectedObsIndex || 0));
          list[idx].type = nextType;
          list[idx].label = nextType === 'wall' ? 'جدار / سور' : nextType === 'tank' ? 'خزان مياه' : 'مبنى مجاور';
        }
        sh.scanPausedAlert = null;
        sh.scanReport = null;
        syncLegacyFromObsList();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelectorAll('[data-sh-floors]').forEach((b) =>
      b.addEventListener('click', () => {
        const list = ensureObsList();
        if (list.length === 0) return;
        const idx = Math.max(0, Math.min(list.length - 1, sh.selectedObsIndex || 0));
        list[idx].heightM = Number(b.dataset.shFloors) * 3.5;
        list[idx].source = 'يدوي';
        sh.scanReport = null;
        syncLegacyFromObsList();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-sh-obsh')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const list = ensureObsList();
      if (list.length > 0) {
        const idx = Math.max(0, Math.min(list.length - 1, sh.selectedObsIndex || 0));
        list[idx].heightM = val;
        list[idx].source = 'يدوي';
      }
      sh.obstacleHeightM = val;
      sh.scanReport = null;
      document.getElementById('val-sh-obsh').textContent = `${val.toFixed(1)} m`;
      syncLegacyFromObsList();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sh-obsd')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const list = ensureObsList();
      if (list.length > 0) {
        const idx = Math.max(0, Math.min(list.length - 1, sh.selectedObsIndex || 0));
        list[idx].distM = val;
      }
      sh.obstacleDistM = val;
      sh.scanReport = null;
      document.getElementById('val-sh-obsd').textContent = `${val.toFixed(1)} m`;
      syncLegacyFromObsList();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sh-obsaz')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const list = ensureObsList();
      if (list.length > 0) {
        const idx = Math.max(0, Math.min(list.length - 1, sh.selectedObsIndex || 0));
        list[idx].azDeg = val;
      }
      sh.obstacleAzDeg = val;
      sh.scanReport = null;
      document.getElementById('val-sh-obsaz').textContent = `${Math.round(val)}°`;
      syncLegacyFromObsList();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#btn-sh-apply-setback')?.addEventListener('click', () => {
      const sd = getShadingData(s);
      if (sd.obsLoss?.active) {
        const deltaM = sd.optimization?.zeroShadeSolution?.arraySetbackM ?? sd.obsLoss.arraySetbackDeltaM ?? 0;
        sh.arraySetbackM = Number(Math.max(sh.arraySetbackM || 0, deltaM).toFixed(2));
        sh.scanReport = null;
        store.saveToStorage();
        rebuildActiveSheet();
        showToast(`🛡️ تم ضبط ارتداد الصفوف للداخل (${sh.arraySetbackM.toFixed(1)} م) دون تحريك المبنى`);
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
      const areaValEl = document.getElementById('val-sh-area');
      if (areaValEl) areaValEl.textContent = `${sh.roofAreaM2} m²`;
      updateActiveViewDynamics(computeSnapshot(true));
      store.saveToStorage();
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
  } else if (s.activeView === 'om' || s.activeView === 'faults' || s.activeView === 'audit') {
    const activeTab = s.activeView === 'audit' ? 'audit' : (s.omTab || 'diag');
    sectionSheetEl.querySelectorAll('[data-om-tab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        store.setOmTab(btn.dataset.omTab);
      })
    );
    sectionSheetEl.querySelector('#btn-om-next-report')?.addEventListener('click', () => {
      store.setView('report');
    });

    if (activeTab === 'audit') {
      sectionSheetEl.querySelector('#input-audit-irr')?.addEventListener('input', (e) => {
        s.audit.measuredIrr = clamp(Number(e.target.value) || 50, 50, 1500);
        store.saveToStorage();
        rebuildActiveSheet();
      });
      sectionSheetEl.querySelector('#input-audit-out')?.addEventListener('input', (e) => {
        s.audit.measuredOut = Math.max(0, Number(e.target.value) || 0);
        store.saveToStorage();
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
    } else if (activeTab === 'diag') {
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
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#slider-sz-autonomy')?.addEventListener('input', (e) => {
      s.sizing.autonomyDays = Number(e.target.value);
      document.getElementById('val-sz-autonomy').textContent = `${s.sizing.autonomyDays.toFixed(1)} يوم`;
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelectorAll('[data-tariff-profile]').forEach((b) =>
      b.addEventListener('click', () => {
        store.applyTariffProfile(b.dataset.tariffProfile);
        store.saveToStorage();
        rebuildActiveSheet();
      })
    );
    sectionSheetEl.querySelector('#slider-sz-tariff')?.addEventListener('input', (e) => {
      store.setTariffUsd(Number(e.target.value), true);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#input-sz-tariff')?.addEventListener('input', (e) => {
      const raw = Number(e.target.value);
      if (!Number.isFinite(raw) || raw <= 0) return;
      store.setTariffUsd(raw, true);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#input-sz-tariff')?.addEventListener('change', () => rebuildActiveSheet());
    sectionSheetEl.querySelector('#slider-sz-fuel')?.addEventListener('input', (e) => {
      store.setFuelPriceUsd(Number(e.target.value), true);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#input-sz-fuel')?.addEventListener('input', (e) => {
      const raw = Number(e.target.value);
      if (!Number.isFinite(raw) || raw <= 0) return;
      store.setFuelPriceUsd(raw, true);
      store.saveToStorage();
      updateActiveViewDynamics(computeSnapshot(true));
    });
    sectionSheetEl.querySelector('#input-sz-fuel')?.addEventListener('change', () => rebuildActiveSheet());
    sectionSheetEl.querySelector('#btn-sizing-next-report')?.addEventListener('click', () => {
      store.setView('report');
    });
  } else if (s.activeView === 'compare') {
    sectionSheetEl.querySelector('#select-cmp-facility')?.addEventListener('change', (e) => {
      s.facilityType = e.target.value;
      if (s.benchmark?.result) s.benchmark.result = computeRoofBenchmarkResult();
      store.saveToStorage();
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#select-cmp-need')?.addEventListener('change', (e) => {
      s.energyNeed = e.target.value;
      if (s.energyNeed === 'industrial_heat' && s.targetTempC < 120) s.targetTempC = 160;
      else if (s.energyNeed === 'dhw' && s.targetTempC > 95) s.targetTempC = 60;
      if (s.benchmark?.result) s.benchmark.result = computeRoofBenchmarkResult();
      store.saveToStorage();
      rebuildActiveSheet();
    });
    sectionSheetEl.querySelector('#input-cmp-temp')?.addEventListener('change', (e) => {
      s.targetTempC = clamp(Number(e.target.value) || 55, 35, 350);
      if (s.benchmark?.result) s.benchmark.result = computeRoofBenchmarkResult();
      store.saveToStorage();
      rebuildActiveSheet();
    });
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
    sectionSheetEl.querySelector('#btn-rep-clear-fields')?.addEventListener('click', () => {
      s.reportMeta = { researcher: '', title: '', notes: '' };
      store.saveToStorage();
      rebuildActiveSheet();
      showToast('تم مسح حقول التقرير');
    });
    const syncMeta = (id, key) => {
      sectionSheetEl.querySelector(`#${id}`)?.addEventListener('input', (e) => {
        s.reportMeta[key] = e.target.value;
        store.saveToStorage();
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

function applyLocation(lat, lon, tzOffset, fromGps = false, sourceTag = null) {
  const s = store.state;
  const prevHemi = s.lat >= 0;
  s.lat = clamp(lat, -66, 66);
  s.lon = clamp(lon, -180, 180);
  s.tzOffset = tzOffset;
  s.azimuthDeg = equatorAzimuth(s.lat);
  s.tiltDeg = annualOptimalTilt(s.lat);
  s.gpsStatus = fromGps ? 'locked' : 'manual';
  s.locationSource = sourceTag || (fromGps ? 'GPS' : 'يدوي');
  s.gpsLabel = `${fromGps ? 'GPS حي' : 'يدوي'}: ${Math.abs(s.lat).toFixed(2)}°${s.lat >= 0 ? 'N' : 'S'}`;

  store.applyTariffProfile(null, { preserveManual: true });
  if ((s.lat >= 0) !== prevHemi) scene3D.resetCameraToFront(s.azimuthDeg);
  store.notify('location');
  syncLiveLabBadges();
  refreshRadiationForCurrentLocation({ silent: true });
}

function doyToIsoDate(doy) {
  const year = new Date().getFullYear();
  const dt = new Date(year, 0, clamp(Math.round(doy || 172), 1, 365));
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function isoDateToDoy(isoStr) {
  if (!isoStr) return getTodayDayOfYear();
  const [y, m, d] = isoStr.split('-').map(Number);
  if (!y || !m || !d) return getTodayDayOfYear();
  const target = new Date(y, m - 1, d);
  const start = new Date(y, 0, 0);
  return clamp(Math.floor((target - start) / 86400000), 1, 365);
}

function syncLocTimeModal() {
  const s = store.state;
  document.getElementById('loctime-backdrop')?.classList.toggle('open', Boolean(s.locTimeOpen));
  document.getElementById('loctime-modal')?.classList.toggle('open', Boolean(s.locTimeOpen));
  if (!s.locTimeOpen) return;

  const srcLocEl = document.getElementById('loctime-loc-source');
  if (srcLocEl) srcLocEl.textContent = s.locationSource || 'افتراض';
  const srcTimeEl = document.getElementById('loctime-time-source');
  if (srcTimeEl) srcTimeEl.textContent = s.timeSource || 'افتراض';
  const radSrcEl = document.getElementById('loctime-rad-source');
  if (radSrcEl) {
    radSrcEl.textContent = s.climateData?.dataTag
      ? `${s.climateData.dataTag} · ${s.climateData.source}`
      : 'جاري التحميل / تقدير';
  }
  const roofBadge = document.getElementById('loctime-roof-badge');
  if (roofBadge) {
    const area = s.siteRoof?.metrics?.areaM2 ? ` (${Math.round(s.siteRoof.metrics.areaM2)} m²)` : '';
    roofBadge.textContent = `${s.siteRoof?.label || s.gpsLabel || 'موقع مخصص'}${area}`;
  }
  const latInp = document.getElementById('input-loctime-lat');
  if (latInp && document.activeElement !== latInp) latInp.value = s.lat.toFixed(3);
  const lonInp = document.getElementById('input-loctime-lon');
  if (lonInp && document.activeElement !== lonInp) lonInp.value = s.lon.toFixed(3);
  const dateInp = document.getElementById('input-loctime-date');
  if (dateInp && document.activeElement !== dateInp) dateInp.value = doyToIsoDate(s.dayOfYear);
  const hrSl = document.getElementById('slider-loctime-hour');
  if (hrSl && document.activeElement !== hrSl) hrSl.value = s.civilHour;
  const hrVal = document.getElementById('val-loctime-hour');
  if (hrVal) hrVal.textContent = formatHoursToClock(s.civilHour);
}

function openLocTimeModal() {
  store.state.locTimeOpen = true;
  store.state.scenariosOpen = false;
  store.state.drawerOpen = false;
  syncLocTimeModal();
}

function closeLocTimeModal() {
  store.state.locTimeOpen = false;
  syncLocTimeModal();
}

async function triggerGPS() {
  store.state.gpsStatus = 'detecting';
  showToast('جارٍ تحديد الموقع تلقائياً (GPS / الشبكة)...');
  try {
    const pos = await requestDeviceGPS();
    applyLocation(pos.lat, pos.lon, pos.tzOffset, true, 'GPS');
    if (store.state.activeView !== 'monitor') rebuildActiveSheet();
    syncLocTimeModal();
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
    document.getElementById('welcome-overlay')?.classList.remove('open');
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
      pv: 'النظام الكهروضوئي (PV System)'
    };
    showToast(`تم التبديل إلى: ${labels[sys]}`);
  });
});

document.getElementById('btn-sys-shading')?.addEventListener('click', () => {
  document.getElementById('welcome-overlay')?.classList.remove('open');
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
    if (store.state.dayOfYear === 172 && Math.abs(store.state.civilHour - 12.2) < 0.2) {
      store.state.dayOfYear = store.state.lat >= 0 ? 355 : 172;
      store.state.civilHour = 9.5;
      store.state.timeSource = 'شتاء';
    }
    scene3D.setShadingMode(true);
    store.setView('shading');
    scene3D.resetCameraToFront(store.state.azimuthDeg);
    showToast('استوديو التظليل والتوزيع 2D/3D جاهز للتحليل');
  }
});

// Smart Analyzer Popover + Floating Next CTA (v9)
document.getElementById('btn-smart-analyzer')?.addEventListener('click', () => {
  document.getElementById('welcome-overlay')?.classList.remove('open');
  store.state.smartAnalyzerOpen = !store.state.smartAnalyzerOpen;
  if (store.state.smartAnalyzerOpen) {
    store.state.drawerOpen = false;
    store.state.locTimeOpen = false;
    store.state.scenariosOpen = false;
    syncDrawer();
    syncLocTimeModal();
  }
  syncSmartAnalyzerUI();
});

const closeSmartAnalyzerPopover = () => {
  store.state.smartAnalyzerOpen = false;
  syncSmartAnalyzerUI();
};
document.getElementById('smart-analyzer-backdrop')?.addEventListener('click', closeSmartAnalyzerPopover);
document.getElementById('btn-close-smart-analyzer')?.addEventListener('click', closeSmartAnalyzerPopover);

document.querySelectorAll('#smart-analyzer-steps [data-analyzer-step]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('welcome-overlay')?.classList.remove('open');
    closeSmartAnalyzerPopover();
    const step = btn.dataset.analyzerStep;
    if (!step) return;
    if (step === 'map') {
      openRoofMapModal();
      return;
    }
    if (store.state.liveLabOpen) toggleLiveLab(false);
    store.setView(step);
  });
});

document.getElementById('floating-next-cta')?.addEventListener('click', (e) => {
  const nextView = e.currentTarget?.dataset?.nextView;
  if (!nextView) return;
  if (store.state.liveLabOpen) toggleLiveLab(false);
  store.setView(nextView);
});

// Welcome Overlay CTAs
document.getElementById('btn-welcome-start-map')?.addEventListener('click', () => {
  document.getElementById('welcome-overlay')?.classList.remove('open');
  openRoofMapModal();
});
document.getElementById('btn-welcome-dismiss')?.addEventListener('click', () => {
  document.getElementById('welcome-overlay')?.classList.remove('open');
});

// Unified Location & Time Modal Events
document.getElementById('btn-open-loc-time')?.addEventListener('click', openLocTimeModal);
document.getElementById('btn-close-loctime')?.addEventListener('click', closeLocTimeModal);
document.getElementById('loctime-backdrop')?.addEventListener('click', closeLocTimeModal);
document.getElementById('btn-loctime-gps')?.addEventListener('click', triggerGPS);
document.getElementById('btn-loctime-open-map')?.addEventListener('click', () => {
  closeLocTimeModal();
  openRoofMapModal();
});
document.getElementById('btn-loctime-apply-coords')?.addEventListener('click', () => {
  const lat = Number(document.getElementById('input-loctime-lat')?.value);
  const lon = Number(document.getElementById('input-loctime-lon')?.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  applyLocation(lat, lon, inferTimezoneFromLon(lon), false, 'يدوي');
  closeLocTimeModal();
  showToast(`✓ تم تطبيق الإحداثيات (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`);
});
document.getElementById('btn-loctime-now')?.addEventListener('click', () => {
  const now = new Date();
  store.state.dayOfYear = getTodayDayOfYear();
  store.state.civilHour = clamp(now.getHours() + now.getMinutes() / 60, 0, 23.95);
  store.state.playing24h = false;
  store.state.timeSource = 'الآن';
  store.state.shading.scanReport = null;
  store.notify('time');
  syncLocTimeModal();
  if (store.state.activeView !== 'monitor') rebuildActiveSheet();
  showToast(`⏱️ تمت استعادة الوقت الحقيقي (${formatHoursToClock(store.state.civilHour)})`);
});
document.querySelectorAll('[data-loctime-doy]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const doy = Number(btn.dataset.loctimeDoy);
    store.state.dayOfYear = doy;
    store.state.playing24h = false;
    store.state.timeSource = doy === 355 ? 'شتاء' : doy === 172 ? 'صيف' : 'اعتدال';
    store.state.shading.scanReport = null;
    store.notify('time');
    syncLocTimeModal();
    if (store.state.activeView !== 'monitor') rebuildActiveSheet();
  });
});
document.getElementById('input-loctime-date')?.addEventListener('change', (e) => {
  store.state.dayOfYear = isoDateToDoy(e.target.value);
  store.state.timeSource = 'يدوي';
  store.state.shading.scanReport = null;
  store.notify('time');
  syncLocTimeModal();
  if (store.state.activeView !== 'monitor') rebuildActiveSheet();
});
document.getElementById('slider-loctime-hour')?.addEventListener('input', (e) => {
  store.state.civilHour = Number(e.target.value);
  store.state.playing24h = false;
  store.state.timeSource = 'يدوي';
  const hrVal = document.getElementById('val-loctime-hour');
  if (hrVal) hrVal.textContent = formatHoursToClock(store.state.civilHour);
  store.notify('time');
  syncHeaderAndLanding();
  updateActiveViewDynamics(computeSnapshot());
});

// Wire Static Chrome & Landing Events
document.getElementById('btn-menu').addEventListener('click', () => {
  document.getElementById('welcome-overlay')?.classList.remove('open');
  store.state.drawerOpen = !store.state.drawerOpen;
  syncDrawer();
});
drawerBackdropEl.addEventListener('click', () => {
  store.state.drawerOpen = false;
  syncDrawer();
});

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
    s.activeView = 'om';
    s.omTab = 'diag';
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
    s.shading.subTab = 'rows';
    s.shading.benefitMode = 'cooling';
    s.shading.roofInsulated = false;
    s.shading.roofAreaM2 = 220;
    s.shading.mode = 'quick';
    scene3D.setShadingMode(true);
    s.activeView = 'shading';
    scene3D.resetCameraToFront(s.azimuthDeg);
    rebuildActiveSheet();
    const benDetails = document.getElementById('sh-benefits-details');
    if (benDetails) benDetails.open = true;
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
      else if (store.state.locTimeOpen) closeLocTimeModal();
      else if (store.state.smartAnalyzerOpen) {
        store.state.smartAnalyzerOpen = false;
        syncSmartAnalyzerUI();
      } else if (store.state.chartsModalOpen) closeChartsModal();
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

window.addEventListener('offline', () => {
  showToast('⚠ انقطع الاتصال بالإنترنت: صور الخريطة والبحث يحتاجان اتصالاً، بينما الحسابات و 3D تعمل محلياً.');
});
window.addEventListener('online', () => {
  showToast('✓ عاد الاتصال بالإنترنت: الخريطة والبحث الجغرافي متاحان الآن.');
});

store.subscribe((_, reason) => {
  const isSh = store.state.activeView === 'shading';
  if (!isSh) store.state.shading.scanningDay = false;
  scene3D.setShadingMode(isSh);
  scene3D.setActiveSystem(store.state.activeSystem);
  syncHeaderAndLanding();
  syncDrawer();
  if (reason !== 'reset') store.saveToStorage();
  if (reason === 'view' || reason === 'system' || reason === 'omTab' || reason === 'location') rebuildActiveSheet();
});

// Initial UI Sync
syncHeaderAndLanding();
syncLiveLabBadges();
syncDrawer();
syncSecretAssistant();
if (store.state.activeView !== 'monitor') {
  scene3D.setShadingMode(store.state.activeView === 'shading');
  scene3D.setActiveSystem(store.state.activeSystem);
  rebuildActiveSheet();
}
refreshRadiationForCurrentLocation({ silent: true });

// Main 60fps Render Loop with background-tab pause, 20Hz Thermal Solver Stepping & Shading Full-Day Scan
let lastTime = performance.now();
let thermalAccum = 0;
let uiSyncAccum = 0;
let renderAccum = 0;
let lastRenderMs = 0;
let hasRenderedOnce = false;
let pendingThermalUpload = true;
let lastSceneStateKey = '';
let lastFrameOut = { probeScreen: null, probeUV: null, probeHitName: null };
let rafId = null;
let isTabPaused = typeof document !== 'undefined' ? document.hidden : false;

function scheduleTick() {
  if (isTabPaused || rafId !== null) return;
  rafId = requestAnimationFrame(tick);
}

function resumeSceneAndLighting() {
  if (typeof document !== 'undefined' && document.hidden) return;
  isTabPaused = false;
  lastTime = performance.now();
  lastRenderMs = 0;
  pendingThermalUpload = true;
  lastSceneStateKey = '';
  try {
    const s = store.state;
    const snap = computeSnapshot(false);
    scene3D.restoreLightingAndMaterials({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear,
      civilHour: s.civilHour,
      liveLabActive: s.liveLabOpen,
      effectiveGT: snap.effectiveGT,
      liveIrradiance: s.liveLab.irradiance
    });
  } catch {
    scene3D.restoreLightingAndMaterials();
  }
  scheduleTick();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      isTabPaused = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else {
      resumeSceneAndLighting();
    }
  });
}
if (typeof window !== 'undefined') {
  window.addEventListener('focus', resumeSceneAndLighting);
  window.addEventListener('pageshow', resumeSceneAndLighting);
}

function tick(now) {
  rafId = null;
  if (isTabPaused) return;
  scheduleTick();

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
        cfg: s.shading,
        activeSystem: s.activeSystem,
        modulePresetId: s.modulePresetId,
        roofMetrics: s.siteRoof?.metrics || null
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

  // Calm 0% -> 100% 3-System Comparison Sweep (Main 3D scene stays completely stationary!)
  if (s.benchmark?.running) {
    s.benchmark.progress = Math.min(100, s.benchmark.progress + wallDt * (100 / 2.6));
    const pct = Math.round(s.benchmark.progress);
    const nextPhase = s.benchmark.progress < 33 ? 'flatplate' : s.benchmark.progress < 66 ? 'concentrator' : 'pv';

    const livePctEl = document.getElementById('bench-live-pct');
    const liveBarEl = document.getElementById('bench-live-bar');
    if (livePctEl) livePctEl.textContent = `${pct}%`;
    if (liveBarEl) liveBarEl.style.width = `${pct}%`;

    if (s.benchmark.progress >= 100) {
      finishRoofBenchmark();
    } else if (nextPhase !== s.benchmark.phase) {
      s.benchmark.phase = nextPhase;
      rebuildActiveSheet();
    }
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
    s.liveLabOpen ||
    Math.abs(s.explode - (scene3D.collectorMesh?.explodeCurrent ?? 0)) > 0.01;

  const sceneStateKey = [
    s.activeSystem, s.activeView, s.lat.toFixed(1), s.dayOfYear, s.civilHour.toFixed(2),
    s.tiltDeg.toFixed(1), s.azimuthDeg.toFixed(1), s.explode.toFixed(2), s.glassOpacity.toFixed(2),
    s.flirEnabled ? 1 : 0, s.flirSplit.toFixed(2), s.liveLabOpen ? 1 : 0,
    s.params.windSpeed.toFixed(1), s.faults.dust ? 1 : 0, s.faults.uConfig ? 1 : 0,
    s.shading.pitchM, s.shading.arraySetbackM || 0, s.shading.roofAreaM2, s.shading.rowCount || 3, s.shading.orientationMode,
    s.shading.obstacleType, s.shading.obstacleHeightM, s.shading.obstacleDistM, s.shading.obstacleAzDeg,
    s.shading.benefitMode, JSON.stringify(getActiveObstacles(s.shading))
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
      liveLabActive: s.liveLabOpen, liveIrradiance: s.liveLab.irradiance, effectiveGT: computed.effectiveGT, thermalDirty: pendingThermalUpload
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

scheduleTick();
if (!isTabPaused) {
  setTimeout(resumeSceneAndLighting, 60);
}
