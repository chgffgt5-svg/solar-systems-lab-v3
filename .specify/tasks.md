# Implementation Tasks — Satellite Roof Picker & 3-System Morphing Benchmark (v7)

- [x] **T0:** Create and push `v6-seamless-backup` git tag on `chgffgt5-svg/solar-systems-lab-v3`, and update `.specify/spec.md`, `.specify/plan.md`, and `.specify/tasks.md` for v7.
- [x] **T1:** Implement `src/physics/sitePlanner.js` (Web Mercator helpers, `createDefaultRoofRectangle`, `computeRoofPolygonMetrics`, `computeObstacleFromMapPin`, `ROOF_MAP_PRESETS`, `fetchSiteClimate`, `fetchNearbyBuildingHeight`, `searchMapLocation`, `evaluateRoofThreeSystemBenchmark`).
- [x] **T2:** Implement `src/ui/roofMapModal.js` (`RoofMapController` native Canvas satellite/OSM tile map, polygon roof drawing, neighbor obstacle pin, search, GPS, presets, live readouts, and height sliders).
- [x] **T3:** Extend `src/state/store.js` with `roofMapOpen`, `siteRoof`, and `benchmark` state; update `src/scene/ShadingStudioMesh.js` to scale roof slab from `roofAreaM2`.
- [x] **T4:** Update `src/ui/panels.js`, `src/ui/drawer.js`, `src/ui/secretGuide.js`, `src/styles/layout.css`, and `src/styles/components.css` with top header roof button, `#bench-stage-hud`, `#roof-map-modal`, live `0%→100%` benchmark cards, `#bench-winner-card`, and mobile non-overlap rules.
- [x] **T5:** Wire `RoofMapController`, `applyRoofSiteSelection`, animated `0%→100%` 3-system morphing loop (`startRoofBenchmark`/`finishRoofBenchmark`), Scenario 1 update, and `sw.js` bump (`solar-suite-v7`) in `src/main.js`.
- [x] **T6:** Add unit tests in `tests/sitePlanner.test.js`, run `npm test`, `npm run build`, and commercial terminology audit (`rg`).
- [x] **T7:** Mark Spec Kit criteria complete, commit & push to `origin main`, wait for GitHub Actions deploy, and execute live Desktop (`1280×800`) + Mobile (`390×844`) browser QA with screenshots.
- [x] **T8:** Upgrade `src/physics/sitePlanner.js` to Libya-first presets (`engineering_tripoli`, `tripoli_home`, `benghazi_commercial`, `sebha_industrial`), `normalizeArabic`, `parseCoordinatesFromQuery`, `LIBYA_PLACES_INDEX`, and Libya-scoped Nominatim + Photon search.
- [x] **T9:** Upgrade `src/ui/roofMapModal.js` with Google Hybrid Arabic satellite tiles + Esri fallback, fractional zoom & parent-tile scaling, 2-finger pinch-to-zoom & double-tap, 3-tier `requestDeviceGPS` with map toast + GPS pin, debounced autocomplete, and contextual obstacle action bar promotion.
- [x] **T10:** Update `src/ui/panels.js`, `src/main.js`, `src/styles/components.css`, `src/styles/layout.css`, and `public/sw.js` (`solar-suite-v7-1`) with 3-button map toolbar, sticky footer, direct `#btn-sh-run-bench` handoff in Shading Studio 3D, and mobile header truncation.
- [x] **T11:** Update `tests/sitePlanner.test.js` for v7.1, run `npm test`, `npm run build`, and commercial terminology audit (`rg`).
- [ ] **T12:** Deploy v7.1 to `chgffgt5-svg/solar-systems-lab-v3`, verify GitHub Actions `deploy.yml`, and execute Desktop (`1280×800`) + Mobile (`390×844`) Live Browser QA with screenshots.
