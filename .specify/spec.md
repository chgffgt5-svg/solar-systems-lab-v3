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
