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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural studio reflections for copper, anodized aluminum, and glass without HDR download
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.58;
    pmrem.dispose();

    // Soft ambient studio fill
    this.scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.55));
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-2.5, 3.0, -2.5);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 45);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 8.2;
    this.controls.maxPolarAngle = Math.PI * 0.485;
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
      if (moved > 7) return; // orbit drag, not tap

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
        this.onProbeSample?.({ active: true, u, v });
      }
    });
  }

  clearProbe() {
    this.probeActive = false;
    this.probeUV = null;
    this.probeLocalPoint = null;
    this.onProbeSample?.({ active: false });
  }

  /**
   * Moves camera smoothly to face the sunlit front side of the collector for any azimuth (NH/SH).
   */
  resetCameraToFront(azimuthDeg = 180) {
    const azRad = degToRad(azimuthDeg);
    // Collector front faces ENU azimuth (sin(az), 0, -cos(az)); add a slight 26 deg 3/4 view angle
    const viewAz = azRad + degToRad(26);
    const isMobile = this.width < 640;
    const dist = isMobile ? 4.35 : 3.05;
    const x = Math.sin(viewAz) * dist;
    const z = -Math.cos(viewAz) * dist;
    const y = isMobile ? 2.45 : 2.15;

    this.camera.position.set(x, y, z);
    this.controls.target.set(0, isMobile ? 0.58 : 0.80, 0);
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
      liveIrradiance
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
      dt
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

    // Return projected 2D screen coords for active thermal probe pin
    if (this.probeActive && this.probeLocalPoint) {
      const worldPt = this.collectorMesh.tiltPivot.localToWorld(
        this.probeLocalPoint.clone().add(new THREE.Vector3(0, this.collectorMesh.layers.absorber.position.y, 0))
      );
      worldPt.project(this.camera);
      const sx = (worldPt.x * 0.5 + 0.5) * this.width;
      const sy = (-worldPt.y * 0.5 + 0.5) * this.height;
      return {
        probeScreen: { x: sx, y: sy, visible: worldPt.z < 1 },
        probeUV: this.probeUV
      };
    }
    return { probeScreen: null, probeUV: null };
  }

  dispose() {
    this.ro.disconnect();
    this.controls.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
  }
}
