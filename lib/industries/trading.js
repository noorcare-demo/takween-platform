'use strict'
const { F, baseAccounts, DOC_STATUS } = require('./_shared')
const AU = require('../automation')

const DELIVERY = [
  { v: 'preparing', ar: 'قيد التجهيز', en: 'Preparing' },
  { v: 'partial', ar: 'تسليم جزئي', en: 'Partially delivered' },
  { v: 'delivered', ar: 'تم التسليم', en: 'Delivered' },
]

const CURRENCY_OPTIONS = ['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD', 'EUR', 'GBP'].map((c) => ({ v: c, ar: c, en: c }))

// ── Activity: Trading & distribution ─────────────────────────────────────────
// Demo data for the manager layer: documents that need the manager's decision.
function seedExtra(tenant) {
  try {
    const AC = require('../accounting')
    const MG = require('../manager')
    const ind = tenant.industryRef
    tenant.counters = tenant.counters || {}
    const today = new Date().toISOString().slice(0, 10)
    const cust = tenant.collections.customers || []
    const sup = tenant.collections.suppliers || []
    const prods = tenant.collections.products || []
    // Units of measure: link every product to the UoM master by its legacy code,
    // the way Odoo keeps one UoM record per unit and products point at it.
    try {
      const uoms = tenant.collections.uoms || []
      for (const p of prods) {
        if (!p.uom_id && p.uom) {
          const u = uoms.find((x) => x.code === p.uom)
          if (u) p.uom_id = u.id
        }
        if (!p.uom_purchase_id && p.uom_id) p.uom_purchase_id = p.uom_id
      }
      // Buy by the carton, sell by the bottle: the way a distributor actually
      // buys these lines, and the reason the purchase order carries its own unit.
      const carton = uoms.find((x) => x.code === 'carton')
      if (carton) {
        for (const p of prods) {
          if (p.sell_by_carton === 'yes' && Number(p.carton_qty || 0) > 1 && p.uom_id && p.uom_id !== carton.id) p.uom_purchase_id = carton.id
        }
      }
    } catch (e) {
      console.error('[uom link]', e && e.message)
    }
    // Chatter history on the demo documents, so the document log opens with
    // the same running story Odoo keeps (created → sent → confirmed).
    try {
      const CHT = require('../chatter')
      for (const q of tenant.collections.quotations || []) {
        const st = q.state || 'draft'
        const who = q.salesperson || 'سامي العتيبي'
        CHT.log(tenant, 'quotations', q.id, st === 'sent' ? 'تم إرسال العرض للعميل' : st === 'sale' ? 'تم تأكيد العرض كأمر بيع' : st === 'cancel' ? 'تم إلغاء العرض' : 'أُنشئ العرض كمسودة', who)
        if (st !== 'draft') CHT.log(tenant, 'quotations', q.id, 'الإجمالي بعد الخصم والضريبة: ' + Number(q.total || 0).toFixed(2) + ' ' + (tenant.currency || 'SAR'), 'النظام')
      }
      for (const po of tenant.collections.purchase_orders || []) {
        CHT.log(tenant, 'purchase_orders', po.id, 'أُنشئ أمر الشراء ' + (po.number || '') + ' من المورد', 'أمين المستودع')
      }
    } catch (e) {
      console.error('[chatter seed]', e && e.message)
    }
    if (cust[0] && !cust[0].credit_limit) cust[0].credit_limit = 6000
    const mk = (key, rec) => {
      const ent = ind.entities[key]
      tenant.counters[key] = (tenant.counters[key] || 1000) + 1
      rec.id = 'rec-' + Math.random().toString(16).slice(2, 14)
      rec.number = (ent.numberPrefix || 'DOC') + '-' + tenant.counters[key]
      rec.createdAt = new Date().toISOString()
      if (!rec.status) rec.status = 'draft'
      AC.computeDoc(tenant, ent, rec)
      tenant.collections[key].unshift(rec)
      const chk = MG.checkDoc(tenant, key, rec)
      rec.approval_state = 'pending'
      rec.approval_reasons = chk.reasons
      rec.requested_by = rec.requested_by || 'سامي العتيبي'
      return rec
    }
    if (cust[0] && prods[0]) {
      mk('sales_invoices', {
        partner_id: cust[0].id,
        date: today,
        currency: tenant.currency,
        price_type: 'wholesale',
        status: 'pending',
        payment_terms: 'net30',
        requested_by: 'سامي العتيبي',
        lines: [{ product_id: prods[0].id, desc: prods[0].name, qty: 200, price: 52, discount_pct: 18 }],
      })
    }
    // a small-credit customer whose order breaks the credit cap
    if (cust[3] && prods[1]) {
      cust[3].credit_limit = 3000
      mk('sales_invoices', {
        partner_id: cust[3].id,
        date: today,
        currency: tenant.currency,
        price_type: 'retail',
        status: 'pending',
        payment_terms: 'net15',
        requested_by: 'هدى الشمري',
        lines: [{ product_id: prods[1].id, desc: prods[1].name, qty: 50, price: 85, discount_pct: 0 }],
      })
    }
    if (sup[0] && prods[1]) {
      mk('purchase_bills', {
        partner_id: sup[0].id,
        date: today,
        currency: tenant.currency,
        status: 'pending',
        requested_by: 'هدى الشمري',
        lines: [{ product_id: prods[1].id, desc: prods[1].name, qty: 300, price: 62, discount_pct: 0 }],
      })
    }
  } catch (e) {
    console.error('[trading seedExtra]', e && e.message)
  }
}

module.exports = {
  seedExtra,
  key: 'trading',
  ar: 'تجارة وتوزيع',
  en: 'Trading & distribution',
  icon: 'sales',
  color: '#0e7490',
  descAr: 'بيع وشراء البضائع، أرصدة العملاء والموردين، ومخزون متعدد المستودعات.',
  descEn: 'Buy and sell goods with customers, suppliers and multi-warehouse stock.',
  currency: 'SAR',
  modules: [
    { key: 'sales', ar: 'المبيعات', en: 'Sales', icon: 'sales', entities: ['customers', 'sales_invoices', 'receipt_vouchers', 'wallet_txns'] },
    { key: 'automation', ar: 'الأتمتة', en: 'Automation', icon: 'automation', special: 'automation' },
    { key: 'purchase', ar: 'المشتريات', en: 'Purchases', icon: 'purchase', entities: ['suppliers', 'purchase_bills', 'payment_vouchers'] },
    { key: 'inventory', ar: 'المخزون', en: 'Inventory', icon: 'inventory', entities: ['products', 'product_sizes', 'product_attributes', 'uoms', 'uom_categories', 'item_groups', 'warehouses', 'storekeepers', 'transfers', 'stock_moves'] },
    { key: 'returns', ar: 'المرتجعات', en: 'Returns', icon: 'sales', entities: ['sales_returns', 'purchase_returns'] },
    { key: 'expenses', ar: 'المصروفات والإيرادات', en: 'Expenses & revenues', icon: 'accounting', entities: ['expense_categories', 'entries'] },
    { key: 'accounting', ar: 'المحاسبة', en: 'Accounting', icon: 'accounting', special: 'accounting' },
    { key: 'reports', ar: 'التقارير', en: 'Reports', icon: 'reports', special: 'reports' },
  ],
  accounts: baseAccounts().concat([
    { code: '1310', ar: 'بضاعة في الطريق', en: 'Goods in transit', type: 'asset' },
    { code: '2310', ar: 'دفعات مقدمة من العملاء', en: 'Customer advances', type: 'liability' },
    { code: '2315', ar: 'استلام بضاعة غير مفوترة', en: 'Goods received not invoiced', type: 'liability' },
    { code: '5600', ar: 'مصروفات نقل وشحن', en: 'Freight and shipping', type: 'expense' },
    { code: '5610', ar: 'مصروفات عمالة وتحميل', en: 'Labour and handling', type: 'expense' },
    { code: '5700', ar: 'صيانة وإصلاح', en: 'Maintenance and repairs', type: 'expense' },
    { code: '5800', ar: 'تسويق وإعلانات', en: 'Marketing', type: 'expense' },
    { code: '5650', ar: 'خصم مسموح به', en: 'Discounts allowed', type: 'expense' },
    { code: '5350', ar: 'تسويات محافظ العملاء', en: 'Customer wallet adjustments', type: 'expense' },
  ]),
  entities: {
    customers: {
      ar: 'العملاء', en: 'Customers', icon: 'crm', special: 'customers',
      fields: [
        F('name', 'اسم العميل', 'Customer', 'text', { required: true }),
        F('phone', 'الجوال', 'Mobile'),
        F('city', 'المدينة', 'City'),
        F('stage', 'مرحلة العميل', 'Lifecycle stage', 'select', { options: AU.STAGES }),
        F('owner', 'المسؤول', 'Salesperson', 'text', { list: false }),
        F('team', 'الفريق', 'Team', 'text', { list: false }),
        F('currency', 'عملة التعامل', 'Currency', 'select', { options: CURRENCY_OPTIONS }),
        F('tax_no', 'الرقم الضريبي', 'Tax number', 'text', { list: false }),
        F('credit_limit', 'حد الائتمان', 'Credit limit', 'money', { list: false }),
        F('opening_balance', 'رصيد افتتاحي', 'Opening balance', 'money', { list: false }),
        F('address', 'العنوان', 'Address', 'text', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      seed: [
        { name: 'مؤسسة النخبة للتجارة', phone: '0551234567', city: 'الرياض', currency: 'SAR', tax_no: '3101223344', credit_limit: 80000, opening_balance: 0, stage: 'won', owner: 'سامي العتيبي', team: 'فريق الرياض' },
        { name: 'شركة درة الخليج', phone: '0509876543', city: 'جدة', currency: 'SAR', tax_no: '3101998877', credit_limit: 120000, opening_balance: 4500, stage: 'proposal', owner: 'هدى الشمري', team: 'فريق جدة' },
        { name: 'أسواق المدينة', phone: '0533456789', city: 'المدينة', currency: 'SAR', tax_no: '3101776655', credit_limit: 50000, opening_balance: 0, stage: 'contacted', owner: 'سامي العتيبي', team: 'فريق الرياض' },
        { name: 'مخازن الشرق', phone: '0567788990', city: 'الدمام', currency: 'SAR', tax_no: '3101554433', credit_limit: 65000, opening_balance: 0, stage: 'new', team: 'فريق المنطقة الشرقية' },
        { name: 'متاجر الواحة', phone: '0545566778', city: 'الخبر', currency: 'SAR', tax_no: '3101332211', credit_limit: 40000, opening_balance: 0, stage: 'qualified', owner: 'هدى الشمري', team: 'فريق المنطقة الشرقية' },
        { name: 'شركة رواد التوزيع', phone: '0571122334', city: 'الرياض', currency: 'SAR', tax_no: '3101112233', credit_limit: 95000, opening_balance: 0, stage: 'new', owner: 'سامي العتيبي', team: 'فريق الرياض' },
      ],
    },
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
        { name: 'مصنع الرياض للبلاستيك', phone: '0114455667', city: 'الرياض', currency: 'SAR', payment_terms: '30' },
        { name: 'شركة الإمداد العالمية', phone: '0126677889', city: 'جدة', currency: 'SAR', payment_terms: '60' },
        { name: 'مستودع الفيصل', phone: '0138899001', city: 'الدمام', currency: 'SAR', payment_terms: 'cash' },
        { name: 'مجموعة الأمانة', phone: '0112233445', city: 'الرياض', currency: 'SAR', payment_terms: '30' },
      ],
    },
    item_groups: {
      ar: 'مجموعات الأصناف', en: 'Item groups', icon: 'inventory',
      fields: [
        F('name', 'المجموعة', 'Group', 'text', { required: true }),
        F('note', 'ملاحظة', 'Note', 'text'),
        F('created_by', 'أضافها', 'Added by', 'text'),
      ],
      seed: [
        { name: 'مواد غذائية', note: 'أصناف استهلاكية', created_by: 'أمين المستودع' },
        { name: 'منزلية', note: '', created_by: 'أمين المستودع' },
        { name: 'تغليف', note: 'كراتين وأكياس', created_by: 'أمين المستودع' },
      ],
    },
    product_attributes: {
      ar: 'خصائص المتغيرات', en: 'Variant attributes', icon: 'inventory',
      fields: [
        F('name', 'الخاصية', 'Attribute', 'text', { required: true }),
        F('values', 'القيم (مفصولة بفاصلة)', 'Values (comma separated)', 'text', { list: false }),
      ],
      seed: [
        { name: 'المقاس', values: 'S,M,L,XL' },
        { name: 'اللون', values: 'أبيض,أسود,أزرق' },
        { name: 'العبوة', values: 'قطعة,دستة,كرتون' },
      ],
    },
    uom_categories: {
      ar: 'فئات وحدات القياس', en: 'UoM categories', icon: 'inventory',
      fields: [F('name', 'الفئة', 'Category', 'text', { required: true }), F('note', 'ملاحظة', 'Note', 'text', { list: false })],
      seed: [
        { name: 'وحدة', note: 'القطع والعبوات والدستات والكراتين' },
        { name: 'وزن', note: 'كجم وجرام وطن' },
        { name: 'حجم', note: 'لتر ومليلتر' },
        { name: 'طول', note: 'متر وسنتيمتر' },
      ],
    },
    uoms: {
      ar: 'وحدات القياس', en: 'Units of measure', icon: 'inventory',
      fields: [
        F('name', 'الوحدة', 'Unit', 'text', { required: true }),
        F('code', 'الرمز', 'Code', 'text'),
        F('category_id', 'الفئة', 'Category', 'ref', { ref: 'uom_categories', required: true }),
        F('ratio', 'المعامل', 'Factor', 'number'),
        F('rounding', 'دقة التقريب', 'Rounding', 'number', { list: false }),
        F('is_reference', 'الوحدة المرجعية', 'Reference unit', 'select', {
          options: [{ v: 'no', ar: 'لا', en: 'No' }, { v: 'yes', ar: 'نعم', en: 'Yes' }],
        }),
      ],
      seed: [
        { name: 'قطعة', code: 'piece', category_id: '@0', ratio: 1, rounding: 0.01, is_reference: 'yes' },
        { name: 'دستة', code: 'dozen', category_id: '@0', ratio: 12, rounding: 0.01 },
        { name: 'كرتون', code: 'carton', category_id: '@0', ratio: 24, rounding: 0.01 },
        { name: 'عبوة', code: 'pack', category_id: '@0', ratio: 1, rounding: 0.01 },
        { name: 'زجاجة', code: 'bottle', category_id: '@0', ratio: 1, rounding: 0.01 },
        { name: 'شيكارة', code: 'sack', category_id: '@0', ratio: 1, rounding: 0.01 },
        { name: 'كجم', code: 'kg', category_id: '@1', ratio: 1, rounding: 0.001, is_reference: 'yes' },
        { name: 'جرام', code: 'g', category_id: '@1', ratio: 0.001, rounding: 0.001 },
        { name: 'طن', code: 'ton', category_id: '@1', ratio: 1000, rounding: 0.001 },
        { name: 'لتر', code: 'liter', category_id: '@2', ratio: 1, rounding: 0.001, is_reference: 'yes' },
        { name: 'متر', code: 'meter', category_id: '@3', ratio: 1, rounding: 0.01, is_reference: 'yes' },
      ],
    },
    products: {
      ar: 'الأصناف', en: 'Products', icon: 'inventory', special: 'products',
      fields: [
        F('name', 'اسم الصنف', 'Product', 'text', { required: true }),
        F('sku', 'الرمز', 'SKU'),
        F('uom', 'وحدة القياس', 'Unit of measure', 'select', { list: false,
          options: [
            { v: 'piece', ar: 'قطعة', en: 'Piece' },
            { v: 'pack', ar: 'عبوة', en: 'Pack' },
            { v: 'bottle', ar: 'زجاجة', en: 'Bottle' },
            { v: 'carton', ar: 'كرتون', en: 'Carton' },
            { v: 'sack', ar: 'شيكارة', en: 'Sack' },
            { v: 'kg', ar: 'كجم', en: 'Kg' },
            { v: 'liter', ar: 'لتر', en: 'Liter' },
            { v: 'meter', ar: 'متر', en: 'Meter' },
          ],
        }),
        F('uom_id', 'وحدة القياس الأساسية', 'Base unit', 'ref', { ref: 'uoms' }),
        F('uom_purchase_id', 'وحدة الشراء', 'Purchase unit', 'ref', { ref: 'uoms', list: false }),
        F('attribute', 'خاصية المتغير', 'Variant attribute', 'text', { list: false }),
        F('item_type', 'نوع الصنف', 'Item type', 'select', {
          options: [{ v: 'stock', ar: 'صنف مخزني', en: 'Stock item' }, { v: 'service', ar: 'منتج خدمي', en: 'Service' }],
        }),
        F('group_id', 'المجموعة', 'Group', 'ref', { ref: 'item_groups' }),
        F('cost', 'التكلفة', 'Cost', 'money'),
        F('price', 'سعر البيع قطاعي', 'Retail price', 'money'),
        F('price_wholesale', 'سعر البيع جملة', 'Wholesale price', 'money'),
        F('reorder_level', 'حد إعادة الطلب', 'Reorder level', 'number', { list: false }),
        F('sell_by_carton', 'بيع بالكرتون', 'Sell by carton', 'select', {
          options: [{ v: 'no', ar: 'لا', en: 'No' }, { v: 'yes', ar: 'نعم', en: 'Yes' }],
        }),
        F('carton_qty', 'عدد الوحدات بالكرتون', 'Units per carton', 'number', { list: false }),
        F('carton_price', 'سعر الكرتون', 'Carton price', 'money', { list: false }),
        F('stock', 'رصيد افتتاحي', 'Opening stock', 'number', { list: false }),
      ],
      seed: [
        { name: 'زيت طبخ ٥ لتر', sku: 'OIL-5L', uom: 'bottle', item_type: 'stock', group_id: '@0', cost: 38, price: 52, price_wholesale: 46, reorder_level: 350, sell_by_carton: 'yes', carton_qty: 6, carton_price: 296, stock: 240 },
        { name: 'أرز بسمتي ١٠ كجم', sku: 'RICE-10', uom: 'sack', item_type: 'stock', group_id: '@0', cost: 62, price: 85, price_wholesale: 76, reorder_level: 250, sell_by_carton: 'yes', carton_qty: 4, carton_price: 328, stock: 130 },
        { name: 'سكر أبيض ٥ كجم', sku: 'SUG-5', uom: 'sack', item_type: 'stock', group_id: '@0', cost: 24, price: 34, price_wholesale: 29, reorder_level: 200, sell_by_carton: 'yes', carton_qty: 10, carton_price: 320, stock: 310 },
        { name: 'كرتون تغليف وسط', sku: 'BOX-M', uom: 'piece', item_type: 'stock', group_id: '@2', cost: 3.5, price: 6, price_wholesale: 5, reorder_level: 400, sell_by_carton: 'no', carton_qty: 1, carton_price: 0, stock: 900 },
        { name: 'منظف أرضيات ٤ لتر', sku: 'CLN-4', uom: 'bottle', item_type: 'stock', group_id: '@1', cost: 12, price: 21, price_wholesale: 18, reorder_level: 200, sell_by_carton: 'yes', carton_qty: 4, carton_price: 78, stock: 175 },
        { name: 'أكياس ورقية ١٠٠', sku: 'BAG-100', uom: 'pack', item_type: 'stock', group_id: '@2', cost: 8, price: 14, price_wholesale: 11, reorder_level: 300, sell_by_carton: 'no', carton_qty: 1, carton_price: 0, stock: 420 },
        { name: 'تيشيرت قطن', sku: 'TSH-COT', uom: 'piece', item_type: 'stock', group_id: '@1', cost: 60, price: 150, price_wholesale: 110, reorder_level: 120, sell_by_carton: 'no', carton_qty: 1, carton_price: 0, stock: 96 },
        { name: 'عبوات زجاج ١ لتر', sku: 'JAR-1L', uom: 'piece', item_type: 'stock', group_id: '@2', cost: 5, price: 9, price_wholesale: 7, reorder_level: 50, sell_by_carton: 'no', carton_qty: 1, carton_price: 0, stock: 0 },
        { name: 'خدمة تركيب وصيانة', sku: 'SRV-INS', uom: 'piece', item_type: 'service', group_id: '@1', cost: 0, price: 250, price_wholesale: 200, reorder_level: 0, sell_by_carton: 'no', carton_qty: 1, carton_price: 0, stock: 0 },
      ],
    },
    product_sizes: {
      ar: 'المتغيرات والأسعار', en: 'Variants & prices', icon: 'inventory',
      fields: [
        F('name', 'الاسم', 'Name', 'text', { required: true }),
        F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products', required: true }),
        F('attribute_id', 'الخاصية', 'Attribute', 'ref', { ref: 'product_attributes' }),
        F('size', 'قيمة المتغير', 'Variant value', 'text'),
        F('uom', 'وحدة القياس', 'Unit of measure', 'select', { list: false,
          options: [
            { v: 'piece', ar: 'قطعة', en: 'Piece' },
            { v: 'pack', ar: 'عبوة', en: 'Pack' },
            { v: 'bottle', ar: 'زجاجة', en: 'Bottle' },
            { v: 'carton', ar: 'كرتون', en: 'Carton' },
            { v: 'sack', ar: 'شيكارة', en: 'Sack' },
            { v: 'kg', ar: 'كجم', en: 'Kg' },
            { v: 'liter', ar: 'لتر', en: 'Liter' },
            { v: 'meter', ar: 'متر', en: 'Meter' },
          ],
        }),
        F('price_retail', 'سعر قطاعي', 'Retail price', 'money'),
        F('price_wholesale', 'سعر جملة', 'Wholesale price', 'money'),
        F('barcode', 'الباركود', 'Barcode', 'text', { list: false }),
      ],
      seed: [
        { name: 'تيشيرت قطن · S', product_id: '@6', size: 'S', uom: 'piece', price_retail: 150, price_wholesale: 110, barcode: 'TSH-S' },
        { name: 'تيشيرت قطن · M', product_id: '@6', size: 'M', uom: 'piece', price_retail: 150, price_wholesale: 110, barcode: 'TSH-M' },
        { name: 'تيشيرت قطن · L', product_id: '@6', size: 'L', uom: 'piece', price_retail: 160, price_wholesale: 118, barcode: 'TSH-L' },
        { name: 'تيشيرت قطن · XL', product_id: '@6', size: 'XL', uom: 'piece', price_retail: 170, price_wholesale: 125, barcode: 'TSH-XL' },
        { name: 'زيت طبخ ٥ لتر · كرتون ٦', product_id: '@0', size: 'كرتون ٦', uom: 'carton', price_retail: 296, price_wholesale: 276, barcode: 'OIL-C6' },
        { name: 'زيت طبخ ٥ لتر · عبوة', product_id: '@0', size: 'عبوة', uom: 'bottle', price_retail: 52, price_wholesale: 46, barcode: 'OIL-P1' },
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
        { name: 'المستودع الرئيسي', city: 'الرياض', address: 'المنطقة الصناعية' },
        { name: 'مستودع جدة', city: 'جدة', address: 'طريق المدينة' },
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
        { from_warehouse: '@0', to_warehouse: '@1', date: '2026-11-25', status: 'posted', lines: [['@0', 40, 38], ['@2', 50, 24]] },
      ],
    },
    stock_moves: {
      ar: 'حركات المخزون', en: 'Stock moves', icon: 'inventory',
      fields: [
        F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products', required: true }),
        F('warehouse_id', 'المستودع', 'Warehouse', 'ref', { ref: 'warehouses', list: false }),
        F('date', 'التاريخ', 'Date', 'date'),
        F('type', 'النوع', 'Type', 'select', {
          options: [{ v: 'in', ar: 'إدخال', en: 'Receipt' }, { v: 'out', ar: 'إخراج', en: 'Delivery' }],
        }),
        F('qty', 'الكمية', 'Qty', 'number'),
        F('value', 'القيمة', 'Value', 'money', { list: false }),
        F('ref', 'المستند', 'Reference', 'text'),
      ],
      seed: [
        { product_id: '@0', warehouse_id: '@0', date: '2026-11-18', type: 'in', qty: 100, value: 3800, ref: 'BILL-1001' },
        { product_id: '@1', warehouse_id: '@0', date: '2026-11-19', type: 'in', qty: 60, value: 3720, ref: 'BILL-1002' },
        { product_id: '@0', warehouse_id: '@0', date: '2026-11-24', type: 'out', qty: 25, value: 950, ref: 'INV-1001' },
        { product_id: '@3', warehouse_id: '@1', date: '2026-11-26', type: 'in', qty: 400, value: 1400, ref: 'BILL-1003' },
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
        F('price_type', 'نوع البيع', 'Sale type', 'select', {
          options: [{ v: 'retail', ar: 'قطاعي', en: 'Retail' }, { v: 'wholesale', ar: 'جملة', en: 'Wholesale' }],
        }),
        F('delivery_status', 'حالة التسليم', 'Delivery', 'select', { options: DELIVERY }),
        F('delivered_qty', 'الكمية المسلّمة', 'Delivered qty', 'number', { list: false }),
        F('discount_type', 'خصم على الفاتورة', 'Invoice discount', 'select', {
          options: [{ v: 'none', ar: 'بدون', en: 'None' }, { v: 'percent', ar: 'نسبة %', en: 'Percent' }, { v: 'amount', ar: 'مبلغ', en: 'Amount' }],
          list: false,
        }),
        F('discount_value', 'قيمة الخصم', 'Discount value', 'number', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
        // ── Odoo invoice detail: right column ────────────────────────────────
        F('client_ref', 'رقم العميل المرجعي', 'Customer reference', 'text', { list: false, tab: 'other' }),
        F('sales_rep', 'مندوب المبيعات', 'Salesperson', 'text', { list: false, tab: 'other' }),
        F('governance', 'الحوكمة', 'Governance', 'select', {
          options: [{ v: 'none', ar: 'غير محددة', en: 'Not set' }, { v: 'compliant', ar: 'ممتثل', en: 'Compliant' }, { v: 'review', ar: 'قيد المراجعة', en: 'Under review' }],
          list: false, tab: 'other',
        }),
        F('showroom', 'المعرض', 'Showroom', 'text', { list: false, tab: 'other' }),
        F('sales_team', 'فريق المبيعات', 'Sales team', 'text', { list: false, tab: 'other' }),
        F('bank_receiving', 'البنك المستلم', 'Recipient bank', 'text', { list: false, tab: 'other' }),
        F('payment_method', 'طريقة الدفع', 'Payment method', 'select', {
          options: [
            { v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'تحويل بنكي', en: 'Bank transfer' },
            { v: 'cheque', ar: 'شيك', en: 'Cheque' }, { v: 'wallet', ar: 'محفظة', en: 'Wallet' },
            { v: 'credit', ar: 'آجل', en: 'On credit' },
          ],
          list: false, tab: 'other',
        }),
        F('incoterm', 'شروط التجارة', 'Incoterm', 'select', {
          options: [
            { v: 'EXW', ar: 'EXW - تسليم المصنع', en: 'EXW' }, { v: 'FCA', ar: 'FCA - ناقل حر', en: 'FCA' },
            { v: 'FOB', ar: 'FOB - ظهر السفينة', en: 'FOB' }, { v: 'CFR', ar: 'CFR - التكلفة والشحن', en: 'CFR' },
            { v: 'CIF', ar: 'CIF - التكلفة والتأمين والشحن', en: 'CIF' }, { v: 'DAP', ar: 'DAP - التسليم في المكان', en: 'DAP' },
            { v: 'DDP', ar: 'DDP - الرسوم مدفوعة', en: 'DDP' },
          ],
          list: false, tab: 'other',
        }),
        F('incoterm_place', 'موقع شروط التجارة الدولية', 'Incoterm place', 'text', { list: false, tab: 'other' }),
        F('due_date', 'تاريخ الاستحقاق', 'Due date', 'date', { list: false, tab: 'other' }),
        // ── Odoo invoice detail: left column ─────────────────────────────────
        F('payment_terms', 'شرط تجاري', 'Payment terms', 'select', {
          options: [
            { v: 'immediate', ar: 'فوري', en: 'Immediate' }, { v: 'net15', ar: 'صافي ١٥ يوم', en: 'Net 15' },
            { v: 'net30', ar: 'صافي ٣٠ يوم', en: 'Net 30' }, { v: 'net45', ar: 'صافي ٤٥ يوم', en: 'Net 45' },
            { v: 'net60', ar: 'صافي ٦٠ يوم', en: 'Net 60' },
          ],
          list: false, tab: 'other',
        }),
        F('external_ref', 'مرجع خارجي', 'External reference', 'text', { list: false, tab: 'other' }),
        F('locked', 'عدم قابلة للتعديل', 'Locked', 'select', {
          options: [{ v: 'no', ar: 'لا', en: 'No' }, { v: 'yes', ar: 'نعم', en: 'Yes' }], list: false, tab: 'other',
        }),
        F('posted_tech', 'الترحيل التقني', 'Technical posting', 'select', {
          options: [{ v: 'no', ar: 'لا', en: 'No' }, { v: 'yes', ar: 'نعم', en: 'Yes' }], list: false, tab: 'other',
        }),
        F('reviewed', 'تم مراجعته', 'Reviewed', 'select', {
          options: [{ v: 'no', ar: 'لم تُراجع', en: 'Not reviewed' }, { v: 'yes', ar: 'تمت المراجعة', en: 'Reviewed' }], list: false, tab: 'other',
        }),
        F('einvoice_sent', 'تم إرسال الفاتورة الإلكترونية', 'E-invoice sent', 'select', {
          options: [{ v: 'no', ar: 'لم تُرسل', en: 'Not sent' }, { v: 'yes', ar: 'تم الإرسال', en: 'Sent' }], list: false, tab: 'other',
        }),
        // ── issuing plates & brewing ─────────────────────────────────────────
        F('production_order', 'أمر الإنتاج', 'Production order', 'text', { list: false, tab: 'batch' }),
        F('batch_no', 'رقم الدفعة', 'Batch number', 'text', { list: false, tab: 'batch' }),
        F('production_date', 'تاريخ الإنتاج', 'Production date', 'date', { list: false, tab: 'batch' }),
        F('expiry_date', 'تاريخ الانتهاء', 'Expiry date', 'date', { list: false, tab: 'batch' }),
        F('quality_note', 'ملاحظة الجودة', 'Quality note', 'text', { list: false, tab: 'batch' }),
        // ── credit notes ─────────────────────────────────────────────────────
        F('is_credit_note', 'إشعار مدين', 'Credit note', 'select', {
          options: [{ v: 'no', ar: 'فاتورة', en: 'Invoice' }, { v: 'yes', ar: 'إشعار مدين', en: 'Credit note' }], list: false, tab: 'other',
        }),
        F('original_id', 'الفاتورة الأصلية', 'Original invoice', 'ref', { ref: 'sales_invoices', list: false, tab: 'other' }),
        F('credit_reason', 'سبب الإشعار', 'Credit reason', 'text', { list: false, tab: 'other' }),
      ],
      lines: {
        ar: 'البنود', en: 'Lines',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('size_id', 'المتغير', 'Variant', 'ref', { ref: 'product_sizes' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-12', status: 'paid', price_type: 'retail', delivery_status: 'delivered', delivered_qty: 60, lines: [['@0', '@5', 'زيت طبخ ٥ لتر عبوة', 40, 52, 0], ['@1', '', 'أرز بسمتي ١٠ كجم', 20, 85, 5]] },
        { partner_id: '@1', date: '2026-11-17', status: 'posted', price_type: 'retail', delivery_status: 'partial', delivered_qty: 50, lines: [['@2', '', 'سكر أبيض ٥ كجم', 60, 34, 0], ['@4', '', 'منظف أرضيات ٤ لتر', 25, 21, 10]] },
        { partner_id: '@2', date: '2026-11-21', status: 'pending', price_type: 'wholesale', delivery_status: 'delivered', delivered_qty: 200, lines: [['@3', '', 'كرتون تغليف وسط', 200, 6, 0]] },
        { partner_id: '@3', date: '2026-11-27', status: 'draft', price_type: 'retail', delivery_status: 'preparing', delivered_qty: 0, lines: [['@5', '', 'أكياس ورقية ١٠٠', 80, 14, 0], ['@3', '', 'كرتون تغليف وسط', 120, 6, 0]] },
        { partner_id: '@4', date: '2026-11-29', status: 'posted', price_type: 'wholesale', delivery_status: 'delivered', delivered_qty: 13, lines: [['@6', '@1', 'تيشيرت قطن مقاس M', 12, 110, 0], ['@8', '', 'خدمة تركيب وصيانة', 1, 200, 0]] },
      ],
    },
    purchase_bills: {
      ar: 'فواتير الشراء', en: 'Purchase bills', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'BILL',
      expenseAccount: '1300', direction: 'purchase',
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
      landedCosts: true,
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
        { partner_id: '@0', date: '2026-11-10', status: 'paid', delivery_status: 'delivered', services: [{ desc: 'تكلفة نقل', qty: 1, price: 250, tax_pct: 0, account: '5600' }, { desc: 'عمالة وتحميل', qty: 1, price: 150, tax_pct: 0, account: '5610' }], lines: [['@0', 'زيت طبخ ٥ لتر', 100, 38, 0]] },
        { partner_id: '@1', date: '2026-11-15', status: 'posted', delivery_status: 'delivered', lines: [['@1', 'أرز بسمتي ١٠ كجم', 60, 62, 0]] },
        { partner_id: '@2', date: '2026-11-22', status: 'posted', delivery_status: 'partial', services: [{ desc: 'تكلفة شحن', qty: 1, price: 300, tax_pct: 0, account: '5600' }], lines: [['@3', 'كرتون تغليف وسط', 500, 3.5, 2]] },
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
        { partner_id: '@0', date: '2026-11-13', status: 'posted', method: 'bank', lines: [['@0', 4249.25]] },
        { partner_id: '@1', date: '2026-11-25', status: 'posted', method: 'cash', lines: [['@1', 1500]] },
        { partner_id: '@2', date: '2026-11-14', status: 'draft', method: 'cash', lines: [['@2', 800]] },
        { partner_id: '@3', date: '2026-11-19', status: 'draft', method: 'bank' },
        { partner_id: '@4', date: '2026-11-27', status: 'draft', method: 'wallet' },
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
        { partner_id: '@0', date: '2026-11-11', status: 'posted', method: 'bank', lines: [['@0', 3800]] },
        { partner_id: '@1', date: '2026-11-18', status: 'draft', method: 'cash', lines: [['@1', 1200]] },
        { partner_id: '@2', date: '2026-11-20', status: 'draft', method: 'bank', lines: [['@2', 2400]] },
        { partner_id: '@3', date: '2026-11-28', status: 'draft', method: 'cash' },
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
        F('currency', 'العملة', 'Currency', 'select', {
          options: CURRENCY_OPTIONS,
          list: false,
        }),
        F('amount', 'المبلغ', 'Amount', 'money'),
        F('method', 'الخزينة', 'Cash box', 'select', {
          options: [
            { v: 'cash', ar: 'نقدي', en: 'Cash' },
            { v: 'bank', ar: 'بنك', en: 'Bank' },
          ],
          list: false,
        }),
        F('ref', 'المرجع', 'Reference', 'text'),
      ],
      seed: [
        { partner_id: '@1', date: '2026-11-18', type: 'in', amount: 2000, method: 'bank', ref: 'إيداع نقدي' },
        { partner_id: '@1', date: '2026-11-26', type: 'out', amount: 500, ref: 'سداد جزء من فاتورة' },
        { partner_id: '@0', date: '2026-11-28', type: 'refund', amount: 150, ref: 'استرداد رصيد غير مستخدم' },
        { partner_id: '@2', date: '2026-11-29', type: 'adjust_add', amount: 75, ref: 'تسوية جرد المحفظة' },
      ],
    },
    sales_returns: {
      ar: 'مرتجعات المبيعات', en: 'Sales returns', icon: 'sales', doc: true,
      partner: 'customers', partnerLabel: { ar: 'العميل', en: 'Customer' }, numberPrefix: 'SR',
      journalType: 'sales_return', revenueAccount: '4100',
      fields: [
        F('partner_id', 'العميل', 'Customer', 'ref', { ref: 'customers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('reason', 'سبب الإرجاع', 'Reason', 'text', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      lines: {
        ar: 'الأصناف المرتجعة', en: 'Returned items',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('size_id', 'المتغير', 'Variant', 'ref', { ref: 'product_sizes' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@0', date: '2026-11-19', status: 'posted', reason: 'تالف', lines: [['@0', '@5', 'مرتجع زيت طبخ ٥ لتر', 3, 52, 0]] },
      ],
    },
    purchase_returns: {
      ar: 'مرتجعات المشتريات', en: 'Purchase returns', icon: 'purchase', doc: true,
      partner: 'suppliers', partnerLabel: { ar: 'المورد', en: 'Supplier' }, numberPrefix: 'PR',
      journalType: 'purchase_return', direction: 'purchase',
      fields: [
        F('partner_id', 'المورد', 'Supplier', 'ref', { ref: 'suppliers', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('currency', 'العملة', 'Currency', 'select', { options: CURRENCY_OPTIONS, list: false }),
        F('status', 'الحالة', 'Status', 'select', { options: DOC_STATUS }),
        F('reason', 'سبب الإرجاع', 'Reason', 'text', { list: false }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      lines: {
        ar: 'الأصناف المرتجعة', en: 'Returned items',
        fields: [
          F('product_id', 'الصنف', 'Product', 'ref', { ref: 'products' }),
          F('desc', 'البيان', 'Description', 'text'),
          F('qty', 'الكمية', 'Qty', 'number'),
          F('price', 'سعر الوحدة', 'Unit price', 'money'),
          F('discount_pct', 'خصم %', 'Disc %', 'number'),
        ],
      },
      seed: [
        { partner_id: '@2', date: '2026-11-23', status: 'posted', reason: 'كراتين تالفة', lines: [['@3', 'مرتجع كراتين تغليف', 40, 3.5, 0]] },
      ],
    },
    expense_categories: {
      ar: 'بنود المصروفات والإيرادات', en: 'Expense & revenue accounts', icon: 'accounting',
      fields: [
        F('name', 'اسم الحساب / الفئة', 'Account / category', 'text', { required: true }),
        F('kind', 'النوع', 'Type', 'select', {
          options: [{ v: 'expense', ar: 'مصروف', en: 'Expense' }, { v: 'revenue', ar: 'إيراد', en: 'Revenue' }],
        }),
        F('code', 'كود الحساب', 'Account code', 'text', { list: false, hint: 'اتركه فارغاً ليُولّد تلقائياً' }),
        F('notes', 'ملاحظات', 'Notes', 'text', { list: false }),
      ],
      seed: [
        { name: 'رواتب الموظفين', kind: 'expense', code: '5200' },
        { name: 'الكهرباء والمياه', kind: 'expense', code: '5400' },
        { name: 'الإيجار', kind: 'expense', code: '5300' },
        { name: 'الصيانة والإصلاحات', kind: 'expense', code: '5700' },
        { name: 'تسويق وإعلانات', kind: 'expense', code: '5800' },
        { name: 'إيرادات أخرى', kind: 'revenue', code: '4900' },
        { name: 'إيرادات خدمات', kind: 'revenue', code: '4200' },
      ],
    },
    entries: {
      ar: 'قيود المصروفات والإيرادات', en: 'Expense & revenue entries', icon: 'accounting',
      fields: [
        F('category_id', 'الحساب / الفئة', 'Account / category', 'ref', { ref: 'expense_categories', required: true }),
        F('date', 'التاريخ', 'Date', 'date', { required: true }),
        F('amount', 'المبلغ', 'Amount', 'money'),
        F('method', 'الخزينة', 'Cash box', 'select', {
          options: [{ v: 'cash', ar: 'نقدي', en: 'Cash' }, { v: 'bank', ar: 'بنك', en: 'Bank' }],
        }),
        F('notes', 'البيان', 'Description', 'text'),
        F('ref', 'المرجع', 'Reference', 'text', { list: false }),
      ],
      seed: [
        { category_id: '@0', date: '2026-11-30', amount: 18000, method: 'cash', notes: 'رواتب شهر نوفمبر' },
        { category_id: '@1', date: '2026-11-20', amount: 1450, method: 'bank', notes: 'فاتورة كهرباء' },
        { category_id: '@2', date: '2026-11-01', amount: 6000, method: 'bank', notes: 'إيجار المستودع' },
        { category_id: '@3', date: '2026-11-24', amount: 700, method: 'cash', notes: 'صيانة مكيفات' },
        { category_id: '@5', date: '2026-11-27', amount: 2500, method: 'cash', notes: 'بيع مخلفات' },
      ],
    },
  },
}
