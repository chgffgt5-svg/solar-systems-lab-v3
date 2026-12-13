import { clamp, degToRad, formatHoursToClock } from './solar.js';
import {
  EQUIV_SUN_DAYS_YR,
  DEFAULT_TARIFF_USD,
  getModuleFootprint,
  computeUnifiedRowPitch
} from './roofLayout.js';

/**
 * Exact Winter Solstice Inter-Row Shading Pitch Calculator (used by solar EPC engineers worldwide).
 * Computes shadow-free pitch distance D between collector/PV rows at winter solstice solar noon.
 *
 * D = L * cos(beta) + L * sin(beta) / tan(alpha_winter)
 */
export function computeWinterRowPitch({ lat = 30, tiltDeg = 30, moduleLengthM = 1.81 }) {
  const absLat = clamp(Math.abs(lat), 0, 58);
  // Worst-case winter solstice noon solar altitude (Dec 21 NH / Jun 21 SH)
  const alphaWinterDeg = clamp(90 - absLat - 23.44, 8.5, 66.5);
  const alphaRad = degToRad(alphaWinterDeg);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));

  const projectedFootprint = moduleLengthM * Math.cos(betaRad);
  const rowHeight = moduleLengthM * Math.sin(betaRad);
  const shadowClearance = rowHeight / Math.tan(alphaRad);
  const pitchM = projectedFootprint + shadowClearance;
  const gcrPct = clamp((moduleLengthM / Math.max(0.1, pitchM)) * 100, 10, 100);

  return {
    alphaWinterDeg,
    tiltDeg: clamp(tiltDeg, 0, 75),
    moduleLengthM,
    projectedFootprint,
    rowHeight,
    shadowClearance,
    pitchM,
    gcrPct
  };
}

function computeFinancialLifecycle({
  capexUsd,
  annualKwh,
  annualSavingsUsd,
  benchmarkTariff,
  omPct = 1.5,
  degradationPct = 0.5,
  projectLifeYears = 25,
  discountRate = 0.06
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
  const gridParityPct = clamp(((benchmarkTariff - lcoeUsdKwh) / Math.max(0.01, benchmarkTariff)) * 100, -100, 95);
  const npvUsd = npvNetCash - capexUsd;
  const netProfit25YrUsd = cumUsd;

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
    usableAreaM2: roofLayout.hasObstacle && selectedLayoutOption !== 'option2'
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
    roofSource: roofLayout.sources?.roof || 'من الخريطة',
    hasObstacle: roofLayout.hasObstacle
  };
}

/**
 * Real-World System Sizing, Land/Roof Footprint, ROI Payback, 25-Year Financial Lifecycle,
 * and CO2 Reduction Calculator driven by live GPS single-unit daily yield & unified roof layout.
 */
export function computeSystemSizing({
  activeSystem = 'pv',
  lat = 32.85,
  tiltDeg = 30,
  dailyKwhPerUnit = 2.0,
  demandValue = 25,       // PV: kWh/day | PTC: kW_th industrial load | FPC: Liters/day hot water
  tariffUsd = DEFAULT_TARIFF_USD,
  fuelPriceUsd = 0.95,    // $/L diesel equivalent for industrial thermal
  autonomyDays = 1.0,     // PV battery storage days (0 = Grid-Tied)
  omPct = 1.5,
  degradationPct = 0.5,
  projectLifeYears = 25,
  discountRate = 0.06,
  modulePresetId = 'std_400',
  orientationMode = 'portrait',
  roofLayout = null,
  selectedLayoutOption = 'option1'
}) {
  const unitYield = Math.max(0.5, dailyKwhPerUnit);
  const annualUnitKwh = unitYield * EQUIV_SUN_DAYS_YR;

  if (activeSystem === 'pv') {
    const dailyLoadKwh = clamp(demandValue, 2, 5000);
    const prSystem = 0.84; // Wiring, mismatch & inverter system PR
    const modSpec = getModuleFootprint(modulePresetId, orientationMode);
    const panelWatts = modSpec.watts;
    const panelCount = Math.max(1, Math.ceil(dailyLoadKwh / (unitYield * prSystem)));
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

    const annualKwh = panelCount * annualUnitKwh * prSystem;
    const annualMwh = annualKwh / 1000;
    const capexUsd = arrayKwp * 880 + batteryKwh * 260;
    const annualSavingsUsd = annualKwh * tariffUsd;
    const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
    const co2TonsYr = (annualKwh * 0.48) / 1000;
    const fin = computeFinancialLifecycle({
      capexUsd, annualKwh, annualSavingsUsd, benchmarkTariff: tariffUsd,
      omPct, degradationPct, projectLifeYears, discountRate
    });

    return {
      activeSystem: 'pv',
      primaryCount: panelCount,
      primaryLabel: `عدد الألواح (${panelWatts} Wp)`,
      capacityLabel: 'القدرة الكلية / الإنفرتر',
      capacityText: `${arrayKwp.toFixed(1)} kWp | ${inverterKw.toFixed(1)} kW`,
      storageLabel: batteryKwh > 0 ? 'سعة البطارية المقترحة (LiFePO4)' : 'نظام الربط الكهربائي',
      storageText: batteryKwh > 0 ? `${batteryKwh} kWh` : 'مرتبط بالشبكة (On-Grid)',
      areaM2: roofAreaM2,
      annualMwh,
      capexUsd,
      annualSavingsUsd,
      paybackYears,
      co2TonsYr,
      rowPitch: { ...rowPitch, pitchM: effectivePitch },
      modSpec,
      roofSync: buildRoofSyncSummary(roofLayout, selectedLayoutOption, panelCount, effectivePitch),
      ...fin
    };
  }

  if (activeSystem === 'concentrator') {
    const loadKwTh = clamp(demandValue, 5, 2000);
    const dailyThermalKwh = loadKwTh * 6.0;
    const troughUnits = Math.max(1, Math.ceil(dailyThermalKwh / unitYield));
    const apertureAreaM2 = troughUnits * 7.68;
    const rowPitch = computeUnifiedRowPitch({
      lat,
      tiltDeg: Math.min(45, Math.abs(lat)),
      activeSystem: 'concentrator',
      apertureWidthM: 2.2
    });
    const effectivePitch = roofLayout?.pitchM || rowPitch.pitchM;
    const landAreaM2 = apertureAreaM2 * 2.6;
    const annualKwhTh = troughUnits * annualUnitKwh;
    const annualMwh = annualKwhTh / 1000;

    const fuelLitersSavedYr = annualKwhTh / 8.2;
    const capexUsd = apertureAreaM2 * 310;
    const annualSavingsUsd = fuelLitersSavedYr * fuelPriceUsd;
    const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
    const co2TonsYr = (fuelLitersSavedYr * 2.68) / 1000;
    const fin = computeFinancialLifecycle({
      capexUsd, annualKwh: annualKwhTh, annualSavingsUsd, benchmarkTariff: fuelPriceUsd / 8.2,
      omPct, degradationPct, projectLifeYears, discountRate
    });

    return {
      activeSystem: 'concentrator',
      primaryCount: troughUnits,
      primaryLabel: 'عدد وحدات المرايا المكافئة (PTC)',
      capacityLabel: 'مساحة الفتحة / الطول الخطي',
      capacityText: `${apertureAreaM2.toFixed(0)} m² | ${(troughUnits * 3.2).toFixed(0)} m`,
      storageLabel: 'توفير الوقود الصناعي السنوي',
      storageText: `${Math.round(fuelLitersSavedYr).toLocaleString('en-US')} L/yr`,
      areaM2: landAreaM2,
      annualMwh,
      capexUsd,
      annualSavingsUsd,
      paybackYears,
      co2TonsYr,
      rowPitch: { ...rowPitch, pitchM: effectivePitch },
      roofSync: buildRoofSyncSummary(roofLayout, selectedLayoutOption, troughUnits, effectivePitch),
      ...fin
    };
  }

  // Flat Plate Collector (demandValue = daily hot water liters/day heated by ΔT = 35°C)
  const dailyLiters = clamp(demandValue, 50, 20000);
  const dailyThermalKwh = (dailyLiters * 4.186 * 35) / 3600;
  const collectorCount = Math.max(1, Math.ceil((dailyThermalKwh * 0.78) / unitYield));
  const tankLiters = Math.round(dailyLiters * 1.15);
  const solarFractionPct = clamp(((collectorCount * unitYield) / Math.max(0.1, dailyThermalKwh)) * 100, 15, 96);
  const rowPitch = computeUnifiedRowPitch({
    lat,
    tiltDeg,
    activeSystem: 'flatplate',
    orientationMode
  });
  const effectivePitch = roofLayout?.pitchM || rowPitch.pitchM;
  const roofAreaM2 = (collectorCount * 2.0) / (rowPitch.gcrPct / 100);
  const annualKwhTh = collectorCount * annualUnitKwh;
  const annualMwh = annualKwhTh / 1000;
  const capexUsd = collectorCount * 620 + tankLiters * 1.4;
  const annualSavingsUsd = annualKwhTh * tariffUsd;
  const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
  const co2TonsYr = (annualKwhTh * 0.45) / 1000;
  const fin = computeFinancialLifecycle({
    capexUsd, annualKwh: annualKwhTh, annualSavingsUsd, benchmarkTariff: tariffUsd,
    omPct, degradationPct, projectLifeYears, discountRate
  });

  return {
    activeSystem: 'flatplate',
    primaryCount: collectorCount,
    primaryLabel: 'عدد المجمّعات المسطّحة (2 m²)',
    capacityLabel: 'سعة الخزان المعزول المقترحة',
    capacityText: `${tankLiters} L`,
    storageLabel: 'نسبة التغطية الشمسية (Solar Fraction)',
    storageText: `${solarFractionPct.toFixed(0)}%`,
    areaM2: roofAreaM2,
    annualMwh,
    capexUsd,
    annualSavingsUsd,
    paybackYears,
    co2TonsYr,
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
  expectedW = 350,
  measuredW = 330,
  systemUnits = 10,
  tariffUsd = DEFAULT_TARIFF_USD,
  cleaningCostUsd = 35,
  pshDay = 5.2
}) {
  const safePsh = clamp(Number(pshDay) || 5.2, 1.5, 9.5);
  const lossWPerUnit = Math.max(0, (expectedW || 0) - (measuredW || 0));
  const dailyLostKwh = (lossWPerUnit * Math.max(1, systemUnits) * safePsh) / 1000;
  const dailyLossUsd = dailyLostKwh * (tariffUsd || DEFAULT_TARIFF_USD);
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
    recommendation = `تراجع حاد في الأداء (${prPct.toFixed(1)}%) يسبّب نزيفاً مالياً قدره $${dailyLossUsd.toFixed(2)}/يوم؛ يُوصى بالتدخل الفوري وتسترد تكلفة الزيارة خلال ${cleaningPaybackDays} يوماً.`;
  } else if (prPct < 88) {
    level = 'scheduled';
    badge = 'صيانة وقائية مجدولة';
    color = '#f59e0b';
    recommendation = `انحراف متوسط (${prPct.toFixed(1)}%) بخسارة $${monthlyLossUsd.toFixed(0)}/شهر؛ غسيل السطح ومراجعة التوجيه يستردان تكلفة التنظيف خلال ${cleaningPaybackDays} يوماً.`;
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
    dailyLostKwh,
    dailyLossUsd,
    monthlyLossUsd,
    cleaningPaybackDays,
    recommendation,
    checklist: checklists[activeSystem] || checklists.pv
  };
}

/**
 * Site Suitability & Optimal Solar Technology Recommender based on GPS latitude & live weather.
 */
export function evaluateSiteSuitability({
  lat = 30,
  lon = 30,
  cloudFactor = 1.0,
  windSpeed = 2.5,
  tAmb = 25,
  compareMetrics = null
}) {
  const absLat = Math.abs(lat || 0);
  const cf = clamp(cloudFactor ?? 1.0, 0.2, 1.0);
  const pshDay = clamp((6.2 - absLat * 0.043) * (0.35 + 0.65 * cf), 1.8, 6.4);
  const annualGhiKwhM2 = Math.round(pshDay * 365);
  const dniSharePct = clamp(Math.round((78 - absLat * 0.35) * Math.pow(cf, 1.35)), 15, 85);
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
  } else if (dniSharePct >= 62 && tAmb >= 38 && windSpeed < 5.5) {
    bestSystemId = 'concentrator';
    bestSystemName = 'المجمّع المركّز القطع المكافئ (PTC)';
    secondarySystemName = 'النظام الكهروضوئي (PV)';
    bestReason = 'مناخ مشمس شديد الحرارة وغني بالإشعاع المباشر (DNI)؛ المركّز يحافظ على كفاءة حرارية فائقة للحرارة الصناعية بينما يتأثر جهد PV بالحرارة المرتفعة.';
  } else if (windSpeed >= 6.0) {
    bestSystemId = 'pv';
    bestSystemName = 'النظام الكهروضوئي (PV)';
    secondarySystemName = 'المجمّع المركّز القطع المكافئ (PTC)';
    bestReason = `الرياح النشطة (${windSpeed.toFixed(1)} m/s) تُبرّد خلايا السيليكون وتزيد قدرة PV، بينما ترفع الفقد الحراري في المجمّع المسطّح.`;
    warnings.push('الرياح المرتفعة تقلل كفاءة المجمّع المسطّح ما لم يُعزل أو يُحجب عن التيارات الهوائية.');
  } else {
    bestSystemId = 'pv';
    bestSystemName = 'النظام الكهروضوئي (PV)';
    secondarySystemName = dniSharePct >= 60 ? 'المجمّع المركّز (PTC) للحرارة الصناعية' : 'المجمّع المسطّح (FPC) للمياه الساخنة';
    bestReason = `سطوع شمسي عالٍ (${pshDay.toFixed(1)} ساعة ذروة/يوم، وحصة DNI ${dniSharePct}%)؛ يتصدر PV لتوليد الكهرباء الشاملة مع كفاءة ممتازة لـ PTC في التطبيقات الصناعية.`;
  }

  if (compareMetrics && compareMetrics.ptc && compareMetrics.ptc.etaPct < 20 && cf >= 0.72) {
    warnings.push('تحقق من صفاء السماء وزاوية التتبّع لتحسين مردود المركّز.');
  }

  return {
    suitabilityScore,
    suitabilityGrade,
    pshDay,
    annualGhiKwhM2,
    dniSharePct,
    bestSystemId,
    bestSystemName,
    secondarySystemName,
    bestReason,
    warnings
  };
}

