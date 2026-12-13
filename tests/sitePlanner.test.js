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

describe('Satellite Roof Planner, Libya Search & 3-System Benchmark (v7.1)', () => {
  it('round-trips geographic coordinates accurately through Web Mercator pixels (including fractional zoom)', () => {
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

  it('provides 4 Libya-only preset configurations and defaults to engineering_tripoli', () => {
    const keys = Object.keys(ROOF_MAP_PRESETS);
    expect(keys).toEqual(['engineering_tripoli', 'tripoli_home', 'benghazi_commercial', 'sebha_industrial']);

    const defBuilt = buildPresetSiteRoof();
    expect(defBuilt.presetId).toBe('engineering_tripoli');
    expect(defBuilt.lat).toBeCloseTo(32.8520, 3);
    expect(defBuilt.obstacleMetrics?.hasShadowImpact).toBe(true);

    for (const id of keys) {
      const built = buildPresetSiteRoof(id);
      expect(built.metrics.valid).toBe(true);
      expect(built.metrics.areaM2).toBeGreaterThan(50);
    }
  });

  it('parses raw coordinates & Google Maps links and searches normalized Libya landmarks accurately', async () => {
    expect(normalizeArabic('كُليّةُ الهَندسَة')).toBe('كليه الهندسه');

    const raw = parseCoordinatesFromQuery('32.8520, 13.2196');
    expect(raw?.lat).toBeCloseTo(32.852, 4);
    expect(raw?.lon).toBeCloseTo(13.2196, 4);

    const gmapsAt = parseCoordinatesFromQuery('https://www.google.com/maps/@32.8520,13.2196,18z');
    expect(gmapsAt?.lat).toBeCloseTo(32.852, 4);

    const gmapsQ = parseCoordinatesFromQuery('https://maps.google.com/?q=27.0377,14.4283');
    expect(gmapsQ?.lat).toBeCloseTo(27.0377, 4);

    const coordHits = await searchMapLocation('32.8520, 13.2196');
    expect(coordHits.length).toBe(1);
    expect(coordHits[0].source).toBe('coords');

    const engHits = await searchMapLocation('كليه الهندسه');
    expect(engHits.length).toBeGreaterThanOrEqual(1);
    expect(engHits[0].lat).toBeCloseTo(32.852, 2);

    const ainZaraHits = await searchMapLocation('عين زارة');
    expect(ainZaraHits.length).toBeGreaterThanOrEqual(1);
    expect(ainZaraHits[0].lat).toBeCloseTo(32.8118, 2);
  });

  it('ranks PTC #1 on Sebha Sahara roof, PV #1 on Faculty of Engineering roof, and rejects PTC on cloudy compact roofs', () => {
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

    const eng = buildPresetSiteRoof('engineering_tripoli');
    const engBench = evaluateRoofThreeSystemBenchmark({
      lat: eng.lat,
      lon: eng.lon,
      roofAreaM2: eng.metrics.areaM2,
      usableAreaM2: eng.metrics.usableAreaM2,
      lengthM: eng.metrics.lengthM,
      widthM: eng.metrics.widthM,
      roofHeightM: eng.roofHeightM,
      safPct: 92,
      tAmb: eng.climate.tAmb,
      windSpeed: eng.climate.windSpeed,
      cloudFactor: eng.climate.cloudFactor
    });
    expect(engBench.winnerId).toBe('pv');
    expect(engBench.ranked.length).toBe(3);

    const cloudyBench = evaluateRoofThreeSystemBenchmark({
      lat: 51.5074,
      lon: -0.1278,
      roofAreaM2: 88,
      usableAreaM2: 68.6,
      lengthM: 11,
      widthM: 8,
      roofHeightM: 12,
      safPct: 82,
      tAmb: 15,
      windSpeed: 4.8,
      cloudFactor: 0.56
    });
    expect(cloudyBench.winnerId).toBe('pv');
    expect(cloudyBench.candidatesById.concentrator.eligible).toBe(false);
    expect(cloudyBench.candidatesById.concentrator.ineligibleReasons.length).toBeGreaterThanOrEqual(2);
  });
});
