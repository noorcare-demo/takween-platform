'use strict'
// Notification centre: one list of the things that need attention across sales,
// purchases and stock, each with a line of detail and a link to the document it
// is about. Read state is per notification key, so the same document can raise
// a new notification when its situation changes.
const { esc, card, badge, icon } = require('./ui')
const { fmtDate } = require('./i18n')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function daysBetween(a, b) {
  const d1 = new Date(String(a || today()) + 'T00:00:00Z').getTime()
  const d2 = new Date(String(b || today()) + 'T00:00:00Z').getTime()
  return Math.round((d2 - d1) / 86400000)
}

function reads(tenant) {
  tenant.collections.notification_reads = tenant.collections.notification_reads || {}
  return tenant.collections.notification_reads
}

// every notification the tenant currently has, newest trouble first
function build(tenant, lang) {
  const c = tenant.collections
  const slug = tenant.slug
  const out = []
  const push = (n) => out.push(n)
  const cur = tenant.currency || 'SAR'

  // 1) quotation follow-ups, late ones first
  const FU = require('./followups')
  // make sure the demo tenant's quotations exist before its follow-ups are seeded,
  // so the very first render after a restart already shows them
  try { require('./sales').ensureQuotations(tenant) } catch (e) { /* seeding is best effort */ }
  FU.ensureSeed(tenant)
  for (const { f, q } of FU.openList(tenant)) {
    const late = FU.isOverdue(f)
    const customer = (c.customers || []).find((x) => x.id === q.partner_id) || {}
    push({
      key: 'followup:' + f.id + ':' + (f.date || ''),
      title: L(lang, 'عرض سعر محتاج متابعة', 'Quotation needs follow-up'),
      detail: q.number + ' · ' + (customer.name || '') + ' · ' + fmtDate(f.date, lang) + (late ? ' · ' + L(lang, 'متأخرة', 'overdue') : ''),
      href: '/t/' + slug + '/sales/' + q.id,
      tone: late ? 'danger' : 'warn',
      order: late ? 0 : 3,
    })
  }

  // 2) purchase orders waiting for a receipt, late when the expected date passed
  const DEL = require('./receipts')
  for (const po of c.purchase_orders || []) {
    if (po.state !== 'purchase') continue
    const st = DEL.orderStatus(tenant, po)
    if (!(st.remaining > 0)) continue
    const due = po.expected_date || po.date || ''
    const late = due && daysBetween(due, today()) > 0
    const vendor = (c.suppliers || []).find((x) => x.id === po.partner_id) || {}
    push({
      key: 'po_receipt:' + po.id + ':' + st.remaining,
      title: L(lang, 'أمر شراء مستني استلام', 'Purchase order waiting for a receipt'),
      detail: po.number + ' · ' + (vendor.name || '') + ' · ' + L(lang, 'متبقي', 'remaining') + ' ' + st.remaining + (late ? ' · ' + L(lang, 'متأخر', 'late') : ''),
      href: '/t/' + slug + '/purchases/receipts/new?po=' + po.id,
      tone: late ? 'danger' : 'warn',
      order: late ? 1 : 4,
    })
  }

  // 3) invoices still unpaid after their terms
  for (const inv of c.sales_invoices || []) {
    if (['draft', 'cancel', 'cancelled'].includes(inv.status)) continue
    const remaining = Number(inv.remaining == null ? inv.base_total || inv.total || 0 : inv.remaining)
    if (!(remaining > 0.005)) continue
    const terms = (require('./sales').salesSettings(tenant).payment_terms || []).find((t) => t.code === inv.payment_terms)
    const days = terms ? Number(terms.days || 30) : 30
    const age = daysBetween(inv.date, today())
    if (age <= days) continue
    const customer = (c.customers || []).find((x) => x.id === inv.partner_id) || {}
    push({
      key: 'invoice_late:' + inv.id + ':' + Math.round(remaining),
      title: L(lang, 'فاتورة متأخرة السداد', 'Invoice overdue'),
      detail: inv.number + ' · ' + (customer.name || '') + ' · ' + L(lang, 'متبقي', 'remaining') + ' ' + remaining + ' ' + cur + ' · ' + age + ' ' + L(lang, 'يوم', 'days'),
      href: '/t/' + slug + '/e/sales_invoices/' + inv.id,
      tone: 'danger',
      order: 2,
    })
  }

  // 4) quotations about to expire
  for (const q of c.quotations || []) {
    if (!['draft', 'sent'].includes(q.state) || !q.validity_date) continue
    const left = daysBetween(today(), q.validity_date)
    if (left < 0 || left > 7) continue
    const customer = (c.customers || []).find((x) => x.id === q.partner_id) || {}
    push({
      key: 'quote_expiry:' + q.id + ':' + q.validity_date,
      title: L(lang, 'عرض سعر قرب ينتهي', 'Quotation expiring soon'),
      detail: q.number + ' · ' + (customer.name || '') + ' · ' + (left === 0 ? L(lang, 'بينتهي النهاردة', 'expires today') : L(lang, 'باقي', 'in') + ' ' + left + ' ' + L(lang, 'يوم', 'days')),
      href: '/t/' + slug + '/sales/' + q.id,
      tone: 'warn',
      order: 5,
    })
  }

  // 5) stock below the reorder level
  for (const p of c.products || []) {
    if (p.item_type === 'service') continue
    const level = Number(p.reorder_level || 0)
    if (!level) continue
    const stock = Number(p.stock || 0)
    if (stock > level) continue
    push({
      key: 'low_stock:' + p.id,
      title: L(lang, 'صنف تحت حد الطلب', 'Stock below reorder level'),
      detail: (p.name || '') + ' · ' + L(lang, 'المخزون', 'stock') + ' ' + stock + ' / ' + L(lang, 'حد الطلب', 'reorder') + ' ' + level,
      href: '/t/' + slug + '/e/products/' + p.id,
      tone: stock <= 0 ? 'danger' : 'warn',
      order: 6,
    })
  }

  out.sort((a, b) => a.order - b.order || String(a.title).localeCompare(String(b.title)))
  const r = reads(tenant)
  for (const n of out) n.read = !!r[n.key]
  return out
}

function unreadCount(tenant, lang) {
  return build(tenant, lang || 'ar').filter((n) => !n.read).length
}

function markRead(tenant, key) {
  reads(tenant)[key] = new Date().toISOString()
}

function markAllRead(tenant, lang) {
  const r = reads(tenant)
  for (const n of build(tenant, lang)) r[n.key] = new Date().toISOString()
}

// ── the page ──────────────────────────────────────────────────────────
function page(ctx, flash) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const list = build(tenant, lang)
  const unread = list.filter((n) => !n.read).length

  const rows = list.map((n) => `<tr${n.read ? '' : ' style="background:#f8fafc"'}>
    <td>${badge(n.tone === 'danger' ? L(lang, 'مهم', 'Important') : L(lang, 'تنبيه', 'Notice'), n.tone === 'danger' ? 'danger' : 'warn')}</td>
    <td><a href="${esc(n.href)}"><b>${esc(n.title)}</b></a>
      <div class="muted" style="font-size:12px">${esc(n.detail)}</div></td>
    <td><a class="ghost-btn" href="${esc(n.href)}">${esc(L(lang, 'فتح', 'Open'))}</a></td>
    <td>${n.read ? `<span class="muted">${esc(L(lang, 'مقروء', 'Read'))}</span>` : `<form method="post" action="/t/${slug}/notifications/${encodeURIComponent(n.key)}/read" style="display:inline"><button class="ghost-btn" type="submit">${esc(L(lang, 'تم', 'Mark read'))}</button></form>`}</td>
  </tr>`).join('')

  const body = `
  <div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'الإشعارات', 'Notifications'))}</h2>
        <div class="lead">${unread} ${esc(L(lang, 'غير مقروء', 'unread'))} · ${list.length} ${esc(L(lang, 'إجمالي', 'total'))}</div></div>
      <div class="toolbar">
        ${unread ? `<form method="post" action="/t/${slug}/notifications/read-all"><button class="ghost-btn" type="submit">${esc(L(lang, 'تحديد الكل كمقروء', 'Mark all read'))}</button></form>` : ''}
        <a class="ghost-btn" href="/t/${slug}">${esc(L(lang, 'الرئيسية', 'Home'))}</a>
      </div>
    </div>
  </div>
  ${flash ? `<div class="flash flash-ok">${esc(flash)}</div>` : ''}
  ${list.length ? `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>${esc(L(lang, 'النوع', 'Type'))}</th>
      <th>${esc(L(lang, 'التفاصيل', 'Details'))}</th>
      <th></th><th>${esc(L(lang, 'الحالة', 'Status'))}</th>
    </tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="empty">${esc(L(lang, 'مفيش إشعارات — كل حاجة تمام', 'Nothing needs attention'))}</div>`}`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'الإشعارات', 'Notifications'),
    active: 'dashboard',
    body: card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'الإشعارات', 'Notifications') },
    ],
  })
}

module.exports = { build, unreadCount, markRead, markAllRead, page }
