'use strict'
// Goods deliveries: their own document, not a button on the order. A delivery
// takes what actually arrived (less than ordered, or more with a warning),
// moves only that quantity into stock, leaves the rest open on the purchase
// order as a backorder, and posts inventory against goods received not
// invoiced.
const { esc, card, badge, icon } = require('./ui')
const { money, fmtDate } = require('./i18n')
const ACC = require('./accounting')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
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

const STATES = {
  draft: { ar: 'مسودة', en: 'Draft', tone: 'gray' },
  done: { ar: 'تم التسليم', en: 'Delivered', tone: 'ok' },
  cancel: { ar: 'ملغي', en: 'Cancelled', tone: 'danger' },
}

function stateLabel(state, lang) {
  const s = STATES[state] || STATES.draft
  return lang === 'en' ? s.en : s.ar
}

function orders(tenant) {
  return tenant.collections.quotations || []
}

function orderOf(tenant, id) {
  return orders(tenant).find((o) => o.id === id) || null
}

function deliveriesOf(tenant, poId) {
  return (tenant.collections.sales_deliveries || []).filter((r) => r.quotation_id === poId && r.status !== 'cancel')
}

// how much of each ordered line has actually arrived, across posted deliveries
function receivedQty(tenant, poId, productId) {
  let q = 0
  for (const r of deliveriesOf(tenant, poId)) {
    if (r.status !== 'done') continue
    for (const l of r.lines || []) {
      if (l.product_id === productId) q += Number(l.qty_done || 0)
    }
  }
  return r2(q)
}

function orderStatus(tenant, po) {
  const lines = (po && po.lines) || []
  if (!lines.length) return { state: 'none', label: { ar: 'لا شيء', en: 'Nothing' }, remaining: 0 }
  let ordered = 0
  let done = 0
  for (const l of lines) {
    ordered += Number(l.qty || 0)
    done += Math.min(Number(l.qty || 0), receivedQty(tenant, po.id, l.product_id))
  }
  const remaining = r2(ordered - done)
  if (done <= 0) return { state: 'none', label: { ar: 'لا شيء', en: 'Nothing' }, remaining }
  if (remaining > 0.0001) return { state: 'partial', label: { ar: 'جزئي', en: 'Partial' }, remaining }
  return { state: 'full', label: { ar: 'مكتمل', en: 'Full' }, remaining: 0 }
}

function customerOf(tenant, id) {
  return (tenant.collections.customers || []).find((c) => c.id === id) || {}
}

function warehouseOf(tenant, id) {
  const list = tenant.collections.warehouses || []
  return list.find((w) => w.id === id) || list[0] || {}
}

// ── stock and the accounting that follows a posted delivery ────────────
function postStock(tenant, rec) {
  const c = tenant.collections
  c.stock_moves = c.stock_moves || []
  c.stock_moves = c.stock_moves.filter((m) => m.ref !== rec.number)
  const wh = warehouseOf(tenant, rec.warehouse_id)
  for (const l of rec.lines || []) {
    const qty = Number(l.qty_done || 0)
    if (!l.product_id || !qty) continue
    c.stock_moves.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: wh.id || '',
      date: rec.date || today(),
      type: 'out',
      qty,
      value: r2(qty * Number((productOf(tenant, l.product_id).cost) || 0)),
      ref: rec.number,
    })
  }
}

function postDelivery(tenant, rec) {
  rec.status = 'done'
  rec.posted_at = new Date().toISOString()
  postStock(tenant, rec)
  refreshOrder(tenant, orderOf(tenant, rec.quotation_id))
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save */
  }
  return rec
}

function cancelDelivery(tenant, rec) {
  rec.status = 'cancel'
  tenant.collections.stock_moves = (tenant.collections.stock_moves || []).filter((m) => m.ref !== rec.number)
  refreshOrder(tenant, orderOf(tenant, rec.quotation_id))
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save */
  }
  return rec
}

// the sales order follows its deliveries: a full delivery marks it delivered,
// a partial one leaves it open with the rest still to ship. The order's own
// state (quotation / sent / sales order) is never changed by a delivery.
function refreshOrder(tenant, po) {
  if (!po) return
  const st = orderStatus(tenant, po)
  if (st.state === 'full') {
    po.delivered_at = po.delivered_at || new Date().toISOString()
  } else {
    po.delivered_at = ''
  }
}

function productOf(tenant, id) {
  return (tenant.collections.products || []).find((p) => p.id === id) || {}
}

function saveDelivery(tenant, id, body) {
  const c = tenant.collections
  c.sales_deliveries = c.sales_deliveries || []
  let rec = c.sales_deliveries.find((r) => r.id === id)
  const po = orderOf(tenant, body.quotation_id || (rec && rec.quotation_id))
  if (!po) return null
  if (!rec) {
    tenant.counters = tenant.counters || {}
    tenant.counters.sales_deliveries = (tenant.counters.sales_deliveries || 5000) + 1
    rec = {
      id: uid('recp'),
      number: 'WH/OUT-' + tenant.counters.sales_deliveries,
      quotation_id: po.id,
      partner_id: po.partner_id,
      status: 'draft',
      lines: [],
    }
    c.sales_deliveries.push(rec)
  }
  rec.quotation_id = po.id
  rec.partner_id = po.partner_id
  rec.date = body.date || rec.date || today()
  rec.warehouse_id = body.warehouse_id || (warehouseOf(tenant, '').id || '')
  rec.note = String(body.note || '').trim()
  const lines = []
  for (let i = 0; i < 40; i++) {
    const pid = body['line_product_' + i]
    if (!pid) continue
    const done = Number(body['line_done_' + i] || 0)
    const ordered = Number(body['line_ordered_' + i] || 0)
    const price = Number(body['line_price_' + i] || 0)
    const desc = String(body['line_desc_' + i] || '').trim()
    if (!done && !body['keep_' + i]) continue
    lines.push({ product_id: pid, desc, qty_ordered: ordered, qty_done: done, price })
  }
  rec.lines = lines
  return rec
}

// ── list of deliveries ──────────────────────────────────────────────────
function listPage(ctx, params) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const p = params || {}
  const cur = tenant.currency
  let rows = (tenant.collections.sales_deliveries || []).slice()
  if (p.so) rows = rows.filter((r) => r.quotation_id === p.so)
  if (p.state) rows = rows.filter((r) => r.status === p.state)
  const q = String(p.q || '').trim().toLowerCase()
  if (q) {
    rows = rows.filter((r) => {
      const po = orderOf(tenant, r.quotation_id) || {}
      const sup = customerOf(tenant, r.partner_id).name || ''
      return (String(r.number) + ' ' + (po.number || '') + ' ' + sup).toLowerCase().indexOf(q) !== -1
    })
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.number).localeCompare(String(a.number)))

  const chips = [['', L(lang, 'الكل', 'All')], ['draft', stateLabel('draft', lang)], ['done', stateLabel('done', lang)], ['cancel', stateLabel('cancel', lang)]]
    .map(([key, label]) => {
      const u = new URLSearchParams()
      if (p.q) u.set('q', p.q)
      if (key) u.set('state', key)
      return `<a class="chip${(p.state || '') === key ? ' on' : ''}" href="/t/${slug}/sales/deliveries?${u.toString()}">${esc(label)}</a>`
    })
    .join('')

  const body = `
  <div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'المبيعات · أوامر التسليم', 'Sales · deliveries'))}</h2>
        <div class="lead">${rows.length} ${esc(L(lang, 'مستند تسليم', 'deliveries'))}${p.so && orderOf(tenant, p.so) ? ' · ' + esc(orderOf(tenant, p.so).number) : ''}</div></div>
      <div class="toolbar">
        <a class="ghost-btn" href="/t/${slug}/sales">${esc(L(lang, 'أوامر البيع', 'Sales orders'))}</a>
        <a class="btn" href="/t/${slug}/sales/deliveries/new">${icon('plus')} ${esc(L(lang, 'تسليم جديد', 'New delivery'))}</a>
      </div>
    </div>
    <form method="get" action="/t/${slug}/sales/deliveries" class="listbar">
      ${p.state ? `<input type="hidden" name="state" value="${esc(p.state)}"/>` : ''}
      <input class="search-input" type="search" name="q" value="${esc(p.q || '')}" placeholder="${esc(L(lang, 'بحث: رقم التسليم أو الأمر أو العميل', 'Search: delivery, order or customer'))}"/>
      <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
      <span class="listbar-sep">|</span>
      ${chips}
    </form>
  </div>
  ${rows.length ? `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>${esc(L(lang, 'الرقم', 'Number'))}</th>
      <th>${esc(L(lang, 'أمر البيع', 'Sales order'))}</th>
      <th>${esc(L(lang, 'العميل', 'Customer'))}</th>
      <th>${esc(L(lang, 'تاريخ التسليم', 'Delivery date'))}</th>
      <th>${esc(L(lang, 'المستودع', 'Warehouse'))}</th>
      <th class="end">${esc(L(lang, 'الكمية', 'Qty'))}</th>
      <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
    </tr></thead>
    <tbody>${rows.map((r) => {
      const po = orderOf(tenant, r.quotation_id) || {}
      const qty = r2((r.lines || []).reduce((s, l) => s + Number(l.qty_done || 0), 0))
      return `<tr data-href="/t/${slug}/sales/deliveries/${esc(r.id)}">
        <td><a class="mono" href="/t/${slug}/sales/deliveries/${esc(r.id)}"><b>${esc(r.number)}</b></a></td>
        <td>${po.id ? `<a class="mono" href="/t/${slug}/sales/${esc(po.id)}">${esc(po.number)}</a>` : '—'}</td>
        <td>${esc(customerOf(tenant, r.partner_id).name || '')}</td>
        <td>${esc(fmtDate(r.date, lang))}</td>
        <td>${esc(warehouseOf(tenant, r.warehouse_id).name || '')}</td>
        <td class="end"><b class="num">${esc(qty)}</b></td>
        <td>${badge(stateLabel(r.status, lang), (STATES[r.status] || STATES.draft).tone)}</td>
      </tr>`
    }).join('')}</tbody>
  </table></div>` : `<div class="empty">${esc(L(lang, 'مفيش تسليمات بعد', 'No deliveries yet'))}</div>`}`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'التسليمات', 'Deliverys'),
    active: 'sales',
    body: card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'التسليمات', 'Deliverys') },
    ],
  })
}

// ── one delivery: ordered / received / remaining per line ──────────────
function formPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  const o = opts || {}
  const slug = tenant.slug
  const isNew = !id
  const rec = isNew
    ? { id: '', number: L(lang, 'تسليم جديد', 'New delivery'), date: today(), status: 'draft', lines: [], quotation_id: o.poId || '', warehouse_id: (warehouseOf(tenant, '').id || ''), note: '' }
    : (tenant.collections.sales_deliveries || []).find((r) => r.id === id)
  if (!rec) return null
  const po = orderOf(tenant, rec.quotation_id)
  const openOrders = orders(tenant).filter((x) => x.state === 'sale' && orderStatus(tenant, x).remaining > 0)
  // the order named in the link must be the one the lines come from AND the one the
  // select shows; if it is not receivable, fall back to the first open order so a
  // delivery can never be saved against an order the form was not showing
  const chosenPo = (po && openOrders.some((x) => x.id === po.id)) ? po : (openOrders[0] || null)
  const warehouses = tenant.collections.warehouses || []

  // lines: what was ordered, what already came in, what is left, and what is arriving now
  const sourceLines = isNew && chosenPo ? (chosenPo.lines || []).map((l) => {
    const done = receivedQty(tenant, chosenPo.id, l.product_id)
    return { product_id: l.product_id, desc: l.desc, qty_ordered: Number(l.qty || 0), qty_done: r2(Math.max(0, Number(l.qty || 0) - done)), price: l.price }
  }) : (rec.lines || [])

  // on an existing delivery, what came in *before this document* — the quantity on
  // this document must not count itself in "previously received"
  const own = (pid) => {
    if (isNew) return 0
    return r2((rec.lines || []).filter((x) => x.product_id === pid && rec.status === 'done')
      .reduce((a, x) => a + Number(x.qty_done || 0), 0))
  }
  const rows = sourceLines.map((l, i) => {
    const already = chosenPo ? r2(Math.max(0, receivedQty(tenant, chosenPo.id, l.product_id) - own(l.product_id))) : 0
    const remaining = r2(Number(l.qty_ordered || 0) - already)
    const over = Number(l.qty_done || 0) > remaining + 0.0001 && remaining > 0
    return `<tr class="qline">
      <td>${esc(l.desc || '')}<input type="hidden" name="line_product_${i}" value="${esc(l.product_id)}"/>
        <input type="hidden" name="line_desc_${i}" value="${esc(l.desc || '')}"/>
        <input type="hidden" name="line_price_${i}" value="${esc(l.price || 0)}"/></td>
      <td class="end"><input type="hidden" name="line_ordered_${i}" value="${esc(l.qty_ordered || 0)}"/><span class="num">${esc(l.qty_ordered || 0)}</span></td>
      <td class="end"><span class="num">${esc(already)}</span></td>
      <td class="end"><span class="num">${esc(remaining)}</span></td>
      <td class="end"><input class="num-in" type="number" step="any" name="line_done_${i}" value="${esc(l.qty_done == null ? '' : l.qty_done)}" data-remaining="${esc(remaining)}"/>
        <div class="over-warn" style="color:#b45309;font-size:11px;display:${over ? 'block' : 'none'}">${esc(L(lang, 'أكتر من المتبقي — زيادة بتحذير', 'Above the remainder — over-delivery'))}</div></td>
      <td class="end"><span class="num">${esc(money(r2(Number(l.qty_done || 0) * Number(l.price || 0)), tenant.currency, lang))}</span></td>
    </tr>`
  }).join('')

  const buttons = []
  if (rec.status === 'draft') {
    buttons.push(`<button class="btn" type="submit" name="action" value="save">${esc(L(lang, 'حفظ مسودة', 'Save draft'))}</button>`)
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="post">${esc(L(lang, 'تسليم وترحيل', 'Deliver and post'))}</button>`)
  }
  if (rec.status !== 'cancel') {
    buttons.push(`<button class="ghost-btn" type="submit" name="action" value="cancel">${esc(L(lang, 'إلغاء التسليم', 'Cancel delivery'))}</button>`)
  }

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(rec.number)}</h2>
      <div class="lead">${esc(L(lang, 'تسليم بضاعة', 'Goods delivery'))}${po ? ' · ' + esc(po.number) : ''} · ${esc(customerOf(tenant, rec.partner_id).name || '')}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/sales/deliveries">${esc(L(lang, 'كل التسليمات', 'All deliveries'))}</a>
      ${po ? `<a class="ghost-btn" href="/t/${slug}/sales/${esc(po.id)}">${esc(L(lang, 'أمر البيع', 'Sales order'))}</a>` : ''}
      ${rec.status === 'done' && rec.invoice_id ? `<a class="ghost-btn" href="/t/${slug}/e/sales_invoices/${esc(rec.invoice_id)}">${esc(L(lang, 'الفاتورة', 'Invoice'))}</a>` : ''}
      ${rec.status === 'done' && !rec.invoice_id ? `<form method="post" action="/t/${slug}/sales/deliveries/${esc(rec.id)}/invoice" style="display:inline"><button class="btn btn-line" type="submit">${esc(L(lang, 'إنشاء فاتورة من التسليم', 'Create invoice from delivery'))}</button></form>` : ''}</div>
  </div>
  <div class="statusbar"><div class="st-track">
    ${rec.status === 'cancel'
      ? `<span class="st-step cur" style="background:#fee2e2;color:#b91c1c;border-color:#fecaca">${esc(stateLabel('cancel', lang))}</span>`
      : ['draft', 'done'].map((s, i) => `<span class="st-step${rec.status === s ? ' cur' : ''}${['draft', 'done'].indexOf(rec.status) >= i ? ' on' : ''}">${esc(stateLabel(s, lang))}</span>`).join('<span class="st-sep">›</span>')}
  </div></div>
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  <form method="post" action="/t/${slug}/sales/deliveries/${isNew ? 'new' : esc(rec.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions">${buttons.join('')}</div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'أمر البيع', 'Sales order'))} *</label>
          <select name="quotation_id">${openOrders.map((x) => `<option value="${esc(x.id)}"${chosenPo && chosenPo.id === x.id ? ' selected' : ''}>${esc(x.number)} · ${esc(customerOf(tenant, x.partner_id).name || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ التسليم', 'Delivery date'))}</label>
          <input type="date" name="date" value="${esc(rec.date || today())}"/></div>
        <div class="field"><label>${esc(L(lang, 'المستودع', 'Warehouse'))}</label>
          <select name="warehouse_id">${warehouses.map((w) => `<option value="${esc(w.id)}"${rec.warehouse_id === w.id ? ' selected' : ''}>${esc(w.name || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'ملاحظة', 'Note'))}</label>
          <input name="note" value="${esc(rec.note || '')}"/></div>
      </div>
    </div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'سطور التسليم', 'Delivery lines'))}</h2></div>
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'الصنف', 'Product'))}</th>
          <th class="end">${esc(L(lang, 'المطلوب', 'Ordered'))}</th>
          <th class="end">${esc(L(lang, 'المسلَّم سابقًا', 'Already delivered'))}</th>
          <th class="end">${esc(L(lang, 'المتبقي', 'Remaining'))}</th>
          <th class="end">${esc(L(lang, 'المسلَّم الآن', 'Delivering now'))}</th>
          <th class="end">${esc(L(lang, 'القيمة', 'Value'))}</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="6" class="muted">${esc(L(lang, 'اختار أمر بيع عنده كميات متبقية', 'Pick a sales order with quantities left'))}</td></tr>`}</tbody>
      </table></div>
      <div class="card-body"><p class="muted">${esc(L(lang, 'المخزون بينقص بالكمية المسلَّمة بس، والباقي بيفضل مفتوح على أمر البيع لحد ما يتسلّم.', 'Only the delivered quantity leaves stock; the rest stays open on the order.'))}</p></div>
    </div>
  </form>
  <script>
  (function(){
    document.querySelectorAll('input[name^="line_done_"]').forEach(function(inp){
      inp.addEventListener('input', function(){
        var rem = Number(inp.dataset.remaining || 0);
        var v = Number(inp.value || 0);
        var w = inp.parentNode.querySelector('.over-warn');
        if (w) w.style.display = (rem > 0 && v > rem + 0.0001) ? 'block' : 'none';
      });
    });
  })();
  </script>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: (rec.number || '') + ' · ' + L(lang, 'تسليم', 'Delivery'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'التسليمات', 'Deliverys'), href: '/t/' + slug + '/sales/deliveries' },
      { label: rec.number || '' },
    ],
  })
}

// ── invoice a delivery: the invoice bills what actually shipped ────────
function createInvoiceFromDelivery(tenant, rec) {
  const c = tenant.collections
  c.sales_invoices = c.sales_invoices || []
  tenant.counters = tenant.counters || {}
  tenant.counters.sales_invoices = (tenant.counters.sales_invoices || 1000) + 1
  const order = orderOf(tenant, rec.quotation_id) || {}
  const inv = {
    id: uid('rec'),
    createdAt: new Date().toISOString(),
    number: 'INV-' + tenant.counters.sales_invoices,
    partner_id: rec.partner_id,
    date: today(),
    currency: tenant.currency,
    price_type: 'retail',
    status: 'draft',
    payment_terms: order.payment_terms || 'net30',
    requested_by: order.salesperson || '',
    lines: (rec.lines || []).filter((l) => Number(l.qty_done || 0) > 0).map((l) => ({
      product_id: l.product_id,
      desc: l.desc,
      qty: Number(l.qty_done || 0),
      price: Number(l.price || 0),
      discount_pct: 0,
    })),
    is_credit_note: 'no',
    quotation_id: order.id || '',
    delivery_id: rec.id,
    // the delivery already took the goods out of stock, so the invoice must not
    // credit inventory a second time
    clears_delivery: true,
  }
  const ent = tenant.industryRef && tenant.industryRef.entities.sales_invoices
  if (ent) ACC.computeDoc(tenant, ent, inv)
  c.sales_invoices.push(inv)
  rec.invoice_id = inv.id
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save */
  }
  return inv
}

module.exports = {
  createInvoiceFromDelivery,
  listPage,
  formPage,
  saveDelivery,
  postDelivery,
  cancelDelivery,
  orderStatus,
  receivedQty,
  deliveriesOf,
  refreshOrder,
  STATES,
  stateLabel,
}
