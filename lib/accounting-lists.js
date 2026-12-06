'use strict'
// Odoo-shaped accounting lists: payments, vouchers and journal entries.
// One page, a document-type selector on top, a filter toolbar, and a totals line pinned to the list.
const { money, fmtDate } = require('./i18n')
const { esc, badge } = require('./ui')
function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

const KINDS = [
  { key: 'vendor', ar: 'مدفوعات الموردين', en: 'Vendor payments', coll: 'payment_vouchers', party: 'suppliers', entity: 'payment_vouchers', journal: 'BNK1' },
  { key: 'customer', ar: 'مدفوعات العملاء', en: 'Customer payments', coll: 'receipt_vouchers', party: 'customers', entity: 'receipt_vouchers', journal: 'BNK1' },
  { key: 'receipts', ar: 'سندات القبض', en: 'Receipt vouchers', coll: 'receipt_vouchers', party: 'customers', entity: 'receipt_vouchers', journal: 'CSH1' },
  { key: 'payments', ar: 'سندات الصرف', en: 'Payment vouchers', coll: 'payment_vouchers', party: 'suppliers', entity: 'payment_vouchers', journal: 'CSH1' },
  { key: 'journal', ar: 'قيود اليومية', en: 'Journal entries', coll: 'journal', party: null, entity: null, journal: 'MISC' },
]

const STATE = {
  draft: ['مسودة', 'Draft', 'gray'],
  pending: ['بانتظار الاعتماد', 'To approve', 'warn'],
  posted: ['تم النشر', 'Posted', 'brand'],
  paid: ['مدفوع', 'Paid', 'ok'],
  partial: ['مدفوع جزئيًا', 'Partially paid', 'warn'],
  cancelled: ['ملغي', 'Cancelled', 'danger'],
  reversed: ['مرتجع', 'Reversed', 'warn'],
}

function statePill(status, lang) {
  const s = STATE[status] || STATE.draft
  return badge(lang === 'en' ? s[1] : s[0], s[2])
}

function journalFor(kind, method) {
  if (kind === 'journal') return 'MISC'
  if (kind === 'receipts') return 'CSH1'
  if (kind === 'payments') return 'CSH1'
  return method === 'cash' ? 'CSH1' : 'BNK1'
}

function methodLabel(method, lang) {
  const m = { cash: ['نقدي', 'Cash'], bank: ['تحويل بنكي', 'Bank transfer'], wallet: ['محفظة', 'Wallet'], cheque: ['شيك', 'Cheque'] }
  const v = m[method] || ['—', '—']
  return lang === 'en' ? v[1] : v[0]
}

function listRows(tenant, kind, partyColl) {
  if (kind === 'journal') {
    return (tenant.collections.journal || []).map((e) => {
      const debit = (e.lines || []).reduce((s, l) => s + Number(l.debit || 0), 0)
      return {
        id: e.id,
        number: e.number || '',
        date: e.date,
        journal: 'MISC',
        method: '',
        party: e.memo || '',
        amount: debit,
        currency: tenant.currency,
        base: debit,
        city: '',
        status: 'posted',
        href: '',
      }
    })
  }
  return (tenant.collections[KINDS.find((k) => k.key === kind).coll] || []).map((v) => {
    const p = (tenant.collections[partyColl] || []).find((x) => x.id === v.partner_id) || {}
    const amount = Number(v.total || v.net || v.subtotal || 0)
    return {
      id: v.id,
      number: v.number || '',
      date: v.date,
      journal: journalFor(kind, v.method),
      method: v.method,
      party: p.name || '',
      amount,
      currency: v.currency || tenant.currency,
      base: amount,
      city: p.city || '',
      status: v.status || 'draft',
      href: '/t/' + tenant.slug + '/e/' + KINDS.find((k) => k.key === kind).entity + '/' + v.id,
    }
  })
}

function accountingListPage(ctx, kindKey, params) {
  const { tenant, lang, t } = ctx
  const kind = KINDS.find((k) => k.key === kindKey) || KINDS[0]
  const q = String(params.q || '').trim().toLowerCase()
  const fStatus = params.status || ''
  const groupBy = params.group || ''
  const page = Math.max(1, Number(params.page || 1))
  const perPage = 25
  const all = listRows(tenant, kind.key, kind.party)
  const filtered = all.filter((r) => {
    if (fStatus && r.status !== fStatus) return false
    if (!q) return true
    return (r.number + ' ' + r.party + ' ' + r.city).toLowerCase().includes(q)
  })
  filtered.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.number).localeCompare(String(a.number)))
  const total = filtered.reduce((s, r) => s + Number(r.base || 0), 0)
  const pages = Math.max(1, Math.ceil(filtered.length / perPage))
  const slice = filtered.slice((page - 1) * perPage, page * perPage)

  const base = '/t/' + tenant.slug + '/accounting/list/' + kind.key
  const qs = (extra) => {
    const p = new URLSearchParams()
    if (q) p.set('q', params.q)
    if (fStatus) p.set('status', fStatus)
    if (groupBy) p.set('group', groupBy)
    for (const [k, v] of Object.entries(extra || {})) if (v) p.set(k, v)
    const s = p.toString()
    return base + (s ? '?' + s : '')
  }

  const typeSelect = `<form method="get" action="/t/${esc(tenant.slug)}/accounting/list/${esc(kind.key)}" class="odoc-bar-form">
    <select name="kind" onchange="location.href='/t/${esc(tenant.slug)}/accounting/list/'+this.value">
      ${KINDS.map((k) => `<option value="${esc(k.key)}"${k.key === kind.key ? ' selected' : ''}>${esc(lang === 'en' ? k.en : k.ar)}</option>`).join('')}
    </select>
  </form>`

  const rowsHtml = slice
    .map(
      (r) => `<tr${r.href ? ` data-href="${esc(r.href)}" class="row-link"` : ''}>
      <td>${esc(fmtDate(r.date, lang))}</td>
      <td><b class="mono">${esc(r.number)}</b></td>
      <td><span class="jbadge">${esc(r.journal)}</span></td>
      <td>${esc(r.method ? methodLabel(r.method, lang) : '—')}</td>
      <td class="wrap">${esc(r.party || '—')}</td>
      <td class="end"><span class="num">${esc(money(r.amount, r.currency, lang))}</span></td>
      <td class="end"><b class="num">${esc(money(r.base, tenant.currency, lang))}</b></td>
      <td>${esc(r.city || '—')}</td>
      <td>${statePill(r.status, lang)}</td>
    </tr>`
    )
    .join('')

  const grouped = groupBy
    ? (() => {
        const groups = new Map()
        for (const r of filtered) {
          const key = groupBy === 'status' ? (STATE[r.status] ? (lang === 'en' ? STATE[r.status][1] : STATE[r.status][0]) : r.status) : r.journal
          if (!groups.has(key)) groups.set(key, { sum: 0, n: 0 })
          const g = groups.get(key)
          g.sum += Number(r.base || 0)
          g.n += 1
        }
        return `<div class="chips" style="margin-bottom:12px">${[...groups.entries()]
          .map(([k, g]) => `<span class="chip on">${esc(k)} · ${g.n} · ${esc(money(g.sum, tenant.currency, lang))}</span>`)
          .join('')}</div>`
      })()
    : ''

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'المحاسبة', 'Accounting'))}</h2>
      <div class="lead">${esc(lang === 'en' ? kind.en : kind.ar)} · ${filtered.length} ${esc(L(lang, 'مستند', 'documents'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting">${esc(L(lang, 'لوحة المحاسبة', 'Accounting home'))}</a>
    </div>
  </div>
  <div class="odoc-bar">
    ${typeSelect}
    ${kind.entity ? `<a class="btn" href="/t/${esc(tenant.slug)}/e/${esc(kind.entity)}/new">${esc(L(lang, 'جديد', 'New'))}</a>` : ''}
  </div>
  <form method="get" action="${esc(base)}" class="listbar">
    <input class="search-input" name="q" value="${esc(params.q || '')}" placeholder="${esc(L(lang, 'بحث برقم المستند أو الطرف', 'Search by number or party'))}"/>
    <select name="status">
      <option value="">${esc(L(lang, 'كل الحالات', 'All states'))}</option>
      ${Object.keys(STATE).map((s) => `<option value="${esc(s)}"${fStatus === s ? ' selected' : ''}>${esc(lang === 'en' ? STATE[s][1] : STATE[s][0])}</option>`).join('')}
    </select>
    <select name="group">
      <option value="">${esc(L(lang, 'بدون تجميع', 'No grouping'))}</option>
      <option value="status"${groupBy === 'status' ? ' selected' : ''}>${esc(L(lang, 'تجميع بالحالة', 'Group by state'))}</option>
      <option value="journal"${groupBy === 'journal' ? ' selected' : ''}>${esc(L(lang, 'تجميع بدفتر اليومية', 'Group by journal'))}</option>
    </select>
    <button class="ghost-btn" type="submit">${esc(L(lang, 'تصفية', 'Filter'))}</button>
    <div class="pager">
      <a class="icon-btn${page <= 1 ? ' is-off' : ''}" href="${esc(qs({ page: page - 1 }))}">‹</a>
      <span>${page} / ${pages}</span>
      <a class="icon-btn${page >= pages ? ' is-off' : ''}" href="${esc(qs({ page: page + 1 }))}">›</a>
    </div>
  </form>
  ${grouped}
  <div class="card" style="overflow:visible">
    <div class="table-wrap">
      <table class="table olist">
        <thead><tr>
          <th>${esc(L(lang, 'التاريخ', 'Date'))}</th>
          <th>${esc(L(lang, 'عدد', 'Number'))}</th>
          <th>${esc(L(lang, 'دفتر اليومية', 'Journal'))}</th>
          <th>${esc(L(lang, 'طريقة الدفع', 'Payment method'))}</th>
          <th>${esc(kind.key === 'journal' ? L(lang, 'البيان', 'Label') : L(lang, kind.key === 'customer' || kind.key === 'receipts' ? 'العميل' : 'المورد', kind.key === 'customer' || kind.key === 'receipts' ? 'Customer' : 'Vendor'))}</th>
          <th class="end">${esc(L(lang, 'المبلغ بالعملة', 'Amount in currency'))}</th>
          <th class="end">${esc(L(lang, 'المبلغ', 'Amount'))}</th>
          <th>${esc(L(lang, 'المحافظة', 'Governorate'))}</th>
          <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
        </tr></thead>
        <tbody>${rowsHtml || `<tr><td colspan="9"><div class="empty">${esc(t('noRecords'))}</div></td></tr>`}</tbody>
        <tfoot><tr class="olist-total">
          <td colspan="5">${esc(L(lang, 'الإجمالي', 'Total'))} · ${filtered.length}</td>
          <td class="end"><b class="num">${esc(money(total, tenant.currency, lang))}</b></td>
          <td class="end"><b class="num">${esc(money(total, tenant.currency, lang))}</b></td>
          <td colspan="2"></td>
        </tr></tfoot>
      </table>
    </div>
  </div>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: lang === 'en' ? kind.en : kind.ar,
    active: 'accounting',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + tenant.slug + '/accounting' },
      { label: lang === 'en' ? kind.en : kind.ar },
    ],
  })
}

module.exports = { accountingListPage, KINDS }
