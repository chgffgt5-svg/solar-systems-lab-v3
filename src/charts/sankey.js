/**
 * Renders the Live Energy Balance Sankey bar & numerical breakdown for any of the 3 solar systems:
 * - 'flatplate'   : Useful Thermal (Qu) | Optical/Dust | Top Wind Loss (Ut) | Back Loss (Ub)
 * - 'concentrator': Useful HTF (Qu) | Mirror Reflection Loss | Defocus/Intercept Spillage | Receiver Thermal Loss
 * - 'pv'          : Useful AC Power | Optical/Soiling | Shading Mismatch | Silicon Heat Loss | Inverter Loss
 */
export function renderEnergySankey(containerEl, perf, systemId = 'flatplate') {
  if (!containerEl || !perf) return;

  let qInc = 0;
  let segments = [];

  if (systemId === 'concentrator') {
    qInc = Math.max(0, perf.qIncident || 0);
    segments = [
      { label: 'حرارة الزيت المفيدة (Q<sub>u</sub>)', val: perf.qUseful || 0, color: '#d98245' },
      { label: 'فقد انعكاس المرآة', val: perf.qMirrorLoss || 0, color: '#94a3b8' },
      { label: 'ضياع بؤري / انحراف تتبّع', val: perf.qInterceptSpillage || 0, color: '#f59e0b' },
      { label: 'فقد حراري من الأنبوب/الزجاج', val: perf.qThermalLoss || 0, color: '#38bdf8' }
    ];
  } else if (systemId === 'pv') {
    qInc = Math.max(0, perf.qIncident || 0);
    segments = [
      { label: 'كهرباء AC مفيدة (P<sub>ac</sub>)', val: perf.pAc || 0, color: '#22c55e' },
      { label: 'فقد بصري/غبار', val: perf.qOpticalLoss || 0, color: '#94a3b8' },
      { label: 'فقد تظليل وعدم توافق', val: perf.qShadingLoss || 0, color: '#ef4444' },
      { label: 'تحوّل حراري بالسيليكون', val: perf.qHeatLoss || 0, color: '#d98245' },
      { label: 'فقد الإنفرتر (MPPT)', val: perf.qInverterLoss || 0, color: '#475569' }
    ];
  } else {
    qInc = Math.max(0, perf.qInc || 0);
    segments = [
      { label: 'طاقة مفيدة (Q<sub>u</sub>)', val: perf.qUseful || 0, color: '#d98245' },
      { label: 'فقد بصري/غبار', val: perf.qOpticalLoss || 0, color: '#94a3b8' },
      { label: 'فقد علوي/رياح (U<sub>t</sub>)', val: perf.qTopLoss || 0, color: '#38bdf8' },
      { label: 'فقد خلفي (U<sub>b</sub>)', val: perf.qBackLoss || 0, color: '#475569' }
    ];
  }

  if (qInc < 5) {
    containerEl.innerHTML = `<div style="font-size:0.78rem;color:var(--ink-muted)">لا يوجد إشعاع ساقط حالياً (وضع ليلي أو إظلام)</div>`;
    return;
  }

  const barHtml = segments
    .map((s) => {
      const pct = Math.max(0, (s.val / qInc) * 100);
      return `<div class="sankey-seg" style="width:${pct.toFixed(1)}%;background:${s.color}" title="${Math.round(s.val)} W"></div>`;
    })
    .join('');

  const legendHtml = segments
    .map((s) => {
      const pct = Math.max(0, (s.val / qInc) * 100);
      return `<div class="sankey-row"><span><span class="dot" style="background:${s.color}"></span>${s.label}</span><span class="num">${Math.round(s.val)} W (${pct.toFixed(0)}%)</span></div>`;
    })
    .join('');

  containerEl.innerHTML = `
    <div class="sankey-bar" aria-label="ميزان الطاقة">${barHtml}</div>
    <div class="sankey-legend">${legendHtml}</div>
  `;
}
