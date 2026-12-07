# Execution Task List — Solar Collector 3D Digital Twin (v2 Upgrade)

## v1 Baseline (Completed & Verified)
- [x] Core physics, ENU solar geometry, 2D FDM thermal solver, PBR 3D scene, FLIR split-curtain, Exploded view, Touch probe, Sensors, WebAR, Charts, SCADA, Report, PWA, GitHub Pages deploy.

## v2 Upgrades (Mobile Feedback & Defense Polish)
- [x] V2.1 Fix `computeSunEventsAndArc` (strict sunrise-to-sunset solar-hour sweep) & remove stray `rayLine` in `SunDome.js` to eliminate dotted triangle artifact permanently.
- [x] V2.2 Upgrade 3D PBR realism in `CollectorMesh.js`, `SunDome.js`, and `CollectorScene.js` (procedural brushed metal/copper textures, soldered brass T-fittings, EPDM glazing gasket, corner brackets & bolts, inlet/outlet dial gauges, protractor ticks, dynamic sun-elevation color, soft contact shadow).
- [x] V2.3 Upgrade Zoom & Camera Framing in `CollectorScene.js` (`maxDistance = 24`, `minDistance = 0.9`, `far = 120`, smooth pinch/wheel zoom, `+` / `−` / `☀ عرض المسار الكامل` buttons).
- [x] V2.4 Fix `src/sensors/orientation.js` (exclusive `deviceorientationabsolute` vs fallback, true 3D tilt angle `acos(cos β cos γ)` with screen orientation compensation, responsive 360° compass mode).
- [x] V2.5 Update `src/sensors/cameraFlash.js` (`exact: 'user'` front-camera priority with fallback, `1480–1650 W/m²` bright flash scale) + update `scada.js` & `Effects.js` scale + update `tests/sensors.test.js` & `tests/solar.test.js`.
- [x] V2.6 Implement Dynamic Split-Viewport + Compact 1-line KPI ticker + Panel Compact/Peek mode in `layout.css`, `components.css`, `panels.js`, `main.js` so 3D collector is never covered.
- [x] V2.7 Add Reset All (`#btn-reset-all`) restoring entire app state cleanly to initial defaults.
- [x] V2.8 Upgrade Secret Presenter Mode (`src/ui/secretGuide.js`, `src/main.js`) to interactive Tap-to-Explain on any button/control with «تشغيل + شرح» and «شرح فقط» modes (non-occluding mobile rail clearance).
- [x] V2.9 Run `npm test`, `npm run build`, live browser QA (Desktop & Mobile), commit & push to GitHub Pages, verify live HTTPS URL, and deliver Evidence Report.
