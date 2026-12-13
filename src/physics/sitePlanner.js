import { annualOptimalTilt, clamp, degToRad, radToDeg } from './solar.js';
import {
  CAPEX_BENCHMARKS,
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  DATA_TAGS,
  ENERGY_NEEDS,
  ENERGY_TARIFF_PROFILES,
  FACILITY_TYPES,
  PTC_QUALIFICATION,
  SYSTEM_DEFAULTS,
  getCommercialPvModule,
  getTariffProfile,
  sanitizeFuelPriceUsd,
  sanitizeTariffUsd
} from './referenceData.js';
import {
  buildClearSkyFallbackClimatology,
  simulateAnnualFpcYield,
  simulateAnnualPtcYield,
  simulateAnnualPvYield
} from './radiationApi.js';
import { computeRoofLayoutScenarios } from './roofLayout.js';

export const TILE_SIZE = 256;
export const MAX_MERCATOR_LAT = 85.05112878;
const EARTH_RADIUS_M = 6378137;

/**
 * Convert geographic latitude/longitude to Web Mercator (EPSG:3857) pixel coordinates at a zoom level.
 */
export function latLonToWorldPx(lat, lon, zoom = 18) {
  const clampedLat = clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT);
  const clampedLon = clamp(lon, -180, 180);
  const worldSize = TILE_SIZE * Math.pow(2, zoom);
  const x = ((clampedLon + 180) / 360) * worldSize;
  const sinLat = Math.sin(degToRad(clampedLat));
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize;
  return { x, y };
}

/**
 * Convert Web Mercator pixel coordinates back to latitude/longitude.
 */
export function worldPxToLatLon(px, py, zoom = 18) {
  const worldSize = TILE_SIZE * Math.pow(2, zoom);
  const wrappedX = ((px % worldSize) + worldSize) % worldSize;
  const lon = (wrappedX / worldSize) * 360 - 180;
  const clampedY = clamp(py, 0, worldSize);
  const n = Math.PI - (2 * Math.PI * clampedY) / worldSize;
  const lat = radToDeg(Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  return {
    lat: clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT),
    lon: clamp(lon, -180, 180)
  };
}

/**
 * Ground resolution (meters per CSS pixel) at a given latitude & zoom level.
 */
export function metersPerPixelAtLat(lat, zoom = 18) {
  return (156543.03392 * Math.cos(degToRad(clamp(lat, -85, 85)))) / Math.pow(2, zoom);
}

/**
 * Local East/North offset in meters relative to (originLat, originLon).
 */
export function latLonToLocalMeters(lat, lon, originLat, originLon) {
  const cosLat = Math.max(0.1, Math.cos(degToRad(originLat)));
  const dxEastM = degToRad(lon - originLon) * EARTH_RADIUS_M * cosLat;
  const dyNorthM = degToRad(lat - originLat) * EARTH_RADIUS_M;
  return { dxEastM, dyNorthM };
}

/**
 * Convert local East/North offset in meters back to latitude/longitude.
 */
export function localMetersToLatLon(dxEastM, dyNorthM, originLat, originLon) {
  const cosLat = Math.max(0.1, Math.cos(degToRad(originLat)));
  const lat = originLat + radToDeg(dyNorthM / EARTH_RADIUS_M);
  const lon = originLon + radToDeg(dxEastM / (EARTH_RADIUS_M * cosLat));
  return {
    lat: clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT),
    lon: clamp(lon, -180, 180)
  };
}

/**
 * Generate a rectangular roof polygon centered at (lat, lon) with lengthM x widthM.
 */
export function createDefaultRoofRectangle(lat, lon, lengthM = 14, widthM = 10, azimuthDeg = null) {
  const optAz = lat >= 0 ? 180 : 0;
  const az = azimuthDeg == null ? optAz : azimuthDeg;
  const rotRad = degToRad(az - optAz);
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const hx = clamp(lengthM, 4, 250) * 0.5;
  const hy = clamp(widthM, 4, 250) * 0.5;

  const corners = [
    { x: -hx, y: hy },
    { x: hx, y: hy },
    { x: hx, y: -hy },
    { x: -hx, y: -hy }
  ];

  return corners.map((c) => {
    const rx = c.x * cosR + c.y * sinR;
    const ry = -c.x * sinR + c.y * cosR;
    return localMetersToLatLon(rx, ry, lat, lon);
  });
}

/**
 * Compute Shoelace rooftop area, usable area, bounding dimensions, edges, and equator-facing azimuth.
 */
export function computeRoofPolygonMetrics(points = [], refLat = null, utilizationRatio = null) {
  if (!Array.isArray(points) || points.length < 3) {
    return {
      valid: false,
      vertexCount: Array.isArray(points) ? points.length : 0,
      centroidLat: refLat ?? 30,
      centroidLon: 31,
      areaM2: 0,
      usableAreaM2: 0,
      perimeterM: 0,
      lengthM: 0,
      widthM: 0,
      maxDimM: 0,
      minDimM: 0,
      roofAzimuthDeg: (refLat ?? 30) >= 0 ? 180 : 0,
      edges: [],
      localVertices: []
    };
  }

  const n = points.length;
  const centroidLat = points.reduce((s, p) => s + p.lat, 0) / n;
  const centroidLon = points.reduce((s, p) => s + p.lon, 0) / n;
  const localVertices = points.map((p) => {
    const { dxEastM, dyNorthM } = latLonToLocalMeters(p.lat, p.lon, centroidLat, centroidLon);
    return { x: dxEastM, y: dyNorthM };
  });

  // Shoelace formula
  let signedSum = 0;
  let perimeterM = 0;
  const edges = [];
  let longestLen = -1;
  let longestVec = { x: 1, y: 0 };

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = localVertices[i];
    const b = localVertices[j];
    signedSum += a.x * b.y - b.x * a.y;

    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const edgeLen = Math.hypot(ex, ey);
    perimeterM += edgeLen;

    edges.push({
      index: i,
      lengthM: edgeLen,
      a: points[i],
      b: points[j],
      midLat: (points[i].lat + points[j].lat) * 0.5,
      midLon: (points[i].lon + points[j].lon) * 0.5
    });

    if (edgeLen > longestLen) {
      longestLen = edgeLen;
      longestVec = { x: ex, y: ey };
    }
  }

  const areaM2 = Math.abs(signedSum) * 0.5;

  // Compute oriented bounding dimensions along longest edge axis
  const normBase = Math.max(1e-6, Math.hypot(longestVec.x, longestVec.y));
  const ux = longestVec.x / normBase;
  const uy = longestVec.y / normBase;
  let vx = -uy;
  let vy = ux;

  // Project vertices onto u & v axes
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const pt of localVertices) {
    const pu = pt.x * ux + pt.y * uy;
    const pv = pt.x * vx + pt.y * vy;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  const spanU = maxU - minU;
  const spanV = maxV - minV;
  const lengthM = Math.max(spanU, spanV);
  const widthM = Math.min(spanU, spanV);

  // Geometric usable area from perimeter safety edge (0.5-0.9m) + maintenance corridor (0.8m if >= 120m²)
  const marginM = areaM2 >= 200 ? 0.9 : areaM2 >= 100 ? 0.7 : 0.5;
  const walkwayM = areaM2 >= 120 ? 0.8 : 0;
  const innerL = Math.max(1.5, lengthM - 2 * marginM);
  const innerW = Math.max(1.5, widthM - 2 * marginM - walkwayM);
  const geomUsableM2 = Math.min(areaM2 * 0.94, innerL * innerW);
  const usableAreaM2 =
    utilizationRatio != null && Number.isFinite(utilizationRatio)
      ? areaM2 * clamp(utilizationRatio, 0.45, 0.94)
      : Number(geomUsableM2.toFixed(1));

  // Determine equator-facing azimuth perpendicular to the major roof axis
  const hemLat = refLat ?? centroidLat;
  let fx = spanU >= spanV ? vx : ux;
  let fy = spanU >= spanV ? vy : uy;
  if (hemLat >= 0 && fy > 0) {
    fx = -fx;
    fy = -fy;
  } else if (hemLat < 0 && fy < 0) {
    fx = -fx;
    fy = -fy;
  }
  const roofAzimuthDeg = Math.round(((radToDeg(Math.atan2(fx, fy)) % 360) + 360) % 360);

  return {
    valid: areaM2 >= 4,
    vertexCount: n,
    centroidLat,
    centroidLon,
    areaM2,
    usableAreaM2,
    perimeterM,
    lengthM,
    widthM,
    maxDimM: lengthM,
    minDimM: widthM,
    roofAzimuthDeg,
    edges,
    localVertices
  };
}

/**
 * Convert a neighbor building map pin into physical Shading Studio obstacle metrics.
 */
export function computeObstacleFromMapPin({
  roofLat,
  roofLon,
  obsLat,
  obsLon,
  roofHeightM = 9,
  obstacleHeightM = 15
}) {
  const { dxEastM, dyNorthM } = latLonToLocalMeters(obsLat, obsLon, roofLat, roofLon);
  const rawDistM = Math.hypot(dxEastM, dyNorthM);
  const distanceM = clamp(rawDistM, 2.5, 250);
  const azimuthDeg = Math.round(((radToDeg(Math.atan2(dxEastM, dyNorthM)) % 360) + 360) % 360);
  const relHeightM = Math.max(0, Number((obstacleHeightM - roofHeightM).toFixed(2)));
  const horizonElevDeg = Number(radToDeg(Math.atan2(relHeightM, Math.max(1, distanceM))).toFixed(1));

  // Map cleanly onto Shading Studio 3D stage (capped at 20m radius while keeping elevation angle exact)
  const shadingDistM = clamp(distanceM, 2.8, 20);
  const anglePreservedHeight = Math.tan(degToRad(horizonElevDeg)) * shadingDistM + 0.85;
  const shadingHeightM = relHeightM <= 0.4
    ? 0.8
    : Number(clamp(distanceM <= 20 ? relHeightM : anglePreservedHeight, 1.0, 22).toFixed(2));

  return {
    obsLat,
    obsLon,
    dxEastM,
    dyNorthM,
    distanceM: Number(distanceM.toFixed(1)),
    azimuthDeg,
    roofHeightM,
    obstacleHeightM,
    relHeightM,
    horizonElevDeg,
    shadingDistM: Number(shadingDistM.toFixed(1)),
    shadingHeightM,
    hasShadowImpact: relHeightM > 0.4 && horizonElevDeg >= 3
  };
}

/**
 * 4 Built-In Libya Engineering Showcase Sites (University, Residential, Commercial & Sahara Industrial).
 */
export const ROOF_MAP_PRESETS = {
  engineering_tripoli: {
    id: 'engineering_tripoli',
    label: 'كلية الهندسة — جامعة طرابلس',
    shortLabel: 'كلية الهندسة',
    facilityType: 'educational',
    energyNeed: 'electricity_dhw',
    targetTempC: 55,
    lat: 32.8520,
    lon: 13.2196,
    tzOffset: 2,
    zoom: 18,
    lengthM: 22,
    widthM: 12,
    roofHeightM: 12,
    obstacleHeightM: 18,
    hasObstacle: true,
    obsOffsetEastM: 9.5,
    obsOffsetNorthM: -11.5,
    fallbackClimate: { tAmb: 27, cloudFactor: 0.96, windSpeed: 3.2, source: 'offline-profile' }
  },
  tripoli_home: {
    id: 'tripoli_home',
    label: 'طرابلس — منزل سكني',
    shortLabel: 'طرابلس',
    facilityType: 'residential',
    energyNeed: 'electricity_dhw',
    targetTempC: 55,
    lat: 32.8872,
    lon: 13.1913,
    tzOffset: 2,
    zoom: 18,
    lengthM: 14,
    widthM: 10,
    roofHeightM: 9,
    obstacleHeightM: 16,
    hasObstacle: true,
    obsOffsetEastM: 7.5,
    obsOffsetNorthM: -8.5,
    fallbackClimate: { tAmb: 27, cloudFactor: 0.96, windSpeed: 3.1, source: 'offline-profile' }
  },
  benghazi_commercial: {
    id: 'benghazi_commercial',
    label: 'بنغازي — مبنى تجاري',
    shortLabel: 'بنغازي',
    facilityType: 'commercial',
    energyNeed: 'electricity',
    targetTempC: 50,
    lat: 32.1194,
    lon: 20.0868,
    tzOffset: 2,
    zoom: 18,
    lengthM: 18,
    widthM: 10,
    roofHeightM: 14,
    obstacleHeightM: 14,
    hasObstacle: false,
    obsOffsetEastM: 14,
    obsOffsetNorthM: -10,
    fallbackClimate: { tAmb: 28, cloudFactor: 0.95, windSpeed: 3.8, source: 'offline-profile' }
  },
  sebha_industrial: {
    id: 'sebha_industrial',
    label: 'سبها — مجمع صناعي',
    shortLabel: 'سبها (صناعي)',
    facilityType: 'industrial',
    energyNeed: 'industrial_heat',
    targetTempC: 140,
    lat: 27.0377,
    lon: 14.4283,
    tzOffset: 2,
    zoom: 17,
    lengthM: 32,
    widthM: 18,
    roofHeightM: 11,
    obstacleHeightM: 11,
    hasObstacle: false,
    obsOffsetEastM: 22,
    obsOffsetNorthM: 0,
    fallbackClimate: { tAmb: 34, cloudFactor: 1.0, windSpeed: 3.4, source: 'offline-profile' }
  }
};

export function buildPresetSiteRoof(presetId = 'engineering_tripoli') {
  const preset = ROOF_MAP_PRESETS[presetId] || ROOF_MAP_PRESETS.engineering_tripoli;
  const points = createDefaultRoofRectangle(preset.lat, preset.lon, preset.lengthM, preset.widthM);
  const metrics = computeRoofPolygonMetrics(points, preset.lat);

  let obstaclePin = null;
  let obstacleMetrics = null;
  if (preset.hasObstacle) {
    obstaclePin = localMetersToLatLon(preset.obsOffsetEastM, preset.obsOffsetNorthM, preset.lat, preset.lon);
    obstacleMetrics = computeObstacleFromMapPin({
      roofLat: preset.lat,
      roofLon: preset.lon,
      obsLat: obstaclePin.lat,
      obsLon: obstaclePin.lon,
      roofHeightM: preset.roofHeightM,
      obstacleHeightM: preset.obstacleHeightM
    });
  }

  return {
    presetId: preset.id,
    label: preset.label,
    facilityType: preset.facilityType,
    energyNeed: preset.energyNeed,
    targetTempC: preset.targetTempC,
    lat: preset.lat,
    lon: preset.lon,
    tzOffset: preset.tzOffset,
    zoom: preset.zoom,
    points,
    metrics,
    roofHeightM: preset.roofHeightM,
    obstacleHeightM: preset.obstacleHeightM,
    obstaclePin,
    obstacleMetrics,
    climate: { ...preset.fallbackClimate },
    osmBuildingHeightM: null,
    confirmedAt: null
  };
}

/**
 * Fetch live weather climate from Open-Meteo (no API key) with 4s timeout and offline fallback.
 */
export async function fetchSiteClimate(lat, lon, fallback = {}) {
  const safeFallback = {
    ok: false,
    tAmb: fallback.tAmb ?? 27,
    cloudFactor: fallback.cloudFactor ?? 0.94,
    windSpeed: fallback.windSpeed ?? 3.0,
    tzOffset: fallback.tzOffset ?? Math.round(lon / 15),
    cloudCoverPct: Math.round((1 - (fallback.cloudFactor ?? 0.94)) * 180),
    source: fallback.source || 'offline-estimate'
  };

  if (typeof fetch !== 'function') return safeFallback;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(4))}` +
      `&longitude=${encodeURIComponent(lon.toFixed(4))}` +
      `&current=temperature_2m,cloud_cover,wind_speed_10m&timezone=auto`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return safeFallback;
    const data = await res.json();
    const cur = data?.current;
    if (!cur) return safeFallback;

    const cloudCoverPct = clamp(Number(cur.cloud_cover ?? 15), 0, 100);
    const cloudFactor = Number(clamp(1 - (cloudCoverPct / 100) * 0.55, 0.42, 1.0).toFixed(2));
    const tAmb = Number(clamp(Number(cur.temperature_2m ?? safeFallback.tAmb), -10, 52).toFixed(1));
    // Open-Meteo current wind_speed_10m defaults to km/h -> convert to m/s
    const windKmH = Number(cur.wind_speed_10m ?? safeFallback.windSpeed * 3.6);
    const windSpeed = Number(clamp(windKmH / 3.6, 0.4, 18).toFixed(1));
    const tzOffset = typeof data.utc_offset_seconds === 'number'
      ? Math.round(data.utc_offset_seconds / 3600)
      : safeFallback.tzOffset;

    return {
      ok: true,
      tAmb,
      cloudFactor,
      windSpeed,
      tzOffset,
      cloudCoverPct: Math.round(cloudCoverPct),
      source: 'open-meteo-live'
    };
  } catch {
    return safeFallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Query OpenStreetMap Overpass API within 35m for building height / levels tags (no key, 4s timeout).
 */
export async function fetchNearbyBuildingHeight(lat, lon, defaultRoofHeightM = 9) {
  const safeFallback = {
    ok: false,
    roofHeightM: defaultRoofHeightM,
    levels: null,
    buildingName: null,
    source: 'estimated'
  };

  if (typeof fetch !== 'function') return safeFallback;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const query = `[out:json][timeout:4];way["building"](around:35,${lat.toFixed(5)},${lon.toFixed(5)});out tags 5;`;
    const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return safeFallback;
    const json = await res.json();
    const elements = Array.isArray(json?.elements) ? json.elements : [];

    for (const el of elements) {
      const tags = el?.tags || {};
      const parsedHeight = parseFloat(String(tags.height || '').replace(/[^\d.]/g, ''));
      if (Number.isFinite(parsedHeight) && parsedHeight >= 3 && parsedHeight <= 150) {
        return {
          ok: true,
          roofHeightM: Math.round(clamp(parsedHeight, 3, 40)),
          levels: Number(tags['building:levels']) || null,
          buildingName: tags.name || tags.building || null,
          source: 'osm-overpass'
        };
      }
      const levels = parseFloat(tags['building:levels']);
      if (Number.isFinite(levels) && levels >= 1 && levels <= 45) {
        return {
          ok: true,
          roofHeightM: Math.round(clamp(levels * 3.2, 3, 40)),
          levels,
          buildingName: tags.name || tags.building || null,
          source: 'osm-levels'
        };
      }
    }
    return safeFallback;
  } catch {
    return safeFallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalize Arabic text for tolerant search matching (hamza/alef, ta-marbuta, ya, diacritics).
 */
export function normalizeArabic(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[،,;:/\\()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract coordinates from raw "lat, lon" input or Google Maps links (@lat,lon / q=lat,lon / !3dlat!4dlon).
 */
export function parseCoordinatesFromQuery(text = '') {
  const s = String(text || '').trim();
  if (!s) return null;

  const patterns = [
    /@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|query)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
  ];

  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180) {
        return { lat, lon };
      }
    }
  }
  return null;
}

export const LIBYA_PLACES_INDEX = [
  { displayName: 'كلية الهندسة — جامعة طرابلس، الهضبة', lat: 32.8520, lon: 13.2196, zoom: 18, keywords: ['كلية الهندسة', 'الهندسة', 'faculty of engineering', 'engineering tripoli', 'جزيرة الهندسة'] },
  { displayName: 'جامعة طرابلس (الحرم الجامعي الرئيسي)', lat: 32.8548, lon: 13.2215, zoom: 17.5, keywords: ['جامعة طرابلس', 'university of tripoli', 'uot', 'الجامعة'] },
  { displayName: 'الفرناج، طرابلس', lat: 32.8576, lon: 13.2367, zoom: 17, keywords: ['الفرناج', 'farnaj', 'furnaj'] },
  { displayName: 'الهضبة البدري، طرابلس', lat: 32.8495, lon: 13.2125, zoom: 17, keywords: ['الهضبة', 'الهضبة البدري', 'hadba'] },
  { displayName: 'حي الأندلس، طرابلس', lat: 32.8794, lon: 13.1408, zoom: 17, keywords: ['حي الاندلس', 'الاندلس', 'andalus'] },
  { displayName: 'قرقارش، طرابلس', lat: 32.8685, lon: 13.1206, zoom: 17, keywords: ['قرقارش', 'gargaresh', 'gergaresh'] },
  { displayName: 'السياحية، طرابلس', lat: 32.8648, lon: 13.1012, zoom: 17, keywords: ['السياحية', 'siyahiya'] },
  { displayName: 'بن عاشور، طرابلس', lat: 32.8758, lon: 13.1964, zoom: 17, keywords: ['بن عاشور', 'ben ashour', 'bin ashour'] },
  { displayName: 'وسط طرابلس — ميدان الشهداء', lat: 32.8872, lon: 13.1913, zoom: 17, keywords: ['طرابلس', 'tripoli', 'ميدان الشهداء', 'المدينة', 'الظهرة', 'زاوية الدهماني'] },
  { displayName: 'سوق الجمعة، طرابلس', lat: 32.8856, lon: 13.2314, zoom: 17, keywords: ['سوق الجمعة', 'souq al juma', 'suq al juma'] },
  { displayName: 'عرادة، طرابلس', lat: 32.8795, lon: 13.2498, zoom: 17, keywords: ['عرادة', 'arada'] },
  { displayName: 'تاجوراء، طرابلس', lat: 32.8819, lon: 13.3508, zoom: 16.5, keywords: ['تاجوراء', 'tajoura', 'tajura'] },
  { displayName: 'عين زارة، طرابلس', lat: 32.8118, lon: 13.2682, zoom: 16.5, keywords: ['عين زارة', 'ain zara'] },
  { displayName: 'وادي الربيع، عين زارة', lat: 32.7580, lon: 13.2980, zoom: 16, keywords: ['وادي الربيع', 'wadi rabea'] },
  { displayName: 'أبو سليم، طرابلس', lat: 32.8510, lon: 13.1755, zoom: 17, keywords: ['ابو سليم', 'بوسليم', 'abu salim'] },
  { displayName: 'السراج، طرابلس', lat: 32.8384, lon: 13.1120, zoom: 17, keywords: ['السراج', 'serraj', 'sarraj'] },
  { displayName: 'جنزور، غرب طرابلس', lat: 32.8172, lon: 13.0112, zoom: 16.5, keywords: ['جنزور', 'janzour', 'janzur'] },
  { displayName: 'قصر بن غشير', lat: 32.6814, lon: 13.1768, zoom: 16, keywords: ['قصر بن غشير', 'بن غشير', 'qasr bin ghashir'] },
  { displayName: 'بنغازي — وسط المدينة', lat: 32.1194, lon: 20.0868, zoom: 17, keywords: ['بنغازي', 'benghazi', 'bengazi'] },
  { displayName: 'جامعة بنغازي (قاريونس)', lat: 32.0752, lon: 20.0725, zoom: 17, keywords: ['جامعة بنغازي', 'قاريونس', 'garyounis'] },
  { displayName: 'مصراتة، ليبيا', lat: 32.3754, lon: 15.0925, zoom: 17, keywords: ['مصراتة', 'مصراته', 'misrata', 'misurata'] },
  { displayName: 'سبها، ليبيا', lat: 27.0377, lon: 14.4283, zoom: 17, keywords: ['سبها', 'sebha', 'sabha'] },
  { displayName: 'الزاوية، ليبيا', lat: 32.7571, lon: 12.7276, zoom: 17, keywords: ['الزاوية', 'zawiya', 'zawia'] },
  { displayName: 'زليتن، ليبيا', lat: 32.4674, lon: 14.5687, zoom: 17, keywords: ['زليتن', 'zliten'] },
  { displayName: 'الخمس، ليبيا', lat: 32.6486, lon: 14.2619, zoom: 17, keywords: ['الخمس', 'khoms', 'al khums'] },
  { displayName: 'غريان، ليبيا', lat: 32.1722, lon: 13.0203, zoom: 17, keywords: ['غريان', 'gharyan', 'garyan'] },
  { displayName: 'سرت، ليبيا', lat: 31.2089, lon: 16.5887, zoom: 17, keywords: ['سرت', 'sirte'] },
  { displayName: 'البيضاء، ليبيا', lat: 32.7627, lon: 21.7551, zoom: 17, keywords: ['البيضاء', 'bayda', 'al bayda'] },
  { displayName: 'طبرق، ليبيا', lat: 32.0836, lon: 23.9764, zoom: 17, keywords: ['طبرق', 'tobruk'] },
  { displayName: 'درنة، ليبيا', lat: 32.7670, lon: 22.6367, zoom: 17, keywords: ['درنة', 'derna'] },
  { displayName: 'أجدابيا، ليبيا', lat: 30.7554, lon: 20.2263, zoom: 17, keywords: ['اجدابيا', 'ajdabiya'] },
  { displayName: 'بني وليد، ليبيا', lat: 31.7615, lon: 13.9942, zoom: 17, keywords: ['بني وليد', 'bani walid'] },
  { displayName: 'صبراتة، ليبيا', lat: 32.7933, lon: 12.4884, zoom: 17, keywords: ['صبراتة', 'sabratha'] },
  { displayName: 'زوارة، ليبيا', lat: 32.9312, lon: 12.0820, zoom: 17, keywords: ['زوارة', 'zuwara'] },
  { displayName: 'غدامس، ليبيا', lat: 30.1337, lon: 9.5007, zoom: 17, keywords: ['غدامس', 'ghadames'] }
];

/**
 * Search place names across Libya with local normalized index, coordinate parsing,
 * Libya-scoped Nominatim, and Photon fallback.
 */
export async function searchMapLocation(queryText = '') {
  const q = String(queryText || '').trim();
  if (!q) return [];

  // 1. Direct coordinates or Google Maps URL
  const parsedCoords = parseCoordinatesFromQuery(q);
  if (parsedCoords) {
    return [{
      displayName: `إحداثيات مباشرة (${parsedCoords.lat.toFixed(4)}°, ${parsedCoords.lon.toFixed(4)}°)`,
      lat: parsedCoords.lat,
      lon: parsedCoords.lon,
      tzOffset: Math.round(parsedCoords.lon / 15),
      zoom: 19,
      source: 'coords'
    }];
  }

  // 2. Score built-in Libya landmarks & cities using Arabic normalization
  const normQ = normalizeArabic(q);
  const tokens = normQ.split(' ').filter((t) => t.length >= 2);
  const scoredLocal = [];
  for (const place of LIBYA_PLACES_INDEX) {
    const normName = normalizeArabic(place.displayName);
    let score = 0;
    for (const kw of place.keywords) {
      const nkw = normalizeArabic(kw);
      if (nkw === normQ) score = Math.max(score, 100);
      else if (nkw.startsWith(normQ)) score = Math.max(score, 85);
      else if (nkw.includes(normQ) || normQ.includes(nkw)) score = Math.max(score, 70);
    }
    if (score === 0 && normName.includes(normQ)) score = 60;
    if (score === 0 && tokens.length > 0) {
      const hits = tokens.filter((t) => normName.includes(t) || place.keywords.some((k) => normalizeArabic(k).includes(t)));
      if (hits.length === tokens.length) score = 55;
      else if (hits.length > 0) score = 25 * hits.length;
    }
    if (score > 0) {
      scoredLocal.push({
        score,
        item: {
          displayName: place.displayName,
          lat: place.lat,
          lon: place.lon,
          tzOffset: 2,
          zoom: place.zoom,
          source: 'libya-local'
        }
      });
    }
  }
  scoredLocal.sort((a, b) => b.score - a.score);
  const localHits = scoredLocal.slice(0, 4).map((x) => x.item);

  // Instant zero-latency return when local Libyan index has strong exact/prefix hits
  if ((scoredLocal[0]?.score ?? 0) >= 85 && localHits.length >= 1) {
    return localHits;
  }

  if (typeof fetch !== 'function') return localHits;

  let remoteHits = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    // 3. CORS-enabled ArcGIS World Geocoder scoped strictly to Libya (LBY)
    const arcUrl =
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates` +
      `?f=json&countryCode=LBY&langCode=ar&maxLocations=5&SingleLine=${encodeURIComponent(q)}`;
    const res = await fetch(arcUrl, { signal: controller.signal });
    if (res.ok) {
      const data = await res.json();
      const cands = Array.isArray(data?.candidates) ? data.candidates : [];
      remoteHits = cands
        .filter((c) => Number.isFinite(c?.location?.y) && Number.isFinite(c?.location?.x))
        .map((c) => ({
          displayName: c.address || q,
          lat: Number(c.location.y),
          lon: Number(c.location.x),
          tzOffset: 2,
          zoom: (c.score || 0) >= 95 ? 17.5 : 16.5,
          source: 'arcgis-ly'
        }));
    }

    // 4. Photon fallback biased toward Tripoli/Libya bounding box if ArcGIS returned no matches
    if (remoteHits.length === 0) {
      const phUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=32.85&lon=13.20&limit=5`;
      const phRes = await fetch(phUrl, { signal: controller.signal });
      if (phRes.ok) {
        const phJson = await phRes.json();
        const feats = Array.isArray(phJson?.features) ? phJson.features : [];
        remoteHits = feats
          .map((f) => {
            const coords = f?.geometry?.coordinates || [];
            const lon = Number(coords[0]);
            const lat = Number(coords[1]);
            const p = f?.properties || {};
            const labelParts = [p.name, p.street, p.city || p.state, p.country].filter(Boolean);
            return {
              displayName: labelParts.join('، ') || q,
              lat,
              lon,
              tzOffset: 2,
              zoom: 17.5,
              source: 'photon-ly'
            };
          })
          .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon) && r.lat >= 19 && r.lat <= 33.5 && r.lon >= 9 && r.lon <= 25.5);
      }
    }
  } catch {
    // Fall back silently to localHits
  } finally {
    clearTimeout(timer);
  }

  // Merge local Libya matches + deduplicated remote Libyan hits (up to 6 total)
  const merged = [...localHits];
  for (const r of remoteHits) {
    const dup = merged.some((m) => Math.hypot(m.lat - r.lat, m.lon - r.lon) < 0.0015);
    if (!dup) merged.push(r);
    if (merged.length >= 6) break;
  }
  return merged.slice(0, 6);
}

function calcSimpleLifecycle({
  capexUsd,
  annualKwh,
  annualSavingsUsd,
  economicSavingsUsd = annualSavingsUsd,
  omPctYr = 0.015,
  tariffBenchmark
}) {
  const omUsd = capexUsd * omPctYr;
  let npvEnergy = 0;
  let npvOm = 0;
  const yearlyNets = [];
  for (let yr = 1; yr <= SYSTEM_DEFAULTS.projectLifetimeYrs; yr++) {
    const deg = Math.pow(0.995, yr - 1);
    const yrKwh = annualKwh * deg;
    const yrNet = annualSavingsUsd * deg - omUsd;
    const disc = Math.pow(1 + SYSTEM_DEFAULTS.discountRate, yr);
    npvEnergy += yrKwh / disc;
    npvOm += omUsd / disc;
    yearlyNets.push(yrNet);
  }
  const lcoeUsdKwh = Number(((capexUsd + npvOm) / Math.max(1, npvEnergy)).toFixed(3));
  const netAnnualYr1 = annualSavingsUsd - omUsd;
  const rawPayback = netAnnualYr1 > 1 ? capexUsd / netAnnualYr1 : 99.9;
  const paybackYears = Number(clamp(rawPayback, 1.0, 99.9).toFixed(1));
  const paybackLabel = paybackYears > 30 ? '> 30 سنة (تأثير الدعم الحكومي)' : `${paybackYears} سنة`;

  const econNetYr1 = economicSavingsUsd - omUsd;
  const economicPaybackYears = Number(
    clamp(econNetYr1 > 1 ? capexUsd / econNetYr1 : 99.9, 1.0, 99.9).toFixed(1)
  );

  let irrPct = 0;
  const totalNet = yearlyNets.reduce((a, b) => a + b, 0);
  if (totalNet > capexUsd && capexUsd > 0) {
    let lo = 0;
    let hi = 1.2;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) * 0.5;
      let npv = -capexUsd;
      for (let y = 0; y < yearlyNets.length; y++) {
        npv += yearlyNets[y] / Math.pow(1 + mid, y + 1);
      }
      if (npv > 0) lo = mid;
      else hi = mid;
    }
    irrPct = Number((((lo + hi) * 0.5) * 100).toFixed(1));
  }
  const parityGap = tariffBenchmark - lcoeUsdKwh;
  return { lcoeUsdKwh, paybackYears, paybackLabel, economicPaybackYears, irrPct, parityGap };
}

/**
 * Evaluate FPC, PTC, and PV using:
 * 1) Facility Type + Energy Need + Operating Temperature gating (PTC excluded from schools/homes/offices/DHW)
 * 2) Real 12-month solar radiation climatology (NASA POWER or tagged local fallback)
 * 3) Exact unified computeRoofLayoutScenarios geometry (identical to Shading Studio & Sizing)
 * 4) LCOE/LCOH comparison, Why / Why-Not explanations, closeness detection & preliminary disclaimer
 */
export function evaluateRoofThreeSystemBenchmark({
  lat = 32.852,
  lon = 13.2196,
  roofAreaM2 = 140,
  usableAreaM2 = null,
  lengthM = 14,
  widthM = 10,
  roofAzimuthDeg = null,
  roofHeightM = 9,
  tiltDeg = null,
  safPct = 95,
  tAmb = null,
  windSpeed = null,
  cloudFactor = 0.94,
  tariffUsd = null,
  fuelPriceUsd = null,
  co2GridKgPerKwh = null,
  tariffProfileId = null,
  facilityType = 'educational',
  energyNeed = null,
  targetTempC = null,
  modulePresetId = 'jinko_440',
  orientationMode = 'portrait',
  obstacles = [],
  selectedLayoutOption = 'option1',
  arraySetbackM = 0,
  monthlyRadiation = null,
  roofSource = DATA_TAGS.ASSUMPTION,
  label = ''
} = {}) {
  const safeArea = clamp(Number(roofAreaM2) || 140, 12, 30000);
  const L_roof = lengthM && lengthM > 3 ? clamp(Number(lengthM), 3.5, 400) : Math.sqrt(safeArea * 1.22);
  const W_roof = widthM && widthM > 3 ? clamp(Number(widthM), 3.5, 400) : safeArea / L_roof;
  const maxDimM = Math.max(L_roof, W_roof);
  const saf = clamp(Number(safPct ?? 95), 30, 100);

  const facSpec = FACILITY_TYPES[facilityType] || FACILITY_TYPES.educational;
  const resolvedNeed =
    energyNeed && ENERGY_NEEDS[energyNeed]
      ? energyNeed
      : facSpec.allowIndustrialPtc
      ? 'industrial_heat'
      : 'electricity_dhw';
  const resolvedTempC =
    targetTempC != null && Number.isFinite(Number(targetTempC))
      ? clamp(Number(targetTempC), 35, 250)
      : resolvedNeed === 'industrial_heat'
      ? 140
      : 55;

  const rad =
    monthlyRadiation && Array.isArray(monthlyRadiation.ghi) && monthlyRadiation.ghi.length === 12
      ? monthlyRadiation
      : buildClearSkyFallbackClimatology(lat, lon, {
          windMs: windSpeed ?? 3.0,
          tAmbBase: tAmb,
          cloudFactor
        });

  const effTempC = tAmb != null ? Number(tAmb) : rad.meanTempC;
  const effWindMs = windSpeed != null ? Number(windSpeed) : rad.meanWindMs;
  const { pshDay, dniSharePct, annualGhiKwhM2, annualDniKwhM2 } = rad;

  const tariffProf = getTariffProfile(tariffProfileId, lat, lon);
  const effTariff = tariffUsd != null ? sanitizeTariffUsd(tariffUsd, tariffProf.tariffUsd) : tariffProf.tariffUsd;
  const effFuel = fuelPriceUsd != null ? sanitizeFuelPriceUsd(fuelPriceUsd, tariffProf.fuelPriceUsd) : tariffProf.fuelPriceUsd;
  const effCo2Grid = co2GridKgPerKwh ?? tariffProf.co2GridKgPerKwh;
  const econRefProf =
    ENERGY_TARIFF_PROFILES.libya_unsubsidized && tariffProf.id === 'libya_subsidized'
      ? ENERGY_TARIFF_PROFILES.libya_unsubsidized
      : tariffProf;

  const optAz = roofAzimuthDeg != null ? roofAzimuthDeg : lat >= 0 ? 180 : 0;
  const optTilt = tiltDeg != null ? clamp(Number(tiltDeg), 5, 65) : annualOptimalTilt(lat);

  // 1. Specific 12-Month Unit Yields from Real/Tagged Radiation Engine
  const pvMod = getCommercialPvModule(modulePresetId);
  const pvUnitYield = simulateAnnualPvYield({
    lat,
    tiltDeg: optTilt,
    azimuthDeg: optAz,
    monthly: rad,
    kWp: pvMod.wp / 1000,
    systemLoss: SYSTEM_DEFAULTS.pvSystemLoss,
    safPct: 100,
    gammaPmp: pvMod.gammaPmp
  });

  const fpcUnitYield = simulateAnnualFpcYield({
    lat,
    tiltDeg: optTilt,
    azimuthDeg: optAz,
    monthly: rad,
    apertureAreaM2: COMMERCIAL_FPC_COLLECTOR.apertureAreaM2,
    count: 1,
    collector: COMMERCIAL_FPC_COLLECTOR,
    tInletC: 20,
    tTargetC: clamp(resolvedTempC, 40, 95),
    safPct: 100
  });

  const ptcUnitYield = simulateAnnualPtcYield({
    lat,
    monthly: rad,
    apertureAreaM2: COMMERCIAL_PTC_COLLECTOR.apertureAreaM2,
    count: 1,
    collector: COMMERCIAL_PTC_COLLECTOR,
    tOperatingC: Math.max(100, resolvedTempC),
    safPct: 100
  });

  // 2. Unified Rooftop Layouts (100% consistent with Shading Studio & Sizing!)
  const commonRoofArgs = {
    lat,
    roofAreaM2: safeArea,
    roofLengthM: L_roof,
    roofWidthM: W_roof,
    roofSource,
    obstacles,
    arraySetbackM,
    tariffUsd: effTariff,
    useEconomicPitchCap: Math.abs(lat) > 42
  };

  const pvLayout = computeRoofLayoutScenarios({
    ...commonRoofArgs,
    activeSystem: 'pv',
    tiltDeg: optTilt,
    orientationMode,
    modulePresetId: pvMod.id,
    unitAnnualKwh: pvUnitYield.annualKwh
  });
  const fpcLayout = computeRoofLayoutScenarios({
    ...commonRoofArgs,
    activeSystem: 'flatplate',
    tiltDeg: optTilt,
    orientationMode,
    modulePresetId: pvMod.id,
    unitAnnualKwh: fpcUnitYield.annualKwhTh
  });
  const ptcLayout = computeRoofLayoutScenarios({
    ...commonRoofArgs,
    activeSystem: 'concentrator',
    tiltDeg: Math.min(45, Math.abs(lat)),
    orientationMode: 'portrait',
    modulePresetId: pvMod.id,
    unitAnnualKwh: ptcUnitYield.annualKwhTh
  });

  const pickScenario = (layout) =>
    !layout.hasObstacle
      ? layout.caseA
      : selectedLayoutOption === 'option2'
      ? layout.caseB.option2
      : layout.caseB.option1;

  const pvScen = pickScenario(pvLayout);
  const fpcScen = pickScenario(fpcLayout);
  const ptcScen = pickScenario(ptcLayout);

  const safeUsable = usableAreaM2 != null ? clamp(Number(usableAreaM2), 6, safeArea) : pvLayout.usableAreaNoObsM2;

  // Apply site saf when layout has no internal shade reduction already lower than saf
  const scaleSaf = (scen) => {
    const effFactor = Math.min(saf, scen.safPct) / Math.max(1, scen.safPct);
    return Math.round(scen.annualKwh * effFactor);
  };

  // PV Metrics
  const pvAnnualKwh = scaleSaf(pvScen);
  const pvCapex = Math.round(pvScen.kwp * CAPEX_BENCHMARKS.pvUsdPerKw.value);
  const pvSavingsYr = Math.round(pvAnnualKwh * effTariff);
  const pvEconSavingsYr = Math.round(pvAnnualKwh * econRefProf.tariffUsd);
  const pvFin = calcSimpleLifecycle({
    capexUsd: pvCapex,
    annualKwh: pvAnnualKwh,
    annualSavingsUsd: pvSavingsYr,
    economicSavingsUsd: pvEconSavingsYr,
    omPctYr: CAPEX_BENCHMARKS.pvUsdPerKw.opexPctYr,
    tariffBenchmark: effTariff
  });

  // FPC Metrics
  const fpcAnnualKwhTh = scaleSaf(fpcScen);
  const fpcApertureM2 = Number((fpcScen.count * COMMERCIAL_FPC_COLLECTOR.apertureAreaM2).toFixed(1));
  const fpcCapex = Math.round(fpcApertureM2 * CAPEX_BENCHMARKS.fpcUsdPerM2.value);
  // Displaced heating equivalent (either electricity tariff/COP or diesel boiler)
  const fpcDisplacedUsdPerKwhTh = Math.max(
    effTariff * 0.85,
    effFuel / (SYSTEM_DEFAULTS.dieselLowerHeatingKwhPerL * SYSTEM_DEFAULTS.boilerEfficiency)
  );
  const fpcEconUsdPerKwhTh = Math.max(
    econRefProf.tariffUsd * 0.85,
    econRefProf.fuelPriceUsd / (SYSTEM_DEFAULTS.dieselLowerHeatingKwhPerL * SYSTEM_DEFAULTS.boilerEfficiency)
  );
  const fpcSavingsYr = Math.round(fpcAnnualKwhTh * fpcDisplacedUsdPerKwhTh);
  const fpcFin = calcSimpleLifecycle({
    capexUsd: fpcCapex,
    annualKwh: fpcAnnualKwhTh,
    annualSavingsUsd: fpcSavingsYr,
    economicSavingsUsd: Math.round(fpcAnnualKwhTh * fpcEconUsdPerKwhTh),
    omPctYr: CAPEX_BENCHMARKS.fpcUsdPerM2.opexPctYr,
    tariffBenchmark: fpcDisplacedUsdPerKwhTh
  });

  // PTC Metrics
  const ptcAnnualKwhTh = scaleSaf(ptcScen);
  const ptcApertureM2 = Number((ptcScen.count * COMMERCIAL_PTC_COLLECTOR.apertureAreaM2).toFixed(1));
  const ptcCapex = Math.round(ptcApertureM2 * CAPEX_BENCHMARKS.ptcUsdPerM2.value);
  const dieselThermalKwhPerL = SYSTEM_DEFAULTS.dieselLowerHeatingKwhPerL * SYSTEM_DEFAULTS.boilerEfficiency;
  const ptcLitersSaved = ptcAnnualKwhTh / dieselThermalKwhPerL;
  const ptcSavingsYr = Math.round(ptcLitersSaved * effFuel);
  const ptcEconSavingsYr = Math.round(ptcLitersSaved * econRefProf.fuelPriceUsd);
  const ptcFin = calcSimpleLifecycle({
    capexUsd: ptcCapex,
    annualKwh: ptcAnnualKwhTh,
    annualSavingsUsd: ptcSavingsYr,
    economicSavingsUsd: ptcEconSavingsYr,
    omPctYr: CAPEX_BENCHMARKS.ptcUsdPerM2.opexPctYr,
    tariffBenchmark: effFuel / dieselThermalKwhPerL
  });

  // 3. Strict Need + Facility + Physical Resource Eligibility Gates
  const pvIneligibleReasons = [];
  if (safeUsable < 8) {
    pvIneligibleReasons.push(`المساحة المفيدة (${safeUsable.toFixed(1)} m²) أصغر من الحد العملي لتركيب صفين.`);
  }

  const fpcIneligibleReasons = [];
  if (resolvedNeed === 'electricity') {
    fpcIneligibleReasons.push('المجمّع المسطّح ينتج حرارة/ماءً ساخناً فقط ولا يولّد كهرباء.');
  }
  if (resolvedNeed === 'industrial_heat' && resolvedTempC > 95) {
    fpcIneligibleReasons.push(`الحرارة المطلوبة (${resolvedTempC}°C) تتجاوز النطاق الكفؤ للمجمّع المسطّح (≤ 85–95°C).`);
  }

  const ptcIneligibleReasons = [];
  if (!facSpec.allowIndustrialPtc) {
    ptcIneligibleReasons.push(
      `غير مناسب لـ (${facSpec.label}): يتطلب منشأة صناعية وبنية سطح تتحمل ~27 kg/m² ومراقبة تتبّع.`
    );
  }
  if (resolvedNeed === 'electricity') {
    ptcIneligibleReasons.push('الحاجة كهرباء فقط؛ المركّز مخصّص للبخار والحرارة الصناعية.');
  } else if (resolvedNeed === 'dhw' || resolvedNeed === 'electricity_dhw') {
    ptcIneligibleReasons.push('الماء الساخن الصحي (< 80°C) يخدمه السخان المسطّح (FPC) بكفاءة وتكلفة أقل دون تتبّع.');
  } else if (resolvedTempC < PTC_QUALIFICATION.minTargetTempC) {
    ptcIneligibleReasons.push(`درجة الحرارة المطلوبة (${resolvedTempC}°C) أقل من حد جدوى التركيز (≥ 90°C).`);
  }
  if (annualDniKwhM2 < PTC_QUALIFICATION.minAnnualDniKwhM2) {
    ptcIneligibleReasons.push(
      `الإشعاع المباشر السنوي (${annualDniKwhM2} kWh/m²/yr) دون الحد المرجعي 1,800 kWh/m²/yr (IEA SolarPACES / NREL).`
    );
  }
  if (safeArea < PTC_QUALIFICATION.minUsableAreaM2) {
    ptcIneligibleReasons.push(`مساحة السطح (${Math.round(safeArea)} m²) أقل من الحد التشغيلي للمركّز (120 m²).`);
  }
  if (maxDimM < PTC_QUALIFICATION.minSpanM) {
    ptcIneligibleReasons.push(`أطول ضلع للسطح (${maxDimM.toFixed(1)} m) أقل من الطول المطلوب لمحور التتبع (10 m).`);
  }
  if (saf < PTC_QUALIFICATION.minSafPct) {
    ptcIneligibleReasons.push(`معامل الوصول الشمسي (${Math.round(saf)}% SAF) منخفض؛ المركّز يفقد التركيز مع التظليل.`);
  }
  if (effWindMs > PTC_QUALIFICATION.maxOperatingWindMs) {
    ptcIneligibleReasons.push(`سرعة الرياح (${effWindMs.toFixed(1)} m/s) تتجاوز حد التشغيل الآمن للمرايا.`);
  }

  const pvEligible = pvIneligibleReasons.length === 0;
  const fpcEligible = fpcIneligibleReasons.length === 0;
  const ptcEligible = ptcIneligibleReasons.length === 0;

  // Transparent Engineering Suitability Index (strictly reflects need-match + climate + LCOE + SAF, NO area bias!)
  const pvNeedWeight =
    resolvedNeed === 'electricity' || resolvedNeed === 'electricity_dhw'
      ? 34
      : resolvedNeed === 'compare_lcoe'
      ? 26
      : 12;
  const pvScore = !pvEligible
    ? 22
    : Math.round(
        clamp(
          pvNeedWeight +
            clamp(pvUnitYield.specificYieldKwhPerKwp / 55, 14, 34) +
            (saf / 100) * 18 +
            clamp((0.18 - pvFin.lcoeUsdKwh) * 80, 0, 14) -
            Math.max(0, effTempC - 30) * 0.4,
          35,
          96
        )
      );

  const fpcNeedWeight =
    resolvedNeed === 'dhw'
      ? 38
      : resolvedNeed === 'industrial_heat' && resolvedTempC <= 95
      ? 34
      : resolvedNeed === 'electricity_dhw'
      ? 24
      : resolvedNeed === 'compare_lcoe'
      ? 25
      : 10;
  const fpcScore = !fpcEligible
    ? 20
    : Math.round(
        clamp(
          fpcNeedWeight +
            clamp(fpcUnitYield.specificYieldKwhM2 / 48, 12, 30) +
            (saf / 100) * 14 +
            clamp((0.14 - fpcFin.lcoeUsdKwh) * 70, 0, 12) -
            Math.max(0, effWindMs - 4.5) * 2.0,
          25,
          95
        )
      );

  const ptcNeedWeight =
    resolvedNeed === 'industrial_heat' && resolvedTempC >= 90
      ? 38
      : resolvedNeed === 'compare_lcoe'
      ? 24
      : 12;
  const ptcScore = !ptcEligible
    ? Math.round(clamp(16 + (annualDniKwhM2 >= 1800 ? 6 : 0) + (safeArea >= 120 ? 4 : 0), 12, 30))
    : Math.round(
        clamp(
          ptcNeedWeight +
            clamp((annualDniKwhM2 - 1400) / 30, 8, 30) +
            (saf / 100) * 16 +
            clamp((0.12 - ptcFin.lcoeUsdKwh) * 85, 0, 12),
          45,
          97
        )
      );

  const candidates = [
    {
      id: 'pv',
      nameAr: 'الألواح الكهروضوئية (PV)',
      shortAr: 'PV كهروضوئي',
      badgeColor: '#38bdf8',
      eligible: pvEligible,
      eligibilityLabel: pvEligible ? 'مؤهل بالكامل' : 'غير مناسب لهذه المساحة',
      ineligibleReasons: pvIneligibleReasons,
      score: pvScore,
      unitCount: pvScen.count,
      panelsCount: pvScen.count,
      unitLabel: `${pvScen.count} لوح (${pvScen.kwp} kWp)`,
      capacityValue: `${pvScen.kwp} kWp`,
      installedKw: pvScen.kwp,
      annualKwh: pvAnnualKwh,
      unitAnnualKwh: pvUnitYield.annualKwh,
      specificYield: `${pvUnitYield.specificYieldKwhPerKwp} kWh/kWp`,
      energyUnit: 'kWh_e',
      annualSavingsUsd: pvSavingsYr,
      capexUsd: pvCapex,
      paybackYears: pvFin.paybackYears,
      paybackLabel: pvFin.paybackLabel,
      economicPaybackYears: pvFin.economicPaybackYears,
      lcoeUsdKwh: pvFin.lcoeUsdKwh,
      irrPct: pvFin.irrPct,
      co2TonsYr: Number(((pvAnnualKwh * effCo2Grid) / 1000).toFixed(2)),
      safPct: pvScen.safPct,
      pitchM: pvLayout.pitchM,
      rowCount: pvLayout.rowCount,
      usableAreaM2: selectedLayoutOption === 'option2' ? pvLayout.usableAreaNoObsM2 : pvLayout.clearUsableAreaM2,
      layoutSummary: pvLayout
    },
    {
      id: 'flatplate',
      nameAr: 'السخان الشمسي المسطّح (FPC)',
      shortAr: 'FPC مسطّح',
      badgeColor: '#fb923c',
      eligible: fpcEligible,
      eligibilityLabel: fpcEligible
        ? resolvedNeed === 'electricity_dhw'
          ? 'موصى به داعم للماء الساخن'
          : 'مؤهل للتسخين'
        : 'غير مناسب لهذا الطلب',
      ineligibleReasons: fpcIneligibleReasons,
      score: fpcScore,
      unitCount: fpcScen.count,
      panelsCount: fpcScen.count,
      unitLabel: `${fpcScen.count} مجمّع (${fpcApertureM2} m²)`,
      capacityValue: `${fpcApertureM2} m²`,
      installedKw: fpcScen.kwp,
      annualKwh: fpcAnnualKwhTh,
      unitAnnualKwh: fpcUnitYield.annualKwhTh,
      specificYield: `${fpcUnitYield.specificYieldKwhM2} kWh_th/m²`,
      energyUnit: 'kWh_th',
      annualSavingsUsd: fpcSavingsYr,
      capexUsd: fpcCapex,
      paybackYears: fpcFin.paybackYears,
      paybackLabel: fpcFin.paybackLabel,
      economicPaybackYears: fpcFin.economicPaybackYears,
      lcoeUsdKwh: fpcFin.lcoeUsdKwh,
      irrPct: fpcFin.irrPct,
      co2TonsYr: Number((((fpcAnnualKwhTh / dieselThermalKwhPerL) * tariffProf.co2DieselKgPerL) / 1000).toFixed(2)),
      safPct: fpcScen.safPct,
      pitchM: fpcLayout.pitchM,
      rowCount: fpcLayout.rowCount,
      usableAreaM2: selectedLayoutOption === 'option2' ? fpcLayout.usableAreaNoObsM2 : fpcLayout.clearUsableAreaM2,
      layoutSummary: fpcLayout
    },
    {
      id: 'concentrator',
      nameAr: 'المركّز الشمسي المكافئ (PTC)',
      shortAr: 'PTC مركز حراري',
      badgeColor: '#a78bfa',
      eligible: ptcEligible,
      eligibilityLabel: ptcEligible ? 'مؤهل صناعياً' : 'غير مناسب لهذا السطح',
      ineligibleReasons: ptcIneligibleReasons,
      score: ptcScore,
      unitCount: ptcScen.count,
      panelsCount: ptcScen.count,
      unitLabel: ptcEligible ? `${ptcScen.count} وحدة (${ptcApertureM2} m²)` : 'غير مناسب لهذا السطح',
      capacityValue: `${ptcApertureM2} m²`,
      installedKw: ptcScen.kwp,
      annualKwh: ptcAnnualKwhTh,
      unitAnnualKwh: ptcUnitYield.annualKwhTh,
      specificYield: `${ptcUnitYield.specificYieldKwhM2} kWh_th/m²`,
      energyUnit: 'kWh_th',
      annualSavingsUsd: ptcSavingsYr,
      capexUsd: ptcCapex,
      paybackYears: ptcFin.paybackYears,
      paybackLabel: ptcFin.paybackLabel,
      economicPaybackYears: ptcFin.economicPaybackYears,
      lcoeUsdKwh: ptcFin.lcoeUsdKwh,
      irrPct: ptcFin.irrPct,
      co2TonsYr: Number(((ptcLitersSaved * tariffProf.co2DieselKgPerL) / 1000).toFixed(2)),
      safPct: ptcScen.safPct,
      pitchM: ptcLayout.pitchM,
      rowCount: ptcLayout.rowCount,
      usableAreaM2: selectedLayoutOption === 'option2' ? ptcLayout.usableAreaNoObsM2 : ptcLayout.clearUsableAreaM2,
      layoutSummary: ptcLayout
    }
  ];

  // Rank strictly: Eligible first, then Need match / lowest LCOE / score
  const ranked = [...candidates].sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (resolvedNeed === 'compare_lcoe') {
      return a.lcoeUsdKwh - b.lcoeUsdKwh || b.score - a.score;
    }
    return b.score - a.score || a.lcoeUsdKwh - b.lcoeUsdKwh;
  });

  const winner = ranked[0];
  const runnersUp = ranked.slice(1);

  const companionRecommendationAr =
    resolvedNeed === 'electricity_dhw' && winner.id === 'pv' && fpcEligible
      ? `💡 توصية مزدوجة: اعتمد PV للكهرباء وأضف ${Math.min(6, Math.max(2, Math.round(fpcScen.count * 0.15)))} مجمّعات مسطّحة (FPC) لتغطية الماء الساخن بكفاءة أعلى من السخانات الكهربائية.`
      : '';

  const eligiblePair = ranked.filter((c) => c.eligible);
  let closenessNoteAr = '';
  if (eligiblePair.length >= 2) {
    const lcoeGap =
      Math.abs(eligiblePair[0].lcoeUsdKwh - eligiblePair[1].lcoeUsdKwh) /
      Math.max(0.01, Math.min(eligiblePair[0].lcoeUsdKwh, eligiblePair[1].lcoeUsdKwh));
    const scoreGap = Math.abs(eligiblePair[0].score - eligiblePair[1].score);
    if (lcoeGap <= 0.08 || scoreGap <= 4) {
      closenessNoteAr = `ملاحظة تقارب: النتيجتان بين ${eligiblePair[0].shortAr} و${eligiblePair[1].shortAr} متقاربتان (فارق تكلفة الوحدة ضمن ~${Math.round(lcoeGap * 100)}%)، ويمكن اختيار الأنسب وفق أولوية التشغيل.`;
    }
  }

  const reasons = buildWinnerReasons({
    winner,
    facSpec,
    resolvedNeed,
    resolvedTempC,
    annualDniKwhM2,
    annualGhiKwhM2,
    safeArea,
    safeUsable,
    saf,
    dniSharePct,
    pshDay,
    effTariff,
    tariffProf
  });

  const runnerUpTradeoffs = runnersUp.map((r) =>
    buildRunnerUpTradeoff(r, winner, { safeArea, annualDniKwhM2, facSpec, resolvedNeed })
  );

  return {
    locationLabel: label || `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`,
    lat,
    lon,
    facilityType: facSpec.id,
    facilityLabel: facSpec.label,
    energyNeed: resolvedNeed,
    energyNeedLabel: (ENERGY_NEEDS[resolvedNeed] || ENERGY_NEEDS.electricity_dhw).label,
    targetTempC: resolvedTempC,
    roofAreaM2: Math.round(safeArea),
    usableAreaM2: Math.round(safeUsable),
    lengthM: Number(L_roof.toFixed(1)),
    widthM: Number(W_roof.toFixed(1)),
    roofHeightM,
    safPct: Math.round(saf),
    pshDay: Number(pshDay.toFixed(2)),
    dniSharePct,
    annualGhiKwhM2,
    annualDniKwhM2,
    radiationSource: rad.source,
    radiationDate: rad.sourceDate,
    radiationTag: rad.dataTag,
    isRadiationEstimate: !!rad.isEstimate,
    tariffProfileId: tariffProf.id,
    tariffProfileLabel: tariffProf.shortLabel,
    tariffUsd: effTariff,
    fuelPriceUsd: effFuel,
    co2GridKgPerKwh: effCo2Grid,
    rowPitchM: Number(pvLayout.pitchM.toFixed(2)),
    winnerId: winner.id,
    winner,
    candidatesById: {
      flatplate: candidates.find((c) => c.id === 'flatplate'),
      concentrator: candidates.find((c) => c.id === 'concentrator'),
      pv: candidates.find((c) => c.id === 'pv')
    },
    ranked,
    reasons,
    runnerUpTradeoffs,
    companionRecommendationAr,
    closenessNoteAr,
    isPreliminaryEstimate: true,
    disclaimerAr:
      'تقدير أولي مبني على بيانات إشعاعية ومعايير تأهيل أولية — لا يغني عن دراسة تفصيلية للموقع والأحمال الإنشائية.'
  };
}

function buildWinnerReasons({
  winner,
  facSpec,
  resolvedNeed,
  resolvedTempC,
  annualDniKwhM2,
  annualGhiKwhM2,
  safeArea,
  safeUsable,
  saf,
  dniSharePct,
  pshDay,
  effTariff,
  tariffProf
}) {
  if (winner.id === 'concentrator') {
    return [
      `تطابق الحاجة الصناعية: منشأة (${facSpec.label}) بحمل حراري ${resolvedTempC}°C تتطلّب مركّزاً بخارياً (Absolicon T160، ISO 9806).`,
      `أهلية الموارد والأبعاد محقَّقة: DNI سنوي ${annualDniKwhM2.toLocaleString('en-US')} kWh/m²/yr (≥ 1,800)، ومساحة ${Math.round(safeArea)} m² تتسع لـ ${winner.unitCount} وحدة (${winner.capacityValue}).`,
      `إنتاج حراري سنوي ${winner.annualKwh.toLocaleString('en-US')} kWh_th بتكلفة LCOH قدرها ${winner.lcoeUsdKwh} $/kWh_th وخفض انبعاثات ${winner.co2TonsYr} طن CO₂/سنة.`,
      `الاسترداد بالتسعيرة الحالية ${winner.paybackLabel} (وعند التكلفة الاقتصادية غير المدعومة: ${winner.economicPaybackYears} سنة).`
    ];
  }
  if (winner.id === 'flatplate') {
    return [
      `لماذا FPC؟ الحاجة الأساسية تسخين مياه (${resolvedTempC}°C)، والمجمّع المسطّح (Viessmann 200-FM) يحقّق كفاءة ضوئية 82.3% دون تعقيد تتبّع.`,
      `المساحة المفيدة (${Math.round(safeUsable)} m²) تستوعب ${winner.unitCount} مجمّعاً (${winner.capacityValue}) بإنتاج ${winner.annualKwh.toLocaleString('en-US')} kWh_th/yr.`,
      `تكلفة الطاقة الحرارية المتساوية LCOH = ${winner.lcoeUsdKwh} $/kWh_th عند إشعاع سنوي GHI = ${annualGhiKwhM2.toLocaleString('en-US')} kWh/m²/yr.`,
      `معامل الوصول الشمسي (${Math.round(saf)}% SAF) يحافظ على إنتاج مستقر ويوفر ${winner.co2TonsYr} طن CO₂/سنة.`
    ];
  }
  return [
    `لماذا PV؟ متوافق تماماً مع طبيعة المنشأة (${facSpec.label}) وطلب الكهرباء المباشر باستخدام ${winner.unitCount} لوح (${winner.capacityValue}) على مساحة ${Math.round(safeUsable)} m².`,
    `إنتاجية سنوية ${winner.annualKwh.toLocaleString('en-US')} kWh_e/yr (${winner.specificYield}) بتكلفة LCOE قدرها ${winner.lcoeUsdKwh} $/kWh_e ومعامل وصول شمسي ${Math.round(saf)}% SAF.`,
    `بيانات الموقع (${annualGhiKwhM2.toLocaleString('en-US')} GHI و${dniSharePct}% حصة مباشرة، ${pshDay.toFixed(1)} PSH/day) تمنح استقراراً تشغيلياً وتخفّض الانبعاثات بـ ${winner.co2TonsYr} طن CO₂/سنة.`,
    `بالتعرفة المختارة ($${effTariff}/kWh — ${tariffProf.shortLabel}) يبلغ التوفير $${winner.annualSavingsUsd.toLocaleString('en-US')}/yr (${winner.paybackLabel}؛ المرجع غير المدعوم ${winner.economicPaybackYears} سنة).`
  ];
}

function buildRunnerUpTradeoff(runner, winner, { annualDniKwhM2, facSpec, resolvedNeed }) {
  if (runner.id === 'concentrator') {
    if (!runner.eligible) {
      return {
        id: runner.id,
        title: `${runner.nameAr} — غير مناسب لهذا السطح (${runner.score}/100)`,
        detail: `لماذا ليس PTC؟ ${runner.ineligibleReasons.join('؛ ')}`
      };
    }
    return {
      id: runner.id,
      title: `${runner.nameAr} — البديل (${runner.score}/100)`,
      detail: `لماذا ليس هو الأول؟ يتطلب صيانة تتبع وأنظمة موازنة بخارية أعلى مقارنة بـ ${winner.shortAr} عند DNI ${annualDniKwhM2} kWh/m²/yr.`
    };
  }
  if (runner.id === 'flatplate') {
    if (!runner.eligible) {
      return {
        id: runner.id,
        title: `${runner.nameAr} — غير مناسب لنوع الطلب (${runner.score}/100)`,
        detail: `لماذا ليس FPC؟ ${runner.ineligibleReasons.join('؛ ')}`
      };
    }
    return {
      id: runner.id,
      title: `${runner.nameAr} — (${runner.score}/100)`,
      detail: `لماذا ليس هو الأول؟ يعطي حرارة مياه ممتازة (${runner.lcoeUsdKwh} $/kWh_th) لكنه لا يغذي الأحمال الكهربائية للمبنى (${facSpec.label}) مقارنة بـ ${winner.shortAr}.`
    };
  }
  return {
    id: runner.id,
    title: `${runner.nameAr} — (${runner.score}/100)`,
    detail:
      resolvedNeed === 'industrial_heat' || resolvedNeed === 'dhw'
        ? `لماذا ليس PV؟ التحويل الحراري المباشر لـ ${winner.shortAr} أعلى كفاءة مساحة (> 60% مقابل ~22% للكهربائي) عند طلب الحرارة المباشرة.`
        : `لماذا ليس PV؟ كفاءة السطح أو التكلفة تمنح أفضلية نسبية لـ ${winner.shortAr}.`
  };
}

