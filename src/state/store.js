import { DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS } from '../physics/collector.js';
import { DEFAULT_PTC_PARAMS, DEFAULT_PTC_FAULTS } from '../physics/concentrator.js';
import { DEFAULT_PV_PARAMS, DEFAULT_PV_FAULTS } from '../physics/pv.js';
import { DEFAULT_SHADING_CONFIG } from '../physics/shadingStudio.js';
import { annualOptimalTilt, equatorAzimuth, clamp } from '../physics/solar.js';

export function getTodayDayOfYear() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const diff = now - start;
  return clamp(Math.floor(diff / 86400000), 1, 365);
}

export function createInitialState() {
  const defaultLat = 32.8520;
  const defaultLon = 13.2196;
  return {
    activeSystem: 'flatplate', // 'flatplate' | 'concentrator' | 'pv'
    activeView: 'monitor', // 'monitor' | 'om' | 'ar' | 'shading' | 'sizing' | 'sunpath' | 'compare' | 'params' | 'report'
    omTab: 'diag', // 'diag' | 'audit' | 'maint'
    drawerOpen: false,
    secretOpen: false,
    secretPopupVisible: false,
    secretMode: 'run_and_explain',
    secretActiveKey: null,
    liveLabOpen: false,
    panelCompact: false,

    // Modals, Popovers & Unified Location/Time
    chartsModalOpen: false,
    activeKpiFormula: null,
    scenariosOpen: false,
    locTimeOpen: false,
    locationSource: 'افتراض', // 'GPS' | 'من الخريطة' | 'يدوي' | 'افتراض'
    timeSource: 'افتراض',     // 'الآن' | 'شتاء' | 'صيف' | 'اعتدال' | 'يدوي' | 'افتراض'

    // Satellite Roof Picker & Calm Morphing Benchmark State (v8)
    roofMapOpen: false,
    siteRoof: null,
    modulePresetId: 'std_400',
    pinObstacles: false,
    selectedLayoutOption: 'option1', // 'option1' | 'option2'
    benchmark: {
      running: false,
      progress: 0,
      phase: 'idle',
      selectedSystemId: null,
      result: null
    },

    // Shared Location & Time (Unified Single Source of Truth)
    lat: defaultLat,
    lon: defaultLon,
    tzOffset: 2,
    gpsStatus: 'manual',
    gpsLabel: 'وضع يدوي عام (30.0°N)',
    dayOfYear: 172,
    civilHour: 12.2,
    playing24h: false,
    playSpeed: 4,

    // Orientation
    tiltDeg: annualOptimalTilt(defaultLat),
    azimuthDeg: equatorAzimuth(defaultLat),
    freeCompass: false,

    // Shared 3D Inspection Tools
    explode: 0,
    glassOpacity: 0.22,
    flirEnabled: false,
    flirSplit: 0.52,
    activePopover: null,

    // System 1: Flat Plate
    params: { ...DEFAULT_COLLECTOR_PARAMS },
    faults: { ...DEFAULT_FAULTS },

    // System 2: Parabolic Trough Concentrator (PTC)
    ptcParams: { ...DEFAULT_PTC_PARAMS },
    ptcFaults: { ...DEFAULT_PTC_FAULTS },

    // System 3: 60-Cell PV System
    pvParams: { ...DEFAULT_PV_PARAMS },
    pvFaults: { ...DEFAULT_PV_FAULTS, shadedCells: [] },

    // Shading Studio & Site Planning State (Obstacle OFF by default!)
    shading: { ...DEFAULT_SHADING_CONFIG, showFourSeasons: false },

    // Enterprise Sizing & ROI Inputs
    sizing: {
      pvDemandKwh: 24,
      ptcLoadKw: 35,
      fpcLiters: 400,
      tariffUsd: 0.14,
      fuelPriceUsd: 0.95,
      autonomyDays: 1.0
    },

    // Field Measurement Audit (IEC 61724) State
    audit: {
      measuredIrr: 880,
      measuredOut: 0,
      measuredInitialized: false,
      logs: []
    },

    // Shared Field Sensors State
    liveLab: {
      tiltActive: false,
      tiltLocked: false,
      tiltErrorDeg: 0,
      tiltStatus: 'متوقف',
      camActive: false,
      camCalibrated: false,
      camState: 'ambient',
      camStatus: 'متوقف',
      irradiance: 850,
      micActive: false,
      micBlowing: false,
      micStatus: 'متوقف'
    },

    // WebAR
    arCalibOffset: 0,

    // Optional Report Metadata (commercial enterprise terms)
    reportMeta: {
      researcher: '',
      title: '',
      notes: ''
    }
  };
}

export const PROJECT_STORAGE_KEY = 'solar_platform_project_v8';

function normalizeLegacyView(view, currentOmTab = 'diag') {
  if (view === 'faults') return { view: 'om', omTab: 'diag' };
  if (view === 'audit') return { view: 'om', omTab: 'audit' };
  if (view === 'maintenance') return { view: 'om', omTab: 'maint' };
  return { view: view || 'monitor', omTab: currentOmTab || 'diag' };
}

export class AppStore {
  constructor() {
    this.state = createInitialState();
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    this.saveToStorage();
    for (const fn of this.listeners) {
      fn(this.state, reason);
    }
  }

  setSystem(systemId) {
    if (!['flatplate', 'concentrator', 'pv'].includes(systemId)) return;
    if (this.state.activeSystem === systemId) return;
    this.state.activeSystem = systemId;
    this.state.activePopover = null;
    this.state.audit.measuredInitialized = false;
    this.notify('system');
  }

  setView(view) {
    const mapped = normalizeLegacyView(view, this.state.omTab);
    this.state.activeView = mapped.view;
    this.state.omTab = mapped.omTab;
    this.state.drawerOpen = false;
    this.state.panelCompact = false;
    this.state.activeKpiFormula = null;
    this.state.scenariosOpen = false;
    this.state.locTimeOpen = false;
    this.state.roofMapOpen = false;
    if (mapped.view !== 'compare' && this.state.benchmark?.running) {
      this.state.benchmark = {
        ...this.state.benchmark,
        running: false,
        progress: 100,
        phase: 'done'
      };
    }
    if (mapped.view !== 'monitor' && this.state.liveLabOpen) {
      this.state.liveLabOpen = false;
    }
    this.notify('view');
  }

  setOmTab(tab) {
    if (!['diag', 'audit', 'maint'].includes(tab)) return;
    this.state.activeView = 'om';
    this.state.omTab = tab;
    this.notify('omTab');
  }

  setTariffUsd(val) {
    const clean = clamp(Number(val) || 0.14, 0.02, 1.5);
    this.state.sizing.tariffUsd = clean;
    this.state.shading.tariffUsd = clean;
  }

  saveToStorage() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const s = this.state;
      const payload = {
        v: 8,
        activeSystem: s.activeSystem,
        activeView: s.activeView,
        omTab: s.omTab,
        lat: s.lat,
        lon: s.lon,
        tzOffset: s.tzOffset,
        gpsStatus: s.gpsStatus,
        gpsLabel: s.gpsLabel,
        locationSource: s.locationSource,
        timeSource: s.timeSource,
        dayOfYear: s.dayOfYear,
        civilHour: s.civilHour,
        tiltDeg: s.tiltDeg,
        azimuthDeg: s.azimuthDeg,
        modulePresetId: s.modulePresetId,
        pinObstacles: s.pinObstacles,
        selectedLayoutOption: s.selectedLayoutOption,
        siteRoof: s.siteRoof,
        shading: s.shading,
        sizing: s.sizing,
        reportMeta: s.reportMeta
      };
      window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore private browsing / quota errors gracefully
    }
  }

  loadFromStorage() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
      if (!raw) return false;
      const saved = JSON.parse(raw);
      if (!saved || saved.v !== 8) return false;
      const s = this.state;
      if (['flatplate', 'concentrator', 'pv'].includes(saved.activeSystem)) s.activeSystem = saved.activeSystem;
      if (typeof saved.activeView === 'string') {
        const mapped = normalizeLegacyView(saved.activeView, saved.omTab);
        s.activeView = mapped.view;
        s.omTab = mapped.omTab;
      }
      if (Number.isFinite(saved.lat)) s.lat = clamp(saved.lat, -65, 65);
      if (Number.isFinite(saved.lon)) s.lon = clamp(saved.lon, -180, 180);
      if (Number.isFinite(saved.tzOffset)) s.tzOffset = saved.tzOffset;
      if (typeof saved.gpsStatus === 'string') s.gpsStatus = saved.gpsStatus;
      if (typeof saved.gpsLabel === 'string') s.gpsLabel = saved.gpsLabel;
      if (typeof saved.locationSource === 'string') s.locationSource = saved.locationSource;
      if (typeof saved.timeSource === 'string') s.timeSource = saved.timeSource;
      if (Number.isFinite(saved.dayOfYear)) s.dayOfYear = clamp(saved.dayOfYear, 1, 365);
      if (Number.isFinite(saved.civilHour)) s.civilHour = clamp(saved.civilHour, 0, 23.95);
      if (Number.isFinite(saved.tiltDeg)) s.tiltDeg = clamp(saved.tiltDeg, 0, 80);
      if (Number.isFinite(saved.azimuthDeg)) s.azimuthDeg = ((saved.azimuthDeg % 360) + 360) % 360;
      if (typeof saved.modulePresetId === 'string') s.modulePresetId = saved.modulePresetId;
      if (typeof saved.pinObstacles === 'boolean') s.pinObstacles = saved.pinObstacles;
      if (saved.selectedLayoutOption === 'option1' || saved.selectedLayoutOption === 'option2') {
        s.selectedLayoutOption = saved.selectedLayoutOption;
      }
      if (saved.siteRoof && typeof saved.siteRoof === 'object') s.siteRoof = saved.siteRoof;
      if (saved.shading && typeof saved.shading === 'object') {
        s.shading = { ...s.shading, ...saved.shading };
      }
      if (saved.sizing && typeof saved.sizing === 'object') {
        s.sizing = { ...s.sizing, ...saved.sizing };
        s.shading.tariffUsd = s.sizing.tariffUsd;
      }
      if (saved.reportMeta && typeof saved.reportMeta === 'object') {
        s.reportMeta = { ...s.reportMeta, ...saved.reportMeta };
      }
      return true;
    } catch {
      return false;
    }
  }

  clearSavedProject() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(PROJECT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  resetAll() {
    this.clearSavedProject();
    const fresh = createInitialState();
    Object.assign(this.state, fresh);
    this.notify('reset');
  }
}
