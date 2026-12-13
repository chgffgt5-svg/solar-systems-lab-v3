# Functional & Technical Specification — Seamless 3-in-1 Solar Engineering Platform (v6)

## 1. Mission & Product Direction
Upgrade the 3-in-1 Solar Energy Platform (FPC + PTC + PV + Shading Studio) into a cohesive, seamless, commercial/engineering-grade dashboard:
- **Zero Regression:** Preserve 100% of FPC, PTC, PV, Shading Studio, Sizing, Field Audit, Compare, WebAR, Offline PWA, and Secret Mode capabilities.
- **Commercial Enterprise Terminology:** 100% commercial/engineering UI outside `src/ui/secretGuide.js` (zero forbidden academic words or `توأم` outside `src/ui/secretGuide.js`).

## 2. Seamless UX & Navigation Overhaul
- **Zero Auto-Prompt Distractions:** Remove all automatic `promptShowCharts` notification bars on edits/faults/scans; charts remain instantly accessible on demand via the top `📊` modal button.
- **Persistent Sun Control Pill (`#sun-control-pill`):** Floating capsule directly above the bottom KPI strip with Play/Pause (`▶`/`⏸`), live hour slider (`05:30–18:30`), clock readout, 1-tap season cycle (`☀ صيف` / `◐ اعتدال` / `❄ شتاء`), and instant Showcase Scenarios button (`⚡ سيناريوهات`) — usable on top of any active sheet (`monitor`, `faults`, `shading`, `compare`, etc.) without switching to `sunpath`.
- **De-cluttered Main Dock:** Remove Phone Field Sensors (`القياس الميداني الحي`) from the primary bottom dock and relocate it into Group 5 of the Slide-Out Drawer (`أدوات ميدانية ثانوية`).
- **5-Group Organized Drawer (`src/ui/drawer.js`):**
  1. `1. المراقبة والأعطال الحية` (`monitor`, `faults`)
  2. `2. استوديو التظليل والتخطيط 2.0` (`shading`)
  3. `3. التحجيم، التكلفة، والصيانة الذكية` (`sizing`, `audit`)
  4. `4. المقارنة، صلاحية الموقع، والتقارير` (`compare`, `report`)
  5. `5. أدوات ميدانية ثانوية والإعدادات` (`open-livelab`, `ar`, `params`, `sunpath`)
- **Tap-to-Inspect Live KPI Formula Popover (`#kpi-formula-popover`):** Tapping any of the 4 KPI cards opens a compact live formula overlay displaying the exact governing equation and live substituted numbers for the active mode (`flatplate`, `concentrator`, `pv`, or `shading`).
- **4 Instant Engineering Showcase Scenarios (`#popover-scenarios`):**
  1. Site Suitability & Weather Stress Comparison (`compare` + cloud/wind test)
  2. PV Hot-Spot Thermal Inspection (`pv` + `faults` + `bypassDiodeFail` + FLIR curtain)
  3. Shading Studio Full-Day Cycle Scan & Resolution (`shading` + Dec 21 tight pitch + full scan)
  4. Cool Roof Passive Cooling Dual-Use (`shading` + `benefit` cooling mode)

## 3. Shading Studio 2.0 (`src/physics/shadingStudio.js` & `src/charts/shadingCharts.js`)
- **Full-Day Continuous Cycle Scan (`computeFullDayShadowScan`):**
  - Sweeps `06:30 → 17:30` continuously without pausing repeatedly on every shadow hit.
  - Produces a unified **Scan Report Card** listing all contiguous shaded intervals (`startStr – endStr`, cause, peak geometric & electrical loss%) with clickable jump-to-hour chips.
  - Computes physics-based Auto-Fix (`recommendedPitchM` for rows, `recommendedSetbackM` for obstacles) with quantified **Before vs After** annual comparison (`SAF %`, `kWh/yr`, `$/yr`), preserves pre-fix `appliedFix` baseline gains, marks `peakClear` (`08:30–15:30`) vs sunrise/sunset `isEdgeSun` intervals, and shows a Landscape orientation hint when in Portrait mode.
- **Isolated Obstacle Analytics (`computeObstacleSetbackM`, `computeObstacleIsolatedLoss`):**
  - Quantifies the isolated annual energy/financial impact (`%`, `h/yr`, `kWh/yr`, `$/yr`) of the active 3D obstacle (building/parapet/tower) and provides a 1-tap safe Setback (`Setback m`) applicator.
- **Live Orientation I–V / P–V Contrast Canvas (`drawShadingIvPreview`):**
  - Compact live P–V curve preview inside Shading Studio Tab 1 showing why `Portrait` collapses (~80% drop) while `Landscape` preserves ~67% via bypass diodes.

## 4. Financial 25-Year Cashflow, Smart Maintenance & Site Suitability (`src/physics/engineeringTools.js`)
- **25-Year Financial Model & Chart (`computeSystemSizing` + `drawCashflow25YrChart`):**
  - Extends all 3 systems with `lcoeUsdKwh`, `gridParityPct`, `npvUsd`, `irrPct`, `netProfit25YrUsd`, `annualOmUsd` (`1.5%/yr` O&M + `0.5%/yr` degradation), and 26-point `cashflow25Yr` array plotted with Break-Even marker.
- **Smart Maintenance Decision Engine (`evaluateMaintenanceDecision`):**
  - Evaluates field PR% + system capacity + electricity tariff + cleaning visit cost → classifies into `none` (`لا يحتاج صيانة`), `scheduled` (`صيانة وقائية مجدولة`), or `urgent` (`صيانة عاجلة مطلوبة`), computes daily/monthly financial bleed and cleaning payback days, and supplies a 4-step system-specific diagnostic checklist.
- **Site Suitability & Optimal Technology Engine (`evaluateSiteSuitability`):**
  - Uses live GPS latitude, cloud clarity, ambient temperature, and wind speed to score solar suitability (`suitabilityScore%`, `suitabilityGrade`, `pshDay`, `annualGhiKwhM2`, `dniSharePct`) and recommend the best technology (`PV` vs `FPC` vs `PTC`) with clear engineering justification.

## 5. Per-System Fault View Micro-Enhancements
- **FPC:** Live `ΔT = T_out - T_in`, heat removal factor `F_R`, and Stagnation/Boil (`>95°C`) status badge.
- **PTC:** Live Optical vs Thermal Loss breakdown split bar (`فقد بصري` vs `فقد حراري`).
- **PV:** Live 3-Substring Bypass Diode (`D1, D2, D3`) status chips (`سليم` / `تجاوز نشط` / `عطل Hot-Spot!`) + live Hot-Spot (`>=95°C`) alert banner.

## 6. Acceptance Criteria (v6)
- [x] Safe backup tag `v5-shading-backup` pushed to `origin` (`chgffgt5-svg/solar-systems-lab-v3`).
- [x] All Vitest suites pass 100% including new v6 tests in `tests/shadingStudio.test.js` and `tests/engineeringTools.test.js` (`8` files, `46/46` passed).
- [x] `npm run build` succeeds with zero errors.
- [x] Commercial terminology audit (`rg -n "دكتور|أستاذ|طالب|باحث|مناقشة|توأم" index.html src/ --glob '!src/ui/secretGuide.js'`) returns zero matches.
- [x] Live browser verification on `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` (Desktop `1280×800` & Mobile `390×844`) confirms zero console errors, zero mobile overlap, zero auto-popups, and all v6/v6.1 features working smoothly.
