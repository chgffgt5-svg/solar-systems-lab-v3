export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function degToRad(deg) {
  return deg * DEG2RAD;
}

export function radToDeg(rad) {
  return rad * RAD2DEG;
}

export function normalizeDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

/**
 * Spencer (1971) Equation of Time in minutes.
 */
export function equationOfTimeMin(dayOfYear) {
  const n = clamp(Math.round(dayOfYear), 1, 365);
  const b = ((n - 1) * 360) / 365 * DEG2RAD;
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(b) -
      0.032077 * Math.sin(b) -
      0.014615 * Math.cos(2 * b) -
      0.04089 * Math.sin(2 * b))
  );
}

/**
 * Cooper (1969) solar declination angle in radians.
 */
export function solarDeclinationRad(dayOfYear) {
  const n = clamp(dayOfYear, 1, 365);
  return 23.45 * DEG2RAD * Math.sin(((284 + n) * 360) / 365 * DEG2RAD);
}

/**
 * Converts civil clock hours [0..24) to solar time hours.
 */
export function civilToSolarHours(civilHours, lonDeg, tzOffsetHours, dayOfYear) {
  const eot = equationOfTimeMin(dayOfYear);
  const stdMeridian = tzOffsetHours * 15;
  const correctionHours = (4 * (lonDeg - stdMeridian) + eot) / 60;
  return civilHours + correctionHours;
}

export function solarToCivilHours(solarHours, lonDeg, tzOffsetHours, dayOfYear) {
  const eot = equationOfTimeMin(dayOfYear);
  const stdMeridian = tzOffsetHours * 15;
  const correctionHours = (4 * (lonDeg - stdMeridian) + eot) / 60;
  return solarHours - correctionHours;
}

/**
 * Default equator-facing collector azimuth (deg clockwise from North).
 * Northern Hemisphere -> 180 deg (South). Southern Hemisphere -> 0 deg (North).
 */
export function equatorAzimuth(latDeg) {
  return latDeg >= 0 ? 180 : 0;
}

/**
 * Optimal annual collector tilt (deg) & azimuth.
 */
export function annualOptimalTilt(latDeg) {
  return clamp(Math.abs(latDeg), 10, 65);
}

/**
 * Seasonal/Daily optimal orientation (Accounts for NH, SH, and Tropics).
 */
export function dailyOptimalOrientation(latDeg, dayOfYear) {
  const deltaDeg = radToDeg(solarDeclinationRad(dayOfYear));
  const diff = latDeg - deltaDeg;
  if (Math.abs(diff) < 0.01) {
    return { tilt: 5, azimuth: equatorAzimuth(latDeg) };
  }
  const azimuth = diff >= 0 ? 180 : 0;
  const tilt = clamp(Math.abs(diff), 5, 70);
  return { tilt, azimuth };
}

/**
 * Maps local ENU unit/position vector (East, North, Up) to Three.js right-handed world space:
 * +X = East, +Y = Up, -Z = North (+Z = South).
 */
export function enuToWorld(east, north, up, radius = 1) {
  return {
    x: east * radius,
    y: up * radius,
    z: -north * radius
  };
}

/**
 * Computes exact ENU solar position vector, altitude, compass azimuth, and solar time.
 */
export function computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour }) {
  const phi = clamp(lat, -66.5, 66.5) * DEG2RAD;
  const delta = solarDeclinationRad(dayOfYear);
  const solarHour = civilToSolarHours(civilHour, lon, tzOffset, dayOfYear);
  const omega = (solarHour - 12) * 15 * DEG2RAD;

  const cosDelta = Math.cos(delta);
  const sinDelta = Math.sin(delta);
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosOmega = Math.cos(omega);
  const sinOmega = Math.sin(omega);

  const E = -cosDelta * sinOmega;
  const N = sinDelta * cosPhi - cosDelta * sinPhi * cosOmega;
  const U = sinPhi * sinDelta + cosPhi * cosDelta * cosOmega;

  const altitudeRad = Math.asin(clamp(U, -1, 1));
  const altitudeDeg = radToDeg(altitudeRad);
  const azimuthDeg = normalizeDeg(radToDeg(Math.atan2(E, N)));

  return {
    E,
    N,
    U,
    altitudeRad,
    altitudeDeg,
    azimuthDeg,
    declinationDeg: radToDeg(delta),
    solarHour: ((solarHour % 24) + 24) % 24,
    eotMin: equationOfTimeMin(dayOfYear)
  };
}

/**
 * Collector unit normal vector in ENU coordinates.
 */
export function collectorNormalENU(tiltDeg, azimuthDeg) {
  const beta = clamp(tiltDeg, 0, 90) * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  return {
    E: Math.sin(beta) * Math.sin(az),
    N: Math.sin(beta) * Math.cos(az),
    U: Math.cos(beta)
  };
}

/**
 * Clear-sky irradiance & tilted collector transposition (Hottel + Liu-Jordan isotropic sky + Kasten-Young AM).
 */
export function computeTiltedIrradiance({
  lat,
  lon,
  tzOffset,
  dayOfYear,
  civilHour,
  tiltDeg,
  azimuthDeg,
  albedo = 0.2,
  cloudFactor = 1.0
}) {
  const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });
  const normal = collectorNormalENU(tiltDeg, azimuthDeg);

  const cosThetaRaw = sun.E * normal.E + sun.N * normal.N + sun.U * normal.U;
  const cosTheta = Math.max(0, cosThetaRaw);
  const incidenceDeg = radToDeg(Math.acos(clamp(cosThetaRaw, -1, 1)));

  if (sun.U <= 0.005) {
    return {
      sun,
      normal,
      cosTheta: 0,
      incidenceDeg,
      airMass: 40,
      dni: 0,
      dhi: 0,
      ghi: 0,
      gtBeam: 0,
      gtDiffuse: 0,
      gtGround: 0,
      gtTotal: 0,
      kTauAlpha: 0
    };
  }

  const elDeg = Math.max(0.1, sun.altitudeDeg);
  const airMass = 1 / (sun.U + 0.50572 * Math.pow(elDeg + 6.07995, -1.6364));
  const gon = 1367 * (1 + 0.033 * Math.cos(((360 * dayOfYear) / 365) * DEG2RAD));

  // Hottel clear-sky beam + Liu-Jordan diffuse correlation
  const tauB = clamp(0.13 + 0.74 * Math.exp(-0.357 * Math.pow(airMass, 0.678)), 0.02, 0.78);
  const tauD = clamp(0.271 - 0.294 * tauB, 0.04, 0.28);

  const dni = gon * tauB * cloudFactor;
  const dhi = gon * sun.U * tauD * (0.4 + 0.6 * cloudFactor);
  const ghi = dni * sun.U + dhi;

  const betaRad = clamp(tiltDeg, 0, 90) * DEG2RAD;
  const gtBeam = dni * cosTheta;
  const gtDiffuse = dhi * ((1 + Math.cos(betaRad)) * 0.5);
  const gtGround = ghi * albedo * ((1 - Math.cos(betaRad)) * 0.5);
  const gtTotal = Math.max(0, gtBeam + gtDiffuse + gtGround);

  // ASHRAE 93 Incidence Angle Modifier b0 = 0.10
  const kTauAlpha =
    cosTheta > 0.05 ? clamp(1 - 0.1 * (1 / Math.max(cosTheta, 0.15) - 1), 0, 1) : 0;

  return {
    sun,
    normal,
    cosTheta,
    incidenceDeg,
    airMass,
    dni,
    dhi,
    ghi,
    gtBeam,
    gtDiffuse,
    gtGround,
    gtTotal,
    kTauAlpha
  };
}

/**
 * Generates sunrise, sunset, solar noon civil times, and 30-min sun path points where U >= 0.
 */
export function computeSunEventsAndArc({ lat, lon, tzOffset, dayOfYear }) {
  const phi = clamp(lat, -66.5, 66.5) * DEG2RAD;
  const delta = solarDeclinationRad(dayOfYear);
  const cosWs = clamp(-Math.tan(phi) * Math.tan(delta), -1, 1);
  const wsDeg = radToDeg(Math.acos(cosWs));

  const sunriseSolar = 12 - wsDeg / 15;
  const sunsetSolar = 12 + wsDeg / 15;
  const sunriseCivil = solarToCivilHours(sunriseSolar, lon, tzOffset, dayOfYear);
  const sunsetCivil = solarToCivilHours(sunsetSolar, lon, tzOffset, dayOfYear);
  const noonCivil = solarToCivilHours(12, lon, tzOffset, dayOfYear);

  const arcPoints = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const solarH = sunriseSolar + (i / steps) * (sunsetSolar - sunriseSolar);
    const civilH = solarToCivilHours(solarH, lon, tzOffset, dayOfYear);
    const pos = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour: civilH });
    const clampedU = Math.max(0, pos.U);
    arcPoints.push({
      civilHour: ((civilH % 24) + 24) % 24,
      ...pos,
      U: clampedU,
      world: enuToWorld(pos.E, pos.N, clampedU, 1)
    });
  }

  return {
    sunriseCivil: ((sunriseCivil % 24) + 24) % 24,
    sunsetCivil: ((sunsetCivil % 24) + 24) % 24,
    noonCivil: ((noonCivil % 24) + 24) % 24,
    dayLengthHours: (2 * wsDeg) / 15,
    arcPoints
  };
}

/**
 * Formats decimal hours (e.g. 13.5) to HH:MM string.
 */
export function formatHoursToClock(hours) {
  const norm = ((hours % 24) + 24) % 24;
  let hh = Math.floor(norm);
  let mm = Math.round((norm - hh) * 60);
  if (mm === 60) {
    hh = (hh + 1) % 24;
    mm = 0;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
