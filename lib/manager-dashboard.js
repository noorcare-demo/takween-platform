'use strict'
// Manager dashboard: whole-company figures for a period, each one linked to the
// documents behind it. Totals are computed once from the documents themselves,
// so a consolidated view never double counts.
const { money, fmtDate } = require('./i18n')
const { esc, kpi, card, badge } = require('./ui')
const { tenantPage, can } = require('./pages-tenant')
const { stockOf, settings } = require('./trading')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function inRange(date, from, to) {
  const d = String(date || '')
  if (!d) return false
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

function monthStart() {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10)
}

function managerDashboard(ctx, params) {
  const { tenant, lang } = ctx
  const c = tenant.collections
  const from = params.from || monthStart()
  const to = params.to || new Date().toISOString().slice(0, 10)

  const invoices = (c.sales_invoices || []).filter((d) => !['draft', 'cancelled'].includes(d.status) && inRange(d.date, from, to))
  const bills = (c.purchase_bills || []).filter((d) => !['draft', 'cancelled'].includes(d.status) && inRange(d.date, from, to))
  const receipts = (c.receipt_vouchers || []).filter((d) => d.status !== 'draft' && inRange(d.date, from, to))
  const payouts = (c.payment_vouchers || []).filter((d) => d.status !== 'draft' && inRange(d.date, from, to))
  const expenses = (c.entries || []).filter((e) => inRange(e.date, from, to))

  const sum = (list, key) => list.reduce((s, r) => s + Number(r[key] || 0), 0)
  const sales = sum(invoices, 'base_total')
  const purchases = sum(bills, 'base_total')
  const collected = sum(receipts, 'base_total')
  const paidOut = sum(payouts, 'base_total')
  const expenseTotal = sum(expenses, 'amount')
  const profit = sales - purchases - expenseTotal

  const products = c.products || []
  const stockValue = products.reduce((s, p) => s + stockOf(tenant, p.id) * Number(p.cost || p.price || 0), 0)
  const lowStock = products.filter((p) => p.item_type !== 'service' && stockOf(tenant, p.id) <= Number(p.reorder_point || 0) && Number(p.reorder_point || 0) > 0)

  const today = new Date().toISOString().slice(0, 10)
  const lateDays = 30
  const lateCut = new Date(Date.now() - lateDays * 86400000).toISOString().slice(0, 10)
  const lateInvoices = (c.sales_invoices || []).filter(
    (d) => !['draft', 'cancelled', 'paid'].includes(d.status) && Number(d.remaining || 0) > 0 && String(d.date || '') < lateCut
  )
  const lateAmount = sum(lateInvoices, 'remaining')

  const qs = (path) => {
    const p = new URLSearchParams()
    if (path.indexOf('/e/') === 0) {
      p.set('from', from)
      p.set('to', to)
    }
    const s = p.toString()
    return '/t/' + tenant.slug + path + (s ? '?' + s : '')
  }

  const cards = `<div class="grid grid-4">
    ${kpi(L(lang, 'المبيعات', 'Sales'), money(sales, tenant.currency, lang), L(lang, 'صافي بعد الخصم', 'net of discount'), 'brand')}
    ${kpi(L(lang, 'المشتريات', 'Purchases'), money(purchases, tenant.currency, lang), L(lang, 'فواتير الموردين', 'vendor bills'))}
    ${kpi(L(lang, 'التحصيلات', 'Collections'), money(collected, tenant.currency, lang), L(lang, 'سندات قبض مرحّلة', 'posted receipts'), 'ok')}
    ${kpi(L(lang, 'المدفوعات', 'Payments out'), money(paidOut, tenant.currency, lang), L(lang, 'سندات صرف مرحّلة', 'posted payments'))}
    ${kpi(L(lang, 'المصروفات', 'Expenses'), money(expenseTotal, tenant.currency, lang), L(lang, 'قيود مصروفات', 'expense entries'), 'danger')}
    ${kpi(L(lang, 'صافي الربح', 'Net profit'), money(profit, tenant.currency, lang), L(lang, 'مبيعات − مشتريات − مصروفات', 'sales − purchases − expenses'), profit >= 0 ? 'ok' : 'danger')}
    ${kpi(L(lang, 'قيمة المخزون', 'Inventory value'), money(stockValue, tenant.currency, lang), L(lang, 'بسعر التكلفة', 'at cost'))}
    ${kpi(L(lang, 'أصناف تحت حد الطلب', 'Below reorder'), String(lowStock.length), L(lang, 'محتاجة شراء', 'need buying'), lowStock.length ? 'danger' : 'ok')}
  </div>`

  const drill = `<div class="grid grid-2" style="margin-top:16px">
    ${card(
      L(lang, 'من الرقم للمستندات', 'From each figure to its documents'),
      `<div class="mini-list">
        <li><a href="${esc(qs('/e/sales_invoices'))}">${esc(L(lang, 'فواتير البيع في الفترة', 'Sales invoices in the period'))} <b class="num">${invoices.length}</b></a></li>
        <li><a href="${esc(qs('/e/purchase_bills'))}">${esc(L(lang, 'فواتير الشراء في الفترة', 'Vendor bills in the period'))} <b class="num">${bills.length}</b></a></li>
        <li><a href="/t/${esc(tenant.slug)}/accounting/list/customer">${esc(L(lang, 'مدفوعات العملاء', 'Customer payments'))}</a></li>
        <li><a href="${esc(qs('/e/entries'))}">${esc(L(lang, 'قيود المصروفات', 'Expense entries'))} <b class="num">${expenses.length}</b></a></li>
        <li><a href="/t/${esc(tenant.slug)}/accounting/reports">${esc(L(lang, 'ميزان المراجعة والأرباح والخسائر', 'Trial balance and P&L'))}</a></li>
        <li><a href="/t/${esc(tenant.slug)}/e/products">${esc(L(lang, 'الأصناف والمخزون', 'Products and stock'))}</a></li>
        <li><a href="/t/${esc(tenant.slug)}/alerts">${esc(L(lang, 'تنبيهات المخزون', 'Stock alerts'))}</a></li>
      </div>`
    )}
    ${card(
      L(lang, 'عملاء متأخرون', 'Late customers') + ' · ' + money(lateAmount, tenant.currency, lang),
      lateInvoices.length
        ? `<div class="mini-list">${lateInvoices
            .slice(0, 8)
            .map((d) => {
              const p = (c.customers || []).find((x) => x.id === d.partner_id) || {}
              return `<li><a href="/t/${esc(tenant.slug)}/e/sales_invoices/${esc(d.id)}"><b class="mono">${esc(d.number)}</b> ${esc(p.name || '')}</a>
                <span class="num">${esc(money(d.remaining, tenant.currency, lang))}</span></li>`
            })
            .join('')}</div>`
        : `<div class="empty">${esc(L(lang, 'مفيش عملاء متأخرين أكتر من 30 يوم', 'No customer is more than 30 days late'))}</div>`
    )}
  </div>`

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'لوحة المدير', 'Manager dashboard'))}</h2>
      <div class="lead">${esc(L(lang, 'الشركة كلها', 'Whole company'))} · ${esc(fmtDate(from, lang))} — ${esc(fmtDate(to, lang))}</div></div>
  </div>
  <form method="get" class="listbar">
    <label class="field" style="margin:0"><span style="font-size:11.8px;color:var(--muted)">${esc(L(lang, 'من', 'From'))}</span>
      <input type="date" name="from" value="${esc(from)}"/></label>
    <label class="field" style="margin:0"><span style="font-size:11.8px;color:var(--muted)">${esc(L(lang, 'إلى', 'To'))}</span>
      <input type="date" name="to" value="${esc(to)}"/></label>
    <button class="btn" type="submit">${esc(L(lang, 'تحديث', 'Apply'))}</button>
    <a class="ghost-btn" href="?from=${esc(monthStart())}&to=${esc(today)}">${esc(L(lang, 'هذا الشهر', 'This month'))}</a>
    <a class="ghost-btn" href="?from=${esc(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10))}&to=${esc(today)}">${esc(L(lang, 'آخر 30 يوم', 'Last 30 days'))}</a>
  </form>
  ${cards}
  ${drill}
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

module.exports = { managerDashboard }
