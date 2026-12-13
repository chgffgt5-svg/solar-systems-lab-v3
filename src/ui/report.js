import {
  drawDailyYieldChart,
  drawAshraeChart,
  drawSystemDailyChart,
  drawPtcEfficiencyChart
} from '../charts/charts.js';
import { drawPvIvPvChart } from '../charts/pvCurves.js';
import { formatHoursToClock } from '../physics/solar.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderLabReport(containerEl, { state, irr, twin, daily, sunEvents, ptcEval, ptcDaily, pvEval, pvDaily, compareMetrics }) {
  if (!containerEl) return;

  const sys = state.activeSystem || 'flatplate';
  const c1 = document.createElement('canvas');
  c1.width = 560;
  c1.height = 240;
  const c2 = document.createElement('canvas');
  c2.width = 560;
  c2.height = 240;

  let reportTitle = 'تقرير تحليل أداء المجمّع الحراري المسطّح (FPC)';
  let chart1Title = 'منحنى الإنتاج الحراري اليومي (24 ساعة)';
  let chart2Title = 'منحنى الكفاءة القياسي ASHRAE 93';
  let kpiRowsHtml = '';
  let diagText = '';

  if (sys === 'concentrator' && ptcEval && ptcDaily) {
    reportTitle = 'تقرير تحليل أداء المجمّع الشمسي المركّز (Parabolic Trough — PTC)';
    chart1Title = 'منحنى الإنتاج اليومي للمركّز (24 ساعة — DNI)';
    chart2Title = 'منحنى كفاءة المركّز PTC مقابل المجمّع المسطّح';
    drawSystemDailyChart(c1, {
      hours: ptcDaily.hours,
      actualW: ptcDaily.qUsefulW,
      idealW: ptcDaily.qIdealW,
      irrArr: ptcDaily.dniArr
    }, state.civilHour, { accent: '#f59e0b', labelActual: 'قدرة المركّز Q_u', labelIrr: 'الإشعاع المباشر DNI' });
    drawPtcEfficiencyChart(c2, ptcEval.actual, ptcEval.ideal);

    const a = ptcEval.actual;
    kpiRowsHtml = `
      <tr><th>الإشعاع المباشر (DNI)</th><td class="mono">${Math.round(a.dniEff)} W/m²</td><th>حرارة خروج الزيت (T<sub>out</sub>)</th><td class="mono">${a.tOut.toFixed(1)} °C</td></tr>
      <tr><th>القدرة الحرارية المفيدة (Q<sub>u</sub>)</th><td class="mono">${Math.round(a.qUseful)} W</td><th>الكفاءة وعامل الالتقاط (η / γ)</th><td class="mono">${(a.eta * 100).toFixed(1)}% / ${(a.gamma * 100).toFixed(0)}%</td></tr>
      <tr><th>الطاقة اليومية المتوقعة</th><td class="mono">${ptcDaily.totalKwh.toFixed(2)} kWh/day</td><th>نسبة التركيز (C) / زاوية التتبّع</th><td class="mono">${a.concentrationRatio.toFixed(1)}× / ${a.appliedTrackingDeg.toFixed(1)}°</td></tr>
      <tr><th>حرارة الغلاف الزجاجي (HCE)</th><td class="mono">${a.tGlassEnvelope.toFixed(1)} °C</td><th>معامل الفقد U<sub>L</sub></th><td class="mono">${a.ulReceiver.toFixed(1)} W/m²·K</td></tr>
    `;
    diagText = ptcEval.alerts.length
      ? `<strong>${ptcEval.alerts[0].title}:</strong> ${ptcEval.alerts[0].detail}`
      : '<strong>وضع قياسي سليم:</strong> التتبّع الشمسي متمركز بدقة (γ ≈ 97%) والتفريغ الزجاجي سليم.';
  } else if (sys === 'pv' && pvEval && pvDaily) {
    reportTitle = 'تقرير تحليل أداء النظام الكهروضوئي (60-Cell PV System)';
    chart1Title = 'منحنيات الخواص الكهربائية الحية (I–V و P–V مع MPP)';
    chart2Title = 'منحنى الإنتاج الكهربائي اليومي (24 ساعة)';
    drawPvIvPvChart(c1, pvEval.actual, pvEval.ideal);
    drawSystemDailyChart(c2, {
      hours: pvDaily.hours,
      actualW: pvDaily.pAcW,
      idealW: pvDaily.pIdealW,
      irrArr: pvDaily.gtArr
    }, state.civilHour, { accent: '#22c55e', fill: 'rgba(34,197,94,0.25)', labelActual: 'قدرة الخرج P_ac', labelIrr: 'الإشعاع G_T' });

    const a = pvEval.actual;
    kpiRowsHtml = `
      <tr><th>الإشعاع الفعّال (G<sub>eff</sub>)</th><td class="mono">${Math.round(a.gEff)} W/m²</td><th>حرارة الخلايا (T<sub>cell</sub>)</th><td class="mono">${a.tCellNominal.toFixed(1)} °C</td></tr>
      <tr><th>القدرة الكهربائية الصافية (P<sub>ac</sub>)</th><td class="mono">${Math.round(a.pAc)} W</td><th>كفاءة التحويل وعامل الملء (η / FF)</th><td class="mono">${(a.etaAc * 100).toFixed(1)}% / ${(a.fillFactor * 100).toFixed(0)}%</td></tr>
      <tr><th>نقطة القدرة العظمى (V<sub>mp</sub> / I<sub>mp</sub>)</th><td class="mono">${a.vMp.toFixed(1)} V / ${a.iMp.toFixed(2)} A</td><th>V<sub>oc</sub> / I<sub>sc</sub></th><td class="mono">${a.vOc.toFixed(1)} V / ${a.iSc.toFixed(2)} A</td></tr>
      <tr><th>الطاقة الكهربائية اليومية</th><td class="mono">${pvDaily.totalKwh.toFixed(2)} kWh/day</td><th>الخلايا المظلّلة / البقعة الساخنة</th><td class="mono">${a.shadedCount} خلية ${a.hasBypassFailHotspot ? '(Hot-Spot حرج!)' : ''}</td></tr>
    `;
    diagText = pvEval.alerts.length
      ? `<strong>${pvEval.alerts[0].title}:</strong> ${pvEval.alerts[0].detail}`
      : '<strong>وضع قياسي سليم:</strong> اللوح يعمل بنقطة القدرة العظمى (MPP) دون تظليل أو بقع ساخنة.';
  } else {
    drawDailyYieldChart(c1, daily, state.civilHour);
    drawAshraeChart(c2, twin);
    const activeFaults = [];
    if (state.faults.pumpFail) activeFaults.push('توقف المضخة / غليان');
    if (state.faults.uConfig) activeFaults.push('توصيل U غير متوازن');
    if (state.faults.dust) activeFaults.push('تراكم الغبار على الزجاج');
    if (state.faults.blockedTube) activeFaults.push(`انسداد الأنبوب #${state.faults.blockedIndex + 1}`);
    kpiRowsHtml = `
      <tr><th>الإشعاع الساقط (G<sub>T</sub>)</th><td class="mono">${Math.round(twin.actual.gtTotal)} W/m²</td><th>حرارة الخروج (T<sub>out</sub>)</th><td class="mono">${twin.actual.tOutlet.toFixed(1)} °C</td></tr>
      <tr><th>القدرة الحرارية المفيدة (Q<sub>u</sub>)</th><td class="mono">${Math.round(twin.actual.qUseful)} W</td><th>الكفاءة اللحظية (η)</th><td class="mono">${(twin.actual.efficiency * 100).toFixed(1)} %</td></tr>
      <tr><th>الطاقة اليومية المتوقعة</th><td class="mono">${daily.dailyEnergyKwh.toFixed(2)} kWh/day</td><th>ذروة القدرة / ذروة الحرارة</th><td class="mono">${Math.round(daily.peakPowerW)} W / ${daily.peakTempC.toFixed(1)} °C</td></tr>
      <tr><th>معامل الفقد الكلي (U<sub>L</sub>) والرياح</th><td class="mono">${twin.actual.ul.toFixed(2)} W/m²·K | ${state.params.windSpeed.toFixed(1)} m/s</td><th>مؤشر صحة المجمّع</th><td class="mono">${twin.health}% (${activeFaults.length ? activeFaults.join('، ') : 'سليم'})</td></tr>
    `;
    diagText = `<strong>${twin.alerts[0].title}:</strong> ${twin.alerts[0].cause} — <em>التوصية:</em> ${twin.alerts[0].action}`;
  }

  const img1 = c1.toDataURL('image/png');
  const img2 = c2.toDataURL('image/png');

  const meta = state.reportMeta;
  const hasTitle = meta.title.trim().length > 0;
  const hasResearcher = meta.researcher.trim().length > 0;
  const hasNotes = meta.notes.trim().length > 0;
  const hemiLabel = state.lat >= 0 ? 'نصف الكرة الشمالي (توجيه جنوباً 180°)' : 'نصف الكرة الجنوبي (توجيه شمالاً 0°)';

  const compareHtml = compareMetrics
    ? `
      <h3>5. ملخص المقارنة الموحّدة بين الأنظمة الثلاثة في نفس الظروف</h3>
      <table class="report-table">
        <tr><th>النظام</th><th>القدرة اللحظية</th><th>الإنتاج النوعي</th><th>الكفاءة (η)</th><th>حرارة التشغيل</th></tr>
        <tr><td>المجمّع المسطّح (FPC)</td><td class="mono">${Math.round(compareMetrics.fpc.powerW)} W</td><td class="mono">${Math.round(compareMetrics.fpc.powerPerM2)} W/m²</td><td class="mono">${compareMetrics.fpc.etaPct.toFixed(1)}%</td><td class="mono">${compareMetrics.fpc.tempC.toFixed(1)} °C</td></tr>
        <tr><td>المجمّع المركّز (PTC)</td><td class="mono">${Math.round(compareMetrics.ptc.powerW)} W</td><td class="mono">${Math.round(compareMetrics.ptc.powerPerM2)} W/m²</td><td class="mono">${compareMetrics.ptc.etaPct.toFixed(1)}%</td><td class="mono">${compareMetrics.ptc.tempC.toFixed(0)} °C</td></tr>
        <tr><td>النظام الكهروضوئي (PV)</td><td class="mono">${Math.round(compareMetrics.pv.powerW)} W</td><td class="mono">${Math.round(compareMetrics.pv.powerPerM2)} W/m²</td><td class="mono">${compareMetrics.pv.etaPct.toFixed(1)}%</td><td class="mono">${compareMetrics.pv.tempC.toFixed(1)} °C</td></tr>
      </table>`
    : '';

  containerEl.innerHTML = `
    <div class="report-preview-box">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px">
        <div>
          <h2>${reportTitle}</h2>
          <div class="${hasTitle ? '' : 'is-empty-optional'}" style="font-weight:600;color:#b45309">${escapeHtml(meta.title)}</div>
          <div class="${hasResearcher ? '' : 'is-empty-optional'}" style="font-size:0.8rem;color:#334155">إعداد: ${escapeHtml(meta.researcher)}</div>
        </div>
        <div style="text-align:left;font-size:0.78rem;color:#475569" class="mono">
          <div>${new Date().toLocaleDateString('en-GB')}</div>
          <div>${formatHoursToClock(state.civilHour)} Local</div>
        </div>
      </div>

      ${(() => {
        const rep = compareMetrics?._v8Report || {};
        const layout = rep.roofLayout || null;
        const sizing = rep.sizingRes || null;
        const maint = rep.maintRes || null;
        const rad = rep.radiationMeta || null;
        const bench = state.benchmark?.result || null;
        const locSrc = state.locationSource || 'افتراض';
        const timeSrc = state.timeSource || 'افتراض';
        const obsRows = layout?.obstacleReports || [];

        const obsTableHtml = obsRows.length > 0
          ? `<table class="report-table" style="margin-top:6px">
              <tr><th>العائق</th><th>الجهة</th><th>الارتفاع (م)</th><th>البعد (م)</th><th>عمق الظل الشتوي</th><th>المصدر</th></tr>
              ${obsRows.map((o) => `<tr>
                <td>${escapeHtml(o.label)}</td>
                <td>${o.sideAr} (${Math.round(o.azDeg)}°)</td>
                <td class="mono">${o.heightM.toFixed(1)}</td>
                <td class="mono">${o.distM.toFixed(1)}</td>
                <td class="mono">${o.encroachM.toFixed(1)} م</td>
                <td><strong>${escapeHtml(o.source)}</strong></td>
              </tr>`).join('')}
            </table>`
          : `<p style="margin:4px 0 8px;font-size:0.78rem;color:#0f766e"><strong>الحالة (أ):</strong> سطح مكشوف — لا توجد عوائق مجاورة (الارتداد = 0 م).</p>`;

        const activeScen = layout
          ? (!layout.hasObstacle ? layout.caseA : (state.selectedLayoutOption === 'option2' ? layout.caseB?.option2 : layout.caseB?.option1))
          : null;

        const radHtml = rad ? `
          <tr>
            <th>الإشعاع الشمسي السنوي (${escapeHtml(rad.dataTag || 'تقدير')})</th>
            <td class="mono">GHI: ${rad.annualGhiKwhM2} | DNI: ${rad.annualDniKwhM2} kWh/m²/yr (${rad.pshDay?.toFixed(2)} h/d)</td>
            <th>مصدر البيانات المناخية</th>
            <td>${escapeHtml(rad.source || 'تقدير فلكي')} (${escapeHtml(rad.sourceDate || '—')})</td>
          </tr>` : '';

        const benchRowHtml = bench?.winner ? `
          <tr>
            <th>تقييم المنشأة والنظام الأنسب</th>
            <td>${escapeHtml(bench.facilityLabel)} — ${escapeHtml(bench.energyNeedLabel)}</td>
            <th>الترشيح المعتمد (تقدير أولي)</th>
            <td><strong>${escapeHtml(bench.winner.nameAr)}</strong> (${bench.winner.score}/100)</td>
          </tr>` : '';

        const layoutHtml = layout && activeScen ? `
          <h3>2. بيانات السطح والعوائق والتوزيع الهندسي (${layout.caseMode === 'B' ? 'الحالة ب: بوجود عوائق' : 'الحالة أ: بلا عوائق'})</h3>
          <table class="report-table">
            <tr>
              <th>الموقع / المصدر</th>
              <td>${escapeHtml(state.gpsLabel || 'موقع مخصص')} (${escapeHtml(locSrc)})</td>
              <th>مصدر التوقيت</th>
              <td>${escapeHtml(timeSrc)} (يوم ${state.dayOfYear})</td>
            </tr>
            ${radHtml}
            ${benchRowHtml}
            <tr>
              <th>مساحة السطح الكلية (${escapeHtml(layout.sources?.roof || 'افتراض')})</th>
              <td class="mono">${layout.roofAreaM2.toFixed(0)} m² (${layout.roofLengthM}×${layout.roofWidthM}م)</td>
              <th>المساحة المفيدة هندسياً</th>
              <td class="mono">${(state.selectedLayoutOption === 'option2' ? layout.usableAreaNoObsM2 : layout.clearUsableAreaM2).toFixed(1)} m² (بعد حواف الأمان وممر ${layout.walkwayM}م)</td>
            </tr>
            <tr>
              <th>النموذج التجاري / مسافة الصفوف / الارتداد</th>
              <td class="mono">${escapeHtml(layout.modSpec?.shortLabel || 'Jinko 440 Wp')} | D=${layout.pitchM} م | ارتداد=${(layout.arraySetbackM || 0).toFixed(1)} م</td>
              <th>التوزيع الفعلي المعتمد</th>
              <td class="mono">${activeScen.count} وحدة (${activeScen.kwp} kWp) في ${layout.rowCount} صفوف | SAF ${activeScen.safPct}%</td>
            </tr>
          </table>
          ${obsTableHtml}
          ${layout.hasObstacle && layout.caseB ? `
          <table class="report-table" style="margin-top:6px">
            <tr><th>مقارنة خيارات العائق</th><th>عدد الوحدات</th><th>القدرة (kWp)</th><th>الإنتاج (kWh/yr)</th><th>SAF</th><th>الاسترداد</th></tr>
            <tr>
              <td>خيار 1: ارتداد آمن للداخل ${state.selectedLayoutOption !== 'option2' ? '✓ (المعتمد)' : ''}</td>
              <td class="mono">${layout.caseB.option1.count}</td>
              <td class="mono">${layout.caseB.option1.kwp}</td>
              <td class="mono">${layout.caseB.option1.annualKwh.toLocaleString('en-US')}</td>
              <td class="mono">${layout.caseB.option1.safPct}%</td>
              <td class="mono">${layout.caseB.option1.paybackYr} سنة</td>
            </tr>
            <tr>
              <td>خيار 2: داخل منطقة الظل ${state.selectedLayoutOption === 'option2' ? '✓ (المعتمد)' : ''}</td>
              <td class="mono">${layout.caseB.option2.count}</td>
              <td class="mono">${layout.caseB.option2.kwp}</td>
              <td class="mono">${layout.caseB.option2.annualKwh.toLocaleString('en-US')} (-$${layout.caseB.option2.lostUsdYr})</td>
              <td class="mono">${layout.caseB.option2.safPct}%</td>
              <td class="mono">${layout.caseB.option2.paybackYr} سنة</td>
            </tr>
          </table>` : ''}
        ` : '';

        const tariffSrc = state.sizing?.tariffManual ? 'يدوي' : (bench?.tariffProfileLabel || 'مرجع تعرفة');
        const tariffVal = Number(sizing?.tariffUsd ?? state.sizing?.tariffUsd ?? 0.011);
        const sizingHtml = sizing ? `
          <h3>3. التحجيم والجدوى الاقتصادية (25 سنة) والصيانة</h3>
          <table class="report-table">
            <tr>
              <th>سعة النظام المطلوب للطلب</th>
              <td class="mono">${sizing.primaryCount} وحدة (${escapeHtml(sizing.capacityText)})</td>
              <th>مواءمة السطح المتاح</th>
              <td>${sizing.roofSync ? `${sizing.roofSync.coverageRatioPct}% تغطية (${sizing.roofSync.roofMaxUnits} وحدة بالسطح)` : 'تحجيم مستقل'}</td>
            </tr>
            <tr>
              <th>التكلفة التقديرية CAPEX</th>
              <td class="mono">$${Math.round(sizing.capexUsd).toLocaleString('en-US')}</td>
              <th>الوفر السنوي / الاسترداد (${escapeHtml(tariffSrc)})</th>
              <td class="mono">$${Math.round(sizing.annualSavingsUsd).toLocaleString('en-US')}/yr | ${escapeHtml(sizing.paybackLabel || `${sizing.paybackYears.toFixed(1)} سنة`)} (اقتصادياً: ${sizing.economicPaybackYears} سنة · تعرفة $${tariffVal.toFixed(3)})</td>
            </tr>
            <tr>
              <th>LCOE / IRR / خفض CO₂</th>
              <td class="mono">$${sizing.lcoeUsdKwh.toFixed(3)}/kWh | IRR ${sizing.irrPct.toFixed(1)}% | ${sizing.co2TonsYr.toFixed(2)} طن/سنة</td>
              <th>تقييم O&amp;M الميداني</th>
              <td>${maint ? `${escapeHtml(maint.badge)} ($${maint.monthlyLossUsd.toFixed(0)}/شهر)` : 'نظام سليم'}</td>
            </tr>
          </table>
        ` : '';

        return `${layoutHtml}${sizingHtml}`;
      })()}

      <h3>${compareMetrics?._v8Report?.roofLayout ? '4' : '1'}. المعطيات الفلكية والموقع الجغرافي</h3>
      <table class="report-table">
        <tr>
          <th>خط العرض / خط الطول</th>
          <td class="mono">${state.lat.toFixed(3)}°, ${state.lon.toFixed(3)}°</td>
          <th>النطاق الجغرافي</th>
          <td>${hemiLabel}</td>
        </tr>
        <tr>
          <th>زاوية الميل / السمت</th>
          <td class="mono">${state.tiltDeg.toFixed(1)}° / ${Math.round(state.azimuthDeg)}°</td>
          <th>الشروق / الغروب / الزوال</th>
          <td class="mono">${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)} / ${formatHoursToClock(sunEvents.noonCivil)}</td>
        </tr>
      </table>

      <h3>القراءات الفيزيائية اللحظية والتشخيص الهندسي</h3>
      <table class="report-table">${kpiRowsHtml}</table>
      <p style="margin:6px 0 10px;font-size:0.8rem">${diagText}</p>

      <div class="${hasNotes ? '' : 'is-empty-optional'}" style="margin-bottom:10px;padding:8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px">
        <strong>ملاحظات هندسية وتشغيلية:</strong> ${escapeHtml(meta.notes)}
      </div>

      <h3>المنحنيات البيانية القياسية ومقارنة الأنظمة</h3>
      <div class="report-charts-grid">
        <div>
          <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px">${chart1Title}</div>
          <img src="${img1}" alt="Chart 1" />
        </div>
        <div>
          <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px">${chart2Title}</div>
          <img src="${img2}" alt="Chart 2" />
        </div>
      </div>

      ${compareHtml}

      <h3>المصادر العلمية والمعايير المرجعية المعتمدة</h3>
      <table class="report-table" style="font-size:0.74rem">
        <tr><th>الإشعاع والمناخ</th><td>NASA POWER Climatology (0.5°×0.625°) — التحقق العالمي ±8% مقابل EU JRC PVGIS v5.3</td></tr>
        <tr><th>المواصفات التجارية</th><td>Jinko Tiger Neo (440/580 Wp) · Viessmann Vitosol 200-FM (ISO 9806) · Absolicon T160 (DNI ≥ 1,800 kWh/m²/yr)</td></tr>
        <tr><th>الأسعار والانبعاثات</th><td>IRENA Renewable Power Generation Costs (2024) · GECOL &amp; GlobalPetrolPrices (2025) · IEC 61724</td></tr>
      </table>
      <p style="margin-top:6px;font-size:0.74rem;color:#64748b">⚠ تنويه: جميع نتائج التوصية والجدوى تقدير أولي يعتمد على المعطيات والافتراضات المعلنة ولا يغني عن الدراسة الهندسية التفصيلية.</p>
    </div>
  `;
}
