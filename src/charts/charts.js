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
