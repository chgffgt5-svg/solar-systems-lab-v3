/**
 * /validate-solar — Global PVGIS v5.3 Benchmark (±8% Tolerance) & Engineering Invariant Gate
 * Verifies:
 *   1) Live NASA POWER vs EU JRC PVGIS v5.3 PVcalc annual PV yield (kWh/kWp) across 5 global zones
 *   2) 3 Real-World System Selection Scenarios (Tripoli College, Sebha Factory, Berlin Home)
 *   3) Latitude Row-Pitch Verification Table (09:00-15:00 Winter Solstice, NH & SH)
 *   4) Full-Year Shading Optimizer idempotency & obstacle distM invariance
 */

import { fetchMonthlyRadiation, simulateAnnualPvYield } from '../src/physics/radiationApi.js';
import { annualOptimalTilt, equatorAzimuth } from '../src/physics/solar.js';
import { evaluateRoofThreeSystemBenchmark } from '../src/physics/sitePlanner.js';
import { buildLatitudePitchVerificationTable } from '../src/physics/roofLayout.js';
import { optimizeFullYearShading } from '../src/physics/shadingStudio.js';

const SITES = [
  { name: 'Tripoli, Libya', lat: 32.852, lon: 13.22 },
  { name: 'Sebha, Libya', lat: 27.037, lon: 14.428 },
  { name: 'Berlin, Germany', lat: 52.52, lon: 13.405 },
  { name: 'Kampala, Uganda (Equator)', lat: 0.348, lon: 32.583 },
  { name: 'Sydney, Australia (SH)', lat: -33.868, lon: 151.209 }
];

const TOLERANCE_PCT = 8.0;

async function fetchPvgisAnnualKwhPerKwp(lat, lon, tiltDeg, compassAzDeg) {
  // PVGIS convention: 0 = South, 180 = North, -90 = East, +90 = West
  const aspect = Math.round(((compassAzDeg - 180 + 540) % 360) - 180);
  const url =
    `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}` +
    `&peakpower=1&loss=14&mountingplace=free&angle=${Math.round(tiltDeg)}&aspect=${aspect}&outputformat=json`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!resp.ok) {
    throw new Error(`PVGIS HTTP ${resp.status} for (${lat}, ${lon})`);
  }
  const data = await resp.json();
  const ey = Number(data?.outputs?.totals?.fixed?.E_y);
  const db = data?.inputs?.meteo_data?.radiation_db || 'PVGIS';
  if (!Number.isFinite(ey) || ey <= 0) {
    throw new Error(`Invalid PVGIS response for (${lat}, ${lon})`);
  }
  return { pvgisKwhPerKwp: ey, db };
}

async function runValidation() {
  let failures = 0;

  console.log('\n=== 1. Global PVGIS v5.3 Benchmark (+/- 8.0% Tolerance) ===');
  console.log(
    `${'Site'.padEnd(28)} | ${'Tilt/Az'.padEnd(9)} | ${'Our (kWh/kWp)'.padEnd(13)} | ${'PVGIS'.padEnd(13)} | ${'Diff%'.padEnd(8)} | ${'DB / Status'}`
  );
  console.log('-'.repeat(95));

  const siteRad = {};
  for (const site of SITES) {
    const tiltDeg = annualOptimalTilt(site.lat);
    const azimuthDeg = equatorAzimuth(site.lat);

    const monthly = await fetchMonthlyRadiation(site.lat, site.lon, { forceRefresh: true });
    siteRad[site.name] = monthly;
    if (monthly.isEstimate) {
      failures++;
      console.log(`${site.name}: FAIL (NASA POWER unreachable / estimate fallback)`);
      continue;
    }

    const sim = simulateAnnualPvYield({
      lat: site.lat,
      tiltDeg,
      azimuthDeg,
      monthly,
      kWp: 1.0,
      systemLoss: 0.14,
      safPct: 100
    });

    const pvgis = await fetchPvgisAnnualKwhPerKwp(site.lat, site.lon, tiltDeg, azimuthDeg);
    const diffPct = ((sim.annualKwh - pvgis.pvgisKwhPerKwp) / pvgis.pvgisKwhPerKwp) * 100;
    const ok = Math.abs(diffPct) <= TOLERANCE_PCT;
    if (!ok) failures++;

    const diffStr = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`;
    console.log(
      `${site.name.padEnd(28)} | ${`${tiltDeg}°/${azimuthDeg}°`.padEnd(9)} | ${String(Math.round(sim.annualKwh)).padEnd(13)} | ${String(Math.round(pvgis.pvgisKwhPerKwp)).padEnd(13)} | ${diffStr.padEnd(8)} | ${pvgis.db} ${ok ? 'PASS' : 'FAIL'}`
    );
  }

  console.log('\n=== 2. Real-World System Selection Scenarios ===');
  const tripoliCase = evaluateRoofThreeSystemBenchmark({
    lat: 32.852,
    lon: 13.22,
    roofAreaM2: 450,
    lengthM: 25,
    widthM: 18,
    facilityType: 'educational',
    energyNeed: 'electricity_dhw',
    targetTempC: 55,
    monthlyRadiation: siteRad['Tripoli, Libya'],
    label: 'Tripoli Engineering College'
  });
  const c1Ok =
    tripoliCase.winnerId === 'pv' &&
    tripoliCase.candidatesById.concentrator.eligible === false;
  if (!c1Ok) failures++;
  console.log(
    `Case 1 (Tripoli College 450m2, educational): Winner=${tripoliCase.winnerId}, PTC eligible=${tripoliCase.candidatesById.concentrator.eligible} -> ${c1Ok ? 'PASS' : 'FAIL'}`
  );

  const sebhaCase = evaluateRoofThreeSystemBenchmark({
    lat: 27.037,
    lon: 14.428,
    roofAreaM2: 650,
    lengthM: 32,
    widthM: 20,
    facilityType: 'industrial',
    energyNeed: 'industrial_heat',
    targetTempC: 150,
    monthlyRadiation: siteRad['Sebha, Libya'],
    label: 'Sebha Industrial Plant'
  });
  const c2Ok =
    sebhaCase.winnerId === 'concentrator' &&
    sebhaCase.candidatesById.concentrator.eligible === true;
  if (!c2Ok) failures++;
  console.log(
    `Case 2 (Sebha Industrial 650m2, 150C steam): Winner=${sebhaCase.winnerId}, PTC eligible=${sebhaCase.candidatesById.concentrator.eligible}, DNI=${sebhaCase.annualDniKwhM2} -> ${c2Ok ? 'PASS' : 'FAIL'}`
  );

  const berlinCase = evaluateRoofThreeSystemBenchmark({
    lat: 52.52,
    lon: 13.405,
    roofAreaM2: 95,
    lengthM: 11,
    widthM: 8.6,
    facilityType: 'residential',
    energyNeed: 'electricity_dhw',
    targetTempC: 55,
    monthlyRadiation: siteRad['Berlin, Germany'],
    label: 'Berlin Home'
  });
  const c3Ok =
    berlinCase.winnerId === 'pv' &&
    berlinCase.candidatesById.concentrator.eligible === false;
  if (!c3Ok) failures++;
  console.log(
    `Case 3 (Berlin Residential 95m2): Winner=${berlinCase.winnerId}, PTC eligible=${berlinCase.candidatesById.concentrator.eligible}, DNI=${berlinCase.annualDniKwhM2} -> ${c3Ok ? 'PASS' : 'FAIL'}`
  );

  console.log('\n=== 3. Latitude Winter-Solstice Row Pitch Verification ===');
  const pitchRows = buildLatitudePitchVerificationTable();
  for (const row of pitchRows) {
    const ok = row.zeroShadePitchM >= 1.5 && row.zeroShadePitchM <= 18;
    if (!ok) failures++;
    console.log(
      `lat=${String(row.lat).padStart(6)}° | tilt=${String(row.tiltDeg).padStart(2)}° | sunAlt=${row.worstWindowAltDeg.toFixed(1)}° | zeroShade=${row.zeroShadePitchM}m | econ=${row.economicPitchM}m | GCR=${row.gcrPct}% ${ok ? 'PASS' : 'FAIL'}`
    );
  }

  console.log('\n=== 4. Shading Optimizer Idempotency & Fixed Obstacle Guarantee ===');
  const obsList = [{ id: 'obs-1', type: 'building', heightM: 8.5, distM: 5.5, widthM: 8, azDeg: 180 }];
  const opt1 = optimizeFullYearShading({
    lat: 32.852,
    lon: 13.22,
    tzOffset: 2,
    tiltDeg: 28,
    azimuthDeg: 180,
    activeSystem: 'pv',
    modulePresetId: 'jinko_440',
    cfg: {
      pitchM: 2.2,
      arraySetbackM: 0,
      orientationMode: 'portrait',
      roofAreaM2: 450,
      obstacles: obsList
    },
    roofMetrics: { areaM2: 450, lengthM: 25, widthM: 18 }
  });
  const opt2 = optimizeFullYearShading({
    lat: 32.852,
    lon: 13.22,
    tzOffset: 2,
    tiltDeg: 28,
    azimuthDeg: 180,
    activeSystem: 'pv',
    modulePresetId: 'jinko_440',
    cfg: {
      pitchM: opt1.zeroShadeSolution.pitchM,
      arraySetbackM: opt1.zeroShadeSolution.arraySetbackM,
      orientationMode: 'portrait',
      roofAreaM2: 450,
      obstacles: obsList
    },
    roofMetrics: { areaM2: 450, lengthM: 25, widthM: 18 }
  });
  const optOk =
    opt2.changed === false &&
    obsList[0].distM === 5.5 &&
    opt1.zeroShadeSolution.arraySetbackM > 0;
  if (!optOk) failures++;
  console.log(
    `1st run: pitch=${opt1.zeroShadeSolution.pitchM}m, arraySetback=${opt1.zeroShadeSolution.arraySetbackM}m | 2nd run changed=${opt2.changed}, obsDist=${obsList[0].distM}m -> ${optOk ? 'PASS' : 'FAIL'}`
  );

  console.log('\n' + '='.repeat(50));
  if (failures > 0) {
    console.error(`VALIDATION FAILED: ${failures} check(s) did not pass.`);
    process.exit(1);
  }
  console.log('ALL /validate-solar BENCHMARK & INVARIANT CHECKS PASSED.');
}

runValidation().catch((err) => {
  console.error('validate-solar error:', err);
  process.exit(1);
});
