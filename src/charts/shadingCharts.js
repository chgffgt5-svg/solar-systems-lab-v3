import { clamp, computeSolarPosition } from '../physics/solar.js';
import { computeMultiObstacleHorizonProfile } from '../physics/shadingStudio.js';

function prepCanvas(canvas, minH = 185) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(300, rect.width || canvas.width || 420);
  const cssH = Math.max(minH, rect.height || canvas.height || minH);
  const w = Math.round(cssW * dpr);
  const h = Math.round(cssH * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: cssW, h: cssH };
}

/**
 * 1) Draws the 12-Month x 24-Hour Annual Solar Access Heatmap (PVsyst / SunEye style).
 * Colors:
 * - Dark navy   : Night
 * - Emerald     : Full unobstructed sun (Access >= 92%)
 * - Amber/Gold  : Partial shading (Access 45–92%)
 * - Crimson Red : Heavy electrical shading loss (Access < 45%)
 */
export function drawAnnualHeatmap12x24(canvas, heatmapData, activeDayOfYear = 355, activeHour = 12) {
  if (!canvas || !heatmapData) return;
  const { ctx, w, h } = prepCanvas(canvas, 200);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 26, right: 12, bottom: 26, left: 36 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const cellW = plotW / 24;
  const cellH = plotH / 12;
  const months = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];

  for (let m = 0; m < 12; m++) {
    for (let hr = 0; hr < 24; hr++) {
      const c = heatmapData.matrix[m][hr];
      const x = pad.left + hr * cellW;
      const y = pad.top + m * cellH;

      if (!c.daylight) {
        ctx.fillStyle = '#0d1420';
      } else if (c.access >= 0.92) {
        ctx.fillStyle = '#15803d'; // Clean unobstructed sun
      } else if (c.access >= 0.65) {
        ctx.fillStyle = '#ca8a04'; // Moderate partial shade
      } else if (c.access >= 0.35) {
        ctx.fillStyle = '#ea580c'; // Heavy partial shade
      } else {
        ctx.fillStyle = '#dc2626'; // Severe shading collapse
      }
      ctx.fillRect(x + 0.6, y + 0.6, Math.max(1, cellW - 1.2), Math.max(1, cellH - 1.2));
    }
  }

  // Highlight active month & hour crosshair
  const activeMonth = clamp(Math.floor((activeDayOfYear - 1) / 30.5), 0, 11);
  const activeHrIdx = clamp(Math.floor(activeHour), 0, 23);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(
    pad.left + activeHrIdx * cellW,
    pad.top + activeMonth * cellH,
    cellW,
    cellH
  );

  // Month labels
  ctx.font = '600 9px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  for (let m = 0; m < 12; m++) {
    ctx.fillText(months[m], pad.left - 4, pad.top + (m + 0.72) * cellH);
  }

  // Hour ticks
  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  for (const hr of [0, 6, 9, 12, 15, 18, 23]) {
    ctx.fillText(`${String(hr).padStart(2, '0')}`, pad.left + (hr + 0.5) * cellW, h - 8);
  }

  // Legend top
  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#4ade80';
  ctx.fillText('■ شمس كاملة', pad.left, 15);
  ctx.fillStyle = '#facc15';
  ctx.fillText('■ ظل جزئي', pad.left + 80, 15);
  ctx.fillStyle = '#f87171';
  ctx.fillText('■ ظل حرج', pad.left + 152, 15);
  ctx.fillStyle = '#ebb072';
  ctx.fillText(`SAF: ${heatmapData.safPct.toFixed(1)}%`, w - 82, 15);
}

/**
 * 2) Draws the iconic Horizon Sun-Path & Obstacle Skyline Chart (Altitude 0..90° vs Azimuth 60°..300°).
 * Plots June 21, Equinox, and Dec 21 solar arcs + dark silhouette of the 3D surrounding building/wall!
 */
export function drawHorizonObstructionChart(canvas, { lat, lon, tzOffset, cfg }) {
  if (!canvas) return;
  const { ctx, w, h } = prepCanvas(canvas, 195);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 24, right: 16, bottom: 26, left: 36 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  // Grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = pad.top + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const xOfAz = (az) => pad.left + (clamp(az, 0, 360) / 360) * plotW;
  const yOfAlt = (alt) => pad.top + plotH * (1 - clamp(alt, 0, 90) / 90);

  // Plot 3 seasonal solar paths: June 21, Equinox, Dec 21
  const curves = [
    { doy: 172, color: '#fbbf24', label: 'يونيو' },
    { doy: 80, color: '#38bdf8', label: 'الاعتدال' },
    { doy: 355, color: '#d98245', label: 'ديسمبر' }
  ];

  for (const c of curves) {
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    let started = false;
    let prevAz = -1;
    for (let hr = 4; hr <= 20; hr += 0.25) {
      const sun = computeSolarPosition({ lat, lon, tzOffset, dayOfYear: c.doy, civilHour: hr });
      if (sun.altitudeDeg <= 0.5) {
        started = false;
        continue;
      }
      if (started && Math.abs(sun.azimuthDeg - prevAz) > 90) {
        started = false;
      }
      const x = xOfAz(sun.azimuthDeg);
      const y = yOfAlt(sun.altitudeDeg);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
      prevAz = sun.azimuthDeg;
    }
    ctx.stroke();
  }

  // Project 3D Obstacle Skyline Silhouette directly on top of the sun paths!
  const horizon = computeMultiObstacleHorizonProfile(cfg);
  ctx.beginPath();
  ctx.moveTo(xOfAz(0), yOfAlt(0));
  for (let i = 0; i <= 72; i++) {
    ctx.lineTo(xOfAz(i * 5), yOfAlt(horizon[i]));
  }
  ctx.lineTo(xOfAz(360), yOfAlt(0));
  ctx.closePath();
  ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
  ctx.fill();
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Axes ticks
  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('90°', pad.left - 4, pad.top + 8);
  ctx.fillText('45°', pad.left - 4, pad.top + plotH * 0.5);
  ctx.fillText('0°', pad.left - 4, pad.top + plotH);

  ctx.textAlign = 'center';
  for (const [az, lbl] of [[0, '0°N'], [90, '90°E'], [180, '180°S'], [270, '270°W'], [360, '360°N']]) {
    ctx.fillText(lbl, xOfAz(az), h - 8);
  }

  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('— يونيو', pad.left + 4, 15);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('— الاعتدال', pad.left + 58, 15);
  ctx.fillStyle = '#d98245';
  ctx.fillText('— ديسمبر', pad.left + 122, 15);
  ctx.fillStyle = '#fca5a5';
  ctx.fillText('■ ظل العائق', pad.left + 184, 15);
}

/**
 * 3) Draws the GCR% vs Annual Shading Loss% vs Roof Productivity Trade-off Curve
 * marking both the user's current Pitch D and the mathematical Auto-Optimal sweet spot!
 */
export function drawGcrTradeoffChart(canvas, optCurve, currentPitchM) {
  if (!canvas || !optCurve?.points?.length) return;
  const { ctx, w, h } = prepCanvas(canvas, 185);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 24, right: 34, bottom: 26, left: 38 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const pts = optCurve.points;
  const minD = pts[0].pitchM;
  const maxD = pts[pts.length - 1].pitchM;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const xOf = (d) => pad.left + (clamp((d - minD) / Math.max(0.1, maxD - minD), 0, 1)) * plotW;
  const yOfPct = (pct) => pad.top + plotH * (1 - clamp(pct / 100, 0, 1));

  // Curve 1: Annual Shading Loss % (Red/Orange)
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(p.pitchM);
    const y = yOfPct(p.lossPct);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Curve 2: GCR % (Sky Blue dashed)
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(p.pitchM);
    const y = yOfPct(p.gcrPct);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  // Curve 3: Net Roof Productivity Index (Copper/Gold)
  ctx.strokeStyle = '#ebb072';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(p.pitchM);
    const y = yOfPct(p.roofYieldIndex);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Current Pitch vertical line
  const cx = xOf(currentPitchM);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, pad.top);
  ctx.lineTo(cx, pad.top + plotH);
  ctx.stroke();

  // Optimal sweet spot dot
  if (optCurve.bestPitch) {
    const bx = xOf(optCurve.bestPitch.pitchM);
    const by = yOfPct(optCurve.bestPitch.roofYieldIndex);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('100%', pad.left - 4, pad.top + 8);
  ctx.fillText('50%', pad.left - 4, pad.top + plotH * 0.5);
  ctx.fillText('0%', pad.left - 4, pad.top + plotH);

  ctx.textAlign = 'center';
  ctx.fillText(`${minD.toFixed(1)}m`, xOf(minD), h - 8);
  ctx.fillText(`${((minD + maxD) * 0.5).toFixed(1)}m`, xOf((minD + maxD) * 0.5), h - 8);
  ctx.fillText(`${maxD.toFixed(1)}m`, xOf(maxD), h - 8);

  ctx.textAlign = 'left';
  ctx.font = '600 9.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#ebb072';
  ctx.fillText('— عائد السطح', pad.left + 4, 15);
  ctx.fillStyle = '#ef4444';
  ctx.fillText('— فقد الظل%', pad.left + 84, 15);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('-- GCR%', pad.left + 162, 15);
}

/**
 * 4) Compact live P–V characteristic curve preview inside Shading Studio Tab 1
 * demonstrating why Portrait collapses (~80% drop) while Landscape preserves ~67% via bypass diodes.
 */
export function drawShadingIvPreview(canvas, instant, orientationMode = 'portrait') {
  if (!canvas) return;
  const { ctx, w, h } = prepCanvas(canvas, 118);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 22, right: 14, bottom: 20, left: 36 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const gy = pad.top + (plotH * i) / 2;
    ctx.beginPath();
    ctx.moveTo(pad.left, gy);
    ctx.lineTo(w - pad.right, gy);
    ctx.stroke();
  }

  const xOf = (vNorm) => pad.left + clamp(vNorm, 0, 1) * plotW;
  const yOf = (pNorm) => pad.top + plotH * (1 - clamp(pNorm, 0, 1.05) / 1.05);

  const refCurve = (v) => {
    if (v <= 0 || v >= 1) return 0;
    const base = v <= 0.84 ? (v / 0.84) * Math.pow(1 - Math.pow(v / 1.15, 7), 0.35) : Math.max(0, 1 - Math.pow((v - 0.84) / 0.16, 1.55));
    return clamp(base, 0, 1);
  };

  // Dashed unshaded reference P-V curve
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const v = i / 60;
    const x = xOf(v);
    const y = yOf(refCurve(v));
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const rowF = clamp(instant?.rowGeom ?? 0, 0, 1);
  const obsF = clamp(instant?.obsGeom ?? 0, 0, 1);
  const retained = clamp(1 - (instant?.arrayElecLoss ?? 0), 0.06, 1);

  const curCurve = (v) => {
    if (v <= 0 || v >= 1) return 0;
    if (rowF < 0.02 && obsF < 0.02) return refCurve(v);
    if (orientationMode === 'landscape' && rowF >= 0.02 && rowF <= 0.67 && obsF < 0.05) {
      const knee = rowF <= 0.333 ? 0.64 : 0.34;
      if (v <= knee) {
        const sub = Math.sin((v / knee) * Math.PI * 0.66) / Math.sin(Math.PI * 0.66);
        const drop = v > knee * 0.88 ? 1 - (v - knee * 0.88) / (knee * 0.14) : 1;
        return clamp(retained * sub * Math.max(0.25, drop), 0, 1);
      }
      const tailPeak = clamp(1 - (rowF > 0.333 ? 0.78 : 0.72), 0.12, 0.32);
      const tail = Math.sin(((v - knee) / Math.max(0.05, 1 - knee)) * Math.PI * 0.85);
      return clamp(tailPeak * Math.max(0, tail), 0, 1);
    }
    return clamp(refCurve(v) * retained, 0, 1);
  };

  const color = retained >= 0.85 ? '#22c55e' : retained >= 0.55 ? '#f59e0b' : '#ef4444';
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const v = i / 60;
    const x = xOf(v);
    const y = yOf(curCurve(v));
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(xOf(1), pad.top + plotH);
  ctx.lineTo(xOf(0), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = retained >= 0.85 ? 'rgba(34,197,94,0.22)' : retained >= 0.55 ? 'rgba(245,158,11,0.22)' : 'rgba(239,68,68,0.22)';
  ctx.fill();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const v = i / 60;
    const x = xOf(v);
    const y = yOf(curCurve(v));
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.font = '500 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('100%', pad.left - 4, pad.top + 8);
  ctx.fillText('0%', pad.left - 4, pad.top + plotH);
  ctx.textAlign = 'center';
  ctx.fillText('0 V', xOf(0), h - 6);
  ctx.fillText('V_mp', xOf(0.8), h - 6);
  ctx.fillText('V_oc', xOf(0.98), h - 6);

  ctx.textAlign = 'left';
  ctx.font = '600 9.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = color;
  ctx.fillText(`القدرة المحتفظ بها: ${Math.round(retained * 100)}%`, pad.left + 4, 14);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('-- مرجع نظيف', w - 76, 14);
}

/**
 * 4) Top-Down 2D Engineering Roof Blueprint (Case A vs Case B Option 1/Option 2).
 * Renders true roof dimensions, perimeter safety margin, walkway, directional keepout zone
 * on the exact shaded side of obstacles, and actual module/collector array layout.
 */
export function drawRoofLayoutBlueprint(canvas, layoutData, selectedOption = 'option1') {
  if (!canvas || !layoutData?.blueprint) return;
  const { ctx, w, h } = prepCanvas(canvas, 224);
  ctx.clearRect(0, 0, w, h);

  // Blueprint deep dark slate backdrop
  ctx.fillStyle = '#09111f';
  ctx.fillRect(0, 0, w, h);

  const bp = layoutData.blueprint;
  const pad = { top: 28, right: 26, bottom: 26, left: 26 };
  const availW = Math.max(80, w - pad.left - pad.right);
  const availH = Math.max(80, h - pad.top - pad.bottom);

  const scale = Math.min(availW / Math.max(3, bp.roofLengthM), availH / Math.max(3, bp.roofWidthM));
  const drawW = bp.roofLengthM * scale;
  const drawH = bp.roofWidthM * scale;
  const ox = pad.left + (availW - drawW) * 0.5;
  const oy = pad.top + (availH - drawH) * 0.5;

  // Map roof coords (x: 0..L west->east, y: 0..W south->north) -> canvas (south at bottom, north at top)
  const cx = (mx) => ox + mx * scale;
  const cy = (my, mh = 0) => oy + drawH - (my + mh) * scale;

  // 1m faint engineering grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= bp.roofLengthM; gx += Math.max(1, Math.round(bp.roofLengthM / 8))) {
    const px = cx(gx);
    ctx.beginPath();
    ctx.moveTo(px, oy);
    ctx.lineTo(px, oy + drawH);
    ctx.stroke();
  }
  for (let gy = 0; gy <= bp.roofWidthM; gy += Math.max(1, Math.round(bp.roofWidthM / 6))) {
    const py = oy + drawH - gy * scale;
    ctx.beginPath();
    ctx.moveTo(ox, py);
    ctx.lineTo(ox + drawW, py);
    ctx.stroke();
  }

  // Roof concrete boundary
  ctx.fillStyle = '#132036';
  ctx.fillRect(ox, oy, drawW, drawH);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(ox, oy, drawW, drawH);

  // Perimeter fire/safety setback dashed rectangle
  const m = bp.marginM * scale;
  if (drawW > m * 2.2 && drawH > m * 2.2) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + m, oy + m, drawW - 2 * m, drawH - 2 * m);
    ctx.restore();
  }

  // Maintenance walkway band (>=120 m2)
  if (bp.walkwayRect) {
    const wr = bp.walkwayRect;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.fillRect(cx(wr.x), cy(wr.y, wr.h), wr.w * scale, wr.h * scale);
    ctx.font = '500 8.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#fbbf24';
    ctx.textAlign = 'center';
    ctx.fillText('ممر صيانة 0.8م', cx(wr.x + wr.w * 0.5), cy(wr.y, wr.h * 0.35));
  }

  // Inward Array Setback Band (Obstacle stays fixed; solar rows shift inward!)
  const setbackM = Number(layoutData.arraySetbackM) || 0;
  if (setbackM > 0.05) {
    const sbH = Math.min(bp.innerDepthM * 0.75, setbackM) * scale;
    const sbY = cy(bp.marginM, Math.min(bp.innerDepthM * 0.75, setbackM));
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fillRect(ox + m, sbY, drawW - 2 * m, sbH);
    ctx.save();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(ox + m, sbY, drawW - 2 * m, sbH);
    ctx.restore();
    if (sbH >= 13) {
      ctx.font = '600 8.5px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillStyle = '#6ee7b7';
      ctx.textAlign = 'center';
      ctx.fillText(`ارتداد الصفوف للداخل (${setbackM.toFixed(1)}م)`, ox + drawW * 0.5, sbY + sbH * 0.55);
    }
  }

  // Directional Keepout Shadow Zones (exact side of obstacles!)
  for (const kr of bp.keepoutRects || []) {
    const rx = cx(kr.x);
    const ry = cy(kr.y, kr.h);
    const rw = kr.w * scale;
    const rh = kr.h * scale;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.save();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();

    ctx.font = '600 9px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#fca5a5';
    ctx.textAlign = 'center';
    const labelText = `منطقة ظل (${kr.encroachM.toFixed(1)}م)`;
    ctx.fillText(labelText, rx + rw * 0.5, Math.min(ry + rh - 5, ry + Math.max(12, rh * 0.52)));
  }

  // Placed Solar Slots (Option 1 clear vs Option 2 install-in-shade)
  const slots = !layoutData.hasObstacle
    ? (bp.caseASlots || [])
    : selectedOption === 'option2'
      ? (bp.option2Slots || [])
      : (bp.option1Slots || []);

  for (const s of slots) {
    const sx = cx(s.x);
    const sy = cy(s.y, s.h);
    const sw = Math.max(2, s.w * scale);
    const sh = Math.max(2, s.h * scale);
    if (s.inShade) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.72)';
      ctx.strokeStyle = '#fca5a5';
    } else if (layoutData.activeSystem === 'flatplate') {
      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = '#fcd34d';
    } else if (layoutData.activeSystem === 'concentrator') {
      ctx.fillStyle = '#0f766e';
      ctx.strokeStyle = '#5eead4';
    } else {
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#60a5fa';
    }
    ctx.fillRect(sx, sy, sw, sh);
    ctx.lineWidth = 0.7;
    ctx.strokeRect(sx, sy, sw, sh);
  }

  // External Obstacle Markers around exact roof edge
  for (const obs of bp.obstacleReports || []) {
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 1;
    let bx = ox + drawW * 0.5;
    let by = oy + drawH + 8;
    let bw = Math.min(drawW * 0.75, Math.max(24, obs.widthM * scale * 0.6));
    let bh = 7;
    if (obs.side === 'north') {
      by = oy - 13;
    } else if (obs.side === 'east') {
      bx = ox + drawW + 8;
      by = oy + drawH * 0.5;
      bw = 7;
      bh = Math.min(drawH * 0.75, Math.max(24, obs.widthM * scale * 0.6));
    } else if (obs.side === 'west') {
      bx = ox - 15;
      by = oy + drawH * 0.5;
      bw = 7;
      bh = Math.min(drawH * 0.75, Math.max(24, obs.widthM * scale * 0.6));
    } else {
      by = oy + drawH + 5;
    }
    const rectX = obs.side === 'east' || obs.side === 'west' ? bx : bx - bw * 0.5;
    const rectY = obs.side === 'east' || obs.side === 'west' ? by - bh * 0.5 : by;
    ctx.fillRect(rectX, rectY, bw, bh);
    ctx.strokeRect(rectX, rectY, bw, bh);
  }

  // Compass badge (N top-right inside pad)
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.textAlign = 'right';
  ctx.fillText('N ▲', w - 10, 16);

  // Top summary + Legend
  ctx.textAlign = 'left';
  ctx.font = '600 9.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#e2e8f0';
  const activeCount = slots.length;
  ctx.fillText(
    `${bp.roofLengthM.toFixed(1)}×${bp.roofWidthM.toFixed(1)}م | الألواح: ${activeCount} | المسافة: ${layoutData.pitchM}م`,
    8,
    15
  );

  // Bottom legend
  ctx.textAlign = 'center';
  ctx.font = '500 8.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#93c5fd';
  ctx.fillText(
    layoutData.hasObstacle
      ? (selectedOption === 'option2' ? '■ نظيف   ■ مظلل (داخل الارتداد)   ┄ حدود الأمان' : '■ ألواح موزعة بأمان   ┄ منطقة الارتداد المعزولة')
      : '■ توزيع السطح الأقصى (الحالة أ — بلا عوائق)',
    w * 0.5,
    h - 7
  );
}


