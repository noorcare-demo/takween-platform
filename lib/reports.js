'use strict'
// Detailed reports for the trading activity. Every report is a table of rows plus
// totals, so one renderer serves the screen, the Excel export and the PDF view.
const { r2, balances, profitLoss } = require('./accounting')
const { ledger, stockOf, stockAlerts, baseCurrency } = require('./trading')

const TYPES = [
  { key: 'sales_detail', ar: 'تفصيل المبيعات', en: 'Sales detail' },
  { key: 'sales_by_customer', ar: 'المبيعات حسب العميل', en: 'Sales by customer' },
  { key: 'sales_by_product', ar: 'المبيعات حسب الصنف', en: 'Sales by product' },
  { key: 'purchases_detail', ar: 'تفصيل المشتريات', en: 'Purchases detail' },
  { key: 'purchases_by_supplier', ar: 'المشتريات حسب المورد', en: 'Purchases by supplier' },
  { key: 'returns', ar: 'المرتجعات', en: 'Returns' },
  { key: 'inventory_stock', ar: 'جرد المخزون', en: 'Stock valuation' },
  { key: 'stock_moves', ar: 'حركات المخزون', en: 'Stock movements' },
  { key: 'low_stock', ar: 'الأصناف المنخفضة والنافذة', en: 'Low & out of stock' },
  { key: 'partner_balances', ar: 'أرصدة العملاء والموردين', en: 'Partner balances' },
  { key: 'tax', ar: 'تقرير الضريبة', en: 'Tax report' },
  { key: 'expenses_by_category', ar: 'المصروفات حسب الحساب', en: 'Expenses by account' },
  { key: 'revenues_by_category', ar: 'الإيرادات حسب الحساب', en: 'Revenues by account' },
  { key: 'profit', ar: 'الأرباح والخسائر', en: 'Profit & loss' },
  { key: 'item_profit', ar: 'ربحية الأصناف', en: 'Item profitability' },
  { key: 'aging', ar: 'أعمار الديون', en: 'Aging' },
]

function inRange(d, from, to) {
  const day = String(d || '').slice(0, 10)
  if (from && day < from) return false
  if (to && day > to) return false
  return true
}

function nameOf(list, id) {
  const r = (list || []).find((x) => x.id === id)
  return r ? r.name || r.number || '' : ''
}

function buildRaw(tenant, type, params) {
  const p = params || {}
  const cur = baseCurrency(tenant)
  const c = tenant.collections
  const customers = c.customers || []
  const suppliers = c.suppliers || []
  const products = c.products || []
  const warehouses = c.warehouses || []
  const invoices = (c.sales_invoices || []).filter((d) => d.status !== 'draft' && inRange(d.date, p.from, p.to))
  const bills = (c.purchase_bills || []).filter((d) => d.status !== 'draft' && inRange(d.date, p.from, p.to))

  if (type === 'sales_detail') {
    const rows = []
    for (const d of invoices) {
      for (const l of d.lines || []) {
        rows.push({
          date: d.date,
          time: (d.createdAt || '').slice(11, 16),
          doc: d.number,
          partner: nameOf(customers, d.partner_id),
          product: nameOf(products, l.product_id),
          desc: l.desc || '',
          qty: Number(l.qty || 0),
          price: Number(l.price || 0),
          gross: r2(Number(l.qty || 0) * Number(l.price || 0)),
          disc: r2((Number(l.qty || 0) * Number(l.price || 0) * Number(l.discount_pct || 0)) / 100),
          net: r2(Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)),
          currency: d.currency || cur,
        })
      }
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.doc).localeCompare(String(b.doc)))
    return {
      title: { ar: 'تفصيل المبيعات', en: 'Sales detail' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['time', 'الوقت', 'Time'],
        ['doc', 'الفاتورة', 'Invoice'],
        ['partner', 'العميل', 'Customer'],
        ['product', 'الصنف', 'Product'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['gross', 'الإجمالي قبل الخصم', 'Gross'],
        ['disc', 'الخصم', 'Discount', 'num'],
        ['net', 'الصافي', 'Net', 'num'],
      ],
      rows,
      totals: {
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        gross: r2(rows.reduce((s, r) => s + r.qty * r.price, 0)),
        disc: r2(rows.reduce((s, r) => s + r.disc, 0)),
        net: r2(rows.reduce((s, r) => s + r.net, 0)),
      },
    }
  }

  if (type === 'sales_by_customer' || type === 'purchases_by_supplier') {
    const isSales = type === 'sales_by_customer'
    const docs = isSales ? invoices : bills
    const map = {}
    for (const d of docs) {
      const k = d.partner_id
      if (!map[k]) map[k] = { partner: nameOf(isSales ? customers : suppliers, k), count: 0, net: 0, vat: 0, total: 0, paid: 0 }
      const m = map[k]
      m.count += 1
      m.net = r2(m.net + Number(d.base_net || 0))
      m.vat = r2(m.vat + Number(d.base_vat || 0))
      m.total = r2(m.total + Number(d.base_total || 0))
      m.paid = r2(m.paid + Number(d.paid_total || 0))
    }
    const rows = Object.values(map).map((m) => ({ ...m, remaining: r2(m.total - m.paid) }))
    rows.sort((a, b) => b.total - a.total)
    return {
      title: isSales ? { ar: 'المبيعات حسب العميل', en: 'Sales by customer' } : { ar: 'المشتريات حسب المورد', en: 'Purchases by supplier' },
      columns: [
        ['partner', isSales ? 'العميل' : 'المورد', isSales ? 'Customer' : 'Supplier'],
        ['count', 'عدد الفواتير', 'Docs', 'num'],
        ['net', 'قبل الضريبة', 'Net', 'num'],
        ['vat', 'الضريبة', 'VAT', 'num'],
        ['total', 'الإجمالي', 'Total', 'num'],
        ['paid', 'المسدّد', 'Paid', 'num'],
        ['remaining', 'المتبقي', 'Remaining', 'num'],
      ],
      rows,
      totals: {
        count: rows.reduce((s, r) => s + r.count, 0),
        net: r2(rows.reduce((s, r) => s + r.net, 0)),
        vat: r2(rows.reduce((s, r) => s + r.vat, 0)),
        total: r2(rows.reduce((s, r) => s + r.total, 0)),
        paid: r2(rows.reduce((s, r) => s + r.paid, 0)),
        remaining: r2(rows.reduce((s, r) => s + r.remaining, 0)),
      },
    }
  }

  if (type === 'sales_by_product' || type === 'item_profit') {
    const map = {}
    for (const d of invoices) {
      for (const l of d.lines || []) {
        const k = l.product_id || l.desc || '—'
        if (!map[k]) {
          const prod = products.find((x) => x.id === l.product_id) || {}
          map[k] = { product: prod.name || l.desc || '—', qty: 0, revenue: 0, cost: 0 }
        }
        const m = map[k]
        const qty = Number(l.qty || 0)
        const net = qty * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)
        const prod = products.find((x) => x.id === l.product_id) || {}
        m.qty = r2(m.qty + qty)
        m.revenue = r2(m.revenue + net)
        m.cost = r2(m.cost + qty * Number(prod.cost || 0))
      }
    }
    const rows = Object.values(map).map((m) => ({ ...m, margin: r2(m.revenue - m.cost), pct: m.revenue ? r2(((m.revenue - m.cost) / m.revenue) * 100) : 0 }))
    rows.sort((a, b) => b.revenue - a.revenue)
    if (type === 'sales_by_product') {
      return {
        title: { ar: 'المبيعات حسب الصنف', en: 'Sales by product' },
        columns: [
          ['product', 'الصنف', 'Product'],
          ['qty', 'الكمية', 'Qty', 'num'],
          ['revenue', 'الإيراد', 'Revenue', 'num'],
        ],
        rows,
        totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), revenue: r2(rows.reduce((s, r) => s + r.revenue, 0)) },
      }
    }
    return {
      title: { ar: 'ربحية الأصناف', en: 'Item profitability' },
      columns: [
        ['product', 'الصنف', 'Product'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['revenue', 'الإيراد', 'Revenue', 'num'],
        ['cost', 'التكلفة', 'Cost', 'num'],
        ['margin', 'الربح', 'Margin', 'num'],
        ['pct', 'النسبة %', 'Margin %', 'num'],
      ],
      rows,
      totals: {
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        revenue: r2(rows.reduce((s, r) => s + r.revenue, 0)),
        cost: r2(rows.reduce((s, r) => s + r.cost, 0)),
        margin: r2(rows.reduce((s, r) => s + r.margin, 0)),
      },
    }
  }

  if (type === 'purchases_detail') {
    const rows = []
    for (const d of bills) {
      for (const l of d.lines || []) {
        rows.push({
          date: d.date,
          doc: d.number,
          partner: nameOf(suppliers, d.partner_id),
          product: nameOf(products, l.product_id),
          qty: Number(l.qty || 0),
          price: Number(l.price || 0),
          gross: r2(Number(l.qty || 0) * Number(l.price || 0)),
          net: r2(Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)),
        })
      }
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      title: { ar: 'تفصيل المشتريات', en: 'Purchases detail' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['doc', 'الفاتورة', 'Bill'],
        ['partner', 'المورد', 'Supplier'],
        ['product', 'الصنف', 'Product'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['price', 'السعر', 'Price', 'num'],
        ['gross', 'الإجمالي', 'Gross', 'num'],
        ['net', 'الصافي', 'Net', 'num'],
      ],
      rows,
      totals: {
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        gross: r2(rows.reduce((s, r) => s + r.qty * r.price, 0)),
        net: r2(rows.reduce((s, r) => s + r.net, 0)),
      },
    }
  }

  if (type === 'inventory_stock') {
    const rows = []
    for (const w of warehouses) {
      for (const pr of products) {
        if ((pr.item_type || 'stock') === 'service') continue
        const qty = stockOf(tenant, pr.id, w.id)
        if (!qty) continue
        rows.push({ warehouse: w.name, product: pr.name, sku: pr.sku || '', qty, cost: Number(pr.cost || 0), value: r2(qty * Number(pr.cost || 0)) })
      }
    }
    return {
      title: { ar: 'جرد المخزون وتقييمه', en: 'Stock valuation' },
      columns: [
        ['warehouse', 'المستودع', 'Warehouse'],
        ['product', 'الصنف', 'Product'],
        ['sku', 'الرمز', 'SKU'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['cost', 'التكلفة', 'Unit cost', 'num'],
        ['value', 'القيمة', 'Value', 'num'],
      ],
      rows,
      totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), value: r2(rows.reduce((s, r) => s + r.value, 0)) },
    }
  }

  if (type === 'stock_moves') {
    // the running balance is per product: each line shows where the item stands
    // right after that movement, so a row can be read on its own
    const moves = (c.stock_moves || [])
      .filter((m) => inRange(m.date, p.from, p.to))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)))
    const run = {}
    const rows = moves.map((m) => {
      const qty = Number(m.qty || 0)
      const signed = m.type === 'in' ? qty : -qty
      run[m.product_id] = r2((run[m.product_id] || 0) + signed)
      return {
        date: m.date,
        product: nameOf(products, m.product_id),
        warehouse: nameOf(warehouses, m.warehouse_id),
        type: m.type === 'in' ? 'إدخال' : 'إخراج',
        qty: m.type === 'in' ? qty : -qty,
        balance: run[m.product_id],
        value: Number(m.value || 0),
        ref: m.ref || '',
      }
    })
    const closing = Object.keys(run).map((pid) => ({ product: nameOf(products, pid), balance: run[pid] }))
    return {
      title: { ar: 'حركات المخزون', en: 'Stock movements' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['product', 'الصنف', 'Product'],
        ['warehouse', 'المستودع', 'Warehouse'],
        ['type', 'النوع', 'Type'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['balance', 'الرصيد بعد الحركة', 'Running balance', 'num'],
        ['value', 'القيمة', 'Value', 'num'],
        ['ref', 'المستند', 'Reference'],
      ],
      rows,
      closing,
      totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), value: r2(rows.reduce((s, r) => s + r.value, 0)) },
    }
  }

  if (type === 'partner_balances') {
    const rows = []
    for (const cu of customers) {
      const l = ledger(tenant, 'customer', cu.id, p.from, p.to)
      rows.push({ kind: 'عميل', partner: cu.name, debit: l.totalDebit, credit: l.totalCredit, balance: l.closing })
    }
    for (const su of suppliers) {
      const l = ledger(tenant, 'supplier', su.id, p.from, p.to)
      rows.push({ kind: 'مورد', partner: su.name, debit: l.totalDebit, credit: l.totalCredit, balance: l.closing })
    }
    return {
      title: { ar: 'أرصدة العملاء والموردين', en: 'Partner balances' },
      columns: [
        ['kind', 'النوع', 'Type'],
        ['partner', 'الحساب', 'Account'],
        ['debit', 'مدين', 'Debit', 'num'],
        ['credit', 'دائن', 'Credit', 'num'],
        ['balance', 'الرصيد', 'Balance', 'num'],
      ],
      rows,
      totals: {
        debit: r2(rows.reduce((s, r) => s + r.debit, 0)),
        credit: r2(rows.reduce((s, r) => s + r.credit, 0)),
        balance: r2(rows.reduce((s, r) => s + r.balance, 0)),
      },
    }
  }

  if (type === 'tax') {
    const rows = []
    for (const d of invoices) rows.push({ date: d.date, doc: d.number, kind: 'ضريبة مبيعات', partner: nameOf(customers, d.partner_id), base: Number(d.base_net || 0), vat: Number(d.base_vat || 0) })
    for (const d of bills) rows.push({ date: d.date, doc: d.number, kind: 'ضريبة مشتريات', partner: nameOf(suppliers, d.partner_id), base: Number(d.base_net || 0), vat: Number(d.base_vat || 0) })
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    const outVat = r2(rows.filter((r) => r.kind === 'ضريبة مبيعات').reduce((s, r) => s + r.vat, 0))
    const inVat = r2(rows.filter((r) => r.kind === 'ضريبة مشتريات').reduce((s, r) => s + r.vat, 0))
    return {
      title: { ar: 'تقرير الضريبة', en: 'Tax report' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['doc', 'المستند', 'Document'],
        ['kind', 'النوع', 'Type'],
        ['partner', 'الطرف', 'Party'],
        ['base', 'الوعاء', 'Taxable', 'num'],
        ['vat', 'الضريبة', 'VAT', 'num'],
      ],
      rows,
      totals: { base: r2(rows.reduce((s, r) => s + r.base, 0)), vat: r2(rows.reduce((s, r) => s + r.vat, 0)) },
      note: { ar: 'المستحق: ' + outVat + ' − ' + inVat + ' = ' + r2(outVat - inVat) + ' ' + cur, en: 'Payable: ' + outVat + ' − ' + inVat + ' = ' + r2(outVat - inVat) + ' ' + cur },
    }
  }

  if (type === 'returns') {
    const rows = []
    for (const d of (c.sales_returns || []).filter((x) => x.status !== 'draft' && inRange(x.date, p.from, p.to))) {
      for (const l of d.lines || []) {
        rows.push({
          date: d.date,
          kind: 'مرتجع بيع',
          doc: d.number,
          partner: nameOf(customers, d.partner_id),
          product: nameOf(products, l.product_id),
          qty: Number(l.qty || 0),
          net: r2(Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)),
        })
      }
    }
    for (const d of (c.purchase_returns || []).filter((x) => x.status !== 'draft' && inRange(x.date, p.from, p.to))) {
      for (const l of d.lines || []) {
        rows.push({
          date: d.date,
          kind: 'مرتجع شراء',
          doc: d.number,
          partner: nameOf(suppliers, d.partner_id),
          product: nameOf(products, l.product_id),
          qty: Number(l.qty || 0),
          net: r2(Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)),
        })
      }
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.doc).localeCompare(String(b.doc)))
    return {
      title: { ar: 'المرتجعات', en: 'Returns' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['kind', 'النوع', 'Type'],
        ['doc', 'المستند', 'Document'],
        ['partner', 'الطرف', 'Party'],
        ['product', 'الصنف', 'Product'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['net', 'القيمة', 'Value', 'num'],
      ],
      rows,
      totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), net: r2(rows.reduce((s, r) => s + r.net, 0)) },
    }
  }

  if (type === 'low_stock') {
    const rows = stockAlerts(tenant).map((a) => ({
      product: a.name,
      sku: a.sku || '',
      qty: a.qty,
      reorder: a.reorder,
      state: a.state === 'out' ? 'نافذ' : 'منخفض',
      cost: Number(a.cost || 0),
    }))
    return {
      title: { ar: 'الأصناف المنخفضة والنافذة', en: 'Low & out of stock' },
      columns: [
        ['product', 'الصنف', 'Product'],
        ['sku', 'الرمز', 'SKU'],
        ['qty', 'الرصيد', 'On hand', 'num'],
        ['reorder', 'حد إعادة الطلب', 'Reorder', 'num'],
        ['state', 'الحالة', 'Status'],
      ],
      rows,
      totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)) },
    }
  }

  if (type === 'expenses_by_category' || type === 'revenues_by_category') {
    const wantExp = type === 'expenses_by_category'
    const rows = balances(tenant)
      .filter((r) => r.account.type === (wantExp ? 'expense' : 'revenue'))
      .map((r) => ({
        code: r.account.code,
        account: r.account.ar,
        debit: r2(r.debit),
        credit: r2(r.credit),
        amount: wantExp ? r2(r.debit - r.credit) : r2(r.credit - r.debit),
      }))
      .filter((r) => r.amount)
    rows.sort((a, b) => String(a.code).localeCompare(String(b.code)))
    return {
      title: wantExp ? { ar: 'المصروفات حسب الحساب', en: 'Expenses by account' } : { ar: 'الإيرادات حسب الحساب', en: 'Revenues by account' },
      columns: [
        ['code', 'الكود', 'Code'],
        ['account', 'الحساب', 'Account'],
        ['debit', 'مدين', 'Debit', 'num'],
        ['credit', 'دائن', 'Credit', 'num'],
        ['amount', 'المبلغ', 'Amount', 'num'],
      ],
      rows,
      totals: { amount: r2(rows.reduce((s, r) => s + r.amount, 0)) },
    }
  }

  if (type === 'profit') {
    const pl = profitLoss(tenant)
    const rows = []
    for (const r of pl.rev) {
      const amt = r2(r.credit - r.debit)
      if (amt) rows.push({ item: 'إيراد · ' + r.account.ar, amount: amt })
    }
    for (const r of pl.exp) {
      const amt = r2(r.debit - r.credit)
      if (amt) rows.push({ item: 'مصروف · ' + r.account.ar, amount: -amt })
    }
    rows.push({ item: 'إجمالي الإيرادات', amount: pl.totalRev })
    rows.push({ item: 'إجمالي المصروفات', amount: -pl.totalExp })
    rows.push({ item: 'صافي الربح', amount: pl.profit })
    return {
      title: { ar: 'الأرباح والخسائر', en: 'Profit & loss' },
      columns: [
        ['item', 'البند', 'Line'],
        ['amount', 'المبلغ', 'Amount', 'num'],
      ],
      rows,
      totals: { amount: pl.profit },
      note: {
        ar: 'من كل القيود المرحّلة على شجرة الحسابات — إيرادات ومصروفات وضريبة وتكلفة',
        en: 'Built from every posted entry on the chart of accounts: revenue, expenses, tax and cost',
      },
    }
  }

  if (type === 'aging') {
    const today = new Date().toISOString().slice(0, 10)
    const buckets = { b30: 0, b60: 0, b90: 0, over: 0 }
    const bucketOf = (days) => (days <= 30 ? 'b30' : days <= 60 ? 'b60' : days <= 90 ? 'b90' : 'over')
    const rows = []
    const groups = []
    for (const cu of customers) {
      const open = (c.sales_invoices || [])
        .filter((d) => d.partner_id === cu.id && d.status !== 'draft' && Number(d.remaining || 0) > 0)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      if (!open.length) continue
      const g = { partner: cu.name, rows: [], b30: 0, b60: 0, b90: 0, over: 0, total: 0 }
      for (const d of open) {
        const days = Math.max(0, Math.floor((new Date(today) - new Date(String(d.date).slice(0, 10))) / 86400000))
        const amt = r2(Number(d.remaining || 0))
        const k = bucketOf(days)
        g[k] = r2(g[k] + amt)
        g.total = r2(g.total + amt)
        buckets[k] = r2(buckets[k] + amt)
        const line = {
          partner: cu.name,
          doc: d.number,
          date: String(d.date || '').slice(0, 10),
          days,
          bucket: k === 'b30' ? '٠-٣٠' : k === 'b60' ? '٣١-٦٠' : k === 'b90' ? '٦١-٩٠' : '+٩٠',
          amount: amt,
          total: amt,
        }
        g.rows.push(line)
        rows.push(line)
      }
      groups.push(g)
    }
    groups.sort((a, b) => b.total - a.total)
    rows.sort((a, b) => b.days - a.days)
    return {
      title: { ar: 'أعمار الديون', en: 'Aging' },
      columns: [
        ['partner', 'العميل', 'Customer'],
        ['doc', 'الفاتورة', 'Invoice'],
        ['date', 'التاريخ', 'Date'],
        ['days', 'الأيام', 'Days', 'num'],
        ['bucket', 'الشريحة', 'Bucket'],
        ['amount', 'المتبقي', 'Outstanding', 'num'],
      ],
      rows,
      groups,
      totals: Object.assign({}, buckets, { amount: r2(rows.reduce((s, r) => s + Number(r.amount || 0), 0)) }),
    }
  }

  return { title: { ar: 'تقرير', en: 'Report' }, columns: [['x', '—', '—']], rows: [], totals: {} }
}

// Filters: the same partner / product / account / warehouse / period choices
// apply to the table, the totals, the Excel file and the PDF, because every
// surface is rendered from this one filtered result.
function filterNames(tenant, params) {
  const c = tenant.collections
  const out = {}
  const nameOf = (list, id) => {
    const row = (list || []).find((x) => x.id === id)
    return row ? row.name || row.number || '' : ''
  }
  if (params.partner) {
    out.partner = nameOf(c.customers, params.partner) || nameOf(c.suppliers, params.partner)
    out.partnerId = params.partner
  }
  if (params.product) out.product = nameOf(c.products, params.product)
  if (params.account) {
    const a = (c.accounts || []).find((x) => x.id === params.account || x.code === params.account)
    out.account = a ? a.ar || a.en || a.code : ''
  }
  if (params.warehouse) out.warehouse = nameOf(c.warehouses, params.warehouse)
  return out
}

function applyFilters(tenant, rep, params) {
  const f = filterNames(tenant, params)
  const keys = Object.keys(f).filter((k) => k !== 'partnerId' && f[k])
  if (!keys.length) return rep
  const rows = (rep.rows || []).filter((row) =>
    keys.every((k) => {
      const v = row[k] == null ? '' : String(row[k])
      return v === f[k] || v.indexOf(f[k]) !== -1
    })
  )
  const totals = {}
  for (const [key, , , num] of rep.columns || []) {
    if (!num) continue
    totals[key] = Math.round(rows.reduce((s, r) => s + Number(r[key] || 0), 0) * 100) / 100
  }
  return Object.assign({}, rep, { rows, totals, filters: f })
}

function build(tenant, type, params) {
  return applyFilters(tenant, buildRaw(tenant, type, params), params || {})
}

module.exports = { TYPES, build }
