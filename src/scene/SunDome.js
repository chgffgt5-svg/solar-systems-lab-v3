import * as THREE from 'three';
import { computeSunEventsAndArc, computeSolarPosition, enuToWorld, clamp } from '../physics/solar.js';

export const DOME_RADIUS = 3.9;

function makeCardinalSprite(text, color = '#94a3b8') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 30px "IBM Plex Sans Arabic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 32);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.55, 0.275, 1);
  return sprite;
}

function makeStudioFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  g.addColorStop(0, '#101620');
  g.addColorStop(0.55, '#0b1018');
  g.addColorStop(1, '#070a10');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle concentric brushed floor rings
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let r = 28; r < 124; r += 22) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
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
    // Refined obsidian studio pedestal with soft radial finish
    const floorTex = makeStudioFloorTexture();
    this._canvasTextures.push(floorTex);
    const floorGeo = new THREE.CylinderGeometry(3.65, 3.8, 0.05, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.9,
      metalness: 0.1
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.028;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Subtle soft ambient occlusion disc directly beneath collector stand
    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = 128;
    aoCanvas.height = 128;
    const aoCtx = aoCanvas.getContext('2d');
    const aoG = aoCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
    aoG.addColorStop(0, 'rgba(0,0,0,0.68)');
    aoG.addColorStop(0.65, 'rgba(0,0,0,0.28)');
    aoG.addColorStop(1, 'rgba(0,0,0,0)');
    aoCtx.fillStyle = aoG;
    aoCtx.fillRect(0, 0, 128, 128);
    const aoTex = new THREE.CanvasTexture(aoCanvas);
    this._canvasTextures.push(aoTex);
    const aoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 2.35),
      new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        depthWrite: false
      })
    );
    aoMesh.rotation.x = -Math.PI / 2;
    aoMesh.position.y = 0.002;
    this.group.add(aoMesh);

    // Subtle outer azimuth ring
    const ringGeo = new THREE.RingGeometry(2.62, 2.65, 80);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd98245,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.004;
    this.group.add(ring);

    // ENU World Space: +X=East, -Z=North, +Z=South, -X=West
    const cardinals = [
      { label: 'N ش', pos: [0, 0.08, -2.92], color: '#ebb072' },
      { label: 'S ج', pos: [0, 0.08, 2.92], color: '#ebb072' },
      { label: 'E ق', pos: [2.92, 0.08, 0], color: '#94a3b8' },
      { label: 'W غ', pos: [-2.92, 0.08, 0], color: '#94a3b8' }
    ];
    for (const c of cardinals) {
      const sp = makeCardinalSprite(c.label, c.color);
      if (sp.material?.map) this._canvasTextures.push(sp.material.map);
      sp.position.set(...c.pos);
      this.group.add(sp);
    }
  }

  _buildSunAndArc() {
    this.arcGroup = new THREE.Group();
    this.group.add(this.arcGroup);

    // Layered glowing Sun sphere + soft warm corona
    const sunGeo = new THREE.SphereGeometry(0.19, 24, 24);
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);

    const haloGeo = new THREE.SphereGeometry(0.36, 20, 20);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false
    });
    this.sunMesh.add(new THREE.Mesh(haloGeo, this.haloMat));
    this.arcGroup.add(this.sunMesh);

    // Decouple main DirectionalLight from arcGroup so hiding the sun arc never extinguishes 3D lighting
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 3.0);
    this.sunLight.castShadow = true;
    const shadowRes = typeof window !== 'undefined' && window.innerWidth < 768 ? 512 : 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 14;
    const d = 2.6;
    this._shadowExtent = d;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.015;
    this.sunLight.target.position.set(0, 0.3, 0);
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Clean pure dotted golden sun trajectory arc
    this.arcGeo = new THREE.BufferGeometry();
    this.arcMat = new THREE.LineDashedMaterial({
      color: 0xebb072,
      dashSize: 0.14,
      gapSize: 0.09,
      transparent: true,
      opacity: 0.72
    });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcGroup.add(this.arcLine);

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
        this.arcGeo.dispose();
        this.arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
        this.arcLine.geometry = this.arcGeo;
        this.arcLine.computeLineDistances();
      }

      this.sunMesh.visible = pos.U > 0.01;
      const w = enuToWorld(pos.E, pos.N, Math.max(0.02, pos.U), DOME_RADIUS);
      this.sunMesh.position.set(w.x, w.y + 0.14, w.z);

      if (lightState.position) {
        this.sunLight.position.set(...lightState.position);
      } else {
        this.sunLight.position.set(w.x * 1.4, Math.max(0.8, w.y * 1.4 + 0.4), w.z * 1.4);
      }
    } else if (lightState.position) {
      this.sunMesh.visible = false;
      this.sunLight.position.set(...lightState.position);
    }

    this.sunLight.color.lerpColors(this._warmSunColor, this._noonSunColor, lightState.elevBlend);
    this.sunLight.intensity = lightState.intensity;
  }
}

