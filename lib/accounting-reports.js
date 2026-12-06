'use strict'
// Accounting reports: a hub that lists every report with a period filter, plus
// the three reports that are built from the journal itself — trial balance,
// journal book and general ledger. Everything else reuses the trading reports
// engine so there are no placeholders: each card opens a real, populated page.
const { esc, card, table, badge, icon, kpi } = require('./ui')
const { money, fmtDate } = require('./i18n')
const ACC = require('./accounting')
const TRD = require('./trading')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function monthStart() {
  return new Date().toISOString().slice(0, 8) + '01'
}

function r2(v) {
  return Math.round(Number(v || 0) * 100) / 100
}

function periodOf(params) {
  const from = (params && params.from) || monthStart()
  const to = (params && params.to) || today()
  return { from, to }
}

function entries(tenant) {
  return (tenant.collections.journal || []).slice()
}

function inRange(day, from, to) {
  const d = String(day || '').slice(0, 10)
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

function accountMap(tenant) {
  const map = {}
  for (const a of tenant.collections.accounts || []) map[a.id] = a
  return map
}

function accountOf(map, id) {
  const a = map[id]
  if (a) return a
  const code = String(id || '').replace('acc-', '')
  return { id, code, ar: code, en: code, type: 'expense' }
}

// balances inside the period, plus the opening balance carried from before it
function periodBalances(tenant, from, to) {
  const map = accountMap(tenant)
  const rows = {}
  const touch = (id) => {
    if (!rows[id]) rows[id] = { account: accountOf(map, id), opening: 0, debit: 0, credit: 0 }
    return rows[id]
  }
  for (const je of entries(tenant)) {
    const day = String(je.date || '').slice(0, 10)
    for (const l of je.lines || []) {
      const row = touch(l.account)
      const d = Number(l.debit || 0)
      const c = Number(l.credit || 0)
      if (from && day < from) {
        row.opening += d - c
      } else if (!to || day <= to) {
        row.debit += d
        row.credit += c
      }
    }
  }
  return Object.values(rows)
    .map((r) => ({
      account: r.account,
      opening: r2(r.opening),
      debit: r2(r.debit),
      credit: r2(r.credit),
      closing: r2(r.opening + r.debit - r.credit),
    }))
    .filter((r) => r.opening || r.debit || r.credit)
    .sort((a, b) => String(a.account.code).localeCompare(String(b.account.code)))
}

// ── hub ───────────────────────────────────────────────────────────────
const GROUPS = [
  {
    title: ['المحاسبة والدفاتر', 'Accounting and books'],
    items: [
      { key: 'tb', ar: 'ميزان المراجعة', en: 'Trial balance', href: '/accounting/reports/tb', note: ['مدين ودائن ورصيد لكل حساب في الفترة', 'Debit, credit and balance per account in the period'] },
      { key: 'journal', ar: 'دفتر اليومية', en: 'Journal book', href: '/accounting/reports/journal', note: ['كل القيود في الفترة بسطورها', 'Every entry in the period with its lines'] },
      { key: 'ledger', ar: 'الأستاذ', en: 'General ledger', href: '/accounting/reports/ledger', note: ['حركة حساب واحد ورصيده الجاري', 'One account movement with a running balance'] },
      { key: 'aging', ar: 'أعمار الديون', en: 'Aging', href: '/reports/view?type=aging', note: ['مستحق على العملاء والموردين بالمدة', 'Receivables and payables by age'] },
      { key: 'tax', ar: 'ضريبة القيمة المضافة', en: 'VAT report', href: '/reports/view?type=tax', note: ['ضريبة المخرجات والمدخلات والصافي', 'Output, input and net VAT'] },
      { key: 'profit', ar: 'الأرباح والخسائر', en: 'Profit and loss', href: '/reports/view?type=profit', note: ['الإيرادات والمصروفات وصافي الربح', 'Revenue, expenses and profit'] },
    ],
  },
  {
    title: ['المبيعات', 'Sales'],
    items: [
      { key: 'sales', ar: 'تقرير المبيعات', en: 'Sales report', href: '/reports/view?type=sales_detail', note: ['كل بند فاتورة بيع في الفترة', 'Every invoice line in the period'] },
      { key: 'sales_cust', ar: 'المبيعات حسب العميل', en: 'Sales by customer', href: '/reports/view?type=sales_by_customer', note: ['إجمالي كل عميل', 'Totals per customer'] },
      { key: 'sales_prod', ar: 'المبيعات حسب الصنف', en: 'Sales by product', href: '/reports/view?type=sales_by_product', note: ['الكمية والإيراد لكل صنف', 'Qty and revenue per product'] },
      { key: 'returns', ar: 'المرتجعات', en: 'Returns', href: '/reports/view?type=returns', note: ['مرتجعات البيع والشراء', 'Sales and purchase returns'] },
      { key: 'revenue_acc', ar: 'الإيرادات حسب الحساب', en: 'Revenue by account', href: '/reports/view?type=revenues_by_category', note: ['الإيراد موزّع على حسابات الشجرة', 'Revenue split by chart account'] },
    ],
  },
  {
    title: ['المشتريات والمصروفات', 'Purchases and expenses'],
    items: [
      { key: 'purch', ar: 'تقرير المشتريات', en: 'Purchases report', href: '/reports/view?type=purchases_detail', note: ['كل بند فاتورة شراء في الفترة', 'Every bill line in the period'] },
      { key: 'purch_sup', ar: 'المشتريات حسب المورد', en: 'Purchases by supplier', href: '/reports/view?type=purchases_by_supplier', note: ['إجمالي كل مورد', 'Totals per supplier'] },
      { key: 'exp_acc', ar: 'المصروفات حسب الحساب', en: 'Expenses by account', href: '/reports/view?type=expenses_by_category', note: ['المصروف موزّع على الحسابات', 'Expenses split by account'] },
      { key: 'balances', ar: 'أرصدة العملاء والموردين', en: 'Partner balances', href: '/reports/view?type=partner_balances', note: ['المستحق لكل عميل ومورد', 'Balance per customer and supplier'] },
    ],
  },
  {
    title: ['المخزون', 'Inventory'],
    items: [
      { key: 'stock', ar: 'تقرير المخزون', en: 'Stock valuation', href: '/reports/view?type=inventory_stock', note: ['الكمية وقيمة كل صنف', 'Qty and value per product'] },
      { key: 'moves', ar: 'حركات المخزون', en: 'Stock movements', href: '/reports/view?type=stock_moves', note: ['داخل وخارج المخزن', 'Stock in and out'] },
      { key: 'low', ar: 'الأصناف المنخفضة والنافذة', en: 'Low and out of stock', href: '/reports/view?type=low_stock', note: ['أصناف تحت حد الطلب', 'Items under the reorder point'] },
      { key: 'item_profit', ar: 'ربحية الأصناف', en: 'Item profitability', href: '/reports/view?type=item_profit', note: ['هامش كل صنف', 'Margin per product'] },
    ],
  },
]

function hubPage(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const slug = tenant.slug
  const sections = GROUPS.map((g) => {
    const cards = g.items
      .map((it) => {
        const sep = it.href.includes('?') ? '&' : '?'
        const href = '/t/' + slug + it.href + sep + 'from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to)
        return `<a class="act-card" href="${esc(href)}">
          <div class="act-ico" style="background:#0e7490">${icon('reports')}</div>
          <h3>${esc(L(lang, it.ar, it.en))}</h3>
          <p>${esc(L(lang, it.note[0], it.note[1]))}</p>
        </a>`
      })
      .join('')
    return `<h3 style="font-size:13.5px;color:var(--ink-3);margin:20px 0 10px">${esc(L(lang, g.title[0], g.title[1]))}</h3>
      <div class="act-grid">${cards}</div>`
  }).join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'التقارير', 'Reports'))}</h2>
      <div class="lead">${esc(L(lang, 'كل تقرير بفلتر فترة، وكلها بتفتح بيانات النشاط نفسه', 'Every report with a period filter, all running on this tenant data'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/accounting">${esc(L(lang, 'المحاسبة', 'Accounting'))}</a></div>
  </div>
  <form method="get" action="/t/${slug}/accounting/reports" class="card"><div class="card-body">
    <div class="form-grid">
      <div class="field"><label>${esc(L(lang, 'من تاريخ', 'From'))}</label><input type="date" name="from" value="${esc(from)}"/></div>
      <div class="field"><label>${esc(L(lang, 'إلى تاريخ', 'To'))}</label><input type="date" name="to" value="${esc(to)}"/></div>
      <div class="field"><label>&nbsp;</label><button class="btn" type="submit">${esc(L(lang, 'طبّق الفترة', 'Apply period'))}</button></div>
    </div>
    <div class="muted" style="font-size:12px">${esc(L(lang, 'الفترة المختارة بتتطبق على كل التقارير اللي هتفتحها من هنا.', 'The chosen period is carried into every report you open from here.'))}</div>
  </div></form>
  ${sections}`
  return require('./pages-tenant').tenantPage(ctx, { title: L(lang, 'التقارير', 'Reports'), active: 'accounting', body, crumbs: [
    { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
    { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + slug + '/accounting' },
    { label: L(lang, 'التقارير', 'Reports') },
  ] })
}

// ── trial balance ─────────────────────────────────────────────────────
function tbPage(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const slug = tenant.slug
  const rows = periodBalances(tenant, from, to)
  const cur = TRD.baseCurrency(tenant)
  const totalD = r2(rows.reduce((s, r) => s + r.debit, 0))
  const totalC = r2(rows.reduce((s, r) => s + r.credit, 0))
  const order = ['asset', 'liability', 'equity', 'revenue', 'expense']
  const label = { asset: ['أصول', 'Assets'], liability: ['التزامات', 'Liabilities'], equity: ['حقوق ملكية', 'Equity'], revenue: ['إيرادات', 'Revenue'], expense: ['مصروفات', 'Expenses'] }
  let body = ''
  for (const type of order) {
    const list = rows.filter((r) => (r.account.type || 'expense') === type)
    if (!list.length) continue
    body += `<tr class="olist-group"><td colspan="3">${esc(L(lang, label[type][0], label[type][1]))} · ${list.length}</td>
      <td class="end"><b class="num">${esc(money(r2(list.reduce((s, r) => s + r.debit, 0)), cur, lang))}</b></td>
      <td class="end"><b class="num">${esc(money(r2(list.reduce((s, r) => s + r.credit, 0)), cur, lang))}</b></td>
      <td class="end"><b class="num">${esc(money(r2(list.reduce((s, r) => s + r.closing, 0)), cur, lang))}</b></td></tr>`
    for (const r of list) {
      body += `<tr>
        <td class="mono">${esc(r.account.code)}</td>
        <td>${esc(lang === 'en' ? r.account.en || r.account.ar : r.account.ar || r.account.en)}</td>
        <td class="end"><span class="num">${esc(money(r.opening, cur, lang))}</span></td>
        <td class="end"><span class="num">${esc(money(r.debit, cur, lang))}</span></td>
        <td class="end"><span class="num">${esc(money(r.credit, cur, lang))}</span></td>
        <td class="end"><b class="num">${esc(money(r.closing, cur, lang))}</b></td>
      </tr>`
    }
  }
  const content = rows.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'الكود', 'Code'))}</th>
          <th>${esc(L(lang, 'الحساب', 'Account'))}</th>
          <th class="end">${esc(L(lang, 'رصيد افتتاحي', 'Opening'))}</th>
          <th class="end">${esc(L(lang, 'مدين', 'Debit'))}</th>
          <th class="end">${esc(L(lang, 'دائن', 'Credit'))}</th>
          <th class="end">${esc(L(lang, 'الرصيد', 'Balance'))}</th>
        </tr></thead><tbody>${body}</tbody>
        <tfoot><tr>
          <td colspan="3"><b>${esc(L(lang, 'الإجمالي', 'Total'))}</b></td>
          <td class="end"><b class="num">${esc(money(totalD, cur, lang))}</b></td>
          <td class="end"><b class="num">${esc(money(totalC, cur, lang))}</b></td>
          <td class="end"></td>
        </tr></tfoot></table></div>`
    : `<div class="empty">${esc(L(lang, 'مفيش حركة في الفترة دي', 'No movement in this period'))}</div>`
  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'ميزان المراجعة', 'Trial balance'),
    active: 'accounting',
    body: `<div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'ميزان المراجعة', 'Trial balance'))}</h2>
        <div class="lead">${esc(from)} → ${esc(to)} · ${rows.length} ${esc(L(lang, 'حساب', 'accounts'))}</div></div>
            <div class="toolbar">
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/tb/print?from=${esc(from)}&to=${esc(to)}" target="_blank">PDF</a>
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/tb/export.xlsx?from=${esc(from)}&to=${esc(to)}">Excel</a>
        <a class="ghost-btn" href="/t/${slug}/accounting/reports?from=${esc(from)}&to=${esc(to)}">${esc(L(lang, 'كل التقارير', 'All reports'))}</a>
      </div></div>
      ${card('', content, { flush: true })}`,
    crumbs: [
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + slug + '/accounting' },
      { label: L(lang, 'التقارير', 'Reports'), href: '/t/' + slug + '/accounting/reports' },
      { label: L(lang, 'ميزان المراجعة', 'Trial balance') },
    ],
  })
}

// ── journal book ──────────────────────────────────────────────────────
function journalBookPage(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const slug = tenant.slug
  const cur = TRD.baseCurrency(tenant)
  const map = accountMap(tenant)
  const list = entries(tenant)
    .filter((e) => inRange(e.date, from, to))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))
  const totalD = r2(list.reduce((s, e) => s + (e.lines || []).reduce((x, l) => x + Number(l.debit || 0), 0), 0))
  let body = ''
  for (const e of list) {
    const lines = e.lines || []
    body += `<tr class="olist-group"><td colspan="2"><b class="mono">${esc(e.number)}</b> · ${esc(e.memo || '')}</td>
      <td>${esc(fmtDate(e.date, lang))}</td><td class="end"></td><td class="end"></td></tr>`
    for (const l of lines) {
      const a = accountOf(map, l.account)
      body += `<tr>
        <td class="mono">${esc(a.code)}</td>
        <td>${esc(lang === 'en' ? a.en || a.ar : a.ar || a.en)}</td>
        <td class="muted">${esc(l.desc || '')}</td>
        <td class="end"><span class="num">${l.debit ? esc(money(l.debit, cur, lang)) : ''}</span></td>
        <td class="end"><span class="num">${l.credit ? esc(money(l.credit, cur, lang)) : ''}</span></td>
      </tr>`
    }
  }
  const content = list.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>${esc(L(lang, 'الكود', 'Code'))}</th><th>${esc(L(lang, 'الحساب', 'Account'))}</th>
          <th>${esc(L(lang, 'البيان', 'Description'))}</th>
          <th class="end">${esc(L(lang, 'مدين', 'Debit'))}</th><th class="end">${esc(L(lang, 'دائن', 'Credit'))}</th></tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr><td colspan="3"><b>${esc(L(lang, 'إجمالي مدين', 'Total debit'))}</b></td>
          <td class="end"><b class="num">${esc(money(totalD, cur, lang))}</b></td><td class="end"></td></tr></tfoot></table></div>`
    : `<div class="empty">${esc(L(lang, 'مفيش قيود في الفترة دي', 'No entries in this period'))}</div>`
  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'دفتر اليومية', 'Journal book'),
    active: 'accounting',
    body: `<div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'دفتر اليومية', 'Journal book'))}</h2>
        <div class="lead">${esc(from)} → ${esc(to)} · ${list.length} ${esc(L(lang, 'قيد', 'entries'))}</div></div>
            <div class="toolbar">
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/journal/print?from=${esc(from)}&to=${esc(to)}" target="_blank">PDF</a>
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/journal/export.xlsx?from=${esc(from)}&to=${esc(to)}">Excel</a>
        <a class="ghost-btn" href="/t/${slug}/accounting/reports?from=${esc(from)}&to=${esc(to)}">${esc(L(lang, 'كل التقارير', 'All reports'))}</a>
      </div></div>
      ${card('', content, { flush: true })}`,
    crumbs: [
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + slug + '/accounting' },
      { label: L(lang, 'التقارير', 'Reports'), href: '/t/' + slug + '/accounting/reports' },
      { label: L(lang, 'دفتر اليومية', 'Journal book') },
    ],
  })
}

// ── general ledger ────────────────────────────────────────────────────
function ledgerPage(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const slug = tenant.slug
  const cur = TRD.baseCurrency(tenant)
  const map = accountMap(tenant)
  const all = entries(tenant)
  const used = {}
  for (const e of all) for (const l of e.lines || []) used[l.account] = true
  const accounts = Object.keys(used)
    .map((id) => accountOf(map, id))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
  const picked = (params && params.account) || (accounts[0] && accounts[0].id) || ''
  const acc = accountOf(map, picked)

  let opening = 0
  const rows = []
  for (const e of all.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))) {
    for (const l of e.lines || []) {
      if (l.account !== picked) continue
      const d = Number(l.debit || 0)
      const c = Number(l.credit || 0)
      const day = String(e.date || '').slice(0, 10)
      if (from && day < from) {
        opening += d - c
        continue
      }
      if (to && day > to) continue
      rows.push({ date: e.date, number: e.number, memo: e.memo || l.desc || '', debit: d, credit: c })
    }
  }
  let run = opening
  for (const r of rows) {
    run = r2(run + r.debit - r.credit)
    r.balance = run
  }
  const totalD = r2(rows.reduce((s, r) => s + r.debit, 0))
  const totalC = r2(rows.reduce((s, r) => s + r.credit, 0))

  const picker = `<form method="get" action="/t/${slug}/accounting/reports/ledger" class="listbar">
    <select name="account">${accounts
      .map((a) => `<option value="${esc(a.id)}"${a.id === picked ? ' selected' : ''}>${esc(a.code + ' · ' + (lang === 'en' ? a.en || a.ar : a.ar || a.en))}</option>`)
      .join('')}</select>
    <input type="date" name="from" value="${esc(from)}"/>
    <input type="date" name="to" value="${esc(to)}"/>
    <button class="btn" type="submit">${esc(L(lang, 'اعرض', 'Show'))}</button>
  </form>`

  const content = rows.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>${esc(L(lang, 'التاريخ', 'Date'))}</th><th>${esc(L(lang, 'المستند', 'Entry'))}</th>
          <th>${esc(L(lang, 'البيان', 'Description'))}</th>
          <th class="end">${esc(L(lang, 'مدين', 'Debit'))}</th><th class="end">${esc(L(lang, 'دائن', 'Credit'))}</th>
          <th class="end">${esc(L(lang, 'الرصيد', 'Balance'))}</th></tr></thead>
        <tbody>
          <tr class="olist-group"><td colspan="5">${esc(L(lang, 'رصيد افتتاحي', 'Opening balance'))}</td><td class="end"><b class="num">${esc(money(opening, cur, lang))}</b></td></tr>
          ${rows
            .map(
              (r) => `<tr><td>${esc(fmtDate(r.date, lang))}</td><td class="mono">${esc(r.number)}</td>
              <td>${esc(r.memo)}</td>
              <td class="end"><span class="num">${r.debit ? esc(money(r.debit, cur, lang)) : ''}</span></td>
              <td class="end"><span class="num">${r.credit ? esc(money(r.credit, cur, lang)) : ''}</span></td>
              <td class="end"><b class="num">${esc(money(r.balance, cur, lang))}</b></td></tr>`
            )
            .join('')}
        </tbody>
        <tfoot><tr><td colspan="3"><b>${esc(L(lang, 'الإجمالي', 'Total'))}</b></td>
          <td class="end"><b class="num">${esc(money(totalD, cur, lang))}</b></td>
          <td class="end"><b class="num">${esc(money(totalC, cur, lang))}</b></td>
          <td class="end"><b class="num">${esc(money(r2(opening + totalD - totalC), cur, lang))}</b></td></tr></tfoot></table></div>`
    : `<div class="empty">${esc(L(lang, 'مفيش حركة على الحساب ده في الفترة', 'No movement on this account in the period'))}</div>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'الأستاذ', 'General ledger'),
    active: 'accounting',
    body: `<div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'الأستاذ', 'General ledger'))}</h2>
        <div class="lead">${esc(acc.code + ' · ' + (lang === 'en' ? acc.en || acc.ar : acc.ar || acc.en))} · ${esc(from)} → ${esc(to)}</div></div>
            <div class="toolbar">
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/ledger/print?from=${esc(from)}&to=${esc(to)}&account=${encodeURIComponent(picked)}" target="_blank">PDF</a>
        <a class="btn btn-line" href="/t/${slug}/accounting/reports/ledger/export.xlsx?from=${esc(from)}&to=${esc(to)}&account=${encodeURIComponent(picked)}">Excel</a>
        <a class="ghost-btn" href="/t/${slug}/accounting/reports?from=${esc(from)}&to=${esc(to)}">${esc(L(lang, 'كل التقارير', 'All reports'))}</a>
      </div></div>
      ${card('', picker)}${card('', content, { flush: true })}`,
    crumbs: [
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + slug + '/accounting' },
      { label: L(lang, 'التقارير', 'Reports'), href: '/t/' + slug + '/accounting/reports' },
      { label: L(lang, 'الأستاذ', 'General ledger') },
    ],
  })
}

// ── exports: one structure feeds the Excel file and the printable PDF ──
function tbSheet(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const cur = TRD.baseCurrency(tenant)
  let rows = periodBalances(tenant, from, to)
  if (params && params.account) {
    const acc = (tenant.collections.accounts || []).find((a) => a.id === params.account || a.code === params.account)
    if (acc) rows = rows.filter((r) => r.account.id === acc.id || r.account.code === acc.code)
  }
  return {
    title: L(lang, 'ميزان المراجعة', 'Trial balance'),
    columns: [
      { label: L(lang, 'الكود', 'Code'), get: (r) => r.account.code },
      { label: L(lang, 'الحساب', 'Account'), get: (r) => (lang === 'en' ? r.account.en || r.account.ar : r.account.ar || r.account.en) },
      { label: L(lang, 'رصيد افتتاحي', 'Opening'), get: (r) => r.opening, num: true },
      { label: L(lang, 'مدين', 'Debit'), get: (r) => r.debit, num: true },
      { label: L(lang, 'دائن', 'Credit'), get: (r) => r.credit, num: true },
      { label: L(lang, 'الرصيد الختامي', 'Closing'), get: (r) => r.closing, num: true },
    ],
    rows,
    totals: {
      debit: r2(rows.reduce((s, r) => s + r.debit, 0)),
      credit: r2(rows.reduce((s, r) => s + r.credit, 0)),
    },
    cur,
    from,
    to,
  }
}

function journalSheet(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const map = accountMap(tenant)
  const list = entries(tenant)
    .filter((e) => inRange(e.date, from, to))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))
  const rows = []
  for (const e of list) {
    for (const l of e.lines || []) {
      const a = accountOf(map, l.account)
      rows.push({ date: e.date, number: e.number, memo: e.memo || l.desc || '', account: a.code + ' · ' + (lang === 'en' ? a.en || a.ar : a.ar || a.en), debit: Number(l.debit || 0), credit: Number(l.credit || 0) })
    }
  }
  return {
    title: L(lang, 'دفتر اليومية', 'Journal book'),
    columns: [
      { label: L(lang, 'التاريخ', 'Date'), get: (r) => r.date },
      { label: L(lang, 'القيد', 'Entry'), get: (r) => r.number },
      { label: L(lang, 'الحساب', 'Account'), get: (r) => r.account },
      { label: L(lang, 'البيان', 'Description'), get: (r) => r.memo },
      { label: L(lang, 'مدين', 'Debit'), get: (r) => r.debit, num: true },
      { label: L(lang, 'دائن', 'Credit'), get: (r) => r.credit, num: true },
    ],
    rows,
    totals: { debit: r2(rows.reduce((s, r) => s + r.debit, 0)), credit: r2(rows.reduce((s, r) => s + r.credit, 0)) },
    cur: TRD.baseCurrency(tenant),
    from,
    to,
  }
}

function ledgerSheet(ctx, params) {
  const { tenant, lang } = ctx
  const { from, to } = periodOf(params)
  const map = accountMap(tenant)
  const all = entries(tenant)
  const used = {}
  for (const e of all) for (const l of e.lines || []) used[l.account] = true
  const accounts = Object.keys(used)
    .map((id) => accountOf(map, id))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
  const picked = (params && params.account) || (accounts[0] && accounts[0].id) || ''
  const acc = accountOf(map, picked)
  let opening = 0
  const rows = []
  for (const e of all.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))) {
    for (const l of e.lines || []) {
      if (l.account !== picked) continue
      const d = Number(l.debit || 0)
      const c = Number(l.credit || 0)
      const day = String(e.date || '').slice(0, 10)
      if (from && day < from) {
        opening += d - c
        continue
      }
      if (to && day > to) continue
      rows.push({ date: e.date, number: e.number, memo: e.memo || l.desc || '', debit: d, credit: c })
    }
  }
  let run = opening
  for (const r of rows) {
    run = r2(run + r.debit - r.credit)
    r.balance = run
  }
  return {
    title: L(lang, 'الأستاذ', 'General ledger') + ' · ' + acc.code,
    columns: [
      { label: L(lang, 'التاريخ', 'Date'), get: (r) => r.date },
      { label: L(lang, 'القيد', 'Entry'), get: (r) => r.number },
      { label: L(lang, 'البيان', 'Description'), get: (r) => r.memo },
      { label: L(lang, 'مدين', 'Debit'), get: (r) => r.debit, num: true },
      { label: L(lang, 'دائن', 'Credit'), get: (r) => r.credit, num: true },
      { label: L(lang, 'الرصيد الجاري', 'Running balance'), get: (r) => r.balance, num: true },
    ],
    rows,
    opening,
    totals: { debit: r2(rows.reduce((s, r) => s + r.debit, 0)), credit: r2(rows.reduce((s, r) => s + r.credit, 0)) },
    cur: TRD.baseCurrency(tenant),
    from,
    to,
  }
}

function sheetFor(ctx, kind, params) {
  if (kind === 'journal') return journalSheet(ctx, params)
  if (kind === 'ledger') return ledgerSheet(ctx, params)
  return tbSheet(ctx, params)
}

function exportRowsFor(ctx, kind, params) {
  const sh = sheetFor(ctx, kind, params)
  const rows = [sh.columns.map((c) => c.label)]
  for (const r of sh.rows) rows.push(sh.columns.map((c) => (c.get(r) == null ? '' : c.get(r))))
  rows.push([])
  rows.push([(ctx.lang === 'en' ? 'Rows' : 'عدد السطور') + ': ' + sh.rows.length])
  let n = 0
  const totRow = [ctx.lang === 'en' ? 'Totals' : 'الإجماليات']
  for (const c of sh.columns.slice(1)) {
    if (!c.num) totRow.push('')
    else totRow.push(n++ === 0 ? sh.totals.debit : sh.totals.credit)
  }
  rows.push(totRow)
  rows.push([(ctx.lang === 'en' ? 'Period' : 'الفترة') + ': ' + sh.from + ' → ' + sh.to])
  return { rows, title: sh.title }
}

function printHtml(ctx, kind, params) {
  const { tenant, lang } = ctx
  const sh = sheetFor(ctx, kind, params)
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  const ths = sh.columns.map((c) => `<th${c.num ? ' class="n"' : ''}>${esc(c.label)}</th>`).join('')
  const trs = sh.rows
    .map((r) => `<tr>${sh.columns.map((c) => `<td${c.num ? ' class="n"' : ''}>${esc(c.get(r) == null ? '' : c.get(r))}</td>`).join('')}</tr>`)
    .join('')
  let tn = 0
  const totCells = sh.columns
    .map((c, i) => {
      if (i === 0) return `<td class="b">${esc(lang === 'en' ? 'Totals' : 'الإجماليات')}</td>`
      if (!c.num) return '<td></td>'
      const val = tn++ === 0 ? sh.totals.debit : sh.totals.credit
      return `<td class="n b">${esc(val == null ? '' : val)}</td>`
    })
    .join('')
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"/>
<title>${esc(sh.title)} · ${esc(tenant.name)}</title>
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
<div class="head"><div><h1>${esc(sh.title)}</h1>
<div class="muted">${esc(tenant.name)} · ${esc(sh.from + ' → ' + sh.to)} · ${esc(sh.cur)} · ${sh.rows.length} ${esc(lang === 'en' ? 'rows' : 'سطر')}</div></div>
<div class="muted">${esc(fmtDate(new Date().toISOString().slice(0, 10), lang))}</div></div>
<table><thead><tr>${ths}</tr></thead><tbody>${trs}
<tr style="background:#f8fafc">${totCells}</tr></tbody></table>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

module.exports = { hubPage, tbPage, journalBookPage, ledgerPage, periodBalances, exportRowsFor, printHtml, sheetFor }
