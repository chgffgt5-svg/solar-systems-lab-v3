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

/**
 * Requests device GPS coordinates cleanly over HTTPS.
 */
export function requestDeviceGPS() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('المتصفح لا يدعم خدمة تحديد الموقع GPS'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        const tzOffset = getBrowserTzOffset();
        resolve({
          lat,
          lon,
          tzOffset,
          accuracy: Math.round(pos.coords.accuracy || 0)
        });
      },
      (err) => {
        if (err.code === 1) {
          reject(new Error('تم رفض إذن الموقع — يمكنك ضبط خط العرض يدوياً'));
        } else if (err.code === 3) {
          reject(new Error('انتهت مهلة إشارة GPS — استخدم الإدخال اليدوي'));
        } else {
          reject(new Error('تعذّر التقاط إشارة GPS في المكان المغلق'));
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 9000,
        maximumAge: 60000
      }
    );
  });
}
