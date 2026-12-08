# Project Constitution — Integrated 3D Solar Energy Systems Dashboard (v3)

## 1. Mission & Product Philosophy
Build a museum-grade, university-defense-winning **3-in-1 Integrated 3D Solar Energy Dashboard (لوحة أنظمة الطاقة الشمسية ثلاثية الأبعاد)** uniting three physically authentic solar technologies inside one cohesive, distraction-free mobile-first interface:
1. **المجمّع الشمسي المسطّح (Flat Plate Collector — FPC):** Preserved 100% intact with its proven 2D FDM thermal solver, 8 copper risers, FLIR Ironbow camera, touch probe, exploded assembly, Hottel–Whillier–Bliss equations, and 4 gradual transient faults.
2. **المجمّع الشمسي المركّز (Solar Concentrator — Parabolic Trough Collector PTC):** Real parabolic mirror trough (`y = x² / (4f)`), single-axis solar tracking, live 3D incident & reflected ray-tracing beams converging onto an evacuated-glass selective absorber receiver tube (HCE), DNI-driven Duffie & Beckman concentrator thermodynamics, 2D axial/circumferential transient thermal solver with FLIR + touch probe, and 4 realistic faults (Tracking Defocus, Vacuum Loss, Mirror Soiling, HTF Pump Stagnation).
3. **النظام الكهروضوئي (Photovoltaic System — 60-Cell Monocrystalline PV):** Real 6×10 (60-cell) silicon module divided into 3 electrical substrings with 3 rear bypass diodes (`D1–D3`) & side MPPT inverter, 5-parameter Single-Diode electrical model generating live dynamic **I–V & P–V characteristic curves** (with real staircase & double-peak partial shading!), interactive cell-level 3D shading + 2D transient thermal solver showing gradual **Hot-Spot heating (`120–145°C`)** in FLIR when a bypass diode fails, plus wind-cooling efficiency boost contrasting directly with thermal collectors.

## 2. Non-Negotiable Engineering Principles
1. **Zero Gimmicks — Pure Engineering Value:** Every visual effect (3D reflected rays, FLIR Ironbow gradient, gradual transient heating, double-peak P–V curve, boiling bubbles, wind cooling) MUST correspond directly to real solar engineering physics equations.
2. **Terminology Integrity:** Never use the Arabic word `التوأم` / `التوأم الرقمي` / `توأمي` in any user-facing UI text.
3. **Location-Agnostic & Physically Exact:** Shared ENU astronomy (`(E, U, -N)`), 3-tier resilient GPS, Northern/Southern/Tropics support, zero hardcoded cities or universities.
4. **Refined Visual Craft (Obsidian Graphite & Burnished Copper):** Deep dark studio `#0B0F14`, frosted charcoal glass, `#D98245` copper accents, Latin `tabular-nums`, international units (`°C`, `W/m²`, `W`, `V`, `A`, `L/min`, `η`).
5. **Mobile-First 60fps & Progressive Disclosure:** Instant system switching (pre-mounted 3D rigs toggled via visibility — zero WebGL stutter), dynamic split-viewport preventing panel occlusion, Offline PWA support, and comprehensive interactive Secret Presenter Mode covering all 3 systems.
6. **Zero-Defect Verification:** Full Vitest physics/thermal/electrical/sensor suite + real headless browser interactive QA across all 3 systems, faults, FLIR, charts, comparison matrix, and Secret Mode before delivery.

## 3. Workflow Governance
Strict adherence to GitHub Spec Kit order:
`constitution.md` → `spec.md` → `plan.md` → `tasks.md` → implementation → automated + live browser QA → Evidence Report.
