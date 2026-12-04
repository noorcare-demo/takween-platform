'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

// ── Activity: Manufacturing ──────────────────────────────────────────────────
module.exports = {
  key: 'manufacturing',
  ar: 'مصنع',
  en: 'Manufacturing',
  icon: 'manufacturing',
  color: '#b45309',
  descAr: 'قوائم مواد، أوامر تصنيع، مواد خام ومنتجات تامة، وتكلفة إنتاج.',
  descEn: 'Bills of material, work orders, raw materials, finished goods and production cost.',
  currency: 'SAR',
  modules: [
    { key: 'manufacturing', ar: 'التصنيع', en: 'Manufacturing', icon: 'manufacturing', entities: ['products', 'boms', 'work_orders', 'machines'] },
    { key: 'inventory', ar: 'المخزون', en: 'Inventory', icon: 'inventory', entities: ['materials', 'warehouses'] },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['suppliers', 'purchase_bills'] },
    { key: 'sales', ar: 'المبيعات', en: 'Sales', icon: 'sales', entities: ['customers', 'sales_invoices'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
  ],
  accounts: baseAccounts().concat([
    { code: '1320', ar: 'مواد خام', en: 'Raw materials', type: 'asset' },
    { code: '1330', ar: 'إنتاج تحت التشغيل', en: 'Work in progress', type: 'asset' },
    { code: '1340', ar: 'منتجات تامة', en: 'Finished goods', type: 'asset' },
    { code: '1610', ar: 'آلات ومعدات', en: 'Machinery', type: 'asset' },
    { code: '5210', ar: 'أجور مباشرة', en: 'Direct labour', type: 'expense' },
    { code: '5220', ar: 'تكاليف صناعية غير مباشرة', en: 'Manufacturing overhead', type: 'expense' },
  ]),
  entities: {
    products: {
      ar: 'المنتجات التامة', en: 'Finished goods', icon: 'manufacturing',
      fields: [
        F('name', 'المنتج', 'Product', 'text', { required: true }),
        F('sku', 'الرمز', 'SKU'),
        F('unit', 'الوحدة', 'Unit', 'select', { options: [{ v: 'pcs', ar: 'قطعة', en: 'Piece' }, { v: 'box', ar: 'كرتون', en: 'Box' }, { v: 'kg', ar: 'كجم', en: 'Kg' }] }),
        F('cost', 'تكلفة الوحدة', 'Unit cost', 'money'),
        F('price', 'سعر البيع', 'Price', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
      ],
      seed: [
        { name: 'كرسي بلاستيك أبيض', sku: 'CHR-W', unit: 'pcs', cost: 32, price: 58, stock: 410 },
        { name: 'طاولة بلاستيك ١٢٠ سم', sku: 'TBL-120', unit: 'pcs', cost: 78, price: 139, stock: 165 },
        { name: 'صندوق تخزين ٥٠ لتر', sku: 'BOX-50', unit: 'pcs', cost: 19, price: 35, stock: 620 },
        { name: 'رفوف معدنية ٤ أدراج', sku: 'SHF-4', unit: 'pcs', cost: 145, price: 249, stock: 48 },
      ],
    },
    materials: {
      ar: 'المواد الخام', en: 'Raw materials', icon: 'inventory',
      fields: [
        F('name', 'المادة', 'Material', 'text', { required: true }),
        F('unit', 'الوحدة', 'Unit', 'select', { options: [{ v: 'kg', ar: 'كجم', en: 'Kg' }, { v: 'pcs', ar: 'قطعة', en: 'Piece' }, { v: 'l', ar: 'لتر', en: 'Litre' }] }),
        F('cost', 'سعر الشراء', 'Purchase cost', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
        F('reorder', 'حد الطلب', 'Reorder point', 'number'),
      ],
      seed: [
        { name: 'حبيبات بولي بروبلين', unit: 'kg', cost: 9.5, stock: 3400, reorder: 1000 },
        { name: 'صبغة بيضاء', unit: 'kg', cost: 22, stock: 480, reorder: 200 },
        { name: 'مسامير تجميع', unit: 'pcs', cost: 0.4, stock: 24000, reorder: 8000 },
        { name: 'ألواح معدنية ٢ مم', unit: 'pcs', cost: 34, stock: 260, reorder: 100 },
      ],
    },
    warehouses: {
      ar: 'المستودعات', en: 'Warehouses', icon: 'inventory',
      fields: [
        F('name', 'المستودع', 'Warehouse', 'text', { required: true }),
        F('city', 'المدينة', 'City'),
      ],
      seed: [
        { name: 'مستودع المواد الخام', city: 'الرياض' },
        { name: 'مستودع المنتج التام', city: 'الرياض' },
      ],
    },
    boms: {
      ar: 'قوائم المواد (BOM)', en: 'Bills of material', icon: 'manufacturing',
      fields: [
        F('product_id', 'المنتج', 'Product', 'ref', { ref: 'products', required: true }),
        F('material_id', 'المادة', 'Material', 'ref', { ref: 'materials', required: true }),
        F('qty', 'الكمية لكل وحدة', 'Qty per unit', 'number'),
        F('scrap', 'الهالك %', 'Scrap %', 'number'),
      ],
      seed: [
        { product_id: '@0', material_id: '@0', qty: 1.8, scrap: 2 },
        { product_id: '@0', material_id: '@2', qty: 8, scrap: 0 },
        { product_id: '@1', material_id: '@0', qty: 4.2, scrap: 3 },
        { product_id: '@2', material_id: '@0', qty: 1.1, scrap: 2 },
        { product_id: '@3', material_id: '@3', qty: 2, scrap: 1 },
      ],
    },
    work_orders: {
      ar: 'أوامر التصنيع', en: 'Work orders', icon: 'manufacturing',
      fields: [
        F('product_id', 'المنتج', 'Product', 'ref', { ref: 'products', required: true }),
        F('qty', 'الكمية المطلوبة', 'Planned qty', 'number'),
        F('date', 'تاريخ البدء', 'Start date', 'date'),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'planned', ar: 'مخطط', en: 'Planned' }, { v: 'progress', ar: 'قيد التنفيذ', en: 'In progress' }, { v: 'done', ar: 'منتهي', en: 'Done' }],
        }),
        F('cost', 'تكلفة الأمر', 'Order cost', 'money'),
      ],
      seed: [
        { product_id: '@0', qty: 200, date: '2026-11-11', status: 'done', cost: 6400 },
        { product_id: '@1', qty: 80, date: '2026-11-18', status: 'done', cost: 6240 },
        { product_id: '@2', qty: 300, date: '2026-11-24', status: 'progress', cost: 5700 },
        { product_id: '@3', qty: 40, date: '2026-11-28', status: 'planned', cost: 5800 },
      ],
    },
    machines: {
      ar: 'الآلات', en: 'Machines', icon: 'manufacturing',
      fields: [
        F('name', 'الآلة', 'Machine', 'text', { required: true }),
        F('code', 'الكود', 'Code'),
        F('capacity', 'الطاقة اليومية', 'Daily capacity', 'number'),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'run', ar: 'تعمل', en: 'Running' }, { v: 'maint', ar: 'صيانة', en: 'Maintenance' }, { v: 'off', ar: 'متوقفة', en: 'Idle' }],
        }),
      ],
      seed: [
        { name: 'ماكينة حقن ١', code: 'INJ-01', capacity: 900, status: 'run' },
        { name: 'ماكينة حقن ٢', code: 'INJ-02', capacity: 900, status: 'maint' },
        { name: 'خط التجميع', code: 'ASM-01', capacity: 400, status: 'run' },
      ],
    },
    customers: {
      ar: 'العملاء', en: 'Customers', icon: 'crm',
      fields: [
        F('name', 'العميل', 'Customer', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('credit_limit', 'حد الائتمان', 'Credit limit', 'money'),
      ],
      seed: [
        { name: 'معارض الأثاث الحديث', phone: '0551002233', city: 'الرياض', credit_limit: 150000 },
        { name: 'شركة المشاريع الكبرى', phone: '0503114455', city: 'جدة', credit_limit: 200000 },
        { name: 'مؤسسة البيت العصري', phone: '0539998877', city: 'الدمام', credit_limit: 80000 },
        { name: 'أسواق الرفاهية', phone: '0561223344', city: 'الرياض', credit_limit: 60000 },
      ],
    },
    suppliers: {
      ar: 'الموردون', en: 'Suppliers', icon: 'purchase',
      fields: [
        F('name', 'المورد', 'Supplier', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('material', 'المادة الموردة', 'Supplied material'),
      ],
      seed: [
        { name: 'شركة البتروكيماويات الوطنية', phone: '0112223344', material: 'حبيبات بولي بروبلين' },
        { name: 'مؤسسة المعادن الشرقية', phone: '0133334455', material: 'ألواح معدنية' },
        { name: 'مصنع المسامير الحديث', phone: '0114445566', material: 'مسامير تجميع' },
      ],
    },
    sales_invoices: {
      ar: 'فواتير البيع', en: 'Sales invoices', icon: 'sales', doc: true,
      partner: 'customers', partnerLabel: { ar: 'العميل', en: 'Customer' }, numberPrefix: 'INV',
      revenueAccount: '4100',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [F('desc', 'البيان', 'Description', 'text'), F('qty', 'الكمية', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-14', status: 'paid', lines: [['كرسي بلاستيك أبيض', 120, 58], ['طاولة بلاستيك ١٢٠ سم', 30, 139]] },
        { partner_id: '@1', date: '2026-11-20', status: 'posted', lines: [['صندوق تخزين ٥٠ لتر', 250, 35]] },
        { partner_id: '@2', date: '2026-11-26', status: 'posted', lines: [['رفوف معدنية ٤ أدراج', 20, 249]] },
      ],
    },
    purchase_bills: {
      ar: 'فواتير الشراء', en: 'Purchase bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '1320', direction: 'purchase',
      fields: [
        F('partner_id', 'المورد', 'Supplier', 'ref', { ref: 'suppliers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [F('desc', 'البيان', 'Description', 'text'), F('qty', 'الكمية', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-09', status: 'paid', lines: [['حبيبات بولي بروبلين', 2000, 9.5]] },
        { partner_id: '@1', date: '2026-11-16', status: 'posted', lines: [['ألواح معدنية ٢ مم', 200, 34]] },
      ],
    },
  },
}
