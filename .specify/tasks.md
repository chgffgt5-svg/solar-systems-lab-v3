# Implementation Tasks — Satellite Roof Picker & 3-System Morphing Benchmark (v7)

- [x] **T0:** Create and push `v6-seamless-backup` git tag on `chgffgt5-svg/solar-systems-lab-v3`, and update `.specify/spec.md`, `.specify/plan.md`, and `.specify/tasks.md` for v7.
- [x] **T1:** Implement `src/physics/sitePlanner.js` (Web Mercator helpers, `createDefaultRoofRectangle`, `computeRoofPolygonMetrics`, `computeObstacleFromMapPin`, `ROOF_MAP_PRESETS`, `fetchSiteClimate`, `fetchNearbyBuildingHeight`, `searchMapLocation`, `evaluateRoofThreeSystemBenchmark`).
- [x] **T2:** Implement `src/ui/roofMapModal.js` (`RoofMapController` native Canvas satellite/OSM tile map, polygon roof drawing, neighbor obstacle pin, search, GPS, presets, live readouts, and height sliders).
- [x] **T3:** Extend `src/state/store.js` with `roofMapOpen`, `siteRoof`, and `benchmark` state; update `src/scene/ShadingStudioMesh.js` to scale roof slab from `roofAreaM2`.
- [x] **T4:** Update `src/ui/panels.js`, `src/ui/drawer.js`, `src/ui/secretGuide.js`, `src/styles/layout.css`, and `src/styles/components.css` with top header roof button, `#bench-stage-hud`, `#roof-map-modal`, live `0%→100%` benchmark cards, `#bench-winner-card`, and mobile non-overlap rules.
- [x] **T5:** Wire `RoofMapController`, `applyRoofSiteSelection`, animated `0%→100%` 3-system morphing loop (`startRoofBenchmark`/`finishRoofBenchmark`), Scenario 1 update, and `sw.js` bump (`solar-suite-v7`) in `src/main.js`.
- [x] **T6:** Add unit tests in `tests/sitePlanner.test.js`, run `npm test`, `npm run build`, and commercial terminology audit (`rg`).
- [x] **T7:** Mark Spec Kit criteria complete, commit & push to `origin main`, wait for GitHub Actions deploy, and execute live Desktop (`1280×800`) + Mobile (`390×844`) browser QA with screenshots.
