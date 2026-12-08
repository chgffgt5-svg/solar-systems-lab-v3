const STORAGE_KEY = 'solar_last_gps_v1';

/**
 * Infers standard solar timezone offset from longitude (hours) when user manually picks a location.
 */
export function inferTimezoneFromLon(lonDeg) {
  return Math.round(lonDeg / 15);
}

/**
 * Returns browser's local UTC offset in hours (e.g. +2, +3, -5).
 */
export function getBrowserTzOffset() {
  return -new Date().getTimezoneOffset() / 60;
}

function saveLastLocation(loc) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
    }
  } catch {
    // Ignore private-mode storage errors
  }
}

function loadLastLocation() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.lat === 'number' && typeof parsed?.lon === 'number') {
      return { ...parsed, source: 'cache' };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  if (typeof fetch !== 'function') throw new Error('fetch unavailable');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, { signal: ctrl?.signal, cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Tier 2 fallback: lightweight HTTPS IP geolocation (works indoors & on laptops without GPS hardware).
 */
export async function requestNetworkLocation() {
  const providers = [
    async () => {
      const d = await fetchJsonWithTimeout('https://get.geojs.io/v1/ip/geo.json', 4500);
      const lat = Number(d?.latitude);
      const lon = Number(d?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('invalid geojs');
      return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
    },
    async () => {
      const d = await fetchJsonWithTimeout('https://ipwho.is/', 4500);
      if (d?.success === false) throw new Error('ipwho failed');
      const lat = Number(d?.latitude);
      const lon = Number(d?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('invalid ipwho');
      return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
    }
  ];

  for (const provider of providers) {
    try {
      const coords = await provider();
      const result = {
        lat: coords.lat,
        lon: coords.lon,
        tzOffset: getBrowserTzOffset(),
        accuracy: 5000,
        source: 'network'
      };
      saveLastLocation(result);
      return result;
    } catch {
      // Try next provider
    }
  }
  throw new Error('تعذّر تحديد الموقع عبر الشبكة');
}

function requestNativeGeolocation(timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 2, message: 'geolocation unsupported' });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const result = {
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
          tzOffset: getBrowserTzOffset(),
          accuracy: Math.round(pos.coords.accuracy || 0),
          source: 'gps'
        };
        saveLastLocation(result);
        resolve(result);
      },
      (err) => reject(err),
      {
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 600000 // Accept recent cached OS location up to 10 min for fast indoor lock
      }
    );
  });
}

/**
 * 3-Tier Resilient Location Resolver:
 * 1) Device GPS / OS Location (fast indoor-friendly cache up to 10 min, 7s timeout)
 * 2) Automatic HTTPS Network/IP Location fallback (solves laptop & indoor GPS timeouts!)
 * 3) Last saved device coordinates in localStorage (offline defense-hall resilience)
 */
export async function requestDeviceGPS({
  nativeFn = requestNativeGeolocation,
  networkFn = requestNetworkLocation
} = {}) {
  try {
    return await nativeFn();
  } catch (err) {
    // If hardware GPS timed out, unavailable, or even blocked on desktop, try network fallback
    try {
      return await networkFn();
    } catch {
      const cached = loadLastLocation();
      if (cached) return cached;

      if (err?.code === 1) {
        throw new Error('تم رفض إذن الموقع وتعذّر التحديد عبر الشبكة — يمكنك ضبط خط العرض يدوياً');
      }
      throw new Error('تعذّر تحديد الموقع (GPS/الشبكة) — يمكنك ضبط خط العرض يدوياً من الإعدادات');
    }
  }
}
