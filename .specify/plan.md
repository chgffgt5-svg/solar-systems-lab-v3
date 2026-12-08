# Architecture & Implementation Plan — 3-in-1 Solar Energy Systems Dashboard (v3)

## 1. Modular 3-System Architecture
To preserve 100% of the proven Flat Plate system while delivering museum-grade Concentrator (PTC) and PV System engines at 60fps on mobile Android Chrome:

```
src/
├── physics/
│   ├── solar.js                 # Shared universal ENU astronomy, DNI/G_b/G_d/G_t, arc
│   ├── collector.js             # System 1: Flat Plate HWB + ASHRAE 93 + faults
│   ├── thermal2d.js             # System 1: Flat Plate 32×24 2D FDM + Ironbow LUT (exported for reuse!)
│   ├── concentrator.js          # System 2: PTC single-axis tracking, DNI, γ(δθ), Duffie & Beckman, 24h yield
│   ├── concentratorThermal.js   # System 2: PTC 24×20 axial/circumferential transient 2D FDM (mirror/glass/absorber)
│   ├── pv.js                    # System 3: 60-cell 3-substring Single-Diode I-V/P-V solver, wind-cooled NOCT, faults
│   └── pvThermal.js             # System 3: 30×20 cell-mapped 2D FDM with reverse-bias Hot-Spot heating
├── scene/
│   ├── CollectorScene.js        # Shared WebGLRenderer, RoomEnvironment, OrbitControls, SunDome, multi-rig host & raycast router
│   ├── CollectorMesh.js         # System 1 3D Rig (Flat Plate)
│   ├── Effects.js               # System 1 3D Effects (particles, steam, wind, irradiance)
│   ├── ConcentratorMesh.js      # System 2 3D Rig (Parabolic Trough, HCE glass+tube, dynamic 3D reflected rays, HTF flow, FLIR shader)
│   ├── PvMesh.js                # System 3 3D Rig (60 cells, 3 substrings, busbars, rear J-box D1-D3, MPPT inverter, 3D shade overlay, FLIR shader)
│   └── SunDome.js               # Shared ENU Sun sphere, dotted trajectory arc, studio pedestal
├── charts/
│   ├── charts.js                # Daily Yield, ASHRAE 93 / PTC Efficiency Curve, and 3-System Comparison Bar Chart
│   ├── pvCurves.js              # Live Dual-Axis I–V & P–V Characteristic Curves with MPP + Double-Peak markers
│   ├── scada.js                 # Shared rolling oscilloscope (adapts channel 2 label/scale per system: T_out or P_ac/T_cell)
│   └── sankey.js                # Shared strictly conserved energy balance bar/waterfall
├── state/
│   └── store.js                 # Adds activeSystem ('flatplate'|'concentrator'|'pv') + ptcParams/ptcFaults + pvParams/pvFaults
├── ui/
│   ├── drawer.js                # Adds 'compare' view + system-aware titles
│   ├── panels.js                # System switcher + dynamic KPI cards, Faults, Params, Compare view
│   ├── secretGuide.js           # Expanded interactive tap-to-explain library covering all 3 systems & comparison
│   └── report.js                # System-aware formal printable lab report + 3-system cross-comparison table
└── main.js                      # Clean system-dispatched simulation loop, memoized daily caches, unified sensor coupling
```

## 2. Shared Ironbow FLIR Shader & Raycast Contract
- Export `buildIronbowLUT()` from `src/physics/thermal2d.js` so all 3 thermal solvers share the identical scientific FLIR Ironbow palette.
- Every 3D rig implements a clean interface:
  - `root` (`THREE.Group`) toggled via `.visible` (zero scene rebuild on system switch!).
  - `setOrientation(tiltDeg, azDeg, extra)`
  - `setExplode(v)`, `setGlassOpacity(v)`
  - `setFlir(enabled, splitX, canvasW)`
  - `updateThermalTexture(rgba, nx, ny)`
  - `getPickTargets()` and `mapHitToProbe(hit)` → `{ u, v, hitObjectName }`
- `CollectorScene.js` hosts `flatPlateMesh`, `concentratorMesh`, and `pvMesh` inside `this.scene`, routing orientation, FLIR, explode, camera framing, and touch probe to the active rig seamlessly.

## 3. Physics Cross-Consistency & Verification Plan
- Unit Tests (`tests/`):
  - Keep all 23 existing tests passing (`solar.test.js`, `collector.test.js`, `thermal2d.test.js`, `sensors.test.js`).
  - Add `tests/concentrator.test.js` (single-axis tracking, DNI sensitivity, tracking defocus intercept drop, vacuum loss heating outer glass, HTF stagnation transient rise).
  - Add `tests/pv.test.js` (STC 400W accuracy, partial shading staircase I–V + double-peak P–V, bypass diode failure hot-spot `>115°C` in FLIR grid, wind cooling increasing PV power & $V_{oc}$).
- Browser Interactive QA:
  - Verify all 3 systems, 3D renders, FLIR split curtain, touch probe, faults, live I–V/P–V curves, 3-system comparison chart, and mobile `390×844` layout with zero console errors.
