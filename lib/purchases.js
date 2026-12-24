'use strict'
// Purchases, the way Odoo does it: RFQ → purchase order → goods receipt →
// vendor bill, with the order form, its status bar and buttons, the Odoo list
// columns with a totals footer, a kanban view, stock moving in on receipt, and
// the vendor bill posting to accounting (inventory debit / supplier credit).
const { esc, card, badge, icon } = require('./ui')
const { money, fmtDate } = require('./i18n')
const ACC = require('./accounting')
const TRD = require('./trading')
const CHT = require('./chatter')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

// Unit label for a product line, read from the UoM master the way Odoo reads
// uom_id off the product.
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

// A unit named from the tenant's UoM master, by record id or by code.
function uomName(tenant, v, lang) {
  if (!v) return ''
  const list = (tenant.collections && tenant.collections.uoms) || []
  const u = list.find((x) => x.id === v) || list.find((x) => x.code === v)
  if (u) {
    const pair = UOM_LABELS[u.code]
    return pair ? (lang === 'en' ? pair[1] : pair[0]) : u.name || u.code
  }
  const pair = UOM_LABELS[v]
  return pair ? (lang === 'en' ? pair[1] : pair[0]) : ''
}

function r2(v) {
  return Math.round(Number(v || 0) * 100) / 100
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

// Taxes, payment terms and buyers are the same master data the sales side
// keeps, so a purchase and its bill always agree on the maths.
function pSettings(tenant) {
  const SAL = require('./sales')
  const s = SAL.salesSettings(tenant)
  return {
    taxes: s.taxes,
    default_tax: s.default_tax,
    payment_terms: s.payment_terms,
    buyers: s.salespeople,
    allow_discount: s.allow_discount,
  }
}

function taxOf(tenant, id) {
  const s = pSettings(tenant)
  return s.taxes.find((t) => t.id === id) || s.taxes.find((t) => t.id === s.default_tax) || s.taxes[0]
}

function termOf(tenant, code) {
  const s = pSettings(tenant)
  return s.payment_terms.find((t) => t.code === code) || s.payment_terms[0]
}

function calcLine(tenant, line) {
  const s = pSettings(tenant)
  const qty = Number(line.qty || 0)
  const price = Number(line.price || 0)
  const gross = r2(qty * price)
  const discPct = s.allow_discount ? Number(line.discount_pct || 0) : 0
  const discount = r2((gross * discPct) / 100)
  const net = r2(gross - discount)
  const rate = Number(taxOf(tenant, line.tax_id).rate || 0)
  const tax = r2((net * rate) / 100)
  return { gross, discount, net, tax, total: r2(net + tax), rate }
}

function calcTotals(tenant, o) {
  let untaxed = 0
  let discount = 0
  let tax = 0
  let total = 0
  for (const line of o.lines || []) {
    const c = calcLine(tenant, line)
    untaxed += c.net
    discount += c.discount
    tax += c.tax
    total += c.total
  }
  return { untaxed: r2(untaxed), discount: r2(discount), tax: r2(tax), total: r2(total) }
}

const STATES = {
  draft: { ar: 'طلب عرض سعر', en: 'RFQ', tone: 'gray' },
  sent: { ar: 'تم إرسال طلب العرض', en: 'RFQ sent', tone: 'warn' },
  purchase: { ar: 'أمر شراء', en: 'Purchase order', tone: 'ok' },
  received: { ar: 'تم الاستلام', en: 'Received', tone: 'ok' },
  cancel: { ar: 'ملغي', en: 'Cancelled', tone: 'danger' },
}

function stateLabel(state, lang) {
  const s = STATES[state] || STATES.draft
  return lang === 'en' ? s.en : s.ar
}

function supplierOf(tenant, id) {
  return (tenant.collections.suppliers || []).find((c) => c.id === id) || {}
}

function billOf(tenant, id) {
  return (tenant.collections.purchase_bills || []).find((d) => d.id === id) || null
}

function returnOf(tenant, id) {
  return (tenant.collections.purchase_returns || []).find((d) => d.id === id) || null
}

// ── demo orders, built from this tenant's own suppliers and products ──
function ensureOrders(tenant) {
  tenant.collections.purchase_orders = tenant.collections.purchase_orders || []
  if (tenant.collections.purchase_orders.length) return
  const c = tenant.collections
  const suppliers = (c.suppliers || []).slice(0, 4)
  const products = (c.products || []).filter((p) => p.item_type !== 'service').slice(0, 6)
  if (!suppliers.length || !products.length) return
  const s = pSettings(tenant)
  const mk = (idx, supplier, picks, state, daysAgo) => {
    const date = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10)
    const expected = new Date(Date.now() + (7 - daysAgo) * 86400000).toISOString().slice(0, 10)
    const lines = picks.map((p, i) => ({
      product_id: p.id,
      desc: p.name || p.en || '',
      qty: [20, 50, 12, 80][i % 4],
      price: r2(Number(p.cost || 0) || Number(p.price || 0) * 0.72),
      uom_id: p.uom_purchase_id || p.uom_id || '',
      discount_pct: 0,
      tax_id: s.default_tax,
    }))
    return {
      id: uid('po'),
      createdAt: new Date().toISOString(),
      number: 'PO-' + (1001 + idx),
      date_order: date,
      expected_date: expected,
      partner_id: supplier.id,
      payment_terms: 'net30',
      currency: tenant.currency,
      buyer: s.buyers[idx % s.buyers.length],
      state,
      lines,
      bill_id: '',
      return_id: '',
      received_at: '',
      note: '',
    }
  }
  c.purchase_orders = [
    mk(0, suppliers[0], [products[0], products[1]], 'draft', 1),
    mk(1, suppliers[1] || suppliers[0], [products[2] || products[0]], 'sent', 4),
    mk(2, suppliers[2] || suppliers[0], [products[3] || products[0], products[4] || products[0]], 'purchase', 9),
    mk(3, suppliers[3] || suppliers[0], [products[5] || products[0]], 'received', 16),
    // one confirmed order is still waiting for its vendor bill, so the bill screen
    // has something real to raise a bill from
    mk(4, suppliers[1] || suppliers[0], [products[1] || products[0], products[2] || products[0]], 'purchase', 3),
  ]
  for (const o of c.purchase_orders) Object.assign(o, calcTotals(tenant, o))
  // the oldest order already came in and was billed, so the list shows a
  // populated receipt and a link to its vendor bill
  const done = c.purchase_orders[3]
  try {
    const REC = require('./receipts')
    const body = { purchase_order_id: done.id, date: done.expected_date || today(), warehouse_id: ((c.warehouses || [])[0] || {}).id || '', note: 'استلام كامل' }
    ;(done.lines || []).forEach((l, i) => {
      body['line_product_' + i] = l.product_id
      body['line_desc_' + i] = l.desc
      body['line_price_' + i] = l.price
      body['line_ordered_' + i] = l.qty
      body['line_done_' + i] = l.qty
    })
    const rec = REC.saveReceipt(tenant, '', body)
    if (rec) REC.postReceipt(tenant, rec)
    createBill(tenant, done)
  } catch (e) {
    /* seeding is best effort */
  }
  try {
    require('./provision').save(tenant)
  } catch (e) {
    /* seeding is best effort */
  }
}

// ── list: Odoo columns, totals footer, search, filters, kanban ────────
function listPage(ctx, params) {
  const { tenant, lang } = ctx
  ensureOrders(tenant)
  const slug = tenant.slug
  const p = params || {}
  const q = String(p.q || '').trim().toLowerCase()
  const state = String(p.state || '')
  const view = p.view === 'kanban' ? 'kanban' : 'list'
  let rows = (tenant.collections.purchase_orders || []).slice()
  if (state) rows = rows.filter((r) => r.state === state)
  if (q) {
    rows = rows.filter((r) => {
      const pn = supplierOf(tenant, r.partner_id).name || ''
      return (String(r.number) + ' ' + pn + ' ' + (r.buyer || '')).toLowerCase().indexOf(q) !== -1
    })
  }
  rows.sort((a, b) => String(b.date_order).localeCompare(String(a.date_order)) || String(b.number).localeCompare(String(a.number)))
  const total = r2(rows.reduce((s, r) => s + Number(calcTotals(tenant, r).total || 0), 0))
  const cur = tenant.currency

  const qs = (extra) => {
    const u = new URLSearchParams()
    if (p.q) u.set('q', p.q)
    if (state) u.set('state', state)
    u.set('view', view)
    return '/t/' + slug + '/purchases?' + u.toString() + (extra ? '&' + extra : '')
  }

  const chips = [['', L(lang, 'الكل', 'All')], ['draft', stateLabel('draft', lang)], ['sent', stateLabel('sent', lang)], ['purchase', stateLabel('purchase', lang)], ['received', stateLabel('received', lang)], ['cancel', stateLabel('cancel', lang)]]
    .map(([key, label]) => {
      const u = new URLSearchParams()
      if (p.q) u.set('q', p.q)
      if (key) u.set('state', key)
      u.set('view', view)
      return `<a class="chip${state === key ? ' on' : ''}" href="/t/${slug}/purchases?${u.toString()}">${esc(label)}</a>`
    })
    .join('')

  const header = `<div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'المشتريات · أوامر الشراء', 'Purchases · orders'))}</h2>
        <div class="lead">${rows.length} ${esc(L(lang, 'مستند', 'documents'))} · ${esc(money(total, cur, lang))}</div></div>
      <div class="toolbar">
        <div class="seg-switch">
          <a class="seg${view === 'list' ? ' on' : ''}" href="${esc(qs().replace('view=kanban', 'view=list'))}">${esc(L(lang, 'قائمة', 'List'))}</a>
          <a class="seg${view === 'kanban' ? ' on' : ''}" href="${esc(qs().replace('view=list', 'view=kanban'))}">${esc(L(lang, 'كانبان', 'Kanban'))}</a>
        </div>
        <a class="ghost-btn" href="/t/${slug}/purchases/receipts">${esc(L(lang, 'الاستلامات', 'Receipts'))}</a>
        <a class="ghost-btn" href="/t/${slug}/e/purchase_bills">${esc(L(lang, 'فواتير الشراء', 'Vendor bills'))}</a>
        <a class="ghost-btn" href="/t/${slug}/e/suppliers">${esc(L(lang, 'الموردين', 'Vendors'))}</a>
        <a class="btn" href="/t/${slug}/purchases/new">${icon('plus')} ${esc(L(lang, 'جديد', 'New'))}</a>
      </div>
    </div>
    <form method="get" action="/t/${slug}/purchases" class="listbar">
      <input type="hidden" name="view" value="${esc(view)}"/>
      ${state ? `<input type="hidden" name="state" value="${esc(state)}"/>` : ''}
      <input class="search-input" type="search" name="q" value="${esc(p.q || '')}" placeholder="${esc(L(lang, 'بحث: رقم الأمر أو المورد أو المشتري', 'Search: number, vendor or buyer'))}"/>
      <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
      <span class="listbar-sep">|</span>
      ${chips}
    </form>
  </div>`

  let body
  if (view === 'kanban') {
    const cols = ['draft', 'sent', 'purchase', 'received', 'cancel']
      .map((st) => {
        const list = rows.filter((r) => r.state === st)
        const cards = list
          .map(
            (r) => `<a class="kcard" href="/t/${slug}/purchases/${esc(r.id)}">
            <div class="kcard-t">${esc(r.number)}</div>
            <div class="kcard-s">${esc(supplierOf(tenant, r.partner_id).name || '')}</div>
            <div class="kcard-s">${esc(fmtDate(r.date_order, lang))} · ${esc(r.buyer || '')}</div>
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
        const bill = billOf(tenant, r.bill_id)
        return `<tr data-href="/t/${slug}/purchases/${esc(r.id)}">
        <td><a class="mono" href="/t/${slug}/purchases/${esc(r.id)}"><b>${esc(r.number)}</b></a></td>
        <td>${esc(fmtDate(r.date_order, lang))}</td>
        <td>${esc(supplierOf(tenant, r.partner_id).name || '')}</td>
        <td>${esc(r.expected_date ? fmtDate(r.expected_date, lang) : '—')}</td>
        <td>${esc(r.buyer || '')}</td>
        <td class="end"><b class="num">${esc(money(calcTotals(tenant, r).total, cur, lang))}</b></td>
        <td>${badge(stateLabel(r.state, lang), (STATES[r.state] || STATES.draft).tone)}</td>
        <td>${bill ? `<a class="mono" href="/t/${slug}/e/purchase_bills/${esc(bill.id)}">${esc(bill.number)}</a>` : '<span class="muted">—</span>'}</td>
      </tr>`
      })
      .join('')
    body = rows.length
      ? `<div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(L(lang, 'الرقم', 'Number'))}</th>
            <th>${esc(L(lang, 'تاريخ الأمر', 'Order date'))}</th>
            <th>${esc(L(lang, 'المورد', 'Vendor'))}</th>
            <th>${esc(L(lang, 'الاستلام المتوقع', 'Expected receipt'))}</th>
            <th>${esc(L(lang, 'المشتري', 'Buyer'))}</th>
            <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th>
            <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
            <th>${esc(L(lang, 'الفاتورة', 'Bill'))}</th>
          </tr></thead>
          <tbody>${rowsHTML}</tbody>
          <tfoot><tr><td colspan="5"><b>${esc(L(lang, 'الإجمالي', 'Total'))}</b></td>
            <td class="end"><b class="num">${esc(money(total, cur, lang))}</b></td><td colspan="2"></td></tr></tfoot>
        </table></div>`
      : `<div class="empty">${esc(L(lang, 'مفيش أوامر شراء بالفلتر ده', 'No purchase orders match this filter'))}</div>`
  }

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'أوامر الشراء', 'Purchase orders'),
    active: 'purchase',
    body: header + card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المشتريات', 'Purchases'), href: '/t/' + slug + '/purchases' },
      { label: L(lang, 'أوامر الشراء', 'Purchase orders') },
    ],
  })
}

// ── form: header buttons, status bar, Odoo fields, lines, totals ──────
function formPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  ensureOrders(tenant)
  const o = opts || {}
  const slug = tenant.slug
  const cur = tenant.currency
  const s = pSettings(tenant)
  const isNew = !id
  const po = isNew
    ? { id: '', number: L(lang, 'جديد', 'New'), date_order: today(), expected_date: today(), state: 'draft', lines: [], payment_terms: 'net30', currency: cur, buyer: s.buyers[0] }
    : (tenant.collections.purchase_orders || []).find((x) => x.id === id)
  if (!po) return null
  const form = o.form || po
  const totals = calcTotals(tenant, form)
  const bill = billOf(tenant, po.bill_id)
  const note = returnOf(tenant, po.return_id)
  const REC = require('./receipts')

  const opt = (list, val, labelOf) =>
    list.map((x) => `<option value="${esc(x.id || x.code)}"${String(val) === String(x.id || x.code) ? ' selected' : ''}>${esc(labelOf(x))}</option>`).join('')

  const suppliers = (tenant.collections.suppliers || []).map((c) => ({ id: c.id, label: c.name || c.number || '' }))
  const products = (tenant.collections.products || []).map((p) => ({
    id: p.id,
    label: (p.code ? p.code + ' · ' : '') + (p.name || p.en || ''),
    cost: p.cost,
    uom: uomText(tenant, p, lang),
    uom_id: p.uom_id || '',
    uom_purchase_id: p.uom_purchase_id || p.uom_id || '',
  }))
  // Every line can be bought in a unit of its own: the product's purchase unit
  // by default (carton, sack…), switchable to any unit in the master.
  const uoms = (tenant.collections.uoms || []).map((u) => ({ id: u.id, label: uomName(tenant, u.id, lang) || u.code || u.name || '' }))
  const uomSelect = (name, selected) =>
    `<select name="${name}" class="uom-select">${uoms
      .map((u) => `<option value="${esc(u.id)}"${selected === u.id ? ' selected' : ''}>${esc(u.label)}</option>`)
      .join('')}</select>`
  const lineUom = (line) => {
    if (line.uom_id) return line.uom_id
    const p = products.find((x) => x.id === line.product_id) || {}
    return p.uom_purchase_id || ''
  }

  const lineRows = (form.lines || [])
    .map((line, i) => {
      const c = calcLine(tenant, line)
      return `<tr class="qline">
      <td><select name="line_product_${i}" class="qline-product">
        <option value="">${esc(L(lang, '— اختر صنف —', '— pick a product —'))}</option>
        ${products.map((p) => `<option value="${esc(p.id)}"${line.product_id === p.id ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}
      </select></td>
      <td><input name="line_desc_${i}" value="${esc(line.desc || '')}" placeholder="${esc(L(lang, 'وصف', 'Description'))}"/></td>
      <td class="end"><input class="num-in" name="line_qty_${i}" type="number" step="any" value="${esc(line.qty == null ? '' : line.qty)}"/></td>
      <td>${uoms.length ? uomSelect('line_uom_' + i, lineUom(line)) : `<span class="uom-cell mono">${esc((products.find((p) => p.id === line.product_id) || {}).uom || '—')}</span>`}${
        lineUom(line) && (products.find((p) => p.id === line.product_id) || {}).uom_id && lineUom(line) !== (products.find((p) => p.id === line.product_id) || {}).uom_id
          ? `<div class="muted" style="font-size:11px">${esc(L(lang, 'وحدة شراء', 'Purchase unit'))}</div>`
          : ''
      }</td>
      <td class="end"><input class="num-in" name="line_price_${i}" type="number" step="any" value="${esc(line.price == null ? '' : line.price)}"/></td>
      ${s.allow_discount ? `<td class="end"><input class="num-in" name="line_disc_${i}" type="number" step="any" value="${esc(line.discount_pct || 0)}"/></td>` : ''}
      <td><select name="line_tax_${i}">${opt(s.taxes, line.tax_id || s.default_tax, (t) => (lang === 'en' ? t.en : t.ar))}</select></td>
      <td class="end"><span class="num">${esc(money(c.net, cur, lang))}</span></td>
      <td class="end"><b class="num">${esc(money(c.total, cur, lang))}</b></td>
      <td class="end muted">${esc(r2(Number(line.qty || 0) - REC.receivedQty(tenant, po.id || '', line.product_id)))}</td>
      <td class="end"><button class="ghost-btn qline-del" type="submit" name="remove_line" value="${i}" formnovalidate>✕</button></td>
    </tr>`
    })
    .join('')

  const nextIndex = (form.lines || []).length
  const seq = ['draft', 'sent', 'purchase', 'received', 'cancel']
  const curIdx = seq.indexOf(po.state || 'draft')
  const stateBar = seq
    .map((st, i) => {
      const isCur = (po.state || 'draft') === st
      const done = curIdx >= 0 && i <= curIdx
      return `<span class="st-step${done ? ' on' : ''}${isCur ? ' cur' : ''}">${esc(stateLabel(st, lang))}</span>`
    })
    .join('<span class="st-sep">›</span>')

  const buttons = []
  buttons.push(`<button class="btn" type="submit" name="action" value="save">${esc(L(lang, 'حفظ', 'Save'))}</button>`)
  if (po.state === 'draft') {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="send">${esc(L(lang, 'إرسال', 'Send'))}</button>`)
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="confirm">${esc(L(lang, 'تأكيد الأمر', 'Confirm order'))}</button>`)
  }
  if (po.state === 'sent') {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="confirm">${esc(L(lang, 'تأكيد الأمر', 'Confirm order'))}</button>`)
  }

  if (['purchase', 'received'].includes(po.state) && !bill) {
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="bill">${esc(L(lang, 'إنشاء فاتورة', 'Create bill'))}</button>`)
  }
  if (po.state === 'received' && !note) {
    buttons.push(`<button class="ghost-btn" type="submit" name="action" value="debit_note">${esc(L(lang, 'إشعار مدين (مرتجع)', 'Debit note (return)'))}</button>`)
  }
  if (['draft', 'sent', 'purchase'].includes(po.state)) {
    buttons.push(`<button class="ghost-btn" type="submit" name="action" value="cancel">${esc(L(lang, 'إلغاء', 'Cancel'))}</button>`)
  }
  const printBtn = isNew ? '' : `<a class="ghost-btn" href="/t/${slug}/purchases/${esc(po.id)}/print" target="_blank">${esc(L(lang, 'طباعة PDF', 'Print PDF'))}</a>`

  const rStatus = REC.orderStatus(tenant, po)
  const receipts = isNew ? [] : REC.receiptsOf(tenant, po.id)
  const links = [
    !isNew && rStatus.remaining > 0 && ['purchase', 'received'].includes(po.state) ? `<a class="ghost-btn" href="/t/${slug}/purchases/receipts/new?po=${esc(po.id)}">${esc(L(lang, 'استلام جديد', 'New receipt'))}</a>` : '',
    ...receipts.map((r) => `<a class="ghost-btn" href="/t/${slug}/purchases/receipts/${esc(r.id)}">${esc(L(lang, 'استلام', 'Receipt'))} · ${esc(r.number)}</a>`),
    bill ? `<a class="ghost-btn" href="/t/${slug}/e/purchase_bills/${esc(bill.id)}">${esc(L(lang, 'فاتورة المورد', 'Vendor bill'))} · ${esc(bill.number)}</a>` : '',
    note ? `<a class="ghost-btn" href="/t/${slug}/e/purchase_returns/${esc(note.id)}">${esc(L(lang, 'إشعار مدين', 'Debit note'))} · ${esc(note.number)}</a>` : '',
  ].join('')

  const term = termOf(tenant, form.payment_terms)

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(po.number || L(lang, 'أمر شراء جديد', 'New purchase order'))}</h2>
      <div class="lead">${esc(L(lang, 'أمر شراء', 'Purchase order'))} · ${esc(supplierOf(tenant, form.partner_id).name || '')} · ${esc(L(lang, 'حالة الاستلام', 'Receipt status'))}: ${esc(lang === 'en' ? rStatus.label.en : rStatus.label.ar)}${rStatus.remaining > 0 ? ' · ' + esc(L(lang, 'متبقي', 'Remaining')) + ' ' + esc(rStatus.remaining) : ''}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/purchases">${esc(L(lang, 'كل الأوامر', 'All orders'))}</a>${links}</div>
  </div>
  <div class="statusbar"><div class="st-track">${stateBar}</div></div>
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  <form method="post" action="/t/${slug}/purchases/${isNew ? 'new' : esc(po.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions">${buttons.join('')}${printBtn}</div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'المورد', 'Vendor'))} *</label>
          <select name="partner_id"><option value="">${esc(L(lang, '— اختر مورد —', '— pick a vendor —'))}</option>
          ${opt(suppliers, form.partner_id, (c) => c.label)}</select></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ الأمر', 'Order date'))}</label>
          <input type="date" name="date_order" value="${esc(form.date_order || today())}"/></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ الاستلام المتوقع', 'Expected receipt'))}</label>
          <input type="date" name="expected_date" value="${esc(form.expected_date || '')}"/></div>
        <div class="field"><label>${esc(L(lang, 'شروط السداد', 'Payment terms'))}</label>
          <select name="payment_terms">${opt(s.payment_terms, form.payment_terms, (x) => (lang === 'en' ? x.en : x.ar) + ' · ' + x.days + ' ' + L(lang, 'يوم', 'days'))}</select></div>
        <div class="field"><label>${esc(L(lang, 'العملة', 'Currency'))}</label>
          <select name="currency">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD'].map((c) => `<option${(form.currency || cur) === c ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'المشتري', 'Buyer'))}</label>
          <select name="buyer">${s.buyers.map((n) => `<option${form.buyer === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      </div>
    </div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'بنود الأمر', 'Order lines'))}</h2></div>
      <div class="table-wrap"><table class="table qtable">
        <thead><tr>
          <th>${esc(L(lang, 'الصنف', 'Product'))}</th>
          <th>${esc(L(lang, 'الوصف', 'Description'))}</th>
          <th class="end">${esc(L(lang, 'الكمية', 'Qty'))}</th>
          <th>${esc(L(lang, 'الوحدة', 'Unit'))}</th>
          <th class="end">${esc(L(lang, 'سعر الوحدة', 'Unit price'))}</th>
          ${s.allow_discount ? `<th class="end">${esc(L(lang, 'خصم %', 'Disc %'))}</th>` : ''}
          <th>${esc(L(lang, 'الضريبة', 'Tax'))}</th>
          <th class="end">${esc(L(lang, 'قبل الضريبة', 'Untaxed'))}</th>
          <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th>
          <th class="end">${esc(L(lang, 'متبقي', 'Remaining'))}</th>
          <th></th>
        </tr></thead>
        <tbody>${lineRows}
          <tr class="qline"><td><select name="line_product_${nextIndex}" class="qline-product">
            <option value="">${esc(L(lang, '— اختر صنف —', '— pick a product —'))}</option>
            ${products.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}
          </select></td>
          <td><input name="line_desc_${nextIndex}" placeholder="${esc(L(lang, 'وصف', 'Description'))}"/></td>
          <td class="end"><input class="num-in" name="line_qty_${nextIndex}" type="number" step="any"/></td>
          <td>${uoms.length ? uomSelect('line_uom_' + nextIndex, '') : `<span class="uom-cell mono">—</span>`}</td>
          <td class="end"><input class="num-in" name="line_price_${nextIndex}" type="number" step="any"/></td>
          ${s.allow_discount ? `<td class="end"><input class="num-in" name="line_disc_${nextIndex}" type="number" step="any" value="0"/></td>` : ''}
          <td><select name="line_tax_${nextIndex}">${opt(s.taxes, s.default_tax, (t) => (lang === 'en' ? t.en : t.ar))}</select></td>
          <td class="end"><span class="muted">—</span></td>
          <td class="end"><span class="muted">—</span></td>
          <td></td></tr>
        </tbody>
      </table></div>
      <div class="card-body">
        <div class="totals-box">
          <div><span>${esc(L(lang, 'قبل الضريبة', 'Untaxed'))}</span><b class="num">${esc(money(totals.untaxed, cur, lang))}</b></div>
          <div><span>${esc(L(lang, 'الخصم', 'Discount'))}</span><b class="num">${esc(money(totals.discount, cur, lang))}</b></div>
          <div><span>${esc(L(lang, 'الضريبة', 'Tax'))}</span><b class="num">${esc(money(totals.tax, cur, lang))}</b></div>
          <div class="big"><span>${esc(L(lang, 'الإجمالي', 'Total'))}</span><b class="num">${esc(money(totals.total, cur, lang))}</b></div>
        </div>
        <p class="muted">${esc(L(lang, 'شروط السداد', 'Payment terms'))}: ${esc(lang === 'en' ? term.en : term.ar)} · ${esc(term.days)} ${esc(L(lang, 'يوم', 'days'))}</p>
      </div>
    </div>
  </form>
  ${po.id ? chatterCard(ctx, po.id) : ''}
  <script>(function(){var M=${JSON.stringify(products.reduce((a, p) => { a[p.id] = { uom: p.uom, purchase: p.uom_purchase_id, sales: p.uom_id }; return a }, {}))};
  document.addEventListener('change', function(e){var n=(e.target&&e.target.name)||'';if(!/^line_product_/.test(n))return;var tr=e.target.closest('tr');if(!tr)return;
    var m=M[e.target.value]||{}, c=tr.querySelector('.uom-cell'), s=tr.querySelector('.uom-select');
    if(c)c.textContent=m.uom||'—';
    if(s&&m.purchase)s.value=m.purchase;
  });})();</script>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: (po.number || '') + ' · ' + L(lang, 'أمر شراء', 'Purchase order'),
    active: 'purchase',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المشتريات', 'Purchases'), href: '/t/' + slug + '/purchases' },
      { label: po.number || L(lang, 'جديد', 'New') },
    ],
  })
}

function readForm(tenant, body) {
  const s = pSettings(tenant)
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
    lines.push({
      product_id: pid || '',
      desc: String(desc || product.name || '').trim(),
      qty,
      price,
      uom_id: body['line_uom_' + i] || product.uom_purchase_id || product.uom_id || '',
      discount_pct: s.allow_discount ? disc : 0,
      tax_id: tax,
    })
  }
  return {
    partner_id: body.partner_id || '',
    date_order: body.date_order || today(),
    expected_date: body.expected_date || '',
    payment_terms: body.payment_terms || s.payment_terms[0].code,
    currency: body.currency || tenant.currency,
    buyer: body.buyer || s.buyers[0],
    lines,
  }
}

function saveOrder(tenant, id, body) {
  ensureOrders(tenant)
  const data = readForm(tenant, body)
  let po = (tenant.collections.purchase_orders || []).find((x) => x.id === id)
  if (!po) {
    tenant.counters = tenant.counters || {}
    tenant.counters.purchase_orders = (tenant.counters.purchase_orders || 1000) + 1
    po = { id: uid('po'), createdAt: new Date().toISOString(), number: 'PO-' + tenant.counters.purchase_orders, state: 'draft', bill_id: '', return_id: '', received_at: '', lines: [] }
    tenant.collections.purchase_orders.push(po)
  }
  Object.assign(po, data)
  Object.assign(po, calcTotals(tenant, po))
  return po
}

// Goods receipt: stock comes in at the ordered price, and the product's cost
// moves to the weighted average of what is already on hand and what arrived.
function receiveGoods(tenant, po, opts) {
  const o = opts || {}
  const c = tenant.collections
  c.stock_moves = c.stock_moves || []
  const wh = (c.warehouses || [])[0]
  if (po.number) c.stock_moves = c.stock_moves.filter((m) => m.ref !== po.number)
  for (const l of po.lines || []) {
    if (!l.product_id || !Number(l.qty)) continue
    const product = (c.products || []).find((p) => p.id === l.product_id)
    const onHand = TRD.stockOf(tenant, l.product_id)
    const price = Number(l.price || 0)
    c.stock_moves.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: wh ? wh.id : '',
      date: today(),
      type: 'in',
      qty: Number(l.qty),
      value: r2(Number(l.qty) * price),
      ref: po.number,
    })
    if (product && Number(product.cost || 0) > 0 && onHand > 0) {
      const avg = (onHand * Number(product.cost || 0) + Number(l.qty) * price) / (onHand + Number(l.qty))
      product.cost = r2(avg)
    } else if (product) {
      product.cost = r2(price)
    }
  }
  po.state = 'received'
  po.received_at = new Date().toISOString()
  if (!o.silent) {
    try {
      ACC.rebuildJournal(tenant)
    } catch (e) {
      /* journal rebuilds on the next save */
    }
  }
  return po
}

function isServiceLine(tenant, l) {
  const p = ((tenant.collections && tenant.collections.products) || []).find((x) => x.id === l.product_id) || {}
  return p.item_type === 'service'
}

function defaultTaxPct(tenant) {
  const s = (tenant && tenant.settings) || {}
  return s.taxRate != null && s.taxRate !== '' ? Number(s.taxRate) : 15
}

function createBill(tenant, po) {
  const c = tenant.collections
  c.purchase_bills = c.purchase_bills || []
  tenant.counters = tenant.counters || {}
  tenant.counters.purchase_bills = (tenant.counters.purchase_bills || 4000) + 1
  const bill = {
    id: uid('rec'),
    createdAt: new Date().toISOString(),
    number: 'BILL-' + tenant.counters.purchase_bills,
    partner_id: po.partner_id,
    date: today(),
    currency: po.currency || tenant.currency,
    status: 'draft',
    delivery_status: po.state === 'received' ? 'delivered' : 'pending',
    lines: (po.lines || []).filter((l) => !isServiceLine(tenant, l)).map((l) => ({
      product_id: l.product_id,
      desc: l.desc,
      qty: l.qty,
      price: l.price,
      discount_pct: l.discount_pct || 0,
    })),
    services: (po.lines || []).filter((l) => isServiceLine(tenant, l)).map((l) => ({
      desc: l.desc,
      qty: l.qty,
      price: l.price,
      tax_pct: defaultTaxPct(tenant),
      account: '5600',
    })),
    purchase_order_id: po.id,
  }
  try {
    const REC = require('./receipts')
    bill.clears_grni = REC.receiptsOf(tenant, po.id).some((r) => r.status === 'received')
  } catch (e) {
    /* no receipts module: bill debits inventory directly */
  }
  const ent = tenant.industryRef && tenant.industryRef.entities.purchase_bills
  if (ent) ACC.computeDoc(tenant, ent, bill)
  // the order and its bill must show the same money, so the bill carries the
  // order's own tax maths on top of the standard compute
  const t = calcTotals(tenant, po)
  if (t.total && Math.abs(Number(bill.total || 0) - t.total) > 0.005) {
    const rate = Number(bill.base_total || 0) && Number(bill.total || 0) ? Number(bill.base_total) / Number(bill.total) : 1
    bill.net = t.untaxed
    bill.vat = t.tax
    bill.total = t.total
    bill.base_net = r2(t.untaxed * rate)
    bill.base_vat = r2(t.tax * rate)
    bill.base_total = r2(t.total * rate)
    bill.remaining = bill.total
  }
  c.purchase_bills.push(bill)
  po.bill_id = bill.id
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save anyway */
  }
  return bill
}

// A debit note back to the vendor: a purchase return document carrying the
// order's lines, left in draft so it can be reviewed and posted from returns.
function createDebitNote(tenant, po) {
  const c = tenant.collections
  c.purchase_returns = c.purchase_returns || []
  tenant.counters = tenant.counters || {}
  tenant.counters.purchase_returns = (tenant.counters.purchase_returns || 2000) + 1
  const doc = {
    id: uid('rec'),
    createdAt: new Date().toISOString(),
    number: 'PR-' + tenant.counters.purchase_returns,
    partner_id: po.partner_id,
    date: today(),
    currency: po.currency || tenant.currency,
    status: 'draft',
    reason: 'مرتجع على أمر الشراء ' + po.number,
    notes: '',
    lines: (po.lines || []).map((l) => ({
      product_id: l.product_id,
      desc: l.desc,
      qty: l.qty,
      price: l.price,
      discount_pct: l.discount_pct || 0,
    })),
    purchase_order_id: po.id,
  }
  const ent = tenant.industryRef && tenant.industryRef.entities.purchase_returns
  if (ent) ACC.computeDoc(tenant, ent, doc)
  c.purchase_returns.push(doc)
  po.return_id = doc.id
  return doc
}

// ── A4 print, the same sheet Odoo gives you for an order ──────────────
function printPage(ctx, id) {
  const { tenant, lang } = ctx
  const po = (tenant.collections.purchase_orders || []).find((x) => x.id === id)
  if (!po) return null
  const cur = tenant.currency
  const totals = calcTotals(tenant, po)
  const sup = supplierOf(tenant, po.partner_id)
  const term = termOf(tenant, po.payment_terms)
  const _lg = (tenant.settings || {}).logo
  const logoImg = _lg && _lg.data ? `<img src="data:${_lg.mime};base64,${_lg.data}" style="height:44px;display:block;margin-bottom:6px"/>` : ''
  const rows = (po.lines || [])
    .map((l) => {
      const c = calcLine(tenant, l)
      return `<tr><td>${esc(l.desc || '')}</td><td class="end">${esc(l.qty)}</td>
        <td>${esc(uomName(tenant, l.uom_id, lang) || uomText(tenant, (tenant.collections.products || []).find((p) => p.id === l.product_id), lang) || '')}</td>
        <td class="end">${esc(money(l.price, cur, lang))}</td>
        <td class="end">${esc(l.discount_pct || 0)}%</td>
        <td class="end">${esc(money(c.total, cur, lang))}</td></tr>`
    })
    .join('')
  return `<!doctype html><html dir="${lang === 'en' ? 'ltr' : 'rtl'}" lang="${esc(lang)}"><head><meta charset="utf-8">
<title>${esc(po.number)}</title>
<style>
  body{font-family:"Segoe UI",Tahoma,Arial,sans-serif;color:#1f2937;padding:34px;font-size:13px}
  h1{font-size:22px;margin:0 0 2px} .muted{color:#6b7280}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #4f46e5;padding-bottom:14px;margin-bottom:18px}
  table{width:100%;border-collapse:collapse;margin-top:10px}
  th,td{padding:8px 6px;border-bottom:1px solid #e5e7eb;text-align:start}
  .end{text-align:end} tfoot td{border:0;padding-top:12px;font-size:14px}
  .big{font-size:17px;font-weight:700}
</style></head><body>
<div class="top"><div>${logoImg}<h1>${esc(tenant.name || '')}</h1><div class="muted">${esc(tenant.slug)}</div></div>
<div class="end"><h1>${esc(L(lang, 'أمر شراء', 'Purchase order'))}</h1>
<div class="muted">${esc(po.number)} · ${esc(fmtDate(po.date_order, lang))}</div></div></div>
<p><b>${esc(L(lang, 'المورد', 'Vendor'))}:</b> ${esc(sup.name || '')} ·
<b>${esc(L(lang, 'الاستلام المتوقع', 'Expected'))}:</b> ${esc(po.expected_date ? fmtDate(po.expected_date, lang) : '—')} ·
<b>${esc(L(lang, 'الحالة', 'Status'))}:</b> ${esc(stateLabel(po.state, lang))}</p>
<table><thead><tr><th>${esc(L(lang, 'البيان', 'Description'))}</th><th class="end">${esc(L(lang, 'الكمية', 'Qty'))}</th>
<th>${esc(L(lang, 'الوحدة', 'Unit'))}</th><th class="end">${esc(L(lang, 'سعر الوحدة', 'Unit price'))}</th><th class="end">${esc(L(lang, 'خصم', 'Disc'))}</th>
<th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot>
<tr><td colspan="5" class="end">${esc(L(lang, 'قبل الضريبة', 'Untaxed'))}</td><td class="end">${esc(money(totals.untaxed, cur, lang))}</td></tr>
<tr><td colspan="5" class="end">${esc(L(lang, 'الضريبة', 'Tax'))}</td><td class="end">${esc(money(totals.tax, cur, lang))}</td></tr>
<tr><td colspan="5" class="end big">${esc(L(lang, 'الإجمالي', 'Total'))}</td><td class="end big">${esc(money(totals.total, cur, lang))}</td></tr>
</tfoot></table>
<p class="muted">${esc(L(lang, 'شروط السداد', 'Payment terms'))}: ${esc(lang === 'en' ? term.en : term.ar)}</p>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`
}

// Chatter on the purchase order, mirroring the standard document block.
function chatterCard(ctx, resId) {
  const { tenant, lang } = ctx
  const entries = CHT.list(tenant, 'purchase_orders', resId)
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
    `<form method="post" action="/t/${esc(tenant.slug)}/chatter/purchase_orders/${esc(resId)}" style="margin-bottom:12px">
      <div class="field"><textarea name="body" rows="2" placeholder="${esc(L(lang, 'اكتب ملاحظة داخلية على أمر الشراء…', 'Log an internal note on this order…'))}"></textarea></div>
      <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm btn-line" type="submit">${esc(L(lang, 'إضافة ملاحظة', 'Post note'))}</button></div>
    </form>
    <div class="chatter">${rows}</div>`
  )
}

module.exports = {
  listPage,
  formPage,
  saveOrder,
  receiveGoods,
  createBill,
  createDebitNote,
  printPage,
  ensureOrders,
  calcTotals,
  calcLine,
  pSettings,
}
