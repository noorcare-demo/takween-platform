'use strict'
// Sales, the way Odoo does it: quotation → sales order → invoice, with the
// quotation form, its status bar and buttons, the Odoo list columns with a
// totals footer, a kanban view, and pricelists / discounts / payment terms /
// taxes that actually drive the maths.
const { esc, card, table, badge, icon } = require('./ui')
const { money, fmtDate } = require('./i18n')
const ACC = require('./accounting')
const TRD = require('./trading')
const FU = require('./followups')
const CHT = require('./chatter')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function r2(v) {
  return Math.round(Number(v || 0) * 100) / 100
}

// The unit shown on a document line comes from the UoM master, so renaming or
// adding a unit there changes every screen that prints it.
const UOM_LABELS = { piece: ['قطعة', 'Piece'], dozen: ['دستة', 'Dozen'], carton: ['كرتون', 'Carton'], pack: ['عبوة', 'Pack'], bottle: ['زجاجة', 'Bottle'], sack: ['شيكارة', 'Sack'], kg: ['كجم', 'Kg'], g: ['جرام', 'Gram'], ton: ['طن', 'Ton'], liter: ['لتر', 'Liter'], meter: ['متر', 'Meter'] }
function uomText(tenant, p, lang) {
  if (!p) return ''
  const list = (tenant.collections && tenant.collections.uoms) || []
  const u = list.find((x) => x.id === p.uom_id) || list.find((x) => x.code === p.uom)
  const code = (u && u.code) || p.uom
  const pair = UOM_LABELS[code]
  if (pair) return lang === 'en' ? pair[1] : pair[0]
  return (u && u.name) || ''
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

// ── settings that change the maths ────────────────────────────────────
const DEFAULT_SETTINGS = {
  allow_discount: true,
  pricelists: [
    { id: 'pl-retail', name: 'قائمة التجزئة', en: 'Retail pricelist', discount_pct: 0 },
    { id: 'pl-wholesale', name: 'قائمة الجملة', en: 'Wholesale pricelist', discount_pct: 5 },
    { id: 'pl-vip', name: 'قائمة كبار العملاء', en: 'Key accounts pricelist', discount_pct: 10 },
  ],
  payment_terms: [
    { code: 'immediate', ar: 'دفع فوري', en: 'Immediate', days: 0 },
    { code: 'net15', ar: 'صافي ١٥ يوم', en: '15 days', days: 15 },
    { code: 'net30', ar: 'صافي ٣٠ يوم', en: '30 days', days: 30 },
    { code: 'net60', ar: 'صافي ٦٠ يوم', en: '60 days', days: 60 },
  ],
  taxes: [
    { id: 'tax-15', ar: 'ضريبة القيمة المضافة ١٥٪', en: 'VAT 15%', rate: 15 },
    { id: 'tax-0', ar: 'معفاة ٠٪', en: 'Exempt 0%', rate: 0 },
  ],
  default_tax: 'tax-15',
  salespeople: ['سامي العتيبي', 'هدى الشمري'],
}

function salesSettings(tenant) {
  tenant.settings = tenant.settings || {}
  const cur = tenant.settings.sales || {}
  tenant.settings.sales = Object.assign({}, DEFAULT_SETTINGS, cur, {
    pricelists: cur.pricelists || DEFAULT_SETTINGS.pricelists,
    payment_terms: cur.payment_terms || DEFAULT_SETTINGS.payment_terms,
    taxes: cur.taxes || DEFAULT_SETTINGS.taxes,
    salespeople: cur.salespeople || DEFAULT_SETTINGS.salespeople,
  })
  return tenant.settings.sales
}

function pricelistOf(tenant, id) {
  const s = salesSettings(tenant)
  return s.pricelists.find((p) => p.id === id) || s.pricelists[0]
}

function taxOf(tenant, id) {
  const s = salesSettings(tenant)
  return s.taxes.find((t) => t.id === id) || s.taxes.find((t) => t.id === s.default_tax) || s.taxes[0]
}

function termOf(tenant, code) {
  const s = salesSettings(tenant)
  return s.payment_terms.find((t) => t.code === code) || s.payment_terms[0]
}

// ── maths: discount first, then tax, exactly like the form shows ──────
function calcLine(tenant, line) {
  const s = salesSettings(tenant)
  const qty = Number(line.qty || 0)
  const price = Number(line.price || 0)
  const gross = r2(qty * price)
  const discPct = s.allow_discount ? Number(line.discount_pct || 0) : 0
  const discount = r2((gross * discPct) / 100)
  const net = r2(gross - discount)
  const rate = Number((taxOf(tenant, line.tax_id).rate || 0))
  const tax = r2((net * rate) / 100)
  return { gross, discount, net, tax, total: r2(net + tax), rate }
}

function calcTotals(tenant, q) {
  let untaxed = 0
  let discount = 0
  let tax = 0
  for (const line of q.lines || []) {
    const c = calcLine(tenant, line)
    untaxed += c.net
    discount += c.discount
    tax += c.tax
  }
  // a discount on the whole order, on top of whatever each line already carries
  const dv = Number(q.discount_value || 0)
  let docDisc = 0
  if (q.discount_type === 'percent') docDisc = r2((untaxed * dv) / 100)
  else if (q.discount_type === 'amount') docDisc = r2(Math.min(dv, untaxed))
  const base = r2(untaxed - docDisc)
  const taxAfter = untaxed > 0 ? r2((tax * base) / untaxed) : 0
  return {
    untaxed: base,
    line_discount: r2(discount),
    doc_discount: docDisc,
    discount: r2(discount + docDisc),
    tax: taxAfter,
    total: r2(base + taxAfter),
  }
}

// ── demo quotations, built from this tenant's own customers and products ──
function ensureQuotations(tenant) {
  tenant.collections.quotations = tenant.collections.quotations || []
  if (tenant.collections.quotations.length) {
    require('./followups').ensureSeed(tenant)
    return
  }
  const c = tenant.collections
  const customers = (c.customers || []).slice(0, 4)
  const products = (c.products || []).filter((p) => p.item_type !== 'service').slice(0, 6)
  if (!customers.length || !products.length) return
  const s = salesSettings(tenant)
  const mk = (idx, customer, picks, state, daysAgo) => {
    const date = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10)
    const validity = new Date(Date.now() + (30 - daysAgo) * 86400000).toISOString().slice(0, 10)
    const pl = s.pricelists[idx % s.pricelists.length]
    const lines = picks.map((p, i) => ({
      product_id: p.id,
      desc: p.name || p.en || '',
      qty: [10, 25, 5, 40, 12, 8][i % 6],
      price: r2(Number(p.price || 0) * (1 - (pl.discount_pct || 0) / 100)),
      discount_pct: 0,
      tax_id: s.default_tax,
    }))
    return {
      id: uid('quo'),
      createdAt: new Date().toISOString(),
      number: 'SQ-' + (1001 + idx),
      date,
      validity_date: validity,
      partner_id: customer.id,
      pricelist_id: pl.id,
      payment_terms: (customer.payment_terms && s.payment_terms.find((t) => t.code === customer.payment_terms)) ? customer.payment_terms : 'net30',
      salesperson: s.salespeople[idx % s.salespeople.length],
      state,
      lines,
      invoice_id: '',
      note: '',
    }
  }
  tenant.collections.quotations = [
    mk(0, customers[0], [products[0], products[1]], 'draft', 2),
    mk(1, customers[1] || customers[0], [products[2] || products[0]], 'sent', 5),
    mk(2, customers[2] || customers[0], [products[3] || products[0], products[4] || products[0]], 'sale', 12),
    mk(3, customers[3] || customers[0], [products[5] || products[0]], 'cancel', 20),
  ]
  for (const q of tenant.collections.quotations) Object.assign(q, calcTotals(tenant, q))
  // Give the demo quotations a document log, the way Odoo shows created →
  // sent → confirmed on the chatter.
  try {
    const CHT = require('./chatter')
    for (const q of tenant.collections.quotations) {
      const who = q.salesperson || 'سامي العتيبي'
      const label = q.state === 'sent' ? 'تم إرسال العرض للعميل' : q.state === 'sale' ? 'تم تأكيد العرض كأمر بيع' : q.state === 'cancel' ? 'تم إلغاء العرض' : 'أُنشئ العرض كمسودة'
      CHT.log(tenant, 'quotations', q.id, label, who)
      CHT.log(tenant, 'quotations', q.id, 'الإجمالي بعد الخصم والضريبة: ' + Number(q.total || 0).toFixed(2) + ' ' + (tenant.currency || 'SAR'), 'النظام')
    }
  } catch (e) {}
  require('./followups').ensureSeed(tenant)
  try {
    require('./provision').save(tenant)
  } catch (e) {
    /* seeding is best effort */
  }
}

const STATES = {
  draft: { ar: 'عرض سعر', en: 'Quotation', tone: 'gray' },
  sent: { ar: 'تم إرسال عرض السعر', en: 'Quotation sent', tone: 'warn' },
  sale: { ar: 'أمر بيع', en: 'Sales order', tone: 'ok' },
  cancel: { ar: 'ملغي', en: 'Cancelled', tone: 'danger' },
}

function stateLabel(state, lang) {
  const s = STATES[state] || STATES.draft
  return lang === 'en' ? s.en : s.ar
}

function partnerOf(tenant, id) {
  return (tenant.collections.customers || []).find((c) => c.id === id) || {}
}

function invoiceOf(tenant, id) {
  return (tenant.collections.sales_invoices || []).find((d) => d.id === id) || null
}

// ── list: Odoo columns, totals footer, search, filters, kanban ────────
function listPage(ctx, params) {
  const { tenant, lang } = ctx
  ensureQuotations(tenant)
  const slug = tenant.slug
  const p = params || {}
  const q = String(p.q || '').trim().toLowerCase()
  const state = String(p.state || '')
  const view = p.view === 'kanban' ? 'kanban' : 'list'
  let rows = (tenant.collections.quotations || []).slice()
  if (state) rows = rows.filter((r) => r.state === state)
  if (q) {
    rows = rows.filter((r) => {
      const pn = partnerOf(tenant, r.partner_id).name || ''
      return (String(r.number) + ' ' + pn + ' ' + (r.salesperson || '')).toLowerCase().indexOf(q) !== -1
    })
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.number).localeCompare(String(a.number)))
  const total = r2(rows.reduce((s, r) => s + Number(calcTotals(tenant, r).total || 0), 0))
  const cur = tenant.currency

  const qs = (extra) => {
    const u = new URLSearchParams()
    if (p.q) u.set('q', p.q)
    if (state) u.set('state', state)
    u.set('view', view)
    const base = u.toString()
    return '/t/' + slug + '/sales?' + base + (extra ? '&' + extra : '')
  }

  const chips = [['', L(lang, 'الكل', 'All')], ['draft', stateLabel('draft', lang)], ['sent', stateLabel('sent', lang)], ['sale', stateLabel('sale', lang)], ['cancel', stateLabel('cancel', lang)]]
    .map(([key, label]) => {
      const u = new URLSearchParams()
      if (p.q) u.set('q', p.q)
      if (key) u.set('state', key)
      u.set('view', view)
      return `<a class="chip${state === key ? ' on' : ''}" href="/t/${slug}/sales?${u.toString()}">${esc(label)}</a>`
    })
    .join('')

  const header = `<div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'المبيعات · عروض الأسعار', 'Sales · quotations'))}</h2>
        <div class="lead">${rows.length} ${esc(L(lang, 'مستند', 'documents'))} · ${esc(money(total, cur, lang))}</div></div>
      <div class="toolbar">
        <div class="seg-switch">
          <a class="seg${view === 'list' ? ' on' : ''}" href="${esc(qs().replace('view=kanban', 'view=list'))}">${esc(L(lang, 'قائمة', 'List'))}</a>
          <a class="seg${view === 'kanban' ? ' on' : ''}" href="${esc(qs().replace('view=list', 'view=kanban'))}">${esc(L(lang, 'كانبان', 'Kanban'))}</a>
        </div>
        <a class="ghost-btn" href="/t/${slug}/sales/deliveries">${esc(L(lang, 'أوامر التسليم', 'Deliveries'))}</a>
        <a class="ghost-btn" href="/t/${slug}/sales/followups">${esc(L(lang, 'المتابعات', 'Follow-ups'))}${FU.openCount(tenant) ? ' · ' + FU.openCount(tenant) : ''}</a>
        <a class="ghost-btn" href="/t/${slug}/e/sales_invoices">${esc(L(lang, 'فواتير البيع', 'Invoices'))}</a>
        <a class="ghost-btn" href="/t/${slug}/e/customers">${esc(L(lang, 'العملاء', 'Customers'))}</a>
        <a class="ghost-btn" href="/t/${slug}/sales/settings">${esc(L(lang, 'الإعدادات', 'Settings'))}</a>
        <a class="btn" href="/t/${slug}/sales/new">${icon('plus')} ${esc(L(lang, 'جديد', 'New'))}</a>
      </div>
    </div>
    <form method="get" action="/t/${slug}/sales" class="listbar">
      <input type="hidden" name="view" value="${esc(view)}"/>
      ${state ? `<input type="hidden" name="state" value="${esc(state)}"/>` : ''}
      <input class="search-input" type="search" name="q" value="${esc(p.q || '')}" placeholder="${esc(L(lang, 'بحث: رقم العرض أو العميل أو المندوب', 'Search: number, customer or salesperson'))}"/>
      <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
      <span class="listbar-sep">|</span>
      ${chips}
    </form>
  </div>`

  const DELM = require('./deliveries')
  const delCell = (r) => {
    if (r.state !== 'sale') return '<span class="muted">—</span>'
    const st = DELM.orderStatus(tenant, r)
    const list = DELM.deliveriesOf(tenant, r.id)
    const label = lang === 'en' ? st.label.en : st.label.ar
    const tone = st.state === 'full' ? 'ok' : st.state === 'partial' ? 'warn' : 'gray'
    const href = list.length === 1
      ? '/t/' + slug + '/sales/deliveries/' + list[0].id
      : '/t/' + slug + '/sales/deliveries?so=' + encodeURIComponent(r.id)
    return `<a href="${href}">${badge(label, tone)}</a>`
  }

  let body
  if (view === 'kanban') {
    const cols = ['draft', 'sent', 'sale', 'cancel']
      .map((st) => {
        const list = rows.filter((r) => r.state === st)
        const cards = list
          .map(
            (r) => `<a class="kcard" href="/t/${slug}/sales/${esc(r.id)}">
            <div class="kcard-t">${esc(r.number)}</div>
            <div class="kcard-s">${esc(partnerOf(tenant, r.partner_id).name || '')}</div>
            <div class="kcard-s">${esc(fmtDate(r.date, lang))} · ${esc(r.salesperson || '')}</div>
            ${r.state === 'sale' ? `<div class="kcard-s">${esc(L(lang, 'التسليم', 'Delivery'))}: ${esc((() => { const st = DELM.orderStatus(tenant, r); return (lang === 'en' ? st.label.en : st.label.ar) + (st.remaining > 0 ? ' · ' + L(lang, 'متبقي', 'remaining') + ' ' + st.remaining : '') })())}</div>` : ''}
            <div class="kcard-a num">${esc(money(calcTotals(tenant, r).total, cur, lang))}</div>
          </a>`
          )
          .join('')
        return `<div class="kcol"><div class="kcol-h"><span>${esc(stateLabel(st, lang))}</span><b>${list.length}</b></div>
          <div class="kcol-b">${cards || `<div class="empty">${esc(L(lang, 'لا يوجد', 'None'))}</div>`}</div></div>`
      })
      .join('')
    body = `<div class="kboard">${cols}</div>`
  } else {
    const rowsHTML = rows
      .map((r) => {
        const inv = invoiceOf(tenant, r.invoice_id)
        return `<tr data-href="/t/${slug}/sales/${esc(r.id)}">
        <td><a class="mono" href="/t/${slug}/sales/${esc(r.id)}"><b>${esc(r.number)}</b></a></td>
        <td>${esc(fmtDate(r.createdAt ? String(r.createdAt).slice(0, 10) : r.date, lang))}</td>
        <td>${esc(partnerOf(tenant, r.partner_id).name || '')}</td>
        <td>${esc(r.salesperson || '')}</td>
        <td class="end"><b class="num">${esc(money(calcTotals(tenant, r).total, cur, lang))}</b></td>
        <td>${badge(stateLabel(r.state, lang), (STATES[r.state] || STATES.draft).tone)}</td>
        <td>${delCell(r)}</td>
        <td>${inv ? `<a class="mono" href="/t/${slug}/e/sales_invoices/${esc(inv.id)}">${esc(inv.number)}</a>` : '<span class="muted">—</span>'}</td>
      </tr>`
      })
      .join('')
    body = rows.length
      ? `<div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(L(lang, 'الرقم', 'Number'))}</th>
            <th>${esc(L(lang, 'تاريخ الإنشاء', 'Creation date'))}</th>
            <th>${esc(L(lang, 'العميل', 'Customer'))}</th>
            <th>${esc(L(lang, 'مندوب المبيعات', 'Salesperson'))}</th>
            <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th>
            <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
            <th>${esc(L(lang, 'حالة التسليم', 'Delivery status'))}</th>
            <th>${esc(L(lang, 'الفاتورة', 'Invoice'))}</th>
          </tr></thead>
          <tbody>${rowsHTML}</tbody>
          <tfoot><tr><td colspan="4"><b>${esc(L(lang, 'الإجمالي', 'Total'))}</b></td>
            <td class="end"><b class="num">${esc(money(total, cur, lang))}</b></td><td colspan="3"></td></tr></tfoot>
        </table></div>`
      : `<div class="empty">${esc(L(lang, 'مفيش عروض أسعار بالفلتر ده', 'No quotations match this filter'))}</div>`
  }

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'عروض الأسعار', 'Quotations'),
    active: 'sales',
    body: header + card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'عروض الأسعار', 'Quotations') },
    ],
  })
}

// ── form: header buttons, status bar, Odoo fields, lines, totals ──────
function formPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  ensureQuotations(tenant)
  const o = opts || {}
  const slug = tenant.slug
  const cur = tenant.currency
  const s = salesSettings(tenant)
  const PL = require('./pricelists')
  PL.ensureLists(tenant)
  const plists = (tenant.collections.price_lists || []).filter((l) => l.active !== false)
  const segs = tenant.collections.customer_segments || []
  const isNew = !id
  const q = isNew
    ? { id: '', number: L(lang, 'جديد', 'New'), date: today(), validity_date: today(), state: 'draft', lines: [], payment_terms: 'net30', pricelist_id: (plists[0] || {}).id || '', segment_id: '', salesperson: s.salespeople[0] }
    : (tenant.collections.quotations || []).find((x) => x.id === id)
  if (!q) return null
  const form = o.form || q
  const totals = calcTotals(tenant, form)
  const inv = invoiceOf(tenant, q.invoice_id)

  const opt = (list, val, labelOf) =>
    list.map((x) => `<option value="${esc(x.id || x.code)}"${String(val) === String(x.id || x.code) ? ' selected' : ''}>${esc(labelOf(x))}</option>`).join('')

  const customers = (tenant.collections.customers || []).map((c) => ({ id: c.id, label: c.name || c.number || '' }))
  const products = (tenant.collections.products || []).map((p) => ({ id: p.id, label: (p.code ? p.code + ' · ' : '') + (p.name || p.en || ''), price: p.price, uom: uomText(tenant, p, lang) }))

  // Variants hang off the product, so the line can carry one the way Odoo's
  // order line does: pick the product, then pick its size/colour value.
  const variantMap = {}
  for (const z of tenant.collections.product_sizes || []) {
    ;(variantMap[z.product_id] = variantMap[z.product_id] || []).push({ id: z.id, label: z.size || z.name || '', price: Number(z.price_retail || 0) })
  }
  const variantOptions = (pid, selected) => {
    const list = variantMap[pid] || []
    if (!list.length) return `<option value="">${esc(L(lang, 'لا متغيرات', 'No variants'))}</option>`
    return (
      `<option value="">${esc(L(lang, '— بدون متغير —', '— no variant —'))}</option>` +
      list.map((v) => `<option value="${esc(v.id)}"${selected === v.id ? ' selected' : ''}>${esc(v.label)}</option>`).join('')
    )
  }

  const lineRows = (form.lines || [])
    .map((line, i) => {
      const c = calcLine(tenant, line)
      return `<tr class="qline">
      <td><input type="hidden" name="line_auto_${i}" value="${line.auto_price === false ? '0' : '1'}"/><select name="line_product_${i}" class="qline-product">
        <option value="">${esc(L(lang, '— اختر صنف —', '— pick a product —'))}</option>
        ${products.map((p) => `<option value="${esc(p.id)}"${line.product_id === p.id ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}
      </select></td>
      <td><input name="line_desc_${i}" value="${esc(line.desc || '')}" placeholder="${esc(L(lang, 'وصف', 'Description'))}"/></td>
      <td><select name="line_variant_${i}" class="qline-variant" title="${esc(L(lang, 'متغير الصنف', 'Product variant'))}">${variantOptions(line.product_id, line.variant_id)}</select></td>
      <td class="end"><input class="num-in" name="line_qty_${i}" type="number" step="any" value="${esc(line.qty == null ? '' : line.qty)}"/></td>
      <td><span class="uom-cell mono">${esc((products.find((p) => p.id === line.product_id) || {}).uom || '—')}</span></td>
      <td class="end"><input class="num-in" name="line_price_${i}" type="number" step="any" data-auto="${line.auto_price === false ? '0' : '1'}" value="${esc(line.price == null ? '' : line.price)}"/></td>
      ${s.allow_discount ? `<td class="end"><input class="num-in" name="line_disc_${i}" type="number" step="any" value="${esc(line.discount_pct || 0)}"/></td>` : ''}
      <td><select name="line_tax_${i}">${opt(s.taxes, line.tax_id || s.default_tax, (t) => (lang === 'en' ? t.en : t.ar))}</select></td>
      <td class="end"><span class="num row-net">${esc(money(c.net, cur, lang))}</span></td>
      <td class="end"><b class="num row-total">${esc(money(c.total, cur, lang))}</b></td>
      <td class="end"><button class="ghost-btn qline-del" type="submit" name="remove_line" value="${i}" formnovalidate>✕</button></td>
    </tr>`
    })
    .join('')

  const nextIndex = (form.lines || []).length
  const seq = ['draft', 'sent', 'sale', 'cancel']
  const curIdx = seq.indexOf(q.state || 'draft')
  const stateBar = seq
    .map((st, i) => {
      const cur = (q.state || 'draft') === st
      const done = curIdx >= 0 && i <= curIdx
      return `<span class="st-step${done ? ' on' : ''}${cur ? ' cur' : ''}">${esc(stateLabel(st, lang))}</span>`
    })
    .join('<span class="st-sep">›</span>')

  const buttons = []
  buttons.push(`<button class="btn" type="submit" name="action" value="save">${esc(L(lang, 'حفظ', 'Save'))}</button>`)
  if (q.state === 'draft') {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="send">${esc(L(lang, 'إرسال بالبريد', 'Send by email'))}</button>`)
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="confirm">${esc(L(lang, 'تأكيد', 'Confirm'))}</button>`)
  }
  if (q.state === 'sent') {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="confirm">${esc(L(lang, 'تأكيد الأمر', 'Confirm order'))}</button>`)
  }
  if (q.state === 'sale' && !inv) {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="invoice">${esc(L(lang, 'إنشاء فاتورة', 'Create invoice'))}</button>`)
  }
  if (['draft', 'sent', 'sale'].includes(q.state)) {
    buttons.push(`<button class="ghost-btn" type="submit" name="action" value="cancel">${esc(L(lang, 'إلغاء', 'Cancel'))}</button>`)
  }
  const printBtn = isNew ? '' : `<a class="ghost-btn" href="/t/${slug}/sales/${esc(q.id)}/print" target="_blank">${esc(L(lang, 'طباعة PDF', 'Print PDF'))}</a>`

  const DEL = require('./deliveries')
  const fu = isNew ? null : (FU.openOf(tenant, q.id)[0] || null)
  const dlState = isNew ? { state: 'none', remaining: 0, label: { ar: 'لا شيء', en: 'Nothing' } } : DEL.orderStatus(tenant, q)
  const dlList = isNew ? [] : DEL.deliveriesOf(tenant, q.id)
  const dlLinks = dlList.map((r) => `<a class="ghost-btn" href="/t/${slug}/sales/deliveries/${esc(r.id)}">${esc(L(lang, 'تسليم', 'Delivery'))} ${esc(r.number)}</a>`).join('')
  const canDeliver = !isNew && q.state === 'sale' && dlState.remaining > 0

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(q.number || L(lang, 'عرض سعر جديد', 'New quotation'))}</h2>
      <div class="lead">${esc(L(lang, 'عرض سعر', 'Quotation'))} · ${esc(partnerOf(tenant, form.partner_id).name || '')}${isNew ? '' : ' · ' + esc(L(lang, 'حالة التسليم', 'Delivery status')) + ': ' + esc(lang === 'en' ? dlState.label.en : dlState.label.ar)}${dlState.remaining > 0 ? ' · ' + esc(L(lang, 'متبقي', 'Remaining')) + ' ' + esc(dlState.remaining) : ''}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/sales">${esc(L(lang, 'كل العروض', 'All quotations'))}</a>
      <a class="ghost-btn" href="/t/${slug}/sales/deliveries">${esc(L(lang, 'أوامر التسليم', 'Deliveries'))}</a>
      ${dlLinks}
      ${canDeliver ? `<a class="btn btn-line" href="/t/${slug}/sales/deliveries/new?so=${esc(q.id)}">${esc(L(lang, 'تسليم جديد', 'New delivery'))}</a>` : ''}</div>
  </div>
  <div class="statusbar"><div class="st-track">${stateBar}</div></div>
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  <form method="post" action="/t/${slug}/sales/${isNew ? 'new' : esc(q.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions">${buttons.join('')}${printBtn}</div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'العميل', 'Customer'))} *</label>
          <select name="partner_id"><option value="">${esc(L(lang, '— اختر عميل —', '— pick a customer —'))}</option>
          ${opt(customers, form.partner_id, (c) => c.label)}</select></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ العرض', 'Quotation date'))}</label>
          <input type="date" name="date" value="${esc(form.date || today())}"/></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ الانتهاء', 'Expiration'))}</label>
          <input type="date" name="validity_date" value="${esc(form.validity_date || '')}"/></div>
        <div class="field"><label>${esc(L(lang, 'قائمة الأسعار', 'Pricelist'))}</label>
          <select name="pricelist_id" id="pl-select">${plists.map((x) => `<option value="${esc(x.id)}"${form.pricelist_id === x.id ? ' selected' : ''}>${esc(lang === 'en' && x.en ? x.en : x.name)}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'شريحة العميل', 'Customer segment'))}</label>
          <select name="segment_id" id="seg-select"><option value="">${esc(L(lang, 'بدون شريحة', 'No segment'))}</option>
            ${segs.map((g) => `<option value="${esc(g.id)}"${form.segment_id === g.id ? ' selected' : ''}>${esc(g.name)} · ${(g.customer_ids || []).length}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'شروط السداد', 'Payment terms'))}</label>
          <select name="payment_terms">${opt(s.payment_terms, form.payment_terms, (x) => (lang === 'en' ? x.en : x.ar) + ' · ' + x.days + ' ' + L(lang, 'يوم', 'days'))}</select></div>
        <div class="field"><label>${esc(L(lang, 'مندوب المبيعات', 'Salesperson'))}</label>
          <select name="salesperson">${s.salespeople.map((n) => `<option${form.salesperson === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      </div>
    </div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'بنود العرض', 'Order lines'))}</h2></div>
      <div class="table-wrap"><table class="table qtable">
        <thead><tr>
          <th>${esc(L(lang, 'الصنف', 'Product'))}</th>
          <th>${esc(L(lang, 'الوصف', 'Description'))}</th>
          <th>${esc(L(lang, 'المتغير', 'Variant'))}</th>
          <th class="end">${esc(L(lang, 'الكمية', 'Qty'))}</th>
          <th>${esc(L(lang, 'الوحدة', 'Unit'))}</th>
          <th class="end">${esc(L(lang, 'سعر الوحدة', 'Unit price'))}</th>
          ${s.allow_discount ? `<th class="end">${esc(L(lang, 'خصم %', 'Disc %'))}</th>` : ''}
          <th>${esc(L(lang, 'الضريبة', 'Tax'))}</th>
          <th class="end">${esc(L(lang, 'قبل الضريبة', 'Untaxed'))}</th>
          <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th>
          <th></th>
        </tr></thead>
        <tbody>${lineRows}
          <tr class="qline"><td><select name="line_product_${nextIndex}" class="qline-product">
            <option value="">${esc(L(lang, '— أضف صنف —', '— add a product —'))}</option>
            ${products.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}
          </select></td>
          <td><input name="line_desc_${nextIndex}" placeholder="${esc(L(lang, 'وصف', 'Description'))}"/></td>
          <td><select name="line_variant_${nextIndex}" class="qline-variant"><option value="">${esc(L(lang, '— بدون متغير —', '— no variant —'))}</option></select></td>
          <td class="end"><input class="num-in" name="line_qty_${nextIndex}" type="number" step="any"/></td>
          <td><span class="uom-cell mono">—</span></td>
          <td class="end"><input class="num-in" name="line_price_${nextIndex}" type="number" step="any"/></td>
          ${s.allow_discount ? `<td class="end"><input class="num-in" name="line_disc_${nextIndex}" type="number" step="any" value="0"/></td>` : ''}
          <td><select name="line_tax_${nextIndex}">${opt(s.taxes, s.default_tax, (t) => (lang === 'en' ? t.en : t.ar))}</select></td>
          <td class="end"></td><td class="end"></td><td></td></tr>
        </tbody>
      </table></div>
      <div class="card-body">
        <div class="totals-box">
          <div><span>${esc(L(lang, 'المجموع قبل الضريبة', 'Untaxed amount'))}</span><b id="tot-untaxed">${esc(money(totals.untaxed, cur, lang))}</b></div>
          <div><span>${esc(L(lang, 'خصم البنود', 'Line discounts'))}</span><b id="tot-discount">${esc(money(totals.line_discount != null ? totals.line_discount : totals.discount, cur, lang))}</b></div>
          <div><span>${esc(L(lang, 'خصم على الإجمالي', 'Total discount'))}</span><b id="tot-docdisc">${esc(money(totals.doc_discount || 0, cur, lang))}</b></div>
          <div><span>${esc(L(lang, 'الضريبة', 'Tax'))}</span><b id="tot-tax">${esc(money(totals.tax, cur, lang))}</b></div>
          <div style="border-top:1px solid var(--line);padding-top:6px"><span><b>${esc(L(lang, 'الإجمالي', 'Total'))}</b></span><b id="tot-total">${esc(money(totals.total, cur, lang))}</b></div>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'خصم على إجمالي العرض', 'Discount on the whole order'))}</h2></div>
      <div class="card-body"><div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'نوع الخصم', 'Discount type'))}</label>
          <select name="discount_type" id="doc-discount-type">
            <option value="none"${(q.discount_type || 'none') === 'none' ? ' selected' : ''}>${esc(L(lang, 'بدون خصم إجمالي', 'No total discount'))}</option>
            <option value="percent"${q.discount_type === 'percent' ? ' selected' : ''}>${esc(L(lang, 'نسبة %', 'Percent %'))}</option>
            <option value="amount"${q.discount_type === 'amount' ? ' selected' : ''}>${esc(L(lang, 'مبلغ ثابت', 'Fixed amount'))}</option>
          </select></div>
        <div class="field"><label>${esc(L(lang, 'قيمة الخصم', 'Discount value'))}</label>
          <input name="discount_value" id="doc-discount-value" type="number" step="0.01" min="0" value="${esc(q.discount_value || '')}"/></div>
      </div></div></div>
    ${!isNew && ['draft', 'sent'].includes(q.state) ? `<div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'متابعة العرض', 'Follow-up'))}</h2></div>
      <div class="card-body">
        ${fu ? `<div class="flash ${FU.isOverdue(fu) ? 'flash-err' : 'flash-ok'}" style="margin-bottom:10px">${esc(L(lang, 'متابعة مفتوحة', 'Open follow-up'))}: ${esc(fmtDate(fu.date, lang))}${fu.owner ? ' · ' + esc(fu.owner) : ''}${fu.note ? ' · ' + esc(fu.note) : ''}${FU.isOverdue(fu) ? ' · ' + esc(L(lang, 'متأخرة', 'overdue')) : ''}</div>` : ''}
        <div class="form-grid">
          <div class="field"><label>${esc(L(lang, 'تاريخ المتابعة', 'Follow-up date'))}</label>
            <input type="date" name="followup_date" value="${esc(fu ? fu.date : '')}"/></div>
          <div class="field"><label>${esc(L(lang, 'ملاحظة', 'Note'))}</label>
            <input name="followup_note" value="${esc(fu ? fu.note : '')}" placeholder="${esc(L(lang, 'اتصل بالعميل / يبعت أمر الشراء', 'Call the customer / waiting for their PO'))}"/></div>
          <div class="field"><label>${esc(L(lang, 'المسؤول', 'Owner'))}</label>
            <input name="followup_owner" value="${esc(fu ? fu.owner : '')}" placeholder="${esc(L(lang, 'اسم المتابع', 'Who follows up'))}"/></div>
          <div class="field"><label>&nbsp;</label>
            <button class="btn btn-line" type="submit" name="action" value="followup">${esc(L(lang, 'جدولة متابعة', 'Schedule follow-up'))}</button></div>
        </div>
      </div></div>` : ''}
    ${inv ? `<div class="flash flash-ok" style="margin-top:12px">${esc(L(lang, 'اتعملت الفاتورة', 'Invoice created'))}: <a href="/t/${slug}/e/sales_invoices/${esc(inv.id)}">${esc(inv.number)}</a> · ${esc(inv.status || '')}</div>` : ''}
  </form>
  ${q.id ? chatterCard(ctx, q.id) : ''}
  ${recalcScript(tenant, lang, plists, segs, s)}`
  return require('./pages-tenant').tenantPage(ctx, {
    title: q.number || L(lang, 'عرض سعر', 'Quotation'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: q.number || L(lang, 'جديد', 'New') },
    ],
  })
}

// read the posted form back into a quotation
function readForm(tenant, body) {
  const s = salesSettings(tenant)
  const lines = []
  for (let i = 0; i < 40; i++) {
    const pid = body['line_product_' + i]
    const desc = body['line_desc_' + i]
    const qty = Number(body['line_qty_' + i] || 0)
    const price = Number(body['line_price_' + i] || 0)
    const disc = Number(body['line_disc_' + i] || 0)
    const tax = body['line_tax_' + i] || s.default_tax
    if (!pid && !String(desc || '').trim() && !qty && !price) continue
    if (!pid && !String(desc || '').trim()) continue
    const product = (tenant.collections.products || []).find((p) => p.id === pid) || {}
    const vid = body['line_variant_' + i] || ''
    const variant = vid ? (tenant.collections.product_sizes || []).find((z) => z.id === vid && (!pid || z.product_id === pid)) : null
    const autoDesc = String(desc || '').trim() || String(product.name || '').trim()
    lines.push({
      product_id: pid || '',
      variant_id: variant ? variant.id : '',
      desc: variant ? autoDesc + (String(autoDesc).includes(variant.size || '') ? '' : ' · ' + (variant.size || '')) : autoDesc,
      qty,
      price,
      discount_pct: s.allow_discount ? disc : 0,
      tax_id: tax,
      auto_price: String(body['line_auto_' + i] == null ? '1' : body['line_auto_' + i]) !== '0',
    })
  }
  return {
    partner_id: body.partner_id || '',
    discount_type: ['none', 'percent', 'amount'].includes(body.discount_type) ? body.discount_type : 'none',
    discount_value: Number(body.discount_value || 0),
    date: body.date || today(),
    validity_date: body.validity_date || '',
    pricelist_id: body.pricelist_id || '',
    segment_id: body.segment_id || '',
    payment_terms: body.payment_terms || s.payment_terms[0].code,
    salesperson: body.salesperson || s.salespeople[0],
    lines,
  }
}

function saveQuotation(tenant, id, body) {
  ensureQuotations(tenant)
  const data = readForm(tenant, body)
  let q = (tenant.collections.quotations || []).find((x) => x.id === id)
  const isNew = !q
  if (isNew) {
    const n = 1000 + (tenant.collections.quotations || []).length + 1
    q = { id: uid('quo'), createdAt: new Date().toISOString(), number: 'SQ-' + n, state: 'draft', invoice_id: '', lines: [] }
    tenant.collections.quotations.push(q)
  }
  Object.assign(q, data)
  const PL = require('./pricelists')
  PL.ensureLists(tenant)
  if (!q.pricelist_id) {
    const fromSeg = q.segment_id ? (tenant.collections.customer_segments || []).find((g) => g.id === q.segment_id) : null
    const auto = fromSeg && fromSeg.pricelist_id ? fromSeg.pricelist_id : (PL.listForCustomer(tenant, q.partner_id) || {}).id
    q.pricelist_id = auto || ((tenant.collections.price_lists || [])[0] || {}).id || ''
  }
  const list = (tenant.collections.price_lists || []).find((l) => l.id === q.pricelist_id) || null
  for (const line of q.lines || []) {
    if (line.auto_price === false || !list) continue
    const product = (tenant.collections.products || []).find((p) => p.id === line.product_id)
    if (!product) continue
    // A picked variant carries its own price; pricelist rules still apply on top of it.
    const variant = line.variant_id ? (tenant.collections.product_sizes || []).find((z) => z.id === line.variant_id) : null
    const priced = variant ? Object.assign({}, product, { price: Number(variant.price_retail != null ? variant.price_retail : product.price) }) : product
    const out = PL.priceFor(tenant, list, priced, line.qty, q.date, variant ? variant.id : '')
    if (out.rule || variant) line.price = out.price
  }
  Object.assign(q, calcTotals(tenant, q))
  try {
    const lineCount = (q.lines || []).length
    CHT.log(tenant, 'quotations', q.id, 'حفظ العرض: ' + lineCount + ' بند · الإجمالي ' + Number(q.total || 0).toFixed(2) + ' ' + (tenant.currency || 'SAR'))
  } catch (e) {}
  return q
}

function isServiceLine(tenant, l) {
  const p = ((tenant.collections && tenant.collections.products) || []).find((x) => x.id === l.product_id) || {}
  return p.item_type === 'service'
}

function defaultTaxPct(tenant) {
  const s = (tenant && tenant.settings) || {}
  return s.taxRate != null && s.taxRate !== '' ? Number(s.taxRate) : 15
}

function createInvoice(tenant, q) {
  const c = tenant.collections
  c.sales_invoices = c.sales_invoices || []
  tenant.counters = tenant.counters || {}
  tenant.counters.sales_invoices = (tenant.counters.sales_invoices || 1000) + 1
  const inv = {
    id: uid('rec'),
    createdAt: new Date().toISOString(),
    number: 'INV-' + tenant.counters.sales_invoices,
    partner_id: q.partner_id,
    date: today(),
    currency: tenant.currency,
    price_type: 'retail',
    status: 'draft',
    payment_terms: q.payment_terms || 'net30',
    discount_type: q.discount_type || 'none',
    discount_value: Number(q.discount_value || 0),
    requested_by: q.salesperson || '',
    lines: (q.lines || []).filter((l) => !isServiceLine(tenant, l)).map((l) => ({
      product_id: l.product_id,
      desc: l.desc,
      qty: l.qty,
      price: l.price,
      discount_pct: l.discount_pct || 0,
      tax_id: l.tax_id || '',
    })),
    services: (q.lines || []).filter((l) => isServiceLine(tenant, l)).map((l) => ({
      desc: l.desc,
      qty: l.qty,
      price: l.price,
      tax_pct: defaultTaxPct(tenant),
      account: '',
    })),
    is_credit_note: 'no',
    quotation_id: q.id,
  }
  const ent = tenant.industryRef && tenant.industryRef.entities.sales_invoices
  if (ent) ACC.computeDoc(tenant, ent, inv)
  // the order and its invoice must show the same money
  const t = calcTotals(tenant, q)
  if (t.total && Math.abs(Number(inv.total || 0) - t.total) > 0.005) {
    const rate = Number(inv.base_total || 0) && Number(inv.total || 0) ? Number(inv.base_total) / Number(inv.total) : 1
    inv.net = t.untaxed
    inv.vat = t.tax
    inv.total = t.total
    inv.base_net = r2(t.untaxed * rate)
    inv.base_vat = r2(t.tax * rate)
    inv.base_total = r2(t.total * rate)
    inv.remaining = inv.total
  }
  c.sales_invoices.push(inv)
  q.invoice_id = inv.id
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save anyway */
  }
  return inv
}

// ── settings: pricelists, discounts, payment terms, taxes ─────────────
function settingsPage(ctx, flash) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const s = salesSettings(tenant)
  const rows = (list, kind) =>
    list
      .map(
        (x, i) => `<tr>
        <td><input name="${kind}_name_${i}" value="${esc(kind === 'terms' ? x.ar || '' : x.name || '')}"/></td>
        <td class="end"><input class="num-in" type="number" step="any" name="${kind}_val_${i}" value="${esc(kind === 'terms' ? x.days : kind === 'tax' ? x.rate : x.discount_pct)}"/></td>
        <td class="end"><button class="ghost-btn" type="submit" name="remove" value="${kind}:${i}" formnovalidate>✕</button></td>
      </tr>`
      )
      .join('')

  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(L(lang, 'إعدادات المبيعات', 'Sales settings'))}</h2>
    <div class="lead">${esc(L(lang, 'قوايم الأسعار والخصومات وشروط السداد والضرائب — كلها بتأثر على حساب العرض', 'Pricelists, discounts, payment terms and taxes — all of them drive the maths'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/sales">${esc(L(lang, 'عروض الأسعار', 'Quotations'))}</a></div></div>
  ${flash ? `<div class="flash flash-ok">${esc(flash)}</div>` : ''}
  <form method="post" action="/t/${slug}/sales/settings">
    ${card(L(lang, 'الخصومات', 'Discounts'), `<label class="switch-row"><input type="checkbox" name="allow_discount"${s.allow_discount ? ' checked' : ''}/>
      <span>${esc(L(lang, 'السماح بالخصم على سطور العرض', 'Allow a discount on quotation lines'))}</span></label>`) }
    ${card(
      L(lang, 'قوايم الأسعار', 'Pricelists'),
      `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الاسم', 'Name'))}</th>
        <th class="end">${esc(L(lang, 'خصم %', 'Discount %'))}</th><th></th></tr></thead><tbody>${rows(s.pricelists, 'pl')}
        <tr><td><input name="pl_name_${s.pricelists.length}" placeholder="${esc(L(lang, 'قائمة جديدة', 'New pricelist'))}"/></td>
        <td class="end"><input class="num-in" type="number" step="any" name="pl_val_${s.pricelists.length}" value="0"/></td><td></td></tr>
        </tbody></table></div>`,
      { flush: true }
    )}
    ${card(
      L(lang, 'شروط السداد', 'Payment terms'),
      `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الاسم', 'Name'))}</th>
        <th class="end">${esc(L(lang, 'عدد الأيام', 'Days'))}</th><th></th></tr></thead><tbody>${rows(s.payment_terms, 'terms')}
        <tr><td><input name="terms_name_${s.payment_terms.length}" placeholder="${esc(L(lang, 'شرط جديد', 'New term'))}"/></td>
        <td class="end"><input class="num-in" type="number" step="any" name="terms_val_${s.payment_terms.length}" value="30"/></td><td></td></tr>
        </tbody></table></div>`,
      { flush: true }
    )}
    ${card(
      L(lang, 'الضرائب', 'Taxes'),
      `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الاسم', 'Name'))}</th>
        <th class="end">${esc(L(lang, 'النسبة %', 'Rate %'))}</th><th></th></tr></thead><tbody>${rows(s.taxes, 'tax')}
        <tr><td><input name="tax_name_${s.taxes.length}" placeholder="${esc(L(lang, 'ضريبة جديدة', 'New tax'))}"/></td>
        <td class="end"><input class="num-in" type="number" step="any" name="tax_val_${s.taxes.length}" value="15"/></td><td></td></tr>
        </tbody></table></div>`,
      { flush: true }
    )}
    <div class="form-actions"><button class="btn" type="submit" name="action" value="save">${esc(L(lang, 'حفظ الإعدادات', 'Save settings'))}</button></div>
  </form>`
  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'إعدادات المبيعات', 'Sales settings'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'الإعدادات', 'Settings') },
    ],
  })
}

function saveSettings(tenant, body) {
  const s = salesSettings(tenant)
  const next = Object.assign({}, s)
  next.allow_discount = body.allow_discount === 'on' || body.allow_discount === 'true'
  const readList = (kind, key, labelKey) => {
    const out = []
    for (let i = 0; i < 30; i++) {
      const name = body[kind + '_name_' + i]
      const val = body[kind + '_val_' + i]
      if (name === undefined && val === undefined) continue
      if (!String(name || '').trim()) continue
      out.push({ [labelKey]: String(name).trim(), val: Number(val || 0) })
    }
    return out
  }
  const pls = readList('pl', 'pricelists', 'name').map((x, i) => ({ id: (s.pricelists[i] && s.pricelists[i].id) || 'pl-' + (i + 1), name: x.name, en: x.name, discount_pct: x.val }))
  const terms = readList('terms', 'payment_terms', 'ar').map((x, i) => ({
    code: (s.payment_terms[i] && s.payment_terms[i].code) || 'term' + (i + 1),
    ar: x.ar,
    en: x.ar,
    days: x.val,
  }))
  const taxes = readList('tax', 'taxes', 'ar').map((x, i) => ({ id: (s.taxes[i] && s.taxes[i].id) || 'tax-' + (i + 1), ar: x.ar, en: x.ar, rate: x.val }))
  if (pls.length) next.pricelists = pls
  if (terms.length) next.payment_terms = terms
  if (taxes.length) next.taxes = taxes
  if (!next.taxes.find((t) => t.id === next.default_tax)) next.default_tax = next.taxes[0].id
  tenant.settings.sales = next
}

// ── printable quotation ───────────────────────────────────────────────
function printPage(ctx, id) {
  const { tenant, lang } = ctx
  const q = (tenant.collections.quotations || []).find((x) => x.id === id)
  if (!q) return null
  const cur = tenant.currency
  const totals = calcTotals(tenant, q)
  const partner = partnerOf(tenant, q.partner_id)
  const term = termOf(tenant, q.payment_terms)
  const _lg = (tenant.settings || {}).logo
  const logoImg = _lg && _lg.data ? `<img src="data:${_lg.mime};base64,${_lg.data}" style="height:44px;display:block;margin-bottom:6px"/>` : ''
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  const rows = (q.lines || [])
    .map((l) => {
      const c = calcLine(tenant, l)
      return `<tr><td>${esc(l.desc)}</td><td class="n">${esc(l.qty)}</td><td class="n">${esc(money(l.price, cur, lang))}</td>
      <td class="n">${esc(l.discount_pct || 0)}%</td><td class="n">${esc(c.rate)}%</td><td class="n">${esc(money(c.total, cur, lang))}</td></tr>`
    })
    .join('')
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"/>
<title>${esc(q.number)} · ${esc(tenant.name)}</title>
<style>
 @page{size:A4;margin:14mm}
 body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#111827;margin:0;font-size:12px}
 .head{display:flex;justify-content:space-between;border-bottom:2px solid #0e7490;padding-bottom:10px;margin-bottom:14px}
 h1{font-size:18px;margin:0 0 4px}.muted{color:#6b7280;font-size:11.5px}
 table{width:100%;border-collapse:collapse;margin-top:10px}
 th{background:#f1f5f9;padding:7px;border-bottom:1px solid #cbd5e1;text-align:${lang === 'en' ? 'left' : 'right'}}
 td{padding:6px 7px;border-bottom:1px solid #e5e7eb}
 .n{text-align:${lang === 'en' ? 'right' : 'left'};font-variant-numeric:tabular-nums}
 .tot{margin-top:12px;margin-${lang === 'en' ? 'left' : 'right'}:auto;width:280px}
 .tot div{display:flex;justify-content:space-between;padding:4px 0;color:#374151}
 .tot .big{border-top:1px solid #cbd5e1;font-weight:700;color:#111827}
</style></head><body>
<div class="head"><div>${logoImg}<h1>${esc(lang === 'en' ? 'Quotation' : 'عرض سعر')} ${esc(q.number)}</h1>
<div class="muted">${esc(tenant.name)} · ${esc(q.date || '')} · ${esc(L(lang, 'صالح حتى', 'Valid until'))} ${esc(q.validity_date || '—')}</div></div>
<div class="muted">${esc(partner.name || '')}<br/>${esc(partner.phone || '')}<br/>${esc(partner.city || '')}</div></div>
<table><thead><tr><th>${esc(L(lang, 'الوصف', 'Description'))}</th><th class="n">${esc(L(lang, 'الكمية', 'Qty'))}</th>
<th class="n">${esc(L(lang, 'السعر', 'Unit price'))}</th><th class="n">${esc(L(lang, 'خصم', 'Disc'))}</th>
<th class="n">${esc(L(lang, 'ضريبة', 'Tax'))}</th><th class="n">${esc(L(lang, 'الإجمالي', 'Total'))}</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="tot">
<div><span>${esc(L(lang, 'قبل الضريبة', 'Untaxed'))}</span><b>${esc(money(totals.untaxed, cur, lang))}</b></div>
${totals.doc_discount ? `<div><span>${esc(L(lang, 'خصم على الإجمالي', 'Total discount'))}</span><b>-${esc(money(totals.doc_discount, cur, lang))}</b></div>` : ''}
<div><span>${esc(L(lang, 'الضريبة', 'Tax'))}</span><b>${esc(money(totals.tax, cur, lang))}</b></div>
<div class="big"><span>${esc(L(lang, 'الإجمالي', 'Total'))}</span><b>${esc(money(totals.total, cur, lang))}</b></div>
</div>
<p class="muted">${esc(L(lang, 'شروط السداد', 'Payment terms'))}: ${esc(lang === 'en' ? term.en : term.ar)} ·
${esc(L(lang, 'قائمة الأسعار', 'Pricelist'))}: ${esc(pricelistName(tenant, q.pricelist_id, lang))}${q.segment_id ? ' · ' + esc(L(lang, 'شريحة العميل', 'Segment')) + ': ' + esc(((tenant.collections.customer_segments || []).find((g) => g.id === q.segment_id) || {}).name || '') : ''}</p>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

function pricelistName(tenant, id, lang) {
  const l = (tenant.collections.price_lists || []).find((x) => x.id === id)
  if (!l) return ''
  return lang === 'en' && l.en ? l.en : l.name
}

// ── live recalculation: the pricelist decides the unit price ──────────
function recalcScript(tenant, lang, plists, segs, settings) {
  const products = {}
  for (const p of tenant.collections.products || []) products[p.id] = { price: Number(p.price || 0), cost: Number(p.cost || 0), group_id: p.group_id || '', uom: uomText(tenant, p, lang), name: p.name || p.en || '' }
  const variants = {}
  for (const z of tenant.collections.product_sizes || []) {
    ;(variants[z.product_id] = variants[z.product_id] || []).push({ id: z.id, label: z.size || z.name || '', price: Number(z.price_retail || 0) })
  }
  const lists = {}
  for (const l of plists || []) lists[l.id] = l.rules || []
  const rates = {}
  for (const t of settings.taxes || []) rates[t.id] = Number(t.rate || 0)
  const customers = {}
  for (const c of tenant.collections.customers || []) {
    const seg = (segs || []).find((g) => (g.customer_ids || []).includes(c.id))
    customers[c.id] = { list: seg ? seg.pricelist_id : c.pricelist_id || '', seg: seg ? seg.id : '' }
  }
  const segMap = {}
  for (const g of segs || []) segMap[g.id] = g.pricelist_id || ''
  const data = JSON.stringify({ lists, products, variants, rates, customers, segs: segMap, cur: tenant.currency || 'SAR', today: today() })
  const js = `
(function(){
  var D = ${data};
  var spec = {variant:4, product:3, category:2, all:1};
  function r2(v){ return Math.round((Number(v)||0)*100)/100 }
  function best(listId, prod, qty, vid){
    var rules = D.lists[listId] || [], p = D.products[prod] || {};
    var hits = rules.filter(function(r){
      if (Number(r.min_qty||0) > Number(qty||0)) return false;
      if (r.date_from && D.today < r.date_from) return false;
      if (r.date_to && D.today > r.date_to) return false;
      if (r.apply_on === 'variant') return !!vid && r.target_id === vid;
      if (r.apply_on === 'product') return r.target_id === prod;
      if (r.apply_on === 'category') return r.target_id === p.group_id;
      return true;
    });
    hits.sort(function(a,b){ var d=(spec[b.apply_on]||0)-(spec[a.apply_on]||0); if(d) return d; return Number(b.min_qty||0)-Number(a.min_qty||0) });
    return hits[0] || null;
  }
  function variantOf(prod, vid){
    var list = D.variants[prod] || [];
    for (var i=0;i<list.length;i++) if (list[i].id === vid) return list[i];
    return null;
  }
  function fillVariants(tr, keep){
    var ps = tr.querySelector('.qline-product'), vs = tr.querySelector('.qline-variant');
    if (!ps || !vs) return;
    var list = D.variants[ps.value] || [], prev = keep != null ? keep : vs.value;
    vs.innerHTML = '';
    var o0 = document.createElement('option');
    o0.value = '';
    o0.textContent = list.length ? '— بدون متغير —' : 'لا متغيرات';
    vs.appendChild(o0);
    list.forEach(function(v){
      var o = document.createElement('option');
      o.value = v.id; o.textContent = v.label;
      if (v.id === prev) o.selected = true;
      vs.appendChild(o);
    });
  }
  function priceFor(listId, prod, qty, vid){
    var p = D.products[prod] || {}, v0 = variantOf(prod, vid);
    var base = v0 ? Number(v0.price||0) : Number(p.price||0), r = best(listId, prod, qty, vid);
    if (!r) return base;
    var v = Number(r.value||0);
    if (r.price_type === 'discount') return r2(base*(1-v/100));
    if (r.price_type === 'fixed') return r2(v);
    if (r.price_type === 'formula') { try { return r2(Math.max(0, Function('price','cost','return ('+r.value+')')(base, Number(p.cost||0)))) } catch(e){ return base } }
    return base;
  }
  function money(v){ return (Number(v)||0).toLocaleString('en-US',{minimumFractionDigits:2, maximumFractionDigits:2}) + ' ' + D.cur }
  function setText(id, v){ var el = document.getElementById(id); if (el) el.textContent = money(v) }
  function recalc(){
    var ls = document.getElementById('pl-select'), listId = ls ? ls.value : '';
    var tot = {u:0,d:0,t:0,g:0};
    document.querySelectorAll('tr.qline').forEach(function(tr){
      var ps = tr.querySelector('.qline-product'); if (!ps || !ps.value) return;
      var qtyEl = tr.querySelector('input[name^="line_qty_"]');
      var priceEl = tr.querySelector('input[name^="line_price_"]');
      var discEl = tr.querySelector('input[name^="line_disc_"]');
      var taxEl = tr.querySelector('select[name^="line_tax_"]');
      if (!qtyEl || !priceEl) return;
      var qty = Number(qtyEl.value||0);
      var vEl = tr.querySelector('.qline-variant'), vid = vEl ? vEl.value : '';
      if (priceEl.dataset.auto === '1') priceEl.value = priceFor(listId, ps.value, qty, vid);
      var price = Number(priceEl.value||0), disc = Number((discEl && discEl.value)||0);
      var gross = qty*price, discAmt = gross*disc/100, net = gross-discAmt;
      var rate = D.rates[(taxEl && taxEl.value)||''] || 0, tax = net*rate/100;
      var nEl = tr.querySelector('.row-net'), tEl = tr.querySelector('.row-total');
      var uEl = tr.querySelector('.uom-cell');
      if (uEl) uEl.textContent = (D.products[ps.value] || {}).uom || '—';
      if (nEl) nEl.textContent = money(net);
      if (tEl) tEl.textContent = money(net+tax);
      tot.u += net; tot.d += discAmt; tot.t += tax; tot.g += net+tax;
    });
    var dtEl = document.getElementById('doc-discount-type'), dvEl = document.getElementById('doc-discount-value');
    var docDisc = 0, dv = Number((dvEl && dvEl.value) || 0);
    if (dtEl && dtEl.value === 'percent') docDisc = tot.u * dv / 100;
    else if (dtEl && dtEl.value === 'amount') docDisc = Math.min(dv, tot.u);
    docDisc = r2(docDisc);
    var base = r2(tot.u - docDisc), taxAfter = tot.u > 0 ? r2(tot.t * base / tot.u) : 0;
    setText('tot-untaxed', base); setText('tot-discount', tot.d); setText('tot-docdisc', docDisc);
    setText('tot-tax', taxAfter); setText('tot-total', r2(base + taxAfter));
  }
  function setAuto(tr, on){
    var p = tr.querySelector('input[name^="line_price_"]'), h = tr.querySelector('input[name^="line_auto_"]');
    if (p) p.dataset.auto = on ? '1' : '0';
    if (h) h.value = on ? '1' : '0';
  }
  document.addEventListener('input', function(e){
    var n = (e.target && e.target.name) || '';
    if (/^line_qty_/.test(n) || /^line_disc_/.test(n)) recalc();
    if (/^line_price_/.test(n)) { var tr = e.target.closest('tr'); if (tr) setAuto(tr, false); recalc(); }
    if (n === 'discount_value') recalc();
    if (/^line_product_/.test(n)) { var tr2 = e.target.closest('tr'); if (tr2) { fillVariants(tr2, ''); setAuto(tr2, true); } recalc(); }
  });
  document.addEventListener('change', function(e){
    var n = (e.target && e.target.name) || '';
    if (n === 'pricelist_id') { document.querySelectorAll('tr.qline').forEach(function(tr){ setAuto(tr, true) }); recalc(); }
    if (/^line_variant_/.test(n)) {
      var trv = e.target.closest('tr'), vv = variantOf(((trv && trv.querySelector('.qline-product')) || {}).value, e.target.value);
      if (trv && vv) {
        var dEl = trv.querySelector('input[name^="line_desc_"]');
        var pName = ((D.products[((trv.querySelector('.qline-product')||{}).value)]||{}).name) || '';
        if (dEl && (!dEl.value || dEl.value === pName)) dEl.value = pName ? pName + ' · ' + vv.label : vv.label;
        setAuto(trv, true);
      }
      recalc();
    }
    if (/^line_tax_/.test(n)) recalc();
    if (n === 'discount_type') recalc();
    if (n === 'partner_id') {
      var c = D.customers[e.target.value] || {};
      var ls = document.getElementById('pl-select'), sg = document.getElementById('seg-select');
      if (sg) sg.value = c.seg || '';
      if (ls && c.list) { ls.value = c.list; document.querySelectorAll('tr.qline').forEach(function(tr){ setAuto(tr, true) }); }
      recalc();
    }
    if (n === 'segment_id') {
      var ls2 = document.getElementById('pl-select'), l = D.segs[e.target.value];
      if (ls2 && l) { ls2.value = l; document.querySelectorAll('tr.qline').forEach(function(tr){ setAuto(tr, true) }); }
      recalc();
    }
  });
  window.addEventListener('load', function(){ document.querySelectorAll('tr.qline').forEach(function(tr){ fillVariants(tr) }); recalc() });
})();
`
  return '<script>' + js + '</script>'
}

// Chatter on the quotation, the same block the standard documents carry.
function chatterCard(ctx, resId) {
  const { tenant, lang } = ctx
  const entries = CHT.list(tenant, 'quotations', resId)
  const rows = entries.length
    ? entries
        .slice(0, 30)
        .map(
          (e) => `<div class="tl-row"><span class="tl-dot ${e.type === 'note' ? 'tl-brand' : ''}"></span>
        <div class="tl-main"><div class="tl-head"><b>${esc(e.by || '')}</b><span class="muted">${esc(fmtDate(e.at, lang))}</span></div>
        <div class="tl-detail">${esc(e.body)}</div></div></div>`
        )
        .join('')
    : `<div class="empty">${esc(L(lang, 'لا ملاحظات ولا تغييرات مسجلة بعد', 'No notes or tracked changes yet'))}</div>`
  return card(
    L(lang, 'سجل المستند', 'Chatter'),
    `<form method="post" action="/t/${esc(tenant.slug)}/chatter/quotations/${esc(resId)}" style="margin-bottom:12px">
      <div class="field"><textarea name="body" rows="2" placeholder="${esc(L(lang, 'اكتب ملاحظة داخلية على العرض…', 'Log an internal note on this quotation…'))}"></textarea></div>
      <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm btn-line" type="submit">${esc(L(lang, 'إضافة ملاحظة', 'Post note'))}</button></div>
    </form>
    <div class="chatter">${rows}</div>`
  )
}

module.exports = {

  listPage,
  formPage,
  saveQuotation,
  createInvoice,
  settingsPage,
  saveSettings,
  printPage,
  ensureQuotations,
  calcTotals,
  calcLine,
  salesSettings,
}
