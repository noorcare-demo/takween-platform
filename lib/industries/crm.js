'use strict'
// Activity: CRM & sales — leads, pipeline, follow-ups, notes and automation.
const { F, baseAccounts } = require('./_shared')
const AU = require('../automation')

const SOURCES = [
  { v: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { v: 'referral', ar: 'إحالة من عميل', en: 'Referral' },
  { v: 'website', ar: 'الموقع الإلكتروني', en: 'Website' },
  { v: 'ads', ar: 'إعلان مدفوع', en: 'Paid ads' },
  { v: 'exhibition', ar: 'معرض أو فعالية', en: 'Exhibition' },
  { v: 'walkin', ar: 'زيارة مباشرة', en: 'Walk-in' },
]

const ACT_TYPES = [
  { v: 'call', ar: 'مكالمة', en: 'Call' },
  { v: 'task', ar: 'مهمة', en: 'Task' },
  { v: 'meeting', ar: 'اجتماع', en: 'Meeting' },
  { v: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { v: 'visit', ar: 'زيارة ميدانية', en: 'Site visit' },
]

const ACT_STATUS = [
  { v: 'open', ar: 'مفتوحة', en: 'Open' },
  { v: 'done', ar: 'منتهية', en: 'Done' },
  { v: 'cancelled', ar: 'ملغية', en: 'Cancelled' },
]

const CUSTOMERS = [
  { name: 'شركة الأفق للتجارة', contact: 'سامي العتيبي', phone: '0551234567', email: 'sami@alofoq.sa', city: 'الرياض', source: 'referral', stage: 'proposal', owner: 'سامي العتيبي', team: 'فريق الرياض', value: 175000 },
  { name: 'شركة درة الخليج', contact: 'منال السبيعي', phone: '0509876543', email: 'manal@durrah.sa', city: 'جدة', source: 'whatsapp', stage: 'proposal', owner: 'هدى الشمري', team: 'فريق جدة', value: 120000 },
  { name: 'شركة رواد التوزيع', contact: 'ريم الشهري', phone: '0571122334', email: 'reem@ruwad.sa', city: 'الرياض', source: 'referral', stage: 'negotiation', owner: 'سامي العتيبي', team: 'فريق الرياض', value: 210000 },
  { name: 'أسواق المدينة', contact: 'فيصل العمري', phone: '0533456789', email: 'faisal@aswaq.sa', city: 'المدينة', source: 'website', stage: 'contacted', owner: 'ريم القحطاني', team: 'فريق جدة', value: 45000 },
  { name: 'عيادات نور', contact: 'د. هيفاء الزهراني', phone: '0567788112', email: 'h@noor-clinics.sa', city: 'جدة', source: 'whatsapp', stage: 'contacted', owner: 'هدى الشمري', team: 'فريق جدة', value: 30000 },
  { name: 'متاجر الواحة', contact: 'سلطان الغامدي', phone: '0545566778', email: 'sultan@waha.sa', city: 'الخبر', source: 'exhibition', stage: 'qualified', owner: 'هدى الشمري', team: 'فريق الشرقية', value: 38000 },
  { name: 'مطاعم بيت الذوق', contact: 'ريم القحطاني', phone: '0503344556', email: 'reem@thawq.sa', city: 'الدمام', source: 'website', stage: 'qualified', owner: 'ريم القحطاني', team: 'فريق الشرقية', value: 52000 },
  { name: 'مخازن الشرق', contact: 'نورة الدوسري', phone: '0567788990', email: 'noura@sharq.sa', city: 'الدمام', source: 'ads', stage: 'new', owner: '', team: 'فريق الشرقية', value: 60000 },
  { name: 'مصنع الوفرة للبلاستيك', contact: 'ماجد القحطاني', phone: '0554447788', email: 'majed@wafrah.sa', city: 'الرياض', source: 'walkin', stage: 'new', owner: '', team: '', value: 95000 },
  { name: 'مؤسسة النخبة للتجارة', contact: 'عبدالله الحربي', phone: '0551230000', email: 'abdullah@nokhba.sa', city: 'الرياض', source: 'referral', stage: 'won', owner: 'سامي العتيبي', team: 'فريق الرياض', value: 85000 },
  { name: 'مؤسسة البناء الحديث', contact: 'م. عبدالعزيز الشهري', phone: '0531122334', email: 'aziz@albinaa.sa', city: 'الرياض', source: 'exhibition', stage: 'lost', owner: 'ريم القحطاني', team: 'فريق الرياض', value: 150000 },
  { name: 'مؤسسة الريان للأغذية', contact: 'أحمد مرسي', phone: '01022334455', email: 'ahmed@rayyan.sa', city: 'القاهرة', source: 'ads', stage: 'new', owner: '', team: '', value: 40000 },
]

// Seed follow-ups, notes and stage history relative to the day the tenant is
// created, so every screen looks alive on the demo.
function seedExtra(tenant) {
  const c = tenant.collections
  const { uid } = require('../store')
  const DAY = 86400000
  const at = (days) => new Date(Date.now() + days * DAY).toISOString()
  const day = (days) => at(days).slice(0, 10)
  const customers = c.customers || []

  // creation dates and last-touch dates, spread over the past three weeks
  customers.forEach((cu, i) => {
    cu.createdAt = at(-18 + i)
    cu.stage_changed_at = at(-6 + (i % 6))
    cu.last_activity_at = at(-1 - (i % 5))
    cu.history = [{ at: cu.createdAt, type: 'created', text: 'أُنشئ السجل من ' + (cu.source || 'مصدر غير محدد'), by: cu.owner || 'النظام' }]
    if (cu.stage !== 'new') {
      cu.history.unshift({ at: cu.stage_changed_at, type: 'stage', from: 'new', to: cu.stage, by: cu.owner || 'النظام' })
    }
  })
  const id = (i) => (customers[i] ? customers[i].id : '')

  c.activities = [
    { id: uid('rec'), createdAt: at(-2), title: 'مكالمة متابعة عرض السعر', customer_id: id(1), type: 'call', due_at: day(-1), status: 'open', owner: 'هدى الشمري', note: 'منال طلبت تفصيل الخصم على الكميات الكبيرة.' },
    { id: uid('rec'), createdAt: at(-1), title: 'زيارة لمقر الشركة وتوقيع العقد', customer_id: id(2), type: 'visit', due_at: day(0), status: 'open', owner: 'سامي العتيبي', note: '' },
    { id: uid('rec'), createdAt: at(-3), title: 'إرسال العرض الفني للعيادة', customer_id: id(4), type: 'task', due_at: day(-2), status: 'open', owner: 'هدى الشمري', note: 'بحاجة لموافقة المدير الطبي.' },
    { id: uid('rec'), createdAt: at(-1), title: 'اجتماع تعريفي مع فريق المشتريات', customer_id: id(5), type: 'meeting', due_at: day(1), status: 'open', owner: 'هدى الشمري', note: '' },
    { id: uid('rec'), createdAt: at(0), title: 'رسالة واتساب تعريفية', customer_id: id(7), type: 'whatsapp', due_at: day(0), status: 'open', owner: 'ريم القحطاني', note: '' },
    { id: uid('rec'), createdAt: at(0), title: 'متابعة أول اتصال', customer_id: id(8), type: 'call', due_at: day(2), status: 'open', owner: 'سامي العتيبي', note: '' },
    { id: uid('rec'), createdAt: at(-6), title: 'عرض السعر على الإدارة المالية', customer_id: id(0), type: 'task', due_at: day(-4), status: 'done', owner: 'سامي العتيبي', note: 'تم الإرسال بالبريد.' },
    { id: uid('rec'), createdAt: at(-9), title: 'مكالمة تأهيل أولى', customer_id: id(3), type: 'call', due_at: day(-7), status: 'done', owner: 'ريم القحطاني', note: 'مهتمون بالباقة المتوسطة.' },
  ]

  c.notes = [
    { id: uid('rec'), createdAt: at(-5), customer_id: id(1), author: 'هدى الشمري', body: 'تفضل التواصل بعد الساعة ١١ صباحاً. الميزانية معتمدة حتى ١٢٠ ألف.' },
    { id: uid('rec'), createdAt: at(-4), customer_id: id(2), author: 'سامي العتيبي', body: 'الشركة تفتح فرعين جديدين في الربع الأول، الفرصة أكبر من العرض الحالي.' },
    { id: uid('rec'), createdAt: at(-2), customer_id: id(0), author: 'سامي العتيبي', body: 'طلبوا نسخة إنجليزية من العرض وزيارة للفريق التقني.' },
    { id: uid('rec'), createdAt: at(-1), customer_id: id(4), author: 'هدى الشمري', body: 'الطبيبة تحب المتابعة عبر الواتساب، لا تتصل في أوقات العيادة.' },
  ]
  return true
}

// ── Activity: CRM & sales ────────────────────────────────────────────────────
module.exports = {
  key: 'crm',
  ar: 'إدارة العملاء والمبيعات',
  en: 'CRM & sales',
  icon: 'crm',
  color: '#7c3aed',
  descAr: 'عملاء وفرص، خط مبيعات بمراحل، متابعات وملاحظات، وأتمتة تعمل وحدها على أحداث الـCRM.',
  descEn: 'Leads and customers, a staged pipeline, follow-ups, notes and automation that runs on CRM events.',
  currency: 'SAR',
  modules: [
    { key: 'pipeline', ar: 'خط المبيعات', en: 'Pipeline', icon: 'crm', special: 'pipeline' },
    { key: 'customers', ar: 'العملاء والفرص', en: 'Customers & leads', icon: 'crm', special: 'crm_customers' },
    { key: 'activities', ar: 'المتابعات', en: 'Follow-ups', icon: 'projects', special: 'crm_activities' },
    { key: 'automation', ar: 'الأتمتة', en: 'Automation', icon: 'automation', special: 'automation' },
    { key: 'teams', ar: 'فرق المبيعات', en: 'Sales teams', icon: 'users', entities: ['sales_teams'] },
  ],
  accounts: baseAccounts(),
  entities: {
    customers: {
      ar: 'العملاء والفرص', en: 'Customers & leads', icon: 'crm', special: 'crm_customers',
      fields: [
        F('name', 'اسم العميل أو الشركة', 'Customer or company', 'text', { required: true }),
        F('contact', 'جهة الاتصال', 'Contact person'),
        F('phone', 'الجوال', 'Mobile'),
        F('email', 'البريد الإلكتروني', 'Email', 'text', { list: false }),
        F('city', 'المدينة', 'City'),
        F('source', 'مصدر العميل', 'Source', 'select', { options: SOURCES }),
        F('stage', 'المرحلة', 'Stage', 'select', { options: AU.STAGES }),
        F('owner', 'المسؤول', 'Owner', 'text', { list: false }),
        F('team', 'الفريق', 'Team', 'text', { list: false }),
        F('value', 'القيمة المتوقعة', 'Expected value', 'money'),
        F('notes', 'ملاحظات عامة', 'General notes', 'textarea', { list: false }),
      ],
      seed: CUSTOMERS,
    },
    activities: {
      ar: 'المتابعات', en: 'Follow-ups', icon: 'projects',
      fields: [
        F('title', 'المتابعة', 'Follow-up', 'text', { required: true }),
        F('customer_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('type', 'النوع', 'Type', 'select', { options: ACT_TYPES }),
        F('due_at', 'الاستحقاق', 'Due', 'date'),
        F('status', 'الحالة', 'Status', 'select', { options: ACT_STATUS }),
        F('owner', 'المسؤول', 'Owner', 'text'),
        F('note', 'تفاصيل', 'Details', 'text', { list: false }),
      ],
      seed: [],
    },
    notes: {
      ar: 'الملاحظات', en: 'Notes', icon: 'reports',
      fields: [
        F('customer_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('body', 'الملاحظة', 'Note', 'textarea', { required: true }),
        F('author', 'الكاتب', 'Author', 'text'),
      ],
      seed: [],
    },
    sales_teams: {
      ar: 'فرق المبيعات', en: 'Sales teams', icon: 'users',
      fields: [F('name', 'اسم الفريق', 'Team name', 'text', { required: true }), F('note', 'ملاحظة', 'Note', 'text')],
      seed: [
        { name: 'فريق الرياض', note: 'المنطقة الوسطى' },
        { name: 'فريق جدة', note: 'المنطقة الغربية' },
        { name: 'فريق الشرقية', note: 'الدمام والخبر' },
      ],
    },
  },
  seedExtra,
}
