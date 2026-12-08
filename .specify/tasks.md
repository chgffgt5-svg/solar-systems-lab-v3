# Implementation Tasks — Enterprise 3-in-1 Solar Engineering Suite (v4)

- [x] **T0:** Create safe git tag `v3-suite-baseline-backup` on both private `origin` and `v3`.
- [x] **T1:** Update `.specify/spec.md` and `.specify/tasks.md`.
- [ ] **T2:** Create `src/physics/engineeringTools.js` (PV/PTC/FPC Sizing & ROI, Winter Solstice Row-Pitch geometry, Tilt/Azimuth Loss, IEC 61724 PR Audit & RMSE, UTF-8 BOM Excel CSV generator) + `drawRowPitchSchematic()` in `src/charts/charts.js`.
- [ ] **T3:** Refactor UI wording across `panels.js`, `drawer.js`, `report.js`, `main.js` to 100% commercial/industrial engineering terminology (zero academic terms outside `secretGuide.js`).
- [ ] **T4:** Implement 3-Pillar Categorized Drawer (`drawer.js`), clean 3-tab Top Bar + `📊 المخططات` button, Progressive Disclosure Faults panel, Smart Charts Prompt (`#charts-prompt-bar`), and Full-Size On-Demand Charts Modal (`#charts-modal`) in `panels.js`, `layout.css`, `components.css`, `main.js`, and `secretGuide.js`.
- [ ] **T5:** Wire new `sizing` and `audit` views + real `.csv` file download + bump PWA cache (`solar-suite-v2`).
- [ ] **T6:** Add `tests/engineeringTools.test.js`, run full `npm test` + `npm run build` + terminology audit (`rg`).
- [ ] **T7:** Run live browser interactive QA on Desktop (`1280×800`) and Mobile (`390×844`) verifying Sizing/Row-Pitch diagram, Field Audit PR%, Progressive Faults, Smart Charts Prompt -> Charts Modal, and 0 console errors.
- [ ] **T8:** Commit, push to `v3` & `origin`, wait for GitHub Actions deploy, verify live `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` (`HTTP 200`) and old link (`HTTP 404`), and deliver Evidence Report.
