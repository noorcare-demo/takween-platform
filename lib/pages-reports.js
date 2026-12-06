'use strict'
const { esc, icon, card, table, kpi } = require('./ui')
const { money, fmtDate } = require('./i18n')
function rb(tenant) {
  if (tenant.activity === 'clinic' || tenant.activity === 'clinic-single') return require('./reports-clinic')
  if (tenant.activity === 'manufacturing') return require('./reports-factory')
  return require('./reports')
}
const { baseCurrency } = require('./trading')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function page(ctx, opts) {
  return require('./pages-tenant').tenantPage(ctx, opts)
}

function fmtNum(v) {
  if (v == null || v === '') return ''
  const n = Number(v)
  if (!isFinite(n)) return String(v)
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function monthStart() {
  return new Date().toISOString().slice(0, 8) + '01'
}

function today() {
  return new Date().toISOString().slice(0, 10)
}


// ── filters: customer / supplier / product / account / warehouse / period ──
function filterOptions(tenant) {
  const c = tenant.collections
  return {
    customers: (c.customers || []).map((x) => ({ id: x.id, name: x.name || x.number || '' })),
    suppliers: (c.suppliers || []).map((x) => ({ id: x.id, name: x.name || x.number || '' })),
    products: (c.products || []).map((x) => ({ id: x.id, name: x.name || x.en || '' })),
    accounts: (c.accounts || []).map((x) => ({ id: x.id, name: (x.code ? x.code + ' · ' : '') + (x.ar || x.en || '') })),
    warehouses: (c.warehouses || []).map((x) => ({ id: x.id, name: x.name || '' })),
  }
}

function filterBar(ctx, type, from, to, filters) {
  const { tenant, lang } = ctx
  const f = filters || {}
  const o = filterOptions(tenant)
  const sel = (name, label, list) =>
    `<label class="flt"><span>${esc(label)}</span><select name="${name}">
      <option value="">${esc(L(lang, 'الكل', 'All'))}</option>
      ${list
        .map((x) => `<option value="${esc(x.id)}"${f[name] === x.id ? ' selected' : ''}>${esc(x.name)}</option>`)
        .join('')}
    </select></label>`
  return `<form method="get" action="/t/${esc(tenant.slug)}/reports/view" class="listbar no-print" style="margin-bottom:14px">
    <input type="hidden" name="type" value="${esc(type)}"/>
    ${sel('partner', L(lang, 'العميل / المورد', 'Customer / supplier'), o.customers.concat(o.suppliers))}
    ${sel('product', L(lang, 'الصنف', 'Product'), o.products)}
    ${sel('account', L(lang, 'الحساب', 'Account'), o.accounts)}
    ${sel('warehouse', L(lang, 'المستودع', 'Warehouse'), o.warehouses)}
    <label class="flt"><span>${esc(L(lang, 'من', 'From'))}</span><input type="date" name="from" value="${esc(from || '')}"/></label>
    <label class="flt"><span>${esc(L(lang, 'إلى', 'To'))}</span><input type="date" name="to" value="${esc(to || '')}"/></label>
    <button class="btn" type="submit">${esc(L(lang, 'تطبيق الفلاتر', 'Apply filters'))}</button>
    <a class="ghost-btn" href="/t/${esc(tenant.slug)}/reports/view?type=${esc(type)}">${esc(L(lang, 'مسح', 'Clear'))}</a>
  </form>`
}

// the chosen filters stay visible above the report, on screen and in the PDF
function filterChips(ctx, rep, from, to) {
  const { lang } = ctx
  const f = (rep && rep.filters) || {}
  const chips = []
  if (f.partner) chips.push(L(lang, 'الطرف', 'Party') + ': ' + f.partner)
  if (f.product) chips.push(L(lang, 'الصنف', 'Product') + ': ' + f.product)
  if (f.account) chips.push(L(lang, 'الحساب', 'Account') + ': ' + f.account)
  if (f.warehouse) chips.push(L(lang, 'المستودع', 'Warehouse') + ': ' + f.warehouse)
  chips.push(L(lang, 'الفترة', 'Period') + ': ' + (from || '—') + ' → ' + (to || '—'))
  return `<div class="flt-chips">${chips.map((c) => `<span class="flt-chip">${esc(c)}</span>`).join('')}</div>`
}

// document numbers become links that open the document itself
function docIndex(tenant) {
  const map = {}
  const c = tenant.collections
  const add = (list, base) => {
    for (const r of list || []) if (r.number) map[String(r.number)] = base + '/' + r.id
  }
  add(c.sales_invoices, '/t/' + tenant.slug + '/e/sales_invoices')
  add(c.purchase_bills, '/t/' + tenant.slug + '/e/purchase_bills')
  add(c.sales_returns, '/t/' + tenant.slug + '/e/sales_returns')
  add(c.purchase_returns, '/t/' + tenant.slug + '/e/purchase_returns')
  add(c.receipt_vouchers, '/t/' + tenant.slug + '/e/receipt_vouchers')
  add(c.payment_vouchers, '/t/' + tenant.slug + '/e/payment_vouchers')
  return map
}

function reportsHome(ctx, flash) {
  const { tenant, lang } = ctx
  const qs = '&from=' + monthStart() + '&to=' + today()
  const cards = rb(tenant).TYPES.map(
    (t) => `<a class="act-card" href="/t/${esc(tenant.slug)}/reports/view?type=${esc(t.key)}${qs}">
      <div class="act-ico" style="background:#0e7490">${icon('reports')}</div>
      <h3>${esc(lang === 'en' ? t.en : t.ar)}</h3>
      <p>${esc(L(lang, 'PDF + Excel', 'PDF + Excel'))}</p>
    </a>`
  ).join('')
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'التقارير', 'Reports'))}</h2>
    <div class="lead">${esc(L(lang, 'كل تقرير بتفصيل كامل وتصدير PDF و Excel', 'Every report in full detail, exportable to PDF and Excel'))}</div></div></div>
  <form method="get" action="/t/${esc(tenant.slug)}/reports/view" class="card"><div class="card-body">
    <div class="form-grid">
      <div class="field"><label>${esc(L(lang, 'نوع التقرير', 'Report type'))}</label>
        <select name="type">${rb(tenant).TYPES.map((t) => `<option value="${esc(t.key)}">${esc(lang === 'en' ? t.en : t.ar)}</option>`).join('')}</select></div>
      <div class="field"><label>${esc(L(lang, 'من تاريخ', 'From'))}</label><input type="date" name="from" value="${monthStart()}"/></div>
      <div class="field"><label>${esc(L(lang, 'إلى تاريخ', 'To'))}</label><input type="date" name="to" value="${today()}"/></div>
      <div class="field"><label>&nbsp;</label><button class="btn" type="submit">${esc(L(lang, 'اعرض التقرير', 'Run report'))}</button></div>
    </div>
  </div></form>
  <div class="act-grid">${cards}</div>`
  return page(ctx, { title: L(lang, 'التقارير', 'Reports'), active: 'reports', body, flash })
}

// Aging reads customer by customer: every open invoice on its own line with the
// days it has been open and its bucket, and the customer's total under them.
function agingTable(tenant, lang, rep, docs, cur) {
  const slug = tenant.slug
  const blocks = rep.groups
    .map((g) => {
      const lines = g.rows
        .map((r) => `<tr>
          <td>${docs[String(r.doc)] ? `<a class="mono" href="${esc(docs[String(r.doc)])}"><b>${esc(r.doc)}</b></a>` : esc(r.doc)}</td>
          <td>${esc(r.date)}</td>
          <td class="end"><span class="num">${esc(fmtNum(r.days))}</span></td>
          <td>${esc(r.bucket)}</td>
          <td class="end"><span class="num">${esc(money(r.amount, cur, lang))}</span></td>
        </tr>`)
        .join('')
      return `<div class="card" style="margin-bottom:12px">
        <div class="card-head"><h2>${esc(g.partner)}</h2>
          <span class="muted">${esc(L(lang, 'إجمالي', 'Total'))}: <b class="num">${esc(money(g.total, cur, lang))}</b></span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(L(lang, 'الفاتورة', 'Invoice'))}</th>
            <th>${esc(L(lang, 'التاريخ', 'Date'))}</th>
            <th class="end">${esc(L(lang, 'الأيام', 'Days'))}</th>
            <th>${esc(L(lang, 'الشريحة', 'Bucket'))}</th>
            <th class="end">${esc(L(lang, 'المتبقي', 'Outstanding'))}</th>
          </tr></thead>
          <tbody>${lines}</tbody>
          <tfoot><tr>
            <td colspan="4"><b>${esc(L(lang, 'إجمالي العميل', 'Customer total'))}</b> · ${esc(L(lang, '٠-٣٠', '0-30'))} ${esc(fmtNum(g.b30))} · ${esc(L(lang, '٣١-٦٠', '31-60'))} ${esc(fmtNum(g.b60))} · ${esc(L(lang, '٦١-٩٠', '61-90'))} ${esc(fmtNum(g.b90))} · ${esc(L(lang, '+٩٠', '90+'))} ${esc(fmtNum(g.over))}</td>
            <td class="end"><b class="num">${esc(money(g.total, cur, lang))}</b></td>
          </tr></tfoot>
        </table></div></div>`
    })
    .join('')
  void slug
  return blocks || `<div class="empty">${esc(L(lang, 'لا توجد أرصدة مفتوحة', 'Nothing outstanding'))}</div>`
}

function reportPage(ctx, type, from, to, filters) {
  const { tenant, lang } = ctx
  const cur = baseCurrency(tenant)
  const rep = rb(tenant).build(tenant, type, { from, to, ...(filters || {}) })
  const docs = docIndex(tenant)
  const cols = rep.columns.map(([key, ar, en, num]) => ({
    label: lang === 'en' ? en : ar,
    cls: num ? 'end' : '',
    render: (r) => {
      const v = r[key]
      if (num) return `<span class="num">${esc(fmtNum(v))}</span>`
      if (key === 'doc' && docs[String(v)]) return `<a class="mono" href="${esc(docs[String(v)])}"><b>${esc(v)}</b></a>`
      return esc(v == null ? '' : v)
    },
  }))
  const fq = Object.keys(filters || {})
    .filter((k) => filters[k])
    .map((k) => '&' + k + '=' + encodeURIComponent(filters[k]))
    .join('')
  const qs = '?type=' + encodeURIComponent(type) + '&from=' + encodeURIComponent(from || '') + '&to=' + encodeURIComponent(to || '') + fq
  const totalsRow = rep.columns.some((c) => c[3] === 'num' && rep.totals[c[0]] != null)
    ? `<div class="totals-box" style="max-width:520px;margin-top:12px">${rep.columns
        .filter((c) => c[3] === 'num' && rep.totals[c[0]] != null)
        .map(([key, ar, en]) => `<div><span>${esc(L(lang, 'إجمالي ' + ar, 'Total ' + en))}</span><b>${esc(
          ['qty', 'visits', 'count', 'stock', 'invoices'].includes(key) ? fmtNum(rep.totals[key]) : money(rep.totals[key] || 0, cur, lang)
        )}</b></div>`)
        .join('')}</div>`
    : ''
  const body = `
  <div class="page-head no-print">
    <div><h2 style="font-size:20px">${esc(lang === 'en' ? rep.title.en : rep.title.ar)}</h2>
      <div class="lead">${esc((from || '—') + ' → ' + (to || '—'))} · ${rep.rows.length} ${esc(L(lang, 'سطر', 'rows'))}</div></div>
    <div class="toolbar">
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/reports/print${qs}" target="_blank">PDF</a>
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/reports/export.xlsx${qs}">Excel</a>
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/reports">${esc(L(lang, 'التقارير', 'Reports'))}</a>
    </div>
  </div>
  ${filterBar(ctx, type, from, to, filters)}
  ${filterChips(ctx, rep, from, to)}
  ${rep.note ? `<div class="flash flash-ok" style="margin:0 0 12px">${esc(lang === 'en' ? rep.note.en : rep.note.ar)}</div>` : ''}
  ${rep.groups && rep.groups.length ? agingTable(tenant, lang, rep, docs, cur) : card(null, table(cols, rep.rows, { empty: L(lang, 'لا توجد بيانات في هذه الفترة', 'No data in this period') }), { flush: true })}
  ${rep.closing && rep.closing.length ? `<div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'رصيد كل صنف في آخر الفترة', 'Closing balance per product'))}</h2></div>
    <div class="card-body"><div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الصنف', 'Product'))}</th><th class="end">${esc(L(lang, 'الرصيد', 'Balance'))}</th></tr></thead>
    <tbody>${rep.closing.map((x) => `<tr><td>${esc(x.product)}</td><td class="end"><b class="num">${esc(fmtNum(x.balance))}</b></td></tr>`).join('')}</tbody></table></div></div></div>` : ''}
  ${totalsRow}`
  return page(ctx, { title: lang === 'en' ? rep.title.en : rep.title.ar, active: 'reports', body })
}

function reportPrint(ctx, type, from, to, filters) {
  const { tenant, lang } = ctx
  const cur = baseCurrency(tenant)
  const rep = rb(tenant).build(tenant, type, { from, to, ...(filters || {}) })
  const ths = rep.columns.map(([, ar, en]) => `<th>${esc(lang === 'en' ? en : ar)}</th>`).join('')
  const trs = rep.rows
    .map(
      (r) =>
        `<tr>${rep.columns
          .map(([key, , , num]) => {
            const v = r[key]
            return num ? `<td class="n">${fmtNum(v)}</td>` : `<td>${esc(v == null ? '' : v)}</td>`
          })
          .join('')}</tr>`
    )
    .join('')
  const totRow = rep.columns
    .map(([key, , , num]) => (num ? `<td class="n b">${fmtNum(rep.totals[key])}</td>` : '<td></td>'))
    .join('')
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"/>
<title>${esc(lang === 'en' ? rep.title.en : rep.title.ar)} · ${esc(tenant.name)}</title>
<style>
 @page{size:A4 landscape;margin:12mm}
 body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#111827;margin:0;font-size:11px}
 .head{display:flex;justify-content:space-between;border-bottom:2px solid #0e7490;padding-bottom:10px;margin-bottom:12px}
 h1{font-size:17px;margin:0 0 4px}.muted{color:#6b7280;font-size:11px}
 table{width:100%;border-collapse:collapse}
 th{background:#f1f5f9;padding:6px;border-bottom:1px solid #cbd5e1;text-align:${lang === 'en' ? 'left' : 'right'}}
 td{padding:5px 6px;border-bottom:1px solid #e5e7eb}
 td.n,th.n{text-align:${lang === 'en' ? 'right' : 'left'};font-variant-numeric:tabular-nums}
 .b{font-weight:700}
</style></head><body>
<div class="head"><div><h1>${esc(lang === 'en' ? rep.title.en : rep.title.ar)}</h1>
<div class="muted">${esc(tenant.name)} · ${esc((from || '—') + ' → ' + (to || '—'))} · ${esc(cur)}</div>
<div class="muted">${esc(
    Object.keys(rep.filters || {})
      .filter((k) => k !== 'partnerId' && rep.filters[k])
      .map((k) => ({ partner: 'Party', product: 'Product', account: 'Account', warehouse: 'Warehouse' }[k] + ': ' + rep.filters[k]))
      .join(' · ')
  )}</div></div>
<div class="muted">${esc(fmtDate(new Date().toISOString().slice(0, 10), lang))}</div></div>
<table><thead><tr>${ths}</tr></thead><tbody>${trs}
<tr style="background:#f8fafc">${totRow}</tr></tbody></table>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

function reportRowsForExcel(ctx, type, from, to, filters) {
  const { tenant, lang } = ctx
  const rep = rb(tenant).build(tenant, type, { from, to, ...(filters || {}) })
  const head = rep.columns.map(([, ar, en]) => (lang === 'en' ? en : ar))
  const rows = [head]
  for (const r of rep.rows) rows.push(rep.columns.map(([key]) => (r[key] == null ? '' : r[key])))
  const fsum = Object.keys(rep.filters || {})
    .filter((k) => k !== 'partnerId' && rep.filters[k])
    .map((k) => ({ partner: 'Party', product: 'Product', account: 'Account', warehouse: 'Warehouse' }[k] + ': ' + rep.filters[k]))
  if (fsum.length) rows.push([L(lang, 'الفلاتر', 'Filters') + ': ' + fsum.join(' · ')])
  rows.push([L(lang, 'عدد السطور', 'Rows') + ': ' + rep.rows.length])
  rows.push([])
  rows.push([L(lang, 'الإجماليات', 'Totals'), ...rep.columns.slice(1).map(([key, , , num]) => (num ? rep.totals[key] || 0 : ''))])
  return { rows, title: lang === 'en' ? rep.title.en : rep.title.ar }
}

module.exports = { reportsHome, reportPage, reportPrint, reportRowsForExcel }
