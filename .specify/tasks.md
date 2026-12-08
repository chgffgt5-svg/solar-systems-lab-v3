# Implementation Tasks — Shading Studio & Planning Engine (v5)

- [x] **T0:** Push safe backup tag `v4-enterprise-backup` to `origin` and `v3`.
- [x] **T1:** Update `.specify/spec.md` and `.specify/tasks.md`.
- [x] **T2:** Build `src/physics/shadingStudio.js` (exact Solar Profile Angle inter-row shading, Portrait vs Landscape vs Half-Cut electrical loss, Winter 9–15h Safe Pitch, Auto-Optimize Pitch sweep, 3D Obstacle ray-box intersection, 12×24 Heatmap + Horizon Skyline, 4-Season Audit, and 3 Dual-Use Shade Benefit models).
- [x] **T3:** Build lightweight 60fps `src/scene/ShadingStudioMesh.js` (3-row 3D array with Portrait⇄Landscape rotation, real-time amber/red shaded-strip highlight, cool blue under-roof thermal zone, toggleable 3D obstacle) + dynamic shadow frustum expansion in `SunDome.js` & `CollectorScene.js`.
- [x] **T4:** Add 3 high-DPI scientific charts in `src/charts/shadingCharts.js`: `drawAnnualHeatmap12x24()`, `drawHorizonObstructionChart()`, and `drawGcrTradeoffChart()`.
- [x] **T5:** Wire `shading` studio into `store.js`, `drawer.js`, `panels.js` (4th top tab `◩ التظليل` + 3 clean sub-tabs + Auto-Scan & Pause-on-Shadow intervention card + 4-Season Audit cards + Charts Modal support), `secretGuide.js`, `main.js`, and bump `sw.js` (`solar-suite-v3`).
- [x] **T6:** Add `tests/shadingStudio.test.js`, run full `npm test` + `npm run build` + commercial terminology audit.
- [x] **T7:** Commit, push to `v3` & `origin`, wait for GitHub Actions deploy, and verify live on `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` (Desktop & Mobile) with browser QA and visual inspection.
