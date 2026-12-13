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
  const defaultLat = 30.0;
  const defaultLon = 30.0;
  return {
    activeSystem: 'flatplate', // 'flatplate' | 'concentrator' | 'pv'
    activeView: 'monitor', // 'monitor' | 'faults' | 'ar' | 'shading' | 'sizing' | 'audit' | 'sunpath' | 'compare' | 'params' | 'report'
    drawerOpen: false,
    secretOpen: false,
    secretPopupVisible: false,
    secretMode: 'run_and_explain',
    secretActiveKey: null,
    liveLabOpen: false,
    panelCompact: false,

    // On-Demand Full-Size Charts Modal, KPI Formula Popover & Quick Scenarios
    chartsModalOpen: false,
    activeKpiFormula: null,
    scenariosOpen: false,

    // Satellite Roof Picker & 0->100% Morphing Benchmark State (v7)
    roofMapOpen: false,
    siteRoof: null,
    benchmark: {
      running: false,
      progress: 0,
      phase: 'idle',
      result: null
    },

    // Shared Location & Time (location-agnostic defaults)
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
    this.state.activeView = view;
    this.state.drawerOpen = false;
    this.state.panelCompact = false;
    this.state.activeKpiFormula = null;
    this.state.scenariosOpen = false;
    this.state.roofMapOpen = false;
    if (view !== 'compare' && this.state.benchmark?.running) {
      this.state.benchmark = {
        ...this.state.benchmark,
        running: false,
        progress: 100,
        phase: 'done'
      };
    }
    if (view !== 'monitor' && this.state.liveLabOpen) {
      this.state.liveLabOpen = false;
    }
    this.notify('view');
  }

  resetAll() {
    const fresh = createInitialState();
    Object.assign(this.state, fresh);
    this.notify('reset');
  }
}
