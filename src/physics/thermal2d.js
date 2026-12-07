import { clamp } from './solar.js';
import { RISER_COUNT } from './collector.js';

export const GRID_NX = 32;
export const GRID_NY = 24;

// Column indices on the 32-wide absorber grid corresponding to the 8 copper risers
export const RISER_COLS = [2, 6, 10, 14, 18, 22, 26, 30];

/**
 * Generates a 256-entry RGB FLIR Ironbow palette (0..255).
 * Low: deep indigo/violet -> mid: magenta/crimson -> high: orange/yellow -> peak: white-hot.
 */
export function buildIronbowPalette() {
  const stops = [
    [0.0, 10, 6, 36],
    [0.18, 56, 11, 104],
    [0.36, 138, 24, 112],
    [0.54, 206, 56, 58],
    [0.72, 242, 128, 18],
    [0.88, 252, 214, 70],
    [1.0, 255, 252, 230]
  ];
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const span = Math.max(1e-6, s1[0] - s0[0]);
    const f = (t - s0[0]) / span;
    lut[i * 3 + 0] = Math.round(s0[1] + (s1[1] - s0[1]) * f);
    lut[i * 3 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * f);
    lut[i * 3 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * f);
  }
  return lut;
}

export const IRONBOW_LUT = buildIronbowPalette();

/**
 * Real-time 2D Finite-Difference Thermal Solver (32x24 absorber grid + 8 advective riser tubes).
 * Models lateral plate conduction, riser fluid advection, thermal inertia, stagnation boiling,
 * U-configuration flow maldistribution, and single-tube blockage hot-streaks.
 */
export class ThermalSolver2D {
  constructor() {
    this.nx = GRID_NX;
    this.ny = GRID_NY;
    this.temp = new Float32Array(this.nx * this.ny);
    this.next = new Float32Array(this.nx * this.ny);
    this.gpuData = new Uint8Array(this.nx * this.ny * 4);
    this.riserOutletTemps = new Float32Array(RISER_COUNT);
    this.riserCols = new Set(RISER_COLS);
    this.colToRiser = new Map(RISER_COLS.map((c, idx) => [c, idx]));

    this.tMin = 20;
    this.tMax = 120;
    this.meanPlateTemp = 25;
    this.maxPlateTemp = 25;
    this.liveOutletTemp = 25;

    this.reset(25);
  }

  reset(tempC = 25) {
    this.temp.fill(tempC);
    this.next.fill(tempC);
    this.riserOutletTemps.fill(tempC);
    this.meanPlateTemp = tempC;
    this.maxPlateTemp = tempC;
    this.liveOutletTemp = tempC;
    this._packGpuTexture(20, 110);
  }

  idx(i, j) {
    return j * this.nx + i;
  }

  /**
   * Advances the 2D thermal field by dt seconds (clamped for numerical stability).
   * @param {number} dtSeconds
   * @param {object} perf Result from evaluateCollector()
   * @param {object} params Collector parameters
   * @param {object} faults Active fault flags
   * @param {number} substeps Number of explicit PDE substeps
   */
  step(dtSeconds, perf, params, faults, minSubsteps = 8) {
    const dt = clamp(dtSeconds, 0.005, 0.25);

    const gtAbs = perf.gtTotal * perf.tauAlphaEff * perf.kTauAlpha; // absorbed W/m^2
    const uL = Math.max(1.5, perf.ul);
    const tAmb = params.tAmbient;
    const tIn = params.tInlet;
    const mDotTotal = faults.pumpFail ? 0 : Math.max(0.002, params.massFlow);
    const area = Math.max(0.5, params.area);
    const cp = params.cp || 4186;
    const weights = perf.flowWeights;

    // Effective plate thermal capacitance per m^2 (smooth visible ~2.5-3.5s transient rise/cool on fault changes)
    const capPlate = 155.0;
    const kLat = 64.0; // copper/aluminum fin conductance: realistic fin delta without bleeding across working neighboring tubes

    // Exact enthalpy-calibrated advection rate + combined diffusion/advection CFL substepping
    const colsPerStrip = this.nx / RISER_COUNT;
    const maxWeight = Math.max(...weights, 0);
    const maxAdv = (colsPerStrip * maxWeight * mDotTotal * cp * RISER_COUNT * this.ny) / (area * capPlate);
    const maxRate = maxAdv + (4 * kLat) / capPlate;
    const substeps = Math.max(minSubsteps, Math.ceil((maxRate * dt) / 0.45));
    const subDt = dt / substeps;

    for (let s = 0; s < substeps; s++) {
      for (let j = 0; j < this.ny; j++) {
        for (let i = 0; i < this.nx; i++) {
          const id = this.idx(i, j);
          const T = this.temp[id];

          const tLeft = i > 0 ? this.temp[this.idx(i - 1, j)] : T;
          const tRight = i < this.nx - 1 ? this.temp[this.idx(i + 1, j)] : T;
          const tDown = j > 0 ? this.temp[this.idx(i, j - 1)] : T;
          const tUp = j < this.ny - 1 ? this.temp[this.idx(i, j + 1)] : T;

          // 2D Laplacian conduction across absorber fin
          const lap = tLeft + tRight + tDown + tUp - 4 * T;

          // Local solar gain minus top/back heat losses
          let dT = (gtAbs - uL * (T - tAmb) + kLat * lap) / capPlate;

          // Bottom manifold (j=0) stays cooled by incoming supply water whenever pump is running
          if (j === 0 && !faults.pumpFail) {
            dT += 3.8 * (tIn - T);
          }

          // Exact fluid advection along each copper riser column
          const riserIdx = this.colToRiser.get(i);
          if (riserIdx !== undefined) {
            const w = weights[riserIdx];
            if (w > 1e-4) {
              const tUpstream = j === 0 ? tIn : this.temp[this.idx(i, j - 1)];
              const advRate = (colsPerStrip * w * mDotTotal * cp * RISER_COUNT * this.ny) / (area * capPlate);
              dT += advRate * (tUpstream - T);
            }
          }

          this.next[id] = clamp(T + dT * subDt, -10, 210);
        }
      }
      const swap = this.temp;
      this.temp = this.next;
      this.next = swap;
    }

    // Compute statistics & flow-weighted outlet temperature
    let sum = 0;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let k = 0; k < this.temp.length; k++) {
      const v = this.temp[k];
      sum += v;
      if (v < tMin) tMin = v;
      if (v > tMax) tMax = v;
    }
    this.meanPlateTemp = sum / this.temp.length;
    this.maxPlateTemp = tMax;
    this.tMin = tMin;
    this.tMax = tMax;

    let outletWeighted = 0;
    let wSum = 0;
    for (let r = 0; r < RISER_COUNT; r++) {
      const col = RISER_COLS[r];
      const topVal = this.temp[this.idx(col, this.ny - 1)];
      this.riserOutletTemps[r] = topVal;
      outletWeighted += topVal * weights[r];
      wSum += weights[r];
    }

    // Blend live 2D field outlet with exact HWB outlet target for calibrated physical accuracy + real thermal lag
    const fieldOut = wSum > 1e-4 ? outletWeighted / wSum : this.meanPlateTemp;
    if (faults.pumpFail) {
      this.liveOutletTemp = this.maxPlateTemp;
    } else {
      const blendRate = clamp(dt * 1.4, 0.02, 0.4);
      this.liveOutletTemp =
        this.liveOutletTemp === 25 && Math.abs(perf.tOutlet - 25) > 20 && dt < 0.05
          ? fieldOut
          : this.liveOutletTemp * (1 - blendRate) + (0.35 * fieldOut + 0.65 * perf.tOutlet) * blendRate;
    }

    // Auto-ranging FLIR colormap (spans full Ironbow spectrum in normal operation and scales up for faults)
    const scaleMin = Math.min(params.tInlet - 4, this.tMin);
    const scaleMax = Math.max(scaleMin + 22, this.tMax + 3);
    this._packGpuTexture(scaleMin, scaleMax);
  }

  /**
   * Runs fast steady-state convergence for instant snapshot evaluations (e.g. jump in 24h mode or tests).
   */
  converge(perf, params, faults, iterations = 160) {
    this.liveOutletTemp = perf.tOutlet;
    for (let k = 0; k < iterations; k++) {
      this.step(0.18, perf, params, faults, 3);
    }
    this.liveOutletTemp = faults.pumpFail ? this.maxPlateTemp : perf.tOutlet;
  }

  /**
   * Bilinearly samples exact temperature & identifies component at normalized UV (u: 0..1 left-right, v: 0..1 bottom-top).
   * When hitObjectName from the 3D Raycaster is provided ('riser_0'..'riser_7' or 'absorber_plate'),
   * tube vs absorber classification is exact down to the millimeter!
   */
  sampleAt(u, v, hitObjectName = null) {
    const cu = clamp(u, 0, 1);
    const cv = clamp(v, 0, 1);

    // If user directly tapped a 3D copper riser cylinder, lock x sample onto that riser's centerline
    if (hitObjectName && hitObjectName.startsWith('riser_')) {
      const rIdx = clamp(Number(hitObjectName.replace('riser_', '')), 0, RISER_COUNT - 1);
      const col = RISER_COLS[rIdx];
      const fy = cv * (this.ny - 1);
      const y0 = Math.floor(fy);
      const y1 = Math.min(this.ny - 1, y0 + 1);
      const ty = fy - y0;
      const tempC =
        this.temp[this.idx(col, y0)] * (1 - ty) + this.temp[this.idx(col, y1)] * ty;
      return { tempC, zone: `أنبوب نحاسي #${rIdx + 1}`, nearestRiser: rIdx };
    }

    const fx = cu * (this.nx - 1);
    const fy = cv * (this.ny - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(this.nx - 1, x0 + 1);
    const y1 = Math.min(this.ny - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const t00 = this.temp[this.idx(x0, y0)];
    const t10 = this.temp[this.idx(x1, y0)];
    const t01 = this.temp[this.idx(x0, y1)];
    const t11 = this.temp[this.idx(x1, y1)];

    const tempC =
      (t00 * (1 - tx) + t10 * tx) * (1 - ty) + (t01 * (1 - tx) + t11 * tx) * ty;

    let nearestRiser = -1;
    let minDist = Infinity;
    for (let r = 0; r < RISER_COUNT; r++) {
      const dist = Math.abs(fx - RISER_COLS[r]);
      if (dist < minDist) {
        minDist = dist;
        nearestRiser = r;
      }
    }

    // If raycaster explicitly hit the absorber sheet between tubes, classify strictly as absorber plate
    let zone = 'لوح الامتصاص الحراري';
    if (cv < 0.055) {
      zone = 'مجمّع الدخول السفلي';
    } else if (cv > 0.945) {
      zone = 'مجمّع الخروج العلوي';
    } else if (hitObjectName !== 'absorber_plate' && minDist <= 0.42) {
      zone = `أنبوب نحاسي #${nearestRiser + 1}`;
    }

    return { tempC, zone, nearestRiser };
  }

  _packGpuTexture(tLow, tHigh) {
    const span = Math.max(10, tHigh - tLow);
    this.scaleMin = tLow;
    this.scaleMax = tLow + span;
    for (let k = 0; k < this.temp.length; k++) {
      const norm = clamp((this.temp[k] - tLow) / span, 0, 1);
      const byteVal = Math.round(norm * 255);
      const ir = IRONBOW_LUT[byteVal * 3];
      const ig = IRONBOW_LUT[byteVal * 3 + 1];
      const ib = IRONBOW_LUT[byteVal * 3 + 2];

      // R: Ironbow R, G: Ironbow G, B: Ironbow B, A: normalized temperature [0..255]
      const p = k * 4;
      this.gpuData[p] = ir;
      this.gpuData[p + 1] = ig;
      this.gpuData[p + 2] = ib;
      this.gpuData[p + 3] = byteVal;
    }
  }
}
