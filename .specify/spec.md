# Functional & Technical Specification — Flat Plate Solar Collector 3D Digital Twin (v2)

## 1. System Overview
A standalone static web application (PWA-enabled, hosted at `/solar-collector-3d-twin/` on GitHub Pages HTTPS) simulating and visualizing a **Flat Plate Solar Collector** as a real-time 3D Digital Twin in Arabic RTL.

## 2. Core Engineering, Visual & Mobile UX Requirements

### 2.1 Universal Solar Geometry & Clean Arc
- Exact ENU vector astronomy (`src/physics/solar.js`) supporting Northern Hemisphere, Southern Hemisphere, and Tropics.
- **Continuous Sunrise-to-Sunset Solar Arc:** Sample strictly from `sunriseSolar` to `sunsetSolar` (48 smooth segments, `U >= 0`) so timezone/GPS offsets NEVER generate a wraparound dotted chord or triangle. No stray vertical ray line cluttering the scene.

### 2.2 High-Realism 3D PBR Collector & Smooth Wide Zoom
- Procedural brushed anodized aluminum & brushed copper CanvasTexture bump/roughness maps (zero external downloads, 60fps on mobile).
- Authentic collector hardware details: soldered brass T-fittings at all 16 riser-to-header joints, black EPDM perimeter glazing gasket, corner reinforcement L-brackets with stainless hex bolts, analog inlet/outlet temperature dial gauges, engraved degree ticks on the exterior brass tilt protractor arc, and sun-altitude-responsive warm-to-daylight directional illumination.
- **Wide Effortless Zoom:** `minDistance = 0.9`, `maxDistance = 24.0`, `camera.far = 120`, responsive pinch/wheel zoom (`zoomSpeed = 1.45`), plus quick `+`, `−`, and **«☀ المسار الكامل» (Fit Full Sun Arc)** buttons.

### 2.3 Dynamic Split-Viewport (Zero Panel Occlusion) & Reset All
- **Never Cover the 3D Collector:**
  - On mobile (`< 960px`), opening Live Lab or any interactive panel (Sun Path, Faults, Params) resizes `#viewport-stage` to the open upper viewport band (`45–48dvh`, or `84dvh` in Compact Peek mode) and compacts the 4 KPI cards into a slim single-line telemetry ticker, re-framing the 3D collector cleanly in the visible space.
  - On desktop (`>= 960px`), opening a side sheet shifts the 3D viewport to the clear left area so the collector stays centered and unobstructed.
  - Every interactive panel + Live Lab includes a **«تصغير / توسيع» (Compact Peek)** toggle for maximum unobstructed 3D viewing during demonstrations.
- **Reset All (`إعادة تعيين الكل`):** One-click full reset restoring all parameters, location defaults, faults, timers, 3D inspection tools, sensors, SCADA trace, and camera framing to pristine initial state.

### 2.4 Android Hardware Sensors (Fixed & Calibrated)
- **Tilt & 360° Compass (`src/sensors/orientation.js`):**
  - Exclusive `deviceorientationabsolute` listener when supported (fallback to `deviceorientation` only if no absolute event arrives within 450ms — eliminating relative/absolute conflict).
  - True 3D surface inclination angle $\beta = \arccos(\cos\beta_{\text{dev}}\cos\gamma_{\text{dev}})$ with screen-orientation adjustment + live tilt/heading readout + smooth 360° free compass toggle + hysteresis optimal-angle vibration & audio chime.
- **Front Camera Flashlight Detector (`src/sensors/cameraFlash.js`):**
  - Enforces front camera via `{ facingMode: { exact: 'user' } }` (fallback `{ facingMode: 'user' }`) with active front-camera status badge.
  - AE-resistant 3-state detector: Shadow/Covered (~30–60 W/m²) ← Calibrated Room Light (~340 W/m²) ← **Bright Flashlight (`1480–1650 W/m²`)** so pointing a phone torch creates a dramatic, unmistakable jump above 1000 W/m² STC for theoretical demonstration.
- **Microphone Wind Detector (`src/sensors/micWind.js`):** Disabled noiseSuppression/AGC, maps blowing turbulence smoothly to `1.5–14 m/s` and 3D wind streamlines.
- **Live SCADA Oscilloscope (`src/charts/scada.js`):** Scaled up to `1750 W/m²` to plot full flashlight boost and physical thermal lag.

### 2.5 Interactive Tap-to-Explain Secret Presenter Mode
- Activated via `333` on keyboard OR 3 taps on the header brand title.
- Renders a compact, non-blocking floating presenter assistant bar.
- Clicking **ANY button, slider, 3D tool, fault, sensor, or drawer route** dynamically displays a tailored 3-part card for that exact control:
  1. **ماذا يفعل فعلياً؟**
  2. **الميزة المبهرة فيه:**
  3. **ماذا تقول للأستاذ؟**
- Includes instant toggle between **«تشغيل + شرح»** (run control & show guide) and **«شرح فقط»** (preview explanation without triggering control).

## 3. Acceptance Criteria (v2)
- [ ] All Vitest physics, solar, 2D FDM, and sensor unit tests pass 100% (including `> 1350 W/m²` AE-resistant flash boost and pure continuous sunrise-to-sunset solar arc).
- [ ] Zero dotted triangle or stray chord on SunDome in both Northern and Southern Hemispheres.
- [ ] Zoom smoothly reaches `maxDistance = 24` and Fit Full Sun Arc frames the entire collector + full sun arc cleanly.
- [ ] Opening Live Lab, Sun Path, Faults, or Params keeps the 3D collector visibly centered in the unobstructed split viewport on both Desktop and Mobile (`390×844`).
- [ ] Reset All cleanly restores initial state from any combination of faults/tools/parameters.
- [ ] Interactive Secret Mode dynamically updates its 3-part explanation when clicking different controls across the UI in both Run+Explain and Explain-Only modes.
- [ ] Pushed to `chgffgt5-svg/solar-collector-3d-twin` (`main`), deployed via GitHub Actions, and verified live on `https://chgffgt5-svg.github.io/solar-collector-3d-twin/` with zero console/404 errors.
