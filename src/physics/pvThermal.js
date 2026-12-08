import { clamp } from './solar.js';
import { IRONBOW_LUT } from './thermal2d.js';
import { PV_COLS, PV_ROWS } from './pv.js';

export const PV_GRID_NX = 30; // 5 thermal nodes per cell column (6 * 5 = 30)
export const PV_GRID_NY = 20; // 2 thermal nodes per cell row (10 * 2 = 20)

/**
 * Real-time 2D Transient Thermal Solver for 60-Cell PV Module.
 *
 * Maps 1-to-1 onto the 6×10 silicon cell matrix with realistic lateral glass/silicon conduction.
 * - Sunlit cells settle smoothly to Faiman wind-cooled T_cell (~42–55°C; higher if poorly ventilated).
 * - Shaded cells with HEALTHY bypass diode cool slightly below sunlit cells (~36–44°C).
 * - Shaded cells with FAILED bypass diode dissipate reverse-bias power and gradually heat up into
 *   a burning crimson/white Hot-Spot (120–145°C) with realistic lateral thermal halo into neighbors!
 */
export class PvThermalSolver {
  constructor() {
    this.nx = PV_GRID_NX;
    this.ny = PV_GRID_NY;
    this.temp = new Float32Array(this.nx * this.ny);
    this.next = new Float32Array(this.nx * this.ny);
    this.gpuData = new Uint8Array(this.nx * this.ny * 4);

    this.tMin = 20;
    this.tMax = 70;
    this.maxCellTemp = 25;
    this.reset(25);
  }

  reset(tInit = 25) {
    this.temp.fill(tInit);
    this.next.fill(tInit);
    this.maxCellTemp = tInit;
    this.updateTexture();
  }

  step(dt, pvState, params, faults) {
    const clampedDt = clamp(dt, 0.005, 0.06);
    const nx = this.nx;
    const ny = this.ny;
    const tAmb = params.tAmb ?? 25;
    const tNom = pvState.tCellNominal ?? tAmb;
    const shadeMask = pvState.shadeMask;
    const hotspotActive = !!pvState.hasBypassFailHotspot;
    const hotspotRise = hotspotActive ? clamp(pvState.hotSpotWattsPerCell * 1.18, 45, 102) : 0;

    // Smooth thermal inertia (~1.8s normal, ~2.2s for hot-spot build-up so user watches it ignite gradually!)
    const alphaNorm = clamp(clampedDt / 1.8, 0.005, 0.14);
    const alphaHot = clamp(clampedDt / 2.2, 0.006, 0.12);
    const kDiff = 0.028; // Inter-cell EVA/glass lateral conduction creates realistic warm halo without washing out the hot-spot

    for (let j = 0; j < ny; j++) {
      const cellRow = Math.min(PV_ROWS - 1, Math.floor((j / ny) * PV_ROWS));
      for (let i = 0; i < nx; i++) {
        const cellCol = Math.min(PV_COLS - 1, Math.floor((i / nx) * PV_COLS));
        const cellIdx = cellRow * PV_COLS + cellCol;
        const isShaded = shadeMask ? shadeMask[cellIdx] === 1 : false;

        const idx = j * nx + i;
        const T = this.temp[idx];

        const tL = i > 0 ? this.temp[idx - 1] : T;
        const tR = i < nx - 1 ? this.temp[idx + 1] : T;
        const tD = j > 0 ? this.temp[idx - nx] : T;
        const tU = j < ny - 1 ? this.temp[idx + nx] : T;
        const lap = tL + tR + tD + tU - 4 * T;

        // Slight realistic frame edge cooling (~1.5°C cooler near perimeter aluminum frame)
        const edgeCool = i === 0 || i === nx - 1 || j === 0 || j === ny - 1 ? -1.4 : 0;

        let target;
        let alpha = alphaNorm;
        if (isShaded) {
          if (hotspotActive) {
            // Reverse-bias burning Hot-Spot!
            target = Math.min(152, tNom + hotspotRise);
            alpha = alphaHot;
          } else {
            // Protected by bypass diode: shaded cell receives less sun -> slightly cooler than sunlit cells
            target = tAmb + (tNom - tAmb) * 0.42 + 4.0;
          }
        } else {
          target = tNom + edgeCool;
        }

        this.next[idx] = clamp(T + (target - T) * alpha + kDiff * lap * 0.2, tAmb - 5, 160);
      }
    }

    const tmp = this.temp;
    this.temp = this.next;
    this.next = tmp;

    this.updateTexture();
  }

  converge(pvState, params, faults, steps = 80) {
    for (let s = 0; s < steps; s++) {
      this.step(0.05, pvState, params, faults);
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
    this.maxCellTemp = mx;
    this.tMin = Math.min(mn, 24);
    this.tMax = Math.max(this.tMin + 24, mx);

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
   * Samples exact cell coordinates (row 1..10, col 1..6), substring (1..3), and temperature.
   */
  sampleAt(u, v, pvState = null) {
    const ix = clamp(Math.floor(u * this.nx), 0, this.nx - 1);
    // v = 0 at top row, v = 1 at bottom row (matching PlaneGeometry UV -> cell grid)
    const iy = clamp(Math.floor(v * this.ny), 0, this.ny - 1);
    const col = clamp(Math.floor(u * PV_COLS), 0, PV_COLS - 1);
    const row = clamp(Math.floor(v * PV_ROWS), 0, PV_ROWS - 1);
    const cellIdx = row * PV_COLS + col;
    const sub = Math.floor(col / 2) + 1;
    const tempC = this.temp[iy * this.nx + ix];
    const isShaded = pvState?.shadeMask?.[cellIdx] === 1;
    const isHotspot = isShaded && !!pvState?.hasBypassFailHotspot;

    let tag = `خلية (${row + 1}، ${col + 1}) — سلسلة ${sub}`;
    if (isHotspot) {
      tag = `بقعة ساخنة! خلية (${row + 1}، ${col + 1}) — دايود D${sub} معطّل`;
    } else if (isShaded) {
      tag = `خلية مظلّلة (${row + 1}، ${col + 1}) — سلسلة ${sub}`;
    }

    return {
      tempC,
      component: tag,
      cellIdx,
      row,
      col,
      substring: sub,
      isShaded,
      isHotspot,
      u,
      v
    };
  }
}
