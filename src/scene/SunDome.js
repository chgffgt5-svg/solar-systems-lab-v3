import * as THREE from 'three';
import { computeSunEventsAndArc, computeSolarPosition, enuToWorld, clamp } from '../physics/solar.js';

const DOME_RADIUS = 3.9;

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

export class SunDome {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this._buildCompassRing();
    this._buildSunAndArc();
    this._lastArcKey = '';
  }

  _buildCompassRing() {
    // Subtle dark metallic studio platform + outer azimuth ring
    const floorGeo = new THREE.CylinderGeometry(3.5, 3.65, 0.04, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f151e,
      roughness: 0.85,
      metalness: 0.2
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.025;
    floor.receiveShadow = true;
    this.group.add(floor);

    const ringGeo = new THREE.RingGeometry(2.58, 2.61, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd98245,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.004;
    this.group.add(ring);

    // ENU World Space: +X=East, -Z=North, +Z=South, -X=West
    const cardinals = [
      { label: 'N ش', pos: [0, 0.08, -2.85], color: '#ebb072' },
      { label: 'S ج', pos: [0, 0.08, 2.85], color: '#ebb072' },
      { label: 'E ق', pos: [2.85, 0.08, 0], color: '#94a3b8' },
      { label: 'W غ', pos: [-2.85, 0.08, 0], color: '#94a3b8' }
    ];
    for (const c of cardinals) {
      const sp = makeCardinalSprite(c.label, c.color);
      sp.position.set(...c.pos);
      this.group.add(sp);
    }
  }

  _buildSunAndArc() {
    this.arcGroup = new THREE.Group();
    this.group.add(this.arcGroup);

    // Glowing sun sphere + soft halo
    const sunGeo = new THREE.SphereGeometry(0.18, 24, 24);
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);

    const haloGeo = new THREE.SphereGeometry(0.32, 24, 24);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.25,
      depthWrite: false
    });
    const halo = new THREE.Mesh(haloGeo, this.haloMat);
    this.sunMesh.add(halo);
    this.arcGroup.add(this.sunMesh);

    // Directional Sun Light casting real ground/collector shadows
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 12;
    const d = 2.4;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.arcGroup.add(this.sunLight);

    // Dotted golden sun path line
    this.arcGeo = new THREE.BufferGeometry();
    this.arcMat = new THREE.LineDashedMaterial({
      color: 0xebb072,
      dashSize: 0.14,
      gapSize: 0.1,
      transparent: true,
      opacity: 0.68
    });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcGroup.add(this.arcLine);

    // Ray vector indicator from sun toward collector center
    this.rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0.88, 0)
    ]);
    this.rayMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.35
    });
    this.rayLine = new THREE.Line(this.rayGeo, this.rayMat);
    this.arcGroup.add(this.rayLine);
  }

  update({ lat, lon, tzOffset, dayOfYear, civilHour, liveLabActive }) {
    // Strictly hide Sun & Sun Arc in Live Lab mode
    this.arcGroup.visible = !liveLabActive;
    if (liveLabActive) return;

    const arcKey = `${lat.toFixed(2)}_${lon.toFixed(2)}_${tzOffset}_${dayOfYear}`;
    if (arcKey !== this._lastArcKey) {
      this._lastArcKey = arcKey;
      const { arcPoints } = computeSunEventsAndArc({ lat, lon, tzOffset, dayOfYear });
      const pts = arcPoints.map((p) => {
        const w = enuToWorld(p.E, p.N, Math.max(0, p.U), DOME_RADIUS);
        return new THREE.Vector3(w.x, w.y + 0.15, w.z);
      });
      this.arcGeo.setFromPoints(pts);
      this.arcLine.computeLineDistances();
    }

    const pos = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });
    const isDay = pos.U > 0.01;
    this.sunMesh.visible = isDay;
    this.rayLine.visible = isDay;

    const w = enuToWorld(pos.E, pos.N, Math.max(0.02, pos.U), DOME_RADIUS);
    this.sunMesh.position.set(w.x, w.y + 0.15, w.z);

    if (isDay) {
      this.sunLight.position.set(w.x * 1.4, Math.max(0.6, w.y * 1.4 + 0.3), w.z * 1.4);
      this.sunLight.intensity = clamp(1.2 + pos.U * 2.4, 0.4, 3.6);
      const rPos = this.rayGeo.attributes.position;
      rPos.setXYZ(0, w.x, w.y + 0.15, w.z);
      rPos.setXYZ(1, 0, 0.88, 0);
      rPos.needsUpdate = true;
    } else {
      this.sunLight.intensity = 0.15;
    }
  }
}
