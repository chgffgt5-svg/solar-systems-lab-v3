import { describe, it, expect } from 'vitest';
import {
  DEFAULT_COLLECTOR_PARAMS,
  DEFAULT_FAULTS,
  evaluateCollector,
  evaluateTwinAndDiagnostics,
  computeDailyPerformance
} from '../src/physics/collector.js';

describe('Collector Thermal Physics & Twin Diagnostics', () => {
  it('conserves incident energy strictly across Optical + Top + Back + Useful', () => {
    const res = evaluateCollector({
      gtTotal: 920,
      kTauAlpha: 0.96,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });

    const sum = res.qOpticalLoss + res.qTopLoss + res.qBackLoss + res.qUseful;
    expect(sum).toBeCloseTo(res.qInc, 4);
    expect(res.efficiency).toBeGreaterThan(0.55);
    expect(res.tOutlet).toBeGreaterThan(DEFAULT_COLLECTOR_PARAMS.tInlet);
  });

  it('couples wind speed physically to heat loss coefficient U_L and lowers efficiency', () => {
    const calm = evaluateCollector({
      gtTotal: 850,
      kTauAlpha: 0.95,
      params: { ...DEFAULT_COLLECTOR_PARAMS, tInlet: 55, windSpeed: 0.5 },
      faults: DEFAULT_FAULTS
    });
    const windy = evaluateCollector({
      gtTotal: 850,
      kTauAlpha: 0.95,
      params: { ...DEFAULT_COLLECTOR_PARAMS, tInlet: 55, windSpeed: 12.0 },
      faults: DEFAULT_FAULTS
    });

    expect(windy.ul).toBeGreaterThan(calm.ul);
    expect(windy.qTopLoss).toBeGreaterThan(calm.qTopLoss);
    expect(windy.efficiency).toBeLessThan(calm.efficiency);
  });

  it('simulates pump failure stagnation boiling (>120C) and 0 useful gain', () => {
    const twin = evaluateTwinAndDiagnostics({
      gtTotal: 950,
      kTauAlpha: 0.98,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: { ...DEFAULT_FAULTS, pumpFail: true }
    });

    expect(twin.actual.qUseful).toBe(0);
    expect(twin.actual.stagnationTemp).toBeGreaterThan(120);
    expect(twin.actual.isBoiling).toBe(true);
    expect(twin.health).toBeLessThan(30);
    expect(twin.alerts[0].severity).toBe('critical');
  });

  it('evaluates U-config maldistribution, dust soiling, and blocked riser degradation', () => {
    const uTwin = evaluateTwinAndDiagnostics({
      gtTotal: 900,
      kTauAlpha: 0.95,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: { ...DEFAULT_FAULTS, uConfig: true }
    });
    expect(uTwin.actual.qUseful).toBeLessThan(uTwin.ideal.qUseful);
    expect(uTwin.actual.flowWeights[0]).toBeGreaterThan(uTwin.actual.flowWeights[7] * 2);

    const dustTwin = evaluateTwinAndDiagnostics({
      gtTotal: 900,
      kTauAlpha: 0.95,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: { ...DEFAULT_FAULTS, dust: true, dustLevel: 0.6 }
    });
    expect(dustTwin.actual.qOpticalLoss).toBeGreaterThan(dustTwin.ideal.qOpticalLoss);

    const blockTwin = evaluateTwinAndDiagnostics({
      gtTotal: 900,
      kTauAlpha: 0.95,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: { ...DEFAULT_FAULTS, blockedTube: true, blockedIndex: 4 }
    });
    expect(blockTwin.actual.flowWeights[4]).toBe(0);
    expect(blockTwin.actual.qUseful).toBeLessThan(blockTwin.ideal.qUseful);
  });

  it('computes positive daily thermal energy yield in both NH and SH', () => {
    const nhDaily = computeDailyPerformance({
      lat: 30,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 172,
      tiltDeg: 30,
      azimuthDeg: 180,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });
    const shDaily = computeDailyPerformance({
      lat: -33,
      lon: 150,
      tzOffset: 10,
      dayOfYear: 172,
      tiltDeg: 56,
      azimuthDeg: 0,
      params: DEFAULT_COLLECTOR_PARAMS,
      faults: DEFAULT_FAULTS
    });

    expect(nhDaily.dailyEnergyKwh).toBeGreaterThan(4);
    expect(shDaily.dailyEnergyKwh).toBeGreaterThan(3);
  });
});
