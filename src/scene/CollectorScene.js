import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CollectorMesh, ABSORBER_W, ABSORBER_L, PIVOT_Y } from './CollectorMesh.js';
import { ConcentratorMesh } from './ConcentratorMesh.js';
import { PvMesh } from './PvMesh.js';
import { ShadingStudioMesh } from './ShadingStudioMesh.js';
import { CollectorEffects } from './Effects.js';
import { SunDome } from './SunDome.js';
import { EnvironmentStage } from './EnvironmentStage.js';
import { degToRad, clamp, computeSolarPosition } from '../physics/solar.js';

export const STUDIO_LIGHT_DEFAULTS = {
  toneMappingExposure: 1.06,
  environmentIntensity: 0.84,
  hemiIntensity: 0.72,
  ambientIntensity: 0.24,
  coolRimIntensity: 0.75,
  warmBounceIntensity: 0.32
};

export const CAMERA_ZOOM_SPECS = {
  minDistance: 1.6,
  maxDistance: 22.0,
  shadingMaxDistance: 24.0,
  defaultDesktopDist: 10.6,
  defaultMobileDist: 12.6,
  defaultLandscapeMobileDist: 9.0
};

export class CollectorScene {
  constructor(containerEl, onProbeSample) {
    this.container = containerEl;
    this.onProbeSample = onProbeSample;
    this.activeSystem = 'flatplate'; // 'flatplate' | 'concentrator' | 'pv'
    this.shadingMode = false;
    this._contextLost = false;
    this._lastSunArgs = {
      lat: 32.852,
      lon: 13.2196,
      tzOffset: 2,
      dayOfYear: 172,
      civilHour: 12.2,
      liveLabActive: false,
      effectiveGT: 800,
      liveIrradiance: 850
    };

    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !isMobileViewport,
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

    const maxDpr = this.isSoftwareWebGL ? 1 : (isMobileViewport ? 1.5 : 2.0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = STUDIO_LIGHT_DEFAULTS.toneMappingExposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.isSoftwareWebGL
      ? THREE.BasicShadowMap
      : isMobileViewport
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this._lastShadowKey = '';
    this._sceneDirty = true;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // High-craft procedural studio reflections for copper, silvered parabolic mirror, anodized aluminum, and tempered glass
    this.envRT = null;
    this.rebuildEnvironment();

    // Layered architectural studio lighting stored explicitly so context/visibility recovery restores every channel
    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, STUDIO_LIGHT_DEFAULTS.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xdbeafe, STUDIO_LIGHT_DEFAULTS.ambientIntensity);
    this.scene.add(this.ambientLight);

    this.coolRim = new THREE.DirectionalLight(0x93c5fd, STUDIO_LIGHT_DEFAULTS.coolRimIntensity);
    this.coolRim.position.set(-3.2, 3.6, -2.8);
    this.scene.add(this.coolRim);

    this.warmBounce = new THREE.PointLight(0xfff4e4, STUDIO_LIGHT_DEFAULTS.warmBounceIntensity, 8);
    this.warmBounce.position.set(1.8, 0.6, 2.2);
    this.scene.add(this.warmBounce);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.08, 120);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enableZoom = true;
    this.controls.zoomSpeed = 1.35;
    this.controls.rotateSpeed = 0.85;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = CAMERA_ZOOM_SPECS.minDistance;
    this.controls.maxDistance = CAMERA_ZOOM_SPECS.maxDistance;
    this.controls.maxPolarAngle = Math.PI * 0.472;
    this.controls.target.set(0, PIVOT_Y, 0);
    this.controls.addEventListener('change', () => {
      if (this.controls.target.y < 0.18) this.controls.target.y = 0.18;
      if (this.controls.target.y > 4.5) this.controls.target.y = 4.5;
      if (this.camera.position.y < 0.28) this.camera.position.y = 0.28;
      this._sceneDirty = true;
    });

    // Open continuous 3D environments (PV terrace / PTC desert / FPC terracotta) + atmospheric horizon fog
    this.environmentStage = new EnvironmentStage(this.scene);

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
    this._setupContextLifecycle();
    this.resetCameraToFront(180);
  }

  rebuildEnvironment() {
    try {
      if (this.envRT) {
        this.envRT.dispose();
        this.envRT = null;
      }
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.035);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = STUDIO_LIGHT_DEFAULTS.environmentIntensity;
      pmrem.dispose();
    } catch {
      this.scene.environmentIntensity = STUDIO_LIGHT_DEFAULTS.environmentIntensity;
    }
  }

  _markAllSceneMaterialsAndTexturesDirty() {
    this.sunDome?.markTexturesNeedsUpdate?.();
    this.environmentStage?.markTexturesNeedsUpdate?.();
    if (this.collectorMesh?.thermalTexture) this.collectorMesh.thermalTexture.needsUpdate = true;
    if (this.concentratorMesh?.thermalTex) this.concentratorMesh.thermalTex.needsUpdate = true;
    if (this.pvMesh?.thermalTex) this.pvMesh.thermalTex.needsUpdate = true;
    if (this.pvMesh?.shadeTex) this.pvMesh.shadeTex.needsUpdate = true;

    const texKeys = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'alphaMap'];
    this.scene.traverse((obj) => {
      if (!obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of texKeys) {
          if (m[k]) m[k].needsUpdate = true;
        }
        m.needsUpdate = true;
      }
    });
  }

  restoreLightingAndMaterials(lightState = null, { rebuildEnv = false } = {}) {
    if (this._contextLost) return false;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
    const maxDpr = this.isSoftwareWebGL ? 1 : (isMobileViewport ? 1.5 : 2.0);
    if (typeof window !== 'undefined') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = STUDIO_LIGHT_DEFAULTS.toneMappingExposure;

    if (rebuildEnv || !this.envRT || !this.scene.environment) {
      this.rebuildEnvironment();
    } else {
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = STUDIO_LIGHT_DEFAULTS.environmentIntensity;
    }

    if (this.hemiLight) {
      this.hemiLight.visible = true;
      this.hemiLight.intensity = STUDIO_LIGHT_DEFAULTS.hemiIntensity;
    }
    if (this.ambientLight) {
      this.ambientLight.visible = true;
      this.ambientLight.intensity = STUDIO_LIGHT_DEFAULTS.ambientIntensity;
    }
    if (this.coolRim) {
      this.coolRim.visible = true;
      this.coolRim.intensity = STUDIO_LIGHT_DEFAULTS.coolRimIntensity;
    }
    if (this.warmBounce) {
      this.warmBounce.visible = true;
      this.warmBounce.intensity = STUDIO_LIGHT_DEFAULTS.warmBounceIntensity;
    }

    const sunArgs = lightState || this._lastSunArgs;
    if (sunArgs) {
      this._lastSunArgs = { ...this._lastSunArgs, ...sunArgs };
      this.sunDome.update(this._lastSunArgs);
      if (this.environmentStage) {
        const pos = computeSolarPosition({
          lat: this._lastSunArgs.lat,
          lon: this._lastSunArgs.lon,
          tzOffset: this._lastSunArgs.tzOffset,
          dayOfYear: this._lastSunArgs.dayOfYear,
          civilHour: this._lastSunArgs.civilHour
        });
        this.environmentStage.updateAtmosphere({
          system: this.activeSystem,
          shadingMode: this.shadingMode,
          sunU: pos.U,
          effectiveGT: this._lastSunArgs.effectiveGT,
          liveLabActive: this._lastSunArgs.liveLabActive,
          hemiLight: this.hemiLight
        });
      }
    }

    this._lastShadowKey = '';
    this.renderer.shadowMap.needsUpdate = true;
    this._sceneDirty = true;
    return true;
  }

  _setupContextLifecycle() {
    const dom = this.renderer.domElement;
    this._onContextLost = (e) => {
      e.preventDefault();
      this._contextLost = true;
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      this.rebuildEnvironment();
      this._markAllSceneMaterialsAndTexturesDirty();
      this.restoreLightingAndMaterials(this._lastSunArgs, { rebuildEnv: false });
    };
    dom.addEventListener('webglcontextlost', this._onContextLost, false);
    dom.addEventListener('webglcontextrestored', this._onContextRestored, false);
  }

  _syncRigVisibility() {
    this.collectorMesh.root.visible = !this.shadingMode && this.activeSystem === 'flatplate';
    this.concentratorMesh.root.visible = !this.shadingMode && this.activeSystem === 'concentrator';
    this.pvMesh.root.visible = !this.shadingMode && this.activeSystem === 'pv';
    this.shadingMesh.root.visible = this.shadingMode;
    this.environmentStage?.setMode(this.activeSystem, this.shadingMode);
    if (this.sunDome?.aoMesh) {
      this.sunDome.aoMesh.visible = !this.shadingMode;
    }
    if (this.controls) {
      this.controls.maxDistance = this.shadingMode
        ? CAMERA_ZOOM_SPECS.shadingMaxDistance
        : CAMERA_ZOOM_SPECS.maxDistance;
    }
    const targetExtent = this.shadingMode ? 5.6 : 4.2;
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

    // Unified 7/10 startup zoom-out distance across ALL 3 systems (FPC, PTC, PV)
    // Shows the full rig, building/desert, and complete astronomical Sun Arc cleanly clear of all UI controls
    const dist =
      aspect < 0.72
        ? CAMERA_ZOOM_SPECS.defaultMobileDist
        : this.height < 480
        ? CAMERA_ZOOM_SPECS.defaultLandscapeMobileDist
        : CAMERA_ZOOM_SPECS.defaultDesktopDist;
    const y = aspect < 0.72 ? 4.55 : this.height < 480 ? 3.45 : 3.85;

    if (this.activeSystem === 'concentrator') {
      const targetY = aspect < 0.72 ? 1.32 : 1.48;
      const viewAz = degToRad(142);
      this.camera.position.set(Math.sin(viewAz) * dist, y, -Math.cos(viewAz) * dist);
      this.controls.target.set(-0.2, targetY, 0);
      this.controls.update();
      return;
    }

    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(this.activeSystem === 'flatplate' ? 32 : 28);
    const targetY = this.activeSystem === 'pv' ? 1.32 : 1.16;

    const x = Math.sin(viewAz) * dist;
    const z = -Math.cos(viewAz) * dist;
    this.camera.position.set(x, y, z);
    this.controls.target.set(
      this.activeSystem === 'pv' ? 0.25 : 0,
      targetY,
      this.activeSystem === 'flatplate' ? -0.3 : -0.15
    );
    this.controls.update();
  }

  fitFullSunArc(azimuthDeg = 180) {
    const azRad = degToRad(azimuthDeg);
    const viewAz = azRad + degToRad(24);
    const aspect = this.width / Math.max(1, this.height);
    const dist = aspect < 0.75 ? 17.5 : aspect < 1.1 ? 14.5 : 13.5;
    const y = aspect < 0.75 ? 6.6 : 5.4;

    this.camera.position.set(Math.sin(viewAz) * dist, y, -Math.cos(viewAz) * dist);
    this.controls.target.set(0, 1.45, 0);
    this.controls.update();
    this._sceneDirty = true;
  }

  renderFrame(state) {
    if (this._contextLost) {
      return { probeScreen: null, probeUV: null, probeHitName: null };
    }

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
      effectiveGT = 0,
      thermalDirty = true
    } = state;

    if (this.shadingMode !== shadingMode) {
      this.setShadingMode(shadingMode);
    }
    if (this.activeSystem !== activeSystem) {
      this.setActiveSystem(activeSystem);
    }

    if (!this.scene.environment) {
      this.rebuildEnvironment();
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = STUDIO_LIGHT_DEFAULTS.toneMappingExposure;
    this.scene.environmentIntensity = STUDIO_LIGHT_DEFAULTS.environmentIntensity;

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
      this.environmentStage?.setPvInverterStatus(pvPerf);
    }

    this._lastSunArgs = {
      lat,
      lon,
      tzOffset,
      dayOfYear,
      civilHour,
      liveLabActive,
      effectiveGT,
      liveIrradiance
    };
    this.sunDome.update(this._lastSunArgs);

    if (this.environmentStage) {
      const sunPos = computeSolarPosition({ lat, lon, tzOffset, dayOfYear, civilHour });
      this.environmentStage.updateAtmosphere({
        system: activeSystem,
        shadingMode,
        sunU: sunPos.U,
        effectiveGT,
        liveLabActive,
        hemiLight: this.hemiLight
      });
    }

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
        ? `${shadingCfg.pitchM}|${shadingCfg.arraySetbackM || 0}|${shadingCfg.orientationMode}|${shadingCfg.obstacleType}|${shadingCfg.obstacleHeightM}|${shadingCfg.obstacleDistM}|${shadingCfg.obstacleAzDeg}|${shadingCfg.obstacleWidthM}`
        : ''
    ].join('|');
    if (shadowKey !== this._lastShadowKey) {
      this._lastShadowKey = shadowKey;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.controls.update();
    if (this.controls.target.y < 0.18) this.controls.target.y = 0.18;
    if (this.camera.position.y < 0.28) this.camera.position.y = 0.28;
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
    const dom = this.renderer?.domElement;
    if (dom) {
      if (this._onContextLost) dom.removeEventListener('webglcontextlost', this._onContextLost, false);
      if (this._onContextRestored) dom.removeEventListener('webglcontextrestored', this._onContextRestored, false);
    }
    this.ro.disconnect();
    this.controls.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
  }
}
