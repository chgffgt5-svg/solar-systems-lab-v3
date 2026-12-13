---
trigger: always_on
---

# Solar Systems Lab — Engineering Realism & Accuracy Rules

All changes to this solar engineering platform must enforce strict scientific honesty, physical consistency, and zero silent regressions:

1. **No Invented Constants:** Every fixed coefficient, threshold, commercial rating, tariff, emission factor, or CAPEX benchmark must live in `src/physics/referenceData.js` with `{ value, unit, source, date, url, tag }` metadata (`DATA_TAGS`).
2. **Real Climate Data with Transparent Fallback:** Location irradiance (`GHI`, `DNI`, `T2M`, `WS10M`) is fetched from NASA POWER Climatology (30-day cache) via `src/physics/radiationApi.js`. When offline or unreachable, fallback estimates must explicitly carry `تقدير` (`DATA_TAGS.ESTIMATE`) and never masquerade as satellite measurements.
3. **Facility + Need + DNI System Gating:** Never mix electrical (`kWh_e`) and thermal (`kWh_th`) outputs as interchangeable points. Industrial parabolic troughs (`PTC`) require industrial facility eligibility, high process heat demand (`>= 90°C`), and `DNI >= 1,800 kWh/m²/yr` (per IEA SolarPACES / Absolicon T160 references). Residential, educational, and commercial roofs exclude `PTC` automatically.
4. **Unified Winter-Solstice Row Pitch:** A single source function (`computeUnifiedRowPitch` -> `computeWinterWindowPitchCore`) governs both `09:00–15:00` Winter Solstice design windows (Dec 21 in Northern Hemisphere, Jun 21 in Southern Hemisphere), using true solar time (`solarToCivilHours`) and commercial module chords without arbitrary hidden caps.
5. **Obstacles Never Move (`arraySetbackM` Invariance):** Shading optimization (`optimizeFullYearShading`) scans all 12 months (`21st` of each month) and pushes collector/module rows inward along the roof using `arraySetbackM`. Neighboring building or obstacle coordinates (`distM`) must NEVER be mutated during optimization.
6. **Persistent 3D Scene Lighting Recovery:** On WebGL context restoration and browser return events (`visibilitychange`, `focus`, `pageshow`), immediately restore `RoomEnvironment` PMREM, `renderer.toneMappingExposure`, and `sunLight` / `hemiLight` / `ambientLight` / rim intensities without dropping below minimum ambient visibility floors (`0.45`). Pause `requestAnimationFrame` only while `document.hidden` and avoid CSS `backdrop-filter: blur`.
7. **Single Source of Truth Across All Views:** Roof polygon metrics (`src/physics/sitePlanner.js` + `src/physics/roofLayout.js`), commercial module presets (`Jinko 440/580 Wp`), editable tariffs (`libya_subsidized`, `libya_unsubsidized`, `global_avg`), and row counts must agree 100% across Compare, Shading Studio, Sizing, Live Lab, and Engineering Report.
8. **Strict Commercial/Engineering UI Copy:** Never expose academic review words outside `src/ui/secretGuide.js`, and never use interactive popups that hide options on mobile screens.
