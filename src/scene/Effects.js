import * as THREE from 'three';
import { ABSORBER_L, ABSORBER_W, PANEL_L, PANEL_W } from './CollectorMesh.js';
import { RISER_COUNT } from '../physics/collector.js';
import { clamp } from '../physics/solar.js';

const PARTICLE_COUNT = 128;
const STEAM_COUNT = 42;
const WIND_LINES = 7;
const ARROW_COUNT = 9;

export class CollectorEffects {
  constructor(collectorMesh) {
    this.collectorMesh = collectorMesh;
    this.pipingLayer = collectorMesh.layers.piping;
    this.glazingLayer = collectorMesh.layers.glazing;
    this.tiltPivot = collectorMesh.tiltPivot;

    this._initFlowParticles();
    this._initSteamBubbles();
    this._initWindStreamlines();
    this._initLiveLabArrows();

    this.dummy = new THREE.Object3D();
    this.tempColor = new THREE.Color();
    this._cCold = new THREE.Color(0x38bdf8);
    this._cWarm = new THREE.Color(0xf59e0b);
    this._cHot = new THREE.Color(0xef4444);
  }

  _initFlowParticles() {
    const geo = new THREE.SphereGeometry(0.013, 10, 10);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.flowMesh = new THREE.InstancedMesh(geo, mat, PARTICLE_COUNT);
    this.flowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pipingLayer.add(this.flowMesh);

    this.particles = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const riserIdx = i % RISER_COUNT;
      this.particles.push({
        riserIdx,
        progress: (i / PARTICLE_COUNT + riserIdx * 0.13) % 1
      });
    }
  }

  _initSteamBubbles() {
    const geo = new THREE.SphereGeometry(0.022, 10, 10);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.72,
      roughness: 0.2
    });
    this.steamMesh = new THREE.InstancedMesh(geo, mat, STEAM_COUNT);
    this.steamMesh.visible = false;
    this.pipingLayer.add(this.steamMesh);

    this.steam = [];
    for (let i = 0; i < STEAM_COUNT; i++) {
      this.steam.push({
        life: (i / STEAM_COUNT) % 1,
        xJitter: ((i % 7) - 3) * 0.022,
        speed: 0.45 + (i % 5) * 0.1
      });
    }
  }

  _initWindStreamlines() {
    this.windGroup = new THREE.Group();
    this.tiltPivot.add(this.windGroup);
    this.windRibbons = [];

    const segGeo = new THREE.BoxGeometry(0.022, 0.008, 0.24);
    for (let i = 0; i < WIND_LINES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.35
      });
      const ribbon = new THREE.Mesh(segGeo, mat);
      const lane = ((i + 0.5) / WIND_LINES - 0.5) * (PANEL_L * 0.86);
      ribbon.position.set(0, 0.12 + (i % 2) * 0.05, lane);
      this.windGroup.add(ribbon);
      this.windRibbons.push({
        mesh: ribbon,
        phase: (i / WIND_LINES) * 2.0,
        lane
      });
    }
  }

  _initLiveLabArrows() {
    this.arrowsGroup = new THREE.Group();
    this.arrowsGroup.visible = false;
    this.tiltPivot.add(this.arrowsGroup);

    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xebb072,
      emissive: 0xd98245,
      emissiveIntensity: 0.35,
      metalness: 0.75,
      roughness: 0.25,
      transparent: true,
      opacity: 0.9
    });
    this.arrowMat = copperMat;

    const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.26, 12);
    const headGeo = new THREE.ConeGeometry(0.032, 0.085, 14);
    headGeo.rotateX(Math.PI); // point down (-Y)

    this.arrows = [];
    for (let ix = 0; ix < 3; ix++) {
      for (let iz = 0; iz < 3; iz++) {
        const g = new THREE.Group();
        const shaft = new THREE.Mesh(shaftGeo, copperMat);
        shaft.position.y = 0.16;
        const head = new THREE.Mesh(headGeo, copperMat);
        head.position.y = 0.0;
        g.add(shaft, head);

        const px = (ix - 1) * (PANEL_W * 0.34);
        const pz = (iz - 1) * (PANEL_L * 0.32);
        g.position.set(px, 0.55, pz);
        this.arrowsGroup.add(g);
        this.arrows.push({
          group: g,
          baseX: px,
          baseZ: pz,
          phase: (ix * 3 + iz) * 0.45
        });
      }
    }

    // Responsive overhead spotlight directed at collector glass during Live Lab
    this.liveSpot = new THREE.SpotLight(0xffdca8, 0, 6.0, Math.PI * 0.36, 0.55, 1.0);
    this.liveSpot.position.set(0, 2.2, 0.3);
    this.liveSpot.target.position.set(0, 0, 0);
    this.tiltPivot.add(this.liveSpot);
    this.tiltPivot.add(this.liveSpot.target);
  }

  update({ dt, elapsed, perf, faults, windSpeed, liveLabActive, liveIrradiance, explode }) {
    const weights = perf.flowWeights;
    const isPumpFail = !!faults.pumpFail;

    // 1. Fluid flow particles inside risers
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      const w = weights[p.riserIdx];
      const speed = isPumpFail ? 0 : clamp(w * 8 * 0.42, 0, 1.45);
      p.progress = (p.progress + speed * dt) % 1;

      const x = this.collectorMesh.riserXPositions[p.riserIdx];
      const z = (0.5 - p.progress) * (ABSORBER_L - 0.08);
      this.dummy.position.set(x, 0.017, z);
      const scale = w <= 1e-4 && !isPumpFail ? 0.55 : 1.0;
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.flowMesh.setMatrixAt(i, this.dummy.matrix);

      // Color gradient: cold blue -> amber -> hot red (zero per-frame allocations)
      const tempFactor = isPumpFail ? 1.0 : clamp(p.progress * (0.4 + perf.tOutlet / 110), 0, 1);
      if (tempFactor < 0.5) {
        this.tempColor.lerpColors(this._cCold, this._cWarm, tempFactor * 2);
      } else {
        this.tempColor.lerpColors(this._cWarm, this._cHot, (tempFactor - 0.5) * 2);
      }
      this.flowMesh.setColorAt(i, this.tempColor);
    }
    this.flowMesh.instanceMatrix.needsUpdate = true;
    if (this.flowMesh.instanceColor) this.flowMesh.instanceColor.needsUpdate = true;

    // 2. Boiling steam bubbles when pump stops under sun or temp >= 98C
    const boiling = perf.isBoiling && perf.gtTotal > 120;
    this.steamMesh.visible = boiling;
    if (boiling) {
      const outletX = faults.uConfig ? -ABSORBER_W / 2 - 0.1 : ABSORBER_W / 2 + 0.1;
      const outletZ = -ABSORBER_L / 2 + 0.03;
      for (let i = 0; i < STEAM_COUNT; i++) {
        const s = this.steam[i];
        s.life = (s.life + s.speed * dt) % 1;
        this.dummy.position.set(
          outletX + s.xJitter + Math.sin(elapsed * 4 + i) * 0.025,
          0.04 + s.life * 0.55,
          outletZ + Math.cos(elapsed * 3 + i) * 0.025
        );
        const sc = (1 - s.life * 0.45) * (0.6 + (i % 3) * 0.35);
        this.dummy.scale.setScalar(sc);
        this.dummy.updateMatrix();
        this.steamMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.steamMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. 3D wind streamlines above glass
    const windFactor = clamp((windSpeed - 1.2) / 10, 0, 1);
    this.windGroup.visible = windFactor > 0.05;
    if (this.windGroup.visible) {
      const glassOffset = this.glazingLayer.position.y;
      for (let i = 0; i < WIND_LINES; i++) {
        const r = this.windRibbons[i];
        r.phase = (r.phase + dt * (1.2 + windSpeed * 0.35)) % 2.4;
        const x = (r.phase / 2.4 - 0.5) * (PANEL_W * 1.45);
        r.mesh.position.set(x, glassOffset + 0.11 + (i % 2) * 0.045, r.lane);
        r.mesh.scale.x = 0.8 + windFactor * 1.8;
        r.mesh.material.opacity = clamp(0.15 + windFactor * 0.55, 0, 0.75);
      }
    }

    // 4. Live Lab copper irradiance arrows & spotlight (hidden in normal Sun Dome mode)
    this.arrowsGroup.visible = !!liveLabActive;
    if (liveLabActive) {
      const irrNorm = clamp(liveIrradiance / 1100, 0.06, 1.55);
      const glassTop = 0.12 + explode * 0.66;
      this.arrowMat.emissiveIntensity = 0.16 + irrNorm * 0.95;
      this.arrowMat.opacity = clamp(0.28 + irrNorm * 0.62, 0.25, 0.98);
      this.liveSpot.intensity = 1.2 + irrNorm * 14.5;

      for (const a of this.arrows) {
        const cycle = (elapsed * (0.65 + irrNorm * 0.95) + a.phase) % 1;
        a.group.position.set(a.baseX, glassTop + 0.44 - cycle * 0.34, a.baseZ);
        const s = 0.65 + Math.min(irrNorm, 1.45) * 0.44;
        a.group.scale.setScalar(s);
      }
    } else {
      this.liveSpot.intensity = 0;
    }
  }
}
