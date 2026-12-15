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
      { id: 'north_parapet', minX: -4.2, maxX: 3.45, minY: 0, maxY: 0.96, minZ: -3.72, maxZ: -3.44 },
      { id: 'north_planter', minX: -3.85, maxX: 2.35, minY: 0, maxY: 0.88, minZ: -3.44, maxZ: -2.96 },
      { id: 'west_parapet', minX: -4.2, maxX: -3.94, minY: 0, maxY: 0.92, minZ: -3.72, maxZ: 3.6 },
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

  for (const sys of ['pv', 'flatplate']) {
    const spec = ENVIRONMENT_CLEARANCE_SPECS[sys];
    const minGroundY = spec.pivotY - spec.halfLength - spec.halfThick;
    let minPropMargin = Infinity;
    let worstProp = null;

    for (const p of spec.props) {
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

  const ptc = ENVIRONMENT_CLEARANCE_SPECS.ptc;
  const maxSwingR = Math.max(Math.hypot(ptc.halfWidth, ptc.edgeHeight), ptc.focalHeight + 0.08, ptc.backDrop);
  const ptcMinGroundY = ptc.pivotY - maxSwingR;
  let ptcMinPropMargin = Infinity;
  let ptcWorstProp = null;

  for (const p of ptc.props) {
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
 * Pure atmospheric sky & horizon fog solver synchronized to solar elevation & active environment.
 * Rich eye-friendly Mediterranean blue sky for PV/FPC and deep cobalt sky for PTC so the Sun & Arc pop cleanly.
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
      fogDensity: 0.011,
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
      skyHex: 0x0a1222,
      horizonHex: 0x152238,
      fogHex: 0x152238,
      fogDensity: 0.019,
      hemiSkyHex: 0x64748b,
      hemiGroundHex: 0x1e293b,
      hemiIntensity: 0.48
    };
  }

  const dayT = clamp((uEff - 0.02) / 0.32, 0, 1);

  if (system === 'concentrator') {
    // Deep cobalt-blue desert sky fading into warm golden sand horizon so Sun & Solar Arc stand out crisply
    return {
      mode: dayT > 0.55 ? 'day' : 'sunset',
      skyHex: lerpHex(0x524568, 0x265c9e, dayT),
      horizonHex: lerpHex(0xd68f5c, 0xdac7a6, dayT),
      fogHex: lerpHex(0xd68f5c, 0xdac7a6, dayT),
      fogDensity: 0.0155,
      hemiSkyHex: lerpHex(0xffcca0, 0xd8ecff, dayT),
      hemiGroundHex: 0xb9915c,
      hemiIntensity: 0.72 + dayT * 0.2
    };
  }

  if (system === 'pv') {
    // Crisp Mediterranean azure sky — high visual contrast for cumulus clouds & deep sapphire PV cells
    return {
      mode: dayT > 0.55 ? 'day' : 'sunset',
      skyHex: lerpHex(0x4e4866, 0x2a6cb5, dayT),
      horizonHex: lerpHex(0xd08e64, 0x9bc4e8, dayT),
      fogHex: lerpHex(0xd08e64, 0x9bc4e8, dayT),
      fogDensity: 0.0115,
      hemiSkyHex: lerpHex(0xffd0a6, 0xdceeff, dayT),
      hemiGroundHex: 0x8e8270,
      hemiIntensity: 0.7 + dayT * 0.22
    };
  }

  // FPC Mediterranean House Roof — clear Mediterranean azure sky with soft sunlit cumulus clouds
  return {
    mode: dayT > 0.55 ? 'day' : 'sunset',
    skyHex: lerpHex(0x524966, 0x2c70b8, dayT),
    horizonHex: lerpHex(0xd28e64, 0xa0c8ea, dayT),
    fogHex: lerpHex(0xd28e64, 0xa0c8ea, dayT),
    fogDensity: 0.0115,
    hemiSkyHex: lerpHex(0xffd2a8, 0xe0efff, dayT),
    hemiGroundHex: 0xa46244,
    hemiIntensity: 0.72 + dayT * 0.22
  };
}

// ---------- High-Craft Tiered Procedural PBR Canvas Textures (Desktop 1024px / Mobile 512px) ----------

function isDesktopHighTier() {
  return typeof window !== 'undefined' && window.innerWidth >= 768;
}

function makeTiledCanvasTexture(baseSize, drawFn, repeatX = 1, repeatY = 1, isColor = true) {
  const high = isDesktopHighTier();
  const size = high ? Math.min(1024, baseSize * 2) : baseSize;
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
  tex.anisotropy = high ? 8 : 4;
  return tex;
}

function createSandstonePaverTextures() {
  // Grounded mid-tone sandstone-taupe pavers (zero eye-glare, realistic architectural stone contrast)
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#8f8270';
      ctx.fillRect(0, 0, s, s);

      const grid = 4;
      const step = s / grid;
      for (let gx = 0; gx < grid; gx++) {
        for (let gy = 0; gy < grid; gy++) {
          const shift = ((gx * 7 + gy * 13) % 5) * 4 - 8;
          const r = Math.round(150 + shift);
          const g = Math.round(138 + shift);
          const b = Math.round(121 + shift);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
        }
      }

      // Natural stone mineral veins & grain
      const grainCount = Math.round(s * 5);
      for (let i = 0; i < grainCount; i++) {
        const x = (i * 97 + (i % 19) * 13) % s;
        const y = (i * 53 + (i % 23) * 17) % s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(218,208,192,0.16)' : 'rgba(72,62,50,0.18)';
        ctx.fillRect(x, y, 2 + (i % 4), 2);
      }

      // Crisp dark mortar grout joints
      ctx.strokeStyle = 'rgba(64, 56, 46, 0.72)';
      ctx.lineWidth = Math.max(3, Math.round(s / 140));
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
    4,
    4,
    true
  );

  const bumpTex = makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#dcdcdc';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = Math.max(3, Math.round(s / 80));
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
    4,
    4,
    false
  );

  return { colorTex, bumpTex };
}

function createArchitecturalConcreteTexture() {
  // Subtle warm greige architectural plaster/concrete so the crisp pure-white inverter POPS cleanly
  return makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#9e978b';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < s * 6; i++) {
        const x = (i * 83 + (i % 17) * 19) % s;
        const y = (i * 47 + (i % 23) * 11) % s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(220,214,204,0.12)' : 'rgba(84,78,68,0.12)';
        ctx.fillRect(x, y, 3, 2);
      }
    },
    2,
    2,
    true
  );
}

function createCreamStuccoTexture() {
  // Warm Mediterranean house limestone stucco facade texture
  return makeTiledCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#d8ceb9';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < s * 5; i++) {
        const x = (i * 79 + (i % 13) * 23) % s;
        const y = (i * 59 + (i % 19) * 17) % s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(248,242,228,0.16)' : 'rgba(138,124,102,0.14)';
        ctx.fillRect(x, y, 3, 2);
      }
    },
    3,
    3,
    true
  );
}

function createDesertSandGravelTextures() {
  // 100% seamless periodic Sahara sand & fine gravel (NO linear gradients -> ZERO checkerboard squares!)
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#c49d66';
      ctx.fillRect(0, 0, s, s);

      // Strictly periodic organic wind-swept sand ripples (seamless across all 4 tile borders)
      const img = ctx.getImageData(0, 0, s, s);
      const data = img.data;
      const twoPi = Math.PI * 2;
      for (let y = 0; y < s; y++) {
        const yn = (y / s) * twoPi;
        for (let x = 0; x < s; x++) {
          const xn = (x / s) * twoPi;
          // Periodic multi-frequency dune ripple waves + fine sand grain
          const wave1 = Math.sin(yn * 5 + Math.sin(xn * 2) * 1.15);
          const wave2 = Math.sin(yn * 11 - Math.cos(xn * 3) * 0.65) * 0.35;
          const broad = Math.cos(xn * 1 + yn * 1) * 0.4;
          const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
          const grain = (hash - Math.floor(hash) - 0.5) * 10;
          const delta = (wave1 * 7.5 + wave2 * 4.5 + broad * 4.0) + grain;

          const idx = (y * s + x) * 4;
          data[idx] = clamp(Math.round(197 + delta), 0, 255);
          data[idx + 1] = clamp(Math.round(158 + delta * 0.85), 0, 255);
          data[idx + 2] = clamp(Math.round(104 + delta * 0.62), 0, 255);
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);

      // Scattered natural desert pebbles & mineral flecks (wrapped modulo s for seamlessness)
      const pebbleCount = Math.round(s * 3.5);
      for (let i = 0; i < pebbleCount; i++) {
        const px = (i * 137 + (i % 23) * 31) % s;
        const py = (i * 89 + (i % 19) * 29) % s;
        const pr = 0.7 + (i % 3) * 0.55;
        ctx.fillStyle =
          i % 4 === 0
            ? 'rgba(110, 78, 42, 0.34)'
            : i % 3 === 0
            ? 'rgba(235, 214, 174, 0.24)'
            : 'rgba(146, 108, 62, 0.28)';
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    18,
    18,
    true
  );

  let bumpTex = null;
  if (isDesktopHighTier()) {
    bumpTex = makeTiledCanvasTexture(
      256,
      (ctx, s) => {
        const img = ctx.createImageData(s, s);
        const data = img.data;
        const twoPi = Math.PI * 2;
        for (let y = 0; y < s; y++) {
          const yn = (y / s) * twoPi;
          for (let x = 0; x < s; x++) {
            const xn = (x / s) * twoPi;
            const ripple = Math.sin(yn * 5 + Math.sin(xn * 2) * 1.15) * 44;
            const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
            const grain = (hash - Math.floor(hash) - 0.5) * 28;
            const v = clamp(Math.round(128 + ripple + grain), 0, 255);
            const idx = (y * s + x) * 4;
            data[idx] = v;
            data[idx + 1] = v;
            data[idx + 2] = v;
            data[idx + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
      },
      18,
      18,
      false
    );
  }

  return { colorTex, bumpTex };
}

function createBotanicalFoliageTexture() {
  // Alpha-tested Mediterranean olive/rosemary leafy shrub sprig (replaces smooth plastic spheres!)
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  // Subtle woody stems branching upward from planter base
  ctx.strokeStyle = '#5c4b37';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const stems = [
    [128, 250, 128, 86],
    [128, 232, 74, 108],
    [128, 224, 184, 104],
    [128, 185, 58, 152],
    [128, 178, 198, 148]
  ];
  for (const [x1, y1, x2, y2] of stems) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) * 0.5, (y1 + y2) * 0.5 + 14, x2, y2);
    ctx.stroke();
  }

  // Paint ~135 crisp individual pointed Mediterranean leaves with sunlit tips & dark inner shadows
  const leafPalette = ['#2c4a2e', '#365836', '#42683f', '#4e7748', '#5e8853', '#6b945e'];
  for (let i = 0; i < 140; i++) {
    const t = i / 140;
    const angle = i * 2.39996; // golden angle phyllotaxis distribution!
    const rad = Math.sqrt(t) * 96;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 144 + Math.sin(angle) * rad * 0.88;
    if (ly > 246 || ly < 16 || lx < 12 || lx > 244) continue;

    const leafLen = 15 + (i % 5) * 3.5;
    const leafWid = 5.5 + (i % 3) * 1.4;
    const rot = Math.atan2(ly - 235, lx - 128) + ((i % 7) - 3) * 0.22;
    const shadeIdx = clamp(Math.floor((1 - ly / 256) * 5 + (i % 2)), 0, leafPalette.length - 1);

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = leafPalette[shadeIdx];
    ctx.beginPath();
    ctx.ellipse(0, 0, leafLen, leafWid, 0, 0, Math.PI * 2);
    ctx.fill();
    // Delicate central leaf vein highlight
    ctx.strokeStyle = 'rgba(205, 228, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-leafLen * 0.7, 0);
    ctx.lineTo(leafLen * 0.7, 0);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRealisticCloudTexture() {
  // Soft billowing photographic cumulus cloud sprite (sunlit cream-white top, cool blue-grey underside, feathered alpha)
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  const puffs = [
    { x: 145, y: 148, rx: 105, ry: 52, top: 0.72 },
    { x: 235, y: 112, rx: 122, ry: 74, top: 0.94 },
    { x: 332, y: 128, rx: 110, ry: 62, top: 0.86 },
    { x: 386, y: 156, rx: 86, ry: 44, top: 0.68 },
    { x: 192, y: 148, rx: 98, ry: 54, top: 0.8 },
    { x: 288, y: 150, rx: 115, ry: 50, top: 0.75 }
  ];

  // 1) Cool soft cloud underside shadows (local origin matches ctx.translate + ctx.arc(0,0))
  for (const p of puffs) {
    const g = ctx.createRadialGradient(0, 0, p.rx * 0.08, 0, 0, p.rx);
    g.addColorStop(0, `rgba(176, 194, 218, ${(0.58 * p.top).toFixed(2)})`);
    g.addColorStop(0.55, `rgba(192, 208, 226, ${(0.28 * p.top).toFixed(2)})`);
    g.addColorStop(1, 'rgba(192, 208, 226, 0)');
    ctx.save();
    ctx.translate(p.x, p.y + p.ry * 0.24);
    ctx.scale(1, p.ry / p.rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2) Warm sunlit billowing cumulus crowns
  for (const p of puffs) {
    const g = ctx.createRadialGradient(-p.rx * 0.12, -p.rx * 0.18, p.rx * 0.06, 0, 0, p.rx * 0.96);
    g.addColorStop(0, `rgba(255, 253, 248, ${(0.92 * p.top).toFixed(2)})`);
    g.addColorStop(0.52, `rgba(244, 249, 255, ${(0.62 * p.top).toFixed(2)})`);
    g.addColorStop(1, 'rgba(244, 249, 255, 0)');
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1, p.ry / p.rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHouseTerracottaTextures() {
  // Crisp Mediterranean barrel terracotta clay tiles scaled specifically for the 7.6m x 7.6m villa roof
  const colorTex = makeTiledCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#924026';
      ctx.fillRect(0, 0, s, s);

      const cols = 8;
      const rows = 6;
      const cw = s / cols;
      const rh = s / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * rh;
          const shade = ((r * 5 + c * 11) % 5) * 5 - 10;

          const g = ctx.createLinearGradient(x, y, x + cw, y);
          g.addColorStop(0, `rgb(${112 + shade},${48 + Math.round(shade * 0.5)},${30 + Math.round(shade * 0.4)})`);
          g.addColorStop(0.42, `rgb(${176 + shade},${86 + Math.round(shade * 0.5)},${54 + Math.round(shade * 0.4)})`);
          g.addColorStop(0.82, `rgb(${148 + shade},${68 + Math.round(shade * 0.5)},${42 + Math.round(shade * 0.4)})`);
          g.addColorStop(1, `rgb(${86 + shade},${36 + Math.round(shade * 0.5)},${22 + Math.round(shade * 0.4)})`);
          ctx.fillStyle = g;
          ctx.fillRect(x, y, cw, rh);

          // Overlapping lip shadow & highlight
          ctx.fillStyle = 'rgba(42, 14, 6, 0.56)';
          ctx.fillRect(x, y + rh - Math.max(5, s / 95), cw, Math.max(5, s / 95));
          ctx.fillStyle = 'rgba(228, 146, 108, 0.22)';
          ctx.fillRect(x + 2, y + 2, cw - 4, Math.max(3, s / 160));
        }
      }
    },
    4.5,
    3.8,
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
          g.addColorStop(0, '#383838');
          g.addColorStop(0.48, '#f0f0f0');
          g.addColorStop(1, '#2c2c2c');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, cw, rh);
          ctx.fillStyle = '#181818';
          ctx.fillRect(x, y + rh - 4, cw, 4);
        }
      }
    },
    4.5,
    3.8,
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
 * Modular, lightweight 3D Architectural Environment Stage (v11):
 * - PV: Elevated modern architectural building rooftop (warm sandstone-taupe pavers, greige walls, dark slate cap, crisp white inverter, clouds below, Mediterranean blue sky)
 * - PTC: Open golden desert solar field under cobalt-blue sky with concrete pedestals, aluminum-clad oil pipes & distant companion mirrors
 * - FPC: Elevated Mediterranean house/villa roof (terracotta tiles + eaves + cream stucco facade + recessed windows + stainless hot-water tank + copper pipes + clouds below)
 */
export class EnvironmentStage {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'environment_stage_root';
    scene.add(this.root);

    this._textures = [];
    this._cloudMats = [];
    this._mistMats = [];
    this.fog = new THREE.FogExp2(0x9ec6e8, 0.0115);
    scene.fog = this.fog;

    this._buildSkyDome();
    this._buildPvTerrace();
    this._buildPtcDesert();
    this._buildFpcHouse();

    this.activeSystem = 'flatplate';
    this.shadingMode = false;
    this.setMode('flatplate', false);
  }

  _buildSkyDome() {
    const geo = new THREE.SphereGeometry(78, 28, 18);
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
    this._cLow = new THREE.Color();
    this._cTmp = new THREE.Color();
  }

  _updateSkyGradient(skyHex, horizonHex) {
    const key = `${skyHex}_${horizonHex}`;
    if (key === this._lastSkyKey) return;
    this._lastSkyKey = key;

    this._cTop.setHex(skyHex);
    this._cHor.setHex(horizonHex);
    this._cLow.copy(this._cHor).multiplyScalar(0.92);

    const pos = this.skyDome.geometry.attributes.position;
    const col = this.skyDome.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y >= 0) {
        const yNorm = clamp(y / 78, 0, 1);
        const t = Math.pow(yNorm, 0.42);
        this._cTmp.copy(this._cHor).lerp(this._cTop, t);
      } else {
        const dNorm = clamp(-y / 38, 0, 1);
        this._cTmp.copy(this._cHor).lerp(this._cLow, dNorm);
      }
      col.setXYZ(i, this._cTmp.r, this._cTmp.g, this._cTmp.b);
    }
    col.needsUpdate = true;
  }

  /**
   * Builds soft painted procedural cumulus cloud sprites drifting gently in the distant sky
   * around & below elevated buildings (fog: false so clouds remain visible & photorealistic,
   * dynamically tinted for day / sunset / night in updateAtmosphere).
   */
  _buildSoftCloudLayer(targetGroup, seedOffset = 0) {
    if (!this._cloudTex) {
      this._cloudTex = createRealisticCloudTexture();
      this._textures.push(this._cloudTex);
    }

    const cloudCount = 18;
    for (let i = 0; i < cloudCount; i++) {
      const angle = ((i + seedOffset) / cloudCount) * Math.PI * 2 + (i % 3) * 0.14;
      const isUpperSky = i % 2 === 0;
      const dist = isUpperSky ? 24 + ((i * 5) % 5) * 3.2 : 19 + ((i * 7) % 5) * 2.8;
      const y = isUpperSky ? 1.8 + (i % 4) * 1.45 : -1.8 - (i % 4) * 0.85;
      const baseOpacity = isUpperSky ? 0.78 : 0.84;
      const mat = new THREE.SpriteMaterial({
        map: this._cloudTex,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        fog: false
      });
      mat.userData.baseOpacity = baseOpacity;
      this._cloudMats.push(mat);

      const sp = new THREE.Sprite(mat);
      const wScale = (isUpperSky ? 13.5 : 12.0) + (i % 4) * 3.2;
      sp.scale.set(wScale, wScale * 0.48, 1);
      sp.position.set(Math.cos(angle) * dist, y, Math.sin(angle) * dist);
      targetGroup.add(sp);
    }

    // Soft atmospheric mist deck far below the clouds so looking downward never sees harsh contrast
    const mistMat = new THREE.MeshBasicMaterial({ color: 0xa4c8e8, transparent: true, opacity: 0.56 });
    this._mistMats.push(mistMat);
    const mistDeck = new THREE.Mesh(new THREE.CircleGeometry(72, 24), mistMat);
    mistDeck.rotation.x = -Math.PI / 2;
    mistDeck.position.y = -7.8;
    targetGroup.add(mistDeck);
  }

  /**
   * Builds recessed architectural windows along a building facade (adds depth & realism to PV/FPC buildings).
   */
  _addBuildingWindows(group, { width, depth, yLevels, wallMat, frameMat, glassMat, sillMat }) {
    const winW = 1.12;
    const winH = 1.48;

    const addWindow = (x, y, z, rotY) => {
      const wg = new THREE.Group();
      wg.position.set(x, y, z);
      wg.rotation.y = rotY;

      // Recessed dark reflective glass pane
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(winW - 0.14, winH - 0.14), glassMat);
      glass.position.z = 0.015;
      wg.add(glass);

      // Outer molded window frame (4 bars)
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.06, 0.09, 0.1), frameMat);
      topBar.position.set(0, winH * 0.5, 0.03);
      const botSill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.18, 0.11, 0.18), sillMat);
      botSill.position.set(0, -winH * 0.5 - 0.02, 0.06);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH, 0.09), frameMat);
      leftBar.position.set(-winW * 0.5, 0, 0.03);
      const rightBar = leftBar.clone();
      rightBar.position.x = winW * 0.5;
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.045, winH - 0.1, 0.06), frameMat);
      mullion.position.set(0, 0, 0.028);

      wg.add(topBar, botSill, leftBar, rightBar, mullion);
      group.add(wg);
    };

    const xOffsets = [-width * 0.27, 0, width * 0.27];
    const zOffsets = [-depth * 0.27, 0, depth * 0.27];

    for (const wy of yLevels) {
      for (const ox of xOffsets) {
        addWindow(ox, wy, depth * 0.5 + 0.01, 0);              // South facade
        addWindow(ox, wy, -depth * 0.5 - 0.01, Math.PI);       // North facade
      }
      for (const oz of zOffsets) {
        addWindow(width * 0.5 + 0.01, wy, oz, Math.PI / 2);    // East facade
        addWindow(-width * 0.5 - 0.01, wy, oz, -Math.PI / 2);  // West facade
      }
    }

    // Subtle horizontal architectural string-course trim band between upper story & lower story
    if (wallMat) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.16, depth + 0.14), sillMat);
      band.position.y = yLevels[0] - 1.15;
      group.add(band);
    }
  }

  // ---------- 1. PV SYSTEM: Eye-Friendly Elevated Modern Building Rooftop Terrace ----------
  _buildPvTerrace() {
    this.pvGroup = new THREE.Group();
    this.pvGroup.name = 'env_pv_terrace';

    const { colorTex, bumpTex } = createSandstonePaverTextures();
    const concreteTex = createArchitecturalConcreteTexture();
    this._textures.push(colorTex, bumpTex, concreteTex);

    // Elevated Modern Rooftop Terrace Deck (8.4m x 8.2m) — warm mid-tone sandstone pavers (ZERO glare!)
    const floorMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.018,
      roughness: 0.88,
      metalness: 0.03
    });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.34, 8.2), floorMat);
    deck.position.set(-0.35, -0.172, -0.05);
    deck.receiveShadow = true;
    this.pvGroup.add(deck);

    // Warm greige architectural concrete plaster (creates crisp luxury contrast behind pure-white inverter!)
    const greigeWallMat = new THREE.MeshStandardMaterial({
      color: 0xa49c90,
      map: concreteTex,
      roughness: 0.88,
      metalness: 0.03
    });
    const slateCapMat = new THREE.MeshStandardMaterial({ color: 0x454d56, roughness: 0.68, metalness: 0.12 });
    const darkPlanterMat = new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.78, metalness: 0.08 });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e8, metalness: 0.86, roughness: 0.22 });

    // Lower Modern Building Body descending below terrace deck (y ∈ [-8.2, -0.34]) with architectural windows
    const bldgW = 8.1;
    const bldgD = 7.9;
    const bldgBody = new THREE.Mesh(new THREE.BoxGeometry(bldgW, 7.8, bldgD), greigeWallMat);
    bldgBody.position.set(-0.35, -4.24, -0.05);
    bldgBody.receiveShadow = true;
    this.pvGroup.add(bldgBody);

    const pvWinGroup = new THREE.Group();
    pvWinGroup.position.set(-0.35, 0, -0.05);
    const winGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.72 });
    this._addBuildingWindows(pvWinGroup, {
      width: bldgW,
      depth: bldgD,
      yLevels: [-1.75, -4.35],
      wallMat: greigeWallMat,
      frameMat: slateCapMat,
      glassMat: winGlassMat,
      sillMat: new THREE.MeshStandardMaterial({ color: 0x7c766d, roughness: 0.75 })
    });
    this.pvGroup.add(pvWinGroup);

    // Modern Low Greige Parapet along North edge (z = -3.58) with sleek dark slate coping cap
    const northParapet = new THREE.Mesh(new THREE.BoxGeometry(7.65, 0.86, 0.24), greigeWallMat);
    northParapet.position.set(-0.38, 0.43, -3.58);
    northParapet.castShadow = true;
    northParapet.receiveShadow = true;
    this.pvGroup.add(northParapet);

    const northCap = new THREE.Mesh(new THREE.BoxGeometry(7.72, 0.075, 0.3), slateCapMat);
    northCap.position.set(-0.38, 0.895, -3.58);
    northCap.receiveShadow = true;
    this.pvGroup.add(northCap);

    // West Side Terrace Parapet (x = -4.08) with dark slate cap
    const westParapet = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.82, 7.3), greigeWallMat);
    westParapet.position.set(-4.08, 0.41, -0.05);
    westParapet.castShadow = true;
    westParapet.receiveShadow = true;
    this.pvGroup.add(westParapet);

    const westCap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 7.36), slateCapMat);
    westCap.position.set(-4.08, 0.855, -0.05);
    this.pvGroup.add(westCap);

    // Low perimeter curb along open South & East front edges so terrace edge feels finished and architectural
    const southCurb = new THREE.Mesh(new THREE.BoxGeometry(8.32, 0.14, 0.2), slateCapMat);
    southCurb.position.set(-0.35, 0.07, 3.95);
    southCurb.receiveShadow = true;
    this.pvGroup.add(southCurb);

    // Dark Charcoal Architectural Planter Box + Calm Deep Olive-Green Mediterranean Shrubs (z = -3.20)
    const planterBox = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.4, 0.46), darkPlanterMat);
    planterBox.position.set(-0.75, 0.2, -3.2);
    planterBox.castShadow = true;
    planterBox.receiveShadow = true;
    this.pvGroup.add(planterBox);

    const soilStrip = new THREE.Mesh(
      new THREE.BoxGeometry(5.84, 0.06, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x3b2d21, roughness: 0.95 })
    );
    soilStrip.position.set(-0.75, 0.39, -3.2);
    this.pvGroup.add(soilStrip);

    // Realistic botanical Mediterranean olive/rosemary leaf clusters (alpha-tested crossed foliage cards, 1 draw call!)
    const foliageTex = createBotanicalFoliageTexture();
    this._textures.push(foliageTex);
    const leafMat = new THREE.MeshStandardMaterial({
      map: foliageTex,
      alphaTest: 0.38,
      roughness: 0.88,
      metalness: 0.01,
      side: THREE.DoubleSide
    });
    const cardGeo = new THREE.PlaneGeometry(0.56, 0.44);
    const clusterCount = 38;
    const cardsPerCluster = 3; // 3 intersecting planes at 0°, 60°, 120° -> full 3D botanical volume from every orbit angle!
    const totalCards = clusterCount * cardsPerCluster;
    const bushes = new THREE.InstancedMesh(cardGeo, leafMat, totalCards);
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const leafColor = new THREE.Color();
    let cardIdx = 0;
    for (let i = 0; i < clusterCount; i++) {
      const frac = i / (clusterCount - 1);
      const bx = -3.55 + frac * 5.6 + Math.sin(i * 2.1) * 0.05;
      const bz = -3.2 + Math.cos(i * 1.7) * 0.09;
      const hScale = 0.72 + ((i * 5) % 4) * 0.14;
      const wScale = 0.92 + ((i * 3) % 4) * 0.14;
      const baseRotY = i * 0.67;
      const tintHex = i % 4 === 0 ? 0xdbe9d3 : i % 4 === 1 ? 0xc4dbb9 : i % 4 === 2 ? 0xb4cfa7 : 0xe6f0df;
      leafColor.setHex(tintHex);

      for (let k = 0; k < cardsPerCluster; k++) {
        dummy.position.set(bx + (k - 1) * 0.03, 0.35 + 0.19 * hScale, bz + (k % 2 === 0 ? 0.03 : -0.03));
        dummy.rotation.set(((k - 1) * 0.24), baseRotY + (k * Math.PI) / 3, ((i + k) % 3 - 1) * 0.18);
        dummy.scale.set(wScale, hScale, 1);
        dummy.updateMatrix();
        bushes.setMatrixAt(cardIdx, dummy.matrix);
        bushes.setColorAt(cardIdx, leafColor);
        cardIdx++;
      }
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.pvGroup.add(bushes);

    // Side East Architectural Greige Concrete Wall (x = 3.26, completely outside 1.39m sweep!)
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.28, 4.15), greigeWallMat);
    sideWall.position.set(3.26, 1.14, -1.63);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    this.pvGroup.add(sideWall);

    const sideWallCap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 4.24), slateCapMat);
    sideWallCap.position.set(3.26, 2.31, -1.63);
    this.pvGroup.add(sideWallCap);

    // Pure-White Modern Wall-Mounted Solar Inverter popping cleanly against warm greige concrete!
    const invGroup = new THREE.Group();
    invGroup.position.set(3.03, 1.34, -1.32);

    const invMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.24, metalness: 0.12 });
    const invDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.4 });
    const invBody = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.64, 0.48), invMat);
    invBody.castShadow = true;
    invBody.receiveShadow = true;
    invGroup.add(invBody);

    const invBezel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.34), invDarkMat);
    invBezel.position.set(-0.102, 0.08, 0);
    invGroup.add(invBezel);

    this.pvWallLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.028, 0.14), this.pvWallLedMat);
    ledBar.position.set(-0.112, 0.08, 0);
    invGroup.add(ledBar);

    const invBack = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.68, 0.52), invDarkMat);
    invBack.position.set(0.09, 0, 0);
    invGroup.add(invBack);

    // Neat DC/AC disconnect isolator switch box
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

    // Organized Brushed Aluminum Cable Conduits + dark saddle clamps on the side wall
    for (const zOff of [-1.42, -1.24]) {
      const vertPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.04, 12), aluMat);
      vertPipe.position.set(3.08, 0.52, zOff);
      vertPipe.castShadow = true;
      this.pvGroup.add(vertPipe);

      for (const cy of [0.28, 0.72]) {
        const clampBar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.024, 0.052), invDarkMat);
        clampBar.position.set(3.1, cy, zOff);
        this.pvGroup.add(clampBar);
      }
    }

    const linkPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 10), aluMat);
    linkPipe.rotation.x = Math.PI / 2;
    linkPipe.position.set(3.08, 1.18, -1.06);
    this.pvGroup.add(linkPipe);

    // Soft clouds floating cleanly around the building below rooftop height
    this._buildSoftCloudLayer(this.pvGroup, 1.5);
    this.root.add(this.pvGroup);
  }

  // ---------- 2. PTC SYSTEM: Open Lightweight Seamless Sahara Desert Solar Field ----------
  _buildPtcDesert() {
    this.ptcGroup = new THREE.Group();
    this.ptcGroup.name = 'env_ptc_desert';

    const { colorTex, bumpTex } = createDesertSandGravelTextures();
    this._textures.push(colorTex);
    if (bumpTex) this._textures.push(bumpTex);

    const sandMatOpts = {
      map: colorTex,
      roughness: 0.95,
      metalness: 0.0
    };
    if (bumpTex) {
      sandMatOpts.bumpMap = bumpTex;
      sandMatOpts.bumpScale = 0.024;
    }
    const sandMat = new THREE.MeshStandardMaterial(sandMatOpts);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(72, 36), sandMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.002;
    ground.receiveShadow = true;
    this.ptcGroup.add(ground);

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9c968c, roughness: 0.9, metalness: 0.03 });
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
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, 0.26, 4), concreteMat);
      plinth.rotation.y = Math.PI / 4;
      plinth.scale.set(1.22, 1, 0.72);
      plinth.position.set(0, 0.13, z);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      this.ptcGroup.add(plinth);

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

    // Aluminum-Clad Thermal Oil Transfer Main Headers along West side (x = -1.78 & -1.98)
    const headerLength = 3.92;
    const pipeOffsets = [
      { x: -1.78, colorRing: 0xef4444 },
      { x: -1.98, colorRing: 0x38bdf8 }
    ];
    for (const p of pipeOffsets) {
      const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, headerLength, 18), aluCladMat);
      mainPipe.rotation.x = Math.PI / 2;
      mainPipe.position.set(p.x, 0.28, 0);
      mainPipe.castShadow = true;
      mainPipe.receiveShadow = true;
      this.ptcGroup.add(mainPipe);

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

    for (const sz of [-1.55, -0.5, 0.5, 1.55]) {
      const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.18), concreteMat);
      sleeper.position.set(-1.88, 0.11, sz);
      sleeper.castShadow = true;
      sleeper.receiveShadow = true;
      this.ptcGroup.add(sleeper);
    }

    const branches = [
      { sign: 1, headerX: -1.98 },
      { sign: -1, headerX: -1.78 }
    ];
    for (const br of branches) {
      const zBranch = br.sign * 1.88;
      const runLen = Math.abs(br.headerX);

      const elbow1 = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 14), flangeMat);
      elbow1.position.set(br.headerX, 0.28, zBranch);
      this.ptcGroup.add(elbow1);

      const horizPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, runLen, 16), aluCladMat);
      horizPipe.rotation.z = Math.PI / 2;
      horizPipe.position.set(br.headerX * 0.5, 0.28, zBranch);
      horizPipe.castShadow = true;
      this.ptcGroup.add(horizPipe);

      const midSupport = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), concreteMat);
      midSupport.position.set(br.headerX * 0.5, 0.11, zBranch);
      midSupport.castShadow = true;
      this.ptcGroup.add(midSupport);

      const elbow2 = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 14), flangeMat);
      elbow2.position.set(0, 0.28, zBranch);
      this.ptcGroup.add(elbow2);

      const riserH = 0.96;
      const riserPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, riserH, 16), aluCladMat);
      riserPipe.position.set(0, 0.28 + riserH * 0.5, zBranch);
      riserPipe.castShadow = true;
      this.ptcGroup.add(riserPipe);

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

  // ---------- 3. FPC SYSTEM: Elevated Mediterranean House/Villa Roof + Windows + Clouds ----------
  _buildFpcHouse() {
    this.fpcGroup = new THREE.Group();
    this.fpcGroup.name = 'env_fpc_terracotta';

    const { colorTex, bumpTex } = createHouseTerracottaTextures();
    const stuccoTex = createCreamStuccoTexture();
    const stainlessTex = createBrushedStainlessTexture();
    this._textures.push(colorTex, bumpTex, stuccoTex, stainlessTex);

    // 1) Distinct Terracotta Clay Tile House Roof Deck (7.6m x 7.6m, NOT infinite tiles!)
    const tileMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.032,
      roughness: 0.86,
      metalness: 0.02
    });
    const eaveClayMat = new THREE.MeshStandardMaterial({ color: 0x8d3b20, roughness: 0.84, metalness: 0.03 });
    const corniceMat = new THREE.MeshStandardMaterial({ color: 0xdfd5c2, roughness: 0.84, metalness: 0.02 });
    const stuccoMat = new THREE.MeshStandardMaterial({
      color: 0xd9cfb9,
      map: stuccoTex,
      roughness: 0.88,
      metalness: 0.02
    });

    const roofW = 7.6;
    const roofD = 7.6;
    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.18, roofD), tileMat);
    roofSlab.position.set(0, -0.092, -0.35);
    roofSlab.receiveShadow = true;
    this.fpcGroup.add(roofSlab);

    // Real 3D Sculpted Mediterranean Barrel-Tile Courses (1 lightweight InstancedMesh casting real sunlight micro-relief!)
    const barrelCols = 32;
    const barrelGeo = new THREE.CylinderGeometry(0.048, 0.048, roofD + 0.18, 7, 1, false, -Math.PI * 0.5, Math.PI);
    barrelGeo.rotateX(-Math.PI / 2); // Arch faces strictly +Y (upward into sunlight!)
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.02
    });
    const barrelInst = new THREE.InstancedMesh(barrelGeo, barrelMat, barrelCols);
    barrelInst.receiveShadow = true;
    const bDummy = new THREE.Object3D();
    const bColor = new THREE.Color();
    const clayPalette = [0xa6482a, 0xb55333, 0x983f24, 0xbe5a38, 0x9f4528];
    for (let i = 0; i < barrelCols; i++) {
      const x = -roofW * 0.485 + (i / (barrelCols - 1)) * (roofW * 0.97);
      bDummy.position.set(x, -0.008, -0.35);
      bDummy.scale.set(1, 0.82, 1);
      bDummy.updateMatrix();
      barrelInst.setMatrixAt(i, bDummy.matrix);
      bColor.setHex(clayPalette[(i * 3 + (i % 2)) % clayPalette.length]);
      barrelInst.setColorAt(i, bColor);
    }
    barrelInst.instanceMatrix.needsUpdate = true;
    if (barrelInst.instanceColor) barrelInst.instanceColor.needsUpdate = true;
    this.fpcGroup.add(barrelInst);

    // Molded terracotta overhanging roof eaves around all 4 edges + cream architectural soffit cornice
    const eaveThick = 0.22;
    const northEave = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.34, 0.16, eaveThick), eaveClayMat);
    northEave.position.set(0, -0.04, -0.35 - roofD * 0.5 - 0.06);
    const southEave = northEave.clone();
    southEave.position.z = -0.35 + roofD * 0.5 + 0.06;
    const eastEave = new THREE.Mesh(new THREE.BoxGeometry(eaveThick, 0.16, roofD + 0.34), eaveClayMat);
    eastEave.position.set(roofW * 0.5 + 0.06, -0.04, -0.35);
    const westEave = eastEave.clone();
    westEave.position.x = -roofW * 0.5 - 0.06;
    this.fpcGroup.add(northEave, southEave, eastEave, westEave);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.12, 0.2, roofD + 0.12), corniceMat);
    cornice.position.set(0, -0.26, -0.35);
    cornice.receiveShadow = true;
    this.fpcGroup.add(cornice);

    // 2) Mediterranean House Upper-Story Cream Stucco Walls descending below the roof (y ∈ [-8.2, -0.36])
    const houseW = 7.0;
    const houseD = 7.0;
    const houseBody = new THREE.Mesh(new THREE.BoxGeometry(houseW, 7.8, houseD), stuccoMat);
    houseBody.position.set(0, -4.26, -0.35);
    houseBody.receiveShadow = true;
    this.fpcGroup.add(houseBody);

    // 3) Real Recessed Architectural Windows with Stone Frames & Sills on all 4 house facades!
    const houseWinGroup = new THREE.Group();
    houseWinGroup.position.set(0, 0, -0.35);
    const winFrameMat = new THREE.MeshStandardMaterial({ color: 0xbcae96, roughness: 0.78 });
    const winSillMat = new THREE.MeshStandardMaterial({ color: 0xcbc0aa, roughness: 0.74 });
    const winGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.75 });
    this._addBuildingWindows(houseWinGroup, {
      width: houseW,
      depth: houseD,
      yLevels: [-1.72, -4.35],
      wallMat: stuccoMat,
      frameMat: winFrameMat,
      glassMat: winGlassMat,
      sillMat: winSillMat
    });
    this.fpcGroup.add(houseWinGroup);

    // 4) Brushed Stainless-Steel Cylindrical Hot-Water Storage Tank + Copper Pipes & Brass Valves (z = -2.54m)
    const tankGroup = new THREE.Group();
    tankGroup.position.set(0.09, 0, -2.54);

    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf4,
      map: stainlessTex,
      metalness: 0.9,
      roughness: 0.16,
      envMapIntensity: 1.18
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

    const drum = new THREE.Mesh(new THREE.CylinderGeometry(tankRadius, tankRadius, tankBodyLen, 28), stainlessMat);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, tankCenterY, 0);
    drum.castShadow = true;
    drum.receiveShadow = true;
    tankGroup.add(drum);

    for (const sign of [-1, 1]) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(tankRadius, 24, 16), stainlessMat);
      dome.scale.set(0.58, 1, 1);
      dome.position.set(sign * (tankBodyLen * 0.5), tankCenterY, 0);
      dome.castShadow = true;
      tankGroup.add(dome);

      const seam = new THREE.Mesh(new THREE.TorusGeometry(tankRadius + 0.004, 0.008, 8, 28), stainlessMat);
      seam.rotation.y = Math.PI / 2;
      seam.position.set(sign * (tankBodyLen * 0.5), tankCenterY, 0);
      tankGroup.add(seam);
    }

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

    const ventStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 10), brassMat);
    ventStem.position.set(0, tankCenterY + tankRadius + 0.05, 0);
    tankGroup.add(ventStem);
    const ventCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.06, 12), brassMat);
    ventCap.position.set(0, tankCenterY + tankRadius + 0.12, 0);
    tankGroup.add(ventCap);

    const valveWheelColdMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 });
    const valveWheelHotMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.3 });

    const pipeSides = [
      { sign: -1, wheelMat: valveWheelColdMat, pipeY: 0.72 },
      { sign: 1, wheelMat: valveWheelHotMat, pipeY: 1.08 }
    ];
    for (const ps of pipeSides) {
      const px = ps.sign * (tankBodyLen * 0.5 + 0.26);

      const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 14), copperMat);
      stub.rotation.z = Math.PI / 2;
      stub.position.set(ps.sign * (tankBodyLen * 0.5 + 0.13), ps.pipeY, 0.08);
      stub.castShadow = true;
      tankGroup.add(stub);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), brassMat);
      elbow.position.set(px, ps.pipeY, 0.08);
      tankGroup.add(elbow);

      const downPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, ps.pipeY, 14), copperMat);
      downPipe.position.set(px, ps.pipeY * 0.5, 0.08);
      downPipe.castShadow = true;
      tankGroup.add(downPipe);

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

      const roofFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.03, 14), steelCradleMat);
      roofFlange.position.set(px, 0.015, 0.08);
      tankGroup.add(roofFlange);
    }

    this.fpcGroup.add(tankGroup);

    // 5) Soft atmospheric cloud sea surrounding the Mediterranean house below roof level
    this._buildSoftCloudLayer(this.fpcGroup, 4.2);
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

    const cloudHex = pal.mode === 'night' ? 0x1e2c44 : pal.mode === 'sunset' ? 0xffd2b0 : 0xffffff;
    const cloudOpacityScale = pal.mode === 'night' ? 0.22 : pal.mode === 'sunset' ? 0.88 : 1.0;
    for (const mat of this._cloudMats) {
      mat.color.setHex(cloudHex);
      mat.opacity = (mat.userData.baseOpacity || 0.8) * cloudOpacityScale;
    }
    for (const mMat of this._mistMats) {
      mMat.color.setHex(pal.horizonHex);
      mMat.opacity = pal.mode === 'night' ? 0.35 : 0.56;
    }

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
