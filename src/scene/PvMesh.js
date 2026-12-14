import * as THREE from 'three';
import { clamp, degToRad } from '../physics/solar.js';
import { PV_COLS, PV_ROWS } from '../physics/pv.js';
import { PV_GRID_NX, PV_GRID_NY } from '../physics/pvThermal.js';

export const PV_W = 1.44;
export const PV_L = 2.24;
export const PV_PIVOT_Y = 1.32;

/**
 * Generates high-resolution 60-cell (6x10) monocrystalline silicon wafer texture
 * with chamfered corners, horizontal silver fingers, 3 vertical busbars per cell, and substring gaps.
 */
function createSolarCellMatrixTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const ctx = c.getContext('2d');

  // White/light-gray Tedlar backsheet visible in narrow inter-cell gaps
  ctx.fillStyle = '#dce4ee';
  ctx.fillRect(0, 0, c.width, c.height);

  const pad = 8;
  const cellW = (c.width - pad * 2) / PV_COLS;
  const cellH = (c.height - pad * 2) / PV_ROWS;

  for (let r = 0; r < PV_ROWS; r++) {
    for (let col = 0; col < PV_COLS; col++) {
      const x = pad + col * cellW + 2.2;
      const y = pad + r * cellH + 2.2;
      const w = cellW - 4.4;
      const h = cellH - 4.4;
      const ch = 6; // Monocrystalline octagonal corner chamfer

      // Rich deep sapphire monocrystalline silicon gradient
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#0a1f44');
      g.addColorStop(0.5, '#0f2d5e');
      g.addColorStop(1, '#081a3a');
      ctx.fillStyle = g;

      ctx.beginPath();
      ctx.moveTo(x + ch, y);
      ctx.lineTo(x + w - ch, y);
      ctx.lineTo(x + w, y + ch);
      ctx.lineTo(x + w, y + h - ch);
      ctx.lineTo(x + w - ch, y + h);
      ctx.lineTo(x + ch, y + h);
      ctx.lineTo(x, y + h - ch);
      ctx.lineTo(x, y + ch);
      ctx.closePath();
      ctx.fill();

      // Fine horizontal silver collector fingers
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.22)';
      ctx.lineWidth = 0.7;
      for (let fy = y + 6; fy < y + h - 4; fy += 6) {
        ctx.beginPath();
        ctx.moveTo(x + 2, fy);
        ctx.lineTo(x + w - 2, fy);
        ctx.stroke();
      }

      // 3 crisp vertical silver busbars per cell
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = 1.6;
      for (const bxFrac of [0.22, 0.5, 0.78]) {
        const bx = x + w * bxFrac;
        ctx.beginPath();
        ctx.moveTo(bx, y);
        ctx.lineTo(bx, y + h);
        ctx.stroke();
      }
    }
  }

  // Subtle vertical markers separating the 3 electrical substrings (cols 0-1 | 2-3 | 4-5)
  ctx.strokeStyle = 'rgba(217, 130, 69, 0.55)';
  ctx.lineWidth = 2.2;
  for (const sc of [2, 4]) {
    const sx = pad + sc * cellW;
    ctx.beginPath();
    ctx.moveTo(sx, pad);
    ctx.lineTo(sx, c.height - pad);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPvDustTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = (i * 97 + (i % 13) * 19) % 256;
    const y = (i * 53 + (i % 17) * 23) % 256;
    const r = 0.7 + (i % 5) * 0.5;
    const a = 0.16 + (i % 6) * 0.05;
    ctx.fillStyle = `rgba(214, 192, 150, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function injectPvFlirShader(material, sharedUniforms, isGlass = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThermalTex = sharedUniforms.uThermalTex;
    shader.uniforms.uFlirEnabled = sharedUniforms.uFlirEnabled;
    shader.uniforms.uFlirSplit = sharedUniforms.uFlirSplit;
    shader.uniforms.uResolution = sharedUniforms.uResolution;

    if (isGlass) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uFlirEnabled;
           uniform float uFlirSplit;
           uniform vec2 uResolution;`
        )
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
           float fx = gl_FragCoord.x / max(uResolution.x, 1.0);
           if (uFlirEnabled > 0.5 && fx >= uFlirSplit) {
             discard;
           }`
        );
      return;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPvUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
         vPvUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPvUv;
         uniform sampler2D uThermalTex;
         uniform float uFlirEnabled;
         uniform float uFlirSplit;
         uniform vec2 uResolution;`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
         // Flip v so row 0 is at top (-Z) matching PlaneGeometry rotated -PI/2 around X
         vec4 flirS = texture2D(uThermalTex, vec2(clamp(vPvUv.x, 0.01, 0.99), clamp(1.0 - vPvUv.y, 0.01, 0.99)));
         float fx = gl_FragCoord.x / max(uResolution.x, 1.0);
         if (uFlirEnabled > 0.5 && fx >= uFlirSplit) {
           float iso = abs(fract(flirS.a * 9.0) - 0.5);
           float isoLine = smoothstep(0.06, 0.015, iso) * 0.14;
           gl_FragColor.rgb = flirS.rgb + vec3(isoLine);
         } else {
           float hotSpot = smoothstep(0.68, 1.0, flirS.a);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.98, 0.26, 0.06), hotSpot * 0.45);
         }`
      );
  };
}

/**
 * Museum-Grade 3D 60-Cell Monocrystalline PV System Rig
 * Features:
 * - Anodized aluminum frame, anti-reflective tempered glass, EVA encapsulant, 60 silicon cells with silver busbars
 * - Dynamic per-cell 3D shadow overlay (interactive cell tapping + shading presets)
 * - Rear Tedlar backsheet + Junction Box with 3 visible Bypass Diodes (D1, D2, D3) with live status LEDs
 * - Side MPPT Inverter unit with heatsink fins, DC conduit, and live power flow pulses
 * - Real-time FLIR Ironbow split-curtain shader showing gradual Hot-Spot ignition + Exploded View
 */
export class PvMesh {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'pv_root';

    this.thermalTex = new THREE.DataTexture(
      new Uint8Array(PV_GRID_NX * PV_GRID_NY * 4),
      PV_GRID_NX,
      PV_GRID_NY,
      THREE.RGBAFormat
    );
    this.thermalTex.magFilter = THREE.LinearFilter;
    this.thermalTex.minFilter = THREE.LinearFilter;
    this.thermalTex.needsUpdate = true;

    this.flirUniforms = {
      uThermalTex: { value: this.thermalTex },
      uFlirEnabled: { value: 0 },
      uFlirSplit: { value: 0.52 },
      uResolution: { value: new THREE.Vector2(800, 600) }
    };

    // Match CollectorMesh ENU yaw/tilt convention identically
    this.yawPivot = new THREE.Group();
    this.yawPivot.position.set(0, PV_PIVOT_Y, 0);
    this.root.add(this.yawPivot);

    this.tiltPivot = new THREE.Group();
    this.yawPivot.add(this.tiltPivot);

    this.backLayer = new THREE.Group();
    this.tedlarLayer = new THREE.Group();
    this.cellLayer = new THREE.Group();
    this.evaLayer = new THREE.Group();
    this.glassLayer = new THREE.Group();
    this.tiltPivot.add(this.backLayer, this.tedlarLayer, this.cellLayer, this.evaLayer, this.glassLayer);

    this._buildStandAndInverter();
    this._buildModuleLayers();
    this._buildShadeOverlay();
    this._buildPowerPulses();

    this.explodeAmount = 0;
  }

  _buildStandAndInverter() {
    const aluMat = new THREE.MeshStandardMaterial({
      color: 0xd4dce6,
      metalness: 0.88,
      roughness: 0.22
    });
    const clampMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.86,
      roughness: 0.26
    });
    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.94,
      roughness: 0.16
    });

    // Polished aluminum base mounting rails (rotates freely with yawPivot inside R=1.39m safe zone)
    for (const sx of [-0.48, 0.48]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.045, 1.18), aluMat);
      rail.position.set(sx, -PV_PIVOT_Y + 0.024, 0);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.yawPivot.add(rail);

      // Anchor flange plates + stainless hex bolts at rail ends
      for (const fz of [-0.52, 0.52]) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.016, 0.13), clampMat);
        pad.position.set(sx, -PV_PIVOT_Y + 0.008, fz);
        pad.receiveShadow = true;
        this.yawPivot.add(pad);

        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.026, 6), boltMat);
        bolt.position.set(sx, -PV_PIVOT_Y + 0.022, fz);
        this.yawPivot.add(bolt);
      }

      // Elevated polished aluminum upright mast keeping bottom edge > 0.12m above terrace even at 90 deg tilt
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.056, PV_PIVOT_Y - 0.03, 0.062), aluMat);
      post.position.set(sx, -PV_PIVOT_Y * 0.5 - 0.015, 0);
      post.castShadow = true;
      this.yawPivot.add(post);

      // Diagonal gusset brace on each mast for realistic structural stiffness
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.56, 0.034), clampMat);
      brace.position.set(sx, -PV_PIVOT_Y + 0.24, -0.22);
      brace.rotation.x = 0.62;
      brace.castShadow = true;
      this.yawPivot.add(brace);

      // Pivot saddle bearing + stainless hex axle bolt
      const pivotCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.075, 16), clampMat);
      pivotCap.rotation.z = Math.PI / 2;
      pivotCap.position.set(sx, -0.05, 0);
      this.yawPivot.add(pivotCap);

      const axleBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.095, 6), boltMat);
      axleBolt.rotation.z = Math.PI / 2;
      axleBolt.position.set(sx, -0.05, 0);
      this.yawPivot.add(axleBolt);
    }

    // Polished cross-torque beam linking both masts
    const crossBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.06, 16), aluMat);
    crossBeam.rotation.z = Math.PI / 2;
    crossBeam.position.set(0, -0.05, 0);
    crossBeam.castShadow = true;
    this.yawPivot.add(crossBeam);

    // Base cross-tie spreader bar
    const baseTie = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.034, 0.055), clampMat);
    baseTie.position.set(0, -PV_PIVOT_Y + 0.024, 0);
    baseTie.receiveShadow = true;
    this.yawPivot.add(baseTie);

    // Keep material handle for status synchronization (physical inverter now cleanly wall-mounted in EnvironmentStage)
    this.invLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  }

  _buildModuleLayers() {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.88,
      roughness: 0.20,
      envMapIntensity: 1.2
    });
    const bevelMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.16
    });
    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      metalness: 0.95,
      roughness: 0.15
    });
    const t = 0.038;
    const h = 0.058;

    // 4 Beveled Anodized Aluminum Frame Rails
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(PV_W + t * 2, h, t), frameMat);
    railTop.position.set(0, 0, -PV_L * 0.5 - t * 0.5);
    const railBot = railTop.clone();
    railBot.position.set(0, 0, PV_L * 0.5 + t * 0.5);
    const railLeft = new THREE.Mesh(new THREE.BoxGeometry(t, h, PV_L), frameMat);
    railLeft.position.set(-PV_W * 0.5 - t * 0.5, 0, 0);
    const railRight = railLeft.clone();
    railRight.position.set(PV_W * 0.5 + t * 0.5, 0, 0);
    for (const r of [railTop, railBot, railLeft, railRight]) {
      r.castShadow = true;
      r.receiveShadow = true;
      this.cellLayer.add(r);
    }

    // Chamfered upper aluminum lip + 4 mitered corner brackets with stainless hex clamping bolts
    const capGeo = new THREE.BoxGeometry(0.068, 0.014, 0.068);
    const boltGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 6);
    for (const [cx, cz] of [
      [-PV_W * 0.5 - t * 0.45, -PV_L * 0.5 - t * 0.45],
      [PV_W * 0.5 + t * 0.45, -PV_L * 0.5 - t * 0.45],
      [-PV_W * 0.5 - t * 0.45, PV_L * 0.5 + t * 0.45],
      [PV_W * 0.5 + t * 0.45, PV_L * 0.5 + t * 0.45]
    ]) {
      const cap = new THREE.Mesh(capGeo, bevelMat);
      cap.position.set(cx, h * 0.5 + 0.002, cz);
      this.cellLayer.add(cap);

      const bolt = new THREE.Mesh(boltGeo, boltMat);
      bolt.position.set(cx, h * 0.5 + 0.012, cz);
      this.cellLayer.add(bolt);
    }

    // 4 Side Mid-Clamps gripping module frame edges
    for (const sx of [-PV_W * 0.5 - t * 0.6, PV_W * 0.5 + t * 0.6]) {
      for (const sz of [-0.54, 0.54]) {
        const clampPiece = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.022, 0.056), bevelMat);
        clampPiece.position.set(sx, h * 0.45, sz);
        this.cellLayer.add(clampPiece);

        const clampBolt = new THREE.Mesh(boltGeo, boltMat);
        clampBolt.position.set(sx, h * 0.62, sz);
        this.cellLayer.add(clampBolt);
      }
    }

    // Layer 1 (Bottom): Rear Junction Box + 3 Bypass Diodes (D1, D2, D3)
    const jbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.045, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.3, roughness: 0.6 })
    );
    jbox.position.set(0, -0.042, -0.58);
    this.backLayer.add(jbox);

    this.diodeLedMats = [];
    for (let d = 0; d < 3; d++) {
      const dx = (d - 1) * 0.095;
      const diodeCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.065, 10),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })
      );
      diodeCyl.rotation.x = Math.PI / 2;
      diodeCyl.position.set(dx, -0.068, -0.58);
      this.backLayer.add(diodeCyl);

      const ledMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), ledMat);
      led.position.set(dx, -0.072, -0.52);
      this.backLayer.add(led);
      this.diodeLedMats.push(ledMat);
    }

    // Layer 2: White Tedlar Backsheet
    const tedlarGeo = new THREE.PlaneGeometry(PV_W, PV_L);
    tedlarGeo.rotateX(Math.PI / 2); // Faces down (-Y)
    const tedlar = new THREE.Mesh(
      tedlarGeo,
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide })
    );
    tedlar.position.y = -0.018;
    this.tedlarLayer.add(tedlar);

    // Layer 3: 60-Cell Monocrystalline Silicon Matrix (Plane facing +Y)
    const cellGeo = new THREE.PlaneGeometry(PV_W, PV_L, 1, 1);
    cellGeo.rotateX(-Math.PI / 2);
    this.cellMat = new THREE.MeshStandardMaterial({
      map: createSolarCellMatrixTexture(),
      metalness: 0.42,
      roughness: 0.14,
      envMapIntensity: 1.18
    });
    injectPvFlirShader(this.cellMat, this.flirUniforms, false);
    this.cellMesh = new THREE.Mesh(cellGeo, this.cellMat);
    this.cellMesh.name = 'pv_cells';
    this.cellMesh.position.y = 0.002;
    this.cellMesh.receiveShadow = true;
    this.cellLayer.add(this.cellMesh);

    // Layer 4: EVA Clear Encapsulant Sheet (visible during Exploded View)
    const evaGeo = new THREE.PlaneGeometry(PV_W * 0.99, PV_L * 0.99);
    evaGeo.rotateX(-Math.PI / 2);
    this.evaMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.0,
      roughness: 0.25,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const evaMesh = new THREE.Mesh(evaGeo, this.evaMat);
    evaMesh.position.y = 0.012;
    this.evaLayer.add(evaMesh);

    // Layer 5: Anti-Reflective Tempered Glass with Crisp Physical Clearcoat Specular + Dust Soiling Layer
    const glassGeo = new THREE.PlaneGeometry(PV_W, PV_L);
    glassGeo.rotateX(-Math.PI / 2);
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbe8ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.04,
      metalness: 0.08,
      ior: 1.52,
      reflectivity: 0.96,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      depthWrite: false
    });
    injectPvFlirShader(this.glassMat, this.flirUniforms, true);
    this.glassMesh = new THREE.Mesh(glassGeo, this.glassMat);
    this.glassMesh.position.y = 0.028;
    this.glassLayer.add(this.glassMesh);

    // Soiling Dust Layer on Glass
    const dustGeo = new THREE.PlaneGeometry(PV_W * 0.98, PV_L * 0.98);
    dustGeo.rotateX(-Math.PI / 2);
    this.dustMat = new THREE.MeshStandardMaterial({
      map: createPvDustTexture(),
      transparent: true,
      opacity: 0,
      roughness: 0.94,
      depthWrite: false
    });
    const dustMesh = new THREE.Mesh(dustGeo, this.dustMat);
    dustMesh.position.y = 0.031;
    this.glassLayer.add(dustMesh);
  }

  _buildShadeOverlay() {
    // Dynamic 6x10 canvas texture darkened sharply over shaded cells (hidden on FLIR side so thermal hot-spots shine!)
    this.shadeCanvas = document.createElement('canvas');
    this.shadeCanvas.width = PV_COLS * 32;
    this.shadeCanvas.height = PV_ROWS * 32;
    this.shadeCtx = this.shadeCanvas.getContext('2d');
    this.shadeTex = new THREE.CanvasTexture(this.shadeCanvas);
    this.shadeTex.magFilter = THREE.LinearFilter;

    const shadeGeo = new THREE.PlaneGeometry(PV_W * 0.99, PV_L * 0.99);
    shadeGeo.rotateX(-Math.PI / 2);
    this.shadeMat = new THREE.MeshBasicMaterial({
      map: this.shadeTex,
      transparent: true,
      opacity: 1.0,
      depthWrite: false
    });
    injectPvFlirShader(this.shadeMat, this.flirUniforms, true);
    this.shadeMesh = new THREE.Mesh(shadeGeo, this.shadeMat);
    this.shadeMesh.position.y = 0.015;
    this.cellLayer.add(this.shadeMesh);
  }

  _buildPowerPulses() {
    // Subtle golden DC electron flow pulses traveling along busbars toward MPPT inverter proportional to I_mp
    this.pulseCount = 18;
    const pGeo = new THREE.SphereGeometry(0.013, 6, 6);
    this.pulseMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.pulseMesh = new THREE.InstancedMesh(pGeo, this.pulseMat, this.pulseCount);
    this.cellLayer.add(this.pulseMesh);
    this._pulseT = new Float32Array(this.pulseCount);
    for (let i = 0; i < this.pulseCount; i++) this._pulseT[i] = i / this.pulseCount;
    this._dummy = new THREE.Object3D();
  }

  setOrientation(tiltDeg, azDeg) {
    this.yawPivot.rotation.y = Math.PI - degToRad(azDeg);
    this.tiltPivot.rotation.x = degToRad(tiltDeg);
  }

  setExplode(amount) {
    this.explodeAmount = clamp(amount, 0, 1);
    const e = this.explodeAmount;
    this.backLayer.position.y = -e * 0.42;
    this.tedlarLayer.position.y = -e * 0.20;
    this.cellLayer.position.y = 0;
    this.evaLayer.position.y = e * 0.26;
    this.evaMat.opacity = e * 0.34;
    this.glassLayer.position.y = e * 0.56;
  }

  setGlassOpacity(val) {
    this.glassMat.opacity = clamp(0.08 + val * 0.52, 0.08, 0.58);
  }

  setFlir(enabled, splitX, canvasW, canvasH) {
    this.flirUniforms.uFlirEnabled.value = enabled ? 1.0 : 0.0;
    this.flirUniforms.uFlirSplit.value = splitX;
    this.flirUniforms.uResolution.value.set(Math.max(1, canvasW), Math.max(1, canvasH));
  }

  updateThermalTexture(rgbaData) {
    this.thermalTex.image.data.set(rgbaData);
    this.thermalTex.needsUpdate = true;
  }

  updateStateVisuals(dt, pvState, faults) {
    this.dustMat.opacity = faults?.soiling ? 0.72 : 0.0;

    // Redraw per-cell physical shadow mask
    const ctx = this.shadeCtx;
    const cw = this.shadeCanvas.width / PV_COLS;
    const ch = this.shadeCanvas.height / PV_ROWS;
    ctx.clearRect(0, 0, this.shadeCanvas.width, this.shadeCanvas.height);

    const mask = pvState?.shadeMask;
    if (mask) {
      for (let r = 0; r < PV_ROWS; r++) {
        for (let c = 0; c < PV_COLS; c++) {
          if (mask[r * PV_COLS + c]) {
            ctx.fillStyle = 'rgba(4, 8, 16, 0.74)';
            ctx.fillRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
            // Diagonal shadow hatch accent
            ctx.strokeStyle = pvState.hasBypassFailHotspot
              ? 'rgba(239, 68, 68, 0.85)'
              : 'rgba(245, 158, 11, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
          }
        }
      }
    }
    this.shadeTex.needsUpdate = true;

    // Update rear Junction Box bypass diode LEDs (D1, D2, D3)
    const subShaded = pvState?.subShadedCells || [0, 0, 0];
    for (let s = 0; s < 3; s++) {
      if (subShaded[s] > 0) {
        this.diodeLedMats[s].color.setHex(faults?.bypassDiodeFail ? 0xef4444 : 0xf59e0b);
      } else {
        this.diodeLedMats[s].color.setHex(0x22c55e);
      }
    }

    // Update side MPPT inverter status LED
    if (pvState?.hasBypassFailHotspot) {
      this.invLedMat.color.setHex(0xef4444);
    } else if (pvState?.pAc > 15) {
      this.invLedMat.color.setHex(0x22c55e);
    } else {
      this.invLedMat.color.setHex(0x64748b);
    }

    // Animate DC current flow pulses across the 3 substring columns
    const flowSpeed = clamp((pvState?.iMp || 0) / 12.0, 0, 1.5) * 0.55;
    const showPulses = (pvState?.pAc || 0) > 8 && this.flirUniforms.uFlirEnabled.value < 0.5;
    this.pulseMesh.visible = showPulses;
    if (showPulses) {
      for (let i = 0; i < this.pulseCount; i++) {
        const sub = i % 3;
        const xPos = (sub - 1) * (PV_W / 3);
        const subSpeed = subShaded[sub] > 0 ? flowSpeed * 0.25 : flowSpeed;
        this._pulseT[i] = (this._pulseT[i] + dt * subSpeed) % 1;
        const zPos = PV_L * 0.45 - this._pulseT[i] * (PV_L * 0.9);
        this._dummy.position.set(xPos, 0.016, zPos);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.pulseMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this.pulseMesh.instanceMatrix.needsUpdate = true;
    }
  }

  getPickTargets() {
    return [this.cellMesh];
  }

  mapHitToProbe(hit) {
    const local = this.tiltPivot.worldToLocal(hit.point.clone());
    const u = clamp(local.x / PV_W + 0.5, 0, 1);
    // local.z = -PV_L/2 at top row (v=0), +PV_L/2 at bottom row (v=1)
    const v = clamp(local.z / PV_L + 0.5, 0, 1);
    return {
      u,
      v,
      localPoint: local,
      hitObjectName: hit.object?.name || 'pv_cells'
    };
  }
}
