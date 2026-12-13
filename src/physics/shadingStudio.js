import { clamp, degToRad, radToDeg, computeSolarPosition, computeTiltedIrradiance, formatHoursToClock } from './solar.js';

export const DEFAULT_SHADING_CONFIG = {
  subTab: 'rows',           // 'rows' | 'obstacles' | 'benefit'
  pitchM: 2.65,             // Center-to-center row pitch D (m)
  orientationMode: 'portrait', // 'portrait' | 'landscape' | 'halfcut'
  rowCount: 3,              // Visual rows in 3D studio
  roofAreaM2: 120,          // Total available rooftop/site area (m²)

  // Surrounding 3D Obstacle (OFF by default — zero visual clutter until toggled ON!)
  obstacleType: 'none',     // 'none' | 'parapet' | 'building' | 'tower'
  obstacleHeightM: 5.5,     // Height above roof plane (m)
  obstacleDistM: 6.0,       // Distance from array center (m)
  obstacleAzDeg: 145,       // Compass azimuth of obstacle (0=N, 90=E, 180=S, 270=W)
  obstacleWidthM: 6.5,      // Width of obstacle (m)

  // Positive Shade Engineering Application (3 Real-World Dual-Use Modes)
  benefitMode: 'cooling',   // 'cooling' | 'carport' | 'agrivoltaics'
  roofInsulated: false,     // False = uninsulated concrete roof (U=1.65), True = insulated (U=0.72)
  acCop: 3.0,               // Air-conditioner Coefficient of Performance
  tariffUsd: 0.14,          // $/kWh electricity tariff

  // Auto-Scan & Full-Day Report State
  scanningDay: false,
  scanPausedAlert: null,    // Legacy fallback field
  scanReport: null          // Full-day continuous cycle scan report
};

export function getModuleChordLength(orientationMode) {
  return orientationMode === 'landscape' ? 1.06 : 1.81;
}

/**
 * Computes exact geometric inter-row shadow fraction f_geom in [0..1] on Row 2
 * using the exact Solar Profile Angle alpha_p = atan(U / (E*sin(az_c) + N*cos(az_c))).
 */
export function computeInterRowShadowFrac({ sun, tiltDeg, azimuthDeg, pitchM, orientationMode = 'portrait' }) {
  if (!sun || sun.U <= 0.015) return 0;

  const azRad = degToRad(azimuthDeg);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const L = getModuleChordLength(orientationMode);

  // Horizontal projection of sun direction along collector forward facing azimuth
  const projForward = sun.E * Math.sin(azRad) + sun.N * Math.cos(azRad);
  if (projForward <= 0.03) return 0; // Sun is behind collector plane

  const tanAlphaP = sun.U / projForward;
  const rowH = L * Math.sin(betaRad);
  const foot = L * Math.cos(betaRad);
  const aisle = pitchM - foot;

  // Exact Law-of-Sines shadow height along tilted chord of Row 2
  const denom = rowH + foot * tanAlphaP;
  if (denom <= 1e-5) return 0;

  const numer = rowH - aisle * tanAlphaP;
  if (numer <= 0) return 0;
  return clamp(numer / denom, 0, 1);
}

/**
 * Maps linear geometric bottom-edge shadow fraction f_geom -> real Electrical Power Loss
 * contrasting Portrait (3 vertical substrings) vs Landscape (3 horizontal substrings) vs Half-Cut!
 */
export function computeElectricalShadingLoss(geomFrac, orientationMode = 'portrait', isObstacle = false) {
  const f = clamp(geomFrac, 0, 1);
  if (f <= 0.005) return 0;

  // Diffuse sky light (~14%) still reaches shaded cells
  if (isObstacle) {
    // Broad building/wall shadow impacts proportionally + slight mismatch amplification
    return clamp(f * 0.88 + (f > 0.05 ? 0.08 : 0), 0, 0.94);
  }

  if (orientationMode === 'portrait') {
    // Standard 3 vertical substrings: even a thin 6% bottom row shadow cuts ALL 3 substrings!
    if (f < 0.06) return clamp((f / 0.06) * 0.78, 0, 0.80);
    return clamp(0.78 + 0.14 * f, 0, 0.93);
  }

  if (orientationMode === 'halfcut') {
    // Twin Half-Cut cells: bottom half loses power while upper half keeps generating 50% until f > 0.5
    if (f <= 0.5) return clamp(0.12 + 0.34 * Math.min(1, f / 0.08), 0, 0.48);
    return clamp(0.48 + 0.42 * ((f - 0.5) / 0.5), 0, 0.91);
  }

  // Landscape (3 horizontal substrings with bypass diodes D1, D2, D3):
  // Bottom 1/3 shadow isolates ONLY Substring 1 -> loses ~30%, keeps ~70% full power!
  if (f <= 0.333) {
    return clamp(0.08 + 0.23 * Math.min(1, f / 0.07), 0, 0.32);
  }
  if (f <= 0.667) {
    return clamp(0.34 + 0.29 * Math.min(1, (f - 0.333) / 0.07), 0.34, 0.64);
  }
  return clamp(0.66 + 0.25 * Math.min(1, (f - 0.667) / 0.08), 0.66, 0.92);
}

/**
 * Obstacle dimensions helper shared identically between Physics & 3D Scene!
 */
export function getObstacleDims(cfg) {
  const type = cfg.obstacleType || 'none';
  if (type === 'none') return null;

  const h = clamp(cfg.obstacleHeightM || 5, 0.8, 22);
  const dist = clamp(cfg.obstacleDistM || 6, 2.2, 20);
  const azDeg = ((cfg.obstacleAzDeg ?? 145) % 360 + 360) % 360;

  let width = cfg.obstacleWidthM || 6.5;
  let depth = 2.4;
  if (type === 'parapet') {
    width = 9.0;
    depth = 0.45;
  } else if (type === 'tower') {
    width = 1.6;
    depth = 1.6;
  }

  return { type, height: h, dist, azDeg, width, depth };
}

/**
 * Analytical 3D obstacle shadow fraction at given solar unit vector (E, N, U).
 * Projects the obstacle angular azimuth span and elevation angle relative to array height (~0.9m).
 */
export function computeObstacleShadowFrac({ sun, cfg }) {
  if (!sun || sun.U <= 0.015) return 0;
  const obs = getObstacleDims(cfg);
  if (!obs) return 0;

  // Obstacle effective height above array mid-plane (~0.85m)
  const effH = obs.height - 0.85;
  if (effH <= 0.05) return 0;

  // Angular difference between sun compass azimuth and obstacle compass azimuth
  let dAz = Math.abs(sun.azimuthDeg - obs.azDeg) % 360;
  if (dAz > 180) dAz = 360 - dAz;

  const halfSpanDeg = radToDeg(Math.atan2(obs.width * 0.5, obs.dist));
  if (dAz > halfSpanDeg + 6) return 0;

  // Obstacle elevation angle from array center
  const obsElevDeg = radToDeg(Math.atan2(effH, obs.dist));
  if (sun.altitudeDeg >= obsElevDeg + 2.5) return 0;

  // Smooth partial edge blending across array footprint
  const elevCov = clamp((obsElevDeg + 2.5 - sun.altitudeDeg) / 5.0, 0, 1);
  const azCov = clamp((halfSpanDeg + 6 - dAz) / 10.0, 0, 1);
  return clamp(elevCov * azCov, 0, 1);
}

/**
 * Computes exact obstacle horizon skyline elevation angle across 0°..360° azimuth (for Horizon Chart).
 */
export function computeObstacleHorizonProfile(cfg) {
  const obs = getObstacleDims(cfg);
  const profile = new Float32Array(73); // Every 5 degrees: 0, 5, ..., 360
  if (!obs) return profile;

  const effH = Math.max(0, obs.height - 0.85);
  const obsElevDeg = radToDeg(Math.atan2(effH, obs.dist));
  const halfSpanDeg = radToDeg(Math.atan2(obs.width * 0.5, obs.dist));

  for (let i = 0; i <= 72; i++) {
    const az = i * 5;
    let dAz = Math.abs(az - obs.azDeg) % 360;
    if (dAz > 180) dAz = 360 - dAz;
    if (dAz <= halfSpanDeg) {
      profile[i] = obsElevDeg;
    } else if (dAz <= halfSpanDeg + 4) {
      profile[i] = obsElevDeg * (1 - (dAz - halfSpanDeg) / 4);
    }
  }
  return profile;
}

/**
 * Evaluates instantaneous Shading Studio telemetry for current hour & dayOfYear.
 */
export function evaluateInstantShading({ lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg, cfg }) {
  const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });
  const rowGeom = computeInterRowShadowFrac({
    sun,
    tiltDeg,
    azimuthDeg,
    pitchM: cfg.pitchM,
    orientationMode: cfg.orientationMode
  });
  const obsGeom = computeObstacleShadowFrac({ sun, cfg });

  const rowElec = computeElectricalShadingLoss(rowGeom, cfg.orientationMode, false);
  const obsElec = computeElectricalShadingLoss(obsGeom, cfg.orientationMode, true);

  // Combined shading (2 of 3 rows can experience inter-row shadow; front row is row-shadow free!)
  const arrayRowFactor = (Math.max(1, (cfg.rowCount || 3) - 1)) / Math.max(1, cfg.rowCount || 3);
  const totalGeom = clamp(Math.max(rowGeom, obsGeom), 0, 1);
  const arrayElecLoss = clamp(1 - (1 - rowElec * arrayRowFactor) * (1 - obsElec), 0, 0.95);

  const L = getModuleChordLength(cfg.orientationMode);
  const gcrPct = clamp((L / Math.max(0.5, cfg.pitchM)) * 100, 10, 98);

  return {
    sun,
    rowGeom,
    obsGeom,
    rowElec,
    obsElec,
    totalGeom,
    arrayElecLoss,
    gcrPct,
    isShaded: totalGeom >= 0.04,
    cause:
      obsGeom > rowGeom && obsGeom >= 0.04
        ? 'ظل العائق / المبنى المجاور'
        : rowGeom >= 0.04
        ? 'ظل الصف الأمامي على الصف الخلفي'
        : 'لا يوجد تظليل'
  };
}

/**
 * Computes exact shadow-free Winter Solstice Pitch D across 09:00–15:00 solar window
 * (Dec 21 in NH / Jun 21 in SH).
 */
export function computeWinterWindowSafePitch({ lat, lon, tzOffset, tiltDeg, azimuthDeg, orientationMode = 'portrait' }) {
  const winterDoy = lat >= 0 ? 355 : 172;
  const L = getModuleChordLength(orientationMode);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const rowH = L * Math.sin(betaRad);
  const foot = L * Math.cos(betaRad);
  const azRad = degToRad(azimuthDeg);

  let maxPitch = foot + 0.2;
  for (let sh = 9.0; sh <= 15.0; sh += 0.5) {
    // Evaluate around solar hour sh by adjusting civilHour using lon/tz approx
    const sun = computeSolarPosition({ lat, lon: tzOffset * 15, tzOffset, dayOfYear: winterDoy, civilHour: sh });
    if (sun.U <= 0.05) continue;
    const projF = sun.E * Math.sin(azRad) + sun.N * Math.cos(azRad);
    if (projF <= 0.05) continue;
    const tanAp = sun.U / projF;
    const reqD = foot + rowH / Math.max(0.12, tanAp);
    if (reqD > maxPitch) maxPitch = reqD;
  }
  return clamp(maxPitch, foot + 0.25, 6.2);
}

/**
 * Normalizes single legacy obstacle fields OR multi-obstacle array (up to 4) into a clean array.
 */
export function getActiveObstacles(cfg) {
  if (!cfg) return [];
  if (Array.isArray(cfg.obstacles) && cfg.obstacles.length > 0) {
    return cfg.obstacles
      .filter((o) => o && o.type && o.type !== 'none' && Number(o.heightM) > 0)
      .slice(0, 4)
      .map((o, idx) => ({
        id: o.id || `obs-${idx + 1}`,
        label: o.label || (o.type === 'wall' ? 'جدار / سور' : o.type === 'tank' ? 'خزان مياه' : 'مبنى مجاور'),
        type: o.type,
        heightM: clamp(Number(o.heightM) || 4, 1.0, 60),
        distM: clamp(Number(o.distM) || 6, 1.5, 60),
        widthM: clamp(Number(o.widthM) || 6, 1.5, 40),
        azDeg: ((Number(o.azDeg) ?? 180) % 360 + 360) % 360,
        source: o.source || 'يدوي'
      }));
  }
  const single = getObstacleDims(cfg);
  if (!single) return [];
  return [{
    id: 'obs-1',
    label: single.type === 'wall' ? 'جدار / سور' : single.type === 'tank' ? 'خزان مياه' : 'مبنى مجاور',
    type: single.type,
    heightM: single.height,
    distM: single.dist,
    widthM: single.width,
    azDeg: single.azDeg,
    source: cfg.obstacleSource || 'يدوي'
  }];
}

/**
 * Evaluates instant shading across 1..4 simultaneous obstacles seamlessly.
 */
export function evaluateMultiShading({ lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg, cfg }) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length <= 1) {
    const single = obsList[0];
    const singleCfg = single
      ? {
          ...cfg,
          obstacleType: single.type,
          obstacleHeightM: single.heightM,
          obstacleDistM: single.distM,
          obstacleWidthM: single.widthM,
          obstacleAzDeg: single.azDeg
        }
      : { ...cfg, obstacleType: 'none' };
    return evaluateInstantShading({ lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg, cfg: singleCfg });
  }

  let base = null;
  let unblockedObsGeom = 1;
  let unblockedObsElec = 1;
  let worstObsCause = '';
  let maxObsElec = 0;

  for (const o of obsList) {
    const ev = evaluateInstantShading({
      lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg,
      cfg: {
        ...cfg,
        obstacleType: o.type,
        obstacleHeightM: o.heightM,
        obstacleDistM: o.distM,
        obstacleWidthM: o.widthM,
        obstacleAzDeg: o.azDeg
      }
    });
    if (!base) base = ev;
    unblockedObsGeom *= (1 - clamp(ev.obsGeom || 0, 0, 1));
    unblockedObsElec *= (1 - clamp(ev.obsElec || 0, 0, 0.95));
    if (ev.obsElec > maxObsElec) {
      maxObsElec = ev.obsElec;
      worstObsCause = o.label;
    }
  }

  const obsGeom = clamp(1 - unblockedObsGeom, 0, 1);
  const obsElec = clamp(1 - unblockedObsElec, 0, 0.95);
  const rowGeom = base?.rowGeom || 0;
  const rowElec = base?.rowElec || 0;
  const rowCount = Math.max(1, cfg?.rowCount || 3);
  const arrayRowFactor = rowCount > 1 ? (rowCount - 1) / rowCount : 0;
  const totalGeom = clamp(Math.max(rowGeom, obsGeom), 0, 1);
  const arrayElecLoss = clamp(1 - (1 - rowElec * arrayRowFactor) * (1 - obsElec), 0, 0.95);

  let cause = 'مُشمس بدون تظليل';
  if (obsGeom >= 0.05 && rowGeom >= 0.05) cause = `ظل الصفوف + ${worstObsCause || 'عائق مجاور'}`;
  else if (obsGeom >= 0.05) cause = worstObsCause || 'ظل مبنى/عائق مجاور';
  else if (rowGeom >= 0.05) cause = 'تظليل الصف الأمامي على الخلفي';

  return {
    ...base,
    obsGeom,
    obsElec,
    totalGeom,
    arrayElecLoss,
    cause
  };
}

/**
 * Multi-obstacle sky horizon profile (altitude mask across azimuth 0..360°).
 */
export function computeMultiObstacleHorizonProfile(cfg) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) return computeObstacleHorizonProfile({ ...cfg, obstacleType: 'none' });
  const profiles = obsList.map((o) => computeObstacleHorizonProfile({
    ...cfg,
    obstacleType: o.type,
    obstacleHeightM: o.heightM,
    obstacleDistM: o.distM,
    obstacleWidthM: o.widthM,
    obstacleAzDeg: o.azDeg
  }));
  const len = profiles[0]?.length || 73;
  const merged = new Array(len).fill(0);
  for (let i = 0; i < len; i++) {
    let maxAlt = 0;
    for (const p of profiles) {
      const val = Number(p?.[i] || 0);
      if (val > maxAlt) maxAlt = val;
    }
    merged[i] = maxAlt;
  }
  return merged;
}

/**
 * Computes the complete 12×24 Annual Solar Access Heatmap (288 month×hour cells) in < 2ms!
 * Returns: matrix[12][24], solarAccessFactorPct, annualShadingLossPct, shadedHoursYr.
 */
export function computeAnnualHeatmap12x24({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg }) {
  const midMonthDoys = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  const matrix = [];
  let sumWeightUnshaded = 0;
  let sumWeightTotal = 0;
  let sumElecEffective = 0;
  let shadedSlots = 0;

  for (let m = 0; m < 12; m++) {
    const doy = midMonthDoys[m];
    const row = [];
    for (let h = 0; h < 24; h++) {
      const ev = evaluateMultiShading({
        lat, lon, tzOffset, dayOfYear: doy, civilHour: h + 0.5, tiltDeg, azimuthDeg, cfg
      });
      const daylight = ev.sun.U > 0.03;
      const weight = daylight ? Math.max(0.05, ev.sun.U) : 0;
      const access = daylight ? clamp(1 - ev.arrayElecLoss, 0, 1) : 0;

      if (daylight) {
        sumWeightTotal += weight;
        sumWeightUnshaded += weight * (1 - ev.totalGeom);
        sumElecEffective += weight * access;
        if (ev.totalGeom >= 0.05) shadedSlots++;
      }

      row.push({
        daylight,
        rowGeom: ev.rowGeom,
        obsGeom: ev.obsGeom,
        totalGeom: ev.totalGeom,
        elecLoss: ev.arrayElecLoss,
        access
      });
    }
    matrix.push(row);
  }

  const safPct = sumWeightTotal > 0 ? clamp((sumElecEffective / sumWeightTotal) * 100, 0, 100) : 100;
  const annualShadingLossPct = clamp(100 - safPct, 0, 100);
  const geomSafPct = sumWeightTotal > 0 ? clamp((sumWeightUnshaded / sumWeightTotal) * 100, 0, 100) : 100;

  return {
    matrix,
    safPct,
    geomSafPct,
    annualShadingLossPct,
    shadedHoursYr: Math.round(shadedSlots * 30.4)
  };
}

/**
 * Sweeps Pitch D from minFoot to 5.4m to build the GCR% vs Shading Loss vs Total Roof Yield curve
 * and find the mathematical optimal pitch maximizing kWh/yr per m² of available roof!
 */
export function computePitchOptimizationCurve({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg }) {
  const L = getModuleChordLength(cfg.orientationMode);
  const foot = L * Math.cos(degToRad(clamp(tiltDeg, 0, 75)));
  const minD = Math.max(1.2, foot + 0.15);
  const maxD = Math.max(minD + 2.8, 5.2);
  const steps = 14;
  const points = [];

  let best = null;
  for (let i = 0; i <= steps; i++) {
    const d = minD + ((maxD - minD) * i) / steps;
    const hm = computeAnnualHeatmap12x24({
      lat, lon, tzOffset, tiltDeg, azimuthDeg,
      cfg: { ...cfg, pitchM: d }
    });
    const gcr = clamp(L / d, 0.15, 0.96);
    // Relative Roof Area Productivity Index: GCR * SolarAccessFactor (how much energy total roof produces!)
    const roofYieldIndex = gcr * (hm.safPct / 100) * 100;
    const pt = {
      pitchM: d,
      gcrPct: gcr * 100,
      lossPct: hm.annualShadingLossPct,
      safPct: hm.safPct,
      roofYieldIndex
    };
    points.push(pt);
    if (!best || pt.roofYieldIndex > best.roofYieldIndex) {
      best = pt;
    }
  }

  return { points, bestPitch: best };
}

/**
 * 4-Season Instant Shadow Audit (Mar 21, Jun 21, Sep 21, Dec 21 across 09:00–15:00).
 */
export function computeFourSeasonAudit({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg }) {
  const seasons = [
    { name: 'الاعتدال الربيعي (21 مارس)', doy: 80 },
    { name: 'الانقلاب الصيفي (21 يونيو)', doy: 172 },
    { name: 'الاعتدال الخريفي (21 سبتمبر)', doy: 264 },
    { name: 'الانقلاب الشتوي (21 ديسمبر)', doy: 355 }
  ];

  return seasons.map((s) => {
    let worst = null;
    for (let h = 9.0; h <= 15.0; h += 0.5) {
      const ev = evaluateMultiShading({
        lat, lon, tzOffset, dayOfYear: s.doy, civilHour: h, tiltDeg, azimuthDeg, cfg
      });
      if (ev.totalGeom >= 0.05 && (!worst || ev.arrayElecLoss > worst.arrayElecLoss)) {
        worst = { hour: h, ...ev };
      }
    }
    return {
      name: s.name,
      doy: s.doy,
      clear: !worst,
      worstHourStr: worst ? formatHoursToClock(worst.hour) : null,
      worstGeomPct: worst ? Math.round(worst.totalGeom * 100) : 0,
      worstElecPct: worst ? Math.round(worst.arrayElecLoss * 100) : 0,
      cause: worst ? worst.cause : 'خالٍ تماماً من الظلال (9ص–3م)'
    };
  });
}

/**
 * Positive Dual-Use Shade Engineering Calculator (3 Real-World Applications):
 * 1. Cool Roof Passive Cooling (Sol-Air Temp + U_roof + COP -> AC kWh/yr saved)
 * 2. Solar Carport Thermal Comfort & EV Charging Range (km/day)
 * 3. Agrivoltaics (Agri-PV) Evapotranspiration Water Savings (m³/yr) & PAR Light %
 */
export function computePositiveShadeBenefit({ lat, cfg, safPct = 95 }) {
  const roofArea = clamp(cfg.roofAreaM2 || 120, 20, 5000);
  const L = getModuleChordLength(cfg.orientationMode);
  const gcr = clamp(L / Math.max(0.5, cfg.pitchM), 0.18, 0.92);
  const shadedAreaM2 = roofArea * gcr;

  // Annual peak solar hours scaled smoothly by latitude (realistic global correlation)
  const pshDay = clamp(6.1 - Math.abs(lat) * 0.042, 3.2, 6.2);
  const solarGenKwhYr = shadedAreaM2 * 0.195 * pshDay * 330 * (safPct / 100);
  const tariff = cfg.tariffUsd || 0.14;

  if (cfg.benefitMode === 'carport') {
    const shadedCars = Math.max(1, Math.floor(shadedAreaM2 / 14.5)); // ~14.5 m² per covered bay
    const cabinDropC = clamp(24 + (1 - Math.abs(lat) / 90) * 6, 18, 30);
    // ~0.18 kWh/km for typical EV -> daily driving km powered by carport
    const evKmDay = Math.round((solarGenKwhYr / 365) / 0.18);
    // Vehicle AC fuel/battery saved during initial cool-down (~0.45 kWh eq/car/day * 240 hot days)
    const acComfortKwhYr = shadedCars * 0.45 * 240;
    const totalBenefitUsdYr = (solarGenKwhYr + acComfortKwhYr) * tariff;
    const co2TonsYr = ((solarGenKwhYr + acComfortKwhYr) * 0.48) / 1000;

    return {
      mode: 'carport',
      title: 'موقف سيارات شمسي ذكي (Solar Carport + EV)',
      shadedAreaM2,
      solarGenKwhYr,
      bonusKwhYr: acComfortKwhYr,
      primaryMetricLabel: 'السيارات المظلّلة / خفض حرارة المقصورة',
      primaryMetricVal: `${shadedCars} سيارة | -${cabinDropC.toFixed(0)}°C`,
      secondaryMetricLabel: 'مدى شحن السيارات الكهربائية (EV)',
      secondaryMetricVal: `${evKmDay.toLocaleString('en-US')} km/يوم`,
      totalBenefitUsdYr,
      co2TonsYr
    };
  }

  if (cfg.benefitMode === 'agrivoltaics') {
    // Under-canopy PAR (Photosynthetically Active Radiation) availability increases with wider pitch (lower GCR)
    const parPct = clamp(100 - gcr * 68, 28, 86);
    // Evapotranspiration reduction: optimal partial shade (GCR 30-55%) saves ~18-32% irrigation water
    const waterSavePct = clamp(gcr * 48, 12, 34);
    // Baseline arid/Mediterranean crop irrigation ~650 mm/yr = 0.65 m³/m²/yr
    const waterSavedM3Yr = roofArea * 0.65 * (waterSavePct / 100);
    const cropTempDropC = clamp(3.5 + gcr * 5.2, 3, 8.5);
    const totalBenefitUsdYr = solarGenKwhYr * tariff + waterSavedM3Yr * 0.85;
    const co2TonsYr = (solarGenKwhYr * 0.48) / 1000;

    return {
      mode: 'agrivoltaics',
      title: 'الزراعة الشمسية المزدوجة (Agrivoltaics — Agri-PV)',
      shadedAreaM2,
      solarGenKwhYr,
      bonusKwhYr: 0,
      primaryMetricLabel: 'توفير مياه الري السنوي (خفض التبخّر)',
      primaryMetricVal: `${Math.round(waterSavedM3Yr)} m³/yr (-${waterSavePct.toFixed(0)}%)`,
      secondaryMetricLabel: 'إضاءة النبات (PAR) / خفض إجهاد الحرارة',
      secondaryMetricVal: `${parPct.toFixed(0)}% PAR | -${cropTempDropC.toFixed(1)}°C`,
      totalBenefitUsdYr,
      co2TonsYr
    };
  }

  // Default Mode 1: Cool Roof Passive Building Cooling (Sol-Air Temp + U_roof + AC COP)
  // Unshaded roof absorbs alpha=0.72 * G -> ΔT_roof under ventilated PV canopy ≈ 14–21°C during peak sun
  const deltaTRoofC = clamp(12.5 + pshDay * 1.45, 12, 22);
  const uRoof = cfg.roofInsulated ? 0.72 : 1.65; // W/m²·K (insulated vs uninsulated concrete slab)
  const cop = clamp(cfg.acCop || 3.0, 2.0, 4.8);
  // Cooling season hours (~1650 peak cooling sun-hours/yr scaled by climate)
  const coolingHoursYr = clamp(1900 - Math.abs(lat) * 20, 750, 1850);
  const heatBlockedKwhThYr = (uRoof * deltaTRoofC * shadedAreaM2 * coolingHoursYr) / 1000;
  const acKwhSavedYr = heatBlockedKwhThYr / cop;
  const totalBenefitUsdYr = (solarGenKwhYr + acKwhSavedYr) * tariff;
  const co2TonsYr = ((solarGenKwhYr + acKwhSavedYr) * 0.48) / 1000;

  return {
    mode: 'cooling',
    title: 'تبريد المباني بتظليل السطح (Cool Roof Passive Cooling)',
    shadedAreaM2,
    solarGenKwhYr,
    bonusKwhYr: acKwhSavedYr,
    primaryMetricLabel: 'كهرباء التكييف الموفَّرة سنوياً',
    primaryMetricVal: `${Math.round(acKwhSavedYr).toLocaleString('en-US')} kWh/yr`,
    secondaryMetricLabel: 'انخفاض حرارة السطح الخرساني',
    secondaryMetricVal: `-${deltaTRoofC.toFixed(1)}°C (U=${uRoof})`,
    totalBenefitUsdYr,
    co2TonsYr
  };
}

/**
 * Computes exact safe setback distance (m) from a 3D obstacle to eliminate its shadow
 * during peak 09:00–15:00 solar window on the target day (default: Winter Solstice).
 */
export function computeObstacleSetbackM({ lat, lon, tzOffset, dayOfYear = null, cfg }) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) return 0;

  const targetDoy = dayOfYear ?? (lat >= 0 ? 355 : 172);
  let maxReqSetback = 0;

  for (const obs of obsList) {
    const effH = obs.heightM - 0.85;
    if (effH <= 0.05) {
      if (obs.distM > maxReqSetback) maxReqSetback = obs.distM;
      continue;
    }

    const halfSpanDeg = radToDeg(Math.atan2(obs.widthM * 0.5, obs.distM));
    let minAltDeg = Infinity;

    for (let h = 9.0; h <= 15.0; h += 0.25) {
      const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear: targetDoy, civilHour: h });
      if (sun.U <= 0.03) continue;
      let dAz = Math.abs(sun.azimuthDeg - obs.azDeg) % 360;
      if (dAz > 180) dAz = 360 - dAz;
      if (dAz <= halfSpanDeg + 6 && sun.altitudeDeg < minAltDeg) {
        minAltDeg = sun.altitudeDeg;
      }
    }

    const reqDist = !Number.isFinite(minAltDeg)
      ? obs.distM
      : clamp(effH / Math.tan(degToRad(Math.max(8, minAltDeg - 2.5))), obs.distM, 25.0);
    if (reqDist > maxReqSetback) maxReqSetback = reqDist;
  }

  return Number(maxReqSetback.toFixed(1));
}

/**
 * Quantifies the isolated annual shading loss caused solely by all active 3D obstacles
 * (by comparing 12x24 SAF% with obstacles vs open site) plus safe Setback distance.
 */
export function computeObstacleIsolatedLoss({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg }) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) {
    return {
      active: false,
      count: 0,
      lossPct: 0,
      lostHoursYr: 0,
      lostKwhYr: 0,
      lostUsdYr: 0,
      setbackM: 0
    };
  }

  const hmWith = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg
  });
  const openCfg = { ...cfg, obstacleType: 'none', obstacles: [] };
  const hmWithout = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg: openCfg
  });

  const lossPct = Math.max(0, hmWithout.safPct - hmWith.safPct);
  const lostHoursYr = Math.max(0, hmWith.shadedHoursYr - hmWithout.shadedHoursYr);
  const baseBen = computePositiveShadeBenefit({ lat, cfg: openCfg, safPct: hmWithout.safPct });
  const lostKwhYr = baseBen.solarGenKwhYr * (lossPct / Math.max(1, hmWithout.safPct));
  const lostUsdYr = lostKwhYr * (cfg.tariffUsd || 0.14);
  const setbackM = computeObstacleSetbackM({ lat, lon, tzOffset, cfg });

  return {
    active: true,
    count: obsList.length,
    lossPct,
    lostHoursYr,
    lostKwhYr,
    lostUsdYr,
    setbackM
  };
}

/**
 * Full-day continuous cycle shadow scan (06:30 -> 17:30 in 15-min steps).
 * Returns ALL contiguous shaded intervals, causes, worst moment, physics-solved
 * comprehensive pitch + obstacle setback fixes, and same-array before/after yield delta!
 */
export function computeFullDayShadowScan({ lat, lon, tzOffset, dayOfYear, tiltDeg, azimuthDeg, cfg }) {
  const L = getModuleChordLength(cfg.orientationMode);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const rowH = L * Math.sin(betaRad);
  const foot = L * Math.cos(betaRad);
  const azRad = degToRad(azimuthDeg);

  const intervals = [];
  let current = null;
  let hasAnyRowShade = false;
  let hasAnyObsShade = false;
  let hasPeakRowShade = false;
  let hasPeakObsShade = false;
  let shadedSlots = 0;
  let peakShadedSlots = 0;
  let worstHour = null;
  let worstElecPct = 0;
  let reqPitchForDay = cfg.pitchM;

  for (let idx = 0; idx <= 44; idx++) {
    const h = 6.5 + idx * 0.25;
    const ev = evaluateMultiShading({
      lat, lon, tzOffset, dayOfYear, civilHour: h, tiltDeg, azimuthDeg, cfg
    });

    const isShaded = ev.totalGeom >= 0.05;
    if (isShaded) {
      shadedSlots++;
      const rowHit = ev.rowGeom >= 0.05;
      const obsHit = ev.obsGeom >= 0.05;
      const inPeak = h >= 8.5 && h <= 15.5;
      if (rowHit) hasAnyRowShade = true;
      if (obsHit) hasAnyObsShade = true;
      if (inPeak) {
        peakShadedSlots++;
        if (rowHit) hasPeakRowShade = true;
        if (obsHit) hasPeakObsShade = true;
      }

      const elecPct = Math.round(ev.arrayElecLoss * 100);
      if (worstHour === null || elecPct >= worstElecPct) {
        worstHour = h;
        worstElecPct = elecPct;
      }

      if (rowHit && inPeak && ev.sun.U > 0.05) {
        const projF = ev.sun.E * Math.sin(azRad) + ev.sun.N * Math.cos(azRad);
        if (projF > 0.05) {
          const tanAp = ev.sun.U / projF;
          const reqD = foot + rowH / Math.max(0.12, tanAp) + 0.08;
          if (reqD > reqPitchForDay) reqPitchForDay = reqD;
        }
      }

      if (!current) {
        current = {
          startHour: h,
          endHour: h + 0.25,
          peakHour: h,
          peakGeom: ev.totalGeom,
          peakElec: ev.arrayElecLoss,
          hasRowShade: rowHit,
          hasObsShade: obsHit,
          cause: ev.cause
        };
      } else {
        current.endHour = h + 0.25;
        current.hasRowShade = current.hasRowShade || rowHit;
        current.hasObsShade = current.hasObsShade || obsHit;
        if (ev.arrayElecLoss > current.peakElec || ev.totalGeom > current.peakGeom) {
          current.peakHour = h;
          current.peakGeom = ev.totalGeom;
          current.peakElec = ev.arrayElecLoss;
          current.cause = ev.cause;
        }
      }
    } else if (current) {
      intervals.push({
        startHour: current.startHour,
        endHour: current.endHour,
        startStr: formatHoursToClock(current.startHour),
        endStr: formatHoursToClock(current.endHour),
        durationHrs: Number((current.endHour - current.startHour).toFixed(2)),
        peakHour: current.peakHour,
        peakGeomPct: Math.round(current.peakGeom * 100),
        peakElecPct: Math.round(current.peakElec * 100),
        hasRowShade: current.hasRowShade,
        hasObsShade: current.hasObsShade,
        isEdgeSun: current.endHour <= 8.5 || current.startHour > 15.5,
        cause: current.hasRowShade && current.hasObsShade ? 'ظل الصف الأمامي + العائق' : current.cause
      });
      current = null;
    }
  }

  if (current) {
    intervals.push({
      startHour: current.startHour,
      endHour: current.endHour,
      startStr: formatHoursToClock(current.startHour),
      endStr: formatHoursToClock(current.endHour),
      durationHrs: Number((current.endHour - current.startHour).toFixed(2)),
      peakHour: current.peakHour,
      peakGeomPct: Math.round(current.peakGeom * 100),
      peakElecPct: Math.round(current.peakElec * 100),
      hasRowShade: current.hasRowShade,
      hasObsShade: current.hasObsShade,
      isEdgeSun: current.endHour <= 8.5 || current.startHour > 15.5,
      cause: current.hasRowShade && current.hasObsShade ? 'ظل الصف الأمامي + العائق' : current.cause
    });
  }

  const peakClear = peakShadedSlots === 0;
  const peakShadedHoursDay = Number((peakShadedSlots * 0.25).toFixed(2));
  const edgeOnly = intervals.length > 0 && peakClear;

  const winterSafePitch = computeWinterWindowSafePitch({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, orientationMode: cfg.orientationMode
  });
  const recommendedPitchM = hasPeakRowShade
    ? Number(clamp(Math.max(reqPitchForDay, winterSafePitch + 0.08), cfg.pitchM, 5.8).toFixed(2))
    : Number(cfg.pitchM.toFixed(2));
  const recommendedSetbackM = computeObstacleSetbackM({ lat, lon, tzOffset, dayOfYear, cfg });
  const needsRowFix = hasPeakRowShade && recommendedPitchM > cfg.pitchM + 0.02;
  const obsList = getActiveObstacles(cfg);
  const baseObsDist = obsList[0]?.distM ?? (cfg.obstacleDistM || 0);
  const needsObsFix = hasPeakObsShade && recommendedSetbackM > baseObsDist + 0.1;

  const hmBefore = computeAnnualHeatmap12x24({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg });
  const benBefore = computePositiveShadeBenefit({ lat, cfg, safPct: hmBefore.safPct });

  const fixedObstacles = Array.isArray(cfg.obstacles) && cfg.obstacles.length > 0
    ? cfg.obstacles.map((o) => ({
        ...o,
        distM: needsObsFix ? Math.max(Number(o.distM) || 6, recommendedSetbackM) : o.distM
      }))
    : undefined;
  const fixedCfg = {
    ...cfg,
    pitchM: needsRowFix ? recommendedPitchM : cfg.pitchM,
    obstacleDistM: needsObsFix ? Math.max(cfg.obstacleDistM || 6, recommendedSetbackM) : cfg.obstacleDistM,
    ...(fixedObstacles ? { obstacles: fixedObstacles } : {})
  };
  const hmAfter = computeAnnualHeatmap12x24({ lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg: fixedCfg });

  const beforeKwhYr = benBefore.solarGenKwhYr;
  const afterKwhYr = beforeKwhYr * (hmAfter.safPct / Math.max(1, hmBefore.safPct));
  const gainKwhYr = Math.max(0, afterKwhYr - beforeKwhYr);
  const gainUsdYr = gainKwhYr * (cfg.tariffUsd || 0.14);

  let landscapeBenefitHint = null;
  if (cfg.orientationMode === 'portrait' && intervals.length > 0) {
    const hmLand = computeAnnualHeatmap12x24({
      lat, lon, tzOffset, tiltDeg, azimuthDeg,
      cfg: { ...cfg, orientationMode: 'landscape' }
    });
    landscapeBenefitHint = {
      landscapeSafPct: hmLand.safPct,
      safGainPct: Math.max(0, hmLand.safPct - hmBefore.safPct)
    };
  }

  return {
    dayOfYear,
    intervals,
    totalShadedHoursDay: Number((shadedSlots * 0.25).toFixed(2)),
    peakShadedHoursDay,
    peakClear,
    edgeOnly,
    hasAnyRowShade,
    hasAnyObsShade,
    needsRowFix,
    needsObsFix,
    worstHour,
    worstElecPct,
    recommendedPitchM,
    recommendedSetbackM,
    beforeAfter: {
      beforeSafPct: hmBefore.safPct,
      afterSafPct: hmAfter.safPct,
      beforeKwhYr,
      afterKwhYr,
      gainKwhYr,
      gainUsdYr,
      fixedPitchM: fixedCfg.pitchM,
      fixedObsDistM: fixedCfg.obstacleDistM
    },
    landscapeBenefitHint
  };
}

