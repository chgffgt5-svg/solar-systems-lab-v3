export const DRAWER_GROUPS = [
  {
    groupTitle: '1. التشغيل والمراقبة الميدانية',
    items: [
      {
        id: 'monitor',
        title: 'المراقبة الحية 3D والقياس الميداني',
        sub: 'المجسّم 3D + 4 مؤشرات + حساسات الجهاز وSCADA',
        icon: '◈'
      },
      {
        id: 'faults',
        title: 'التشخيص ومحاكي الأعطال',
        sub: 'اختبار الأعطال بتنظيم متدرّج + التشخيص الفوري',
        icon: '⚠'
      },
      {
        id: 'ar',
        title: 'مسح الموقع بالواقع المعزّز (WebAR)',
        sub: 'كشف التظليل وتوجيه التركيب ميدانياً بالكاميرا',
        icon: '⌖'
      }
    ]
  },
  {
    groupTitle: '2. التصميم والقياس الهندسي (للشركات)',
    items: [
      {
        id: 'shading',
        title: 'استوديو التظليل والتخطيط (Shading Studio)',
        sub: 'صفوف 3D، مسح الظلال، مصفوفة 12×24، وتبريد المباني',
        icon: '◩'
      },
      {
        id: 'sizing',
        title: 'التحجيم والجدوى والمسافة الآمنة',
        sub: 'عدد الألواح/المرايا + Row Pitch الشتوي + ROI وCO₂',
        icon: '📐'
      },
      {
        id: 'audit',
        title: 'تدقيق القياسات الميدانية (PR + CSV)',
        sub: 'مطابقة قياس الموقع (IEC 61724) + تصدير Excel',
        icon: '✓'
      }
    ]
  },
  {
    groupTitle: '3. التحليل والمقارنة والتقارير',
    items: [
      {
        id: 'sunpath',
        title: 'مسار الشمس والإنتاج اليومي (24 ساعة)',
        sub: 'التوقيت الشمسي، حركة الشمس، والمخططات الحية',
        icon: '☀'
      },
      {
        id: 'compare',
        title: 'مقارنة الأنظمة الثلاثة',
        sub: 'المسطّح FPC vs المركّز PTC vs الكهروضوئي PV',
        icon: '⊞'
      },
      {
        id: 'params',
        title: 'إعدادات الموقع (GPS) والمعادلات',
        sub: 'الإحداثيات، ثوابت التصميم، والمعادلات الحية',
        icon: '⚙'
      },
      {
        id: 'report',
        title: 'التقرير الهندسي (PDF / Excel CSV)',
        sub: 'تقرير احترافي للطباعة وتصدير جداول البيانات',
        icon: '▤'
      }
    ]
  }
];

const SYSTEM_SUBTITLES = {
  flatplate: 'النظام النشط: المجمّع الحراري المسطّح (FPC)',
  concentrator: 'النظام النشط: المجمّع المركّز القطع المكافئ (PTC)',
  pv: 'النظام النشط: النظام الكهروضوئي (60 خلية PV)'
};

export function renderDrawerContent(drawerEl, activeView, activeSystem = 'flatplate') {
  drawerEl.innerHTML = `
    <div class="drawer-header">
      <div>
        <div style="font-weight:700;font-size:0.96rem">منصة هندسة الطاقة الشمسية 3D</div>
        <div style="font-size:0.72rem;color:var(--copper-bright)">${SYSTEM_SUBTITLES[activeSystem] || ''}</div>
      </div>
      <button id="btn-close-drawer" class="btn sm" type="button" aria-label="إغلاق القائمة">✕</button>
    </div>
    <nav class="drawer-nav" aria-label="التنقل المصنّف">
      ${DRAWER_GROUPS.map(
        (grp) => `
        <div class="drawer-group-title">${grp.groupTitle}</div>
        ${grp.items
          .map(
            (r) => `
          <button
            class="drawer-item ${activeView === r.id ? 'active' : ''}"
            data-route="${r.id}"
            type="button"
          >
            <span style="font-size:1.08rem;width:24px;text-align:center">${r.icon}</span>
            <span>
              <span class="drawer-item-title">${r.title}</span>
              <span class="drawer-item-sub">${r.sub}</span>
            </span>
          </button>`
          )
          .join('')}
      `
      ).join('')}
    </nav>
    <div style="border-top:1px solid var(--border-hairline);padding-top:10px;display:flex;flex-direction:column;gap:8px">
      <button id="btn-drawer-reset-all" data-guide="btn-reset-all" class="btn sm" type="button" style="width:100%">↺ إعادة تعيين المنظومة للوضع القياسي</button>
      <div style="font-size:0.72rem;color:var(--ink-muted);display:flex;justify-content:space-between;align-items:center">
        <span>نظام عالمي 3-في-1 يعتمد على GPS</span>
        <span class="mono" style="color:var(--copper-bright)">IEC 61724 · PWA</span>
      </div>
    </div>
  `;
}
