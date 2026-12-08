import { clamp } from './solar.js';
import { IRONBOW_LUT } from './thermal2d.js';

export const PTC_NX = 24; // Axial nodes along receiver length (inlet -> outlet)
export const PTC_NY = 20; // Circumferential / radial zone rows

/**
 * Real-time 2D Transient Thermal Solver for Parabolic Trough Concentrator (PTC).
 *
 * Grid layout (24 axial x 20 cross-section rows):
 * - Rows 0..9   : Receiver absorber tube circumference (bottom concentrated focal hot-line at rows 3..6, top cooler at rows 0,9)
 * - Rows 10..15 : Evacuated borosilicate glass envelope (cool ~55°C under vacuum; heats gradually to 160–240°C on vacuum breach!)
 * - Rows 16..19 : Parabolic mirror surface (cool ambient ~30–45°C)
 *
 * Evolves gradually with real thermal inertia (`dt`) so pump stagnation, vacuum breach,
 * and tracking defocus animate realistically in FLIR thermal vision.
 */
export class ConcentratorThermalSolver {
  constructor() {
    this.nx = PTC_NX;
    this.ny = PTC_NY;
    this.temp = new Float32Array(this.nx * this.ny);
    this.next = new Float32Array(this.nx * this.ny);
    this.gpuData = new Uint8Array(this.nx * this.ny * 4);

    this.tMin = 25;
    this.tMax = 260;
    this.reset(25);
  }

  reset(tInit = 25) {
    this.temp.fill(tInit);
    this.next.fill(tInit);
    this.updateTexture();
  }

  step(dt, ptcState, params, faults) {
    const clampedDt = clamp(dt, 0.005, 0.06);
    const tAmb = params.tAmb ?? 25;
    const tIn = params.tIn ?? 110;
    const pumpFail = !!faults.htfPumpFail;
    const vacuumLoss = !!faults.vacuumLoss;

    const nx = this.nx;
    const ny = this.ny;

    // Target physical temperatures along axial direction x in [0..1]
    const qPerArea = ptcState.areaReceiver > 0 ? ptcState.qAbsorbed / ptcState.areaReceiver : 0;
    const focusBoost = ptcState.gamma * (ptcState.dniEff > 25 ? 1 : 0);

    // Thermal inertia time constants (seconds) — visibly smooth gradual heating/cooling!
    const tauReceiver = pumpFail ? 3.8 : 1.9;
    const tauGlass = vacuumLoss ? 3.4 : 2.6;
    const tauMirror = 2.8;

    const alphaRec = clamp(clampedDt / tauReceiver, 0.004, 0.14);
    const alphaGlass = clamp(clampedDt / tauGlass, 0.004, 0.12);
    const alphaMir = clamp(clampedDt / tauMirror, 0.004, 0.12);

    // Axial advection & diffusion
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const u = i / (nx - 1); // 0 = inlet, 1 = outlet
        const T = this.temp[idx];

        // Neighbor axial diffusion
        const tL = i > 0 ? this.temp[idx - 1] : T;
        const tR = i < nx - 1 ? this.temp[idx + 1] : T;
        const axialDiff = 0.08 * (tL + tR - 2 * T);

        if (j <= 9) {
          // Receiver Absorber Tube (circumferential profile: bottom focal line j=4,5 hottest)
          const distFromFocus = Math.abs(j - 4.5) / 4.5; // 0 at bottom focus, 1 at top
          const fluxProfile = 1.0 + 0.18 * (1 - distFromFocus) * focusBoost;
          let tTarget;
          if (pumpFail) {
            // Stagnation runaway: slightly hotter in center due to end conduction
            const endFactor = 0.92 + 0.08 * Math.sin(Math.PI * u);
            tTarget = ptcState.tReceiverMean * fluxProfile * endFactor;
          } else {
            // Axial thermal oil temperature rise from inlet (u=0) to outlet (u=1)
            const tFluidAtX = tIn + (ptcState.tOut - tIn) * u;
            const wallSuperheat = clamp(qPerArea * 0.0032, 0, 26) * fluxProfile;
            tTarget = tFluidAtX + wallSuperheat;
          }
          // Inlet end stays anchored near tIn when pump runs
          if (i === 0 && !pumpFail) {
            this.next[idx] = T + (tIn - T) * 0.25;
          } else {
            this.next[idx] = clamp(T + (tTarget - T) * alphaRec + axialDiff * 0.35, tAmb - 5, 440);
          }
        } else if (j <= 15) {
          // Evacuated Borosilicate Glass Envelope
          // Directly tracks axial receiver temperature with strong coupling ONLY when vacuum is breached
          const recAtX = this.temp[4 * nx + i];
          const coupling = vacuumLoss ? 0.64 : 0.16;
          const tTargetGlass = tAmb + (recAtX - tAmb) * coupling + (ptcState.dniEff > 50 ? 4.5 : 0);
          this.next[idx] = clamp(T + (tTargetGlass - T) * alphaGlass + axialDiff * 0.2, tAmb - 5, 310);
        } else {
          // Parabolic Mirror Surface (cool ambient + tiny absorption)
          const tTargetMir = ptcState.tMirror;
          this.next[idx] = clamp(T + (tTargetMir - T) * alphaMir, tAmb - 5, 95);
        }
      }
    }

    // Swap buffers
    const tmp = this.temp;
    this.temp = this.next;
    this.next = tmp;

    this.updateTexture();
  }

  converge(ptcState, params, faults, steps = 80) {
    for (let s = 0; s < steps; s++) {
      this.step(0.05, ptcState, params, faults);
    }
  }

  updateTexture() {
    const n = this.nx * this.ny;
    let mn = Infinity;
    let mx = -Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.temp[k];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    this.tMin = mn;
    this.tMax = Math.max(mn + 22, mx);

    const invSpan = 1 / (this.tMax - this.tMin);
    for (let k = 0; k < n; k++) {
      const norm = clamp((this.temp[k] - this.tMin) * invSpan, 0, 1);
      const ci = Math.round(norm * 255) * 3;
      const o = k * 4;
      this.gpuData[o] = IRONBOW_LUT[ci];
      this.gpuData[o + 1] = IRONBOW_LUT[ci + 1];
      this.gpuData[o + 2] = IRONBOW_LUT[ci + 2];
      this.gpuData[o + 3] = Math.round(norm * 255);
    }
  }

  /**
   * Samples exact temperature and Arabic engineering label for Touch Thermal Probe.
   * hitObjectName identifies exact 3D mesh: 'ptc_absorber', 'ptc_glass_envelope', 'ptc_mirror'.
   */
  sampleAt(u, v, hitObjectName = null) {
    const ix = clamp(Math.round(u * (this.nx - 1)), 0, this.nx - 1);
    let iy = clamp(Math.round(v * (this.ny - 1)), 0, this.ny - 1);
    let component = 'الأنبوب البؤري الممتص';

    if (hitObjectName === 'ptc_mirror') {
      iy = 18;
      component = 'المرآة المكافئة العاكسة';
    } else if (hitObjectName === 'ptc_glass_envelope') {
      iy = 12;
      component = 'الغلاف الزجاجي المفرّغ (HCE)';
    } else {
      // Receiver tube — map u to Inlet / Mid / Outlet section
      iy = clamp(Math.round(v * 9), 0, 9);
      const zone = u < 0.28 ? 'منطقة المدخل' : u > 0.72 ? 'منطقة المخرج الساخن' : 'منتصف الأنبوب';
      component = `الأنبوب البؤري — ${zone}`;
    }

    const tempC = this.temp[iy * this.nx + ix];
    return {
      tempC,
      component,
      ix,
      iy,
      u,
      v
    };
  }
}
