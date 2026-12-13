import { describe, it, expect } from 'vitest';
import {
  COMMERCIAL_PV_MODULES,
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  ENERGY_TARIFF_PROFILES,
  CAPEX_BENCHMARKS,
  PTC_QUALIFICATION,
  getCommercialPvModule,
  getDefaultTariffProfileForLocation,
  sanitizeTariffUsd,
  sanitizeFuelPriceUsd
} from '../src/physics/referenceData.js';

describe('Unified Reference Data & Commercial Datasheets (v9)', () => {
  it('provides verified Jinko, Viessmann, and Absolicon commercial specifications with provenance', () => {
    expect(COMMERCIAL_PV_MODULES.jinko_440.wp).toBe(440);
    expect(COMMERCIAL_PV_MODULES.jinko_440.lengthM).toBeCloseTo(1.722, 3);
    expect(COMMERCIAL_PV_MODULES.jinko_440.widthM).toBeCloseTo(1.134, 3);
    expect(COMMERCIAL_PV_MODULES.jinko_580.wp).toBe(580);
    expect(COMMERCIAL_PV_MODULES.jinko_580.lengthM).toBeCloseTo(2.278, 3);

    // Backward-compatible alias resolution for saved v8 projects
    expect(getCommercialPvModule('std_400').id).toBe('jinko_440');
    expect(getCommercialPvModule('comm_550').id).toBe('jinko_580');

    expect(COMMERCIAL_FPC_COLLECTOR.apertureAreaM2).toBeCloseTo(2.33, 2);
    expect(COMMERCIAL_FPC_COLLECTOR.eta0).toBeCloseTo(0.823, 3);
    expect(COMMERCIAL_PTC_COLLECTOR.apertureAreaM2).toBeCloseTo(5.5, 2);
    expect(COMMERCIAL_PTC_COLLECTOR.eta0).toBeCloseTo(0.766, 3);
    expect(COMMERCIAL_PTC_COLLECTOR.source).toMatch(/Absolicon/);
  });

  it('provides accurate Libya subsidized vs unsubsidized vs global tariff & carbon intensity profiles', () => {
    expect(ENERGY_TARIFF_PROFILES.libya_subsidized.tariffUsd).toBeLessThan(0.02);
    expect(ENERGY_TARIFF_PROFILES.libya_subsidized.fuelPriceUsd).toBeCloseTo(0.023, 3);
    expect(ENERGY_TARIFF_PROFILES.libya_subsidized.co2GridKgPerKwh).toBeCloseTo(0.827, 3);

    const tripoliProf = getDefaultTariffProfileForLocation(32.852, 13.2196);
    expect(tripoliProf.id).toBe('libya_subsidized');

    const berlinProf = getDefaultTariffProfileForLocation(52.52, 13.405);
    expect(berlinProf.id).toBe('global_avg');
    expect(berlinProf.co2GridKgPerKwh).toBeCloseTo(0.459, 3);

    // Manual tariff clamps allow Libya 0.003–0.011 USD/kWh without forcing 0.14!
    expect(sanitizeTariffUsd(0.008)).toBe(0.008);
    expect(sanitizeFuelPriceUsd(0.023)).toBe(0.023);
    expect(CAPEX_BENCHMARKS.pvUsdPerKw.value).toBe(900);
    expect(PTC_QUALIFICATION.minAnnualDniKwhM2).toBe(1800);
  });
});
