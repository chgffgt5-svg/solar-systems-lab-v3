import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SHADING_CONFIG,
  computeElectricalShadingLoss,
  computeWinterWindowSafePitch,
  evaluateInstantShading,
  computeAnnualHeatmap12x24,
  computePitchOptimizationCurve,
  computeFourSeasonAudit,
  computePositiveShadeBenefit,
  computeObstacleSetbackM,
  computeObstacleIsolatedLoss,
  computeFullDayShadowScan
} from '../src/physics/shadingStudio.js';

describe('Shading Studio Engine (Multi-Row, Portrait/Landscape, 3D Obstacles, 12x24 SAF & Dual-Use Shade)', () => {
  it('proves massive electrical shading contrast between Portrait (~80% collapse) vs Landscape (~31%) on a 15% bottom shadow', () => {
    const lossPortrait = computeElectricalShadingLoss(0.15, 'portrait');
    const lossLandscape = computeElectricalShadingLoss(0.15, 'landscape');
    const lossHalfCut = computeElectricalShadingLoss(0.15, 'halfcut');

    expect(lossPortrait).toBeGreaterThan(0.76);
    expect(lossLandscape).toBeLessThan(0.35);
    expect(lossHalfCut).toBeLessThan(lossPortrait - 0.25);
    expect(lossLandscape).toBeLessThan(lossHalfCut);
  });

  it('computes Winter Solstice 9:00-15:00 safe pitch that eliminates winter morning inter-row shadow', () => {
    const safeD = computeWinterWindowSafePitch({
      lat: 30,
      lon: 30,
      tzOffset: 2,
      tiltDeg: 30,
      azimuthDeg: 180,
      orientationMode: 'portrait'
    });
    expect(safeD).toBeGreaterThan(3.0);
    expect(safeD).toBeLessThan(5.2);

    const tight = evaluateInstantShading({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, civilHour: 9.0, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: 2.0, obstacleType: 'none' }
    });
    const safe = evaluateInstantShading({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, civilHour: 9.0, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: safeD + 0.1, obstacleType: 'none' }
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

    expect(openSite.matrix.length).toBe(12);
    expect(openSite.matrix[0].length).toBe(24);
    expect(openSite.safPct).toBeGreaterThan(95);
    expect(blockedSite.safPct).toBeLessThan(openSite.safPct - 15);
    expect(blockedSite.shadedHoursYr).toBeGreaterThan(300);
  });

  it('audits all 4 seasons and finds optimal roof-yield pitch via Auto-Optimize sweep', () => {
    const tightCfg = { ...DEFAULT_SHADING_CONFIG, pitchM: 1.9, obstacleType: 'none' };
    const tightAudit = computeFourSeasonAudit({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, cfg: tightCfg
    });
    expect(tightAudit.length).toBe(4);
    expect(tightAudit[3].clear).toBe(false); // Dec 21 clearly shaded at 1.9m!

    const safeD = computeWinterWindowSafePitch({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, orientationMode: 'portrait'
    });
    const clearAudit = computeFourSeasonAudit({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...DEFAULT_SHADING_CONFIG, pitchM: safeD + 0.15, obstacleType: 'none' }
    });
    expect(clearAudit.every((s) => s.clear)).toBe(true);

    const opt = computePitchOptimizationCurve({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, cfg: DEFAULT_SHADING_CONFIG
    });
    expect(opt.points.length).toBeGreaterThan(10);
    expect(opt.bestPitch.pitchM).toBeGreaterThan(1.5);
    expect(opt.bestPitch.roofYieldIndex).toBeGreaterThan(20);
  });

  it('computes physically realistic Positive Dual-Use Shade Benefits across all 3 applications', () => {
    const uninsul = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'cooling', roofAreaM2: 150, roofInsulated: false, acCop: 3.0 }
    });
    const insul = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'cooling', roofAreaM2: 150, roofInsulated: true, acCop: 3.0 }
    });
    const carport = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'carport', roofAreaM2: 150 }
    });
    const agri = computePositiveShadeBenefit({
      lat: 30,
      cfg: { ...DEFAULT_SHADING_CONFIG, benefitMode: 'agrivoltaics', roofAreaM2: 150 }
    });

    expect(uninsul.bonusKwhYr).toBeGreaterThan(insul.bonusKwhYr * 1.8);
    expect(uninsul.solarGenKwhYr).toBeGreaterThan(10000);
    expect(carport.secondaryMetricVal).toContain('km/يوم');
    expect(agri.primaryMetricVal).toContain('m³/yr');
  });

  it('completes full-day continuous shadow scan with intervals, comprehensive pitch fix, and positive before/after gain', () => {
    const tightCfg = { ...DEFAULT_SHADING_CONFIG, pitchM: 1.9, orientationMode: 'portrait', obstacleType: 'none' };
    const scan = computeFullDayShadowScan({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, tiltDeg: 30, azimuthDeg: 180, cfg: tightCfg
    });

    expect(scan.intervals.length).toBeGreaterThanOrEqual(1);
    expect(scan.peakClear).toBe(false);
    expect(scan.needsRowFix).toBe(true);
    expect(scan.hasAnyRowShade).toBe(true);
    expect(scan.recommendedPitchM).toBeGreaterThan(3.0);
    expect(scan.beforeAfter.afterSafPct).toBeGreaterThan(scan.beforeAfter.beforeSafPct);
    expect(scan.beforeAfter.gainKwhYr).toBeGreaterThan(0);
    expect(scan.landscapeBenefitHint.safGainPct).toBeGreaterThan(0);

    // Applying recommendedPitchM eliminates row shading across the peak 08:30-15:30 window
    const fixedAudit = computeFourSeasonAudit({
      lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...tightCfg, pitchM: scan.recommendedPitchM }
    });
    expect(fixedAudit.every((s) => s.clear)).toBe(true);

    const afterScan = computeFullDayShadowScan({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...tightCfg, pitchM: scan.recommendedPitchM }
    });
    expect(afterScan.peakClear).toBe(true);
    expect(afterScan.needsRowFix).toBe(false);
    expect(afterScan.intervals.every((iv) => iv.isEdgeSun)).toBe(true);
  });

  it('quantifies isolated obstacle annual loss and computes safe Setback distance', () => {
    const obsCfg = {
      ...DEFAULT_SHADING_CONFIG,
      pitchM: 3.8,
      obstacleType: 'building',
      obstacleHeightM: 6.5,
      obstacleDistM: 5.0,
      obstacleAzDeg: 180,
      obstacleWidthM: 7.0
    };
    const setback = computeObstacleSetbackM({ lat: 30, lon: 30, tzOffset: 2, cfg: obsCfg });
    const iso = computeObstacleIsolatedLoss({ lat: 30, lon: 30, tzOffset: 2, tiltDeg: 30, azimuthDeg: 180, cfg: obsCfg });

    expect(setback).toBeGreaterThan(obsCfg.obstacleDistM + 3);
    expect(iso.active).toBe(true);
    expect(iso.lossPct).toBeGreaterThan(5);
    expect(iso.lostUsdYr).toBeGreaterThan(50);

    // Moving obstacle to safe Setback eliminates winter peak obstacle shadow
    const cleared = evaluateInstantShading({
      lat: 30, lon: 30, tzOffset: 2, dayOfYear: 355, civilHour: 12.0, tiltDeg: 30, azimuthDeg: 180,
      cfg: { ...obsCfg, obstacleDistM: setback }
    });
    expect(cleared.obsGeom).toBeLessThan(0.01);
  });
});
