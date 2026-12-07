# Architecture & Implementation Plan — Solar Collector 3D Digital Twin

## 1. Tech Stack & Deployment Strategy
- **Core Stack:** Vite 6 + Vanilla ES Modules (zero heavy UI framework overhead) + **Three.js** (bundled locally via npm) + Pure Canvas 2D scientific charts & oscilloscope + Vanilla CSS3 Design System.
- **Why this stack:**
  - Ultra-fast load time on Android Chrome mobile networks, zero CDN failure risk in university defense halls.
  - Full **Offline PWA** via `manifest.webmanifest` + Service Worker (`public/sw.js`) caching all bundled assets.
  - Compiles to a clean static `dist/` folder deployable directly to **GitHub Pages** (trusted HTTPS URL for all sensors) AND optionally exportable as a standalone single-file build if ever needed.
- **Verification Stack:**
  - **Vitest** for automated unit tests of solar astronomy (NH/SH/Equator), Hottel-Whillier-Bliss thermal math, ASHRAE 93, 2D FDM solver, fault diagnostics, and flashlight/wind signal processors.
  - **Live Browser Verification** (running the built app via local preview server + inspecting every view, clicking every button/toggle/fault/tab, testing desktop & mobile viewports, and visually inspecting screenshots).

## 2. Project Directory Structure
```
/home/antigravity/solar-collector-twin/
├── .specify/
│   ├── constitution.md
│   ├── spec.md
│   ├── plan.md
│   └── tasks.md
├── index.html
├── package.json
├── vite.config.js
├── public/
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icon.svg
├── src/
│   ├── main.js                   # App bootstrap, state store, animation loop, event wiring
│   ├── styles/
│   │   ├── tokens.css            # Obsidian Graphite & Burnished Copper design tokens
│   │   ├── layout.css            # Mobile-first RTL layout, slide drawer, responsive breakpoints
│   │   ├── components.css        # Cards, sliders, FLIR curtain handle, SCADA, AR HUD, secret sheet
│   │   └── print.css             # Clean formal light-mode @media print lab report
│   ├── state/
│   │   └── store.js              # Central reactive state + URL/localStorage persistence
│   ├── physics/
│   │   ├── solar.js              # Universal ENU vector astronomy, EoT, clear-sky, tilt optimization
│   │   ├── collector.js          # Hottel-Whillier-Bliss, ASHRAE 93, energy Sankey, Ideal Twin diagnostics
│   │   └── thermal2d.js          # Real-time 32x24 2D FDM conduction + advection solver + FLIR Ironbow LUT
│   ├── sensors/
│   │   ├── gps.js                # Geolocation API with hemisphere detection & manual fallback
│   │   ├── orientation.js        # DeviceOrientation / Absolute Compass + smoothing + haptic/audio lock
│   │   ├── cameraFlash.js        # Front-camera 3-state AE-resistant hotspot/luma irradiance detector
│   │   ├── micWind.js            # Web Audio API broadband blowing detector (noiseSuppression: false)
│   │   └── arFinder.js           # Rear-camera WebAR Sun-path & optimal alignment reticle engine
│   ├── scene/
│   │   ├── CollectorScene.js     # Three.js renderer, PMREM studio env, OrbitControls, raycast thermal probe
│   │   ├── CollectorMesh.js      # Layered PBR 3D collector (frame, insulation, 2D thermal plate, 8 copper risers, Z/U manifolds, glazing, dust, exploded animation)
│   │   ├── Effects.js            # Flow particles, boiling steam bubbles, wind streamlines, copper irradiance arrows
│   │   └── SunDome.js            # Exact ENU Sun sphere, dotted trajectory arc, compass rose, shadows
│   ├── charts/
│   │   ├── charts.js             # High-DPI Canvas Daily Yield chart & ASHRAE 93 dual-twin curve
│   │   ├── scada.js              # High-DPI real-time rolling SCADA oscilloscope
│   │   └── sankey.js             # Live Energy Balance waterfall visualization
│   └── ui/
│       ├── drawer.js             # RTL slide-out drawer & section routing
│       ├── panels.js             # All 6 section UI controllers (Monitor/LiveLab, SunPath, Faults, AR, Params, Report)
│       ├── secretGuide.js        # Presenter secret cheat-sheet (333 / 3-tap) synced to active view
│       └── report.js             # Dynamic lab report generator with chart image snapshots
└── tests/
    ├── solar.test.js             # NH/SH/Equator sunrise, noon, sunset, incidence angle verification
    ├── collector.test.js         # HWB, ASHRAE 93, energy conservation, fault diagnostics verification
    ├── thermal2d.test.js         # 2D FDM grid convergence, U-flow asymmetry, blocked tube hot-streak
    └── sensors.test.js           # AE-resistant flashlight state machine & wind energy filter tests
```

## 3. Critical 3D & Mathematical Coupling Details
1. **Unified World Space (Three.js Y-up right-handed):**
   - `+X = East`, `+Y = Up`, `-Z = North`, `+Z = South`.
   - World vector from ENU `(E, N, U)` is ALWAYS `(E, U, -N)`.
   - Collector pivot sits at origin `(0, 0.85, 0)`:
     - Yaw rotation around Y aligns collector front face (`+Z` in local space) to compass azimuth `A_c`:
       - Local `+Z` rotated by `yaw = Math.PI - A_c_rad` around `+Y`:
         - When `A_c = 180° (South)`: `yaw = 0` → local `+Z` points to `+Z (South)` ✅
         - When `A_c = 0° (North)`: `yaw = π` → local `+Z` points to `-Z (North)` ✅
         - When `A_c = 90° (East)`: `yaw = +π/2` → local `+Z` rotates to `+X (East)` ✅
         - When `A_c = 270° (West)`: `yaw = -π/2` → local `+Z` rotates to `-X (West)` ✅
     - Tilt rotation around local X: panel lies horizontally when `β = 0°` (glass normal = `+Y`) and faces forward `+Z` when `β = 90°`:
       - Rotating local `+Y` by `+β` around `+X` gives `(0, cos β, sin β)` → tilts glass normal forward toward local `+Z` by `β`! ✅
     - Let's verify resulting world glass normal for ANY `(β, A_c)`:
       - Local normal `(0, cos β, sin β)` rotated by `yaw = π - A_c` around `Y`:
         - `x' = sin β * sin(π - A_c) = sin β * sin(A_c) = n_E` ✅
         - `y' = cos β = n_U` ✅
         - `z' = sin β * cos(π - A_c) = -sin β * cos(A_c) = -n_N` ✅
       - **100% MATHEMATICALLY IDENTICAL** to `src/physics/solar.js`!
2. **FLIR Split-Screen Curtain Implementation:**
   - Dual-pass or custom Shader/Material blend on the collector's absorber plate, copper tubes, and manifolds driven by a uniform `uFlirSplit` (`0.0` to `1.0` screen-space X coordinate) + live `DataTexture` updated every frame from `thermal2d.js` mapped through an accurate 256-entry **Ironbow FLIR color ramp** (deep indigo → magenta → orange → bright yellow → white-hot) with glass automatically becoming semi-transparent on the FLIR side so thermal radiation reads clearly like a real LWIR camera!
   - Draggable vertical handle overlay on the canvas lets the user wipe smoothly across the 3D collector with one finger.
3. **Touch Thermal Probe:**
   - Raycasts onto the absorber plate & riser tubes; converts hit UV `(u, v)` directly into `(ix, iy)` lookup on the 2D FDM thermal grid and displays a crisp crosshair + exact temperature tag (`°C`) + component label (e.g., `أنبوب نحاسي #4 — 94.6°C`) anchored in 3D screen space.

## 4. Verification & Testing Strategy
1. Run `npm test` (Vitest) covering all mathematical, astronomical (both hemispheres), thermal, FDM, and sensor-algorithm invariants.
2. Run `npm run build` and verify zero bundle warnings/errors and clean PWA asset emission.
3. Start local server (`vite preview`) and run full interactive browser verification across:
   - Mobile viewport (Android portrait `390×844`) & Desktop viewport (`1280×800`)
   - Every drawer view, every button, Live Lab controls, Exploded View, FLIR curtain, Touch thermal probe, 24h playback, Northern & Southern hemisphere switch, all 4 faults + diagnostic twin, AR simulator fallback, Print report layout, and Secret mode (`333` & 3-tap).
   - Inspect screenshots directly to verify visual excellence and zero overlaps/clipping/errors.
