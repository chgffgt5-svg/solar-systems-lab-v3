/**
 * Navigation Drawer — Organized into 3 Cohesive v8 Groups:
 * 1. Connected Engineering Pipeline (5 Steps)
 * 2. Operations & Maintenance (O&M Unified 3-Tab Workspace)
 * 3. Lab & Reference Tools (Collapsed by default; zero deleted features)
 */

const SYSTEM_SUBTITLES = {
  flatplate: 'نظام السخان الشمسي المسطّح (FPC)',
  concentrator: 'نظام المجمّع المركّز (PTC)',
  pv: 'نظام الألواح الكهروضوئية (PV)'
};

const PIPELINE_ITEMS = [
  { id: 'map', icon: '🗺️', title: '1. اختيار السطح والخريطة', sub: 'رسم/تحديد السطح + العوائق + GPS', isAction: 'open-map-drawer' },
  { id: 'compare', icon: '⚖️', title: '2. اختيار النظام الأنسب', sub: 'تقدير أولي بين FPC وPTC وPV' },
  { id: 'shading', icon: '⛅', title: '3. التظليل والتوزيع (2D/3D)', sub: 'الحالة أ/ب + الارتداد + مخطط السطح' },
  { id: 'sizing', icon: '📐', title: '4. التحجيم والجدوى (25 سنة)', sub: 'مواءمة السطح + LCOE + IRR + ROI' },
  { id: 'report', icon: '📄', title: '5. التقرير الهندسي الشامل', sub: 'السلسلة المتصلة + التصدير والطباعة' }
];

const OM_ITEMS = [
  { id: 'om', tab: 'diag', icon: '🩺', title: 'التشغيل والصيانة O&M (3×1)', sub: 'الأعطال الحية وFLIR + التدقيق IEC + قرار الصيانة' }
];

const LAB_ITEMS = [
  { id: 'monitor', icon: '🧊', title: 'المراقبة الحية 3D', sub: 'عرض المجسّم والبطاقات الفيزيائية' },
  { id: 'sunpath', icon: '☀️', title: 'مسار الشمس (24 ساعة)', sub: 'حركة الشمس والميل المثالي وميزان الطاقة' },
  { id: 'params', icon: '⚙️', title: 'المعاملات والمعادلات', sub: 'ضبط متغيرات النموذج الفيزيائي' },
  { id: 'livelab', icon: '📱', title: 'مختبر الحساسات وراسم الإشارة', sub: 'الجيروسكوب + الكاميرا + الرياح + SCADA', isAction: 'open-livelab' },
  { id: 'ar', icon: '📷', title: 'الواقع المعزّز (WebAR)', sub: 'محاذاة السمت والميل بكاميرا الهاتف' }
];

function renderGroupButtons(items, activeView) {
  return items
    .map((item) => {
      const isActive = !item.isAction && item.id === activeView;
      const attrs = item.isAction
        ? `data-action="${item.isAction}"`
        : `data-view="${item.id}"${item.tab ? ` data-om-tab="${item.tab}"` : ''}`;
      return `
        <button class="drawer-item ${isActive ? 'active' : ''}" ${attrs} type="button">
          <span class="drawer-icon">${item.icon}</span>
          <span>
            <span class="drawer-item-title">${item.title}</span>
            <span class="drawer-item-sub">${item.sub}</span>
          </span>
        </button>
      `;
    })
    .join('');
}

export function renderDrawerContent(drawerEl, state) {
  const sysName = SYSTEM_SUBTITLES[state.activeSystem] || SYSTEM_SUBTITLES.flatplate;
  const activeInLab = LAB_ITEMS.some((i) => !i.isAction && i.id === state.activeView);

  drawerEl.innerHTML = `
    <div class="drawer-head">
      <div>
        <div class="drawer-title">قائمة الهندسة والتشغيل</div>
        <div class="drawer-sub">${sysName}</div>
      </div>
      <button id="btn-drawer-close" class="btn sm" type="button">إغلاق ×</button>
    </div>

    <div class="drawer-body">
      <div class="drawer-group">
        <div class="drawer-group-title">1. المسار الهندسي المترابط</div>
        ${renderGroupButtons(PIPELINE_ITEMS, state.activeView)}
      </div>

      <div class="drawer-group">
        <div class="drawer-group-title">2. التشغيل والصيانة والميدان (O&amp;M)</div>
        ${renderGroupButtons(OM_ITEMS, state.activeView)}
      </div>

      <details class="drawer-group drawer-collapse" ${activeInLab ? 'open' : ''}>
        <summary class="drawer-group-title drawer-summary">3. مختبر ومراجع فلكية ▾</summary>
        <div style="display:flex;flex-direction:column;gap:5px;margin-top:6px">
          ${renderGroupButtons(LAB_ITEMS, state.activeView)}
        </div>
      </details>

      <div class="drawer-footer">
        <button id="btn-toggle-secret" class="btn sm ${state.secretOpen ? 'active' : ''}" type="button" style="width:100%">
          ${state.secretOpen ? '✓ إغلاق الدليل المرجعي' : '📘 الدليل المرجعي للعرض'}
        </button>
        <button id="btn-drawer-clear-saved" class="btn sm" data-action="clear-saved" type="button" style="width:100%;margin-top:6px">
          🗑 مسح البيانات المحفوظة واستعادة الإعدادات
        </button>
      </div>
    </div>
  `;
}
