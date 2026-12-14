import * as THREE from 'three';
import { clamp, degToRad } from '../physics/solar.js';
import { RISER_COUNT } from '../physics/collector.js';
import { GRID_NX, GRID_NY, RISER_COLS } from '../physics/thermal2d.js';

export const PANEL_W = 1.24;
export const PANEL_L = 1.66;
export const ABSORBER_W = 1.12;
export const ABSORBER_L = 1.52;
export const PIVOT_Y = 1.06;

function makeProceduralTexture(size, drawFn) {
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

function createBrushedMetalTexture(baseHex, streakLight, streakDark) {
  return makeProceduralTexture(128, (ctx, s) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y++) {
      ctx.fillStyle = y % 3 === 0 ? streakLight : streakDark;
      ctx.fillRect(0, y, s, 1);
    }
    for (let i = 0; i < 240; i++) {
      const x = (i * 47) % s;
      const y = (i * 29) % s;
      ctx.fillStyle = i % 2 === 0 ? streakLight : streakDark;
      ctx.fillRect(x, y, 16 + (i % 24), 1);
    }
  });
}

function createSelectiveAbsorberTexture() {
  return makeProceduralTexture(256, (ctx, s) => {
    ctx.fillStyle = '#121d2e';
    ctx.fillRect(0, 0, s, s);
    // Fine vertical thermal micro-grooves + subtle selective titanium-oxide sheen
    for (let x = 0; x < s; x += 4) {
      ctx.fillStyle = x % 8 === 0 ? 'rgba(46, 76, 118, 0.22)' : 'rgba(6, 10, 18, 0.35)';
      ctx.fillRect(x, 0, 2, s);
    }
    for (let y = 0; y < s; y += 32) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.fillRect(0, y, s, 1);
    }
  });
}

function createRockwoolTexture() {
  return makeProceduralTexture(128, (ctx, s) => {
    ctx.fillStyle = '#8b7a52';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1600; i++) {
      const x = (i * 73) % s;
      const y = (i * 137) % s;
      const len = 4 + (i % 9);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(182, 162, 110, 0.28)' : 'rgba(65, 55, 34, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len * Math.cos(i), y + len * Math.sin(i));
      ctx.stroke();
    }
  });
}

function createDustTexture() {
  return makeProceduralTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    for (let i = 0; i < 2800; i++) {
      const x = (i * 97 + (i % 13) * 19) % s;
      const y = (i * 53 + (i % 17) * 23) % s;
      const r = 0.7 + (i % 5) * 0.48;
      const a = 0.14 + (i % 6) * 0.05;
      ctx.fillStyle = `rgba(214, 192, 150, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function createGaugeFaceTexture(accentHex) {
  return makeProceduralTexture(64, (ctx, s) => {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Tick marks
    for (let a = -2.2; a <= 2.2; a += 0.55) {
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s / 2 + Math.sin(a) * 19, s / 2 - Math.cos(a) * 19);
      ctx.lineTo(s / 2 + Math.sin(a) * 25, s / 2 - Math.cos(a) * 25);
      ctx.stroke();
    }
    // Needle
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s / 2, s / 2);
    ctx.lineTo(s / 2 + 13, s / 2 - 12);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, 4, 0, Math.PI * 2);
    ctx.fill();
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
    shader.uniforms.uRiserU = {
      value: riserIndex >= 0 ? (RISER_COLS[riserIndex] + 0.5) / GRID_NX : 0.5
    };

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
      // Cylinder rotated +90 deg around X puts uv.y=1 at bottom (+Z inlet) and uv.y=0 at top (-Z outlet)
      sampleExpr = `texture2D(uThermalTex, vec2(uRiserU, clamp(1.0 - vThermalUv.y, 0.02, 0.98)))`;
    } else if (mode === 'inlet') {
      // Cylinder rotated +90 deg around Z puts uv.y=1 at left (-X) and uv.y=0 at right (+X); mirror U to match world X
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(1.0 - vThermalUv.y, 0.02, 0.98), 0.02))`;
    } else if (mode === 'outlet') {
      sampleExpr = `texture2D(uThermalTex, vec2(clamp(1.0 - vThermalUv.y, 0.02, 0.98), 0.98))`;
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
        ? `float hotGlow = smoothstep(0.32, 1.0, flirSample.a);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.82, 0.26, 0.06), hotGlow * 0.25);`
        : `float hotPipe = smoothstep(0.24, 1.0, flirSample.a);
           vec3 pipeGlow = mix(vec3(0.16, 0.52, 0.84), vec3(0.98, 0.26, 0.08), hotPipe);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, pipeGlow, 0.26 + hotPipe * 0.44);`;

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

    // Procedural high-craft PBR textures (zero external asset fetches)
    this.brushedAluTex = createBrushedMetalTexture(
      '#283342',
      'rgba(255,255,255,0.06)',
      'rgba(0,0,0,0.08)'
    );
    this.brushedAluTex.repeat.set(2, 2);

    this.brushedCopperTex = createBrushedMetalTexture(
      '#d8844c',
      'rgba(255,228,196,0.12)',
      'rgba(92,42,14,0.14)'
    );
    this.brushedCopperTex.repeat.set(2, 4);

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
    this.yawPivot.add(this.standGroup);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x2a3442,
      map: this.brushedAluTex,
      bumpMap: this.brushedAluTex,
      bumpScale: 0.004,
      metalness: 0.84,
      roughness: 0.28
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe39456,
      metalness: 0.9,
      roughness: 0.2
    });
    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.92,
      roughness: 0.18
    });

    // Base sled rails + rubber leveling feet + bolted uprights
    [-0.54, 0.54].forEach((xPos) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.042, 1.38), steelMat);
      rail.position.set(xPos, -PIVOT_Y + 0.025, 0.05);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.standGroup.add(rail);

      // Anchor flange plates at rail ends
      [-0.6, 0.7].forEach((zFoot) => {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.11), steelMat);
        pad.position.set(xPos, -PIVOT_Y + 0.008, zFoot);
        pad.receiveShadow = true;
        this.standGroup.add(pad);

        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 6), boltMat);
        bolt.position.set(xPos, -PIVOT_Y + 0.02, zFoot);
        this.standGroup.add(bolt);
      });

      // Front pivot upright
      const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.42, 0.048), steelMat);
      frontPost.position.set(xPos, -PIVOT_Y + 0.22, 0.56);
      frontPost.castShadow = true;
      this.standGroup.add(frontPost);

      // Center axle upright with pillow-block bearing cap
      const axlePost = new THREE.Mesh(new THREE.BoxGeometry(0.05, PIVOT_Y - 0.06, 0.05), steelMat);
      axlePost.position.set(xPos, -PIVOT_Y * 0.5 - 0.03, 0);
      axlePost.castShadow = true;
      this.standGroup.add(axlePost);

      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.065, 16), steelMat);
      bearing.rotation.z = Math.PI / 2;
      bearing.position.set(xPos, -0.06, 0);
      this.standGroup.add(bearing);
    });

    // Crossbar + pivot axle extending slightly past chassis for exterior protractor
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, PANEL_W + 0.18, 20), brassMat);
    cross.rotation.z = Math.PI / 2;
    cross.position.set(0, -0.06, 0);
    this.standGroup.add(cross);

    // Exterior graduated tilt protractor arc + engraved 15-degree tick marks
    const arcRadius = 0.30;
    const arcX = PANEL_W / 2 + 0.048;
    const arcGeo = new THREE.TorusGeometry(arcRadius, 0.009, 12, 48, Math.PI * 0.5);
    const arcMesh = new THREE.Mesh(arcGeo, brassMat);
    arcMesh.rotation.y = Math.PI / 2;
    arcMesh.position.set(arcX, -0.06, 0);
    this.standGroup.add(arcMesh);

    const tickGeo = new THREE.BoxGeometry(0.014, 0.026, 0.008);
    for (let deg = 0; deg <= 90; deg += 15) {
      const r = degToRad(deg);
      const tick = new THREE.Mesh(tickGeo, boltMat);
      tick.position.set(arcX, -0.06 + Math.sin(r) * arcRadius, Math.cos(r) * arcRadius);
      tick.rotation.x = -r;
      this.standGroup.add(tick);
    }

    // Dynamic telescoping rear strut (updated in setOrientation)
    this.rearStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 1, 14), steelMat);
    this.rearStrut.castShadow = true;
    this.standGroup.add(this.rearStrut);
  }

  _buildChassis() {
    const aluMat = new THREE.MeshStandardMaterial({
      color: 0x222c3a,
      map: this.brushedAluTex,
      bumpMap: this.brushedAluTex,
      bumpScale: 0.004,
      metalness: 0.82,
      roughness: 0.28
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x3b495d,
      map: this.brushedAluTex,
      metalness: 0.86,
      roughness: 0.22
    });
    const gasketMat = new THREE.MeshStandardMaterial({
      color: 0x0b0e13,
      roughness: 0.88,
      metalness: 0.06
    });
    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.94,
      roughness: 0.16
    });

    // Back pan
    const back = new THREE.Mesh(new THREE.BoxGeometry(PANEL_W, 0.018, PANEL_L), aluMat);
    back.position.y = -0.049;
    back.castShadow = true;
    back.receiveShadow = true;
    this.layers.chassis.add(back);

    // 4 anodized frame walls
    const wallH = 0.098;
    const wallT = 0.042;
    const lrGeo = new THREE.BoxGeometry(wallT, wallH, PANEL_L);
    [-PANEL_W / 2 + wallT / 2, PANEL_W / 2 - wallT / 2].forEach((x) => {
      const m = new THREE.Mesh(lrGeo, trimMat);
      m.position.set(x, -0.004, 0);
      m.castShadow = true;
      this.layers.chassis.add(m);
    });

    const tbGeo = new THREE.BoxGeometry(PANEL_W - wallT * 2, wallH, wallT);
    [-PANEL_L / 2 + wallT / 2, PANEL_L / 2 - wallT / 2].forEach((z) => {
      const m = new THREE.Mesh(tbGeo, trimMat);
      m.position.set(0, -0.004, z);
      m.castShadow = true;
      this.layers.chassis.add(m);
    });

    // Black EPDM rubber glazing gasket seal around upper inner bezel
    const gW = 0.012;
    const gH = 0.009;
    const gSide = new THREE.BoxGeometry(gW, gH, PANEL_L - wallT * 1.6);
    [-PANEL_W / 2 + wallT + gW * 0.4, PANEL_W / 2 - wallT - gW * 0.4].forEach((x) => {
      const g = new THREE.Mesh(gSide, gasketMat);
      g.position.set(x, 0.044, 0);
      this.layers.chassis.add(g);
    });
    const gEnd = new THREE.BoxGeometry(PANEL_W - wallT * 1.6, gH, gW);
    [-PANEL_L / 2 + wallT + gW * 0.4, PANEL_L / 2 - wallT - gW * 0.4].forEach((z) => {
      const g = new THREE.Mesh(gEnd, gasketMat);
      g.position.set(0, 0.044, z);
      this.layers.chassis.add(g);
    });

    // 4 reinforced corner caps with stainless hex bolts
    const capGeo = new THREE.BoxGeometry(0.068, 0.016, 0.068);
    const boltGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.014, 6);
    [
      [-PANEL_W / 2 + 0.025, -PANEL_L / 2 + 0.025],
      [PANEL_W / 2 - 0.025, -PANEL_L / 2 + 0.025],
      [-PANEL_W / 2 + 0.025, PANEL_L / 2 - 0.025],
      [PANEL_W / 2 - 0.025, PANEL_L / 2 - 0.025]
    ].forEach(([cx, cz]) => {
      const cap = new THREE.Mesh(capGeo, aluMat);
      cap.position.set(cx, 0.045, cz);
      this.layers.chassis.add(cap);
      const bolt = new THREE.Mesh(boltGeo, boltMat);
      bolt.position.set(cx, 0.056, cz);
      this.layers.chassis.add(bolt);
    });
  }

  _buildInsulation() {
    const rockTex = createRockwoolTexture();
    rockTex.repeat.set(3, 4);
    const insMat = new THREE.MeshStandardMaterial({
      map: rockTex,
      bumpMap: rockTex,
      bumpScale: 0.008,
      roughness: 0.94,
      metalness: 0.02
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(ABSORBER_W + 0.02, 0.032, ABSORBER_L + 0.02), insMat);
    slab.position.y = -0.022;
    slab.receiveShadow = true;
    this.layers.insulation.add(slab);
  }

  _buildAbsorber() {
    const absTex = createSelectiveAbsorberTexture();
    absTex.repeat.set(2, 2);
    this.absorberMat = new THREE.MeshStandardMaterial({
      color: 0x1a283f,
      map: absTex,
      bumpMap: absTex,
      bumpScale: 0.003,
      metalness: 0.48,
      roughness: 0.34,
      envMapIntensity: 1.05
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

  _buildDialGauge(accentHex) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.9,
      roughness: 0.2
    });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.032, 10), bodyMat);
    stem.position.y = 0.016;
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.014, 18), bodyMat);
    dial.position.y = 0.036;
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(0.023, 18),
      new THREE.MeshBasicMaterial({ map: createGaugeFaceTexture(accentHex) })
    );
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.044;
    g.add(stem, dial, face);
    return g;
  }

  _buildPiping() {
    this.riserMeshes = [];
    const headerGeo = new THREE.CylinderGeometry(0.022, 0.022, ABSORBER_W + 0.04, 22);
    headerGeo.rotateZ(Math.PI / 2);

    this.inletHeaderMat = new THREE.MeshStandardMaterial({
      color: 0xd68550,
      map: this.brushedCopperTex,
      bumpMap: this.brushedCopperTex,
      bumpScale: 0.003,
      metalness: 0.9,
      roughness: 0.19
    });
    injectFlirShader(this.inletHeaderMat, this.sharedUniforms, { mode: 'inlet' });
    const inletHeader = new THREE.Mesh(headerGeo, this.inletHeaderMat);
    inletHeader.position.set(0, 0.018, ABSORBER_L / 2 - 0.03);
    inletHeader.castShadow = true;
    this.layers.piping.add(inletHeader);

    this.outletHeaderMat = new THREE.MeshStandardMaterial({
      color: 0xe38f54,
      map: this.brushedCopperTex,
      bumpMap: this.brushedCopperTex,
      bumpScale: 0.003,
      metalness: 0.9,
      roughness: 0.19
    });
    injectFlirShader(this.outletHeaderMat, this.sharedUniforms, { mode: 'outlet' });
    const outletHeader = new THREE.Mesh(headerGeo, this.outletHeaderMat);
    outletHeader.position.set(0, 0.018, -ABSORBER_L / 2 + 0.03);
    outletHeader.castShadow = true;
    this.layers.piping.add(outletHeader);

    // Bottom-left cold water supply stub + temperature dial gauge
    const stubGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.17, 16);
    stubGeo.rotateZ(Math.PI / 2);
    const coldCollarMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.72,
      roughness: 0.24
    });
    const inletStub = new THREE.Mesh(stubGeo, this.inletHeaderMat);
    inletStub.position.set(-ABSORBER_W / 2 - 0.085, 0.018, ABSORBER_L / 2 - 0.03);
    this.layers.piping.add(inletStub);

    const inletRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 12, 22), coldCollarMat);
    inletRing.rotation.y = Math.PI / 2;
    inletRing.position.set(-ABSORBER_W / 2 - 0.14, 0.018, ABSORBER_L / 2 - 0.03);
    this.layers.piping.add(inletRing);

    const inletGauge = this._buildDialGauge('#0284c7');
    inletGauge.position.set(-ABSORBER_W / 2 - 0.09, 0.024, ABSORBER_L / 2 - 0.03);
    this.layers.piping.add(inletGauge);

    // Z vs U switchable top outlet stubs + hot dial gauge
    const hotCollarMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.68,
      roughness: 0.24
    });
    this.zOutletGroup = new THREE.Group();
    const zStub = new THREE.Mesh(stubGeo, this.outletHeaderMat);
    zStub.position.set(ABSORBER_W / 2 + 0.085, 0.018, -ABSORBER_L / 2 + 0.03);
    const zRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 12, 22), hotCollarMat);
    zRing.rotation.y = Math.PI / 2;
    zRing.position.set(ABSORBER_W / 2 + 0.14, 0.018, -ABSORBER_L / 2 + 0.03);
    const zGauge = this._buildDialGauge('#dc2626');
    zGauge.position.set(ABSORBER_W / 2 + 0.09, 0.024, -ABSORBER_L / 2 + 0.03);
    this.zOutletGroup.add(zStub, zRing, zGauge);
    this.layers.piping.add(this.zOutletGroup);

    this.uOutletGroup = new THREE.Group();
    const uStub = new THREE.Mesh(stubGeo, this.outletHeaderMat);
    uStub.position.set(-ABSORBER_W / 2 - 0.085, 0.018, -ABSORBER_L / 2 + 0.03);
    const uRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 12, 22), hotCollarMat);
    uRing.rotation.y = Math.PI / 2;
    uRing.position.set(-ABSORBER_W / 2 - 0.14, 0.018, -ABSORBER_L / 2 + 0.03);
    const uGauge = this._buildDialGauge('#dc2626');
    uGauge.position.set(-ABSORBER_W / 2 - 0.09, 0.024, -ABSORBER_L / 2 + 0.03);
    this.uOutletGroup.add(uStub, uRing, uGauge);
    this.uOutletGroup.visible = false;
    this.layers.piping.add(this.uOutletGroup);

    // 8 parallel copper riser tubes + 16 soldered brass T-fitting collars
    const riserGeo = new THREE.CylinderGeometry(0.0115, 0.0115, ABSORBER_L - 0.06, 16);
    riserGeo.rotateX(Math.PI / 2);

    const fittingGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.032, 12);
    fittingGeo.rotateX(Math.PI / 2);
    const fittingMat = new THREE.MeshStandardMaterial({
      color: 0xe6a164,
      metalness: 0.92,
      roughness: 0.22
    });
    const fittings = new THREE.InstancedMesh(fittingGeo, fittingMat, RISER_COUNT * 2);
    const fDummy = new THREE.Object3D();

    this.riserXPositions = [];
    for (let i = 0; i < RISER_COUNT; i++) {
      const frac = (i + 0.5) / RISER_COUNT;
      const xPos = (frac - 0.5) * (ABSORBER_W - 0.08);
      this.riserXPositions.push(xPos);

      const mat = new THREE.MeshStandardMaterial({
        color: 0xdd8b52,
        map: this.brushedCopperTex,
        bumpMap: this.brushedCopperTex,
        bumpScale: 0.003,
        metalness: 0.9,
        roughness: 0.18
      });
      injectFlirShader(mat, this.sharedUniforms, { mode: 'riser', riserIndex: i });
      const mesh = new THREE.Mesh(riserGeo, mat);
      mesh.position.set(xPos, 0.018, 0);
      mesh.castShadow = true;
      mesh.name = `riser_${i}`;
      this.layers.piping.add(mesh);
      this.riserMeshes.push(mesh);

      // Soldered bottom & top brass joint sleeves
      fDummy.position.set(xPos, 0.018, ABSORBER_L / 2 - 0.052);
      fDummy.updateMatrix();
      fittings.setMatrixAt(i * 2, fDummy.matrix);

      fDummy.position.set(xPos, 0.018, -ABSORBER_L / 2 + 0.052);
      fDummy.updateMatrix();
      fittings.setMatrixAt(i * 2 + 1, fDummy.matrix);
    }
    fittings.instanceMatrix.needsUpdate = true;
    this.layers.piping.add(fittings);
  }

  _buildGlazing() {
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8ecfa,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      metalness: 0.06,
      ior: 1.52,
      reflectivity: 0.96,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false
    });
    injectFlirShader(this.glassMat, this.sharedUniforms, { mode: 'glass' });

    const glassGeo = new THREE.BoxGeometry(PANEL_W - 0.068, 0.009, PANEL_L - 0.068);
    this.glassMesh = new THREE.Mesh(glassGeo, this.glassMat);
    this.glassMesh.position.y = 0.046;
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

    const dustGeo = new THREE.PlaneGeometry(PANEL_W - 0.074, PANEL_L - 0.074);
    dustGeo.rotateX(-Math.PI / 2);
    this.dustMesh = new THREE.Mesh(dustGeo, this.dustMat);
    this.dustMesh.position.y = 0.052;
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

    const beta = degToRad(this.tiltDeg);
    const frameAttach = new THREE.Vector3(
      0,
      -0.05 * Math.cos(beta) - -0.42 * Math.sin(beta),
      -0.05 * Math.sin(beta) + -0.42 * Math.cos(beta)
    );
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
    glassOpacity = 0.22,
    explode = 0,
    flirEnabled = false,
    flirSplit = 0.52,
    viewportWidth = 1280,
    viewportHeight = 800,
    dt = 0.016,
    thermalDirty = true
  }) {
    if (thermalDirty) {
      this.thermalTexture.image.data.set(solver.gpuData);
      this.thermalTexture.needsUpdate = true;
    }

    this.sharedUniforms.uFlirEnabled.value = flirEnabled ? 1 : 0;
    this.sharedUniforms.uFlirSplit.value = flirSplit;
    this.sharedUniforms.uResolution.value.set(viewportWidth, viewportHeight);
    this.sharedUniforms.uScaleMin.value = solver.scaleMin ?? 20;
    this.sharedUniforms.uScaleMax.value = solver.scaleMax ?? 110;

    this.zOutletGroup.visible = !faults.uConfig;
    this.uOutletGroup.visible = !!faults.uConfig;

    this.glassMat.opacity = clamp(glassOpacity, 0.02, 0.45);
    if (faults.dust) {
      this.dustMesh.visible = true;
      this.dustMat.opacity = clamp(0.32 + (faults.dustLevel ?? 0.55) * 0.52, 0.2, 0.85);
    } else {
      this.dustMesh.visible = false;
      this.dustMat.opacity = 0;
    }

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
