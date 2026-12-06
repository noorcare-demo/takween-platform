'use strict'
// Quotation follow-ups: a date, a note and an owner on a quotation, with a page
// that shows everything still open and marks the overdue ones. A follow-up
// closes itself when the quotation becomes a sale or gets cancelled.
const { esc, card, badge, icon } = require('./ui')
const { money, fmtDate } = require('./i18n')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function all(tenant) {
  const c = tenant.collections
  c.quotation_followups = c.quotation_followups || []
  return c.quotation_followups
}

function quotationOf(tenant, id) {
  return (tenant.collections.quotations || []).find((q) => q.id === id) || null
}

function openOf(tenant, quotationId) {
  return all(tenant).filter((f) => f.quotation_id === quotationId && f.status === 'open')
}

function isOverdue(f) {
  return f.status === 'open' && String(f.date || '') < today()
}

// open follow-ups, oldest first, with the quotation they belong to
function openList(tenant) {
  return all(tenant)
    .filter((f) => f.status === 'open')
    .map((f) => ({ f, q: quotationOf(tenant, f.quotation_id) }))
    .filter((x) => x.q && x.q.state !== 'cancel')
    .sort((a, b) => String(a.f.date || '').localeCompare(String(b.f.date || '')))
}

function openCount(tenant) {
  return openList(tenant).length
}

function overdueCount(tenant) {
  return openList(tenant).filter((x) => isOverdue(x.f)).length
}

// add or update the follow-up for a quotation
function saveFollowup(tenant, quotationId, body) {
  const q = quotationOf(tenant, quotationId)
  if (!q) return null
  const list = all(tenant)
  let f = list.find((x) => x.quotation_id === quotationId && x.status === 'open')
  if (!f) {
    f = { id: uid('fu'), quotation_id: quotationId, status: 'open', created_at: new Date().toISOString() }
    list.push(f)
  }
  f.date = body.followup_date || today()
  f.note = String(body.followup_note || '').trim()
  f.owner = String(body.followup_owner || '').trim()
  return f
}

function closeFollowup(tenant, id) {
  const f = all(tenant).find((x) => x.id === id)
  if (!f) return null
  f.status = 'done'
  f.done_at = new Date().toISOString()
  return f
}

// a quotation that becomes a sale or is cancelled no longer needs chasing
function closeForQuotation(tenant, quotationId) {
  for (const f of all(tenant)) {
    if (f.quotation_id === quotationId && f.status === 'open') {
      f.status = 'done'
      f.done_at = new Date().toISOString()
      f.closed_by = 'quotation'
    }
  }
}

// a fresh demo tenant starts with two follow-ups: one late, one still ahead
function ensureSeed(tenant) {
  const c = tenant.collections
  c.quotation_followups = c.quotation_followups || []
  if (c.quotation_followups.length) return
  const chasing = (c.quotations || []).filter((q) => ['draft', 'sent'].includes(q.state))
  if (!chasing.length) return
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
  saveFollowup(tenant, chasing[0].id, { followup_date: day(-2), followup_note: 'اتصل بالعميل يأكد العرض', followup_owner: chasing[0].salesperson || '' })
  if (chasing[1]) saveFollowup(tenant, chasing[1].id, { followup_date: day(3), followup_note: 'مستني أمر الشراء', followup_owner: chasing[1].salesperson || '' })
}

// ── the follow-ups page ───────────────────────────────────────────────
function listPage(ctx, flash) {
  const { tenant, lang } = ctx
  ensureSeed(tenant)
  const slug = tenant.slug
  const rows = openList(tenant)
  const overdue = rows.filter((x) => isOverdue(x.f)).length

  const body = `
  <div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'المبيعات · المتابعات', 'Sales · follow-ups'))}</h2>
        <div class="lead">${rows.length} ${esc(L(lang, 'متابعة مفتوحة', 'open follow-ups'))}${overdue ? ' · ' + esc(overdue) + ' ' + esc(L(lang, 'متأخرة', 'overdue')) : ''}</div></div>
      <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/sales">${esc(L(lang, 'عروض الأسعار', 'Quotations'))}</a></div>
    </div>
  </div>
  ${flash ? `<div class="flash flash-ok">${esc(flash)}</div>` : ''}
  ${rows.length ? `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>${esc(L(lang, 'تاريخ المتابعة', 'Follow-up date'))}</th>
      <th>${esc(L(lang, 'عرض السعر', 'Quotation'))}</th>
      <th>${esc(L(lang, 'العميل', 'Customer'))}</th>
      <th>${esc(L(lang, 'الملاحظة', 'Note'))}</th>
      <th>${esc(L(lang, 'المسؤول', 'Owner'))}</th>
      <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
      <th></th>
    </tr></thead>
    <tbody>${rows.map(({ f, q }) => {
      const late = isOverdue(f)
      const customer = (tenant.collections.customers || []).find((c) => c.id === q.partner_id) || {}
      return `<tr${late ? ' style="background:#fff7ed"' : ''}>
        <td class="${late ? 'num' : ''}"${late ? ' style="color:#b91c1c;font-weight:700"' : ''}>${esc(fmtDate(f.date, lang))}</td>
        <td><a class="mono" href="/t/${slug}/sales/${esc(q.id)}"><b>${esc(q.number)}</b></a></td>
        <td>${esc(customer.name || '')}</td>
        <td>${esc(f.note || '—')}</td>
        <td>${esc(f.owner || '—')}</td>
        <td>${badge(late ? L(lang, 'متأخرة', 'Overdue') : L(lang, 'مفتوحة', 'Open'), late ? 'danger' : 'warn')}</td>
        <td><form method="post" action="/t/${slug}/sales/followups/${esc(f.id)}/done" style="display:inline">
          <button class="ghost-btn" type="submit">${esc(L(lang, 'تم', 'Done'))}</button></form></td>
      </tr>`
    }).join('')}</tbody>
  </table></div>` : `<div class="empty">${esc(L(lang, 'مفيش متابعات مفتوحة', 'No open follow-ups'))}</div>`}`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'المتابعات', 'Follow-ups'),
    active: 'sales',
    body: card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'المتابعات', 'Follow-ups') },
    ],
  })
}

module.exports = { ensureSeed, all, openOf, openList, openCount, overdueCount, saveFollowup, closeFollowup, closeForQuotation, isOverdue, listPage }
