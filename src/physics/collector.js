import { clamp, computeTiltedIrradiance } from './solar.js';

export const RISER_COUNT = 8;

export const DEFAULT_COLLECTOR_PARAMS = {
  area: 2.0, // m^2
  tauAlpha: 0.82, // (tau * alpha)_n
  ulBase: 4.2, // W/(m^2*K) at ref wind 1.5 m/s
  frBase: 0.88, // heat removal factor
  massFlow: 0.035, // kg/s (~2.1 L/min)
  cp: 4186, // J/(kg*K) water
  tInlet: 25.0, // C
  tAmbient: 25.0, // C
  windSpeed: 1.5 // m/s
};

export const DEFAULT_FAULTS = {
  pumpFail: false,
  uConfig: false,
  dust: false,
  dustLevel: 0.55, // 0..1 when dust is enabled
  blockedTube: false,
  blockedIndex: 3 // 0..7 (tube #4)
};

/**
 * Computes wind-coupled overall heat loss coefficient U_L (W/m^2*K).
 * Reference wind = 1.5 m/s -> h_w_ref = 7.3 W/(m^2*K).
 */
export function computeDynamicLossCoeff(ulBase, windSpeed, tPlateGuess, tAmbient) {
  const v = clamp(windSpeed, 0, 25);
  const hw = 2.8 + 3.0 * v;
  const hwRef = 2.8 + 3.0 * 1.5;

  // Approximate split of ulBase: ~82% top loss (wind + radiation coupled), ~18% back/edge loss
  const uBack = ulBase * 0.18;
  const uTopBase = ulBase * 0.82;

  // Higher wind increases convective top heat transfer across cover; bounded physically
  const windFactor = (hw / (hw + 12.0)) / (hwRef / (hwRef + 12.0));
  const tempDiff = Math.max(0, tPlateGuess - tAmbient);
  const radFactor = 1 + 0.0022 * tempDiff;

  const uTop = uTopBase * clamp(windFactor, 0.72, 1.58) * clamp(radFactor, 1, 1.35);
  return {
    hw,
    uTop,
    uBack,
    uTotal: uTop + uBack
  };
}

/**
 * Returns per-riser mass flow weights (summing to 1.0 when pump is active).
 */
export function computeRiserFlowDistribution(faults) {
  const weights = new Array(RISER_COUNT).fill(1 / RISER_COUNT);
  if (faults.pumpFail) {
    return new Array(RISER_COUNT).fill(0);
  }

  if (faults.uConfig) {
    // U-configuration: risers closer to inlet/outlet port (index 0) carry much higher flow
    // than far risers (index 7), creating maldistribution & hot far-side corner
    for (let i = 0; i < RISER_COUNT; i++) {
      weights[i] = Math.exp(-0.24 * i);
    }
  }

  if (faults.blockedTube) {
    const idx = clamp(Math.round(faults.blockedIndex ?? 3), 0, RISER_COUNT - 1);
    weights[idx] = 0;
  }

  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return new Array(RISER_COUNT).fill(0);
  return weights.map((w) => w / sum);
}

/**
 * Evaluates steady-state Hottel-Whillier-Bliss collector performance, ASHRAE 93 efficiency,
 * stagnation temperature, and Energy Sankey budget.
 */
export function evaluateCollector({
  gtTotal,
  kTauAlpha = 1.0,
  params = DEFAULT_COLLECTOR_PARAMS,
  faults = DEFAULT_FAULTS
}) {
  const {
    area,
    tauAlpha,
    ulBase,
    frBase,
    massFlow,
    cp,
    tInlet,
    tAmbient,
    windSpeed
  } = params;

  const dustAttenuation = faults.dust ? 1 - clamp(faults.dustLevel ?? 0.55, 0.1, 0.85) * 0.65 : 1.0;
  const tauAlphaEff = tauAlpha * dustAttenuation;
  const kEff = gtTotal > 0 ? clamp(kTauAlpha, 0, 1) : 0;
  const absorbedFlux = gtTotal * tauAlphaEff * kEff; // W/m^2

  // Effective FR modifiers from hydraulic faults
  let frEff = frBase;
  let activeAreaFactor = 1.0;
  if (faults.uConfig) {
    frEff *= 0.81; // maldistribution lowers heat removal factor
  }
  if (faults.blockedTube) {
    activeAreaFactor = (RISER_COUNT - 1) / RISER_COUNT;
    frEff *= 0.86;
  }
  if (faults.pumpFail) {
    frEff = 0;
  }

  // Two-pass convergence for temperature-dependent U_L
  let tPlateMean = tInlet + Math.min(45, absorbedFlux / Math.max(ulBase, 1) * 0.25);
  let losses = computeDynamicLossCoeff(ulBase, windSpeed, tPlateMean, tAmbient);

  if (faults.pumpFail) {
    // Stagnation balance: absorbedFlux = U_L * (T_stag - T_a)
    for (let iter = 0; iter < 4; iter++) {
      losses = computeDynamicLossCoeff(ulBase, windSpeed, tPlateMean, tAmbient);
      tPlateMean = tAmbient + absorbedFlux / Math.max(losses.uTotal, 1.5);
    }
  } else {
    for (let iter = 0; iter < 2; iter++) {
      losses = computeDynamicLossCoeff(ulBase, windSpeed, tPlateMean, tAmbient);
      const qUnit = Math.max(0, frEff * (absorbedFlux - losses.uTotal * (tInlet - tAmbient)));
      const qTotalTmp = area * activeAreaFactor * qUnit;
      const tOutTmp = tInlet + qTotalTmp / Math.max(massFlow * cp, 1e-6);
      tPlateMean = (tInlet + tOutTmp) * 0.5 + (qUnit / Math.max(ulBase, 1)) * (1 - frEff) * 0.45;
    }
  }

  const mDot = faults.pumpFail ? 0 : Math.max(0.002, massFlow);
  const qUsefulRaw = faults.pumpFail
    ? 0
    : area * activeAreaFactor * Math.max(0, frEff * (absorbedFlux - losses.uTotal * (tInlet - tAmbient)));

  const qInc = area * Math.max(0, gtTotal);
  const qUseful = Math.min(qInc, qUsefulRaw);
  const tOutlet = faults.pumpFail
    ? Math.max(tInlet, tPlateMean - 2.0)
    : tInlet + qUseful / (mDot * cp);

  const efficiency = qInc > 10 ? clamp(qUseful / qInc, 0, 0.95) : 0;
  const stagnationTemp = tAmbient + absorbedFlux / Math.max(losses.uTotal, 1.5);
  const reducedTemp = gtTotal > 10 ? (tInlet - tAmbient) / gtTotal : 0;

  // Strictly conserved Sankey energy split
  const qAbsorbedTotal = area * absorbedFlux;
  const qOpticalLoss = Math.max(0, qInc - qAbsorbedTotal);
  const qThermalLost = Math.max(0, qAbsorbedTotal - qUseful);
  const topFrac = losses.uTop / Math.max(losses.uTotal, 1e-6);
  const qTopLoss = qThermalLost * topFrac;
  const qBackLoss = qThermalLost * (1 - topFrac);

  const flowWeights = computeRiserFlowDistribution(faults);

  return {
    gtTotal,
    kTauAlpha: kEff,
    tauAlphaEff,
    dustAttenuation,
    frEff,
    ul: losses.uTotal,
    uTop: losses.uTop,
    uBack: losses.uBack,
    hw: losses.hw,
    qInc,
    qUseful,
    qOpticalLoss,
    qTopLoss,
    qBackLoss,
    tOutlet,
    tPlateMean,
    stagnationTemp,
    efficiency,
    reducedTemp,
    mDot,
    flowWeights,
    isBoiling: (faults.pumpFail && tPlateMean >= 98) || tOutlet >= 100
  };
}

/**
 * Generates ASHRAE 93 linear characteristic curve points and evaluates Ideal Twin vs Actual Twin diagnostics.
 */
export function evaluateTwinAndDiagnostics({ gtTotal, kTauAlpha, params, faults }) {
  const cleanFaults = { ...DEFAULT_FAULTS, pumpFail: false, uConfig: false, dust: false, blockedTube: false };
  const ideal = evaluateCollector({ gtTotal, kTauAlpha, params, faults: cleanFaults });
  const actual = evaluateCollector({ gtTotal, kTauAlpha, params, faults });

  const deltaQu = Math.max(0, ideal.qUseful - actual.qUseful);
  const deltaEta = Math.max(0, ideal.efficiency - actual.efficiency);

  // Health score 0..100
  let health = 100;
  if (faults.pumpFail) {
    health -= 78;
  } else {
    if (faults.uConfig) health -= 22;
    if (faults.dust) health -= Math.round(clamp(faults.dustLevel ?? 0.55, 0.1, 0.85) * 42);
    if (faults.blockedTube) health -= 18;
  }
  health = clamp(Math.round(health), 5, 100);

  const alerts = [];
  if (faults.pumpFail) {
    alerts.push({
      severity: 'critical',
      title: 'توقف المضخة وخطر الغليان (Stagnation)',
      cause: 'انعدام التدفق الحجمي يؤدي لتراكم الطاقة الحرارية داخل اللوح والأنابيب نحو درجة حرارة الركود.',
      action: 'إعادة تشغيل مضخة الدوران أو تغطية المجمّع فوراً لتجنّب صدمة البخار.'
    });
  }
  if (faults.uConfig) {
    alerts.push({
      severity: 'warn',
      title: 'سوء توزيع التدفق (توصيل U بدل Z)',
      cause: 'خروج السائل من نفس جهة الدخول يرفع مقاومة المسار البعيد فتركُد الأنابيب البعيدة ويهبط معامل Fr.',
      action: 'تعديل مخرج التوصيل إلى الجهة المقابلة (توصيل Z المتوازن) لتوحيد سرعة الجريان.'
    });
  }
  if (faults.dust) {
    alerts.push({
      severity: 'warn',
      title: 'انخفاض النفاذية البصرية (تراكم الغبار)',
      cause: `طبقة الأتربة على الزجاج تخفض معامل (τα) بنحو ${Math.round((1 - actual.dustAttenuation) * 100)}%.`,
      action: 'غسل السطح الزجاجي صباحاً قبل ارتفاع حرارته لاستعادة النفاذية الكاملة.'
    });
  }
  if (faults.blockedTube) {
    alerts.push({
      severity: 'warn',
      title: `انسداد موضعي في الأنبوب النحاسي #${(faults.blockedIndex ?? 3) + 1}`,
      cause: 'ترسّب أملاح أو فقاعة هواء تمنع الجريان في أحد أنابيب الرفع وتخلق بقعة سخونة خطية.',
      action: 'تنفيس الهواء وغسل المجمّع عكسياً (Back-flush) لإزالة الانسداد.'
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      severity: 'ok',
      title: 'الحالة الصحية مثالية — تطابق تام مع الأداء المرجعي القياسي',
      cause: 'التدفق متوازن، الزجاج نظيف، والمضخة تعمل بكفاءة التصميم القياسية.',
      action: 'لا يلزم أي تدخل وقائي حالياً.'
    });
  }

  // ASHRAE 93 line points (x = (Ti-Ta)/GT from 0 to 0.10)
  const intercept = params.frBase * params.tauAlpha * Math.max(0.2, kTauAlpha);
  const slope = params.frBase * ideal.ul;
  const ashraeCurve = [];
  for (let i = 0; i <= 10; i++) {
    const x = i * 0.01;
    ashraeCurve.push({ x, eta: Math.max(0, intercept - slope * x) });
  }

  return {
    ideal,
    actual,
    health,
    deltaQu,
    deltaEta,
    alerts,
    ashraeCurve,
    ashraeIdealPoint: { x: ideal.reducedTemp, eta: ideal.efficiency },
    ashraeActualPoint: { x: actual.reducedTemp, eta: actual.efficiency }
  };
}

/**
 * Generates 24-hour performance profile & daily totals for current location, tilt, and faults.
 */
export function computeDailyPerformance({
  lat,
  lon,
  tzOffset,
  dayOfYear,
  tiltDeg,
  azimuthDeg,
  params,
  faults
}) {
  const hourly = [];
  let dailyEnergyWh = 0;
  let peakPowerW = 0;
  let peakTempC = params.tInlet;
  let etaWeightedSum = 0;
  let gtWeightedSum = 0;

  const stepsPerHour = 2; // 30-min resolution
  const totalSteps = 24 * stepsPerHour;
  for (let i = 0; i <= totalSteps; i++) {
    const hour = i / stepsPerHour;
    const irr = computeTiltedIrradiance({
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour: hour,
      tiltDeg,
      azimuthDeg
    });
    const perf = evaluateCollector({
      gtTotal: irr.gtTotal,
      kTauAlpha: irr.kTauAlpha,
      params,
      faults
    });

    if (i < totalSteps) {
      const dtHours = 1 / stepsPerHour;
      dailyEnergyWh += perf.qUseful * dtHours;
      if (irr.gtTotal > 20) {
        etaWeightedSum += perf.efficiency * irr.gtTotal;
        gtWeightedSum += irr.gtTotal;
      }
    }
    if (perf.qUseful > peakPowerW) peakPowerW = perf.qUseful;
    if (perf.tOutlet > peakTempC) peakTempC = perf.tOutlet;

    hourly.push({
      hour,
      gtTotal: irr.gtTotal,
      qUseful: perf.qUseful,
      tOutlet: perf.tOutlet,
      efficiency: perf.efficiency
    });
  }

  return {
    hourly,
    dailyEnergyKwh: dailyEnergyWh / 1000,
    peakPowerW,
    peakTempC,
    avgEfficiency: gtWeightedSum > 0 ? etaWeightedSum / gtWeightedSum : 0
  };
}
