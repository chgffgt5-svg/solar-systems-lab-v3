import { DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS } from '../physics/collector.js';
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
    activeView: 'monitor', // 'monitor' | 'sunpath' | 'faults' | 'ar' | 'params' | 'report'
    drawerOpen: false,
    secretOpen: false,
    liveLabOpen: false,

    // Location & Time (location-agnostic defaults)
    lat: defaultLat,
    lon: defaultLon,
    tzOffset: 2,
    gpsStatus: 'manual', // 'manual' | 'detecting' | 'locked' | 'error'
    gpsLabel: 'وضع يدوي عام (30.0°N)',
    dayOfYear: 172, // bright clear day by default; user can switch to Today with 1 click
    civilHour: 12.2,
    playing24h: false,
    playSpeed: 4,

    // Orientation
    tiltDeg: annualOptimalTilt(defaultLat),
    azimuthDeg: equatorAzimuth(defaultLat),
    freeCompass: false,

    // 3D Inspection Tools
    explode: 0,
    glassOpacity: 0.24,
    flirEnabled: false,
    flirSplit: 0.52,
    activePopover: null, // 'explode' | 'flir' | null

    // Thermal & Hydraulic Parameters + Faults
    params: { ...DEFAULT_COLLECTOR_PARAMS },
    faults: { ...DEFAULT_FAULTS },

    // Live Lab Phone-as-Collector State
    liveLab: {
      tiltActive: false,
      tiltLocked: false,
      tiltErrorDeg: 0,
      tiltStatus: 'متوقف',
      camActive: false,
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

  setView(view) {
    this.state.activeView = view;
    this.state.drawerOpen = false;
    if (view !== 'monitor' && this.state.liveLabOpen) {
      this.state.liveLabOpen = false;
    }
    this.notify('view');
  }
}
