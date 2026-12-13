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
  evaluateRoofThreeSystemBenchmark
} from '../src/physics/sitePlanner.js';

describe('Satellite Roof Planner, Web Mercator Geometry & 3-System Benchmark (v7)', () => {
  it('round-trips geographic coordinates accurately through Web Mercator pixels', () => {
    const samples = [
      { lat: 32.8872, lon: 13.1913, zoom: 18 },
      { lat: 27.0377, lon: 14.4283, zoom: 17 },
      { lat: 51.5074, lon: -0.1278, zoom: 16 },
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

  it('computes accurate Shoelace area, bounding dimensions, and equator-facing azimuth for rectangular roofs', () => {
    const rectNH = createDefaultRoofRectangle(32.8872, 13.1913, 14, 10);
    const metricsNH = computeRoofPolygonMetrics(rectNH, 32.8872);

    expect(metricsNH.valid).toBe(true);
    expect(metricsNH.vertexCount).toBe(4);
    expect(metricsNH.areaM2).toBeCloseTo(140, 0);
    expect(metricsNH.usableAreaM2).toBeCloseTo(140 * 0.78, 0);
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

    const lowObs = computeObstacleFromMapPin({
      roofLat,
      roofLon,
      obsLat: southPin.lat,
      obsLon: southPin.lon,
      roofHeightM: 14,
      obstacleHeightM: 10
    });
    expect(lowObs.relHeightM).toBe(0);
    expect(lowObs.hasShadowImpact).toBe(false);
  });

  it('builds valid preset roof configurations across all 4 regional showcases', () => {
    const keys = Object.keys(ROOF_MAP_PRESETS);
    expect(keys).toEqual(['tripoli_home', 'sebha_industrial', 'cairo_commercial', 'london_cloudy']);

    for (const id of keys) {
      const built = buildPresetSiteRoof(id);
      expect(built.metrics.valid).toBe(true);
      expect(built.metrics.areaM2).toBeGreaterThan(50);
    }
  });

  it('ranks PTC #1 on Sebha large Sahara roof, PV #1 on Cairo commercial roof, and rejects PTC on London cloudy/compact roof', () => {
    const sebha = buildPresetSiteRoof('sebha_industrial');
    const sebhaBench = evaluateRoofThreeSystemBenchmark({
      lat: sebha.lat,
      lon: sebha.lon,
      roofAreaM2: sebha.metrics.areaM2,
      usableAreaM2: sebha.metrics.usableAreaM2,
      lengthM: sebha.metrics.lengthM,
      widthM: sebha.metrics.widthM,
      roofHeightM: sebha.roofHeightM,
      safPct: 99,
      tAmb: sebha.climate.tAmb,
      windSpeed: sebha.climate.windSpeed,
      cloudFactor: sebha.climate.cloudFactor
    });
    expect(sebhaBench.winnerId).toBe('concentrator');
    expect(sebhaBench.candidatesById.concentrator.eligible).toBe(true);
    expect(sebhaBench.reasons.length).toBe(4);
    expect(sebhaBench.runnerUpTradeoffs.length).toBe(2);

    const cairo = buildPresetSiteRoof('cairo_commercial');
    const cairoBench = evaluateRoofThreeSystemBenchmark({
      lat: cairo.lat,
      lon: cairo.lon,
      roofAreaM2: cairo.metrics.areaM2,
      usableAreaM2: cairo.metrics.usableAreaM2,
      lengthM: cairo.metrics.lengthM,
      widthM: cairo.metrics.widthM,
      roofHeightM: cairo.roofHeightM,
      safPct: 95,
      tAmb: cairo.climate.tAmb,
      windSpeed: cairo.climate.windSpeed,
      cloudFactor: cairo.climate.cloudFactor
    });
    expect(cairoBench.winnerId).toBe('pv');
    expect(cairoBench.ranked.length).toBe(3);

    const london = buildPresetSiteRoof('london_cloudy');
    const londonBench = evaluateRoofThreeSystemBenchmark({
      lat: london.lat,
      lon: london.lon,
      roofAreaM2: london.metrics.areaM2,
      usableAreaM2: london.metrics.usableAreaM2,
      lengthM: london.metrics.lengthM,
      widthM: london.metrics.widthM,
      roofHeightM: london.roofHeightM,
      safPct: 82,
      tAmb: london.climate.tAmb,
      windSpeed: london.climate.windSpeed,
      cloudFactor: london.climate.cloudFactor
    });
    expect(londonBench.winnerId).toBe('pv');
    expect(londonBench.candidatesById.concentrator.eligible).toBe(false);
    expect(londonBench.candidatesById.concentrator.ineligibleReasons.length).toBeGreaterThanOrEqual(2);
  });
});
