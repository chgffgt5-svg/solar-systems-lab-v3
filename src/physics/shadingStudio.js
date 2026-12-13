import {
  clamp,
  degToRad,
  radToDeg,
  computeSolarPosition,
  computeWinterWindowPitchCore,
  solarToCivilHours,
  civilToSolarHours,
  formatHoursToClock
} from './solar.js';
import {
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  ENERGY_TARIFF_PROFILES,
  SYSTEM_DEFAULTS,
  getCommercialPvModule,
  isLibyaLocation,
  sanitizeTariffUsd
} from './referenceData.js';
import { computeRoofLayoutScenarios } from './roofLayout.js';

export const YEAR_DESIGN_DOYS = [21, 52, 80, 111, 141, 172, 202, 233, 264, 294, 325, 355]; // 21st of every month

export const DEFAULT_SHADING_CONFIG = {
  subTab: 'rows',           // 'rows' | 'obstacles' | 'benefit'
  pitchM: 3.15,             // Center-to-center row pitch D (m)
  arraySetbackM: 0,         // Inward setback of solar array from front/obstacle roof edge (m) — NEVER moves neighbor building!
  orientationMode: 'portrait', // 'portrait' | 'landscape' | 'halfcut'
  rowCount: 3,
  roofAreaM2: 120,

  // Surrounding 3D Obstacle (OFF by default)
  obstacleType: 'none',     // 'none' | 'parapet' | 'building' | 'tower'
  obstacleHeightM: 5.5,     // Height above ground/base (m)
  obstacleDistM: 6.0,       // Fixed real distance from roof front edge to neighbor obstacle (m)
  obstacleAzDeg: 145,       // Compass azimuth of obstacle
  obstacleWidthM: 6.5,      // Width of obstacle (m)

  // Dual-Use Shade Benefits (folded under Extras)
  benefitMode: 'cooling',   // 'cooling' | 'carport' | 'agrivoltaics'
  roofInsulated: false,
  acCop: 3.0,
  tariffUsd: ENERGY_TARIFF_PROFILES.libya_subsidized.tariffUsd,

  // Full-Year Scan & Report State
  scanningDay: false,
  scanPausedAlert: null,
  scanReport: null
};

export function getModuleChordLength(orientationMode = 'portrait', activeSystem = 'pv', modulePresetId = 'jinko_440') {
  if (activeSystem === 'concentrator') {
    return COMMERCIAL_PTC_COLLECTOR.apertureWidthM;
  }
  if (activeSystem === 'flatplate') {
    return orientationMode === 'landscape'
      ? COMMERCIAL_FPC_COLLECTOR.widthM
      : COMMERCIAL_FPC_COLLECTOR.lengthM;
  }
  const mod = getCommercialPvModule(modulePresetId);
  return orientationMode === 'landscape' ? mod.widthM : mod.lengthM;
}

/**
 * Single-axis N-S horizontal tracking roll angle and inter-row shading geometry for PTC (pvlib / NREL SAM).
 */
export function computePtcRowTrackingAndShadow({
  sun,
  pitchM,
  apertureWidthM = COMMERCIAL_PTC_COLLECTOR.apertureWidthM,
  maxRollDeg = 60
}) {
  if (!sun || sun.U <= 0.02) {
    return { rollDeg: 0, trackingCos: 0, interRowShadeFrac: 0 };
  }
  const rawRollRad = Math.atan2(sun.E, Math.max(0.02, sun.U));
  const maxRad = degToRad(maxRollDeg);
  const clampedRollRad = clamp(rawRollRad, -maxRad, maxRad);
  const cosRoll = Math.cos(Math.abs(clampedRollRad));
  const wAp = Math.max(0.6, Number(apertureWidthM) || COMMERCIAL_PTC_COLLECTOR.apertureWidthM);
  const gcr = wAp / Math.max(wAp, Number(pitchM) || wAp * 2.5);
  // Row-to-row beam occlusion starts when cos(|rho|) < GCR = W_a / D_pitch
  const shadeFrac = cosRoll < gcr ? clamp(1 - (Number(pitchM) * cosRoll) / wAp, 0, 0.96) : 0;
  return {
    rollDeg: Number(radToDeg(clampedRollRad).toFixed(1)),
    trackingCos: Number(cosRoll.toFixed(3)),
    interRowShadeFrac: shadeFrac
  };
}

/**
 * System-specific shading power loss model:
 * - PV: bypass-diode substring electrical mismatch (portrait vs halfcut vs landscape)
 * - FPC: NO bypass diodes -> linear loss proportional to direct beam fraction on shaded area
 * - PTC: DNI-only direct optical focusing loss (diffuse does not focus!)
 */
export function computeElectricalShadingLoss(
  geomFrac,
  orientationMode = 'portrait',
  isObstacle = false,
  activeSystem = 'pv',
  beamShare = 0.78
) {
  const f = clamp(geomFrac, 0, 1);
  if (f <= 0.005) return 0;

  if (activeSystem === 'concentrator') {
    // Parabolic trough relies solely on direct normal irradiance (DNI); diffuse cannot focus
    return clamp(f * 0.98, 0, 0.98);
  }

  if (activeSystem === 'flatplate') {
    // Flat-plate collector has NO bypass diodes; shaded strip still receives diffuse sky irradiance
    const directFrac = clamp(Number(beamShare) || 0.78, 0.45, 0.9);
    return clamp(f * directFrac, 0, directFrac);
  }

  // PV electrical curves (3 substrings / bypass diodes)
  if (isObstacle) {
    return clamp(f * 0.88 + (f > 0.05 ? 0.08 : 0), 0, 0.94);
  }

  if (orientationMode === 'portrait') {
    if (f < 0.06) return clamp((f / 0.06) * 0.78, 0, 0.80);
    return clamp(0.78 + 0.14 * f, 0, 0.93);
  }

  if (orientationMode === 'halfcut') {
    if (f <= 0.5) return clamp(0.12 + 0.34 * Math.min(1, f / 0.08), 0, 0.48);
    return clamp(0.48 + 0.42 * ((f - 0.5) / 0.5), 0, 0.91);
  }

  // Landscape (3 horizontal substrings)
  if (f <= 0.333) {
    return clamp(0.08 + 0.23 * Math.min(1, f / 0.07), 0, 0.32);
  }
  if (f <= 0.667) {
    return clamp(0.34 + 0.29 * Math.min(1, (f - 0.333) / 0.07), 0.34, 0.64);
  }
  return clamp(0.66 + 0.25 * Math.min(1, (f - 0.667) / 0.08), 0.66, 0.92);
}

/**
 * Exact geometric inter-row shadow fraction f_geom in [0..1] on Row 2.
 */
export function computeInterRowShadowFrac({
  sun,
  tiltDeg,
  azimuthDeg,
  pitchM,
  orientationMode = 'portrait',
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  if (!sun || sun.U <= 0.015) return 0;

  if (activeSystem === 'concentrator') {
    return computePtcRowTrackingAndShadow({ sun, pitchM }).interRowShadeFrac;
  }

  const azRad = degToRad(azimuthDeg);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const L = getModuleChordLength(orientationMode, activeSystem, modulePresetId);

  const projForward = sun.E * Math.sin(azRad) + sun.N * Math.cos(azRad);
  if (projForward <= 0.03) return 0;

  const tanAlphaP = sun.U / projForward;
  const rowH = L * Math.sin(betaRad);
  const foot = L * Math.cos(betaRad);
  const aisle = pitchM - foot;

  const denom = rowH + foot * tanAlphaP;
  if (denom <= 1e-5) return 0;

  const numer = rowH - aisle * tanAlphaP;
  if (numer <= 0) return 0;
  return clamp(numer / denom, 0, 1);
}

/**
 * Obstacle dimensions helper shared between Physics & 3D Scene (distM is physical distance — never mutated).
 */
export function getObstacleDims(cfg) {
  const type = cfg?.obstacleType || 'none';
  if (type === 'none') return null;

  const h = clamp(Number(cfg.obstacleHeightM) || 5, 0.8, 60);
  const dist = clamp(Number(cfg.obstacleDistM) || 6, 1.5, 60);
  const azDeg = ((Number(cfg.obstacleAzDeg ?? 145) % 360) + 360) % 360;

  let width = Number(cfg.obstacleWidthM) || 6.5;
  let depth = 2.4;
  if (type === 'parapet') {
    width = Number(cfg.obstacleWidthM) || 9.0;
    depth = 0.45;
  } else if (type === 'tower') {
    width = 1.6;
    depth = 1.6;
  }

  return { type, height: h, dist, azDeg, width, depth };
}

/**
 * Analytical 3D obstacle shadow fraction onto the solar array, accounting for inward arraySetbackM!
 */
export function computeObstacleShadowFrac({ sun, cfg }) {
  if (!sun || sun.U <= 0.015) return 0;
  const obs = getObstacleDims(cfg);
  if (!obs) return 0;

  const effH = obs.height - 0.85;
  if (effH <= 0.05) return 0;

  let dAz = Math.abs(sun.azimuthDeg - obs.azDeg) % 360;
  if (dAz > 180) dAz = 360 - dAz;

  // True physical separation between obstacle and front array row = obstacleDistM + arraySetbackM
  const effDist = obs.dist + Math.max(0, Number(cfg.arraySetbackM) || 0);
  const halfSpanDeg = radToDeg(Math.atan2(obs.width * 0.5, effDist));
  if (dAz > halfSpanDeg + 6) return 0;

  const obsElevDeg = radToDeg(Math.atan2(effH, effDist));
  if (sun.altitudeDeg >= obsElevDeg + 2.5) return 0;

  const elevCov = clamp((obsElevDeg + 2.5 - sun.altitudeDeg) / 5.0, 0, 1);
  const azCov = clamp((halfSpanDeg + 6 - dAz) / 10.0, 0, 1);
  return clamp(elevCov * azCov, 0, 1);
}

/**
 * Computes exact obstacle horizon skyline elevation angle across 0°..360° azimuth.
 */
export function computeObstacleHorizonProfile(cfg) {
  const obs = getObstacleDims(cfg);
  const profile = new Float32Array(73);
  if (!obs) return profile;

  const effDist = obs.dist + Math.max(0, Number(cfg.arraySetbackM) || 0);
  const effH = Math.max(0, obs.height - 0.85);
  const obsElevDeg = radToDeg(Math.atan2(effH, effDist));
  const halfSpanDeg = radToDeg(Math.atan2(obs.width * 0.5, effDist));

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
 * Evaluates instantaneous Shading Studio telemetry for current hour & dayOfYear, respecting system physics.
 */
export function evaluateInstantShading({
  lat,
  lon,
  tzOffset,
  dayOfYear,
  civilHour,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const sysId = cfg?.activeSystem || activeSystem || 'pv';
  const presetId = cfg?.modulePresetId || modulePresetId || 'jinko_440';
  const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });

  const rowGeom = computeInterRowShadowFrac({
    sun,
    tiltDeg,
    azimuthDeg,
    pitchM: cfg.pitchM,
    orientationMode: cfg.orientationMode,
    activeSystem: sysId,
    modulePresetId: presetId
  });
  const obsGeom = computeObstacleShadowFrac({ sun, cfg });

  const rowElec = computeElectricalShadingLoss(rowGeom, cfg.orientationMode, false, sysId);
  const obsElec = computeElectricalShadingLoss(obsGeom, cfg.orientationMode, true, sysId);

  const rowCount = Math.max(1, cfg.rowCount || 3);
  const arrayRowFactor = rowCount > 1 ? (rowCount - 1) / rowCount : 0;
  const totalGeom = clamp(Math.max(rowGeom, obsGeom), 0, 1);
  const arrayElecLoss = clamp(1 - (1 - rowElec * arrayRowFactor) * (1 - obsElec), 0, 0.96);

  const L = getModuleChordLength(cfg.orientationMode, sysId, presetId);
  const gcrPct = clamp((L / Math.max(0.5, cfg.pitchM)) * 100, 5, 98);

  return {
    sun,
    activeSystem: sysId,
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
        ? sysId === 'concentrator'
          ? 'تظليل بيني بين مرايا التتبع'
          : 'ظل الصف الأمامي على الصف الخلفي'
        : 'لا يوجد تظليل'
  };
}

/**
 * Unified uncapped Winter Solstice 09:00–15:00 Pitch D (Dec 21 NH / Jun 21 SH).
 */
export function computeWinterWindowSafePitch({
  lat,
  tiltDeg,
  azimuthDeg,
  orientationMode = 'portrait',
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  if (activeSystem === 'concentrator') {
    return Number((COMMERCIAL_PTC_COLLECTOR.apertureWidthM / COMMERCIAL_PTC_COLLECTOR.targetGcr).toFixed(2));
  }
  const chordM = getModuleChordLength(orientationMode, activeSystem, modulePresetId);
  return computeWinterWindowPitchCore({ lat, tiltDeg, azimuthDeg, chordM }).pitchM;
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
export function evaluateMultiShading({
  lat,
  lon,
  tzOffset,
  dayOfYear,
  civilHour,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const sysId = cfg?.activeSystem || activeSystem || 'pv';
  const presetId = cfg?.modulePresetId || modulePresetId || 'jinko_440';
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
    return evaluateInstantShading({
      lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg,
      cfg: singleCfg, activeSystem: sysId, modulePresetId: presetId
    });
  }

  let base = null;
  let unblockedObsGeom = 1;
  let unblockedObsElec = 1;
  let worstObsCause = '';
  let maxObsElec = 0;

  for (const o of obsList) {
    const ev = evaluateInstantShading({
      lat, lon, tzOffset, dayOfYear, civilHour, tiltDeg, azimuthDeg,
      activeSystem: sysId,
      modulePresetId: presetId,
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
    unblockedObsGeom *= 1 - clamp(ev.obsGeom || 0, 0, 1);
    unblockedObsElec *= 1 - clamp(ev.obsElec || 0, 0, 0.95);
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
  const arrayElecLoss = clamp(1 - (1 - rowElec * arrayRowFactor) * (1 - obsElec), 0, 0.96);

  let cause = 'مُشمس بدون تظليل';
  if (obsGeom >= 0.05 && rowGeom >= 0.05) cause = `ظل الصفوف + ${worstObsCause || 'عائق مجاور'}`;
  else if (obsGeom >= 0.05) cause = worstObsCause || 'ظل مبنى/عائق مجاور';
  else if (rowGeom >= 0.05) cause = sysId === 'concentrator' ? 'تظليل بيني بين مرايا التتبع' : 'تظليل الصف الأمامي على الخلفي';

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
 * Multi-obstacle sky horizon profile (altitude mask across azimuth 0..360°), including arraySetbackM.
 */
export function computeMultiObstacleHorizonProfile(cfg) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) return computeObstacleHorizonProfile({ ...cfg, obstacleType: 'none' });
  const profiles = obsList.map((o) =>
    computeObstacleHorizonProfile({
      ...cfg,
      obstacleType: o.type,
      obstacleHeightM: o.heightM,
      obstacleDistM: o.distM,
      obstacleWidthM: o.widthM,
      obstacleAzDeg: o.azDeg
    })
  );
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
 * Computes the complete 12×24 Annual Solar Access Heatmap (288 month×hour cells).
 */
export function computeAnnualHeatmap12x24({
  lat,
  lon,
  tzOffset,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const sysId = cfg?.activeSystem || activeSystem || 'pv';
  const presetId = cfg?.modulePresetId || modulePresetId || 'jinko_440';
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
        lat, lon, tzOffset, dayOfYear: doy, civilHour: h + 0.5, tiltDeg, azimuthDeg,
        cfg, activeSystem: sysId, modulePresetId: presetId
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
 * Sweeps Pitch D to build the GCR% vs Shading Loss vs Total Roof Yield curve.
 */
export function computePitchOptimizationCurve({
  lat,
  lon,
  tzOffset,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const sysId = cfg?.activeSystem || activeSystem || 'pv';
  const presetId = cfg?.modulePresetId || modulePresetId || 'jinko_440';
  const L = getModuleChordLength(cfg.orientationMode, sysId, presetId);
  const foot = L * Math.cos(degToRad(clamp(tiltDeg, 0, 75)));
  const minD = Math.max(1.0, foot + 0.15);
  const exactSafe = computeWinterWindowSafePitch({
    lat, tiltDeg, azimuthDeg, orientationMode: cfg.orientationMode, activeSystem: sysId, modulePresetId: presetId
  });
  const maxD = Math.max(minD + 2.8, Math.min(9.5, exactSafe * 1.15));
  const steps = 14;
  const points = [];

  let best = null;
  for (let i = 0; i <= steps; i++) {
    const d = minD + ((maxD - minD) * i) / steps;
    const hm = computeAnnualHeatmap12x24({
      lat, lon, tzOffset, tiltDeg, azimuthDeg,
      cfg: { ...cfg, pitchM: d },
      activeSystem: sysId,
      modulePresetId: presetId
    });
    const gcr = clamp(L / d, 0.10, 0.96);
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
 * 4-Season Instant Shadow Audit (Mar 21, Jun 21, Sep 21, Dec 21 across 09:00–15:00),
 * with hemisphere-aware seasonal names for Southern Hemisphere sites!
 */
export function computeFourSeasonAudit({
  lat,
  lon,
  tzOffset,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const isSouth = lat < 0;
  const seasons = [
    { name: isSouth ? 'الاعتدال الخريفي (21 مارس)' : 'الاعتدال الربيعي (21 مارس)', doy: 80 },
    { name: isSouth ? 'الانقلاب الشتوي (21 يونيو)' : 'الانقلاب الصيفي (21 يونيو)', doy: 172 },
    { name: isSouth ? 'الاعتدال الربيعي (21 سبتمبر)' : 'الاعتدال الخريفي (21 سبتمبر)', doy: 264 },
    { name: isSouth ? 'الانقلاب الصيفي (21 ديسمبر)' : 'الانقلاب الشتوي (21 ديسمبر)', doy: 355 }
  ];

  return seasons.map((s) => {
    let worst = null;
    for (let sh = 9.0; sh <= 15.0; sh += 0.5) {
      const civ = solarToCivilHours(sh, lon, tzOffset, s.doy);
      const ev = evaluateMultiShading({
        lat, lon, tzOffset, dayOfYear: s.doy, civilHour: civ, tiltDeg, azimuthDeg,
        cfg, activeSystem, modulePresetId
      });
      if (ev.totalGeom >= 0.05 && (!worst || ev.arrayElecLoss > worst.arrayElecLoss)) {
        worst = { hour: civ, ...ev };
      }
    }
    return {
      name: s.name,
      doy: s.doy,
      clear: !worst,
      worstHourStr: worst ? formatHoursToClock(worst.hour) : null,
      worstGeomPct: worst ? Math.round(worst.totalGeom * 100) : 0,
      worstElecPct: worst ? Math.round(worst.arrayElecLoss * 100) : 0,
      cause: worst ? worst.cause : 'خالٍ تماماً من الظلال (9ص–3م شمسي)'
    };
  });
}

/**
 * Positive Dual-Use Shade Engineering Calculator using unified commercial specs, GHI, tariff & carbon intensity.
 */
export function computePositiveShadeBenefit({
  lat = 32.85,
  lon = 13.22,
  cfg,
  safPct = 95,
  modulePresetId = 'jinko_440',
  pshDayOverride = null,
  co2GridOverride = null
}) {
  const roofArea = clamp(cfg.roofAreaM2 || 120, 12, 50000);
  const mod = getCommercialPvModule(modulePresetId);
  const L = getModuleChordLength(cfg.orientationMode, 'pv', mod.id);
  const gcr = clamp(L / Math.max(0.5, cfg.pitchM), 0.14, 0.92);
  const shadedAreaM2 = roofArea * gcr;

  const pshDay =
    pshDayOverride && pshDayOverride > 1
      ? Number(pshDayOverride)
      : clamp(6.1 - Math.abs(lat) * 0.042, 3.0, 6.2);

  const solarGenKwhYr = shadedAreaM2 * mod.effStc * pshDay * 365 * 0.86 * (safPct / 100);
  const tariff = sanitizeTariffUsd(cfg.tariffUsd);
  const gridCo2 =
    co2GridOverride != null
      ? Number(co2GridOverride)
      : isLibyaLocation(lat, lon)
      ? ENERGY_TARIFF_PROFILES.libya_subsidized.co2GridKgPerKwh
      : ENERGY_TARIFF_PROFILES.global_avg.co2GridKgPerKwh;

  if (cfg.benefitMode === 'carport') {
    const shadedCars = Math.max(1, Math.floor(shadedAreaM2 / 14.5));
    const cabinDropC = clamp(24 + (1 - Math.abs(lat) / 90) * 6, 18, 30);
    const evKmDay = Math.round(solarGenKwhYr / 365 / 0.18);
    const acComfortKwhYr = shadedCars * 0.45 * 240;
    const totalBenefitUsdYr = (solarGenKwhYr + acComfortKwhYr) * tariff;
    const co2TonsYr = ((solarGenKwhYr + acComfortKwhYr) * gridCo2) / 1000;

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
      co2TonsYr,
      co2FactorUsed: gridCo2
    };
  }

  if (cfg.benefitMode === 'agrivoltaics') {
    const parPct = clamp(100 - gcr * 68, 28, 86);
    const waterSavePct = clamp(gcr * 48, 12, 34);
    const waterSavedM3Yr = roofArea * 0.65 * (waterSavePct / 100);
    const cropTempDropC = clamp(3.5 + gcr * 5.2, 3, 8.5);
    const totalBenefitUsdYr = solarGenKwhYr * tariff + waterSavedM3Yr * 0.85;
    const co2TonsYr = (solarGenKwhYr * gridCo2) / 1000;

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
      co2TonsYr,
      co2FactorUsed: gridCo2
    };
  }

  const deltaTRoofC = clamp(12.5 + pshDay * 1.45, 12, 22);
  const uRoof = cfg.roofInsulated ? 0.72 : 1.65;
  const cop = clamp(cfg.acCop || 3.0, 2.0, 4.8);
  const coolingHoursYr = clamp(1900 - Math.abs(lat) * 20, 750, 1850);
  const heatBlockedKwhThYr = (uRoof * deltaTRoofC * shadedAreaM2 * coolingHoursYr) / 1000;
  const acKwhSavedYr = heatBlockedKwhThYr / cop;
  const totalBenefitUsdYr = (solarGenKwhYr + acKwhSavedYr) * tariff;
  const co2TonsYr = ((solarGenKwhYr + acKwhSavedYr) * gridCo2) / 1000;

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
    co2TonsYr,
    co2FactorUsed: gridCo2
  };
}

/**
 * Computes extra inward setback needed for array rows (keeping obstacle distM untouched!).
 * Can also return absolute target separation for reference.
 */
export function computeObstacleSetbackM({ lat, lon, tzOffset, dayOfYear = null, cfg, scanAllYear = true }) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) return 0;

  const targetDoys = dayOfYear != null ? [dayOfYear] : scanAllYear ? YEAR_DESIGN_DOYS : [lat >= 0 ? 355 : 172];
  let maxReqSep = 0;

  for (const obs of obsList) {
    const effH = obs.heightM - 0.85;
    if (effH <= 0.05) {
      if (obs.distM > maxReqSep) maxReqSep = obs.distM;
      continue;
    }

    const halfSpanDeg = radToDeg(Math.atan2(obs.widthM * 0.5, obs.distM));
    let minAltDeg = Infinity;

    for (const doy of targetDoys) {
      for (let sh = 9.0; sh <= 15.0; sh += 0.25) {
        const civ = solarToCivilHours(sh, lon, tzOffset, doy);
        const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear: doy, civilHour: civ });
        if (sun.U <= 0.03) continue;
        let dAz = Math.abs(sun.azimuthDeg - obs.azDeg) % 360;
        if (dAz > 180) dAz = 360 - dAz;
        if (dAz <= halfSpanDeg + 6 && sun.altitudeDeg < minAltDeg) {
          minAltDeg = sun.altitudeDeg;
        }
      }
    }

    const reqTotalSep = !Number.isFinite(minAltDeg)
      ? obs.distM
      : clamp(effH / Math.tan(degToRad(Math.max(4, minAltDeg - 2.5))), obs.distM, 45.0);
    if (reqTotalSep > maxReqSep) maxReqSep = reqTotalSep;
  }

  return Number(maxReqSep.toFixed(1));
}

/**
 * Returns ONLY the additional inward array setback delta (m) needed on the roof without moving obstacles!
 */
export function computeRequiredArraySetbackM({ lat, lon, tzOffset, cfg, scanAllYear = true }) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) return 0;
  const reqTotalSep = computeObstacleSetbackM({ lat, lon, tzOffset, cfg, scanAllYear });
  const minDist = Math.min(...obsList.map((o) => Number(o.distM) || 6));
  return Number(Math.max(0, reqTotalSep - minDist).toFixed(2));
}

/**
 * Quantifies the isolated annual shading loss caused solely by all active 3D obstacles
 * plus required inward arraySetbackM.
 */
export function computeObstacleIsolatedLoss({
  lat,
  lon,
  tzOffset,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440'
}) {
  const obsList = getActiveObstacles(cfg);
  if (obsList.length === 0) {
    return {
      active: false,
      count: 0,
      lossPct: 0,
      lostHoursYr: 0,
      lostKwhYr: 0,
      lostUsdYr: 0,
      setbackM: 0,
      arraySetbackDeltaM: 0
    };
  }

  const hmWith = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg, activeSystem, modulePresetId
  });
  const openCfg = { ...cfg, obstacleType: 'none', obstacles: [] };
  const hmWithout = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg: openCfg, activeSystem, modulePresetId
  });

  const lossPct = Math.max(0, hmWithout.safPct - hmWith.safPct);
  const lostHoursYr = Math.max(0, hmWith.shadedHoursYr - hmWithout.shadedHoursYr);
  const baseBen = computePositiveShadeBenefit({ lat, lon, cfg: openCfg, safPct: hmWithout.safPct, modulePresetId });
  const lostKwhYr = baseBen.solarGenKwhYr * (lossPct / Math.max(1, hmWithout.safPct));
  const lostUsdYr = lostKwhYr * sanitizeTariffUsd(cfg.tariffUsd);
  const setbackM = computeObstacleSetbackM({ lat, lon, tzOffset, cfg });
  const arraySetbackDeltaM = computeRequiredArraySetbackM({ lat, lon, tzOffset, cfg });

  return {
    active: true,
    count: obsList.length,
    lossPct,
    lostHoursYr,
    lostKwhYr,
    lostUsdYr,
    setbackM,
    arraySetbackDeltaM
  };
}

/**
 * Unified Full-Year Idempotent Optimizer (`✨ حسّن الكل`)!
 * - Solves row pitch + inward array setback TOGETHER across the full year (21st of every month, 09:00–15:00)
 * - NEVER moves neighbor obstacle (`obstacle.distM` stays 100% immutable!)
 * - Respects physical roof depth ceiling and reports honest impossible reasons when zero-shade cannot fit
 * - Evaluates Landscape, Reduced Tilt, and Economic Optimum (max annual yield per roof) with panel/kWp cost
 * - Idempotent: running twice produces `changed: false` on the second run
 */
export function optimizeFullYearShading({
  lat = 32.85,
  lon = 13.22,
  tzOffset = 2,
  tiltDeg = 28,
  azimuthDeg = 180,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440',
  cfg,
  roofMetrics = null,
  unitAnnualKwh = null
}) {
  const sysId = activeSystem || cfg.activeSystem || 'pv';
  const presetId = modulePresetId || cfg.modulePresetId || 'jinko_440';
  const obsList = getActiveObstacles(cfg);

  const safeArea = clamp(Number(roofMetrics?.areaM2 || cfg.roofAreaM2 || 150), 12, 50000);
  const roofL = Number(roofMetrics?.lengthM) > 3 ? Number(roofMetrics.lengthM) : Math.sqrt(safeArea * 1.22);
  const roofW = Number(roofMetrics?.widthM) > 3 ? Number(roofMetrics.widthM) : safeArea / roofL;
  const marginM = safeArea >= 200 ? 0.9 : safeArea >= 100 ? 0.7 : 0.5;
  const usableDepthM = Math.max(2.0, roofW - 2 * marginM);

  const baselineLayout = computeRoofLayoutScenarios({
    lat,
    activeSystem: sysId,
    tiltDeg,
    orientationMode: cfg.orientationMode,
    modulePresetId: presetId,
    roofAreaM2: safeArea,
    roofLengthM: roofL,
    roofWidthM: roofW,
    obstacles: obsList,
    customPitchM: cfg.pitchM,
    arraySetbackM: cfg.arraySetbackM || 0,
    unitAnnualKwh,
    tariffUsd: cfg.tariffUsd
  });
  const baseScen = obsList.length > 0 ? baselineLayout.caseB.option1 : baselineLayout.caseA;

  const evaluateCandidate = ({ pitchM, setbackM, orientationMode, candTilt }) => {
    const candCfg = {
      ...cfg,
      pitchM,
      arraySetbackM: setbackM,
      orientationMode
    };
    const safeChord = getModuleChordLength(orientationMode, sysId, presetId);
    const maxAllowedPitch = Math.max(safeChord * 0.95 + 0.2, usableDepthM - 0.3);
    const ceilPitch = Math.ceil(pitchM * 100) / 100;
    const clampedPitch = Number(clamp(ceilPitch, safeChord * Math.cos(degToRad(candTilt)) + 0.15, maxAllowedPitch).toFixed(2));
    const maxAllowedSetback = Math.max(0, usableDepthM - safeChord * Math.cos(degToRad(candTilt)) - 0.5);
    const ceilSetback = Math.ceil(setbackM * 20) / 20;
    const clampedSetback = Number(clamp(ceilSetback, 0, maxAllowedSetback).toFixed(2));
    const boundedCfg = { ...candCfg, pitchM: clampedPitch, arraySetbackM: clampedSetback };

    // Scan 21st of every month in 09:00..15:00 true solar design window
    let maxPeakLoss = 0;
    let peakShadeSlots = 0;
    for (const doy of YEAR_DESIGN_DOYS) {
      for (let sh = 9.0; sh <= 15.0; sh += 0.5) {
        const civ = solarToCivilHours(sh, lon, tzOffset, doy);
        const ev = evaluateMultiShading({
          lat, lon, tzOffset, dayOfYear: doy, civilHour: civ,
          tiltDeg: candTilt, azimuthDeg, cfg: boundedCfg, activeSystem: sysId, modulePresetId: presetId
        });
        if (ev.totalGeom >= 0.05) {
          peakShadeSlots++;
          if (ev.arrayElecLoss > maxPeakLoss) maxPeakLoss = ev.arrayElecLoss;
        }
      }
    }

    const hm = computeAnnualHeatmap12x24({
      lat, lon, tzOffset, tiltDeg: candTilt, azimuthDeg,
      cfg: boundedCfg, activeSystem: sysId, modulePresetId: presetId
    });
    const layout = computeRoofLayoutScenarios({
      lat,
      activeSystem: sysId,
      tiltDeg: candTilt,
      orientationMode,
      modulePresetId: presetId,
      roofAreaM2: safeArea,
      roofLengthM: roofL,
      roofWidthM: roofW,
      obstacles: obsList,
      customPitchM: clampedPitch,
      arraySetbackM: clampedSetback,
      unitAnnualKwh,
      tariffUsd: cfg.tariffUsd
    });
    const scen = obsList.length > 0 ? layout.caseB.option1 : layout.caseA;

    return {
      pitchM: clampedPitch,
      arraySetbackM: clampedSetback,
      orientationMode,
      tiltDeg: candTilt,
      peakShadeSlots,
      zeroShadeAchieved: peakShadeSlots === 0,
      residualPeakLossPct: Math.round(maxPeakLoss * 100),
      safPct: Number(hm.safPct.toFixed(1)),
      rowsCount: layout.rowCount,
      panelsCount: scen.count,
      kWp: scen.kwp,
      annualKwh: scen.annualKwh,
      lostRows: Math.max(0, baselineLayout.rowCount - layout.rowCount),
      lostPanels: Math.max(0, baseScen.count - scen.count),
      lostKwp: Number(Math.max(0, baseScen.kwp - scen.kwp).toFixed(2)),
      ceilingLimited: pitchM > maxAllowedPitch + 0.05 || setbackM > maxAllowedSetback + 0.05
    };
  };

  // 1. Exact Theoretical Uncapped Zero-Shade Pitch & Array Setback in current orientation
  const reqSafePitch = computeWinterWindowSafePitch({
    lat, tiltDeg, azimuthDeg, orientationMode: cfg.orientationMode, activeSystem: sysId, modulePresetId: presetId
  });
  const reqSetbackDelta = computeRequiredArraySetbackM({ lat, lon, tzOffset, cfg, scanAllYear: true });

  const zeroShadeCurrent = evaluateCandidate({
    pitchM: Math.max(cfg.pitchM, reqSafePitch),
    setbackM: Math.max(cfg.arraySetbackM || 0, reqSetbackDelta),
    orientationMode: cfg.orientationMode,
    candTilt: tiltDeg
  });

  let impossibleReasonAr = '';
  if (!zeroShadeCurrent.zeroShadeAchieved) {
    if (reqSafePitch > usableDepthM) {
      impossibleReasonAr = `لا يمكن إزالة التظليل كلياً طوال السنة بزاوية ميل ${Math.round(tiltDeg)}° لأن المسافة النظريّة (${reqSafePitch.toFixed(1)} م) تتجاوز العمق المفيد للسطح (${usableDepthM.toFixed(1)} م) — أفضل مسافة ممكنة ${zeroShadeCurrent.pitchM} م بخسارة ذروة ${zeroShadeCurrent.residualPeakLossPct}%.`;
    } else if (reqSetbackDelta > usableDepthM * 0.75) {
      impossibleReasonAr = `العائق المجاور مرتفع وقريب جداً؛ الارتداد الآمن (${reqSetbackDelta.toFixed(1)} م) يتجاوز العمق المفيد المتاح (${usableDepthM.toFixed(1)} م) — تم اعتماد أقصى ارتداد متاح ${zeroShadeCurrent.arraySetbackM} م.`;
    } else {
      impossibleReasonAr = `التضييق الفيزيائي للسطح أو العوائق يبقي خسارة ذروة محدودة (${zeroShadeCurrent.residualPeakLossPct}%) عند أفضل مسافة ${zeroShadeCurrent.pitchM} م.`;
    }
  }

  // 2. Alternative A: Landscape orientation
  const landSafePitch = computeWinterWindowSafePitch({
    lat, tiltDeg, azimuthDeg, orientationMode: 'landscape', activeSystem: sysId, modulePresetId: presetId
  });
  const landscapeAlt = evaluateCandidate({
    pitchM: landSafePitch,
    setbackM: zeroShadeCurrent.arraySetbackM,
    orientationMode: 'landscape',
    candTilt: tiltDeg
  });

  // 3. Alternative B: Reduced Tilt (-10°, helpful at high latitudes or shallow roofs)
  const lowerTilt = clamp(Math.round(tiltDeg - 10), 10, 42);
  const lowTiltPitch = computeWinterWindowSafePitch({
    lat, tiltDeg: lowerTilt, azimuthDeg, orientationMode: cfg.orientationMode, activeSystem: sysId, modulePresetId: presetId
  });
  const lowTiltAlt = evaluateCandidate({
    pitchM: lowTiltPitch,
    setbackM: zeroShadeCurrent.arraySetbackM,
    orientationMode: cfg.orientationMode,
    candTilt: lowerTilt
  });

  // 4. Economic Optimum: Sweep pitch from minimum foot to zero-shade ceiling, maximizing roof total kWh
  const chordCur = getModuleChordLength(cfg.orientationMode, sysId, presetId);
  const minPitch = Number((chordCur * Math.cos(degToRad(clamp(tiltDeg, 0, 75))) + 0.25).toFixed(2));
  const maxSweepPitch = Math.min(usableDepthM, Math.max(minPitch + 1.0, reqSafePitch));
  let economicOptimum = zeroShadeCurrent;
  for (let i = 0; i <= 8; i++) {
    const pTest = Number((minPitch + ((maxSweepPitch - minPitch) * i) / 8).toFixed(2));
    const res = evaluateCandidate({
      pitchM: pTest,
      setbackM: clamp(reqSetbackDelta * 0.5, 0, usableDepthM * 0.4),
      orientationMode: cfg.orientationMode,
      candTilt: tiltDeg
    });
    const usefulYield = res.annualKwh * (res.safPct / 100);
    const curBestYield = economicOptimum.annualKwh * (economicOptimum.safPct / 100);
    if (usefulYield > curBestYield) {
      economicOptimum = res;
    }
  }

  const changed =
    Math.abs(zeroShadeCurrent.pitchM - (Number(cfg.pitchM) || 0)) > 0.03 ||
    Math.abs(zeroShadeCurrent.arraySetbackM - (Number(cfg.arraySetbackM) || 0)) > 0.05;

  return {
    changed,
    reqSafePitch: Number(reqSafePitch.toFixed(2)),
    reqSetbackDelta: Number(reqSetbackDelta.toFixed(2)),
    usableDepthM: Number(usableDepthM.toFixed(2)),
    zeroShadeSolution: {
      ...zeroShadeCurrent,
      impossibleReasonAr
    },
    economicOptimum,
    landscapeAlternative: landscapeAlt,
    lowerTiltAlternative: lowTiltAlt
  };
}

/**
 * Full-Year & Reference Day Shadow Scan:
 * Scans all 12 months (21st) for annual zero-shade optimization AND details the selected/worst day's intervals.
 */
export function computeFullDayShadowScan({
  lat,
  lon,
  tzOffset,
  dayOfYear,
  tiltDeg,
  azimuthDeg,
  cfg,
  activeSystem = 'pv',
  modulePresetId = 'jinko_440',
  roofMetrics = null
}) {
  const sysId = cfg?.activeSystem || activeSystem || 'pv';
  const presetId = cfg?.modulePresetId || modulePresetId || 'jinko_440';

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

  for (let idx = 0; idx <= 44; idx++) {
    const h = 6.5 + idx * 0.25;
    const ev = evaluateMultiShading({
      lat, lon, tzOffset, dayOfYear, civilHour: h, tiltDeg, azimuthDeg,
      cfg, activeSystem: sysId, modulePresetId: presetId
    });

    const solarH = civilToSolarHours(h, lon, tzOffset, dayOfYear);
    const isShaded = ev.totalGeom >= 0.05;
    if (isShaded) {
      shadedSlots++;
      const rowHit = ev.rowGeom >= 0.05;
      const obsHit = ev.obsGeom >= 0.05;
      const inPeak = solarH >= 9.0 && solarH <= 15.0;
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
      const startSolar = civilToSolarHours(current.startHour, lon, tzOffset, dayOfYear);
      const endSolar = civilToSolarHours(current.endHour, lon, tzOffset, dayOfYear);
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
        isEdgeSun: endSolar <= 9.05 || startSolar >= 14.95,
        cause: current.hasRowShade && current.hasObsShade ? 'ظل الصف الأمامي + العائق' : current.cause
      });
      current = null;
    }
  }

  if (current) {
    const startSolar = civilToSolarHours(current.startHour, lon, tzOffset, dayOfYear);
    const endSolar = civilToSolarHours(current.endHour, lon, tzOffset, dayOfYear);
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
      isEdgeSun: endSolar <= 9.05 || startSolar >= 14.95,
      cause: current.hasRowShade && current.hasObsShade ? 'ظل الصف الأمامي + العائق' : current.cause
    });
  }

  // Also scan all 12 months (21st) in 09:00–15:00 true solar peak window
  let annualPeakShadeMonths = 0;
  for (const doy of YEAR_DESIGN_DOYS) {
    let monthHit = false;
    for (let sh = 9.0; sh <= 15.0; sh += 0.5) {
      const civ = solarToCivilHours(sh, lon, tzOffset, doy);
      const ev = evaluateMultiShading({
        lat, lon, tzOffset, dayOfYear: doy, civilHour: civ, tiltDeg, azimuthDeg,
        cfg, activeSystem: sysId, modulePresetId: presetId
      });
      if (ev.totalGeom >= 0.05) monthHit = true;
    }
    if (monthHit) annualPeakShadeMonths++;
  }

  const opt = optimizeFullYearShading({
    lat, lon, tzOffset, tiltDeg, azimuthDeg,
    activeSystem: sysId, modulePresetId: presetId, cfg, roofMetrics
  });

  const peakClear = peakShadedSlots === 0 && annualPeakShadeMonths === 0;
  const peakShadedHoursDay = Number((peakShadedSlots * 0.25).toFixed(2));
  const edgeOnly = intervals.length > 0 && peakShadedSlots === 0;

  const recommendedPitchM = opt.zeroShadeSolution.pitchM;
  const recommendedArraySetbackM = opt.zeroShadeSolution.arraySetbackM;
  const recommendedSetbackM = computeObstacleSetbackM({ lat, lon, tzOffset, cfg, scanAllYear: true });

  const needsRowFix = Math.abs(recommendedPitchM - (Number(cfg.pitchM) || 0)) > 0.03;
  const needsObsFix = Math.abs(recommendedArraySetbackM - (Number(cfg.arraySetbackM) || 0)) > 0.05;

  const hmBefore = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg, activeSystem: sysId, modulePresetId: presetId
  });
  const benBefore = computePositiveShadeBenefit({ lat, lon, cfg, safPct: hmBefore.safPct, modulePresetId: presetId });

  const fixedCfg = {
    ...cfg,
    pitchM: recommendedPitchM,
    arraySetbackM: recommendedArraySetbackM
  };
  const hmAfter = computeAnnualHeatmap12x24({
    lat, lon, tzOffset, tiltDeg, azimuthDeg, cfg: fixedCfg, activeSystem: sysId, modulePresetId: presetId
  });

  const beforeKwhYr = benBefore.solarGenKwhYr;
  const afterKwhYr = beforeKwhYr * (hmAfter.safPct / Math.max(1, hmBefore.safPct));
  const gainKwhYr = Math.max(0, afterKwhYr - beforeKwhYr);
  const gainUsdYr = gainKwhYr * sanitizeTariffUsd(cfg.tariffUsd);

  let landscapeBenefitHint = null;
  if (cfg.orientationMode === 'portrait') {
    landscapeBenefitHint = {
      landscapeSafPct: opt.landscapeAlternative.safPct,
      safGainPct: Number(Math.max(0, opt.landscapeAlternative.safPct - hmBefore.safPct).toFixed(1)),
      panelsCount: opt.landscapeAlternative.panelsCount,
      pitchM: opt.landscapeAlternative.pitchM
    };
  }

  return {
    dayOfYear,
    intervals,
    annualPeakShadeMonths,
    totalShadedHoursDay: Number((shadedSlots * 0.25).toFixed(2)),
    peakShadedHoursDay,
    peakClear,
    edgeOnly,
    hasAnyRowShade,
    hasAnyObsShade,
    hasPeakRowShade,
    hasPeakObsShade,
    needsRowFix,
    needsObsFix,
    worstHour,
    worstElecPct,
    recommendedPitchM,
    recommendedArraySetbackM,
    recommendedSetbackM,
    optimization: opt,
    beforeAfter: {
      beforeSafPct: hmBefore.safPct,
      afterSafPct: hmAfter.safPct,
      beforeKwhYr,
      afterKwhYr,
      gainKwhYr,
      gainUsdYr,
      fixedPitchM: recommendedPitchM,
      fixedArraySetbackM: recommendedArraySetbackM
    },
    landscapeBenefitHint
  };
}

export const computeFullYearShadowScan = computeFullDayShadowScan;
