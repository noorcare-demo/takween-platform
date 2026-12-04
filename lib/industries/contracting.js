'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

// ── Activity: Contracting ────────────────────────────────────────────────────
module.exports = {
  key: 'contracting',
  ar: 'مقاولات',
  en: 'Contracting',
  icon: 'projects',
  color: '#7c3aed',
  descAr: 'مشاريع ومستخلصات، بنود أعمال (BOQ)، مقاولون من الباطن، ومصروفات المشروع.',
  descEn: 'Projects, progress bills, bills of quantities, subcontractors and project costs.',
  currency: 'SAR',
  modules: [
    { key: 'projects', ar: 'المشاريع', en: 'Projects', icon: 'projects', entities: ['projects', 'boq', 'progress_bills', 'subcontractors'] },
    { key: 'crm', ar: 'العملاء', en: 'Clients', icon: 'crm', entities: ['clients'] },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['suppliers', 'materials', 'purchase_bills'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
  ],
  accounts: baseAccounts().concat([
    { code: '1410', ar: 'مشاريع تحت التنفيذ', en: 'Projects in progress', type: 'asset' },
    { code: '1420', ar: 'محتجزات ضمان', en: 'Retention receivable', type: 'asset' },
    { code: '4300', ar: 'إيرادات عقود', en: 'Contract revenue', type: 'revenue' },
    { code: '5600', ar: 'مقاولون من الباطن', en: 'Subcontractor cost', type: 'expense' },
    { code: '5610', ar: 'مواد ومستلزمات مشاريع', en: 'Project materials', type: 'expense' },
  ]),
  entities: {
    clients: {
      ar: 'العملاء (المالك)', en: 'Clients', icon: 'crm',
      fields: [
        F('name', 'العميل', 'Client', 'text', { required: true }),
        F('contact', 'جهة الاتصال', 'Contact person'),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
      ],
      seed: [
        { name: 'شركة الرياض العقارية', contact: 'م. سلطان العتيبي', phone: '0551001122', city: 'الرياض' },
        { name: 'وزارة التعليم - إدارة المباني', contact: 'أ. حمد الشهري', phone: '0112003344', city: 'الرياض' },
        { name: 'مجموعة الواحة الفندقية', contact: 'أ. ليلى الحربي', phone: '0553221144', city: 'جدة' },
      ],
    },
    projects: {
      ar: 'المشاريع', en: 'Projects', icon: 'projects',
      fields: [
        F('name', 'المشروع', 'Project', 'text', { required: true }),
        F('client_id', 'العميل', 'Client', 'ref', { ref: 'clients', required: true }),
        F('value', 'قيمة العقد', 'Contract value', 'money'),
        F('start', 'البداية', 'Start', 'date'),
        F('end', 'التسليم', 'Handover', 'date'),
        F('progress', 'نسبة الإنجاز %', 'Progress %', 'number'),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'active', ar: 'جاري', en: 'Active' }, { v: 'hold', ar: 'متوقف', en: 'On hold' }, { v: 'done', ar: 'منتهي', en: 'Completed' }],
        }),
      ],
      seed: [
        { name: 'مجمع سكني - حي الملقا', client_id: '@0', value: 4800000, start: '2026-03-01', end: '2027-02-28', progress: 62, status: 'active' },
        { name: 'مدرسة ابتدائية - شمال الرياض', client_id: '@1', value: 7200000, start: '2026-01-15', end: '2027-06-30', progress: 41, status: 'active' },
        { name: 'توسعة فندق الواحة', client_id: '@2', value: 2600000, start: '2026-06-01', end: '2027-01-31', progress: 18, status: 'hold' },
      ],
    },
    boq: {
      ar: 'بنود الأعمال (BOQ)', en: 'Bill of quantities', icon: 'projects',
      fields: [
        F('project_id', 'المشروع', 'Project', 'ref', { ref: 'projects', required: true }),
        F('desc', 'البند', 'Item'),
        F('unit', 'الوحدة', 'Unit', 'select', {
          options: [{ v: 'm2', ar: 'م٢', en: 'm2' }, { v: 'm3', ar: 'م٣', en: 'm3' }, { v: 'ls', ar: 'مقطوعية', en: 'Lump sum' }],
        }),
        F('qty', 'الكمية', 'Qty', 'number'),
        F('rate', 'سعر الوحدة', 'Rate', 'money'),
      ],
      seed: [
        { project_id: '@0', desc: 'أعمال خرسانة مسلحة', unit: 'm3', qty: 1800, rate: 950 },
        { project_id: '@0', desc: 'أعمال بلوك وبناء', unit: 'm2', qty: 6200, rate: 145 },
        { project_id: '@1', desc: 'أعمال تشطيبات داخلية', unit: 'm2', qty: 8400, rate: 210 },
        { project_id: '@2', desc: 'أعمال كهرباء', unit: 'ls', qty: 1, rate: 480000 },
      ],
    },
    progress_bills: {
      ar: 'المستخلصات', en: 'Progress bills', icon: 'accounting', doc: true,
      numberPrefix: 'PB', revenueAccount: '4300',
      fields: [
        F('project_id', 'المشروع', 'Project', 'ref', { ref: 'projects', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('retention', 'المحتجز %', 'Retention %', 'number', { list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'بنود المستخلص', en: 'Bill lines',
        fields: [F('desc', 'البند', 'Item', 'text'), F('qty', 'الكمية', 'Qty', 'number'), F('price', 'قيمة البند', 'Amount', 'money')],
      },
      seed: [
        { project_id: '@0', date: '2026-10-31', retention: 5, status: 'paid', lines: [['أعمال خرسانة مسلحة - مستخلص أول', 1, 620000]] },
        { project_id: '@0', date: '2026-11-30', retention: 5, status: 'posted', lines: [['أعمال بلوك وبناء - مستخلص ثانٍ', 1, 480000]] },
        { project_id: '@1', date: '2026-11-25', retention: 10, status: 'posted', lines: [['أعمال تشطيبات داخلية - مستخلص أول', 1, 910000]] },
      ],
    },
    subcontractors: {
      ar: 'مقاولون من الباطن', en: 'Subcontractors', icon: 'hr',
      fields: [
        F('name', 'المقاول', 'Subcontractor', 'text', { required: true }),
        F('trade', 'التخصص', 'Trade', 'select', {
          options: [{ v: 'civil', ar: 'أعمال مدنية', en: 'Civil' }, { v: 'elec', ar: 'كهرباء', en: 'Electrical' }, { v: 'mech', ar: 'ميكانيكا', en: 'Mechanical' }, { v: 'finish', ar: 'تشطيبات', en: 'Finishing' }],
        }),
        F('phone', 'الجوال', 'Mobile'),
        F('contract_value', 'قيمة العقد', 'Contract value', 'money'),
      ],
      seed: [
        { name: 'مؤسسة الأساس للمقاولات', trade: 'civil', phone: '0551239988', contract_value: 1450000 },
        { name: 'شركة النور للكهرباء', trade: 'elec', phone: '0507776655', contract_value: 620000 },
        { name: 'مؤسسة الإتقان للتشطيبات', trade: 'finish', phone: '0534443322', contract_value: 880000 },
      ],
    },
    suppliers: {
      ar: 'موردو المواد', en: 'Material suppliers', icon: 'purchase',
      fields: [
        F('name', 'المورد', 'Supplier', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('category', 'التصنيف', 'Category'),
      ],
      seed: [
        { name: 'مصنع الخرسانة الجاهزة', phone: '0114556677', category: 'خرسانة' },
        { name: 'شركة الحديد السعودي', phone: '0112667788', category: 'حديد' },
        { name: 'مؤسسة البناء الحديث', phone: '0138776655', category: 'بلوك ومواد بناء' },
      ],
    },
    materials: {
      ar: 'المواد', en: 'Materials', icon: 'inventory',
      fields: [
        F('name', 'المادة', 'Material', 'text', { required: true }),
        F('unit', 'الوحدة', 'Unit', 'select', { options: [{ v: 'ton', ar: 'طن', en: 'Ton' }, { v: 'm3', ar: 'م٣', en: 'm3' }, { v: 'pcs', ar: 'قطعة', en: 'Piece' }] }),
        F('cost', 'سعر الوحدة', 'Unit cost', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
      ],
      seed: [
        { name: 'حديد تسليح ١٦ مم', unit: 'ton', cost: 2750, stock: 42 },
        { name: 'خرسانة جاهزة ٣٥ ميجا', unit: 'm3', cost: 265, stock: 0 },
        { name: 'بلوك ٢٠ سم', unit: 'pcs', cost: 3.1, stock: 18000 },
      ],
    },
    purchase_bills: {
      ar: 'فواتير الموردين', en: 'Supplier bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '5610', direction: 'purchase',
      fields: [
        F('partner_id', 'المورد', 'Supplier', 'ref', { ref: 'suppliers', required: true }),
        F('project_id', 'المشروع', 'Project', 'ref', { ref: 'projects', list: false }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [F('desc', 'البيان', 'Description', 'text'), F('qty', 'الكمية', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', project_id: '@0', date: '2026-11-05', status: 'posted', lines: [['خرسانة جاهزة ٣٥ ميجا', 320, 265]] },
        { partner_id: '@1', project_id: '@0', date: '2026-11-12', status: 'paid', lines: [['حديد تسليح ١٦ مم', 24, 2750]] },
        { partner_id: '@2', project_id: '@1', date: '2026-11-19', status: 'posted', lines: [['بلوك ٢٠ سم', 9000, 3.1]] },
      ],
    },
  },
}
