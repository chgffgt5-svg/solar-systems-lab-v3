import {
  clamp,
  computeSolarPosition,
  computeSunEventsAndArc,
  dailyOptimalOrientation,
  normalizeDeg
} from '../physics/solar.js';
import { shortestAngleDiffDeg } from './orientation.js';

/**
 * Rear-camera WebAR Sun Path & Optimal Collector Alignment HUD.
 * Falls back gracefully to an interactive drag-steerable simulated sky dome when no rear camera is attached.
 */
export class WebARFinder {
  constructor(videoEl, canvasEl, onStatus) {
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onStatus = onStatus;

    this.active = false;
    this.usingCamera = false;
    this.stream = null;
    this.rafId = null;

    // Phone viewing direction (compass azimuth + elevation pitch above horizon)
    this.viewAzimuth = 180;
    this.viewPitch = 30;
    this.northCalibOffset = 0; // -45..+45 indoor compass calibration
    this.hasOrientation = false;

    this.stateRef = null;
    this._onOrientation = this._onOrientation.bind(this);
    this._bindDragFallback();
  }

  _bindDragFallback() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging || !this.active || this.hasOrientation) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.viewAzimuth = normalizeDeg(this.viewAzimuth - dx * 0.25);
      this.viewPitch = clamp(this.viewPitch + dy * 0.25, -15, 85);
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
  }

  setNorthCalibration(deg) {
    this.northCalibOffset = clamp(deg, -45, 45);
  }

  setStateSnapshot(state) {
    this.stateRef = state;
  }

  async start(state) {
    this.stateRef = state;
    if (this.active) return;
    this.active = true;

    // Default initial gaze toward equator sun side
    this.viewAzimuth = state.lat >= 0 ? 180 : 0;
    this.viewPitch = 28;
    this.hasOrientation = false;

    window.addEventListener('deviceorientationabsolute', this._onOrientation, true);
    window.addEventListener('deviceorientation', this._onOrientation, true);

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false
        });
        this.video.srcObject = this.stream;
        await this.video.play();
        this.usingCamera = true;
        this.onStatus?.('كاميرا الواقع المعزّز نشطة — وجّه الهاتف نحو النافذة أو السماء');
      } catch {
        this.usingCamera = false;
        this.onStatus?.('وضع محاكاة السماء التفاعلي (اسحب للنظر حولك)');
      }
    } else {
      this.usingCamera = false;
      this.onStatus?.('وضع محاكاة السماء التفاعلي (اسحب للنظر حولك)');
    }

    const loop = () => {
      if (!this.active) return;
      this._draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('deviceorientationabsolute', this._onOrientation, true);
    window.removeEventListener('deviceorientation', this._onOrientation, true);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.usingCamera = false;
  }

  _onOrientation(ev) {
    if (ev.alpha == null || ev.beta == null) return;
    this.hasOrientation = true;
    const rawAz =
      typeof ev.webkitCompassHeading === 'number'
        ? ev.webkitCompassHeading
        : normalizeDeg(360 - ev.alpha);
    // Holding phone upright facing outward: beta=90 -> pitch=0 horizon; tilted upward -> +pitch
    const pitch = clamp(ev.beta - 90, -25, 85);
    this.viewAzimuth = this.viewAzimuth * 0.75 + rawAz * 0.25;
    this.viewPitch = this.viewPitch * 0.75 + pitch * 0.25;
  }

  _project(azDeg, elDeg, w, h) {
    const camAz = normalizeDeg(this.viewAzimuth + this.northCalibOffset);
    const dAz = shortestAngleDiffDeg(azDeg, camAz);
    const dEl = elDeg - this.viewPitch;
    const fovX = 62;
    const fovY = 48;
    const x = w * 0.5 + (dAz / fovX) * w;
    const y = h * 0.5 - (dEl / fovY) * h;
    return { x, y, dAz, dEl, visible: Math.abs(dAz) < 42 && Math.abs(dEl) < 34 };
  }

  _draw() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    const s = this.stateRef;
    if (!s) return;

    // Simulated sky backdrop when camera is absent
    if (!this.usingCamera) {
      const horizon = this._project(normalizeDeg(this.viewAzimuth + this.northCalibOffset), 0, w, h).y;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#071326');
      grad.addColorStop(clamp(horizon / h, 0.2, 0.85), '#172b45');
      grad.addColorStop(1, '#090d12');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Horizon line & cardinal compass ticks
    const hy = this._project(normalizeDeg(this.viewAzimuth + this.northCalibOffset), 0, w, h).y;
    if (hy > 0 && hy < h) {
      ctx.strokeStyle = 'rgba(235, 176, 114, 0.35)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, hy);
      ctx.lineTo(w, hy);
      ctx.stroke();
    }

    const dirs = [
      { deg: 0, label: 'N شمال' },
      { deg: 90, label: 'E شرق' },
      { deg: 180, label: 'S جنوب' },
      { deg: 270, label: 'W غرب' }
    ];
    ctx.font = `600 ${11 * dpr}px "IBM Plex Sans Arabic", sans-serif`;
    ctx.textAlign = 'center';
    for (const d of dirs) {
      const p = this._project(d.deg, 2, w, h);
      if (p.x > -40 && p.x < w + 40) {
        ctx.fillStyle = 'rgba(235, 176, 114, 0.9)';
        ctx.fillText(d.label, p.x, clamp(p.y, 24 * dpr, h - 18 * dpr));
      }
    }

    // Full daily solar arc
    const { arcPoints } = computeSunEventsAndArc({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear
    });
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 2.5 * dpr;
    ctx.setLineDash([6 * dpr, 5 * dpr]);
    ctx.beginPath();
    let started = false;
    for (const ap of arcPoints) {
      const p = this._project(ap.azimuthDeg, ap.altitudeDeg, w, h);
      if (Math.abs(p.dAz) < 85) {
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      } else {
        started = false;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Live Sun Beacon
    const sun = computeSolarPosition({
      lat: s.lat,
      lon: s.lon,
      tzOffset: s.tzOffset,
      dayOfYear: s.dayOfYear,
      civilHour: s.civilHour
    });
    const sunP = this._project(sun.azimuthDeg, Math.max(-5, sun.altitudeDeg), w, h);
    if (sunP.visible) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.25)';
      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 22 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 10 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`الشمس (${Math.round(sun.altitudeDeg)}°)`, sunP.x, sunP.y - 18 * dpr);
    }

    // Optimal Collector Normal Target Reticle (Normal Elevation = 90 - optimalTilt)
    const opt = dailyOptimalOrientation(s.lat, s.dayOfYear);
    const targetNormalEl = 90 - opt.tilt;
    const targetP = this._project(opt.azimuth, targetNormalEl, w, h);
    const errDeg = Math.hypot(targetP.dAz, targetP.dEl);
    const locked = errDeg <= 6;

    // Draw target reticle at screen projection or directional arrow at screen edge
    const tx = clamp(targetP.x, 34 * dpr, w - 34 * dpr);
    const ty = clamp(targetP.y, 34 * dpr, h - 34 * dpr);
    ctx.strokeStyle = locked ? '#22c55e' : '#ebb072';
    ctx.lineWidth = 2.2 * dpr;
    ctx.beginPath();
    ctx.arc(tx, ty, 20 * dpr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx - 26 * dpr, ty);
    ctx.lineTo(tx + 26 * dpr, ty);
    ctx.moveTo(tx, ty - 26 * dpr);
    ctx.lineTo(tx, ty + 26 * dpr);
    ctx.stroke();

    // Center camera crosshair + live status banner
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 12 * dpr, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(11, 15, 20, 0.78)';
    ctx.fillRect(10 * dpr, 10 * dpr, 230 * dpr, 44 * dpr);
    ctx.fillStyle = locked ? '#86efac' : '#ebb072';
    ctx.textAlign = 'right';
    ctx.fillText(
      locked
        ? `توجيه مثالي مقفول! (ميل ${Math.round(opt.tilt)}°)`
        : `اتجاه مثالي: ${Math.round(opt.azimuth)}° | ميل ${Math.round(opt.tilt)}° | انحراف ${Math.round(errDeg)}°`,
      230 * dpr,
      36 * dpr
    );
  }
}
