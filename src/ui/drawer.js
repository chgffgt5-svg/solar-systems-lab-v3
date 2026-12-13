export const DRAWER_GROUPS = [
  {
    groupTitle: '1. المراقبة والأعطال الحية',
    items: [
      {
        id: 'monitor',
        title: 'المراقبة الحية 3D والقياس النقطي',
        sub: 'المجسّم 3D + الكاميرا الحرارية FLIR + المسبار',
        icon: '◈'
      },
      {
        id: 'faults',
        title: 'التشخيص ومحاكي الأعطال',
        sub: 'اختبار الأعطال التدريجي + الدايودات والفواقد الحية',
        icon: '⚠'
      }
    ]
  },
  {
    groupTitle: '2. استوديو التظليل والتخطيط 2.0',
    items: [
      {
        id: 'shading',
        title: 'استوديو التظليل والتخطيط (Shading Studio)',
        sub: 'مسح اليوم الكامل، الارتداد الآمن، 12×24، وتبريد المباني',
        icon: '◩'
      }
    ]
  },
  {
    groupTitle: '3. التحجيم، التكلفة، والصيانة الذكية',
    items: [
      {
        id: 'sizing',
        title: 'التحجيم، LCOE والتدفق النقدي 25 سنة',
        sub: 'عدد الوحدات + Row Pitch + IRR وNPV ومنحنى الاسترداد',
        icon: '📐'
      },
      {
        id: 'audit',
        title: 'التدقيق الميداني وقرار الصيانة الذكية',
        sub: 'مطابقة IEC 61724 + هل يحتاج صيانة؟ + Excel CSV',
        icon: '✓'
      }
    ]
  },
  {
    groupTitle: '4. المقارنة، صلاحية الموقع، والتقارير',
    items: [
      {
        id: 'compare',
        title: 'صلاحية الموقع (GPS) ومقارنة الأنظمة',
        sub: 'ترشيح النظام الأنسب للموقع + مقارنة FPC وPTC وPV',
        icon: '⊞'
      },
      {
        id: 'roofmap',
        action: 'open-roof-map',
        guide: 'btn-open-roof-map',
        title: 'اختيار السطح عبر الأقمار الصناعية',
        sub: 'رسم مساحة السطح الحقيقية، ارتفاع المبنى، وتحديد عوائق الجوار',
        icon: '🛰️'
      },
      {
        id: 'report',
        title: 'التقرير الهندسي التنفيذي (PDF / CSV)',
        sub: 'تقرير احترافي جاهز للطباعة وتصدير جداول البيانات',
        icon: '▤'
      }
    ]
  },
  {
    groupTitle: '5. أدوات ميدانية ثانوية والإعدادات',
    items: [
      {
        id: 'livelab',
        action: 'open-livelab',
        guide: 'btn-toggle-livelab',
        title: 'مختبر حساسات الهاتف وSCADA',
        sub: 'الجيروسكوب + الكاميرا الضوئية + ميكروفون الرياح',
        icon: '⚡'
      },
      {
        id: 'ar',
        title: 'مسح الموقع بالواقع المعزّز (WebAR)',
        sub: 'فحص التوجيه وتحديد الزاوية ميدانياً بالكاميرا',
        icon: '⌖'
      },
      {
        id: 'params',
        title: 'إعدادات الموقع (GPS) والمعادلات',
        sub: 'الإحداثيات، ثوابت التصميم، والمعادلات الحية',
        icon: '⚙'
      },
      {
        id: 'sunpath',
        title: 'مسار الشمس 24 ساعة وميزان الطاقة',
        sub: 'قوس الشمس الفلكي + مخطط تدفق الطاقة Sankey',
        icon: '☀'
      }
    ]
  }
];

const SYSTEM_SUBTITLES = {
  flatplate: 'النظام النشط: المجمّع الحراري المسطّح (FPC)',
  concentrator: 'النظام النشط: المجمّع المركّز القطع المكافئ (PTC)',
  pv: 'النظام النشط: النظام الكهروضوئي (60 خلية PV)'
};

export function renderDrawerContent(drawerEl, activeView, activeSystem = 'flatplate', liveLabOpen = false) {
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
          .map((r) => {
            const isActive = r.action === 'open-livelab' ? liveLabOpen : activeView === r.id && !liveLabOpen;
            const attr = r.action ? `data-action="${r.action}"` : `data-route="${r.id}"`;
            const guideAttr = r.guide ? `data-guide="${r.guide}"` : '';
            return `
          <button
            class="drawer-item ${isActive ? 'active' : ''}"
            ${attr}
            ${guideAttr}
            type="button"
          >
            <span style="font-size:1.08rem;width:24px;text-align:center">${r.icon}</span>
            <span>
              <span class="drawer-item-title">${r.title}</span>
              <span class="drawer-item-sub">${r.sub}</span>
            </span>
          </button>`;
          })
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
