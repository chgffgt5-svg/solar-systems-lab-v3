# Functional & Technical Specification — 3-in-1 Solar Energy Systems Dashboard (v3)

## 1. Unified 3-in-1 System Switcher & Shared Core
- **Top-Level System Switcher Bar** (`مسطّح Flat Plate` | `مركّز Concentrator` | `كهروضوئي PV System`):
  - Clean segmented pill control integrated unobtrusively in the header/top bar (responsive on 390px mobile and desktop).
  - Switching systems instantaneously switches:
    1. Active 3D hardware rig inside the shared `CollectorScene` (same `SunDome`, studio lighting, compass, zoom, split-viewport framing).
    2. 4 Hero KPI cards tailored to the active system's primary physical telemetry.
    3. Fault Simulator controls, live diagnostic banner, and gradual transient thermal solver.
    4. System-specific Charts (Sun Path / Efficiency / Live I–V & P–V / Sankey Energy Balance / SCADA).
    5. Engineering Parameters, Equations Sheet, Printable Lab Report, and Interactive Secret Presenter Mode explanations.
- **Shared Hardware Sensors (Live Lab):**
  - Phone Tilt/Compass controls collector tilt (`Flat Plate`), manual tracking offset (`PTC`), or PV tilt (`PV`).
  - Front Camera Flashlight boosts irradiance (`G` / `DNI` up to `1650 W/m²`) across all 3 systems.
  - Microphone Wind Blowing (`1.5–14 m/s`) increases convective losses on Flat Plate & PTC while **cooling PV silicon cells and increasing PV electrical power & $V_{oc}$** (demonstrating real thermal vs photovoltaic wind physics!).

## 2. System 1 — Flat Plate Collector (`flatplate`)
- **Preserved 100% intact** from `v2-flatplate-defense-backup`:
  - Hottel–Whillier–Bliss steady-state + reference baseline + 24h daily yield + ASHRAE 93 curve.
  - `32×24` 2D FDM thermal solver with 4-column strip enthalpy advection, bottom inlet header cooling (`j=0`), exact copper riser FLIR UVs, direct raycast touch probe (`riser_X` vs `absorber_plate`).
  - All 4 faults (Pump Failure, U-Flow, Dust, Blocked Tube 1–8) with gradual transient heating.

## 3. System 2 — Parabolic Trough Concentrator (`concentrator`)
### 3.1 Real Concentrator Physics (`src/physics/concentrator.js`)
- **Direct Beam Only (`DNI`):** Concentrator utilizes only beam irradiance ($G_{bn} = DNI$), scaled by cloud/diffuse ratio (`diffuseFrac` or clear-sky `G_b`), making cloudy-day sensitivity physically authentic.
- **Geometric & Optical Parameters:**
  - Aperture width $W_a = 2.4\text{ m}$, length $L = 3.2\text{ m}$, aperture area $A_a = 7.68\text{ m}^2$, focal length $f = 0.72\text{ m}$, rim angle $\approx 80^\circ$.
  - Absorber outer diameter $D_r = 0.070\text{ m}$, receiver area $A_r = \pi D_r L \approx 0.704\text{ m}^2$, geometric concentration ratio $C = A_a / A_r \approx 10.91$.
  - Specular mirror reflectance $\rho = 0.94$ (drops to $0.60$ when soiled), envelope transmittance $\tau_e = 0.96$, absorber absorptance $\alpha_r = 0.95$.
  - **Tracking Error & Optical Intercept Factor $\gamma(\delta\theta)$:** Smooth Gaussian optical intercept curve where $\delta\theta = 0^\circ \Rightarrow \gamma = 0.97$, $|\delta\theta| = 1.5^\circ \Rightarrow \gamma \approx 0.62$, $|\delta\theta| \ge 3.5^\circ \Rightarrow \gamma < 0.08$ (reflected rays miss the focal tube!).
  - **Single-Axis Incidence Angle Modifier $K(\theta)$ & End-Loss:** Computes true N–S horizontal axis single-axis tracking angle $\rho_t$ and longitudinal incidence angle $\theta_i$ from exact solar vector `(E, N, U)`.
  - **Duffie & Beckman Thermal Model (Thermal Oil / Pressurized HTF):**
    - Evacuated annulus $U_{L,\text{vac}} \approx 4.2\text{ W/m}^2\cdot\text{K}$ (radiative dominated); **Vacuum Loss Fault** introduces air convection jumping $U_{L,\text{air}} \approx 26 + 2.4 v_w\text{ W/m}^2\cdot\text{K}$ and heating outer glass envelope!
    - $Q_u = F_R [ S \cdot A_a - A_r U_L (T_{in} - T_a) ]$, outlet temp $T_{out} = T_{in} + Q_u / (\dot{m} c_p)$ reaching $140\text{–}310^\circ\text{C}$ under clear DNI.
    - Strictly conserved Sankey energy split: Mirror Reflection Loss + Intercept/Defocus Spillage + Receiver Thermal Loss + Useful HTF Output.
- **Real-Time 2D Transient Thermal Solver (`src/physics/concentratorThermal.js`):**
  - `24×20` grid covering axial length (`x`: inlet → outlet) and circumferential/component zones (bottom focal flux hot-line, top absorber side, outer glass envelope, and cool mirror surface) with gradual transient evolution (`dt`) so vacuum loss, tracking defocus, and HTF pump stagnation heat/cool smoothly in FLIR!
- **3D Museum-Grade Rig (`src/scene/ConcentratorMesh.js`):**
  - True extruded parabolic trough mirror (`y = x² / (4f)`) with reflective silvered metallic front + brushed aluminum back ribs + torque tube + support pylons + hydraulic tracking piston.
  - Evacuated borosilicate glass envelope + dark selective-coated focal receiver tube + rotary inlet/outlet couplings + internal HTF flow particles + high-temp vapor/steam alert on stagnation.
  - **Live 3D Incident & Reflected Ray-Tracing Beams:** 7 parallel incoming sun rays striking the mirror surface and reflecting dynamically via true law of reflection ($\mathbf{r} = \mathbf{d} - 2(\mathbf{d}\cdot\mathbf{n})\mathbf{n}$). When `trackingErrorDeg ≠ 0`, the reflected beams visibly **miss the focal absorber tube**!
  - **Exploded Assembly View:** Separates mirror trough, support ribs, evacuated glass envelope, selective absorber receiver tube, and HTF core.
  - **FLIR Curtain + Touch Thermal Probe:** Distinguishes exact touched part (`المرآة المكافئة` vs `الغلاف الزجاجي المفرّغ` vs `الأنبوب البؤري الممتص — مدخل/منتصف/مخرج`).
- **4 Coupled Faults:**
  1. `trackingErrorDeg` (`0°` to `4.5°` + quick preset button) — Tracking Defocus (rays miss tube!).
  2. `vacuumLoss` — Evacuated Glass Annulus Breach (outer glass glows orange/red in FLIR!).
  3. `mirrorDust` — Mirror Soiling (visible dust overlay on mirror, dimmed rays, low $\rho$).
  4. `htfPumpFail` — HTF Circulation Stop (gradual runaway heating along receiver tube to glowing crimson + vapor alert!).

## 4. System 3 — Photovoltaic System (`pv`)
### 4.1 Real 5-Parameter Single-Diode Electrical & Thermal Model (`src/physics/pv.js`)
- **Module Specs (60-Cell Monocrystalline 6×10 = 3 Substrings × 20 Cells, ~400 Wp STC):**
  - $A = 1.92\text{ m}^2$, $V_{oc,stc} = 41.2\text{ V}$, $I_{sc,stc} = 12.15\text{ A}$, $V_{mp,stc} = 34.4\text{ V}$, $I_{mp,stc} = 11.63\text{ A}$ ($P_{mp,stc} = 400\text{ W}$), $\eta_{stc} = 20.8\%$.
  - Temperature coefficients: $\beta_V = -0.0034\text{ /}^\circ\text{C}$, $\alpha_I = +0.00045\text{ /}^\circ\text{C}$, $\gamma_P = -0.0038\text{ /}^\circ\text{C}$.
  - **Wind-Coupled Cell Thermal Model (Faiman / NOCT):** $T_{\text{cell}} = T_a + \frac{G_{\text{eff}}}{U_0 + U_1 v_w}$ ($U_0 = 25.0$, $U_1 = 6.84$, reduced when rear ventilation is blocked!). Blowing wind cools cells and **raises $V_{oc}$ and $P_{max}$**!
- **3-Substring Partial Shading + Bypass Diode I–V & P–V Solver:**
  - Evaluates exact voltage sweep `0 → V_oc` across the 3 series substrings (`S1: cols 0–1`, `S2: cols 2–3`, `S3: cols 4–5`).
  - For each substring $k$: computes effective irradiance from shaded cells; when current $I > I_{ph,k}$:
    - If **Bypass Diode Healthy**: diode conducts ($V_k = -0.7\text{ V}$), creating a **real staircase step on the I–V curve** and **real Double-Peak (Local vs Global MPP) on the P–V curve**!
    - If **Bypass Diode Failed (Open)** on a shaded substring: current forces the shaded cell into **reverse-bias breakdown**, dissipating heat $P_{\text{hotspot}} \approx V_{\text{rev}} \cdot I$ directly into that cell!
  - Computes real Global MPP (`V_mp`, `I_mp`, `P_dc`), MPPT Inverter AC Output (`P_ac = η_inv * P_dc`), Fill Factor (`FF`), Performance Ratio (`PR`), and strictly conserved Sankey energy split (Optical Reflection/Soiling Loss + Silicon Thermalization/Heat Loss + Shading/Mismatch Loss + Inverter Loss + Useful AC Electrical Output).
- **Real-Time 2D Cell Thermal Solver (`src/physics/pvThermal.js`):**
  - `30×20` thermal grid mapped 1-to-1 onto the `6×10` cell matrix (`5×2` thermal nodes per cell) with lateral silicon/glass conduction + gradual transient heating (`dt`).
  - When a shaded cell has a failed bypass diode, that exact cell gradually heats from `~48°C` to **`125–145°C`**, glowing white-hot/crimson in FLIR while neighboring cells show realistic lateral heat halo!
- **3D Museum-Grade Rig (`src/scene/PvMesh.js`):**
  - Anodized aluminum frame, anti-reflective tempered glass, 60 individually shaded deep-blue monocrystalline silicon cells with crisp silver busbars & fingers, white Tedlar backsheet, rear **Junction Box with 3 visible Bypass Diodes (`D1, D2, D3`)** + DC cables + side **MPPT Inverter Box** with status LED & flow pulses, plus **3D physical shadow overlay** on shaded cells/substrings!
  - **Exploded Assembly View:** Tempered Glass → EVA Encapsulant → 60-Cell Silicon Matrix → Tedlar Backsheet → Rear Junction Box (`D1–D3`) & Frame.
  - **FLIR Curtain + Touch Probe + Interactive Cell-Shading Tap:**
    - Tapping any cell shows exact cell `(صف، عمود)` + substring (`سلسلة 1/2/3`) + live temperature (`°C`) + Hot-Spot status; in Faults mode, tapping a cell (or clicking 1-click presets: `خلية مفردة` / `سلسلة 1` / `سلسلة 2` / `سلسلة 3`) shades/unshades that cell directly!
- **Dedicated Live I–V & P–V Curve Canvas (`src/charts/pvCurves.js`):**
  - Crisp dual-axis high-DPI scientific chart plotting **Current `I (A)`** (copper/sky curve) and **Power `P (W)`** (amber/gold curve) vs **Voltage `V (V)`**, plus dashed **Ideal Reference curve**, glowing **Global MPP marker**, and **Local Peak warning marker** whenever partial shading splits the P–V curve!
- **4 Coupled Faults:**
  1. `shadingPreset` / interactive cell shading (`none` | `single_cell` | `substring_1` | `substring_2` | `row_shade`) — casts real 3D shadow + staircase I–V + double-peak P–V!
  2. `bypassDiodeFail` — turns shaded cell into a gradual burning **Hot-Spot (`125–145°C`)** in FLIR!
  3. `soiling` — dust layer reducing $I_{sc}$ linearly with minimal $V_{oc}$ shift!
  4. `poorVentilation` — blocks rear airflow, spikes $T_{\text{cell}}$ (+18–25°C), visibly shifts $V_{oc}$ left on I–V curve!

## 5. Integrated 3-System Comparison View (`compare`)
- Accessible right from the slide-out drawer (`مقارنة الأنظمة الثلاثة`) AND quick icon.
- Evaluates `Flat Plate`, `Concentrator (PTC)`, and `PV System` simultaneously at the **exact same live GPS, solar altitude/azimuth, ambient temp, irradiance, cloudiness, and wind speed**!
- Renders:
  1. Clean side-by-side comparison cards & table (Useful Power `W`, Efficiency `%`, Operating Temp `°C`, Energy Type Thermal/Electrical, Cloud/Diffuse Sensitivity, Wind Response).
  2. Live High-DPI **Grouped Bar Comparison Chart** (Useful Power `W` & Efficiency `%` across all 3 systems).
  3. Engineering Verdict Summary automatically explaining which system wins under the current weather/temperature conditions!

## 6. Interactive Secret Presenter Mode (`secretGuide.js`) & Printable Report (`report.js`)
- Updated with deep, thorough, easy-to-understand Arabic explanations for EVERY new button, system tab, concentrator fault, PV fault, I–V/P–V curve, 3-system comparison view, and physics contrast!
- Printable Lab Report dynamically generates the report for whichever system is active (plus a 3-system summary table).

## 7. Acceptance Criteria (v3)
- [ ] Safe backup `v2-flatplate-defense-backup` pushed to private remote before changes.
- [ ] All Vitest suites pass 100%: existing 23 tests + new unit tests for `concentrator.js`, `concentratorThermal.js`, `pv.js`, and `pvThermal.js` (covering DNI tracking defocus, vacuum loss, single-diode I–V/P–V double-peak shading, bypass diode hot-spot, and PV wind cooling > Flat Plate wind loss).
- [ ] Zero occurrences of `التوأم` / `توأم` anywhere in user-facing UI/HTML/manifest/report/guide.
- [ ] Vite production build passes cleanly with zero errors.
- [ ] Live headless browser QA verifies:
  - Switching smoothly across `Flat Plate`, `Concentrator`, `PV System` with zero console/page errors on both Desktop (`1280×800`) and Mobile (`390×844`).
  - Concentrator 3D reflected rays defocusing, FLIR vacuum-loss red glass envelope, touch probe reading mirror vs glass vs focal tube.
  - PV 60-cell 3D shading, live double-peak P–V & staircase I–V chart, gradual FLIR Hot-Spot heating when bypass diode fails, touch probe reading exact cell number & temp.
  - 3-System Comparison view rendering live metrics & chart.
  - Secret Presenter Mode modal working for new controls.
