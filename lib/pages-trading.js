'use strict'
// Trading-specific screens: partner balances, account statements, product card,
// and the settings page (countries, tax, multi-currency, logo).
const { esc, icon, card, table, badge, kpi, dateCell } = require('./ui')
const { money, fmtDate } = require('./i18n')
const { getCountry, COUNTRIES, getEInvoice } = require('./countries')
const TR = require('./trading')
const { settings: settingsOf, ledger, stockOf, productMoves, baseCurrency } = TR

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function page(ctx, opts) {
  return require('./pages-tenant').tenantPage(ctx, opts)
}

function flashBar(flash) {
  if (!flash) return ''
  return `<div class="flash flash-${flash.type === 'err' ? 'err' : 'ok'}" style="margin:0 0 14px">${esc(flash.msg)}</div>`
}

function optLabel(f, v, lang) {
  const o = (f.options || []).find((x) => (typeof x === 'string' ? x : x.v) === v)
  if (!o) return v || ''
  return typeof o === 'string' ? o : lang === 'en' ? o.en || o.ar : o.ar || o.en
}

// ───────────────────────────────────────────────── customers / suppliers list
function partnerPage(ctx, entKey, q, flash) {
  const { tenant, lang, t } = ctx
  const ind = tenant.industryRef
  const ent = ind.entities[entKey]
  const kind = entKey === 'suppliers' ? 'supplier' : 'customer'
  const mod = { key: kind === 'supplier' ? 'purchase' : 'sales' }
  const all = tenant.collections[entKey] || []
  const rows = all
    .filter((r) => {
      if (!q) return true
      const s = (String(r.name || '') + ' ' + String(r.phone || '') + ' ' + String(r.city || '')).toLowerCase()
      return s.includes(String(q).toLowerCase())
    })
    .map((r) => {
      const l = ledger(tenant, kind, r.id)
      return {
        ...r,
        took: kind === 'customer' ? l.totalDebit : l.totalCredit,
        paid: kind === 'customer' ? l.totalCredit : l.totalDebit,
        remaining: l.closing,
      }
    })
  const totTook = rows.reduce((s, r) => s + r.took, 0)
  const totPaid = rows.reduce((s, r) => s + r.paid, 0)
  const totRem = rows.reduce((s, r) => s + r.remaining, 0)

  const cols = [
    {
      label: L(lang, 'الاسم', 'Name'),
      render: (r) =>
        `<a href="/t/${esc(tenant.slug)}/statement/${kind}/${esc(r.id)}"><b>${esc(r.name)}</b></a><div class="muted mono" style="font-size:12px">${esc(r.phone || '')}</div>`,
    },
    { label: L(lang, 'المدينة', 'City'), render: (r) => esc(r.city || '—') },
    {
      label: L(lang, 'المرحلة', 'Stage'),
      render: (r) =>
        r.stage
          ? `<span class="badge badge-brand">${esc(require('./automation').stageLabel(r.stage, lang))}</span>` +
            (r.owner ? `<div class="muted" style="font-size:12px">${esc(r.owner)}</div>` : '')
          : '<span class="muted">—</span>',
    },
    { label: L(lang, 'إجمالي الحركة', 'Total'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.took, baseCurrency(tenant), lang))}</span>` },
    { label: L(lang, 'المسدّد', 'Paid'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.paid, baseCurrency(tenant), lang))}</span>` },
    {
      label: L(lang, 'المتبقي', 'Remaining'),
      cls: 'end',
      render: (r) =>
        `<b class="num" style="color:${r.remaining > 0 ? '#b45309' : '#047857'}">${esc(money(r.remaining, baseCurrency(tenant), lang))}</b>`,
    },
    {
      label: t('actions'),
      cls: 'end',
      render: (r) => `<div class="row-actions">
        <a class="ghost-btn" href="/t/${esc(tenant.slug)}/statement/${kind}/${esc(r.id)}">${esc(L(lang, 'كشف حساب', 'Statement'))}</a>
        ${require('./pages-tenant').can(ctx, 'write') ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(r.id)}">${esc(t('edit'))}</a>` : ''}
      </div>`,
    },
  ]

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(lang === 'en' ? ent.en : ent.ar)}</h2>
      <div class="lead">${rows.length} ${esc(t('records'))} · ${esc(L(lang, 'الحركة والمتبقي لكل حساب', 'Movement and balance per account'))}</div></div>
    <div class="toolbar">
      <form method="get" class="toolbar"><input class="search-input" name="q" value="${esc(q || '')}" placeholder="${esc(t('search'))}"/></form>
      ${kind === 'customer' ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/wallet">${esc(L(lang, 'محافظ العملاء', 'Wallets'))}</a>` : ''}
      ${require('./pages-tenant').can(ctx, 'write') ? `<a class="btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}/new">${icon('plus')} ${esc(t('add'))}</a>` : ''}
    </div>
  </div>
  ${flashBar(flash)}
  <div class="grid grid-3" style="margin-bottom:16px">
    ${kpi(L(lang, 'إجمالي الحركة', 'Total movement'), money(totTook, baseCurrency(tenant), lang))}
    ${kpi(L(lang, 'إجمالي المسدّد', 'Total paid'), money(totPaid, baseCurrency(tenant), lang))}
    ${kpi(L(lang, 'إجمالي المتبقي', 'Total remaining'), money(totRem, baseCurrency(tenant), lang), '', totRem > 0 ? 'warn' : 'ok')}
  </div>
  ${card(null, table(cols, rows, { empty: t('noRecords') }), { flush: true })}`
  return page(ctx, { title: lang === 'en' ? ent.en : ent.ar, active: mod.key, body })
}

// The wallet balance is the customer's advances balance in the ledger (account 2300),
// not a running total of the movement rows.
function walletBalance(tenant, partnerId) {
  return require('./accounting').advancesBalance(tenant, partnerId)
}

// ─────────────────────────────────────────────────────────── account statement
function statementPage(ctx, kind, partnerId, from, to, flash) {
  const { tenant, lang, t } = ctx
  const entKey = kind === 'supplier' ? 'suppliers' : 'customers'
  const partner = (tenant.collections[entKey] || []).find((p) => p.id === partnerId)
  if (!partner) return null
  const cur = baseCurrency(tenant)
  const l = ledger(tenant, kind, partnerId, from, to)
  const s = settingsOf(tenant)
  const logo = s.logo && s.logo.data ? `<img src="data:${s.logo.mime};base64,${s.logo.data}" style="height:46px"/>` : ''

  const rows = []
  if (from) rows.push({ date: from, type: 'opening', ref: '', desc: L(lang, 'رصيد افتتاحي', 'Opening balance'), debit: l.opening > 0 ? l.opening : 0, credit: l.opening < 0 ? -l.opening : 0, balance: l.opening })
  for (const r of l.rows) rows.push(r)

  const cols = [
    { label: t('date'), render: (r) => dateCell(r.date, lang) },
    { label: L(lang, 'المستند', 'Document'), render: (r) => `<span class="mono">${esc(r.ref || '—')}</span>` },
    { label: L(lang, 'البيان', 'Description'), render: (r) => esc(r.desc || '') },
    { label: L(lang, 'مدين', 'Debit'), cls: 'end', render: (r) => `<span class="num">${r.debit ? esc(money(r.debit, cur, lang)) : ''}</span>` },
    { label: L(lang, 'دائن', 'Credit'), cls: 'end', render: (r) => `<span class="num">${r.credit ? esc(money(r.credit, cur, lang)) : ''}</span>` },
    { label: L(lang, 'الرصيد', 'Balance'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.balance, cur, lang))}</b>` },
  ]

  const qs = '?from=' + encodeURIComponent(from || '') + '&to=' + encodeURIComponent(to || '')
  const body = `
  <div class="page-head no-print">
    <div><h2 style="font-size:20px">${esc(L(lang, 'كشف حساب', 'Statement of account'))}</h2>
      <div class="lead">${esc(partner.name)} · ${esc(kind === 'supplier' ? L(lang, 'مورد', 'Supplier') : L(lang, 'عميل', 'Customer'))}</div></div>
    <div class="toolbar">
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/statement/${kind}/${esc(partnerId)}/print${qs}" target="_blank">${esc(L(lang, 'PDF', 'PDF'))}</a>
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/statement/${kind}/${esc(partnerId)}/export.xlsx${qs}">${esc(L(lang, 'Excel', 'Excel'))}</a>
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}">${esc(L(lang, 'رجوع', 'Back'))}</a>
    </div>
  </div>
  ${flashBar(flash)}
  <form method="get" class="toolbar no-print" style="margin-bottom:14px">
    <label style="font-size:13px;color:#6b7280">${esc(L(lang, 'من', 'From'))}</label>
    <input type="date" name="from" value="${esc(from || '')}" style="max-width:170px"/>
    <label style="font-size:13px;color:#6b7280">${esc(L(lang, 'إلى', 'To'))}</label>
    <input type="date" name="to" value="${esc(to || '')}" style="max-width:170px"/>
    <button class="ghost-btn" type="submit">${esc(L(lang, 'تطبيق', 'Apply'))}</button>
  </form>
  <div class="card">
    <div class="card-body" style="display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid #eef2f7">
      <div><div style="font-size:18px;font-weight:700">${esc(tenant.name)}</div>
        <div class="muted" style="font-size:13px">${esc(L(lang, 'كشف حساب تفصيلي', 'Detailed statement of account'))}</div></div>
      <div style="text-align:${lang === 'en' ? 'right' : 'left'}">${logo}</div>
    </div>
    <div class="card-body" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:13px">
      <div><span class="muted">${esc(L(lang, 'الحساب', 'Account'))}:</span> <b>${esc(partner.name)}</b></div>
      <div><span class="muted">${esc(L(lang, 'الفترة', 'Period'))}:</span> ${esc((from || '—') + ' → ' + (to || fmtDate(new Date().toISOString().slice(0, 10), lang)))}</div>
      <div><span class="muted">${esc(L(lang, 'الجوال', 'Mobile'))}:</span> ${esc(partner.phone || '—')}</div>
      <div><span class="muted">${esc(L(lang, 'العملة', 'Currency'))}:</span> ${esc(cur)}</div>
      ${kind === 'customer' ? `<div><span class="muted">${esc(L(lang, 'رصيد المحفظة', 'Wallet balance'))}:</span> <b>${esc(money(walletBalance(tenant, partnerId), cur, lang))}</b></div>` : ''}
    </div>
  </div>
  ${card(null, table(cols, rows, { empty: t('noRecords') }), { flush: true })}
  <div class="grid grid-3" style="margin-top:16px">
    ${kpi(L(lang, 'إجمالي مدين', 'Total debit'), money(l.totalDebit, cur, lang))}
    ${kpi(L(lang, 'إجمالي دائن', 'Total credit'), money(l.totalCredit, cur, lang))}
    ${kpi(L(lang, 'الرصيد النهائي', 'Closing balance'), money(l.closing, cur, lang), '', l.closing > 0 ? 'warn' : 'ok')}
  </div>`
  return page(ctx, { title: L(lang, 'كشف حساب', 'Statement'), active: kind === 'supplier' ? 'purchase' : 'sales', body })
}

// Standalone printable statement (opens the browser print dialog → PDF).
function statementPrint(ctx, kind, partnerId, from, to) {
  const { tenant, lang } = ctx
  const entKey = kind === 'supplier' ? 'suppliers' : 'customers'
  const partner = (tenant.collections[entKey] || []).find((p) => p.id === partnerId)
  if (!partner) return null
  const cur = baseCurrency(tenant)
  const l = ledger(tenant, kind, partnerId, from, to)
  const s = settingsOf(tenant)
  const logo = s.logo && s.logo.data ? `<img src="data:${s.logo.mime};base64,${s.logo.data}" style="height:56px"/>` : ''
  const rows = []
  if (from) rows.push({ date: from, ref: '', desc: L(lang, 'رصيد افتتاحي', 'Opening balance'), debit: l.opening > 0 ? l.opening : 0, credit: l.opening < 0 ? -l.opening : 0, balance: l.opening })
  for (const r of l.rows) rows.push(r)
  const trs = rows
    .map(
      (r) => `<tr><td>${esc(r.date)}</td><td class="mono">${esc(r.ref || '')}</td><td>${esc(r.desc || '')}</td>
      <td class="n">${r.debit ? esc(money(r.debit, cur, lang)) : ''}</td><td class="n">${r.credit ? esc(money(r.credit, cur, lang)) : ''}</td>
      <td class="n b">${esc(money(r.balance, cur, lang))}</td></tr>`
    )
    .join('')
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"/>
<title>${esc(L(lang, 'كشف حساب', 'Statement'))} · ${esc(partner.name)}</title>
<style>
 @page{size:A4;margin:14mm}
 body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#111827;margin:0}
 .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0e7490;padding-bottom:12px}
 h1{font-size:20px;margin:0 0 4px}
 .muted{color:#6b7280;font-size:12px}
 .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:14px 0;font-size:12px}
 table{width:100%;border-collapse:collapse;font-size:12px}
 th{background:#f1f5f9;text-align:${lang === 'en' ? 'left' : 'right'};padding:8px 6px;border-bottom:1px solid #cbd5e1}
 td{padding:7px 6px;border-bottom:1px solid #e5e7eb}
 td.n,th.n{text-align:${lang === 'en' ? 'right' : 'left'};font-variant-numeric:tabular-nums}
 .b{font-weight:700}
 .tot{margin-top:14px;display:flex;gap:24px;justify-content:flex-end;font-size:13px}
 .tot div{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px}
 .mono{font-family:ui-monospace,Menlo,monospace}
</style></head><body>
<div class="head">
  <div><h1>${esc(tenant.name)}</h1><div class="muted">${esc(L(lang, 'كشف حساب تفصيلي', 'Detailed statement of account'))}</div></div>
  <div>${logo}</div>
</div>
<div class="meta">
  <div><b>${esc(L(lang, 'الحساب', 'Account'))}:</b> ${esc(partner.name)}</div>
  <div><b>${esc(L(lang, 'العملة', 'Currency'))}:</b> ${esc(cur)}</div>
  <div><b>${esc(L(lang, 'الجوال', 'Mobile'))}:</b> ${esc(partner.phone || '—')}</div>
  <div><b>${esc(L(lang, 'الفترة', 'Period'))}:</b> ${esc((from || '—') + ' → ' + (to || new Date().toISOString().slice(0, 10)))}</div>
</div>
<table><thead><tr>
<th>${esc(L(lang, 'التاريخ', 'Date'))}</th><th>${esc(L(lang, 'المستند', 'Document'))}</th><th>${esc(L(lang, 'البيان', 'Description'))}</th>
<th class="n">${esc(L(lang, 'مدين', 'Debit'))}</th><th class="n">${esc(L(lang, 'دائن', 'Credit'))}</th><th class="n">${esc(L(lang, 'الرصيد', 'Balance'))}</th>
</tr></thead><tbody>${trs}</tbody></table>
<div class="tot">
  <div>${esc(L(lang, 'إجمالي مدين', 'Total debit'))}: <b>${esc(money(l.totalDebit, cur, lang))}</b></div>
  <div>${esc(L(lang, 'إجمالي دائن', 'Total credit'))}: <b>${esc(money(l.totalCredit, cur, lang))}</b></div>
  <div>${esc(L(lang, 'الرصيد النهائي', 'Closing'))}: <b>${esc(money(l.closing, cur, lang))}</b></div>
</div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

// ───────────────────────────────────────────────────────────── wallet screen
function walletPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const cur = baseCurrency(tenant)
  const customers = tenant.collections.customers || []
  const txns = tenant.collections.wallet_txns || []
  const rows = customers.map((c) => {
    const mine = txns.filter((x) => x.partner_id === c.id)
    const inSum = mine.filter((x) => TR.walletSign(x.type) > 0).reduce((s, x) => s + Number(x.amount || 0), 0)
    const outSum = mine.filter((x) => TR.walletSign(x.type) < 0).reduce((s, x) => s + Number(x.amount || 0), 0)
    return { ...c, inSum, outSum, balance: walletBalance(tenant, c.id), count: mine.length }
  })
  const totals = {
    inSum: rows.reduce((s, r) => s + r.inSum, 0),
    outSum: rows.reduce((s, r) => s + r.outSum, 0),
    balance: rows.reduce((s, r) => s + r.balance, 0),
  }
  const cols = [
    { label: L(lang, 'العميل', 'Customer'), render: (r) => `<a href="/t/${esc(tenant.slug)}/statement/customer/${esc(r.id)}"><b>${esc(r.name)}</b></a>` },
    { label: L(lang, 'عدد الحركات', 'Movements'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.count))}</span>` },
    { label: L(lang, 'إيداع', 'In'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.inSum, cur, lang))}</span>` },
    { label: L(lang, 'صرف', 'Out'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.outSum, cur, lang))}</span>` },
    { label: L(lang, 'الرصيد', 'Balance'), cls: 'end', render: (r) => `<b class="num" style="color:${r.balance >= 0 ? '#047857' : '#b91c1c'}">${esc(money(r.balance, cur, lang))}</b>` },
    { label: t('actions'), cls: 'end', render: (r) => `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/wallet_txns/new">${esc(L(lang, 'حركة جديدة', 'New movement'))}</a>` },
  ]
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'محافظ العملاء', 'Customer wallets'))}</h2>
    <div class="lead">${esc(L(lang, 'رصيد كل عميل وحركات الإيداع والصرف', 'Balance per customer with deposits and withdrawals'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/wallet_txns">${esc(L(lang, 'كل الحركات', 'All movements'))}</a></div></div>
  ${flashBar(flash)}
  <div class="grid grid-3" style="margin-bottom:16px">
    ${kpi(L(lang, 'إجمالي الإيداعات', 'Total deposits'), money(totals.inSum, cur, lang))}
    ${kpi(L(lang, 'إجمالي المصروف', 'Total withdrawals'), money(totals.outSum, cur, lang))}
    ${kpi(L(lang, 'أرصدة المحافظ (دفعات مقدمة 2310)', 'Wallet balances (advances 2310)'), money(totals.balance, cur, lang), '', totals.balance >= 0 ? 'ok' : 'warn')}
  </div>
  ${card(null, table(cols, rows, { empty: t('noRecords') }), { flush: true })}`
  return page(ctx, { title: L(lang, 'محافظ العملاء', 'Customer wallets'), active: 'sales', body })
}

// ───────────────────────────────────────────────────────── stock alerts screen
function alertsPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const cur = baseCurrency(tenant)
  const rows = TR.stockAlerts(tenant)
  const out = rows.filter((r) => r.state === 'out')
  const low = rows.filter((r) => r.state === 'low')
  const cols = [
    {
      label: L(lang, 'الصنف', 'Product'),
      render: (r) => `<a href="/t/${esc(tenant.slug)}/product/${esc(r.id)}"><b>${esc(r.name)}</b></a><div class="muted mono" style="font-size:12px">${esc(r.sku || '')}</div>`,
    },
    { label: L(lang, 'الرصيد', 'On hand'), cls: 'end', render: (r) => `<b class="num">${esc(String(r.qty))}</b>` },
    { label: L(lang, 'حد إعادة الطلب', 'Reorder level'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.reorder))}</span>` },
    {
      label: L(lang, 'الحالة', 'Status'),
      render: (r) => badge(r.state === 'out' ? L(lang, 'نافذ', 'Out of stock') : L(lang, 'منخفض', 'Low'), r.state === 'out' ? 'danger' : 'warn'),
    },
    {
      label: L(lang, 'تكلفة إعادة التموين', 'Restock cost'),
      cls: 'end',
      render: (r) => `<span class="num">${esc(money(Math.max(r.reorder - r.qty, 0) * Number(r.cost || 0), cur, lang))}</span>`,
    },
    {
      label: t('actions'),
      cls: 'end',
      render: (r) => `<div class="row-actions">
        <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/products/${esc(r.id)}">${esc(L(lang, 'الصنف', 'Product'))}</a>
        <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/purchase_bills/new">${esc(L(lang, 'فاتورة شراء', 'Purchase bill'))}</a>
      </div>`,
    },
  ]
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'تنبيهات المخزون', 'Stock alerts'))}</h2>
    <div class="lead">${esc(L(lang, 'أصناف نفدت وأصناف وصلت إلى حد إعادة الطلب', 'Items that ran out and items at their reorder level'))}</div></div>
    <div class="toolbar"><a class="btn btn-line" href="/t/${esc(tenant.slug)}/inventory/adjust">${esc(L(lang, 'الجرد الفعلي', 'Physical inventory'))}</a>
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/products">${esc(L(lang, 'كل الأصناف', 'All products'))}</a></div></div>
  ${flashBar(flash)}
  <div class="grid grid-3" style="margin-bottom:16px">
    ${kpi(L(lang, 'أصناف نافذة', 'Out of stock'), String(out.length), '', out.length ? 'danger' : 'ok')}
    ${kpi(L(lang, 'أصناف منخفضة', 'Low stock'), String(low.length), '', low.length ? 'warn' : 'ok')}
    ${kpi(L(lang, 'إجمالي التنبيهات', 'Total alerts'), String(rows.length))}
  </div>
  ${card(
    null,
    table(cols, rows, { empty: L(lang, 'لا توجد تنبيهات — كل الأصناف فوق حد إعادة الطلب', 'No alerts — every item is above its reorder level') }),
    { flush: true }
  )}`
  return page(ctx, { title: L(lang, 'تنبيهات المخزون', 'Stock alerts'), active: 'inventory', body })
}

// ──────────────────────────────────────────────────────────────── product card
function uomLabel(v, lang) {
  const m = { piece: ['قطعة', 'Piece'], pack: ['عبوة', 'Pack'], bottle: ['زجاجة', 'Bottle'], carton: ['كرتون', 'Carton'], sack: ['شيكارة', 'Sack'], kg: ['كجم', 'Kg'], liter: ['لتر', 'Liter'], meter: ['متر', 'Meter'], dozen: ['دستة', 'Dozen'], g: ['جرام', 'Gram'], ton: ['طن', 'Ton'] }
  const x = m[v]
  return x ? (lang === 'en' ? x[1] : x[0]) : ''
}

// Resolve a unit from the tenant's UoM master (by record id or by code), so the
// screens show whatever the user renamed or added instead of a fixed list.
function uomName(tenant, v, lang) {
  if (!v) return ''
  const list = (tenant.collections && tenant.collections.uoms) || []
  const u = list.find((x) => x.id === v) || list.find((x) => x.code === v)
  if (u) return lang === 'en' ? uomLabel(u.code, 'en') || u.name : u.name
  return uomLabel(v, lang)
}

function uomRecord(tenant, v) {
  const list = (tenant.collections && tenant.collections.uoms) || []
  return list.find((x) => x.id === v) || list.find((x) => x.code === v) || null
}

// How many base units one purchase unit holds: the product's own carton count
// when it buys by the carton, otherwise the ratio on the UoM master.
function purchaseFactor(purchU, baseU, product) {
  const baseRatio = Number(baseU.ratio || 1) || 1
  if (purchU.code === 'carton' && Number((product || {}).carton_qty || 0) > 1) return Number(product.carton_qty) / baseRatio
  return Number(purchU.ratio || 1) / baseRatio
}

// ────────────────────────────────────────────────── physical inventory count
// A count screen the way Odoo's physical inventory works: the system quantity
// on one side, what was actually counted on the other, and the difference posts
// as a stock move (in when the count is higher, out when it is lower).
function adjustPage(ctx, flash) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const prods = (tenant.collections.products || []).filter((p) => p.item_type !== 'service')
  const whs = tenant.collections.warehouses || []
  const rows = prods.map((p) => ({ p, sys: TR.stockOf(tenant, p.id) }))
  const cur = baseCurrency(tenant)
  const flashHtml = flash ? `<div class="flash ${flash.type === 'err' ? 'flash-err' : 'flash-ok'}" style="margin-bottom:12px">${esc(flash.msg)}</div>` : ''
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'الجرد الفعلي', 'Physical inventory'))}</h2>
    <div class="lead">${esc(L(lang, 'اكتب الكمية المعدودة فعلياً، والنظام يسجّل الفرق كحركة مخزون', 'Type what you counted; the difference posts as a stock move'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(slug)}/alerts">${esc(L(lang, 'تنبيهات المخزون', 'Stock alerts'))}</a>
      <a class="ghost-btn" href="/t/${esc(slug)}/e/stock_moves">${esc(L(lang, 'حركات المخزون', 'Stock moves'))}</a></div></div>
  ${flashHtml}
  <form method="post" action="/t/${esc(slug)}/inventory/adjust">
    <div class="card"><div class="card-body"><div class="form-grid">
      <div class="field"><label>${esc(L(lang, 'سبب الجرد', 'Count reason'))}</label>
        <input name="reason" value="${esc(L(lang, 'جرد دوري', 'Cycle count'))}"/></div>
      <div class="field"><label>${esc(L(lang, 'تاريخ الجرد', 'Count date'))}</label>
        <input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}"/></div>
    </div></div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'الأصناف', 'Items'))}</h2></div>
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'الصنف', 'Product'))}</th>
          <th>${esc(L(lang, 'الوحدة', 'Unit'))}</th>
          <th class="end">${esc(L(lang, 'كمية النظام', 'On hand'))}</th>
          <th class="end">${esc(L(lang, 'الكمية المعدودة', 'Counted'))}</th>
          <th class="end">${esc(L(lang, 'الفرق', 'Difference'))}</th>
          <th class="end">${esc(L(lang, 'قيمة الفرق', 'Value'))}</th>
        </tr></thead>
        <tbody>${rows.map((r, i) => `<tr class="adj-row">
          <td><b>${esc(r.p.name || r.p.en || '')}</b><input type="hidden" name="line_product_${i}" value="${esc(r.p.id)}"/>
            <input type="hidden" name="line_system_${i}" value="${esc(r.sys)}"/></td>
          <td>${esc(uomName(tenant, r.p.uom_id || r.p.uom, lang) || '—')}</td>
          <td class="end"><span class="num">${esc(r.sys)}</span></td>
          <td class="end"><input class="num-in adj-count" name="line_count_${i}" type="number" step="any" placeholder="${esc(L(lang, 'لم يُعد', 'not counted'))}" data-sys="${esc(r.sys)}" data-cost="${esc(Number(r.p.cost || 0))}"/></td>
          <td class="end"><span class="num adj-diff muted">—</span></td>
          <td class="end"><span class="num adj-value muted">—</span></td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="card-body"><div class="form-actions"><button class="btn" type="submit">${esc(L(lang, 'ترحيل الجرد', 'Post the count'))}</button>
        <span class="muted">${esc(L(lang, 'الأصناف اللي مش هتتعدّى هتفضل زي ما هي', 'Items left blank keep their current quantity'))}</span></div></div>
    </div>
  </form>
  <script>(function(){
    function recalc(){
      document.querySelectorAll('tr.adj-row').forEach(function(tr){
        var inp=tr.querySelector('.adj-count'), d=tr.querySelector('.adj-diff'), v=tr.querySelector('.adj-value');
        if(!inp||!d) return;
        if(inp.value===''){d.textContent='—';d.classList.add('muted');if(v){v.textContent='—';v.classList.add('muted')}return;}
        var diff=Number(inp.value||0)-Number(inp.dataset.sys||0);
        d.classList.remove('muted');d.textContent=(diff>0?'+':'')+diff;
        d.style.color=diff===0?'':'#b45309';
        if(v){v.classList.remove('muted');v.textContent=(diff===0?'0':((diff>0?'+':'')+Math.round(diff*Number(inp.dataset.cost||0)*100)/100+' '+${JSON.stringify(tenant.currency || 'SAR')}))}
      });
    }
    document.addEventListener('input', function(e){ if(e.target&&e.target.classList&&e.target.classList.contains('adj-count')) recalc(); });
  })();</script>`
  return page(ctx, { title: L(lang, 'الجرد الفعلي', 'Physical inventory'), active: 'inventory', body })
}

// Post the count: one stock move per item whose counted quantity differs.
function postAdjustment(tenant, body) {
  const moves = tenant.collections.stock_moves = tenant.collections.stock_moves || []
  tenant.counters = tenant.counters || {}
  const whId = body.warehouse_id || ((tenant.collections.warehouses || [])[0] || {}).id || ''
  const date = body.date || new Date().toISOString().slice(0, 10)
  const reason = String(body.reason || '').trim()
  let posted = 0
  for (let i = 0; i < 40; i++) {
    const pid = body['line_product_' + i]
    const raw = body['line_count_' + i]
    if (!pid || raw === undefined || String(raw).trim() === '') continue
    const counted = Number(raw || 0)
    const product = (tenant.collections.products || []).find((p) => p.id === pid)
    if (!product) continue
    // the count screen shows the on-hand figure for the whole company, so the
    // difference is measured against the same figure
    const sys = TR.stockOf(tenant, pid)
    const diff = Math.round((counted - sys) * 100) / 100
    if (Math.abs(diff) < 0.0001) continue
    tenant.counters.inventory_adjustments = (tenant.counters.inventory_adjustments || 6000) + 1
    moves.unshift({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: pid,
      warehouse_id: whId,
      date,
      type: diff > 0 ? 'in' : 'out',
      qty: Math.abs(diff),
      value: Math.round(Math.abs(diff) * Number(product.cost || 0) * 100) / 100,
      ref: 'ADJ-' + tenant.counters.inventory_adjustments + (reason ? ' · ' + reason : ''),
      note: reason,
    })
    posted++
  }
  return posted
}

function productPage(ctx, productId) {
  const { tenant, lang, t } = ctx
  const p = (tenant.collections.products || []).find((x) => x.id === productId)
  if (!p) return null
  const cur = baseCurrency(tenant)
  const moves = productMoves(tenant, productId).reverse()
  const sizes = (tenant.collections.product_sizes || []).filter((z) => z.product_id === productId)
  const sizesCard = sizes.length
    ? card(
        L(lang, 'المتغيرات والأسعار', 'Variants & prices'),
        table(
          [
            { label: L(lang, 'المتغير', 'Variant'), render: (z) => `<b>${esc(z.size || z.name)}</b>` },
            { label: L(lang, 'الوحدة', 'Unit'), render: (z) => esc(uomLabel(z.uom, lang)) },
            { label: L(lang, 'سعر قطاعي', 'Retail'), cls: 'end', render: (z) => `<span class="num">${esc(money(z.price_retail, cur, lang))}</span>` },
            { label: L(lang, 'سعر جملة', 'Wholesale'), cls: 'end', render: (z) => `<span class="num">${esc(money(z.price_wholesale, cur, lang))}</span>` },
            { label: L(lang, 'الباركود', 'Barcode'), render: (z) => `<span class="mono">${esc(z.barcode || '')}</span>` },
          ],
          sizes
        ),
        { flush: true }
      )
    : ''
  const baseU = uomRecord(tenant, p.uom_id || p.uom)
  const purchU = uomRecord(tenant, p.uom_purchase_id)
  const catOf = (u) => (u ? ((tenant.collections.uom_categories || []).find((c) => c.id === u.category_id) || {}).name || '' : '')
  const uomCard =
    baseU || purchU
      ? card(
          L(lang, 'وحدات القياس', 'Units of measure'),
          table(
            [
              { label: L(lang, 'الدور', 'Role'), render: (r) => `<b>${esc(r.role)}</b>` },
              { label: L(lang, 'الوحدة', 'Unit'), render: (r) => esc(r.name) },
              { label: L(lang, 'الفئة', 'Category'), render: (r) => esc(r.cat || '—') },
              { label: L(lang, 'المعامل', 'Factor'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.ratio))}</span>` },
              { label: L(lang, 'يعادل', 'Equals'), render: (r) => esc(r.eq || '—') },
            ],
            [
              baseU
                ? { role: L(lang, 'وحدة البيع الأساسية', 'Base sales unit'), name: uomName(tenant, baseU.id, lang), cat: catOf(baseU), ratio: Number(baseU.ratio || 1), eq: '' }
                : null,
              purchU
                ? { role: L(lang, 'وحدة الشراء', 'Purchase unit'), name: uomName(tenant, purchU.id, lang), cat: catOf(purchU), ratio: Number(purchU.ratio || 1), eq: baseU ? `1 ${uomName(tenant, purchU.id, lang)} = ${purchaseFactor(purchU, baseU, p)} ${uomName(tenant, baseU.id, lang)}` : '' }
                : null,
            ].filter(Boolean)
          ),
          { flush: true }
        )
      : ''
  const whs = tenant.collections.warehouses || []
  const perWh = whs
    .map((w) => `<div class="kpi"><div class="kpi-label">${esc(w.name)}</div><div class="kpi-value">${esc(String(stockOf(tenant, productId, w.id)))}</div></div>`)
    .join('')
  const cols = [
    { label: t('date'), render: (r) => dateCell(r.date, lang) },
    { label: L(lang, 'المستودع', 'Warehouse'), render: (r) => esc((whs.find((w) => w.id === r.warehouse_id) || {}).name || '—') },
    { label: L(lang, 'النوع', 'Type'), render: (r) => badge(r.type === 'in' ? L(lang, 'إدخال', 'In') : L(lang, 'إخراج', 'Out'), r.type === 'in' ? 'ok' : 'warn') },
    { label: L(lang, 'الكمية', 'Qty'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.qty || 0))}</span>` },
    { label: L(lang, 'القيمة', 'Value'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.value, cur, lang))}</span>` },
    { label: L(lang, 'الرصيد بعد', 'Balance'), cls: 'end', render: (r) => `<b class="num">${esc(String(r.balance))}</b>` },
    { label: L(lang, 'المستند', 'Reference'), render: (r) => `<span class="mono">${esc(r.ref || '')}</span>` },
  ]
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(p.name)}</h2>
      <div class="lead mono">${esc(p.sku || '')}${baseU ? ' · ' + esc(uomName(tenant, baseU.id, lang)) : p.uom ? ' · ' + esc(uomLabel(p.uom, lang)) : ''} · ${esc(L(lang, 'سجل الحركة', 'Movement history'))}</div></div>
    <div class="toolbar">
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/product/${esc(p.id)}/variants">${esc(L(lang, 'المتغيرات', 'Variants'))}</a>
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/e/products/${esc(p.id)}">${esc(t('edit'))}</a>
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/products">${esc(L(lang, 'رجوع', 'Back'))}</a>
    </div>
  </div>
  <div class="grid grid-3" style="margin-bottom:16px">
    ${
      p.item_type === 'service'
        ? kpi(L(lang, 'منتج خدمي', 'Service item'), L(lang, 'بدون مخزون', 'No stock'), L(lang, 'يُباع بدون حركة مخزون', 'Sold without stock movement'))
        : kpi(L(lang, 'الرصيد الحالي', 'On hand'), String(stockOf(tenant, productId)), L(lang, 'وحدة', 'units'))
    }
    ${kpi(L(lang, 'قيمة المخزون', 'Stock value'), money(stockOf(tenant, productId) * Number(p.cost || 0), cur, lang))}
    ${kpi(
      L(lang, 'سعر البيع', 'Sale price'),
      money(p.price, cur, lang),
      (p.price_wholesale ? L(lang, 'جملة', 'Wholesale') + ': ' + money(p.price_wholesale, cur, lang) : '') +
        (p.sell_by_carton === 'yes' ? ' · ' + L(lang, 'كرتون', 'Carton') + ': ' + money(p.carton_price, cur, lang) : '')
    )}
  </div>
  <div class="grid grid-3" style="margin-bottom:16px">${perWh || ''}</div>
  ${sizesCard}
  ${uomCard}
  ${card(null, table(cols, moves, { empty: t('noRecords') }), { flush: true })}`
  return page(ctx, { title: p.name, active: 'inventory', body })
}

// ─────────────────────────────────────────────────────────────────── e-invoicing
function einvoiceCard(ctx) {
  const { tenant, lang } = ctx
  const s = settingsOf(tenant)
  const prov = getEInvoice(s.country)
  const ev = s.einvoice || { enabled: false, provider: prov.code, fields: {} }
  const statusKey = !ev.enabled ? 'off' : 'pending'
  const statusLabel = {
    off: L(lang, 'غير مفعّل', 'Not enabled'),
    pending: L(lang, 'قيد التفعيل', 'Pending activation'),
  }[statusKey]
  const tone = statusKey === 'off' ? 'gray' : 'warn'
  const fields = prov.fields
    .map(
      ([key, ar, en]) => `<div class="field"><label>${esc(lang === 'en' ? en : ar)}</label>
      <input name="ev_${esc(key)}" value="${esc((ev.fields || {})[key] || '')}" autocomplete="off"/></div>`
    )
    .join('')
  return `<div class="card"><div class="card-head"><h2>${esc(L(lang, 'الفاتورة الإلكترونية', 'E-invoicing'))}</h2>
      ${badge(statusLabel, tone)}</div>
    <div class="card-body">
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'الجهة المسؤولة في الدولة المختارة', 'Authority for the selected country'))}</label>
          <input readonly value="${esc(lang === 'en' ? prov.en : prov.ar)}"/></div>
        <div class="field"><label>${esc(L(lang, 'طلب التفعيل', 'Activation request'))}</label>
          <label class="check-line"><input type="checkbox" name="einvoice_enabled" value="1"${ev.enabled ? ' checked' : ''}/>
            ${esc(L(lang, 'أريد تفعيل الربط مع ' + prov.code, 'Enable the ' + prov.code + ' link'))}</label></div>
        ${fields}
      </div>
      <div class="flash flash-err" style="margin:12px 0 0;background:#fffbeb;border-color:#fde68a;color:#92400e">
        ${esc(
          L(
            lang,
            'الربط الفعلي مع ' + prov.code + ' غير متاح بعد في هذه النسخة. التفعيل يسجّل طلبك وبياناتك فقط: لا تُرسل أي فاتورة، ولا تظهر أي فاتورة كمعتمدة أو مقبولة من الجهة الضريبية.',
            'A live ' + prov.code + ' connection is not available in this version yet. Enabling only records your request and credentials: no invoice is transmitted, and no invoice is ever shown as accepted by the tax authority.'
          )
        )}
      </div>
    </div></div>`
}

// ─────────────────────────────────────────────────────────────────── settings
function settingsPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const s = settingsOf(tenant)
  const base = baseCurrency(tenant)
  const cur = s.currencies || []
  const rows = [0, 1, 2, 3]
    .map((i) => {
      const c = cur[i] || {}
      return `<tr>
      <td><select name="cur_code">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD', 'EUR', 'GBP', 'TRY', 'JOD']
        .map((x) => `<option${c.code === x ? ' selected' : ''}>${x}</option>`)
        .join('')}</select></td>
      <td><input name="cur_rate" type="number" step="0.0001" min="0" value="${esc(c.rate != null ? c.rate : 1)}"/></td>
      <td style="text-align:center"><input type="radio" name="cur_base" value="${i}"${c.base ? ' checked' : ''}/></td>
    </tr>`
    })
    .join('')
  const countryOpts = COUNTRIES.map(
    (c) => `<option value="${esc(c.code)}"${s.country === c.code ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)} · ${esc(c.code)} · ${esc(String(c.vat))}%</option>`
  ).join('')
  const logoPreview = s.logo && s.logo.data ? `<img src="data:${s.logo.mime};base64,${s.logo.data}" style="height:44px;border-radius:8px"/>` : `<span class="muted">${esc(L(lang, 'لا يوجد شعار', 'No logo'))}</span>`

  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(t('settings'))}</h2>
    <div class="lead">${esc(L(lang, 'الدولة والضرائب والعملات والشعار', 'Country, tax, currencies and logo'))}</div></div></div>
  ${flashBar(flash)}
  <form method="post" action="/t/${esc(tenant.slug)}/settings" enctype="multipart/form-data">
    <div class="card"><div class="card-head"><h2>${esc(L(lang, 'بيانات الشركة', 'Company'))}</h2></div>
      <div class="card-body"><div class="form-grid">
        <div class="field"><label>${esc(t('companyName'))}</label><input name="name" value="${esc(tenant.name)}" required/></div>
        <div class="field"><label>${esc(L(lang, 'الدولة', 'Country'))}</label>
          <input id="countryFilter" placeholder="${esc(L(lang, 'ابحث عن دولة…', 'Search country…'))}" style="margin-bottom:6px"/>
          <select name="country" id="countrySel" onchange="updateHint()">${countryOpts}</select>
          <div class="muted" id="profileNote" style="font-size:12px;margin-top:6px">${esc(
            L(lang, 'إعداد يدوي / غير موثّق — النسب والقواعد يضبطها العميل بنفسه', 'Manual / unverified — the tenant sets its own rates and rules')
          )}</div></div>
        <div class="field"><label>${esc(L(lang, 'نسبة الضريبة % (يضبطها العميل)', 'Tax rate % (set by the tenant)'))}</label>
          <input name="taxRate" type="number" step="0.01" min="0" value="${s.taxRate == null ? '' : esc(s.taxRate)}" placeholder="${esc(L(lang, 'أدخل النسبة المعتمدة لديك', 'Enter your approved rate'))}"/>
          <div class="muted" id="vatHint" style="font-size:12px;margin-top:4px">${esc(L(lang, 'لا توجد نسبة موثّقة لهذه النسخة — النسبة المدخلة هي المستخدمة في الفواتير.', 'No verified rate ships with this version — the rate you enter is the one used on invoices.'))}</div></div>
        <div class="field"><label>${esc(t('lang'))}</label><select name="lang">
          <option value="ar"${tenant.lang === 'ar' ? ' selected' : ''}>العربية</option>
          <option value="en"${tenant.lang === 'en' ? ' selected' : ''}>English</option></select></div>
        <div class="field"><label>${esc(L(lang, 'أيام العطلة الأسبوعية', 'Weekend days'))}</label>
          <input name="weekendDays" id="wdInfo" value="${esc((s.weekendDays || []).join(', '))}" placeholder="${esc(L(lang, 'مثال: 5, 6', 'e.g. 5, 6'))}"/></div>
        <div class="field"><label>${esc(L(lang, 'أساس حساب الغياب', 'Absence basis'))}</label>
          <select name="absenceBasis" id="abInfo">
            <option value="working"${s.absenceBasis === 'working' ? ' selected' : ''}>${esc(L(lang, 'أيام عمل', 'Working days'))}</option>
            <option value="calendar"${s.absenceBasis === 'calendar' ? ' selected' : ''}>${esc(L(lang, 'أيام تقويمية', 'Calendar days'))}</option>
          </select></div>
        <div class="field"><label>${esc(L(lang, 'مدير الاعتماد', 'Approval manager'))}</label>
          <select name="approverEmail">
            <option value="">${esc(L(lang, 'أي محاسب أو مدير', 'Any accountant or admin'))}</option>
            ${(tenant.users || []).map((u) => `<option value="${esc(u.email)}"${s.approverEmail === u.email ? ' selected' : ''}>${esc(u.name)} · ${esc(u.email)}</option>`).join('')}
          </select>
          <div class="muted" style="font-size:12px;margin-top:4px">${esc(L(lang, 'الفواتير المرسلة للاعتماد لا تُرحّل إلا باعتماد هذا المستخدم', 'Pending documents post only when this user approves them'))}</div></div>
        <div class="field"><label>${esc(L(lang, 'شعار الشركة', 'Company logo'))}</label>
          <input name="logo" type="file" accept="image/png,image/jpeg,image/svg+xml"/></div>
        <div class="field"><label>&nbsp;</label><div>${logoPreview}</div></div>
      </div></div>
    </div>
    <div class="card"><div class="card-head"><h2>${esc(L(lang, 'العملات', 'Currencies'))}</h2>
      <span class="muted" style="font-size:12px">${esc(L(lang, 'سعر الصرف مقابل العملة الأساسية', 'Rate against the base currency'))}</span></div>
      <div class="card-body flush"><div class="table-wrap"><table class="table">
        <thead><tr><th>${esc(L(lang, 'العملة', 'Currency'))}</th><th>${esc(L(lang, 'سعر الصرف', 'Rate'))}</th><th style="text-align:center">${esc(L(lang, 'أساسية', 'Base'))}</th></tr></thead>
        <tbody>${rows}</tbody></table></div></div>
      <div class="card-body muted" style="font-size:12px">${esc(L(lang, 'العملة الأساسية الحالية', 'Current base currency'))}: <b>${esc(base)}</b></div>
    </div>
    ${einvoiceCard(ctx)}
    <div class="form-actions"><button class="btn" type="submit">${esc(t('saveSettings'))}</button></div>
  </form>`
  const meta = {}
  for (const c of COUNTRIES) meta[c.code] = { vat: c.vat, cur: c.currency, weekend: c.weekendDays.join(', '), absence: c.absenceBasis }
  return page(ctx, {
    title: t('settings'),
    active: 'settings',
    body:
      body +
      `<script>
  var META = ${JSON.stringify(meta)};
  function updateHint(){
    var sel=document.getElementById('countrySel'), m=META[sel.value]; if(!m) return;
    var hint=document.getElementById('vatHint');
    if(hint) hint.textContent='${esc(L(lang, 'لا توجد نسبة موثّقة لهذه النسخة — النسبة المدخلة هي المستخدمة في الفواتير.', 'No verified rate ships with this version — the rate you enter is the one used on invoices.'))}'+' (${esc(L(lang, 'مرجع غير موثّق', 'unverified reference'))}: '+m.vat+'% · '+m.cur+')';
    var pn=document.getElementById('profileNote');
    if(pn) pn.textContent='${esc(L(lang, 'إعداد يدوي / غير موثّق — النسب والقواعد يضبطها العميل بنفسه', 'Manual / unverified — the tenant sets its own rates and rules'))}';
  }
  var cf=document.getElementById('countryFilter');
  if(cf){cf.addEventListener('input',function(){
    var q=cf.value.toLowerCase(), sel=document.getElementById('countrySel');
    Array.prototype.forEach.call(sel.options,function(o){ o.hidden = q && o.text.toLowerCase().indexOf(q)<0 });
  })}
</script>`,
  })
}


// ─────────────────────────────────────────────────── pay one invoice in one screen
const PAY_MAP = {
  sales_invoices: { voucher: 'receipt_vouchers', partner: 'customers', kind: 'invoice' },
  purchase_bills: { voucher: 'payment_vouchers', partner: 'suppliers', kind: 'bill' },
  invoices: { voucher: 'payments', partner: 'patients', kind: 'patient' },
}

function payPage(ctx, entKey, docId, opts) {
  const { tenant, lang, t } = ctx
  const map = PAY_MAP[entKey]
  if (!map) return null
  const ent = tenant.industryRef.entities[entKey]
  const doc = (tenant.collections[entKey] || []).find((d) => d.id === docId)
  if (!ent || !doc) return null
  const cur = baseCurrency(tenant)
  const paid = require('./accounting').paidAmounts(tenant)[doc.id] || 0
  const remaining = Math.round((Number(doc.base_total || 0) - paid) * 100) / 100
  const partner = (tenant.collections[map.partner] || []).find((p) => p.id === doc.partner_id) || {}
  const codes = (settingsOf(tenant).currencies || []).map((c) => c.code)
  const defCur = doc.currency || cur
  const defRate = TR.rateOf(tenant, defCur)
  const defAmount = Math.round((remaining / defRate) * 100) / 100
  const flash = opts && opts.flash
  const isBill = map.kind === 'bill'
  const label = isBill ? L(lang, 'سداد فاتورة مورد', 'Pay a supplier bill') : L(lang, 'تحصيل فاتورة', 'Collect an invoice')
  const methods = isBill
    ? [['bank', L(lang, 'تحويل بنكي', 'Bank transfer')], ['cash', L(lang, 'نقدي', 'Cash')]]
    : [['cash', L(lang, 'نقدي', 'Cash')], ['bank', L(lang, 'تحويل بنكي', 'Bank transfer')], ['wallet', L(lang, 'من المحفظة', 'Wallet')]]

  const body = `
  <div class="page-head"><div><div class="lead">${esc(label)}</div>
    <small class="muted">${esc(L(lang, 'سند واحد على فاتورة واحدة، بأي عملة من عملات النظام.', 'One voucher against one invoice, in any configured currency.'))}</small></div>
    <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}">${esc(L(lang, 'رجوع', 'Back'))}</a></div>
  ${flashBar(flash)}
  <div class="grid grid-2" style="align-items:start">
    ${card(
      L(lang, 'الفاتورة', 'Invoice'),
      `<div class="kv"><span>${esc(L(lang, 'الرقم', 'Number'))}</span><b>${esc(doc.number || '')}</b></div>
       <div class="kv"><span>${esc(isBill ? L(lang, 'المورد', 'Supplier') : L(lang, 'العميل', 'Customer'))}</span><b>${esc(partner.name || '')}</b></div>
       <div class="kv"><span>${esc(L(lang, 'التاريخ', 'Date'))}</span><b>${esc(fmtDate(doc.date, lang))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'الإجمالي', 'Total'))}</span><b>${esc(money(doc.base_total || 0, cur, lang))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'المدفوع', 'Paid'))}</span><b>${esc(money(paid, cur, lang))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'المتبقي', 'Remaining'))}</span><b style="color:#b45309">${esc(money(remaining, cur, lang))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'عملة الفاتورة', 'Invoice currency'))}</span><b>${esc(doc.currency || cur)}</b></div>`
    )}
    ${card(
      L(lang, 'الدفعة', 'Payment'),
      `<form method="post" action="/t/${esc(tenant.slug)}/pay/${esc(entKey)}/${esc(doc.id)}" class="form-grid one">
        <div class="field"><label>${esc(L(lang, 'العملة', 'Currency'))}</label>
          <select name="currency">${codes
            .map((c) => `<option value="${esc(c)}"${c === defCur ? ' selected' : ''}>${esc(c)} · ${esc(String(TR.rateOf(tenant, c)))}</option>`)
            .join('')}</select>
          <small>${esc(L(lang, 'سعر التحويل من إعدادات العملات', 'Rate comes from the currency settings'))}</small></div>
        <div class="field"><label>${esc(L(lang, 'المبلغ', 'Amount'))}</label>
          <input name="amount" type="number" step="0.01" value="${esc(defAmount)}" required/></div>
        <div class="field"><label>${esc(L(lang, 'التاريخ', 'Date'))}</label>
          <input name="date" type="date" value="${esc(doc.date || '')}" required/></div>
        <div class="field"><label>${esc(L(lang, 'الطريقة', 'Method'))}</label>
          <select name="method">${methods
            .map((m) => `<option value="${esc(m[0])}">${esc(m[1])}</option>`)
            .join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'ملاحظة', 'Note'))}</label>
          <input name="note" type="text" value=""/></div>
        <div class="form-actions"><button class="btn" type="submit">${esc(L(lang, 'تسجيل الدفعة', 'Record payment'))}</button></div>
      </form>`
    )}
  </div>`
  return page(ctx, { title: label, active: isBill ? 'purchase' : 'sales', body })
}

// ───────────────────────────────────────────────────────── invoice print / preview
function invoicePrint(ctx, entKey, docId, preview) {
  const { tenant, lang } = ctx
  const ent = (tenant.industryRef.entities || {})[entKey]
  const doc = (tenant.collections[entKey] || []).find((r) => r.id === docId)
  if (!doc || !ent) return null
  const cur = doc.currency || baseCurrency(tenant)
  const s = settingsOf(tenant)
  const logo = s.logo && s.logo.data ? `<img src="data:${s.logo.mime};base64,${s.logo.data}" style="height:56px"/>` : ''
  const partnerColl = ent.partner === 'suppliers' ? 'suppliers' : 'customers'
  const partner = (tenant.collections[partnerColl] || []).find((p) => p.id === doc.partner_id) || {}
  const isCN = doc.is_credit_note === 'yes'
  const original = doc.original_id ? (tenant.collections[entKey] || []).find((r) => r.id === doc.original_id) : null
  const prodName = (id) => ((tenant.collections.products || []).find((p) => p.id === id) || {}).name || ''
  const sizeName = (id) => {
    const z = (tenant.collections.product_sizes || []).find((x) => x.id === id)
    return z ? z.size || z.name || '' : ''
  }
  const rows = (doc.lines || [])
    .map((l) => {
      const qty = Number(l.qty || 0)
      const price = Number(l.price || 0)
      const disc = Number(l.discount_pct || 0)
      const amount = qty * price * (1 - disc / 100)
      return `<tr><td>${esc(l.desc || prodName(l.product_id) || '')}${l.size_id ? ' · ' + esc(sizeName(l.size_id)) : ''}</td>
        <td class="n">${esc(String(qty))}</td><td class="n">${esc(money(price, cur, lang))}</td>
        <td class="n">${disc ? esc(String(disc)) + '%' : ''}</td><td class="n b">${esc(money(amount, cur, lang))}</td></tr>`
    })
    .join('')
  const statusLabel = { draft: ['مسودة', 'Draft'], pending: ['بانتظار الاعتماد', 'Pending approval'], posted: ['مرحّلة', 'Posted'], paid: ['مدفوعة', 'Paid'] }[doc.status || 'draft'] || ['', '']
  const terms = { immediate: ['فوري', 'Immediate'], net15: ['صافي ١٥ يوم', 'Net 15'], net30: ['صافي ٣٠ يوم', 'Net 30'], net45: ['صافي ٤٥ يوم', 'Net 45'], net60: ['صافي ٦٠ يوم', 'Net 60'] }[doc.payment_terms] || ['', '']
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  const meta = [
    [L(lang, 'العميل', 'Customer'), partner.name || ''],
    [L(lang, 'التاريخ', 'Date'), doc.date || ''],
    [L(lang, 'تاريخ الاستحقاق', 'Due date'), doc.due_date || ''],
    [L(lang, 'شرط تجاري', 'Payment terms'), lang === 'en' ? terms[1] : terms[0]],
    [L(lang, 'شروط التجارة', 'Incoterm'), (doc.incoterm || '') + (doc.incoterm_place ? ' · ' + doc.incoterm_place : '')],
    [L(lang, 'طريقة الدفع', 'Payment method'), doc.payment_method || ''],
    [L(lang, 'مندوب المبيعات', 'Salesperson'), doc.sales_rep || ''],
    [L(lang, 'فريق المبيعات', 'Sales team'), doc.sales_team || ''],
    [L(lang, 'رقم العميل المرجعي', 'Customer reference'), doc.client_ref || ''],
    [L(lang, 'مرجع خارجي', 'External reference'), doc.external_ref || ''],
    [L(lang, 'الحالة', 'Status'), lang === 'en' ? statusLabel[1] : statusLabel[0]],
    [L(lang, 'العملة', 'Currency'), cur],
  ]
    .filter((m) => m[1])
    .map((m) => `<div><b>${esc(m[0])}:</b> ${esc(String(m[1]))}</div>`)
    .join('')
  const banner = preview
    ? `<div style="background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;padding:8px 12px;border-radius:8px;font-size:12px;margin-bottom:12px">${esc(L(lang, 'معاينة — لم تُرحّل بعد', 'Preview — not posted'))}</div>`
    : ''
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"/>
<title>${esc(doc.number || '')} · ${esc(tenant.name)}</title>
<style>
 @page{size:A4;margin:14mm}
 body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#111827;margin:0;padding:${preview ? '10px' : '0'}}
 .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #4f46e5;padding-bottom:12px}
 h1{font-size:20px;margin:0 0 4px}
 .muted{color:#6b7280;font-size:12px}
 .cn{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:2px 10px;font-size:12px;margin-top:6px}
 .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:14px 0;font-size:12px}
 table{width:100%;border-collapse:collapse;font-size:12px}
 th{background:#f1f5f9;text-align:${lang === 'en' ? 'left' : 'right'};padding:8px 6px;border-bottom:1px solid #cbd5e1}
 td{padding:7px 6px;border-bottom:1px solid #e5e7eb}
 td.n,th.n{text-align:${lang === 'en' ? 'right' : 'left'};font-variant-numeric:tabular-nums}
 .b{font-weight:700}
 .tot{margin-top:14px;display:flex;gap:10px;justify-content:flex-end;font-size:12.5px;flex-wrap:wrap}
 .tot div{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px}
 .tot .final{background:#eef2ff;border-color:#c7d2fe;font-weight:700}
 .foot{margin-top:26px;font-size:11.5px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:10px}
 .mono{font-family:ui-monospace,Menlo,monospace}
</style></head><body>
${banner}
<div class="head">
  <div><h1>${esc(tenant.name)}</h1>
    <div class="muted">${esc(isCN ? L(lang, 'إشعار مدين', 'Credit note') : L(lang, 'فاتورة بيع', 'Sales invoice'))} · <span class="mono">${esc(doc.number || '')}</span></div>
    ${original ? `<div class="cn">${esc(L(lang, 'مرتبط بالمستند', 'Linked to'))}: <span class="mono">${esc(original.number || '')}</span></div>` : ''}
  </div>
  <div>${logo}</div>
</div>
<div class="meta">${meta}</div>
<table><thead><tr>
  <th>${esc(L(lang, 'البيان', 'Description'))}</th><th class="n">${esc(L(lang, 'الكمية', 'Qty'))}</th>
  <th class="n">${esc(L(lang, 'سعر الوحدة', 'Unit price'))}</th><th class="n">${esc(L(lang, 'خصم', 'Disc'))}</th>
  <th class="n">${esc(L(lang, 'الإجمالي', 'Amount'))}</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="tot">
  <div>${esc(L(lang, 'قبل الخصم', 'Subtotal'))}: <b>${esc(money(doc.subtotal, cur, lang))}</b></div>
  <div>${esc(L(lang, 'الخصم', 'Discount'))}: <b>${esc(money(doc.discount, cur, lang))}</b></div>
  <div>${esc(L(lang, 'الضريبة', 'VAT'))}: <b>${esc(money(doc.vat, cur, lang))}</b></div>
  <div class="final">${esc(L(lang, 'الإجمالي', 'Total'))}: <b>${esc(money(doc.total, cur, lang))}</b></div>
</div>
${doc.notes ? `<div class="foot">${esc(doc.notes)}</div>` : ''}
<div class="foot">${esc(L(lang, 'صدر من', 'Issued from'))} ${esc(tenant.name)} · ${esc(new Date().toISOString().slice(0, 10))}</div>
</body></html>`
}

module.exports = {
 partnerPage, statementPage, statementPrint, invoicePrint, productPage, walletPage, settingsPage, payPage, alertsPage, adjustPage, postAdjustment, PAY_MAP }
