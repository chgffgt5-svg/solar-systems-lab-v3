import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CollectorMesh, ABSORBER_W, ABSORBER_L, PIVOT_Y } from './CollectorMesh.js';
import { ConcentratorMesh } from './ConcentratorMesh.js';
import { PvMesh } from './PvMesh.js';
import { ShadingStudioMesh } from './ShadingStudioMesh.js';
import { CollectorEffects } from './Effects.js';
import { SunDome } from './SunDome.js';
import { degToRad, clamp } from '../physics/solar.js';

export class CollectorScene {
  constructor(containerEl, onProbeSample) {
    this.container = containerEl;
    this.onProbeSample = onProbeSample;
    this.activeSystem = 'flatplate'; // 'flatplate' | 'concentrator' | 'pv'
    this.shadingMode = false;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: true
    });
    const gl = this.renderer.getContext();
    const dbg = gl?.getExtension?.('WEBGL_debug_renderer_info');
    const glRendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    this.isSoftwareWebGL = /swiftshader|llvmpipe|software|mesa offscreen/i.test(glRendererStr);
    if (this.isSoftwareWebGL && typeof document !== 'undefined') {
      document.documentElement.classList.add('software-webgl');
    }

    const maxDpr = this.isSoftwareWebGL ? 1 : (typeof window !== 'undefined' && window.innerWidth < 768 ? 1.5 : 2);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.isSoftwareWebGL ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this._lastShadowKey = '';
    this._sceneDirty = true;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // High-craft procedural studio reflections for copper, silvered parabolic mirror, anodized aluminum, and tempered glass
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
    this.controls.addEventListener('change', () => {
      this._sceneDirty = true;
    });

    // Pre-mount all 3 physical 3D rigs + lightweight Shading Studio rig for 0ms switching
    this.collectorMesh = new CollectorMesh();
    this.scene.add(this.collectorMesh.root);

    this.concentratorMesh = new ConcentratorMesh();
    this.concentratorMesh.root.visible = false;
    this.scene.add(this.concentratorMesh.root);

    this.pvMesh = new PvMesh();
    this.pvMesh.root.visible = false;
    this.scene.add(this.pvMesh.root);

    this.shadingMesh = new ShadingStudioMesh();
    this.shadingMesh.root.visible = false;
    this.scene.add(this.shadingMesh.root);

    this.effects = new CollectorEffects(this.collectorMesh);
    this.sunDome = new SunDome(this.scene);
    if (this.isSoftwareWebGL) {
      this.sunDome.sunLight.shadow.mapSize.set(256, 256);
    }

    // Raycaster for Touch Thermal Probe & interactive PV cell tap
    this.raycaster = new THREE.Raycaster();
    this.probeActive = false;
    this.probeLocalPoint = null;
    this.probeUV = null;
    this.probeHitName = null;

    this._setupResize();
    this._setupProbePointer();
    this.resetCameraToFront(180);
  }

  _syncRigVisibility() {
    this.collectorMesh.root.visible = !this.shadingMode && this.activeSystem === 'flatplate';
    this.concentratorMesh.root.visible = !this.shadingMode && this.activeSystem === 'concentrator';
    this.pvMesh.root.visible = !this.shadingMode && this.activeSystem === 'pv';
    this.shadingMesh.root.visible = this.shadingMode;
    const targetExtent = this.shadingMode ? 5.2 : 2.6;
    if (this.sunDome._shadowExtent !== targetExtent) {
      this.sunDome._shadowExtent = targetExtent;
      const cam = this.sunDome.sunLight.shadow.camera;
      cam.left = -targetExtent;
      cam.right = targetExtent;
      cam.top = targetExtent;
      cam.bottom = -targetExtent;
      cam.updateProjectionMatrix();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this._sceneDirty = true;
  }

  setActiveSystem(systemId) {
    if (this.activeSystem === systemId && !this.shadingMode) return;
    this.activeSystem = systemId;
    this._syncRigVisibility();
    this.clearProbe();
  }

  setShadingMode(enabled) {
    if (this.shadingMode === enabled) return;
    this.shadingMode = !!enabled;
    this._syncRigVisibility();
    this.clearProbe();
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
      this._sceneDirty = true;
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

      if (this.activeSystem === 'flatplate') {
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
          this.onProbeSample?.({ active: true, system: 'flatplate', u, v, hitObjectName: this.probeHitName });
        }
      } else if (this.activeSystem === 'concentrator') {
        const hits = this.raycaster.intersectObjects(this.concentratorMesh.getPickTargets(), false);
        if (hits.length > 0) {
          const mapped = this.concentratorMesh.mapHitToProbe(hits[0]);
          this.probeActive = true;
          this.probeUV = { u: mapped.u, v: mapped.v };
          this.probeLocalPoint = mapped.localPoint;
          this.probeHitName = mapped.hitObjectName;
          this.onProbeSample?.({
            active: true,
            system: 'concentrator',
            u: mapped.u,
            v: mapped.v,
            hitObjectName: mapped.hitObjectName
          });
        }
      } else if (this.activeSystem === 'pv') {
        const hits = this.raycaster.intersectObjects(this.pvMesh.getPickTargets(), false);
        if (hits.length > 0) {
          const mapped = this.pvMesh.mapHitToProbe(hits[0]);
          this.probeActive = true;
          this.probeUV = { u: mapped.u, v: mapped.v };
          this.probeLocalPoint = mapped.localPoint;
          this.probeHitName = mapped.hitObjectName;
          this.onProbeSample?.({
            active: true,
            system: 'pv',
            u: mapped.u,
            v: mapped.v,
            hitObjectName: mapped.hitObjectName
          });
        }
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

  zoomBy(scaleFactor) {
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const curLen = offset.length();
    const nextLen = clamp(curLen * scaleFactor, this.controls.minDistance, this.controls.maxDistance);
    offset.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this._sceneDirty = true;
  }

  resetCameraToFront(azimuthDeg = 180) {
    const aspect = this.width / Math.max(1, this.height);
    this._sceneDirty = true;

    if (this.shadingMode) {
      // Architectural elevated 3/4 rooftop view showcasing all 3 rows, shadows & optional obstacle
      const dist = aspect < 0.72 ? 9.8 : this.height < 480 ? 7.6 : 7.8;
      const y = aspect < 0.72 ? 6.2 : 5.0;
      const viewAz = degToRad(azimuthDeg) + degToRad(42);
      const shift = aspect > 1.25 ? 0.9 : 0; // shift target toward camera-right so rooftop + obstacle sit left of desktop sheet
      const rx = -Math.cos(viewAz) * shift;
      const rz = -Math.sin(viewAz) * shift;
      this.camera.position.set(Math.sin(viewAz) * dist + rx, y, -Math.cos(viewAz) * dist + rz);
      this.controls.target.set(rx, 0.35, rz);
      this.controls.update();
      return;
    }

    if (this.activeSystem === 'concentrator') {
      // Classic 3/4 view showcasing parabolic mirror curvature, focal tube, and reflected golden rays
      const dist = aspect < 0.72 ? 4.85 : this.height < 480 ? 3.7 : 3.55;
      const y = aspect < 0.72 ? 2.65 : 2.2;
      const targetY = aspect < 0.72 ? 0.78 : 0.96;
      const viewAz = degToRad(142);
      this.camera.position.set(Math.sin(viewAz) * dist, y, -Math.cos(viewAz) * dist);
      this.controls.target.set(0, targetY, 0);
      this.controls.update();
      return;
    }

    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(26);

    let dist = 3.05;
    let y = 2.15;
    let targetY = 0.8;

    if (aspect < 0.72) {
      dist = 4.35;
      y = 2.45;
      targetY = 0.58;
    } else if (this.height < 480) {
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

  fitFullSunArc(azimuthDeg = 180) {
    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(24);
    const aspect = this.width / Math.max(1, this.height);
    const dist = aspect < 0.75 ? 17.4 : aspect < 1.1 ? 12.6 : 10.2;
    const y = aspect < 0.75 ? 6.5 : 4.7;

    this.camera.position.set(Math.sin(viewAz) * dist, y, -Math.cos(viewAz) * dist);
    this.controls.target.set(0, 1.35, 0);
    this.controls.update();
    this._sceneDirty = true;
  }

  renderFrame(state) {
    const {
      activeSystem = 'flatplate',
      shadingMode = false,
      shadingCfg = null,
      instantShading = null,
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
      ptcSolver,
      ptcPerf,
      ptcFaults,
      pvSolver,
      pvPerf,
      pvFaults,
      glassOpacity,
      explode,
      flirEnabled,
      flirSplit,
      liveLabActive,
      liveIrradiance,
      thermalDirty = true
    } = state;

    if (this.shadingMode !== shadingMode) {
      this.setShadingMode(shadingMode);
    }
    if (this.activeSystem !== activeSystem) {
      this.setActiveSystem(activeSystem);
    }

    const dpr = this.renderer.getPixelRatio();
    const vpW = this.width * dpr;
    const vpH = this.height * dpr;

    if (shadingMode && shadingCfg) {
      this.shadingMesh.updateFromStudio({
        tiltDeg,
        azimuthDeg,
        cfg: shadingCfg,
        instantShading,
        baseSystem: activeSystem
      });
    } else if (activeSystem === 'flatplate') {
      this.collectorMesh.setOrientation(tiltDeg, azimuthDeg);
      this.collectorMesh.updateFromSimulation({
        solver,
        faults,
        glassOpacity,
        explode,
        flirEnabled,
        flirSplit,
        viewportWidth: vpW,
        viewportHeight: vpH,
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
    } else if (activeSystem === 'concentrator' && ptcPerf && ptcSolver) {
      this.concentratorMesh.setTracking(
        ptcPerf.appliedTrackingDeg,
        ptcPerf.trackingErrorDeg,
        ptcPerf.dniEff,
        !!ptcFaults?.mirrorDust
      );
      this.concentratorMesh.setExplode(explode);
      this.concentratorMesh.setGlassOpacity(glassOpacity);
      this.concentratorMesh.setFlir(flirEnabled, flirSplit, vpW, vpH);
      if (thermalDirty) {
        this.concentratorMesh.updateThermalTexture(ptcSolver.gpuData);
      }
      this.concentratorMesh.updateEffects(dt, ptcPerf);
    } else if (activeSystem === 'pv' && pvPerf && pvSolver) {
      this.pvMesh.setOrientation(tiltDeg, azimuthDeg);
      this.pvMesh.setExplode(explode);
      this.pvMesh.setGlassOpacity(glassOpacity);
      this.pvMesh.setFlir(flirEnabled, flirSplit, vpW, vpH);
      if (thermalDirty) {
        this.pvMesh.updateThermalTexture(pvSolver.gpuData);
      }
      this.pvMesh.updateStateVisuals(dt, pvPerf, pvFaults);
    }

    this.sunDome.update({
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour,
      liveLabActive
    });

    const shadowKey = [
      activeSystem,
      shadingMode ? 1 : 0,
      lat.toFixed(1),
      dayOfYear,
      this.isSoftwareWebGL ? (Math.round(civilHour * 4) / 4).toFixed(2) : civilHour.toFixed(2),
      tiltDeg.toFixed(1),
      azimuthDeg.toFixed(1),
      explode.toFixed(2),
      shadingMode && shadingCfg
        ? `${shadingCfg.pitchM}|${shadingCfg.orientationMode}|${shadingCfg.obstacleType}|${shadingCfg.obstacleHeightM}|${shadingCfg.obstacleDistM}|${shadingCfg.obstacleAzDeg}|${shadingCfg.obstacleWidthM}`
        : ''
    ].join('|');
    if (shadowKey !== this._lastShadowKey) {
      this._lastShadowKey = shadowKey;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    // Project active 3D probe anchor to screen coordinates
    if (this.probeActive && this.probeLocalPoint) {
      let worldPt;
      if (activeSystem === 'flatplate') {
        const layerY =
          this.probeHitName && this.probeHitName.startsWith('riser_')
            ? this.collectorMesh.layers.piping.position.y
            : this.collectorMesh.layers.absorber.position.y;
        worldPt = this.collectorMesh.tiltPivot.localToWorld(
          this.probeLocalPoint.clone().add(new THREE.Vector3(0, layerY, 0))
        );
      } else if (activeSystem === 'concentrator') {
        let extraY = 0;
        if (this.probeHitName === 'ptc_absorber') extraY = this.concentratorMesh.absorberGroup.position.y;
        else if (this.probeHitName === 'ptc_glass_envelope') extraY = this.concentratorMesh.glassGroup.position.y;
        worldPt = this.concentratorMesh.trackPivot.localToWorld(
          this.probeLocalPoint.clone().add(new THREE.Vector3(0, extraY, 0))
        );
      } else {
        worldPt = this.pvMesh.tiltPivot.localToWorld(this.probeLocalPoint.clone());
      }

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
