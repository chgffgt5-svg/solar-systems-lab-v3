import { formatHoursToClock, dailyOptimalOrientation, annualOptimalTilt } from '../physics/solar.js';

export function buildAppShellHTML() {
  return `
    <div id="viewport-stage" class="viewport-stage" aria-label="عرض ثلاثي الأبعاد لمنظومة الطاقة الشمسية"></div>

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
        <div id="brand-secret-trigger" class="brand-trigger" role="button" tabindex="0" title="منصة هندسة الطاقة الشمسية ثلاثية الأبعاد">
          <span class="brand-title">منصة الطاقة الشمسية 3D</span>
          <span id="brand-subtitle" class="brand-sub">المجمّع الحراري المسطّح (FPC)</span>
        </div>
      </div>

      <div class="header-end">
        <button id="btn-open-roof-map" class="header-roof-btn" type="button" title="اختيار السطح من خريطة الأقمار الصناعية">
          <span>🛰️</span><span class="roof-btn-label">السطح</span>
        </button>
        <button id="btn-reset-all" class="header-reset-btn" type="button" title="إعادة تعيين المنظومة للوضع القياسي">
          <span>↺</span><span class="reset-label">إعادة الكل</span>
        </button>
        <button id="btn-header-gps" class="gps-chip" type="button" title="تحديث الموقع الجغرافي GPS">
          <span id="gps-dot" class="gps-dot"></span>
          <span id="gps-label" class="num">30.0°N</span>
        </button>
      </div>
    </header>

    <!-- Clean 3-System Switcher + Shading Studio + Instant Charts Modal -->
    <nav id="system-switcher" class="system-switcher-bar" aria-label="اختيار النظام الشمسي">
      <button id="btn-sys-flatplate" class="sys-tab active" data-sys="flatplate" type="button">مسطّح</button>
      <button id="btn-sys-concentrator" class="sys-tab" data-sys="concentrator" type="button">مركّز PTC</button>
      <button id="btn-sys-pv" class="sys-tab" data-sys="pv" type="button">كهروضوئي PV</button>
      <button id="btn-sys-shading" class="sys-tab" data-action="open-shading" type="button" title="استوديو التظليل والتخطيط الهندسي">◩ التظليل</button>
      <button id="btn-open-charts-modal" class="sys-tab" type="button" title="عرض المخططات والقراءات الحية">📊</button>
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
          <span>تفكيك الطبقات الهندسية</span>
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

    <!-- Calm Bottom Dock: Persistent Sun Control Pill + Relocated Sensors Tray + 4 Interactive KPI Cards -->
    <div id="bottom-dock" class="bottom-dock">
      <div id="sun-control-pill" class="sun-control-pill" aria-label="التحكم الفوري بمسار الشمس والسيناريوهات">
        <button id="btn-pill-play" class="pill-icon-btn" type="button" title="تشغيل/إيقاف دورة الشمس 24h">▶</button>
        <input id="slider-pill-hour" type="range" min="5.5" max="18.5" step="0.1" value="12.2" aria-label="ساعة اليوم" />
        <span id="val-pill-hour" class="num pill-clock">12:12</span>
        <button id="btn-pill-season" class="pill-chip-btn" type="button" title="تبديل الفصل الشمسي">☀ صيف</button>
        <button id="btn-open-scenarios" class="pill-chip-btn accent" type="button" title="سيناريوهات هندسية سريعة">⚡ سيناريوهات</button>
      </div>

      <!-- Field Telemetry & Sensor Tray (Opened from Drawer Group 5) -->
      <section id="livelab-tray" class="livelab-tray" aria-label="وحدة القياس الميداني الحي">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div id="livelab-tray-title" style="font-weight:700;font-size:0.86rem;color:var(--copper-bright)">
            مختبر حساسات الهاتف الحي — الجيروسكوب + الكاميرا + الرياح + SCADA
          </div>
          <div class="btn-row">
            <button id="btn-livelab-compact" class="btn sm" type="button">تصغير للـ 3D</button>
            <button id="btn-livelab-sim-preset" class="btn sm" type="button">اختبار ذروة قياسي</button>
            <button id="btn-close-livelab" class="btn sm" type="button">إخفاء ×</button>
          </div>
        </div>

        <div class="livelab-body">
          <div class="livelab-grid">
            <!-- 1. Tilt & Compass -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">1. قياس الميل والاتجاه (الجيروسكوب)</span>
                <span id="badge-tilt-status" class="sensor-badge">متوقف</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-tilt" class="btn sm primary" type="button">تفعيل الميل</button>
                <button id="btn-toggle-compass" class="btn sm" type="button">مثبت للاستواء</button>
              </div>
              <div class="field-group">
                <label class="field-label" for="slider-livelab-tilt">
                  <span>زاوية الميل والسمت الحية</span>
                  <span id="val-livelab-tilt" class="num">30.0° | 180°</span>
                </label>
                <input id="slider-livelab-tilt" type="range" min="2" max="85" step="0.5" value="30" />
              </div>
            </div>

            <!-- 2. Front Camera Optical Sensor -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">2. حساس شدة الإشعاع الضوئي</span>
                <span id="badge-cam-state" class="sensor-badge">كاميرا أمامية</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-cam" class="btn sm primary" type="button">تفعيل الحساس</button>
                <button id="btn-cam-calibrate" class="btn sm" type="button">معايرة الإضاءة المحيطة</button>
              </div>
              <div class="btn-row">
                <button id="btn-flash-dark" class="btn sm" type="button">إظلام</button>
                <button id="btn-flash-ambient" class="btn sm" type="button">إضاءة محيطة</button>
                <button id="btn-flash-bright" class="btn sm" type="button">إشعاع ذروة</button>
                <span id="val-livelab-irr" class="num" style="font-size:0.78rem;color:var(--copper-bright);margin-right:auto">850 W/m²</span>
              </div>
            </div>

            <!-- 3. Acoustic Wind Sensor -->
            <div class="sensor-box">
              <div class="sensor-box-head">
                <span class="sensor-title">3. حساس سرعة الرياح الصوتي</span>
                <span id="badge-mic-status" class="sensor-badge">متوقف</span>
              </div>
              <div class="btn-row">
                <button id="btn-sensor-mic" class="btn sm primary" type="button">تفعيل الميكروفون</button>
                <button id="btn-mic-gust" class="btn sm" type="button">نبضة رياح قياسية</button>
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

      <!-- 4 Core Interactive KPI Cards (Tap any card for Live Equation) -->
      <div class="kpi-strip" aria-label="القراءات الأساسية الأربع">
        <div id="kpi-card-temp" class="kpi-card" data-kpi="temp" role="button" tabindex="0" title="انقر لعرض المعادلة الفيزيائية الحية">
          <div class="kpi-label"><span id="kpi-lbl-temp">حرارة الخروج</span><span class="kpi-sym-wrap"><span class="kpi-fx-badge">ƒ</span><span id="kpi-sym-temp" class="mono">T<sub>out</sub></span></span></div>
          <div class="kpi-value-row"><span id="kpi-temp" class="kpi-value">--</span><span id="kpi-unit-temp" class="kpi-unit">°C</span></div>
        </div>
        <div class="kpi-card" data-kpi="power" role="button" tabindex="0" title="انقر لعرض المعادلة الفيزيائية الحية">
          <div class="kpi-label"><span id="kpi-lbl-power">القدرة المفيدة</span><span class="kpi-sym-wrap"><span class="kpi-fx-badge">ƒ</span><span id="kpi-sym-power" class="mono">Q<sub>u</sub></span></span></div>
          <div class="kpi-value-row"><span id="kpi-power" class="kpi-value">--</span><span id="kpi-unit-power" class="kpi-unit">W</span></div>
        </div>
        <div class="kpi-card" data-kpi="eff" role="button" tabindex="0" title="انقر لعرض المعادلة الفيزيائية الحية">
          <div class="kpi-label"><span id="kpi-lbl-eff">الكفاءة اللحظية</span><span class="kpi-sym-wrap"><span class="kpi-fx-badge">ƒ</span><span id="kpi-sym-eff" class="mono">η</span></span></div>
          <div class="kpi-value-row"><span id="kpi-eff" class="kpi-value">--</span><span id="kpi-unit-eff" class="kpi-unit">%</span></div>
        </div>
        <div class="kpi-card" data-kpi="irr" role="button" tabindex="0" title="انقر لعرض المعادلة الفيزيائية الحية">
          <div class="kpi-label"><span id="kpi-lbl-irr">الإشعاع الساقط</span><span class="kpi-sym-wrap"><span class="kpi-fx-badge">ƒ</span><span id="kpi-sym-irr" class="mono">G<sub>T</sub></span></span></div>
          <div class="kpi-value-row"><span id="kpi-irr" class="kpi-value">--</span><span id="kpi-unit-irr" class="kpi-unit">W/m²</span></div>
        </div>
      </div>
    </div>

    <!-- Tap-to-Inspect Live KPI Formula Popover -->
    <div id="kpi-formula-popover" class="kpi-formula-popover" role="dialog" aria-label="المعادلة الفيزيائية الحية">
      <div class="kpi-formula-head">
        <span id="kpi-formula-title" style="font-weight:700;font-size:0.84rem;color:var(--copper-bright)">المعادلة الفيزيائية الحية</span>
        <button id="btn-close-kpi-formula" class="btn sm" type="button" style="min-height:28px;padding:2px 9px">✕</button>
      </div>
      <div id="kpi-formula-eq" class="eq-box" style="font-size:0.74rem;padding:7px 9px"></div>
      <div id="kpi-formula-live" class="eq-box" style="font-size:0.74rem;padding:7px 9px;color:#fde68a;border-color:rgba(217,130,69,0.42)"></div>
    </div>

    <!-- Engineering Showcase Quick Scenarios Modal -->
    <div id="scenarios-backdrop" class="scenarios-backdrop"></div>
    <div id="popover-scenarios" class="scenarios-popover" role="dialog" aria-label="سيناريوهات العرض الهندسي السريعة">
      <div class="sheet-head" style="padding:11px 14px">
        <span class="sheet-title" style="font-size:0.9rem;color:var(--copper-bright)">⚡ سيناريوهات هندسية سريعة</span>
        <button id="btn-close-scenarios" class="btn sm" type="button" style="min-height:30px">✕</button>
      </div>
      <div class="scenarios-list">
        <button class="scenario-card" data-scenario="site_compare" type="button">
          <span class="scenario-title">1. مقارنة الأنظمة الـ 3 على السطح (0→100%)</span>
          <span class="scenario-sub">اختبار تفاعلي حي يعرض FPC وPTC وPV بالتتابع على السطح المختار ويرسّخ النظام الأفضل</span>
        </button>
        <button class="scenario-card" data-scenario="pv_hotspot" type="button">
          <span class="scenario-title">2. النقطة الساخنة 140°C بكاميرا FLIR</span>
          <span class="scenario-sub">تفعيل تظليل خلية مع عطل دايود التمرير وتشغيل الكاميرا الحرارية FLIR فوراً</span>
        </button>
        <button class="scenario-card" data-scenario="shading_fix" type="button">
          <span class="scenario-title">3. مسح الظلال الشامل وتباين الطولي والعرضي</span>
          <span class="scenario-sub">تشغيل دورة مسح 21 ديسمبر الكاملة وإصدار تقرير الفترات المظللة والحل بالمعادلات</span>
        </button>
        <button class="scenario-card" data-scenario="cool_roof" type="button">
          <span class="scenario-title">4. التبريد السلبي للمباني بالظل (Cool Roof)</span>
          <span class="scenario-sub">استعراض خفض حرارة السطح الخرساني ΔT وتوفير كهرباء التكييف السنوية</span>
        </button>
      </div>
    </div>

    <!-- Floating 0%->100% 3-System Morphing Benchmark Stage HUD -->
    <div id="bench-stage-hud" class="bench-stage-hud" aria-live="polite"></div>

    <!-- Active Sub-View Sheet -->
    <section id="section-sheet" class="section-sheet" aria-live="polite"></section>

    <!-- Full-Size On-Demand Charts & Telemetry Modal -->
    <div id="charts-modal-backdrop" class="charts-modal-backdrop"></div>
    <section id="charts-modal" class="charts-modal" aria-label="نافذة المخططات والقراءات الحية"></section>

    <!-- Satellite Roof & Neighbor Obstacle Picker Modal -->
    <div id="roof-map-backdrop" class="roof-map-backdrop"></div>
    <section id="roof-map-modal" class="roof-map-modal" aria-label="تحديد السطح عبر الأقمار الصناعية">
      <div class="roof-map-head">
        <div class="roof-map-title-group">
          <span class="roof-map-title">🛰️ اختيار السطح الحقيقي وتحديد عوائق الجوار</span>
          <span class="roof-map-sub">ارسم حدود السطح لحساب المساحة (m²) والأبعاد، واجلب المناخ وارتفاع المبنى تلقائياً</span>
        </div>
        <button id="btn-roof-map-close" class="btn sm" type="button">إغلاق ×</button>
      </div>

      <div class="roof-map-toolbar">
        <div class="roof-search-box">
          <input id="roof-search-input" class="input-sm" type="search" placeholder="ابحث داخل ليبيا (كلية الهندسة، عين زارة، مصراتة...) أو الصق إحداثيات" />
          <button id="btn-roof-search" class="btn sm" type="button">بحث</button>
          <button id="btn-roof-gps" class="btn sm primary" type="button">📍 موقعي الحالي</button>
          <div id="roof-search-results" class="roof-search-results"></div>
        </div>
        <div class="roof-preset-row">
          <button class="roof-preset-btn" data-preset="engineering_tripoli" type="button">كلية الهندسة</button>
          <button class="roof-preset-btn" data-preset="tripoli_home" type="button">طرابلس</button>
          <button class="roof-preset-btn" data-preset="benghazi_commercial" type="button">بنغازي</button>
          <button class="roof-preset-btn" data-preset="sebha_industrial" type="button">سبها (صناعي)</button>
          <span class="roof-layer-group">
            <button class="roof-layer-btn active" data-layer="hybrid" type="button">قمر حديث</button>
            <button class="roof-layer-btn" data-layer="satellite" type="button">قمر صافي</button>
            <button class="roof-layer-btn" data-layer="osm" type="button">شوارع</button>
          </span>
        </div>
      </div>

      <div class="roof-map-body">
        <div class="roof-canvas-stage">
          <div class="roof-tools-bar">
            <button class="roof-tool-btn active" data-tool="pan" type="button">✋ تحريك</button>
            <button class="roof-tool-btn" data-tool="draw_roof" type="button">✏️ رسم السطح</button>
            <button class="roof-tool-btn" data-tool="place_obs" type="button">🏢 مبنى مجاور</button>
            <button id="btn-roof-undo" class="btn xs" type="button">↩ تراجع</button>
            <button id="btn-roof-new-poly" class="btn xs" type="button">▢ جديد</button>
            <button id="btn-roof-clear-obs" class="btn xs" type="button" style="display:none">× حذف العائق</button>
          </div>

          <div class="roof-canvas-wrap">
            <canvas id="roof-map-canvas"></canvas>
            <div id="roof-map-toast" class="roof-map-toast" aria-live="polite"></div>
            <div class="roof-zoom-controls">
              <button id="btn-roof-zoom-in" class="btn xs" type="button">+</button>
              <span id="roof-zoom-badge" class="roof-zoom-badge num">Z18.0</span>
              <button id="btn-roof-zoom-out" class="btn xs" type="button">−</button>
            </div>
            <div id="roof-tool-hint" class="roof-tool-hint">اسحب للتحريك، قرّب بإصبعين بسلاسة، أو اسحب الزوايا الصفراء لتعديل السطح.</div>
          </div>
        </div>

        <aside class="roof-map-sidebar">
          <div class="roof-stats-grid">
            <div class="roof-stat-box">
              <span class="roof-stat-label">الإحداثيات والتوقيت</span>
              <span id="roof-val-coords" class="roof-stat-val num">—</span>
            </div>
            <div class="roof-stat-box highlight">
              <span class="roof-stat-label">المساحة الفعلية والمتاحة</span>
              <span id="roof-val-area" class="roof-stat-val num">—</span>
            </div>
            <div class="roof-stat-box">
              <span class="roof-stat-label">الأبعاد والتوجيه</span>
              <span id="roof-val-dims" class="roof-stat-val num">—</span>
            </div>
            <div class="roof-stat-box">
              <span class="roof-stat-label">المبنى المجاور للظلال</span>
              <span id="roof-val-obs" class="roof-stat-val num">—</span>
            </div>
            <div class="roof-stat-box">
              <span class="roof-stat-label">مناخ الموقع الحي</span>
              <span id="roof-val-climate" class="roof-stat-val num">—</span>
            </div>
          </div>

          <div class="roof-sliders-box">
            <div class="slider-row">
              <div class="slider-head"><span>ارتفاع المبنى (السطح)</span><span id="val-roof-height" class="num">12 m</span></div>
              <input id="slider-roof-height" type="range" min="3" max="40" step="1" value="12" />
            </div>
            <div class="slider-row">
              <div class="slider-head"><span>ارتفاع المبنى المجاور</span><span id="val-obs-height" class="num">18 m</span></div>
              <input id="slider-obs-height" type="range" min="3" max="45" step="1" value="18" />
            </div>
            <div id="roof-val-intel-status" class="roof-intel-status">جاهز</div>
            <button id="btn-roof-fetch-intel" class="btn sm" type="button" style="width:100%">🔄 تحديث المناخ والارتفاع الحي</button>
          </div>
        </aside>
      </div>

      <div class="roof-sticky-footer">
        <button id="btn-roof-confirm-compare" class="btn primary" type="button">🚀 اعتمد السطح وقارن الأنظمة الـ 3 (0→100%)</button>
        <button id="btn-roof-confirm-shading" class="btn" type="button">⛅ محاكاة التظليل 3D</button>
      </div>
    </section>

    <!-- Slide-out Categorized RTL Drawer -->
    <div id="drawer-backdrop" class="drawer-backdrop"></div>
    <aside id="nav-drawer" class="nav-drawer" aria-label="قائمة الأقسام المصنّفة"></aside>

    <!-- Secret Mode: Tiny Active Pill + On-Demand Pop-up Modal -->
    <div id="secret-pill" class="secret-pill" aria-label="شريط الوضع السري"></div>
    <div id="secret-backdrop" class="secret-backdrop"></div>
    <aside id="secret-sheet" class="secret-sheet" aria-label="شرح الأداة المنبثق"></aside>

    <!-- Toast Notification -->
    <div id="toast-banner" class="toast-banner" role="status"></div>
  `;
}

/**
 * Renders the spacious Full-Size On-Demand Charts & Telemetry Modal for the active solar system.
 */
export function renderChartsModalHTML(modalEl, state, computed) {
  const sys = state.activeSystem;
  const { sunEvents, twin, daily, ptcEval, ptcDaily, pvEval, pvDaily, shadingData } = computed;

  if (state.activeView === 'shading' && shadingData) {
    const hm = shadingData.heatmap;
    const inst = shadingData.instant;
    const optD = shadingData.optCurve?.bestPitch?.pitchM || state.shading.pitchM;
    modalEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title" style="color:#38bdf8">تحليلات التظليل السنوية الكاملة (PVsyst Suite — 12×24 & Horizon)</span>
        <div class="btn-row">
          <button id="btn-close-charts-modal" class="btn sm primary" type="button">إغلاق والعودة للـ 3D ×</button>
        </div>
      </div>
      <div class="sheet-body" style="padding:14px;gap:12px">
        <div class="summary-grid">
          <div class="stat-mini"><span class="stat-mini-label">معامل الوصول الشمسي (SAF)</span><span class="stat-mini-val num" style="color:${hm.safPct >= 92 ? '#4ade80' : '#fbbf24'}">${hm.safPct.toFixed(1)}%</span></div>
          <div class="stat-mini"><span class="stat-mini-label">فقد التظليل السنوي</span><span class="stat-mini-val num" style="color:#fca5a5">-${hm.annualShadingLossPct.toFixed(1)}%</span></div>
          <div class="stat-mini"><span class="stat-mini-label">تغطية السطح (GCR) / المثالي</span><span class="stat-mini-val num">${inst.gcrPct.toFixed(0)}% | D*=${optD.toFixed(2)}m</span></div>
          <div class="stat-mini"><span class="stat-mini-label">ساعات التظليل السنوية</span><span class="stat-mini-val num">${hm.shadedHoursYr} ساعة/سنة</span></div>
        </div>
        <div class="charts-modal-grid">
          <div class="card-block">
            <div class="card-block-title">مصفوفة الوصول الشمسي السنوية (12 شهراً × 24 ساعة)</div>
            <canvas id="modal-sh-heatmap" class="chart-canvas" style="height:215px"></canvas>
          </div>
          <div class="card-block">
            <div class="card-block-title">مخطط الأفق الفلكي وإسقاط العوائق (Sun-Path Horizon)</div>
            <canvas id="modal-sh-horizon" class="chart-canvas" style="height:215px"></canvas>
          </div>
        </div>
        <div class="card-block">
          <div class="card-block-title">منحنى المقايضة الهندسية: المسافة D مقابل تغطية السطح (GCR%) وفقد التظليل وعائد السطح</div>
          <canvas id="modal-sh-tradeoff" class="chart-canvas" style="height:190px"></canvas>
        </div>
      </div>
    `;
    return;
  }

  let title = 'المخططات والقراءات الحية — المجمّع المسطّح (FPC)';
  let kpiStrip = '';
  let chartBlocks = '';

  if (sys === 'concentrator') {
    const a = ptcEval.actual;
    title = 'المخططات والقراءات الحية — المجمّع المركّز (PTC)';
    kpiStrip = `
      <div class="stat-mini"><span class="stat-mini-label">الإنتاج اليومي</span><span class="stat-mini-val num">${ptcDaily.totalKwh.toFixed(2)} kWh/d</span></div>
      <div class="stat-mini"><span class="stat-mini-label">زاوية التتبّع / عامل الالتقاط γ</span><span class="stat-mini-val num">${a.appliedTrackingDeg.toFixed(1)}° | ${(a.gamma * 100).toFixed(0)}%</span></div>
      <div class="stat-mini"><span class="stat-mini-label">حرارة الزيت / الغلاف الزجاجي</span><span class="stat-mini-val num">${a.tOut.toFixed(0)}°C | ${a.tGlassEnvelope.toFixed(0)}°C</span></div>
      <div class="stat-mini"><span class="stat-mini-label">الإشعاع المباشر DNI / نسبة التركيز</span><span class="stat-mini-val num">${Math.round(a.dniEff)} W/m² | ${a.concentrationRatio.toFixed(1)}×</span></div>
    `;
    chartBlocks = `
      <div class="card-block">
        <div class="card-block-title">منحنى الإنتاج الحراري اليومي (24 ساعة — DNI)</div>
        <canvas id="modal-chart-daily" class="chart-canvas" style="height:210px"></canvas>
      </div>
      <div class="card-block">
        <div class="card-block-title">منحنى كفاءة المركّز (PTC) مقابل المسطّح</div>
        <canvas id="modal-chart-primary" class="chart-canvas" style="height:210px"></canvas>
      </div>
    `;
  } else if (sys === 'pv') {
    const a = pvEval.actual;
    title = 'المخططات والقراءات الحية — النظام الكهروضوئي (PV)';
    kpiStrip = `
      <div class="stat-mini"><span class="stat-mini-label">الإنتاج الكهربائي اليومي</span><span class="stat-mini-val num">${pvDaily.totalKwh.toFixed(2)} kWh/d</span></div>
      <div class="stat-mini"><span class="stat-mini-label">نقطة القدرة العظمى MPP</span><span class="stat-mini-val num">${a.vMp.toFixed(1)} V | ${a.iMp.toFixed(2)} A</span></div>
      <div class="stat-mini"><span class="stat-mini-label">V_oc / I_sc / عامل الملء FF</span><span class="stat-mini-val num">${a.vOc.toFixed(1)}V | ${a.iSc.toFixed(1)}A | ${(a.fillFactor * 100).toFixed(0)}%</span></div>
      <div class="stat-mini"><span class="stat-mini-label">حرارة الخلايا / نسبة الأداء PR</span><span class="stat-mini-val num">${a.tCellNominal.toFixed(1)}°C | ${(a.performanceRatio * 100).toFixed(0)}%</span></div>
    `;
    chartBlocks = `
      <div class="card-block">
        <div class="card-block-title">منحنيات الخواص الكهربائية الحية (I–V و P–V مع MPP)</div>
        <canvas id="modal-chart-primary" class="chart-canvas" style="height:220px"></canvas>
      </div>
      <div class="card-block">
        <div class="card-block-title">منحنى الإنتاج الكهربائي اليومي (24 ساعة)</div>
        <canvas id="modal-chart-daily" class="chart-canvas" style="height:220px"></canvas>
      </div>
    `;
  } else {
    kpiStrip = `
      <div class="stat-mini"><span class="stat-mini-label">الطاقة الحرارية اليومية</span><span class="stat-mini-val num">${daily.dailyEnergyKwh.toFixed(2)} kWh/d</span></div>
      <div class="stat-mini"><span class="stat-mini-label">الشروق / الغروب</span><span class="stat-mini-val num">${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}</span></div>
      <div class="stat-mini"><span class="stat-mini-label">ذروة القدرة / الحرارة</span><span class="stat-mini-val num">${Math.round(daily.peakPowerW)} W | ${daily.peakTempC.toFixed(1)}°C</span></div>
      <div class="stat-mini"><span class="stat-mini-label">الكفاءة اللحظية / الفقد U_L</span><span class="stat-mini-val num">${(twin.actual.efficiency * 100).toFixed(1)}% | ${twin.actual.ul.toFixed(1)}</span></div>
    `;
    chartBlocks = `
      <div class="card-block">
        <div class="card-block-title">منحنى الإنتاج الحراري اليومي (24 ساعة)</div>
        <canvas id="modal-chart-daily" class="chart-canvas" style="height:210px"></canvas>
      </div>
      <div class="card-block">
        <div class="card-block-title">منحنى الكفاءة القياسي ASHRAE 93</div>
        <canvas id="modal-chart-primary" class="chart-canvas" style="height:210px"></canvas>
      </div>
    `;
  }

  modalEl.innerHTML = `
    <div class="sheet-head">
      <span class="sheet-title" style="color:var(--copper-bright)">${title}</span>
      <div class="btn-row">
        <button id="btn-modal-export-csv" class="btn sm" type="button">⬇ تصدير Excel CSV</button>
        <button id="btn-close-charts-modal" class="btn sm primary" type="button">إغلاق والعودة للـ 3D ×</button>
      </div>
    </div>
    <div class="sheet-body" style="padding:14px;gap:12px">
      <div class="summary-grid">${kpiStrip}</div>
      <div class="charts-modal-grid">${chartBlocks}</div>
      <div class="card-block">
        <div class="card-block-title">ميزان الطاقة اللحظي (Energy Sankey)</div>
        <div id="modal-sankey"></div>
      </div>
    </div>
  `;
}

export function renderBenchStageHud(hudEl, state) {
  if (!hudEl) return;
  const bench = state.benchmark;
  if (!bench || !bench.running) {
    hudEl.classList.remove('open');
    hudEl.dataset.phase = '';
    hudEl.innerHTML = '';
    return;
  }

  hudEl.classList.add('open');
  const pct = Math.max(0, Math.min(100, Math.round(bench.progress || 0)));
  const phaseMap = {
    flatplate: { step: '1/3', name: 'السخان المسطّح (FPC)', color: '#fb923c' },
    concentrator: { step: '2/3', name: 'المركّز الشمسي المكافئ (PTC)', color: '#a78bfa' },
    pv: { step: '3/3', name: 'الألواح الكهروضوئية (PV)', color: '#38bdf8' }
  };
  const info = phaseMap[bench.phase] || phaseMap.flatplate;
  const phaseOrder = ['flatplate', 'concentrator', 'pv'];
  const activeIdx = phaseOrder.indexOf(bench.phase);

  if (hudEl.dataset.phase === bench.phase && hudEl.querySelector('#bench-hud-pct')) {
    const pctEl = hudEl.querySelector('#bench-hud-pct');
    const barEl = hudEl.querySelector('#bench-hud-bar');
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
    return;
  }

  hudEl.dataset.phase = bench.phase;
  const pillsHtml = phaseOrder.map((pid, i) => {
    const label = pid === 'flatplate' ? 'FPC' : pid === 'concentrator' ? 'PTC' : 'PV';
    const cls = i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'wait';
    return `<span class="bench-hud-pill ${cls}">${i < activeIdx ? '✓ ' : ''}${label}</span>`;
  }).join('');

  hudEl.innerHTML = `
    <div class="bench-hud-top">
      <span class="bench-hud-badge" style="color:${info.color}">اختبار ${info.step} • ${info.name}</span>
      <span id="bench-hud-pct" class="bench-hud-pct num">${pct}%</span>
    </div>
    <div class="bench-hud-track"><div id="bench-hud-bar" class="bench-hud-bar" style="width:${pct}%;background:${info.color}"></div></div>
    <div class="bench-hud-foot">
      <div class="bench-hud-pills">${pillsHtml}</div>
      <button id="btn-bench-hud-skip" class="btn xs" type="button">تخطي للمتصدّر ⏭</button>
    </div>
  `;
}

function renderRoofBenchmarkSection(state) {
  const roof = state.siteRoof;
  const areaM2 = Math.round(roof?.metrics?.areaM2 || 180);
  const usableM2 = Math.round(roof?.metrics?.usableAreaM2 || 140);
  const lenM = (roof?.metrics?.lengthM || 18).toFixed(1);
  const widM = (roof?.metrics?.widthM || 10).toFixed(1);
  const heightM = roof?.roofHeightM || 15;
  const obsTxt = roof?.obstacleMetrics
    ? `عائق مجاور: ${roof.obstacleMetrics.distanceM} m (${roof.obstacleMetrics.relHeightM > 0 ? `+${roof.obstacleMetrics.relHeightM}m` : 'منخفض'})`
    : 'بدون عوائق جوار محيطة';
  const locationName = roof?.label || `${state.lat.toFixed(2)}°, ${state.lon.toFixed(2)}°`;

  const bench = state.benchmark || { running: false, progress: 0, phase: 'idle', result: null };
  let benchStatusHtml = '';

  if (bench.running) {
    const pct = Math.max(0, Math.min(100, Math.round(bench.progress || 0)));
    const phaseOrder = ['flatplate', 'concentrator', 'pv'];
    const activeIdx = phaseOrder.indexOf(bench.phase);
    const meta = {
      flatplate: { title: 'السخان المسطّح (FPC)', sub: 'اختبار الكفاءة الحرارية على السطح' },
      concentrator: { title: 'المركّز الشمسي (PTC)', sub: 'فحص شروط المساحة ≥120 m² وDNI' },
      pv: { title: 'الألواح الكهروضوئية (PV)', sub: 'تقدير القدرة الكلية والعائد الكهربائي' }
    };
    const candMap = bench.result?.candidatesById || {};
    const stepCardsHtml = phaseOrder.map((pid, idx) => {
      const stateCls = idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'wait';
      const cand = candMap[pid];
      const statusTxt = idx < activeIdx
        ? (cand?.eligible === false ? `غير مؤهل (${cand.score})` : `انتهى: ${cand?.score ?? '—'}/100`)
        : idx === activeIdx
          ? 'جاري المحاكاة والقياس على 3D...'
          : 'في الانتظار...';
      return `
        <div class="bench-step-card ${stateCls}" data-bench-id="${pid}">
          <div class="bench-step-title">${meta[pid].title}</div>
          <div class="bench-step-sub">${statusTxt}</div>
        </div>
      `;
    }).join('');

    benchStatusHtml = `
      <div id="bench-live-card" class="bench-live-card">
        <div class="bench-live-head">
          <span>⚙️ جاري تقييم ومقارنة الأنظمة الـ 3 على سطحك الفعلي...</span>
          <span id="bench-live-pct" class="num" style="color:var(--copper-bright);font-weight:800">${pct}%</span>
        </div>
        <div class="bench-live-track">
          <div id="bench-live-bar" class="bench-live-bar" style="width:${pct}%"></div>
        </div>
        <div class="bench-steps-grid">${stepCardsHtml}</div>
        <div style="display:flex;justify-content:flex-end;margin-top:6px">
          <button id="btn-bench-skip" class="btn sm" type="button">تخطي وعرض النتيجة النهائية ⏭</button>
        </div>
      </div>
    `;
  } else if (bench.result) {
    const res = bench.result;
    const w = res.winner;
    const rowsHtml = res.ranked.map((c, idx) => `
      <tr class="${c.id === res.winnerId ? 'bench-row-winner' : ''}">
        <td>${idx === 0 ? '🏆 #1' : `#${idx + 1}`}</td>
        <td><strong>${c.shortAr}</strong></td>
        <td class="num">${c.score}/100</td>
        <td class="num">${c.unitLabel}</td>
        <td class="num">${c.annualKwh.toLocaleString('en-US')} ${c.energyUnit === 'kWh_e' ? 'kWhₑ' : 'kWhₜₕ'}</td>
        <td class="num">$${c.annualSavingsUsd.toLocaleString('en-US')}</td>
        <td class="num">${c.paybackYears} yr | $${c.lcoeUsdKwh}</td>
        <td><span class="bench-elig-pill ${c.eligible ? 'ok' : 'no'}">${c.eligibilityLabel}</span></td>
      </tr>
    `).join('');

    const reasonsHtml = res.reasons.map((r) => `<li class="bench-reason-item">${r}</li>`).join('');
    const tradeoffsHtml = res.runnerUpTradeoffs.map((t) => `
      <div class="bench-tradeoff-item">
        <div class="bench-tradeoff-title">${t.title}</div>
        <div class="bench-tradeoff-detail">${t.detail}</div>
      </div>
    `).join('');

    benchStatusHtml = `
      <div id="bench-winner-card" class="bench-winner-card">
        <div class="bench-winner-head">
          <div>
            <div class="bench-winner-eyebrow">النتيجة النهائية لاختبار السطح (100%)</div>
            <div class="bench-winner-title">🏆 النظام الأنسب لسطحك: ${w.nameAr}</div>
          </div>
          <div class="bench-winner-score num">${w.score}<span>/100</span></div>
        </div>
        <div class="bench-winner-kpis">
          <span>المساحة المستغلة: <strong class="num">${res.usableAreaM2} m²</strong></span>
          <span>التركيب المقترح: <strong class="num">${w.unitLabel}</strong></span>
          <span>التوفير السنوي: <strong class="num">$${w.annualSavingsUsd.toLocaleString('en-US')}/yr</strong></span>
          <span>الاسترداد / IRR: <strong class="num">${w.paybackYears} yr (${w.irrPct}%)</strong></span>
        </div>
        <div class="bench-reasons-box">
          <div class="bench-subhead">لماذا تم ترشيح هذا النظام تحديداً؟</div>
          <ul class="bench-reasons-list">${reasonsHtml}</ul>
        </div>
        <div class="bench-table-wrap">
          <table class="bench-table">
            <thead>
              <tr>
                <th>الترتيب</th>
                <th>النظام</th>
                <th>التقييم</th>
                <th>السعة على السطح</th>
                <th>الإنتاج السنوي</th>
                <th>العائد/سنة</th>
                <th>استرداد | LCOE</th>
                <th>الأهلية</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div class="bench-tradeoffs-grid">${tradeoffsHtml}</div>
        <div class="bench-handoff-row">
          <button id="btn-bench-to-shading" class="btn sm primary" type="button">⛅ فحص الظل والسطح في الاستوديو 3D</button>
          <button id="btn-bench-to-sizing" class="btn sm" type="button">📊 تحليل التكلفة والعائد 25 سنة للنظام الفائز</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="roof-bench-shell">
      <div class="roof-active-strip">
        <div class="roof-active-info">
          <span class="roof-active-name">🛰️ ${locationName}</span>
          <span class="roof-active-meta num">${areaM2} m² (متاح ${usableM2} m²) · ${lenM}×${widM} m · ارتفاع ${heightM} m · ${obsTxt}</span>
        </div>
        <div class="btn-row">
          <button id="btn-cmp-open-map" class="btn sm" type="button">🛰️ اختر / ارسم السطح من الخريطة</button>
          <button id="btn-cmp-run-bench" class="btn sm primary" type="button">🚀 ابدأ مقارنة الأنظمة الـ 3 (0→100%)</button>
        </div>
      </div>
      ${benchStatusHtml}
    </div>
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
  sheetEl.classList.toggle(
    'wide',
    view === 'report' || view === 'compare' || view === 'sizing' || view === 'audit'
  );
  sheetEl.classList.toggle('full-overlay', view === 'report' || view === 'ar');
  sheetEl.classList.toggle('compact', state.panelCompact && view !== 'report' && view !== 'ar');

  const {
    sunEvents, irr, twin, daily, ptcEval, ptcDaily, pvEval, pvDaily,
    compareMetrics, sizingRes, auditRes, orientLossPct, shadingData,
    maintenanceDecision, siteSuitability, pvMaxCellTemp
  } = computed;
  const opt = dailyOptimalOrientation(state.lat, state.dayOfYear);
  const compactLabel = state.panelCompact ? 'توسيع ▴' : 'تصغير للـ 3D ▾';

  if (view === 'shading' && shadingData) {
    const sh = state.shading;
    const inst = shadingData.instant;
    const hm = shadingData.heatmap;
    const ben = shadingData.benefit;
    const obsLoss = shadingData.obsLoss;
    const safePitch = shadingData.safePitchWinter;
    const optD = shadingData.optCurve?.bestPitch?.pitchM || safePitch;
    const scanPct = Math.max(0, Math.min(100, Math.round(((state.civilHour - 6.5) / 11.0) * 100)));

    let scanBannerHtml = `
      <div class="roof-sh-strip">
        <span class="roof-sh-meta">🛰️ السطح: <strong>${state.siteRoof?.label || `${state.lat.toFixed(2)}°, ${state.lon.toFixed(2)}°`}</strong> (${Math.round(sh.roofAreaM2 || 120)} m²${state.siteRoof?.obstacleMetrics ? ` | عائق ${state.siteRoof.obstacleMetrics.distanceM}m` : ''})</span>
        <div class="btn-row">
          <button id="btn-sh-open-map" class="btn xs" type="button">🛰️ تعديل السطح</button>
          <button id="btn-sh-run-bench" class="btn xs primary" type="button">🚀 قارن الـ 3 أنظمة (0→100%)</button>
        </div>
      </div>
    `;
    if (sh.scanningDay) {
      scanBannerHtml += `
        <div class="fault-sub-panel" style="border-color:rgba(56,189,248,0.6);background:rgba(14,165,233,0.1)">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.78rem;font-weight:700;color:#7dd3fc">
            <span>🔍 جارٍ مسح اليوم كاملاً (06:30 – 17:30)...</span>
            <span id="sh-scan-pct" class="num">${scanPct}%</span>
          </div>
          <div class="scan-progress-track">
            <div id="sh-scan-progress-fill" class="scan-progress-fill" style="width:${scanPct}%"></div>
          </div>
        </div>
      `;
    } else if (sh.scanReport) {
      const rep = sh.scanReport;
      const af = rep.appliedFix;
      const appliedFixHtml = af
        ? `<div style="font-size:0.74rem;color:#bbf7d0;background:rgba(20,83,45,0.45);padding:7px 9px;border-radius:7px;border:1px solid rgba(74,222,128,0.45)">
            <div><strong>✓ تم تطبيق الحل (${af.label}):</strong></div>
            <div>ارتفع SAF من <span class="num">${af.fromSafPct.toFixed(1)}%</span> ← <strong class="num" style="color:#4ade80">${af.toSafPct.toFixed(1)}%</strong> · مكسب سنوي فعلي <strong class="num" style="color:#4ade80">+${Math.round(af.gainKwhYr).toLocaleString('en-US')} kWh/yr (+$${Math.round(af.gainUsdYr).toLocaleString('en-US')}/yr)</strong></div>
          </div>`
        : '';

      const intervalsHtml = rep.intervals
        .map(
          (iv) => `
          <button class="scan-interval-row" data-jump-hour="${iv.peakHour}" type="button" title="انقر للانتقال إلى هذه الساعة على المجسم 3D">
            <span class="num" style="font-weight:700;color:${iv.isEdgeSun ? '#94a3b8' : '#fde68a'}">${iv.startStr} – ${iv.endStr}</span>
            <span style="color:var(--ink-secondary);flex:1;text-align:right">${iv.cause}${iv.isEdgeSun ? ' (أطراف النهار)' : ''}</span>
            <span class="num" style="color:${iv.isEdgeSun ? '#cbd5e1' : '#fca5a5'};font-weight:700">-${iv.peakElecPct}%</span>
          </button>`
        )
        .join('');

      if (!rep.intervals.length || rep.peakClear) {
        const clearTitle = !rep.intervals.length
          ? '✓ اكتمل المسح الكامل — صفر فترات تظليل طوال اليوم!'
          : '✓ ساعات الذروة (08:30 – 15:30) خالية تماماً من الظلال!';
        const edgeNote = rep.edgeOnly
          ? `<div style="font-size:0.72rem;color:var(--ink-secondary)">توجد ${rep.intervals.length} فترة شمس منخفضة عند الشروق/الغروب فقط (خارج نافذة الذروة 08:30–15:30) وتأثيرها السنوي مهمل (SAF = <span class="num">${rep.beforeAfter.beforeSafPct.toFixed(1)}%</span>).</div>`
          : '';
        scanBannerHtml = `
          <div class="fault-sub-panel" style="border-color:rgba(34,197,94,0.6);background:rgba(34,197,94,0.1)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span style="font-weight:700;font-size:0.82rem;color:#86efac">${clearTitle}</span>
              <button id="btn-sh-clear-report" class="btn sm" type="button" style="min-height:30px">إغلاق</button>
            </div>
            ${
              appliedFixHtml ||
              `<div style="font-size:0.74rem;color:var(--ink-secondary)">
                الوصول الشمسي السنوي (SAF): <strong class="num" style="color:#4ade80">${rep.beforeAfter.beforeSafPct.toFixed(1)}%</strong> — التصميم خالٍ من الظلال خلال ساعات الذروة.
              </div>`
            }
            ${edgeNote}
            ${rep.edgeOnly ? `<div style="display:flex;flex-direction:column;gap:4px">${intervalsHtml}</div>` : ''}
          </div>
        `;
      } else {
        const ba = rep.beforeAfter;
        const landHint =
          rep.landscapeBenefitHint && rep.landscapeBenefitHint.safGainPct >= 1.0
            ? `<div style="font-size:0.72rem;color:#7dd3fc">💡 التحويل لوضع Landscape يرفع SAF من <span class="num">${ba.beforeSafPct.toFixed(1)}%</span> إلى <span class="num">${rep.landscapeBenefitHint.landscapeSafPct.toFixed(1)}%</span>.</div>`
            : '';

        scanBannerHtml = `
          <div class="fault-sub-panel" style="border-color:rgba(245,158,11,0.65);background:rgba(245,158,11,0.09)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span style="font-weight:700;font-size:0.82rem;color:#fde68a">⚠ نتائج المسح الشامل: ${rep.intervals.length} فترة تظليل (${rep.totalShadedHoursDay.toFixed(1)} ساعة)</span>
              <button id="btn-sh-clear-report" class="btn sm" type="button" style="min-height:28px;padding:2px 8px">✕</button>
            </div>
            ${appliedFixHtml}
            <div style="display:flex;flex-direction:column;gap:5px">${intervalsHtml}</div>
            <div style="font-size:0.73rem;color:var(--ink-secondary);background:rgba(8,12,18,0.6);padding:7px 9px;border-radius:7px;border:1px solid var(--border-hairline)">
              <div><strong>أثر الحل المقترح بالمعادلات (قبل ← بعد):</strong></div>
              <div>SAF: <span class="num">${ba.beforeSafPct.toFixed(1)}%</span> ← <strong class="num" style="color:#4ade80">${ba.afterSafPct.toFixed(1)}%</strong> · مكسب سنوي <strong class="num" style="color:#4ade80">+${Math.round(ba.gainKwhYr).toLocaleString('en-US')} kWh/yr (+$${Math.round(ba.gainUsdYr).toLocaleString('en-US')}/yr)</strong></div>
            </div>
            ${landHint}
            <div class="btn-row">
              ${rep.needsRowFix ? `<button id="btn-sh-autofix-rows" class="btn sm primary" type="button">✨ تصليح الصفوف (D=${rep.recommendedPitchM.toFixed(2)}m)</button>` : ''}
              ${rep.needsObsFix ? `<button id="btn-sh-autofix-obs" class="btn sm primary" type="button">↔ ارتداد العائق (${rep.recommendedSetbackM.toFixed(1)}m)</button>` : ''}
              ${sh.orientationMode === 'portrait' ? `<button id="btn-sh-switch-land" class="btn sm" type="button">⇄ تحويل للعرضي</button>` : ''}
            </div>
          </div>
        `;
      }
    }

    let subBodyHtml = '';
    if (sh.subTab === 'obstacles') {
      const obsOn = sh.obstacleType !== 'none';
      subBodyHtml = `
        <div class="card-block">
          <div class="card-block-title">إضافة عائق محيط 3D (لحساب الارتداد الآمن والخسارة المعزولة)</div>
          <div class="btn-row">
            <button class="btn sm ${sh.obstacleType === 'none' ? 'primary' : ''}" data-sh-obs="none" type="button">بدون عائق</button>
            <button class="btn sm ${sh.obstacleType === 'parapet' ? 'primary' : ''}" data-sh-obs="parapet" type="button">+ جدار سطح</button>
            <button class="btn sm ${sh.obstacleType === 'building' ? 'primary' : ''}" data-sh-obs="building" type="button">+ مبنى مجاور</button>
            <button class="btn sm ${sh.obstacleType === 'tower' ? 'primary' : ''}" data-sh-obs="tower" type="button">+ برج/مدخنة</button>
          </div>
          ${
            obsOn
              ? `<div class="fault-sub-panel">
                  <div class="field-group">
                    <label class="field-label" for="slider-sh-obsh"><span>ارتفاع العائق (H)</span><span id="val-sh-obsh" class="num">${sh.obstacleHeightM.toFixed(1)} m</span></label>
                    <input id="slider-sh-obsh" type="range" min="1.2" max="16" step="0.3" value="${sh.obstacleHeightM}" />
                  </div>
                  <div class="field-group">
                    <label class="field-label" for="slider-sh-obsd"><span>المسافة عن الصفوف (Dist)</span><span id="val-sh-obsd" class="num">${sh.obstacleDistM.toFixed(1)} m</span></label>
                    <input id="slider-sh-obsd" type="range" min="2.5" max="20" step="0.5" value="${sh.obstacleDistM}" />
                  </div>
                  <div class="field-group">
                    <label class="field-label" for="slider-sh-obsaz"><span>اتجاه العائق (Azimuth — 180° جنوب)</span><span id="val-sh-obsaz" class="num">${Math.round(sh.obstacleAzDeg)}°</span></label>
                    <input id="slider-sh-obsaz" type="range" min="0" max="355" step="5" value="${sh.obstacleAzDeg}" />
                  </div>
                </div>
                ${
                  obsLoss?.active
                    ? `<div class="card-block" style="border-color:rgba(245,158,11,0.45)">
                        <div class="card-block-title">تحليل الأثر المعزول للعائق ومسافة الارتداد الآمنة (Setback)</div>
                        <div class="summary-grid">
                          <div class="stat-mini"><span class="stat-mini-label">خسارة العائق المعزولة</span><span id="sh-obs-loss-pct" class="stat-mini-val num" style="color:#fca5a5">-${obsLoss.lossPct.toFixed(1)}% (${obsLoss.lostHoursYr}h)</span></div>
                          <div class="stat-mini"><span class="stat-mini-label">الفقد المالي السنوي للعائق</span><span id="sh-obs-loss-usd" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(obsLoss.lostKwhYr)} kWh | -$${Math.round(obsLoss.lostUsdYr)}</span></div>
                        </div>
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.75rem">
                          <span>مسافة الارتداد الآمنة المقترحة: <strong id="sh-obs-setback" class="num" style="color:var(--copper-bright)">${obsLoss.setbackM.toFixed(1)} m</strong></span>
                          <button id="btn-sh-apply-setback" class="btn sm primary" type="button">تطبيق الارتداد الآمن (${obsLoss.setbackM.toFixed(1)}m)</button>
                        </div>
                      </div>`
                    : ''
                }`
              : `<div style="font-size:0.74rem;color:var(--ink-muted)">الموقع مفتوح حالياً بدون عوائق محيطة؛ أضف مبنى أو جدار سطح لحساب مسافة الارتداد الآمنة وخسارته السنوية المعزولة.</div>`
          }
        </div>
        <div class="summary-grid">
          <div class="stat-mini"><span class="stat-mini-label">الوصول الشمسي السنوي (SAF)</span><span id="sh-saf-val" class="stat-mini-val num" style="color:${hm.safPct >= 92 ? '#4ade80' : '#fbbf24'}">${hm.safPct.toFixed(1)}%</span></div>
          <div class="stat-mini"><span class="stat-mini-label">فقد التظليل / ساعات الظل</span><span id="sh-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${hm.annualShadingLossPct.toFixed(1)}% | ${hm.shadedHoursYr}h</span></div>
        </div>
        <button class="btn primary" data-action="open-charts" type="button" style="width:100%">📊 فتح مصفوفة 12×24 ومخطط الأفق الفلكي الكامل</button>
      `;
    } else if (sh.subTab === 'benefit') {
      subBodyHtml = `
        <div class="card-block">
          <div class="card-block-title">الاستفادة الإيجابية المزدوجة من الظل (Shade as an Asset)</div>
          <div class="btn-row">
            <button class="btn sm ${sh.benefitMode === 'cooling' ? 'primary' : ''}" data-sh-benefit="cooling" type="button">تبريد المباني</button>
            <button class="btn sm ${sh.benefitMode === 'carport' ? 'primary' : ''}" data-sh-benefit="carport" type="button">مواقف سيارات EV</button>
            <button class="btn sm ${sh.benefitMode === 'agrivoltaics' ? 'primary' : ''}" data-sh-benefit="agrivoltaics" type="button">زراعة شمسية</button>
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-sh-area"><span>مساحة السطح / الموقع الكلية</span><span id="val-sh-area" class="num">${sh.roofAreaM2} m²</span></label>
            <input id="slider-sh-area" type="range" min="40" max="1000" step="20" value="${sh.roofAreaM2}" />
          </div>
          ${
            sh.benefitMode === 'cooling'
              ? `<div class="btn-row">
                  <button id="btn-sh-insul" class="btn sm ${sh.roofInsulated ? 'active' : ''}" type="button">${sh.roofInsulated ? 'سقف معزول (U=0.72)' : 'سقف خرساني غير معزول (U=1.65)'}</button>
                  <span style="font-size:0.73rem;color:var(--ink-muted)">COP المكيّف: <strong class="num">${sh.acCop.toFixed(1)}</strong></span>
                </div>`
              : ''
          }
        </div>
        <div class="summary-grid">
          <div class="stat-mini"><span class="stat-mini-label">الطاقة الشمسية المنتجة سنوياً</span><span id="sh-ben-gen" class="stat-mini-val num" style="color:var(--copper-bright)">${Math.round(ben.solarGenKwhYr).toLocaleString('en-US')} kWh/yr</span></div>
          <div class="stat-mini"><span class="stat-mini-label">${ben.primaryMetricLabel}</span><span id="sh-ben-p1" class="stat-mini-val num" style="color:#4ade80">${ben.primaryMetricVal}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">${ben.secondaryMetricLabel}</span><span id="sh-ben-p2" class="stat-mini-val num">${ben.secondaryMetricVal}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">العائد المزدوج / خفض CO₂</span><span id="sh-ben-roi" class="stat-mini-val num" style="color:#4ade80">$${Math.round(ben.totalBenefitUsdYr).toLocaleString('en-US')}/yr | ${ben.co2TonsYr.toFixed(1)} t</span></div>
        </div>
      `;
    } else {
      // Tab 1: Row Spacing + Portrait/Landscape + Live P-V Preview + Full-Day Scan & 4-Season Audit
      const fourSeasonsHtml = sh.showFourSeasons
        ? `<div class="fault-sub-panel">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong style="font-size:0.78rem;color:var(--copper-bright)">نتائج مسح الفصول الأربعة (9:00 ص – 3:00 م)</strong>
              <button id="btn-sh-fix-all-seasons" class="btn sm primary" type="button">تصفير كل الظلال ✓</button>
            </div>
            ${shadingData.fourSeasons
              .map(
                (fs) => `<div style="display:flex;justify-content:space-between;font-size:0.73rem;border-bottom:1px solid var(--border-hairline);padding:4px 0">
                  <span>${fs.name}</span>
                  <span style="color:${fs.clear ? '#4ade80' : '#fca5a5'};font-weight:700">${
                    fs.clear ? '✓ سليم' : `⚠ ظل ${fs.worstHourStr} (-${fs.worstElecPct}%)`
                  }</span>
                </div>`
              )
              .join('')}
          </div>`
        : '';

      subBodyHtml = `
        <div class="summary-grid">
          <div class="stat-mini"><span class="stat-mini-label">المسافة D / الآمنة شتاءً</span><span id="sh-pitch-kpi" class="stat-mini-val num">${sh.pitchM.toFixed(2)}m | ${safePitch.toFixed(2)}m</span></div>
          <div class="stat-mini"><span class="stat-mini-label">تغطية السطح (GCR)</span><span id="sh-gcr-kpi" class="stat-mini-val num">${inst.gcrPct.toFixed(0)}%</span></div>
          <div class="stat-mini"><span class="stat-mini-label">الوصول الشمسي (SAF)</span><span id="sh-saf-kpi" class="stat-mini-val num" style="color:${hm.safPct >= 92 ? '#4ade80' : '#fbbf24'}">${hm.safPct.toFixed(1)}%</span></div>
          <div class="stat-mini"><span class="stat-mini-label">الفقد الكهربائي اللحظي</span><span id="sh-elec-kpi" class="stat-mini-val num" style="color:${inst.arrayElecLoss > 0.05 ? '#fca5a5' : '#4ade80'}">-${Math.round(inst.arrayElecLoss * 100)}%</span></div>
        </div>

        <div class="card-block">
          <div class="field-group">
            <label class="field-label" for="slider-sh-pitch">
              <span>المسافة بين الصفوف (Pitch D)</span>
              <span id="val-sh-pitch" class="num">${sh.pitchM.toFixed(2)} m</span>
            </label>
            <input id="slider-sh-pitch" type="range" min="1.35" max="5.5" step="0.05" value="${sh.pitchM}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-sh-hour">
              <span>ساعة فحص الظل (اليوم ${state.dayOfYear === 355 ? '21 ديسمبر' : state.dayOfYear === 172 ? '21 يونيو' : `يوم ${state.dayOfYear}`})</span>
              <span id="val-sh-hour" class="num">${formatHoursToClock(state.civilHour)}</span>
            </label>
            <input id="slider-sh-hour" type="range" min="6.5" max="17.5" step="0.1" value="${state.civilHour}" />
          </div>
          <div class="field-group">
            <div class="field-label"><span>توجيه الألواح (لاحظ الفارق الكهربائي ضد الظل!)</span></div>
            <div class="btn-row">
              <button class="btn sm ${sh.orientationMode === 'portrait' ? 'primary' : ''}" data-sh-orient="portrait" type="button">طولي Portrait</button>
              <button class="btn sm ${sh.orientationMode === 'landscape' ? 'primary' : ''}" data-sh-orient="landscape" type="button">عرضي Landscape</button>
              <button class="btn sm ${sh.orientationMode === 'halfcut' ? 'primary' : ''}" data-sh-orient="halfcut" type="button">Half-Cut</button>
            </div>
          </div>
          <canvas id="sh-iv-preview" class="chart-canvas" style="height:118px"></canvas>
          <div class="btn-row">
            <button id="btn-sh-scan" class="btn sm primary" type="button">${sh.scanningDay ? '⏸ إيقاف المسح' : '🔍 مسح اليوم كاملاً (06:30–17:30)'}</button>
            <button id="btn-sh-winter" class="btn sm" type="button">❄ 21 ديسمبر 9ص</button>
            <button id="btn-sh-optimize" class="btn sm" type="button">⚡ تحسين تلقائي (${optD.toFixed(2)}m)</button>
            <button id="btn-sh-4seasons" class="btn sm ${sh.showFourSeasons ? 'active' : ''}" type="button">✓ الفصول الأربعة</button>
          </div>
          ${fourSeasonsHtml}
        </div>
      `;
    }

    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title" style="color:#38bdf8">استوديو التظليل 3D</span>
        <div class="btn-row">
          <button class="btn sm primary" data-action="open-charts" type="button">📊 12×24</button>
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        ${scanBannerHtml}
        <div class="btn-row" style="justify-content:space-between">
          <button class="btn sm ${sh.subTab === 'rows' ? 'primary' : ''}" data-sh-tab="rows" type="button" style="flex:1">1. الصفوف والمسح</button>
          <button class="btn sm ${sh.subTab === 'obstacles' ? 'primary' : ''}" data-sh-tab="obstacles" type="button" style="flex:1">2. العوائق و12×24</button>
          <button class="btn sm ${sh.subTab === 'benefit' ? 'primary' : ''}" data-sh-tab="benefit" type="button" style="flex:1">3. فائدة الظل</button>
        </div>
        ${subBodyHtml}
      </div>
    `;
    return;
  }

  if (view === 'sunpath') {
    const kwhVal =
      sys === 'concentrator'
        ? ptcDaily.totalKwh.toFixed(2)
        : sys === 'pv'
        ? pvDaily.totalKwh.toFixed(2)
        : daily.dailyEnergyKwh.toFixed(2);
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">مسار الشمس والإنتاج اليومي (24 ساعة)</span>
        <div class="btn-row">
          <button class="btn sm primary" data-action="open-charts" type="button">📊 المخططات</button>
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

        <div class="summary-grid">
          <div class="stat-mini">
            <span class="stat-mini-label">الإنتاج اليومي المتوقع</span>
            <span id="sum-daily-kwh" class="stat-mini-val num">${kwhVal} kWh/d</span>
          </div>
          <div class="stat-mini">
            <span class="stat-mini-label">الشروق / الغروب</span>
            <span id="sum-sun-times" class="stat-mini-val num">${formatHoursToClock(sunEvents.sunriseCivil)} / ${formatHoursToClock(sunEvents.sunsetCivil)}</span>
          </div>
          <div class="stat-mini">
            <span class="stat-mini-label">ارتفاع الشمس / السمت</span>
            <span id="sum-angles" class="stat-mini-val num">${Math.round(irr.sun.altitudeDeg)}° | ${Math.round(irr.sun.azimuthDeg)}°</span>
          </div>
          <div class="stat-mini">
            <span class="stat-mini-label">الميل المثالي لليوم</span>
            <span id="sum-peak" class="stat-mini-val num">${Math.round(opt.tilt)}°</span>
          </div>
        </div>

        <div class="card-block">
          <div class="card-block-title">ميزان الطاقة اللحظي (Energy Sankey)</div>
          <div id="sunpath-sankey"></div>
        </div>

        <button class="btn primary" data-action="open-charts" type="button" style="width:100%">📊 فتح نافذة المخططات والمنحنيات الكاملة (24h / I–V / ASHRAE)</button>
      </div>
    `;
    return;
  }

  if (view === 'faults') {
    if (sys === 'concentrator') {
      const f = state.ptcFaults;
      const health = Math.max(0, Math.round(100 - ptcEval.qDropPct));
      const lossW = Math.max(0, ptcEval.ideal.qUseful - ptcEval.actual.qUseful);
      const defocusOn = Math.abs(f.trackingErrorDeg) > 0.15;
      const anyFault = defocusOn || f.vacuumLoss || f.mirrorDust || f.htfPumpFail;
      const aPtc = ptcEval.actual;
      const optLossW = Math.round((aPtc.qMirrorLoss || 0) + (aPtc.qInterceptSpillage || 0));
      const thmLossW = Math.round(aPtc.qThermalLoss || 0);
      const totLossSplit = Math.max(1, optLossW + thmLossW);
      const optPct = Math.round((optLossW / totLossSplit) * 100);
      const thmPct = 100 - optPct;

      sheetEl.innerHTML = `
        <div class="sheet-head">
          <span class="sheet-title">أعطال المركّز القطع المكافئ (PTC)</span>
          <div class="btn-row">
            <button class="btn sm primary" data-action="open-charts" type="button">📊 المخططات</button>
            <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
            <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
          </div>
        </div>
        <div class="sheet-body">
          <div class="card-block">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="card-block-title">1. مؤشر صحة المركّز (PTC)</span>
              <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${health}%</span>
            </div>
            <div class="health-meter">
              <div id="fault-health-bar" class="health-fill" style="width:${health}%;background:${health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444'}"></div>
            </div>
            <div class="summary-grid">
              <div class="stat-mini"><span class="stat-mini-label">المرجع القياسي</span><span id="twin-ideal-val" class="stat-mini-val num">${Math.round(ptcEval.ideal.qUseful)} W</span></div>
              <div class="stat-mini"><span class="stat-mini-label">الفقد / عامل الالتقاط γ</span><span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(lossW)} W | ${(aPtc.gamma * 100).toFixed(0)}%</span></div>
            </div>
            <div id="ptc-loss-split-wrap" class="loss-split-wrap">
              <div style="display:flex;justify-content:space-between;font-size:0.71rem;color:var(--ink-secondary)">
                <span id="ptc-opt-loss-txt">فقد بصري: <strong class="num" style="color:#fbbf24">${optLossW} W</strong></span>
                <span id="ptc-thm-loss-txt">فقد حراري: <strong class="num" style="color:#fca5a5">${thmLossW} W</strong></span>
              </div>
              <div class="loss-split-bar">
                <div id="ptc-opt-loss-bar" style="width:${optPct}%;background:#f59e0b"></div>
                <div id="ptc-thm-loss-bar" style="width:${thmPct}%;background:#ef4444"></div>
              </div>
            </div>
          </div>

          <div class="card-block">
            <div class="card-block-title">2. اختر العطل لاختباره (إعداداته تظهر عند التفعيل فقط)</div>
            <div class="fault-grid">
              <button id="btn-ptc-defocus" class="fault-btn ${defocusOn ? 'active' : ''}" data-ptc-fault="defocus" type="button">
                <span class="fault-btn-title">1. خطأ التتبّع الشمسي</span>
                <span class="fault-btn-sub">خروج الأشعة عن البؤرة</span>
              </button>
              <button id="btn-ptc-vacuum" class="fault-btn ${f.vacuumLoss ? 'active' : ''}" data-ptc-fault="vacuumLoss" type="button">
                <span class="fault-btn-title">2. فقدان التفريغ الزجاجي</span>
                <span class="fault-btn-sub">سخونة الغلاف الخارجي</span>
              </button>
              <button id="btn-ptc-dust" class="fault-btn ${f.mirrorDust ? 'active' : ''}" data-ptc-fault="mirrorDust" type="button">
                <span class="fault-btn-title">3. اتساخ المرآة المكافئة</span>
                <span class="fault-btn-sub">هبوط الانعكاسية ρ</span>
              </button>
              <button id="btn-ptc-pump" class="fault-btn ${f.htfPumpFail ? 'active' : ''}" data-ptc-fault="htfPumpFail" type="button">
                <span class="fault-btn-title">4. توقّف مضخة الزيت</span>
                <span class="fault-btn-sub">تصاعد حرج >300°C</span>
              </button>
            </div>
            ${
              defocusOn
                ? `<div class="fault-sub-panel">
                    <label class="field-label" for="slider-ptc-err">
                      <span>ضبط زاوية انحراف التتبّع (δθ)</span>
                      <span id="val-ptc-err" class="num">${f.trackingErrorDeg.toFixed(1)}°</span>
                    </label>
                    <input id="slider-ptc-err" type="range" min="-4.5" max="4.5" step="0.1" value="${f.trackingErrorDeg}" />
                  </div>`
                : ''
            }
            ${anyFault ? `<button id="btn-fault-clear" class="btn sm" type="button">↺ إلغاء جميع الأعطال واستعادة الوضع القياسي</button>` : ''}
          </div>

          <div id="fault-diagnostics-list" class="card-block"></div>
        </div>
      `;
      return;
    }

    if (sys === 'pv') {
      const f = state.pvFaults;
      const health = Math.max(0, Math.round(100 - pvEval.pDropPct));
      const lossW = Math.max(0, pvEval.ideal.pAc - pvEval.actual.pAc);
      const shadeOn = f.shadingPreset !== 'none';
      const anyFault = shadeOn || f.bypassDiodeFail || f.soiling || f.poorVentilation;
      const subShaded = pvEval.actual.subShadedCells || [0, 0, 0];
      const hotSpotTemp = Math.max(pvEval.actual.tCellNominal, pvMaxCellTemp || pvEval.actual.tCellNominal);
      const hasHotspot = hotSpotTemp >= 95 || pvEval.actual.hasBypassFailHotspot;

      const diodeChipsHtml = [0, 1, 2]
        .map((idx) => {
          const shaded = subShaded[idx] > 0;
          let cls = 'ok';
          let lbl = `D${idx + 1}: سليم`;
          if (shaded && f.bypassDiodeFail) {
            cls = 'fail';
            lbl = `D${idx + 1}: عطل Hot-Spot!`;
          } else if (shaded) {
            cls = 'bypass';
            lbl = `D${idx + 1}: تجاوز نشط`;
          }
          return `<span class="diode-pill ${cls}">${lbl}</span>`;
        })
        .join('');

      sheetEl.innerHTML = `
        <div class="sheet-head">
          <span class="sheet-title">أعطال النظام الكهروضوئي (PV)</span>
          <div class="btn-row">
            <button class="btn sm primary" data-action="open-charts" type="button">📊 I–V / P–V</button>
            <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
            <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
          </div>
        </div>
        <div class="sheet-body">
          <div class="card-block">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="card-block-title">1. مؤشر صحة اللوح الكهروضوئي</span>
              <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${health}%</span>
            </div>
            <div class="health-meter">
              <div id="fault-health-bar" class="health-fill" style="width:${health}%;background:${health > 75 ? '#22c55e' : health > 40 ? '#f59e0b' : '#ef4444'}"></div>
            </div>
            <div class="summary-grid">
              <div class="stat-mini"><span class="stat-mini-label">القدرة المرجعية النظيفة</span><span id="twin-ideal-val" class="stat-mini-val num">${Math.round(pvEval.ideal.pAc)} W</span></div>
              <div class="stat-mini"><span class="stat-mini-label">الفقد الكهربائي الحالي</span><span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(lossW)} W</span></div>
            </div>
            <div id="pv-diode-status-row" class="diode-pill-row">${diodeChipsHtml}</div>
            <div id="pv-hotspot-alert" style="display:${hasHotspot ? 'block' : 'none'};font-size:0.74rem;color:#fca5a5;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.5);border-radius:7px;padding:6px 9px">
              🔥 تنبيه نقطة ساخنة: حرارة الخلية المظللة بلغت <strong id="pv-hotspot-temp" class="num">${hotSpotTemp.toFixed(0)}°C</strong> (انحياز عكسي — افحص بـ FLIR!)
            </div>
          </div>

          <div class="card-block">
            <div class="card-block-title">2. اختر العطل (أو انقر مباشرة على أي خلية فوق اللوح 3D)</div>
            <div class="fault-grid">
              <button id="btn-pv-shade" class="fault-btn ${shadeOn ? 'active' : ''}" data-pv-fault="toggleShade" type="button">
                <span class="fault-btn-title">1. تظليل جزئي</span>
                <span class="fault-btn-sub">ظل 3D + قمّتان على P–V</span>
              </button>
              <button id="btn-pv-diode" class="fault-btn ${f.bypassDiodeFail ? 'active' : ''}" data-pv-fault="bypassDiodeFail" type="button">
                <span class="fault-btn-title">2. عطل الدايود (Hot-Spot)</span>
                <span class="fault-btn-sub">اشتعال الخلية >130°C في FLIR</span>
              </button>
              <button id="btn-pv-soil" class="fault-btn ${f.soiling ? 'active' : ''}" data-pv-fault="soiling" type="button">
                <span class="fault-btn-title">3. تراكم الغبار (Soiling)</span>
                <span class="fault-btn-sub">هبوط خطي في I_sc</span>
              </button>
              <button id="btn-pv-vent" class="fault-btn ${f.poorVentilation ? 'active' : ''}" data-pv-fault="poorVentilation" type="button">
                <span class="fault-btn-title">4. ضعف التهوية (+20°C)</span>
                <span class="fault-btn-sub">إزاحة V_oc يساراً</span>
              </button>
            </div>
            ${
              shadeOn
                ? `<div class="fault-sub-panel">
                    <div class="field-label"><span>تحديد نمط التظليل (أو انقر أي خلية 3D)</span><span class="num">${pvEval.actual.shadedCount} خلية</span></div>
                    <div class="btn-row">
                      <button class="btn sm ${f.shadingPreset === 'single_cell' ? 'active' : ''}" data-shade-preset="single_cell" type="button">خلية مفردة</button>
                      <button class="btn sm ${f.shadingPreset === 'substring_1' ? 'active' : ''}" data-shade-preset="substring_1" type="button">سلسلة 1</button>
                      <button class="btn sm ${f.shadingPreset === 'substring_2' ? 'active' : ''}" data-shade-preset="substring_2" type="button">سلسلة 2</button>
                      <button class="btn sm ${f.shadingPreset === 'row_shade' ? 'active' : ''}" data-shade-preset="row_shade" type="button">صف سفلي</button>
                      <button class="btn sm" data-shade-preset="none" type="button">إزالة الظل</button>
                    </div>
                  </div>`
                : ''
            }
            ${anyFault ? `<button id="btn-fault-clear" class="btn sm" type="button">↺ إلغاء جميع الأعطال واستعادة الوضع القياسي</button>` : ''}
          </div>

          <div id="fault-diagnostics-list" class="card-block"></div>
        </div>
      `;
      return;
    }

    // Flat Plate Faults — Clean Progressive Disclosure + Live Thermal Micro-Strip!
    const f = state.faults;
    const anyFault = f.pumpFail || f.uConfig || f.dust || f.blockedTube;
    const actFpc = twin.actual;
    const deltaTFpc = actFpc.tOutlet - state.params.tInlet;
    const boilDanger = actFpc.isBoiling || actFpc.tOutlet >= 95;
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">أعطال المجمّع المسطّح (FPC)</span>
        <div class="btn-row">
          <button class="btn sm primary" data-action="open-charts" type="button">📊 المخططات</button>
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="card-block-title">1. مؤشر صحة المجمّع</span>
            <span id="fault-health-val" class="num" style="font-weight:700;font-size:1.05rem">${twin.health}%</span>
          </div>
          <div class="health-meter">
            <div id="fault-health-bar" class="health-fill" style="width:${twin.health}%;background:${twin.health > 75 ? '#22c55e' : twin.health > 40 ? '#f59e0b' : '#ef4444'}"></div>
          </div>
          <div class="summary-grid">
            <div class="stat-mini"><span class="stat-mini-label">الأداء المرجعي القياسي</span><span id="twin-ideal-val" class="stat-mini-val num">${Math.round(twin.ideal.qUseful)} W</span></div>
            <div class="stat-mini"><span class="stat-mini-label">الهدر الحراري الحالي</span><span id="twin-loss-val" class="stat-mini-val num" style="color:#fca5a5">-${Math.round(twin.deltaQu)} W</span></div>
          </div>
          <div id="fpc-micro-telemetry" class="diode-pill-row">
            <span class="diode-pill ok">ΔT = +${deltaTFpc.toFixed(1)}°C</span>
            <span class="diode-pill ok">F_R = ${actFpc.frEff.toFixed(2)}</span>
            <span class="diode-pill ${boilDanger ? 'fail' : 'ok'}">${boilDanger ? '⚠ خطر ركود/غليان >95°C' : '✓ استقرار حراري آمن'}</span>
          </div>
        </div>

        <div class="card-block">
          <div class="card-block-title">2. اختر العطل (خياراته الفرعية تظهر عند التفعيل فقط)</div>
          <div class="fault-grid">
            <button id="btn-fault-pump" class="fault-btn ${f.pumpFail ? 'active' : ''}" data-fault="pumpFail" type="button">
              <span class="fault-btn-title">1. توقف المضخة / غليان</span>
              <span class="fault-btn-sub">ركود حراري وبخار >120°C</span>
            </button>
            <button id="btn-fault-u" class="fault-btn ${f.uConfig ? 'active' : ''}" data-fault="uConfig" type="button">
              <span class="fault-btn-title">2. توصيل U بدل Z</span>
              <span class="fault-btn-sub">عدم توازن التدفق</span>
            </button>
            <button id="btn-fault-dust" class="fault-btn ${f.dust ? 'active' : ''}" data-fault="dust" type="button">
              <span class="fault-btn-title">3. تراكم الغبار</span>
              <span class="fault-btn-sub">حجب بصري على الزجاج</span>
            </button>
            <button id="btn-fault-block" class="fault-btn ${f.blockedTube ? 'active' : ''}" data-fault="blockedTube" type="button">
              <span class="fault-btn-title">4. انسداد أنبوب نحاسي</span>
              <span class="fault-btn-sub">خط سخونة موضعي بالأنبوب</span>
            </button>
          </div>
          ${
            f.dust
              ? `<div class="fault-sub-panel">
                  <label class="field-label" for="slider-dust-level">
                    <span>شدة طبقة الغبار على الزجاج</span>
                    <span id="val-dust-level" class="num">${Math.round(f.dustLevel * 100)}%</span>
                  </label>
                  <input id="slider-dust-level" type="range" min="15" max="85" step="5" value="${Math.round(f.dustLevel * 100)}" />
                </div>`
              : ''
          }
          ${
            f.blockedTube
              ? `<div class="fault-sub-panel">
                  <div class="field-label">
                    <span>اختر رقم الأنبوب المسدود (1 إلى 8)</span>
                    <span class="num">الأنبوب #${f.blockedIndex + 1}</span>
                  </div>
                  <div class="tube-btn-grid" role="group" aria-label="اختيار رقم الأنبوب المسدود من 1 إلى 8">
                    ${[0, 1, 2, 3, 4, 5, 6, 7]
                      .map(
                        (idx) => `<button id="btn-tube-${idx + 1}" class="tube-num-btn ${f.blockedIndex === idx ? 'active' : ''}" data-block-idx="${idx}" type="button">${idx + 1}</button>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
          ${anyFault ? `<button id="btn-fault-clear" class="btn sm" type="button">↺ إلغاء جميع الأعطال واستعادة الوضع القياسي</button>` : ''}
        </div>

        <div id="fault-diagnostics-list" class="card-block"></div>
      </div>
    `;
    return;
  }

  if (view === 'sizing') {
    const sz = sizingRes;
    const sCfg = state.sizing;
    let demandSliderHtml = '';
    if (sys === 'pv') {
      demandSliderHtml = `
        <div class="field-group">
          <label class="field-label" for="slider-sz-demand"><span>الاستهلاك الكهربائي اليومي المطلوب</span><span id="val-sz-demand" class="num">${sCfg.pvDemandKwh} kWh/day</span></label>
          <input id="slider-sz-demand" type="range" min="5" max="200" step="1" value="${sCfg.pvDemandKwh}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="slider-sz-autonomy"><span>أيام التخزين بالبطاريات (0 = ربط شبكي On-Grid)</span><span id="val-sz-autonomy" class="num">${sCfg.autonomyDays.toFixed(1)} يوم</span></label>
          <input id="slider-sz-autonomy" type="range" min="0" max="3" step="0.5" value="${sCfg.autonomyDays}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="slider-sz-tariff"><span>تعرفة الكهرباء ($/kWh)</span><span id="val-sz-tariff" class="num">$${sCfg.tariffUsd.toFixed(2)}</span></label>
          <input id="slider-sz-tariff" type="range" min="0.05" max="0.45" step="0.01" value="${sCfg.tariffUsd}" />
        </div>
      `;
    } else if (sys === 'concentrator') {
      demandSliderHtml = `
        <div class="field-group">
          <label class="field-label" for="slider-sz-demand"><span>الحمل الحراري الصناعي المطلوب (6 ساعات/يوم)</span><span id="val-sz-demand" class="num">${sCfg.ptcLoadKw} kW_th</span></label>
          <input id="slider-sz-demand" type="range" min="10" max="300" step="5" value="${sCfg.ptcLoadKw}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="slider-sz-fuel"><span>سعر الوقود الصناعي المكافئ ($/لتر ديزل)</span><span id="val-sz-fuel" class="num">$${sCfg.fuelPriceUsd.toFixed(2)}</span></label>
          <input id="slider-sz-fuel" type="range" min="0.40" max="2.20" step="0.05" value="${sCfg.fuelPriceUsd}" />
        </div>
      `;
    } else {
      demandSliderHtml = `
        <div class="field-group">
          <label class="field-label" for="slider-sz-demand"><span>الاستهلاك اليومي للمياه الساخنة (عند 55°C)</span><span id="val-sz-demand" class="num">${sCfg.fpcLiters} L/day</span></label>
          <input id="slider-sz-demand" type="range" min="100" max="5000" step="50" value="${sCfg.fpcLiters}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="slider-sz-tariff"><span>تعرفة الكهرباء البديلة ($/kWh)</span><span id="val-sz-tariff" class="num">$${sCfg.tariffUsd.toFixed(2)}</span></label>
          <input id="slider-sz-tariff" type="range" min="0.05" max="0.45" step="0.01" value="${sCfg.tariffUsd}" />
        </div>
      `;
    }

    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">التحجيم، التكلفة LCOE والتدفق النقدي (25 سنة)</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div class="card-block-title">1. مدخلات المشروع (محسوبة على إحداثيات GPS: ${state.lat.toFixed(1)}°)</div>
          ${demandSliderHtml}
        </div>

        <div class="summary-grid" id="sizing-kpi-grid">
          <div class="stat-mini"><span class="stat-mini-label">${sz.primaryLabel}</span><span id="sz-count" class="stat-mini-val num" style="color:var(--copper-bright)">${sz.primaryCount} وحدة</span></div>
          <div class="stat-mini"><span class="stat-mini-label">${sz.capacityLabel}</span><span id="sz-cap" class="stat-mini-val num">${sz.capacityText}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">${sz.storageLabel}</span><span id="sz-store" class="stat-mini-val num">${sz.storageText}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">المساحة المطلوبة / الإنتاج السنوي</span><span id="sz-area" class="stat-mini-val num">${Math.round(sz.areaM2)} m² | ${sz.annualMwh.toFixed(1)} MWh/yr</span></div>
          <div class="stat-mini"><span class="stat-mini-label">التكلفة الرأسمالية CAPEX / الاسترداد</span><span id="sz-capex" class="stat-mini-val num">$${Math.round(sz.capexUsd).toLocaleString('en-US')} | ${sz.paybackYears.toFixed(1)} سنة</span></div>
          <div class="stat-mini"><span class="stat-mini-label">التوفير السنوي / صيانة O&M 1.5%</span><span id="sz-roi" class="stat-mini-val num" style="color:#4ade80">$${Math.round(sz.annualSavingsUsd).toLocaleString('en-US')}/yr | -$${Math.round(sz.annualOmUsd)}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">التكلفة المستوية LCOE / وفر الشبكة</span><span id="sz-lcoe" class="stat-mini-val num" style="color:#38bdf8">$${sz.lcoeUsdKwh.toFixed(3)}/kWh (${sz.gridParityPct >= 0 ? 'وفر ' : ''}${Math.round(sz.gridParityPct)}%)</span></div>
          <div class="stat-mini"><span class="stat-mini-label">معدل العائد IRR / القيمة الحالية NPV</span><span id="sz-irr" class="stat-mini-val num" style="color:#4ade80">${sz.irrPct.toFixed(1)}% | $${Math.round(sz.npvUsd).toLocaleString('en-US')}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">الربح الصافي التراكمي (25 سنة)</span><span id="sz-net25" class="stat-mini-val num" style="color:${sz.netProfit25YrUsd >= 0 ? '#4ade80' : '#fca5a5'}">$${Math.round(sz.netProfit25YrUsd).toLocaleString('en-US')}</span></div>
          <div class="stat-mini"><span class="stat-mini-label">خفض انبعاثات الكربون (CO₂)</span><span id="sz-co2" class="stat-mini-val num">${sz.co2TonsYr.toFixed(2)} طن/سنة</span></div>
        </div>

        <div class="card-block">
          <div class="card-block-title">2. منحنى التدفق النقدي التراكمي لـ 25 سنة ونقطة التعادل (بعد O&M والتدهور 0.5%)</div>
          <canvas id="chart-cashflow-25yr" class="chart-canvas" style="height:175px"></canvas>
        </div>

        <div class="card-block">
          <div class="card-block-title">3. المسافة الآمنة بين الصفوف لمنع التظليل الشتوي (Winter Solstice Row Pitch)</div>
          <canvas id="chart-row-pitch" class="chart-canvas" style="height:175px"></canvas>
          <div id="sz-pitch-summary" style="font-size:0.75rem;color:var(--ink-secondary)">
            المسافة الآمنة بين الصفين <strong class="num" style="color:var(--copper-bright)">${sz.rowPitch.pitchM.toFixed(2)} m</strong>
            (ممر خالٍ <span class="num">${sz.rowPitch.shadowClearance.toFixed(2)} m</span> | نسبة التغطية GCR <span class="num">${sz.rowPitch.gcrPct.toFixed(0)}%</span> عند ارتفاع شمس الانقلاب الشتوي <span class="num">${sz.rowPitch.alphaWinterDeg.toFixed(1)}°</span>).
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (view === 'audit') {
    const au = auditRes;
    const md = maintenanceDecision;
    const statusColor = au.status === 'ok' ? '#22c55e' : au.status === 'warn' ? '#f59e0b' : '#ef4444';
    const logs = state.audit.logs || [];
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">التدقيق الميداني وقرار الصيانة الذكية (IEC 61724)</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block">
          <div class="card-block-title">1. إدخال القياس الفعلي من الموقع للمطابقة مع النموذج الفيزيائي</div>
          <div class="summary-grid">
            <div class="field-group">
              <label class="field-label" for="input-audit-irr"><span>الإشعاع المقاس بالموقع (W/m²)</span></label>
              <input id="input-audit-irr" class="text-input num" type="number" min="50" max="1500" step="10" value="${Math.round(state.audit.measuredIrr)}" />
            </div>
            <div class="field-group">
              <label class="field-label" for="input-audit-out"><span>القدرة المقاسة فعلياً (W)</span></label>
              <input id="input-audit-out" class="text-input num" type="number" min="0" max="10000" step="5" value="${Math.round(state.audit.measuredOut)}" />
            </div>
          </div>
          <div class="btn-row">
            <button id="btn-audit-log" class="btn sm primary" type="button">+ تسجيل القراءة في سجل التدقيق</button>
            <button id="btn-audit-sample-fault" class="btn sm" type="button">تجربة قراءة منخفضة (-24%)</button>
            <button id="btn-audit-sample-ok" class="btn sm" type="button">قراءة مطابقة (96%)</button>
          </div>
        </div>

        <div class="card-block" style="border-right:3px solid ${statusColor}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-weight:700;font-size:0.86rem;color:${statusColor}">${au.verdictTitle}</span>
            <span id="audit-pr-val" class="num" style="font-weight:700;font-size:1.1rem;color:${statusColor}">PR ${au.prPct.toFixed(1)}%</span>
          </div>
          <div style="font-size:0.75rem;color:var(--ink-secondary)">${au.verdictAction}</div>
          <div class="summary-grid">
            <div class="stat-mini"><span class="stat-mini-label">الخرج النظري المتوقع</span><span id="audit-exp-val" class="stat-mini-val num">${Math.round(au.expected)} W</span></div>
            <div class="stat-mini"><span class="stat-mini-label">الانحراف عن النموذج / RMSE</span><span id="audit-dev-val" class="stat-mini-val num">${au.deviationPct >= 0 ? '+' : ''}${au.deviationPct.toFixed(1)}% | ${au.rmse.toFixed(1)} W</span></div>
          </div>
        </div>

        ${
          md
            ? `<div id="audit-maintenance-card" class="card-block" style="border-right:3px solid ${md.color}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <span class="card-block-title" style="color:${md.color}">2. محرك قرار الصيانة الذكية (هل يحتاج صيانة؟)</span>
                  <span class="maint-badge" style="color:${md.color};border-color:${md.color}">${md.badge}</span>
                </div>
                <div style="font-size:0.76rem;color:var(--ink-secondary);line-height:1.55">${md.recommendation}</div>
                <div class="summary-grid">
                  <div class="stat-mini"><span class="stat-mini-label">النزيف المالي اليومي / الشهري</span><span class="stat-mini-val num" style="color:${md.dailyLossUsd > 1 ? '#fca5a5' : '#4ade80'}">-$${md.dailyLossUsd.toFixed(2)}/d | -$${md.monthlyLossUsd.toFixed(0)}/m</span></div>
                  <div class="stat-mini"><span class="stat-mini-label">استرداد تكلفة الغسيل ($35)</span><span class="stat-mini-val num">${md.cleaningPaybackDays >= 365 ? 'غير مبرر حالياً' : `${md.cleaningPaybackDays} يوماً`}</span></div>
                </div>
                <ul class="checklist-ul">
                  ${md.checklist.map((item) => `<li>${item}</li>`).join('')}
                </ul>
              </div>`
            : ''
        }

        <div class="card-block">
          <div class="card-block-title">3. تحليل خسارة التوجيه الحالي مقابل المثالي لموقع GPS</div>
          <div style="font-size:0.76rem;color:var(--ink-secondary)">
            زاوية التركيب الحالية (<span class="num">${state.tiltDeg.toFixed(1)}° / ${Math.round(state.azimuthDeg)}°</span>) مقابل المثالية (<span class="num">${Math.round(opt.tilt)}° / ${Math.round(opt.azimuth)}°</span>):
            <strong class="num" style="color:${orientLossPct > 5 ? '#f59e0b' : '#4ade80'}">خسارة توجيه ${orientLossPct.toFixed(1)}%</strong>
          </div>
        </div>

        <div class="card-block">
          <div class="card-block-title">4. تصدير البيانات الهندسية إلى Excel (CSV)</div>
          <div class="btn-row">
            <button id="btn-export-24h-csv" class="btn sm primary" type="button">⬇ تصدير جدول 24 ساعة (Excel CSV)</button>
            <button id="btn-export-audit-csv" class="btn sm" type="button" ${logs.length === 0 ? 'disabled' : ''}>⬇ تصدير سجل التدقيق (${logs.length})</button>
            ${logs.length > 0 ? `<button id="btn-audit-clear" class="btn sm" type="button">مسح السجل</button>` : ''}
          </div>
          ${
            logs.length > 0
              ? `<div style="overflow-x:auto;margin-top:6px"><table style="width:100%;border-collapse:collapse;font-size:0.72rem;text-align:right">
                  <thead><tr style="border-bottom:1px solid var(--border-subtle);color:var(--copper-bright)"><th>الوقت</th><th>النظام</th><th>المقاس</th><th>النظري</th><th>PR%</th></tr></thead>
                  <tbody>${logs
                    .slice(-6)
                    .reverse()
                    .map(
                      (r) => `<tr style="border-bottom:1px solid var(--border-hairline)"><td class="num">${r.time}</td><td>${r.system}</td><td class="num">${Math.round(r.measured)} W</td><td class="num">${Math.round(r.expected)} W</td><td class="num" style="color:${r.prPct >= 85 ? '#4ade80' : r.prPct >= 70 ? '#f59e0b' : '#fca5a5'}">${r.prPct.toFixed(1)}%</td></tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : `<div style="font-size:0.73rem;color:var(--ink-muted)">لم تُسجَّل قراءات ميدانية بعد — اضغط «+ تسجيل القراءة» لبناء سجل التدقيق وحساب RMSE.</div>`
          }
        </div>
      </div>
    `;
    return;
  }

  if (view === 'compare') {
    const cm = compareMetrics;
    const suit = siteSuitability;
    const cloudPct = Math.round((1 - (state.ptcParams.cloudFactor ?? 1.0)) * 100);
    const windVal = state.params.windSpeed ?? 2.5;
    sheetEl.innerHTML = `
      <div class="sheet-head">
        <span class="sheet-title">تقييم صلاحية الموقع والمقارنة الهندسية</span>
        <div class="btn-row">
          <button class="btn sm" data-action="toggle-compact" type="button">${compactLabel}</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        ${renderRoofBenchmarkSection(state)}
        ${
          suit
            ? `<div id="compare-suitability-card" class="card-block" style="border-color:rgba(217,130,69,0.55);background:rgba(217,130,69,0.08)">
                <div class="suitability-header">
                  <div>
                    <div class="card-block-title">تقييم صلاحية الموقع (GPS: ${state.lat.toFixed(1)}°, ${state.lon.toFixed(1)}°)</div>
                    <div id="suit-grade-text" style="font-size:0.84rem;font-weight:700;color:#4ade80">${suit.suitabilityGrade}</div>
                  </div>
                  <div id="suit-score-pill" class="suitability-score num">${suit.suitabilityScore}%</div>
                </div>
                <div class="summary-grid">
                  <div class="stat-mini"><span class="stat-mini-label">ذروة الشمس / GHI السنوي</span><span id="suit-ghi-val" class="stat-mini-val num">${suit.pshDay.toFixed(1)} h/d | ${suit.annualGhiKwhM2}</span></div>
                  <div class="stat-mini"><span class="stat-mini-label">حصة الإشعاع المباشر (DNI)</span><span id="suit-dni-val" class="stat-mini-val num">${suit.dniSharePct}%</span></div>
                </div>
                <div style="font-size:0.78rem;line-height:1.6">
                  <div><strong>النظام الأنسب للموقع:</strong> <span id="suit-best-name" style="color:var(--copper-bright);font-weight:700">${suit.bestSystemName}</span> <span style="color:var(--ink-muted)">(يليه: <span id="suit-sec-name">${suit.secondarySystemName}</span>)</span></div>
                  <div id="suit-best-reason" style="color:var(--ink-secondary);margin-top:2px">${suit.bestReason}</div>
                  <div id="suit-warnings" style="color:#fbbf24;margin-top:4px;font-size:0.73rem">${suit.warnings.map((w) => `⚠ ${w}`).join('<br/>')}</div>
                </div>
              </div>`
            : ''
        }

        <div class="card-block">
          <div class="card-block-title">محاكاة ظروف التشغيل الميدانية (الغيوم والرياح)</div>
          <div class="field-group">
            <label class="field-label" for="slider-cmp-cloud">
              <span>نسبة الغيوم (تؤثر بشدة على الإشعاع المباشر DNI للمركّز)</span>
              <span id="val-cmp-cloud" class="num">${cloudPct}%</span>
            </label>
            <input id="slider-cmp-cloud" type="range" min="0" max="80" step="5" value="${cloudPct}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="slider-cmp-wind">
              <span>سرعة الرياح (تزيد فقد المسطّح وتُبرّد خلايا PV)</span>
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
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">نوع الطاقة</td><td style="padding:6px 4px">حرارية منخفضة</td><td style="padding:6px 4px">حرارية عالية</td><td style="padding:6px 4px;color:#4ade80">كهربائية (AC)</td></tr>
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">القدرة اللحظية</td><td class="num" style="padding:6px 4px">${Math.round(cm.fpc.powerW)} W</td><td class="num" style="padding:6px 4px">${Math.round(cm.ptc.powerW)} W</td><td class="num" style="padding:6px 4px">${Math.round(cm.pv.powerW)} W</td></tr>
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">الإنتاج لكل م²</td><td class="num" style="padding:6px 4px">${Math.round(cm.fpc.powerPerM2)} W/m²</td><td class="num" style="padding:6px 4px">${Math.round(cm.ptc.powerPerM2)} W/m²</td><td class="num" style="padding:6px 4px">${Math.round(cm.pv.powerPerM2)} W/m²</td></tr>
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">الكفاءة η</td><td class="num" style="padding:6px 4px">${cm.fpc.etaPct.toFixed(1)}%</td><td class="num" style="padding:6px 4px">${cm.ptc.etaPct.toFixed(1)}%</td><td class="num" style="padding:6px 4px">${cm.pv.etaPct.toFixed(1)}%</td></tr>
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">حرارة التشغيل</td><td class="num" style="padding:6px 4px">${cm.fpc.tempC.toFixed(1)}°C</td><td class="num" style="padding:6px 4px">${cm.ptc.tempC.toFixed(0)}°C</td><td class="num" style="padding:6px 4px">${cm.pv.tempC.toFixed(1)}°C</td></tr>
              <tr style="border-bottom:1px solid var(--border-hairline)"><td style="padding:6px 4px;color:var(--ink-secondary)">الإشعاع المستخدم</td><td style="padding:6px 4px">مباشر + مشتّت</td><td style="padding:6px 4px;color:#fbbf24">مباشر فقط (DNI)</td><td style="padding:6px 4px">مباشر + مشتّت</td></tr>
              <tr><td style="padding:6px 4px;color:var(--ink-secondary)">تأثير الرياح</td><td style="padding:6px 4px;color:#fca5a5">سلبي (تزيد U_t)</td><td style="padding:6px 4px">ضئيل (مع التفريغ)</td><td style="padding:6px 4px;color:#4ade80">إيجابي (تبريد!)</td></tr>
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
        <span class="sheet-title">مسح الموقع بالواقع المعزّز (WebAR)</span>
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
              <span>معايرة الانحراف المغناطيسي للشمال</span>
              <span id="val-ar-calib" class="num">${state.arCalibOffset}°</span>
            </label>
            <input id="slider-ar-calib" type="range" min="-45" max="45" step="1" value="${state.arCalibOffset}" />
          </div>
          <div class="btn-row">
            <button id="btn-ar-apply-opt" class="btn sm primary" type="button">تطبيق الزاوية المثالية على المجسّم (${Math.round(opt.tilt)}° / ${Math.round(opt.azimuth)}°)</button>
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
            <label class="field-label" for="slider-pv-wind"><span>سرعة الرياح (تبريد السيليكون)</span><span id="val-pv-wind" class="num">${p.windMs.toFixed(1)} m/s</span></label>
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
        <span class="sheet-title">إعدادات الموقع (GPS) والمعادلات الهندسية</span>
        <div class="btn-row">
          <button class="btn sm primary" data-action="open-charts" type="button">📊 المخططات</button>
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
        <span class="sheet-title">التقرير الهندسي التنفيذي (PDF / Excel CSV)</span>
        <div class="btn-row">
          <button id="btn-report-csv" class="btn sm" type="button">⬇ Excel CSV</button>
          <button id="btn-print-report" class="btn sm primary" type="button">طباعة / حفظ PDF</button>
          <button class="btn sm" data-action="close-sheet" type="button">إغلاق ×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="card-block no-print">
          <div class="card-block-title">بيانات ترويسة التقرير الاختيارية (تُخفى عند الطباعة إن تُركت فارغة)</div>
          <div class="summary-grid">
            <input id="input-rep-researcher" class="text-input" type="text" placeholder="اسم المهندس / المشغّل (اختياري)" value="${state.reportMeta.researcher}" />
            <input id="input-rep-title" class="text-input" type="text" placeholder="اسم المشروع / الموقع (اختياري)" value="${state.reportMeta.title}" />
          </div>
          <input id="input-rep-notes" class="text-input" type="text" placeholder="ملاحظات هندسية أو تشغيلية إضافية (اختياري)" value="${state.reportMeta.notes}" />
        </div>
        <div id="report-preview-mount"></div>
      </div>
    `;
  }
}
