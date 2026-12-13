import { describe, it, expect } from 'vitest';
import {
  latLonToWorldPx,
  worldPxToLatLon,
  latLonToLocalMeters,
  localMetersToLatLon,
  createDefaultRoofRectangle,
  computeRoofPolygonMetrics,
  computeObstacleFromMapPin,
  ROOF_MAP_PRESETS,
  buildPresetSiteRoof,
  normalizeArabic,
  parseCoordinatesFromQuery,
  searchMapLocation,
  evaluateRoofThreeSystemBenchmark
} from '../src/physics/sitePlanner.js';

describe('Satellite Roof Planner, Libya Search & Need-First Benchmark (v9)', () => {
  it('round-trips geographic coordinates accurately through Web Mercator pixels', () => {
    const samples = [
      { lat: 32.8520, lon: 13.2196, zoom: 18.4 },
      { lat: 27.0377, lon: 14.4283, zoom: 17 },
      { lat: 32.1194, lon: 20.0868, zoom: 16.25 },
      { lat: -33.8688, lon: 151.2093, zoom: 15 }
    ];

    for (const s of samples) {
      const px = latLonToWorldPx(s.lat, s.lon, s.zoom);
      const back = worldPxToLatLon(px.x, px.y, s.zoom);
      expect(back.lat).toBeCloseTo(s.lat, 5);
      expect(back.lon).toBeCloseTo(s.lon, 5);
    }
  });

  it('round-trips local tangent-plane meters and preserves distances', () => {
    const originLat = 32.8872;
    const originLon = 13.1913;
    const target = localMetersToLatLon(12.5, -18.0, originLat, originLon);
    const back = latLonToLocalMeters(target.lat, target.lon, originLat, originLon);
    expect(back.dxEastM).toBeCloseTo(12.5, 2);
    expect(back.dyNorthM).toBeCloseTo(-18.0, 2);
  });

  it('computes geometric usable area (perimeter + walkway, not fixed 78%) and equator azimuth NH/SH', () => {
    const rectNH = createDefaultRoofRectangle(32.8872, 13.1913, 14, 10);
    const metricsNH = computeRoofPolygonMetrics(rectNH, 32.8872);

    expect(metricsNH.valid).toBe(true);
    expect(metricsNH.vertexCount).toBe(4);
    expect(metricsNH.areaM2).toBeCloseTo(140, 0);
    // Geometric usable area for 14x10m (margin=0.7, walkway=0.8): (14-1.4)*(10-1.4-0.8) = 12.6 * 7.8 = 98.3 m²
    expect(metricsNH.usableAreaM2).not.toBeCloseTo(140 * 0.78, 1);
    expect(metricsNH.usableAreaM2).toBeGreaterThan(85);
    expect(metricsNH.usableAreaM2).toBeLessThan(120);
    expect(metricsNH.lengthM).toBeCloseTo(14, 1);
    expect(metricsNH.widthM).toBeCloseTo(10, 1);
    expect(metricsNH.roofAzimuthDeg).toBe(180);

    const rectSH = createDefaultRoofRectangle(-26.2041, 28.0473, 16, 12);
    const metricsSH = computeRoofPolygonMetrics(rectSH, -26.2041);
    expect(metricsSH.roofAzimuthDeg).toBe(0);
    expect(metricsSH.areaM2).toBeCloseTo(192, 0);
  });

  it('computes distance, azimuth, relative height, and shading impact from neighbor obstacle pin', () => {
    const roofLat = 32.8872;
    const roofLon = 13.1913;
    const southPin = localMetersToLatLon(0, -10, roofLat, roofLon);

    const tallObs = computeObstacleFromMapPin({
      roofLat,
      roofLon,
      obsLat: southPin.lat,
      obsLon: southPin.lon,
      roofHeightM: 9,
      obstacleHeightM: 17
    });

    expect(tallObs.distanceM).toBeCloseTo(10, 0);
    expect(tallObs.azimuthDeg).toBe(180);
    expect(tallObs.relHeightM).toBe(8);
    expect(tallObs.horizonElevDeg).toBeCloseTo(38.7, 0);
    expect(tallObs.hasShadowImpact).toBe(true);
  });

  it('provides 4 Libya preset configurations with realistic facilityType and defaults to engineering_tripoli', () => {
    const keys = Object.keys(ROOF_MAP_PRESETS);
    expect(keys).toEqual(['engineering_tripoli', 'tripoli_home', 'benghazi_commercial', 'sebha_industrial']);
    expect(ROOF_MAP_PRESETS.engineering_tripoli.facilityType).toBe('educational');
    expect(ROOF_MAP_PRESETS.sebha_industrial.facilityType).toBe('industrial');

    const defBuilt = buildPresetSiteRoof();
    expect(defBuilt.presetId).toBe('engineering_tripoli');
    expect(defBuilt.facilityType).toBe('educational');
    expect(defBuilt.lat).toBeCloseTo(32.8520, 3);
    expect(defBuilt.obstacleMetrics?.hasShadowImpact).toBe(true);
  });

  it('parses raw coordinates & Google Maps links and searches normalized Libya landmarks accurately', async () => {
    expect(normalizeArabic('كُليّةُ الهَندسَة')).toBe('كليه الهندسه');
    expect(parseCoordinatesFromQuery('32.8520, 13.2196')?.lat).toBeCloseTo(32.852, 4);
    expect(parseCoordinatesFromQuery('https://www.google.com/maps/@32.8520,13.2196,18z')?.lat).toBeCloseTo(32.852, 4);

    const engHits = await searchMapLocation('كليه الهندسه');
    expect(engHits.length).toBeGreaterThanOrEqual(1);
    expect(engHits[0].lat).toBeCloseTo(32.852, 2);
  });

  it('passes all 3 mandatory Academic Facility Test Cases (Tripoli College PV even at 450m², Sebha Factory PTC, Berlin Residential PV)', () => {
    // Test Case 1: Faculty of Engineering Tripoli (even on large 450m² roof, PTC MUST be disqualified!)
    const tripoli450 = evaluateRoofThreeSystemBenchmark({
      lat: 32.8520,
      lon: 13.2196,
      roofAreaM2: 450,
      lengthM: 25,
      widthM: 18,
      facilityType: 'educational',
      energyNeed: 'electricity_dhw',
      safPct: 95,
      cloudFactor: 0.94
    });
    expect(tripoli450.winnerId).toBe('pv');
    expect(tripoli450.candidatesById.concentrator.eligible).toBe(false);
    expect(tripoli450.candidatesById.concentrator.ineligibleReasons[0]).toContain('تعليمي');
    expect(tripoli450.companionRecommendationAr).toContain('FPC');
    expect(tripoli450.reasons.length).toBe(4);
    expect(tripoli450.runnerUpTradeoffs.length).toBe(2);

    // Test Case 2: Sebha Industrial Factory with >= 90°C Steam/Heat Load -> PTC IS eligible and wins!
    const sebhaFactory = evaluateRoofThreeSystemBenchmark({
      lat: 27.0377,
      lon: 14.4283,
      roofAreaM2: 576,
      lengthM: 32,
      widthM: 18,
      facilityType: 'industrial',
      energyNeed: 'industrial_heat',
      targetTempC: 140,
      safPct: 99,
      cloudFactor: 0.96
    });
    expect(sebhaFactory.candidatesById.concentrator.eligible).toBe(true);
    expect(sebhaFactory.winnerId).toBe('concentrator');

    // Test Case 3: Berlin Northern Europe Residential (electricity + DHW, low DNI) -> PV wins & PTC ineligible
    const berlinRad = {
      lat: 52.52, lon: 13.405,
      ghi: [0.8, 1.5, 2.7, 4.1, 5.1, 5.4, 5.1, 4.4, 3.1, 1.8, 0.9, 0.6],
      dni: [0.9, 1.4, 2.3, 3.2, 3.8, 4.0, 3.7, 3.4, 2.6, 1.6, 0.9, 0.6],
      t2m: [1, 2, 5, 10, 15, 18, 20, 19, 15, 10, 5, 2],
      ws10m: [4.5, 4.3, 4.2, 3.8, 3.5, 3.4, 3.4, 3.3, 3.6, 3.9, 4.2, 4.5],
      annualGhiKwhM2: 1084,
      annualDniKwhM2: 923,
      pshDay: 2.97,
      dniSharePct: 51,
      meanTempC: 10.4,
      meanWindMs: 3.8,
      source: 'NASA POWER Mock Berlin',
      sourceDate: '2001-2020',
      dataTag: 'من بيانات حقيقية',
      isEstimate: false
    };
    const berlinHome = evaluateRoofThreeSystemBenchmark({
      lat: 52.52,
      lon: 13.405,
      roofAreaM2: 200,
      lengthM: 20,
      widthM: 10,
      facilityType: 'residential',
      energyNeed: 'electricity_dhw',
      safPct: 90,
      monthlyRadiation: berlinRad
    });
    expect(berlinHome.winnerId).toBe('pv');
    expect(berlinHome.candidatesById.concentrator.eligible).toBe(false);
    expect(berlinHome.candidatesById.concentrator.ineligibleReasons.some((r) => r.includes('1,800'))).toBe(true);
  });
});
