# Implementation Tasks — 3-in-1 Solar Energy Systems Dashboard (v3)

- [x] **T0:** Create safe git backup branch `backup/v2-flatplate-defense` and tag `v2-flatplate-defense-backup` pushed to private `origin`.
- [x] **T1:** Update Spec Kit documents (`.specify/constitution.md`, `spec.md`, `plan.md`, `tasks.md`).
- [x] **T2:** Implement Concentrator (PTC) physics & transient 2D thermal solver (`src/physics/concentrator.js`, `src/physics/concentratorThermal.js`) + export shared Ironbow LUT from `src/physics/thermal2d.js`.
- [x] **T3:** Implement Photovoltaic (PV) 60-cell 3-substring Single-Diode I–V/P–V engine & 2D Hot-Spot thermal solver (`src/physics/pv.js`, `src/physics/pvThermal.js`).
- [x] **T4:** Build 3D Museum-Grade `ConcentratorMesh.js` (parabolic trough, evacuated glass + absorber receiver, dynamic 3D ray-tracing reflection beams, HTF particles, FLIR split shader, exploded view, touch probe).
- [x] **T5:** Build 3D Museum-Grade `PvMesh.js` (60-cell silicon matrix with busbars, 3 substrings, rear junction box with 3 bypass diodes, side MPPT inverter, 3D shadow overlay, FLIR split shader, exploded view, cell-level touch probe).
- [x] **T6:** Upgrade `CollectorScene.js` to host all 3 rigs with instant zero-stutter switching, active-rig raycast probe, and shared live wind/irradiance feedback.
- [x] **T7:** Implement Live Dual-Axis I–V & P–V Curves (`src/charts/pvCurves.js`) + 3-System Comparison Bar Chart & PTC Efficiency curve (`src/charts/charts.js`) + system-aware `sankey.js`.
- [x] **T8:** Upgrade `store.js`, `index.html`, CSS (`layout.css`, `components.css`), `drawer.js`, `panels.js`, `report.js`, `secretGuide.js`, and `main.js` to wire the 3-system switcher, Compare view, Live Lab cross-system sensors, and zero `التوأم` terminology.
- [x] **T9:** Add comprehensive Vitest suites (`tests/concentrator.test.js`, `tests/pv.test.js`) and run full `npm test` (33/33) + `npm run build` + PWA cache bump (`solar-twin-v6`).
- [x] **T10:** Run full headless browser interactive QA across Desktop (`1280×800`) and Mobile (`390×844`) for all 3 systems, faults, FLIR, I–V/P–V curves, Compare view, and polish clearance fixes.
- [x] **T11:** Commit & push to private `origin/main` (keeping repo private & old link 404 as requested) and deliver full Evidence Report.
