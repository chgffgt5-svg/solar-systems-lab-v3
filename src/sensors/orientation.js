import { clamp, normalizeDeg } from '../physics/solar.js';

export function shortestAngleDiffDeg(a, b) {
  return ((a - b + 540) % 360) - 180;
}

/**
 * Computes true 3D surface inclination tilt angle (0 = flat horizontal, 90 = upright vertical)
 * from DeviceOrientation beta (pitch) and gamma (roll), accounting for screen rotation.
 */
export function computePhoneSurfaceTilt(beta, gamma, screenAngle = 0) {
  let b = beta ?? 0;
  let g = gamma ?? 0;

  // Remap axes if device is rotated in landscape
  if (screenAngle === 90) {
    const tmp = b;
    b = -g;
    g = tmp;
  } else if (screenAngle === -90 || screenAngle === 270) {
    const tmp = b;
    b = g;
    g = -tmp;
  } else if (screenAngle === 180) {
    b = -b;
    g = -g;
  }

  const bRad = (b * Math.PI) / 180;
  const gRad = (g * Math.PI) / 180;
  // Angle between phone normal and vertical zenith: cos(tilt) = cos(beta) * cos(gamma)
  const cosTilt = clamp(Math.abs(Math.cos(bRad) * Math.cos(gRad)), 0, 1);
  const tiltDeg = (Math.acos(cosTilt) * 180) / Math.PI;
  return clamp(tiltDeg, 2, 85);
}

/**
 * Plays a clean double-harmonic chime via Web Audio API when optimal angle locks.
 */
export function playLockChime(audioCtx) {
  try {
    const ctx =
      audioCtx ||
      (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)
        ? new (window.AudioContext || window.webkitAudioContext)()
        : null);
    if (!ctx) return null;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime;
    const playTone = (freq, startOffset, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    playTone(587.33, 0, 0.12);
    playTone(880.0, 0.09, 0.22);
    return ctx;
  } catch {
    return null;
  }
}

export class OrientationSensorController {
  constructor({ onUpdate, onStatus }) {
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
    this.active = false;
    this.freeCompass = false;
    this.locked = false;

    this.smoothTilt = 30;
    this.sinAz = 0;
    this.cosAz = -1;
    this.optTilt = 30;
    this.optAzimuth = 180;
    this.audioCtx = null;
    this._lastVibrateAt = 0;

    this._usingAbsolute = false;
    this._receivedData = false;
    this._fallbackTimer = null;

    this._onAbsolute = this._onAbsolute.bind(this);
    this._onRelative = this._onRelative.bind(this);
  }

  setTargets(optTilt, optAzimuth, freeCompass) {
    this.optTilt = optTilt;
    this.optAzimuth = optAzimuth;
    this.freeCompass = freeCompass;
  }

  async start() {
    if (this.active) return true;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.onStatus?.({ active: false, supported: false, message: 'حساس الميل غير متاح على هذا الجهاز' });
      return false;
    }

    // Unlock audio context immediately on user tap gesture
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !this.audioCtx) this.audioCtx = new AC();
      if (this.audioCtx?.state === 'suspended') this.audioCtx.resume().catch(() => {});
    } catch {}

    // iOS 13+ permission request
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this.onStatus?.({ active: false, supported: true, message: 'تم رفض إذن مستشعر الاتجاه' });
          return false;
        }
      } catch {
        this.onStatus?.({ active: false, supported: true, message: 'تعذّر طلب إذن مستشعر الاتجاه' });
        return false;
      }
    }

    this.active = true;
    this.locked = false;
    this._usingAbsolute = false;
    this._receivedData = false;

    // Prefer deviceorientationabsolute exclusively on Android Chrome to avoid absolute/relative fighting!
    window.addEventListener('deviceorientationabsolute', this._onAbsolute, true);
    this._fallbackTimer = window.setTimeout(() => {
      if (this.active && !this._usingAbsolute) {
        window.addEventListener('deviceorientation', this._onRelative, true);
      }
    }, 400);

    this.onStatus?.({ active: true, supported: true, message: 'حساس الميل نشط' });
    return true;
  }

  stop() {
    if (!this.active) return;
    if (this._fallbackTimer) {
      clearTimeout(this._fallbackTimer);
      this._fallbackTimer = null;
    }
    window.removeEventListener('deviceorientationabsolute', this._onAbsolute, true);
    window.removeEventListener('deviceorientation', this._onRelative, true);
    this.active = false;
    this.locked = false;
    this._usingAbsolute = false;
    this.onStatus?.({ active: false, supported: true, message: 'متوقف' });
  }

  _onAbsolute(ev) {
    if (!this.active) return;
    if (ev.beta == null && ev.gamma == null && ev.alpha == null) return;
    this._usingAbsolute = true;
    this._processEvent(ev, true);
  }

  _onRelative(ev) {
    if (!this.active || this._usingAbsolute) return;
    if (ev.beta == null && ev.gamma == null && ev.alpha == null) return;
    this._processEvent(ev, false);
  }

  _processEvent(ev, isAbsolute) {
    this._receivedData = true;
    const screenAngle =
      typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle || 0 : 0;

    // Full 3D surface inclination (handles both forward/back pitch AND sideways roll!)
    const rawTilt = computePhoneSurfaceTilt(ev.beta, ev.gamma, screenAngle);
    this.smoothTilt = this.smoothTilt * 0.72 + rawTilt * 0.28;

    let heading = this.optAzimuth;
    if (typeof ev.webkitCompassHeading === 'number') {
      heading = ev.webkitCompassHeading;
    } else if (ev.alpha != null) {
      heading = normalizeDeg(360 - ev.alpha + screenAngle);
    }

    // Circular smoothing prevents 359 <-> 1 deg wrapping jumps
    const hRad = (heading * Math.PI) / 180;
    this.sinAz = this.sinAz * 0.74 + Math.sin(hRad) * 0.26;
    this.cosAz = this.cosAz * 0.74 + Math.cos(hRad) * 0.26;
    const smoothHeading = normalizeDeg((Math.atan2(this.sinAz, this.cosAz) * 180) / Math.PI);

    const effectiveAz = this.freeCompass ? smoothHeading : this.optAzimuth;

    const tiltErr = Math.abs(this.smoothTilt - this.optTilt);
    const azErr = this.freeCompass ? Math.abs(shortestAngleDiffDeg(effectiveAz, this.optAzimuth)) : 0;
    const combinedErr = Math.hypot(tiltErr, azErr * 0.45);

    let justLocked = false;
    if (!this.locked && combinedErr <= 2.8) {
      this.locked = true;
      justLocked = true;
    } else if (this.locked && combinedErr > 4.8) {
      this.locked = false;
    }

    if (justLocked) {
      const now = Date.now();
      if (now - this._lastVibrateAt > 1200) {
        this._lastVibrateAt = now;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([50, 30, 95]);
        }
        this.audioCtx = playLockChime(this.audioCtx);
      }
    }

    this.onUpdate?.({
      tiltDeg: Math.round(this.smoothTilt * 10) / 10,
      azimuthDeg: Math.round(effectiveAz),
      rawHeading: Math.round(smoothHeading),
      isAbsolute,
      locked: this.locked,
      justLocked,
      errorDeg: Math.round(combinedErr * 10) / 10
    });
  }
}
