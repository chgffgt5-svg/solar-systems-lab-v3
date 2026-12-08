export const DRAWER_ROUTES = [
  {
    id: 'monitor',
    title: 'لوحة المراقبة الرئيسية',
    sub: 'المجسّم 3D + 4 مؤشرات + المختبر الحي',
    icon: '◈'
  },
  {
    id: 'sunpath',
    title: 'مسار الشمس والتحليل (24 ساعة)',
    sub: 'التوقيت الشمسي، الإنتاج اليومي، المنحنيات',
    icon: '☀'
  },
  {
    id: 'faults',
    title: 'محاكي الأعطال والتشخيص الذكي',
    sub: '4 أعطال فيزيائية حقيقية + تشخيص حي',
    icon: '⚠'
  },
  {
    id: 'compare',
    title: 'مقارنة الأنظمة الثلاثة',
    sub: 'المسطّح vs المركّز PTC vs الكهروضوئي PV',
    icon: '⊞'
  },
  {
    id: 'ar',
    title: 'مكتشف الشمس بالواقع المعزّز (AR)',
    sub: 'الكاميرا الخلفية + قوس الشمس وهدف التوجيه',
    icon: '⌖'
  },
  {
    id: 'params',
    title: 'ضبط المعادلات والموقع (GPS)',
    sub: 'الإحداثيات، ثوابت النظام، والمعادلات الحية',
    icon: '⚙'
  },
  {
    id: 'report',
    title: 'التقرير المعملي (PDF / طباعة)',
    sub: 'تقرير هندسي منسق مع الرسوم والمقارنة',
    icon: '▤'
  }
];

const SYSTEM_SUBTITLES = {
  flatplate: 'النشط: المجمّع الحراري المسطّح (FPC)',
  concentrator: 'النشط: المجمّع المركّز القطع المكافئ (PTC)',
  pv: 'النشط: النظام الكهروضوئي (60 خلية PV)'
};

export function renderDrawerContent(drawerEl, activeView, activeSystem = 'flatplate') {
  drawerEl.innerHTML = `
    <div class="drawer-header">
      <div>
        <div style="font-weight:700;font-size:0.98rem">أقسام منصة الطاقة الشمسية 3D</div>
        <div style="font-size:0.72rem;color:var(--copper-bright)">${SYSTEM_SUBTITLES[activeSystem] || ''}</div>
      </div>
      <button id="btn-close-drawer" class="btn sm" type="button" aria-label="إغلاق القائمة">✕</button>
    </div>
    <nav class="drawer-nav" aria-label="التنقل الرئيسي">
      ${DRAWER_ROUTES.map(
        (r) => `
        <button
          class="drawer-item ${activeView === r.id ? 'active' : ''}"
          data-route="${r.id}"
          type="button"
        >
          <span style="font-size:1.15rem;width:24px;text-align:center">${r.icon}</span>
          <span>
            <span class="drawer-item-title">${r.title}</span>
            <span class="drawer-item-sub">${r.sub}</span>
          </span>
        </button>`
      ).join('')}
    </nav>
    <div style="border-top:1px solid var(--border-hairline);padding-top:10px;display:flex;flex-direction:column;gap:8px">
      <button id="btn-drawer-reset-all" data-guide="btn-reset-all" class="btn sm" type="button" style="width:100%">↺ إعادة تعيين الكل للوضع الأصلي</button>
      <div style="font-size:0.72rem;color:var(--ink-muted);display:flex;justify-content:space-between;align-items:center">
        <span>نظام عالمي 3-في-1 يعتمد على GPS</span>
        <span class="mono" style="color:var(--copper-bright)">PWA HTTPS</span>
      </div>
    </div>
  `;
}
