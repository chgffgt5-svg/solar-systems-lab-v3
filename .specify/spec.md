# Functional & Technical Specification — Enterprise 3-in-1 Solar Engineering Suite (v4)

## 1. Commercial / Industrial Presentation Identity
- Outside of Secret Presenter Mode (`secretGuide.js`), ALL visible UI text, labels, placeholders, toasts, and printable reports use **professional industrial/EPC solar engineering terminology** (zero mentions of "دكتور", "أستاذ", "طالب", "باحث", "قاعة", "مناقشة", or "التوأم").
- Secret Presenter Mode (`333` or 3 taps on header title) remains private and unchanged for presenter coaching.

## 2. Zero-Clutter Navigation & On-Demand Full-Size Charts Modal
### 2.1 Top Bar & 3-Pillar Categorized Drawer
- **Top Switcher Bar:** 3 pure system buttons (`مسطّح FPC` | `مركّز PTC` | `كهروضوئي PV`) + 1 crisp `📊 المخططات` button opening the full-size Live Analytics Modal anytime.
- **Categorized RTL Slide-Out Drawer (`☰`):**
  1. **التشغيل والمراقبة الميدانية:**
     - `monitor`: المراقبة الحية 3D والقياس الميداني (`SCADA`)
     - `faults`: التشخيص ومحاكي الأعطال (إخفاء تدريجي مرتّب)
     - `ar`: مسح الموقع بالواقع المعزّز (`WebAR`)
  2. **التصميم والقياس الهندسي الحقيقي:**
     - `sizing`: التحجيم والجدوى الاقتصادية (`Sizing, Winter Row-Pitch & ROI`)
     - `audit`: تدقيق القياسات الميدانية (`IEC 61724 PR Audit & Excel CSV`)
  3. **التحليل والتقارير:**
     - `sunpath`: مسار الشمس واليوم (24 ساعة)
     - `compare`: مقارنة الأنظمة الثلاثة (`FPC vs PTC vs PV`)
     - `params`: إعدادات الموقع (GPS) والمعادلات
     - `report`: التقرير الهندسي (`PDF + Excel CSV`)

### 2.2 Progressive Sub-Controls & Smart Charts Prompt
- **Progressive Disclosure in Faults:** Sub-controls (blocked tube `1–8` grid, dust intensity slider, PTC tracking angle slider, PV shade presets) appear ONLY inside a clean nested block when that specific fault is active — zero visual clutter on open!
- **Smart On-Demand Charts Prompt (`#charts-prompt-bar`):**
  - Whenever the user changes a fault, starts 24h Sun Path playback, adjusts tilt/flow/cloud/wind, or changes system parameters, a sleek non-blocking floating prompt appears:
    `📊 تم تحديث البيانات — هل تريد عرض المخططات والقراءات الحية؟ [عرض المخططات] [×]`
  - Clicking **«عرض المخططات»** (or the `📊` button) opens `#charts-modal` — a clean, spacious full-viewport pop-up displaying ALL high-DPI live charts for the active system (Energy Sankey + 24h Daily Yield + ASHRAE 93 / PTC Efficiency / Dual-Axis I–V & P–V Curves + Key Telemetry), with an instant **«إغلاق والعودة للعرض 3D ×»** button!

## 3. Real Practical Engineering Tools (`src/physics/engineeringTools.js`)
### 3.1 System Sizing, Winter Row-Pitch & Economic ROI (`sizing`)
- **PV System Sizing:** Input daily electrical demand (`kWh/day`), electricity tariff (`$/kWh`), and autonomy days → computes exact panel count, total array `kWp`, roof area (`m²`), recommended MPPT inverter (`kW`), battery bank (`kWh`), annual yield (`MWh/yr`), annual savings (`$/yr`), payback period (`years`), and `CO₂` avoided (`t/yr`).
- **PTC Concentrator Sizing:** Input industrial thermal load (`kW_th`), target process temp (`°C`), and fuel price (`$/L` diesel equiv.) → computes required PTC collector units, total mirror aperture (`m²`), land area, annual thermal `MWh_th/yr`, fuel liters saved/yr, payback (`years`), and `CO₂` avoided (`t/yr`).
- **Flat Plate Collector Sizing:** Input daily hot water demand (`L/day` at `55°C`) → computes collector count, insulated storage tank volume (`L`), solar fraction (`%`), annual savings, and payback.
- **Winter Solstice Inter-Row Shading Pitch (`Row Pitch D`) + Live 2D Engineering Cross-Section Diagram:**
  - Uses exact GPS latitude to compute worst-case winter solstice noon solar altitude $\alpha_w$, exact shadow-free row pitch $D = L\cos\beta + L\frac{\sin\beta}{\tan\alpha_w}$, Ground Coverage Ratio (`GCR%`), and draws a crisp 2D architectural schematic on Canvas showing Row 1, Row 2, tilt $\beta$, sun ray angle $\alpha_w$, and distance `D`!

### 3.2 Field Measurement Audit (`IEC 61724`) & Tilt Loss + Excel CSV Export (`audit`)
- **Measured vs Modeled Verification:** Engineer enters actual field-measured irradiance + measured output (`P_ac` for PV, `T_out` or `Q_u` for PTC/FPC) — or clicks **«سحب قراءة افتراضية مع انحراف»** / **«إضافة للسجل»** — computes:
  - Theoretical expected output at that exact irradiance/condition
  - **Performance Ratio (`PR%`)** and **Relative Deviation (`%`)**
  - Automated `IEC 61724` engineering verdict (`أداء مطابق للمعيار ≥85%` | `تنبيه تنظيف/فحص 70–85%` | `انحراف حرج يستدعي صيانة <70%`)
  - Multi-row Measurement Log with live **RMSE** calculation!
- **Tilt & Azimuth Deviation Loss Estimator:** Compares user's actual roof tilt/azimuth against the exact GPS-optimal orientation and reports exact `%` energy penalty!
- **One-Click Real Excel CSV Export (`downloadCsv`):** Generates a UTF-8 BOM `.csv` file of either the 24-hour hourly engineering schedule OR the Field Audit log, ready to open in Microsoft Excel with clean Arabic headers.

## 4. Acceptance Criteria (v4)
- [ ] Zero occurrences of `دكتور`, `أستاذ`, `طالب`, `باحث`, `قاعة`, `مناقشة`, or `توأم` outside `src/ui/secretGuide.js`.
- [ ] All Vitest suites pass 100% (existing 33 + new `tests/engineeringTools.test.js` covering PV/PTC/FPC sizing, Winter Row-Pitch geometry, IEC 61724 PR & RMSE audit, and CSV generation).
- [ ] Progressive disclosure in Faults hides inactive sub-controls cleanly.
- [ ] Smart Charts Prompt appears on parameter/fault/playback changes and opens full-size `#charts-modal` cleanly with instant close back to 3D.
- [ ] Categorized 3-pillar drawer renders cleanly on Desktop (`1280×800`) & Mobile (`390×844`) with zero overlap and zero console errors.
- [ ] Deployed live to `https://chgffgt5-svg.github.io/solar-systems-lab-v3/` (and old repo kept `PRIVATE` / `404`).
