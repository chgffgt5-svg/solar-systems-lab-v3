import { formatHoursToClock, dailyOptimalOrientation, annualOptimalTilt } from '../physics/solar.js';

export function buildAppShellHTML() {
  return `
    <div id="viewport-stage" class="viewport-stage" aria-label="عرض ثلاثي الأبعاد لأنظمة الطاقة الشمسية"></div>

    <!-- Top Minimal Header -->
    <header class="top-header">
      <div class="header-start">
        <button id="btn-menu" class="menu-btn" type="button" aria-label="فتح القائمة الجانبية">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <line x1="4" y1="6" x2="20" y2="6"></line>
            <line x1="4" y1="12" x2="20" y2="12"></line>
            <line x1="4" y1="18" x2="20" y2="18"></line>
          </svg>
        </button>
        <div id="brand-secret-trigger" class="brand-trigger" role="button" tabindex="0" title="منصة أنظمة الطاقة الشمسية ثلاثية الأبعاد">
          <span class="brand-title">منصة الطاقة الشمسية 3D</span>
          <span id="brand-subtitle" class="brand-sub">المجمّع الحراري المسطّح (FPC)</span>
        </div>
      </div>

      <div class="header-end">
        <button id="btn-reset-all" class="header-reset-btn" type="button" title="إعادة تعيين الكل للوضع الأصلي">
          <span>↺</span><span class="reset-label">إعادة الكل</span>
        </button>
        <button id="btn-header-gps" class="gps-chip" type="button" title="تحديث الموقع الجغرافي GPS">
          <span id="gps-dot" class="gps-dot"></span>
          <span id="gps-label" class="num">30.0°N</span>
        </button>
      </div>
    </header>

    <!-- 3-in-1 Integrated Solar System Switcher -->
    <nav id="system-switcher" class="system-switcher-bar" aria-label="التبديل بين الأنظمة الشمسية الثلاثة">
      <button id="btn-sys-flatplate" class="sys-tab active" data-sys="flatplate" type="button">مسطّح FPC</button>
      <button id="btn-sys-concentrator" class="sys-tab" data-sys="concentrator" type="button">مركّز PTC</button>
      <button id="btn-sys-pv" class="sys-tab" data-sys="pv" type="button">كهروضوئي PV</button>
      <button id="btn-sys-compare" class="sys-tab" data-action="open-compare" type="button" title="مقارنة الأنظمة الثلاثة">⊞ مقارنة</button>
    </nav>

    <!-- Floating Edge 3D Inspection & Zoom Tools -->
    <aside class="scene-tool-rail" aria-label="أدوات العرض ثلاثي الأبعاد">
      <button id="btn-tool-flir" class="tool-icon-btn" type="button" title="الكاميرا الحرارية FLIR">
        <span>🌡</span><span class="tool-label">FLIR حراري</span>
      </button>
      <button id="btn-tool-explode" class="tool-icon-btn" type="button" title="تفكيك طبقات المجسّم">
        <span>◫</span><span class="tool-label">تفكيك 3D</span>
      </button>
      <button id="btn-tool-fit-arc" class="tool-icon-btn" type="button" title="تبعيد لعرض مسار الشمس كاملاً">
        <span>☀</span><span class="tool-label">المسار الكامل</span>
      </button>
      <div class="zoom-pair">
        <button id="btn-tool-zoom-in" class="tool-icon-btn" type="button" title="تقريب الكاميرا" aria-label="تقريب الكاميرا">+</button>
        <button id="btn-tool-zoom-out" class="tool-icon-btn" type="button" title="تبعيد الكاميرا" aria-label="تبعيد الكاميرا">−</button>
      </div>
      <button id="btn-tool-probe-clear" class="tool-icon-btn" type="button" title="مسح المسبار الحراري" style="display:none">
        <span>⌖</span><span class="tool-label">إزالة المسبار</span>
      </button>
      <button id="btn-tool-reset-cam" class="tool-icon-btn" type="button" title="إعادة ضبط زاوية الكاميرا">
        <span>⟲</span><span class="tool-label">إعادة الكاميرا</span>
      </button>
    </aside>

    <!-- Explode & Glass Opacity Quick Popover -->
    <div id="popover-explode" class="scene-control-popover">
      <div class="field-group">
        <label class="field-label" for="slider-explode">
          <span>تفكيك الطبقات المعمارية</span>
          <span id="val-explode" class="num">0%</span>
        </label>
        <input id="slider-explode" type="range" min="0" max="100" step="1" value="0" />
      </div>
      <div class="field-group">
        <label class="field-label" for="slider-glass-opacity">
          <span>شفافية الزجاج / الغلاف</span>
          <span id="val-glass-opacity" class="num">22%</span>
        </label>
        <input id="slider-glass-opacity" type="range" min="5" max="45" step="1" value="22" />
      </div>
    </div>

    <!-- FLIR Split-Screen Curtain & Legend -->
    <div id="flir-legend" class="flir-legend">
      <span>واقعي 3D</span>
      <span class="ironbow-bar"></span>
      <span id="flir-range-text" class="num">20° → 55°C</span>
      <span style="color:#fbbf24;font-weight:700">FLIR</span>
    </div>
    <div id="flir-curtain-overlay" class="flir-curtain-overlay">
      <div id="flir-divider" class="flir-divider" style="left:52%">
        <div class="flir-handle" title="اسحب لمسح الحرارة">⇄</div>
      </div>
    </div>

    <!-- Touch Thermal Probe Pin -->
    <div id="thermal-probe-pin" class="thermal-probe-pin">
      <div class="probe-bubble">
        <span id="probe-temp" class="num" style="color:var(--copper-bright);font-weight:700">--°C</span>
        <span id="probe-zone" style="color:var(--ink-secondary)">--</span>
      </div>
      <div class="probe-crosshair"></div>
    </div>

    <!-- Calm Bottom Dock: Live Lab Toggle + Tray + 4 Core KPI Cards -->
    <div id="bottom-dock" class="bottom-dock">
      <div class="dock-bar-row">
        <button id="btn-toggle-livelab" class="livelab-toggle-btn" type="button">
          <span>⚡</span>
          <span id="livelab-btn-text">المختبر الحي (حساسات الهاتف)</span>
        </button>
        <div id="dock-status-pill" style="font-size:0.74rem;color:var(--ink-secondary);background:var(--bg-surface);border:1px solid var(--border-hairline);padding:6px 12px;border-radius:999px;backdrop-filter:blur(12px)">
          انقر على المجسّم لقياس حرارة أي نقطة بالمسبار
        </div>
      </div>

      <!-- Live Lab Sensor Tray (Shared Across All 3 Systems!) -->
      <section id="livelab-tray" class="livelab-tray" aria-label="المختبر الحي">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div id="livelab-tray-title" style="font-weight:700;font-size:0.86rem;color:var(--copper-bright)">
            المختبر الحي — حساسات الهاتف + راسم SCADA
          </div>
          <div class="btn-row">
            <button id="btn-livelab-compact" class="btn sm" type="button">تصغير للـ 3D</button>
            <button id="btn-livelab-sim-preset" class="btn sm" type="button">محاكاة سريعة</button>
            <button id="btn-close-livelab" class="btn sm" type="button">إخفاء ×</button>
          </div>
        </div>

        <div class="livelab-body">
          <div class="livelab-grid">
            <!-- 1. Tilt & Compass -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">1. الميل والاتجاه (الجيروسكوب)</span>
                <span id="badge-tilt-status" class="sensor-badge">متوقف</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-tilt" class="btn sm primary" type="button">تفعيل الميل</button>
                <button id="btn-toggle-compass" class="btn sm" type="button">مثبت للاستواء</button>
              </div>
              <div class="field-group">
                <label class="field-label" for="slider-livelab-tilt">
                  <span>الميل والاتجاه الحي</span>
                  <span id="val-livelab-tilt" class="num">30.0° | 180°</span>
                </label>
                <input id="slider-livelab-tilt" type="range" min="2" max="85" step="0.5" value="30" />
              </div>
            </div>

            <!-- 2. Front Camera Flashlight -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">2. الكاميرا الأمامية (تجربة الفلاش)</span>
                <span id="badge-cam-state" class="sensor-badge">كاميرا أمامية</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-cam" class="btn sm primary" type="button">فتح الأمامية</button>
                <button id="btn-cam-calibrate" class="btn sm" type="button">معايرة ضوء القاعة</button>
              </div>
              <div class="btn-row">
                <button id="btn-flash-dark" class="btn sm" type="button">ظل</button>
                <button id="btn-flash-ambient" class="btn sm" type="button">ضوء القاعة</button>
                <button id="btn-flash-bright" class="btn sm" type="button">فلاش ساطع</button>
                <span id="val-livelab-irr" class="num" style="font-size:0.78rem;color:var(--copper-bright);margin-right:auto">850 W/m²</span>
              </div>
            </div>

            <!-- 3. Mic Wind -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">3. الميكروفون (تجربة الرياح)</span>
                <span id="badge-mic-status" class="sensor-badge">متوقف</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-mic" class="btn sm primary" type="button">تفعيل الميكروفون</button>
                <button id="btn-mic-gust" class="btn sm" type="button">نفخ رياح تجريبي</button>
              </div>
              <div class="field-group">
                <label class="field-label" for="slider-livelab-wind">
                  <span id="lbl-livelab-wind">سرعة الرياح (تزيد الفقد الحراري)</span>
                  <span id="val-livelab-wind" class="num">1.5 m/s</span>
                </label>
                <input id="slider-livelab-wind" type="range" min="0.5" max="14" step="0.1" value="1.5" />
              </div>
            </div>
          </div>

          <!-- Live SCADA Oscilloscope -->
          <div>
            <canvas id="scada-canvas" class="scada-canvas" aria-label="راسم الإشارة SCADA"></canvas>
          </div>
        </div>
      </section>

      <!-- 4 Core KPI Cards (Dynamic Labels per Active System) -->
      <div class="kpi-strip" aria-label="القراءات الأساسية الأربع">
        <div id="kpi-card-temp" class="kpi-card" data-kpi="temp">
          <div class="kpi-label"><span id="kpi-lbl-temp">حرارة الخروج</span><span id="kpi-sym-temp" class="mono">T<sub>out</sub></span></div>
          <div class="kpi-value-row"><span id="kpi-temp" class="kpi-value">--</span><span id="kpi-unit-temp" class="kpi-unit">°C</span></div>
        </div>
        <div class="kpi-card" data-kpi="power">
          <div class="kpi-label"><span id="kpi-lbl-power">القدرة المفيدة</span><span id="kpi-sym-power" class="mono">Q<sub>u</sub></span></div>
          <div class="kpi-value-row"><span id="kpi-power" class="kpi-value">--</span><span id="kpi-unit-power" class="kpi-unit">W</span></div>
        </div>
        <div class="kpi-card" data-kpi="eff">
          <div class="kpi-label"><span id="kpi-lbl-eff">الكفاءة اللحظية</span><span id="kpi-sym-eff" class="mono">η</span></div>
          <div class="kpi-value-row"><span id="kpi-eff" class="kpi-value">--</span><span id="kpi-unit-eff" class="kpi-unit">%</span></div>
        </div>
        <div class="kpi-card" data-kpi="irr">
          <div class="kpi-label"><span id="kpi-lbl-irr">الإشعاع الساقط</span><span id="kpi-sym-irr" class="mono">G<sub>T</sub></span></div>
          <div class="kpi-value-row"><span id="kpi-irr" class="kpi-value">--</span><span id="kpi-unit-irr" class="kpi-unit">W/m²</span></div>
        </div>
      </div>
    </div>

    <!-- Active Sub-View Sheet -->
    <section id="section-sheet" class="section-sheet" aria-live="polite"></section>

    <!-- Slide-out RTL Drawer -->
    <div id="drawer-backdrop" class="drawer-backdrop"></div>
    <aside id="nav-drawer" class="nav-drawer" aria-label="قائمة الأقسام"></aside>

    <!-- Secret Mode: Tiny Active Pill + On-Demand Pop-up Modal -->
    <div id="secret-pill" class="secret-pill" aria-label="شريط الوضع السري"></div>
    <div id="secret-backdrop" class="secret-backdrop"></div>
    <aside id="secret-sheet" class="secret-sheet" aria-label="شرح الأداة المنبثق"></aside>

    <!-- Toast Notification -->
    <div id="toast-banner" class="toast-banner" role="status"></div>
  `;
}

export function renderSectionSheet(sheetEl, state, computed) {
  const view = state.activeView;
  const sys = state.activeSystem;

  if (view === 'monitor') {
    sheetEl.classList.remove('open', 'wide', 'full-overlay', 'compact');
    return;
  }

  sheetEl.classList.add('open');
  sheetEl.classList.toggle('wide', view === 'report' || view === 'sunpath' || view === 'compare');
  sheetEl.classList.toggle('full-overlay', view === 'report' || view === 'ar');
  sheetEl.classList.toggle('compact', state.panelCompact && view !== 'report' && view !== 'ar');

  const { sunEvents, irr, twin, daily, ptcEval, ptcDaily, pvEval, pvDaily, compareMetrics } = computed;
  const opt = dailyOptimalOrientation(state.lat, state.dayOfYear);
  const compactLabel = state.panelCompact ? 'توسيع ▴' : 'تصغير للـ 3D ▾';

  if (view === 'sunpath') {
    let summaryCardsHtml = '';
    let bottomChartsHtml = '';

    if (sys === 'concentrator') {
      const a = ptcEval.actual;
      summaryCardsHtml = `
        <div class="stat-mini">
          <span class="stat-mini-label">الطاقة اليومية للمركّز</span>
          <span id="sum-daily-kwh" class="stat-mini-val num">${ptcDaily.totalKwh.toFixed(2)} kWh/d</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">زاوية التتبّع / عامل الالتقاط γ</span>
          <span id="sum-sun-times" class="stat-mini-val num">${a.appliedTrackingDeg.toFixed(1)}° | ${(a.gamma * 100).toFixed(0)}%</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">نسبة التركيز C / حرارة الزيت</span>
          <span id="sum-peak" class="stat-mini-val num">${a.concentrationRatio.toFixed(1)}× | ${a.tOut.toFixed(0)}°C</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">الإشعاع المباشر DNI / الشروق</span>
          <span id="sum-angles" class="stat-mini-val num">${Math.round(a.dniEff)} W/m² | ${formatHoursToClock(sunEvents.sunriseCivil)}</span>
        </div>
      `;
      bottomChartsHtml = `
        <div class="card-block">
          <div class="card-block-title">منحنى الإنتاج الحراري اليومي للمركّز (24 ساعة — DNI)</div>
          <canvas id="chart-daily" class="chart-canvas"></canvas>
        </div>
        <div class="card-block">
          <div class="card-block-title">مقارنة كفاءة المركّز (PTC) مقابل المسطّح عند درجات الحرارة العالية</div>
          <canvas id="chart-ashrae" class="chart-canvas"></canvas>
        </div>
      `;
    } else if (sys === 'pv') {
      const a = pvEval.actual;
      summaryCardsHtml = `
        <div class="stat-mini">
          <span class="stat-mini-label">الإنتاج الكهربائي اليومي</span>
          <span id="sum-daily-kwh" class="stat-mini-val num">${pvDaily.totalKwh.toFixed(2)} kWh/d</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">نقطة القدرة العظمى (V_mp / I_mp)</span>
          <span id="sum-sun-times" class="stat-mini-val num">${a.vMp.toFixed(1)} V | ${a.iMp.toFixed(2)} A</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">V_oc / I_sc / عامل الملء FF</span>
          <span id="sum-peak" class="stat-mini-val num">${a.vOc.toFixed(1)}V | ${a.iSc.toFixed(1)}A | ${(a.fillFactor * 100).toFixed(0)}%</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">حرارة الخلايا / نسبة الأداء PR</span>
          <span id="sum-angles" class="stat-mini-val num">${a.tCellNominal.toFixed(1)}°C | ${(a.performanceRatio * 100).toFixed(0)}%</span>
        </div>
      `;
      bottomChartsHtml = `
        <div class="card-block">
          <div class="card-block-title">منحنيات الخواص الكهربائية الحية (I–V و P–V مع MPP)</div>
          <canvas id="chart-pv-ivpv" class="chart-canvas" style="height:205px"></canvas>
        </div>
        <div class="card-block">
          <div class="card-block-title">منحنى الإنتاج الكهربائي اليومي (24 ساعة)</div>
          <canvas id="chart-daily" class="chart-canvas"></canvas>
        </div>
      `;
    } else {
      summaryCardsHtml = `
        <div class="stat-mini">
          <span class="stat-mini-label">الطاقة الحرارية اليومية</span>
          <span id="sum-daily-kwh" class="stat-mini-val num">${daily.dailyEnergyKwh.toFixed(2)} kWh/d</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">الشروق / الغروب</span>
          <span id="sum-sun-times" class="stat-mini-val num">${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">ذروة القدرة / الحرارة</span>
          <span id="sum-peak" class="stat-mini-val num">${Math.round(daily.peakPowerW)} W | ${daily.peakTempC.toFixed(1)}°C</span>
        </div>
        <div class="stat-mini">
          <span class="stat-mini-label">الارتفاع / السمت / الميل المثالي</span>
          <span id="sum-angles" class="stat-mini-val num">${Math.round(irr.sun.altitudeDeg)}° | ${Math.round(irr.sun.azimuthDeg)}° | ${Math.round(opt.tilt)}°</span>
        </div>
      `;
      bottomChartsHtml = `
        <div class="card-block">
          <div class="card-block-title">منحنى الإنتاج الحراري اليومي (24 ساعة)</div>
          <canvas id="chart-daily" class="chart-canvas"></canvas>
        </div>
        <div class="card-block">
          <div class="card-block-title">منحنى الكفاءة القياسي ASHRAE 93</div>
          <canvas id="chart-ashrae" class="chart-canvas"></canvas>
        </div>
      `;
    }

    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">مسار الشمس والتحليل (24 ساعة)</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div class="field-group">
            <label class="field-label" for="slider-hour">
              <span>التوقيت المدني</span>
              <span id="sunpath-clock" class="num">${formatHoursToClock(state.civilHour)} (شمسي: ${formatHoursToClock(irr.sun.solarHour)})</span>
            </label>
            <input id="slider-hour" type="range" min="0" max="23.95" step="0.05" value="${state.civilHour}" />
          </div>
          <div class="btn-row">
            <button id="btn-sun-play" class="btn sm primary" type="button">${state.playing24h ? '⏸ إيقاف' : '▶ تشغيل اليوم'}</button>
            <button class="btn sm ${state.playSpeed === 1 ? 'active' : ''}" data-speed="1" type="button">1×</button>
            <button class="btn sm ${state.playSpeed === 4 ? 'active' : ''}" data-speed="4" type="button">4×</button>
            <button class="btn sm ${state.playSpeed === 12 ? 'active' : ''}" data-speed="12" type="button">12×</button>
            <button id="btn-sun-now" class="btn sm" type="button">الوقت الحالي</button>
            <button id="btn-sun-fit" data-guide="btn-tool-fit-arc" class="btn sm" type="button">☀ عرض القوس</button>
          </div>
          <div class="btn-row">
            <button class="btn sm ${state.dayOfYear === 80 ? 'active' : ''}" data-doy="80" type="button">الاعتدال الربيعي</button>
            <button class="btn sm ${state.dayOfYear === 172 ? 'active' : ''}" data-doy="172" type="button">انقلاب يونيو</button>
            <button class="btn sm ${state.dayOfYear === 355 ? 'active' : ''}" data-doy="355" type="button">انقلاب ديسمبر</button>
          </div>
        </div>

        <div class="summary-grid">${summaryCardsHtml}</div>

        <div class="card-block">
          <div class="card-block-title">ميزان الطاقة اللحظي (Energy Sankey)</div>
          <div id="sunpath-sankey"></div>
        </div>

        ${bottomChartsHtml}
      </div>
    `;
    return;
  }

  if (view === 'faults') {
    if (sys === 'concentrator') {
      const f = state.ptcFaults;
      const health = Math.max(0, Math.round(100 - ptcEval.qDropPct));
      const lossW = Math.max(0, ptcEval.ideal.qUseful - ptcEval.actual.qUseful);
      sheetEl.innerHTML = `
        <div class="sheet-head">
          <span class="sheet-title">محاكي أعطال المركّز القطع المكافئ (PTC)</span>
          <div class="btn-row">
            <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
            <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
          </div>
        </div>
        <div class="sheet-body">
          <div class="card-block">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="card-block-title">مؤشر صحة المركّز (PTC)</span>
              <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${health}%</span>
            </div>
            <div class="health-meter">
              <div id="fault-health-bar" class="health-fill" style="width:${health}%;background:${health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444'}"></div>
            </div>
            <div class="summary-grid">
              <div class="stat-mini">
                <span class="stat-mini-label">القدرة المرجعية المثالية</span>
                <span id="twin-ideal-val" class="stat-mini-val num">${Math.round(ptcEval.ideal.qUseful)} W (${(ptcEval.ideal.eta * 100).toFixed(0)}%)</span>
              </div>
              <div class="stat-mini">
                <span class="stat-mini-label">الهدر الحالي / عامل الالتقاط γ</span>
                <span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(lossW)} W | ${(ptcEval.actual.gamma * 100).toFixed(0)}%</span>
              </div>
            </div>
          </div>

          <div class="fault-grid">
            <button id="btn-ptc-defocus" class="fault-btn ${Math.abs(f.trackingErrorDeg) > 0.2 ? 'active' : ''}" data-ptc-fault="defocus" type="button">
              <span class="fault-btn-title">1. خطأ التتبّع الشمسي</span>
              <span class="fault-btn-sub">خروج الأشعة المنعكسة عن البؤرة</span>
            </button>
            <button id="btn-ptc-vacuum" class="fault-btn ${f.vacuumLoss ? 'active' : ''}" data-ptc-fault="vacuumLoss" type="button">
              <span class="fault-btn-title">2. فقدان التفريغ الزجاجي</span>
              <span class="fault-btn-sub">سخونة الغلاف الخارجي في FLIR</span>
            </button>
            <button id="btn-ptc-dust" class="fault-btn ${f.mirrorDust ? 'active' : ''}" data-ptc-fault="mirrorDust" type="button">
              <span class="fault-btn-title">3. اتساخ المرآة المكافئة</span>
              <span class="fault-btn-sub">هبوط الانعكاسية ρ من 94% لـ 60%</span>
            </button>
            <button id="btn-ptc-pump" class="fault-btn ${f.htfPumpFail ? 'active' : ''}" data-ptc-fault="htfPumpFail" type="button">
              <span class="fault-btn-title">4. توقّف مضخة الزيت الحراري</span>
              <span class="fault-btn-sub">تصاعد حرج >300°C وبخار</span>
            </button>
          </div>

          <div class="card-block">
            <div class="field-group">
              <label class="field-label" for="slider-ptc-err">
                <span>زاوية خطأ التتبّع الشمسي (δθ — راقب الأشعة بالـ 3D!)</span>
                <span id="val-ptc-err" class="num">${f.trackingErrorDeg.toFixed(1)}°</span>
              </label>
              <input id="slider-ptc-err" type="range" min="-4.5" max="4.5" step="0.1" value="${f.trackingErrorDeg}" />
            </div>
            <button id="btn-fault-clear" class="btn sm" type="button">إعادة الوضع السليم (إلغاء أعطال المركّز)</button>
          </div>

          <div id="fault-diagnostics-list" class="card-block"></div>

          <div class="card-block">
            <div class="card-block-title">تأثير الأعطال على منحنى كفاءة المركّز PTC</div>
            <canvas id="chart-fault-ashrae" class="chart-canvas"></canvas>
          </div>
        </div>
      `;
      return;
    }

    if (sys === 'pv') {
      const f = state.pvFaults;
      const health = Math.max(0, Math.round(100 - pvEval.pDropPct));
      const lossW = Math.max(0, pvEval.ideal.pAc - pvEval.actual.pAc);
      sheetEl.innerHTML = `
        <div class="sheet-head">
          <span class="sheet-title">محاكي أعطال النظام الكهروضوئي (PV)</span>
          <div class="btn-row">
            <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
            <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
          </div>
        </div>
        <div class="sheet-body">
          <div class="card-block">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="card-block-title">مؤشر صحة اللوح الكهروضوئي</span>
              <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${health}%</span>
            </div>
            <div class="health-meter">
              <div id="fault-health-bar" class="health-fill" style="width:${health}%;background:${health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444'}"></div>
            </div>
            <div class="summary-grid">
              <div class="stat-mini">
                <span class="stat-mini-label">القدرة المرجعية النظيفة</span>
                <span id="twin-ideal-val" class="stat-mini-val num">${Math.round(pvEval.ideal.pAc)} W (FF ${(pvEval.ideal.fillFactor * 100).toFixed(0)}%)</span>
              </div>
              <div class="stat-mini">
                <span class="stat-mini-label">الفقد الكهربائي الحالي</span>
                <span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(lossW)} W</span>
              </div>
            </div>
          </div>

          <div class="fault-grid">
            <button id="btn-pv-shade" class="fault-btn ${f.shadingPreset !== 'none' ? 'active' : ''}" data-pv-fault="toggleShade" type="button">
              <span class="fault-btn-title">1. تظليل جزئي (قمتان P–V)</span>
              <span class="fault-btn-sub">ظل 3D + انكسار منحنى I–V</span>
            </button>
            <button id="btn-pv-diode" class="fault-btn ${f.bypassDiodeFail ? 'active' : ''}" data-pv-fault="bypassDiodeFail" type="button">
              <span class="fault-btn-title">2. عطل الدايود الجانبي (Hot-Spot)</span>
              <span class="fault-btn-sub">اشتعال الخلية >130°C في FLIR</span>
            </button>
            <button id="btn-pv-soil" class="fault-btn ${f.soiling ? 'active' : ''}" data-pv-fault="soiling" type="button">
              <span class="fault-btn-title">3. تراكم الغبار (Soiling)</span>
              <span class="fault-btn-sub">هبوط خطي في التيار I_sc</span>
            </button>
            <button id="btn-pv-vent" class="fault-btn ${f.poorVentilation ? 'active' : ''}" data-pv-fault="poorVentilation" type="button">
              <span class="fault-btn-title">4. ضعف التهوية / إجهاد حراري</span>
              <span class="fault-btn-sub">إزاحة V_oc يساراً (+20°C)</span>
            </button>
          </div>

          <div class="card-block">
            <div class="card-block-title">نمط التظليل (أو انقر مباشرة على أي خلية في اللوح 3D!)</div>
            <div class="btn-row">
              <button class="btn sm ${f.shadingPreset === 'none' ? 'active' : ''}" data-shade-preset="none" type="button">بدون ظل</button>
              <button class="btn sm ${f.shadingPreset === 'single_cell' ? 'active' : ''}" data-shade-preset="single_cell" type="button">خلية مفردة</button>
              <button class="btn sm ${f.shadingPreset === 'substring_1' ? 'active' : ''}" data-shade-preset="substring_1" type="button">سلسلة 1</button>
              <button class="btn sm ${f.shadingPreset === 'substring_2' ? 'active' : ''}" data-shade-preset="substring_2" type="button">سلسلة 2</button>
              <button class="btn sm ${f.shadingPreset === 'row_shade' ? 'active' : ''}" data-shade-preset="row_shade" type="button">صف سفلي</button>
            </div>
            <button id="btn-fault-clear" class="btn sm" type="button">إعادة الوضع السليم (إلغاء جميع أعطال الـ PV)</button>
          </div>

          <div id="fault-diagnostics-list" class="card-block"></div>

          <div class="card-block">
            <div class="card-block-title">التأثير الفوري على منحنى I–V و P–V (لاحظ القمّتين و V_oc!)</div>
            <canvas id="chart-fault-pv-ivpv" class="chart-canvas" style="height:205px"></canvas>
          </div>
        </div>
      `;
      return;
    }

    // Default: Flat Plate Faults (100% preserved!)
    const f = state.faults;
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">محاكي الأعطال والتشخيص الذكي</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="card-block-title">مؤشر صحة المجمّع</span>
            <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${twin.health}%</span>
          </div>
          <div class="health-meter">
            <div id="fault-health-bar" class="health-fill" style="width:${twin.health}%;background:${twin.health > 75 ? '#22c55e' : twin.health > 40 ? '#f59e0b' : '#ef4444'}"></div>
          </div>
          <div class="summary-grid">
            <div class="stat-mini">
              <span class="stat-mini-label">الأداء المثالي (مرجع)</span>
              <span id="twin-ideal-val" class="stat-mini-val num">${Math.round(twin.ideal.qUseful)} W (${(twin.ideal.efficiency * 100).toFixed(0)}%)</span>
            </div>
            <div class="stat-mini">
              <span class="stat-mini-label">الهدر الحراري الحالي</span>
              <span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(twin.deltaQu)} W</span>
            </div>
          </div>
        </div>

        <div class="fault-grid">
          <button id="btn-fault-pump" class="fault-btn ${f.pumpFail ? 'active' : ''}" data-fault="pumpFail" type="button">
            <span class="fault-btn-title">1. توقف المضخة / غليان</span>
            <span class="fault-btn-sub">ركود حراري وبخار >120°C</span>
          </button>
          <button id="btn-fault-u" class="fault-btn ${f.uConfig ? 'active' : ''}" data-fault="uConfig" type="button">
            <span class="fault-btn-title">2. توصيل U بدل Z</span>
            <span class="fault-btn-sub">تحوّل المخرج + بقعة سخونة</span>
          </button>
          <button id="btn-fault-dust" class="fault-btn ${f.dust ? 'active' : ''}" data-fault="dust" type="button">
            <span class="fault-btn-title">3. تراكم الغبار</span>
            <span class="fault-btn-sub">حجب ضوئي على الزجاج</span>
          </button>
          <button id="btn-fault-block" class="fault-btn ${f.blockedTube ? 'active' : ''}" data-fault="blockedTube" type="button">
            <span class="fault-btn-title">4. انسداد أنبوب نحاسي</span>
            <span class="fault-btn-sub">خط حراري ساخن بالأنبوب</span>
          </button>
        </div>

        <div class="card-block">
          <div class="field-group">
            <label class="field-label" for="slider-dust-level">
              <span>شدة الغبار على الزجاج</span>
              <span id="val-dust-level" class="num">${Math.round(f.dustLevel * 100)}%</span>
            </label>
            <input id="slider-dust-level" type="range" min="15" max="85" step="5" value="${Math.round(f.dustLevel * 100)}" />
          </div>
          <div class="field-group">
            <div class="field-label">
              <span>اختر رقم الأنبوب المسدود مباشرةً</span>
              <span class="num">${f.blockedTube ? `أنبوب #${f.blockedIndex + 1} مسدود` : 'غير مفعّل'}</span>
            </div>
            <div class="tube-btn-grid" role="group" aria-label="اختيار رقم الأنبوب المسدود من 1 إلى 8">
              ${[0, 1, 2, 3, 4, 5, 6, 7]
                .map(
                  (idx) => `
                <button
                  id="btn-tube-${idx + 1}"
                  class="tube-num-btn ${f.blockedTube && f.blockedIndex === idx ? 'active' : ''}"
                  data-block-idx="${idx}"
                  type="button"
                >${idx + 1}</button>`
                )
                .join('')}
            </div>
          </div>
          <button id="btn-fault-clear" class="btn sm" type="button">إعادة الوضع السليم (إلغاء جميع الأعطال)</button>
        </div>

        <div id="fault-diagnostics-list" class="card-block"></div>

        <div class="card-block">
          <div class="card-block-title">تأثير العطل على منحنى ASHRAE 93</div>
          <canvas id="chart-fault-ashrae" class="chart-canvas"></canvas>
        </div>
      </div>
    `;
    return;
  }

  if (view === 'compare') {
    const cm = compareMetrics;
    const cloudPct = Math.round((1 - (state.ptcParams.cloudFactor ?? 1.0)) * 100);
    const windVal = state.params.windSpeed ?? 2.5;
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">مقارنة هندسية حية للأنظمة الثلاثة</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div class="card-block-title">اختبر الفرق الفيزيائي مباشرة أمام الدكتور (الغيوم والرياح)</div>
          <div class="field-group">
            <label class="field-label" for="slider-cmp-cloud">
              <span>نسبة الغيوم (تقتل الإشعاع المباشر DNI للمركّز!)</span>
              <span id="val-cmp-cloud" class="num">${cloudPct}%</span>
            </label>
            <input id="slider-cmp-cloud" type="range" min="0" max="80" step="5" value="${cloudPct}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-cmp-wind">
              <span>سرعة الرياح (تضرّ المسطّح وتُبرّد فتزيد كفاءة PV!)</span>
              <span id="val-cmp-wind" class="num">${windVal.toFixed(1)} m/s</span>
            </label>
            <input id="slider-cmp-wind" type="range" min="0.5" max="14" step="0.5" value="${windVal}" />
          </div>
        </div>

        <div class="card-block">
          <div class="card-block-title">مخطط الكفاءة (%) والإنتاج النوعي (W/m²) في نفس اللحظة والموقع</div>
          <canvas id="chart-compare-bars" class="chart-canvas" style="height:200px"></canvas>
        </div>

        <div class="card-block" style="overflow-x:auto">
          <div class="card-block-title">مصفوفة المقارنة الهندسية الشاملة</div>
          <table style="width:100%;border-collapse:collapse;font-size:0.75rem;text-align:right">
            <thead>
              <tr style="border-bottom:1px solid var(--border-subtle);color:var(--copper-bright)">
                <th style="padding:6px 4px">المعيار</th>
                <th style="padding:6px 4px">المسطّح (FPC)</th>
                <th style="padding:6px 4px">المركّز (PTC)</th>
                <th style="padding:6px 4px">الكهروضوئي (PV)</th>
              </tr>
            </thead>
            <tbody id="compare-table-body">
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">نوع الطاقة</td>
                <td style="padding:6px 4px">حرارية منخفضة</td>
                <td style="padding:6px 4px">حرارية عالية</td>
                <td style="padding:6px 4px;color:#4ade80">كهربائية (AC)</td>
              </tr>
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">القدرة اللحظية</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.fpc.powerW)} W</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.ptc.powerW)} W</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.pv.powerW)} W</td>
              </tr>
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">الإنتاج لكل م²</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.fpc.powerPerM2)} W/m²</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.ptc.powerPerM2)} W/m²</td>
                <td class="num" style="padding:6px 4px">${Math.round(cm.pv.powerPerM2)} W/m²</td>
              </tr>
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">الكفاءة η</td>
                <td class="num" style="padding:6px 4px">${cm.fpc.etaPct.toFixed(1)}%</td>
                <td class="num" style="padding:6px 4px">${cm.ptc.etaPct.toFixed(1)}%</td>
                <td class="num" style="padding:6px 4px">${cm.pv.etaPct.toFixed(1)}%</td>
              </tr>
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">حرارة التشغيل</td>
                <td class="num" style="padding:6px 4px">${cm.fpc.tempC.toFixed(1)}°C</td>
                <td class="num" style="padding:6px 4px">${cm.ptc.tempC.toFixed(0)}°C</td>
                <td class="num" style="padding:6px 4px">${cm.pv.tempC.toFixed(1)}°C</td>
              </tr>
              <tr style="border-bottom:1px solid var(--border-hairline)">
                <td style="padding:6px 4px;color:var(--ink-secondary)">الإشعاع المستخدم</td>
                <td style="padding:6px 4px">مباشر + مشتّت</td>
                <td style="padding:6px 4px;color:#fbbf24">مباشر فقط (DNI)</td>
                <td style="padding:6px 4px">مباشر + مشتّت</td>
              </tr>
              <tr>
                <td style="padding:6px 4px;color:var(--ink-secondary)">تأثير الرياح</td>
                <td style="padding:6px 4px;color:#fca5a5">سلبي (تزيد U_t)</td>
                <td style="padding:6px 4px">ضئيل (مع التفريغ)</td>
                <td style="padding:6px 4px;color:#4ade80">إيجابي (تبريد!)</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div id="compare-verdict-box" class="card-block" style="font-size:0.78rem;line-height:1.65;color:var(--ink-secondary)"></div>
      </div>
    `;
    return;
  }

  if (view === 'ar') {
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">مكتشف الشمس بالواقع المعزّز (WebAR)</span>
        <button class="btn sm" data-action="close-sheet" type="button">رجوع للعرض 3D</button>
      </div>
      <div class="sheet-body">
        <div id="ar-status-text" style="font-size:0.78rem;color:var(--copper-bright)">جارٍ تهيئة الكاميرا والبوصلة...</div>
        <div class="ar-stage">
          <video id="ar-video" class="ar-video" playsinline muted></video>
          <canvas id="ar-canvas" class="ar-canvas"></canvas>
        </div>
        <div class="card-block">
          <div class="field-group">
            <label class="field-label" for="slider-ar-calib">
              <span>معايرة الشمال يدوياً (لتعويض حديد القاعة)</span>
              <span id="val-ar-calib" class="num">${state.arCalibOffset}°</span>
            </label>
            <input id="slider-ar-calib" type="range" min="-45" max="45" step="1" value="${state.arCalibOffset}" />
          </div>
          <div class="btn-row">
            <button id="btn-ar-apply-opt" class="btn sm primary" type="button">ضبط المجسّم 3D على الزاوية المثالية (${Math.round(opt.tilt)}° / ${Math.round(opt.azimuth)}°)</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (view === 'params') {
    let sysParamsBlock = '';
    if (sys === 'concentrator') {
      const p = state.ptcParams;
      sysParamsBlock = `
        <div class="card-block">
          <div class="card-block-title">معاملات المجمّع المركّز (PTC — زيت حراري)</div>
          <div class="field-group">
            <label class="field-label" for="slider-ptc-tin"><span>حرارة دخول الزيت (T<sub>in</sub>)</span><span id="val-ptc-tin" class="num">${p.tIn.toFixed(0)}°C</span></label>
            <input id="slider-ptc-tin" type="range" min="60" max="220" step="5" value="${p.tIn}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-ptc-flow"><span>معدل تدفق الزيت الحراري</span><span id="val-ptc-flow" class="num">${p.flowLpm.toFixed(1)} L/min</span></label>
            <input id="slider-ptc-flow" type="range" min="0.8" max="6.0" step="0.2" value="${p.flowLpm}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-ptc-cloud"><span>صفاء السماء (عامل DNI)</span><span id="val-ptc-cloud" class="num">${Math.round(p.cloudFactor * 100)}%</span></label>
            <input id="slider-ptc-cloud" type="range" min="20" max="100" step="5" value="${Math.round(p.cloudFactor * 100)}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-tamb"><span>درجة حرارة الجو (T<sub>a</sub>)</span><span id="val-tamb" class="num">${p.tAmb.toFixed(0)}°C</span></label>
            <input id="slider-tamb" type="range" min="0" max="50" step="1" value="${p.tAmb}" />
          </div>
        </div>
        <div class="card-block">
          <div class="card-block-title">معادلات Duffie &amp; Beckman للمجمّع المركّز الحية</div>
          <div id="live-equations-box" class="eq-box"></div>
        </div>
      `;
    } else if (sys === 'pv') {
      const p = state.pvParams;
      sysParamsBlock = `
        <div class="card-block">
          <div class="card-block-title">معاملات النظام الكهروضوئي (60 خلية — 400 Wp)</div>
          <div class="field-group">
            <label class="field-label" for="slider-tamb"><span>درجة حرارة الجو (T<sub>a</sub>)</span><span id="val-tamb" class="num">${p.tAmb.toFixed(0)}°C</span></label>
            <input id="slider-tamb" type="range" min="0" max="50" step="1" value="${p.tAmb}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-pv-wind"><span>سرعة الرياح (تبريد السيليكون يرفع V<sub>oc</sub>!)</span><span id="val-pv-wind" class="num">${p.windMs.toFixed(1)} m/s</span></label>
            <input id="slider-pv-wind" type="range" min="0.5" max="14" step="0.5" value="${p.windMs}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-pv-inv"><span>كفاءة إنفرتر MPPT (η<sub>inv</sub>)</span><span id="val-pv-inv" class="num">${(p.invEta * 100).toFixed(1)}%</span></label>
            <input id="slider-pv-inv" type="range" min="88" max="99" step="0.5" value="${(p.invEta * 100).toFixed(1)}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-ptc-cloud"><span>صفاء السماء</span><span id="val-ptc-cloud" class="num">${Math.round(p.cloudFactor * 100)}%</span></label>
            <input id="slider-ptc-cloud" type="range" min="20" max="100" step="5" value="${Math.round(p.cloudFactor * 100)}" />
          </div>
        </div>
        <div class="card-block">
          <div class="card-block-title">معادلات نموذج الدايود الأحادي وتبريد الخلايا الحية</div>
          <div id="live-equations-box" class="eq-box"></div>
        </div>
      `;
    } else {
      const p = state.params;
      sysParamsBlock = `
        <div class="card-block">
          <div class="card-block-title">المعاملات الحرارية والهيدروليكية</div>
          <div class="field-group">
            <label class="field-label" for="slider-area"><span>مساحة المجمّع (A<sub>c</sub>)</span><span id="val-area" class="num">${p.area.toFixed(1)} m²</span></label>
            <input id="slider-area" type="range" min="0.8" max="5.0" step="0.1" value="${p.area}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-flow"><span>معدل التدفق (ṁ)</span><span id="val-flow" class="num">${(p.massFlow * 60).toFixed(2)} L/min</span></label>
            <input id="slider-flow" type="range" min="0.008" max="0.09" step="0.002" value="${p.massFlow}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-tin"><span>حرارة ماء الدخول (T<sub>fi</sub>)</span><span id="val-tin" class="num">${p.tInlet.toFixed(0)}°C</span></label>
            <input id="slider-tin" type="range" min="10" max="75" step="1" value="${p.tInlet}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-tamb"><span>درجة حرارة الجو (T<sub>a</sub>)</span><span id="val-tamb" class="num">${p.tAmbient.toFixed(0)}°C</span></label>
            <input id="slider-tamb" type="range" min="0" max="50" step="1" value="${p.tAmbient}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-ul"><span>معامل الفقد المرجعي (U<sub>L0</sub>)</span><span id="val-ul" class="num">${p.ulBase.toFixed(1)} W/m²·K</span></label>
            <input id="slider-ul" type="range" min="2.2" max="7.5" step="0.1" value="${p.ulBase}" />
          </div>
        </div>
        <div class="card-block">
          <div class="card-block-title">معادلات Hottel–Whillier–Bliss الحية</div>
          <div id="live-equations-box" class="eq-box"></div>
        </div>
      `;
    }

    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">ضبط الموقع (GPS) والمعادلات الهندسية</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div class="card-block-title">الموقع الجغرافي والتوجيه العالمي</div>
          <div class="btn-row">
            <button id="btn-params-gps" data-guide="btn-header-gps" class="btn sm primary" type="button">التقاط GPS الجهاز الآن</button>
            <button class="btn sm" data-geo="30,30,2" type="button">شمال (30°N)</button>
            <button class="btn sm" data-geo="0,30,2" type="button">استوائي (0°)</button>
            <button class="btn sm" data-geo="-33,150,10" type="button">جنوب (33°S)</button>
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-lat"><span>خط العرض (Latitude)</span><span id="val-lat" class="num">${state.lat.toFixed(2)}°</span></label>
            <input id="slider-lat" type="range" min="-60" max="60" step="0.5" value="${state.lat}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-lon"><span>خط الطول (Longitude)</span><span id="val-lon" class="num">${state.lon.toFixed(2)}°</span></label>
            <input id="slider-lon" type="range" min="-180" max="180" step="1" value="${state.lon}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-tilt"><span>زاوية الميل (β)</span><span id="val-tilt" class="num">${state.tiltDeg.toFixed(1)}°</span></label>
            <input id="slider-tilt" type="range" min="0" max="85" step="0.5" value="${state.tiltDeg}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-azimuth"><span>اتجاه السمت (Azimuth)</span><span id="val-azimuth" class="num">${Math.round(state.azimuthDeg)}°</span></label>
            <input id="slider-azimuth" type="range" min="0" max="359" step="1" value="${state.azimuthDeg}" />
          </div>
          <button id="btn-apply-annual-opt" data-guide="btn-header-gps" class="btn sm" type="button">تطبيق الميل السنوي المثالي (${Math.round(annualOptimalTilt(state.lat))}° نحو خط الاستواء)</button>
        </div>

        ${sysParamsBlock}
      </div>
    `;
    return;
  }

  if (view === 'report') {
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">التقرير المعملي الجاهز للطباعة / PDF</span>
        <div class="btn-row">
          <button id="btn-print-report" class="btn sm primary" type="button">طباعة / حفظ PDF</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block no-print">
          <div class="card-block-title">تخصيص اختياري للترويسة (يُخفى عند الطباعة إن تُرك فارغاً)</div>
          <div class="summary-grid">
            <input id="input-rep-researcher" class="text-input" type="text" placeholder="اسم الباحث / الطالب (اختياري)" value="${state.reportMeta.researcher}" />
            <input id="input-rep-title" class="text-input" type="text" placeholder="عنوان التجربة (اختياري)" value="${state.reportMeta.title}" />
          </div>
          <input id="input-rep-notes" class="text-input" type="text" placeholder="ملاحظات مخبرية إضافية (اختياري)" value="${state.reportMeta.notes}" />
        </div>
        <div id="report-preview-mount"></div>
      </div>
    `;
  }
}
