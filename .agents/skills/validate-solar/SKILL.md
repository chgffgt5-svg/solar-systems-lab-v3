---
name: validate-solar
description: Run global solar radiation validation against EU JRC PVGIS v5.3 (±8% tolerance) plus system selection, latitude pitch, and shading optimizer invariant checks.
---

# `/validate-solar` Verification Workflow

Run the automated validation benchmark before every deployment or physics change:

```bash
npm test
npm run validate-solar
```

## What `scripts/validate-solar.mjs` Verifies

1. **Global Radiation vs EU JRC PVGIS v5.3 (`<= ±8%` Annual `kWh/kWp`):**
   - Fetches live **NASA POWER** monthly climatology (`GHI`, `DNI`, `T2M`, `WS10M`) and runs the platform's exact 12-month tilted PV model (`Hay-Davies` transposition, `Martin-Ruiz` IAM, `Faiman` wind-cooled cell temperature, `Huld` thermal efficiency, `14%` system loss).
   - Compares against live `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc` (`peakpower=1&loss=14&mountingplace=free`) at 5 global climate zones:
     - Tripoli (`32.852°N, 13.220°E`)
     - Sebha (`27.037°N, 14.428°E`)
     - Berlin (`52.520°N, 13.405°E`)
     - Kampala (`0.348°N, 32.583°E` — Equator)
     - Sydney (`-33.868°S, 151.209°E` — Southern Hemisphere, north-facing azimuth `0°` / PVGIS `aspect=180`)
2. **Real-World System Selection Scenarios:**
   - Tripoli Engineering College -> `PV` wins, `PTC` ineligible.
   - Sebha Industrial Plant (`150°C`) -> `PTC` eligible & wins.
   - Berlin Residential Home -> `PV` wins, `PTC` ineligible.
3. **Latitude Row-Pitch Sanity (`buildLatitudePitchVerificationTable`):**
   - Checks `09:00–15:00` Winter Solstice pitch across `0°` to `52.5°` and Southern Hemisphere.
4. **Optimizer Idempotency & Obstacle Invariance:**
   - Verifies a second click of `optimizeFullYearShading` returns `changed === false` and obstacle `distM` remains untouched.
