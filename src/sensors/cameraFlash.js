import { clamp } from '../physics/solar.js';

/**
 * Pure, testable AE-resistant 3-state irradiance analyzer for front-camera frames.
 * Calibrating room light stores BOTH ambient mean luminance AND ceiling-lamp hotspot
 * metrics (satRatio, p98Luma, contrast) so bright ceiling bulbs do NOT falsely trigger
 * 'flash'; only a clear jump above the calibrated baseline activates flash (1480-1650 W/m²).
 */
export class FlashlightAnalyzer {
  constructor() {
    this.ambientBaseline = 85;
    this.ambientSatRatio = 0.0;
    this.ambientP98 = 115;
    this.ambientContrast = 30;
    this.isCalibrated = false;

    this.state = 'ambient'; // 'dark' | 'ambient' | 'flash'
    this.irradiance = 340;
    this.flashHoldFrames = 0;
    this.lastMetrics = {
      meanLuma: 85,
      p98Luma: 115,
      satRatio: 0,
      contrast: 30
    };
  }

  /**
   * Captures the current room/ceiling lighting (including any bright overhead lamp hotspot)
   * as the normal 'ambient' baseline and immediately resets state to 'ambient'.
   */
  calibrateAmbient(metricsOrMean = this.lastMetrics) {
    if (typeof metricsOrMean === 'number') {
      this.ambientBaseline = clamp(metricsOrMean, 20, 220);
      this.ambientSatRatio = 0;
      this.ambientP98 = clamp(metricsOrMean + 25, 40, 240);
      this.ambientContrast = Math.max(0, this.ambientP98 - this.ambientBaseline);
    } else if (metricsOrMean && typeof metricsOrMean === 'object') {
      this.ambientBaseline = clamp(metricsOrMean.meanLuma ?? 85, 20, 225);
      this.ambientSatRatio = clamp(metricsOrMean.satRatio ?? 0, 0, 0.55);
      this.ambientP98 = clamp(metricsOrMean.p98Luma ?? 115, 30, 255);
      this.ambientContrast = clamp(metricsOrMean.contrast ?? 30, 0, 220);
    }

    this.isCalibrated = true;
    this.state = 'ambient';
    this.flashHoldFrames = 0;
    this.irradiance = 340;

    return {
      meanLuma: Math.round(this.ambientBaseline),
      satPct: Math.round(this.ambientSatRatio * 1000) / 10,
      p98Luma: Math.round(this.ambientP98)
    };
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
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumLuma += y;
      if (y >= 240) satPixels++;
      const bin = clamp(Math.floor((y / 255) * 63), 0, 63);
      hist[bin]++;
    }

    const meanLuma = sumLuma / pixelCount;
    const satRatio = satPixels / pixelCount;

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

    const darkThreshold = Math.max(18, this.ambientBaseline * 0.36);

    // Relative jump above calibrated room/ceiling light baseline
    const satJump = satRatio - this.ambientSatRatio;
    const meanJump = meanLuma - this.ambientBaseline;
    const contrastJump = contrast - this.ambientContrast;

    // Require clear excess above calibrated ceiling bulb hotspot before entering 'flash'
    const requiredSatJump = Math.max(0.015, this.ambientSatRatio * 0.65);
    const hasHotspotFlash = satJump >= requiredSatJump && p98Luma >= 230;
    const hasBroadFlash = meanLuma >= Math.max(205, this.ambientBaseline + 62, this.ambientBaseline * 1.72);
    const hasContrastFlash =
      this.ambientSatRatio < 0.004 && p98Luma >= 220 && contrast >= 85 && contrastJump >= 35;

    const strongFlash = hasHotspotFlash || hasBroadFlash || hasContrastFlash;

    // AE-resistant latching: even if Android darkens the background, a torch maintains
    // a noticeably larger saturated white core (or stronger contrast) than the calibrated room baseline
    const sustainedFlashCore =
      this.state === 'flash' &&
      ((satJump >= Math.max(0.005, this.ambientSatRatio * 0.25) && p98Luma >= 195) ||
        (this.ambientSatRatio < 0.004 && p98Luma >= 190 && contrast >= Math.max(75, this.ambientContrast + 28)) ||
        meanJump >= 52);

    let nextState = 'ambient';
    let targetIrr = 340;

    if (strongFlash || sustainedFlashCore) {
      nextState = 'flash';
      this.flashHoldFrames = 7;
      const boost = clamp(Math.max(0, satJump) * 4.5 + (p98Luma - 190) / 115, 0, 1);
      targetIrr = 1480 + boost * 170;
    } else if (
      this.flashHoldFrames > 0 &&
      satJump > 0.002 &&
      p98Luma >= 178 &&
      meanLuma > darkThreshold
    ) {
      this.flashHoldFrames--;
      nextState = 'flash';
      targetIrr = 1460;
    } else if (meanLuma < darkThreshold && satRatio <= this.ambientSatRatio + 0.005 && p98Luma < 175) {
      this.flashHoldFrames = 0;
      nextState = 'dark';
      const darkRatio = clamp(meanLuma / Math.max(darkThreshold, 1), 0, 1);
      targetIrr = 20 + darkRatio * 45;
    } else {
      this.flashHoldFrames = 0;
      nextState = 'ambient';
      const rel = clamp(meanLuma / Math.max(this.ambientBaseline, 25), 0.45, 1.55);
      targetIrr = clamp(250 + (rel - 0.5) * 260, 200, 520);
    }

    this.state = nextState;
    const alpha = targetIrr > this.irradiance ? 0.28 : 0.14;
    this.irradiance = this.irradiance * (1 - alpha) + targetIrr * alpha;

    return {
      state: this.state,
      irradiance: Math.round(this.irradiance),
      metrics: this.lastMetrics
    };
  }
}

export class FrontCameraIrradianceSensor {
  constructor({ onUpdate, onStatus, onCalibrated }) {
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
    this.onCalibrated = onCalibrated;
    this.analyzer = new FlashlightAnalyzer();
    this.active = false;
    this.stream = null;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.timer = null;
    this._pendingCalibrateFrames = 0;
    this._hasLiveFrame = false;
  }

  /**
   * Works whether pressed BEFORE opening the camera (auto-starts front camera and calibrates
   * after 4 live frames) OR AFTER opening the camera (calibrates immediately on live frame).
   */
  async calibrateAmbient() {
    if (!this.active) {
      const ok = await this.start();
      if (!ok) {
        const info = this.analyzer.calibrateAmbient();
        this.onCalibrated?.({ ...info, fromLiveCamera: false });
        return info;
      }
      // Wait ~4 live frames (~260ms) so camera auto-exposure settles before locking room baseline
      this._pendingCalibrateFrames = 4;
      return { pending: true };
    }

    if (!this._hasLiveFrame) {
      this._pendingCalibrateFrames = 3;
      return { pending: true };
    }

    const info = this.analyzer.calibrateAmbient(this.analyzer.lastMetrics);
    this.onUpdate?.({
      state: this.analyzer.state,
      irradiance: Math.round(this.analyzer.irradiance),
      metrics: this.analyzer.lastMetrics
    });
    this.onCalibrated?.({ ...info, fromLiveCamera: true });
    return info;
  }

  async start() {
    if (this.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.onStatus?.({ active: false, message: 'الكاميرا الأمامية غير مدعومة أو تتطلب HTTPS' });
      return false;
    }

    try {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: 'user' },
            width: { ideal: 160 },
            height: { ideal: 120 }
          },
          audio: false
        });
      } catch {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 160 },
            height: { ideal: 120 }
          },
          audio: false
        });
      }

      const track = this.stream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        try {
          await track.applyConstraints({ advanced: [{ exposureMode: 'manual' }] });
        } catch {
          // Handled by AE-resistant baseline-relative hotspot tracker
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
      this._hasLiveFrame = false;
      this.onStatus?.({ active: true, message: 'الكاميرا الأمامية نشطة' });

      this.timer = window.setInterval(() => {
        if (!this.active || !this.video || this.video.readyState < 2) return;
        this.ctx.drawImage(this.video, 0, 0, 64, 48);
        const frame = this.ctx.getImageData(0, 0, 64, 48);
        this._hasLiveFrame = true;
        const res = this.analyzer.processFrame(frame.data);

        if (this._pendingCalibrateFrames > 0) {
          this._pendingCalibrateFrames--;
          if (this._pendingCalibrateFrames === 0) {
            const info = this.analyzer.calibrateAmbient(res.metrics);
            this.onUpdate?.({
              state: this.analyzer.state,
              irradiance: Math.round(this.analyzer.irradiance),
              metrics: res.metrics
            });
            this.onCalibrated?.({ ...info, fromLiveCamera: true });
            return;
          }
        }

        this.onUpdate?.(res);
      }, 66);

      return true;
    } catch {
      this.stop();
      this.onStatus?.({ active: false, message: 'تعذّر فتح الكاميرا الأمامية — استخدم أزرار الاختبار' });
      return false;
    }
  }

  stop() {
    this.active = false;
    this._hasLiveFrame = false;
    this._pendingCalibrateFrames = 0;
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
