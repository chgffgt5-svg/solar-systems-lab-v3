import {
  clamp,
  degToRad,
  computeSolarPosition,
  computeWinterWindowPitchCore
} from './solar.js';
import {
  CAPEX_BENCHMARKS,
  COMMERCIAL_FPC_COLLECTOR,
  COMMERCIAL_PTC_COLLECTOR,
  COMMERCIAL_PV_MODULES,
  DATA_TAGS,
  ENERGY_TARIFF_PROFILES,
  getCommercialPvModule,
  sanitizeTariffUsd
} from './referenceData.js';

/**
 * Unified Financial & Solar Design Constants (Single Source of Truth -> referenceData.js)
 */
export const EQUIV_SUN_DAYS_YR = 365;
export const DEFAULT_TARIFF_USD = ENERGY_TARIFF_PROFILES.libya_subsidized.tariffUsd;

export const PV_MODULE_PRESETS = {
  jinko_440: {
    id: 'jinko_440',
    label: COMMERCIAL_PV_MODULES.jinko_440.label,
    shortLabel: COMMERCIAL_PV_MODULES.jinko_440.shortLabel,
    watts: COMMERCIAL_PV_MODULES.jinko_440.wp,
    lengthM: COMMERCIAL_PV_MODULES.jinko_440.lengthM,
    widthM: COMMERCIAL_PV_MODULES.jinko_440.widthM,
    areaM2: COMMERCIAL_PV_MODULES.jinko_440.areaM2,
    effPct: Number((COMMERCIAL_PV_MODULES.jinko_440.effStc * 100).toFixed(1)),
    gammaPmp: COMMERCIAL_PV_MODULES.jinko_440.gammaPmp,
    source: COMMERCIAL_PV_MODULES.jinko_440.source,
    date: COMMERCIAL_PV_MODULES.jinko_440.date
  },
  jinko_580: {
    id: 'jinko_580',
    label: COMMERCIAL_PV_MODULES.jinko_580.label,
    shortLabel: COMMERCIAL_PV_MODULES.jinko_580.shortLabel,
    watts: COMMERCIAL_PV_MODULES.jinko_580.wp,
    lengthM: COMMERCIAL_PV_MODULES.jinko_580.lengthM,
    widthM: COMMERCIAL_PV_MODULES.jinko_580.widthM,
    areaM2: COMMERCIAL_PV_MODULES.jinko_580.areaM2,
    effPct: Number((COMMERCIAL_PV_MODULES.jinko_580.effStc * 100).toFixed(1)),
    gammaPmp: COMMERCIAL_PV_MODULES.jinko_580.gammaPmp,
    source: COMMERCIAL_PV_MODULES.jinko_580.source,
    date: COMMERCIAL_PV_MODULES.jinko_580.date
  }
};

export function getModuleSpec(presetId = 'jinko_440') {
  if (PV_MODULE_PRESETS[presetId]) return PV_MODULE_PRESETS[presetId];
  const resolved = getCommercialPvModule(presetId);
  return PV_MODULE_PRESETS[resolved.id] || PV_MODULE_PRESETS.jinko_440;
}

export function getModuleFootprint(presetId = 'jinko_440', orientationMode = 'portrait') {
  const spec = getModuleSpec(presetId);
  const isLandscape = orientationMode === 'landscape';
  return {
    ...spec,
    orientationMode: isLandscape ? 'landscape' : 'portrait',
    chordM: isLandscape ? spec.widthM : spec.lengthM,
    acrossM: isLandscape ? spec.lengthM : spec.widthM
  };
}

export function getHemisphereEquatorDir(lat = 32.85) {
  return lat >= 0 ? 'جنوب (180°)' : 'شمال (0°)';
}

/**
 * Single Unified Row Pitch Function across Sizing, Shading Studio, and 3-System Benchmark.
 * Uses exact Winter Solstice 09:00–15:00 window (Dec 21 NH / Jun 21 SH) without arbitrary pitch caps,
 * OR N-S axis tracking spacing for PTC concentrators.
 */
export function computeUnifiedRowPitch({
  lat = 32.85,
  tiltDeg = 30,
  azimuthDeg = null,
  moduleLengthM = null,
  activeSystem = 'pv',
  orientationMode = 'portrait',
  modulePresetId = 'jinko_440',
  apertureWidthM = null,
  useEconomicCap = false
} = {}) {
  if (activeSystem === 'concentrator') {
    const ap = clamp(apertureWidthM || COMMERCIAL_PTC_COLLECTOR.apertureWidthM, 0.9, 5.5);
    const targetGcr = COMMERCIAL_PTC_COLLECTOR.targetGcr; // 0.35 -> ~2.85x aperture pitch
    const trackingRollDeg = 60;
    const projected = ap * Math.cos(degToRad(trackingRollDeg));
    const pitchM = Number((ap / targetGcr).toFixed(3));
    const gcrPct = Number(clamp((ap / Math.max(0.1, pitchM)) * 100, 15, 65).toFixed(1));
    const alphaWinterDeg = clamp(90 - Math.abs(lat) - 23.44, 5.0, 66.5);
    return {
      alphaWinterDeg: Number(alphaWinterDeg.toFixed(2)),
      worstWindowAltDeg: Number(alphaWinterDeg.toFixed(2)),
      tiltDeg: trackingRollDeg,
      moduleLengthM: ap,
      projectedFootprint: Number(projected.toFixed(3)),
      rowHeight: Number((ap * Math.sin(degToRad(trackingRollDeg))).toFixed(3)),
      shadowClearance: Number(Math.max(0, pitchM - projected).toFixed(3)),
      pitchM,
      exactZeroShadePitchM: pitchM,
      economicPitchM: pitchM,
      gcrPct,
      rowType: 'تتبع أحادي المحور N-S (PTC — GCR ~35%)'
    };
  }

  let chordM = moduleLengthM;
  if (!chordM || chordM <= 0) {
    if (activeSystem === 'flatplate') {
      chordM =
        orientationMode === 'landscape'
          ? COMMERCIAL_FPC_COLLECTOR.widthM
          : COMMERCIAL_FPC_COLLECTOR.lengthM;
    } else {
      chordM = getModuleFootprint(modulePresetId, orientationMode).chordM;
    }
  }

  const core = computeWinterWindowPitchCore({
    lat,
    tiltDeg,
    azimuthDeg,
    chordM
  });

  const activePitch = useEconomicCap ? core.economicPitchM : core.pitchM;
  return {
    ...core,
    pitchM: activePitch,
    exactZeroShadePitchM: core.pitchM,
    gcrPct: Number(clamp((chordM / Math.max(0.1, activePitch)) * 100, 5, 98).toFixed(1)),
    rowType:
      activeSystem === 'flatplate'
        ? 'صفوف حرارية ثابتة (FPC — 9ص إلى 3م شتاءً)'
        : 'صفوف كهروضوئية ثابتة (PV — 9ص إلى 3م شتاءً)'
  };
}

/**
 * Global Latitude Verification Table (Dec 21 NH / Jun 21 SH, 09:00–15:00 solar time).
 */
export function buildLatitudePitchVerificationTable(moduleLengthM = COMMERCIAL_PV_MODULES.jinko_440.lengthM) {
  const latitudes = [0, 15, 27, 33, 45, 52, -33];
  return latitudes.map((lat) => {
    const tiltDeg = Math.max(10, Math.round(Math.abs(lat)));
    const res = computeWinterWindowPitchCore({ lat, tiltDeg, chordM: moduleLengthM });
    return {
      lat,
      tiltDeg,
      azimuthDeg: res.azimuthDeg,
      worstWindowAltDeg: res.worstWindowAltDeg,
      zeroShadePitchM: Number(res.pitchM.toFixed(2)),
      economicPitchM: Number(res.economicPitchM.toFixed(2)),
      gcrPct: res.gcrPct
    };
  });
}

/**
 * Classifies cardinal side of an obstacle azimuth relative to the roof and evaluates
 * exact Winter Solstice (09:00–15:00) directional shadow encroachment rect onto the roof.
 */
export function computeDirectionalObstacleSetback({
  lat = 32.85,
  obstacle = {},
  roofLengthM = 14,
  roofWidthM = 11
} = {}) {
  const heightM = clamp(Number(obstacle.heightM) || 0, 0, 120);
  const distM = clamp(Number(obstacle.distM) || 0, 0.5, 120);
  const widthM = clamp(Number(obstacle.widthM) || 6, 1.5, Math.max(roofLengthM, roofWidthM) * 2.5);
  const rawAz =
    obstacle.azDeg === undefined || obstacle.azDeg === null || obstacle.azDeg === ''
      ? lat >= 0
        ? 180
        : 0
      : Number(obstacle.azDeg);
  const azDeg = ((Number.isFinite(rawAz) ? rawAz : lat >= 0 ? 180 : 0) % 360 + 360) % 360;

  if (!obstacle || obstacle.type === 'none' || heightM <= 0.2) {
    return null;
  }

  const winterDoy = lat >= 0 ? 355 : 172;
  const obsSin = Math.sin(degToRad(azDeg));
  const obsCos = Math.cos(degToRad(azDeg));

  let maxEncroachM = 0;
  let worstHour = 12;
  let maxShadowLenM = 0;

  for (let sh = 9.0; sh <= 15.0; sh += 0.5) {
    const sun = computeSolarPosition({
      lat,
      lon: 0,
      tzOffset: 0,
      dayOfYear: winterDoy,
      civilHour: sh
    });
    if (sun.U <= 0.06) continue;
    const horizLen = Math.hypot(sun.E, sun.N);
    if (horizLen < 0.05) continue;
    const tanAlt = sun.U / horizLen;
    const totalShadowLen = heightM / Math.max(0.1, tanAlt);
    const alignment = (sun.E / horizLen) * obsSin + (sun.N / horizLen) * obsCos;
    if (alignment <= 0.12) continue;

    const normalShadow = totalShadowLen * alignment;
    const inward = Math.max(0, normalShadow - distM);
    if (normalShadow > maxShadowLenM) maxShadowLenM = normalShadow;
    if (inward > maxEncroachM) {
      maxEncroachM = inward;
      worstHour = sh;
    }
  }

  let side = 'south';
  let sideAr = 'الجنوب';
  if (azDeg > 45 && azDeg <= 135) {
    side = 'east';
    sideAr = 'الشرق';
  } else if (azDeg > 135 && azDeg <= 225) {
    side = 'south';
    sideAr = 'الجنوب';
  } else if (azDeg > 225 && azDeg <= 315) {
    side = 'west';
    sideAr = 'الغرب';
  } else {
    side = 'north';
    sideAr = 'الشمال';
  }

  let rect = null;
  if (maxEncroachM > 0.05) {
    if (side === 'south') {
      const span = Math.min(roofLengthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofWidthM * 0.88, maxEncroachM);
      rect = { x: (roofLengthM - span) * 0.5, y: 0, w: span, h: d, side, encroachM: d };
    } else if (side === 'north') {
      const span = Math.min(roofLengthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofWidthM * 0.88, maxEncroachM);
      rect = { x: (roofLengthM - span) * 0.5, y: Math.max(0, roofWidthM - d), w: span, h: d, side, encroachM: d };
    } else if (side === 'east') {
      const span = Math.min(roofWidthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofLengthM * 0.88, maxEncroachM);
      rect = { x: Math.max(0, roofLengthM - d), y: (roofWidthM - span) * 0.5, w: d, h: span, side, encroachM: d };
    } else {
      const span = Math.min(roofWidthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofLengthM * 0.88, maxEncroachM);
      rect = { x: 0, y: (roofWidthM - span) * 0.5, w: d, h: span, side, encroachM: d };
    }
  }

  return {
    id: obstacle.id || 'obs-1',
    label: obstacle.label || 'عائق مجاور',
    type: obstacle.type || 'wall',
    source: obstacle.source || DATA_TAGS.MANUAL,
    heightM,
    distM,
    widthM,
    azDeg,
    side,
    sideAr,
    maxShadowLenM,
    encroachM: maxEncroachM,
    // Array-edge setback required inward from obstacle wall (never alters obstacle.distM)
    recommendedArraySetbackM: Number(Math.max(0, maxEncroachM).toFixed(2)),
    recommendedSetbackDistM: Math.max(distM, maxShadowLenM),
    worstHour,
    rect
  };
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w - 0.04 &&
    a.x + a.w > b.x + 0.04 &&
    a.y < b.y + b.h - 0.04 &&
    a.y + a.h > b.y + 0.04
  );
}

/**
 * Case A (No Obstacle) vs Case B (Obstacles Present: Option 1 Safe Setback vs Option 2 Install in Shade).
 * Supports real array setback inside the roof (`arraySetbackM`) without altering obstacle position,
 * true 12-month unit/kWp annual yields, commercial module specs, and unified CAPEX/tariff math.
 */
export function computeRoofLayoutScenarios({
  lat = 32.85,
  activeSystem = 'pv',
  tiltDeg = 30,
  orientationMode = 'portrait',
  modulePresetId = 'jinko_440',
  roofAreaM2 = 150,
  roofLengthM = null,
  roofWidthM = null,
  roofSource = DATA_TAGS.ASSUMPTION,
  obstacles = [],
  customPitchM = null,
  customRowCount = null,
  arraySetbackM = 0,
  unitAnnualKwh = null,
  unitDailyKwh = 2.4,
  unitRatingKw = null,
  tariffUsd = DEFAULT_TARIFF_USD,
  omPct = null,
  capexPerUnit = null,
  useEconomicPitchCap = false
} = {}) {
  const safeArea = clamp(Number(roofAreaM2) || 150, 12, 50000);
  const L_roof =
    roofLengthM && roofLengthM > 3
      ? clamp(Number(roofLengthM), 3.5, 400)
      : Math.sqrt(safeArea * 1.22);
  const W_roof =
    roofWidthM && roofWidthM > 3
      ? clamp(Number(roofWidthM), 3.5, 400)
      : safeArea / L_roof;

  const marginM = safeArea >= 200 ? 0.9 : safeArea >= 100 ? 0.7 : 0.5;
  const walkwayM = safeArea >= 120 ? 0.8 : 0;
  const innerL = Math.max(2.0, L_roof - 2 * marginM);
  const innerW = Math.max(2.0, W_roof - 2 * marginM);
  const netDepthAfterWalkway = Math.max(1.5, innerW - walkwayM);
  const usableAreaNoObsM2 = Math.max(3, innerL * netDepthAfterWalkway);
  const usableRatioPct = clamp((usableAreaNoObsM2 / safeArea) * 100, 35, 96);

  const modSpec = getModuleFootprint(modulePresetId, orientationMode);
  let unitChordM = modSpec.chordM;
  let unitAcrossM = modSpec.acrossM;
  let unitApertureM2 = modSpec.areaM2;
  let ratingKw = unitRatingKw ?? modSpec.watts / 1000;
  let unitCapex = capexPerUnit ?? Math.round((modSpec.watts / 1000) * CAPEX_BENCHMARKS.pvUsdPerKw.value);
  let effectiveOmPct = omPct ?? CAPEX_BENCHMARKS.pvUsdPerKw.opexPctYr * 100;

  if (activeSystem === 'flatplate') {
    const isLand = orientationMode === 'landscape';
    unitChordM = isLand ? COMMERCIAL_FPC_COLLECTOR.widthM : COMMERCIAL_FPC_COLLECTOR.lengthM;
    unitAcrossM = isLand ? COMMERCIAL_FPC_COLLECTOR.lengthM : COMMERCIAL_FPC_COLLECTOR.widthM;
    unitApertureM2 = COMMERCIAL_FPC_COLLECTOR.apertureAreaM2;
    ratingKw = unitRatingKw ?? Number((unitApertureM2 * 0.7).toFixed(2));
    unitCapex = capexPerUnit ?? Math.round(unitApertureM2 * CAPEX_BENCHMARKS.fpcUsdPerM2.value);
    effectiveOmPct = omPct ?? CAPEX_BENCHMARKS.fpcUsdPerM2.opexPctYr * 100;
  } else if (activeSystem === 'concentrator') {
    unitChordM = COMMERCIAL_PTC_COLLECTOR.apertureWidthM;
    unitAcrossM = COMMERCIAL_PTC_COLLECTOR.lengthM;
    unitApertureM2 = COMMERCIAL_PTC_COLLECTOR.apertureAreaM2;
    ratingKw = unitRatingKw ?? Number((unitApertureM2 * 0.65).toFixed(2));
    unitCapex = capexPerUnit ?? Math.round(unitApertureM2 * CAPEX_BENCHMARKS.ptcUsdPerM2.value);
    effectiveOmPct = omPct ?? CAPEX_BENCHMARKS.ptcUsdPerM2.opexPctYr * 100;
  }

  const pitchInfo = computeUnifiedRowPitch({
    lat,
    tiltDeg,
    moduleLengthM: activeSystem === 'pv' ? unitChordM : undefined,
    activeSystem,
    orientationMode,
    modulePresetId,
    apertureWidthM: activeSystem === 'concentrator' ? COMMERCIAL_PTC_COLLECTOR.apertureWidthM : undefined,
    useEconomicCap: useEconomicPitchCap
  });

  const pitchM = clamp(Number(customPitchM) > 0 ? Number(customPitchM) : pitchInfo.pitchM, 0.9, 18);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const rowFootprintM =
    activeSystem === 'concentrator'
      ? COMMERCIAL_PTC_COLLECTOR.apertureWidthM * 0.85
      : Math.max(0.4, unitChordM * Math.cos(betaRad));

  const obsArray = Array.isArray(obstacles) ? obstacles : [];
  const obstacleReports = obsArray
    .map((o, idx) =>
      computeDirectionalObstacleSetback({
        lat,
        obstacle: { ...o, id: o.id || `obs-${idx + 1}` },
        roofLengthM: L_roof,
        roofWidthM: W_roof
      })
    )
    .filter(Boolean);

  const keepoutRects = obstacleReports
    .filter((r) => r.rect)
    .map((r) => ({
      ...r.rect,
      id: r.id,
      label: r.label,
      source: r.source,
      encroachM: r.encroachM,
      heightM: r.heightM,
      distM: r.distM
    }));

  const appliedArraySetbackM = clamp(Number(arraySetbackM) || 0, 0, Math.max(0, innerW - rowFootprintM - 0.2));
  const walkwayRect =
    walkwayM > 0
      ? { x: marginM, y: marginM + (innerW - walkwayM) * 0.5, w: innerL, h: walkwayM }
      : null;

  const colStep = unitAcrossM + 0.03;
  const colsMax = Math.max(1, Math.floor((innerL + 0.03) / colStep));

  const generateRowYs = (extraFrontSetback = 0) => {
    const ys = [];
    const yStart = marginM + extraFrontSetback;
    const yEnd = W_roof - marginM - rowFootprintM;
    if (yEnd >= yStart - 0.05) {
      let curY = yStart;
      let guard = 0;
      while (curY <= yEnd + 0.05 && guard < 120) {
        guard++;
        const rowRect = { x: marginM, y: curY, w: innerL, h: rowFootprintM };
        if (walkwayRect && rectsOverlap(rowRect, walkwayRect)) {
          curY = walkwayRect.y + walkwayRect.h + 0.15;
          continue;
        }
        ys.push(curY);
        curY += pitchM;
      }
    }
    if (ys.length === 0) {
      ys.push(Math.max(0.2, Math.min(W_roof - rowFootprintM - 0.2, yStart)));
    }
    return ys;
  };

  const baseRowYs = generateRowYs(0);
  const setbackRowYs = appliedArraySetbackM > 0.05 ? generateRowYs(appliedArraySetbackM) : baseRowYs;
  const theoreticalMaxRows = baseRowYs.length;

  const applyManualRows = (arr) => {
    if (!(customRowCount && Number(customRowCount) > 0)) return arr;
    const wanted = clamp(Math.round(Number(customRowCount)), 1, 80);
    if (wanted <= arr.length) return arr.slice(0, wanted);
    const ext = [...arr];
    let lastY = ext[ext.length - 1];
    for (let k = ext.length; k < wanted; k++) {
      lastY += pitchM;
      ext.push(lastY);
    }
    return ext;
  };

  const effectiveRowYs = applyManualRows(setbackRowYs);

  const caseASlots = [];
  const option1Slots = [];
  const option2Slots = [];
  let shadedSlotsCount = 0;

  baseRowYs.forEach((ry, rowIdx) => {
    for (let c = 0; c < colsMax; c++) {
      const slot = {
        rowIdx,
        colIdx: c,
        x: marginM + c * colStep,
        y: ry,
        w: unitAcrossM,
        h: rowFootprintM,
        inShade: false
      };
      const overlapsObs = keepoutRects.some((kr) => rectsOverlap(slot, kr));
      caseASlots.push(slot);
      option2Slots.push({ ...slot, inShade: overlapsObs });
      if (overlapsObs) {
        shadedSlotsCount++;
      } else if (appliedArraySetbackM <= 0.05) {
        option1Slots.push(slot);
      }
    }
  });

  if (appliedArraySetbackM > 0.05) {
    effectiveRowYs.forEach((ry, rowIdx) => {
      for (let c = 0; c < colsMax; c++) {
        const slot = {
          rowIdx,
          colIdx: c,
          x: marginM + c * colStep,
          y: ry,
          w: unitAcrossM,
          h: rowFootprintM,
          inShade: false
        };
        const overlapsObs = keepoutRects.some((kr) => rectsOverlap(slot, kr));
        if (!overlapsObs) option1Slots.push(slot);
      }
    });
  }

  const rowPitchDeficitRatio = Math.max(0, (pitchInfo.exactZeroShadePitchM - pitchM) / Math.max(0.4, pitchInfo.exactZeroShadePitchM));
  const rowFraction = effectiveRowYs.length > 1 ? (effectiveRowYs.length - 1) / effectiveRowYs.length : 0;
  const selfShadingLossPct = clamp(rowPitchDeficitRatio * rowFraction * 28, 0, 35);
  const caseASafPct = clamp(100 - selfShadingLossPct, 55, 100);

  const safeUnitAnnual =
    unitAnnualKwh != null && Number.isFinite(Number(unitAnnualKwh)) && Number(unitAnnualKwh) > 0
      ? Number(unitAnnualKwh)
      : Math.max(10, Number(unitDailyKwh) || 2.4) * EQUIV_SUN_DAYS_YR;

  const tariff = sanitizeTariffUsd(tariffUsd);

  const calcFin = (count, safPct) => {
    const kwp = Number((count * ratingKw).toFixed(2));
    const apertureM2 = Number((count * unitApertureM2).toFixed(1));
    const annualKwh = Math.round(count * safeUnitAnnual * (safPct / 100));
    const annualUsd = Math.round(annualKwh * tariff);
    const capexUsd = Math.round(count * unitCapex);
    const annualOm = capexUsd * (effectiveOmPct / 100);
    const netAnnual = Math.max(1, annualUsd - annualOm);
    const paybackYr = capexUsd > 0 ? Number(clamp(capexUsd / netAnnual, 0.5, 99.9).toFixed(1)) : 0;
    return { count, kwp, apertureM2, annualKwh, annualUsd, capexUsd, paybackYr, safPct: Number(safPct.toFixed(1)) };
  };

  const caseAMetrics = calcFin(caseASlots.length, caseASafPct);
  const opt1Metrics = calcFin(option1Slots.length, caseASafPct);

  const totalSlots = Math.max(1, option2Slots.length);
  const shadedFraction = shadedSlotsCount / totalSlots;
  const maxObsLossFactor = obstacleReports.reduce(
    (mx, r) => Math.max(mx, clamp((r.encroachM / Math.max(1.5, r.distM + r.encroachM)) * 0.55 + 0.15, 0.18, 0.65)),
    0
  );
  const opt2SafPct = clamp(caseASafPct * (1 - shadedFraction * maxObsLossFactor), 20, caseASafPct);
  const opt2Metrics = calcFin(option2Slots.length, opt2SafPct);
  const unshadedEquivalentOpt2 = calcFin(option2Slots.length, caseASafPct);
  const opt2LostKwhYr = Math.max(0, unshadedEquivalentOpt2.annualKwh - opt2Metrics.annualKwh);
  const opt2LostUsdYr = Math.round(opt2LostKwhYr * tariff);

  const keepoutAreaApproxM2 = clamp(
    keepoutRects.reduce((sum, r) => sum + r.w * r.h, 0),
    0,
    usableAreaNoObsM2 * 0.92
  );
  const clearUsableAreaM2 = Math.max(0, usableAreaNoObsM2 - keepoutAreaApproxM2);
  const hasObstacle = keepoutRects.length > 0 || obstacleReports.length > 0;
  const hasSignificantEncroachment = keepoutRects.length > 0 && shadedSlotsCount > 0;

  const recommendedOption =
    opt1Metrics.count >= 2 && opt1Metrics.paybackYr <= opt2Metrics.paybackYr + 0.4
      ? 'option1'
      : opt2Metrics.annualUsd > opt1Metrics.annualUsd * 1.15
      ? 'option2'
      : 'option1';

  return {
    activeSystem,
    roofAreaM2: safeArea,
    roofLengthM: Number(L_roof.toFixed(2)),
    roofWidthM: Number(W_roof.toFixed(2)),
    marginM,
    walkwayM,
    innerDepthM: Number(innerW.toFixed(2)),
    usableAreaNoObsM2: Number(usableAreaNoObsM2.toFixed(1)),
    clearUsableAreaM2: Number(clearUsableAreaM2.toFixed(1)),
    usableRatioPct: Number(usableRatioPct.toFixed(1)),
    keepoutAreaM2: Number(keepoutAreaApproxM2.toFixed(1)),
    modSpec,
    unitApertureM2,
    pitchInfo,
    pitchM: Number(pitchM.toFixed(2)),
    arraySetbackM: Number(appliedArraySetbackM.toFixed(2)),
    rowFootprintM: Number(rowFootprintM.toFixed(2)),
    theoreticalMaxRows,
    rowCount: effectiveRowYs.length,
    colsPerRow: colsMax,
    hasObstacle,
    hasSignificantEncroachment,
    caseMode: hasObstacle ? 'B' : 'A',
    obstacleReports,
    keepoutRects,
    recommendedOption,
    caseA: {
      ...caseAMetrics,
      rows: baseRowYs.length,
      slots: caseASlots
    },
    caseB: {
      option1: {
        ...opt1Metrics,
        label: 'الخيار 1: ارتداد آمن (تجنب الظل)',
        lostKwhYr: Math.max(0, caseAMetrics.annualKwh - opt1Metrics.annualKwh),
        lostUsdYr: Math.max(0, caseAMetrics.annualUsd - opt1Metrics.annualUsd),
        slots: option1Slots
      },
      option2: {
        ...opt2Metrics,
        label: 'الخيار 2: التركيب داخل منطقة الظل',
        shadedPanels: shadedSlotsCount,
        lostKwhYr: opt2LostKwhYr,
        lostUsdYr: opt2LostUsdYr,
        slots: option2Slots
      },
      delta: {
        panelDiff: opt2Metrics.count - opt1Metrics.count,
        kwpDiff: Number((opt2Metrics.kwp - opt1Metrics.kwp).toFixed(2)),
        annualKwhDiff: opt2Metrics.annualKwh - opt1Metrics.annualKwh,
        paybackDiffYr: Number((opt2Metrics.paybackYr - opt1Metrics.paybackYr).toFixed(1))
      }
    },
    blueprint: {
      roofLengthM: L_roof,
      roofWidthM: W_roof,
      marginM,
      walkwayRect,
      keepoutRects,
      caseASlots,
      option1Slots,
      option2Slots,
      obstacleReports
    },
    sources: {
      roof: roofSource,
      pitch: DATA_TAGS.COMPUTED,
      usableArea: roofSource === DATA_TAGS.MAP ? DATA_TAGS.MAP : DATA_TAGS.COMPUTED,
      module: `${modSpec.source || 'Datasheet'} (${modSpec.date || '2026'})`,
      obstacles: obstacleReports.length > 0 ? obstacleReports.map((o) => o.source).join(' / ') : 'لا يوجد'
    }
  };
}

/**
 * Reconciles 3-system Comparison Benchmark candidates with computeRoofLayoutScenarios
 * so panel/collector counts, pitch, obstacles, and financial estimates agree 100% across the platform.
 */
export function reconcileBenchmarkWithRoofLayout({
  baseResult,
  roof,
  lat = 32.85,
  tiltDeg = 28,
  modulePresetId = 'jinko_440',
  orientationMode = 'portrait',
  obstacles = [],
  selectedLayoutOption = 'option1',
  tariffUsd = DEFAULT_TARIFF_USD,
  unitDailyYields = {},
  arraySetbackM = 0
} = {}) {
  const list = Array.isArray(baseResult?.ranked) ? baseResult.ranked : baseResult?.candidates;
  if (!baseResult || !Array.isArray(list)) return baseResult;
  const roofArea = roof?.areaM2 || baseResult.roofAreaM2 || 150;
  const roofSource = roof?.source ? DATA_TAGS.MAP : DATA_TAGS.ASSUMPTION;

  const updatedList = list.map((cand) => {
    const sysId = cand.id;
    const existingLayout = cand.layoutSummary;
    const layout = existingLayout || computeRoofLayoutScenarios({
      lat,
      activeSystem: sysId,
      tiltDeg: sysId === 'concentrator' ? Math.min(45, Math.abs(lat)) : tiltDeg,
      orientationMode,
      modulePresetId,
      roofAreaM2: roofArea,
      roofLengthM: roof?.lengthM || baseResult.lengthM || null,
      roofWidthM: roof?.widthM || baseResult.widthM || null,
      roofSource,
      obstacles,
      arraySetbackM,
      unitAnnualKwh: cand.unitAnnualKwh || (unitDailyYields[sysId] ? unitDailyYields[sysId] * EQUIV_SUN_DAYS_YR : null),
      tariffUsd
    });
    const activeScen = !layout.hasObstacle
      ? layout.caseA
      : selectedLayoutOption === 'option2'
        ? layout.caseB.option2
        : layout.caseB.option1;

    let unitLabel = cand.unitLabel;
    let capacityValue = cand.capacityValue;
    if (sysId === 'pv') {
      unitLabel = `${activeScen.count} لوح (${activeScen.kwp} kWp)`;
      capacityValue = `${activeScen.kwp} kWp`;
    } else if (sysId === 'flatplate') {
      const m2 = Number((activeScen.count * COMMERCIAL_FPC_COLLECTOR.apertureAreaM2).toFixed(1));
      unitLabel = `${activeScen.count} مجمّع (${m2} m²)`;
      capacityValue = `${m2} m²`;
    } else {
      const m2 = Number((activeScen.count * COMMERCIAL_PTC_COLLECTOR.apertureAreaM2).toFixed(1));
      unitLabel = cand.eligible ? `${activeScen.count} وحدة (${m2} m²)` : 'غير مناسب للسطح';
      capacityValue = `${m2} m²`;
    }

    return {
      ...cand,
      unitCount: activeScen.count,
      panelsCount: activeScen.count,
      unitLabel,
      capacityValue,
      installedKw: activeScen.kwp,
      safPct: activeScen.safPct,
      pitchM: layout.pitchM,
      rowCount: layout.rowCount,
      usableAreaM2: selectedLayoutOption === 'option2' ? layout.usableAreaNoObsM2 : layout.clearUsableAreaM2,
      layoutSummary: layout
    };
  });

  // Preserve strict eligibility-first ordering from sitePlanner!
  const winner = baseResult.winner
    ? updatedList.find((c) => c.id === baseResult.winner.id) || updatedList[0]
    : updatedList[0];

  const pvCand = updatedList.find((c) => c.id === 'pv') || winner;
  const fpcCand = updatedList.find((c) => c.id === 'flatplate') || winner;
  const ptcCand = updatedList.find((c) => c.id === 'concentrator') || winner;

  return {
    ...baseResult,
    rowPitchM: Number((pvCand?.pitchM || baseResult.rowPitchM || 2.8).toFixed(2)),
    winnerId: winner?.id || baseResult.winnerId,
    winner,
    candidatesById: {
      flatplate: fpcCand,
      concentrator: ptcCand,
      pv: pvCand
    },
    ranked: updatedList,
    isPreliminaryEstimate: true,
    disclaimerAr:
      'تقدير أولي مبني على بيانات الإشعاع ومعايير الملاءمة الأولية والافتراضات المعلنة — لا يغني عن الدراسة الهندسية التفصيلية.'
  };
}
