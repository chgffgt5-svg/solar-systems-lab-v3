import { clamp } from '../physics/solar.js';

/**
 * Real-time rolling SCADA Telemetry Oscilloscope plotting Live Lab sensor inputs
 * and physical thermal lag across G_T, T_out, T_plate, and v_w.
 */
export class ScadaOscilloscope {
  constructor(maxSamples = 180) {
    this.maxSamples = maxSamples;
    this.samples = [];
    this._lastPush = 0;
  }

  pushSample(nowMs, { gtTotal, tOutlet, tPlate, windSpeed }) {
    if (nowMs - this._lastPush < 180) return; // ~5.5 Hz rolling trace (~32 sec visible window)
    this._lastPush = nowMs;
    this.samples.push({ gtTotal, tOutlet, tPlate, windSpeed });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  draw(canvas) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, rect.width || 360);
    const h = Math.max(100, rect.height || 125);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 20, right: 10, bottom: 10, left: 10 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = pad.top + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
    }

    if (this.samples.length < 2) return;

    const plotTrace = (getter, minV, maxV, color, width = 1.8) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      this.samples.forEach((s, idx) => {
        const x = pad.left + (idx / (this.maxSamples - 1)) * plotW;
        const norm = clamp((getter(s) - minV) / Math.max(1, maxV - minV), 0, 1);
        const y = pad.top + plotH * (1 - norm);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    plotTrace((s) => s.gtTotal, 0, 1750, '#ebb072', 1.6); // Irradiance (supports up to 1650 W/m² flash)
    plotTrace((s) => s.tPlate, 15, 145, '#ef4444', 1.6); // Absorber Plate Temp
    plotTrace((s) => s.tOutlet, 15, 145, '#38bdf8', 2.0); // Water Outlet Temp (shows lag!)
    plotTrace((s) => s.windSpeed, 0, 15, '#86efac', 1.3); // Wind Speed

    const last = this.samples[this.samples.length - 1];
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ebb072';
    ctx.fillText(`GT:${Math.round(last.gtTotal)}W/m²`, 10, 13);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`Tout:${last.tOutlet.toFixed(1)}°C`, 104, 13);
    ctx.fillStyle = '#ef4444';
    ctx.fillText(`Tp:${last.tPlate.toFixed(1)}°C`, 192, 13);
    ctx.fillStyle = '#86efac';
    ctx.fillText(`Vw:${last.windSpeed.toFixed(1)}m/s`, 270, 13);
  }
}
