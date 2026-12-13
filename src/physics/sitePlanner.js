import { clamp, degToRad, radToDeg } from './solar.js';
import { computeWinterRowPitch, evaluateSiteSuitability } from './engineeringTools.js';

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
export function computeRoofPolygonMetrics(points = [], refLat = null, utilizationRatio = 0.78) {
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
  const util = clamp(utilizationRatio, 0.45, 0.92);
  const usableAreaM2 = areaM2 * util;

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

function calcSimpleLifecycle({ capexUsd, annualKwh, annualSavingsUsd, tariffBenchmark }) {
  const omUsd = capexUsd * 0.015;
  let npvEnergy = 0;
  let npvOm = 0;
  const yearlyNets = [];
  for (let yr = 1; yr <= 25; yr++) {
    const deg = Math.pow(0.995, yr - 1);
    const yrKwh = annualKwh * deg;
    const yrNet = annualSavingsUsd * deg - omUsd;
    const disc = Math.pow(1.06, yr);
    npvEnergy += yrKwh / disc;
    npvOm += omUsd / disc;
    yearlyNets.push(yrNet);
  }
  const lcoeUsdKwh = Number(((capexUsd + npvOm) / Math.max(1, npvEnergy)).toFixed(3));
  const netAnnualYr1 = Math.max(1, annualSavingsUsd - omUsd);
  const paybackYears = Number(clamp(capexUsd / netAnnualYr1, 1.5, 25).toFixed(1));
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
  return { lcoeUsdKwh, paybackYears, irrPct, parityGap };
}

/**
 * Evaluate FPC, PTC, and PV simultaneously on the mapped real rooftop & microclimate,
 * enforce spatial/DNI eligibility for concentrators, rank all 3 systems, and produce transparent justification.
 */
export function evaluateRoofThreeSystemBenchmark({
  lat = 30,
  lon = 31,
  roofAreaM2 = 140,
  usableAreaM2 = null,
  lengthM = 14,
  widthM = 10,
  roofAzimuthDeg = 180,
  roofHeightM = 9,
  safPct = 95,
  tAmb = 27,
  windSpeed = 3.0,
  cloudFactor = 0.94,
  tariffUsd = 0.14,
  fuelPriceUsd = 0.95,
  label = ''
} = {}) {
  const safeArea = clamp(roofAreaM2 || 140, 12, 30000);
  const safeUsable = clamp(usableAreaM2 ?? safeArea * 0.78, 8, safeArea);
  const maxDimM = Math.max(lengthM || Math.sqrt(safeArea), widthM || Math.sqrt(safeArea));
  const saf = clamp(safPct ?? 95, 30, 100);
  const safFactor = saf / 100;

  const siteSuit = evaluateSiteSuitability({
    lat,
    lon,
    cloudFactor,
    windSpeed,
    tAmb,
    compareMetrics: { fpcKwh: 3.1, ptcKwh: 12.0, pvKwh: 2.1 }
  });

  const { pshDay, dniSharePct, annualGhiKwhM2 } = siteSuit;
  const optAz = lat >= 0 ? 180 : 0;
  const dAz = Math.abs((((roofAzimuthDeg - optAz) % 360) + 540) % 360 - 180);
  const orientFactor = clamp(0.88 + 0.12 * Math.cos(degToRad(dAz)), 0.76, 1.0);
  const pitchInfo = computeWinterRowPitch({ lat, tiltDeg: clamp(Math.abs(lat) * 0.9, 10, 48), moduleLengthM: 1.81 });

  // 1. PV Array on mapped rooftop (2.95 m² roof footprint per 400 Wp module)
  const pvCount = Math.max(2, Math.floor(safeUsable / 2.95));
  const pvKwp = Number((pvCount * 0.4).toFixed(1));
  const pvCellTempC = tAmb + 24;
  const pvTempDerate = clamp(1 - 0.0038 * Math.max(0, pvCellTempC - 25), 0.78, 1.02);
  const pvPr = 0.84 * pvTempDerate * orientFactor * safFactor;
  const pvAnnualKwh = Math.round(pvKwp * pshDay * 335 * pvPr);
  const pvCapex = Math.round(pvKwp * 880);
  const pvSavingsYr = Math.round(pvAnnualKwh * tariffUsd);
  const pvFin = calcSimpleLifecycle({
    capexUsd: pvCapex,
    annualKwh: pvAnnualKwh,
    annualSavingsUsd: pvSavingsYr,
    tariffBenchmark: tariffUsd
  });
  const pvHeatPenalty = Math.max(0, tAmb - 28) * 0.85;
  const pvCompactBonus = safeUsable < 230 ? 7.5 : 1.0;
  const pvDiffuseBonus = cloudFactor < 0.75 ? 6.5 : 0;
  const pvPaybackScore = clamp((10 - pvFin.paybackYears) * 1.4, 0, 10);
  const pvScore = Math.round(
    clamp(42 + pshDay * 4.4 + safFactor * 14 + pvCompactBonus + pvDiffuseBonus + pvPaybackScore - pvHeatPenalty, 25, 97)
  );

  // 2. Flat Plate Thermal Collector (FPC — 3.2 m² per 2 m² collector)
  const fpcCount = Math.max(1, Math.min(80, Math.floor(safeUsable / 3.2)));
  const fpcApertureM2 = fpcCount * 2.0;
  const fpcEff = clamp(0.66 - 0.012 * windSpeed + (tAmb - 20) * 0.002, 0.45, 0.72) * orientFactor * (0.93 * safFactor + 0.07);
  const fpcAnnualKwhTh = Math.round(fpcApertureM2 * pshDay * 335 * fpcEff);
  const fpcCapex = Math.round(fpcCount * 620 + fpcCount * 95 * 1.4);
  const fpcSavingsYr = Math.round(fpcAnnualKwhTh * (tariffUsd * 0.72));
  const fpcFin = calcSimpleLifecycle({
    capexUsd: fpcCapex,
    annualKwh: fpcAnnualKwhTh,
    annualSavingsUsd: fpcSavingsYr,
    tariffBenchmark: tariffUsd * 0.72
  });
  const fpcWarmBonus = clamp((tAmb - 16) * 0.45, 0, 7.5);
  const fpcScalePenalty = safeUsable > 135 ? 6.5 : 0;
  const fpcWindPenalty = Math.max(0, windSpeed - 3.5) * 1.8;
  const fpcPaybackScore = clamp((10 - fpcFin.paybackYears) * 1.3, 0, 9);
  const fpcScore = Math.round(
    clamp(38 + pshDay * 3.9 + safFactor * 12 + fpcWarmBonus + fpcPaybackScore - fpcScalePenalty - fpcWindPenalty, 20, 93)
  );

  // 3. Parabolic Trough Concentrator (PTC — strict spatial + DNI + clear sky eligibility)
  const ptcIneligibleReasons = [];
  if (safeArea < 120) ptcIneligibleReasons.push(`مساحة السطح (${Math.round(safeArea)} m²) أقل من الحد التشغيلي للمركزات (120 m²)`);
  if (maxDimM < 10) ptcIneligibleReasons.push(`أطول ضلع (${maxDimM.toFixed(1)} m) أقل من الطول المطلوب لمحور التتبع (10 m)`);
  if (dniSharePct < 52) ptcIneligibleReasons.push(`نسبة الإشعاع المباشر (${dniSharePct}%) أقل من حد التركيز البصري (52%)`);
  if (cloudFactor < 0.72) ptcIneligibleReasons.push(`معامل صفاء السماء (${Math.round(cloudFactor * 100)}%) منخفض ومشتّت للأشعة`);

  const ptcEligible = ptcIneligibleReasons.length === 0;
  const ptcUnits = Math.max(1, Math.floor(safeUsable / 19.2));
  const ptcApertureM2 = Number((ptcUnits * 7.68).toFixed(1));
  const ptcTrackEff = 0.68 * (0.85 + 0.15 * safFactor);
  const ptcAnnualKwhTh = Math.round(
    ptcApertureM2 * pshDay * (dniSharePct / 68) * 1.18 * cloudFactor * ptcTrackEff * 335
  );
  const ptcCapex = Math.round(ptcApertureM2 * 310);
  const ptcSavingsYr = Math.round((ptcAnnualKwhTh / 8.2) * fuelPriceUsd);
  const ptcFin = calcSimpleLifecycle({
    capexUsd: ptcCapex,
    annualKwh: ptcAnnualKwhTh,
    annualSavingsUsd: ptcSavingsYr,
    tariffBenchmark: fuelPriceUsd / 8.2
  });

  let ptcScore;
  if (!ptcEligible) {
    ptcScore = Math.round(clamp(16 + (safeArea >= 120 ? 7 : 0) + dniSharePct * 0.18, 12, 34));
  } else {
    const dniBonus = clamp((dniSharePct - 50) * 0.95, 0, 26);
    const scaleBonus = clamp((safeUsable - 110) / 14, 0, 19);
    const safBonus = safFactor * 12;
    const paybackBonus = clamp((10 - ptcFin.paybackYears) * 1.8, 0, 12);
    const trackingOverhead = safeUsable < 210 ? 5.5 : 1.0;
    ptcScore = Math.round(clamp(35 + dniBonus + scaleBonus + safBonus + paybackBonus - trackingOverhead, 40, 98));
  }

  const candidates = [
    {
      id: 'pv',
      nameAr: 'الألواح الكهروضوئية (PV)',
      shortAr: 'PV كهروضوئي',
      badgeColor: '#38bdf8',
      eligible: true,
      eligibilityLabel: 'مؤهل بالكامل',
      ineligibleReasons: [],
      score: pvScore,
      unitCount: pvCount,
      unitLabel: `${pvCount} لوح (${pvKwp} kWp)`,
      capacityValue: `${pvKwp} kWp`,
      annualKwh: pvAnnualKwh,
      energyUnit: 'kWh_e',
      annualSavingsUsd: pvSavingsYr,
      capexUsd: pvCapex,
      paybackYears: pvFin.paybackYears,
      lcoeUsdKwh: pvFin.lcoeUsdKwh,
      irrPct: pvFin.irrPct,
      co2TonsYr: Number(((pvAnnualKwh * 0.48) / 1000).toFixed(1))
    },
    {
      id: 'flatplate',
      nameAr: 'السخان الشمسي المسطّح (FPC)',
      shortAr: 'FPC مسطّح',
      badgeColor: '#fb923c',
      eligible: true,
      eligibilityLabel: 'مؤهل للتسخين',
      ineligibleReasons: [],
      score: fpcScore,
      unitCount: fpcCount,
      unitLabel: `${fpcCount} مجمّع (${fpcApertureM2.toFixed(0)} m²)`,
      capacityValue: `${fpcApertureM2.toFixed(0)} m²`,
      annualKwh: fpcAnnualKwhTh,
      energyUnit: 'kWh_th',
      annualSavingsUsd: fpcSavingsYr,
      capexUsd: fpcCapex,
      paybackYears: fpcFin.paybackYears,
      lcoeUsdKwh: fpcFin.lcoeUsdKwh,
      irrPct: fpcFin.irrPct,
      co2TonsYr: Number(((fpcAnnualKwhTh * 0.45) / 1000).toFixed(1))
    },
    {
      id: 'concentrator',
      nameAr: 'المركّز الشمسي المكافئ (PTC)',
      shortAr: 'PTC مركز حراري',
      badgeColor: '#a78bfa',
      eligible: ptcEligible,
      eligibilityLabel: ptcEligible ? 'مؤهل صناعياً' : 'غير مؤهل للسطح',
      ineligibleReasons: ptcIneligibleReasons,
      score: ptcScore,
      unitCount: ptcUnits,
      unitLabel: ptcEligible ? `${ptcUnits} وحدة (${ptcApertureM2} m²)` : 'غير ملائم',
      capacityValue: `${ptcApertureM2} m²`,
      annualKwh: ptcAnnualKwhTh,
      energyUnit: 'kWh_th',
      annualSavingsUsd: ptcSavingsYr,
      capexUsd: ptcCapex,
      paybackYears: ptcFin.paybackYears,
      lcoeUsdKwh: ptcFin.lcoeUsdKwh,
      irrPct: ptcFin.irrPct,
      co2TonsYr: Number((((ptcAnnualKwhTh / 8.2) * 2.68) / 1000).toFixed(1))
    }
  ];

  // Rank candidates by score descending
  const ranked = [...candidates].sort((a, b) => b.score - a.score);
  const winner = ranked[0];
  const runnersUp = ranked.slice(1);

  // Build 4 quantitative Arabic reasons tailored to the winner & mapped roof
  const reasons = buildWinnerReasons({
    winner,
    runnersUp,
    safeArea,
    safeUsable,
    maxDimM,
    saf,
    dniSharePct,
    pshDay,
    tAmb,
    cloudFactor,
    roofHeightM
  });

  const runnerUpTradeoffs = runnersUp.map((r) => buildRunnerUpTradeoff(r, winner, { safeArea, dniSharePct, cloudFactor }));

  return {
    locationLabel: label || `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`,
    lat,
    lon,
    roofAreaM2: Math.round(safeArea),
    usableAreaM2: Math.round(safeUsable),
    lengthM: Number((lengthM || Math.sqrt(safeArea)).toFixed(1)),
    widthM: Number((widthM || Math.sqrt(safeArea)).toFixed(1)),
    roofHeightM,
    safPct: Math.round(saf),
    pshDay: Number(pshDay.toFixed(2)),
    dniSharePct,
    annualGhiKwhM2,
    rowPitchM: Number(pitchInfo.pitchM.toFixed(2)),
    winnerId: winner.id,
    winner,
    candidatesById: {
      flatplate: candidates.find((c) => c.id === 'flatplate'),
      concentrator: candidates.find((c) => c.id === 'concentrator'),
      pv: candidates.find((c) => c.id === 'pv')
    },
    ranked,
    reasons,
    runnerUpTradeoffs
  };
}

function buildWinnerReasons({ winner, safeArea, safeUsable, maxDimM, saf, dniSharePct, pshDay, tAmb, cloudFactor, roofHeightM }) {
  if (winner.id === 'concentrator') {
    return [
      `المساحة القابلة للاستغلال (${Math.round(safeUsable)} m²) وبُعد السطح (${maxDimM.toFixed(1)} m) يكفيان لنشر ${winner.unitCount} وحدة PTC مع مسارات صيانة كاملة.`,
      `الإشعاع المباشر المرتفع (${dniSharePct}% DNI وصفاء سماء ${Math.round(cloudFactor * 100)}%) يحقق تركيزاً بصرياً وتتبعاً شمسياً بأعلى كثافة طاقة حرارية.`,
      `عائد التنافس الاقتصادي يتفوق باستبدال وقود الغلايات الصناعية: توفير سنوي $${winner.annualSavingsUsd.toLocaleString('en-US')} واسترداد خلال ${winner.paybackYears} سنة (IRR ${winner.irrPct}%).`,
      `نفاذية شمسية عالية على السطح (${Math.round(saf)}% SAF) وارتفاع مبنى ${roofHeightM} m تمنع فقدان التركيز بسبب العوائق المجاورة.`
    ];
  }
  if (winner.id === 'flatplate') {
    return [
      `المساحة المحددة (${Math.round(safeUsable)} m²) مثالية لتركيب ${winner.unitCount} مجمّعات حرارية بكفاءة تحويل حراري مباشر تفوق الأنظمة الكهربائية.`,
      `درجة حرارة المحيط (${tAmb.toFixed(0)}°C) تقلّل الفقد الحملِي وتمنح تكلفة طاقة متساوية منخفضة (${winner.lcoeUsdKwh} $/kWh).`,
      `الاستثمار المبدئي المنخفض ($${winner.capexUsd.toLocaleString('en-US')}) يسرّع فترة الاسترداد إلى ${winner.paybackYears} سنة فقط.`,
      `معامل الوصول الشمسي للسطح (${Math.round(saf)}% SAF) يحافظ على إنتاجية حرارية مستقرة طوال السنة.`
    ];
  }
  return [
    `مرونة التوزيع المعيارية تستغل ${Math.round(safeUsable)} m² من السطح الفعلي لتركيب ${winner.unitCount} لوح بقدرة ${winner.capacityValue} وأعلى عائد كهربائي مباشر (${winner.annualKwh.toLocaleString('en-US')} kWh/yr).`,
    `الإنتاجية المالية المتفوقة تحقق توفيراً سنوياً $${winner.annualSavingsUsd.toLocaleString('en-US')} مع تكلفة LCOE قدرها ${winner.lcoeUsdKwh} $/kWh وعائد داخلي ${winner.irrPct}%.`,
    cloudFactor < 0.8
      ? `استفادة ممتازة من الإشعاع المشتّت في الأجواء الغائمة (${Math.round(cloudFactor * 100)}% صفاء و ${dniSharePct}% DNI) حيث يتراجع أداء المركزات.`
      : `توازن مثالي بين السطوع اليومي (${pshDay.toFixed(1)} PSH/day) ومعامل الوصول الشمسي (${Math.round(saf)}% SAF) وتكلفة صيانة أقل من الأنظمة المتتبّعة.`,
    `مساحة السطح (${Math.round(safeArea)} m² على ارتفاع ${roofHeightM} m) تتوافق مع خطوط التباعد الشتوية وتمنع خسائر الظلال الحرجة.`
  ];
}

function buildRunnerUpTradeoff(runner, winner, { safeArea, dniSharePct, cloudFactor }) {
  if (runner.id === 'concentrator') {
    if (!runner.eligible) {
      return {
        id: runner.id,
        title: `${runner.nameAr} — مستبعد فنياً (${runner.score}/100)`,
        detail: runner.ineligibleReasons.join('؛ ')
      };
    }
    return {
      id: runner.id,
      title: `${runner.nameAr} — المركز الثاني/الثالث (${runner.score}/100)`,
      detail: `يحتاج صيانة تتبع أعلى ومساحات أوسع لتبرير تكلفته مقارنة بتفوق ${winner.shortAr} على مساحة ${Math.round(safeArea)} m² وDNI ${dniSharePct}%.`
    };
  }
  if (runner.id === 'flatplate') {
    return {
      id: runner.id,
      title: `${runner.nameAr} — (${runner.score}/100)`,
      detail: `ممتاز للتسخين المباشر لكنه محدود بالطلب الحراري للمبنى ولا ينتج كهرباء مباشرة للشبكة أو الأحمال المتنوعة مثل ${winner.shortAr}.`
    };
  }
  return {
    id: runner.id,
    title: `${runner.nameAr} — (${runner.score}/100)`,
    detail: `يعاني من فقدان حراري طفيف بارتفاع درجة الحرارة وتقل مساحة اللوح الواحد على السطح المفتوح (${Math.round(safeArea)} m² بنسبة صفاء ${Math.round(cloudFactor * 100)}%) مقارنة بعائد ${winner.shortAr}.`
  };
}
