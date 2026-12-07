import { clamp, normalizeDeg } from '../physics/solar.js';

export function shortestAngleDiffDeg(a, b) {
  return ((a - b + 540) % 360) - 180;
}

/**
 * Plays a subtle, clean double-harmonic chime via Web Audio API when optimal angle locks.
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

    playTone(587.33, 0, 0.12); // D5
    playTone(880.0, 0.09, 0.22); // A5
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
    this.cosAz = -1; // 180 deg default
    this.optTilt = 30;
    this.optAzimuth = 180;
    this.audioCtx = null;
    this._lastVibrateAt = 0;

    this._handleEvent = this._handleEvent.bind(this);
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

    // iOS 13+ permission check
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

    window.addEventListener('deviceorientationabsolute', this._handleEvent, true);
    window.addEventListener('deviceorientation', this._handleEvent, true);
    this.active = true;
    this.locked = false;
    this.onStatus?.({ active: true, supported: true, message: 'حساس الميل نشط' });
    return true;
  }

  stop() {
    if (!this.active) return;
    window.removeEventListener('deviceorientationabsolute', this._handleEvent, true);
    window.removeEventListener('deviceorientation', this._handleEvent, true);
    this.active = false;
    this.locked = false;
    this.onStatus?.({ active: false, supported: true, message: 'متوقف' });
  }

  _handleEvent(ev) {
    if (!this.active) return;
    if (ev.beta == null && ev.alpha == null) return;

    // Phone flat face-up = 0 deg, tilted toward upright = +90 deg
    const rawTilt = ev.beta != null ? clamp(Math.abs(ev.beta), 2, 85) : this.smoothTilt;
    this.smoothTilt = this.smoothTilt * 0.78 + rawTilt * 0.22;

    let heading = this.optAzimuth;
    if (typeof ev.webkitCompassHeading === 'number') {
      heading = ev.webkitCompassHeading;
    } else if (ev.alpha != null) {
      heading = normalizeDeg(360 - ev.alpha);
    }

    // Circular smoothing prevents 359 <-> 1 deg wrapping spikes
    const hRad = (heading * Math.PI) / 180;
    this.sinAz = this.sinAz * 0.8 + Math.sin(hRad) * 0.2;
    this.cosAz = this.cosAz * 0.8 + Math.cos(hRad) * 0.2;
    const smoothHeading = normalizeDeg((Math.atan2(this.sinAz, this.cosAz) * 180) / Math.PI);

    const effectiveAz = this.freeCompass ? smoothHeading : this.optAzimuth;

    // Angular error + hysteresis lock
    const tiltErr = Math.abs(this.smoothTilt - this.optTilt);
    const azErr = this.freeCompass ? Math.abs(shortestAngleDiffDeg(effectiveAz, this.optAzimuth)) : 0;
    const combinedErr = Math.hypot(tiltErr, azErr * 0.4);

    let justLocked = false;
    if (!this.locked && combinedErr <= 2.5) {
      this.locked = true;
      justLocked = true;
    } else if (this.locked && combinedErr > 4.5) {
      this.locked = false;
    }

    if (justLocked) {
      const now = Date.now();
      if (now - this._lastVibrateAt > 1200) {
        this._lastVibrateAt = now;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate([45, 30, 90]);
        }
        this.audioCtx = playLockChime(this.audioCtx);
      }
    }

    this.onUpdate?.({
      tiltDeg: Math.round(this.smoothTilt * 10) / 10,
      azimuthDeg: Math.round(effectiveAz),
      rawHeading: Math.round(smoothHeading),
      locked: this.locked,
      justLocked,
      errorDeg: Math.round(combinedErr * 10) / 10
    });
  }
}
