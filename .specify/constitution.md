# Project Constitution — Solar Collector 3D Digital Twin

## 1. Mission & Product Philosophy
Build a museum-grade, university-defense-winning **3D Digital Twin Dashboard for a Flat Plate Solar Collector (مجمّع حراري سطحي)** designed with **Progressive Disclosure**:
- **Calm First Impression:** Opens as a clean, authoritative, distraction-free monitoring dashboard (realistic 3D collector + 4 core KPI cards + slide-out RTL menu `☰` + one toggle button for Live Lab).
- **Jaw-Dropping Depth on Demand:** Reveals industrial-grade interactive engineering capabilities across pages and controls without ever cluttering the screen:
  1. Real-time **2D Finite-Difference Thermal Solver + FLIR Ironbow Split-Curtain & Touch Thermal Probe**
  2. **3D Interactive Exploded Assembly + Live Energy Balance (Sankey)**
  3. **Android Live Lab** (Phone-as-Collector: Tilt/Compass with optimal-angle haptic & audio lock, AE-resistant 3-state Front-Camera Flashlight Detector, Noise-Suppression-Disabled Mic Wind Blowing Detector, Live SCADA Telemetry Oscilloscope, copper irradiance arrows in 3D)
  4. **WebAR Sun & Optimal Alignment Finder** (Rear Camera + Compass + GPS overlay with manual indoor North calibration)
  5. **24-Hour Astronomical Sun Path & ASHRAE 93 Analytics** (Civil vs Solar time, playback controls, daily yield & ASHRAE 93 curve with live operating point)
  6. **4 Coupled 3D/Thermal Fault Simulators + Automated Digital Twin Anomaly Detector & Ideal-vs-Actual A/B Comparison**
  7. **Print/PDF Lab Report** (generic, location-agnostic, optional researcher metadata)
  8. **Secret Presenter Mode** (`333` or 3 rapid taps on header title) with plain everyday Arabic explanations for every page and button.

## 2. Non-Negotiable Engineering Principles
1. **Location-Agnostic & Physically Exact:** Zero hardcoded cities or universities. Automatic GPS-driven solar geometry with seamless manual fallback. Exact ENU vector astronomy (`(E, U, -N)` right-handed Y-up) guaranteeing accurate solar arc, sunrise/sunset, and equator-facing alignment in **both Northern and Southern Hemispheres and Tropics**.
2. **Mobile-First Android Chrome HTTPS Priority:** Pure static frontend (zero backend server required), touch-friendly controls (≥44px hit targets), 60fps WebGL performance on mobile GPUs, graceful desktop fallbacks when hardware sensors are absent, and full **Offline PWA** support for unreliable campus Wi-Fi.
3. **Arabic RTL Excellence with Standard Engineering Units:** Native `dir="rtl"` layout, clean technical Arabic typography (`IBM Plex Sans Arabic` / `Cairo` with local fallback), Latin numerals with `tabular-nums`, and international engineering symbols (`°C`, `W/m²`, `L/min`, `η`, `Q_u`, `m/s`).
4. **Refined Visual Craft (Obsidian Graphite & Burnished Copper):** Deep dark slate studio canvas (`#0B0F14`), frosted glass surfaces, burnished copper interactive accents (`#D98245`), physically reserved thermal spectrum (steel blue → warm amber → crimson), zero AI-cliché tropes (no purple-on-dark, no glowing neon borders, no grid backgrounds, no cluttered bento icons).
5. **Zero-Defect Verification Mandate:** Every button, drawer view, slider, fault, solar geometry hemisphere case, thermal solver edge case, chart, print report, and secret mode MUST be tested automatically (unit/physics tests) AND interactively in a real headless/live browser before delivery.

## 3. Workflow Governance
Strict adherence to GitHub Spec Kit order:
`constitution.md` → `spec.md` → `plan.md` → `tasks.md` → implementation → comprehensive automated & interactive browser verification → Evidence Report.
