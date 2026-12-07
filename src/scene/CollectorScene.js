import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CollectorMesh, ABSORBER_W, ABSORBER_L, PIVOT_Y } from './CollectorMesh.js';
import { CollectorEffects } from './Effects.js';
import { SunDome } from './SunDome.js';
import { degToRad, clamp } from '../physics/solar.js';

export class CollectorScene {
  constructor(containerEl, onProbeSample) {
    this.container = containerEl;
    this.onProbeSample = onProbeSample;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: true
    });
    const maxDpr = typeof window !== 'undefined' && window.innerWidth < 768 ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // High-craft procedural studio reflections for copper, anodized aluminum, and tempered glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.035);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.78;
    pmrem.dispose();

    // Layered architectural studio lighting
    this.scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.62));
    const coolRim = new THREE.DirectionalLight(0x93c5fd, 0.8);
    coolRim.position.set(-3.2, 3.6, -2.8);
    this.scene.add(coolRim);

    const warmBounce = new THREE.PointLight(0xd98245, 0.55, 8);
    warmBounce.position.set(1.8, 0.6, 2.2);
    this.scene.add(warmBounce);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.08, 120);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enableZoom = true;
    this.controls.zoomSpeed = 1.45;
    this.controls.rotateSpeed = 0.85;
    this.controls.panSpeed = 0.85;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 24.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, PIVOT_Y, 0);

    this.collectorMesh = new CollectorMesh();
    this.scene.add(this.collectorMesh.root);

    this.effects = new CollectorEffects(this.collectorMesh);
    this.sunDome = new SunDome(this.scene);

    // Raycaster for Touch Thermal Probe
    this.raycaster = new THREE.Raycaster();
    this.probeActive = false;
    this.probeLocalPoint = null;
    this.probeUV = null;

    this._setupResize();
    this._setupProbePointer();
    this.resetCameraToFront(180);
  }

  _setupResize() {
    const updateSize = () => {
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.width = w;
      this.height = h;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    updateSize();
    this.ro = new ResizeObserver(updateSize);
    this.ro.observe(this.container);
  }

  _setupProbePointer() {
    const dom = this.renderer.domElement;
    let downX = 0;
    let downY = 0;

    dom.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });

    dom.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 7) return;

      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );

      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects(this.collectorMesh.getLocalPickTargets(), false);
      if (hits.length > 0) {
        const hit = hits[0];
        const local = this.collectorMesh.tiltPivot.worldToLocal(hit.point.clone());
        const u = clamp(local.x / ABSORBER_W + 0.5, 0, 1);
        const v = clamp(0.5 - local.z / ABSORBER_L, 0, 1);
        this.probeActive = true;
        this.probeUV = { u, v };
        this.probeLocalPoint = local;
        this.probeHitName = hit.object?.name || null;
        this.onProbeSample?.({ active: true, u, v, hitObjectName: this.probeHitName });
      }
    });
  }

  clearProbe() {
    this.probeActive = false;
    this.probeUV = null;
    this.probeLocalPoint = null;
    this.probeHitName = null;
    this.onProbeSample?.({ active: false });
  }

  /**
   * Smoothly zooms camera in (< 1) or out (> 1) while preserving look direction & bounds.
   */
  zoomBy(scaleFactor) {
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const curLen = offset.length();
    const nextLen = clamp(curLen * scaleFactor, this.controls.minDistance, this.controls.maxDistance);
    offset.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  /**
   * Moves camera smoothly to face the sunlit front side of the collector,
   * automatically adapting to split-viewport height or portrait mobile width.
   */
  resetCameraToFront(azimuthDeg = 180) {
    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(26);
    const aspect = this.width / Math.max(1, this.height);

    let dist = 3.05;
    let y = 2.15;
    let targetY = 0.8;

    if (aspect < 0.72) {
      // Portrait full-screen mobile
      dist = 4.35;
      y = 2.45;
      targetY = 0.58;
    } else if (this.height < 480) {
      // Compact mobile split-stage upper half — keep collector dead-center in upper strip!
      dist = 3.25;
      y = 2.05;
      targetY = 0.84;
    }

    const x = Math.sin(viewAz) * dist;
    const z = -Math.cos(viewAz) * dist;
    this.camera.position.set(x, y, z);
    this.controls.target.set(0, targetY, 0);
    this.controls.update();
  }

  /**
   * Zooms out smoothly to frame the entire 3D collector + complete sunrise-to-sunset golden Sun Arc.
   */
  fitFullSunArc(azimuthDeg = 180) {
    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(24);
    const aspect = this.width / Math.max(1, this.height);
    const dist = aspect < 0.75 ? 17.4 : aspect < 1.1 ? 12.6 : 10.2;
    const y = aspect < 0.75 ? 6.5 : 4.7;

    this.camera.position.set(Math.sin(viewAz) * dist, y, -Math.cos(viewAz) * dist);
    this.controls.target.set(0, 1.35, 0);
    this.controls.update();
  }

  renderFrame(state) {
    const {
      dt,
      elapsed,
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour,
      tiltDeg,
      azimuthDeg,
      solver,
      perf,
      faults,
      params,
      glassOpacity,
      explode,
      flirEnabled,
      flirSplit,
      liveLabActive,
      liveIrradiance,
      thermalDirty = true
    } = state;

    this.collectorMesh.setOrientation(tiltDeg, azimuthDeg);

    const dpr = this.renderer.getPixelRatio();
    this.collectorMesh.updateFromSimulation({
      solver,
      faults,
      glassOpacity,
      explode,
      flirEnabled,
      flirSplit,
      viewportWidth: this.width * dpr,
      viewportHeight: this.height * dpr,
      dt,
      thermalDirty
    });

    this.effects.update({
      dt,
      elapsed,
      perf,
      faults,
      windSpeed: params.windSpeed,
      liveLabActive,
      liveIrradiance,
      explode
    });

    this.sunDome.update({
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour,
      liveLabActive
    });

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    // Return projected 2D screen coords relative to viewport container rect
    if (this.probeActive && this.probeLocalPoint) {
      const layerY =
        this.probeHitName && this.probeHitName.startsWith('riser_')
          ? this.collectorMesh.layers.piping.position.y
          : this.collectorMesh.layers.absorber.position.y;
      const worldPt = this.collectorMesh.tiltPivot.localToWorld(
        this.probeLocalPoint.clone().add(new THREE.Vector3(0, layerY, 0))
      );
      worldPt.project(this.camera);
      const rect = this.renderer.domElement.getBoundingClientRect();
      const sx = rect.left + (worldPt.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-worldPt.y * 0.5 + 0.5) * rect.height;
      return {
        probeScreen: { x: sx, y: sy, visible: worldPt.z < 1 },
        probeUV: this.probeUV,
        probeHitName: this.probeHitName
      };
    }
    return { probeScreen: null, probeUV: null, probeHitName: null };
  }

  dispose() {
    this.ro.disconnect();
    this.controls.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
  }
}
