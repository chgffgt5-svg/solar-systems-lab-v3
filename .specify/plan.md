# Architecture & Implementation Plan — Solar Engineering Platform 3D (v6)

## 1. Module Boundaries & Responsibilities
```
src/
├── physics/
│   ├── shadingStudio.js      # + computeObstacleSetbackM, computeObstacleIsolatedLoss, computeFullDayShadowScan
│   ├── engineeringTools.js   # + 25yr LCOE/IRR/NPV/cashflow in computeSystemSizing, evaluateMaintenanceDecision, evaluateSiteSuitability
│   └── (solar.js, collector.js, concentrator.js, pv.js, thermal solvers unchanged)
├── charts/
│   ├── charts.js             # + drawCashflow25YrChart(canvas, sizingRes)
│   └── shadingCharts.js      # + drawShadingIvPreview(canvas, instant, orientationMode)
├── state/
│   └── store.js              # Remove chartsPrompt* flags; add activeKpiFormula, scenariosOpen
├── ui/
│   ├── drawer.js             # Reorganized into 5 logical groups; Group 5 hosts Phone Sensors (open-livelab)
│   ├── panels.js             # Remove #charts-prompt-bar & dock sensor toggle; add #sun-control-pill, #kpi-formula-popover, #popover-scenarios, upgraded Shading/Sizing/Audit/Compare/Faults UIs
│   └── secretGuide.js        # Add entries for btn-open-scenarios, btn-pill-play, btn-pill-season; update btn-sh-scan
├── styles/
│   ├── layout.css            # Desktop bottom:136px sheet offset; non-overlapping mobile split positioning for #sun-control-pill
│   └── components.css        # Styles for sun-control-pill, kpi-formula-popover, scenarios-popover, scan-progress-bar, maintenance/suitability/diode/loss-split UI
└── main.js                   # Continuous full-day scan loop, KPI tap formula popovers, Scenarios controller, Sun Pill controller, zero promptShowCharts
```

## 2. Viewport & Mobile Non-Overlap Strategy (`390×844` & `1280×800`)
- **Desktop (`>= 960px`):**
  - `.bottom-dock` houses `#sun-control-pill` + `.kpi-strip` (and `#livelab-tray` when opened from Drawer Group 5).
  - `.section-sheet` sits on the right column with `bottom: 136px`, clearing `.sun-control-pill` and `.kpi-strip`.
- **Mobile (`<= 959px`):**
  - In `monitor` view: `#sun-control-pill` flows naturally inside `.bottom-dock` directly above the 2×2 `.kpi-strip`.
  - When `#app.split-mobile-panel` is open (any sheet open, excluding `ar`, `report`, and `liveLabOpen`):
    - `#sun-control-pill` switches to `position: fixed; top: calc(46dvh - 44px); right: 10px; left: 56px; z-index: 25;` (78dvh - 44px when `panel-compact` is active), clearing both the `40px` left `.scene-tool-rail` (`left: 12px`) and `.section-sheet` below.
    - `#sun-control-pill` hides automatically during `ar`, `report`, or when `#livelab-tray` is open so nothing collides.

## 3. Verification Matrix
1. **Unit Tests (`npm test`):**
   - Preserve all 42 existing tests across 8 suites.
   - Add tests in `tests/shadingStudio.test.js` for `computeFullDayShadowScan`, `computeObstacleSetbackM`, and `computeObstacleIsolatedLoss`.
   - Add tests in `tests/engineeringTools.test.js` for 25-year `lcoeUsdKwh` / `irrPct` / `npvUsd` / `cashflow25Yr`, `evaluateMaintenanceDecision`, and `evaluateSiteSuitability`.
2. **Build (`npm run build`):** Zero bundle errors.
3. **Commercial Terminology Audit (`rg`):** Zero occurrences of academic keywords or `توأم` outside `src/ui/secretGuide.js`.
4. **Live Browser QA (`https://chgffgt5-svg.github.io/solar-systems-lab-v3/`):**
   - Desktop `1280×800` & Mobile `390×844` verification with 0 console errors and screenshots.
