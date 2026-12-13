import { describe, it, expect, vi } from 'vitest';
import { computeSceneSunLightState } from '../src/scene/SunDome.js';
import { CollectorScene, STUDIO_LIGHT_DEFAULTS } from '../src/scene/CollectorScene.js';

describe('3D Scene Lighting Persistence & Fair Recovery (v9)', () => {
  it('keeps sunLight bright during daytime and low-sun positive irradiance without dropping to night floor', () => {
    const noon = computeSceneSunLightState({ sunU: 0.85, effectiveGT: 920, liveLabActive: false });
    expect(noon.isDay).toBe(true);
    expect(noon.mode).toBe('solar');
    expect(noon.intensity).toBeGreaterThan(3.0);

    // Even if sun altitude U is near horizon while computed GT > 50 W/m², intensity remains >= 1.25
    const horizonSun = computeSceneSunLightState({ sunU: 0.004, effectiveGT: 240, liveLabActive: false });
    expect(horizonSun.isDay).toBe(true);
    expect(horizonSun.intensity).toBeGreaterThanOrEqual(1.25);

    // True night maintains readable silhouette ambient floor (not zero)
    const night = computeSceneSunLightState({ sunU: -0.2, effectiveGT: 0, liveLabActive: false });
    expect(night.isDay).toBe(false);
    expect(night.intensity).toBeGreaterThanOrEqual(0.4);
  });

  it('illuminates all 3 rigs fairly in Live Lab mode via SunDome main light', () => {
    const liveLow = computeSceneSunLightState({ sunU: -0.3, effectiveGT: 200, liveLabActive: true, liveIrradiance: 250 });
    const liveHigh = computeSceneSunLightState({ sunU: -0.3, effectiveGT: 1050, liveLabActive: true, liveIrradiance: 1050 });
    expect(liveLow.isDay).toBe(true);
    expect(liveLow.mode).toBe('livelab');
    expect(liveLow.intensity).toBeGreaterThanOrEqual(1.5);
    expect(liveHigh.intensity).toBeGreaterThan(liveLow.intensity);
  });

  it('restores studio lights, environment, toneMappingExposure, and SunDome state on tab return or context restore', () => {
    const listeners = {};
    const dummyMat = { map: { needsUpdate: false }, needsUpdate: false };
    const dummyEnv = { texture: { id: 'env-tex' }, dispose: vi.fn() };
    const mockSceneObj = {
      _contextLost: false,
      isSoftwareWebGL: false,
      envRT: dummyEnv,
      _lastShadowKey: 'old',
      _sceneDirty: false,
      _lastSunArgs: {
        lat: 32.852,
        lon: 13.2196,
        tzOffset: 2,
        dayOfYear: 172,
        civilHour: 12.2,
        liveLabActive: false,
        effectiveGT: 880,
        liveIrradiance: 850
      },
      renderer: {
        domElement: {
          addEventListener: (ev, cb) => {
            listeners[ev] = cb;
          }
        },
        setPixelRatio: vi.fn(),
        toneMapping: 0,
        toneMappingExposure: 0.1, // Simulate dimmed state!
        shadowMap: { needsUpdate: false }
      },
      scene: {
        environment: null,
        environmentIntensity: 0, // Simulate lost IBL!
        traverse: (fn) => fn({ material: dummyMat })
      },
      hemiLight: { visible: false, intensity: 0 },
      ambientLight: { visible: false, intensity: 0 },
      coolRim: { visible: false, intensity: 0 },
      warmBounce: { visible: false, intensity: 0 },
      sunDome: {
        markTexturesNeedsUpdate: vi.fn(),
        update: vi.fn()
      },
      collectorMesh: { thermalTexture: { needsUpdate: false } },
      concentratorMesh: { thermalTex: { needsUpdate: false } },
      pvMesh: { thermalTex: { needsUpdate: false }, shadeTex: { needsUpdate: false } },
      rebuildEnvironment: vi.fn(function () {
        this.scene.environment = dummyEnv.texture;
        this.scene.environmentIntensity = STUDIO_LIGHT_DEFAULTS.environmentIntensity;
      }),
      _markAllSceneMaterialsAndTexturesDirty: CollectorScene.prototype._markAllSceneMaterialsAndTexturesDirty,
      restoreLightingAndMaterials: CollectorScene.prototype.restoreLightingAndMaterials
    };

    CollectorScene.prototype._setupContextLifecycle.call(mockSceneObj);
    expect(typeof listeners.webglcontextlost).toBe('function');
    expect(typeof listeners.webglcontextrestored).toBe('function');

    // Simulate context loss then restoration
    const preventDefault = vi.fn();
    listeners.webglcontextlost({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(mockSceneObj._contextLost).toBe(true);
    // While context lost, restoreLightingAndMaterials cleanly returns false
    expect(mockSceneObj.restoreLightingAndMaterials()).toBe(false);

    listeners.webglcontextrestored();
    expect(mockSceneObj._contextLost).toBe(false);
    expect(mockSceneObj.rebuildEnvironment).toHaveBeenCalledTimes(1);
    expect(dummyMat.needsUpdate).toBe(true);
    expect(dummyMat.map.needsUpdate).toBe(true);
    expect(mockSceneObj.collectorMesh.thermalTexture.needsUpdate).toBe(true);
    expect(mockSceneObj.concentratorMesh.thermalTex.needsUpdate).toBe(true);
    expect(mockSceneObj.pvMesh.thermalTex.needsUpdate).toBe(true);
    expect(mockSceneObj.pvMesh.shadeTex.needsUpdate).toBe(true);
    expect(mockSceneObj.renderer.toneMappingExposure).toBe(STUDIO_LIGHT_DEFAULTS.toneMappingExposure);
    expect(mockSceneObj.hemiLight.visible).toBe(true);
    expect(mockSceneObj.hemiLight.intensity).toBe(STUDIO_LIGHT_DEFAULTS.hemiIntensity);
    expect(mockSceneObj.ambientLight.intensity).toBe(STUDIO_LIGHT_DEFAULTS.ambientIntensity);
    expect(mockSceneObj.coolRim.intensity).toBe(STUDIO_LIGHT_DEFAULTS.coolRimIntensity);
    expect(mockSceneObj.warmBounce.intensity).toBe(STUDIO_LIGHT_DEFAULTS.warmBounceIntensity);
    expect(mockSceneObj.scene.environmentIntensity).toBe(STUDIO_LIGHT_DEFAULTS.environmentIntensity);
    expect(mockSceneObj.sunDome.update).toHaveBeenCalledWith(mockSceneObj._lastSunArgs);
    expect(mockSceneObj.renderer.shadowMap.needsUpdate).toBe(true);
    expect(mockSceneObj._sceneDirty).toBe(true);
  });
});
