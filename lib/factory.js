'use strict'
// Manufacturing logic: BOM explosion, work-order cost roll-up, production stock
// movements and the production journal entry.
//   issue materials   Dr 1330 WIP          Cr 1320 raw materials
//   work-centre cost  Dr 1330 WIP          Cr 5220 overhead
//   finished goods    Dr 1340 finished     Cr 1330 WIP
//   by-product        Dr 1340 by-product   Cr 1330 WIP
// WIP nets to zero on a finished order and carries the open balance on an
// order that is still in progress.

function r2(n) {
  return Math.round(Number(n || 0) * 100) / 100
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function accId(code) {
  return 'acc-' + code
}

function productOf(tenant, id) {
  return (tenant.collections.products || []).find((p) => p.id === id) || null
}

function workCenterOf(tenant, id) {
  return (tenant.collections.work_centers || []).find((w) => w.id === id) || null
}

// One BOM line per component of a finished product.
function bomOf(tenant, productId) {
  return (tenant.collections.boms || []).filter((b) => b.product_id === productId)
}

// Explode the BOM for the order quantity and roll up the cost.
function workOrderCost(tenant, wo) {
  const qty = Number(wo.qty || 0)
  const components = []
  let materialsCost = 0
  for (const b of bomOf(tenant, wo.product_id)) {
    const comp = productOf(tenant, b.component_id)
    const perUnit = Number(b.qty || 0)
    const scrapPct = Number(b.scrap || 0)
    const need = r2(perUnit * qty * (1 + scrapPct / 100))
    const unitCost = Number((comp && comp.cost) || 0)
    const cost = r2(need * unitCost)
    materialsCost = r2(materialsCost + cost)
    components.push({
      component_id: b.component_id,
      name: (comp && comp.name) || '',
      sku: (comp && comp.sku) || '',
      unit: (comp && comp.unit) || '',
      per_unit: perUnit,
      scrap_pct: scrapPct,
      qty: need,
      unit_cost: unitCost,
      cost,
    })
  }
  const wc = workCenterOf(tenant, wo.work_center_id)
  const rate = Number((wc && wc.cost_per_hour) || 0)
  const hours = Number(wo.hours || 0)
  const wcCost = r2(hours * rate)
  const bp = productOf(tenant, wo.byproduct_id)
  const byproductQty = r2(wo.byproduct_qty || 0)
  const byproductValue = r2(byproductQty * Number((bp && bp.cost) || 0))
  const scrapQty = r2(wo.scrap_qty || 0)
  const outputQty = Math.max(0, r2(qty - scrapQty))
  const totalCost = r2(materialsCost + wcCost)
  const fgValue = r2(totalCost - byproductValue)
  const unitCost = outputQty > 0 ? r2(fgValue / outputQty) : 0
  return {
    components,
    qty,
    materialsCost,
    workCenter: (wc && wc.name) || '',
    rate,
    hours,
    wcCost,
    totalCost,
    byproductName: (bp && bp.name) || '',
    byproductQty,
    byproductValue,
    scrapQty,
    outputQty,
    fgValue,
    unitCost,
  }
}

// Stock effect of an order: components leave the issue store, output and
// by-product arrive in the receipt store.
function applyWorkOrder(tenant, wo) {
  const moves = tenant.collections.stock_moves || (tenant.collections.stock_moves = [])
  const ref = wo.number || ''
  if (!ref) return
  tenant.collections.stock_moves = moves.filter((m) => m.ref !== ref)
  const status = wo.status || 'planned'
  if (status !== 'progress' && status !== 'done') return
  const cost = workOrderCost(tenant, wo)
  const out = tenant.collections.stock_moves
  const issueStore = wo.warehouse_id || ((tenant.collections.warehouses || [])[0] || {}).id
  const receiptStore = wo.fg_warehouse_id || issueStore
  for (const c of cost.components) {
    if (!c.component_id || !c.qty) continue
    out.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: c.component_id,
      warehouse_id: issueStore,
      date: wo.date || today(),
      type: 'out',
      qty: c.qty,
      value: c.cost,
      ref,
    })
  }
  if (status === 'done') {
    if (cost.outputQty > 0 && wo.product_id) {
      out.push({
        id: 'mv-' + Math.random().toString(16).slice(2, 10),
        product_id: wo.product_id,
        warehouse_id: receiptStore,
        date: wo.date || today(),
        type: 'in',
        qty: cost.outputQty,
        value: cost.fgValue,
        ref,
      })
    }
    if (cost.byproductQty > 0 && wo.byproduct_id) {
      out.push({
        id: 'mv-' + Math.random().toString(16).slice(2, 10),
        product_id: wo.byproduct_id,
        warehouse_id: receiptStore,
        date: wo.date || today(),
        type: 'in',
        qty: cost.byproductQty,
        value: cost.byproductValue,
        ref,
      })
    }
  }
}

// What was actually issued for this order, per component (from stock movements).
function issuedOf(tenant, wo) {
  const map = {}
  for (const m of tenant.collections.stock_moves || []) {
    if (m.ref !== (wo.number || '')) continue
    if (m.type !== 'out') continue
    map[m.product_id] = r2((map[m.product_id] || 0) + Number(m.qty || 0))
  }
  return map
}

// Journal entry for one order. In progress: materials only. Done: materials,
// work-centre cost and the finished-goods receipt (plus by-product).
function workOrderEntry(tenant, wo) {
  const status = wo.status || 'planned'
  if (status !== 'progress' && status !== 'done') return null
  const c = workOrderCost(tenant, wo)
  if (!c.totalCost && !c.materialsCost) return null
  const lines = []
  if (c.materialsCost) {
    lines.push({ account: accId('1330'), debit: c.materialsCost, credit: 0 })
    lines.push({ account: accId('1320'), debit: 0, credit: c.materialsCost })
  }
  if (status === 'done') {
    if (c.wcCost) {
      lines.push({ account: accId('1330'), debit: c.wcCost, credit: 0 })
      lines.push({ account: accId('5220'), debit: 0, credit: c.wcCost })
    }
    if (c.fgValue) {
      lines.push({ account: accId('1340'), debit: c.fgValue, credit: 0 })
      lines.push({ account: accId('1330'), debit: 0, credit: c.fgValue })
    }
    if (c.byproductValue) {
      lines.push({ account: accId('1340'), debit: c.byproductValue, credit: 0 })
      lines.push({ account: accId('1330'), debit: 0, credit: c.byproductValue })
    }
  }
  if (!lines.length) return null
  return {
    date: wo.date || today(),
    ref: wo.number || '',
    memo: 'أمر تصنيع ' + (wo.number || '') + ' · ' + ((productOf(tenant, wo.product_id) || {}).name || ''),
    lines,
    total: r2(c.totalCost),
    cost: c,
  }
}

// Work in progress still sitting on the books, per order.
function wipByOrder(tenant) {
  const map = {}
  for (const e of tenant.collections.journal || []) {
    for (const l of e.lines || []) {
      if (String(l.account) !== accId('1330')) continue
      const key = e.sourceId || e.ref || ''
      map[key] = r2((map[key] || 0) + Number(l.debit || 0) - Number(l.credit || 0))
    }
  }
  return map
}

function wipTotal(tenant) {
  let t = 0
  for (const e of tenant.collections.journal || []) {
    for (const l of e.lines || []) {
      if (String(l.account) !== accId('1330')) continue
      t += Number(l.debit || 0) - Number(l.credit || 0)
    }
  }
  return r2(t)
}

module.exports = {
  bomOf,
  workOrderCost,
  applyWorkOrder,
  issuedOf,
  workOrderEntry,
  wipByOrder,
  wipTotal,
  productOf,
  workCenterOf,
  r2,
  today,
  accId,
}
