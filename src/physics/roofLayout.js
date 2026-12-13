import { clamp, degToRad, computeSolarPosition } from './solar.js';

/**
 * Unified Financial & Solar Design Constants (Single Source of Truth across v8).
 */
export const EQUIV_SUN_DAYS_YR = 335;
export const DEFAULT_TARIFF_USD = 0.14;

export const PV_MODULE_PRESETS = {
  std_400: {
    id: 'std_400',
    label: 'لوح قياسي 400 Wp (Mono-PERC)',
    shortLabel: '400 Wp (1.81×1.06م)',
    watts: 400,
    lengthM: 1.81,
    widthM: 1.06,
    areaM2: 1.92,
    effPct: 20.8
  },
  comm_550: {
    id: 'comm_550',
    label: 'لوح تجاري 550 Wp (144-Half-Cell)',
    shortLabel: '550 Wp (2.28×1.13م)',
    watts: 550,
    lengthM: 2.28,
    widthM: 1.13,
    areaM2: 2.58,
    effPct: 21.3
  },
  high_600: {
    id: 'high_600',
    label: 'لوح صناعي 600 Wp (TOPCon Bifacial)',
    shortLabel: '600 Wp (2.38×1.13م)',
    watts: 600,
    lengthM: 2.38,
    widthM: 1.13,
    areaM2: 2.69,
    effPct: 22.3
  }
};

export function getModuleSpec(presetId = 'std_400') {
  return PV_MODULE_PRESETS[presetId] || PV_MODULE_PRESETS.std_400;
}

export function getModuleFootprint(presetId = 'std_400', orientationMode = 'portrait') {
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
 * Supports fixed PV/FPC (winter solstice solar noon clearance) AND N-S tracking PTC troughs.
 */
export function computeUnifiedRowPitch({
  lat = 32.85,
  tiltDeg = 30,
  moduleLengthM = null,
  activeSystem = 'pv',
  orientationMode = 'portrait',
  modulePresetId = 'std_400',
  apertureWidthM = 2.2
} = {}) {
  const absLat = clamp(Math.abs(lat), 0, 58);
  const alphaWinterDeg = clamp(90 - absLat - 23.44, 8.5, 66.5);

  if (activeSystem === 'concentrator') {
    // N-S axis tracking parabolic trough collector (PTC): morning/afternoon tracking up to ~62° roll
    const ap = clamp(apertureWidthM || 2.2, 1.4, 5.5);
    const trackingRollDeg = 60;
    const minSolarAcceptDeg = 20;
    const projected = ap * Math.cos(degToRad(trackingRollDeg));
    const shadow = (ap * Math.sin(degToRad(trackingRollDeg))) / Math.tan(degToRad(minSolarAcceptDeg));
    const pitchM = clamp(projected + shadow * 0.85, ap * 2.15, ap * 3.1);
    const gcrPct = clamp((ap / Math.max(0.1, pitchM)) * 100, 15, 65);
    return {
      alphaWinterDeg,
      tiltDeg: trackingRollDeg,
      moduleLengthM: ap,
      projectedFootprint: projected,
      rowHeight: ap * Math.sin(degToRad(trackingRollDeg)),
      shadowClearance: Math.max(0, pitchM - projected),
      pitchM,
      gcrPct,
      rowType: 'تتبع محور شمال-جنوب (PTC)'
    };
  }

  let chordM = moduleLengthM;
  if (!chordM || chordM <= 0) {
    if (activeSystem === 'flatplate') {
      chordM = orientationMode === 'landscape' ? 1.05 : 2.0;
    } else {
      chordM = getModuleFootprint(modulePresetId, orientationMode).chordM;
    }
  }

  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const alphaRad = degToRad(alphaWinterDeg);
  const projectedFootprint = chordM * Math.cos(betaRad);
  const rowHeight = chordM * Math.sin(betaRad);
  const shadowClearance = rowHeight / Math.tan(alphaRad);
  const pitchM = projectedFootprint + shadowClearance;
  const gcrPct = clamp((chordM / Math.max(0.1, pitchM)) * 100, 10, 100);

  return {
    alphaWinterDeg,
    tiltDeg: clamp(tiltDeg, 0, 75),
    moduleLengthM: chordM,
    projectedFootprint,
    rowHeight,
    shadowClearance,
    pitchM,
    gcrPct,
    rowType: activeSystem === 'flatplate' ? 'صفوف حرارية ثابتة (FPC)' : 'صفوف كهروضوئية ثابتة (PV)'
  };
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
  const rawAz = obstacle.azDeg === undefined || obstacle.azDeg === null || obstacle.azDeg === ''
    ? (lat >= 0 ? 180 : 0)
    : Number(obstacle.azDeg);
  const azDeg = (((Number.isFinite(rawAz) ? rawAz : (lat >= 0 ? 180 : 0)) % 360) + 360) % 360;

  if (!obstacle || obstacle.type === 'none' || heightM <= 0.2) {
    return null;
  }

  // Winter solstice DOY: Dec 21 (355) for NH, Jun 21 (172) for SH
  const winterDoy = lat >= 0 ? 355 : 172;
  const obsSin = Math.sin(degToRad(azDeg));
  const obsCos = Math.cos(degToRad(azDeg));

  let maxEncroachM = 0;
  let worstHour = 12;
  let maxShadowLenM = 0;

  // Evaluate 09:00..15:00 local solar time (lon=0, tzOffset=0 guarantees solar noon at 12.0)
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
    // Component of sun direction pointing toward the obstacle azimuth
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

  // Determine exact roof edge where the obstacle sits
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

  // Roof-frame coordinates: x in [0, L_roof] (W->E), y in [0, W_roof] (S->N)
  let rect = null;
  if (maxEncroachM > 0.05) {
    if (side === 'south') {
      const span = Math.min(roofLengthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofWidthM * 0.88, maxEncroachM);
      rect = {
        x: (roofLengthM - span) * 0.5,
        y: 0,
        w: span,
        h: d,
        side,
        encroachM: d
      };
    } else if (side === 'north') {
      const span = Math.min(roofLengthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofWidthM * 0.88, maxEncroachM);
      rect = {
        x: (roofLengthM - span) * 0.5,
        y: Math.max(0, roofWidthM - d),
        w: span,
        h: d,
        side,
        encroachM: d
      };
    } else if (side === 'east') {
      const span = Math.min(roofWidthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofLengthM * 0.88, maxEncroachM);
      rect = {
        x: Math.max(0, roofLengthM - d),
        y: (roofWidthM - span) * 0.5,
        w: d,
        h: span,
        side,
        encroachM: d
      };
    } else {
      const span = Math.min(roofWidthM, Math.max(3.2, widthM * 1.15));
      const d = Math.min(roofLengthM * 0.88, maxEncroachM);
      rect = {
        x: 0,
        y: (roofWidthM - span) * 0.5,
        w: d,
        h: span,
        side,
        encroachM: d
      };
    }
  }

  return {
    id: obstacle.id || 'obs-1',
    label: obstacle.label || 'عائق مجاور',
    type: obstacle.type || 'wall',
    source: obstacle.source || 'يدوي',
    heightM,
    distM,
    widthM,
    azDeg,
    side,
    sideAr,
    maxShadowLenM,
    encroachM: maxEncroachM,
    recommendedSetbackDistM: Math.max(distM, maxShadowLenM),
    worstHour,
    rect
  };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w - 0.04 &&
    a.x + a.w > b.x + 0.04 &&
    a.y < b.y + b.h - 0.04 &&
    a.y + a.h > b.y + 0.04;
}

/**
 * Case A (No Obstacle) vs Case B (Obstacles Present: Option 1 Safe Setback vs Option 2 Install in Shade)
 * Full geometric roof placement, usable area computation (perimeter + walkway + directional keepouts),
 * consistent panel/collector count, energy yield, SAF%, financial delta, and 2D blueprint geometry.
 */
export function computeRoofLayoutScenarios({
  lat = 32.85,
  activeSystem = 'pv',
  tiltDeg = 30,
  orientationMode = 'portrait',
  modulePresetId = 'std_400',
  roofAreaM2 = 150,
  roofLengthM = null,
  roofWidthM = null,
  roofSource = 'افتراض',
  obstacles = [],
  customPitchM = null,
  customRowCount = null,
  unitDailyKwh = 2.4,
  unitRatingKw = null,
  tariffUsd = DEFAULT_TARIFF_USD,
  omPct = 1.5,
  capexPerUnit = null
} = {}) {
  const safeArea = clamp(Number(roofAreaM2) || 150, 12, 50000);
  const L_roof = roofLengthM && roofLengthM > 3
    ? clamp(Number(roofLengthM), 3.5, 400)
    : Math.sqrt(safeArea * 1.22);
  const W_roof = roofWidthM && roofWidthM > 3
    ? clamp(Number(roofWidthM), 3.5, 400)
    : safeArea / L_roof;

  // Perimeter safety setback (fire/access perimeter 0.5–0.9m) + maintenance walkway if roof >= 120m2
  const marginM = safeArea >= 200 ? 0.9 : safeArea >= 100 ? 0.7 : 0.5;
  const walkwayM = safeArea >= 120 ? 0.8 : 0;
  const innerL = Math.max(2.0, L_roof - 2 * marginM);
  const innerW = Math.max(2.0, W_roof - 2 * marginM);
  const netDepthAfterWalkway = Math.max(1.5, innerW - walkwayM);
  const usableAreaNoObsM2 = Math.max(3, innerL * netDepthAfterWalkway);
  const usableRatioPct = clamp((usableAreaNoObsM2 / safeArea) * 100, 35, 96);

  // System collector/module footprint & rating
  const modSpec = getModuleFootprint(modulePresetId, orientationMode);
  let unitChordM = modSpec.chordM;
  let unitAcrossM = modSpec.acrossM;
  let ratingKw = unitRatingKw ?? (modSpec.watts / 1000);
  let unitCapex = capexPerUnit ?? Math.round(modSpec.watts * 0.65);

  if (activeSystem === 'flatplate') {
    unitChordM = orientationMode === 'landscape' ? 1.05 : 2.0;
    unitAcrossM = orientationMode === 'landscape' ? 2.0 : 1.05;
    ratingKw = unitRatingKw ?? 1.4;
    unitCapex = capexPerUnit ?? 680;
  } else if (activeSystem === 'concentrator') {
    unitChordM = 2.2;
    unitAcrossM = 3.0;
    ratingKw = unitRatingKw ?? 4.2;
    unitCapex = capexPerUnit ?? 1850;
  }

  const pitchInfo = computeUnifiedRowPitch({
    lat,
    tiltDeg,
    moduleLengthM: activeSystem === 'pv' ? unitChordM : undefined,
    activeSystem,
    orientationMode,
    modulePresetId,
    apertureWidthM: 2.2
  });

  const pitchM = clamp(Number(customPitchM) > 0 ? Number(customPitchM) : pitchInfo.pitchM, 0.9, 10);
  const betaRad = degToRad(clamp(tiltDeg, 0, 75));
  const rowFootprintM = activeSystem === 'concentrator'
    ? 2.2 * Math.cos(degToRad(35))
    : Math.max(0.4, unitChordM * Math.cos(betaRad));

  // Evaluate directional keepout zones for all active obstacles
  const obsArray = Array.isArray(obstacles) ? obstacles : [];
  const obstacleReports = obsArray
    .map((o, idx) => computeDirectionalObstacleSetback({
      lat,
      obstacle: { ...o, id: o.id || `obs-${idx + 1}` },
      roofLengthM: L_roof,
      roofWidthM: W_roof
    }))
    .filter(Boolean);

  const keepoutRects = obstacleReports.filter((r) => r.rect).map((r) => ({
    ...r.rect,
    id: r.id,
    label: r.label,
    source: r.source,
    encroachM: r.encroachM,
    heightM: r.heightM,
    distM: r.distM
  }));

  // Walkway horizontal strip down middle of roof if >= 120m2
  const walkwayRect = walkwayM > 0
    ? { x: marginM, y: marginM + (innerW - walkwayM) * 0.5, w: innerL, h: walkwayM }
    : null;

  // Build rows from South (marginM) to North (W_roof - marginM - rowFootprintM)
  const colStep = unitAcrossM + 0.03;
  const colsMax = Math.max(1, Math.floor((innerL + 0.03) / colStep));
  const yStart = marginM;
  const yEnd = W_roof - marginM - rowFootprintM;

  // Generate Case A row positions
  const allRowYs = [];
  if (yEnd >= yStart - 0.05) {
    let curY = yStart;
    let safetyGuard = 0;
    while (curY <= yEnd + 0.05 && safetyGuard < 120) {
      safetyGuard++;
      const rowRect = { x: marginM, y: curY, w: innerL, h: rowFootprintM };
      if (walkwayRect && rectsOverlap(rowRect, walkwayRect)) {
        curY = walkwayRect.y + walkwayRect.h + 0.15;
        continue;
      }
      allRowYs.push(curY);
      curY += pitchM;
    }
  }
  if (allRowYs.length === 0) {
    allRowYs.push(Math.max(0.2, (W_roof - rowFootprintM) * 0.5));
  }

  // Respect optional manual rowCount override cleanly (bounded by reasonable roof or testing scenario)
  const theoreticalMaxRows = allRowYs.length;
  const effectiveRowYs = customRowCount && Number(customRowCount) > 0
    ? (() => {
        const wanted = clamp(Math.round(Number(customRowCount)), 1, 80);
        if (wanted <= allRowYs.length) return allRowYs.slice(0, wanted);
        const ext = [...allRowYs];
        let lastY = ext[ext.length - 1];
        for (let k = ext.length; k < wanted; k++) {
          lastY += pitchM;
          ext.push(lastY);
        }
        return ext;
      })()
    : allRowYs;

  const caseASlots = [];
  const option1Slots = [];
  const option2Slots = [];
  let shadedSlotsCount = 0;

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
      caseASlots.push(slot);
      option2Slots.push({ ...slot, inShade: overlapsObs });
      if (overlapsObs) {
        shadedSlotsCount++;
      } else {
        option1Slots.push(slot);
      }
    }
  });

  // Compute inter-row base SAF estimate when pitch < safe winter pitch
  const rowPitchDeficitRatio = Math.max(0, (pitchInfo.pitchM - pitchM) / Math.max(0.4, pitchInfo.pitchM));
  const rowFraction = effectiveRowYs.length > 1 ? (effectiveRowYs.length - 1) / effectiveRowYs.length : 0;
  const selfShadingLossPct = clamp(rowPitchDeficitRatio * rowFraction * 28, 0, 35);
  const caseASafPct = clamp(100 - selfShadingLossPct, 55, 100);

  const safeUnitDaily = Math.max(0.1, Number(unitDailyKwh) || 2.4);
  const tariff = clamp(Number(tariffUsd) || DEFAULT_TARIFF_USD, 0.02, 1.5);

  const calcFin = (count, safPct) => {
    const kwp = Number((count * ratingKw).toFixed(2));
    const annualKwh = Math.round(count * safeUnitDaily * EQUIV_SUN_DAYS_YR * (safPct / 100));
    const annualUsd = Math.round(annualKwh * tariff);
    const capexUsd = Math.round(count * unitCapex);
    const annualOm = capexUsd * (omPct / 100);
    const netAnnual = Math.max(1, annualUsd - annualOm);
    const paybackYr = capexUsd > 0 ? Number((capexUsd / netAnnual).toFixed(1)) : 0;
    return { count, kwp, annualKwh, annualUsd, capexUsd, paybackYr, safPct: Number(safPct.toFixed(1)) };
  };

  // Case A Metrics (No obstacle scenario)
  const caseAMetrics = calcFin(caseASlots.length, caseASafPct);

  // Case B Option 1 Metrics (Setback applied: clear unshaded slots only)
  const opt1Metrics = calcFin(option1Slots.length, caseASafPct);

  // Case B Option 2 Metrics (Install inside shade: full slots but shaded slots lose 42%-65% electrical output)
  const totalSlots = Math.max(1, option2Slots.length);
  const shadedFraction = shadedSlotsCount / totalSlots;
  const maxObsLossFactor = obstacleReports.reduce(
    (mx, r) => Math.max(mx, clamp(r.encroachM / Math.max(1.5, r.distM + r.encroachM) * 0.55 + 0.15, 0.18, 0.65)),
    0
  );
  const opt2SafPct = clamp(caseASafPct * (1 - shadedFraction * maxObsLossFactor), 20, caseASafPct);
  const opt2Metrics = calcFin(option2Slots.length, opt2SafPct);
  const unshadedEquivalentOpt2 = calcFin(option2Slots.length, caseASafPct);
  const opt2LostKwhYr = Math.max(0, unshadedEquivalentOpt2.annualKwh - opt2Metrics.annualKwh);
  const opt2LostUsdYr = Math.round(opt2LostKwhYr * tariff);

  // Compute net keepout union estimate (clamped to inner area)
  const keepoutAreaApproxM2 = clamp(
    keepoutRects.reduce((sum, r) => sum + r.w * r.h, 0),
    0,
    usableAreaNoObsM2 * 0.92
  );
  const clearUsableAreaM2 = Math.max(0, usableAreaNoObsM2 - keepoutAreaApproxM2);

  const hasObstacle = keepoutRects.length > 0 || obstacleReports.length > 0;
  const hasSignificantEncroachment = keepoutRects.length > 0 && shadedSlotsCount > 0;

  // Recommendation between Option 1 vs Option 2
  const recommendedOption = opt1Metrics.count >= 2 && opt1Metrics.paybackYr <= opt2Metrics.paybackYr + 0.4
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
    usableAreaNoObsM2: Number(usableAreaNoObsM2.toFixed(1)),
    clearUsableAreaM2: Number(clearUsableAreaM2.toFixed(1)),
    usableRatioPct: Number(usableRatioPct.toFixed(1)),
    keepoutAreaM2: Number(keepoutAreaApproxM2.toFixed(1)),
    modSpec,
    pitchInfo,
    pitchM: Number(pitchM.toFixed(2)),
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
      rows: effectiveRowYs.length,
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
      pitch: 'محسوب',
      usableArea: roofSource === 'من الخريطة' ? 'من الخريطة' : 'محسوب',
      module: 'يدوي',
      obstacles: obstacleReports.length > 0 ? obstacleReports.map((o) => o.source).join(' / ') : 'لا يوجد'
    }
  };
}

/**
 * Reconciles 3-system Comparison Benchmark candidates with computeRoofLayoutScenarios
 * so panel/collector counts, pitch, obstacles, and financial estimates agree across the platform.
 */
export function reconcileBenchmarkWithRoofLayout({
  baseResult,
  roof,
  lat = 32.85,
  tiltDeg = 30,
  modulePresetId = 'std_400',
  orientationMode = 'portrait',
  obstacles = [],
  selectedLayoutOption = 'option1',
  tariffUsd = DEFAULT_TARIFF_USD,
  unitDailyYields = {}
} = {}) {
  const list = Array.isArray(baseResult?.ranked) ? baseResult.ranked : baseResult?.candidates;
  if (!baseResult || !Array.isArray(list)) return baseResult;
  const roofArea = roof?.areaM2 || baseResult.roofAreaM2 || 150;
  const roofSource = roof?.source ? 'من الخريطة' : 'افتراض';

  const updatedList = list.map((cand) => {
    const sysId = cand.id;
    const defaultDaily = sysId === 'pv' ? 2.4 : sysId === 'flatplate' ? 4.2 : 11.5;
    const unitDaily = unitDailyYields[sysId] || defaultDaily;
    const layout = computeRoofLayoutScenarios({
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
      unitDailyKwh: unitDaily,
      tariffUsd
    });
    const activeScen = !layout.hasObstacle
      ? layout.caseA
      : selectedLayoutOption === 'option2'
        ? layout.caseB.option2
        : layout.caseB.option1;

    let unitLabel = `${activeScen.count} وحدة`;
    let capacityValue = `${activeScen.kwp} kWp`;
    if (sysId === 'pv') {
      unitLabel = `${activeScen.count} لوح (${activeScen.kwp} kWp)`;
      capacityValue = `${activeScen.kwp} kWp`;
    } else if (sysId === 'flatplate') {
      const m2 = Math.round(activeScen.count * 2);
      unitLabel = `${activeScen.count} مجمّع (${m2} m²)`;
      capacityValue = `${m2} m²`;
    } else {
      const m2 = Number((activeScen.count * 7.68).toFixed(1));
      unitLabel = cand.eligible ? `${activeScen.count} وحدة (${m2} m²)` : 'غير ملائم';
      capacityValue = `${m2} m²`;
    }

    return {
      ...cand,
      unitCount: activeScen.count,
      panelsCount: activeScen.count,
      unitLabel,
      capacityValue,
      installedKw: activeScen.kwp,
      annualKwh: activeScen.annualKwh,
      annualSavingsUsd: activeScen.annualUsd,
      paybackYears: activeScen.paybackYr,
      safPct: activeScen.safPct,
      pitchM: layout.pitchM,
      rowCount: layout.rowCount,
      usableAreaM2: selectedLayoutOption === 'option2' ? layout.usableAreaNoObsM2 : layout.clearUsableAreaM2,
      layoutSummary: layout
    };
  });

  const ranked = [...updatedList].sort((a, b) => (b.score || 0) - (a.score || 0));
  const winner = ranked[0] || baseResult.winner;
  const pvCand = ranked.find((c) => c.id === 'pv') || winner;
  const dniShare = baseResult.dniSharePct ?? 65;
  const pshDay = baseResult.pshDay ?? 5.5;
  const roofH = baseResult.roofHeightM ?? 12;
  const winUsable = Math.round(winner?.usableAreaM2 || baseResult.usableAreaM2 || 110);
  const winPitch = Number(winner?.pitchM || baseResult.rowPitchM || 2.4).toFixed(2);

  let reasons = baseResult.reasons || [];
  if (winner?.id === 'concentrator') {
    reasons = [
      `المساحة المفيدة (${winUsable} m²) تتسع لـ ${winner.unitCount} وحدة مركّز بقدرة ${winner.capacityValue} مع مسافة صفوف ${winPitch} m.`,
      `الإشعاع المباشر المرتفع (${dniShare}% DNI) يمنح أعلى كثافة حرارية بمتوسط ${winner.annualKwh.toLocaleString('en-US')} kWh/yr.`,
      `توفير سنوي يُقدّر بنحو $${winner.annualSavingsUsd.toLocaleString('en-US')} وفترة استرداد أولية ${winner.paybackYears} سنة.`
    ];
  } else if (winner?.id === 'flatplate') {
    reasons = [
      `المساحة المفيدة (${winUsable} m²) تستوعب ${winner.unitCount} مجمّعاً مسطّحاً (${winner.capacityValue}) بتباعد شتوي ${winPitch} m.`,
      `إنتاجية حرارية سنوية تُقدّر بـ ${winner.annualKwh.toLocaleString('en-US')} kWh/yr وتوفير $${winner.annualSavingsUsd.toLocaleString('en-US')}/yr.`,
      `معامل الوصول الشمسي (${Math.round(winner.safPct || 90)}% SAF) واسترداد مبدئي خلال ${winner.paybackYears} سنة فقط.`
    ];
  } else if (winner) {
    reasons = [
      `التوزيع الهندسي يستغل ${winUsable} m² لتركيب ${winner.unitCount} لوح بقدرة ${winner.capacityValue} وإنتاج ${winner.annualKwh.toLocaleString('en-US')} kWh/yr.`,
      `وفورات أولية تبلغ $${winner.annualSavingsUsd.toLocaleString('en-US')}/yr باسترداد مبدئي ${winner.paybackYears} سنة وSAF ${Math.round(winner.safPct || 90)}%.`,
      `مساحة السطح (${Math.round(roofArea)} m²، ارتفاع ${roofH} m، سطوع ${pshDay} h/d) متوافقة مع مسافة الصفوف ${winPitch} m.`
    ];
  }

  return {
    ...baseResult,
    isPreliminaryEstimate: true,
    assumptionsNote: 'تقدير أولي مبني على افتراضات الموقع والزاوية الموحدة ونموذج اللوح المختار — يُراجَع بدقة في مرحلة التظليل والتوزيع.',
    usableAreaM2: pvCand?.usableAreaM2 || baseResult.usableAreaM2,
    rowPitchM: pvCand?.pitchM || baseResult.rowPitchM,
    ranked,
    candidates: ranked,
    reasons,
    candidatesById: {
      flatplate: ranked.find((c) => c.id === 'flatplate'),
      concentrator: ranked.find((c) => c.id === 'concentrator'),
      pv: ranked.find((c) => c.id === 'pv')
    },
    winnerId: winner?.id || baseResult.winnerId,
    winner
  };
}

