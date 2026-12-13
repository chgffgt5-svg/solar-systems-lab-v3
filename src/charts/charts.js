import { clamp } from '../physics/solar.js';

function prepCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(320, rect.width || canvas.width || 420);
  const cssH = Math.max(160, rect.height || canvas.height || 185);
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
 * Draws 24-hour Solar Irradiance (G_T), Useful Thermal Gain (Q_u), and Outlet Temp (T_out)
 * with an active-hour vertical cursor.
 */
export function drawDailyYieldChart(canvas, dailyData, currentHour) {
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 24, right: 38, bottom: 26, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  // Gridlines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const maxPower = Math.max(1200, ...dailyData.hourly.map((d) => Math.max(d.gtTotal * 1.1, d.qUseful)));
  const maxTemp = Math.max(95, dailyData.peakTempC + 10);

  const xOf = (hr) => pad.left + (clamp(hr, 0, 24) / 24) * plotW;
  const yPower = (val) => pad.top + plotH * (1 - clamp(val / maxPower, 0, 1));
  const yTemp = (val) => pad.top + plotH * (1 - clamp((val - 15) / (maxTemp - 15), 0, 1));

  // G_T dashed amber curve
  ctx.strokeStyle = 'rgba(235, 176, 114, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  dailyData.hourly.forEach((d, idx) => {
    const x = xOf(d.hour);
    const y = yPower(d.gtTotal);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  // Q_u filled area + copper stroke
  ctx.beginPath();
  dailyData.hourly.forEach((d, idx) => {
    const x = xOf(d.hour);
    const y = yPower(d.qUseful);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, 'rgba(217, 130, 69, 0.36)');
  grad.addColorStop(1, 'rgba(217, 130, 69, 0.02)');
  ctx.lineTo(xOf(24), pad.top + plotH);
  ctx.lineTo(xOf(0), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#d98245';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  dailyData.hourly.forEach((d, idx) => {
    const x = xOf(d.hour);
    const y = yPower(d.qUseful);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // T_out thermal curve (sky blue -> red accent)
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  dailyData.hourly.forEach((d, idx) => {
    const x = xOf(d.hour);
    const y = yTemp(d.tOutlet);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Active hour cursor
  const cx = xOf(currentHour);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, pad.top);
  ctx.lineTo(cx, pad.top + plotH);
  ctx.stroke();

  // Axes labels
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  [0, 6, 12, 18, 24].forEach((hLabel) => {
    ctx.fillText(`${String(hLabel).padStart(2, '0')}:00`, xOf(hLabel), h - 8);
  });

  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(maxPower)}W`, pad.left - 4, pad.top + 8);
  ctx.fillText('0W', pad.left - 4, pad.top + plotH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`${Math.round(maxTemp)}°C`, w - pad.right + 4, pad.top + 8);

  // Legend
  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#ebb072';
  ctx.fillText('--- الإشعاع GT', pad.left + 6, 14);
  ctx.fillStyle = '#d98245';
  ctx.fillText('— القدرة Qu', pad.left + 92, 14);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('— حرارة الخروج', pad.left + 170, 14);
}

/**
 * Draws ASHRAE 93 Characteristic Efficiency Curve (eta vs (Ti - Ta)/GT)
 * showing BOTH the Ideal Reference Twin point and the Actual Operating point.
 */
export function drawAshraeChart(canvas, twinResult) {
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 24, right: 16, bottom: 28, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxX = 0.1;
  const maxEta = 0.9;

  const xOf = (x) => pad.left + (clamp(x, 0, maxX) / maxX) * plotW;
  const yOf = (eta) => pad.top + plotH * (1 - clamp(eta, 0, maxEta) / maxEta);

  // Grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  // ASHRAE characteristic line
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  twinResult.ashraeCurve.forEach((pt, idx) => {
    const x = xOf(pt.x);
    const y = yOf(pt.eta);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Ideal vs Actual Operating Points
  const idealPt = twinResult.ashraeIdealPoint;
  const actualPt = twinResult.ashraeActualPoint;

  const ix = xOf(idealPt.x);
  const iy = yOf(idealPt.eta);
  const ax = xOf(actualPt.x);
  const ay = yOf(actualPt.eta);

  if (Math.hypot(ix - ax, iy - ay) > 4) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.7)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Ideal twin point (green/emerald ring)
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(ix, iy, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Actual operating point (copper or red if fault)
  const hasDrop = twinResult.deltaEta > 0.03;
  ctx.fillStyle = hasDrop ? '#ef4444' : '#ebb072';
  ctx.beginPath();
  ctx.arc(ax, ay, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Labels
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('90%', pad.left - 5, pad.top + 8);
  ctx.fillText('45%', pad.left - 5, pad.top + plotH * 0.5);
  ctx.fillText('0%', pad.left - 5, pad.top + plotH);

  ctx.textAlign = 'center';
  ctx.fillText('0.00', xOf(0), h - 9);
  ctx.fillText('0.05', xOf(0.05), h - 9);
  ctx.fillText('0.10 (Ti-Ta)/GT', xOf(0.088), h - 9);

  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#22c55e';
  ctx.fillText('● الأداء المثالي المرجعي', pad.left + 8, 14);
  ctx.fillStyle = hasDrop ? '#fca5a5' : '#ebb072';
  ctx.fillText('● نقطة التشغيل الحالية', pad.left + 132, 14);
}

/**
 * Draws 24-hour power yield curve for Concentrator (PTC) or PV System.
 */
export function drawSystemDailyChart(canvas, data, currentHour, opts = {}) {
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  const pad = { top: 24, right: 38, bottom: 26, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const hours = data.hours || [];
  const actualArr = data.actualW || [];
  const idealArr = data.idealW || [];
  const irrArr = data.irrArr || [];
  const maxP = Math.max(opts.minScale || 600, ...actualArr, ...idealArr, ...irrArr);

  const xOf = (hr) => pad.left + (clamp(hr, 0, 24) / 24) * plotW;
  const yOf = (val) => pad.top + plotH * (1 - clamp(val / maxP, 0, 1));

  // Irradiance dashed line (DNI for PTC or G_t for PV)
  ctx.strokeStyle = 'rgba(235, 176, 114, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  hours.forEach((hr, idx) => {
    const x = xOf(hr);
    const y = yOf(irrArr[idx] || 0);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  // Ideal reference curve
  ctx.strokeStyle = 'rgba(34, 197, 94, 0.52)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  hours.forEach((hr, idx) => {
    const x = xOf(hr);
    const y = yOf(idealArr[idx] || 0);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  // Actual filled area
  const accent = opts.accent || '#d98245';
  ctx.beginPath();
  hours.forEach((hr, idx) => {
    const x = xOf(hr);
    const y = yOf(actualArr[idx] || 0);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xOf(24), pad.top + plotH);
  ctx.lineTo(xOf(0), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = opts.fill || 'rgba(217, 130, 69, 0.28)';
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  hours.forEach((hr, idx) => {
    const x = xOf(hr);
    const y = yOf(actualArr[idx] || 0);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Current hour cursor
  const cx = xOf(currentHour);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, pad.top);
  ctx.lineTo(cx, pad.top + plotH);
  ctx.stroke();

  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  [0, 6, 12, 18, 24].forEach((hl) => ctx.fillText(`${String(hl).padStart(2, '0')}:00`, xOf(hl), h - 8));

  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(maxP)}W`, pad.left - 5, pad.top + 8);
  ctx.fillText(`${Math.round(maxP * 0.5)}W`, pad.left - 5, pad.top + plotH * 0.5);
  ctx.fillText('0', pad.left - 5, pad.top + plotH);

  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(`● ${opts.labelActual || 'القدرة المنتجة'}`, pad.left + 6, 14);
  ctx.fillStyle = '#ebb072';
  ctx.fillText(`--- ${opts.labelIrr || 'الإشعاع'}`, pad.left + 135, 14);
}

/**
 * Draws PTC Concentrator Efficiency Curve: η vs (T_in - T_a) / DNI
 * overlaid with Flat Plate reference slope so professor immediately sees why PTC dominates at high ΔT!
 */
export function drawPtcEfficiencyChart(canvas, ptcActual, ptcIdeal) {
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 24, right: 20, bottom: 28, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const maxX = 0.25; // (Ti - Ta) / DNI up to 0.25 m²K/W (high temp!)
  const maxY = 0.90;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const xOf = (x) => pad.left + (clamp(x, 0, maxX) / maxX) * plotW;
  const yOf = (y) => pad.top + plotH * (1 - clamp(y / maxY, 0, 1));

  // Reference Flat Plate line (drops steeply to 0 by x = 0.13!)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(0.75));
  ctx.lineTo(xOf(0.135), yOf(0));
  ctx.stroke();
  ctx.setLineDash([]);

  // Ideal PTC line (very gentle slope because U_L / C is tiny!)
  const slopeIdeal = (ptcIdeal.fr * ptcIdeal.ulReceiver) / ptcIdeal.concentrationRatio;
  const y0Ideal = ptcIdeal.fr * ptcIdeal.etaOptical;
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(y0Ideal));
  ctx.lineTo(xOf(maxX), yOf(Math.max(0, y0Ideal - slopeIdeal * maxX)));
  ctx.stroke();

  // Actual operating point
  const ax = xOf(ptcActual.reducedTemp);
  const ay = yOf(ptcActual.eta);
  const ix = xOf(ptcIdeal.reducedTemp);
  const iy = yOf(ptcIdeal.eta);

  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(ix, iy, 5, 0, Math.PI * 2);
  ctx.fill();

  const hasDrop = ptcIdeal.eta - ptcActual.eta > 0.04;
  ctx.fillStyle = hasDrop ? '#ef4444' : '#ebb072';
  ctx.beginPath();
  ctx.arc(ax, ay, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('90%', pad.left - 5, pad.top + 8);
  ctx.fillText('45%', pad.left - 5, pad.top + plotH * 0.5);
  ctx.fillText('0%', pad.left - 5, pad.top + plotH);

  ctx.textAlign = 'center';
  ctx.fillText('0.00', xOf(0), h - 8);
  ctx.fillText('0.12', xOf(0.12), h - 8);
  ctx.fillText('0.25 (Ti-Ta)/DNI', xOf(0.22), h - 8);

  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#22c55e';
  ctx.fillText('— المركّز PTC (ميل خفيف)', pad.left + 6, 14);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('--- المسطّح (مرجع)', pad.left + 148, 14);
}

/**
 * Draws the 3-System Side-by-Side Comparison Grouped Bar Chart:
 * Useful Power per m² (W/m²) & Live Conversion Efficiency (%) for Flat Plate vs Concentrator vs PV.
 */
export function drawThreeSystemComparisonChart(canvas, metrics) {
  if (!canvas || !metrics) return;
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 28, right: 18, bottom: 32, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  const items = [
    { name: 'المسطّح (FPC)', etaPct: metrics.fpc.etaPct, flux: metrics.fpc.powerPerM2, color: '#d98245' },
    { name: 'المركّز (PTC)', etaPct: metrics.ptc.etaPct, flux: metrics.ptc.powerPerM2, color: '#f59e0b' },
    { name: 'الكهروضوئي (PV)', etaPct: metrics.pv.etaPct, flux: metrics.pv.powerPerM2, color: '#22c55e' }
  ];

  const maxFlux = Math.max(850, ...items.map((it) => it.flux * 1.15));
  const groupW = plotW / items.length;
  const barW = Math.min(34, groupW * 0.28);

  items.forEach((it, idx) => {
    const cx = pad.left + groupW * (idx + 0.5);

    // Bar 1: Efficiency % (0..100%)
    const hEta = clamp(it.etaPct / 100, 0, 1) * plotH;
    const xEta = cx - barW - 4;
    ctx.fillStyle = it.color;
    ctx.fillRect(xEta, pad.top + plotH - hEta, barW, hEta);

    // Bar 2: Specific Yield W/m² (scaled to maxFlux)
    const hFlux = clamp(it.flux / maxFlux, 0, 1) * plotH;
    const xFlux = cx + 4;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.82)';
    ctx.fillRect(xFlux, pad.top + plotH - hFlux, barW, hFlux);

    // Values above bars
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`${it.etaPct.toFixed(0)}%`, xEta + barW * 0.5, pad.top + plotH - hEta - 5);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`${Math.round(it.flux)}`, xFlux + barW * 0.5, pad.top + plotH - hFlux - 5);

    // X label
    ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(it.name, cx, h - 10);
  });

  // Y ticks
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText('100%', pad.left - 5, pad.top + 8);
  ctx.fillText('50%', pad.left - 5, pad.top + plotH * 0.5);
  ctx.fillText('0', pad.left - 5, pad.top + plotH);

  // Legend
  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#ebb072';
  ctx.fillText('■ الكفاءة η (%)', pad.left + 4, 15);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('■ الإنتاج النوعي (W/m²)', pad.left + 115, 15);
}

/**
 * Draws an architectural 2D cross-section of Inter-Row Shading Pitch (Row 1 -> Row 2)
 * at Winter Solstice solar noon showing tilt angle β, winter sun ray α_w, and exact safe distance D.
 */
export function drawRowPitchSchematic(canvas, rowPitch) {
  if (!canvas || !rowPitch) return;
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const groundY = h - 30;
  const padX = 28;
  const availW = w - padX * 2;

  const totalSpanM = Math.max(2.6, rowPitch.pitchM + rowPitch.projectedFootprint + 0.5);
  const scale = Math.min((availW * 0.92) / totalSpanM, (groundY - 34) / Math.max(1.2, rowPitch.rowHeight + 0.7));

  const x1Base = padX + 18;
  const betaRad = (rowPitch.tiltDeg * Math.PI) / 180;
  const Lpx = rowPitch.moduleLengthM * scale;
  const x1Top = x1Base + Lpx * Math.cos(betaRad);
  const y1Top = groundY - Lpx * Math.sin(betaRad);

  const pitchPx = rowPitch.pitchM * scale;
  const x2Base = x1Base + pitchPx;
  const x2Top = x2Base + Lpx * Math.cos(betaRad);
  const y2Top = groundY - Lpx * Math.sin(betaRad);

  // Ground line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX - 8, groundY);
  ctx.lineTo(w - padX + 8, groundY);
  ctx.stroke();

  // Winter sun grazing ray (from upper-left grazing top of Row 1 down to exact foot of Row 2!)
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 4]);
  const dx = x2Base - x1Top;
  const dy = groundY - y1Top;
  const rayStartX = x1Top - dx * 0.45;
  const rayStartY = y1Top - dy * 0.45;
  ctx.beginPath();
  ctx.moveTo(rayStartX, Math.max(12, rayStartY));
  ctx.lineTo(x1Top, y1Top);
  ctx.lineTo(x2Base, groundY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Shaded ground zone behind Row 1
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(x1Base, groundY, Math.max(0, x2Base - x1Base), 5);

  // Draw Row 1 & Row 2 collectors + mounting stands
  for (const [xb, xt, yt, lbl] of [
    [x1Base, x1Top, y1Top, 'الصف 1'],
    [x2Base, x2Top, y2Top, 'الصف 2']
  ]) {
    // Support leg
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo((xb + xt) * 0.5, groundY);
    ctx.lineTo((xb + xt) * 0.5, (groundY + yt) * 0.5);
    ctx.stroke();

    // Panel body
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(xb, groundY - 2);
    ctx.lineTo(xt, yt);
    ctx.stroke();
    ctx.lineCap = 'butt';

    ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(lbl, (xb + xt) * 0.5, yt - 8);
  }

  // Dimension arrow for Safe Row Pitch D
  const dimY = groundY + 18;
  ctx.strokeStyle = '#d98245';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x1Base, dimY);
  ctx.lineTo(x2Base, dimY);
  ctx.stroke();
  for (const ex of [x1Base, x2Base]) {
    ctx.beginPath();
    ctx.moveTo(ex, dimY - 4);
    ctx.lineTo(ex, dimY + 4);
    ctx.stroke();
  }

  ctx.font = '700 10.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ebb072';
  ctx.textAlign = 'center';
  ctx.fillText(`D = ${rowPitch.pitchM.toFixed(2)} m  (GCR ${rowPitch.gcrPct.toFixed(0)}%)`, (x1Base + x2Base) * 0.5, dimY - 5);

  // Header telemetry
  ctx.textAlign = 'left';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText(`α_winter = ${rowPitch.alphaWinterDeg.toFixed(1)}°   |   β = ${rowPitch.tiltDeg.toFixed(0)}°`, 12, 16);
}

/**
 * Draws the 25-Year Cumulative Cashflow & Break-Even Curve with LCOE & IRR summary.
 */
export function drawCashflow25YrChart(canvas, sizingRes) {
  if (!canvas || !sizingRes?.cashflow25Yr?.length) return;
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pts = sizingRes.cashflow25Yr;
  const pad = { top: 24, right: 16, bottom: 26, left: 52 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  let minVal = 0;
  let maxVal = 1000;
  for (const p of pts) {
    if (p.cumulativeUsd < minVal) minVal = p.cumulativeUsd;
    if (p.cumulativeUsd > maxVal) maxVal = p.cumulativeUsd;
  }
  const range = Math.max(1000, maxVal - minVal);
  const xOf = (yr) => pad.left + (clamp(yr, 0, 25) / 25) * plotW;
  const yOf = (val) => pad.top + plotH * (1 - (val - minVal) / range);

  const zeroY = yOf(0);

  // Grid & Zero Break-Even line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, gy);
    ctx.lineTo(w - pad.right, gy);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Negative & Positive fills around zero line
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, 'rgba(34, 197, 94, 0.34)');
  grad.addColorStop(clamp((zeroY - pad.top) / Math.max(1, plotH), 0.05, 0.95), 'rgba(34, 197, 94, 0.05)');
  grad.addColorStop(clamp((zeroY - pad.top) / Math.max(1, plotH) + 0.01, 0.06, 0.96), 'rgba(239, 68, 68, 0.12)');
  grad.addColorStop(1, 'rgba(239, 68, 68, 0.32)');

  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xOf(p.year);
    const y = yOf(p.cumulativeUsd);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xOf(25), zeroY);
  ctx.lineTo(xOf(0), zeroY);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Main Cashflow Stroke
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xOf(p.year);
    const y = yOf(p.cumulativeUsd);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Break-Even Point Marker
  if (sizingRes.paybackYears > 0 && sizingRes.paybackYears <= 25) {
    const bx = xOf(sizingRes.paybackYears);
    ctx.fillStyle = '#ebb072';
    ctx.beginPath();
    ctx.arc(bx, zeroY, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = bx > w * 0.65 ? 'right' : 'left';
    ctx.fillText(`Break-Even ${sizingRes.paybackYears.toFixed(1)}y`, bx > w * 0.65 ? bx - 7 : bx + 7, zeroY - 7);
  }

  // Axis Labels
  const fmtMoney = (v) => {
    const abs = Math.abs(v);
    const sgn = v < 0 ? '-' : '+';
    return abs >= 1000 ? `${sgn}$${(abs / 1000).toFixed(0)}k` : `${sgn}$${Math.round(abs)}`;
  };
  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText(fmtMoney(maxVal), pad.left - 5, pad.top + 8);
  ctx.fillText('$0', pad.left - 5, zeroY + 3);
  ctx.fillText(fmtMoney(minVal), pad.left - 5, pad.top + plotH);

  ctx.textAlign = 'center';
  for (const yr of [0, 5, 10, 15, 20, 25]) {
    ctx.fillText(`${yr}y`, xOf(yr), h - 8);
  }

  // Top summary header
  ctx.textAlign = 'left';
  ctx.font = '600 9.8px "JetBrains Mono", monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`LCOE $${(sizingRes.lcoeUsdKwh || 0).toFixed(3)}/kWh`, pad.left + 4, 15);
  ctx.fillStyle = '#4ade80';
  ctx.fillText(`IRR ${(sizingRes.irrPct || 0).toFixed(1)}%`, pad.left + 132, 15);
}
