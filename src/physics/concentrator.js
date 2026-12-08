import { clamp, degToRad, radToDeg, computeTiltedIrradiance } from './solar.js';

/**
 * Default engineering parameters for a Parabolic Trough Solar Concentrator (PTC)
 * using Synthetic Thermal Oil (Therminol VP-1 / Syltherm 800, cp ≈ 2150 J/kg·K, ρ ≈ 850 kg/m³).
 */
export const DEFAULT_PTC_PARAMS = {
  apertureWidth: 2.4,       // W_a (m)
  length: 3.2,              // L (m) -> A_a = 7.68 m^2
  focalLength: 0.72,        // f (m)
  receiverDia: 0.070,       // D_r (m) -> A_r = π*D_r*L ≈ 0.7037 m^2 -> C ≈ 10.91
  rhoMirror: 0.94,          // Clean silvered specular mirror reflectance
  tauEnvelope: 0.96,        // Evacuated borosilicate glass transmittance
  alphaAbsorber: 0.95,      // Selective cermet absorber absorptance
  tIn: 110.0,               // Thermal oil inlet temperature (°C)
  tAmb: 25.0,               // Ambient temperature (°C)
  flowLpm: 2.8,             // HTF flow rate (L/min)
  windMs: 2.5,              // Ambient wind speed (m/s)
  cpFluid: 2150,            // Thermal oil specific heat (J/kg·K)
  rhoFluid: 850,            // Thermal oil density (kg/m³)
  frClean: 0.91,            // Heat removal factor (nominal)
  ulVacuum: 4.2,            // Evacuated receiver heat loss coeff (W/m²·K)
  cloudFactor: 1.0          // 1.0 clear sky; clouds kill DNI!
};

export const DEFAULT_PTC_FAULTS = {
  trackingErrorDeg: 0,      // 0..4.5° defocus tracking error
  vacuumLoss: false,        // Annulus vacuum breach (air fills glass envelope)
  mirrorDust: false,        // Specular mirror soiling
  htfPumpFail: false        // HTF circulation stop (stagnation runaway)
};

/**
 * Computes single-axis North-South horizontal parabolic trough tracking angle (rho_t)
 * and longitudinal incidence angle (theta_i) from exact ENU solar unit vector.
 *
 * Axis runs North-South (along N). Trough tracks East-West (rotating around N axis).
 * Positive trackingDeg tilts aperture normal toward East (+E); negative toward West (-E).
 */
export function computeSingleAxisTracking(sun) {
  if (!sun || sun.U <= 0.01) {
    return {
      trackingDeg: 0,
      incidenceDeg: 90,
      cosIncidence: 0,
      iam: 0,
      endLoss: 0
    };
  }
  // Exact single-axis N-S horizontal tracker angle: tan(rho) = E / U
  const rhoRad = Math.atan2(sun.E, Math.max(1e-4, sun.U));
  const trackingDeg = clamp(radToDeg(rhoRad), -78, 78);

  // Longitudinal incidence angle theta_i for N-S horizontal tracker:
  // sin(theta_i) = |N| -> cos(theta_i) = sqrt(E^2 + U^2)
  const cosIncidence = clamp(Math.hypot(sun.E, sun.U), 0, 1);
  const incidenceRad = Math.acos(cosIncidence);
  const incidenceDeg = radToDeg(incidenceRad);

  // Dudley / Sandia SEGS LS-2 Incidence Angle Modifier K(theta)
  const th = incidenceRad;
  const iam =
    cosIncidence > 0.05
      ? clamp(cosIncidence - 0.000884 * incidenceDeg - 0.00005369 * incidenceDeg * incidenceDeg, 0, 1)
      : 0;

  // End-loss factor: 1 - (f / L) * tan(theta_i)
  const tanTh = cosIncidence > 0.08 ? Math.sin(th) / cosIncidence : 10;
  const endLoss = clamp(1 - (0.72 / 3.2) * tanTh, 0.25, 1);

  return {
    trackingDeg,
    incidenceDeg,
    cosIncidence,
    iam,
    endLoss
  };
}

/**
 * Optical Intercept Factor gamma(deltaTheta) as a function of tracking error (degrees).
 * When tracking error = 0° -> gamma ≈ 0.97 (reflected beam squarely hits absorber tube).
 * At ±1.5° -> partial spillage (~0.58). At >= 3.5° -> beam misses absorber tube (<0.07).
 */
export function computeInterceptFactor(trackingErrorDeg) {
  const err = Math.abs(trackingErrorDeg || 0);
  return clamp(0.97 * Math.exp(-Math.pow(err / 2.05, 2)), 0.02, 0.97);
}

/**
 * Steady-state Duffie & Beckman thermodynamic solver for Parabolic Trough Collector (PTC).
 * Uses ONLY Direct Normal Irradiance (DNI) — diffuse sky light cannot be focused!
 */
export function computePtcState({
  dni,
  sun,
  params = DEFAULT_PTC_PARAMS,
  faults = DEFAULT_PTC_FAULTS,
  useDirectOverride = false,
  overrideIrradiance = null
}) {
  const p = { ...DEFAULT_PTC_PARAMS, ...params };
  const f = { ...DEFAULT_PTC_FAULTS, ...faults };

  const areaAperture = p.apertureWidth * p.length;
  const areaReceiver = Math.PI * p.receiverDia * p.length;
  const concentrationRatio = areaAperture / areaReceiver;

  // Tracking geometry
  const track = computeSingleAxisTracking(sun);

  // Effective DNI (Live Lab flashlight directly drives beam irradiance)
  let dniEff = Math.max(0, dni || 0);
  if (useDirectOverride && overrideIrradiance !== null) {
    dniEff = Math.max(0, overrideIrradiance);
  }

  // Optical properties under faults
  const rhoEff = f.mirrorDust ? p.rhoMirror * 0.64 : p.rhoMirror;
  const gamma = computeInterceptFactor(f.trackingErrorDeg);
  const iamEff = useDirectOverride ? Math.max(0.88, track.iam) : track.iam;
  const endLossEff = useDirectOverride ? 0.96 : track.endLoss;
  const etaOptical = rhoEff * gamma * p.tauEnvelope * p.alphaAbsorber * iamEff * endLossEff;

  // Incident beam power on aperture (W)
  const qIncident = dniEff * areaAperture * (useDirectOverride ? 1.0 : Math.max(track.cosIncidence, 0));

  // Optical absorbed power at focal absorber tube (W)
  const qAbsorbed = dniEff * areaAperture * etaOptical;

  // Receiver thermal loss coefficient U_L (W/m²·K relative to receiver area A_r)
  // Vacuum intact: radiative dominated (~4.2 + tiny wind effect on outer glass)
  // Vacuum breached: air conduction/convection across annulus spikes U_L to ~26 + 2.4*v_w!
  const ulBase = f.vacuumLoss ? 26.0 + 2.4 * p.windMs : p.ulVacuum + 0.18 * p.windMs;

  // Mass flow rate (kg/s)
  const effFlowLpm = f.htfPumpFail ? 0 : Math.max(0.1, p.flowLpm);
  const mDot = (effFlowLpm * p.rhoFluid) / 60000;

  let frEff = 0;
  let qUseful = 0;
  let tOut = p.tIn;
  let tReceiverMean = p.tAmb;
  let tGlassEnvelope = p.tAmb + 2;
  let isStagnating = false;

  if (f.htfPumpFail || mDot <= 1e-6) {
    // Stagnation: receiver climbs until radiative + convective losses balance absorbed concentrated flux
    isStagnating = qAbsorbed > 120;
    const ulStag = ulBase * 1.45; // higher T^4 radiative loss at elevated temp
    tReceiverMean = clamp(
      p.tAmb + qAbsorbed / Math.max(1e-3, areaReceiver * ulStag),
      p.tAmb,
      430
    );
    tOut = tReceiverMean;
    qUseful = 0;
    frEff = 0;
  } else {
    // Analytical heat removal factor F_R
    const mCp = mDot * p.cpFluid;
    const fPrime = 0.94;
    const ntu = (areaReceiver * ulBase * fPrime) / Math.max(1e-6, mCp);
    frEff = clamp((1 - Math.exp(-ntu)) / Math.max(1e-6, ntu) * fPrime, 0.2, 0.97);

    const qLossAtInlet = areaReceiver * ulBase * (p.tIn - p.tAmb);
    qUseful = Math.max(0, frEff * (qAbsorbed - qLossAtInlet));
    tOut = p.tIn + qUseful / mCp;
    tReceiverMean = (p.tIn + tOut) * 0.5 + (qUseful > 0 ? 14 : 0);
  }

  // Outer evacuated glass envelope temperature:
  // With intact vacuum: stays relatively cool (45–85°C) because annulus is evacuated!
  // With vacuum loss: hot air transfers heat straight to outer glass (135–240°C -> glows red in FLIR!)
  const glassCoupling = f.vacuumLoss ? 0.62 : 0.16;
  tGlassEnvelope = clamp(
    p.tAmb + (tReceiverMean - p.tAmb) * glassCoupling + (qIncident > 50 ? 4 : 0),
    p.tAmb,
    290
  );

  // Mirror surface temperature (stays near ambient + small absorption of non-reflected light)
  const tMirror = p.tAmb + ((1 - rhoEff) * dniEff) / (18 + 3.0 * p.windMs);

  // Strictly conserved Sankey energy split
  const qMirrorLoss = qIncident * (1 - rhoEff);
  const qInterceptSpillage = Math.max(0, qIncident * rhoEff - qAbsorbed);
  const qThermalLoss = Math.max(0, qAbsorbed - qUseful);
  const eta = qIncident > 10 ? clamp(qUseful / qIncident, 0, 0.85) : 0;

  return {
    dniEff,
    areaAperture,
    areaReceiver,
    concentrationRatio,
    trackingDeg: track.trackingDeg,
    appliedTrackingDeg: clamp(track.trackingDeg + (f.trackingErrorDeg || 0), -82, 82),
    trackingErrorDeg: f.trackingErrorDeg || 0,
    incidenceDeg: track.incidenceDeg,
    iam: iamEff,
    gamma,
    rhoEff,
    etaOptical,
    ulReceiver: ulBase,
    fr: frEff,
    mDot,
    effFlowLpm,
    qIncident,
    qAbsorbed,
    qMirrorLoss,
    qInterceptSpillage,
    qThermalLoss,
    qUseful,
    eta,
    tIn: p.tIn,
    tOut,
    tReceiverMean,
    tGlassEnvelope,
    tMirror,
    deltaT: tOut - p.tIn,
    isStagnating,
    reducedTemp: dniEff > 25 ? (p.tIn - p.tAmb) / dniEff : 0
  };
}

/**
 * Evaluates PTC actual state vs fault-free reference baseline and emits engineering alerts.
 */
export function evaluatePtcWithReference(input) {
  const actual = computePtcState(input);
  const ideal = computePtcState({
    ...input,
    faults: DEFAULT_PTC_FAULTS
  });

  const qDropPct = ideal.qUseful > 30 ? clamp(((ideal.qUseful - actual.qUseful) / ideal.qUseful) * 100, 0, 100) : 0;
  const alerts = [];
  const f = input.faults || DEFAULT_PTC_FAULTS;

  if (f.htfPumpFail && actual.isStagnating) {
    alerts.push({
      severity: 'critical',
      title: 'توقّف الزيت الحراري — ارتفاع حرج في الأنبوب البؤري',
      detail: `توقّف جريان الزيت (0 L/min)؛ الأنبوب البؤري يتصاعد نحو ${actual.tReceiverMean.toFixed(0)}°C — خطر تحلّل الزيت الحراري.`
    });
  }
  if (Math.abs(f.trackingErrorDeg || 0) >= 0.4) {
    alerts.push({
      severity: Math.abs(f.trackingErrorDeg) >= 1.5 ? 'critical' : 'warning',
      title: `انحراف التتبّع الشمسي (${f.trackingErrorDeg > 0 ? '+' : ''}${f.trackingErrorDeg.toFixed(1)}°)`,
      detail: `الأشعة المنعكسة تفقد البؤرة — هبط عامل الالتقاط γ إلى ${(actual.gamma * 100).toFixed(0)}% بفقد قدرة ${qDropPct.toFixed(0)}%.`
    });
  }
  if (f.vacuumLoss) {
    alerts.push({
      severity: 'warning',
      title: 'فقدان التفريغ الهوائي في الغلاف الزجاجي (HCE)',
      detail: `تضاعف معامل الفقد U_L إلى ${actual.ulReceiver.toFixed(1)} W/m²·K وارتفعت حرارة الزجاج الخارجي إلى ${actual.tGlassEnvelope.toFixed(0)}°C.`
    });
  }
  if (f.mirrorDust) {
    alerts.push({
      severity: 'warning',
      title: 'تراكم الغبار على المرآة المكافئة',
      detail: `انخفضت الانعكاسية الطيفية ρ إلى ${(actual.rhoEff * 100).toFixed(0)}% وتراجع الإشعاع الواصل للبؤرة.`
    });
  }

  return { actual, ideal, qDropPct, alerts };
}

/**
 * Computes 24-hour PTC energy yield (kWh/day) using exact solar DNI sweep.
 */
export function computePtcDailyPerformance({ lat, lon, tzOffset, dayOfYear, params, faults }) {
  const hours = [];
  const qUsefulW = [];
  const qIdealW = [];
  const dniArr = [];
  const tOutArr = [];
  let totalKwh = 0;
  let idealKwh = 0;
  const dtHours = 0.5;

  for (let h = 0; h <= 24; h += dtHours) {
    const irr = computeTiltedIrradiance({
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour: h,
      tiltDeg: 0,
      azimuthDeg: 180,
      cloudFactor: params?.cloudFactor ?? 1.0
    });
    const { actual, ideal } = evaluatePtcWithReference({
      dni: irr.dni,
      sun: irr.sun,
      params,
      faults
    });
    hours.push(h);
    qUsefulW.push(actual.qUseful);
    qIdealW.push(ideal.qUseful);
    dniArr.push(irr.dni);
    tOutArr.push(actual.tOut);
    if (h < 24) {
      totalKwh += (actual.qUseful * dtHours) / 1000;
      idealKwh += (ideal.qUseful * dtHours) / 1000;
    }
  }

  return { hours, qUsefulW, qIdealW, dniArr, tOutArr, totalKwh, idealKwh };
}
