# Implementation Tasks — Seamless Solar Engineering Platform (v6)

- [x] **T0:** Bootstrap environment (`npm ci`), verify baseline `npm test` (42 tests), and push `v5-shading-backup` tag to `origin`.
- [x] **T1:** Update Spec Kit files (`.specify/spec.md`, `.specify/plan.md`, `.specify/tasks.md`) for v6.
- [x] **T2:** Extend `src/physics/shadingStudio.js` with `computeObstacleSetbackM`, `computeObstacleIsolatedLoss`, and `computeFullDayShadowScan`.
- [x] **T3:** Extend `src/physics/engineeringTools.js` with 25-year financial modeling (`LCOE`, `IRR`, `NPV`, `O&M`, `cashflow25Yr`), `evaluateMaintenanceDecision`, and `evaluateSiteSuitability`.
- [x] **T4:** Add `drawCashflow25YrChart` in `src/charts/charts.js` and `drawShadingIvPreview` in `src/charts/shadingCharts.js`.
- [x] **T5:** Overhaul navigation, shell, and sheets in `src/ui/drawer.js`, `src/ui/panels.js`, `src/styles/layout.css`, and `src/styles/components.css` (remove `#charts-prompt-bar`, move sensors to Drawer Group 5, add `#sun-control-pill`, `#kpi-formula-popover`, `#popover-scenarios`, Shading 2.0 report/setback/preview, Sizing 25-yr Cashflow/LCOE, Audit Smart Maintenance, Compare Site Suitability, and Faults micro-enhancements).
- [x] **T6:** Wire runtime, continuous full-day scan loop, state (`src/state/store.js`), `src/main.js`, `src/ui/secretGuide.js`, and bump `public/sw.js` (`solar-suite-v6`).
- [x] **T7:** Add comprehensive Vitest unit tests in `tests/shadingStudio.test.js` and `tests/engineeringTools.test.js`, run `npm test`, `npm run build`, and commercial terminology audit.
- [x] **T8:** Commit, push to `origin` (`solar-systems-lab-v3`), wait for GitHub Actions deploy, and execute live Desktop + Mobile browser QA with screenshots (including v6.1 adaptive WebGL/software-GL pacing, wall-clock scan progression, and Shading Auto-Fix baseline/peak-clearance polish).
