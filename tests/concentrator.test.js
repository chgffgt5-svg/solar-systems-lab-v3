import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PTC_PARAMS,
  DEFAULT_PTC_FAULTS,
  computeSingleAxisTracking,
  computeInterceptFactor,
  computePtcState,
  evaluatePtcWithReference
} from '../src/physics/concentrator.js';
import { ConcentratorThermalSolver } from '../src/physics/concentratorThermal.js';

const NOON_SUN = { E: 0.0, N: -0.15, U: 0.988, altitudeDeg: 81.3, azimuthDeg: 180 };
const MORNING_SUN = { E: 0.65, N: -0.15, U: 0.74, altitudeDeg: 47.7, azimuthDeg: 103 };

describe('Parabolic Trough Concentrator (PTC) Physics & 2D Thermal Solver', () => {
  it('tracks East in the morning and centers near 0° at solar noon', () => {
    const tNoon = computeSingleAxisTracking(NOON_SUN);
    const tMorning = computeSingleAxisTracking(MORNING_SUN);
    expect(Math.abs(tNoon.trackingDeg)).toBeLessThan(1.0);
    expect(tMorning.trackingDeg).toBeGreaterThan(35);
    expect(tMorning.trackingDeg).toBeLessThan(50);
  });

  it('drops optical intercept factor sharply under tracking defocus error', () => {
    const aligned = computeInterceptFactor(0);
    const slightErr = computeInterceptFactor(1.8);
    const severeErr = computeInterceptFactor(4.0);
    expect(aligned).toBeGreaterThan(0.95);
    expect(slightErr).toBeLessThan(0.55);
    expect(severeErr).toBeLessThan(0.05);

    const s0 = computePtcState({ dni: 900, sun: NOON_SUN, params: DEFAULT_PTC_PARAMS, faults: DEFAULT_PTC_FAULTS });
    const sErr = computePtcState({
      dni: 900,
      sun: NOON_SUN,
      params: DEFAULT_PTC_PARAMS,
      faults: { ...DEFAULT_PTC_FAULTS, trackingErrorDeg: 2.5 }
    });
    expect(s0.qUseful).toBeGreaterThan(3000);
    expect(s0.tOut).toBeGreaterThan(145);
    expect(sErr.qUseful).toBeLessThan(s0.qUseful * 0.35);
  });

  it('strictly conserves incident aperture energy across Sankey breakdown', () => {
    const st = computePtcState({
      dni: 880,
      sun: MORNING_SUN,
      params: DEFAULT_PTC_PARAMS,
      faults: { ...DEFAULT_PTC_FAULTS, vacuumLoss: true }
    });
    const sum = st.qUseful + st.qMirrorLoss + st.qInterceptSpillage + st.qThermalLoss;
    expect(Math.abs(sum - st.qIncident)).toBeLessThan(2.0);
  });

  it('raises outer glass envelope temperature sharply when annulus vacuum is breached', () => {
    const clean = computePtcState({ dni: 900, sun: NOON_SUN, params: DEFAULT_PTC_PARAMS, faults: DEFAULT_PTC_FAULTS });
    const vacLoss = computePtcState({
      dni: 900,
      sun: NOON_SUN,
      params: DEFAULT_PTC_PARAMS,
      faults: { ...DEFAULT_PTC_FAULTS, vacuumLoss: true }
    });
    expect(vacLoss.ulReceiver).toBeGreaterThan(clean.ulReceiver * 4);
    expect(vacLoss.tGlassEnvelope).toBeGreaterThan(clean.tGlassEnvelope + 40);
    expect(vacLoss.qUseful).toBeLessThan(clean.qUseful);
  });

  it('evolves receiver & glass envelope temperatures smoothly in 2D transient solver', () => {
    const solver = new ConcentratorThermalSolver();
    const normal = evaluatePtcWithReference({ dni: 900, sun: NOON_SUN, params: DEFAULT_PTC_PARAMS, faults: DEFAULT_PTC_FAULTS });
    solver.converge(normal.actual, DEFAULT_PTC_PARAMS, DEFAULT_PTC_FAULTS, 90);

    const mirSample = solver.sampleAt(0.5, 0.5, 'ptc_mirror');
    const glassSample = solver.sampleAt(0.5, 0.5, 'ptc_glass_envelope');
    const inletSample = solver.sampleAt(0.05, 0.5, 'ptc_absorber');
    const outletSample = solver.sampleAt(0.95, 0.5, 'ptc_absorber');

    expect(mirSample.tempC).toBeLessThan(55);
    expect(outletSample.tempC).toBeGreaterThan(inletSample.tempC + 20);
    expect(glassSample.tempC).toBeLessThan(outletSample.tempC - 50);

    // Trigger vacuum loss -> glass heats up gradually (not instant jump on step 1, clearly hot after convergence)
    const vacFaults = { ...DEFAULT_PTC_FAULTS, vacuumLoss: true };
    const vacEval = evaluatePtcWithReference({ dni: 900, sun: NOON_SUN, params: DEFAULT_PTC_PARAMS, faults: vacFaults });
    const glassBefore = solver.sampleAt(0.5, 0.5, 'ptc_glass_envelope').tempC;
    solver.step(0.05, vacEval.actual, DEFAULT_PTC_PARAMS, vacFaults);
    const glassStep1 = solver.sampleAt(0.5, 0.5, 'ptc_glass_envelope').tempC;
    expect(glassStep1 - glassBefore).toBeLessThan(5); // smooth gradual heating!
    solver.converge(vacEval.actual, DEFAULT_PTC_PARAMS, vacFaults, 140);
    const glassFinal = solver.sampleAt(0.5, 0.5, 'ptc_glass_envelope').tempC;
    expect(glassFinal).toBeGreaterThan(glassBefore + 45);
  });
});
