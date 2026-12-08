import { describe, it, expect } from 'vitest';
import {
  computeWinterRowPitch,
  computeSystemSizing,
  evaluateFieldAudit,
  buildHourlyScheduleCsv,
  buildAuditLogCsv
} from '../src/physics/engineeringTools.js';

describe('Enterprise Solar Engineering Tools (Sizing, Row-Pitch, IEC 61724 Audit & CSV)', () => {
  it('computes larger shadow-free Winter Row Pitch at higher latitudes and steeper tilt', () => {
    const lowLat = computeWinterRowPitch({ lat: 15, tiltDeg: 25, moduleLengthM: 1.81 });
    const highLat = computeWinterRowPitch({ lat: 45, tiltDeg: 35, moduleLengthM: 1.81 });

    expect(lowLat.alphaWinterDeg).toBeCloseTo(51.56, 1);
    expect(highLat.alphaWinterDeg).toBeCloseTo(21.56, 1);
    expect(highLat.pitchM).toBeGreaterThan(lowLat.pitchM + 1.5);
    expect(highLat.gcrPct).toBeLessThan(lowLat.gcrPct);
  });

  it('sizes PV, PTC, and FPC projects with positive ROI payback and CO2 savings', () => {
    const pv = computeSystemSizing({
      activeSystem: 'pv',
      lat: 30,
      tiltDeg: 30,
      dailyKwhPerUnit: 2.1,
      demandValue: 24,
      tariffUsd: 0.16,
      autonomyDays: 1.0
    });
    expect(pv.primaryCount).toBeGreaterThanOrEqual(10);
    expect(pv.annualMwh).toBeGreaterThan(5);
    expect(pv.paybackYears).toBeGreaterThan(1);
    expect(pv.paybackYears).toBeLessThan(20);
    expect(pv.co2TonsYr).toBeGreaterThan(2);

    const ptc = computeSystemSizing({
      activeSystem: 'concentrator',
      lat: 30,
      tiltDeg: 30,
      dailyKwhPerUnit: 22,
      demandValue: 40,
      fuelPriceUsd: 1.0
    });
    expect(ptc.primaryCount).toBeGreaterThanOrEqual(8);
    expect(ptc.areaM2).toBeGreaterThan(100);
    expect(ptc.co2TonsYr).toBeGreaterThan(10);

    const fpc = computeSystemSizing({
      activeSystem: 'flatplate',
      lat: 30,
      tiltDeg: 30,
      dailyKwhPerUnit: 7.5,
      demandValue: 500
    });
    expect(fpc.primaryCount).toBeGreaterThanOrEqual(2);
    expect(fpc.annualMwh).toBeGreaterThan(3);
  });

  it('classifies IEC 61724 field audit performance ratio (ok / warn / critical) and computes exact RMSE', () => {
    const ok = evaluateFieldAudit({ measuredValue: 950, expectedValue: 1000, logs: [] });
    const warn = evaluateFieldAudit({ measuredValue: 780, expectedValue: 1000, logs: [] });
    const crit = evaluateFieldAudit({
      measuredValue: 620,
      expectedValue: 1000,
      logs: [
        { measured: 900, expected: 1000 },
        { measured: 700, expected: 1000 }
      ]
    });

    expect(ok.status).toBe('ok');
    expect(ok.prPct).toBeCloseTo(95.0, 1);
    expect(warn.status).toBe('warn');
    expect(crit.status).toBe('critical');
    // RMSE of errors [-100, -300] = sqrt((10000 + 90000) / 2) = sqrt(50000) ≈ 223.6
    expect(crit.rmse).toBeCloseTo(223.6, 0);
  });

  it('exports UTF-8 BOM Excel-compatible CSV for both 24h schedules and field audit logs', () => {
    const csv24 = buildHourlyScheduleCsv({
      activeSystem: 'pv',
      state: { lat: 30.0, lon: 31.2 },
      pvDaily: { hours: [6, 12], gtArr: [200, 950], pAcW: [60, 320], pIdealW: [65, 330] }
    });
    expect(csv24.startsWith('\uFEFF')).toBe(true);
    expect(csv24).toContain('06:00,200,60,65');
    expect(csv24).toContain('12:00,950,320,330');

    const csvLog = buildAuditLogCsv([
      { time: '12:15:00', system: 'PV', irr: 900, measured: 280, expected: 300, prPct: 93.3, deviationPct: -6.7 }
    ]);
    expect(csvLog.startsWith('\uFEFF')).toBe(true);
    expect(csvLog).toContain('12:15:00,PV,900,280,300,93.3,-6.7');
  });
});
