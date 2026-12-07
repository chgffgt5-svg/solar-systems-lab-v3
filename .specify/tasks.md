# Execution Task List — Solar Collector 3D Digital Twin

## Phase 1 — Project Foundation & Design System
- [x] T1.1 Initialize project directory `/home/antigravity/solar-collector-twin`, `package.json`, `vite.config.js`, install `three` and `vitest`.
- [x] T1.2 Create PWA assets (`public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`) and RTL `index.html`.
- [x] T1.3 Build Obsidian Graphite & Burnished Copper Vanilla CSS design system (`tokens.css`, `layout.css`, `components.css`, `print.css`).

## Phase 2 — Physics, Astronomy & 2D FDM Thermal Engine + Unit Tests
- [x] T2.1 Implement `src/physics/solar.js` (exact ENU vector astronomy, EoT, clear-sky, hemisphere equator-lock, daily optimal tilt, 24h curve generator).
- [x] T2.2 Implement `src/physics/collector.js` (Hottel-Whillier-Bliss, wind-coupled $U_L$, ASHRAE 93, Sankey energy balance, 4 fault models, Ideal Twin & automated diagnostics).
- [x] T2.3 Implement `src/physics/thermal2d.js` (real-time 32×24 2D FDM solver with transient thermal capacitance, Z/U flow maldistribution, blocked riser hot-streak, stagnation boiling, Ironbow FLIR LUT, auto-ranging).
- [x] T2.4 Implement unit tests (`tests/solar.test.js`, `tests/collector.test.js`, `tests/thermal2d.test.js`) verifying Northern/Southern hemispheres, noon alignment, conservation, and fault signatures.

## Phase 3 — 3D PBR Scene, FLIR Split-Curtain, Exploded View & Effects
- [x] T3.1 Implement `src/scene/CollectorMesh.js` (anodized aluminum frame, articulated tilt stand + exterior brass protractor arc, rockwool insulation, selective absorber plate with dynamic 2D thermal/FLIR shader, 8 copper risers + dynamic Z/U outlet manifold switching, tempered low-iron glass + dust layer, smooth 5-layer Exploded View).
- [x] T3.2 Implement `src/scene/Effects.js` (animated fluid flow particles with per-riser velocity & temperature color, boiling steam bubbles, 3D wind streamlines, Live Lab copper irradiance arrows & responsive spotlight).
- [x] T3.3 Implement `src/scene/SunDome.js` (exact ENU Sun sphere, dotted trajectory arc strictly in front of equator-facing glass, cardinal compass rose, soft directional shadows).
- [x] T3.4 Implement `src/scene/CollectorScene.js` (WebGLRenderer, PMREM RoomEnvironment studio lighting, OrbitControls, responsive mobile/desktop framing, FLIR screen-space split-curtain synchronization, Raycaster touch thermal probe).

## Phase 4 — Android Hardware Sensors & WebAR Sun Finder + Unit Tests
- [x] T4.1 Implement `src/sensors/gps.js`, `src/sensors/orientation.js` (equator-lock + free 360° compass, low-pass smoothing, optimal-angle hysteresis lock with vibration & Web Audio chime).
- [x] T4.2 Implement `src/sensors/cameraFlash.js` (3-state AE-resistant hotspot + saturation + contrast irradiance engine with ambient room calibration button).
- [x] T4.3 Implement `src/sensors/micWind.js` (Web Audio broadband wind blowing detector with noiseSuppression/AGC disabled).
- [x] T4.4 Implement `src/sensors/arFinder.js` (rear-camera WebAR Sun trajectory + optimal alignment reticle + indoor manual North calibration + desktop sky simulator fallback).
- [x] T4.5 Add sensor algorithm unit tests (`tests/sensors.test.js`).

## Phase 5 — Charts, SCADA Oscilloscope, UI Views, Lab Report & Secret Mode
- [x] T5.1 Implement `src/charts/charts.js` (Daily Yield & Dual-Twin ASHRAE 93 Canvas charts), `src/charts/scada.js` (Live SCADA Oscilloscope), and `src/charts/sankey.js` (Live Energy Balance).
- [x] T5.2 Implement `src/state/store.js`, `src/ui/drawer.js`, `src/ui/panels.js`, `src/ui/report.js`, `src/ui/secretGuide.js`, and `src/main.js`.
- [x] T5.3 Wire every control, button, slider, secret trigger (`333` & 3-tap header), and Live Lab progressive disclosure cleanly.

## Phase 6 — Comprehensive Testing, Visual Inspection & Delivery
- [x] T6.1 Run full `vitest` suite (17/17 passing).
- [x] T6.2 Run `npm run build` (clean offline PWA static bundle in `dist/`).
- [x] T6.3 Perform multi-pass interactive browser verification across Desktop (1280×800) & Mobile Portrait (390×844) with zero console/page errors and visual inspection of screenshots.
- [x] T6.4 Deliver final Evidence Report and GitHub Pages / Netlify HTTPS deployment guidance.
