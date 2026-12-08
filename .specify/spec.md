# Functional & Technical Specification — Shading Studio & Planning Engine (v5)

## 1. Mission & Integration Philosophy
Add an independent, ultra-smooth (60fps on Android Chrome) **«استوديو التظليل والتخطيط» (Shading Studio)** alongside Flat Plate (`FPC`), Concentrator (`PTC`), and Photovoltaic (`PV`) — turning shading from a simple fault into a **PVsyst-grade interactive site planning, shadow-detection, and dual-use engineering studio**.
- **Zero Regression:** 100% of existing FPC, PTC, PV, Live Telemetry, Sizing, Field Audit, Compare, AR, and Secret Mode features remain untouched.
- **Zero Clutter:** Surrounding obstacles/buildings are **OFF by default** (`obstacleType = 'none'`) and only appear when explicitly toggled ON. Controls are organized cleanly into 3 compact inner sub-tabs (`1. الصفوف والمسح` | `2. العوائق و12×24` | `3. الاستفادة من الظل`), while full-size charts (`12×24 Heatmap`, `Horizon Sun-Path Obstruction Chart`, `GCR vs Yield Curve`) open on-demand inside the spacious `#charts-modal`!
- **Commercial Enterprise Terminology:** Zero academic words outside `secretGuide.js`.

## 2. Physics & Analytical Shading Engine (`src/physics/shadingStudio.js`)
### 2.1 Multi-Row Inter-Row Shading + Portrait vs Landscape Electrical Collapse
- Computes exact solar position `(E, N, U)` and solar profile angle $\alpha_p = \arctan(\tan\alpha_s / \cos(\gamma_s - \gamma_c))$ relative to collector azimuth $\gamma_c$.
- Exact geometric linear shadow fraction $f_{\text{geom}} \in [0, 1]$ cast by Row 1 onto the lower edge of Row 2 for any Row Pitch $D$, tilt $\beta$, and module chord length $L$ (`Portrait: L = 1.81 m`, `Landscape: L = 1.06 m`).
- **Real Electrical Shading Loss (`Portrait vs Landscape` + `Half-Cut`):**
  - `Portrait (3 substrings running vertically)`: even a `15%` bottom shadow crosses all 3 substrings → electrical power drops sharply (`~75–92%` loss!).
  - `Landscape (3 substrings running horizontally)`: a `15%` bottom shadow hits ONLY Substring 1 → bypass diode D1 isolates 1/3 (`~33%` loss!), preserving `~67%` full power!
  - `Half-Cut Twin-Half`: halves the affected vertical segment (`~18–45%` loss depending on depth).
- **Winter Solstice Safe Pitch (9:00 AM – 3:00 PM Dec 21 NH / Jun 21 SH):** Computes exact shadow-free pitch $D_{\text{safe,9-15}}$ across the 9:00–15:00 solar window AND **Auto-Optimize Pitch** sweeping $D \in [1.5, 5.5]\text{ m}$ to maximize annual energy yield per $\text{m}^2$ of roof (`GCR% × (1 - loss%)`).

### 2.2 3D Surrounding Obstacle Ray-Box Intersection + 12×24 Heatmap + Horizon Skyline
- Obstacle types: `'none'` (default), `'parapet'` (جدار سطح), `'building'` (مبنى مجاور), `'tower'` (برج/مدخنة).
- Analytical 3D ray-box intersection from array center `(0, h_array, 0)` along solar unit vector `(E, U, -N)` against the obstacle bounding box positioned at `(dist, azimuth, width, depth, height)` yields exact `obstacleShadowFrac` at any date/time.
- **12×24 Annual Solar Access Matrix (`288` slots: 15th of Jan..Dec × 00:00..23:00):**
  - Computes in `< 2 ms`, memoized cleanly.
  - Each cell stores `{ daylight, rowShade, obsShade, totalGeomShade, elecLoss, solarAccess }`.
  - Yields exact **Annual Solar Access Factor (`SAF %`)**, **Annual Shading Energy Loss (`%`)**, and **Annual Shaded Hours**.
- **Horizon Obstruction Skyline (`0°..360°` Azimuth):** Computes exact obstacle elevation angle silhouette `elevDeg(az)` overlaid directly on June 21, Equinox, and December 21 solar altitude curves!

### 2.3 Auto-Scan & Pause-on-Shadow Inspector + 4-Season Audit
- **Live Day Scan (`🔍 مسح وكشف الظل`):** Smoothly advances `civilHour` from `07:00` to `17:30`; **auto-pauses** the instant `totalGeomShade >= 0.05` (5% shadow detected!), emits an alert banner with the exact clock time, shadow cause (`ظل الصف الأمامي` vs `ظل المبنى/العائق`), geometric vs electrical loss, and 1-tap **«✨ معالجة تلقائية»** (auto-widens Pitch $D$ or flips to Landscape) + **«▶ متابعة المسح»**!
- **4-Season Instant Audit:** Scans all 4 key astronomical days (`21 مارس`, `21 يونيو`, `21 سبتمبر`, `21 ديسمبر`) across `09:00–15:00` and reports per-season shadow status (`✓ سليم` vs `⚠ ظل مرصود عند HH:MM`)!

### 2.4 Positive Dual-Use Benefits of Shade (`3 Modes`)
1. **تبريد أسطح المباني (`Cool Roof Passive Cooling`):** Sol-Air temperature model (`α_roof = 0.72`, `h_o = 18 W/m²·K`), roof insulation `U_roof` (`غير معزول 1.65` vs `معزول قياسياً 0.72 W/m²·K`), AC `COP` (`2.5–4.0`) → computes roof temp drop `ΔT_roof (°C)`, annual AC electricity saved (`kWh_e/yr`), financial savings (`$/yr`), and `CO₂` avoided (`t/yr`) alongside solar generation!
2. **مواقف السيارات الشمسية (`Solar Carport & EV`):** Computes shaded parking bays, cabin temperature reduction (`~66°C → ~37°C`), and daily EV driving range powered (`km/day`)!
3. **الزراعة الشمسية (`Agrivoltaics — Agri-PV`):** Uses Pitch $D$ & `GCR%` to compute under-canopy `PAR %` light availability, evapotranspiration irrigation water saved (`%` & `m³/yr`), and crop heat-stress relief (`°C`)!

## 3. Lightweight 60fps 3D Scene (`src/scene/ShadingStudioMesh.js`)
- `< 500` triangles total: dark slate rooftop slab receiving crisp shadows, cool blue passive-cooling thermal zone beneath the rows, 3 consecutive tiltable/orientable solar rows (visualizing Portrait vs Landscape geometry & highlighting the exact shaded strip on rear rows in glowing amber/red!), and the toggleable 3D obstacle building/parapet/tower with crisp architectural styling.
- `SunDome.js` expands directional shadow camera frustum (`d = 5.2`) automatically when Shading Studio is active and restores `d = 2.6` for single-panel views.

## 4. Acceptance Criteria (v5)
- [ ] Safe backup tag `v4-enterprise-backup` pushed to `origin` and `v3`.
- [ ] All Vitest suites pass 100% (existing 37 + new `tests/shadingStudio.test.js` covering Portrait vs Landscape electrical loss, Winter 9–15h safe pitch, 3D obstacle shadow & 12×24 SAF%, 4-Season audit, and all 3 Positive Shade Benefit models).
- [ ] Zero academic terms or `توأم` outside `secretGuide.js`.
- [ ] Full browser QA on live `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` (Desktop `1280×800` & Mobile `390×844`) verifying 3D multi-row array, Portrait⇄Landscape toggle, obstacle toggle OFF-by-default then ON, Auto-Scan pausing on shadow, 12×24 Heatmap + Horizon Sun-Path Chart in Charts Modal, and 3 Passive Cooling/Dual-Use modes with 0 console errors.
