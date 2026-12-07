import { describe, it, expect } from 'vitest';
import { FlashlightAnalyzer } from '../src/sensors/cameraFlash.js';
import { WindSignalProcessor } from '../src/sensors/micWind.js';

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
  it('transitions smoothly between dark, ambient, and flash while resisting Android Auto-Exposure drop', () => {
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

    // 3. Initial bright flashlight hit
    const brightFlash = makeFrame(64, 48, 165, 10, 255);
    for (let k = 0; k < 6; k++) analyzer.processFrame(brightFlash);
    expect(analyzer.state).toBe('flash');
    expect(analyzer.irradiance).toBeGreaterThan(750);

    // 4. Simulate Android AE darkening background from 165 -> 38 while white hotspot core persists
    const aeDarkenedFlash = makeFrame(64, 48, 38, 6, 250);
    for (let k = 0; k < 10; k++) {
      const res = analyzer.processFrame(aeDarkenedFlash);
      expect(res.state).toBe('flash');
      expect(res.irradiance).toBeGreaterThan(780);
    }
  });

  it('detects broadband low-frequency blowing wind on mic FFT and elevates wind speed', () => {
    const proc = new WindSignalProcessor();
    const bins = new Uint8Array(256);

    // Quiet classroom -> baseline 1.5 m/s
    bins.fill(10);
    for (let k = 0; k < 8; k++) proc.processSpectrum(bins, 48000, 512);
    expect(proc.windSpeed).toBeLessThan(2.0);

    // Strong breath/wind turbulence in 100..850 Hz bins (bins 1..9)
    for (let i = 1; i <= 9; i++) bins[i] = 150;
    for (let k = 0; k < 12; k++) proc.processSpectrum(bins, 48000, 512);
    expect(proc.blowing).toBe(true);
    expect(proc.windSpeed).toBeGreaterThan(5.0);
  });
});
