import { clamp } from '../physics/solar.js';

/**
 * Pure testable broadband blowing wind processor.
 * Evaluates low-mid blowing turbulence (100-900 Hz) while suppressing sharp speech sibilants.
 */
export class WindSignalProcessor {
  constructor() {
    this.windSpeed = 1.5;
    this.noiseFloor = 18;
    this.blowing = false;
  }

  processSpectrum(bins, sampleRate = 48000, fftSize = 512) {
    if (!bins || bins.length === 0) return { windSpeed: this.windSpeed, blowing: false };

    const hzPerBin = sampleRate / fftSize;
    let lowSum = 0;
    let lowCount = 0;
    let highSum = 0;
    let highCount = 0;

    for (let i = 1; i < bins.length; i++) {
      const freq = i * hzPerBin;
      if (freq >= 90 && freq <= 850) {
        lowSum += bins[i];
        lowCount++;
      } else if (freq >= 1400 && freq <= 3800) {
        highSum += bins[i];
        highCount++;
      }
    }

    const lowAvg = lowCount > 0 ? lowSum / lowCount : 0;
    const highAvg = highCount > 0 ? highSum / highCount : 0;

    // Wind blowing has strong low-frequency air turbulence relative to crisp voice treble
    const dominance = lowAvg - highAvg * 0.45;
    if (dominance < 26) {
      this.noiseFloor = this.noiseFloor * 0.98 + lowAvg * 0.02;
    }

    const net = Math.max(0, dominance - Math.max(12, this.noiseFloor * 0.75));
    const blowingNow = net > 16;
    const targetWind = blowingNow ? clamp(1.5 + (net / 95) * 12.0, 1.8, 14.0) : 1.5;

    const alpha = targetWind > this.windSpeed ? 0.28 : 0.07;
    this.windSpeed = this.windSpeed * (1 - alpha) + targetWind * alpha;
    this.blowing = this.windSpeed > 2.3;

    return {
      windSpeed: Math.round(this.windSpeed * 10) / 10,
      blowing: this.blowing
    };
  }
}

export class MicWindSensor {
  constructor({ onUpdate, onStatus }) {
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
    this.processor = new WindSignalProcessor();
    this.active = false;
    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.timer = null;
    this.bins = null;
  }

  async start() {
    if (this.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.onStatus?.({ active: false, message: 'الميكروفون غير متاح أو يتطلب HTTPS' });
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        video: false
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.65;
      src.connect(this.analyser);

      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
      this.active = true;
      this.onStatus?.({ active: true, message: 'مستشعر الرياح نشط — انفخ برفق' });

      this.timer = window.setInterval(() => {
        if (!this.active || !this.analyser) return;
        this.analyser.getByteFrequencyData(this.bins);
        const res = this.processor.processSpectrum(
          this.bins,
          this.audioCtx.sampleRate,
          this.analyser.fftSize
        );
        this.onUpdate?.(res);
      }, 65);

      return true;
    } catch {
      this.stop();
      this.onStatus?.({ active: false, message: 'تعذّر فتح الميكروفون — استخدم شريط الرياح البديل' });
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.onStatus?.({ active: false, message: 'متوقف' });
  }
}
