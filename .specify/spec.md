# Functional & Technical Specification — Flat Plate Solar Collector 3D Digital Twin

## 1. System Overview
A standalone static web application (PWA-enabled, deployable directly to GitHub Pages over HTTPS) simulating and visualizing a **Flat Plate Solar Collector** as a real-time 3D Digital Twin in Arabic RTL.

## 2. Core Engineering & Physics Requirements

### 2.1 Universal Solar Geometry (GPS + Manual Fallback)
- **Inputs:** Latitude $\phi \in [-66.5^\circ, +66.5^\circ]$, Longitude $\lambda \in [-180^\circ, +180^\circ]$, Day of Year $n \in [1, 365]$, Civil Time $t_{\text{civil}} \in [0, 24)$ h, UTC offset (auto-detected or derived from longitude when manually overriding).
- **Equations (Single Source of Truth in `src/physics/solar.js`):**
  - Spencer Equation of Time $E_t$ (minutes) and Solar Time $t_{\text{solar}}$.
  - Declination $\delta = 23.45^\circ \sin\left(\frac{360(284+n)}{365}\right)$.
  - Hour angle $\omega = 15^\circ (t_{\text{solar}} - 12)$.
  - Exact ENU Solar Unit Vector:
    - $E = -\cos\delta \sin\omega$
    - $N = \sin\delta\cos\phi - \cos\delta\sin\phi\cos\omega$
    - $U = \sin\phi\sin\delta + \cos\phi\cos\delta\cos\omega$
  - Altitude $\alpha_s = \arcsin(\text{clamp}(U, -1, 1))$, Compass Azimuth $A_s = \text{atan2}(E, N) \bmod 360^\circ$.
  - **Hemisphere Equator Lock:**
    - If $\phi \ge 0$ (Northern Hemisphere): default equator-facing collector azimuth $A_c = 180^\circ$ (South).
    - If $\phi < 0$ (Southern Hemisphere): default equator-facing collector azimuth $A_c = 0^\circ$ (North).
  - **Optimal Tilt Angle:** Annual optimal $\beta_{\text{opt,yr}} = \text{clamp}(|\phi|, 10^\circ, 65^\circ)$ and Seasonal/Daily optimal $\beta_{\text{opt,day}} = \text{clamp}(|\phi - \delta|, 5^\circ, 70^\circ)$.
  - **Clear-Sky Irradiance & Tilted Plane Transposition:**
    - Air mass $AM$ (Kasten-Young), clear-sky DNI $G_{bn}$ and DHI $G_d$, ground albedo $\rho_g = 0.2$.
    - Collector normal vector $\vec{n} = (\sin\beta\sin A_c, \sin\beta\cos A_c, \cos\beta)$ in ENU; $\cos\theta = \vec{s}\cdot\vec{n}$.
    - Tilted irradiance $G_T = G_{bn}\max(0, \cos\theta) + G_d\frac{1+\cos\beta}{2} + (G_{bn}\sin\alpha_s + G_d)\rho_g\frac{1-\cos\beta}{2}$.
    - Incidence Angle Modifier $K_{\tau\alpha} = \max(0, 1 - b_0(\frac{1}{\max(\cos\theta, 0.15)} - 1))$ with $b_0 = 0.10$.

### 2.2 Thermal Collector Model (Hottel–Whillier–Bliss + ASHRAE 93 + Transient 2D FDM Solver)
- **Configurable Collector Parameters:**
  - Aperture area $A_c$ (default `2.0 m²`), Transmittance-Absorptance $(\tau\alpha)_n$ (default `0.82`), Base heat loss coefficient $U_{L0}$ (default `4.2 W/(m²·K)`), Heat removal factor $F_{R0}$ (default `0.88`), Mass flow rate $\dot{m}$ (default `0.035 kg/s` ≈ `2.1 L/min`), Specific heat $c_p = 4186\text{ J/(kg·K)}$, Inlet temp $T_{fi}$ (default `25°C`), Ambient temp $T_a$ (default `25°C`), Wind speed $v_w$ (default `1.5 m/s`), Number of copper risers `N = 8`.
- **Dynamic Wind & Temperature Loss Coupling:**
  - Convective wind coefficient $h_w = 2.8 + 3.0 v_w$, adjusting top loss $U_t$ dynamically with $v_w$ and mean plate temperature $T_{pm}$.
- **Useful Gain, Outlet Temp, Efficiency & Energy Balance:**
  - $Q_{\text{inc}} = A_c G_T$
  - Optical loss $Q_{\text{opt}} = Q_{\text{inc}} (1 - \tau\alpha_{\text{eff}} K_{\tau\alpha})$
  - Top convective/radiative loss $Q_{\text{top}}$ and Back/edge loss $Q_{\text{back}}$
  - Useful gain $Q_u = \max(0, A_c F_{R,\text{eff}}[G_T (\tau\alpha)_{\text{eff}} K_{\tau\alpha} - U_L (T_{fi} - T_a)])$
  - Instantaneous ASHRAE 93 efficiency $\eta = Q_u / Q_{\text{inc}}$ (when $G_T > 10\text{ W/m²}$).
  - Transient thermal state with realistic thermal capacitance so $T_{\text{plate}}$ and $T_{fo}$ respond smoothly with physical thermal lag to Live Lab flashlight/shadow/wind changes!
- **Real-Time 2D Finite-Difference Thermal Grid (`32 × 24` nodes across absorber plate + 8 riser pipes):**
  - Computes real 2D temperature field $T(x, y, t)$ accounting for:
    - Absorbed solar flux across plate,
    - 2D lateral heat conduction across the absorber fin between copper risers,
    - Fluid advection along each riser tube from bottom inlet header to top outlet header,
    - Individual riser flow distribution (uniform in Z-config, exponentially maldistributed in U-config, zero in Blocked Tube, zero everywhere in Pump Failure/Boiling).
  - Feeds directly into the **3D Thermal Texture**, **FLIR Ironbow Split-Screen Curtain**, and **Interactive Touch Thermal Probe**.

### 2.3 Four Coupled Faults + Digital Twin Anomaly Detector
1. **توقف المضخة / الغليان (`pump_fail`):** $\dot{m} \to 0$, $Q_u \to 0$, fluid stagnates and rises toward $T_{\text{stag}} > 125^\circ\text{C}$, triggers 3D rising steam bubbles from outlet, crimson overheating on 2D FDM grid, and critical boiling alert.
2. **توصيل U بدل Z (`u_config`):** Switches outlet pipe physically to the inlet side on the 3D model, applies maldistributed riser flow profile (high flow on near risers, starved flow on far risers), reduces effective $F_R$, creates distinct asymmetric hot corner on 2D FDM thermal map & visible speed difference in flow particles.
3. **تراكم الغبار (`dust`):** Progressive soiling level (configurable or 35% default attenuation on $\tau$), overlays realistic particulate dust texture on tempered glass, dims absorbed light, shrinks useful energy bar in Sankey.
4. **انسداد أنبوب (`blocked_tube`):** Selectable riser tube (default #4) has $\dot{m}_i = 0$; flow particles bypass it, creating a vivid vertical hot-streak on the 2D FDM thermal map & copper tube, lowering effective area and $F_R$.
- **Automated Twin Diagnostics:** Runs a shadow **Ideal Twin** in parallel to compute Health Score (`0–100%`), thermal power loss (`ΔQ_u`), efficiency drop (`Δη`), automatic root-cause diagnosis text, maintenance action, and dual operating points (Ideal vs Actual) on the **ASHRAE 93** plot.

## 3. Interactive Features & Views (Progressive Disclosure)

### 3.1 Main Monitor View (Default Calm Landing)
- Full-bleed interactive 3D viewport (orbit, zoom, pan via touch/mouse).
- Clean minimal top bar: Slide-out menu trigger `☰`, app title (also 3-tap secret presenter trigger), compact GPS/location status chip.
- Compact floating 3D view tools (unobtrusive edge icons): **FLIR Split-Curtain toggle + slider**, **Exploded View slider**, **Tap Thermal Probe readout**, **Reset Camera**.
- Bottom area: **4 KPI cards ONLY**:
  1. درجة حرارة الخروج `T_out` (°C)
  2. القدرة الحرارية المفيدة `Q_u` (W)
  3. الكفاءة اللحظية `η` (%)
  4. الإشعاع الساقط `G_T` (W/m²)
- **1 clean pill button** to expand/collapse the **المختبر الحي (Live Lab)** bar.

### 3.2 Live Lab (المختبر الحي — Phone-as-Collector + Live SCADA)
Hidden by default behind one button on the main view. When opened:
- **3D Scene Adaptation:** Automatically hides Sun sphere & astronomical arc; displays dynamic metallic **copper irradiance arrows** descending onto the glass face + responsive overhead spotlight proportional to live irradiance.
- **Tilt & Compass Sensor (`DeviceOrientationEvent` / `deviceorientationabsolute`):**
  - Default mode: **تثبيت نحو خط الاستواء** (azimuth locked to South in Northern Hemisphere / North in Southern Hemisphere; phone tilt controls collector tilt $\beta$).
  - Toggleable mode: **بوصلة حرة 360°** (full azimuth rotation via phone compass).
  - Optimal angle lock with hysteresis (`±2.5°` enter, `±4.5°` exit) triggering `navigator.vibrate([45, 30, 90])` + crisp synthesized Web Audio lock chime + visual lock badge.
- **Front Camera 3-State Flashlight Detector:**
  - Analyzes 64×48 offscreen canvas at ~15fps.
  - States with smooth transitions: **مغطى/ظل** (~30 W/m²) ← **ضوء القاعة** (calibrated via one-tap **"معايرة ضوء القاعة"** button, ~300 W/m²) ← **فلاش ساطع** (~950–1080 W/m²).
  - **AE-Resistant Hotspot Tracking:** Combines mean luminance + saturated peak percentile $P_{98}$ + white-core pixel ratio + contrast ratio with asymmetric peak-hold smoothing so Android Auto-Exposure never collapses the reading while the torch is pointed at the camera.
- **Microphone Wind Blowing Detector:**
  - `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`.
  - Analyzes 100–900 Hz broadband blowing energy with smooth attack/decay to raise $v_w$ (`1.5 → 14 m/s`) and spawn animated 3D wind streamlines across the glass.
- **Live SCADA Telemetry Oscilloscope:** Compact collapsible live rolling chart plotting $G_T$, $T_{\text{out}}$, $T_{\text{plate}}$, and $v_w$ in real time showing genuine thermal lag.
- **Desktop / Simulation Fallbacks:** Clean manual test sliders/quick presets ("ظل"، "ضوء القاعة"، "فلاش"، "نفخ رياح") when sensors are unavailable or user wants to demonstrate manually.

### 3.3 WebAR Sun & Optimal Alignment Finder (مكتشف الشمس بالواقع المعزّز)
- Rear camera feed (`facingMode: 'environment'`) + real-time 2D/3D HUD canvas overlay aligned via device orientation + GPS.
- Draws live **real-time Sun marker**, **full daily solar trajectory arc**, **compass horizon ticks (N/E/S/W)**, and **Optimal Collector Normal Target Reticle** with angular error readout & haptic/audio alignment lock.
- Includes **Manual North Calibration offset slider (`-45°` to `+45°`)** for indoor magnetic interference compensation, plus a **Simulated Sky Backdrop mode** if opened on a laptop without a rear camera.

### 3.4 24-Hour Sun Path & Analytics (مسار الشمس واليوم)
- Controls: Time scrubber (`00:00–24:00`), Day-of-year/Month selector, Play / Pause, Speed (`1×`, `4×`, `12×`), Civil Time vs Solar Time readout, Sunrise/Sunset/Solar Noon & Daily Optimal Tilt summary.
- Live 3D Sun sphere + golden dotted trajectory arc strictly in front of equator-facing glass + ground compass rose + real-time directional shadows.
- **Daily Summary KPIs:** Peak Power, Total Daily Thermal Energy (`kWh/day`), Peak Outlet Temp, Average Daytime Efficiency.
- **Interactive Charts (Pure Canvas, Zero External CDN Fragility):**
  1. **Daily Production Curve:** $G_T(t)$ & $Q_u(t)$ & $T_{\text{out}}(t)$ across 24h with active-hour cursor.
  2. **ASHRAE 93 Efficiency Curve:** $\eta$ vs $(T_{fi}-T_a)/G_T$ linear characteristic curve + live operating point(s) (Ideal Twin vs Current).
- **Live Energy Balance (Sankey Waterfall):** Shows real-time split of Incident Solar Power into Optical Loss, Top Convective/Radiative Loss, Back Loss, and Useful Thermal Gain.

### 3.5 Fault Simulator & Diagnostics (محاكي الأعطال والتشخيص)
- 4 interactive fault toggles (combinable or individual) + dust severity slider + blocked riser selector (`#1–#8`).
- Live **Digital Twin Diagnostic Panel**: Health score gauge, ideal vs actual comparison table, detected fault signature, physical explanation, and recommended action.

### 3.6 Equations, Parameters & Location Settings (ضبط المعادلات والموقع)
- Auto-GPS button + Manual Latitude/Longitude sliders & presets (Northern Equator-South, Equator, Southern Equator-North — generic latitude examples without hardcoding any fixed university/city).
- Adjustable collector engineering constants ($A_c$, $(\tau\alpha)_n$, $U_L$, $F_R$, $\dot{m}$, $T_{fi}$, $T_a$, $v_w$, collector tilt $\beta$, azimuth $A_c$, glass cutaway opacity).
- Live formatted equation preview showing real substituted numbers.

### 3.7 Lab Report (التقرير المعملي للطباعة / PDF)
- Clean, light-mode print-optimized formal Arabic engineering report (`@media print` styled cleanly).
- Optional editable fields (Researcher Name, Experiment Title, Notes) that auto-hide on print if left blank.
- Includes current GPS/solar geometry table, collector parameters, live performance KPIs, active fault diagnosis, daily energy summary, and embedded snapshots of the Daily Yield & ASHRAE 93 charts.

### 3.8 Secret Presenter Mode (الوضع السري)
- Activated by typing `333` anywhere on keyboard OR **3 rapid taps (< 700ms) on the app header title**.
- Opens a discreet, instantly dismissible bottom/side helper drawer containing simple, natural, non-academic Arabic talking points tailored to **whichever page is currently open** and **every button/feature on that page**, plus a quick 5-step defense choreography cheat-sheet.

## 4. Acceptance Criteria
- [ ] All 6 drawer views + Live Lab + Exploded View + FLIR Split-Curtain + Touch Thermal Probe + Secret Mode render cleanly in Arabic RTL with zero console errors or unhandled rejections.
- [ ] Solar geometry passes automated unit tests across Northern Hemisphere (`+30°`), Equatorial (`0°`), and Southern Hemisphere (`-33°`): sunrise is East, sunset is West, noon faces South in NH and North in SH, collector equator-lock faces the Sun properly with $\cos\theta > 0$ at noon in all cases.
- [ ] 2D FDM thermal solver passes conservation, stagnation, U-flow asymmetry, and blocked-tube hot-streak unit tests.
- [ ] Live Lab sensors gracefully initialize over HTTPS and provide full interactive fallback controls on non-sensor devices.
- [ ] Production build succeeds cleanly as a self-contained static bundle + PWA offline cache ready for GitHub Pages HTTPS deployment.
