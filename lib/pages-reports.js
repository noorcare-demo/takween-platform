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

function reportPage(ctx, type, from, to) {
  const { tenant, lang } = ctx
  const cur = baseCurrency(tenant)
  const rep = rb(tenant).build(tenant, type, { from, to })
  const cols = rep.columns.map(([key, ar, en, num]) => ({
    label: lang === 'en' ? en : ar,
    cls: num ? 'end' : '',
    render: (r) => {
      const v = r[key]
      if (num) return `<span class="num">${esc(fmtNum(v))}</span>`
      return esc(v == null ? '' : v)
    },
  }))
  const qs = '?type=' + encodeURIComponent(type) + '&from=' + encodeURIComponent(from || '') + '&to=' + encodeURIComponent(to || '')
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
  <form method="get" action="/t/${esc(tenant.slug)}/reports/view" class="toolbar no-print" style="margin-bottom:14px">
    <input type="hidden" name="type" value="${esc(type)}"/>
    <label style="font-size:13px;color:#6b7280">${esc(L(lang, 'من', 'From'))}</label>
    <input type="date" name="from" value="${esc(from || '')}" style="max-width:170px"/>
    <label style="font-size:13px;color:#6b7280">${esc(L(lang, 'إلى', 'To'))}</label>
    <input type="date" name="to" value="${esc(to || '')}" style="max-width:170px"/>
    <button class="ghost-btn" type="submit">${esc(L(lang, 'تطبيق', 'Apply'))}</button>
  </form>
  ${rep.note ? `<div class="flash flash-ok" style="margin:0 0 12px">${esc(lang === 'en' ? rep.note.en : rep.note.ar)}</div>` : ''}
  ${card(null, table(cols, rep.rows, { empty: L(lang, 'لا توجد بيانات في هذه الفترة', 'No data in this period') }), { flush: true })}
  ${totalsRow}`
  return page(ctx, { title: lang === 'en' ? rep.title.en : rep.title.ar, active: 'reports', body })
}

function reportPrint(ctx, type, from, to) {
  const { tenant, lang } = ctx
  const cur = baseCurrency(tenant)
  const rep = rb(tenant).build(tenant, type, { from, to })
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
<div class="muted">${esc(tenant.name)} · ${esc((from || '—') + ' → ' + (to || '—'))} · ${esc(cur)}</div></div>
<div class="muted">${esc(fmtDate(new Date().toISOString().slice(0, 10), lang))}</div></div>
<table><thead><tr>${ths}</tr></thead><tbody>${trs}
<tr style="background:#f8fafc">${totRow}</tr></tbody></table>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

function reportRowsForExcel(ctx, type, from, to) {
  const { tenant, lang } = ctx
  const rep = rb(tenant).build(tenant, type, { from, to })
  const head = rep.columns.map(([, ar, en]) => (lang === 'en' ? en : ar))
  const rows = [head]
  for (const r of rep.rows) rows.push(rep.columns.map(([key]) => (r[key] == null ? '' : r[key])))
  rows.push([])
  rows.push([L(lang, 'الإجماليات', 'Totals'), ...rep.columns.slice(1).map(([key, , , num]) => (num ? rep.totals[key] || 0 : ''))])
  return { rows, title: lang === 'en' ? rep.title.en : rep.title.ar }
}

module.exports = { reportsHome, reportPage, reportPrint, reportRowsForExcel }
