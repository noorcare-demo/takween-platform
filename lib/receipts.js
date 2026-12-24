'use strict'
// Goods receipts: their own document, not a button on the order. A receipt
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

// A unit from the UoM master, and the factor that turns a quantity in it into
// the product's base unit, so stock always counts in base units.
const UOM_LABELS = { piece: ['قطعة', 'Piece'], dozen: ['دستة', 'Dozen'], carton: ['كرتون', 'Carton'], pack: ['عبوة', 'Pack'], bottle: ['زجاجة', 'Bottle'], sack: ['شيكارة', 'Sack'], kg: ['كجم', 'Kg'], g: ['جرام', 'Gram'], ton: ['طن', 'Ton'], liter: ['لتر', 'Liter'], meter: ['متر', 'Meter'] }
function uomRecord(tenant, v) {
  if (!v) return null
  const list = (tenant.collections && tenant.collections.uoms) || []
  return list.find((x) => x.id === v) || list.find((x) => x.code === v) || null
}
function uomText(tenant, v, lang) {
  const u = uomRecord(tenant, v)
  if (!u) return ''
  const pair = UOM_LABELS[u.code]
  return pair ? (lang === 'en' ? pair[1] : pair[0]) : u.name || u.code
}
// A carton of this product holds what the product says it holds (carton_qty),
// the way Odoo packaging overrides the generic unit; other units use the master
// ratio. Either way stock lands in the product's base unit.
function factorToBase(tenant, product, uomId) {
  const line = uomRecord(tenant, uomId)
  const base = uomRecord(tenant, product && (product.uom_id || product.uom))
  if (!line || !base) return 1
  const baseRatio = Number(base.ratio || 1) || 1
  if (line.code === 'carton' && Number((product || {}).carton_qty || 0) > 1) return Number(product.carton_qty) / baseRatio
  const f = Number(line.ratio || 1) / baseRatio
  return f > 0 ? f : 1
}
function toBaseQty(tenant, product, qty, uomId) {
  return r2(Number(qty || 0) * factorToBase(tenant, product, uomId))
}

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

const STATES = {
  draft: { ar: 'مسودة', en: 'Draft', tone: 'gray' },
  received: { ar: 'تم الاستلام', en: 'Received', tone: 'ok' },
  cancel: { ar: 'ملغي', en: 'Cancelled', tone: 'danger' },
}

function stateLabel(state, lang) {
  const s = STATES[state] || STATES.draft
  return lang === 'en' ? s.en : s.ar
}

function orders(tenant) {
  return tenant.collections.purchase_orders || []
}

function orderOf(tenant, id) {
  return orders(tenant).find((o) => o.id === id) || null
}

function receiptsOf(tenant, poId) {
  return (tenant.collections.purchase_receipts || []).filter((r) => r.purchase_order_id === poId && r.status !== 'cancel')
}

// how much of each ordered line has actually arrived, across posted receipts
function receivedQty(tenant, poId, productId) {
  let q = 0
  for (const r of receiptsOf(tenant, poId)) {
    if (r.status !== 'received') continue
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

function supplierOf(tenant, id) {
  return (tenant.collections.suppliers || []).find((c) => c.id === id) || {}
}

function warehouseOf(tenant, id) {
  const list = tenant.collections.warehouses || []
  return list.find((w) => w.id === id) || list[0] || {}
}

// ── stock and the accounting that follows a posted receipt ────────────
function postStock(tenant, rec) {
  const c = tenant.collections
  c.stock_moves = c.stock_moves || []
  c.stock_moves = c.stock_moves.filter((m) => m.ref !== rec.number)
  const wh = warehouseOf(tenant, rec.warehouse_id)
  for (const l of rec.lines || []) {
    const qty = Number(l.qty_done || 0)
    if (!l.product_id || !qty) continue
    // bought by the carton, counted in bottles: stock moves in base units
    const product = (c.products || []).find((p) => p.id === l.product_id)
    const qtyBase = toBaseQty(tenant, product, qty, l.uom_id)
    c.stock_moves.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: wh.id || '',
      date: rec.date || today(),
      type: 'in',
      qty: qtyBase,
      qty_uom: qty,
      uom_id: l.uom_id || '',
      value: r2(qty * Number(l.price || 0)),
      ref: rec.number,
    })
  }
}

function postReceipt(tenant, rec) {
  rec.status = 'received'
  rec.posted_at = new Date().toISOString()
  postStock(tenant, rec)
  refreshOrder(tenant, orderOf(tenant, rec.purchase_order_id))
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save */
  }
  return rec
}

function cancelReceipt(tenant, rec) {
  rec.status = 'cancel'
  tenant.collections.stock_moves = (tenant.collections.stock_moves || []).filter((m) => m.ref !== rec.number)
  refreshOrder(tenant, orderOf(tenant, rec.purchase_order_id))
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next document save */
  }
  return rec
}

// the order follows its receipts: fully received closes it, partly keeps it open
function refreshOrder(tenant, po) {
  if (!po) return
  const st = orderStatus(tenant, po)
  if (po.state === 'cancel') return
  if (st.state === 'full') {
    po.state = 'received'
    po.received_at = po.received_at || new Date().toISOString()
  } else if (['received'].includes(po.state)) {
    po.state = 'purchase'
    po.received_at = ''
  }
}

function saveReceipt(tenant, id, body) {
  const c = tenant.collections
  c.purchase_receipts = c.purchase_receipts || []
  let rec = c.purchase_receipts.find((r) => r.id === id)
  const po = orderOf(tenant, body.purchase_order_id || (rec && rec.purchase_order_id))
  if (!po) return null
  if (!rec) {
    tenant.counters = tenant.counters || {}
    tenant.counters.purchase_receipts = (tenant.counters.purchase_receipts || 5000) + 1
    rec = {
      id: uid('recp'),
      number: 'WH/IN-' + tenant.counters.purchase_receipts,
      purchase_order_id: po.id,
      partner_id: po.partner_id,
      status: 'draft',
      lines: [],
    }
    c.purchase_receipts.push(rec)
  }
  rec.purchase_order_id = po.id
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
    lines.push({ product_id: pid, desc, qty_ordered: ordered, qty_done: done, price, uom_id: body['line_uom_' + i] || '' })
  }
  rec.lines = lines
  return rec
}

// ── list of receipts ──────────────────────────────────────────────────
function listPage(ctx, params) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const p = params || {}
  const cur = tenant.currency
  let rows = (tenant.collections.purchase_receipts || []).slice()
  if (p.state) rows = rows.filter((r) => r.status === p.state)
  const q = String(p.q || '').trim().toLowerCase()
  if (q) {
    rows = rows.filter((r) => {
      const po = orderOf(tenant, r.purchase_order_id) || {}
      const sup = supplierOf(tenant, r.partner_id).name || ''
      return (String(r.number) + ' ' + (po.number || '') + ' ' + sup).toLowerCase().indexOf(q) !== -1
    })
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.number).localeCompare(String(a.number)))

  const chips = [['', L(lang, 'الكل', 'All')], ['draft', stateLabel('draft', lang)], ['received', stateLabel('received', lang)], ['cancel', stateLabel('cancel', lang)]]
    .map(([key, label]) => {
      const u = new URLSearchParams()
      if (p.q) u.set('q', p.q)
      if (key) u.set('state', key)
      return `<a class="chip${(p.state || '') === key ? ' on' : ''}" href="/t/${slug}/purchases/receipts?${u.toString()}">${esc(label)}</a>`
    })
    .join('')

  const body = `
  <div class="listtop">
    <div class="page-head" style="margin:0">
      <div><h2 style="font-size:20px">${esc(L(lang, 'المشتريات · الاستلامات', 'Purchases · receipts'))}</h2>
        <div class="lead">${rows.length} ${esc(L(lang, 'مستند استلام', 'receipts'))}</div></div>
      <div class="toolbar">
        <a class="ghost-btn" href="/t/${slug}/purchases">${esc(L(lang, 'أوامر الشراء', 'Purchase orders'))}</a>
        <a class="btn" href="/t/${slug}/purchases/receipts/new">${icon('plus')} ${esc(L(lang, 'استلام جديد', 'New receipt'))}</a>
      </div>
    </div>
    <form method="get" action="/t/${slug}/purchases/receipts" class="listbar">
      ${p.state ? `<input type="hidden" name="state" value="${esc(p.state)}"/>` : ''}
      <input class="search-input" type="search" name="q" value="${esc(p.q || '')}" placeholder="${esc(L(lang, 'بحث: رقم الاستلام أو الأمر أو المورد', 'Search: receipt, order or vendor'))}"/>
      <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
      <span class="listbar-sep">|</span>
      ${chips}
    </form>
  </div>
  ${rows.length ? `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>${esc(L(lang, 'الرقم', 'Number'))}</th>
      <th>${esc(L(lang, 'أمر الشراء', 'Purchase order'))}</th>
      <th>${esc(L(lang, 'المورد', 'Vendor'))}</th>
      <th>${esc(L(lang, 'تاريخ الاستلام', 'Receipt date'))}</th>
      <th>${esc(L(lang, 'المستودع', 'Warehouse'))}</th>
      <th class="end">${esc(L(lang, 'الكمية', 'Qty'))}</th>
      <th>${esc(L(lang, 'الحالة', 'Status'))}</th>
    </tr></thead>
    <tbody>${rows.map((r) => {
      const po = orderOf(tenant, r.purchase_order_id) || {}
      const qty = r2((r.lines || []).reduce((s, l) => s + Number(l.qty_done || 0), 0))
      return `<tr data-href="/t/${slug}/purchases/receipts/${esc(r.id)}">
        <td><a class="mono" href="/t/${slug}/purchases/receipts/${esc(r.id)}"><b>${esc(r.number)}</b></a></td>
        <td>${po.id ? `<a class="mono" href="/t/${slug}/purchases/${esc(po.id)}">${esc(po.number)}</a>` : '—'}</td>
        <td>${esc(supplierOf(tenant, r.partner_id).name || '')}</td>
        <td>${esc(fmtDate(r.date, lang))}</td>
        <td>${esc(warehouseOf(tenant, r.warehouse_id).name || '')}</td>
        <td class="end"><b class="num">${esc(qty)}</b></td>
        <td>${badge(stateLabel(r.status, lang), (STATES[r.status] || STATES.draft).tone)}</td>
      </tr>`
    }).join('')}</tbody>
  </table></div>` : `<div class="empty">${esc(L(lang, 'مفيش استلامات بعد', 'No receipts yet'))}</div>`}`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'الاستلامات', 'Receipts'),
    active: 'purchase',
    body: card('', body, { flush: true }),
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المشتريات', 'Purchases'), href: '/t/' + slug + '/purchases' },
      { label: L(lang, 'الاستلامات', 'Receipts') },
    ],
  })
}

// ── one receipt: ordered / received / remaining per line ──────────────
function formPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  const o = opts || {}
  const slug = tenant.slug
  const isNew = !id
  const rec = isNew
    ? { id: '', number: L(lang, 'استلام جديد', 'New receipt'), date: today(), status: 'draft', lines: [], purchase_order_id: o.poId || '', warehouse_id: (warehouseOf(tenant, '').id || ''), note: '' }
    : (tenant.collections.purchase_receipts || []).find((r) => r.id === id)
  if (!rec) return null
  const po = orderOf(tenant, rec.purchase_order_id)
  const openOrders = orders(tenant).filter((x) => ['purchase', 'received'].includes(x.state) && orderStatus(tenant, x).remaining > 0)
  // the order named in the link must be the one the lines come from AND the one the
  // select shows; if it is not receivable, fall back to the first open order so a
  // receipt can never be saved against an order the form was not showing
  const chosenPo = (po && openOrders.some((x) => x.id === po.id)) ? po : (openOrders[0] || null)
  const warehouses = tenant.collections.warehouses || []

  // lines: what was ordered, what already came in, what is left, and what is arriving now
  const sourceLines = isNew && chosenPo ? (chosenPo.lines || []).map((l) => {
    const done = receivedQty(tenant, chosenPo.id, l.product_id)
    return { product_id: l.product_id, desc: l.desc, qty_ordered: Number(l.qty || 0), qty_done: r2(Math.max(0, Number(l.qty || 0) - done)), price: l.price, uom_id: l.uom_id || '' }
  }) : (rec.lines || [])

  // on an existing receipt, what came in *before this document* — the quantity on
  // this document must not count itself in "previously received"
  const own = (pid) => {
    if (isNew) return 0
    return r2((rec.lines || []).filter((x) => x.product_id === pid && rec.status === 'received')
      .reduce((a, x) => a + Number(x.qty_done || 0), 0))
  }
  const rows = sourceLines.map((l, i) => {
    const already = chosenPo ? r2(Math.max(0, receivedQty(tenant, chosenPo.id, l.product_id) - own(l.product_id))) : 0
    const remaining = r2(Number(l.qty_ordered || 0) - already)
    const over = Number(l.qty_done || 0) > remaining + 0.0001 && remaining > 0
    return `<tr class="qline">
      <td>${esc(l.desc || '')}<input type="hidden" name="line_product_${i}" value="${esc(l.product_id)}"/>
        <input type="hidden" name="line_desc_${i}" value="${esc(l.desc || '')}"/>
        <input type="hidden" name="line_price_${i}" value="${esc(l.price || 0)}"/>
        <input type="hidden" name="line_uom_${i}" value="${esc(l.uom_id || '')}"/>
        ${l.uom_id ? `<div class="muted" style="font-size:11px">${esc(L(lang, 'الوحدة', 'Unit'))}: ${esc(uomText(tenant, l.uom_id, lang))}${(() => { const pr = (tenant.collections.products || []).find((p) => p.id === l.product_id); const b = pr && uomRecord(tenant, pr.uom_id || pr.uom); const u = uomRecord(tenant, l.uom_id); return b && u && u.id !== b.id ? ' · 1 ' + uomText(tenant, u.id, lang) + ' = ' + factorToBase(tenant, pr, u.id) + ' ' + uomText(tenant, b.id, lang) : '' })()}</div>` : ''}</td>
      <td class="end"><input type="hidden" name="line_ordered_${i}" value="${esc(l.qty_ordered || 0)}"/><span class="num">${esc(l.qty_ordered || 0)}</span></td>
      <td class="end"><span class="num">${esc(already)}</span></td>
      <td class="end"><span class="num">${esc(remaining)}</span></td>
      <td class="end"><input class="num-in" type="number" step="any" name="line_done_${i}" value="${esc(l.qty_done == null ? '' : l.qty_done)}" data-remaining="${esc(remaining)}"/>
        <div class="over-warn" style="color:#b45309;font-size:11px;display:${over ? 'block' : 'none'}">${esc(L(lang, 'أكتر من المتبقي — زيادة بتحذير', 'Above the remainder — over-receipt'))}</div></td>
      <td class="end"><span class="num">${esc(money(r2(Number(l.qty_done || 0) * Number(l.price || 0)), tenant.currency, lang))}</span></td>
    </tr>`
  }).join('')

  const buttons = []
  if (rec.status === 'draft') {
    buttons.push(`<button class="btn" type="submit" name="action" value="save">${esc(L(lang, 'حفظ مسودة', 'Save draft'))}</button>`)
    buttons.push(`<button class="btn btn-line" type="submit" name="action" value="post">${esc(L(lang, 'استلام وترحيل', 'Receive and post'))}</button>`)
  }
  if (rec.status !== 'cancel') {
    buttons.push(`<button class="ghost-btn" type="submit" name="action" value="cancel">${esc(L(lang, 'إلغاء الاستلام', 'Cancel receipt'))}</button>`)
  }

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(rec.number)}</h2>
      <div class="lead">${esc(L(lang, 'استلام بضاعة', 'Goods receipt'))}${po ? ' · ' + esc(po.number) : ''} · ${esc(supplierOf(tenant, rec.partner_id).name || '')}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/purchases/receipts">${esc(L(lang, 'كل الاستلامات', 'All receipts'))}</a>
      ${po ? `<a class="ghost-btn" href="/t/${slug}/purchases/${esc(po.id)}">${esc(L(lang, 'أمر الشراء', 'Purchase order'))}</a>` : ''}</div>
  </div>
  <div class="statusbar"><div class="st-track">
    ${rec.status === 'cancel'
      ? `<span class="st-step cur" style="background:#fee2e2;color:#b91c1c;border-color:#fecaca">${esc(stateLabel('cancel', lang))}</span>`
      : ['draft', 'received'].map((s, i) => `<span class="st-step${rec.status === s ? ' cur' : ''}${['draft', 'received'].indexOf(rec.status) >= i ? ' on' : ''}">${esc(stateLabel(s, lang))}</span>`).join('<span class="st-sep">›</span>')}
  </div></div>
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  <form method="post" action="/t/${slug}/purchases/receipts/${isNew ? 'new' : esc(rec.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions">${buttons.join('')}</div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'أمر الشراء', 'Purchase order'))} *</label>
          <select name="purchase_order_id">${openOrders.map((x) => `<option value="${esc(x.id)}"${chosenPo && chosenPo.id === x.id ? ' selected' : ''}>${esc(x.number)} · ${esc(supplierOf(tenant, x.partner_id).name || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'تاريخ الاستلام', 'Receipt date'))}</label>
          <input type="date" name="date" value="${esc(rec.date || today())}"/></div>
        <div class="field"><label>${esc(L(lang, 'المستودع', 'Warehouse'))}</label>
          <select name="warehouse_id">${warehouses.map((w) => `<option value="${esc(w.id)}"${rec.warehouse_id === w.id ? ' selected' : ''}>${esc(w.name || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'ملاحظة', 'Note'))}</label>
          <input name="note" value="${esc(rec.note || '')}"/></div>
      </div>
    </div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'سطور الاستلام', 'Receipt lines'))}</h2></div>
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'الصنف', 'Product'))}</th>
          <th class="end">${esc(L(lang, 'المطلوب', 'Ordered'))}</th>
          <th class="end">${esc(L(lang, 'المستلم سابقًا', 'Already received'))}</th>
          <th class="end">${esc(L(lang, 'المتبقي', 'Remaining'))}</th>
          <th class="end">${esc(L(lang, 'المستلم الآن', 'Receiving now'))}</th>
          <th class="end">${esc(L(lang, 'القيمة', 'Value'))}</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="6" class="muted">${esc(L(lang, 'اختار أمر شراء عنده كميات متبقية', 'Pick a purchase order with quantities left'))}</td></tr>`}</tbody>
      </table></div>
      <div class="card-body"><p class="muted">${esc(L(lang, 'المخزون بيزيد بالكمية المستلمة بس، والباقي بيفضل مفتوح على أمر الشراء لحد ما يوصل.', 'Only the received quantity goes into stock; the rest stays open on the order.'))}</p></div>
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
    title: (rec.number || '') + ' · ' + L(lang, 'استلام', 'Receipt'),
    active: 'purchase',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المشتريات', 'Purchases'), href: '/t/' + slug + '/purchases' },
      { label: L(lang, 'الاستلامات', 'Receipts'), href: '/t/' + slug + '/purchases/receipts' },
      { label: rec.number || '' },
    ],
  })
}

module.exports = {
  listPage,
  formPage,
  saveReceipt,
  postReceipt,
  cancelReceipt,
  orderStatus,
  receivedQty,
  receiptsOf,
  refreshOrder,
  STATES,
  stateLabel,
}
