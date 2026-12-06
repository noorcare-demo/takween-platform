'use strict'
// Manager layer: financial limits, discount ceilings, approval levels, the
// approvals inbox, and the audit trail. Everything reads the same tenant
// collections the department screens write to, so nothing is duplicated.
const { esc, card, table, badge, kpi } = require('./ui')
const { money, fmtDate } = require('./i18n')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

const DEFAULT_LIMITS = {
  sales_invoices: { amount: 5000, discount: 10, credit: true, level: 'manager' },
  purchase_bills: { amount: 10000, discount: 5, level: 'manager' },
  sales_returns: { amount: 2000, discount: 0, level: 'manager' },
  purchase_returns: { amount: 2000, discount: 0, level: 'manager' },
  receipt_vouchers: { amount: 20000, level: 'manager' },
  payment_vouchers: { amount: 20000, level: 'manager' },
}

const DOC_LABEL = {
  sales_invoices: ['فواتير البيع', 'Sales invoices'],
  purchase_bills: ['فواتير الشراء', 'Purchase bills'],
  sales_returns: ['مرتجعات البيع', 'Sales returns'],
  purchase_returns: ['مرتجعات الشراء', 'Purchase returns'],
  receipt_vouchers: ['سندات القبض', 'Receipt vouchers'],
  payment_vouchers: ['سندات الصرف', 'Payment vouchers'],
}

function settingsOf(tenant) {
  if (!tenant.settings) tenant.settings = {}
  return tenant.settings
}

function limitsOf(tenant) {
  const s = settingsOf(tenant)
  if (!s.limits) s.limits = JSON.parse(JSON.stringify(DEFAULT_LIMITS))
  for (const k of Object.keys(DEFAULT_LIMITS)) {
    if (!s.limits[k]) s.limits[k] = Object.assign({}, DEFAULT_LIMITS[k])
  }
  return s.limits
}

function saveLimits(tenant, body) {
  const lim = limitsOf(tenant)
  for (const k of Object.keys(lim)) {
    const row = lim[k]
    const a = body['limit_' + k]
    const d = body['discount_' + k]
    if (a !== undefined && String(a).trim() !== '') row.amount = Number(a)
    if (d !== undefined && String(d).trim() !== '') row.discount = Number(d)
  }
  return lim
}

function partnerOf(tenant, entKey, rec) {
  const ent = (tenant.industryRef.entities || {})[entKey] || {}
  const coll = ent.partner === 'suppliers' ? 'suppliers' : 'customers'
  return (tenant.collections[coll] || []).find((p) => p.id === rec.partner_id) || null
}

// Credit already used by a customer: what is still outstanding on their posted
// and paid invoices, minus the document under review.
function creditUsed(tenant, customerId, exceptId) {
  let used = 0
  for (const inv of tenant.collections.sales_invoices || []) {
    if (inv.partner_id !== customerId) continue
    if (inv.id === exceptId) continue
    if (inv.status === 'draft' || inv.status === 'pending') continue
    if (inv.is_credit_note === 'yes') {
      used -= Number(inv.total || 0)
      continue
    }
    used += Number(inv.remaining != null ? inv.remaining : inv.total || 0)
  }
  return Math.round(used * 100) / 100
}

function fmt(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
}

// What about this document needs a manager?
function checkDoc(tenant, entKey, rec) {
  const lim = limitsOf(tenant)[entKey]
  const out = []
  if (!lim) return { reasons: out, needs: false }
  const cur = rec.currency || tenant.currency || 'SAR'
  const total = Number(rec.total || 0)
  if (Number(lim.amount) > 0 && total > Number(lim.amount)) {
    out.push({
      code: 'amount',
      ar: 'قيمة المستند ' + fmt(total) + ' ' + cur + ' أعلى من حد الاعتماد ' + fmt(lim.amount) + ' ' + cur,
      en: 'Document value ' + fmt(total) + ' ' + cur + ' is above the approval limit of ' + fmt(lim.amount) + ' ' + cur,
    })
  }
  let maxDisc = 0
  for (const l of rec.lines || []) maxDisc = Math.max(maxDisc, Number(l.discount_pct || 0))
  if (Number(lim.discount) > 0 && maxDisc > Number(lim.discount)) {
    out.push({
      code: 'discount',
      ar: 'خصم ' + fmt(maxDisc) + '% أعلى من سقف الخصم ' + fmt(lim.discount) + '%',
      en: 'Discount of ' + fmt(maxDisc) + '% is above the ' + fmt(lim.discount) + '% ceiling',
    })
  }
  if (entKey === 'sales_invoices' && lim.credit !== false && rec.is_credit_note !== 'yes') {
    const cust = partnerOf(tenant, entKey, rec)
    const cap = Number((cust && cust.credit_limit) || 0)
    if (cust && cap > 0) {
      const used = creditUsed(tenant, cust.id, rec.id)
      if (used + total > cap) {
        out.push({
          code: 'credit',
          ar: 'يتجاوز حد الائتمان: المستحق ' + fmt(used) + ' + الفاتورة ' + fmt(total) + ' مقابل حد ' + fmt(cap) + ' ' + cur,
          en: 'Over the credit limit: outstanding ' + fmt(used) + ' + this invoice ' + fmt(total) + ' against a limit of ' + fmt(cap) + ' ' + cur,
        })
      }
    }
  }
  return { reasons: out, needs: out.length > 0, level: lim.level || 'manager' }
}

function reasonText(rec, lang) {
  const arr = rec.approval_reasons || []
  if (!arr.length) return ''
  return arr.map((r) => (typeof r === 'string' ? r : lang === 'en' ? r.en : r.ar)).join(' · ')
}

// Every document waiting on the manager, across the departments.
function pending(tenant) {
  const rows = []
  const ind = tenant.industryRef || { entities: {} }
  for (const key of Object.keys(DOC_LABEL)) {
    if (!ind.entities[key]) continue
    for (const rec of tenant.collections[key] || []) {
      const flagged = rec.approval_state === 'pending' || rec.status === 'pending'
      if (!flagged) continue
      if (rec.approval_state === 'approved' || rec.approval_state === 'rejected') continue
      const reasons = (rec.approval_reasons || []).length ? rec.approval_reasons : checkDoc(tenant, key, rec).reasons
      const partner = partnerOf(tenant, key, rec)
      rows.push({ entKey: key, rec, reasons, partner })
    }
  }
  rows.sort((a, b) => String(b.rec.date || '').localeCompare(String(a.rec.date || '')))
  return rows
}

// ── audit trail ──────────────────────────────────────────────────────────────
function audit(tenant, entry) {
  const coll = tenant.collections.audit || (tenant.collections.audit = [])
  coll.unshift({
    id: 'aud-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    at: new Date().toISOString(),
    by: entry.by || '',
    role: entry.role || '',
    action: entry.action || '',
    model: entry.model || '',
    resId: entry.resId || '',
    ref: entry.ref || '',
    note: entry.note || '',
  })
  if (coll.length > 4000) coll.length = 4000
  return coll[0]
}

function auditFor(tenant, model, resId) {
  return (tenant.collections.audit || []).filter((a) => a.model === model && a.resId === resId)
}

// ── approvals inbox page ─────────────────────────────────────────────────────
function approvalsPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const rows = pending(tenant)
  const lim = limitsOf(tenant)
  const cur = tenant.currency || 'SAR'
  const items = rows
    .map(({ entKey, rec, reasons, partner }) => {
      const label = DOC_LABEL[entKey] || [entKey, entKey]
      return `<div class="appr-row">
        <div class="appr-main">
          <div class="appr-title"><b class="mono">${esc(rec.number || '')}</b>
            ${badge(lang === 'en' ? label[1] : label[0], 'gray')}
            ${rec.status === 'pending' ? badge(L(lang, 'بانتظار الاعتماد', 'Pending'), 'warn') : badge(L(lang, 'مسودة', 'Draft'), 'gray')}
          </div>
          <div class="appr-sub">${esc(partner ? partner.name : '')} · ${esc(fmtDate(rec.date, lang))} · <b class="num">${esc(money(rec.total, rec.currency || cur, lang))}</b></div>
          <div class="appr-why">${reasons
            .map((r) => `<span class="why">${esc(typeof r === 'string' ? r : lang === 'en' ? r.en : r.ar)}</span>`)
            .join('')}</div>
          <div class="muted" style="font-size:11.5px;margin-top:4px">${esc(L(lang, 'طلبها', 'Requested by'))}: ${esc(rec.requested_by || '—')}</div>
        </div>
        <div class="appr-actions">
          <form method="post" action="/t/${esc(tenant.slug)}/approvals/${esc(entKey)}/${esc(rec.id)}/approve" class="inline">
            <button class="btn btn-sm" type="submit">${esc(L(lang, 'اعتماد وترحيل', 'Approve & post'))}</button></form>
          <form method="post" action="/t/${esc(tenant.slug)}/approvals/${esc(entKey)}/${esc(rec.id)}/reject" class="inline">
            <button class="ghost-btn" type="submit">${esc(L(lang, 'رفض', 'Reject'))}</button></form>
          <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(rec.id)}">${esc(t('edit'))}</a>
        </div>
      </div>`
    })
    .join('')
  const limRows = Object.keys(lim).map((k) => {
    const label = DOC_LABEL[k] || [k, k]
    return `<tr>
      <td><b>${esc(lang === 'en' ? label[1] : label[0])}</b></td>
      <td><input name="limit_${esc(k)}" type="number" step="100" value="${esc(String(lim[k].amount || 0))}" style="width:120px"/></td>
      <td><input name="discount_${esc(k)}" type="number" step="1" value="${esc(String(lim[k].discount || 0))}" style="width:80px"/></td>
      <td>${esc(L(lang, 'مدير النشاط', 'Activity manager'))}</td>
    </tr>`
  })
  const limitsCard = card(
    L(lang, 'الحدود والصلاحيات', 'Limits and approval levels'),
    `<form method="post" action="/t/${esc(tenant.slug)}/approvals/limits">
      <div class="table-wrap"><table class="table"><thead><tr>
        <th>${esc(L(lang, 'العملية', 'Operation'))}</th>
        <th>${esc(L(lang, 'حد الاعتماد', 'Approval limit'))} (${esc(cur)})</th>
        <th>${esc(L(lang, 'سقف الخصم', 'Discount ceiling'))} %</th>
        <th>${esc(L(lang, 'مستوى الاعتماد', 'Approval level'))}</th>
      </tr></thead><tbody>${limRows.join('')}</tbody></table></div>
      <div class="form-actions" style="padding:12px 0 0"><button class="btn" type="submit">${esc(t('save'))}</button></div>
    </form>`
  )
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'صندوق الموافقات', 'Approvals inbox'))}</h2>
      <div class="lead">${rows.length} ${esc(L(lang, 'مستند محتاج قرارك', 'documents need your decision'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/audit">${esc(L(lang, 'سجل التدقيق', 'Audit log'))}</a></div>
  </div>
  <div class="grid grid-3" style="margin-bottom:16px">
    ${kpi(L(lang, 'بانتظار قرارك', 'Waiting on you'), String(rows.length))}
    ${kpi(L(lang, 'قيمة المستندات', 'Value in the queue'), money(rows.reduce((s, r) => s + Number(r.rec.total || 0), 0), cur, lang))}
    ${kpi(L(lang, 'حد الاعتماد الافتراضي', 'Default approval limit'), money(lim.sales_invoices.amount, cur, lang), L(lang, 'فواتير البيع', 'Sales invoices'))}
  </div>
  ${items ? `<div class="card"><div class="card-body" style="padding:6px 0">${items}</div></div>` : card(null, `<div class="empty">${esc(L(lang, 'مفيش حاجة مستنية قرارك دلوقتي', 'Nothing waiting on you right now'))}</div>`)}
  <div style="margin-top:16px">${limitsCard}</div>`
  return require('./pages-tenant').tenantPage(ctx, { title: L(lang, 'الموافقات', 'Approvals'), active: 'approvals', body, flash })
}

module.exports = {
  DEFAULT_LIMITS,
  DOC_LABEL,
  limitsOf,
  saveLimits,
  creditUsed,
  checkDoc,
  reasonText,
  pending,
  audit,
  auditFor,
  approvalsPage,
}
