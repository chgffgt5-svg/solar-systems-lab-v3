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
