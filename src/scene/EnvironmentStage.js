import * as THREE from 'three';
import { clamp } from '../physics/solar.js';

/**
 * Authoritative zero-collision kinematic envelopes & prop AABBs for all 3 physical systems.
 * Used both to position architectural props outside the full 360° azimuth / 0..90° tilt / ±90° tracking
 * sweep zones and to mathematically verify zero collisions in automated Vitest tests.
 */
export const ENVIRONMENT_CLEARANCE_SPECS = {
  pv: {
    pivotY: 1.32,
    halfWidth: 0.76,
    halfLength: 1.16,
    halfThick: 0.04,
    sweepRadius: 1.39,
    safeRadius: 2.05,
    props: [
      { id: 'north_parapet', minX: -4.4, maxX: 3.45, minY: 0, maxY: 0.96, minZ: -3.72, maxZ: -3.44 },
      { id: 'north_planter', minX: -3.95, maxX: 2.35, minY: 0, maxY: 0.88, minZ: -3.44, maxZ: -2.96 },
      { id: 'west_parapet', minX: -4.4, maxX: -4.12, minY: 0, maxY: 0.92, minZ: -3.72, maxZ: 3.6 },
      { id: 'east_inverter_wall', minX: 3.12, maxX: 3.42, minY: 0, maxY: 2.32, minZ: -3.72, maxZ: 0.45 },
      { id: 'wall_inverter_unit', minX: 2.86, maxX: 3.12, minY: 0.92, maxY: 1.72, minZ: -1.68, maxZ: -0.96 },
      { id: 'cable_conduits', minX: 2.98, maxX: 3.12, minY: 0.02, maxY: 1.1, minZ: -1.52, maxZ: -1.1 }
    ]
  },
  ptc: {
    pivotY: 1.24,
    halfWidth: 0.98,
    halfLength: 1.34,
    focalHeight: 0.56,
    edgeHeight: 0.43,
    backDrop: 0.12,
    swingRadiusXY: 1.08,
    mirrorHalfZ: 1.36,
    props: [
      { id: 'north_concrete_pedestal', minX: -0.46, maxX: 0.46, minY: 0, maxY: 0.34, minZ: -1.78, maxZ: -1.42 },
      { id: 'south_concrete_pedestal', minX: -0.46, maxX: 0.46, minY: 0, maxY: 0.34, minZ: 1.42, maxZ: 1.78 },
      { id: 'oil_header_pipes', minX: -2.14, maxX: -1.64, minY: 0, maxY: 0.48, minZ: -2.2, maxZ: 2.2 },
      { id: 'north_oil_branch', minX: -2.1, maxX: 0.14, minY: 0, maxY: 1.36, minZ: -2.08, maxZ: -1.74 },
      { id: 'south_oil_branch', minX: -2.1, maxX: 0.14, minY: 0, maxY: 1.36, minZ: 1.74, maxZ: 2.08 }
    ]
  },
  flatplate: {
    pivotY: 1.06,
    halfWidth: 0.76,
    halfLength: 0.86,
    halfThick: 0.06,
    sweepRadius: 1.15,
    safeRadius: 1.9,
    props: [
      { id: 'stainless_water_tank', minX: -0.78, maxX: 0.96, minY: 0.34, maxY: 1.46, minZ: -2.92, maxZ: -2.16 },
      { id: 'tank_cradles', minX: -0.58, maxX: 0.76, minY: 0, maxY: 0.58, minZ: -2.86, maxZ: -2.2 },
      { id: 'copper_plumbing_valves', minX: -1.16, maxX: 1.24, minY: 0.04, maxY: 1.28, minZ: -2.74, maxZ: -2.02 }
    ]
  }
};

/**
 * Pure verification helper checking that a rig's full motion envelope clears both y = 0
 * and every surrounding architectural prop with positive margin.
 */
export function validateZeroCollisionEnvelopes() {
  const results = {};

  // 1. PV & Flat Plate (360° Azimuth + 0..90° Tilt)
  for (const sys of ['pv', 'flatplate']) {
    const spec = ENVIRONMENT_CLEARANCE_SPECS[sys];
    const minGroundY = spec.pivotY - spec.halfLength - spec.halfThick;
    let minPropMargin = Infinity;
    let worstProp = null;

    for (const p of spec.props) {
      // Closest horizontal point of prop AABB to origin (0, 0)
      const cx = clamp(0, p.minX, p.maxX);
      const cz = clamp(0, p.minZ, p.maxZ);
      const dist = Math.hypot(cx, cz);
      const margin = dist - spec.sweepRadius;
      if (margin < minPropMargin) {
        minPropMargin = margin;
        worstProp = p.id;
      }
    }

    results[sys] = {
      minGroundY: Number(minGroundY.toFixed(3)),
      minPropMargin: Number(minPropMargin.toFixed(3)),
      worstProp,
      clear: minGroundY > 0.08 && minPropMargin > 0.35
    };
  }

  // 2. PTC (Single-axis East-West Tracking ±90° around Z-axis)
  const ptc = ENVIRONMENT_CLEARANCE_SPECS.ptc;
  const maxSwingR = Math.max(Math.hypot(ptc.halfWidth, ptc.edgeHeight), ptc.focalHeight + 0.08, ptc.backDrop);
  const ptcMinGroundY = ptc.pivotY - maxSwingR;
  let ptcMinPropMargin = Infinity;
  let ptcWorstProp = null;

  for (const p of ptc.props) {
    // Check Z separation from mirror span [-mirrorHalfZ, +mirrorHalfZ] AND XY separation from swing cylinder
    const zGap = Math.max(0, p.minZ - ptc.mirrorHalfZ, -ptc.mirrorHalfZ - p.maxZ);
    const cx = clamp(0, p.minX, p.maxX);
    const cy = clamp(ptc.pivotY, p.minY, p.maxY);
    const xyGap = Math.hypot(cx, cy - ptc.pivotY) - ptc.swingRadiusXY;
    const effectiveGap = Math.max(zGap, xyGap);
    if (effectiveGap < ptcMinPropMargin) {
      ptcMinPropMargin = effectiveGap;
      ptcWorstProp = p.id;
    }
  }

  results.ptc = {
    minGroundY: Number(ptcMinGroundY.toFixed(3)),
    minPropMargin: Number(ptcMinPropMargin.toFixed(3)),
    worstProp: ptcWorstProp,
    clear: ptcMinGroundY > 0.08 && ptcMinPropMargin > 0.05
  };

  return results;
}

function lerpHex(hexA, hexB, t) {
  const cA = new THREE.Color(hexA);
  const cB = new THREE.Color(hexB);
  return cA.lerp(cB, clamp(t, 0, 1)).getHex();
}

/**
 * Pure atmospheric horizon palette solver synchronized to solar elevation & active environment.
 * Ensures comfortable eye-friendly daylight, warm sunset transitions, and clean twilight night.
 */
export function computeAtmosphericPalette({
  system = 'flatplate',
  shadingMode = false,
  sunU = 0.65,
  effectiveGT = 800,
  liveLabActive = false
} = {}) {
  if (shadingMode) {
    return {
      mode: 'shading',
      skyHex: 0x16202e,
      horizonHex: 0x1e2c3e,
      fogHex: 0x1e2c3e,
      fogDensity: 0.012,
      hemiSkyHex: 0xdbeafe,
      hemiGroundHex: 0x1e293b,
      hemiIntensity: 0.78
    };
  }

  const uEff = liveLabActive ? 0.72 : Math.max(Number(sunU) || 0, effectiveGT > 60 ? 0.14 : -0.15);
  const isNight = !liveLabActive && uEff <= 0.01 && effectiveGT <= 50;

  if (isNight) {
    return {
      mode: 'night',
      skyHex: 0x0b1220,
      horizonHex: 0x131e30,
      fogHex: 0x131e30,
      fogDensity: 0.022,
      hemiSkyHex: 0x64748b,
      hemiGroundHex: 0x1e293b,
      hemiIntensity: 0.48
    };
  }

  // Smooth sunset-to-day blend: uEff 0.02 -> 0.34
  const dayT = clamp((uEff - 0.02) / 0.32, 0, 1);

  if (system === 'concentrator') {
    // Open golden desert solar field
    return {
      mode: dayT > 0.55 ? 'day' : 'sunset',
      skyHex: lerpHex(0x6e5460, 0x9fc5e2, dayT),
      horizonHex: lerpHex(0xd49464, 0xdfd3bf, dayT),
      fogHex: lerpHex(0xd49464, 0xdfd3bf, dayT),
      fogDensity: 0.0175,
      hemiSkyHex: lerpHex(0xffd2a6, 0xe8f3fc, dayT),
      hemiGroundHex: 0xc29c6b,
      hemiIntensity: 0.74 + dayT * 0.24
    };
  }

  if (system === 'pv') {
    // Modern warm architectural rooftop terrace
    return {
      mode: dayT > 0.55 ? 'day' : 'sunset',
      skyHex: lerpHex(0x5d5368, 0x99c0e0, dayT),
      horizonHex: lerpHex(0xcf936e, 0xd8e1ea, dayT),
      fogHex: lerpHex(0xcf936e, 0xd8e1ea, dayT),
      fogDensity: 0.016,
      hemiSkyHex: lerpHex(0xffd6b0, 0xeef6ff, dayT),
      hemiGroundHex: 0xc7bba8,
      hemiIntensity: 0.76 + dayT * 0.24
    };
  }

  // Flat plate terracotta tile rooftop
  return {
    mode: dayT > 0.55 ? 'day' : 'sunset',
    skyHex: lerpHex(0x645264, 0x9ec2e0, dayT),
    horizonHex: lerpHex(0xd1926a, 0xdce2e8, dayT),
    fogHex: lerpHex(0xd1926a, 0xdce2e8, dayT),
    fogDensity: 0.0165,
    hemiSkyHex: lerpHex(0xffd4ae, 0xedf5fd, dayT),
    hemiGroundHex: 0xb67a5b,
    hemiIntensity: 0.75 + dayT * 0.24
  };
}

// ---------- Lightweight Procedural PBR Canvas Textures (Zero External Network Assets) ----------

function makeTiledCanvasTexture(size, drawFn, repeatX = 1, repeatY = 1, isColor = true) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBeigeStoneTileTextures() {
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#ddd3c2';
      ctx.fillRect(0, 0, s, s);

      const grid = 4;
      const step = s / grid;
      for (let gx = 0; gx < grid; gx++) {
        for (let gy = 0; gy < grid; gy++) {
          const toneShift = ((gx * 7 + gy * 13) % 5) * 2.5 - 5;
          const r = Math.round(223 + toneShift);
          const g = Math.round(213 + toneShift);
          const b = Math.round(196 + toneShift);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
        }
      }

      // Soft warm limestone mineral speckles
      for (let i = 0; i < 1600; i++) {
        const x = (i * 97 + (i % 19) * 13) % s;
        const y = (i * 53 + (i % 23) * 17) % s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,240,0.16)' : 'rgba(138,122,98,0.12)';
        ctx.fillRect(x, y, 2 + (i % 3), 2);
      }

      // Clean architectural grout joints
      ctx.strokeStyle = 'rgba(130, 118, 100, 0.42)';
      ctx.lineWidth = 3;
      for (let i = 0; i <= grid; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    32,
    32,
    true
  );

  const bumpTex = makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#dcdcdc';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#555555';
      ctx.lineWidth = 3;
      const step = s / 4;
      for (let i = 0; i <= 4; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    32,
    32,
    false
  );

  return { colorTex, bumpTex };
}

function createDesertSandGravelTextures() {
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, '#d7b887');
      grad.addColorStop(0.5, '#cfb07d');
      grad.addColorStop(1, '#d8ba8a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);

      // Soft wind-rippled desert sand bands
      for (let y = 0; y < s; y += 8) {
        const alpha = 0.04 + Math.sin((y / s) * Math.PI * 8) * 0.03;
        ctx.fillStyle = `rgba(148, 108, 58, ${alpha.toFixed(3)})`;
        ctx.fillRect(0, y, s, 4);
      }

      // Fine golden gravel & mineral pebbles
      for (let i = 0; i < 3600; i++) {
        const x = (i * 113 + (i % 17) * 29) % s;
        const y = (i * 67 + (i % 29) * 19) % s;
        const r = 0.8 + (i % 4) * 0.6;
        ctx.fillStyle =
          i % 5 === 0
            ? 'rgba(124, 92, 54, 0.34)'
            : i % 3 === 0
            ? 'rgba(248, 232, 198, 0.30)'
            : 'rgba(176, 138, 86, 0.28)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    28,
    28,
    true
  );

  const bumpTex = makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2200; i++) {
        const x = (i * 89 + (i % 13) * 17) % s;
        const y = (i * 47 + (i % 19) * 11) % s;
        ctx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#5e5e5e';
        ctx.fillRect(x, y, 2 + (i % 2), 2);
      }
    },
    28,
    28,
    false
  );

  return { colorTex, bumpTex };
}

function createTerracottaTileTextures() {
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#b45c3c';
      ctx.fillRect(0, 0, s, s);

      const cols = 8;
      const rows = 6;
      const cw = s / cols;
      const rh = s / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * rh;
          const shade = ((r * 5 + c * 11) % 5) * 4 - 8;

          // Curved barrel-tile horizontal shading gradient
          const g = ctx.createLinearGradient(x, y, x + cw, y);
          g.addColorStop(0, `rgb(${152 + shade},${74 + Math.round(shade * 0.6)},${48 + Math.round(shade * 0.4)})`);
          g.addColorStop(0.45, `rgb(${204 + shade},${112 + Math.round(shade * 0.6)},${74 + Math.round(shade * 0.4)})`);
          g.addColorStop(0.82, `rgb(${182 + shade},${94 + Math.round(shade * 0.6)},${62 + Math.round(shade * 0.4)})`);
          g.addColorStop(1, `rgb(${124 + shade},${58 + Math.round(shade * 0.6)},${38 + Math.round(shade * 0.4)})`);
          ctx.fillStyle = g;
          ctx.fillRect(x, y, cw, rh);

          // Horizontal overlapping lip shadow at bottom of each terracotta tile row
          ctx.fillStyle = 'rgba(64, 24, 12, 0.42)';
          ctx.fillRect(x, y + rh - 5, cw, 5);
          ctx.fillStyle = 'rgba(242, 178, 138, 0.20)';
          ctx.fillRect(x + 2, y + 2, cw - 4, 3);
        }
      }
    },
    28,
    24,
    true
  );

  const bumpTex = makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      const cw = s / 8;
      const rh = s / 6;
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 8; c++) {
          const x = c * cw;
          const y = r * rh;
          const g = ctx.createLinearGradient(x, y, x + cw, y);
          g.addColorStop(0, '#444444');
          g.addColorStop(0.5, '#e8e8e8');
          g.addColorStop(1, '#383838');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, cw, rh);
          ctx.fillStyle = '#222222';
          ctx.fillRect(x, y + rh - 3, cw, 3);
        }
      }
    },
    28,
    24,
    false
  );

  return { colorTex, bumpTex };
}

function createBrushedStainlessTexture() {
  return makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#d4dce4';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 2) {
        ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(100,116,139,0.11)';
        ctx.fillRect(0, y, s, 1);
      }
    },
    2,
    2,
    true
  );
}

/**
 * Modular, lightweight 3D Architectural Environment Stage.
 * Replaces the dark circular studio pedestal with 3 continuous open environments
 * dissolving seamlessly into sun-synchronized atmospheric horizon fog.
 */
export class EnvironmentStage {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'environment_stage_root';
    scene.add(this.root);

    this._textures = [];
    this.fog = new THREE.FogExp2(0xdce2e8, 0.0165);
    scene.fog = this.fog;

    this._buildSkyDome();
    this._buildPvTerrace();
    this._buildPtcDesert();
    this._buildFpcTerracotta();

    this.activeSystem = 'flatplate';
    this.shadingMode = false;
    this.setMode('flatplate', false);
  }

  _buildSkyDome() {
    const geo = new THREE.SphereGeometry(76, 24, 16);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    this.skyDome = new THREE.Mesh(geo, this.skyMat);
    this.skyDome.name = 'atmosphere_sky_dome';
    this.root.add(this.skyDome);

    this._lastSkyKey = '';
    this._cTop = new THREE.Color();
    this._cHor = new THREE.Color();
    this._cTmp = new THREE.Color();
  }

  _updateSkyGradient(skyHex, horizonHex) {
    const key = `${skyHex}_${horizonHex}`;
    if (key === this._lastSkyKey) return;
    this._lastSkyKey = key;

    this._cTop.setHex(skyHex);
    this._cHor.setHex(horizonHex);

    const pos = this.skyDome.geometry.attributes.position;
    const col = this.skyDome.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const yNorm = clamp(pos.getY(i) / 76, 0, 1);
      // Smooth non-linear atmospheric gradient: horizon haze rises gently then deepens to zenith sky
      const t = Math.pow(yNorm, 0.58);
      this._cTmp.copy(this._cHor).lerp(this._cTop, t);
      col.setXYZ(i, this._cTmp.r, this._cTmp.g, this._cTmp.b);
    }
    col.needsUpdate = true;
  }

  // ---------- 1. PV SYSTEM: Modern Warm Architectural Rooftop Terrace ----------
  _buildPvTerrace() {
    this.pvGroup = new THREE.Group();
    this.pvGroup.name = 'env_pv_terrace';

    const { colorTex, bumpTex } = createBeigeStoneTileTextures();
    this._textures.push(colorTex, bumpTex);

    // Continuous open stone-tile rooftop plane extending to 68m horizon fog
    const floorMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.012,
      roughness: 0.78,
      metalness: 0.04
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(68, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    this.pvGroup.add(floor);

    // Subtle stone perimeter border inlay framing the solar terrace work zone (outside 2.05m clearance)
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xc5b8a4, roughness: 0.72, metalness: 0.06 });
    const whiteWallMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.82, metalness: 0.03 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd8cfc2, roughness: 0.65, metalness: 0.08 });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e8, metalness: 0.86, roughness: 0.22 });

    // Low modern white parapet along far North edge (z = -3.58, well beyond 1.39m PV sweep)
    const northParapet = new THREE.Mesh(new THREE.BoxGeometry(7.85, 0.86, 0.24), whiteWallMat);
    northParapet.position.set(-0.48, 0.43, -3.58);
    northParapet.castShadow = true;
    northParapet.receiveShadow = true;
    this.pvGroup.add(northParapet);

    const northCap = new THREE.Mesh(new THREE.BoxGeometry(7.92, 0.07, 0.3), capMat);
    northCap.position.set(-0.48, 0.895, -3.58);
    northCap.receiveShadow = true;
    this.pvGroup.add(northCap);

    // Low West side terrace parapet (x = -4.26)
    const westParapet = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.82, 7.3), whiteWallMat);
    westParapet.position.set(-4.26, 0.41, -0.05);
    westParapet.castShadow = true;
    westParapet.receiveShadow = true;
    this.pvGroup.add(westParapet);

    const westCap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.065, 7.36), capMat);
    westCap.position.set(-4.26, 0.85, -0.05);
    this.pvGroup.add(westCap);

    // Architectural planter trough + calm green foliage strip along far North parapet (z = -3.20)
    const planterBox = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.36, 0.44), trimMat);
    planterBox.position.set(-0.8, 0.18, -3.2);
    planterBox.castShadow = true;
    planterBox.receiveShadow = true;
    this.pvGroup.add(planterBox);

    const soilStrip = new THREE.Mesh(
      new THREE.BoxGeometry(6.05, 0.06, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.95 })
    );
    soilStrip.position.set(-0.8, 0.35, -3.2);
    this.pvGroup.add(soilStrip);

    // Lightweight instanced calm architectural greenery hedge (16 soft matte spheres/clusters)
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4b7850, roughness: 0.88, metalness: 0.02 });
    const leafGeo = new THREE.DodecahedronGeometry(0.24, 1);
    const bushCount = 24;
    const bushes = new THREE.InstancedMesh(leafGeo, leafMat, bushCount);
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const leafColor = new THREE.Color();
    for (let i = 0; i < bushCount; i++) {
      const frac = i / (bushCount - 1);
      const bx = -3.62 + frac * 5.65;
      const bz = -3.2 + ((i % 3) - 1) * 0.05;
      const by = 0.56 + (i % 2) * 0.06;
      const sx = 0.95 + (i % 3) * 0.14;
      const sy = 0.82 + ((i + 1) % 3) * 0.14;
      dummy.position.set(bx, by, bz);
      dummy.scale.set(sx, sy, 0.78);
      dummy.rotation.y = i * 0.7;
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      leafColor.setHex(i % 3 === 0 ? 0x3f6b45 : i % 3 === 1 ? 0x528257 : 0x5f8f60);
      bushes.setColorAt(i, leafColor);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.pvGroup.add(bushes);

    // Side East Architectural Wall (x = 3.26, completely outside 1.39m sweep!) holding the White Wall Inverter & Conduits
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.26, 4.15), whiteWallMat);
    sideWall.position.set(3.26, 1.13, -1.63);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    this.pvGroup.add(sideWall);

    const sideWallCap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 4.22), capMat);
    sideWallCap.position.set(3.26, 2.295, -1.63);
    this.pvGroup.add(sideWallCap);

    // Sleek Modern White Wall-Mounted Solar Inverter (mounted at x = 3.04, z = -1.32, facing -X toward PV array)
    const invGroup = new THREE.Group();
    invGroup.position.set(3.04, 1.34, -1.32);

    const invMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.14 });
    const invDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.4 });
    const invBody = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.48), invMat);
    invBody.castShadow = true;
    invBody.receiveShadow = true;
    invGroup.add(invBody);

    // Beveled front display panel strip
    const invBezel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.34), invDarkMat);
    invBezel.position.set(-0.102, 0.08, 0);
    invGroup.add(invBezel);

    // Glowing live status LED (synced to PV power / fault state!)
    this.pvWallLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.028, 0.14), this.pvWallLedMat);
    ledBar.position.set(-0.112, 0.08, 0);
    invGroup.add(ledBar);

    // Rear heatsink mounting plate
    const invBack = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.66, 0.52), invDarkMat);
    invBack.position.set(0.09, 0, 0);
    invGroup.add(invBack);

    // Neat DC/AC disconnect switch box right next to inverter
    const dcSwitch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.16), invMat);
    dcSwitch.position.set(0.02, -0.14, 0.38);
    dcSwitch.castShadow = true;
    invGroup.add(dcSwitch);

    const switchKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 })
    );
    switchKnob.rotation.z = Math.PI / 2;
    switchKnob.position.set(-0.045, -0.14, 0.38);
    invGroup.add(switchKnob);

    this.pvGroup.add(invGroup);

    // Organized Polished Aluminum Cable Conduits running neatly down the side wall into floor junction
    for (const zOff of [-1.42, -1.24]) {
      const vertPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.04, 12), aluMat);
      vertPipe.position.set(3.08, 0.52, zOff);
      vertPipe.castShadow = true;
      this.pvGroup.add(vertPipe);

      // Wall saddle clamps
      for (const cy of [0.28, 0.72]) {
        const clampBar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.024, 0.052), invDarkMat);
        clampBar.position.set(3.1, cy, zOff);
        this.pvGroup.add(clampBar);
      }
    }

    // Horizontal conduit link between DC disconnect and Inverter
    const linkPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 10), aluMat);
    linkPipe.rotation.x = Math.PI / 2;
    linkPipe.position.set(3.08, 1.18, -1.06);
    this.pvGroup.add(linkPipe);

    this.root.add(this.pvGroup);
  }

  // ---------- 2. PTC SYSTEM: Open Desert Solar Field + Concrete Pedestals + Oil Pipes ----------
  _buildPtcDesert() {
    this.ptcGroup = new THREE.Group();
    this.ptcGroup.name = 'env_ptc_desert';

    const { colorTex, bumpTex } = createDesertSandGravelTextures();
    this._textures.push(colorTex, bumpTex);

    const sandMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.02,
      roughness: 0.92,
      metalness: 0.02
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(68, 48), sandMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.002;
    ground.receiveShadow = true;
    this.ptcGroup.add(ground);

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.88, metalness: 0.04 });
    const steelPlateMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.78, roughness: 0.34 });
    const boltMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.2 });
    const cladTex = createBrushedStainlessTexture();
    this._textures.push(cladTex);
    const aluCladMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      map: cladTex,
      metalness: 0.88,
      roughness: 0.18
    });
    const flangeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.84, roughness: 0.28 });

    // Beveled Concrete Pedestals beneath North & South PTC Pylons (z = ±1.52, strictly outside mirror span ±1.36)
    for (const sign of [-1, 1]) {
      const z = sign * 1.52;
      // Tapered / beveled concrete plinth (4-sided frustum rotated 45°)
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, 0.26, 4), concreteMat);
      plinth.rotation.y = Math.PI / 4;
      plinth.scale.set(1.22, 1, 0.72);
      plinth.position.set(0, 0.13, z);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      this.ptcGroup.add(plinth);

      // Steel anchor base plate + 4 hex anchor bolts on top of concrete pedestal (y = 0.265)
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.026, 0.32), steelPlateMat);
      plate.position.set(0, 0.27, z);
      plate.receiveShadow = true;
      this.ptcGroup.add(plate);

      for (const bx of [-0.26, 0.26]) {
        for (const bz of [-0.11, 0.11]) {
          const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.032, 6), boltMat);
          bolt.position.set(bx, 0.295, z + bz);
          this.ptcGroup.add(bolt);
        }
      }
    }

    // Aluminum-Clad Thermal Oil Transfer Main Headers running along West side (x = -1.78 & -1.96, well outside 1.08m XY swing!)
    const headerLength = 3.92;
    const pipeOffsets = [
      { x: -1.78, colorRing: 0xef4444 }, // Hot thermal oil return
      { x: -1.98, colorRing: 0x38bdf8 }  // Cold thermal oil supply
    ];
    for (const p of pipeOffsets) {
      const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, headerLength, 18), aluCladMat);
      mainPipe.rotation.x = Math.PI / 2;
      mainPipe.position.set(p.x, 0.28, 0);
      mainPipe.castShadow = true;
      mainPipe.receiveShadow = true;
      this.ptcGroup.add(mainPipe);

      // Identification bands + bolted pipe flange collars along the insulated cladding
      const bandMat = new THREE.MeshStandardMaterial({ color: p.colorRing, metalness: 0.5, roughness: 0.35 });
      for (const fz of [-1.25, 0, 1.25]) {
        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 16), flangeMat);
        flange.rotation.x = Math.PI / 2;
        flange.position.set(p.x, 0.28, fz);
        this.ptcGroup.add(flange);
      }
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.12, 16), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(p.x, 0.28, 0.55);
      this.ptcGroup.add(band);
    }

    // Small Concrete Pipe Sleepers supporting the thermal oil headers along x = -1.88
    for (const sz of [-1.55, -0.5, 0.5, 1.55]) {
      const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.18), concreteMat);
      sleeper.position.set(-1.88, 0.11, sz);
      sleeper.castShadow = true;
      sleeper.receiveShadow = true;
      this.ptcGroup.add(sleeper);
    }

    // North & South Lateral Insulated Transfer Branches + Metallic Elbows connecting outside pedestals (z = ±1.86)
    const branches = [
      { sign: 1, headerX: -1.98 },  // South cold supply branch
      { sign: -1, headerX: -1.78 }  // North hot return branch
    ];
    for (const br of branches) {
      const zBranch = br.sign * 1.88;
      const runLen = Math.abs(br.headerX);

      // Elbow sphere at main header junction
      const elbow1 = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 14), flangeMat);
      elbow1.position.set(br.headerX, 0.28, zBranch);
      this.ptcGroup.add(elbow1);

      // Horizontal lateral branch from header to centerline behind pedestal
      const horizPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, runLen, 16), aluCladMat);
      horizPipe.rotation.z = Math.PI / 2;
      horizPipe.position.set(br.headerX * 0.5, 0.28, zBranch);
      horizPipe.castShadow = true;
      this.ptcGroup.add(horizPipe);

      // Mid concrete support block under lateral branch
      const midSupport = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), concreteMat);
      midSupport.position.set(br.headerX * 0.5, 0.11, zBranch);
      midSupport.castShadow = true;
      this.ptcGroup.add(midSupport);

      // Elbow rising vertically behind pedestal to rotary joint axis (y = 1.24)
      const elbow2 = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 14), flangeMat);
      elbow2.position.set(0, 0.28, zBranch);
      this.ptcGroup.add(elbow2);

      const riserH = 0.96;
      const riserPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, riserH, 16), aluCladMat);
      riserPipe.position.set(0, 0.28 + riserH * 0.5, zBranch);
      riserPipe.castShadow = true;
      this.ptcGroup.add(riserPipe);

      // Top rotary elbow coupling pointing into the pylon bearing axis
      const topElbow = new THREE.Mesh(new THREE.SphereGeometry(0.054, 14, 14), flangeMat);
      topElbow.position.set(0, 1.24, zBranch);
      this.ptcGroup.add(topElbow);

      const stubPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.32, 14), aluCladMat);
      stubPipe.rotation.x = Math.PI / 2;
      stubPipe.position.set(0, 1.24, br.sign * 1.72);
      this.ptcGroup.add(stubPipe);
    }

    this.root.add(this.ptcGroup);
  }

  // ---------- 3. FPC SYSTEM: Warm Terracotta Tile Roof + Stainless Hot-Water Tank & Copper Piping ----------
  _buildFpcTerracotta() {
    this.fpcGroup = new THREE.Group();
    this.fpcGroup.name = 'env_fpc_terracotta';

    const { colorTex, bumpTex } = createTerracottaTileTextures();
    const stainlessTex = createBrushedStainlessTexture();
    this._textures.push(colorTex, bumpTex, stainlessTex);

    // Continuous open terracotta clay tile rooftop extending smoothly into warm atmospheric fog
    const tileMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.022,
      roughness: 0.76,
      metalness: 0.05
    });
    const roofPlane = new THREE.Mesh(new THREE.CircleGeometry(68, 48), tileMat);
    roofPlane.rotation.x = -Math.PI / 2;
    roofPlane.position.y = -0.002;
    roofPlane.receiveShadow = true;
    this.fpcGroup.add(roofPlane);

    // Subtle ridge cap tile row running far behind the hot-water tank (z = -3.45)
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0xa85234, roughness: 0.74, metalness: 0.05 });
    const ridgeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 14, 12, 1, false, 0, Math.PI), ridgeMat);
    ridgeCap.rotation.z = Math.PI / 2;
    ridgeCap.position.set(0, 0.02, -3.45);
    ridgeCap.receiveShadow = true;
    this.fpcGroup.add(ridgeCap);

    // Brushed Stainless-Steel Cylindrical Hot-Water Storage Tank with Hemispherical Dome Ends
    // Positioned at (x = 0.09, z = -2.54) — closest edge is 2.16m from origin (>> 1.15m FPC sweep radius!)
    const tankGroup = new THREE.Group();
    tankGroup.position.set(0.09, 0, -2.54);

    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf4,
      map: stainlessTex,
      metalness: 0.9,
      roughness: 0.16,
      envMapIntensity: 1.15
    });
    const steelCradleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.76,
      roughness: 0.34
    });
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xd98048,
      metalness: 0.9,
      roughness: 0.2
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe2b154,
      metalness: 0.88,
      roughness: 0.22
    });

    const tankRadius = 0.34;
    const tankBodyLen = 1.04;
    const tankCenterY = 0.94;

    // Cylindrical brushed stainless drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(tankRadius, tankRadius, tankBodyLen, 28), stainlessMat);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, tankCenterY, 0);
    drum.castShadow = true;
    drum.receiveShadow = true;
    tankGroup.add(drum);

    // Hemispherical dome end caps on left & right ends
    for (const sign of [-1, 1]) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(tankRadius, 24, 16), stainlessMat);
      dome.scale.set(0.58, 1, 1);
      dome.position.set(sign * (tankBodyLen * 0.5), tankCenterY, 0);
      dome.castShadow = true;
      tankGroup.add(dome);

      // Welded stainless end seam ring
      const seam = new THREE.Mesh(new THREE.TorusGeometry(tankRadius + 0.004, 0.008, 8, 28), stainlessMat);
      seam.rotation.y = Math.PI / 2;
      seam.position.set(sign * (tankBodyLen * 0.5), tankCenterY, 0);
      tankGroup.add(seam);
    }

    // Two heavy steel mounting cradles + bolted base rails
    for (const cx of [-0.36, 0.36]) {
      const cradleStrap = new THREE.Mesh(
        new THREE.TorusGeometry(tankRadius + 0.012, 0.016, 8, 24, Math.PI),
        steelCradleMat
      );
      cradleStrap.rotation.y = Math.PI / 2;
      cradleStrap.rotation.x = Math.PI;
      cradleStrap.position.set(cx, tankCenterY, 0);
      tankGroup.add(cradleStrap);

      for (const lz of [-0.22, 0.22]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, tankCenterY - 0.16, 0.055), steelCradleMat);
        leg.position.set(cx, (tankCenterY - 0.16) * 0.5, lz);
        leg.castShadow = true;
        tankGroup.add(leg);
      }

      const footRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.62), steelCradleMat);
      footRail.position.set(cx, 0.018, 0);
      footRail.receiveShadow = true;
      tankGroup.add(footRail);
    }

    // Top pressure-relief / air-vent brass valve assembly on tank crown
    const ventStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 10), brassMat);
    ventStem.position.set(0, tankCenterY + tankRadius + 0.05, 0);
    tankGroup.add(ventStem);
    const ventCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.06, 12), brassMat);
    ventCap.position.set(0, tankCenterY + tankRadius + 0.12, 0);
    tankGroup.add(ventCap);

    // Neat Copper Supply & Return Pipes with Brass Isolation Valves & Handles (all behind z = -2.02!)
    const valveWheelColdMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 });
    const valveWheelHotMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.3 });

    const pipeSides = [
      { sign: -1, wheelMat: valveWheelColdMat, pipeY: 0.72 }, // Left cold supply manifold
      { sign: 1, wheelMat: valveWheelHotMat, pipeY: 1.08 }    // Right hot return manifold
    ];
    for (const ps of pipeSides) {
      const px = ps.sign * (tankBodyLen * 0.5 + 0.26);

      // Stub out from tank dome end
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 14), copperMat);
      stub.rotation.z = Math.PI / 2;
      stub.position.set(ps.sign * (tankBodyLen * 0.5 + 0.13), ps.pipeY, 0.08);
      stub.castShadow = true;
      tankGroup.add(stub);

      // Copper elbow
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), brassMat);
      elbow.position.set(px, ps.pipeY, 0.08);
      tankGroup.add(elbow);

      // Vertical copper downcomer pipe to roof flange
      const downPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, ps.pipeY, 14), copperMat);
      downPipe.position.set(px, ps.pipeY * 0.5, 0.08);
      downPipe.castShadow = true;
      tankGroup.add(downPipe);

      // Brass isolation gate valve body + colored handwheel
      const valveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 12), brassMat);
      valveBody.position.set(px, ps.pipeY * 0.62, 0.08);
      tankGroup.add(valveBody);

      const valveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.07, 10), brassMat);
      valveStem.rotation.x = Math.PI / 2;
      valveStem.position.set(px, ps.pipeY * 0.62, 0.13);
      tankGroup.add(valveStem);

      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.009, 8, 18), ps.wheelMat);
      wheel.position.set(px, ps.pipeY * 0.62, 0.17);
      tankGroup.add(wheel);

      // Roof penetration copper flange
      const roofFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.03, 14), steelCradleMat);
      roofFlange.position.set(px, 0.015, 0.08);
      tankGroup.add(roofFlange);
    }

    this.fpcGroup.add(tankGroup);
    this.root.add(this.fpcGroup);
  }

  setMode(systemId, shadingMode = false) {
    this.activeSystem = systemId;
    this.shadingMode = !!shadingMode;

    this.pvGroup.visible = !this.shadingMode && systemId === 'pv';
    this.ptcGroup.visible = !this.shadingMode && systemId === 'concentrator';
    this.fpcGroup.visible = !this.shadingMode && systemId === 'flatplate';
  }

  setPvInverterStatus(pvPerf) {
    if (!this.pvWallLedMat) return;
    if (pvPerf?.hasBypassFailHotspot) {
      this.pvWallLedMat.color.setHex(0xef4444);
    } else if ((pvPerf?.pAc || 0) > 15) {
      this.pvWallLedMat.color.setHex(0x22c55e);
    } else {
      this.pvWallLedMat.color.setHex(0x64748b);
    }
  }

  updateAtmosphere({ system, shadingMode, sunU, effectiveGT, liveLabActive, hemiLight }) {
    const pal = computeAtmosphericPalette({ system, shadingMode, sunU, effectiveGT, liveLabActive });

    this.fog.color.setHex(pal.fogHex);
    this.fog.density = pal.fogDensity;
    this._updateSkyGradient(pal.skyHex, pal.horizonHex);

    if (hemiLight) {
      hemiLight.color.setHex(pal.hemiSkyHex);
      hemiLight.groundColor.setHex(pal.hemiGroundHex);
      hemiLight.intensity = pal.hemiIntensity;
    }

    return pal;
  }

  markTexturesNeedsUpdate() {
    for (const tex of this._textures) {
      if (tex) tex.needsUpdate = true;
    }
  }
}
