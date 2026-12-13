import { describe, it, expect } from 'vitest';
import {
  DEFAULT_TARIFF_USD,
  PV_MODULE_PRESETS,
  getModuleFootprint,
  computeUnifiedRowPitch,
  buildLatitudePitchVerificationTable,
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

describe('v9 Unified Roof Layout, Latitude Verification & Full Pipeline Sync', () => {
  it('exposes verified Jinko 440/580W commercial specs and Libya default tariff', () => {
    expect(DEFAULT_TARIFF_USD).toBeCloseTo(0.011, 3);
    expect(PV_MODULE_PRESETS.jinko_440.watts).toBe(440);
    expect(PV_MODULE_PRESETS.jinko_580.watts).toBe(580);

    const pPort = getModuleFootprint('jinko_580', 'portrait');
    const pLand = getModuleFootprint('jinko_580', 'landscape');
    expect(pPort.chordM).toBeGreaterThan(pLand.chordM);
    expect(pPort.acrossM).toBe(pLand.chordM);

    // Backward-compatible alias lookup
    expect(getModuleFootprint('std_400', 'portrait').id).toBe('jinko_440');
  });

  it('builds consistent 09:00-15:00 Winter Solstice row pitch across global latitudes (NH, Equator, SH)', () => {
    const table = buildLatitudePitchVerificationTable(1.722);
    expect(table.length).toBe(7);

    const eq = table.find((r) => r.lat === 0);
    const tripoli = table.find((r) => r.lat === 33);
    const sydney = table.find((r) => r.lat === -33);
    const berlin = table.find((r) => r.lat === 52);

    expect(eq.zeroShadePitchM).toBeGreaterThan(1.8);
    expect(eq.zeroShadePitchM).toBeLessThan(2.2);
    expect(tripoli.zeroShadePitchM).toBeCloseTo(3.4, 0);
    expect(sydney.zeroShadePitchM).toBeCloseTo(tripoli.zeroShadePitchM, 1);
    expect(sydney.azimuthDeg).toBe(0);
    expect(berlin.zeroShadePitchM).toBeGreaterThan(9.0);
    expect(berlin.economicPitchM).toBeLessThan(berlin.zeroShadePitchM);

    const ptcPitch = computeUnifiedRowPitch({ lat: 32.85, activeSystem: 'concentrator', apertureWidthM: 1.094 });
    expect(ptcPitch.pitchM).toBeCloseTo(3.13, 1);
    expect(ptcPitch.rowType).toContain('PTC');
  });

  it('casts hemisphere-aware directional obstacle setbacks without changing obstacle distM', () => {
    const nhSouth = computeDirectionalObstacleSetback({
      lat: 32.85,
      roofLengthM: 14,
      roofWidthM: 11,
      obstacle: { type: 'building', heightM: 12, distM: 5, widthM: 8, azDeg: 180 }
    });
    expect(nhSouth.side).toBe('south');
    expect(nhSouth.encroachM).toBeGreaterThan(1.5);
    expect(nhSouth.recommendedArraySetbackM).toBeGreaterThan(1.5);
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

  it('differentiates Case A vs Case B Option 1 (setback) vs Option 2 (in shade) with inward arraySetbackM', () => {
    const caseA = computeRoofLayoutScenarios({
      lat: 32.85,
      activeSystem: 'pv',
      tiltDeg: 28,
      roofAreaM2: 180,
      obstacles: []
    });
    expect(caseA.hasObstacle).toBe(false);
    expect(caseA.caseMode).toBe('A');
    expect(caseA.usableRatioPct).not.toBe(78);
    expect(caseA.caseA.count).toBeGreaterThan(10);

    const caseB = computeRoofLayoutScenarios({
      lat: 32.85,
      activeSystem: 'pv',
      tiltDeg: 28,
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
      lat: 32.85, lon: 13.22, tzOffset: 2, dayOfYear: 355, civilHour: 12.0, tiltDeg: 28, azimuthDeg: 180, cfg
    });
    expect(ev.obsGeom).toBeGreaterThan(0);
    expect(ev.totalGeom).toBeGreaterThan(0);
  });

  it('guarantees exact panel count parity across Compare, RoofLayout, and Sizing (zero 2.95 heuristic mismatch)', () => {
    const base = evaluateRoofThreeSystemBenchmark({
      lat: 32.85, lon: 13.22, roofAreaM2: 180, lengthM: 15, widthM: 12,
      tiltDeg: 28, facilityType: 'educational', energyNeed: 'electricity_dhw',
      modulePresetId: 'jinko_580', safPct: 96
    });
    const rec = reconcileBenchmarkWithRoofLayout({
      baseResult: base,
      roof: { areaM2: 180, lengthM: 15, widthM: 12, source: 'map' },
      lat: 32.85,
      tiltDeg: 28,
      modulePresetId: 'jinko_580',
      obstacles: []
    });
    expect(rec.isPreliminaryEstimate).toBe(true);
    expect(rec.ranked.length).toBe(3);

    const pvLayout = computeRoofLayoutScenarios({
      lat: 32.85, activeSystem: 'pv', tiltDeg: 28, modulePresetId: 'jinko_580',
      roofAreaM2: 180, roofLengthM: 15, roofWidthM: 12
    });
    expect(rec.candidatesById.pv.panelsCount).toBe(pvLayout.caseA.count);
    expect(base.candidatesById.pv.panelsCount).toBe(pvLayout.caseA.count);
    expect(rec.reasons.join(' ')).toContain(String(rec.winner.unitCount));
    expect(rec.reasons.join(' ')).toContain(rec.winner.capacityValue);

    const sizing = computeSystemSizing({
      activeSystem: 'pv',
      lat: 32.85,
      tiltDeg: 28,
      modulePresetId: 'jinko_580',
      roofLayout: pvLayout,
      selectedLayoutOption: 'option1'
    });
    expect(sizing.roofSync.roofMaxUnits).toBe(pvLayout.caseA.count);
  });

  it('scales evaluateMaintenanceDecision losses dynamically with site pshDay', () => {
    const lowSun = evaluateMaintenanceDecision({ prPct: 75, expectedW: 440, measuredW: 330, systemUnits: 10, pshDay: 3.0, tariffUsd: 0.14 });
    const highSun = evaluateMaintenanceDecision({ prPct: 75, expectedW: 440, measuredW: 330, systemUnits: 10, pshDay: 6.0, tariffUsd: 0.14 });
    expect(highSun.dailyLostKwh).toBeCloseTo(lowSun.dailyLostKwh * 2, 3);
  });

  it('initializes AppStore at Tripoli Engineering with Libya defaults, editable fuel/tariff, and v9 state', () => {
    const store = new AppStore();
    expect(store.state.lat).toBeCloseTo(32.852, 2);
    expect(store.state.facilityType).toBe('educational');
    expect(store.state.sizing.tariffUsd).toBeCloseTo(0.011, 3);
    expect(store.state.sizing.fuelPriceUsd).toBeCloseTo(0.023, 3);

    store.setTariffUsd(0.008);
    expect(store.state.sizing.tariffUsd).toBe(0.008);
    expect(store.state.shading.tariffUsd).toBe(0.008);

    store.setFuelPriceUsd(0.9);
    expect(store.state.sizing.fuelPriceUsd).toBe(0.9);

    store.setView('faults');
    expect(store.state.activeView).toBe('om');
    expect(store.state.omTab).toBe('diag');
  });
});
