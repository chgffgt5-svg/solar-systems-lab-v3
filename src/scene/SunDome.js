import * as THREE from 'three';
import { computeSunEventsAndArc, computeSolarPosition, enuToWorld, clamp } from '../physics/solar.js';

export const DOME_RADIUS = 4.55;

/**
 * Computes DirectionalLight world position strictly along the true astronomical ENU sun vector
 * from target (0, targetY, 0) so cast shadows always point 100% opposite the real sun position.
 */
export function computeExactSunLightPosition(pos, targetY = 0.3, dist = 8.5) {
  const e = Number(pos?.E) || 0;
  const n = Number(pos?.N) || 0;
  const u = Math.max(0.05, Number(pos?.U) || 0.05);
  return [e * dist, targetY + u * dist, -n * dist];
}

function makeCardinalSprite(text, color = '#f8fafc') {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');

  // Subtle dark-glass pill behind cardinal text so it stays crisp over both bright daylight & dark skies
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  const r = 18;
  const x = 14;
  const y = 10;
  const w = 132;
  const h = 52;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 28px "IBM Plex Sans Arabic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 80, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.54, 0.245, 1);
  return sprite;
}

/**
 * Pure lighting solver for SunDome DirectionalLight so lighting stays bright and consistent
 * across all 3 technologies (FPC / PTC / PV), day/evening irradiance, and Live Lab mode.
 */
export function computeSceneSunLightState({
  sunU = 0,
  effectiveGT = 0,
  liveLabActive = false,
  liveIrradiance = 850
} = {}) {
  if (liveLabActive) {
    const irrNorm = clamp((Number(liveIrradiance) || 850) / 1100, 0.08, 1.5);
    return {
      isDay: true,
      mode: 'livelab',
      intensity: Number(clamp(1.75 + irrNorm * 1.45, 1.5, 3.3).toFixed(3)),
      elevBlend: 0.85,
      position: [1.8, 3.8, 2.2]
    };
  }

  const uVal = Number(sunU) || 0;
  const gtVal = Math.max(0, Number(effectiveGT) || 0);
  if (uVal > 0.01 || gtVal > 50) {
    const uEff = Math.max(uVal, clamp(gtVal / 1000, 0.08, 1.0));
    return {
      isDay: true,
      mode: 'solar',
      intensity: Number(clamp(1.35 + uEff * 2.45, 1.25, 3.8).toFixed(3)),
      elevBlend: clamp(uEff * 2.1, 0, 1),
      position: null
    };
  }

  return {
    isDay: false,
    mode: 'night',
    intensity: 0.45,
    elevBlend: 0.2,
    position: [1.5, 2.4, 2.2]
  };
}

export class SunDome {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._canvasTextures = [];

    this._buildCompassRing();
    this._buildSunAndArc();
    this._lastArcKey = '';
  }

  _buildCompassRing() {
    this.compassGroup = new THREE.Group();
    this.group.add(this.compassGroup);

    // Subtle soft ambient occlusion contact shadow directly beneath collector/panel mount
    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = 128;
    aoCanvas.height = 128;
    const aoCtx = aoCanvas.getContext('2d');
    const aoG = aoCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
    aoG.addColorStop(0, 'rgba(15, 23, 42, 0.32)');
    aoG.addColorStop(0.6, 'rgba(15, 23, 42, 0.14)');
    aoG.addColorStop(1, 'rgba(15, 23, 42, 0)');
    aoCtx.fillStyle = aoG;
    aoCtx.fillRect(0, 0, 128, 128);
    const aoTex = new THREE.CanvasTexture(aoCanvas);
    this._canvasTextures.push(aoTex);
    this.aoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 2.3),
      new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        depthWrite: false
      })
    );
    this.aoMesh.rotation.x = -Math.PI / 2;
    this.aoMesh.position.y = 0.002;
    this.compassGroup.add(this.aoMesh);

    // Clean slender azimuth clearance compass ring flush with the ground
    const ringGeo = new THREE.RingGeometry(1.94, 1.97, 80);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd98245,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.005;
    this.compassGroup.add(ring);

    // ENU World Space: +X=East, -Z=North, +Z=South, -X=West
    const cardinals = [
      { label: 'N ش', pos: [0, 0.14, -2.28], color: '#fbbf24' },
      { label: 'S ج', pos: [0, 0.14, 2.28], color: '#fbbf24' },
      { label: 'E ق', pos: [2.28, 0.14, 0], color: '#e2e8f0' },
      { label: 'W غ', pos: [-2.28, 0.14, 0], color: '#e2e8f0' }
    ];
    for (const c of cardinals) {
      const sp = makeCardinalSprite(c.label, c.color);
      if (sp.material?.map) this._canvasTextures.push(sp.material.map);
      sp.position.set(...c.pos);
      this.compassGroup.add(sp);
    }
  }

  _buildSunAndArc() {
    this.arcGroup = new THREE.Group();
    this.group.add(this.arcGroup);

    // High-contrast layered radiant Sun orb (fog: false so it ALWAYS pops crisply against blue sky & desert haze!)
    const sunGeo = new THREE.SphereGeometry(0.21, 24, 24);
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6, fog: false });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);

    const innerGlowGeo = new THREE.SphereGeometry(0.32, 20, 20);
    this.innerGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff8c1a,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      fog: false
    });
    this.sunMesh.add(new THREE.Mesh(innerGlowGeo, this.innerGlowMat));

    const haloGeo = new THREE.SphereGeometry(0.50, 20, 20);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xea580c,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      fog: false
    });
    this.sunMesh.add(new THREE.Mesh(haloGeo, this.haloMat));
    this.arcGroup.add(this.sunMesh);

    // Decouple main DirectionalLight from arcGroup so hiding the sun arc never extinguishes 3D lighting
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 3.0);
    this.sunLight.castShadow = true;
    // Desktop High-Craft 2048x2048 soft shadows vs Mobile 512x512 smooth 60fps
    const shadowRes = typeof window !== 'undefined' && window.innerWidth < 768 ? 512 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 22;
    const d = 4.2;
    this._shadowExtent = d;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.014;
    this.sunLight.target.position.set(0, 0.3, 0);
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Dual-layer high-contrast astronomical solar trajectory (fog: false):
    // 1) Subtle dark-slate backing curve for visibility against bright clouds/sky
    this.arcBackGeo = new THREE.BufferGeometry();
    this.arcBackMat = new THREE.LineBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.34,
      fog: false
    });
    this.arcBackLine = new THREE.Line(this.arcBackGeo, this.arcBackMat);
    this.arcGroup.add(this.arcBackLine);

    // 2) Vivid copper-orange dashed astronomical arc strictly from computeSunEventsAndArc (E -> S -> W)
    this.arcGeo = new THREE.BufferGeometry();
    this.arcMat = new THREE.LineDashedMaterial({
      color: 0xff6b1a,
      dashSize: 0.17,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.96,
      fog: false
    });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcGroup.add(this.arcLine);

    // 3) Astronomical hourly trajectory beads along real daylight hours (sunrise -> solar noon -> sunset)
    this.maxHourBeads = 18;
    const beadGeo = new THREE.SphereGeometry(0.052, 8, 8);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0xff7a18,
      transparent: true,
      opacity: 0.92,
      fog: false
    });
    this.hourBeads = new THREE.InstancedMesh(beadGeo, beadMat, this.maxHourBeads);
    this.hourBeads.count = 0;
    this.arcGroup.add(this.hourBeads);
    this._beadDummy = new THREE.Object3D();

    this._warmSunColor = new THREE.Color(0xffb36b);
    this._noonSunColor = new THREE.Color(0xfff6e5);
  }

  markTexturesNeedsUpdate() {
    for (const tex of this._canvasTextures) {
      if (tex) tex.needsUpdate = true;
    }
  }

  update({
    lat = 32.852,
    lon = 13.2196,
    tzOffset = 2,
    dayOfYear = 172,
    civilHour = 12.2,
    liveLabActive = false,
    effectiveGT = 0,
    liveIrradiance = 850
  } = {}) {
    this.group.visible = true;
    this.sunLight.visible = true;
    this.arcGroup.visible = !liveLabActive;

    const pos = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });
    const lightState = computeSceneSunLightState({
      sunU: pos.U,
      effectiveGT,
      liveLabActive,
      liveIrradiance
    });

    if (!liveLabActive) {
      const arcKey = `${lat.toFixed(2)}_${lon.toFixed(2)}_${tzOffset}_${dayOfYear}`;
      if (arcKey !== this._lastArcKey) {
        this._lastArcKey = arcKey;
        const { arcPoints } = computeSunEventsAndArc({ lat, lon, tzOffset, dayOfYear });
        const pts = arcPoints.map((p) => {
          const w = enuToWorld(p.E, p.N, Math.max(0, p.U), DOME_RADIUS);
          return new THREE.Vector3(w.x, w.y + 0.14, w.z);
        });
        const backPts = pts.map((v) => new THREE.Vector3(v.x, v.y - 0.025, v.z));

        this.arcGeo.dispose();
        this.arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
        this.arcLine.geometry = this.arcGeo;
        this.arcLine.computeLineDistances();

        this.arcBackGeo.dispose();
        this.arcBackGeo = new THREE.BufferGeometry().setFromPoints(backPts);
        this.arcBackLine.geometry = this.arcBackGeo;

        // Place luminous hourly solar markers strictly at true whole civil hours (E -> S -> W)
        let beadIdx = 0;
        for (let h = 5; h <= 20 && beadIdx < this.maxHourBeads; h++) {
          const hp = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour: h });
          if (hp.U > 0.04) {
            const bw = enuToWorld(hp.E, hp.N, hp.U, DOME_RADIUS);
            this._beadDummy.position.set(bw.x, bw.y + 0.14, bw.z);
            const scale = h === 12 ? 1.35 : 0.95;
            this._beadDummy.scale.set(scale, scale, scale);
            this._beadDummy.updateMatrix();
            this.hourBeads.setMatrixAt(beadIdx++, this._beadDummy.matrix);
          }
        }
        this.hourBeads.count = beadIdx;
        this.hourBeads.instanceMatrix.needsUpdate = true;
      }

      this.sunMesh.visible = pos.U > 0.01;
      const w = enuToWorld(pos.E, pos.N, Math.max(0.02, pos.U), DOME_RADIUS);
      this.sunMesh.position.set(w.x, w.y + 0.14, w.z);

      if (lightState.position) {
        this.sunLight.position.set(...lightState.position);
      } else {
        // Strict astronomical shadow direction: light sits exactly on true sun ray from target
        const [lx, ly, lz] = computeExactSunLightPosition(pos, 0.3, 8.5);
        this.sunLight.position.set(lx, ly, lz);
      }
    } else if (lightState.position) {
      this.sunMesh.visible = false;
      this.sunLight.position.set(...lightState.position);
    }

    this.sunLight.color.lerpColors(this._warmSunColor, this._noonSunColor, lightState.elevBlend);
    this.sunLight.intensity = lightState.intensity;
  }
}

