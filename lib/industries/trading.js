'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

// ── Activity: Trading & distribution ─────────────────────────────────────────
module.exports = {
  key: 'trading',
  ar: 'تجارة وتوزيع',
  en: 'Trading & distribution',
  icon: 'sales',
  color: '#0e7490',
  descAr: 'بيع وشراء البضائع، أرصدة العملاء والموردين، ومخزون متعدد المستودعات.',
  descEn: 'Buy and sell goods with customers, suppliers and multi-warehouse stock.',
  currency: 'SAR',
  modules: [
    { key: 'sales', ar: 'المبيعات', en: 'Sales', icon: 'sales', entities: ['customers', 'sales_invoices', 'payments'] },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['suppliers', 'purchase_bills'] },
    { key: 'inventory', ar: 'المخزون', en: 'Inventory', icon: 'inventory', entities: ['products', 'warehouses', 'stock_moves'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
  ],
  accounts: baseAccounts().concat([
    { code: '1310', ar: 'بضاعة في الطريق', en: 'Goods in transit', type: 'asset' },
    { code: '5600', ar: 'مصروفات نقل وشحن', en: 'Freight and shipping', type: 'expense' },
  ]),
  entities: {
    customers: {
      ar: 'العملاء', en: 'Customers', icon: 'crm',
      fields: [
        F('name', 'اسم العميل', 'Customer', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('tax_no', 'الرقم الضريبي', 'Tax number', 'text', { list: false }),
        F('credit_limit', 'حد الائتمان', 'Credit limit', 'money'),
      ],
      seed: [
        { name: 'مؤسسة النخبة للتجارة', phone: '0551234567', city: 'الرياض', tax_no: '3101223344', credit_limit: 80000 },
        { name: 'شركة درة الخليج', phone: '0509876543', city: 'جدة', tax_no: '3101998877', credit_limit: 120000 },
        { name: 'أسواق المدينة', phone: '0533456789', city: 'المدينة', tax_no: '3101776655', credit_limit: 50000 },
        { name: 'مخازن الشرق', phone: '0567788990', city: 'الدمام', tax_no: '3101554433', credit_limit: 65000 },
        { name: 'متاجر الواحة', phone: '0545566778', city: 'الخبر', tax_no: '3101332211', credit_limit: 40000 },
        { name: 'شركة رواد التوزيع', phone: '0571122334', city: 'الرياض', tax_no: '3101112233', credit_limit: 95000 },
      ],
    },
    suppliers: {
      ar: 'الموردون', en: 'Suppliers', icon: 'purchase',
      fields: [
        F('name', 'اسم المورد', 'Supplier', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('payment_terms', 'شروط السداد', 'Payment terms', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: '30', ar: '٣٠ يوم', en: '30 days' }, { v: '60', ar: '٦٠ يوم', en: '60 days' }],
        }),
      ],
      seed: [
        { name: 'مصنع الرياض للبلاستيك', phone: '0114455667', city: 'الرياض', payment_terms: '30' },
        { name: 'شركة الإمداد العالمية', phone: '0126677889', city: 'جدة', payment_terms: '60' },
        { name: 'مستودع الفيصل', phone: '0138899001', city: 'الدمام', payment_terms: 'cash' },
        { name: 'مجموعة الأمانة', phone: '0112233445', city: 'الرياض', payment_terms: '30' },
      ],
    },
    products: {
      ar: 'الأصناف', en: 'Products', icon: 'inventory',
      fields: [
        F('name', 'اسم الصنف', 'Product', 'text', { required: true }),
        F('sku', 'الرمز', 'SKU'),
        F('category', 'المجموعة', 'Category', 'select', {
          options: [{ v: 'food', ar: 'مواد غذائية', en: 'Food' }, { v: 'home', ar: 'منزلية', en: 'Household' }, { v: 'pack', ar: 'تغليف', en: 'Packaging' }],
        }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('price', 'سعر البيع', 'Price', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
      ],
      seed: [
        { name: 'زيت طبخ ٥ لتر', sku: 'OIL-5L', category: 'food', cost: 38, price: 52, stock: 240 },
        { name: 'أرز بسمتي ١٠ كجم', sku: 'RICE-10', category: 'food', cost: 62, price: 85, stock: 130 },
        { name: 'سكر أبيض ٥ كجم', sku: 'SUG-5', category: 'food', cost: 24, price: 34, stock: 310 },
        { name: 'كرتون تغليف وسط', sku: 'BOX-M', category: 'pack', cost: 3.5, price: 6, stock: 900 },
        { name: 'منظف أرضيات ٤ لتر', sku: 'CLN-4', category: 'home', cost: 12, price: 21, stock: 175 },
        { name: 'أكياس ورقية ١٠٠', sku: 'BAG-100', category: 'pack', cost: 8, price: 14, stock: 420 },
      ],
    },
    warehouses: {
      ar: 'المستودعات', en: 'Warehouses', icon: 'inventory',
      fields: [
        F('name', 'المستودع', 'Warehouse', 'text', { required: true }),
        F('city', 'المدينة', 'City'),
        F('keeper', 'أمين المستودع', 'Keeper'),
      ],
      seed: [
        { name: 'المستودع الرئيسي', city: 'الرياض', keeper: 'سعد الحربي' },
        { name: 'مستودع جدة', city: 'جدة', keeper: 'ماجد القحطاني' },
      ],
    },
    stock_moves: {
      ar: 'حركات المخزون', en: 'Stock moves', icon: 'inventory',
      fields: [
        F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products', required: true }),
        F('warehouse_id', 'المستودع', 'Warehouse', 'ref', { ref: 'warehouses' }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('type', 'النوع', 'Type', 'select', {
          options: [{ v: 'in', ar: 'إدخال', en: 'Receipt' }, { v: 'out', ar: 'إخراج', en: 'Delivery' }],
        }),
        F('qty', 'الكمية', 'Qty', 'number'),
      ],
      seed: [
        { product_id: '@0', warehouse_id: '@0', date: '2026-11-18', type: 'in', qty: 100 },
        { product_id: '@1', warehouse_id: '@0', date: '2026-11-19', type: 'in', qty: 60 },
        { product_id: '@0', warehouse_id: '@0', date: '2026-11-24', type: 'out', qty: 25 },
        { product_id: '@3', warehouse_id: '@1', date: '2026-11-26', type: 'in', qty: 400 },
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
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [F('desc', 'البيان', 'Description', 'text'), F('qty', 'الكمية', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-12', status: 'paid', lines: [['زيت طبخ ٥ لتر', 40, 52], ['أرز بسمتي ١٠ كجم', 20, 85]] },
        { partner_id: '@1', date: '2026-11-17', status: 'posted', lines: [['سكر أبيض ٥ كجم', 60, 34], ['منظف أرضيات ٤ لتر', 25, 21]] },
        { partner_id: '@2', date: '2026-11-21', status: 'posted', lines: [['كرتون تغليف وسط', 200, 6]] },
        { partner_id: '@3', date: '2026-11-27', status: 'draft', lines: [['أكياس ورقية ١٠٠', 80, 14], ['كرتون تغليف وسط', 120, 6]] },
      ],
    },
    purchase_bills: {
      ar: 'فواتير الشراء', en: 'Purchase bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '1300', direction: 'purchase',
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
        { partner_id: '@0', date: '2026-11-10', status: 'paid', lines: [['زيت طبخ ٥ لتر', 100, 38]] },
        { partner_id: '@1', date: '2026-11-15', status: 'posted', lines: [['أرز بسمتي ١٠ كجم', 60, 62]] },
        { partner_id: '@2', date: '2026-11-22', status: 'posted', lines: [['كرتون تغليف وسط', 500, 3.5]] },
      ],
    },
    payments: {
      ar: 'سندات القبض', en: 'Payments', icon: 'accounting',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('method', 'طريقة الدفع', 'Method', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'تحويل بنكي', en: 'Bank transfer' }],
        }),
        F('amount', 'المبلغ', 'Amount', 'money'),
      ],
      seed: [
        { partner_id: '@0', date: '2026-11-13', method: 'bank', amount: 2980 },
        { partner_id: '@1', date: '2026-11-25', method: 'cash', amount: 1500 },
      ],
    },
  },
}
