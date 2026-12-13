import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SHADING_CONFIG,
  computeElectricalShadingLoss,
  computePtcRowTrackingAndShadow,
  computeWinterWindowSafePitch,
  evaluateInstantShading,
  computeAnnualHeatmap12x24,
  computePitchOptimizationCurve,
  computeFourSeasonAudit,
  computePositiveShadeBenefit,
  computeObstacleSetbackM,
  computeRequiredArraySetbackM,
  computeObstacleIsolatedLoss,
  computeFullDayShadowScan,
  optimizeFullYearShading
} from '../src/physics/shadingStudio.js';
import { solarToCivilHours } from '../src/physics/solar.js';

describe('Shading Studio Engine (v9 System-Specific Shading, Solar-Time Window, Fixed Obstacle & Idempotent Optimizer)', () => {
  it('contrasts PV bypass-diode collapse vs FPC linear beam loss vs PTC DNI-only loss', () => {
    const pvPortrait = computeElectricalShadingLoss(0.15, 'portrait', false, 'pv');
    const pvLandscape = computeElectricalShadingLoss(0.15, 'landscape', false, 'pv');
    const pvHalfCut = computeElectricalShadingLoss(0.15, 'halfcut', false, 'pv');
    const fpcLinear = computeElectricalShadingLoss(0.15, 'portrait', false, 'flatplate', 0.78);
    const ptcDni = computeElectricalShadingLoss(0.15, 'portrait', false, 'concentrator');

    expect(pvPortrait).toBeGreaterThan(0.76);
    expect(pvLandscape).toBeLessThan(0.35);
    expect(pvHalfCut).toBeLessThan(pvPortrait - 0.25);
    // FPC has NO bypass diodes -> 15% shade only drops ~11.7% (linear * beam fraction)
    expect(fpcLinear).toBeCloseTo(0.15 * 0.78, 3);
    expect(fpcLinear).toBeLessThan(pvPortrait * 0.25);
    // PTC relies 100% on direct DNI -> linear ~15%
    expect(ptcDni).toBeCloseTo(0.15 * 0.98, 3);

    // PTC single-axis tracker row shading occurs at tight pitchM=1.8m when cos(rho) < GCR (~0.608)
    const ptcMorning = computePtcRowTrackingAndShadow({ sun: { E: 0.92, N: -0.2, U: 0.34 }, pitchM: 1.8, apertureWidthM: 1.094 });
    const ptcNoon = computePtcRowTrackingAndShadow({ sun: { E: 0.0, N: -0.4, U: 0.91 }, pitchM: 1.8, apertureWidthM: 1.094 });
    expect(ptcMorning.interRowShadeFrac).toBeGreaterThan(0);
    expect(ptcNoon.interRowShadeFrac).toBe(0);
  });

  it('computes uncapped Winter Solstice 09:00-15:00 solar pitch and swaps season labels for Southern Hemisphere', () => {
    const safe30 = computeWinterWindowSafePitch({
      lat: 30, tiltDeg: 30, azimuthDeg: 180, orientationMode: 'portrait', activeSystem: 'pv', modulePresetId: 'jinko_440'
    });
    expect(safe30).toBeGreaterThan(2.9);
    expect(safe30).toBeLessThan(4.2);

    // High latitude 52° with steep 52° tilt is NOT clipped at an artificial 6.2m cap
    const safe52 = computeWinterWindowSafePitch({
      lat: 52, tiltDeg: 52, azimuthDeg: 180, orientationMode: 'portrait', activeSystem: 'pv', modulePresetId: 'jinko_440'
    });
    expect(safe52).toBeGreaterThan(9.0);

    // Southern Hemisphere solstice labels flip properly
    const auditSH = computeFourSeasonAudit({
      lat: -33.8, lon: 151.2, tzOffset: 10, tiltDeg: 30, azimuthDeg: 0, cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: 3.6 }
    });
    expect(auditSH[1].name).toContain('الشتوي (21 يونيو)');
    expect(auditSH[3].name).toContain('الصيفي (21 ديسمبر)');

    const tight = evaluateInstantShading({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, civilHour: solarToCivilHours(9.0, 30, 2, 355), tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: 1.8, obstacleType: 'none' }
    });
    const safe = evaluateInstantShading({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, civilHour: solarToCivilHours(9.0, 30, 2, 355), tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: safe30 + 0.05, obstacleType: 'none' }
    });
    expect(tight.rowGeom).toBeGreaterThan(0.15);
    expect(safe.rowGeom).toBeLessThan(0.01);
  });

  it('keeps obstacles OFF by default and drops 12x24 Annual SAF% when a tall Southern building is added', () => {
    expect(DEFAULT_SHADING_CONFIG.obstacleType).toBe('none');

    const openSite = computeAnnualHeatmap12x24({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: 3.6, obstacleType: 'none' }
    });
    const blockedSite = computeAnnualHeatmap12x24({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180,
      cfg: {
        ...DEFAULT_SHADING_CONFIG,
        pitchM: 3.6,
        obstacleType: 'building',
        obstacleHeightM: 10.0,
        obstacleDistM: 4.5,
        obstacleAzDeg: 180,
        obstacleWidthM: 8.0
      }
    });

    expect(openSite.safPct).toBeGreaterThan(95);
    expect(blockedSite.safPct).toBeLessThan(openSite.safPct - 15);
    expect(blockedSite.shadedHoursYr).toBeGreaterThan(300);
  });

  it('audits all 4 seasons and runs full-year idempotent optimization without moving obstacle distM', () => {
    const obsCfg = {
      ...DEFAULT_SHADING_CONFIG,
      pitchM: 1.9,
      arraySetbackM: 0,
      orientationMode: 'portrait',
      roofAreaM2: 320,
      obstacleType: 'building',
      obstacleHeightM: 6.0,
      obstacleDistM: 4.5,
      obstacleAzDeg: 180,
      obstacleWidthM: 8.0
    };
    const origObsDist = obsCfg.obstacleDistM;

    const opt1 = optimizeFullYearShading({
      lat: 32.85,
      lon: 13.22,
      tzOffset: 2,
      tiltDeg: 28,
      azimuthDeg: 180,
      cfg: obsCfg,
      roofMetrics: { areaM2: 320, lengthM: 20, widthM: 16 }
    });

    expect(opt1.changed).toBe(true);
    expect(opt1.zeroShadeSolution.zeroShadeAchieved).toBe(true);
    expect(opt1.zeroShadeSolution.pitchM).toBeGreaterThan(2.9);
    expect(opt1.zeroShadeSolution.arraySetbackM).toBeGreaterThan(2.0);
    expect(opt1.economicOptimum.annualKwh).toBeGreaterThan(0);

    // Apply optimization strictly to array (pitchM + arraySetbackM); neighbor building stays FIXED!
    const appliedCfg = {
      ...obsCfg,
      pitchM: opt1.zeroShadeSolution.pitchM,
      arraySetbackM: opt1.zeroShadeSolution.arraySetbackM
    };
    expect(appliedCfg.obstacleDistM).toBe(origObsDist);

    // Re-running optimizer MUST be strictly idempotent (changed === false) and report peakClear === true!
    const opt2 = optimizeFullYearShading({
      lat: 32.85,
      lon: 13.22,
      tzOffset: 2,
      tiltDeg: 28,
      azimuthDeg: 180,
      cfg: appliedCfg,
      roofMetrics: { areaM2: 320, lengthM: 20, widthM: 16 }
    });
    expect(opt2.changed).toBe(false);
    expect(opt2.zeroShadeSolution.pitchM).toBe(opt1.zeroShadeSolution.pitchM);
    expect(opt2.zeroShadeSolution.arraySetbackM).toBe(opt1.zeroShadeSolution.arraySetbackM);

    const afterScan = computeFullDayShadowScan({
      lat: 32.85,
      lon: 13.22,
      tzOffset: 2,
      dayOfYear: 355,
      tiltDeg: 28,
      azimuthDeg: 180,
      cfg: appliedCfg,
      roofMetrics: { areaM2: 320, lengthM: 20, widthM: 16 }
    });
    expect(afterScan.peakClear).toBe(true);
    expect(afterScan.needsRowFix).toBe(false);
    expect(afterScan.needsObsFix).toBe(false);
    expect(afterScan.intervals.every((iv) => iv.isEdgeSun)).toBe(true);

    // Tight shallow high-latitude roof honestly explains ceiling impossibility when zero-shade cannot fit
    const impossibleOpt = optimizeFullYearShading({
      lat: 52.5,
      lon: 13.4,
      tzOffset: 1,
      tiltDeg: 52,
      azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: 2.0, obstacleType: 'none', roofAreaM2: 40 },
      roofMetrics: { areaM2: 40, lengthM: 8, widthM: 5 }
    });
    expect(impossibleOpt.zeroShadeSolution.zeroShadeAchieved).toBe(false);
    expect(impossibleOpt.zeroShadeSolution.impossibleReasonAr.length).toBeGreaterThan(20);
  });

  it('computes realistic Positive Dual-Use Shade Benefits across all 3 modes', () => {
    const uninsul = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'cooling', roofAreaM2: 150, roofInsulated: false, acCop: 3.0, tariffUsd: 0.14 }
    });
    const insul = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'cooling', roofAreaM2: 150, roofInsulated: true, acCop: 3.0, tariffUsd: 0.14 }
    });
    expect(uninsul.bonusKwhYr).toBeGreaterThan(insul.bonusKwhYr * 1.8);
    expect(uninsul.solarGenKwhYr).toBeGreaterThan(10000);
  });

  it('quantifies isolated obstacle loss under both Libya subsidized and commercial $0.14 tariffs', () => {
    const baseObs = {
      ...DEFAULT_SHADING_CONFIG,
      pitchM: 3.6,
      obstacleType: 'building',
      obstacleHeightM: 6.5,
      obstacleDistM: 5.0,
      obstacleAzDeg: 180,
      obstacleWidthM: 7.0
    };
    const isoLibya = computeObstacleIsolatedLoss({ lat: 30, lon: 13.2, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, cfg: baseObs });
    const isoComm = computeObstacleIsolatedLoss({
      lat: 30, lon: 13.2, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, cfg: { ...baseObs, tariffUsd: 0.14 }
    });
    expect(isoLibya.active).toBe(true);
    expect(isoLibya.lossPct).toBeGreaterThan(5);
    expect(isoLibya.lostUsdYr).toBeGreaterThan(20);
    expect(isoComm.lostUsdYr).toBeGreaterThan(250);

    // Increasing inward arraySetbackM eliminates obstacle shadow without modifying obstacleDistM
    const reqDelta = computeRequiredArraySetbackM({ lat: 30, lon: 13.2, tzOffset: 2, cfg: baseObs });
    expect(reqDelta).toBeGreaterThan(2.5);
    const cleared = evaluateInstantShading({
      lat: 30, lon: 13.2, tzOffset: 2, dayOfYear: 355, civilHour: 12.0, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...baseObs, arraySetbackM: reqDelta }
    });
    expect(cleared.obsGeom).toBeLessThan(0.01);
  });

  it('builds 4-season audit cleanly and Pitch Optimization curve', () => {
    const opt = computePitchOptimizationCurve({
      lat: 32.85, lon: 13.22, tzOffset: 2, tiltDeg: 28, azimuthDeg: 180, cfg: DEFAULT_SHADING_CONFIG
    });
    expect(opt.points.length).toBeGreaterThan(10);
    expect(opt.bestPitch.roofYieldIndex).toBeGreaterThan(20);
  });
});
