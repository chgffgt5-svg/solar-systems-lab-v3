# Architecture & Implementation Plan — Solar Engineering Platform 3D (v7)

## 1. Zero-Dependency Module Architecture
```
src/
├── physics/
│   ├── sitePlanner.js       # Web Mercator projection, Shoelace roof geometry, neighbor pin geometry, Open-Meteo/Overpass/Nominatim fetchers, 4 regional presets, & evaluateRoofThreeSystemBenchmark
│   └── (existing solar, collector, concentrator, pv, shadingStudio, engineeringTools preserved)
├── ui/
│   ├── roofMapModal.js      # Native Canvas satellite/OSM tile renderer, polygon vertex & obstacle pin tools, height sliders, preset switcher
│   ├── panels.js            # Header 🛰️ button, #bench-stage-hud, #roof-map-modal container, upgraded Compare live/winner cards & Shading map handoff
│   ├── drawer.js            # Add Roof Map shortcut in Group 4 (keeping 5 logical groups intact)
│   └── secretGuide.js       # Presenter guide entries for btn-open-roof-map & btn-cmp-run-bench
├── scene/
│   └── ShadingStudioMesh.js # Scale roofSlab & roofTrim proportionally to roofAreaM2
├── state/
│   └── store.js             # Add roofMapOpen, siteRoof state, benchmark animated phase state
├── styles/
│   ├── layout.css           # Responsive #bench-stage-hud + software-webgl blur bypass for map/HUD
│   └── components.css       # Roof map modal, tool chips, canvas wrapper, benchmark candidate/winner cards
├── main.js                  # RoofMapController wiring, applyRoofSiteSelection, startRoofBenchmark/finishRoofBenchmark, wallDt 0->100% morphing loop
└── public/sw.js             # Bump CACHE_NAME -> 'solar-suite-v7'
```

## 2. Animated `0% → 100%` Morphing Benchmark Flow
1. User confirms roof on `#roof-map-modal` (or triggers `#btn-cmp-run-bench` / Scenario 1).
2. `applyRoofSiteSelection` syncs GPS (`lat, lon, tzOffset`), `siteRoof`, `shading.roofAreaM2`, climate (`cloudFactor, windSpeed, tAmb`), and neighbor obstacle into `store.state`.
3. `startRoofBenchmark()` computes `evaluateRoofThreeSystemBenchmark(...)`, sets `benchmark = { running: true, progress: 0, phase: 'flatplate', result }`, switches 3D viewport to `flatplate`, and renders `#bench-stage-hud` + `#bench-live-card`.
4. `tick(now)` increments `progress` smoothly via `wallDt * (100 / 5.4)`:
   - `0%–33%` -> `flatplate` (FPC rig on 3D stage)
   - `33%–66%` -> `concentrator` (PTC rig swaps onto 3D stage)
   - `66%–99%` -> `pv` (PV rig swaps onto 3D stage)
5. At `100%` (or skip), `finishRoofBenchmark()` sets `activeSystem = winnerId`, updates 3D stage to the winner rig, hides `#bench-stage-hud`, and displays `#bench-winner-card` with full quantitative justification & Shading/Sizing handoffs.

## 3. Verification Matrix
1. **Unit Tests (`npm test`):** All 46 existing tests + new `tests/sitePlanner.test.js` pass 100%.
2. **Build (`npm run build`):** Clean Vite production bundle with unchanged `package.json` dependencies.
3. **Terminology Audit (`rg`):** Zero academic keywords or `توأم` outside `src/ui/secretGuide.js`.
4. **Live Browser QA (`https://chgffgt5-svg.github.io/solar-systems-lab-v3/?v=7`):** Desktop (`1280×800`) + Mobile (`390×844`) end-to-end Satellite Map → 0→100% Morphing → PTC Winner + Tripoli Shading 3D verification with screenshots and 0 console errors.

## 4. v7.1 Architecture Delta (Libya-First Satellite Map & Direct 3D Flow)
- **`src/physics/sitePlanner.js`:** Libya-only `ROOF_MAP_PRESETS` (default `engineering_tripoli`), `normalizeArabic`, `parseCoordinatesFromQuery`, `LIBYA_PLACES_INDEX` (30+ Libyan locations), and Libya-scoped Nominatim + Photon search.
- **`src/ui/roofMapModal.js`:** Google Hybrid (`lyrs=y&hl=ar`) + Pure Satellite (`lyrs=s`) + Esri fallback, fractional Mercator zoom (`tileZ = floor(zoom)`, `scale = 2^(zoom - tileZ)`), parent-tile placeholder rendering, multi-touch pinch-to-zoom & double-tap, `requestDeviceGPS` 3-tier lock, debounced search autocomplete, and dynamic promotion of Shading 3D confirm action when `obstaclePin` is placed.
- **`src/ui/panels.js` & `src/main.js` & CSS:** Sticky bottom action bar (`.roof-sticky-footer`), floating canvas toast (`.roof-map-toast`), direct `#btn-sh-run-bench` inside Shading Studio 3D, mobile header subtitle ellipsis (`layout.css`), and `solar-suite-v7-1` service worker bump.

## 5. v8 Unification Architecture
- **`src/physics/roofLayout.js`:** Unified `PV_MODULE_PRESETS`, `computeUnifiedRowPitch` (fixed tilt + PTC tracking), `computeDirectionalObstacleSetback`, and `computeRoofLayoutScenarios` (geometric margins/aisles, Case A vs Case B comparison, source metadata).
- **`src/physics/shadingStudio.js` & `src/scene/ShadingStudioMesh.js`:** Multi-obstacle helpers (`getActiveObstacles`), 6 dynamic 3D collector rows, and 4 simultaneous 3D obstacle blocks.
- **`src/charts/shadingCharts.js`:** `drawRoofLayoutBlueprint` top-down 2D roof, setback keepout, and array layout visualizer.
- **`src/state/store.js`, `src/ui/panels.js`, `src/ui/drawer.js`, `src/ui/report.js`, `src/main.js`:** Unified Tripoli startup & `localStorage` auto-save (`solar_platform_project_v8`), top `#project-stepper`, `#btn-open-loc-time` / `#loctime-modal`, calm Compare 3-card sweep without 3D jumps, unified `view === 'om'`, 3-group drawer with collapsed `مختبر ومراجع`, and end-to-end report chain.

## 6. v9 Architecture — Scientific Realism, Global Validation & 3D Lighting Recovery
- **`src/scene/SunDome.js`, `src/scene/CollectorScene.js`, `src/main.js`, CSS:** `sunLight` decoupled from `arcGroup`, pure `computeSceneSunLightState`, `webglcontextlost`/`webglcontextrestored` environment/texture/light rebuild, background `rAF` pause + `visibilitychange`/`focus`/`pageshow` resume, capped DPR & shadow resolution, zero `backdrop-filter: blur(...)`.
- **`src/physics/referenceData.js` & `src/physics/radiationApi.js`:** Single Source of Truth commercial specs (`Jinko 440/580W`, `Viessmann 200-FM`, `Absolicon T160`), Libya/Global tariff & CO₂ profiles with citations, NASA POWER 12-month climatology fetcher with 30-day `localStorage` cache, and Hay-Davies + Martin-Ruiz + Faiman + Huld (PV) / ISO 9806 (FPC/PTC) 12-month yield integrators.
- **`src/physics/sitePlanner.js`, `shadingStudio.js`, `roofLayout.js`, `engineeringTools.js`:** Need-first + `facilityType` gating, unified `09:00–15:00` Winter Solstice row pitch (NH/SH), system-specific shading losses, true `arraySetbackM` leaving obstacles stationary, 12-month full-year scan & idempotent `optimizeFullYearShading`.
- **`src/ui/panels.js`, `src/ui/report.js`, `public/sw.js`, `public/manifest.webmanifest`:** `#btn-smart-analyzer` + popover + `#floating-next-cta` replacing `#project-stepper`, dead-code deletion & unified `om`/`params` templates, editable Libya tariff/fuel controls, relative PWA scope, honest network notice.
- **`scripts/validate-solar.mjs` & `.agents/`:** Live 5-site PVGIS v5.3 validation runner (`npm run validate-solar`) and persistent workspace rule + engineering review & validation skills.

