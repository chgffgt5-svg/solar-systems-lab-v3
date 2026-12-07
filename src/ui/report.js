import { drawDailyYieldChart, drawAshraeChart } from '../charts/charts.js';
import { formatHoursToClock } from '../physics/solar.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderLabReport(containerEl, { state, irr, twin, daily, sunEvents }) {
  if (!containerEl) return;

  // Render crisp offscreen chart snapshots
  const yieldCanvas = document.createElement('canvas');
  yieldCanvas.width = 560;
  yieldCanvas.height = 240;
  drawDailyYieldChart(yieldCanvas, daily, state.civilHour);
  const yieldImg = yieldCanvas.toDataURL('image/png');

  const ashraeCanvas = document.createElement('canvas');
  ashraeCanvas.width = 560;
  ashraeCanvas.height = 240;
  drawAshraeChart(ashraeCanvas, twin);
  const ashraeImg = ashraeCanvas.toDataURL('image/png');

  const meta = state.reportMeta;
  const hasTitle = meta.title.trim().length > 0;
  const hasResearcher = meta.researcher.trim().length > 0;
  const hasNotes = meta.notes.trim().length > 0;

  const hemiLabel = state.lat >= 0 ? 'نصف الكرة الشمالي (توجيه جنوباً 180°)' : 'نصف الكرة الجنوبي (توجيه شمالاً 0°)';
  const activeFaults = [];
  if (state.faults.pumpFail) activeFaults.push('توقف المضخة / غليان');
  if (state.faults.uConfig) activeFaults.push('توصيل U غير متوازن');
  if (state.faults.dust) activeFaults.push('تراكم الغبار على الزجاج');
  if (state.faults.blockedTube) activeFaults.push(`انسداد الأنبوب #${state.faults.blockedIndex + 1}`);

  containerEl.innerHTML = `
    <div class="report-preview-box">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px">
        <div>
          <h2>تقرير التوأم الرقمي — أداء المجمّع الحراري السطحي</h2>
          <div class="${hasTitle ? '' : 'is-empty-optional'}" style="font-weight:600;color:#b45309">${escapeHtml(meta.title)}</div>
          <div class="${hasResearcher ? '' : 'is-empty-optional'}" style="font-size:0.8rem;color:#334155">إعداد: ${escapeHtml(meta.researcher)}</div>
        </div>
        <div style="text-align:left;font-size:0.78rem;color:#475569" class="mono">
          <div>${new Date().toLocaleDateString('en-GB')}</div>
          <div>${formatHoursToClock(state.civilHour)} Local</div>
        </div>
      </div>

      <h3>1. المعطيات الفلكية والموقع الجغرافي</h3>
      <table class="report-table">
        <tr>
          <th>خط العرض / خط الطول</th>
          <td class="mono">${state.lat.toFixed(3)}°, ${state.lon.toFixed(3)}°</td>
          <th>النطاق الجغرافي</th>
          <td>${hemiLabel}</td>
        </tr>
        <tr>
          <th>زاوية الميل / السمت للمجمّع</th>
          <td class="mono">${state.tiltDeg.toFixed(1)}° / ${Math.round(state.azimuthDeg)}°</td>
          <th>الشروق / الغروب / الزوال</th>
          <td class="mono">${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)} / ${formatHoursToClock(sunEvents.noonCivil)}</td>
        </tr>
      </table>

      <h3>2. القراءات الحرارية اللحظية واليومية (Hottel–Whillier–Bliss & ASHRAE 93)</h3>
      <table class="report-table">
        <tr>
          <th>الإشعاع الساقط (G<sub>T</sub>)</th>
          <td class="mono">${Math.round(twin.actual.gtTotal)} W/m²</td>
          <th>حرارة الخروج (T<sub>out</sub>)</th>
          <td class="mono">${twin.actual.tOutlet.toFixed(1)} °C</td>
        </tr>
        <tr>
          <th>القدرة الحرارية المفيدة (Q<sub>u</sub>)</th>
          <td class="mono">${Math.round(twin.actual.qUseful)} W</td>
          <th>الكفاءة اللحظية (η)</th>
          <td class="mono">${(twin.actual.efficiency * 100).toFixed(1)} %</td>
        </tr>
        <tr>
          <th>الطاقة اليومية المتوقعة</th>
          <td class="mono">${daily.dailyEnergyKwh.toFixed(2)} kWh/day</td>
          <th>ذروة القدرة / ذروة الحرارة</th>
          <td class="mono">${Math.round(daily.peakPowerW)} W / ${daily.peakTempC.toFixed(1)} °C</td>
        </tr>
        <tr>
          <th>معامل الفقد الكلي (U<sub>L</sub>) وسرعة الرياح</th>
          <td class="mono">${twin.actual.ul.toFixed(2)} W/m²·K | ${state.params.windSpeed.toFixed(1)} m/s</td>
          <th>مؤشر صحة التوأم الرقمي</th>
          <td class="mono">${twin.health}% (${activeFaults.length ? activeFaults.join('، ') : 'وضع قياسي سليم'})</td>
        </tr>
      </table>

      <h3>3. التشخيص الهندسي والتوصية</h3>
      <p style="margin:4px 0 10px;font-size:0.8rem">
        <strong>${twin.alerts[0].title}:</strong> ${twin.alerts[0].cause} — <em>التوصية:</em> ${twin.alerts[0].action}
      </p>

      <div class="${hasNotes ? '' : 'is-empty-optional'}" style="margin-bottom:10px;padding:8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px">
        <strong>ملاحظات مخبرية:</strong> ${escapeHtml(meta.notes)}
      </div>

      <h3>4. المنحنيات البيانية القياسية</h3>
      <div class="report-charts-grid">
        <div>
          <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px">منحنى الإنتاج الحراري اليومي (24 ساعة)</div>
          <img src="${yieldImg}" alt="Daily Yield Chart" />
        </div>
        <div>
          <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px">منحنى الكفاءة القياسي ASHRAE 93 (التوأم المثالي مقابل الحالي)</div>
          <img src="${ashraeImg}" alt="ASHRAE 93 Chart" />
        </div>
      </div>
    </div>
  `;
}
