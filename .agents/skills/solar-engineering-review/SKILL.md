---
name: solar-engineering-review
description: Reference engineering audit criteria, commercial datasheets, radiation physics, row-pitch formulas, system eligibility rules, and academic validation cases for Solar Systems Lab.
---

# Solar Engineering Review Skill

Use this skill whenever reviewing, extending, or validating physical calculations, system recommendations, shading geometry, or financial models in Solar Systems Lab.

## 1. Verified Reference Constants (`src/physics/referenceData.js`)

| Category | Reference | Value | Source & Date |
| :--- | :--- | :--- | :--- |
| Commercial PV Module (Residential / Edu) | Jinko Tiger Neo 54HL4R-(V) | 440 Wp (`1.762 x 1.134 m`, `eta = 22.02%`, `gammaPmp = -0.29%/C`) | JinkoSolar Datasheet (2024) |
| Commercial PV Module (Commercial / Industrial) | Jinko Tiger Neo 72HL4-(V) | 580 Wp (`2.278 x 1.134 m`, `eta = 22.45%`, `gammaPmp = -0.29%/C`) | JinkoSolar Datasheet (2024) |
| Flat Plate Collector (FPC) | Viessmann Vitosol 200-FM | `2.33 m2` aperture (`eta0 = 82.3%`, `a1 = 3.24 W/(m2*K)`) | Solar Keymark / Viessmann (2024) |
| Parabolic Trough Collector (PTC) | Absolicon T160 | `5.5 m2` aperture (`5.45 x 1.01 m`, `eta0 = 76.6%`, industrial steam up to 160C) | Absolicon Solar Collector AB (2024) |
| PTC Qualification Gate | Industrial DNI & Facility Gate | `DNI >= 1,800 kWh/m2/yr`, `industrial` facility, `T_target >= 90C`, roof `>= 150 m2`, side `>= 10 m` | IEA SolarPACES / NREL SAM (2024) |
| CAPEX & OPEX Benchmarks | IRENA 2024 / NREL ATB 2024 | PV `$1,050/kW` (1.2% O&M), FPC `$420/m2` (1.0% O&M), PTC `$520/m2` (2.5% O&M) | IRENA & NREL (2024) |
| Libya Subsidized Tariffs (Default in Libya) | GECOL / GlobalPetrolPrices | `$0.011/kWh` (`0.05 LYD/kWh`), Diesel `$0.023/L` (`0.15 LYD/L`), Grid CO2 `0.827 kg/kWh` | GECOL & GlobalPetrolPrices (2025) |
| Libya Unsubsidized Ref & Global Avg | Economic Reference | Libya cost `$0.10/kWh` / `$0.75/L`; Global avg `$0.16/kWh` / `$1.25/L` | World Bank / GlobalPetrolPrices (2025) |

## 2. System Selection Rules (Must Hold Always)

1. **Need-First Comparison:** Compare electrical (`kWh_e`) vs thermal (`kWh_th`) outputs using unified cost of useful energy (`LCOE` / `LCOH` in `$/kWh`) and real payback (subsidized and unsubsidized reference).
2. **Facility Eligibility:** Educational, residential, and commercial roofs automatically mark `PTC` as `غير مناسب لهذا السطح` and explain why (steam tracking O&M, structural wind loads, missing high-temperature process demand).
3. **Justifications & Disclaimer:** Always display both "Why this system?" and "Why not alternatives?", note close trade-offs (`LCOE` within 8%), and state clearly that results are preliminary engineering estimates.

## 3. Unified Shading & Row-Pitch Formulas

- **Winter Solstice Design Window (`09:00-15:00` true solar time):**
  - Northern Hemisphere (`lat >= 0`): Day 355 (Dec 21)
  - Southern Hemisphere (`lat < 0`): Day 172 (Jun 21)
  - `D = L * cos(beta) + L * sin(beta) * |cos(gamma)| / tan(alpha_sun)` (using `solarToCivilHours`)
- **System-Specific Shading Models:**
  - `PV`: String bypass-diode activation + Portrait (`3 substrings`) / Landscape (`1/3 width` proportional) / Half-Cut (`0.5` string independence).
  - `FPC`: Linear beam-fraction irradiance reduction without bypass diodes.
  - `PTC`: Single-axis tracking row-to-row shading factor when `cos(rho) < GCR` weighted by direct beam (`DNI`).
- **Fixed-Obstacle Invariance:** `optimizeFullYearShading` scans all 12 months (`21st` of each month) and applies inward `arraySetbackM` without mutating obstacle `distM`.

## 4. Academic Benchmark Test Cases

1. **Tripoli Engineering College (`32.852N, 13.220E`, `450 m2`, `educational`, `electricity_dhw`):**
   - Expected Winner: `PV` (with companion `FPC` note for DHW); `PTC` is `eligible === false`.
2. **Sebha Industrial Factory (`27.037N, 14.428E`, `650 m2`, `industrial`, `industrial_heat`, `150C`):**
   - Expected Winner: `PTC` (`eligible === true`, high Sahara `DNI > 2,000 kWh/m2/yr`).
3. **Berlin Residential House (`52.520N, 13.405E`, `95 m2`, `residential`, `electricity_dhw`):**
   - Expected Winner: `PV`; `PTC` is `eligible === false`.
