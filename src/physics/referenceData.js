import { clamp } from './solar.js';

/**
 * Data Provenance Tags (Rule #5: Strictly separate measured/mapped facts from estimates/assumptions)
 */
export const DATA_TAGS = Object.freeze({
  MAP: 'من الخريطة',
  REAL_DATA: 'من بيانات حقيقية',
  COMPUTED: 'محسوب',
  ASSUMPTION: 'افتراض',
  MANUAL: 'يدوي',
  ESTIMATE: 'تقدير'
});

/**
 * Commercial PV Modules (IEC 61215 / IEC 61730) — Single Source of Truth
 */
export const COMMERCIAL_PV_MODULES = Object.freeze({
  jinko_440: {
    id: 'jinko_440',
    model: 'JKM440N-54HL4R-B',
    brand: 'JinkoSolar Tiger Neo (N-Type TOPCon)',
    label: 'Jinko Tiger Neo 440 Wp (سكني/قياسي)',
    shortLabel: '440 Wp (1.72×1.13م)',
    wp: 440,
    lengthM: 1.722,
    widthM: 1.134,
    areaM2: 1.953,
    effStc: 0.2253,
    gammaPmp: -0.0029, // %/°C / 100
    noctC: 45,
    weightKg: 21.5,
    substrings: 3,
    source: 'JinkoSolar Tiger Neo 54HL4R Datasheet',
    date: '2025-2026',
    url: 'https://jinkosolarcdn.shwebspace.com/uploads/JKM420-440N-54HL4R-B-F1.3-EN.pdf',
    tag: DATA_TAGS.REAL_DATA
  },
  jinko_580: {
    id: 'jinko_580',
    model: 'JKM580N-72HL4-V',
    brand: 'JinkoSolar Tiger Neo (N-Type TOPCon)',
    label: 'Jinko Tiger Neo 580 Wp (تجاري/صناعي)',
    shortLabel: '580 Wp (2.28×1.13م)',
    wp: 580,
    lengthM: 2.278,
    widthM: 1.134,
    areaM2: 2.583,
    effStc: 0.2245,
    gammaPmp: -0.0029,
    noctC: 45,
    weightKg: 27.0,
    substrings: 3,
    source: 'JinkoSolar Tiger Neo 72HL4 Datasheet',
    date: '2025-2026',
    url: 'https://nastechsolar.com/solar-panels/jinko-tiger-neo-580-watt-mono-facial-n-type-topcon/',
    tag: DATA_TAGS.REAL_DATA
  }
});

/**
 * Backward-compatible alias resolution for saved v8 preset IDs
 */
export function getCommercialPvModule(presetId = 'jinko_440') {
  if (presetId === 'std_400') return COMMERCIAL_PV_MODULES.jinko_440;
  if (presetId === 'comm_550' || presetId === 'high_600') return COMMERCIAL_PV_MODULES.jinko_580;
  return COMMERCIAL_PV_MODULES[presetId] || COMMERCIAL_PV_MODULES.jinko_440;
}

/**
 * Commercial Flat-Plate Thermal Collector (ISO 9806 / Solar Keymark)
 */
export const COMMERCIAL_FPC_COLLECTOR = Object.freeze({
  id: 'viessmann_200fm',
  model: 'Vitosol 200-FM (SV2F / SH2F)',
  brand: 'Viessmann',
  label: 'Viessmann Vitosol 200-FM (SV2F)',
  lengthM: 2.380,
  widthM: 1.056,
  grossAreaM2: 2.51,
  apertureAreaM2: 2.33,
  absorberAreaM2: 2.31,
  eta0: 0.823, // Optical efficiency (aperture basis)
  a1: 3.88,    // Linear heat loss coeff W/(m²·K) (gross/ISO 9806 DIN CERTCO; 4.42 absorber basis noted)
  a2: 0.022,   // Quadratic heat loss coeff W/(m²·K²)
  weightKg: 39,
  maxStagnationC: 145,
  recommendedTempRangeC: [40, 80],
  source: 'DIN CERTCO 011-7S2668 F (ISO 9806:2017)',
  date: '2024',
  url: 'https://www.dincertco.de/logos/011-7S2668%20F.pdf',
  tag: DATA_TAGS.REAL_DATA
});

/**
 * Commercial Rooftop/SHIP Parabolic Trough Concentrator (ISO 9806 / Solar Keymark)
 */
export const COMMERCIAL_PTC_COLLECTOR = Object.freeze({
  id: 'absolicon_t160',
  model: 'Absolicon T160',
  brand: 'Absolicon',
  label: 'Absolicon T160 (مركّز صناعي للأسطح)',
  lengthM: 5.508,
  apertureWidthM: 1.094,
  heightM: 0.343,
  apertureAreaM2: 5.50,
  eta0: 0.766,  // Optical efficiency (aperture basis)
  a1: 0.368,    // W/(m²·K)
  a2: 0.00322,  // W/(m²·K²)
  weightKg: 148,
  loadKgPerM2: 26.9,
  operatingTempC: [60, 160],
  maxSteamBar: 8,
  targetGcr: 0.35, // ~2.85x aperture width typical row pitch (3.13 m)
  source: 'Absolicon T160 Solar Keymark Datasheet (ISO 9806)',
  date: '2021-2025',
  url: 'https://www.absolicon.com/wp-content/uploads/2021/09/T160-Solar-Collector_Datasheet.pdf',
  tag: DATA_TAGS.REAL_DATA
});

/**
 * PTC Qualification & Siting Standards (IEA SolarPACES, NREL FY26, IEA SHC Task 49/64 & SHIP4D 2026)
 */
export const PTC_QUALIFICATION = Object.freeze({
  minAnnualDniKwhM2: 1800,
  cautionaryShipDniKwhM2: 1600,
  minTargetTempC: 90,
  minUsableAreaM2: 120,
  minSpanM: 10,
  minSafPct: 80,
  maxOperatingWindMs: 12.0,
  source: 'IEA SolarPACES / NREL OSTI-100173 (FY26) / CEA SHIP4D D1.1 (Jan 2026)',
  date: '2020-2026',
  url: 'https://docs.nlr.gov/docs/fy26osti/100173.pdf',
  tag: DATA_TAGS.REAL_DATA
});

/**
 * Energy Tariffs, Diesel Fuel & Grid Carbon Intensity Profiles (Single Source of Truth)
 */
export const ENERGY_TARIFF_PROFILES = Object.freeze({
  libya_subsidized: {
    id: 'libya_subsidized',
    label: 'ليبيا — التعرفة الرسمية المدعومة (GECOL)',
    shortLabel: 'ليبيا مدعوم حالياً',
    tariffUsd: 0.011,      // ~0.068 LYD/kWh commercial/public avg (residential ~0.003 USD @ 6.42 LYD/USD)
    fuelPriceUsd: 0.023,   // 0.15 LYD/L subsidized diesel (GlobalPetrolPrices / DailyFuels Dec 2026)
    co2GridKgPerKwh: 0.827,// 827 gCO2/kWh (Ember / OWID Libya 2024-2025)
    co2DieselKgPerL: 2.68, // IPCC / EPA stationary diesel combustion
    source: 'GECOL/World Bank + GlobalPetrolPrices & DailyFuels Libya (Dec 2026) + Ember 2025',
    date: 'Dec 2026',
    url: 'https://www.globalpetrolprices.com/Libya/diesel_prices/',
    tag: DATA_TAGS.REAL_DATA
  },
  libya_unsubsidized: {
    id: 'libya_unsubsidized',
    label: 'ليبيا — التكلفة الاقتصادية الحقيقية (دون دعم)',
    shortLabel: 'تكلفة حقيقية (دون دعم)',
    tariffUsd: 0.10,       // World Bank GECOL unsubsidized generation/supply economic cost (~0.10-0.12 $/kWh)
    fuelPriceUsd: 0.90,    // Unsubsidized industrial diesel economic reference (~0.90 $/L)
    co2GridKgPerKwh: 0.827,
    co2DieselKgPerL: 2.68,
    source: 'World Bank GECOL Sector Cost Assessment + Ember Libya Carbon Intensity',
    date: '2025-2026',
    url: 'https://documents1.worldbank.org/curated/en/315261527073425670/pdf/01-Task-A-Rapid-Assessment-of-the-Sector-Performance.pdf',
    tag: DATA_TAGS.ASSUMPTION
  },
  global_avg: {
    id: 'global_avg',
    label: 'المتوسط العالمي (تعرفة كهرباء وديزل غير مدعومة)',
    shortLabel: 'متوسط عالمي',
    tariffUsd: 0.18,       // Global C&I/residential weighted benchmark
    fuelPriceUsd: 1.45,    // Global average diesel (GlobalPetrolPrices Dec 2026)
    co2GridKgPerKwh: 0.459,// World grid carbon intensity (WorldPowerMonitor / IEA 2025)
    co2DieselKgPerL: 2.68,
    source: 'GlobalPetrolPrices (Dec 2026) + WorldPowerMonitor / IEA CO2 (2025)',
    date: 'Dec 2026',
    url: 'https://worldpowermonitor.com/carbon/',
    tag: DATA_TAGS.REAL_DATA
  }
});

/**
 * Installed Turnkey CAPEX Benchmarks (Single Source of Truth)
 */
export const CAPEX_BENCHMARKS = Object.freeze({
  pvUsdPerKw: {
    value: 900,
    unit: '$/kWp',
    globalUtilityRef: 691, // IRENA Renewable Power Generation Costs 2024/2025
    usCommercialRef: 1750, // NREL ATB 2025
    opexPctYr: 0.012,
    source: 'IRENA Costs 2024/2025 ($691/kW utility) & MENA C&I Rooftop Adjustment',
    date: 'Jul 2025-2026',
    url: 'https://www.irena.org/Publications/2026/Jul/Renewable-Power-Generation-Costs-in-2025',
    tag: DATA_TAGS.ASSUMPTION
  },
  fpcUsdPerM2: {
    value: 520,
    unit: '$/m²',
    opexPctYr: 0.015,
    source: 'ISES Solar World Congress Turnkey FPC Benchmark ($390–$650/m²)',
    date: '2024-2026',
    url: 'https://proceedings.ises.org/conference/swc2019/papers/swc2019-0051-Crespo.pdf',
    tag: DATA_TAGS.ASSUMPTION
  },
  ptcUsdPerM2: {
    value: 450,
    unit: '$/m²',
    opexPctYr: 0.025,
    source: 'Solar Energy Advances / IEA SHIP4D Industrial PTC Target ($350–$500/m²)',
    date: 'Aug 2026',
    url: 'http://les.edu.uy/papers/SEA2026_CPC-concrete-thermal-storage.pdf',
    tag: DATA_TAGS.ASSUMPTION
  },
  batteryUsdPerKwh: {
    value: 192,
    unit: '$/kWh',
    source: 'IRENA Stationary Battery Storage Installed Cost (2024/2025)',
    date: 'Jul 2025',
    url: 'https://www.irena.org/Digital-Report/Renewable-Power-Generation-Costs-in-2024',
    tag: DATA_TAGS.REAL_DATA
  }
});

/**
 * Facility Types & Energy Needs (Section 3-أ + User Rule #4)
 */
export const FACILITY_TYPES = Object.freeze({
  educational: { id: 'educational', label: 'مبنى تعليمي / جامعي (مثل كلية هندسة)', allowIndustrialPtc: false },
  residential: { id: 'residential', label: 'مبنى سكني', allowIndustrialPtc: false },
  commercial: { id: 'commercial', label: 'مبنى تجاري / إداري / فندقي', allowIndustrialPtc: false },
  industrial: { id: 'industrial', label: 'منشأة صناعية (مصنع / ورشة بخار)', allowIndustrialPtc: true }
});

export const ENERGY_NEEDS = Object.freeze({
  electricity: { id: 'electricity', label: 'كهرباء فقط (أحمال وتكييف وإنارة)' },
  dhw: { id: 'dhw', label: 'ماء ساخن صحي وتدفئة منخفضة (45–75°C)' },
  industrial_heat: { id: 'industrial_heat', label: 'حرارة صناعية / بخار (≥ 90°C)' },
  electricity_dhw: { id: 'electricity_dhw', label: 'كهرباء + ماء ساخن معاً (كهرباء أولاً + تسخين داعم)' },
  compare_lcoe: { id: 'compare_lcoe', label: 'مقارنة شاملة بتكلفة الطاقة المفيدة (LCOE/LCOH)' }
});

/**
 * System Engineering Constants (Unified across all modules)
 */
export const SYSTEM_DEFAULTS = Object.freeze({
  pvSystemLoss: 0.14,          // PVGIS standard 14% balance-of-system + wiring + inverter + soiling loss
  groundAlbedo: 0.20,          // Standard urban/concrete rooftop albedo (PVGIS / Hay-Davies)
  boilerEfficiency: 0.85,      // Reference diesel boiler thermal efficiency
  dieselLowerHeatingKwhPerL: 9.9, // ~35.6 MJ/L net thermal energy content
  projectLifetimeYrs: 25,
  discountRate: 0.06,          // 6% real WACC for LCOE/LCOH
  gridEmissionDefaultKgKwh: 0.827
});

export function isLibyaLocation(lat, lon) {
  return Number(lat) >= 19.0 && Number(lat) <= 34.0 && Number(lon) >= 9.0 && Number(lon) <= 25.5;
}

export function getDefaultTariffProfileForLocation(lat, lon) {
  return isLibyaLocation(lat, lon)
    ? ENERGY_TARIFF_PROFILES.libya_subsidized
    : ENERGY_TARIFF_PROFILES.global_avg;
}

export function getTariffProfile(profileId, lat = 32.852, lon = 13.2196) {
  if (profileId && ENERGY_TARIFF_PROFILES[profileId]) {
    return ENERGY_TARIFF_PROFILES[profileId];
  }
  return getDefaultTariffProfileForLocation(lat, lon);
}

/**
 * Clean helper for UI & Report badge formatting
 */
export function buildSourcedMetric({ value, unit = '', tag = DATA_TAGS.COMPUTED, source = '', date = '' }) {
  return {
    value,
    unit,
    tag,
    source: source || 'نموذج الحساب الهندسي الموحّد',
    date: date || '2026'
  };
}

export function sanitizeTariffUsd(val, fallback = ENERGY_TARIFF_PROFILES.libya_subsidized.tariffUsd) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Number(clamp(num, 0.002, 1.5).toFixed(4));
}

export function sanitizeFuelPriceUsd(val, fallback = ENERGY_TARIFF_PROFILES.libya_subsidized.fuelPriceUsd) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Number(clamp(num, 0.01, 4.0).toFixed(3));
}
