import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  fetchMonthlyRadiation,
  clearRadiationCache,
  buildClearSkyFallbackClimatology,
  simulateAnnualPvYield,
  simulateAnnualFpcYield,
  simulateAnnualPtcYield
} from '../src/physics/radiationApi.js';
import { DATA_TAGS } from '../src/physics/referenceData.js';

const MOCK_TRIPOLI_NASA = {
  properties: {
    parameter: {
      ALLSKY_SFC_SW_DWN: { JAN: 3.1, FEB: 4.1, MAR: 5.4, APR: 6.5, MAY: 7.3, JUN: 8.1, JUL: 8.3, AUG: 7.7, SEP: 6.2, OCT: 4.7, NOV: 3.5, DEC: 2.8 },
      ALLSKY_SFC_SW_DNI: { JAN: 4.5, FEB: 5.1, MAR: 5.6, APR: 6.0, MAY: 6.4, JUN: 7.2, JUL: 7.8, AUG: 7.3, SEP: 6.1, OCT: 5.2, NOV: 4.6, DEC: 4.1 },
      T2M: { JAN: 12.5, FEB: 13.5, MAR: 16.0, APR: 19.2, MAY: 23.0, JUN: 27.1, JUL: 29.4, AUG: 29.8, SEP: 27.0, OCT: 22.8, NOV: 17.6, DEC: 13.9 },
      WS10M: { JAN: 4.2, FEB: 4.1, MAR: 4.3, APR: 4.4, MAY: 4.2, JUN: 3.9, JUL: 3.6, AUG: 3.6, SEP: 3.7, OCT: 3.8, NOV: 3.9, DEC: 4.1 }
    }
  }
};

describe('Global NASA POWER Radiation Engine & 12-Month Yield Integrators (v9)', () => {
  beforeEach(() => {
    clearRadiationCache();
  });

  it('fetches, caches in memory, and parses 12-month NASA POWER radiation data with REAL_DATA tag', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => MOCK_TRIPOLI_NASA
    }));

    const first = await fetchMonthlyRadiation(32.852, 13.2196, { fetchImpl: fetchMock });
    expect(first.isEstimate).toBe(false);
    expect(first.dataTag).toBe(DATA_TAGS.REAL_DATA);
    expect(first.annualGhiKwhM2).toBeGreaterThan(1950);
    expect(first.annualDniKwhM2).toBeGreaterThan(2000);
    expect(first.ghi.length).toBe(12);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second call hits cache without triggering extra network fetch
    const second = await fetchMonthlyRadiation(32.852, 13.2196, { fetchImpl: fetchMock });
    expect(second.annualGhiKwhM2).toBe(first.annualGhiKwhM2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back gracefully with explicit ESTIMATE tag when offline or API fails', async () => {
    const failFetch = vi.fn(async () => {
      throw new Error('Network unreachable');
    });
    const res = await fetchMonthlyRadiation(32.852, 13.2196, { fetchImpl: failFetch });
    expect(res.isEstimate).toBe(true);
    expect(res.offlineWarning).toBe(true);
    expect(res.dataTag).toBe(DATA_TAGS.ESTIMATE);
    expect(res.ghi.length).toBe(12);
  });

  it('simulates realistic annual yields for PV (kWh/kWp), FPC (kWh_th), and PTC (kWh_th) globally', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => MOCK_TRIPOLI_NASA
    }));
    const rad = await fetchMonthlyRadiation(32.852, 13.2196, { fetchImpl: fetchMock });

    const pv = simulateAnnualPvYield({ lat: 32.852, tiltDeg: 30, azimuthDeg: 180, monthly: rad, kWp: 1 });
    expect(pv.specificYieldKwhPerKwp).toBeGreaterThan(1600);
    expect(pv.specificYieldKwhPerKwp).toBeLessThan(2000);
    expect(pv.performanceRatio).toBeGreaterThan(70);
    expect(pv.monthlyKwh.length).toBe(12);

    const fpc = simulateAnnualFpcYield({ lat: 32.852, tiltDeg: 30, azimuthDeg: 180, monthly: rad, count: 1 });
    expect(fpc.specificYieldKwhM2).toBeGreaterThan(950);
    expect(fpc.specificYieldKwhM2).toBeLessThan(1700);

    const ptc = simulateAnnualPtcYield({ lat: 32.852, monthly: rad, count: 1, tOperatingC: 130 });
    expect(ptc.specificYieldKwhM2).toBeGreaterThan(800);
    expect(ptc.specificYieldKwhM2).toBeLessThan(1750);

    // Southern Hemisphere fallback produces higher yield oriented North (0°) than inverted South (180°)
    const shRad = buildClearSkyFallbackClimatology(-33.87, 151.21);
    const sydneyNorth = simulateAnnualPvYield({ lat: -33.87, tiltDeg: 30, azimuthDeg: 0, monthly: shRad, kWp: 1 });
    const sydneyWrongSouth = simulateAnnualPvYield({ lat: -33.87, tiltDeg: 30, azimuthDeg: 180, monthly: shRad, kWp: 1 });
    expect(sydneyNorth.annualKwh).toBeGreaterThan(sydneyWrongSouth.annualKwh * 1.45);
  });
});
