'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

const DELIVERY = [
  { v: 'preparing', ar: 'قيد التجهيز', en: 'Preparing' },
  { v: 'partial', ar: 'تسليم جزئي', en: 'Partially delivered' },
  { v: 'delivered', ar: 'تم التسليم', en: 'Delivered' },
]

const CURRENCY_OPTIONS = ['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD', 'EUR', 'GBP'].map((c) => ({ v: c, ar: c, en: c }))

const WO_STATUS = [
  { v: 'planned', ar: 'مخطط', en: 'Planned' },
  { v: 'progress', ar: 'قيد التنفيذ', en: 'In progress' },
  { v: 'done', ar: 'منتهي', en: 'Done' },
  { v: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
]

const KIND = [
  { v: 'finished', ar: 'منتج تام', en: 'Finished good' },
  { v: 'raw', ar: 'مادة خام', en: 'Raw material' },
  { v: 'byproduct', ar: 'منتج ثانوي', en: 'By-product' },
]

const UNITS = [
  { v: 'pcs', ar: 'قطعة', en: 'Piece' },
  { v: 'box', ar: 'كرتون', en: 'Box' },
  { v: 'kg', ar: 'كجم', en: 'Kg' },
  { v: 'l', ar: 'لتر', en: 'Litre' },
]

// ── Activity: Manufacturing ──────────────────────────────────────────────────
module.exports = {
  key: 'manufacturing',
  ar: 'مصنع',
  en: 'Manufacturing',
  icon: 'manufacturing',
  color: '#b45309',
  descAr: 'قوائم مواد، أوامر تصنيع، مراكز عمل وتكلفة إنتاج، مع بيع وشراء ومخزون متعدد المستودعات.',
  descEn: 'Bills of material, production orders, work centres and production cost, with sales, purchasing and multi-warehouse stock.',
  currency: 'SAR',
  modules: [
    { key: 'manufacturing', ar: 'التصنيع', en: 'Manufacturing', icon: 'manufacturing', entities: ['work_orders', 'boms', 'work_centers'] },
    { key: 'sales', ar: 'المبيعات', en: 'Sales', icon: 'sales', entities: ['customers', 'sales_invoices', 'extra_invoices', 'receipt_vouchers', 'wallet_txns'] },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['suppliers', 'purchase_bills', 'extra_bills', 'payment_vouchers'] },
    { key: 'inventory', ar: 'المخزون', en: 'Inventory', icon: 'inventory', entities: ['products', 'item_groups', 'warehouses', 'storekeepers', 'transfers', 'stock_moves'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
    { key: 'reports', ar: 'التقارير', en: 'Reports', icon: 'reports', special: 'reports' },
  ],
  accounts: baseAccounts().concat([
    { code: '1320', ar: 'مواد خام', en: 'Raw materials', type: 'asset' },
    { code: '1330', ar: 'إنتاج تحت التشغيل', en: 'Work in progress', type: 'asset' },
    { code: '1340', ar: 'منتجات تامة', en: 'Finished goods', type: 'asset' },
    { code: '1610', ar: 'آلات ومعدات', en: 'Machinery', type: 'asset' },
    { code: '2310', ar: 'دفعات مقدمة من العملاء', en: 'Customer advances', type: 'liability' },
    { code: '5210', ar: 'أجور مباشرة', en: 'Direct labour', type: 'expense' },
    { code: '5220', ar: 'تكاليف صناعية غير مباشرة', en: 'Manufacturing overhead', type: 'expense' },
    { code: '5350', ar: 'تسويات محافظ العملاء', en: 'Customer wallet adjustments', type: 'expense' },
    { code: '5600', ar: 'مصروفات نقل وشحن', en: 'Freight and shipping', type: 'expense' },
    { code: '5650', ar: 'خصم مسموح به', en: 'Discounts allowed', type: 'expense' },
  ]),
  entities: {
    // ── manufacturing ────────────────────────────────────────────────────────
    work_centers: {
      ar: 'مراكز العمل والآلات', en: 'Work centres & machines', icon: 'manufacturing',
      fields: [
        F('name', 'المركز', 'Work centre', 'text', { required: true }),
        F('code', 'الكود', 'Code'),
        F('cost_per_hour', 'تكلفة الساعة', 'Cost per hour', 'money'),
        F('capacity', 'ساعات متاحة يومياً', 'Hours per day', 'number'),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'run', ar: 'تعمل', en: 'Running' }, { v: 'maint', ar: 'صيانة', en: 'Maintenance' }, { v: 'off', ar: 'متوقفة', en: 'Idle' }],
        }),
      ],
      seed: [
        { name: 'ماكينة حقن ١', code: 'INJ-01', cost_per_hour: 45, capacity: 8, status: 'run' },
        { name: 'ماكينة حقن ٢', code: 'INJ-02', cost_per_hour: 52, capacity: 8, status: 'maint' },
        { name: 'خط التجميع', code: 'ASM-01', cost_per_hour: 30, capacity: 6, status: 'run' },
      ],
    },
    boms: {
      ar: 'قوائم المواد (BOM)', en: 'Bills of material', icon: 'manufacturing',
      fields: [
        F('product_id', 'المنتج التام', 'Finished good', 'ref', { ref: 'products', required: true }),
        F('component_id', 'المكوّن', 'Component', 'ref', { ref: 'products', required: true }),
        F('qty', 'الكمية لكل وحدة', 'Qty per unit', 'number'),
        F('scrap', 'الهالك %', 'Scrap %', 'number'),
        F('note', 'ملاحظة', 'Note', 'text', { list: false }),
      ],
      seed: [
        { product_id: '@0', component_id: '@4', qty: 1.8, scrap: 2 },
        { product_id: '@0', component_id: '@6', qty: 8, scrap: 0 },
        { product_id: '@0', component_id: '@5', qty: 0.02, scrap: 2 },
        { product_id: '@1', component_id: '@4', qty: 4.2, scrap: 3 },
        { product_id: '@1', component_id: '@6', qty: 12, scrap: 0 },
        { product_id: '@2', component_id: '@4', qty: 1.1, scrap: 2 },
        { product_id: '@2', component_id: '@6', qty: 2, scrap: 0 },
        { product_id: '@3', component_id: '@7', qty: 2, scrap: 1 },
        { product_id: '@3', component_id: '@6', qty: 16, scrap: 0 },
      ],
    },
    work_orders: {
      ar: 'أوامر التصنيع', en: 'Production orders', icon: 'manufacturing', doc: true,
      numberPrefix: 'WO', journalType: 'production', special: 'work_orders',
      fields: [
        F('product_id', 'المنتج', 'Product', 'ref', { ref: 'products', required: true }),
        F('qty', 'الكمية المطلوبة', 'Planned qty', 'number', { required: true }),
        F('date', 'تاريخ البدء', 'Start date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: WO_STATUS }),
        F('work_center_id', 'مركز العمل', 'Work centre', 'ref', { ref: 'work_centers' }),
        F('hours', 'ساعات التشغيل', 'Machine hours', 'number'),
        F('warehouse_id', 'مستودع الصرف', 'Issue store', 'ref', { ref: 'warehouses' }),
        F('fg_warehouse_id', 'مستودع الاستلام', 'Receipt store', 'ref', { ref: 'warehouses' }),
        F('scrap_qty', 'الوحدات التالفة', 'Scrapped units', 'number', { list: false }),
        F('byproduct_id', 'المنتج الثانوي', 'By-product', 'ref', { ref: 'products', list: false }),
        F('byproduct_qty', 'كمية المنتج الثانوي', 'By-product qty', 'number', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      seed: [
        { product_id: '@0', qty: 200, date: '2026-11-11', status: 'done', work_center_id: '@0', hours: 24, warehouse_id: '@0', fg_warehouse_id: '@1', scrap_qty: 4, byproduct_id: '@8', byproduct_qty: 12 },
        { product_id: '@1', qty: 80, date: '2026-11-18', status: 'done', work_center_id: '@2', hours: 18, warehouse_id: '@0', fg_warehouse_id: '@1', scrap_qty: 1 },
        { product_id: '@2', qty: 300, date: '2026-11-24', status: 'progress', work_center_id: '@0', hours: 12, warehouse_id: '@0', fg_warehouse_id: '@1', scrap_qty: 6, byproduct_id: '@8', byproduct_qty: 8 },
        { product_id: '@3', qty: 40, date: '2026-11-28', status: 'planned', work_center_id: '@1', hours: 20, warehouse_id: '@0', fg_warehouse_id: '@1' },
      ],
    },
    // ── inventory ────────────────────────────────────────────────────────────
    item_groups: {
      ar: 'مجموعات الأصناف', en: 'Item groups', icon: 'inventory',
      fields: [
        F('name', 'المجموعة', 'Group', 'text', { required: true }),
        F('kind', 'النوع', 'Kind', 'select', { options: KIND }),
        F('note', 'ملاحظة', 'Note', 'text'),
      ],
      seed: [
        { name: 'منتجات تامة', kind: 'finished', note: 'جاهزة للبيع' },
        { name: 'مواد خام', kind: 'raw', note: 'تدخل التصنيع' },
        { name: 'مخلفات ومنتجات ثانوية', kind: 'byproduct', note: 'ناتجة عن التصنيع' },
      ],
    },
    products: {
      ar: 'الأصناف', en: 'Products', icon: 'inventory', special: 'products',
      fields: [
        F('name', 'اسم الصنف', 'Product', 'text', { required: true }),
        F('sku', 'الرمز', 'SKU'),
        F('kind', 'النوع', 'Kind', 'select', { options: KIND }),
        F('group_id', 'المجموعة', 'Group', 'ref', { ref: 'item_groups' }),
        F('unit', 'الوحدة', 'Unit', 'select', { options: UNITS }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('price', 'سعر البيع', 'Price', 'money'),
        F('sell_by_carton', 'بيع بالكرتون', 'Sell by carton', 'select', {
          options: [{ v: 'no', ar: 'لا', en: 'No' }, { v: 'yes', ar: 'نعم', en: 'Yes' }],
        }),
        F('carton_qty', 'عدد الوحدات بالكرتون', 'Units per carton', 'number', { list: false }),
        F('carton_price', 'سعر الكرتون', 'Carton price', 'money', { list: false }),
        F('reorder', 'حد الطلب', 'Reorder point', 'number', { list: false }),
        F('stock', 'رصيد افتتاحي', 'Opening stock', 'number', { list: false }),
      ],
      seed: [
        { name: 'كرسي بلاستيك أبيض', sku: 'CHR-W', kind: 'finished', group_id: '@0', unit: 'pcs', cost: 32, price: 58, sell_by_carton: 'yes', carton_qty: 4, carton_price: 220, stock: 120 },
        { name: 'طاولة بلاستيك ١٢٠ سم', sku: 'TBL-120', kind: 'finished', group_id: '@0', unit: 'pcs', cost: 78, price: 139, sell_by_carton: 'no', stock: 60 },
        { name: 'صندوق تخزين ٥٠ لتر', sku: 'BOX-50', kind: 'finished', group_id: '@0', unit: 'pcs', cost: 19, price: 35, sell_by_carton: 'yes', carton_qty: 6, carton_price: 198, stock: 300 },
        { name: 'رفوف معدنية ٤ أدراج', sku: 'SHF-4', kind: 'finished', group_id: '@0', unit: 'pcs', cost: 145, price: 249, sell_by_carton: 'no', stock: 40 },
        { name: 'حبيبات بولي بروبلين', sku: 'PP-GRAN', kind: 'raw', group_id: '@1', unit: 'kg', cost: 9.5, price: 0, stock: 3400, reorder: 1000 },
        { name: 'صبغة بيضاء', sku: 'PIG-W', kind: 'raw', group_id: '@1', unit: 'kg', cost: 22, price: 0, stock: 480, reorder: 200 },
        { name: 'مسامير تجميع', sku: 'SCR-01', kind: 'raw', group_id: '@1', unit: 'pcs', cost: 0.4, price: 0, stock: 24000, reorder: 8000 },
        { name: 'ألواح معدنية ٢ مم', sku: 'SHT-2', kind: 'raw', group_id: '@1', unit: 'pcs', cost: 34, price: 0, stock: 260, reorder: 100 },
        { name: 'نشارة بلاستيك', sku: 'SCRAP-PP', kind: 'byproduct', group_id: '@2', unit: 'kg', cost: 2.5, price: 0, stock: 0 },
      ],
    },
    warehouses: {
      ar: 'المستودعات', en: 'Warehouses', icon: 'inventory',
      fields: [
        F('name', 'المستودع', 'Warehouse', 'text', { required: true }),
        F('city', 'المدينة', 'City'),
        F('address', 'العنوان', 'Address', 'text', { list: false }),
      ],
      seed: [
        { name: 'مستودع المواد الخام', city: 'الرياض', address: 'المنطقة الصناعية' },
        { name: 'مستودع المنتج التام', city: 'الرياض', address: 'المنطقة الصناعية' },
        { name: 'مستودع التغليف', city: 'الدمام', address: 'طريق الجبيل' },
      ],
    },
    storekeepers: {
      ar: 'أمناء المستودعات', en: 'Storekeepers', icon: 'hr',
      fields: [
        F('name', 'الاسم', 'Name', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('warehouse_id', 'المستودع', 'Warehouse', 'ref', { ref: 'warehouses' }),
      ],
      seed: [
        { name: 'سعد الحربي', phone: '0551110001', warehouse_id: '@0' },
        { name: 'ماجد القحطاني', phone: '0551110002', warehouse_id: '@1' },
        { name: 'خالد العنزي', phone: '0551110003', warehouse_id: '@2' },
      ],
    },
    transfers: {
      ar: 'التحويلات بين المستودعات', en: 'Warehouse transfers', icon: 'inventory', doc: true,
      numberPrefix: 'TR', noJournal: true,
      fields: [
        F('from_warehouse', 'من مستودع', 'From warehouse', 'ref', { ref: 'warehouses', required: true }),
        F('to_warehouse', 'إلى مستودع', 'To warehouse', 'ref', { ref: 'warehouses', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'الأصناف', en: 'Items',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('cost', 'تكلفة الوحدة', 'Unit cost', 'money'),
        ],
      },
      seed: [
        { from_warehouse: '@1', to_warehouse: '@2', date: '2026-11-25', status: 'posted', lines: [['@0', 40, 32], ['@2', 50, 19]] },
      ],
    },
    stock_moves: {
      ar: 'حركات المخزون', en: 'Stock moves', icon: 'inventory',
      fields: [
        F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products', required: true }),
        F('warehouse_id', 'المستودع', 'Warehouse', 'ref', { ref: 'warehouses' }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('type', 'النوع', 'Type', 'select', {
          options: [{ v: 'in', ar: 'إدخال', en: 'Receipt' }, { v: 'out', ar: 'إخراج', en: 'Issue' }],
        }),
        F('qty', 'الكمية', 'Qty', 'number'),
        F('value', 'القيمة', 'Value', 'money', { list: false }),
        F('ref', 'المستند', 'Reference', 'text'),
      ],
      seed: [
        { product_id: '@4', warehouse_id: '@0', date: '2026-11-08', type: 'in', qty: 2000, value: 19000, ref: 'BILL-1001' },
        { product_id: '@6', warehouse_id: '@0', date: '2026-11-09', type: 'in', qty: 8000, value: 3200, ref: 'BILL-1001' },
        { product_id: '@7', warehouse_id: '@0', date: '2026-11-16', type: 'in', qty: 200, value: 6800, ref: 'BILL-1002' },
        { product_id: '@0', warehouse_id: '@1', date: '2026-11-12', type: 'out', qty: 120, value: 3840, ref: 'INV-1001' },
      ],
    },
    // ── sales ────────────────────────────────────────────────────────────────
    customers: {
      ar: 'العملاء', en: 'Customers', icon: 'crm', special: 'customers',
      fields: [
        F('name', 'اسم العميل', 'Customer', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('currency', 'عملة التعامل', 'Currency', 'select', { options: CURRENCY_OPTIONS }),
        F('tax_no', 'الرقم الضريبي', 'Tax number', 'text', { list: false }),
        F('credit_limit', 'حد الائتمان', 'Credit limit', 'money', { list: false }),
        F('opening_balance', 'رصيد افتتاحي', 'Opening balance', 'money', { list: false }),
        F('address', 'العنوان', 'Address', 'text', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      seed: [
        { name: 'معارض الأثاث الحديث', phone: '0551002233', city: 'الرياض', currency: 'SAR', tax_no: '3101223344', credit_limit: 150000, opening_balance: 0 },
        { name: 'شركة المشاريع الكبرى', phone: '0503114455', city: 'جدة', currency: 'SAR', tax_no: '3101998877', credit_limit: 200000, opening_balance: 0 },
        { name: 'مؤسسة البيت العصري', phone: '0539998877', city: 'الدمام', currency: 'SAR', tax_no: '3101776655', credit_limit: 80000, opening_balance: 0 },
        { name: 'أسواق الرفاهية', phone: '0561223344', city: 'الرياض', currency: 'SAR', tax_no: '3101554433', credit_limit: 60000, opening_balance: 0 },
      ],
    },
    sales_invoices: {
      ar: 'فواتير البيع', en: 'Sales invoices', icon: 'sales', doc: true,
      partner: 'customers', partnerLabel: { ar: 'العميل', en: 'Customer' }, numberPrefix: 'INV',
      revenueAccount: '4100',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('delivery_status', 'حالة التسليم', 'Delivery', 'select', { options: DELIVERY }),
        F('delivered_qty', 'الكمية المسلّمة', 'Delivered qty', 'number', { list: false }),
        F('discount_type', 'خصم على الفاتورة', 'Invoice discount', 'select', {
          options: [{ v: 'none', ar: 'بدون', en: 'None' }, { v: 'percent', ar: 'نسبة %', en: 'Percent' }, { v: 'amount', ar: 'مبلغ', en: 'Amount' }],
          list: false,
        }),
        F('discount_value', 'قيمة الخصم', 'Discount value', 'number', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-14', status: 'paid', delivery_status: 'delivered', delivered_qty: 150, services: [{ desc: 'نقل وتوصيل للعميل', qty: 1, price: 420, tax_pct: 15 }, { desc: 'تحميل وتنزيل', qty: 2, price: 90, tax_pct: 15 }], extra: { date: '2026-11-15', due_date: '2026-12-15', status: 'posted' }, lines: [['@0', 'كرسي بلاستيك أبيض', 120, 58, 0], ['@1', 'طاولة بلاستيك ١٢٠ سم', 30, 139, 0]] },
        { partner_id: '@1', date: '2026-11-20', status: 'posted', delivery_status: 'partial', delivered_qty: 180, services: [{ desc: 'شحن إلى الدمام', qty: 1, price: 650, tax_pct: 15 }], extra: { date: '2026-11-21', due_date: '2026-12-21', status: 'draft' }, lines: [['@2', 'صندوق تخزين ٥٠ لتر', 250, 35, 5], ['@0', 'كرسي بلاستيك أبيض', 40, 58, 0]] },
        { partner_id: '@2', date: '2026-11-26', status: 'posted', delivery_status: 'delivered', delivered_qty: 20, lines: [['@3', 'رفوف معدنية ٤ أدراج', 20, 249, 0]] },
        { partner_id: '@3', date: '2026-11-29', status: 'draft', delivery_status: 'preparing', delivered_qty: 0, lines: [['@2', 'صندوق تخزين ٥٠ لتر', 60, 35, 0]] },
      ],
    },
    extra_invoices: {
      ar: 'فواتير تكاليف إضافية (عملاء)', en: 'Additional cost invoices (customers)', icon: 'invoice', doc: true,
      partner: 'customers', partnerLabel: { ar: 'الطرف', en: 'Party' }, numberPrefix: 'EXTC',
      revenueAccount: '4200', expenseAccount: '5600', direction: 'sale',
      fields: [
        F('partner_id', 'الطرف', 'Party', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('due_date', 'تاريخ الاستحقاق', 'Due date', 'date'),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('source_number', 'الفاتورة الأصلية', 'Source document', 'text', { list: false }),
        F('source_entity', 'نوع المستند الأصلي', 'Source type', 'text', { list: false, hidden: true }),
        F('source_id', 'مرجع المستند الأصلي', 'Source id', 'text', { list: false, hidden: true }),
      ],
      lines: {
        ar: 'بنود التكاليف', en: 'Cost lines',
        fields: [
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
        ],
      },
    },
    extra_bills: {
      ar: 'فواتير تكاليف إضافية (موردين)', en: 'Additional cost invoices (suppliers)', icon: 'invoice', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'الطرف', en: 'Party' }, numberPrefix: 'EXTS',
      revenueAccount: '4200', expenseAccount: '5600', direction: 'purchase',
      fields: [
        F('partner_id', 'الطرف', 'Party', 'ref', { ref: 'suppliers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('due_date', 'تاريخ الاستحقاق', 'Due date', 'date'),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('source_number', 'الفاتورة الأصلية', 'Source document', 'text', { list: false }),
        F('source_entity', 'نوع المستند الأصلي', 'Source type', 'text', { list: false, hidden: true }),
        F('source_id', 'مرجع المستند الأصلي', 'Source id', 'text', { list: false, hidden: true }),
      ],
      lines: {
        ar: 'بنود التكاليف', en: 'Cost lines',
        fields: [
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
        ],
      },
    },
    receipt_vouchers: {
      ar: 'سندات القبض', en: 'Receipt vouchers', icon: 'accounting', doc: true,
      partner: 'customers', partnerLabel: { ar: 'العميل', en: 'Customer' }, numberPrefix: 'RV',
      journalType: 'receipt', special: 'receipts',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('method', 'طريقة القبض', 'Method', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'تحويل بنكي', en: 'Bank' }, { v: 'wallet', ar: 'من المحفظة', en: 'Wallet' }],
        }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'توزيع السند على الفواتير', en: 'Allocation to invoices',
        fields: [
          F('invoice_id', 'الفاتورة', 'Invoice', 'ref', { ref: 'sales_invoices' }),
          F('amount', 'المبلغ المخصص', 'Allocated amount', 'money'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-15', status: 'posted', method: 'bank', lines: [['@0', 12799.5]] },
        { partner_id: '@2', date: '2026-11-27', status: 'posted', method: 'cash', lines: [['@2', 2000]] },
      ],
    },
    wallet_txns: {
      ar: 'حركات محفظة العملاء', en: 'Wallet movements', icon: 'accounting',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('type', 'نوع الحركة', 'Movement type', 'select', {
          options: [
            { v: 'in', ar: 'إيداع', en: 'Deposit' },
            { v: 'out', ar: 'صرف / سداد', en: 'Withdrawal' },
            { v: 'refund', ar: 'استرداد', en: 'Refund' },
            { v: 'adjust_add', ar: 'تسوية إضافة', en: 'Adjustment (+)' },
            { v: 'adjust_sub', ar: 'تسوية خصم', en: 'Adjustment (−)' },
          ],
        }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('amount', 'المبلغ', 'Amount', 'money'),
        F('method', 'الخزينة', 'Cash box', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'بنك', en: 'Bank' }],
          list: false,
        }),
        F('ref', 'المرجع', 'Reference', 'text'),
      ],
      seed: [
        { partner_id: '@1', date: '2026-11-21', type: 'in', amount: 3000, method: 'bank', ref: 'إيداع نقدي' },
        { partner_id: '@0', date: '2026-11-28', type: 'refund', amount: 150, method: 'cash', ref: 'استرداد رصيد غير مستخدم' },
      ],
    },
    // ── purchase ─────────────────────────────────────────────────────────────
    suppliers: {
      ar: 'الموردون', en: 'Suppliers', icon: 'purchase', special: 'suppliers',
      fields: [
        F('name', 'اسم المورد', 'Supplier', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('currency', 'عملة التعامل', 'Currency', 'select', { options: CURRENCY_OPTIONS }),
        F('tax_no', 'الرقم الضريبي', 'Tax number', 'text', { list: false }),
        F('opening_balance', 'رصيد افتتاحي', 'Opening balance', 'money', { list: false }),
        F('payment_terms', 'شروط السداد', 'Payment terms', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: '30', ar: '٣٠ يوم', en: '30 days' }, { v: '60', ar: '٦٠ يوم', en: '60 days' }],
          list: false,
        }),
        F('address', 'العنوان', 'Address', 'text', { list: false }),
      ],
      seed: [
        { name: 'شركة البتروكيماويات الوطنية', phone: '0112223344', city: 'الرياض', currency: 'SAR', payment_terms: '30' },
        { name: 'مؤسسة المعادن الشرقية', phone: '0133334455', city: 'الدمام', currency: 'SAR', payment_terms: '60' },
        { name: 'مصنع المسامير الحديث', phone: '0114445566', city: 'الرياض', currency: 'SAR', payment_terms: 'cash' },
      ],
    },
    purchase_bills: {
      ar: 'فواتير الشراء', en: 'Purchase bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '1320', direction: 'purchase',
      fields: [
        F('partner_id', 'المورد', 'Supplier', 'ref', { ref: 'suppliers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('delivery_status', 'حالة الاستلام', 'Receipt status', 'select', { options: DELIVERY }),
        F('discount_type', 'خصم على الفاتورة', 'Bill discount', 'select', {
          options: [{ v: 'none', ar: 'بدون', en: 'None' }, { v: 'percent', ar: 'نسبة %', en: 'Percent' }, { v: 'amount', ar: 'مبلغ', en: 'Amount' }],
          list: false,
        }),
        F('discount_value', 'قيمة الخصم', 'Discount value', 'number', { list: false }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-08', status: 'paid', delivery_status: 'delivered', services: [{ desc: 'شحن بحري وتخليص جمركي', qty: 1, price: 1800, tax_pct: 15, account: '5600' }, { desc: 'تفريغ وتخزين مؤقت', qty: 1, price: 450, tax_pct: 15, account: '5610' }], extra: { date: '2026-11-09', due_date: '2026-12-09', status: 'posted' }, lines: [['@4', 'حبيبات بولي بروبلين', 2000, 9.5, 0], ['@6', 'مسامير تجميع', 8000, 0.4, 0]] },
        { partner_id: '@1', date: '2026-11-16', status: 'posted', delivery_status: 'delivered', services: [{ desc: 'نقل داخلي للمصنع', qty: 1, price: 380, tax_pct: 15, account: '5600' }], extra: { date: '2026-11-17', due_date: '2026-12-17', status: 'posted' }, lines: [['@7', 'ألواح معدنية ٢ مم', 200, 34, 0]] },
        { partner_id: '@2', date: '2026-11-22', status: 'posted', delivery_status: 'partial', lines: [['@6', 'مسامير تجميع', 5000, 0.4, 2]] },
      ],
    },
    payment_vouchers: {
      ar: 'سندات الصرف', en: 'Payment vouchers', icon: 'accounting', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'PV',
      journalType: 'payment', special: 'payments',
      fields: [
        F('partner_id', 'المورد', 'Supplier', 'ref', { ref: 'suppliers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('method', 'طريقة الصرف', 'Method', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'تحويل بنكي', en: 'Bank' }],
        }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
      ],
      lines: {
        ar: 'توزيع السند على الفواتير', en: 'Allocation to bills',
        fields: [
          F('invoice_id', 'الفاتورة', 'Bill', 'ref', { ref: 'purchase_bills' }),
          F('amount', 'المبلغ المخصص', 'Allocated amount', 'money'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-10', status: 'posted', method: 'bank', lines: [['@0', 8000]] },
      ],
    },
  },
}
