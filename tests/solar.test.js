import { describe, it, expect } from 'vitest';
import {
  computeSolarPosition,
  computeTiltedIrradiance,
  computeSunEventsAndArc,
  collectorNormalENU,
  equatorAzimuth,
  dailyOptimalOrientation,
  enuToWorld,
  degToRad
} from '../src/physics/solar.js';

describe('Universal Solar Geometry & Hemisphere Alignment', () => {
  it('places sunrise in East (~90 deg) and sunset in West (~270 deg) at equinox', () => {
    const events = computeSunEventsAndArc({
      lat: 32,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 80 // March 21 equinox
    });
    const rise = computeSolarPosition({
      lat: 32,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 80,
      civilHour: events.sunriseCivil
    });
    const set = computeSolarPosition({
      lat: 32,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 80,
      civilHour: events.sunsetCivil
    });

    expect(Math.abs(rise.azimuthDeg - 90)).toBeLessThan(3);
    expect(Math.abs(set.azimuthDeg - 270)).toBeLessThan(3);
    expect(Math.abs(events.dayLengthHours - 12)).toBeLessThan(0.25);
  });

  it('locks equator-facing azimuth to South (180) in NH and North (0) in SH', () => {
    expect(equatorAzimuth(30)).toBe(180);
    expect(equatorAzimuth(0)).toBe(180);
    expect(equatorAzimuth(-33)).toBe(0);
  });

  it('aligns noon Sun strictly in front of collector in Northern Hemisphere (+30 deg)', () => {
    const events = computeSunEventsAndArc({ lat: 30, lon: 30, tzOffset: 2, dayOfYear: 172 });
    const irrAnnual = computeTiltedIrradiance({
      lat: 30,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 172,
      civilHour: events.noonCivil,
      tiltDeg: 30,
      azimuthDeg: equatorAzimuth(30)
    });
    expect(Math.abs(irrAnnual.sun.azimuthDeg - 180)).toBeLessThan(1.5);
    expect(irrAnnual.cosTheta).toBeGreaterThan(0.91);
    expect(irrAnnual.gtTotal).toBeGreaterThan(850);

    const optDaily = dailyOptimalOrientation(30, 172);
    const irrDaily = computeTiltedIrradiance({
      lat: 30,
      lon: 30,
      tzOffset: 2,
      dayOfYear: 172,
      civilHour: events.noonCivil,
      tiltDeg: optDaily.tilt,
      azimuthDeg: optDaily.azimuth
    });
    expect(irrDaily.cosTheta).toBeGreaterThan(0.995);
  });

  it('aligns noon Sun strictly in front of collector in Southern Hemisphere (-33 deg)', () => {
    // June solstice: sun is north of zenith at -33 deg
    const events = computeSunEventsAndArc({ lat: -33, lon: 150, tzOffset: 10, dayOfYear: 172 });
    const opt = dailyOptimalOrientation(-33, 172);
    expect(opt.azimuth).toBe(0); // North

    const irr = computeTiltedIrradiance({
      lat: -33,
      lon: 150,
      tzOffset: 10,
      dayOfYear: 172,
      civilHour: events.noonCivil,
      tiltDeg: opt.tilt,
      azimuthDeg: equatorAzimuth(-33)
    });

    // Sun must be North (azimuth ~0 or 360) and strictly facing collector glass (cosTheta > 0.98)
    const distFromNorth = Math.min(irr.sun.azimuthDeg, 360 - irr.sun.azimuthDeg);
    expect(distFromNorth).toBeLessThan(1.5);
    expect(irr.cosTheta).toBeGreaterThan(0.98);
    expect(irr.gtTotal).toBeGreaterThan(750);
  });

  it('handles Tropics seasonal flip accurately (lat +10 deg in June solstice)', () => {
    const optJune = dailyOptimalOrientation(10, 172); // delta = +23.45 > lat 10
    expect(optJune.azimuth).toBe(0); // sun is slightly North of zenith
    expect(optJune.tilt).toBeCloseTo(13.45, 0);

    const optDec = dailyOptimalOrientation(10, 355); // delta = -23.45
    expect(optDec.azimuth).toBe(180); // sun is South
    expect(optDec.tilt).toBeCloseTo(33.45, 0);
  });

  it('matches ENU collector normal exactly with Three.js yaw/tilt world rotation', () => {
    const testCases = [
      { tilt: 32, az: 180 },
      { tilt: 38, az: 0 },
      { tilt: 25, az: 90 },
      { tilt: 45, az: 245 }
    ];

    for (const { tilt, az } of testCases) {
      const enu = collectorNormalENU(tilt, az);
      const fromENU = enuToWorld(enu.E, enu.N, enu.U, 1);

      // Simulate Three.js local normal (0, 1, 0) rotated by +tilt around X, then +(PI - az) around Y
      const beta = degToRad(tilt);
      const lx = 0;
      const ly = Math.cos(beta);
      const lz = Math.sin(beta);

      const yaw = Math.PI - degToRad(az);
      const wx = lx * Math.cos(yaw) + lz * Math.sin(yaw);
      const wy = ly;
      const wz = -lx * Math.sin(yaw) + lz * Math.cos(yaw);

      expect(wx).toBeCloseTo(fromENU.x, 6);
      expect(wy).toBeCloseTo(fromENU.y, 6);
      expect(wz).toBeCloseTo(fromENU.z, 6);
    }
  });

  it('produces a strictly continuous sunrise-to-sunset arc with zero wraparound jump even on shifted timezones', () => {
    const events = computeSunEventsAndArc({ lat: 30, lon: 150, tzOffset: 0, dayOfYear: 172 });
    expect(events.arcPoints.length).toBe(49);
    // Start must be near horizon East (E > 0.5, U ~ 0) and end near horizon West (E < -0.5, U ~ 0)
    expect(events.arcPoints[0].E).toBeGreaterThan(0.5);
    expect(events.arcPoints[0].U).toBeLessThan(0.05);
    expect(events.arcPoints[48].E).toBeLessThan(-0.5);
    expect(events.arcPoints[48].U).toBeLessThan(0.05);
    // No huge chord jump between adjacent arc vertices
    for (let i = 1; i < events.arcPoints.length; i++) {
      const a = events.arcPoints[i - 1].world;
      const b = events.arcPoints[i].world;
      const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      expect(dist).toBeLessThan(0.15);
    }
  });
});
