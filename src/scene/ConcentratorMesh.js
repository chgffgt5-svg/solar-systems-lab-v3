import * as THREE from 'three';
import { clamp, degToRad } from '../physics/solar.js';
import { PTC_NX, PTC_NY } from '../physics/concentratorThermal.js';

export const PTC_W = 1.96;      // Aperture width in 3D scene units
export const PTC_L = 2.68;      // Trough length along Z
export const PTC_F = 0.56;      // Focal length f (y = x^2 / (4*f))
export const PTC_PIVOT_Y = 0.92;

function createMirrorFacetTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#c8d4e3');
  grad.addColorStop(0.5, '#f1f5f9');
  grad.addColorStop(1, '#c8d4e3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  // Subtle mirror panel seams
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.28)';
  ctx.lineWidth = 2;
  for (let x = 64; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 64; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDustOverlayTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = (i * 89 + (i % 11) * 23) % 256;
    const y = (i * 59 + (i % 17) * 19) % 256;
    const r = 0.8 + (i % 5) * 0.52;
    const a = 0.16 + (i % 5) * 0.05;
    ctx.fillStyle = `rgba(206, 182, 138, ${a.toFixed(2)})`;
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

/**
 * Builds an exact parabolic trough surface BufferGeometry: y = x^2 / (4 * f)
 * UV: u = axial position along length Z (0 = inlet +Z, 1 = outlet -Z), v = cross-section across width X.
 */
function buildParabolicSurfaceGeo(width, length, focalLen, segX = 32, segZ = 20, yOffset = 0) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfW = width * 0.5;
  const halfL = length * 0.5;

  for (let iz = 0; iz <= segZ; iz++) {
    const u = iz / segZ; // 0 = inlet (+halfL), 1 = outlet (-halfL)
    const z = halfL - u * length;
    for (let ix = 0; ix <= segX; ix++) {
      const v = ix / segX;
      const x = -halfW + v * width;
      const y = (x * x) / (4 * focalLen) + yOffset;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const rowStride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function injectPtcFlirShader(material, sharedUniforms, zoneMode) {
  // zoneMode: 'absorber' (rows 0..9), 'glass' (rows 10..15), 'mirror' (rows 16..19)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThermalTex = sharedUniforms.uThermalTex;
    shader.uniforms.uFlirEnabled = sharedUniforms.uFlirEnabled;
    shader.uniforms.uFlirSplit = sharedUniforms.uFlirSplit;
    shader.uniforms.uResolution = sharedUniforms.uResolution;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPtcUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
         vPtcUv = uv;`
      );

    let sampleExpr;
    if (zoneMode === 'absorber') {
      // Cylinder rotated +90 deg around X -> uv.y goes 1 at +Z (inlet) to 0 at -Z (outlet), uv.x around circumference
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(1.0 - vPtcUv.y, 0.02, 0.98), clamp(vPtcUv.x * 0.44 + 0.03, 0.02, 0.48)))`;
    } else if (zoneMode === 'glass') {
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(1.0 - vPtcUv.y, 0.02, 0.98), 0.65))`;
    } else {
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(vPtcUv.x, 0.02, 0.98), 0.90))`;
    }

    const pbrGlow =
      zoneMode === 'absorber'
        ? `float hotA = smoothstep(0.35, 1.0, flirS.a);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.98, 0.28, 0.06), hotA * 0.55);`
        : zoneMode === 'glass'
        ? `float hotG = smoothstep(0.42, 1.0, flirS.a);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.95, 0.38, 0.08), hotG * 0.42);`
        : ``;

    const flirBlend =
      zoneMode === 'glass'
        ? `gl_FragColor.rgb = flirS.rgb + vec3(isoLine);
           gl_FragColor.a = clamp(0.28 + flirS.a * 0.58, 0.26, 0.86);`
        : `gl_FragColor.rgb = flirS.rgb + vec3(isoLine);`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vPtcUv;
         uniform sampler2D uThermalTex;
         uniform float uFlirEnabled;
         uniform float uFlirSplit;
         uniform vec2 uResolution;`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
         vec4 flirS = ${sampleExpr};
         float fx = gl_FragCoord.x / max(uResolution.x, 1.0);
         if (uFlirEnabled > 0.5 && fx >= uFlirSplit) {
           float iso = abs(fract(flirS.a * 8.0) - 0.5);
           float isoLine = smoothstep(0.06, 0.015, iso) * 0.14;
           ${flirBlend}
         } else {
           ${pbrGlow}
         }`
      );
  };
}

/**
 * Museum-Grade 3D Parabolic Trough Concentrator (PTC) Rig
 * Features:
 * - True parabolic mirror y = x^2/(4f) with metallic reflection + back steel ribs + hydraulic actuator
 * - Evacuated glass envelope (HCE) + selective focal receiver tube + rotary couplings
 * - Live 3D incident & reflected ray-tracing beams obeying the exact Law of Reflection
 * - Animated internal HTF thermal oil particles & high-temp stagnation vapor plumes
 * - Real-time FLIR Ironbow split-curtain shader + Exploded View + Touch Thermal Probe
 */
export class ConcentratorMesh {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'ptc_root';

    this.thermalTex = new THREE.DataTexture(
      new Uint8Array(PTC_NX * PTC_NY * 4),
      PTC_NX,
      PTC_NY,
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

    this.trackPivot = new THREE.Group();
    this.trackPivot.position.set(0, PTC_PIVOT_Y, 0);
    this.root.add(this.trackPivot);

    this.mirrorGroup = new THREE.Group();
    this.ribsGroup = new THREE.Group();
    this.glassGroup = new THREE.Group();
    this.absorberGroup = new THREE.Group();
    this.rayGroup = new THREE.Group();
    this.trackPivot.add(this.ribsGroup, this.mirrorGroup, this.absorberGroup, this.glassGroup, this.rayGroup);

    this._buildPylons();
    this._buildParabolicMirror();
    this._buildReceiverAssembly();
    this._buildRayBeams();
    this._buildFlowAndVapor();

    this.appliedTrackingDeg = 0;
    this.explodeAmount = 0;
  }

  _buildPylons() {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.72,
      roughness: 0.36
    });
    const darkBaseMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.55,
      roughness: 0.5
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd98245,
      metalness: 0.82,
      roughness: 0.25
    });

    for (const sign of [-1, 1]) {
      const z = sign * (PTC_L * 0.5 + 0.12);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.28), darkBaseMat);
      base.position.set(0, 0.025, z);
      base.receiveShadow = true;
      this.root.add(base);

      // A-frame legs
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, PTC_PIVOT_Y + 0.04, 12), steelMat);
        leg.position.set(sx * 0.14, PTC_PIVOT_Y * 0.5, z);
        leg.rotation.z = sx * 0.22;
        leg.castShadow = true;
        this.root.add(leg);
      }

      // Rotary bearing housing at pivot
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.14, 20), brassMat);
      bearing.rotation.x = Math.PI / 2;
      bearing.position.set(0, PTC_PIVOT_Y, z);
      this.root.add(bearing);
    }

    // Hydraulic tracking cylinder visual at south pylon
    const pistonOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.52, 12), darkBaseMat);
    pistonOuter.position.set(0.32, 0.42, PTC_L * 0.5 + 0.12);
    pistonOuter.rotation.z = 0.45;
    this.root.add(pistonOuter);
  }

  _buildParabolicMirror() {
    const mirrorTex = createMirrorFacetTexture();
    const mirrorGeo = buildParabolicSurfaceGeo(PTC_W, PTC_L, PTC_F, 34, 20, 0);
    this.mirrorMat = new THREE.MeshStandardMaterial({
      map: mirrorTex,
      color: 0xe2e8f0,
      metalness: 0.90,
      roughness: 0.10,
      envMapIntensity: 1.05,
      side: THREE.FrontSide
    });
    injectPtcFlirShader(this.mirrorMat, this.flirUniforms, 'mirror');

    this.mirrorMesh = new THREE.Mesh(mirrorGeo, this.mirrorMat);
    this.mirrorMesh.name = 'ptc_mirror';
    this.mirrorMesh.castShadow = true;
    this.mirrorMesh.receiveShadow = true;
    this.mirrorGroup.add(this.mirrorMesh);

    // Back aluminum backing shell (prevents seeing through back of mirror)
    const backGeo = buildParabolicSurfaceGeo(PTC_W, PTC_L, PTC_F, 24, 12, -0.018);
    const backMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.65,
      roughness: 0.42,
      side: THREE.BackSide
    });
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.castShadow = true;
    this.mirrorGroup.add(backMesh);

    // Mirror Dust Soiling Overlay
    const dustGeo = buildParabolicSurfaceGeo(PTC_W * 0.99, PTC_L * 0.99, PTC_F, 24, 14, 0.008);
    this.dustMat = new THREE.MeshStandardMaterial({
      map: createDustOverlayTexture(),
      transparent: true,
      opacity: 0,
      roughness: 0.92,
      metalness: 0.0,
      depthWrite: false
    });
    this.dustMesh = new THREE.Mesh(dustGeo, this.dustMat);
    this.mirrorGroup.add(this.dustMesh);

    // Structural Torque Tube + 5 Curved Support Ribs underneath mirror
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.72,
      roughness: 0.34
    });
    const torqueTube = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, PTC_L + 0.24, 16), ribMat);
    torqueTube.rotation.x = Math.PI / 2;
    torqueTube.position.set(0, -0.08, 0);
    this.ribsGroup.add(torqueTube);

    for (let k = -2; k <= 2; k++) {
      const z = (k / 2) * (PTC_L * 0.44);
      const pts = [];
      for (let i = 0; i <= 18; i++) {
        const x = -PTC_W * 0.5 + (i / 18) * PTC_W;
        const y = (x * x) / (4 * PTC_F) - 0.04;
        pts.push(new THREE.Vector3(x, y, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const ribGeo = new THREE.TubeGeometry(curve, 20, 0.02, 8, false);
      const rib = new THREE.Mesh(ribGeo, ribMat);
      this.ribsGroup.add(rib);
    }
  }

  _buildReceiverAssembly() {
    // Support brackets holding receiver tube at focal line (0, PTC_F, z)
    const bracketMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.78,
      roughness: 0.28
    });
    for (const z of [-PTC_L * 0.44, 0, PTC_L * 0.44]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, PTC_F, 10), bracketMat);
      arm.position.set(0, PTC_F * 0.5, z);
      this.ribsGroup.add(arm);

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.009, 8, 20), bracketMat);
      collar.position.set(0, PTC_F, z);
      this.ribsGroup.add(collar);
    }

    // Selective-Coated Absorber Receiver Tube (HCE inner steel/copper pipe at y = PTC_F)
    const absGeo = new THREE.CylinderGeometry(0.038, 0.038, PTC_L + 0.16, 24, 20);
    absGeo.rotateX(Math.PI / 2);
    this.absorberMat = new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      metalness: 0.62,
      roughness: 0.28
    });
    injectPtcFlirShader(this.absorberMat, this.flirUniforms, 'absorber');
    this.absorberMesh = new THREE.Mesh(absGeo, this.absorberMat);
    this.absorberMesh.name = 'ptc_absorber';
    this.absorberMesh.position.set(0, PTC_F, 0);
    this.absorberMesh.castShadow = true;
    this.absorberGroup.add(this.absorberMesh);

    // Brass inlet (cold blue ring) & outlet (hot copper ring) end couplings
    const coldCoupling = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.052, 0.08, 18),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.65, roughness: 0.3 })
    );
    coldCoupling.rotation.x = Math.PI / 2;
    coldCoupling.position.set(0, PTC_F, PTC_L * 0.5 + 0.08);
    this.absorberGroup.add(coldCoupling);

    const hotCoupling = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.052, 0.08, 18),
      new THREE.MeshStandardMaterial({ color: 0xd98245, metalness: 0.8, roughness: 0.24 })
    );
    hotCoupling.rotation.x = Math.PI / 2;
    hotCoupling.position.set(0, PTC_F, -PTC_L * 0.5 - 0.08);
    this.absorberGroup.add(hotCoupling);

    // Evacuated Borosilicate Glass Envelope surrounding the absorber tube
    const glassGeo = new THREE.CylinderGeometry(0.068, 0.068, PTC_L - 0.04, 24, 16, true);
    glassGeo.rotateX(Math.PI / 2);
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.34,
      roughness: 0.06,
      metalness: 0.05,
      transmission: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    injectPtcFlirShader(this.glassMat, this.flirUniforms, 'glass');
    this.glassMesh = new THREE.Mesh(glassGeo, this.glassMat);
    this.glassMesh.name = 'ptc_glass_envelope';
    this.glassMesh.position.set(0, PTC_F, 0);
    this.glassGroup.add(this.glassMesh);

    // Metallic bellows vacuum seals at both ends of glass envelope
    for (const sign of [-1, 1]) {
      const seal = new THREE.Mesh(
        new THREE.TorusGeometry(0.066, 0.011, 10, 22),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 })
      );
      seal.position.set(0, PTC_F, sign * (PTC_L * 0.5 - 0.03));
      this.glassGroup.add(seal);
    }

    // Subtle glowing focal line halo when beam hits absorber squarely
    this.focalGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const glowGeo = new THREE.CylinderGeometry(0.048, 0.048, PTC_L * 0.96, 16);
    glowGeo.rotateX(Math.PI / 2);
    this.focalGlow = new THREE.Mesh(glowGeo, this.focalGlowMat);
    this.focalGlow.position.set(0, PTC_F, 0);
    this.absorberGroup.add(this.focalGlow);
  }

  /**
   * Builds 7 live 3D ray-tracing incident + reflected solar beams across two axial planes.
   * Each ray hits the exact parabolic surface y = x^2/(4f) and reflects by true 3D law of reflection!
   */
  _buildRayBeams() {
    this.raySpecs = [];
    const xSamples = [-0.82, -0.54, -0.26, 0.26, 0.54, 0.82];
    const zPlanes = [-0.62, 0.62];

    this.incRayMat = new THREE.LineBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.45
    });
    this.refRayMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85
    });

    for (const z of zPlanes) {
      for (const x of xSamples) {
        const incGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
        const refGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
        const incLine = new THREE.Line(incGeo, this.incRayMat);
        const refLine = new THREE.Line(refGeo, this.refRayMat);
        this.rayGroup.add(incLine, refLine);
        this.raySpecs.push({ x, z, incGeo, refGeo });
      }
    }
  }

  _buildFlowAndVapor() {
    // Internal HTF fluid flow particles along the receiver tube
    this.flowCount = 26;
    const sphereGeo = new THREE.SphereGeometry(0.017, 8, 8);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.flowMesh = new THREE.InstancedMesh(sphereGeo, sphereMat, this.flowCount);
    this.flowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.absorberGroup.add(this.flowMesh);

    this._flowT = new Float32Array(this.flowCount);
    for (let i = 0; i < this.flowCount; i++) {
      this._flowT[i] = i / this.flowCount;
    }

    // Stagnation high-temp vapor plumes rising above receiver tube when pump fails
    this.vaporCount = 22;
    const vapGeo = new THREE.SphereGeometry(0.036, 8, 8);
    this.vaporMat = new THREE.MeshBasicMaterial({
      color: 0xfca5a5,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    this.vaporMesh = new THREE.InstancedMesh(vapGeo, this.vaporMat, this.vaporCount);
    this.absorberGroup.add(this.vaporMesh);
    this._vaporPhase = new Float32Array(this.vaporCount);
    for (let i = 0; i < this.vaporCount; i++) {
      this._vaporPhase[i] = (i / this.vaporCount) * Math.PI * 2;
    }

    this._dummy = new THREE.Object3D();
    this._cCold = new THREE.Color(0x38bdf8);
    this._cWarm = new THREE.Color(0xf59e0b);
    this._cHot = new THREE.Color(0xef4444);
    this._cTmp = new THREE.Color();
  }

  setTracking(appliedTrackingDeg, trackingErrorDeg = 0, dniEff = 800, mirrorDust = false) {
    this.appliedTrackingDeg = appliedTrackingDeg;
    // Rotate aperture normal (+Y) toward East (+X) when trackingDeg > 0 -> rotation.z = -rad
    this.trackPivot.rotation.z = -degToRad(appliedTrackingDeg);
    this.dustMat.opacity = mirrorDust ? 0.72 : 0.0;

    // Update live 3D incident & reflected rays using EXACT parabolic normal & Law of Reflection!
    // In trough-local frame, if trackingErrorDeg == 0, incoming rays travel straight down (-Y) toward parabola.
    // If trackingErrorDeg != 0, incoming sun direction tilts in local XY plane by trackingErrorDeg!
    const errRad = degToRad(trackingErrorDeg);
    const inDirX = Math.sin(errRad);
    const inDirY = -Math.cos(errRad);

    const beamStrength = clamp(dniEff / 850, 0, 1.35);
    const dustAtten = mirrorDust ? 0.58 : 1.0;
    const visible = dniEff > 25;
    this.rayGroup.visible = visible;

    if (visible) {
      this.incRayMat.opacity = clamp(0.18 + beamStrength * 0.32, 0.12, 0.58);
      this.refRayMat.opacity = clamp((0.25 + beamStrength * 0.65) * dustAtten, 0.15, 0.95);
      // Tint reflected rays orange-red when defocused so miss is unmistakably clear!
      this.refRayMat.color.setHex(Math.abs(trackingErrorDeg) > 1.0 ? 0xf97316 : 0xfbbf24);

      for (const spec of this.raySpecs) {
        const x = spec.x;
        const y = (x * x) / (4 * PTC_F);
        const z = spec.z;

        // Incoming ray start (1.45 units above strike point opposite to inDir)
        const incPos = spec.incGeo.attributes.position;
        incPos.setXYZ(0, x - inDirX * 1.45, y - inDirY * 1.45, z);
        incPos.setXYZ(1, x, y, z);
        incPos.needsUpdate = true;

        // Exact parabola surface normal at x: dy/dx = x / (2*f) -> normal = (-x/(2f), 1) normalized
        const nxRaw = -x / (2 * PTC_F);
        const nLen = Math.hypot(nxRaw, 1);
        const nx = nxRaw / nLen;
        const ny = 1 / nLen;

        // Exact Law of Reflection: r = d - 2*(d·n)*n
        const dot = inDirX * nx + inDirY * ny;
        const rx = inDirX - 2 * dot * nx;
        const ry = inDirY - 2 * dot * ny;

        // Length to focal plane: if aligned, stops right on absorber tube; if defocused, overshoots past tube so user sees the miss!
        const distToFocus = Math.hypot(x, PTC_F - y);
        const rayLen = Math.abs(trackingErrorDeg) > 0.35 ? distToFocus + 0.45 : distToFocus;

        const refPos = spec.refGeo.attributes.position;
        refPos.setXYZ(0, x, y, z);
        refPos.setXYZ(1, x + rx * rayLen, y + ry * rayLen, z);
        refPos.needsUpdate = true;
      }
    }

    // Focal golden glow proportional to concentrated flux hitting receiver
    const focusGlow = visible ? clamp(beamStrength * dustAtten * Math.exp(-Math.pow(trackingErrorDeg / 2.0, 2)), 0, 1) : 0;
    this.focalGlowMat.opacity = focusGlow * 0.34;
  }

  setExplode(amount) {
    this.explodeAmount = clamp(amount, 0, 1);
    const e = this.explodeAmount;
    this.ribsGroup.position.y = -e * 0.28;
    this.mirrorGroup.position.y = 0;
    this.glassGroup.position.y = e * 0.46;
    this.absorberGroup.position.y = e * 0.86;
  }

  setGlassOpacity(val) {
    this.glassMat.opacity = clamp(0.14 + val * 0.65, 0.14, 0.72);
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

  updateEffects(dt, ptcState) {
    const speed = ptcState.effFlowLpm > 0.05 ? clamp(ptcState.effFlowLpm / 3.0, 0.18, 1.8) * 0.45 : 0;
    const halfL = PTC_L * 0.48;

    for (let i = 0; i < this.flowCount; i++) {
      this._flowT[i] = (this._flowT[i] + dt * speed) % 1;
      const u = this._flowT[i]; // 0 = inlet (+Z) -> 1 = outlet (-Z)
      const z = halfL - u * (PTC_L * 0.96);
      const angle = i * 1.7 + u * 6.28;
      this._dummy.position.set(Math.cos(angle) * 0.014, PTC_F + Math.sin(angle) * 0.014, z);
      const sc = ptcState.effFlowLpm > 0.05 ? 1 : 0.001;
      this._dummy.scale.set(sc, sc, sc);
      this._dummy.updateMatrix();
      this.flowMesh.setMatrixAt(i, this._dummy.matrix);

      // Color gradient along tube: cool blue at inlet -> amber -> hot crimson at outlet
      if (u < 0.5) {
        this._cTmp.copy(this._cCold).lerp(this._cWarm, u * 2);
      } else {
        this._cTmp.copy(this._cWarm).lerp(this._cHot, (u - 0.5) * 2);
      }
      this.flowMesh.setColorAt(i, this._cTmp);
    }
    this.flowMesh.instanceMatrix.needsUpdate = true;
    if (this.flowMesh.instanceColor) this.flowMesh.instanceColor.needsUpdate = true;

    // Stagnation high-temp vapor plumes
    const showVapor = ptcState.isStagnating && ptcState.tReceiverMean > 190;
    this.vaporMat.opacity = showVapor ? clamp((ptcState.tReceiverMean - 180) / 140, 0.18, 0.65) : 0;
    this.vaporMesh.visible = showVapor;
    if (showVapor) {
      for (let i = 0; i < this.vaporCount; i++) {
        this._vaporPhase[i] = (this._vaporPhase[i] + dt * 1.8) % 1;
        const p = this._vaporPhase[i];
        const z = -halfL + ((i + 0.5) / this.vaporCount) * PTC_L * 0.92;
        const wobble = Math.sin(p * 8 + i) * 0.04;
        this._dummy.position.set(wobble, PTC_F + 0.08 + p * 0.55, z);
        const s = 0.5 + p * 1.1;
        this._dummy.scale.set(s, s, s);
        this._dummy.updateMatrix();
        this.vaporMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this.vaporMesh.instanceMatrix.needsUpdate = true;
    }
  }

  getPickTargets() {
    return [this.absorberMesh, this.glassMesh, this.mirrorMesh];
  }

  mapHitToProbe(hit) {
    const local = this.trackPivot.worldToLocal(hit.point.clone());
    // u = axial position along length (0 = inlet +Z, 1 = outlet -Z)
    const u = clamp(0.5 - local.z / PTC_L, 0, 1);
    const v = clamp(local.x / PTC_W + 0.5, 0, 1);
    return {
      u,
      v,
      localPoint: local,
      hitObjectName: hit.object?.name || 'ptc_absorber'
    };
  }
}
