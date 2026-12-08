import { clamp, computeTiltedIrradiance } from './solar.js';

export const PV_COLS = 6;   // 6 cell columns (3 substrings x 2 columns each)
export const PV_ROWS = 10;  // 10 cell rows -> 60-cell monocrystalline module
export const PV_SUBSTRINGS = 3; // Substring 0: cols 0-1, Substring 1: cols 2-3, Substring 2: cols 4-5

/**
 * Default parameters for a high-efficiency 60-cell Monocrystalline PV Module (~400 Wp STC)
 * coupled to an MPPT String/Micro Inverter.
 */
export const DEFAULT_PV_PARAMS = {
  area: 1.92,              // Module aperture area (m²), 1.06m x 1.81m
  vocStc: 41.2,            // Open-circuit voltage at STC (V) -> 20 cells per substring (~0.687V/cell)
  iscStc: 12.15,           // Short-circuit current at STC (A)
  vmpStc: 34.4,            // Voltage at MPP (STC)
  impStc: 11.63,           // Current at MPP (STC) -> P_mp_stc = 400.1 W
  alphaI: 0.00045,         // Current temp coeff (+0.045 %/°C)
  betaV: -0.0034,          // Voltage temp coeff (-0.34 %/°C)
  rs: 0.28,                // Series resistance (Ω)
  nIdeality: 1.18,         // Diode ideality factor
  tAmb: 25.0,              // Ambient temperature (°C)
  windMs: 2.5,             // Ambient wind speed (m/s) — COOLS PV cells & INCREASES efficiency!
  invEta: 0.965,           // MPPT Inverter DC->AC conversion efficiency
  cloudFactor: 1.0
};

export const DEFAULT_PV_FAULTS = {
  shadingPreset: 'none',   // 'none' | 'single_cell' | 'substring_1' | 'substring_2' | 'row_shade' | 'custom'
  shadedCells: [],         // Array of cell indices (0..59, index = row * 6 + col) when custom or preset applied
  shadeTransmittance: 0.14,// Shaded cell receives 14% diffuse irradiance
  bypassDiodeFail: false,  // Open bypass diode on shaded substring -> Hot-Spot reverse-bias heating!
  soiling: false,          // Uniform dust soiling (~28% optical loss)
  poorVentilation: false   // Blocked rear airflow (BIPV roof flush mount -> +20°C cell temp!)
};

/**
 * Resolves the 60-cell binary shade mask (Uint8Array length 60, 1 = shaded, 0 = sunlit).
 */
export function resolveShadeMask(faults = DEFAULT_PV_FAULTS) {
  const mask = new Uint8Array(PV_COLS * PV_ROWS);
  const preset = faults.shadingPreset || 'none';

  if (preset === 'single_cell') {
    // Classic leaf / bird-drop on single cell in Substring 3 (col 4, row 4 — immediately visible on default FLIR split side!)
    mask[4 * PV_COLS + 4] = 1;
  } else if (preset === 'substring_1') {
    // Chimney / pole shadow across bottom half of Substring 1 (cols 0..1, rows 6..9)
    for (let r = 6; r < 10; r++) {
      mask[r * PV_COLS + 0] = 1;
      mask[r * PV_COLS + 1] = 1;
    }
  } else if (preset === 'substring_2') {
    // Diagonal shadow across Substring 2 (cols 2..3, rows 3..7)
    for (let r = 3; r <= 7; r++) {
      mask[r * PV_COLS + 2] = 1;
      mask[r * PV_COLS + 3] = 1;
    }
  } else if (preset === 'row_shade') {
    // Bottom-row inter-row shading across all 3 substrings (row 9, all 6 cols)
    for (let c = 0; c < PV_COLS; c++) {
      mask[9 * PV_COLS + c] = 1;
    }
  } else if (preset === 'custom' && Array.isArray(faults.shadedCells)) {
    for (const idx of faults.shadedCells) {
      if (idx >= 0 && idx < mask.length) mask[idx] = 1;
    }
  }

  return mask;
}

/**
 * Computes substring-level current I(V_sub) via Single-Diode model (20 cells in series).
 */
function substringVoltageAtCurrent(I, iPh, vOcSub, rsSub, nVtSub) {
  if (I >= iPh * 0.9999) return 0;
  const i0 = iPh / (Math.exp(vOcSub / nVtSub) - 1);
  const vDiode = nVtSub * Math.log(Math.max(1e-12, (iPh - I) / i0 + 1));
  return Math.max(0, vDiode - I * rsSub);
}

/**
 * Full 60-cell 3-substring Single-Diode Photovoltaic Solver.
 *
 * Generates exact live I–V and P–V sweeps (80 points) including:
 * - Authentic staircase I–V curve & Double-Peak P–V curve (Local vs Global MPP) under partial shading
 * - Reverse-bias Hot-Spot power dissipation when a bypass diode fails
 * - Wind-coupled Faiman thermal cooling (higher wind speed -> cooler silicon -> higher Voc & P_max!)
 */
export function computePvState({
  gtTotal,
  kTauAlpha = 1.0,
  params = DEFAULT_PV_PARAMS,
  faults = DEFAULT_PV_FAULTS
}) {
  const p = { ...DEFAULT_PV_PARAMS, ...params };
  const f = { ...DEFAULT_PV_FAULTS, ...faults };

  const dustFactor = f.soiling ? 0.72 : 1.0;
  const gEff = Math.max(0, (gtTotal || 0) * clamp(kTauAlpha || 1.0, 0, 1.05) * dustFactor);

  // Wind-coupled Faiman cell temperature model:
  // T_cell = T_amb + G_eff / (U0 + U1 * v_w)
  // Poor ventilation (flush roof mount) slashes U0 & U1 -> T_cell jumps +18..24°C!
  const u0 = f.poorVentilation ? 15.2 : 25.0;
  const u1 = f.poorVentilation ? 1.8 : 6.84;
  const tCellNominal = p.tAmb + gEff / (u0 + u1 * Math.max(0, p.windMs));

  // Temperature-shifted module Voc & Isc at uniform gEff
  const dT = tCellNominal - 25.0;
  const gRatio = gEff / 1000.0;

  const vThermalFactor = 1 + p.betaV * dT;
  const iThermalFactor = 1 + p.alphaI * dT;

  const vOcModule =
    gRatio > 0.005
      ? Math.max(0, p.vocStc * vThermalFactor + 1.55 * Math.log(Math.max(0.01, gRatio)))
      : 0;
  const iScUnshaded = p.iscStc * gRatio * iThermalFactor;

  // Resolve 60-cell shade mask & per-substring bottleneck irradiance
  const shadeMask = resolveShadeMask(f);
  const shadedCount = shadeMask.reduce((acc, v) => acc + v, 0);

  const subShadedCells = [0, 0, 0];
  const subIph = [iScUnshaded, iScUnshaded, iScUnshaded];
  const shadeTrans = clamp(f.shadeTransmittance ?? 0.14, 0.05, 0.6);

  for (let r = 0; r < PV_ROWS; r++) {
    for (let c = 0; c < PV_COLS; c++) {
      if (shadeMask[r * PV_COLS + c]) {
        const s = Math.floor(c / 2); // 0, 1, 2
        subShadedCells[s]++;
      }
    }
  }

  for (let s = 0; s < PV_SUBSTRINGS; s++) {
    if (subShadedCells[s] > 0) {
      // In a series substring, the darkest shaded cell bottlenecks the entire substring's photocurrent
      subIph[s] = iScUnshaded * shadeTrans;
    }
  }

  // Sweep current I from 0 -> max(subIph) to build exact Voltage(I) for series-connected substrings!
  const vOcSub = vOcModule / PV_SUBSTRINGS;
  const rsSub = p.rs / PV_SUBSTRINGS;
  const nVtSub = 20 * p.nIdeality * 0.02585 * ((tCellNominal + 273.15) / 298.15);

  const ivCurve = []; // { v, i, p } sorted by V ascending
  const steps = 84;
  const iMaxSweep = Math.max(0.01, ...subIph);

  // Determine whether bypass diodes are healthy or failed on shaded substrings
  const hasBypassFailHotspot = f.bypassDiodeFail && shadedCount > 0 && gEff > 40;

  if (gEff <= 5 || vOcModule <= 0.5) {
    for (let k = 0; k <= 20; k++) {
      ivCurve.push({ v: 0, i: 0, p: 0 });
    }
  } else {
    // Current-parameterized sweep produces exact crisp staircase bends!
    for (let k = steps; k >= 0; k--) {
      const frac = k / steps;
      const I = iMaxSweep * frac;
      let vTotal = 0;
      let blockedByOpenDiode = false;

      for (let s = 0; s < PV_SUBSTRINGS; s++) {
        if (I <= subIph[s] * 0.999) {
          vTotal += substringVoltageAtCurrent(I, subIph[s], vOcSub, rsSub, nVtSub);
        } else {
          // Current exceeds shaded substring's photocurrent!
          if (f.bypassDiodeFail) {
            // Bypass diode is OPEN (failed)! Shaded cell is forced into reverse breakdown (~ -12V clamp)
            // limiting module current sharply and dumping huge reverse power into the shaded cell
            const excess = (I - subIph[s]) / Math.max(0.1, iScUnshaded);
            const vReverse = -Math.min(14.5, 2.5 + excess * 28.0);
            vTotal += vReverse;
            if (excess > 0.35) blockedByOpenDiode = true;
          } else {
            // Healthy bypass diode activates! Clamps substring voltage at -0.7V while healthy substrings keep delivering full current!
            vTotal -= 0.7;
          }
        }
      }

      if (vTotal >= 0 && !blockedByOpenDiode) {
        ivCurve.push({ v: vTotal, i: I, p: vTotal * I });
      }
    }

    // Ensure clean Isc point at V = 0 and Voc point at I = 0
    if (ivCurve.length === 0 || ivCurve[0].v > 0.2) {
      const iAtZero = f.bypassDiodeFail && shadedCount > 0 ? Math.min(...subIph) * 1.18 : iMaxSweep;
      ivCurve.unshift({ v: 0, i: iAtZero, p: 0 });
    }
    ivCurve.sort((a, b) => a.v - b.v);
    if (ivCurve[ivCurve.length - 1].i > 0.05) {
      ivCurve.push({ v: vOcModule, i: 0, p: 0 });
    }
  }

  // Find Global Maximum Power Point (MPP) and detect secondary Local Peak (multi-peak partial shading!)
  let mpp = { v: 0, i: 0, p: 0, idx: 0 };
  for (let k = 0; k < ivCurve.length; k++) {
    if (ivCurve[k].p > mpp.p) {
      mpp = { ...ivCurve[k], idx: k };
    }
  }

  // Detect distinct local peaks on P-V curve
  const peaks = [];
  for (let k = 2; k < ivCurve.length - 2; k++) {
    const pCur = ivCurve[k].p;
    if (
      pCur > 12 &&
      pCur >= ivCurve[k - 1].p &&
      pCur >= ivCurve[k + 1].p &&
      (pCur > ivCurve[k - 2].p || pCur > ivCurve[k + 2].p)
    ) {
      if (peaks.length === 0 || Math.abs(ivCurve[k].v - peaks[peaks.length - 1].v) > 4.5) {
        peaks.push({ ...ivCurve[k], idx: k });
      }
    }
  }
  const hasMultiPeak = peaks.length >= 2;
  const localPeak = hasMultiPeak
    ? peaks.filter((pk) => Math.abs(pk.v - mpp.v) > 4.5).sort((a, b) => b.p - a.p)[0] || null
    : null;

  const pDc = mpp.p;
  const pAc = pDc * p.invEta;
  const vMp = mpp.v;
  const iMp = mpp.i;
  const iScActual = ivCurve.length > 0 ? ivCurve[0].i : 0;
  const fillFactor = vOcModule * iScActual > 1 ? clamp(pDc / (vOcModule * iScActual), 0, 0.9) : 0;

  // Hot-spot heat power dissipated in shaded cell(s) when bypass diode fails (W per shaded cell)
  // Even when healthy bypass diode protects, minor mismatch exists; when failed, reverse-bias dumps ~38–95W into the shaded cell!
  let hotSpotWattsPerCell = 0;
  let bypassActiveCount = 0;
  for (let s = 0; s < PV_SUBSTRINGS; s++) {
    if (subShadedCells[s] > 0 && iMp > subIph[s] * 1.02) {
      if (!f.bypassDiodeFail) bypassActiveCount++;
    }
  }
  if (hasBypassFailHotspot) {
    // Shaded cell absorbs reverse power from remaining healthy substrings
    const healthySubstrings = subShadedCells.filter((cnt) => cnt === 0).length;
    const reverseDriveV = Math.max(8, healthySubstrings * 11.5);
    const reverseI = Math.max(0.8, iScUnshaded * 0.42);
    hotSpotWattsPerCell = clamp((reverseDriveV * reverseI) / Math.max(1, Math.min(4, shadedCount)), 22, 98);
  }

  // Strictly conserved Sankey energy split (relative to raw incident solar power on module area)
  const qIncident = Math.max(0, (gtTotal || 0) * p.area);
  const qOpticalLoss = Math.max(0, qIncident - gEff * p.area);
  const qInverterLoss = Math.max(0, pDc - pAc);

  // Reference unshaded thermalized silicon loss + shading mismatch loss
  const pUnshadedRef = gEff * p.area * 0.208 * Math.max(0.6, 1 + (-0.0038) * dT);
  const qShadingLoss = shadedCount > 0 ? Math.max(0, pUnshadedRef - pDc) : 0;
  const qHeatLoss = Math.max(0, qIncident - qOpticalLoss - qShadingLoss - pDc);

  const etaDc = qIncident > 10 ? clamp(pDc / qIncident, 0, 0.30) : 0;
  const etaAc = qIncident > 10 ? clamp(pAc / qIncident, 0, 0.29) : 0;
  const performanceRatio = gRatio > 0.02 ? clamp(pAc / (400.0 * gRatio), 0, 1.15) : 0;

  return {
    gEff,
    tCellNominal,
    vOc: vOcModule,
    iSc: iScActual,
    vMp,
    iMp,
    pDc,
    pAc,
    fillFactor,
    etaDc,
    etaAc,
    performanceRatio,
    ivCurve,
    mpp,
    peaks,
    hasMultiPeak,
    localPeak,
    shadeMask,
    shadedCount,
    subShadedCells,
    bypassActiveCount,
    hasBypassFailHotspot,
    hotSpotWattsPerCell,
    qIncident,
    qOpticalLoss,
    qShadingLoss,
    qHeatLoss,
    qInverterLoss,
    qUseful: pAc
  };
}

/**
 * Evaluates PV actual state vs clean, unshaded, well-ventilated reference baseline + diagnostics.
 */
export function evaluatePvWithReference(input) {
  const actual = computePvState(input);
  const ideal = computePvState({
    ...input,
    faults: DEFAULT_PV_FAULTS
  });

  const pDropPct = ideal.pAc > 10 ? clamp(((ideal.pAc - actual.pAc) / ideal.pAc) * 100, 0, 100) : 0;
  const alerts = [];
  const f = input.faults || DEFAULT_PV_FAULTS;

  if (actual.hasBypassFailHotspot) {
    alerts.push({
      severity: 'critical',
      title: 'عطل الدايود الجانبي — تشكّل بقعة ساخنة خطيرة (Hot-Spot)',
      detail: `الخلية المظلّلة تعمل بانحياز عكسي وتبدّد ~${actual.hotSpotWattsPerCell.toFixed(0)} W كحرارة مركّزة! افتح الكاميرا الحرارية FLIR لمشاهدة اشتعال الخلية.`
    });
  } else if (actual.shadedCount > 0) {
    alerts.push({
      severity: 'warning',
      title: `تظليل جزئي (${actual.shadedCount} خلية) — تفعيل ${actual.bypassActiveCount} دايود جانبي`,
      detail: actual.hasMultiPeak
        ? `ظهرَت قمّتان على منحنى P–V (محلية وعالمية) وتراجعت القدرة بنسبة ${pDropPct.toFixed(0)}%.`
        : `تراجعت قدرة الخرج بنسبة ${pDropPct.toFixed(0)}% بسبب اختناق التيار في السلسلة المظلّلة.`
    });
  }

  if (f.soiling) {
    alerts.push({
      severity: 'warning',
      title: 'تراكم غبار على زجاج اللوح الكهروضوئي',
      detail: `انخفض تيار القصر I_sc إلى ${actual.iSc.toFixed(2)} A مع ثبات تقريبي في جهد الدائرة المفتوحة V_oc.`
    });
  }

  if (f.poorVentilation) {
    alerts.push({
      severity: 'warning',
      title: 'إجهاد حراري للخلايا (ضعف التهوية الخلفية)',
      detail: `ارتفعت حرارة السيليكون إلى ${actual.tCellNominal.toFixed(1)}°C مما أزاح V_oc يساراً وخفّض القدرة؛ جرّب التبريد بالرياح!`
    });
  }

  return { actual, ideal, pDropPct, alerts };
}

/**
 * Computes 24-hour PV electrical yield (kWh/day) at given tilt & azimuth.
 */
export function computePvDailyPerformance({ lat, lon, tzOffset, dayOfYear, tiltDeg, azimuthDeg, params, faults }) {
  const hours = [];
  const pAcW = [];
  const pIdealW = [];
  const gtArr = [];
  let totalKwh = 0;
  let idealKwh = 0;
  const dtHours = 0.5;

  for (let h = 0; h <= 24; h += dtHours) {
    const irr = computeTiltedIrradiance({
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour: h,
      tiltDeg,
      azimuthDeg,
      cloudFactor: params?.cloudFactor ?? 1.0
    });
    const { actual, ideal } = evaluatePvWithReference({
      gtTotal: irr.gtTotal,
      kTauAlpha: irr.kTauAlpha,
      params,
      faults
    });
    hours.push(h);
    pAcW.push(actual.pAc);
    pIdealW.push(ideal.pAc);
    gtArr.push(irr.gtTotal);
    if (h < 24) {
      totalKwh += (actual.pAc * dtHours) / 1000;
      idealKwh += (ideal.pAc * dtHours) / 1000;
    }
  }

  return { hours, pAcW, pIdealW, gtArr, totalKwh, idealKwh };
}
