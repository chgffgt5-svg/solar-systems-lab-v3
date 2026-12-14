import { describe, it, expect } from 'vitest';
import { PV_W, PV_L, PV_PIVOT_Y } from '../src/scene/PvMesh.js';
import { PANEL_W, PANEL_L, PIVOT_Y } from '../src/scene/CollectorMesh.js';
import { PTC_W, PTC_L, PTC_F, PTC_PIVOT_Y } from '../src/scene/ConcentratorMesh.js';
import { computeExactSunLightPosition, DOME_RADIUS } from '../src/scene/SunDome.js';
import { CAMERA_ZOOM_SPECS } from '../src/scene/CollectorScene.js';
import {
  ENVIRONMENT_CLEARANCE_SPECS,
  validateZeroCollisionEnvelopes,
  computeAtmosphericPalette
} from '../src/scene/EnvironmentStage.js';
import { degToRad, computeSolarPosition, enuToWorld } from '../src/physics/solar.js';

describe('v10/v11 3D Open Environments — Zero-Collision Kinematics, Astronomy & Atmospheric Fog', () => {
  it('guarantees positive ground clearance for PV, FPC, and PTC across full 0..90° tilt and ±90° tracking ranges', () => {
    // PV: test every tilt from 0° to 90°
    const pvHalfL = PV_L * 0.5 + 0.038;
    for (let tilt = 0; tilt <= 90; tilt += 5) {
      const b = degToRad(tilt);
      const lowestY = PV_PIVOT_Y - pvHalfL * Math.sin(b) - 0.035 * Math.cos(b);
      expect(lowestY).toBeGreaterThan(0.1);
    }

    // FPC: test every tilt from 0° to 90°
    const fpcHalfL = PANEL_L * 0.5;
    for (let tilt = 0; tilt <= 90; tilt += 5) {
      const b = degToRad(tilt);
      const lowestY = PIVOT_Y - fpcHalfL * Math.sin(b) - 0.055 * Math.cos(b);
      expect(lowestY).toBeGreaterThan(0.15);
    }

    // PTC: test every tracking rotation from -90° to +90° for all points along the parabola & absorber tube
    const halfW = PTC_W * 0.5;
    const edgeY = (halfW * halfW) / (4 * PTC_F);
    const keyLocalPts = [
      [-halfW, edgeY],
      [halfW, edgeY],
      [0, -0.10],
      [0, PTC_F + 0.07]
    ];
    for (let trackDeg = -90; trackDeg <= 90; trackDeg += 5) {
      const r = -degToRad(trackDeg);
      const cosR = Math.cos(r);
      const sinR = Math.sin(r);
      for (const [lx, ly] of keyLocalPts) {
        const wy = PTC_PIVOT_Y + lx * sinR + ly * cosR;
        expect(wy).toBeGreaterThan(0.14);
      }
    }
  });

  it('guarantees zero collision between moving rigs (360° azimuth / ±90° tracking) and every architectural environment prop', () => {
    const check = validateZeroCollisionEnvelopes();
    expect(check.pv.clear).toBe(true);
    expect(check.pv.minGroundY).toBeGreaterThan(0.1);
    expect(check.pv.minPropMargin).toBeGreaterThan(1.4);

    expect(check.flatplate.clear).toBe(true);
    expect(check.flatplate.minGroundY).toBeGreaterThan(0.12);
    expect(check.flatplate.minPropMargin).toBeGreaterThan(0.8);

    expect(check.ptc.clear).toBe(true);
    expect(check.ptc.minGroundY).toBeGreaterThan(0.12);
    expect(check.ptc.minPropMargin).toBeGreaterThan(0.05);

    expect(PV_PIVOT_Y).toBe(ENVIRONMENT_CLEARANCE_SPECS.pv.pivotY);
    expect(PIVOT_Y).toBe(ENVIRONMENT_CLEARANCE_SPECS.flatplate.pivotY);
    expect(PTC_PIVOT_Y).toBe(ENVIRONMENT_CLEARANCE_SPECS.ptc.pivotY);

    for (const [sys, halfW, halfL] of [
      ['pv', PV_W * 0.5 + 0.04, PV_L * 0.5 + 0.04],
      ['flatplate', PANEL_W * 0.5 + 0.14, PANEL_L * 0.5]
    ]) {
      const props = ENVIRONMENT_CLEARANCE_SPECS[sys].props;
      const corners = [
        [-halfW, -halfL],
        [halfW, -halfL],
        [-halfW, halfL],
        [halfW, halfL]
      ];
      for (let az = 0; az < 360; az += 10) {
        const rad = degToRad(az);
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        for (const [cx, cz] of corners) {
          const wx = cx * c - cz * s;
          const wz = cx * s + cz * c;
          for (const p of props) {
            const inside = wx >= p.minX && wx <= p.maxX && wz >= p.minZ && wz <= p.maxZ;
            expect(inside).toBe(false);
          }
        }
      }
    }

    expect(PTC_L * 0.5).toBeLessThan(Math.abs(ENVIRONMENT_CLEARANCE_SPECS.ptc.props[0].maxZ));
  });

  it('follows exact astronomical East -> South -> West sun path for Tripoli (32.85°N) with exact opposite shadow vectors', () => {
    const tripoli = { lat: 32.852, lon: 13.2196, tzOffset: 2 };
    const morning = computeSolarPosition({ ...tripoli, dayOfYear: 80, civilHour: 9.0 });
    const noonEq = computeSolarPosition({ ...tripoli, dayOfYear: 80, civilHour: 13.2 });
    const evening = computeSolarPosition({ ...tripoli, dayOfYear: 80, civilHour: 16.5 });
    const summerNoon = computeSolarPosition({ ...tripoli, dayOfYear: 172, civilHour: 13.1 });
    const winterNoon = computeSolarPosition({ ...tripoli, dayOfYear: 355, civilHour: 13.1 });

    // ENU -> World mapping (+X=East, -X=West, +Z=South, -Z=North)
    const wMorn = enuToWorld(morning.E, morning.N, morning.U, DOME_RADIUS);
    const wNoon = enuToWorld(noonEq.E, noonEq.N, noonEq.U, DOME_RADIUS);
    const wEve = enuToWorld(evening.E, evening.N, evening.U, DOME_RADIUS);

    // Morning rises East (+X > 0), Noon leans South (+Z > 0), Evening sets West (-X < 0)
    expect(wMorn.x).toBeGreaterThan(1.5);
    expect(wNoon.z).toBeGreaterThan(1.0);
    expect(wEve.x).toBeLessThan(-1.5);

    // Summer Solstice noon arc is dramatically higher than Winter Solstice noon arc
    expect(summerNoon.altitudeDeg).toBeGreaterThan(75);
    expect(winterNoon.altitudeDeg).toBeLessThan(36);
    expect(summerNoon.altitudeDeg - winterNoon.altitudeDeg).toBeGreaterThan(44);

    // Verify cast shadow vector (target - sunLightPos) points strictly opposite the true sun vector!
    for (const pos of [morning, noonEq, evening, summerNoon, winterNoon]) {
      const targetY = 0.3;
      const [lx, ly, lz] = computeExactSunLightPosition(pos, targetY, 8.5);
      // Ray from target to light must match sun ENU->World vector (E, U, -N)
      const dx = lx;
      const dy = ly - targetY;
      const dz = lz;
      const len = Math.hypot(dx, dy, dz);
      const sunLen = Math.hypot(pos.E, pos.U, -pos.N);
      const dot = (dx / len) * (pos.E / sunLen) + (dy / len) * (pos.U / sunLen) + (dz / len) * (-pos.N / sunLen);
      expect(dot).toBeGreaterThan(0.9999);
      // Morning sun (+X) casts shadow West (-X); evening sun (-X) casts shadow East (+X); South sun (+Z) casts shadow North (-Z)
      expect(-dx * pos.E).toBeLessThanOrEqual(0.0001);
      expect(-dz * -pos.N).toBeLessThanOrEqual(0.0001);
    }
  });

  it('synchronizes atmospheric sky/fog palette cleanly across day, sunset, night, and shading modes', () => {
    const pvDay = computeAtmosphericPalette({ system: 'pv', sunU: 0.78, effectiveGT: 900 });
    const ptcDay = computeAtmosphericPalette({ system: 'concentrator', sunU: 0.78, effectiveGT: 900 });
    const fpcDay = computeAtmosphericPalette({ system: 'flatplate', sunU: 0.78, effectiveGT: 900 });
    const sunset = computeAtmosphericPalette({ system: 'concentrator', sunU: 0.08, effectiveGT: 180 });
    const night = computeAtmosphericPalette({ system: 'pv', sunU: -0.25, effectiveGT: 0 });
    const shading = computeAtmosphericPalette({ system: 'pv', shadingMode: true, sunU: 0.78, effectiveGT: 900 });

    expect(pvDay.mode).toBe('day');
    expect(ptcDay.mode).toBe('day');
    expect(fpcDay.mode).toBe('day');
    expect(sunset.mode).toBe('sunset');
    expect(night.mode).toBe('night');
    expect(shading.mode).toBe('shading');

    expect(ptcDay.fogHex).not.toBe(pvDay.fogHex);
    expect(sunset.fogHex).not.toBe(ptcDay.fogHex);
    expect(night.fogHex).not.toBe(pvDay.fogHex);
    expect(night.hemiIntensity).toBeGreaterThanOrEqual(0.45);
    expect(ptcDay.fogDensity).toBeGreaterThan(0.01);
  });

  it('enforces unified extended zoom-out bounds and ~7/10 startup distance showing full astronomical sun arc', () => {
    expect(CAMERA_ZOOM_SPECS.minDistance).toBeGreaterThanOrEqual(1.4);
    expect(CAMERA_ZOOM_SPECS.maxDistance).toBeGreaterThanOrEqual(21.0);
    expect(CAMERA_ZOOM_SPECS.defaultDesktopDist).toBeGreaterThanOrEqual(8.5);
    expect(CAMERA_ZOOM_SPECS.defaultDesktopDist).toBeLessThan(CAMERA_ZOOM_SPECS.maxDistance - 8);
    expect(CAMERA_ZOOM_SPECS.defaultMobileDist).toBeGreaterThan(CAMERA_ZOOM_SPECS.defaultDesktopDist);
    // Verify desktop default horizontal half-span at 42° FOV covers full ±DOME_RADIUS sun arc
    const halfVert = CAMERA_ZOOM_SPECS.defaultDesktopDist * Math.tan(degToRad(21));
    const halfHoriz16x10 = halfVert * 1.6;
    expect(halfHoriz16x10).toBeGreaterThan(DOME_RADIUS + 0.5);
  });
});
