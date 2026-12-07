import * as THREE from 'three';
import { clamp, degToRad } from '../physics/solar.js';
import { RISER_COUNT } from '../physics/collector.js';
import { GRID_NX, GRID_NY } from '../physics/thermal2d.js';

export const PANEL_W = 1.24;
export const PANEL_L = 1.66;
export const ABSORBER_W = 1.12;
export const ABSORBER_L = 1.52;
export const PIVOT_Y = 0.88;

function makeNoiseCanvas(size, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createRockwoolTexture() {
  return makeNoiseCanvas(128, (ctx, s) => {
    ctx.fillStyle = '#8b7a52';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1600; i++) {
      const x = (i * 73) % s;
      const y = (i * 137) % s;
      const len = 4 + (i % 9);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(182, 162, 110, 0.25)' : 'rgba(65, 55, 34, 0.26)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len * Math.cos(i), y + len * Math.sin(i));
      ctx.stroke();
    }
  });
}

function createDustTexture() {
  return makeNoiseCanvas(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const x = (i * 97 + (i % 13) * 19) % s;
      const y = (i * 53 + (i % 17) * 23) % s;
      const r = 0.7 + (i % 5) * 0.45;
      const a = 0.14 + (i % 6) * 0.05;
      ctx.fillStyle = `rgba(212, 190, 148, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function injectFlirShader(material, sharedUniforms, options = {}) {
  const { mode = 'plate', riserIndex = -1 } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThermalTex = sharedUniforms.uThermalTex;
    shader.uniforms.uFlirEnabled = sharedUniforms.uFlirEnabled;
    shader.uniforms.uFlirSplit = sharedUniforms.uFlirSplit;
    shader.uniforms.uResolution = sharedUniforms.uResolution;
    shader.uniforms.uScaleMin = sharedUniforms.uScaleMin;
    shader.uniforms.uScaleMax = sharedUniforms.uScaleMax;
    shader.uniforms.uRiserU = { value: riserIndex >= 0 ? (riserIndex + 0.5) / RISER_COUNT : 0.5 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vThermalUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
         vThermalUv = uv;`
      );

    let sampleExpr = `texture2D(uThermalTex, clamp(vThermalUv, 0.01, 0.99))`;
    if (mode === 'riser') {
      sampleExpr = `texture2D(uThermalTex, vec2(uRiserU, clamp(vThermalUv.y, 0.02, 0.98)))`;
    } else if (mode === 'inlet') {
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(vThermalUv.y, 0.02, 0.98), 0.05))`;
    } else if (mode === 'outlet') {
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(vThermalUv.y, 0.02, 0.98), 0.95))`;
    } else if (mode === 'glass') {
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
           float flirScreenX = gl_FragCoord.x / max(uResolution.x, 1.0);
           if (uFlirEnabled > 0.5 && flirScreenX >= uFlirSplit) {
             discard;
           }`
        );
      return;
    }

    const pbrTint =
      mode === 'plate'
        ? `float hotGlow = smoothstep(0.35, 1.0, flirSample.a);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.75, 0.24, 0.05), hotGlow * 0.22);`
        : `float hotPipe = smoothstep(0.28, 1.0, flirSample.a);
           vec3 pipeGlow = mix(vec3(0.12, 0.45, 0.78), vec3(0.95, 0.25, 0.08), hotPipe);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, pipeGlow, 0.28 + hotPipe * 0.42);`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vThermalUv;
         uniform sampler2D uThermalTex;
         uniform float uFlirEnabled;
         uniform float uFlirSplit;
         uniform vec2 uResolution;
         uniform float uRiserU;`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
         vec4 flirSample = ${sampleExpr};
         float flirScreenX = gl_FragCoord.x / max(uResolution.x, 1.0);
         if (uFlirEnabled > 0.5 && flirScreenX >= uFlirSplit) {
           float iso = abs(fract(flirSample.a * 9.0) - 0.5);
           float isoLine = smoothstep(0.06, 0.015, iso) * 0.16;
           gl_FragColor.rgb = flirSample.rgb + vec3(isoLine);
         } else {
           ${pbrTint}
         }`
      );
  };
  material.customProgramCacheKey = () => `flir-${mode}-${riserIndex}`;
}

export class CollectorMesh {
  constructor() {
    this.root = new THREE.Group();
    this.yawPivot = new THREE.Group();
    this.yawPivot.position.set(0, PIVOT_Y, 0);
    this.tiltPivot = new THREE.Group();

    this.root.add(this.yawPivot);
    this.yawPivot.add(this.tiltPivot);

    // 2D Thermal DataTexture (updated from ThermalSolver2D)
    const initBuf = new Uint8Array(GRID_NX * GRID_NY * 4);
    this.thermalTexture = new THREE.DataTexture(
      initBuf,
      GRID_NX,
      GRID_NY,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.thermalTexture.magFilter = THREE.LinearFilter;
    this.thermalTexture.minFilter = THREE.LinearFilter;
    this.thermalTexture.flipY = false;
    this.thermalTexture.needsUpdate = true;

    this.sharedUniforms = {
      uThermalTex: { value: this.thermalTexture },
      uFlirEnabled: { value: 0 },
      uFlirSplit: { value: 0.52 },
      uResolution: { value: new THREE.Vector2(1280, 800) },
      uScaleMin: { value: 20 },
      uScaleMax: { value: 110 }
    };

    this.layers = {
      chassis: new THREE.Group(),
      insulation: new THREE.Group(),
      absorber: new THREE.Group(),
      piping: new THREE.Group(),
      glazing: new THREE.Group()
    };

    Object.values(this.layers).forEach((g) => this.tiltPivot.add(g));

    this._buildGroundStand();
    this._buildChassis();
    this._buildInsulation();
    this._buildAbsorber();
    this._buildPiping();
    this._buildGlazing();

    this.tiltDeg = 30;
    this.azimuthDeg = 180;
    this.explodeTarget = 0;
    this.explodeCurrent = 0;
    this.setOrientation(30, 180);
  }

  _buildGroundStand() {
    this.standGroup = new THREE.Group();
    // Yaw-aligned stand rotates with collector azimuth on the ground plane (y = -PIVOT_Y relative to yawPivot)
    this.yawPivot.add(this.standGroup);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x262e39,
      metalness: 0.78,
      roughness: 0.34
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd98245,
      metalness: 0.85,
      roughness: 0.24
    });

    // Base sled rails
    [-0.54, 0.54].forEach((xPos) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 1.32), steelMat);
      rail.position.set(xPos, -PIVOT_Y + 0.02, 0.05);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.standGroup.add(rail);

      // Front pivot upright
      const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.42, 0.045), steelMat);
      frontPost.position.set(xPos, -PIVOT_Y + 0.22, 0.56);
      frontPost.castShadow = true;
      this.standGroup.add(frontPost);

      // Center axle upright to pivot
      const axlePost = new THREE.Mesh(new THREE.BoxGeometry(0.045, PIVOT_Y - 0.06, 0.045), steelMat);
      axlePost.position.set(xPos, -PIVOT_Y * 0.5 - 0.03, 0);
      axlePost.castShadow = true;
      this.standGroup.add(axlePost);
    });

    // Crossbar + pivot axle extending slightly past chassis for exterior protractor
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, PANEL_W + 0.16, 16), brassMat);
    cross.rotation.z = Math.PI / 2;
    cross.position.set(0, -0.06, 0);
    this.standGroup.add(cross);

    // Graduated tilt protractor arc cleanly outside right side wall
    const arcGeo = new THREE.TorusGeometry(0.30, 0.009, 10, 40, Math.PI * 0.5);
    const arcMesh = new THREE.Mesh(arcGeo, brassMat);
    arcMesh.rotation.y = Math.PI / 2;
    arcMesh.position.set(PANEL_W / 2 + 0.045, -0.06, 0);
    this.standGroup.add(arcMesh);

    // Dynamic telescoping rear strut (updated in setOrientation)
    this.rearStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 12), steelMat);
    this.rearStrut.castShadow = true;
    this.standGroup.add(this.rearStrut);
  }

  _buildChassis() {
    const aluMat = new THREE.MeshStandardMaterial({
      color: 0x1e2631,
      metalness: 0.72,
      roughness: 0.32
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x354254,
      metalness: 0.75,
      roughness: 0.25
    });

    // Back pan
    const back = new THREE.Mesh(new THREE.BoxGeometry(PANEL_W, 0.016, PANEL_L), aluMat);
    back.position.y = -0.048;
    back.castShadow = true;
    back.receiveShadow = true;
    this.layers.chassis.add(back);

    // 4 anodized frame walls
    const wallH = 0.095;
    const wallT = 0.04;
    const lrGeo = new THREE.BoxGeometry(wallT, wallH, PANEL_L);
    [-PANEL_W / 2 + wallT / 2, PANEL_W / 2 - wallT / 2].forEach((x) => {
      const m = new THREE.Mesh(lrGeo, trimMat);
      m.position.set(x, -0.005, 0);
      m.castShadow = true;
      this.layers.chassis.add(m);
    });

    const tbGeo = new THREE.BoxGeometry(PANEL_W - wallT * 2, wallH, wallT);
    [-PANEL_L / 2 + wallT / 2, PANEL_L / 2 - wallT / 2].forEach((z) => {
      const m = new THREE.Mesh(tbGeo, trimMat);
      m.position.set(0, -0.005, z);
      m.castShadow = true;
      this.layers.chassis.add(m);
    });
  }

  _buildInsulation() {
    const rockTex = createRockwoolTexture();
    rockTex.repeat.set(3, 4);
    const insMat = new THREE.MeshStandardMaterial({
      map: rockTex,
      roughness: 0.94,
      metalness: 0.02
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(ABSORBER_W + 0.02, 0.032, ABSORBER_L + 0.02), insMat);
    slab.position.y = -0.022;
    slab.receiveShadow = true;
    this.layers.insulation.add(slab);
  }

  _buildAbsorber() {
    this.absorberMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      metalness: 0.38,
      roughness: 0.42
    });
    injectFlirShader(this.absorberMat, this.sharedUniforms, { mode: 'plate' });

    const plateGeo = new THREE.PlaneGeometry(ABSORBER_W, ABSORBER_L, 1, 1);
    plateGeo.rotateX(-Math.PI / 2);
    this.absorberMesh = new THREE.Mesh(plateGeo, this.absorberMat);
    this.absorberMesh.position.y = 0.002;
    this.absorberMesh.name = 'absorber_plate';
    this.absorberMesh.receiveShadow = true;
    this.layers.absorber.add(this.absorberMesh);
  }

  _buildPiping() {
    this.riserMeshes = [];
    const headerGeo = new THREE.CylinderGeometry(0.021, 0.021, ABSORBER_W + 0.04, 18);
    headerGeo.rotateZ(Math.PI / 2);

    this.inletHeaderMat = new THREE.MeshStandardMaterial({
      color: 0xc97b49,
      metalness: 0.82,
      roughness: 0.22
    });
    injectFlirShader(this.inletHeaderMat, this.sharedUniforms, { mode: 'inlet' });
    const inletHeader = new THREE.Mesh(headerGeo, this.inletHeaderMat);
    inletHeader.position.set(0, 0.017, ABSORBER_L / 2 - 0.03);
    inletHeader.castShadow = true;
    this.layers.piping.add(inletHeader);

    this.outletHeaderMat = new THREE.MeshStandardMaterial({
      color: 0xd98245,
      metalness: 0.82,
      roughness: 0.22
    });
    injectFlirShader(this.outletHeaderMat, this.sharedUniforms, { mode: 'outlet' });
    const outletHeader = new THREE.Mesh(headerGeo, this.outletHeaderMat);
    outletHeader.position.set(0, 0.017, -ABSORBER_L / 2 + 0.03);
    outletHeader.castShadow = true;
    this.layers.piping.add(outletHeader);

    // Bottom-left cold water supply stub (always at bottom-left, x < 0, z > 0)
    const stubGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.16, 14);
    stubGeo.rotateZ(Math.PI / 2);
    const coldCollarMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.6,
      roughness: 0.3
    });
    const inletStub = new THREE.Mesh(stubGeo, this.inletHeaderMat);
    inletStub.position.set(-ABSORBER_W / 2 - 0.08, 0.017, ABSORBER_L / 2 - 0.03);
    this.layers.piping.add(inletStub);

    const inletRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 10, 20), coldCollarMat);
    inletRing.rotation.y = Math.PI / 2;
    inletRing.position.set(-ABSORBER_W / 2 - 0.13, 0.017, ABSORBER_L / 2 - 0.03);
    this.layers.piping.add(inletRing);

    // Z vs U switchable top outlet stubs
    const hotCollarMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.55,
      roughness: 0.3
    });
    this.zOutletGroup = new THREE.Group();
    const zStub = new THREE.Mesh(stubGeo, this.outletHeaderMat);
    zStub.position.set(ABSORBER_W / 2 + 0.08, 0.017, -ABSORBER_L / 2 + 0.03);
    const zRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 10, 20), hotCollarMat);
    zRing.rotation.y = Math.PI / 2;
    zRing.position.set(ABSORBER_W / 2 + 0.13, 0.017, -ABSORBER_L / 2 + 0.03);
    this.zOutletGroup.add(zStub, zRing);
    this.layers.piping.add(this.zOutletGroup);

    this.uOutletGroup = new THREE.Group();
    const uStub = new THREE.Mesh(stubGeo, this.outletHeaderMat);
    uStub.position.set(-ABSORBER_W / 2 - 0.08, 0.017, -ABSORBER_L / 2 + 0.03);
    const uRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 10, 20), hotCollarMat);
    uRing.rotation.y = Math.PI / 2;
    uRing.position.set(-ABSORBER_W / 2 - 0.13, 0.017, -ABSORBER_L / 2 + 0.03);
    this.uOutletGroup.add(uStub, uRing);
    this.uOutletGroup.visible = false;
    this.layers.piping.add(this.uOutletGroup);

    // 8 parallel copper riser tubes
    const riserGeo = new THREE.CylinderGeometry(0.011, 0.011, ABSORBER_L - 0.06, 14);
    riserGeo.rotateX(Math.PI / 2);

    this.riserXPositions = [];
    for (let i = 0; i < RISER_COUNT; i++) {
      const frac = (i + 0.5) / RISER_COUNT;
      const xPos = (frac - 0.5) * (ABSORBER_W - 0.08);
      this.riserXPositions.push(xPos);

      const mat = new THREE.MeshStandardMaterial({
        color: 0xd48450,
        metalness: 0.85,
        roughness: 0.22
      });
      injectFlirShader(mat, this.sharedUniforms, { mode: 'riser', riserIndex: i });
      const mesh = new THREE.Mesh(riserGeo, mat);
      mesh.position.set(xPos, 0.017, 0);
      mesh.castShadow = true;
      mesh.name = `riser_${i}`;
      this.layers.piping.add(mesh);
      this.riserMeshes.push(mesh);
    }
  }

  _buildGlazing() {
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbe3f5,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.05,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false
    });
    injectFlirShader(this.glassMat, this.sharedUniforms, { mode: 'glass' });

    const glassGeo = new THREE.BoxGeometry(PANEL_W - 0.06, 0.008, PANEL_L - 0.06);
    this.glassMesh = new THREE.Mesh(glassGeo, this.glassMat);
    this.glassMesh.position.y = 0.044;
    this.layers.glazing.add(this.glassMesh);

    const dustTex = createDustTexture();
    dustTex.repeat.set(2, 3);
    this.dustMat = new THREE.MeshStandardMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0,
      roughness: 0.98,
      depthWrite: false
    });
    injectFlirShader(this.dustMat, this.sharedUniforms, { mode: 'glass' });

    const dustGeo = new THREE.PlaneGeometry(PANEL_W - 0.07, PANEL_L - 0.07);
    dustGeo.rotateX(-Math.PI / 2);
    this.dustMesh = new THREE.Mesh(dustGeo, this.dustMat);
    this.dustMesh.position.y = 0.05;
    this.dustMesh.visible = false;
    this.layers.glazing.add(this.dustMesh);
  }

  /**
   * Aligns collector azimuth and tilt strictly matching src/physics/solar.js ENU geometry.
   */
  setOrientation(tiltDeg, azimuthDeg) {
    this.tiltDeg = clamp(tiltDeg, 0, 88);
    this.azimuthDeg = azimuthDeg;

    this.yawPivot.rotation.y = Math.PI - degToRad(this.azimuthDeg);
    this.tiltPivot.rotation.x = degToRad(this.tiltDeg);

    // Update rear support strut geometry to connect sled rail (-0.42 rear) to tilted frame back
    const beta = degToRad(this.tiltDeg);
    const frameAttach = new THREE.Vector3(0, -0.05 * Math.cos(beta) - (-0.42) * Math.sin(beta), -0.05 * Math.sin(beta) + (-0.42) * Math.cos(beta));
    const baseAttach = new THREE.Vector3(0, -PIVOT_Y + 0.04, -0.42);
    const delta = new THREE.Vector3().subVectors(frameAttach, baseAttach);
    const len = Math.max(0.1, delta.length());

    this.rearStrut.scale.set(1, len, 1);
    this.rearStrut.position.copy(baseAttach).addScaledVector(delta, 0.5);
    this.rearStrut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  }

  updateFromSimulation({
    solver,
    faults,
    glassOpacity = 0.24,
    explode = 0,
    flirEnabled = false,
    flirSplit = 0.52,
    viewportWidth = 1280,
    viewportHeight = 800,
    dt = 0.016
  }) {
    // Update thermal DataTexture
    this.thermalTexture.image.data.set(solver.gpuData);
    this.thermalTexture.needsUpdate = true;

    this.sharedUniforms.uFlirEnabled.value = flirEnabled ? 1 : 0;
    this.sharedUniforms.uFlirSplit.value = flirSplit;
    this.sharedUniforms.uResolution.value.set(viewportWidth, viewportHeight);
    this.sharedUniforms.uScaleMin.value = solver.scaleMin ?? 20;
    this.sharedUniforms.uScaleMax.value = solver.scaleMax ?? 110;

    // Physical U vs Z pipe switching
    this.zOutletGroup.visible = !faults.uConfig;
    this.uOutletGroup.visible = !!faults.uConfig;

    // Glass cutaway & dust overlay
    this.glassMat.opacity = clamp(glassOpacity, 0.02, 0.45);
    if (faults.dust) {
      this.dustMesh.visible = true;
      this.dustMat.opacity = clamp(0.32 + (faults.dustLevel ?? 0.55) * 0.52, 0.2, 0.85);
    } else {
      this.dustMesh.visible = false;
      this.dustMat.opacity = 0;
    }

    // Smooth Exploded View animation along local Y normal
    this.explodeTarget = clamp(explode, 0, 1);
    this.explodeCurrent += (this.explodeTarget - this.explodeCurrent) * clamp(dt * 8, 0.05, 1);
    const e = this.explodeCurrent;
    this.layers.chassis.position.y = -0.1 * e;
    this.layers.insulation.position.y = 0.04 * e;
    this.layers.absorber.position.y = 0.22 * e;
    this.layers.piping.position.y = 0.42 * e;
    this.layers.glazing.position.y = 0.66 * e;
  }

  getPipingLayerYOffset() {
    return this.layers.piping.position.y;
  }

  getLocalPickTargets() {
    return [this.absorberMesh, ...this.riserMeshes];
  }
}
