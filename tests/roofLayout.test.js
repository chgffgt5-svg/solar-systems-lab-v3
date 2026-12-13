import { describe, it, expect } from 'vitest';
import {
  EQUIV_SUN_DAYS_YR,
  PV_MODULE_PRESETS,
  getModuleFootprint,
  computeUnifiedRowPitch,
  computeDirectionalObstacleSetback,
  computeRoofLayoutScenarios,
  reconcileBenchmarkWithRoofLayout
} from '../src/physics/roofLayout.js';
import {
  getActiveObstacles,
  evaluateMultiShading
} from '../src/physics/shadingStudio.js';
import {
  computeSystemSizing,
  evaluateMaintenanceDecision
} from '../src/physics/engineeringTools.js';
import { evaluateRoofThreeSystemBenchmark } from '../src/physics/sitePlanner.js';
import { AppStore } from '../src/state/store.js';

describe('v8 Unified Roof Layout & Engineering Pipeline', () => {
  it('exposes unified 335 sun-days and 400/550/600 Wp module presets', () => {
    expect(EQUIV_SUN_DAYS_YR).toBe(335);
    expect(PV_MODULE_PRESETS.std_400.watts).toBe(400);
    expect(PV_MODULE_PRESETS.comm_550.watts).toBe(550);
    expect(PV_MODULE_PRESETS.high_600.watts).toBe(600);

    const pPort = getModuleFootprint('comm_550', 'portrait');
    const pLand = getModuleFootprint('comm_550', 'landscape');
    expect(pPort.chordM).toBeGreaterThan(pLand.chordM);
    expect(pPort.acrossM).toBe(pLand.chordM);
  });

  it('computes unified row pitch consistently for fixed PV/FPC and N-S tracking PTC', () => {
    const pvPitch = computeUnifiedRowPitch({ lat: 32.85, tiltDeg: 30, activeSystem: 'pv', modulePresetId: 'std_400' });
    const fpcPitch = computeUnifiedRowPitch({ lat: 32.85, tiltDeg: 30, activeSystem: 'flatplate' });
    const ptcPitch = computeUnifiedRowPitch({ lat: 32.85, activeSystem: 'concentrator', apertureWidthM: 2.2 });

    expect(pvPitch.pitchM).toBeGreaterThan(2.5);
    expect(fpcPitch.pitchM).toBeGreaterThan(pvPitch.pitchM);
    expect(ptcPitch.pitchM).toBeGreaterThan(4.5);
    expect(ptcPitch.rowType).toContain('PTC');
  });

  it('casts hemisphere-aware directional obstacle setbacks (South in NH, North in SH)', () => {
    const nhSouth = computeDirectionalObstacleSetback({
      lat: 32.85,
      roofLengthM: 14,
      roofWidthM: 11,
      obstacle: { type: 'building', heightM: 12, distM: 5, widthM: 8, azDeg: 180 }
    });
    expect(nhSouth.side).toBe('south');
    expect(nhSouth.encroachM).toBeGreaterThan(1.5);
    expect(nhSouth.rect.y).toBe(0);

    const shNorth = computeDirectionalObstacleSetback({
      lat: -28.0,
      roofLengthM: 14,
      roofWidthM: 11,
      obstacle: { type: 'building', heightM: 12, distM: 5, widthM: 8, azDeg: 0 }
    });
    expect(shNorth.side).toBe('north');
    expect(shNorth.encroachM).toBeGreaterThan(1.0);
    expect(shNorth.rect.y).toBeGreaterThan(0);
  });

  it('differentiates Case A (open roof) vs Case B Option 1 (setback) vs Option 2 (in shade) using true margins', () => {
    const caseA = computeRoofLayoutScenarios({
      lat: 32.85,
      activeSystem: 'pv',
      tiltDeg: 30,
      roofAreaM2: 180,
      obstacles: []
    });
    expect(caseA.hasObstacle).toBe(false);
    expect(caseA.caseMode).toBe('A');
    expect(caseA.usableRatioPct).not.toBe(78); // True geometric usable area (margins + walkway)
    expect(caseA.caseA.count).toBeGreaterThan(10);

    const caseB = computeRoofLayoutScenarios({
      lat: 32.85,
      activeSystem: 'pv',
      tiltDeg: 30,
      roofAreaM2: 180,
      obstacles: [{ id: 'obs-1', type: 'building', heightM: 14, distM: 4, widthM: 12, azDeg: 180, source: 'افتراض' }]
    });
    expect(caseB.hasObstacle).toBe(true);
    expect(caseB.caseMode).toBe('B');
    expect(caseB.caseB.option1.count).toBeLessThan(caseB.caseB.option2.count);
    expect(caseB.caseB.option1.safPct).toBeGreaterThanOrEqual(caseB.caseB.option2.safPct);
    expect(caseB.caseB.option2.lostKwhYr).toBeGreaterThan(0);
  });

  it('evaluates multiple simultaneous obstacles cleanly via getActiveObstacles & evaluateMultiShading', () => {
    const cfg = {
      pitchM: 3.1,
      rowCount: 4,
      orientationMode: 'portrait',
      obstacles: [
        { id: 'o1', type: 'building', heightM: 12, distM: 5, widthM: 8, azDeg: 180 },
        { id: 'o2', type: 'wall', heightM: 5, distM: 4, widthM: 6, azDeg: 250 }
      ]
    };
    expect(getActiveObstacles(cfg).length).toBe(2);
    const ev = evaluateMultiShading({
      lat: 32.85, lon: 13.22, tzOffset: 2, dayOfYear: 355, civilHour: 12.0, tiltDeg: 30, azimuthDeg: 180, cfg
    });
    expect(ev.obsGeom).toBeGreaterThan(0);
    expect(ev.totalGeom).toBeGreaterThan(0);
  });

  it('reconciles 3-system benchmark candidate counts & kWp identically with roofLayout & Sizing', () => {
    const base = evaluateRoofThreeSystemBenchmark({
      lat: 32.85, lon: 13.22, roofAreaM2: 180, lengthM: 15, widthM: 12, safPct: 96
    });
    const rec = reconcileBenchmarkWithRoofLayout({
      baseResult: base,
      roof: { areaM2: 180, lengthM: 15, widthM: 12, source: 'map' },
      lat: 32.85,
      tiltDeg: 30,
      modulePresetId: 'comm_550',
      obstacles: [],
      tariffUsd: 0.14
    });
    expect(rec.isPreliminaryEstimate).toBe(true);
    expect(rec.ranked.length).toBe(3);

    const pvLayout = computeRoofLayoutScenarios({
      lat: 32.85, activeSystem: 'pv', tiltDeg: 30, modulePresetId: 'comm_550',
      roofAreaM2: 180, roofLengthM: 15, roofWidthM: 12
    });
    expect(rec.candidatesById.pv.panelsCount).toBe(pvLayout.caseA.count);
    expect(rec.reasons.join(' ')).toContain(String(rec.winner.unitCount));
    expect(rec.reasons.join(' ')).toContain(rec.winner.capacityValue);

    const sizing = computeSystemSizing({
      activeSystem: 'pv',
      lat: 32.85,
      tiltDeg: 30,
      modulePresetId: 'comm_550',
      roofLayout: pvLayout,
      selectedLayoutOption: 'option1'
    });
    expect(sizing.roofSync.roofMaxUnits).toBe(pvLayout.caseA.count);
  });

  it('scales evaluateMaintenanceDecision losses dynamically with site pshDay', () => {
    const lowSun = evaluateMaintenanceDecision({ prPct: 75, expectedW: 400, measuredW: 300, systemUnits: 10, pshDay: 3.0 });
    const highSun = evaluateMaintenanceDecision({ prPct: 75, expectedW: 400, measuredW: 300, systemUnits: 10, pshDay: 6.0 });
    expect(highSun.dailyLostKwh).toBeCloseTo(lowSun.dailyLostKwh * 2, 3);
  });

  it('initializes AppStore at Tripoli Engineering, syncs unified tariff, and maps legacy routes to om', () => {
    const store = new AppStore();
    expect(store.state.lat).toBeCloseTo(32.852, 2);
    expect(store.state.lon).toBeCloseTo(13.2196, 2);

    store.setTariffUsd(0.22);
    expect(store.state.sizing.tariffUsd).toBe(0.22);
    expect(store.state.shading.tariffUsd).toBe(0.22);

    store.setView('faults');
    expect(store.state.activeView).toBe('om');
    expect(store.state.omTab).toBe('diag');

    store.setView('audit');
    expect(store.state.activeView).toBe('om');
    expect(store.state.omTab).toBe('audit');
  });
});
