'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

const APPT_STATUS = [
  { v: 'booked', ar: 'محجوز', en: 'Booked' },
  { v: 'confirmed', ar: 'مؤكد', en: 'Confirmed' },
  { v: 'waiting', ar: 'في الانتظار', en: 'Waiting' },
  { v: 'completed', ar: 'منتهي', en: 'Completed' },
  { v: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
  { v: 'no_show', ar: 'لم يحضر', en: 'No show' },
]

// ── Activity: a single clinic — one doctor, one location, deliberately light ──
module.exports = {
  key: 'clinic-single',
  ar: 'عيادة واحدة',
  en: 'Single clinic',
  icon: 'clinic',
  color: '#0f766e',
  descAr: 'عيادة طبيب واحد: مرضى، مواعيد، خدمات وأسعار، فواتير ومدفوعات، ومخزون بسيط للأصناف، مع تقارير أساسية.',
  descEn: 'One-doctor clinic: patients, appointments, services and prices, invoices and payments, simple item stock, and basic reports.',
  currency: 'SAR',
  modules: [
    { key: 'clinic', ar: 'العيادة', en: 'Clinic', icon: 'clinic', entities: ['patients', 'appointments', 'doctors', 'services'] },
    { key: 'billing', ar: 'الفواتير والمدفوعات', en: 'Invoices & payments', icon: 'sales', entities: ['invoices', 'payments'] },
    { key: 'stock', ar: 'الأصناف والمخزون', en: 'Items & stock', icon: 'inventory', entities: ['medicines'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
    { key: 'reports', ar: 'التقارير', en: 'Reports', icon: 'reports', special: 'reports' },
    { key: 'portal', ar: 'بوابة المرضى والتذكيرات', en: 'Patient portal & reminders', icon: 'crm', special: 'portal' },
  ],
  accounts: baseAccounts().concat([
    { code: '1230', ar: 'مخزون العيادة', en: 'Clinic inventory', type: 'asset' },
    { code: '4150', ar: 'إيرادات الخدمات الطبية', en: 'Medical service revenue', type: 'revenue' },
    { code: '4160', ar: 'إيرادات الأصناف', en: 'Items revenue', type: 'revenue' },
    { code: '5240', ar: 'مستلزمات طبية', en: 'Medical supplies', type: 'expense' },
  ]),
  entities: {
    patients: {
      ar: 'المرضى',
      en: 'Patients',
      icon: 'clinic',
      fields: [
        F('name', 'اسم المريض', 'Patient', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('file_no', 'رقم الملف', 'File no.'),
        F('age', 'العمر', 'Age', 'number'),
        F('gender', 'الجنس', 'Gender', 'select', {
          options: [
            { v: 'm', ar: 'ذكر', en: 'Male' },
            { v: 'f', ar: 'أنثى', en: 'Female' },
          ],
        }),
        F('allergies', 'حساسية', 'Allergies', 'text', { list: false }),
        F('chronic', 'أمراض مزمنة', 'Chronic', 'text', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
        F('portal_code', 'كود بوابة المريض', 'Portal code', 'text', { list: false, hint: 'يسلَّم للمريض مع رقم جواله للدخول إلى بوابة المريض' }),
        F('portal_on', 'بوابة المريض', 'Portal access', 'select', {
          options: [
            { v: 'yes', ar: 'مفعّلة', en: 'Enabled' },
            { v: 'no', ar: 'موقوفة', en: 'Disabled' },
          ],
          list: false,
        }),
      ],
      seed: [
        { name: 'محمد السالم', phone: '0551000001', file_no: 'C-1001', age: 30, gender: 'm', allergies: '', chronic: '', notes: '' },
        { name: 'سارة الفهد', phone: '0551000002', file_no: 'C-1002', age: 24, gender: 'f', allergies: 'بنسلين', chronic: '', notes: '' },
        { name: 'يوسف العمر', phone: '0551000003', file_no: 'C-1003', age: 45, gender: 'm', allergies: '', chronic: 'ضغط', notes: '' },
        { name: 'هيا المالكي', phone: '0551000004', file_no: 'C-1004', age: 37, gender: 'f', allergies: '', chronic: '', notes: '' },
      ],
    },
    doctors: {
      ar: 'الطبيب',
      en: 'Doctor',
      icon: 'hr',
      fields: [
        F('name', 'اسم الطبيب', 'Doctor', 'text', { required: true }),
        F('specialty', 'التخصص', 'Specialty'),
        F('phone', 'الجوال', 'Mobile'),
        F('room', 'العيادة', 'Room'),
        F('schedule', 'ساعات العمل', 'Working hours', 'text', { list: false }),
      ],
      seed: [{ name: 'د. أحمد الغامدي', specialty: 'طب عام', phone: '0552000001', room: 'عيادة 1', schedule: 'السبت-الخميس 9ص-5م' }],
    },
    services: {
      ar: 'الخدمات والأسعار',
      en: 'Services & prices',
      icon: 'inventory',
      fields: [
        F('name', 'الخدمة', 'Service', 'text', { required: true }),
        F('price', 'السعر', 'Price', 'money'),
        F('duration', 'المدة (دقيقة)', 'Minutes', 'number', { list: false }),
      ],
      seed: [
        { name: 'كشف', price: 120, duration: 20 },
        { name: 'استشارة متابعة', price: 70, duration: 15 },
        { name: 'إبرة / حقنة', price: 60, duration: 10 },
        { name: 'غيار جروح', price: 90, duration: 15 },
      ],
    },
    appointments: {
      ar: 'المواعيد',
      en: 'Appointments',
      icon: 'clinic',
      fields: [
        F('patient_id', 'المريض', 'Patient', 'ref', { ref: 'patients', required: true }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('time', 'الوقت', 'Time', 'text'),
        F('service_id', 'الخدمة', 'Service', 'ref', { ref: 'services' }),
        F('status', 'الحالة', 'Status', 'select', { options: APPT_STATUS }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      seed: [
        { patient_id: '@0', date: '2026-12-06', time: '09:30', service_id: '@0', status: 'confirmed', notes: '' },
        { patient_id: '@1', date: '2026-12-06', time: '10:15', service_id: '@1', status: 'booked', notes: '' },
        { patient_id: '@2', date: '2026-12-07', time: '11:00', service_id: '@0', status: 'booked', notes: '' },
        { patient_id: '@3', date: '2026-12-05', time: '12:00', service_id: '@2', status: 'completed', notes: '' },
      ],
    },
    invoices: {
      ar: 'الفواتير',
      en: 'Invoices',
      icon: 'sales',
      doc: true,
      partner: 'patients',
      partnerLabel: { ar: 'المريض', en: 'Patient' },
      numberPrefix: 'INV',
      revenueAccount: '4150',
      fields: [
        F('partner_id', 'المريض', 'Patient', 'ref', { ref: 'patients', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', {
          options: ['SAR', 'EGP', 'AED', 'USD'].map((c) => ({ v: c, ar: c, en: c })),
          list: false,
        }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      lines: {
        ar: 'الخدمات والأصناف',
        en: 'Services and items',
        fields: [
          F('service_id', 'الخدمة', 'Service', 'ref', { ref: 'services' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'السعر', 'Price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-28', status: 'paid', lines: [['@0', 'كشف', 1, 120, 0]] },
        { partner_id: '@1', date: '2026-11-29', status: 'posted', lines: [['@1', 'استشارة متابعة', 1, 70, 0], ['@2', 'إبرة', 1, 60, 0]] },
        { partner_id: '@2', date: '2026-12-02', status: 'posted', lines: [['@0', 'كشف', 1, 120, 0]] },
        { partner_id: '@3', date: '2026-12-04', status: 'draft', lines: [['@3', 'غيار جروح', 1, 90, 0]] },
      ],
    },
    payments: {
      ar: 'المدفوعات',
      en: 'Payments',
      icon: 'sales',
      doc: true,
      partner: 'patients',
      partnerLabel: { ar: 'المريض', en: 'Patient' },
      numberPrefix: 'RCP',
      journalType: 'receipt',
      fields: [
        F('partner_id', 'المريض', 'Patient', 'ref', { ref: 'patients', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('method', 'طريقة الدفع', 'Method', 'select', {
          options: [
            { v: 'cash', ar: 'نقدي', en: 'Cash' },
            { v: 'card', ar: 'شبكة / بطاقة', en: 'Card' },
          ],
        }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'توزيع الدفعة على الفواتير',
        en: 'Allocation to invoices',
        fields: [
          F('invoice_id', 'الفاتورة', 'Invoice', 'ref', { ref: 'invoices' }),
          F('amount', 'المبلغ', 'Amount', 'money'),
        ],
      },
      seed: [{ partner_id: '@0', date: '2026-11-28', method: 'cash', status: 'posted', lines: [['@0', 120]] }],
    },
    medicines: {
      ar: 'الأصناف',
      en: 'Items',
      icon: 'inventory',
      fields: [
        F('name', 'الصنف', 'Item', 'text', { required: true }),
        F('cost', 'التكلفة', 'Cost', 'money', { list: false }),
        F('price', 'سعر البيع', 'Price', 'money'),
        F('stock', 'الرصيد', 'Stock', 'number'),
        F('expiry', 'الانتهاء', 'Expiry', 'text', { list: false }),
      ],
      seed: [
        { name: 'باراسيتامول 500', cost: 6, price: 12, stock: 200, expiry: '2027-06' },
        { name: 'أموكسيسيلين 500', cost: 18, price: 32, stock: 120, expiry: '2027-02' },
        { name: 'شاش طبي', cost: 3, price: 7, stock: 300, expiry: '2029-01' },
        { name: 'محلول ملحي', cost: 4, price: 9, stock: 80, expiry: '2027-09' },
      ],
    },
  },
}
