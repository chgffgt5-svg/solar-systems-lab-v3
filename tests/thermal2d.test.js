import { describe, it, expect } from 'vitest';
import { DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS, evaluateCollector } from '../src/physics/collector.js';
import { ThermalSolver2D, RISER_COLS, GRID_NY } from '../src/physics/thermal2d.js';

describe('2D Finite-Difference Thermal Solver & FLIR Mapping', () => {
  it('develops monotonic upward temperature gradient along risers under solar flux', () => {
    const solver = new ThermalSolver2D();
    const perf = evaluateCollector({
      gtTotal: 950,
      kTauAlpha: 0.98,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });
    solver.converge(perf, DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS, 200);

    const bottomSample = solver.sampleAt(0.5, 0.08);
    const topSample = solver.sampleAt(0.5, 0.92);
    expect(topSample.tempC).toBeGreaterThan(bottomSample.tempC);
    expect(solver.meanPlateTemp).toBeGreaterThan(DEFAULT_COLLECTOR_PARAMS.tInlet);
  });

  it('produces localized hot-streak on blocked copper riser compared to flowing neighbors', () => {
    const solver = new ThermalSolver2D();
    const faults = { ...DEFAULT_FAULTS, blockedTube: true, blockedIndex: 3 };
    const perf = evaluateCollector({
      gtTotal: 950,
      kTauAlpha: 0.98,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults
    });
    solver.converge(perf, DEFAULT_COLLECTOR_PARAMS, faults, 240);

    const blockedTemp = solver.temp[solver.idx(RISER_COLS[3], Math.floor(GRID_NY * 0.65))];
    const neighborTemp = solver.temp[solver.idx(RISER_COLS[1], Math.floor(GRID_NY * 0.65))];
    expect(blockedTemp).toBeGreaterThan(neighborTemp + 8);
  });

  it('produces asymmetric hot far-side profile under U-configuration', () => {
    const solver = new ThermalSolver2D();
    const faults = { ...DEFAULT_FAULTS, uConfig: true };
    const perf = evaluateCollector({
      gtTotal: 950,
      kTauAlpha: 0.98,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults
    });
    solver.converge(perf, DEFAULT_COLLECTOR_PARAMS, faults, 240);

    const nearSide = solver.riserOutletTemps[0];
    const farSide = solver.riserOutletTemps[7];
    expect(farSide).toBeGreaterThan(nearSide + 4);
  });

  it('drives entire plate over 115C during pump failure stagnation', () => {
    const solver = new ThermalSolver2D();
    const faults = { ...DEFAULT_FAULTS, pumpFail: true };
    const perf = evaluateCollector({
      gtTotal: 980,
      kTauAlpha: 0.98,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults
    });
    solver.converge(perf, DEFAULT_COLLECTOR_PARAMS, faults, 300);

    expect(solver.maxPlateTemp).toBeGreaterThan(115);
    expect(solver.meanPlateTemp).toBeGreaterThan(110);
  });

  it('distinguishes copper riser tubes accurately from absorber sheet between tubes', () => {
    const solver = new ThermalSolver2D();
    const perf = evaluateCollector({
      gtTotal: 920,
      kTauAlpha: 0.96,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });
    solver.converge(perf, DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS, 180);

    // Direct raycast hit on copper tube #2 vs absorber plate right next to it
    const tubeSample = solver.sampleAt(6 / 31, 0.5, 'riser_1');
    const plateBetween = solver.sampleAt(8 / 31, 0.5, 'absorber_plate');
    const plateFallback = solver.sampleAt(7.2 / 31, 0.5);

    expect(tubeSample.zone).toBe('أنبوب نحاسي #2');
    expect(plateBetween.zone).toBe('لوح الامتصاص الحراري');
    expect(plateFallback.zone).toBe('لوح الامتصاص الحراري');
    expect(plateBetween.tempC).toBeGreaterThan(tubeSample.tempC + 4);
  });

  it('keeps bottom inlet manifold and neighboring working tubes cool when one riser is blocked, and heats gradually', () => {
    const solver = new ThermalSolver2D();
    const normalPerf = evaluateCollector({
      gtTotal: 920,
      kTauAlpha: 0.96,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });
    solver.converge(normalPerf, DEFAULT_COLLECTOR_PARAMS, DEFAULT_FAULTS, 180);

    // Block tube #4 (index 3) and advance gradually
    const faults = { ...DEFAULT_FAULTS, blockedTube: true, blockedIndex: 3 };
    const faultPerf = evaluateCollector({
      gtTotal: 920,
      kTauAlpha: 0.96,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults
    });

    const tBefore = solver.temp[solver.idx(RISER_COLS[3], Math.floor(GRID_NY * 0.7))];
    solver.step(0.3, faultPerf, DEFAULT_COLLECTOR_PARAMS, faults, 6);
    const tEarly = solver.temp[solver.idx(RISER_COLS[3], Math.floor(GRID_NY * 0.7))];
    for (let k = 0; k < 25; k++) solver.step(0.2, faultPerf, DEFAULT_COLLECTOR_PARAMS, faults, 4);
    const tLater = solver.temp[solver.idx(RISER_COLS[3], Math.floor(GRID_NY * 0.7))];

    // Gradual heating confirmed
    expect(tEarly).toBeGreaterThan(tBefore);
    expect(tLater).toBeGreaterThan(tEarly + 10);

    // Bottom inlet row under blocked tube & neighboring flowing risers must stay cool!
    const bottomInletUnderBlocked = solver.temp[solver.idx(RISER_COLS[3], 0)];
    const neighborWorkingTube = solver.temp[solver.idx(RISER_COLS[4], Math.floor(GRID_NY * 0.7))];
    expect(bottomInletUnderBlocked).toBeLessThan(42);
    expect(neighborWorkingTube).toBeLessThan(42);
  });
});
