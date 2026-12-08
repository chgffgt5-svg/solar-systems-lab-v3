import { clamp, degToRad, formatHoursToClock } from './solar.js';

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

/**
 * Real-World System Sizing, Land/Roof Footprint, ROI Payback, and CO2 Reduction Calculator
 * driven by the user's live GPS single-unit daily yield for all 3 solar systems.
 */
export function computeSystemSizing({
  activeSystem = 'pv',
  lat = 30,
  tiltDeg = 30,
  dailyKwhPerUnit = 2.0,
  demandValue = 25,       // PV: kWh/day | PTC: kW_th industrial load | FPC: Liters/day hot water
  tariffUsd = 0.14,       // $/kWh electricity tariff
  fuelPriceUsd = 0.95,    // $/L diesel equivalent for industrial thermal
  autonomyDays = 1.0      // PV battery storage days (0 = Grid-Tied)
}) {
  const unitYield = Math.max(0.5, dailyKwhPerUnit);
  const annualUnitKwh = unitYield * 320; // Realistic 320 equivalent operating sun-days/year

  if (activeSystem === 'pv') {
    const dailyLoadKwh = clamp(demandValue, 2, 5000);
    const prSystem = 0.84; // Wiring, mismatch & inverter system PR
    const panelCount = Math.max(1, Math.ceil(dailyLoadKwh / (unitYield * prSystem)));
    const arrayKwp = panelCount * 0.4; // 400 Wp per 60-cell module
    const rowPitch = computeWinterRowPitch({ lat, tiltDeg, moduleLengthM: 1.81 });
    const panelAreaM2 = panelCount * 1.92;
    const roofAreaM2 = panelAreaM2 / (rowPitch.gcrPct / 100);
    const inverterKw = Math.max(1.0, Math.ceil(arrayKwp * 0.9 * 2) / 2);
    const batteryKwh = autonomyDays > 0 ? Math.round((dailyLoadKwh * autonomyDays) / 0.85) : 0;

    const annualKwh = panelCount * annualUnitKwh * prSystem;
    const annualMwh = annualKwh / 1000;
    const capexUsd = arrayKwp * 880 + batteryKwh * 260;
    const annualSavingsUsd = annualKwh * tariffUsd;
    const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
    const co2TonsYr = (annualKwh * 0.48) / 1000;

    return {
      activeSystem: 'pv',
      primaryCount: panelCount,
      primaryLabel: 'عدد الألواح (400 Wp)',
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
      rowPitch
    };
  }

  if (activeSystem === 'concentrator') {
    // demandValue = Industrial process thermal load in kW_th (6 solar operating hours/day)
    const loadKwTh = clamp(demandValue, 5, 2000);
    const dailyThermalKwh = loadKwTh * 6.0;
    const troughUnits = Math.max(1, Math.ceil(dailyThermalKwh / unitYield));
    const apertureAreaM2 = troughUnits * 7.68;
    const rowPitch = computeWinterRowPitch({ lat, tiltDeg: Math.min(45, Math.abs(lat)), moduleLengthM: 2.4 });
    const landAreaM2 = apertureAreaM2 * 2.6; // Standard PTC field ground-to-aperture ratio
    const annualKwhTh = troughUnits * annualUnitKwh;
    const annualMwh = annualKwhTh / 1000;

    // 1 L diesel at 82% industrial boiler efficiency ≈ 8.2 kWh_th
    const fuelLitersSavedYr = annualKwhTh / 8.2;
    const capexUsd = apertureAreaM2 * 310;
    const annualSavingsUsd = fuelLitersSavedYr * fuelPriceUsd;
    const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
    const co2TonsYr = (fuelLitersSavedYr * 2.68) / 1000;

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
      rowPitch
    };
  }

  // Flat Plate Collector (demandValue = daily hot water liters/day heated by ΔT = 35°C)
  const dailyLiters = clamp(demandValue, 50, 20000);
  const dailyThermalKwh = (dailyLiters * 4.186 * 35) / 3600;
  const collectorCount = Math.max(1, Math.ceil((dailyThermalKwh * 0.78) / unitYield));
  const tankLiters = Math.round(dailyLiters * 1.15);
  const solarFractionPct = clamp(((collectorCount * unitYield) / Math.max(0.1, dailyThermalKwh)) * 100, 15, 96);
  const rowPitch = computeWinterRowPitch({ lat, tiltDeg, moduleLengthM: 2.0 });
  const roofAreaM2 = (collectorCount * 2.0) / (rowPitch.gcrPct / 100);
  const annualKwhTh = collectorCount * annualUnitKwh;
  const annualMwh = annualKwhTh / 1000;
  const capexUsd = collectorCount * 620 + tankLiters * 1.4;
  const annualSavingsUsd = annualKwhTh * tariffUsd;
  const paybackYears = annualSavingsUsd > 1 ? capexUsd / annualSavingsUsd : 99;
  const co2TonsYr = (annualKwhTh * 0.45) / 1000;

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
    rowPitch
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
