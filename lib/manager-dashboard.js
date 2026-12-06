'use strict'
// Manager dashboard: whole-company figures for a period, shown either as cards
// or as charts, and every figure opens the documents behind it. Totals are
// computed once from the documents themselves, so a consolidated view never
// double counts.
const { money, fmtDate } = require('./i18n')
const { esc, kpi, card, badge } = require('./ui')
const { tenantPage } = require('./pages-tenant')
const { stockOf } = require('./trading')
const CH = require('./charts')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function inRange(date, from, to) {
  const d = String(date || '').slice(0, 10)
  if (!d) return false
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

function monthStart() {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10)
}

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function dayNum(d) {
  return Math.floor(new Date(d + 'T00:00:00Z').getTime() / 86400000)
}

// months when the period spans more than one month, weeks otherwise
function buckets(from, to) {
  const out = []
  const start = new Date(from + 'T00:00:00Z')
  const end = new Date(to + 'T00:00:00Z')
  if (isNaN(start) || isNaN(end) || end < start) return [{ label: '', from, to }]
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth()) + 1
  if (months > 1 && months <= 14) {
    let y = start.getUTCFullYear()
    let m = start.getUTCMonth()
    for (let i = 0; i < months; i++) {
      const bStart = new Date(Date.UTC(y, m, 1))
      const bEnd = new Date(Date.UTC(y, m + 1, 0))
      const f = bStart.toISOString().slice(0, 10) < from ? from : bStart.toISOString().slice(0, 10)
      const t = bEnd.toISOString().slice(0, 10) > to ? to : bEnd.toISOString().slice(0, 10)
      out.push({ label: String(m + 1).padStart(2, '0') + '/' + String(y).slice(2), from: f, to: t })
      m++
      if (m > 11) {
        m = 0
        y++
      }
    }
    return out
  }
  const days = dayNum(to) - dayNum(from) + 1
  const step = Math.max(1, Math.ceil(days / 6))
  for (let d = 0; d < days; d += step) {
    const bStart = new Date((dayNum(from) + d) * 86400000).toISOString().slice(0, 10)
    const bEnd = new Date((dayNum(from) + Math.min(days - 1, d + step - 1)) * 86400000).toISOString().slice(0, 10)
    out.push({ label: bStart.slice(5).split('-').reverse().join('/'), from: bStart, to: bEnd })
  }
  return out
}

function compute(tenant, from, to) {
  const c = tenant.collections
  const sum = (list, key) => list.reduce((s, r) => s + Number(r[key] || 0), 0)
  const invoices = (c.sales_invoices || []).filter((d) => !['draft', 'cancelled'].includes(d.status) && inRange(d.date, from, to))
  const bills = (c.purchase_bills || []).filter((d) => !['draft', 'cancelled'].includes(d.status) && inRange(d.date, from, to))
  const receipts = (c.receipt_vouchers || []).filter((d) => d.status !== 'draft' && inRange(d.date, from, to))
  const payouts = (c.payment_vouchers || []).filter((d) => d.status !== 'draft' && inRange(d.date, from, to))
  const expenses = (c.entries || []).filter((e) => inRange(e.date, from, to))
  const products = c.products || []
  const stockRows = products.map((p) => ({
    product: p,
    qty: stockOf(tenant, p.id),
    cost: Number(p.cost || p.price || 0),
  }))
  const stockValue = stockRows.reduce((s, r) => s + r.qty * r.cost, 0)
  const lowStock = stockRows.filter((r) => r.product.item_type !== 'service' && Number(r.product.reorder_point || 0) > 0 && r.qty <= Number(r.product.reorder_point || 0))
  return {
    invoices,
    bills,
    receipts,
    payouts,
    expenses,
    products,
    stockRows,
    stockValue,
    lowStock,
    sales: sum(invoices, 'base_total'),
    purchases: sum(bills, 'base_total'),
    collected: sum(receipts, 'base_total'),
    paidOut: sum(payouts, 'base_total'),
    expenseTotal: sum(expenses, 'amount'),
    profit: sum(invoices, 'base_total') - sum(bills, 'base_total') - sum(expenses, 'amount'),
    sum,
  }
}

function managerDashboard(ctx, params) {
  const { tenant, lang } = ctx
  const c = tenant.collections
  const from = params.from || monthStart()
  const to = params.to || todayStr()
  const M = compute(tenant, from, to)
  const cur = tenant.currency
  const slug = tenant.slug

  // view switch: remember the manager's choice on the tenant
  tenant.settings = tenant.settings || {}
  let view = params.view === 'charts' || params.view === 'cards' ? params.view : tenant.settings.dashboardView || 'cards'
  if (params.view && tenant.settings.dashboardView !== params.view) {
    tenant.settings.dashboardView = params.view
    try {
      require('./provision').save(tenant)
    } catch (e) {
      /* saving the preference is best effort */
    }
  }

  const periodQS = 'from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to)
  const drill = (kpiKey, extra) =>
    '/t/' + slug + '/manager/drill?kpi=' + kpiKey + '&' + periodQS + (extra ? '&' + extra : '')

  const today = todayStr()
  const lateCut = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  const lateInvoices = (c.sales_invoices || []).filter(
    (d) => !['draft', 'cancelled', 'paid'].includes(d.status) && Number(d.remaining || 0) > 0 && String(d.date || '') < lateCut
  )
  const lateAmount = M.sum(lateInvoices, 'remaining')

  const FU = require('./followups')
  FU.ensureSeed(tenant)
  const kcard = (label, value, sub, tone, href) =>
    `<a class="kpi-link" href="${esc(href)}">${kpi(label, value, sub, tone)}</a>`

  const cardsView = `<div class="grid grid-4">
    ${kcard(L(lang, 'المبيعات', 'Sales'), money(M.sales, cur, lang), L(lang, 'صافي بعد الخصم · اضغط للفواتير', 'net of discount · click for invoices'), 'brand', drill('sales'))}
    ${kcard(L(lang, 'المشتريات', 'Purchases'), money(M.purchases, cur, lang), L(lang, 'فواتير الموردين · اضغط للتفاصيل', 'vendor bills · click for details'), '', drill('purchases'))}
    ${kcard(L(lang, 'التحصيلات', 'Collections'), money(M.collected, cur, lang), L(lang, 'سندات قبض · اضغط للتفاصيل', 'receipts · click for details'), 'ok', drill('collections'))}
    ${kcard(L(lang, 'المدفوعات', 'Payments out'), money(M.paidOut, cur, lang), L(lang, 'سندات صرف · اضغط للتفاصيل', 'payments · click for details'), '', drill('payments'))}
    ${kcard(L(lang, 'المصروفات', 'Expenses'), money(M.expenseTotal, cur, lang), L(lang, 'قيود مصروفات · اضغط للتفاصيل', 'expense entries · click for details'), 'danger', drill('expenses'))}
    ${kcard(L(lang, 'صافي الربح', 'Net profit'), money(M.profit, cur, lang), L(lang, 'مبيعات − مشتريات − مصروفات', 'sales − purchases − expenses'), M.profit >= 0 ? 'ok' : 'danger', drill('profit'))}
    ${kcard(L(lang, 'قيمة المخزون', 'Inventory value'), money(M.stockValue, cur, lang), L(lang, 'بسعر التكلفة · اضغط للأصناف', 'at cost · click for stock lines'), '', drill('stock'))}
    ${kcard(L(lang, 'أصناف تحت حد الطلب', 'Below reorder'), String(M.lowStock.length), L(lang, 'محتاجة شراء', 'need buying'), M.lowStock.length ? 'danger' : 'ok', drill('low'))}
    ${kcard(L(lang, 'متابعات عروض الأسعار', 'Quotation follow-ups'), String(FU.openCount(tenant)), FU.overdueCount(tenant) ? FU.overdueCount(tenant) + ' ' + L(lang, 'متأخرة', 'overdue') : L(lang, 'مفيش متأخر', 'none overdue'), FU.overdueCount(tenant) ? 'danger' : 'ok', '/t/' + slug + '/sales/followups')}
  </div>`

  // ── charts
  const bs = buckets(from, to)
  const per = (list, key) => bs.map((b) => M.sum(list.filter((d) => inRange(d.date, b.from, b.to)), key))
  const salesSeries = per(M.invoices, 'base_total')
  const purchSeries = per(M.bills, 'base_total')
  const collSeries = per(M.receipts, 'base_total')
  const paySeries = per(M.payouts, 'base_total')
  const expSeries = per(M.expenses, 'amount')
  const profitSeries = bs.map((b, i) => Math.round((salesSeries[i] - purchSeries[i] - expSeries[i]) * 100) / 100)
  const bucketQS = (b) => 'bfrom=' + encodeURIComponent(b.from) + '&bto=' + encodeURIComponent(b.to)

  const salesChart = CH.columnChart({
    labels: bs.map((b) => b.label),
    series: [
      { name: L(lang, 'المبيعات', 'Sales'), color: '#4f46e5', values: salesSeries, hrefs: bs.map((b) => drill('sales', bucketQS(b))) },
      { name: L(lang, 'المشتريات', 'Purchases'), color: '#f59e0b', values: purchSeries, hrefs: bs.map((b) => drill('purchases', bucketQS(b))) },
    ],
  })
  const cashChart = CH.columnChart({
    labels: bs.map((b) => b.label),
    series: [
      { name: L(lang, 'التحصيلات', 'Collections'), color: '#10b981', values: collSeries, hrefs: bs.map((b) => drill('collections', bucketQS(b))) },
      { name: L(lang, 'المدفوعات', 'Payments'), color: '#ef4444', values: paySeries, hrefs: bs.map((b) => drill('payments', bucketQS(b))) },
    ],
  })
  const profitChart = CH.lineChart({
    labels: bs.map((b) => b.label),
    series: [{ name: L(lang, 'صافي الربح', 'Net profit'), color: '#0e7490', values: profitSeries, hrefs: bs.map((b) => drill('profit', bucketQS(b))) }],
  })
  const catName = (id) => {
    const cat = (c.expense_categories || []).find((x) => x.id === id) || {}
    return cat.name || L(lang, 'بدون تصنيف', 'Uncategorised')
  }
  const byCat = {}
  for (const e of M.expenses) {
    const k = e.category_id || ''
    byCat[k] = (byCat[k] || 0) + Number(e.amount || 0)
  }
  const expDonut = CH.donut({
    centerLabel: L(lang, 'المصروفات', 'Expenses'),
    empty: L(lang, 'مفيش مصروفات في الفترة', 'No expenses in the period'),
    rows: Object.keys(byCat)
      .sort((a, b) => byCat[b] - byCat[a])
      .map((k) => ({ label: catName(k), value: byCat[k], href: drill('expenses', 'cat=' + encodeURIComponent(k)) })),
  })
  const topCustomers = {}
  for (const d of M.invoices) {
    const k = d.partner_id || ''
    topCustomers[k] = (topCustomers[k] || 0) + Number(d.base_total || 0)
  }
  const custRows = Object.keys(topCustomers)
    .sort((a, b) => topCustomers[b] - topCustomers[a])
    .slice(0, 6)
    .map((k) => {
      const p = (c.customers || []).find((x) => x.id === k) || {}
      return { label: p.name || L(lang, 'عميل نقدي', 'Cash customer'), value: topCustomers[k], href: drill('sales', 'customer=' + encodeURIComponent(k)), valueLabel: money(topCustomers[k], cur, lang) }
    })
  const stockRows = M.stockRows
    .slice()
    .sort((a, b) => b.qty * b.cost - a.qty * a.cost)
    .slice(0, 6)
    .map((r) => ({
      label: lang === 'en' ? r.product.en || r.product.name : r.product.name || r.product.en,
      sub: r.qty + ' × ' + money(r.cost, cur, lang),
      value: r.qty * r.cost,
      href: drill('stock'),
      valueLabel: money(r.qty * r.cost, cur, lang),
    }))

  const chartsView = `<div class="grid grid-2">
    ${card(L(lang, 'المبيعات والمشتريات عبر الفترة', 'Sales and purchases over the period'), salesChart)}
    ${card(L(lang, 'التحصيلات مقابل المدفوعات', 'Collections versus payments'), cashChart)}
    ${card(L(lang, 'اتجاه صافي الربح', 'Net profit trend'), profitChart)}
    ${card(L(lang, 'المصروفات حسب النوع', 'Expenses by type'), expDonut)}
    ${card(L(lang, 'أعلى العملاء', 'Top customers'), CH.hbars({ rows: custRows, empty: L(lang, 'مفيش مبيعات في الفترة', 'No sales in the period') }))}
    ${card(L(lang, 'قيمة المخزون', 'Inventory value') + ' · ' + money(M.stockValue, cur, lang), CH.hbars({ rows: stockRows, empty: L(lang, 'مفيش أصناف', 'No products') }))}
  </div>
  <div class="muted" style="font-size:12px;margin-top:10px">${esc(
    L(lang, 'كل عمود أو قطاع أو نقطة في الرسوم بتفتح المستندات اللي مكوّنة الرقم ده.', 'Every column, segment or point opens the documents behind that number.')
  )}</div>`

  const switchBtns = `<div class="seg-switch">
    <a class="seg${view === 'cards' ? ' on' : ''}" href="?view=cards&${esc(periodQS)}">${esc(L(lang, 'كروت', 'Cards'))}</a>
    <a class="seg${view === 'charts' ? ' on' : ''}" href="?view=charts&${esc(periodQS)}">${esc(L(lang, 'رسوم بيانية', 'Charts'))}</a>
  </div>`

  const lateCard = card(
    L(lang, 'عملاء متأخرون', 'Late customers') + ' · ' + money(lateAmount, cur, lang),
    lateInvoices.length
      ? `<div class="mini-list">${lateInvoices
          .slice(0, 8)
          .map((d) => {
            const p = (c.customers || []).find((x) => x.id === d.partner_id) || {}
            return `<li><a href="/t/${esc(slug)}/e/sales_invoices/${esc(d.id)}"><b class="mono">${esc(d.number)}</b> ${esc(p.name || '')}</a>
              <span class="num">${esc(money(d.remaining, cur, lang))}</span></li>`
          })
          .join('')}</div>`
      : `<div class="empty">${esc(L(lang, 'مفيش عملاء متأخرين أكتر من 30 يوم', 'No customer is more than 30 days late'))}</div>`
  )

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'لوحة المدير', 'Manager dashboard'))}</h2>
      <div class="lead">${esc(L(lang, 'الشركة كلها', 'Whole company'))} · ${esc(fmtDate(from, lang))} — ${esc(fmtDate(to, lang))}</div></div>
    <div class="toolbar">${switchBtns}</div>
  </div>
  <form method="get" class="listbar">
    <input type="hidden" name="view" value="${esc(view)}"/>
    <label class="field" style="margin:0"><span style="font-size:11.8px;color:var(--muted)">${esc(L(lang, 'من', 'From'))}</span>
      <input type="date" name="from" value="${esc(from)}"/></label>
    <label class="field" style="margin:0"><span style="font-size:11.8px;color:var(--muted)">${esc(L(lang, 'إلى', 'To'))}</span>
      <input type="date" name="to" value="${esc(to)}"/></label>
    <button class="btn" type="submit">${esc(L(lang, 'تحديث', 'Apply'))}</button>
    <a class="ghost-btn" href="?view=${esc(view)}&from=${esc(monthStart())}&to=${esc(today)}">${esc(L(lang, 'هذا الشهر', 'This month'))}</a>
    <a class="ghost-btn" href="?view=${esc(view)}&from=${esc(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10))}&to=${esc(today)}">${esc(L(lang, 'آخر 30 يوم', 'Last 30 days'))}</a>
    <a class="ghost-btn" href="?view=${esc(view)}&from=${esc(new Date().toISOString().slice(0, 4))}-01-01&to=${esc(today)}">${esc(L(lang, 'هذه السنة', 'This year'))}</a>
  </form>
  ${view === 'charts' ? chartsView : cardsView}
  <div class="grid grid-2" style="margin-top:16px">${lateCard}</div>
  <div class="card" style="margin-top:16px"><div class="card-body">
    <div class="muted" style="font-size:12.4px">${esc(
      L(
        lang,
        'الأرقام محسوبة مرة واحدة من المستندات نفسها، فالعرض المجمّع لا يكرر أي حركة. فلتر الفرع محتاج حقل فرع على المستندات — لسه مش موجود، فهي الخطوة الجاية.',
        'Figures are computed once from the documents themselves, so the consolidated view never double counts. A branch filter needs a branch field on documents, which does not exist yet — that is the next step.'
      )
    )}</div>
  </div></div>`

  return tenantPage(ctx, {
    title: L(lang, 'لوحة المدير', 'Manager dashboard'),
    active: 'dashboard',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'لوحة المدير', 'Manager dashboard') },
    ],
  })
}

// ── drill-down: the documents behind one figure ───────────────────────
function managerDrill(ctx, params) {
  const { tenant, lang } = ctx
  const c = tenant.collections
  const from = params.from || monthStart()
  const to = params.to || todayStr()
  const bfrom = params.bfrom || ''
  const bto = params.bto || ''
  const cat = params.cat || ''
  const customer = params.customer || ''
  const kpiKey = params.kpi || 'sales'
  const cur = tenant.currency
  const slug = tenant.slug
  const M = compute(tenant, from, to)
  const inBucket = (d) => (!bfrom || String(d.date || '').slice(0, 10) >= bfrom) && (!bto || String(d.date || '').slice(0, 10) <= bto)

  const partnerName = (list, id) => {
    const p = (list || []).find((x) => x.id === id) || {}
    return p.name || ''
  }
  const catName = (id) => {
    const x = (c.expense_categories || []).find((y) => y.id === id) || {}
    return x.name || L(lang, 'بدون تصنيف', 'Uncategorised')
  }

  let title = ''
  let cols = []
  let rows = []
  let totalLabel = ''
  let total = 0

  if (kpiKey === 'sales' || kpiKey === 'purchases') {
    const isSales = kpiKey === 'sales'
    const list = (isSales ? M.invoices : M.bills).filter(inBucket).filter((d) => (customer ? d.partner_id === customer : true))
    title = isSales ? L(lang, 'المبيعات — الفواتير', 'Sales — invoices') : L(lang, 'المشتريات — فواتير الموردين', 'Purchases — vendor bills')
    cols = [
      { label: L(lang, 'المستند', 'Document'), render: (r) => `<b class="mono">${esc(r.number)}</b>` },
      { label: isSales ? L(lang, 'العميل', 'Customer') : L(lang, 'المورد', 'Supplier'), render: (r) => esc(partnerName(isSales ? c.customers : c.suppliers, r.partner_id)) },
      { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
      { label: L(lang, 'الحالة', 'Status'), render: (r) => badge(r.status || '', r.status === 'paid' ? 'ok' : r.status === 'pending' ? 'warn' : 'gray') },
      { label: L(lang, 'المبلغ', 'Amount'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.base_total, cur, lang))}</b>` },
    ]
    rows = list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
    total = M.sum(rows, 'base_total')
    totalLabel = L(lang, 'إجمالي الفواتير', 'Total documents')
  } else if (kpiKey === 'collections' || kpiKey === 'payments') {
    const isColl = kpiKey === 'collections'
    const list = (isColl ? M.receipts : M.payouts).filter(inBucket)
    title = isColl ? L(lang, 'التحصيلات — سندات القبض', 'Collections — receipts') : L(lang, 'المدفوعات — سندات الصرف', 'Payments — vouchers')
    cols = [
      { label: L(lang, 'السند', 'Voucher'), render: (r) => `<b class="mono">${esc(r.number)}</b>` },
      { label: isColl ? L(lang, 'العميل', 'Customer') : L(lang, 'المورد', 'Supplier'), render: (r) => esc(partnerName(isColl ? c.customers : c.suppliers, r.partner_id)) },
      { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
      { label: L(lang, 'الطريقة', 'Method'), render: (r) => esc(r.method === 'cash' ? L(lang, 'نقدي', 'Cash') : L(lang, 'بنك', 'Bank')) },
      { label: L(lang, 'المبلغ', 'Amount'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.base_total, cur, lang))}</b>` },
    ]
    rows = list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
    total = M.sum(rows, 'base_total')
    totalLabel = L(lang, 'إجمالي السندات', 'Total vouchers')
  } else if (kpiKey === 'expenses') {
    const list = M.expenses.filter(inBucket).filter((e) => (cat ? (e.category_id || '') === cat : true))
    title = L(lang, 'المصروفات — القيود', 'Expenses — entries') + (cat ? ' · ' + catName(cat) : '')
    cols = [
      { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
      { label: L(lang, 'النوع', 'Type'), render: (r) => esc(catName(r.category_id)) },
      { label: L(lang, 'البيان', 'Description'), render: (r) => esc(r.notes || r.ref || '') },
      { label: L(lang, 'الطريقة', 'Method'), render: (r) => esc(r.method === 'cash' ? L(lang, 'نقدي', 'Cash') : L(lang, 'بنك', 'Bank')) },
      { label: L(lang, 'المبلغ', 'Amount'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.amount, cur, lang))}</b>` },
    ]
    rows = list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
    total = M.sum(rows, 'amount')
    totalLabel = L(lang, 'إجمالي المصروفات', 'Total expenses')
  } else if (kpiKey === 'stock' || kpiKey === 'low') {
    const list = kpiKey === 'low' ? M.lowStock : M.stockRows
    title = kpiKey === 'low' ? L(lang, 'أصناف تحت حد الطلب', 'Items below reorder point') : L(lang, 'قيمة المخزون — سطور الأصناف', 'Inventory value — stock lines')
    cols = [
      { label: L(lang, 'الصنف', 'Product'), render: (r) => `<b>${esc(lang === 'en' ? r.product.en || r.product.name : r.product.name || r.product.en)}</b>` },
      { label: L(lang, 'الكمية', 'Qty'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.qty))}</span>` },
      { label: L(lang, 'التكلفة', 'Cost'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.cost, cur, lang))}</span>` },
      { label: L(lang, 'حد الطلب', 'Reorder'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.product.reorder_point || 0))}</span>` },
      { label: L(lang, 'القيمة', 'Value'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.qty * r.cost, cur, lang))}</b>` },
    ]
    rows = list.slice().sort((a, b) => b.qty * b.cost - a.qty * a.cost)
    total = rows.reduce((s, r) => s + r.qty * r.cost, 0)
    totalLabel = L(lang, 'إجمالي القيمة', 'Total value')
  } else if (kpiKey === 'profit') {
    title = L(lang, 'صافي الربح — مكوّناته', 'Net profit — what makes it up')
    const parts = [
      { label: L(lang, 'المبيعات', 'Sales'), value: M.sum(M.invoices.filter(inBucket), 'base_total'), href: '/t/' + slug + '/manager/drill?kpi=sales&from=' + from + '&to=' + to + (bfrom ? '&bfrom=' + bfrom + '&bto=' + bto : '') },
      { label: L(lang, 'المشتريات', 'Purchases'), value: -M.sum(M.bills.filter(inBucket), 'base_total'), href: '/t/' + slug + '/manager/drill?kpi=purchases&from=' + from + '&to=' + to + (bfrom ? '&bfrom=' + bfrom + '&bto=' + bto : '') },
      { label: L(lang, 'المصروفات', 'Expenses'), value: -M.sum(M.expenses.filter(inBucket), 'amount'), href: '/t/' + slug + '/manager/drill?kpi=expenses&from=' + from + '&to=' + to + (bfrom ? '&bfrom=' + bfrom + '&bto=' + bto : '') },
    ]
    cols = [
      { label: L(lang, 'البند', 'Line'), render: (r) => `<b>${esc(r.label)}</b>` },
      { label: L(lang, 'المبلغ', 'Amount'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.value, cur, lang))}</b>` },
      { label: '', cls: 'end', render: (r) => `<a class="ghost-btn" href="${esc(r.href)}">${esc(L(lang, 'التفاصيل', 'Details'))}</a>` },
    ]
    rows = parts
    total = parts.reduce((s, r) => s + r.value, 0)
    totalLabel = L(lang, 'صافي الربح', 'Net profit')
  }

  const tableHTML = rows.length
    ? `<div class="table-wrap"><table class="table"><thead><tr>${cols
        .map((col) => `<th${col.cls ? ' class="' + col.cls + '"' : ''}>${esc(col.label)}</th>`)
        .join('')}</tr></thead>
      <tbody>${rows
        .map((r) => `<tr>${cols.map((col) => `<td${col.cls ? ' class="' + col.cls + '"' : ''}>${col.render(r)}</td>`).join('')}</tr>`)
        .join('')}</tbody>
      <tfoot><tr><td colspan="${cols.length - 1}"><b>${esc(totalLabel)}</b></td>
        <td class="end"><b class="num">${esc(money(total, cur, lang))}</b></td></tr></tfoot></table></div>`
    : `<div class="empty">${esc(L(lang, 'مفيش مستندات في الفترة دي', 'No documents in this period'))}</div>`

  const periodNote = bfrom ? fmtDate(bfrom, lang) + ' — ' + fmtDate(bto || bfrom, lang) : fmtDate(from, lang) + ' — ' + fmtDate(to, lang)

  return tenantPage(ctx, {
    title,
    active: 'dashboard',
    body: `<div class="page-head">
        <div><h2 style="font-size:20px">${esc(title)}</h2>
          <div class="lead">${esc(periodNote)} · ${rows.length} ${esc(L(lang, 'مستند', 'documents'))}</div></div>
        <div class="toolbar">
          <a class="ghost-btn" href="/t/${esc(slug)}/manager?from=${esc(from)}&to=${esc(to)}&view=${esc(tenant.settings && tenant.settings.dashboardView === 'charts' ? 'charts' : 'cards')}">${esc(L(lang, 'رجوع للوحة', 'Back to dashboard'))}</a>
        </div></div>
      ${card('', tableHTML, { flush: true })}`,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'لوحة المدير', 'Manager dashboard'), href: '/t/' + slug + '/manager?from=' + from + '&to=' + to },
      { label: title },
    ],
  })
}

module.exports = { managerDashboard, managerDrill, compute }
