import { clamp } from '../physics/solar.js';

/**
 * Pure, testable AE-resistant 3-state irradiance analyzer for front-camera frames.
 * Combines mean luminance, 98th percentile peak luma, saturated white-core ratio,
 * and asymmetric peak-hold latching so Android Auto-Exposure darkening does not drop
 * a pointed flashlight back to ambient.
 */
export class FlashlightAnalyzer {
  constructor() {
    this.ambientBaseline = 85;
    this.state = 'ambient'; // 'dark' | 'ambient' | 'flash'
    this.irradiance = 340;
    this.flashHoldFrames = 0;
    this.lastMetrics = {
      meanLuma: 85,
      p98Luma: 100,
      satRatio: 0,
      contrast: 15
    };
  }

  calibrateAmbient(meanLuma = this.lastMetrics.meanLuma) {
    this.ambientBaseline = clamp(meanLuma, 25, 190);
    if (this.state !== 'flash') {
      this.state = 'ambient';
      this.irradiance = 340;
    }
    return this.ambientBaseline;
  }

  /**
   * Analyzes an RGBA byte buffer (Uint8ClampedArray / Uint8Array) and returns { state, irradiance, metrics }.
   */
  processFrame(rgbaBytes) {
    const pixelCount = Math.floor(rgbaBytes.length / 4);
    if (pixelCount <= 0) {
      return { state: this.state, irradiance: this.irradiance, metrics: this.lastMetrics };
    }

    const hist = new Uint32Array(64);
    let sumLuma = 0;
    let satPixels = 0;

    for (let i = 0; i < rgbaBytes.length; i += 4) {
      const r = rgbaBytes[i];
      const g = rgbaBytes[i + 1];
      const b = rgbaBytes[i + 2];
      // Rec. 709 perceived luminance
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumLuma += y;
      if (y >= 242) satPixels++;
      const bin = clamp(Math.floor((y / 255) * 63), 0, 63);
      hist[bin]++;
    }

    const meanLuma = sumLuma / pixelCount;
    const satRatio = satPixels / pixelCount;

    // 98th percentile luma
    const targetCount = Math.ceil(pixelCount * 0.98);
    let accum = 0;
    let p98Bin = 63;
    for (let b = 0; b < 64; b++) {
      accum += hist[b];
      if (accum >= targetCount) {
        p98Bin = b;
        break;
      }
    }
    const p98Luma = (p98Bin / 63) * 255;
    const contrast = Math.max(0, p98Luma - meanLuma);

    this.lastMetrics = { meanLuma, p98Luma, satRatio, contrast };

    // 3-State Detection with AE-resistant Flash Latching
    const darkThreshold = Math.max(18, this.ambientBaseline * 0.36);
    const strongFlash =
      (satRatio >= 0.012 && p98Luma >= 232) ||
      (p98Luma >= 215 && contrast >= 85) ||
      meanLuma >= Math.max(205, this.ambientBaseline * 2.05);

    const sustainedFlashCore =
      this.state === 'flash' &&
      ((satRatio >= 0.0035 && p98Luma >= 195) || (p98Luma >= 188 && contrast >= 75));

    let nextState = 'ambient';
    let targetIrr = 340;

    if (strongFlash || sustainedFlashCore) {
      nextState = 'flash';
      this.flashHoldFrames = 6; // ~0.4s hold against brief hand tremor
      const boost = clamp(satRatio * 3.8 + (p98Luma - 190) / 140, 0, 1);
      targetIrr = 880 + boost * 190;
    } else if (this.flashHoldFrames > 0 && p98Luma >= 175 && meanLuma > darkThreshold) {
      this.flashHoldFrames--;
      nextState = 'flash';
      targetIrr = 860;
    } else if (meanLuma < darkThreshold && satRatio < 0.01 && p98Luma < 170) {
      this.flashHoldFrames = 0;
      nextState = 'dark';
      const darkRatio = clamp(meanLuma / Math.max(darkThreshold, 1), 0, 1);
      targetIrr = 18 + darkRatio * 48;
    } else {
      this.flashHoldFrames = 0;
      nextState = 'ambient';
      const rel = clamp(meanLuma / Math.max(this.ambientBaseline, 25), 0.45, 1.5);
      targetIrr = clamp(240 + (rel - 0.5) * 210, 190, 460);
    }

    this.state = nextState;
    // Asymmetric smoothing: rises smoothly and holds steadily without flicker
    const alpha = targetIrr > this.irradiance ? 0.24 : 0.14;
    this.irradiance = this.irradiance * (1 - alpha) + targetIrr * alpha;

    return {
      state: this.state,
      irradiance: Math.round(this.irradiance),
      metrics: this.lastMetrics
    };
  }
}

export class FrontCameraIrradianceSensor {
  constructor({ onUpdate, onStatus }) {
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
    this.analyzer = new FlashlightAnalyzer();
    this.active = false;
    this.stream = null;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.timer = null;
  }

  calibrateAmbient() {
    const base = this.analyzer.calibrateAmbient();
    this.onUpdate?.({
      state: this.analyzer.state,
      irradiance: Math.round(this.analyzer.irradiance),
      metrics: this.analyzer.lastMetrics,
      calibratedAt: Math.round(base)
    });
    return base;
  }

  async start() {
    if (this.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.onStatus?.({ active: false, message: 'الكاميرا الأمامية غير مدعومة أو تتطلب HTTPS' });
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 160 },
          height: { ideal: 120 }
        },
        audio: false
      });

      const track = this.stream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        try {
          await track.applyConstraints({ advanced: [{ exposureMode: 'manual' }] });
        } catch {
          // Many Android devices do not allow manual exposure lock; our hotspot algorithm handles AE directly
        }
      }

      this.video = document.createElement('video');
      this.video.playsInline = true;
      this.video.muted = true;
      this.video.srcObject = this.stream;
      await this.video.play();

      this.canvas = document.createElement('canvas');
      this.canvas.width = 64;
      this.canvas.height = 48;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

      this.active = true;
      this.onStatus?.({ active: true, message: 'كاشف الفلاش نشط' });

      this.timer = window.setInterval(() => {
        if (!this.active || !this.video || this.video.readyState < 2) return;
        this.ctx.drawImage(this.video, 0, 0, 64, 48);
        const frame = this.ctx.getImageData(0, 0, 64, 48);
        const res = this.analyzer.processFrame(frame.data);
        this.onUpdate?.(res);
      }, 66); // ~15fps

      return true;
    } catch {
      this.stop();
      this.onStatus?.({ active: false, message: 'تعذّر فتح الكاميرا الأمامية — استخدم أزرار الاختبار' });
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
    this.video = null;
    this.onStatus?.({ active: false, message: 'متوقف' });
  }
}
