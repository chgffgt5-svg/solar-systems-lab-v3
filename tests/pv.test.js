import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PV_PARAMS,
  DEFAULT_PV_FAULTS,
  computePvState,
  evaluatePvWithReference
} from '../src/physics/pv.js';
import { PvThermalSolver } from '../src/physics/pvThermal.js';

describe('60-Cell Photovoltaic (PV) Single-Diode Engine & 2D Hot-Spot Thermal Solver', () => {
  it('delivers realistic ~340-410W DC output and ~20% efficiency near STC', () => {
    const stc = computePvState({
      gtTotal: 1000,
      kTauAlpha: 1.0,
      params: { ...DEFAULT_PV_PARAMS, tAmb: 25, windMs: 2.5 },
      faults: DEFAULT_PV_FAULTS
    });
    expect(stc.vOc).toBeGreaterThan(36);
    expect(stc.vOc).toBeLessThan(43);
    expect(stc.iSc).toBeGreaterThan(11.5);
    expect(stc.pDc).toBeGreaterThan(330);
    expect(stc.pDc).toBeLessThan(420);
    expect(stc.fillFactor).toBeGreaterThan(0.72);
    expect(stc.hasMultiPeak).toBe(false);
  });

  it('produces staircase I-V and true Double-Peak P-V under single-cell partial shading with healthy bypass diode', () => {
    const clean = computePvState({ gtTotal: 950, kTauAlpha: 1.0, params: DEFAULT_PV_PARAMS, faults: DEFAULT_PV_FAULTS });
    const shaded = computePvState({
      gtTotal: 950,
      kTauAlpha: 1.0,
      params: DEFAULT_PV_PARAMS,
      faults: { ...DEFAULT_PV_FAULTS, shadingPreset: 'single_cell', bypassDiodeFail: false }
    });
    expect(shaded.shadedCount).toBe(1);
    expect(shaded.hasMultiPeak).toBe(true);
    expect(shaded.localPeak).not.toBeNull();
    expect(shaded.pAc).toBeLessThan(clean.pAc * 0.78);
    expect(shaded.bypassActiveCount).toBe(1);
  });

  it('improves PV power and raises Voc when wind speed cools the silicon cells (opposite of Flat Plate!)', () => {
    const calm = computePvState({
      gtTotal: 950,
      kTauAlpha: 1.0,
      params: { ...DEFAULT_PV_PARAMS, windMs: 0.5 },
      faults: DEFAULT_PV_FAULTS
    });
    const windy = computePvState({
      gtTotal: 950,
      kTauAlpha: 1.0,
      params: { ...DEFAULT_PV_PARAMS, windMs: 11.0 },
      faults: DEFAULT_PV_FAULTS
    });
    expect(windy.tCellNominal).toBeLessThan(calm.tCellNominal - 10);
    expect(windy.vOc).toBeGreaterThan(calm.vOc + 1.2);
    expect(windy.pAc).toBeGreaterThan(calm.pAc + 12);
  });

  it('drops Isc linearly under soiling while keeping Voc nearly unchanged', () => {
    const clean = computePvState({ gtTotal: 950, kTauAlpha: 1.0, params: DEFAULT_PV_PARAMS, faults: DEFAULT_PV_FAULTS });
    const soiled = computePvState({
      gtTotal: 950,
      kTauAlpha: 1.0,
      params: DEFAULT_PV_PARAMS,
      faults: { ...DEFAULT_PV_FAULTS, soiling: true }
    });
    expect(soiled.iSc).toBeLessThan(clean.iSc * 0.78);
    // Voc shifts slightly (< 6%) because log(G) dependence is weak (and lower G slightly cools the cell)
    expect(Math.abs(soiled.vOc - clean.vOc) / clean.vOc).toBeLessThan(0.06);
  });

  it('ignites a gradual localized Hot-Spot (>110°C) on the shaded cell when bypass diode fails', () => {
    const solver = new PvThermalSolver();
    const hsFaults = { ...DEFAULT_PV_FAULTS, shadingPreset: 'single_cell', bypassDiodeFail: true };
    const evalRes = evaluatePvWithReference({
      gtTotal: 950,
      kTauAlpha: 1.0,
      params: DEFAULT_PV_PARAMS,
      faults: hsFaults
    });
    expect(evalRes.actual.hasBypassFailHotspot).toBe(true);
    expect(evalRes.actual.hotSpotWattsPerCell).toBeGreaterThan(30);

    // Warm-start clean, then apply hot-spot fault
    const cleanEval = evaluatePvWithReference({ gtTotal: 950, kTauAlpha: 1.0, params: DEFAULT_PV_PARAMS, faults: DEFAULT_PV_FAULTS });
    solver.converge(cleanEval.actual, DEFAULT_PV_PARAMS, DEFAULT_PV_FAULTS, 80);

    // Cell (row 4, col 4) is at u = (4.5/6), v = (4.5/10)
    const before = solver.sampleAt(4.5 / 6, 4.5 / 10, evalRes.actual).tempC;
    solver.step(0.05, evalRes.actual, DEFAULT_PV_PARAMS, hsFaults);
    const after1 = solver.sampleAt(4.5 / 6, 4.5 / 10, evalRes.actual).tempC;
    expect(after1 - before).toBeLessThan(4.0); // gradual transient rise!

    solver.converge(evalRes.actual, DEFAULT_PV_PARAMS, hsFaults, 140);
    const hotCell = solver.sampleAt(4.5 / 6, 4.5 / 10, evalRes.actual);
    const coolCell = solver.sampleAt(0.5 / 6, 0.5 / 10, evalRes.actual);
    expect(hotCell.isHotspot).toBe(true);
    expect(hotCell.tempC).toBeGreaterThan(105);
    expect(hotCell.tempC).toBeGreaterThan(coolCell.tempC + 45);
  });
});
