import { DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS } from '../physics/collector.js';
import { DEFAULT_PTC_PARAMS, DEFAULT_PTC_FAULTS } from '../physics/concentrator.js';
import { DEFAULT_PV_PARAMS, DEFAULT_PV_FAULTS } from '../physics/pv.js';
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
    activeView: 'monitor', // 'monitor' | 'sunpath' | 'faults' | 'compare' | 'ar' | 'params' | 'report'
    drawerOpen: false,
    secretOpen: false,
    secretPopupVisible: false,
    secretMode: 'run_and_explain', // 'run_and_explain' | 'explain_only'
    secretActiveKey: null,
    liveLabOpen: false,
    panelCompact: false,

    // Shared Location & Time (location-agnostic defaults)
    lat: defaultLat,
    lon: defaultLon,
    tzOffset: 2,
    gpsStatus: 'manual', // 'manual' | 'detecting' | 'locked' | 'error'
    gpsLabel: 'وضع يدوي عام (30.0°N)',
    dayOfYear: 172,
    civilHour: 12.2,
    playing24h: false,
    playSpeed: 4,

    // Orientation (Flat Plate & PV tilt/azimuth; PTC uses automatic single-axis tracking + trackingErrorDeg)
    tiltDeg: annualOptimalTilt(defaultLat),
    azimuthDeg: equatorAzimuth(defaultLat),
    freeCompass: false,

    // Shared 3D Inspection Tools
    explode: 0,
    glassOpacity: 0.22,
    flirEnabled: false,
    flirSplit: 0.52,
    activePopover: null, // 'explode' | null

    // System 1: Flat Plate Thermal & Hydraulic Parameters + Faults
    params: { ...DEFAULT_COLLECTOR_PARAMS },
    faults: { ...DEFAULT_FAULTS },

    // System 2: Parabolic Trough Concentrator (PTC) Parameters + Faults
    ptcParams: { ...DEFAULT_PTC_PARAMS },
    ptcFaults: { ...DEFAULT_PTC_FAULTS },

    // System 3: 60-Cell Photovoltaic (PV) Parameters + Faults
    pvParams: { ...DEFAULT_PV_PARAMS },
    pvFaults: { ...DEFAULT_PV_FAULTS, shadedCells: [] },

    // Shared Live Lab Phone-as-Sensor State
    liveLab: {
      tiltActive: false,
      tiltLocked: false,
      tiltErrorDeg: 0,
      tiltStatus: 'متوقف',
      camActive: false,
      camCalibrated: false,
      camState: 'ambient', // 'dark' | 'ambient' | 'flash'
      camStatus: 'متوقف',
      irradiance: 850,
      micActive: false,
      micBlowing: false,
      micStatus: 'متوقف'
    },

    // WebAR
    arCalibOffset: 0,

    // Optional Report Metadata (auto-hidden on print if left blank)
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
    this.notify('system');
  }

  setView(view) {
    this.state.activeView = view;
    this.state.drawerOpen = false;
    this.state.panelCompact = false;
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
