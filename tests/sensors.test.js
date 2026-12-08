import { describe, it, expect } from 'vitest';
import { FlashlightAnalyzer } from '../src/sensors/cameraFlash.js';
import { WindSignalProcessor } from '../src/sensors/micWind.js';
import { computePhoneSurfaceTilt } from '../src/sensors/orientation.js';
import { requestDeviceGPS } from '../src/sensors/gps.js';

function makeFrame(width, height, bgLuma, hotspotRadius = 0, hotspotLuma = 255) {
  const buf = new Uint8ClampedArray(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const dist = Math.hypot(x - cx, y - cy);
      const v = dist <= hotspotRadius ? hotspotLuma : bgLuma;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

describe('Hardware Sensor Signal Processors', () => {
  it('boosts flashlight irradiance to ~1500-1650 W/m2 while resisting Android Auto-Exposure drop', () => {
    const analyzer = new FlashlightAnalyzer();

    // 1. Calibrate classroom ambient
    const ambientFrame = makeFrame(64, 48, 92, 0);
    analyzer.processFrame(ambientFrame);
    analyzer.calibrateAmbient(92);
    expect(analyzer.state).toBe('ambient');

    // 2. Covered / shadow (~0.8s smooth decay at 15fps)
    const darkFrame = makeFrame(64, 48, 12, 0);
    for (let k = 0; k < 12; k++) analyzer.processFrame(darkFrame);
    expect(analyzer.state).toBe('dark');
    expect(analyzer.irradiance).toBeLessThan(120);

    // 3. Initial bright flashlight hit -> climbs vividly past 1400 W/m2
    const brightFlash = makeFrame(64, 48, 165, 10, 255);
    for (let k = 0; k < 10; k++) analyzer.processFrame(brightFlash);
    expect(analyzer.state).toBe('flash');
    expect(analyzer.irradiance).toBeGreaterThan(1400);

    // 4. Simulate Android AE darkening background from 165 -> 38 while white hotspot core persists
    const aeDarkenedFlash = makeFrame(64, 48, 38, 6, 250);
    for (let k = 0; k < 10; k++) {
      const res = analyzer.processFrame(aeDarkenedFlash);
      expect(res.state).toBe('flash');
      expect(res.irradiance).toBeGreaterThan(1350);
    }
  });

  it('ignores calibrated bright ceiling lamp hotspot until a clearly stronger flashlight appears', () => {
    const analyzer = new FlashlightAnalyzer();

    // Ceiling bulb visible in front camera (moderate white bulb radius 4, ~1.6% saturated pixels)
    const ceilingLampFrame = makeFrame(64, 48, 105, 4, 252);
    analyzer.processFrame(ceilingLampFrame);
    // User taps "معايرة ضوء القاعة" while pointed toward ceiling lamp
    analyzer.calibrateAmbient(analyzer.lastMetrics);
    expect(analyzer.state).toBe('ambient');

    // Keeping phone pointed at same ceiling lamp MUST stay 'ambient' (NOT false-trigger 'flash')
    for (let k = 0; k < 10; k++) {
      const res = analyzer.processFrame(ceilingLampFrame);
      expect(res.state).toBe('ambient');
      expect(res.irradiance).toBeLessThan(550);
    }

    // Bringing a real flashlight close creates a much larger saturated core (radius 11) -> triggers flash!
    const realTorchFrame = makeFrame(64, 48, 130, 11, 255);
    for (let k = 0; k < 10; k++) {
      analyzer.processFrame(realTorchFrame);
    }
    expect(analyzer.state).toBe('flash');
    expect(analyzer.irradiance).toBeGreaterThan(1400);
  });

  it('detects broadband low-frequency blowing wind on mic FFT and elevates wind speed', () => {
    const proc = new WindSignalProcessor();
    const bins = new Uint8Array(256);

    bins.fill(10);
    for (let k = 0; k < 8; k++) proc.processSpectrum(bins, 48000, 512);
    expect(proc.windSpeed).toBeLessThan(2.0);

    for (let i = 1; i <= 9; i++) bins[i] = 150;
    for (let k = 0; k < 12; k++) proc.processSpectrum(bins, 48000, 512);
    expect(proc.blowing).toBe(true);
    expect(proc.windSpeed).toBeGreaterThan(5.0);
  });

  it('computes true 3D phone surface inclination across both pitch (beta) and roll (gamma)', () => {
    expect(computePhoneSurfaceTilt(30, 0, 0)).toBeCloseTo(30, 1);
    expect(computePhoneSurfaceTilt(0, 45, 0)).toBeCloseTo(45, 1);
    expect(computePhoneSurfaceTilt(30, 30, 0)).toBeGreaterThan(40);
    expect(computePhoneSurfaceTilt(0, 35, 90)).toBeCloseTo(35, 1);
  });

  it('falls back seamlessly to network geolocation when native GPS times out indoors or on laptops', async () => {
    const res = await requestDeviceGPS({
      nativeFn: () => Promise.reject({ code: 3, message: 'timeout' }),
      networkFn: async () => ({ lat: 32.88, lon: 13.19, tzOffset: 2, accuracy: 5000, source: 'network' })
    });
    expect(res.source).toBe('network');
    expect(res.lat).toBeCloseTo(32.88, 2);
    expect(res.lon).toBeCloseTo(13.19, 2);
  });
});
