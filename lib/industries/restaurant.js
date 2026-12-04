'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')

// ── Activity: Restaurant ─────────────────────────────────────────────────────
module.exports = {
  key: 'restaurant',
  ar: 'مطعم',
  en: 'Restaurant',
  icon: 'pos',
  color: '#be123c',
  descAr: 'قائمة الطعام، الطاولات، الطلبات، ومخزون المكونات مع تكلفة الأصناف.',
  descEn: 'Menu, tables, orders and ingredient stock with item costing.',
  currency: 'SAR',
  modules: [
    { key: 'pos', ar: 'المبيعات', en: 'Sales', icon: 'pos', entities: ['menu_items', 'tables', 'orders'] },
    { key: 'inventory', ar: 'المخزون', en: 'Inventory', icon: 'inventory', entities: ['ingredients', 'suppliers'] },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['purchase_bills'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
  ],
  accounts: baseAccounts().concat([
    { code: '4170', ar: 'إيرادات المطعم', en: 'Restaurant revenue', type: 'revenue' },
    { code: '5700', ar: 'تكلفة الأغذية', en: 'Food cost', type: 'expense' },
    { code: '5710', ar: 'تكلفة المشروبات', en: 'Beverage cost', type: 'expense' },
    { code: '5720', ar: 'هدر وتالف', en: 'Waste', type: 'expense' },
  ]),
  entities: {
    menu_items: {
      ar: 'قائمة الطعام', en: 'Menu items', icon: 'pos',
      fields: [
        F('name', 'الصنف', 'Item', 'text', { required: true }),
        F('category', 'التصنيف', 'Category', 'select', {
          options: [{ v: 'main', ar: 'أطباق رئيسية', en: 'Main' }, { v: 'starter', ar: 'مقبلات', en: 'Starter' }, { v: 'drink', ar: 'مشروبات', en: 'Drinks' }, { v: 'dessert', ar: 'حلويات', en: 'Dessert' }],
        }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('price', 'السعر', 'Price', 'money'),
        F('available', 'متاح', 'Available', 'select', { options: [{ v: 'yes', ar: 'نعم', en: 'Yes' }, { v: 'no', ar: 'لا', en: 'No' }] }),
      ],
      seed: [
        { name: 'كبسة دجاج', category: 'main', cost: 14, price: 45, available: 'yes' },
        { name: 'مندي لحم', category: 'main', cost: 26, price: 68, available: 'yes' },
        { name: 'حمص بالطحينة', category: 'starter', cost: 4, price: 16, available: 'yes' },
        { name: 'سلطة فتوش', category: 'starter', cost: 6, price: 19, available: 'yes' },
        { name: 'عصير ليمون بالنعناع', category: 'drink', cost: 3, price: 14, available: 'yes' },
        { name: 'كنافة بالقشطة', category: 'dessert', cost: 8, price: 24, available: 'no' },
      ],
    },
    tables: {
      ar: 'الطاولات', en: 'Tables', icon: 'pos',
      fields: [
        F('name', 'الطاولة', 'Table', 'text', { required: true }),
        F('seats', 'عدد الكراسي', 'Seats', 'number'),
        F('area', 'المنطقة', 'Area', 'select', {
          options: [{ v: 'in', ar: 'داخلي', en: 'Indoor' }, { v: 'out', ar: 'خارجي', en: 'Outdoor' }, { v: 'fam', ar: 'عائلات', en: 'Family' }],
        }),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'free', ar: 'متاحة', en: 'Free' }, { v: 'busy', ar: 'مشغولة', en: 'Occupied' }],
        }),
      ],
      seed: [
        { name: 'طاولة ١', seats: 4, area: 'in', status: 'busy' },
        { name: 'طاولة ٢', seats: 4, area: 'in', status: 'free' },
        { name: 'طاولة ٥', seats: 2, area: 'out', status: 'busy' },
        { name: 'طاولة ٨', seats: 6, area: 'fam', status: 'free' },
        { name: 'طاولة ٩', seats: 6, area: 'fam', status: 'free' },
      ],
    },
    orders: {
      ar: 'الطلبات', en: 'Orders', icon: 'pos', doc: true,
      partner: 'tables', partnerLabel: { ar: 'الطاولة', en: 'Table' }, numberPrefix: 'ORD',
      revenueAccount: '4170', noTax: true,
      fields: [
        F('partner_id', 'الطاولة', 'Table', 'ref', { ref: 'tables', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('status', 'الحالة', 'Status', 'select', {
          options: [{ v: 'draft', ar: 'مفتوح', en: 'Open' }, { v: 'posted', ar: 'مغلق', en: 'Closed' }, { v: 'paid', ar: 'مدفوع', en: 'Paid' }],
        }),
        F('channel', 'القناة', 'Channel', 'select', {
          options: [{ v: 'dine', ar: 'داخل المطعم', en: 'Dine-in' }, { v: 'take', ar: 'سفري', en: 'Takeaway' }, { v: 'app', ar: 'تطبيق', en: 'App' }],
          list: false,
        }),
      ],
      lines: {
        ar: 'الأصناف', en: 'Items',
        fields: [F('desc', 'الصنف', 'Item', 'text'), F('qty', 'العدد', 'Qty', 'number'), F('price', 'السعر', 'Price', 'money')],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-29', status: 'paid', channel: 'dine', lines: [['كبسة دجاج', 2, 45], ['عصير ليمون بالنعناع', 2, 14]] },
        { partner_id: '@2', date: '2026-11-29', status: 'posted', channel: 'dine', lines: [['مندي لحم', 1, 68], ['حمص بالطحينة', 1, 16]] },
        { partner_id: '@3', date: '2026-11-30', status: 'draft', channel: 'take', lines: [['كبسة دجاج', 3, 45]] },
        { partner_id: '@1', date: '2026-11-30', status: 'paid', channel: 'dine', lines: [['مندي لحم', 1, 68], ['سلطة فتوش', 1, 19], ['عصير ليمون بالنعناع', 1, 14]] },
        { partner_id: '@3', date: '2026-11-30', status: 'paid', channel: 'dine', lines: [['كبسة دجاج', 3, 45], ['حمص بالطحينة', 2, 16]] },
        { partner_id: '@4', date: '2026-11-29', status: 'paid', channel: 'dine', lines: [['كبسة دجاج', 2, 45], ['مندي لحم', 1, 68]] },
        { partner_id: '@1', date: '2026-11-29', status: 'paid', channel: 'app', lines: [['مندي لحم', 2, 68], ['كنافة بالقشطة', 2, 24]] },
        { partner_id: '@0', date: '2026-11-28', status: 'paid', channel: 'dine', lines: [['كبسة دجاج', 4, 45], ['سلطة فتوش', 2, 19], ['عصير ليمون بالنعناع', 4, 14]] },
        { partner_id: '@2', date: '2026-11-28', status: 'paid', channel: 'take', lines: [['كبسة دجاج', 5, 45]] },
      ],
    },
    ingredients: {
      ar: 'المكونات', en: 'Ingredients', icon: 'inventory',
      fields: [
        F('name', 'المكوّن', 'Ingredient', 'text', { required: true }),
        F('unit', 'الوحدة', 'Unit', 'select', { options: [{ v: 'kg', ar: 'كجم', en: 'Kg' }, { v: 'l', ar: 'لتر', en: 'Litre' }, { v: 'pcs', ar: 'قطعة', en: 'Piece' }] }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('stock', 'الرصيد', 'On hand', 'number'),
      ],
      seed: [
        { name: 'أرز بسمتي', unit: 'kg', cost: 7.5, stock: 180 },
        { name: 'دجاج طازج', unit: 'kg', cost: 16, stock: 65 },
        { name: 'لحم غنم', unit: 'kg', cost: 48, stock: 34 },
        { name: 'زيت نباتي', unit: 'l', cost: 9, stock: 48 },
        { name: 'ليمون طازج', unit: 'kg', cost: 6, stock: 22 },
      ],
    },
    suppliers: {
      ar: 'الموردون', en: 'Suppliers', icon: 'purchase',
      fields: [
        F('name', 'المورد', 'Supplier', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('category', 'التصنيف', 'Category'),
      ],
      seed: [
        { name: 'شركة الأغذية الطازجة', phone: '0551119988', category: 'لحوم ودواجن' },
        { name: 'مؤسسة الحبوب والمواد الغذائية', phone: '0509998877', category: 'أرز ومواد جافة' },
        { name: 'مزارع الخضار الحديثة', phone: '0532221144', category: 'خضار وفواكه' },
      ],
    },
    purchase_bills: {
      ar: 'فواتير المشتريات', en: 'Purchase bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '5700', direction: 'purchase',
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
        { partner_id: '@0', date: '2026-11-20', status: 'paid', lines: [['دجاج طازج', 60, 16]] },
      ],
    },
  },
}
