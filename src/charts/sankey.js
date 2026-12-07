/**
 * Renders the Live Energy Balance Sankey bar & numerical breakdown inside a container element.
 */
export function renderEnergySankey(containerEl, perf) {
  if (!containerEl) return;
  const qInc = Math.max(1, perf.qInc);
  const pctUseful = (perf.qUseful / qInc) * 100;
  const pctOpt = (perf.qOpticalLoss / qInc) * 100;
  const pctTop = (perf.qTopLoss / qInc) * 100;
  const pctBack = (perf.qBackLoss / qInc) * 100;

  if (perf.qInc < 5) {
    containerEl.innerHTML = `<div style="font-size:0.78rem;color:var(--ink-muted)">لا يوجد إشعاع ساقط حالياً (وضع ليلي أو إظلام)</div>`;
    return;
  }

  containerEl.innerHTML = `
    <div class="sankey-bar" aria-label="ميزان الطاقة الحراري">
      <div class="sankey-seg" style="width:${pctUseful.toFixed(1)}%;background:#d98245" title="طاقة مفيدة Qu"></div>
      <div class="sankey-seg" style="width:${pctOpt.toFixed(1)}%;background:#94a3b8" title="فقد بصري/غبار"></div>
      <div class="sankey-seg" style="width:${pctTop.toFixed(1)}%;background:#38bdf8" title="فقد علوي بالرياح Ut"></div>
      <div class="sankey-seg" style="width:${pctBack.toFixed(1)}%;background:#475569" title="فقد خلفي Ub"></div>
    </div>
    <div class="sankey-legend">
      <div class="sankey-row"><span><span class="dot" style="background:#d98245"></span>طاقة مفيدة (Q<sub>u</sub>)</span><span class="num">${Math.round(perf.qUseful)} W (${pctUseful.toFixed(0)}%)</span></div>
      <div class="sankey-row"><span><span class="dot" style="background:#94a3b8"></span>فقد بصري/غبار</span><span class="num">${Math.round(perf.qOpticalLoss)} W (${pctOpt.toFixed(0)}%)</span></div>
      <div class="sankey-row"><span><span class="dot" style="background:#38bdf8"></span>فقد علوي/رياح (U<sub>t</sub>)</span><span class="num">${Math.round(perf.qTopLoss)} W (${pctTop.toFixed(0)}%)</span></div>
      <div class="sankey-row"><span><span class="dot" style="background:#475569"></span>فقد خلفي (U<sub>b</sub>)</span><span class="num">${Math.round(perf.qBackLoss)} W (${pctBack.toFixed(0)}%)</span></div>
    </div>
  `;
}
