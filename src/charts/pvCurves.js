import { clamp } from '../physics/solar.js';

function prepCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(300, rect.width || canvas.width || 400);
  const cssH = Math.max(175, rect.height || canvas.height || 200);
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
 * Renders live dual-axis Photovoltaic I–V (Current vs Voltage) and P–V (Power vs Voltage)
 * characteristic curves with:
 * - Dashed ideal unshaded reference curves
 * - Real staircase I–V & double-peak P–V curves under partial shading
 * - Glowing Global MPP dot (V_mp, I_mp, P_max)
 * - Warning Local Peak marker when shading splits the P–V curve
 */
export function drawPvIvPvChart(canvas, pvActual, pvIdeal) {
  if (!canvas || !pvActual) return;
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 26, right: 42, bottom: 26, left: 40 };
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

  const maxV = Math.max(46, (pvIdeal?.vOc || 42) * 1.08);
  const maxI = Math.max(14, (pvIdeal?.iSc || 13) * 1.15);
  const maxP = Math.max(440, (pvIdeal?.pDc || 400) * 1.15);

  const xOf = (v) => pad.left + (clamp(v, 0, maxV) / maxV) * plotW;
  const yOfI = (i) => pad.top + plotH * (1 - clamp(i / maxI, 0, 1));
  const yOfP = (p) => pad.top + plotH * (1 - clamp(p / maxP, 0, 1));

  // Ideal reference dashed curves (so professor immediately sees Voc left-shift or Isc/staircase drop!)
  if (pvIdeal?.ivCurve?.length > 1) {
    ctx.setLineDash([4, 4]);
    // Ideal I-V
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    pvIdeal.ivCurve.forEach((pt, idx) => {
      const x = xOf(pt.v);
      const y = yOfI(pt.i);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Ideal P-V
    ctx.strokeStyle = 'rgba(217, 130, 69, 0.36)';
    ctx.beginPath();
    pvIdeal.ivCurve.forEach((pt, idx) => {
      const x = xOf(pt.v);
      const y = yOfP(pt.p);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const curve = pvActual.ivCurve || [];
  if (curve.length > 1) {
    // Filled P-V area
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = xOf(pt.v);
      const y = yOfP(pt.p);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(curve[curve.length - 1].v), pad.top + plotH);
    ctx.lineTo(xOf(curve[0].v), pad.top + plotH);
    ctx.closePath();
    const pGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    pGrad.addColorStop(0, 'rgba(217, 130, 69, 0.34)');
    pGrad.addColorStop(1, 'rgba(217, 130, 69, 0.02)');
    ctx.fillStyle = pGrad;
    ctx.fill();

    // Actual P-V curve (Burnished Copper / Gold)
    ctx.strokeStyle = '#d98245';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = xOf(pt.v);
      const y = yOfP(pt.p);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Actual I-V curve (Crisp Sky Blue)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = xOf(pt.v);
      const y = yOfI(pt.i);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // Global MPP Marker on both P-V and I-V
  if (pvActual.pDc > 2) {
    const mx = xOf(pvActual.vMp);
    const myP = yOfP(pvActual.pDc);
    const myI = yOfI(pvActual.iMp);

    // Vertical guide line at V_mp
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, pad.top);
    ctx.lineTo(mx, pad.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // P_max dot
    ctx.fillStyle = '#ebb072';
    ctx.beginPath();
    ctx.arc(mx, myP, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // I_mp dot
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(mx, myI, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Label MPP
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = mx > w * 0.65 ? 'right' : 'left';
    const lx = mx > w * 0.65 ? mx - 7 : mx + 7;
    ctx.fillText(`MPP ${pvActual.pDc.toFixed(0)}W`, lx, Math.max(pad.top + 11, myP - 6));
  }

  // Secondary Local Peak marker if partial shading caused multi-peak!
  if (pvActual.hasMultiPeak && pvActual.localPeak) {
    const lpx = xOf(pvActual.localPeak.v);
    const lpy = yOfP(pvActual.localPeak.p);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(lpx, lpy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fca5a5';
    ctx.textAlign = 'center';
    ctx.fillText(`Local ${pvActual.localPeak.p.toFixed(0)}W`, lpx, Math.max(pad.top + 11, lpy - 8));
  }

  // Axes ticks
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.textAlign = 'right';
  ctx.fillText(`${maxI.toFixed(0)}A`, pad.left - 5, pad.top + 8);
  ctx.fillText(`${(maxI * 0.5).toFixed(0)}A`, pad.left - 5, pad.top + plotH * 0.5);
  ctx.fillText('0A', pad.left - 5, pad.top + plotH);

  ctx.fillStyle = '#d98245';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(maxP)}W`, w - pad.right + 5, pad.top + 8);
  ctx.fillText(`${Math.round(maxP * 0.5)}W`, w - pad.right + 5, pad.top + plotH * 0.5);
  ctx.fillText('0W', w - pad.right + 5, pad.top + plotH);

  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const vVal = maxV * frac;
    ctx.fillText(`${vVal.toFixed(0)}V`, xOf(vVal), h - 8);
  }

  // Legend
  ctx.textAlign = 'left';
  ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('— منحنى I–V (التيار)', pad.left + 4, 15);
  ctx.fillStyle = '#ebb072';
  ctx.fillText('— منحنى P–V (القدرة)', pad.left + 118, 15);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('--- مرجعي', pad.left + 236, 15);
}
