import { clamp, formatHoursToClock } from './solar.js';
import {
  EQUIV_SUN_DAYS_YR,
  DEFAULT_TARIFF_USD,
  getModuleFootprint,
  computeUnifiedRowPitch
} from './roofLayout.js';
import {
  CAPEX_BENCHMARKS,
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  DATA_TAGS,
  ENERGY_TARIFF_PROFILES,
  SYSTEM_DEFAULTS,
  getCommercialPvModule,
  isLibyaLocation,
  sanitizeFuelPriceUsd,
  sanitizeTariffUsd
} from './referenceData.js';

/**
 * Unified Winter Solstice Inter-Row Shading Pitch Calculator (delegates to computeUnifiedRowPitch).
 */
export function computeWinterRowPitch({ lat = 30, tiltDeg = 30, moduleLengthM = 1.722, azimuthDeg = null } = {}) {
  const res = computeUnifiedRowPitch({
    lat,
    tiltDeg,
    azimuthDeg,
    moduleLengthM,
    activeSystem: 'pv'
  });
  return {
    alphaWinterDeg: res.alphaWinterDeg,
    tiltDeg: res.tiltDeg,
    moduleLengthM: res.moduleLengthM,
    projectedFootprint: res.projectedFootprint,
    rowHeight: res.rowHeight,
    shadowClearance: res.shadowClearance,
    pitchM: res.pitchM,
    gcrPct: res.gcrPct
  };
}

function computeFinancialLifecycle({
  capexUsd,
  annualKwh,
  annualSavingsUsd,
  economicSavingsUsd = annualSavingsUsd,
  benchmarkTariff,
  omPct = 1.5,
  degradationPct = 0.5,
  projectLifeYears = SYSTEM_DEFAULTS.projectLifetimeYrs,
  discountRate = SYSTEM_DEFAULTS.discountRate
}) {
  const annualOmUsd = capexUsd * (omPct / 100);
  const cashflow25Yr = [{ year: 0, annualNetUsd: -capexUsd, cumulativeUsd: -capexUsd }];
  const yearlyNets = [];
  let cumUsd = -capexUsd;
  let npvEnergyKwh = 0;
  let npvOmUsd = 0;
  let npvNetCash = 0;

  for (let yr = 1; yr <= projectLifeYears; yr++) {
    const degFactor = Math.pow(1 - degradationPct / 100, yr - 1);
    const yrEnergyKwh = annualKwh * degFactor;
    const yrSavingsUsd = annualSavingsUsd * degFactor;
    const yrNetUsd = yrSavingsUsd - annualOmUsd;
    cumUsd += yrNetUsd;

    const disc = Math.pow(1 + discountRate, yr);
    npvEnergyKwh += yrEnergyKwh / disc;
    npvOmUsd += annualOmUsd / disc;
    npvNetCash += yrNetUsd / disc;
    yearlyNets.push(yrNetUsd);
    cashflow25Yr.push({
      year: yr,
      annualNetUsd: yrNetUsd,
      cumulativeUsd: cumUsd
    });
  }

  const lcoeUsdKwh = (capexUsd + npvOmUsd) / Math.max(1, npvEnergyKwh);
  const gridParityPct = clamp(((benchmarkTariff - lcoeUsdKwh) / Math.max(0.005, benchmarkTariff)) * 100, -100, 95);
  const npvUsd = npvNetCash - capexUsd;
  const netProfit25YrUsd = cumUsd;

  const econNetYr1 = economicSavingsUsd - annualOmUsd;
  const economicPaybackYears = Number(clamp(econNetYr1 > 1 ? capexUsd / econNetYr1 : 99.9, 1.0, 99.9).toFixed(1));

  let irrPct = 0;
  const totalUndiscounted = yearlyNets.reduce((a, b) => a + b, 0);
  if (totalUndiscounted > capexUsd && capexUsd > 0) {
    let lo = 0;
    let hi = 1.5;
    for (let iter = 0; iter < 32; iter++) {
      const mid = (lo + hi) * 0.5;
      let npvAtMid = -capexUsd;
      for (let i = 0; i < yearlyNets.length; i++) {
        npvAtMid += yearlyNets[i] / Math.pow(1 + mid, i + 1);
      }
      if (npvAtMid > 0) lo = mid;
      else hi = mid;
    }
    irrPct = ((lo + hi) * 0.5) * 100;
  }

  return {
    lcoeUsdKwh,
    gridParityPct,
    npvUsd,
    irrPct,
    netProfit25YrUsd,
    annualOmUsd,
    economicPaybackYears,
    cashflow25Yr
  };
}

function buildRoofSyncSummary(roofLayout, selectedLayoutOption, demandNeededUnits, pitchM) {
  if (!roofLayout) return null;
  const chosenScenario = !roofLayout.hasObstacle
    ? roofLayout.caseA
    : selectedLayoutOption === 'option2'
    ? roofLayout.caseB?.option2
    : roofLayout.caseB?.option1;
  const roofMaxUnits = chosenScenario?.count || roofLayout.caseA?.count || 0;
  return {
    roofAreaM2: roofLayout.roofAreaM2,
    usableAreaM2:
      roofLayout.hasObstacle && selectedLayoutOption !== 'option2'
        ? roofLayout.clearUsableAreaM2
        : roofLayout.usableAreaNoObsM2,
    roofMaxUnits,
    roofMaxKwp: chosenScenario?.kwp || 0,
    roofAnnualMwh: Number(((chosenScenario?.annualKwh || 0) / 1000).toFixed(1)),
    roofSafPct: chosenScenario?.safPct ?? 100,
    fitsOnRoof: roofMaxUnits >= demandNeededUnits,
    coverageRatioPct: clamp(Math.round((roofMaxUnits / Math.max(1, demandNeededUnits)) * 100), 1, 250),
    rowCount: roofLayout.rowCount,
    pitchM: pitchM ?? roofLayout.pitchM,
    arraySetbackM: roofLayout.arraySetbackM || 0,
    roofSource: roofLayout.sources?.roof || DATA_TAGS.MAP,
    hasObstacle: roofLayout.hasObstacle
  };
}

/**
 * Real-World System Sizing, Land/Roof Footprint, ROI Payback, 25-Year Financial Lifecycle,
 * and CO2 Reduction Calculator synced with referenceData.js and unified roof layout.
 */
export function computeSystemSizing({
  activeSystem = 'pv',
  lat = 32.852,
  lon = 13.2196,
  tiltDeg = 28,
  dailyKwhPerUnit = 2.2,
  annualUnitKwh = null,
  demandValue = 25,
  tariffUsd = DEFAULT_TARIFF_USD,
  fuelPriceUsd = ENERGY_TARIFF_PROFILES.libya_subsidized.fuelPriceUsd,
  co2GridKgPerKwh = null,
  autonomyDays = 1.0,
  omPct = 1.5,
  degradationPct = 0.5,
  projectLifeYears = SYSTEM_DEFAULTS.projectLifetimeYrs,
  discountRate = SYSTEM_DEFAULTS.discountRate,
  modulePresetId = 'jinko_440',
  orientationMode = 'portrait',
  roofLayout = null,
  selectedLayoutOption = 'option1'
}) {
  const unitYield = Math.max(0.5, dailyKwhPerUnit);
  const resolvedAnnualUnit =
    annualUnitKwh != null && Number.isFinite(Number(annualUnitKwh)) && Number(annualUnitKwh) > 0
      ? Number(annualUnitKwh)
      : unitYield * EQUIV_SUN_DAYS_YR;

  const effTariff = sanitizeTariffUsd(tariffUsd);
  const effFuel = sanitizeFuelPriceUsd(fuelPriceUsd);
  const libya = isLibyaLocation(lat, lon);
  const effCo2Grid =
    co2GridKgPerKwh ??
    (libya ? ENERGY_TARIFF_PROFILES.libya_subsidized.co2GridKgPerKwh : ENERGY_TARIFF_PROFILES.global_avg.co2GridKgPerKwh);
  const econRefTariff = libya ? ENERGY_TARIFF_PROFILES.libya_unsubsidized.tariffUsd : effTariff;
  const econRefFuel = libya ? ENERGY_TARIFF_PROFILES.libya_unsubsidized.fuelPriceUsd : effFuel;
  const dieselThermalKwhPerL = SYSTEM_DEFAULTS.dieselLowerHeatingKwhPerL * SYSTEM_DEFAULTS.boilerEfficiency;

  if (activeSystem === 'pv') {
    const dailyLoadKwh = clamp(demandValue, 2, 5000);
    const prSystem = 1 - SYSTEM_DEFAULTS.pvSystemLoss; // 0.86
    const modSpec = getModuleFootprint(modulePresetId, orientationMode);
    const panelWatts = modSpec.watts;
    const effUnitDaily = resolvedAnnualUnit / 365;
    const panelCount = Math.max(1, Math.ceil(dailyLoadKwh / (effUnitDaily * prSystem)));
    const arrayKwp = panelCount * (panelWatts / 1000);
    const rowPitch = computeUnifiedRowPitch({
      lat,
      tiltDeg,
      activeSystem: 'pv',
      orientationMode,
      modulePresetId
    });
    const effectivePitch = roofLayout?.pitchM || rowPitch.pitchM;
    const panelAreaM2 = panelCount * modSpec.areaM2;
    const roofAreaM2 = panelAreaM2 / (rowPitch.gcrPct / 100);
    const inverterKw = Math.max(1.0, Math.ceil(arrayKwp * 0.9 * 2) / 2);
    const batteryKwh = autonomyDays > 0 ? Math.round((dailyLoadKwh * autonomyDays) / 0.85) : 0;

    const annualKwh = panelCount * resolvedAnnualUnit * prSystem;
    const annualMwh = annualKwh / 1000;
    const capexUsd = arrayKwp * CAPEX_BENCHMARKS.pvUsdPerKw.value + batteryKwh * CAPEX_BENCHMARKS.batteryUsdPerKwh.value;
    const annualSavingsUsd = annualKwh * effTariff;
    const econSavingsUsd = annualKwh * econRefTariff;
    const paybackYears = annualSavingsUsd > 1 ? Math.min(99.9, capexUsd / annualSavingsUsd) : 99.9;
    const co2TonsYr = (annualKwh * effCo2Grid) / 1000;
    const fin = computeFinancialLifecycle({
      capexUsd,
      annualKwh,
      annualSavingsUsd,
      economicSavingsUsd: econSavingsUsd,
      benchmarkTariff: effTariff,
      omPct,
      degradationPct,
      projectLifeYears,
      discountRate
    });

    return {
      activeSystem: 'pv',
      primaryCount: panelCount,
      primaryLabel: `عدد الألواح (${panelWatts} Wp — ${modSpec.id})`,
      capacityLabel: 'القدرة الكلية / الإنفرتر',
      capacityText: `${arrayKwp.toFixed(1)} kWp | ${inverterKw.toFixed(1)} kW`,
      storageLabel: batteryKwh > 0 ? 'سعة البطارية المقترحة (LiFePO4)' : 'نظام الربط الكهربائي',
      storageText: batteryKwh > 0 ? `${batteryKwh} kWh` : 'مرتبط بالشبكة (On-Grid)',
      areaM2: roofAreaM2,
      annualMwh,
      capexUsd,
      annualSavingsUsd,
      paybackYears,
      paybackLabel: paybackYears > 30 ? '> 30 سنة (دعم حكومي)' : `${paybackYears.toFixed(1)} سنة`,
      co2TonsYr,
      co2FactorKgKwh: effCo2Grid,
      tariffUsd: effTariff,
      fuelPriceUsd: effFuel,
      rowPitch: { ...rowPitch, pitchM: effectivePitch },
      modSpec,
      roofSync: buildRoofSyncSummary(roofLayout, selectedLayoutOption, panelCount, effectivePitch),
      ...fin
    };
  }

  if (activeSystem === 'concentrator') {
    const loadKwTh = clamp(demandValue, 5, 2000);
    const dailyThermalKwh = loadKwTh * 6.0;
    const effUnitDaily = resolvedAnnualUnit / 365;
    const troughUnits = Math.max(1, Math.ceil(dailyThermalKwh / effUnitDaily));
    const aperturePerUnit = COMMERCIAL_PTC_COLLECTOR.apertureAreaM2; // 5.5 m² (Absolicon T160)
    const apertureAreaM2 = troughUnits * aperturePerUnit;
    const rowPitch = computeUnifiedRowPitch({
      lat,
      tiltDeg: Math.min(45, Math.abs(lat)),
      activeSystem: 'concentrator',
      apertureWidthM: COMMERCIAL_PTC_COLLECTOR.apertureWidthM
    });
    const effectivePitch = roofLayout?.pitchM || rowPitch.pitchM;
    const landAreaM2 = apertureAreaM2 / (rowPitch.gcrPct / 100);
    const annualKwhTh = troughUnits * resolvedAnnualUnit;
    const annualMwh = annualKwhTh / 1000;

    const fuelLitersSavedYr = annualKwhTh / dieselThermalKwhPerL;
    const capexUsd = apertureAreaM2 * CAPEX_BENCHMARKS.ptcUsdPerM2.value;
    const annualSavingsUsd = fuelLitersSavedYr * effFuel;
    const econSavingsUsd = fuelLitersSavedYr * econRefFuel;
    const paybackYears = annualSavingsUsd > 1 ? Math.min(99.9, capexUsd / annualSavingsUsd) : 99.9;
    const co2TonsYr = (fuelLitersSavedYr * ENERGY_TARIFF_PROFILES.libya_subsidized.co2DieselKgPerL) / 1000;
    const fin = computeFinancialLifecycle({
      capexUsd,
      annualKwh: annualKwhTh,
      annualSavingsUsd,
      economicSavingsUsd: econSavingsUsd,
      benchmarkTariff: effFuel / dieselThermalKwhPerL,
      omPct: CAPEX_BENCHMARKS.ptcUsdPerM2.opexPctYr * 100,
      degradationPct,
      projectLifeYears,
      discountRate
    });

    return {
      activeSystem: 'concentrator',
      primaryCount: troughUnits,
      primaryLabel: `عدد وحدات المركّز (${COMMERCIAL_PTC_COLLECTOR.model})`,
      capacityLabel: 'مساحة الفتحة / الطول الخطي',
      capacityText: `${apertureAreaM2.toFixed(0)} m² | ${(troughUnits * COMMERCIAL_PTC_COLLECTOR.lengthM).toFixed(0)} m`,
      storageLabel: 'توفير الوقود الصناعي السنوي',
      storageText: `${Math.round(fuelLitersSavedYr).toLocaleString('en-US')} L/yr`,
      areaM2: landAreaM2,
      annualMwh,
      capexUsd,
      annualSavingsUsd,
      paybackYears,
      paybackLabel: paybackYears > 30 ? '> 30 سنة (وقود مدعوم)' : `${paybackYears.toFixed(1)} سنة`,
      co2TonsYr,
      co2FactorKgKwh: ENERGY_TARIFF_PROFILES.libya_subsidized.co2DieselKgPerL,
      tariffUsd: effTariff,
      fuelPriceUsd: effFuel,
      rowPitch: { ...rowPitch, pitchM: effectivePitch },
      roofSync: buildRoofSyncSummary(roofLayout, selectedLayoutOption, troughUnits, effectivePitch),
      ...fin
    };
  }

  // Flat Plate Collector (demandValue = daily hot water liters/day heated by ΔT = 35°C)
  const dailyLiters = clamp(demandValue, 50, 20000);
  const dailyThermalKwh = (dailyLiters * 4.186 * 35) / 3600;
  const effUnitDaily = resolvedAnnualUnit / 365;
  const collectorCount = Math.max(1, Math.ceil((dailyThermalKwh * 0.85) / effUnitDaily));
  const tankLiters = Math.round(dailyLiters * 1.15);
  const solarFractionPct = clamp(((collectorCount * effUnitDaily) / Math.max(0.1, dailyThermalKwh)) * 100, 15, 96);
  const rowPitch = computeUnifiedRowPitch({
    lat,
    tiltDeg,
    activeSystem: 'flatplate',
    orientationMode
  });
  const effectivePitch = roofLayout?.pitchM || rowPitch.pitchM;
  const fpcAp = COMMERCIAL_FPC_COLLECTOR.apertureAreaM2; // 2.33 m²
  const roofAreaM2 = (collectorCount * fpcAp) / (rowPitch.gcrPct / 100);
  const annualKwhTh = collectorCount * resolvedAnnualUnit;
  const annualMwh = annualKwhTh / 1000;
  const capexUsd = collectorCount * fpcAp * CAPEX_BENCHMARKS.fpcUsdPerM2.value + tankLiters * 1.4;
  const fpcEqRate = Math.max(effTariff * 0.85, effFuel / dieselThermalKwhPerL);
  const econEqRate = Math.max(econRefTariff * 0.85, econRefFuel / dieselThermalKwhPerL);
  const annualSavingsUsd = annualKwhTh * fpcEqRate;
  const paybackYears = annualSavingsUsd > 1 ? Math.min(99.9, capexUsd / annualSavingsUsd) : 99.9;
  const fuelSavedL = annualKwhTh / dieselThermalKwhPerL;
  const co2TonsYr = (fuelSavedL * ENERGY_TARIFF_PROFILES.libya_subsidized.co2DieselKgPerL) / 1000;
  const fin = computeFinancialLifecycle({
    capexUsd,
    annualKwh: annualKwhTh,
    annualSavingsUsd,
    economicSavingsUsd: annualKwhTh * econEqRate,
    benchmarkTariff: fpcEqRate,
    omPct: CAPEX_BENCHMARKS.fpcUsdPerM2.opexPctYr * 100,
    degradationPct,
    projectLifeYears,
    discountRate
  });

  return {
    activeSystem: 'flatplate',
    primaryCount: collectorCount,
    primaryLabel: `عدد المجمّعات المسطّحة (${fpcAp} m² — ${COMMERCIAL_FPC_COLLECTOR.model})`,
    capacityLabel: 'سعة الخزان المعزول المقترحة',
    capacityText: `${tankLiters} L`,
    storageLabel: 'نسبة التغطية الشمسية (Solar Fraction)',
    storageText: `${solarFractionPct.toFixed(0)}%`,
    areaM2: roofAreaM2,
    annualMwh,
    capexUsd,
    annualSavingsUsd,
    paybackYears,
    paybackLabel: paybackYears > 30 ? '> 30 سنة (دعم الطاقة)' : `${paybackYears.toFixed(1)} سنة`,
    co2TonsYr,
    co2FactorKgKwh: ENERGY_TARIFF_PROFILES.libya_subsidized.co2DieselKgPerL,
    tariffUsd: effTariff,
    fuelPriceUsd: effFuel,
    rowPitch: { ...rowPitch, pitchM: effectivePitch },
    roofSync: buildRoofSyncSummary(roofLayout, selectedLayoutOption, collectorCount, effectivePitch),
    ...fin
  };
}

/**
 * Field Measurement Audit (IEC 61724 Performance Ratio & Relative Error + Multi-Reading RMSE).
 */
export function evaluateFieldAudit({ measuredValue, expectedValue, logs = [] }) {
  const exp = Math.max(1, expectedValue || 0);
  const meas = Math.max(0, measuredValue || 0);
  const prPct = clamp((meas / exp) * 100, 0, 125);
  const deviationPct = ((meas - exp) / exp) * 100;

  let status = 'ok';
  let verdictTitle = 'أداء ميداني مطابق للمعيار القياسي (IEC 61724)';
  let verdictAction = 'النظام يعمل بكفاءة طبيعية ضمن النطاق المثالي (≥ 85%) ولا يتطلب صيانة عاجلة.';

  if (prPct < 70) {
    status = 'critical';
    verdictTitle = 'انحراف حرج في الأداء الميداني (< 70%)';
    verdictAction = 'فقد كبير في الخرج المقاس مقارنة بالنموذج؛ افحص فوراً وجود تظليل، انحراف تتبّع، عطل مضخة/دايود، أو اتساخ شديد.';
  } else if (prPct < 85) {
    status = 'warn';
    verdictTitle = 'تراجع متوسط في الأداء (70% – 85%)';
    verdictAction = 'يُوصى بتنظيف السطح الزجاجي/المرآة ومراجعة معايرة التوجيه وزاوية الميل في الموقع.';
  }

  let rmse = 0;
  if (logs.length > 0) {
    const sumSq = logs.reduce((acc, row) => acc + Math.pow((row.measured || 0) - (row.expected || 0), 2), 0);
    rmse = Math.sqrt(sumSq / logs.length);
  }

  return {
    measured: meas,
    expected: exp,
    prPct,
    deviationPct,
    status,
    verdictTitle,
    verdictAction,
    rmse
  };
}

/**
 * Generates a UTF-8 BOM CSV string ready to open cleanly in Microsoft Excel with Arabic headers.
 */
export function buildHourlyScheduleCsv({ activeSystem, state, daily, ptcDaily, pvDaily }) {
  const rows = [];
  rows.push(['# نظام الطاقة الشمسية', activeSystem.toUpperCase(), 'Lat', state.lat.toFixed(3), 'Lon', state.lon.toFixed(3)]);

  if (activeSystem === 'concentrator' && ptcDaily) {
    rows.push(['الساعة', 'الإشعاع المباشر DNI (W/m2)', 'القدرة المنتجة Q_u (W)', 'القدرة المثالية (W)', 'حرارة خروج الزيت T_out (C)']);
    ptcDaily.hours.forEach((h, i) => {
      rows.push([
        formatHoursToClock(h),
        Math.round(ptcDaily.dniArr[i] || 0),
        Math.round(ptcDaily.qUsefulW[i] || 0),
        Math.round(ptcDaily.qIdealW[i] || 0),
        (ptcDaily.tOutArr[i] || 0).toFixed(1)
      ]);
    });
  } else if (activeSystem === 'pv' && pvDaily) {
    rows.push(['الساعة', 'الإشعاع الساقط G_T (W/m2)', 'القدرة الكهربائية P_ac (W)', 'القدرة المثالية (W)']);
    pvDaily.hours.forEach((h, i) => {
      rows.push([
        formatHoursToClock(h),
        Math.round(pvDaily.gtArr[i] || 0),
        Math.round(pvDaily.pAcW[i] || 0),
        Math.round(pvDaily.pIdealW[i] || 0)
      ]);
    });
  } else if (daily) {
    rows.push(['الساعة', 'الإشعاع الساقط G_T (W/m2)', 'القدرة الحرارية Q_u (W)', 'حرارة الخروج T_out (C)']);
    daily.hourly.forEach((d) => {
      rows.push([
        formatHoursToClock(d.hour),
        Math.round(d.gtTotal),
        Math.round(d.qUseful),
        d.tOutlet.toFixed(1)
      ]);
    });
  }

  return '\uFEFF' + rows.map((r) => r.join(',')).join('\n');
}

export function buildAuditLogCsv(logs = []) {
  const rows = [
    ['الوقت', 'النظام', 'الإشعاع المقاس (W/m2)', 'الخرج المقاس (W)', 'الخرج النظري (W)', 'نسبة الأداء PR (%)', 'الانحراف (%)']
  ];
  for (const r of logs) {
    rows.push([
      r.time,
      r.system,
      Math.round(r.irr),
      Math.round(r.measured),
      Math.round(r.expected),
      r.prPct.toFixed(1),
      r.deviationPct.toFixed(1)
    ]);
  }
  return '\uFEFF' + rows.map((r) => r.join(',')).join('\n');
}

/**
 * Smart Maintenance Decision Engine ("Does the plant need maintenance?")
 * Weighs field Performance Ratio (PR%) and daily financial loss against visit cost.
 */
export function evaluateMaintenanceDecision({
  activeSystem = 'pv',
  prPct = 95,
  expectedW = getCommercialPvModule().wp,
  measuredW = 390,
  systemUnits = 10,
  tariffUsd = DEFAULT_TARIFF_USD,
  cleaningCostUsd = 35,
  pshDay = null,
  lat = 32.852
}) {
  const fallbackPsh = clamp(6.1 - Math.abs(lat) * 0.042, 2.5, 6.2);
  const safePsh = clamp(Number(pshDay) || fallbackPsh, 1.5, 9.5);
  const lossWPerUnit = Math.max(0, (expectedW || 0) - (measuredW || 0));
  const dailyLostKwh = (lossWPerUnit * Math.max(1, systemUnits) * safePsh) / 1000;
  const effTariff = sanitizeTariffUsd(tariffUsd);
  const dailyLossUsd = dailyLostKwh * effTariff;
  const monthlyLossUsd = dailyLossUsd * 30;
  const cleaningPaybackDays = dailyLossUsd > 0.05 ? Math.round(cleaningCostUsd / dailyLossUsd) : 999;

  let level = 'none';
  let badge = 'لا يحتاج صيانة';
  let color = '#22c55e';
  let recommendation = `الأداء الميداني ممتاز (${prPct.toFixed(1)}%) — الخسارة اليومية ضئيلة ولا تبرر تكلفة زيارة صيانة حالياً.`;

  if (prPct < 75) {
    level = 'urgent';
    badge = 'صيانة عاجلة مطلوبة';
    color = '#ef4444';
    recommendation = `تراجع حاد في الأداء (${prPct.toFixed(1)}%) يسبّب فقداً قدره $${dailyLossUsd.toFixed(2)}/يوم؛ يُوصى بالتدخل الفوري (استرداد تكلفة الغسيل: ${cleaningPaybackDays < 999 ? `${cleaningPaybackDays} يوماً` : 'تعتمد على تسعيرة الكهرباء'}).`;
  } else if (prPct < 88) {
    level = 'scheduled';
    badge = 'صيانة وقائية مجدولة';
    color = '#f59e0b';
    recommendation = `انحراف متوسط (${prPct.toFixed(1)}%) بخسارة $${monthlyLossUsd.toFixed(1)}/شهر؛ غسيل السطح ومراجعة التوجيه يستعيدان الفقد التشغيلي.`;
  }

  const checklists = {
    pv: [
      'فحص نظافة سطح الألواح وإزالة طبقة الغبار أو فضلات الطيور.',
      'قياس حرارة الخلايا بـ FLIR للتأكد من عدم تلف دايود التمرير (Hot-Spot).',
      'التحقق من عدم سقوط تظليل جزئي جديد على إحدى السلاسل الثلاث.',
      'مراجعة قراءة جهد السلسلة على الإنفرتر MPPT وتوافقها مع الجهد المرجعي.'
    ],
    concentrator: [
      'فحص دقة التتبع أحادي المحور والتأكد من تمركز الشعاع على الأنبوب البؤري.',
      'التأكد من سلامة الغلاف الزجاجي المفرّغ (عدم ارتفاع حرارته وفقد التفريغ).',
      'تنظيف المرايا المكافئة لاستعادة معامل الانعكاس البصري ρ > 90%.',
      'مراجعة معدل تدفق مضخة الزيت الحراري وفرق الحرارة بين الدخول والخروج.'
    ],
    flatplate: [
      'تنظيف الغطاء الزجاجي الخارجي لرفع النفاذية الضوئية (τα).',
      'فحص انتظام جريان الماء داخل الأنابيب النحاسية وخلوّها من التكلّس أو الانسداد.',
      'مراجعة عمل مضخة التدوير وضغط الشبكة لمنع الغليان والركود الحراري.',
      'فحص العزل الخلفي ووصلات التجميع من أي تسريب حراري أو رطوبة.'
    ]
  };

  return {
    level,
    badge,
    color,
    pshDayUsed: Number(safePsh.toFixed(2)),
    dailyLostKwh,
    dailyLossUsd,
    monthlyLossUsd,
    cleaningPaybackDays,
    recommendation,
    checklist: checklists[activeSystem] || checklists.pv
  };
}

/**
 * Site Suitability & Optimal Solar Technology Recommender based on NASA POWER real data (or labeled estimate).
 */
export function evaluateSiteSuitability({
  lat = 32.852,
  lon = 13.2196,
  cloudFactor = 1.0,
  windSpeed = 2.5,
  tAmb = 25,
  compareMetrics = null,
  monthlyRadiation = null
}) {
  const absLat = Math.abs(lat || 0);
  const cf = clamp(cloudFactor ?? 1.0, 0.2, 1.0);
  const hasRealRad = monthlyRadiation && Number.isFinite(monthlyRadiation.annualGhiKwhM2);
  const pshDay = hasRealRad
    ? monthlyRadiation.pshDay
    : Number(clamp((6.2 - absLat * 0.043) * (0.35 + 0.65 * cf), 1.8, 6.4).toFixed(2));
  const annualGhiKwhM2 = hasRealRad ? monthlyRadiation.annualGhiKwhM2 : Math.round(pshDay * 365);
  const annualDniKwhM2 = hasRealRad ? monthlyRadiation.annualDniKwhM2 : Math.round(annualGhiKwhM2 * 0.95 * cf);
  const dniSharePct = hasRealRad
    ? monthlyRadiation.dniSharePct
    : clamp(Math.round((78 - absLat * 0.35) * Math.pow(cf, 1.35)), 15, 85);

  const suitabilityScore = clamp(
    Math.round((pshDay / 5.8) * 72 + cf * 20 + (windSpeed >= 2 && windSpeed <= 7 ? 8 : 4)),
    35,
    99
  );

  let suitabilityGrade = 'متوسط (يتطلب تحجيماً دقيقاً)';
  if (suitabilityScore >= 82) suitabilityGrade = 'ممتاز للاستثمار الشمسي';
  else if (suitabilityScore >= 68) suitabilityGrade = 'جيد جداً ومجدٍ اقتصادياً';
  else if (suitabilityScore >= 52) suitabilityGrade = 'مناسب مع تحسين التوجيه';

  const warnings = [];
  let bestSystemId = 'pv';
  let bestSystemName = 'النظام الكهروضوئي (PV)';
  let secondarySystemName = 'المجمّع المسطّح (FPC)';
  let bestReason = '';

  if (cf < 0.72) {
    bestSystemId = 'pv';
    bestSystemName = 'النظام الكهروضوئي (PV)';
    secondarySystemName = 'المجمّع المسطّح (FPC)';
    bestReason = 'الغيوم الكثيفة تخفض الإشعاع المباشر (DNI) بشدة؛ النظام الكهروضوئي يستفيد من الإشعاع المشتّت بكفاءة أعلى، يليه المسطّح لتسخين المياه.';
    warnings.push('نسبة الغيوم المرتفعة تجعل المركّز PTC غير مناسب لهذا الطقس لاعتماده على DNI فقط.');
  } else if (absLat > 42) {
    bestSystemId = 'flatplate';
    bestSystemName = 'المجمّع الحراري المسطّح (FPC)';
    secondarySystemName = 'النظام الكهروضوئي (PV)';
    bestReason = 'عند خطوط العرض المرتفعة والجو الأبرد يحقق المجمّع المسطّح أعلى إنتاجية حرارية للمتر المربع لتغطية التدفئة والمياه، مع أداء ممتاز للـ PV في الجو البارد.';
    warnings.push('ارتفاع الشمس الشتوي منخفض؛ احرص على زيادة المسافة بين الصفوف لمنع التظليل.');
  } else if (dniSharePct >= 62 && tAmb >= 38 && windSpeed < 5.5 && annualDniKwhM2 >= 1800) {
    bestSystemId = 'concentrator';
    bestSystemName = 'المجمّع المركّز القطع المكافئ (PTC)';
    secondarySystemName = 'النظام الكهروضوئي (PV)';
    bestReason = 'مناخ مشمس شديد الحرارة وغني بالإشعاع المباشر (DNI ≥ 1,800)؛ المركّز يحافظ على كفاءة حرارية فائقة للحرارة الصناعية، مع تفوّق PV للكهرباء.';
  } else if (windSpeed >= 6.0) {
    bestSystemId = 'pv';
    bestSystemName = 'النظام الكهروضوئي (PV)';
    secondarySystemName = 'المجمّع المركّز القطع المكافئ (PTC)';
    bestReason = `الرياح النشطة (${windSpeed.toFixed(1)} m/s) تُبرّد خلايا السيليكون وتزيد قدرة PV، بينما ترفع الفقد الحراري في المجمّع المسطّح.`;
    warnings.push('الرياح المرتفعة تقلل كفاءة المجمّع المسطّح ما لم يُعزل أو يُحجب عن التيارات الهوائية.');
  } else {
    bestSystemId = 'pv';
    bestSystemName = 'النظام الكهروضوئي (PV)';
    secondarySystemName = annualDniKwhM2 >= 1800 ? 'المجمّع المركّز (PTC) للمصانع ذات الحمل ≥ 90°C' : 'المجمّع المسطّح (FPC) للمياه الساخنة';
    bestReason = `سطوع شمسي عالٍ (${pshDay.toFixed(1)} ساعة ذروة/يوم، إشعاع سنوي ${annualGhiKwhM2} kWh/m²)؛ يتصدر PV لتوليد الكهرباء الشاملة مع فعالية FPC لتسخين المياه.`;
  }

  if (compareMetrics && compareMetrics.ptc && compareMetrics.ptc.etaPct < 20 && cf >= 0.72) {
    warnings.push('تحقق من صفاء السماء وزاوية التتبّع لتحسين مردود المركّز.');
  }

  return {
    suitabilityScore,
    suitabilityGrade,
    pshDay,
    annualGhiKwhM2,
    annualDniKwhM2,
    dniSharePct,
    radiationSource: hasRealRad ? monthlyRadiation.source : 'تقدير هندسي أولي لخط العرض',
    radiationTag: hasRealRad ? monthlyRadiation.dataTag : DATA_TAGS.ESTIMATE,
    bestSystemId,
    bestSystemName,
    secondarySystemName,
    bestReason,
    warnings
  };
}


