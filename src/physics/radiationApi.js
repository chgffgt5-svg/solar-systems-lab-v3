import { clamp, DEG2RAD, solarDeclinationRad } from './solar.js';
import {
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  DATA_TAGS,
  SYSTEM_DEFAULTS
} from './referenceData.js';

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const KLEIN_REP_DAYS = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];

export const RADIATION_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const RADIATION_CACHE_PREFIX = 'solar_nasa_power_v1_';

const memoryCache = new Map();
const inflightRequests = new Map();

function buildCacheKey(lat, lon) {
  return `${RADIATION_CACHE_PREFIX}${Number(lat).toFixed(2)}_${Number(lon).toFixed(2)}`;
}

function safeStorageGet(key) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearRadiationCache() {
  memoryCache.clear();
  inflightRequests.clear();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(RADIATION_CACHE_PREFIX)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Integrates daily extraterrestrial / clear-sky curve ratios and horizontal beam sum
 * for a representative day at a given latitude.
 */
function buildRepresentativeDaySteps(latDeg, doy, dt = 0.5) {
  const phi = clamp(latDeg, -66.5, 66.5) * DEG2RAD;
  const dec = solarDeclinationRad(doy);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);

  const steps = [];
  let wDniSum = 0;
  let wDhiSum = 0;

  for (let h = 0.25; h < 24; h += dt) {
    const om = (h - 12) * 15 * DEG2RAD;
    const sinOm = Math.sin(om);
    const cosOm = Math.cos(om);
    const sinA = sinPhi * sinDec + cosPhi * cosDec * cosOm;
    if (sinA <= 0.02) continue;

    const E = -cosDec * sinOm;
    const N = sinDec * cosPhi - cosDec * sinPhi * cosOm;
    const U = sinA;
    const altDeg = Math.asin(clamp(sinA, 0.01, 1)) * (180 / Math.PI);
    const am = 1 / (sinA + 0.50572 * Math.pow(altDeg + 6.07995, -1.6364));
    const tauB = Math.max(0.02, 0.13 + 0.74 * Math.exp(-0.357 * Math.pow(am, 0.678)));
    const wDni = tauB;
    const wDhi = sinA;
    wDniSum += wDni * dt;
    wDhiSum += wDhi * dt;

    steps.push({ E, N, U, sinA, cosOm, cosDec, wDni, wDhi });
  }
  return { steps, wDniSum, wDhiSum, dt };
}

/**
 * Astronomical clear-sky climatology fallback when offline / unreachable.
 * Explicitly flagged with isEstimate: true and dataTag: DATA_TAGS.ESTIMATE.
 */
export function buildClearSkyFallbackClimatology(lat = 32.852, lon = 13.2196, { windMs = 2.8, tAmbBase = null, cloudFactor = 0.85 } = {}) {
  const absLat = Math.abs(Number(lat) || 0);
  const baseTemp = tAmbBase != null ? Number(tAmbBase) : clamp(29.5 - absLat * 0.42, 6, 30);
  const cf = clamp(Number(cloudFactor) || 0.85, 0.35, 1.0);
  const ghi = [];
  const dni = [];
  const t2m = [];
  const ws10m = [];

  for (let m = 0; m < 12; m++) {
    const doy = KLEIN_REP_DAYS[m];
    const { steps, dt } = buildRepresentativeDaySteps(lat, doy, 0.5);
    let clearGhiDay = 0;
    let clearDniDay = 0;
    for (const st of steps) {
      const am = 1 / (st.sinA + 0.50572 * Math.pow(Math.asin(st.sinA) * (180 / Math.PI) + 6.07995, -1.6364));
      const tauB = clamp(0.13 + 0.74 * Math.exp(-0.357 * Math.pow(am, 0.678)), 0.02, 0.78);
      const dniH = 1.361 * tauB * Math.pow(cf, 1.25);
      const dhiH = 1.361 * 0.14 * st.sinA * (0.45 + 0.55 * (1 - cf * 0.35));
      clearDniDay += dniH * dt;
      clearGhiDay += (dniH * st.sinA + dhiH) * dt;
    }
    const seasonAngle = ((m - 6) / 12) * Math.PI * 2 * (lat >= 0 ? 1 : -1);
    const ampTemp = clamp(4 + absLat * 0.18, 2, 12);
    ghi.push(Number(clamp(clearGhiDay, 0.6, 8.8).toFixed(2)));
    dni.push(Number(clamp(clearDniDay, 0.4, 9.8).toFixed(2)));
    t2m.push(Number(clamp(baseTemp + Math.cos(seasonAngle) * ampTemp, -5, 42).toFixed(1)));
    ws10m.push(Number(clamp(windMs, 0.5, 12).toFixed(1)));
  }

  return computeAnnualRadiationSummary({
    lat: Number(lat) || 0,
    lon: Number(lon) || 0,
    ghi,
    dni,
    t2m,
    ws10m,
    source: 'تقدير فلكي محلي (تعذر الاتصال ببيانات الأقمار الصناعية NASA POWER)',
    sourceDate: 'محلي',
    dataTag: DATA_TAGS.ESTIMATE,
    isEstimate: true,
    offlineWarning: true
  });
}

export function computeAnnualRadiationSummary({
  lat,
  lon,
  ghi = [],
  dni = [],
  t2m = [],
  ws10m = [],
  source = 'NASA POWER Climatology (CERES/MERRA-2)',
  sourceDate = '2001–2020 Climatology',
  dataTag = DATA_TAGS.REAL_DATA,
  isEstimate = false,
  offlineWarning = false,
  fetchedAt = null
}) {
  let annualGhi = 0;
  let annualDni = 0;
  let annualBeamHoriz = 0;
  let tSum = 0;
  let wSum = 0;

  for (let m = 0; m < 12; m++) {
    const days = DAYS_IN_MONTH[m];
    const ghiM = Math.max(0.1, Number(ghi[m]) || 4.0);
    const dniM = Math.max(0.05, Number(dni[m]) || 4.0);
    annualGhi += ghiM * days;
    annualDni += dniM * days;

    // Derive physical horizontal beam share using representative solar elevation weighting
    const { steps, wDniSum, dt } = buildRepresentativeDaySteps(lat, KLEIN_REP_DAYS[m], 0.5);
    let bhDay = 0;
    if (steps.length && wDniSum > 0) {
      for (const st of steps) {
        bhDay += ((dniM * st.wDni) / wDniSum) * st.sinA * dt;
      }
      bhDay = Math.min(bhDay, 0.94 * ghiM);
    }
    annualBeamHoriz += bhDay * days;
    tSum += Number(t2m[m] ?? 22);
    wSum += Number(ws10m[m] ?? 3);
  }

  const pshDay = Number((annualGhi / 365).toFixed(2));
  const dniSharePct = Math.round(clamp((annualBeamHoriz / Math.max(1, annualGhi)) * 100, 12, 88));

  return {
    lat: Number(lat),
    lon: Number(lon),
    ghi,
    dni,
    t2m,
    ws10m,
    annualGhiKwhM2: Math.round(annualGhi),
    annualDniKwhM2: Math.round(annualDni),
    annualBeamHorizKwhM2: Math.round(annualBeamHoriz),
    pshDay,
    dniSharePct,
    meanTempC: Number((tSum / 12).toFixed(1)),
    meanWindMs: Number((wSum / 12).toFixed(1)),
    source,
    sourceDate,
    url: 'https://power.larc.nasa.gov/',
    dataTag,
    isEstimate,
    offlineWarning,
    fetchedAt: fetchedAt || Date.now()
  };
}

/**
 * Fetches 12-month GHI, DNI, T2M, WS10M from NASA POWER Climatology API (CORS: *).
 * Uses 30-day localStorage cache and in-flight deduplication; falls back cleanly with ESTIMATE tag when offline.
 */
export async function fetchMonthlyRadiation(lat = 32.852, lon = 13.2196, { forceRefresh = false, fetchImpl = null } = {}) {
  const cleanLat = Number(clamp(Number(lat) || 0, -89.5, 89.5).toFixed(4));
  const cleanLon = Number(clamp(Number(lon) || 0, -180, 180).toFixed(4));
  const key = buildCacheKey(cleanLat, cleanLon);
  const now = Date.now();

  if (!forceRefresh) {
    const memHit = memoryCache.get(key);
    if (memHit && now - memHit.fetchedAt < RADIATION_CACHE_TTL_MS) {
      return memHit;
    }
    const diskHit = safeStorageGet(key);
    if (diskHit && diskHit.fetchedAt && now - diskHit.fetchedAt < RADIATION_CACHE_TTL_MS && Array.isArray(diskHit.ghi) && diskHit.ghi.length === 12) {
      memoryCache.set(key, diskHit);
      return diskHit;
    }
  }

  if (!forceRefresh && inflightRequests.has(key)) {
    return inflightRequests.get(key);
  }

  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) {
    return buildClearSkyFallbackClimatology(cleanLat, cleanLon);
  }

  const promise = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 9000) : null;
    try {
      const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN,ALLSKY_SFC_SW_DNI,T2M,WS10M&community=RE&longitude=${cleanLon}&latitude=${cleanLat}&format=JSON`;
      const resp = await doFetch(url, controller ? { signal: controller.signal } : undefined);
      if (!resp.ok) throw new Error(`NASA POWER HTTP ${resp.status}`);
      const json = await resp.json();
      const param = json?.properties?.parameter;
      if (!param?.ALLSKY_SFC_SW_DWN || !param?.ALLSKY_SFC_SW_DNI) {
        throw new Error('NASA POWER malformed payload');
      }

      const valid = (v, fallback) => (Number.isFinite(v) && v > -900 ? Number(v) : fallback);
      const ghi = MONTH_KEYS.map((m) => Math.max(0.1, valid(param.ALLSKY_SFC_SW_DWN[m], 4.0)));
      const dni = MONTH_KEYS.map((m) => Math.max(0.05, valid(param.ALLSKY_SFC_SW_DNI[m], 4.0)));
      const t2m = MONTH_KEYS.map((m) => valid(param.T2M?.[m], 22.0));
      const ws10m = MONTH_KEYS.map((m) => Math.max(0.5, valid(param.WS10M?.[m], 3.0)));

      const summary = computeAnnualRadiationSummary({
        lat: cleanLat,
        lon: cleanLon,
        ghi,
        dni,
        t2m,
        ws10m,
        source: 'NASA POWER Climatology (CERES/MERRA-2)',
        sourceDate: json?.header?.title ? '2001–2020 Climatology' : '2001–2020',
        dataTag: DATA_TAGS.REAL_DATA,
        isEstimate: false,
        offlineWarning: false,
        fetchedAt: Date.now()
      });

      memoryCache.set(key, summary);
      safeStorageSet(key, summary);
      return summary;
    } catch {
      return buildClearSkyFallbackClimatology(cleanLat, cleanLon);
    } finally {
      if (timer) clearTimeout(timer);
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, promise);
  return promise;
}

/**
 * Huld et al. (2011) crystalline-Silicon relative efficiency model (matches PVGIS reference).
 */
export function huldRelativeEfficiency(gEffKwM2, tCellC) {
  if (gEffKwM2 < 0.005) return 0;
  const tp = tCellC - 25;
  const lnG = Math.log(gEffKwM2);
  const rel =
    1 +
    -0.017237 * lnG +
    -0.040465 * lnG * lnG +
    tp * (-0.004702 + 0.000149 * lnG + 0.000170 * lnG * lnG) +
    -0.000005 * tp * tp;
  return clamp(rel, 0.4, 1.12);
}

/**
 * 12-Month PV Yield Integrator (Hay-Davies transposition + Martin-Ruiz angular loss + Faiman thermal + Huld efficiency).
 */
export function simulateAnnualPvYield({
  lat = 32.852,
  tiltDeg = 28,
  azimuthDeg = 180,
  monthly = null,
  kWp = 1,
  systemLoss = SYSTEM_DEFAULTS.pvSystemLoss,
  safPct = 100,
  gammaPmp = -0.0029,
  useHuldModel = true
}) {
  const rad = monthly && Array.isArray(monthly.ghi) ? monthly : buildClearSkyFallbackClimatology(lat);
  const phi = clamp(lat, -66.5, 66.5) * DEG2RAD;
  const beta = clamp(tiltDeg, 0, 85) * DEG2RAD;
  const gamC = azimuthDeg * DEG2RAD;
  const nE = Math.sin(beta) * Math.sin(gamC);
  const nN = Math.sin(beta) * Math.cos(gamC);
  const nU = Math.cos(beta);
  const safFactor = clamp(Number(safPct) || 100, 0, 100) / 100;
  const lossFactor = 1 - clamp(Number(systemLoss) ?? SYSTEM_DEFAULTS.pvSystemLoss, 0.02, 0.45);
  const ar = 0.16; // Martin & Ruiz (2001) angular loss coefficient used by PVGIS

  let totalSpecificKwh = 0;
  let totalPoaKwhM2 = 0;
  const monthlyKwhPerKwp = [];

  for (let m = 0; m < 12; m++) {
    const doy = KLEIN_REP_DAYS[m];
    const ghiM = Math.max(0.1, rad.ghi[m]);
    const dniM = Math.max(0.05, rad.dni[m]);
    const tAmb = Number(rad.t2m?.[m] ?? 22);
    const wind = Math.max(0.5, Number(rad.ws10m?.[m] ?? 3.0));
    const { steps, wDniSum, wDhiSum, dt } = buildRepresentativeDaySteps(phi / DEG2RAD, doy, 0.5);

    if (!steps.length || wDniSum <= 0 || wDhiSum <= 0) {
      monthlyKwhPerKwp.push(0);
      continue;
    }

    let bhRaw = 0;
    for (const st of steps) {
      bhRaw += ((dniM * st.wDni) / wDniSum) * st.sinA * dt;
    }
    const dniScale = bhRaw > 0.94 * ghiM ? (0.94 * ghiM) / bhRaw : 1;
    const dhiM = Math.max(0, ghiM - bhRaw * dniScale);

    let dayKwh = 0;
    let dayPoa = 0;
    for (const st of steps) {
      const cosTheta = Math.max(0, st.E * nE + st.N * nN + st.U * nU);
      const dniH = ((dniM * st.wDni) / wDniSum) * dniScale; // kW/m²
      const dhiH = (dhiM * st.wDhi) / wDhiSum;               // kW/m²
      const ghiH = dniH * st.sinA + dhiH;

      const ai = clamp(dniH / 1.361, 0, 0.85);
      const rb = Math.min(4.5, cosTheta / Math.max(0.087, st.sinA));
      const gbt = dniH * cosTheta;
      const gdt = dhiH * (ai * rb + (1 - ai) * ((1 + Math.cos(beta)) / 2));
      const grt = ghiH * SYSTEM_DEFAULTS.groundAlbedo * ((1 - Math.cos(beta)) / 2);

      const iamB =
        cosTheta > 0.05
          ? clamp(1 - (Math.exp(-cosTheta / ar) - Math.exp(-1 / ar)) / (1 - Math.exp(-1 / ar)), 0, 1)
          : 0;
      const gEff = gbt * iamB + (gdt + grt) * 0.955;
      const gPoa = gbt + gdt + grt;
      const tCell = tAmb + (gPoa * 1000) / (25.0 + 6.84 * wind);

      const relEff = useHuldModel
        ? huldRelativeEfficiency(gEff, tCell)
        : clamp(1 + gammaPmp * (tCell - 25), 0.55, 1.08);

      dayKwh += gEff * relEff * lossFactor * dt;
      dayPoa += gPoa * dt;
    }

    const monthSpec = dayKwh * DAYS_IN_MONTH[m] * safFactor;
    monthlyKwhPerKwp.push(Number((monthSpec * kWp).toFixed(1)));
    totalSpecificKwh += monthSpec;
    totalPoaKwhM2 += dayPoa * DAYS_IN_MONTH[m];
  }

  return {
    annualKwh: Math.round(totalSpecificKwh * kWp),
    specificYieldKwhPerKwp: Number(totalSpecificKwh.toFixed(1)),
    annualPoaKwhM2: Math.round(totalPoaKwhM2),
    performanceRatio: totalPoaKwhM2 > 0 ? Number(((totalSpecificKwh / totalPoaKwhM2) * 100).toFixed(1)) : 0,
    monthlyKwh: monthlyKwhPerKwp,
    source: rad.source,
    sourceDate: rad.sourceDate,
    dataTag: rad.dataTag,
    isEstimate: !!rad.isEstimate
  };
}

/**
 * 12-Month Flat-Plate Thermal Collector Yield Integrator (ISO 9806 steady-state curve).
 */
export function simulateAnnualFpcYield({
  lat = 32.852,
  tiltDeg = 28,
  azimuthDeg = 180,
  monthly = null,
  apertureAreaM2 = COMMERCIAL_FPC_COLLECTOR.apertureAreaM2,
  count = 1,
  collector = COMMERCIAL_FPC_COLLECTOR,
  tInletC = 20,
  tTargetC = 55,
  safPct = 100
}) {
  const rad = monthly && Array.isArray(monthly.ghi) ? monthly : buildClearSkyFallbackClimatology(lat);
  const phi = clamp(lat, -66.5, 66.5) * DEG2RAD;
  const beta = clamp(tiltDeg, 0, 85) * DEG2RAD;
  const gamC = azimuthDeg * DEG2RAD;
  const nE = Math.sin(beta) * Math.sin(gamC);
  const nN = Math.sin(beta) * Math.cos(gamC);
  const nU = Math.cos(beta);
  const totalAperture = Math.max(0.5, Number(apertureAreaM2) || collector.apertureAreaM2) * Math.max(1, Number(count) || 1);
  const safFactor = clamp(Number(safPct) || 100, 0, 100) / 100;
  const tMeanFluidC = (Number(tInletC) + Number(tTargetC)) * 0.5;

  let annualKwhPerM2 = 0;
  for (let m = 0; m < 12; m++) {
    const doy = KLEIN_REP_DAYS[m];
    const ghiM = Math.max(0.1, rad.ghi[m]);
    const dniM = Math.max(0.05, rad.dni[m]);
    const tAmb = Number(rad.t2m?.[m] ?? 22);
    const { steps, wDniSum, wDhiSum, dt } = buildRepresentativeDaySteps(phi / DEG2RAD, doy, 0.5);
    if (!steps.length || wDniSum <= 0 || wDhiSum <= 0) continue;

    let bhRaw = 0;
    for (const st of steps) bhRaw += ((dniM * st.wDni) / wDniSum) * st.sinA * dt;
    const dniScale = bhRaw > 0.94 * ghiM ? (0.94 * ghiM) / bhRaw : 1;
    const dhiM = Math.max(0, ghiM - bhRaw * dniScale);

    let dayKwhM2 = 0;
    for (const st of steps) {
      const cosTheta = Math.max(0, st.E * nE + st.N * nN + st.U * nU);
      const dniH = ((dniM * st.wDni) / wDniSum) * dniScale;
      const dhiH = (dhiM * st.wDhi) / wDhiSum;
      const ghiH = dniH * st.sinA + dhiH;
      const ai = clamp(dniH / 1.361, 0, 0.85);
      const rb = Math.min(4.5, cosTheta / Math.max(0.087, st.sinA));
      const gbt = dniH * cosTheta;
      const gdt = dhiH * (ai * rb + (1 - ai) * ((1 + Math.cos(beta)) / 2));
      const grt = ghiH * SYSTEM_DEFAULTS.groundAlbedo * ((1 - Math.cos(beta)) / 2);
      const gPoaWm2 = (gbt + gdt + grt) * 1000;
      if (gPoaWm2 < 45) continue;

      const kIam = cosTheta > 0.1 ? clamp(1 - 0.14 * (1 / cosTheta - 1), 0.25, 1) : 0.25;
      const dT = tMeanFluidC - tAmb;
      const eta = clamp(
        collector.eta0 * kIam - (collector.a1 * dT) / gPoaWm2 - (collector.a2 * dT * Math.abs(dT)) / gPoaWm2,
        0,
        collector.eta0
      );
      const qWm2 = gPoaWm2 * eta * 0.93; // 7% piping/tank distribution loss
      dayKwhM2 += (qWm2 / 1000) * dt;
    }
    annualKwhPerM2 += dayKwhM2 * DAYS_IN_MONTH[m] * safFactor;
  }

  return {
    annualKwhTh: Math.round(annualKwhPerM2 * totalAperture),
    specificYieldKwhM2: Math.round(annualKwhPerM2),
    totalApertureM2: Number(totalAperture.toFixed(2)),
    source: rad.source,
    sourceDate: rad.sourceDate,
    dataTag: rad.dataTag,
    isEstimate: !!rad.isEstimate
  };
}

/**
 * 12-Month Parabolic Trough Concentrator Yield Integrator (Single-Axis N-S Tracking + ISO 9806 DNI-only curve).
 */
export function simulateAnnualPtcYield({
  lat = 32.852,
  monthly = null,
  apertureAreaM2 = COMMERCIAL_PTC_COLLECTOR.apertureAreaM2,
  count = 1,
  collector = COMMERCIAL_PTC_COLLECTOR,
  tOperatingC = 130,
  safPct = 100
}) {
  const rad = monthly && Array.isArray(monthly.ghi) ? monthly : buildClearSkyFallbackClimatology(lat);
  const phi = clamp(lat, -66.5, 66.5) * DEG2RAD;
  const totalAperture = Math.max(1, Number(apertureAreaM2) || collector.apertureAreaM2) * Math.max(1, Number(count) || 1);
  const safFactor = clamp(Number(safPct) || 100, 0, 100) / 100;

  let annualKwhPerM2 = 0;
  for (let m = 0; m < 12; m++) {
    const doy = KLEIN_REP_DAYS[m];
    const ghiM = Math.max(0.1, rad.ghi[m]);
    const dniM = Math.max(0.05, rad.dni[m]);
    const tAmb = Number(rad.t2m?.[m] ?? 22);
    const { steps, wDniSum, dt } = buildRepresentativeDaySteps(phi / DEG2RAD, doy, 0.5);
    if (!steps.length || wDniSum <= 0) continue;

    let bhRaw = 0;
    for (const st of steps) bhRaw += ((dniM * st.wDni) / wDniSum) * st.sinA * dt;
    const dniScale = bhRaw > 0.94 * ghiM ? (0.94 * ghiM) / bhRaw : 1;

    let dayKwhM2 = 0;
    for (const st of steps) {
      const dniH = ((dniM * st.wDni) / wDniSum) * dniScale;
      const dniWm2 = dniH * 1000;
      if (dniWm2 < 150) continue; // Focusing threshold

      // Horizontal N-S axis E-W tracking incidence cosine: sqrt(E^2 + U^2)
      const cosThetaTrk = clamp(Math.hypot(st.E, st.U), 0, 1);
      const thetaDeg = Math.acos(cosThetaTrk) * (180 / Math.PI);
      // Longitudinal end-loss + IAM approximation for linear parabolic trough
      const iam = clamp(cosThetaTrk * (1 - 0.00088 * thetaDeg - 0.000053 * thetaDeg * thetaDeg), 0, 1);
      const dT = Math.max(0, Number(tOperatingC) - tAmb);
      const eta = clamp(
        collector.eta0 * iam - (collector.a1 * dT) / dniWm2 - (collector.a2 * dT * dT) / dniWm2,
        0,
        collector.eta0
      );
      const qWm2 = dniWm2 * eta * 0.92; // 8% loop piping & header thermal loss
      dayKwhM2 += (qWm2 / 1000) * dt;
    }
    annualKwhPerM2 += dayKwhM2 * DAYS_IN_MONTH[m] * safFactor;
  }

  return {
    annualKwhTh: Math.round(annualKwhPerM2 * totalAperture),
    specificYieldKwhM2: Math.round(annualKwhPerM2),
    totalApertureM2: Number(totalAperture.toFixed(2)),
    source: rad.source,
    sourceDate: rad.sourceDate,
    dataTag: rad.dataTag,
    isEstimate: !!rad.isEstimate
  };
}
