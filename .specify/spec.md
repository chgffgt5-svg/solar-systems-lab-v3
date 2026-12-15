# Functional & Technical Specification — Seamless 3-in-1 Solar Engineering Platform + Satellite Roof Picker (v7)

## 1. Mission & Product Direction
Upgrade the 3-in-1 Solar Energy Platform (FPC + PTC + PV + Shading Studio + Financial/Audit Suite) with a zero-API-key **Satellite Roof Picker (`#roof-map-modal`)** and a **Live Animated 0%→100% 3-System Morphing Roof Benchmark**, turning theoretical single-unit comparison into real-rooftop engineering evaluation:
- **Zero Regression:** Preserve 100% of v6 features (Sun Pill, KPI Formula Popover, Quick Scenarios, Shading Studio 2.0, 25-year LCOE/IRR/NPV, Smart Maintenance, WebAR, Offline PWA, Secret Presenter Mode).
- **Commercial Enterprise Terminology:** Zero occurrences of academic keywords (`دكتور`, `أستاذ`, `طالب`, `باحث`, `مناقشة`, `توأم`) outside `src/ui/secretGuide.js`.
- **Zero New External NPM Packages:** Native HTML5 Canvas Web Mercator (EPSG:3857) tile map + free Esri World Imagery / OpenStreetMap + Open-Meteo / Overpass / Nominatim with deterministic offline fallbacks.

## 2. Satellite Roof Picker (`src/ui/roofMapModal.js`)
- **Entry Points:** Top header `🛰️ السطح` (`#btn-open-roof-map`), Compare sheet (`#btn-cmp-open-map`), Shading Studio Tab 1 (`#btn-sh-open-map`), Drawer Group 4 (`data-action="open-roof-map"`).
- **Map & Controls:**
  - Interactive Web Mercator Canvas supporting Esri World Imagery & OSM street tiles, architectural offline lat/lon grid fallback, zoom `4..19`, pan/drag, location search (Nominatim), device GPS (`📍 موقعي GPS`), and 4 instant regional showcase presets (`tripoli_home`, `sebha_industrial`, `cairo_commercial`, `london_cloudy`).
  - Interactive **Roof Polygon Drawing (`draw_roof`)**: click roof vertices to compute real Shoelace area (`m²`), `usableAreaM2`, bounding `lengthM × widthM`, edge lengths, and equator-facing `roofAzimuthDeg`. Includes undo, clear, and default rectangle generator.
  - Interactive **Neighbor Obstacle Pin (`place_obs`)**: mark nearby buildings on the satellite canvas to compute distance (`m`), compass azimuth (`°`), and relative height difference fed directly into Shading Studio 3D.
  - **Building & Neighbor Height Sliders:** `roofHeightM` (`3–40m`) & `obstacleHeightM` (`3–45m`).
  - **Free Live Site Intelligence (`src/physics/sitePlanner.js`):** Fetches live weather (`Open-Meteo`) and nearby building height (`Overpass OSM`) with strict `4s` timeouts and deterministic fallback.

## 3. Live Animated `0% → 100%` 3-System Morphing Roof Benchmark (`compare`)
- **Real-Roof Benchmark Engine (`evaluateRoofThreeSystemBenchmark`):**
  - Evaluates `flatplate` (FPC), `concentrator` (PTC), and `pv` (PV) on the selected rooftop geometry (`usableAreaM2`, dimensions, `roofHeightM`), Shading Studio `SAF%`, and climate (`tAmb`, `windSpeed`, `cloudFactor`, `dniSharePct`).
  - Enforces physical/spatial eligibility on `concentrator` (`roofAreaM2 >= 120`, `maxDim >= 10m`, `dniSharePct >= 52%`, `cloudFactor >= 0.72`).
  - Ranks all 3 technologies (`0–100`), computes concrete roof capacity, annual yield (`kWh/yr`), savings (`$/yr`), CAPEX, Payback, `LCOE`, `IRR`, and generates **4 data-backed Arabic selection reasons** plus **2 runner-up tradeoff explanations**.
- **Animated Morphing Sequence (`#bench-stage-hud` + `#bench-live-card`):**
  - Triggered directly via `#btn-roof-confirm-compare` or `#btn-cmp-run-bench` (or Scenario 1 `site_compare`).
  - Progresses smoothly `0% → 100%` over `~5.4s` (`wallDt`-based), sequentially swapping the live 3D stage through **1/3 `flatplate` → 2/3 `concentrator` → 3/3 `pv`**, revealing scores live as each phase finishes, and offering instant Skip (`#btn-bench-skip`).
  - Upon completion (`100%`), locks the 3D scene onto the winning technology, hides `#bench-stage-hud`, and renders `#bench-winner-card` with reasons, 3-system comparison table, runner-up tradeoffs, and direct buttons to Shading 3D (`#btn-bench-to-shading`) and 25-year Sizing (`#btn-bench-to-sizing`).

## 4. 3D Rooftop Sync (`src/scene/ShadingStudioMesh.js`)
- `ShadingStudioMesh` scales its concrete roof slab & trim dynamically using `roofAreaM2` (`clamp(sqrt(area/150), 0.72, 1.35)`) and displays any mapped neighbor obstacle at its measured distance, azimuth, and relative height.

## 5. Acceptance Criteria (v7)
- [x] Backup tag `v6-seamless-backup` created and pushed to `origin` (`chgffgt5-svg/solar-systems-lab-v3`).
- [x] All Vitest suites pass 100% including `tests/sitePlanner.test.js` (Mercator round-trip, polygon area/azimuth, obstacle pin math, and Sebha/Cairo/Cloudy 3-system benchmark verdicts).
- [x] `npm run build` succeeds with zero new npm dependencies.
- [x] Commercial terminology audit returns 0 forbidden matches outside `src/ui/secretGuide.js`.
- [x] Live browser QA on `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` verifies Satellite Roof Picker, Sebha PTC win + Tripoli Shading handoff, `0% → 100%` 3-system morphing countdown locking onto the winning 3D rig, Desktop (`1280×800`) + Mobile (`390×844`) non-overlapping layout, and 0 console errors.

## 6. v7.1 Upgrade — Libya-First Map, Google Hybrid Tiles, Fractional Pinch Zoom & Direct Neighbor 3D Flow
- **Resilient 3-Tier Map GPS (`requestDeviceGPS`):** High-accuracy native geolocation with automatic network IP + cached fallback, visible status toast over the map canvas, and blue user location marker.
- **Google Hybrid Satellite Layer & Fallback:** Arabic Google Hybrid satellite (`mt{0..3}.google.com/vt/lyrs=y&hl=ar`) as default alongside Pure Satellite (`lyrs=s`) and OSM Streets, with automatic Esri World Imagery fallback on tile errors.
- **Smooth Continuous Zoom & Touch Gestures:** Fractional zoom (`4.0..20.0`), instant parent-tile scaling placeholder, 2-finger pinch-to-zoom & pan, double-tap zoom, and cursor-anchored wheel zoom.
- **Libya-Only Presets & Smart Libyan Search:** Presets replaced with `engineering_tripoli` (default: كلية الهندسة — جامعة طرابلس), `tripoli_home`, `benghazi_commercial`, `sebha_industrial`. Normalized Arabic search over 30+ Libyan cities/neighborhoods, coordinate / Google Maps URL parsing, and Libya-scoped Nominatim + Photon fallback.
- **Decluttered Map & Contextual Neighbor-to-3D → Compare Flow:** Minimal 3-tool bar (`pan`, `draw_roof`, `place_obs`), sticky modal footer promoting **`🏢 محاكاة المبنى والظل 3D الآن`** to primary whenever a neighbor building is added, auto-elevated obstacle height, and direct **`🚀 قارن الأنظمة الـ 3`** handoff inside Shading Studio 3D (`sw.js` `solar-suite-v7-1`).

### Acceptance Criteria (v7.1)
- [x] All Vitest specs pass including updated Libya presets, coordinate/URL parsing, Arabic-normalized Libya search, and 3-system benchmark verdicts.
- [x] `npm run build` succeeds cleanly with unchanged `package.json` dependencies and 0 forbidden terminology matches outside `src/ui/secretGuide.js`.
- [x] Live Browser QA (`https://chgffgt5-svg.github.io/solar-systems-lab-v3/?v=7.1`) verifies Libya presets only, Google Hybrid tiles, Libya search, neighbor-to-3D → compare flow, mobile (`390×844`) sticky footer & clean header, and 0 console errors.

## 7. v8 Architectural Unification & Visual Hierarchy
- **Connected Free Pipeline:** Top `#project-stepper` links Map -> Best System -> Shading & Layout -> Sizing -> Executive Report while keeping navigation free and non-blocking; every KPI displays its source tag (`من الخريطة` / `محسوب` / `يدوي` / `افتراض`).
- **Single Source of Truth (`src/physics/roofLayout.js` + `src/state/store.js`):**
  - Unified startup on Faculty of Engineering — Tripoli (`32.8520°N, 13.2196°E`), unified climate property names (`params.tAmbient`, `ptcParams.windMs`), unified tariff (`sizing.tariffUsd`), unified `EQUIV_SUN_DAYS_YR = 335`, dynamic `pshDay` for Maintenance, and shared `computeUnifiedRowPitch` & `PV_MODULE_PRESETS` (`400W`, `550W`, `600W`).
  - `localStorage` auto-save (`solar_platform_project_v8`) for project settings, mapped roof, obstacles, and report inputs with clear/reset action.
- **Unified Location & Time Bar (`#btn-open-loc-time` / `#loctime-modal`):** Single header button controlling GPS, Map modal trigger, manual coordinates, real-time `الآن` restore, seasonal presets, date picker, and solar hour (preserving existing 3D Sun Pill in all 3 models). Zero duplicate header/drawer buttons.
- **Case A / B Roof Layout Engine & Multi-Obstacles:** Geometric usable area (perimeter safety margin + central walkway, replacing fixed 78%), Case A theoretical max vs Case B directional winter setback comparison (`ارتداد آمن` vs `تركيب في الظل`), editable Row Count (`1..40`, rendered up to `6` in 3D), Quick Calculator vs On-My-Roof modes, multiple obstacles (up to 4 in 3D), obstacle pin toggle, what-if `افترض مبنى`, hemisphere-aware azimuth wording, and 2D blueprint `<canvas id="sh-roof-blueprint">`.
- **Calm Comparison & Clean Drawer Organization:** Stationary 3D scene during `0%→100%` benchmark card reveal with preliminary estimate disclaimer; unified 3-tab `O&M` section (`الأعطال وFLIR` + `التدقيق IEC` + `قرار الصيانة`); collapsed `مختبر ومراجع` section in 3-group drawer; offline banner + local system-font fallback clarity.

### Acceptance Criteria (v8)
- [x] All Vitest suites pass (`10` files, `61/61` tests) including `tests/roofLayout.test.js` (geometric usable area, Case A vs B, directional setback, multi-obstacles, SH winter Jun 21, PTC tracking pitch, module presets, live PSH maintenance, reconciled Compare reasons, and `localStorage` persistence).
- [x] `npm run build` succeeds cleanly with zero new npm dependencies and zero forbidden terminology matches outside `src/ui/secretGuide.js`.
- [x] Live Browser QA (`https://chgffgt5-svg.github.io/solar-systems-lab-v3/?v=8.1`) verifies Desktop & Mobile non-overlapping layout, unblocked unified Location/Time bar (`⏱️ الآن`), calm Compare (`54 لوح / 21.6 kWp`), Shading Case A/B (`27 لوح / 10.8 kWp`) + 2D blueprint + Quick mode, Sizing roof-sync (`27 لوح / 10.8 kWp`), O&M 3-tab view, persistence across reload, and `0` uncaught JS errors.

## 8. v9 Upgrade — Scientific Realism, Global Validation, 3D Lighting Fix & UI Lightness
- **3D Lighting Persistence, Render Pause & Visual Fairness:**
  - Decouple `sunLight` from `arcGroup` so Live Lab / mode switches never extinguish sunlight; illuminate all 3 rigs (`flatplate`, `concentrator`, `pv`) fairly across daytime, low sun with irradiance, night ambient floor, and Live Lab.
  - Handle `webglcontextlost` / `webglcontextrestored`, `visibilitychange`, `focus`, and `pageshow`: pause `requestAnimationFrame` while tab is hidden, rebuild `PMREMGenerator` environment + mark materials/textures dirty on context restore, and always restore `sunLight`, `hemiLight`, `ambientLight`, `coolRim`, `warmBounce`, and `toneMappingExposure`.
  - Cap DPR (`<= 1.5` mobile, `<= 1.75` desktop, `1.0` software WebGL), remove heavy `backdrop-filter: blur(...)` rules from CSS surfaces for fluid mobile GPU performance.
- **Unified Reference Data (`src/physics/referenceData.js`) & Global Radiation Engine (`src/physics/radiationApi.js`):**
  - Single Source of Truth with `{ value, unit, source, date, url, tag }` metadata: Jinko Tiger Neo `440 Wp` & `580 Wp`, Viessmann Vitosol 200-FM (`SV2F`), Absolicon `T160` PTC, Libya/Global energy tariff & CO₂ profiles (`0.011 $/kWh` & `0.023 $/L` subsidized vs `0.10 $/kWh` & `0.90 $/L` economic cost vs `0.18 $/kWh` & `1.45 $/L` global; `0.827` vs `0.459 kg CO₂/kWh`), and IRENA/NREL CAPEX benchmarks.
  - Live browser monthly radiation (`GHI`, `DNI`, `T2M`, `WS10M`) from **NASA POWER Climatology API** (`CORS: *`) with 30-day `localStorage` cache and explicit `تقدير` clear-sky fallback offline, integrated over Klein's 12 representative days (Hay-Davies + Martin-Ruiz + Faiman + Huld for PV, ISO 9806 for FPC/PTC).
- **Need-First & Facility-Type System Selection (`evaluateRoofThreeSystemBenchmark`):**
  - Mandatory Facility Type (`educational` / `residential` / `commercial` / `industrial`) + Energy Need (`electricity` / `dhw` / `industrial_heat` / `electricity_dhw` / `compare_lcoe`) gating: excludes PTC on educational/residential/commercial roofs, low-temp DHW, or `DNI < 1800 kWh/m²/yr`; compares eligible systems by LCOE/LCOH, yield, SAF, and explicit `"لماذا؟ ولماذا ليس غيره؟"` reasoning + Libya editable tariff/fuel controls.
- **Unified Row-Pitch, System-Specific Shading & Idempotent Full-Year Optimizer:**
  - Single unified `09:00–15:00` Winter Solstice row-pitch formula (Dec 21 NH / Jun 21 SH) with hemisphere-aware seasonal labels and global latitude verification table; no arbitrary `5.5/5.8/6.2 m` false-clear caps.
  - System-specific shading models: PV bypass-diode curves (`Jinko` dims), FPC linear beam-fraction loss (no bypass diodes), PTC single-axis tracking `cos(ρ) < GCR` DNI-only loss.
  - True array setback (`arraySetbackM`) moving panels/rows back on the roof slab instead of mutating neighbor `obstacle.distM`.
  - Full-year scan (21st of all 12 months) and idempotent `optimizeFullYearShading` (`✨ حسّن الكل`) bounded by real roof depth, showing lost panels/kWp, honest ceiling messages, landscape/tilt alternatives, and an **Economic Optimum** card.
- **Smart Analyzer UI, Dead-Code Cleanup & Honest PWA:**
  - Replace fixed `#project-stepper` bar with a single header **`🛰️ المحلل الذكي`** button + checklist popover (`✓`) + floating **`التالي: ...`** CTA; keep free navigation; add manual Libya tariff & fuel controls + preset pills.
  - Remove dead legacy code and duplicate templates in `src/ui/panels.js`, make `sw.js` and `manifest.webmanifest` relative (`./`), add native Arabic font fallbacks, and replace misleading `"Offline PWA"` wording.
- **Global Verification (`/validate-solar`) & Workspace Customizations:**
  - CLI/CI benchmark `npm run validate-solar` comparing model annual PV yield vs live **PVGIS v5.3 `PVcalc`** across 5 global zones (`<= ±8%` threshold) plus 3 academic facility cases and optimizer idempotency.
  - Persistent workspace rule, `solar-engineering-review` skill, and `validate-solar` skill in `.agents/`.

### Acceptance Criteria (v9)
- [x] All Vitest suites pass 100% including `sceneLighting.test.js`, `referenceData.test.js`, `radiationApi.test.js`, updated `solar.test.js`, `shadingStudio.test.js`, `roofLayout.test.js`, and `sitePlanner.test.js` (including 3 academic test cases).
- [x] `npm run validate-solar` passes `<= ±8%` against live PVGIS v5.3 across Tripoli, Sebha, Berlin, Kampala, and Sydney + academic facility cases + idempotency.
- [x] `npm run build` succeeds cleanly; 0 forbidden terminology matches outside `src/ui/secretGuide.js`; 0 `backdrop-filter: blur` rules in `src/styles/`.
- [x] Live Browser QA (`?v=9`) verifies bright 3D lighting across all 3 systems AND after `visibilitychange` / `focus` tab return, `🛰️ المحلل الذكي` header popover, Tripoli College PV verdict with PTC excluded, idempotent `✨ حسّن الكل` with fixed obstacle, and editable Libya tariffs on Desktop & Mobile.

## 9. v10 Upgrade — Photorealistic Open 3D Environments, Zero-Collision Clearances & Physical PBR Upgrade
- **Zero-Logic Regression:** Keep 100% of physics solvers, NASA POWER + PVGIS validation, FLIR Ironbow shaders & split curtain, faults, charts, Smart Analyzer, and UI buttons untouched.
- **New Modular Stage (`src/scene/EnvironmentStage.js`) + Atmospheric Horizon Fog:**
  - Replace the floating dark circular disc in `SunDome.js` with **3 continuous open environments (`r = 65 m`)** smoothly dissolving into dynamic `THREE.FogExp2` synchronized with solar elevation (day / golden-hour sunset / night) and matched sky background color:
    1. **PV Rooftop Terrace:** Warm creamy/beige architectural stone tiles with subtle grout lines, modern low white parapet wall + calm green planter hedge at the far north edge, side architectural wall with clean white wall-mounted inverter (live status LED synced to `pvPerf`), and neat aluminum cable conduits.
    2. **PTC Open Desert Solar Field:** Warm golden sand & fine gravel terrain extending into hazy warm horizon, beveled concrete pedestals with steel base plates & anchor bolts beneath the tracker pylons, and aluminum-clad thermal oil transfer pipes on concrete sleepers with metallic elbows & rotary couplings outside the trough swing envelope.
    3. **FPC Terracotta Tile Roof:** Clean warm terracotta clay roof tiles (`red-orange` calm tones), brushed stainless-steel cylindrical hot-water storage tank with hemispherical dome ends on steel cradles, and neat copper supply/return pipes with brass isolation valves.
  - Keep Shading Studio mode clean (dedicated rooftop planning slab without prop interference).
- **Zero-Collision Kinematic Envelopes (Guaranteed by Unit Tests):**
  - Elevate mounting pedestals so bottom edges NEVER touch or penetrate `y = 0` at maximum tilt/tracking:
    - `PV_PIVOT_Y = 1.32` (minY > `+0.12 m` even at `90°` tilt; radial sweep radius `1.39 m`, all terrace parapet/wall/inverter/planter props placed `>= 2.65 m` away).
    - `PIVOT_Y = 1.06` for FPC (minY > `+0.17 m` even at `90°` tilt; radial sweep radius `1.16 m`, stainless tank + cradles + pipes placed `>= 2.02 m` away).
    - `PTC_PIVOT_Y = 1.24` (minY > `+0.16 m` even at `±90°` tracking rotation; mirror Z-span `±1.36 m`, XY swing radius `1.08 m`; concrete pedestals at `z = ±1.50 m`, oil pipes at `x = -1.78 m` and `z = ±1.84 m`).
  - Camera safety in `CollectorScene.js`: lock `maxPolarAngle = Math.PI * 0.472`, clamp `controls.target.y >= 0.18` and `camera.position.y >= 0.28`, and constrain `maxDistance` (`13.5 m` single systems, `16.5 m` shading studio).
- **Physical PBR Materials & Volumetric PTC Beams:**
  - Upgrade PV anodized beveled frame + corner bolts + reflective glass (`clearcoat: 1.0`) + crisp silver busbars; upgrade FPC reflective tempered glass + brushed copper + stainless hardware; upgrade PTC smooth chrome parabolic mirror (`metalness: 0.94, roughness: 0.07`) + **soft volumetric additive golden focal beams** converging onto the receiver tube that visibly deflect off-target in **orange/red** when tracking error is active.
  - Preserve FLIR Ironbow shaders and split-curtain transparency cleanly across all 3 upgraded rigs.
- **Mobile 60fps Discipline:** 100% procedural `CanvasTexture`s (zero external asset downloads), capped DPR, `PCFShadowMap` on mobile, `PCFSoftShadowMap` on desktop, and clean `sw.js` bump (`solar-suite-v10`).

### Acceptance Criteria (v10)
- [x] Backup tag `v9-pre-3d-upgrade-backup` pushed to `v3` & `origin`.
- [x] `npm run lint` (`0` errors), `npm test` (including new zero-collision clearance & atmosphere fog tests), `npm run validate-solar`, and `npm run build` (including standalone `dist/solar-dashboard.html`) all pass.
- [x] Live Browser QA verifies all 3 environments (`PV`, `PTC`, `FPC`), FLIR split curtain on upgraded rigs, PTC tracking-error orange/red deflected beams, extreme tilt/azimuth zero-collision, Mobile (`390×844`) smoothness, and `0` console/page errors with visual inspection of screenshots.

## 10. v11 Upgrade — Architectural House/Rooftop Buildings, Eye-Friendly Contrast, High-Contrast Astronomical Sun Arc & Desktop 2K Quality
- **FPC Elevated Mediterranean House (`env_fpc_terracotta`):** Replace endless horizon terracotta tiles with a distinct elevated villa/house (`7.6m × 7.6m` terracotta tile roof deck with eaves/cornice trim + warm cream stucco upper-story walls with recessed architectural windows below `y = 0`) surrounded by soft layered clouds and calm Mediterranean blue sky.
- **PV Eye-Friendly Architectural Building Rooftop (`env_pv_terrace`):** Eliminate white-on-white glare using warm mid-tone sandstone-taupe pavers, warm greige concrete parapet & side wall with dark slate coping, dark charcoal planter box with deep olive-green shrubs, crisp pure-white wall inverter popping cleanly against the greige wall, building facade below the terrace, soft clouds, and rich Mediterranean blue sky.
- **PTC Desert Field & High-Contrast Astronomical Sun Path (`SunDome.js` + `env_ptc_desert`):**
  - Rich cobalt-blue desert sky fading smoothly to warm golden sand horizon + subtle distant companion desert collectors & soft sand dune silhouette.
  - High-contrast dual-layer astronomical solar arc (vivid copper-orange dashed arc `#ff6b1a` with subtle dark-slate backing + hourly solar tick beads + glowing amber-orange layered Sun orb at `DOME_RADIUS = 4.6`) driven strictly by real ENU astronomy (`computeSunEventsAndArc` & `computeSolarPosition`): East (`E ق`) sunrise → South (`S ج`) noon (NH, higher in summer / lower in winter) → West (`W غ`) sunset.
  - Strict shadow-direction alignment: `sunLight.position` placed strictly along the exact astronomical sun vector from `sunLight.target` so cast shadows point 100% opposite the real sun position.
- **Desktop High-Craft vs Mobile 60fps Automatic Tiering:**
  - Desktop (`>= 768px`, hardware WebGL): `DPR <= 2.0`, `antialias: true`, `2048×2048` `PCFSoftShadowMap`, `1024px` procedural textures with `anisotropy = 8`.
  - Mobile (`< 768px`): `DPR <= 1.5`, `512×512` `PCFShadowMap`, `512px` procedural textures with `anisotropy = 4`.

### Acceptance Criteria (v11)
- [x] Backup tag `v10-pre-v11-backup` pushed to `v3` & `origin`.
- [x] `tests/environment3d.test.js` passes zero-collision envelopes + strict astronomical East→South→West sun path & exact opposite-shadow vector checks.
- [x] `npm run lint` (`0` errors), `npm test`, `npm run validate-solar`, and `npm run build` (including `solar-dashboard.html`) all pass.
- [x] Live Browser QA visually verifies all 3 upgraded environments (`PV` greige/sandstone terrace + blue sky, `PTC` desert + high-contrast Sun & Arc, `FPC` Mediterranean house roof + windows + clouds + FLIR) with `0` console/page errors.

## 11. v12 Upgrade — Mobile 60fps PTC Optimization, Unified 7/10 Zoom-Out & Realistic Non-AI Details
- **PTC 60fps Mobile Smoothness & Cleanup (`ConcentratorMesh.js` + `EnvironmentStage.js`):**
  - Replace 54 separate transparent ray meshes with 2 lightweight `InstancedMesh` batches (incident + reflected golden shafts) and dirty-key caching so `setTracking()` skips redundant matrix rebuilds when angle/DNI are unchanged (~93% fewer draw calls).
  - Remove the 2 unwanted distant white companion mirror boxes and 8 heavy dune spheres from `env_ptc_desert`.
  - Replace the non-seamless gradient sand texture with a 100% seamless periodic wind-rippled Sahara desert sand & fine gravel texture (zero visible tiling squares; bump map enabled on Desktop high-tier only).
- **Unified Camera Zoom Range & 7/10 Default Framing (`CollectorScene.js`):**
  - Standardize `minDistance = 1.6`, `maxDistance = 22.0` (`24.0` in Shading Studio) across all 3 systems (`FPC`, `PV`, `PTC`) so the user can zoom out 3+ extra steps past previous limits without UI buttons covering the 3D scene or clipping the astronomical Sun Arc (`E → S → W`).
  - Set default startup zoom to ~7/10 zoom-out (`10.6m` desktop, `12.6m` portrait mobile, `9.0m` landscape mobile) identically across `FPC`, `PV`, and `PTC` so the complete rig, building/desert, and full solar arc sit cleanly inside the viewport.
- **Realistic Architectural & Natural Details (Zero "AI / Plastic" Look):**
  - **FPC 3D Sculpted Terracotta Barrel Roof Tiles:** Add real 3D instanced half-cylinder clay barrel-tile courses + scalloped clay eave end-caps on the house roof so sunlight casts real 3D micro-shadows instead of looking like flat printed squares (1 `InstancedMesh` draw call).
  - **PV Botanical Foliage Shrubs:** Replace smooth green spheres with alpha-tested botanical olive/Mediterranean leaf-cluster foliage cards (`InstancedMesh`) with natural color variation and wooden stems.
  - **Realistic Soft Cumulus Clouds:** Replace smooth geometric icosahedron pillows with soft painted procedural cumulus cloud sprites (`fog: false`, dynamically tinted for day / sunset / night, backlit cream tops & cool undersides).

### Acceptance Criteria (v12)
- [x] Backup tag `v11-pre-v12-backup` pushed to `v3` & `origin`.
- [x] `npm run lint` (`0` errors), `npm test` (`74/74` passed, including unified zoom & PTC instanced ray checks), `npm run validate-solar`, and `npm run build` (including `solar-dashboard.html`) all pass.
- [x] Live Browser QA visually confirms smooth PTC (no companion white boxes, seamless Sahara sand), 3D sculpted terracotta roof, realistic PV shrubs & soft painted cumulus clouds, unified 7/10 default framing showing the entire Sun Arc, `0px` mobile overflow, and `0` console/page errors.




