'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

// ── Activity: Clinic / polyclinic ────────────────────────────────────────────
module.exports = {
  key: 'clinic',
  ar: 'عيادة',
  en: 'Clinic',
  icon: 'clinic',
  color: '#0e7490',
  descAr: 'ملفات المرضى، مواعيد الأطباء، الخدمات الطبية، والفواتير والتأمين.',
  descEn: 'Patient files, doctor schedules, medical services, invoicing and insurance.',
  currency: 'SAR',
  modules: [
    { key: 'clinic', ar: 'العيادة', en: 'Clinic', icon: 'clinic', entities: ['patients', 'doctors', 'appointments', 'services'] },
    { key: 'sales', ar: 'الفواتير', en: 'Invoices', icon: 'sales', entities: ['insurers', 'invoices'] },
    { key: 'inventory', ar: 'الصيدلية', en: 'Pharmacy', icon: 'inventory', entities: ['medicines'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
  ],
  accounts: baseAccounts().concat([
    { code: '1220', ar: 'مستحقات شركات التأمين', en: 'Insurance receivables', type: 'asset' },
    { code: '4150', ar: 'إيرادات الخدمات الطبية', en: 'Medical service revenue', type: 'revenue' },
    { code: '4160', ar: 'إيرادات الصيدلية', en: 'Pharmacy revenue', type: 'revenue' },
    { code: '5230', ar: 'عمولات الأطباء', en: 'Doctor commissions', type: 'expense' },
    { code: '5240', ar: 'مستلزمات طبية', en: 'Medical supplies', type: 'expense' },
  ]),
  entities: {
    patients: {
      ar: 'المرضى', en: 'Patients', icon: 'clinic',
      fields: [
        F('name', 'اسم المريض', 'Patient', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('gender', 'الجنس', 'Gender', 'select', { options: [{ v: 'm', ar: 'ذكر', en: 'Male' }, { v: 'f', ar: 'أنثى', en: 'Female' }] }),
        F('age', 'العمر', 'Age', 'number'),
        F('insurer_id', 'شركة التأمين', 'Insurer', 'ref', { ref: 'insurers' }),
        F('file_no', 'رقم الملف', 'File no.', 'text', { list: false }),
      ],
      seed: [
        { name: 'عبدالله الشمري', phone: '0551112233', gender: 'm', age: 34, insurer_id: '@0', file_no: 'P-1001' },
        { name: 'نورة العتيبي', phone: '0502223344', gender: 'f', age: 28, insurer_id: '@1', file_no: 'P-1002' },
        { name: 'محمد الزهراني', phone: '0533334455', gender: 'm', age: 45, insurer_id: '@0', file_no: 'P-1003' },
        { name: 'سارة القحطاني', phone: '0564445566', gender: 'f', age: 31, insurer_id: '', file_no: 'P-1004' },
        { name: 'خالد الدوسري', phone: '0575556677', gender: 'm', age: 52, insurer_id: '@2', file_no: 'P-1005' },
      ],
    },
    doctors: {
      ar: 'الأطباء', en: 'Doctors', icon: 'hr',
      fields: [
        F('name', 'اسم الطبيب', 'Doctor', 'text', { required: true }),
        F('specialty', 'التخصص', 'Specialty', 'select', {
          options: [{ v: 'gp', ar: 'طب عام', en: 'General' }, { v: 'dental', ar: 'أسنان', en: 'Dental' }, { v: 'derm', ar: 'جلدية', en: 'Dermatology' }, { v: 'pedia', ar: 'أطفال', en: 'Pediatrics' }],
        }),
        F('phone', 'الجوال', 'Mobile'),
        F('commission', 'نسبة العمولة %', 'Commission %', 'number'),
      ],
      seed: [
        { name: 'د. أحمد الغامدي', specialty: 'gp', phone: '0551000001', commission: 25 },
        { name: 'د. هند المطيري', specialty: 'dental', phone: '0551000002', commission: 30 },
        { name: 'د. فيصل العمري', specialty: 'derm', phone: '0551000003', commission: 28 },
        { name: 'د. ريم السالم', specialty: 'pedia', phone: '0551000004', commission: 25 },
      ],
    },
    appointments: {
      ar: 'المواعيد', en: 'Appointments', icon: 'clinic',
      fields: [
        F('patient_id', 'المريض', 'Patient', 'ref', { ref: 'patients', required: true }),
        F('doctor_id', 'الطبيب', 'Doctor', 'ref', { ref: 'doctors', required: true }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('time', 'الوقت', 'Time', 'text'),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'booked', ar: 'محجوز', en: 'Booked' }, { v: 'done', ar: 'تمت', en: 'Completed' }, { v: 'cancel', ar: 'ملغي', en: 'Cancelled' }],
        }),
      ],
      seed: [
        { patient_id: '@0', doctor_id: '@0', date: '2026-11-29', time: '10:30', status: 'done' },
        { patient_id: '@1', doctor_id: '@1', date: '2026-11-29', time: '11:00', status: 'done' },
        { patient_id: '@2', doctor_id: '@2', date: '2026-11-30', time: '16:15', status: 'booked' },
        { patient_id: '@3', doctor_id: '@0', date: '2026-11-30', time: '17:00', status: 'booked' },
        { patient_id: '@4', doctor_id: '@3', date: '2026-12-01', time: '09:45', status: 'booked' },
      ],
    },
    services: {
      ar: 'الخدمات الطبية', en: 'Medical services', icon: 'clinic',
      fields: [
        F('name', 'الخدمة', 'Service', 'text', { required: true }),
        F('dept', 'القسم', 'Department', 'select', {
          options: [{ v: 'gp', ar: 'طب عام', en: 'General' }, { v: 'dental', ar: 'أسنان', en: 'Dental' }, { v: 'lab', ar: 'مختبر', en: 'Lab' }, { v: 'xray', ar: 'أشعة', en: 'Radiology' }],
        }),
        F('price', 'السعر', 'Price', 'money'),
        F('duration', 'المدة (دقيقة)', 'Duration (min)', 'number'),
      ],
      seed: [
        { name: 'استشارة طبية', dept: 'gp', price: 150, duration: 20 },
        { name: 'حشوة أسنان', dept: 'dental', price: 350, duration: 45 },
        { name: 'تنظيف أسنان', dept: 'dental', price: 250, duration: 30 },
        { name: 'تحليل دم شامل', dept: 'lab', price: 180, duration: 15 },
        { name: 'أشعة صدر', dept: 'xray', price: 220, duration: 15 },
      ],
    },
    insurers: {
      ar: 'شركات التأمين', en: 'Insurers', icon: 'crm',
      fields: [
        F('name', 'الشركة', 'Insurer', 'text', { required: true }),
        F('phone', 'الهاتف', 'Phone'),
        F('copay', 'نسبة تحمل المريض %', 'Patient copay %', 'number'),
      ],
      seed: [
        { name: 'بوبا العربية', phone: '8001234567', copay: 20 },
        { name: 'التعاونية للتأمين', phone: '8007654321', copay: 15 },
        { name: 'ميدغلف', phone: '8002468101', copay: 25 },
      ],
    },
    medicines: {
      ar: 'أدوية الصيدلية', en: 'Pharmacy items', icon: 'inventory',
      fields: [
        F('name', 'الدواء', 'Medicine', 'text', { required: true }),
        F('unit', 'الوحدة', 'Unit', 'select', { options: [{ v: 'box', ar: 'علبة', en: 'Box' }, { v: 'strip', ar: 'شريط', en: 'Strip' }] }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('price', 'سعر البيع', 'Price', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
      ],
      seed: [
        { name: 'باراسيتامول ٥٠٠ مجم', unit: 'box', cost: 6, price: 12, stock: 340 },
        { name: 'أموكسيسيلين ٥٠٠', unit: 'box', cost: 18, price: 29, stock: 150 },
        { name: 'أوميبرازول ٢٠', unit: 'box', cost: 14, price: 24, stock: 210 },
        { name: 'كمامات طبية ٥٠', unit: 'box', cost: 9, price: 17, stock: 90 },
      ],
    },
    invoices: {
      ar: 'فواتير المرضى', en: 'Patient invoices', icon: 'sales', doc: true,
      partner: 'patients', partnerLabel: { ar: 'المريض', en: 'Patient' }, numberPrefix: 'INV',
      revenueAccount: '4150',
      fields: [
        F('partner_id', 'المريض', 'Patient', 'ref', { ref: 'patients', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('insurer_id', 'شركة التأمين', 'Insurer', 'ref', { ref: 'insurers', list: false }),
      ],
      lines: {
        ar: 'الخدمات', en: 'Services',
        fields: [F('desc', 'الخدمة', 'Service', 'text'), F('qty', 'العدد', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-29', status: 'paid', insurer_id: '@0', lines: [['استشارة طبية', 1, 150], ['تحليل دم شامل', 1, 180]] },
        { partner_id: '@1', date: '2026-11-29', status: 'posted', insurer_id: '@1', lines: [['حشوة أسنان', 1, 350]] },
        { partner_id: '@3', date: '2026-11-30', status: 'draft', lines: [['تنظيف أسنان', 1, 250], ['استشارة طبية', 1, 150]] },
      ],
    },
  },
}
