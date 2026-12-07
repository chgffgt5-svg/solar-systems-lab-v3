# Execution Task List — Solar Collector 3D Digital Twin (v3 Precision & Smoothness)

## Backup Safety Gate
- [x] V3.0 Created & pushed safe backup tag `v1-stable-backup` and branch `backup/v1-stable` at commit `ff6a051` before any edits.

## v3 Precision Fixes & Mobile Smoothness
- [x] V3.1 Fixed Room Light Calibration in `src/sensors/cameraFlash.js` (stores ceiling-lamp `satRatio`, `p98Luma`, `contrast`, `meanLuma` baseline, auto-starts front camera if pressed early, visual `مُعايَر ✓` confirmation).
- [x] V3.2 Upgraded Secret Mode to unobtrusive `#secret-pill` + on-demand compact Pop-up Modal `#secret-sheet` (`src/ui/secretGuide.js`, `src/styles/components.css`, `src/main.js`).
- [x] V3.3 Tightened Touch Thermal Probe hit-zone using direct 3D raycast object classification (`riser_X` vs `absorber_plate`, tolerance `<= 0.42`) in `src/scene/CollectorScene.js` & `src/physics/thermal2d.js`.
- [x] V3.4 Replaced blocked-tube slider with 1–8 numbered buttons (`#btn-tube-1`..`#btn-tube-8`) in `src/ui/panels.js` & `src/main.js`.
- [x] V3.5 Auto-return collector tilt to optimal angle when stopping phone tilt sensor in Live Lab (`restoreOptimalTilt` in `src/main.js`).
- [x] V3.6 Eliminated mobile micro-stutter via memoized daily/sun-events caching, 20Hz thermal solver stepping + dirty GPU upload guard, hoisted `Effects.js` colors (zero per-frame GC allocations), and mobile-tuned pixel ratio (`1.5`) & shadow map (`512`).
- [x] V3.7 Bumped PWA Service Worker cache (`solar-twin-v3`), verified 21/21 Vitest tests + full Desktop & Mobile browser QA (0 console errors), pushed & verified live on GitHub Pages HTTPS.
