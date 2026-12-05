'use strict'
// Factory report suite: the shared trading reports plus production reports.
const base = require('./reports')
const { r2 } = require('./accounting')
const { baseCurrency } = require('./trading')
const FCT = require('./factory')

const FACTORY_TYPES = [
  { key: 'wo_by_status', ar: 'أوامر التصنيع حسب الحالة', en: 'Production orders by status' },
  { key: 'wo_consumption', ar: 'استهلاك المواد مقابل قائمة المواد', en: 'Component consumption vs BOM' },
  { key: 'wc_load', ar: 'تحميل مراكز العمل', en: 'Work centre load' },
  { key: 'wo_cost', ar: 'تكلفة أمر التصنيع', en: 'Production cost per order' },
  { key: 'wip', ar: 'إنتاج تحت التشغيل', en: 'Work in progress' },
]

const TYPES = base.TYPES.concat(FACTORY_TYPES)

function inRange(d, from, to) {
  const day = String(d || '').slice(0, 10)
  if (from && day < from) return false
  if (to && day > to) return false
  return true
}

function nameOf(list, id) {
  const r = (list || []).find((x) => x.id === id)
  return r ? r.name || r.number || '' : ''
}

function statusLabel(v, lang) {
  const map = {
    planned: { ar: 'مخطط', en: 'Planned' },
    progress: { ar: 'قيد التنفيذ', en: 'In progress' },
    done: { ar: 'منتهي', en: 'Done' },
    cancelled: { ar: 'ملغي', en: 'Cancelled' },
  }
  const m = map[v] || { ar: v, en: v }
  return lang === 'en' ? m.en : m.ar
}

function build(tenant, type, params) {
  const p = params || {}
  const c = tenant.collections
  const products = c.products || []
  const orders = (c.work_orders || []).filter((w) => inRange(w.date, p.from, p.to))

  if (type === 'wo_by_status') {
    const map = {}
    for (const wo of orders) {
      const k = wo.status || 'planned'
      if (!map[k]) map[k] = { status: k, orders: 0, qty: 0, output: 0, cost: 0 }
      const cost = FCT.workOrderCost(tenant, wo)
      map[k].orders += 1
      map[k].qty = r2(map[k].qty + Number(wo.qty || 0))
      map[k].output = r2(map[k].output + cost.outputQty)
      map[k].cost = r2(map[k].cost + cost.totalCost)
    }
    const rows = Object.values(map)
    return {
      title: { ar: 'أوامر التصنيع حسب الحالة', en: 'Production orders by status' },
      columns: [
        ['status', 'الحالة', 'Status'],
        ['orders', 'عدد الأوامر', 'Orders', 'num'],
        ['qty', 'الكمية المخططة', 'Planned qty', 'num'],
        ['output', 'الكمية المنتجة', 'Output qty', 'num'],
        ['cost', 'التكلفة', 'Cost', 'num'],
      ],
      rows,
      totals: {
        orders: rows.reduce((s, r) => s + r.orders, 0),
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        output: r2(rows.reduce((s, r) => s + r.output, 0)),
        cost: r2(rows.reduce((s, r) => s + r.cost, 0)),
      },
    }
  }

  if (type === 'wo_consumption') {
    const rows = []
    for (const wo of orders) {
      const cost = FCT.workOrderCost(tenant, wo)
      const issued = FCT.issuedOf(tenant, wo)
      for (const comp of cost.components) {
        const actual = issued[comp.component_id] || 0
        rows.push({
          wo: wo.number,
          product: nameOf(products, wo.product_id),
          component: comp.name,
          per_unit: comp.per_unit,
          planned: comp.qty,
          issued: actual,
          variance: r2(actual - comp.qty),
          unit_cost: comp.unit_cost,
          cost: comp.cost,
        })
      }
    }
    return {
      title: { ar: 'استهلاك المواد مقابل قائمة المواد', en: 'Component consumption vs BOM' },
      columns: [
        ['wo', 'الأمر', 'Order'],
        ['product', 'المنتج', 'Product'],
        ['component', 'المكوّن', 'Component'],
        ['per_unit', 'لكل وحدة', 'Per unit', 'num'],
        ['planned', 'المخطط', 'Planned', 'num'],
        ['issued', 'المصروف فعلياً', 'Issued', 'num'],
        ['variance', 'الفرق', 'Variance', 'num'],
        ['unit_cost', 'تكلفة الوحدة', 'Unit cost', 'num'],
        ['cost', 'التكلفة', 'Cost', 'num'],
      ],
      rows,
      totals: {
        planned: r2(rows.reduce((s, r) => s + r.planned, 0)),
        issued: r2(rows.reduce((s, r) => s + r.issued, 0)),
        variance: r2(rows.reduce((s, r) => s + r.variance, 0)),
        cost: r2(rows.reduce((s, r) => s + r.cost, 0)),
      },
    }
  }

  if (type === 'wc_load') {
    const centers = c.work_centers || []
    const from = p.from || ''
    const to = p.to || new Date().toISOString().slice(0, 10)
    let days = 30
    if (from) {
      const ms = new Date(to).getTime() - new Date(from).getTime()
      days = Math.max(1, Math.round(ms / 86400000) + 1)
    }
    const rows = centers.map((wc) => {
      const mine = orders.filter((w) => w.work_center_id === wc.id && (w.status === 'progress' || w.status === 'done'))
      const hours = r2(mine.reduce((s, w) => s + Number(w.hours || 0), 0))
      const capacity = r2(Number(wc.capacity || 0) * days)
      return {
        center: wc.name,
        code: wc.code || '',
        orders: mine.length,
        hours,
        capacity,
        load: capacity > 0 ? r2((hours / capacity) * 100) : 0,
        rate: Number(wc.cost_per_hour || 0),
        cost: r2(hours * Number(wc.cost_per_hour || 0)),
      }
    })
    return {
      title: { ar: 'تحميل مراكز العمل', en: 'Work centre load' },
      columns: [
        ['center', 'مركز العمل', 'Work centre'],
        ['code', 'الكود', 'Code'],
        ['orders', 'عدد الأوامر', 'Orders', 'num'],
        ['hours', 'الساعات المستخدمة', 'Hours used', 'num'],
        ['capacity', 'الساعات المتاحة', 'Capacity', 'num'],
        ['load', 'نسبة التحميل %', 'Load %', 'num'],
        ['rate', 'تكلفة الساعة', 'Rate', 'num'],
        ['cost', 'تكلفة التشغيل', 'Cost', 'num'],
      ],
      rows,
      totals: {
        orders: rows.reduce((s, r) => s + r.orders, 0),
        hours: r2(rows.reduce((s, r) => s + r.hours, 0)),
        capacity: r2(rows.reduce((s, r) => s + r.capacity, 0)),
        cost: r2(rows.reduce((s, r) => s + r.cost, 0)),
      },
    }
  }

  if (type === 'wo_cost') {
    const rows = orders.map((wo) => {
      const cost = FCT.workOrderCost(tenant, wo)
      return {
        date: wo.date,
        wo: wo.number,
        product: nameOf(products, wo.product_id),
        status: statusLabel(wo.status, 'ar'),
        qty: Number(wo.qty || 0),
        output: cost.outputQty,
        materials: cost.materialsCost,
        center: cost.wcCost,
        total: cost.totalCost,
        unit: cost.unitCost,
      }
    })
    return {
      title: { ar: 'تكلفة أمر التصنيع', en: 'Production cost per order' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['wo', 'الأمر', 'Order'],
        ['product', 'المنتج', 'Product'],
        ['status', 'الحالة', 'Status'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['output', 'المنتج', 'Output', 'num'],
        ['materials', 'مواد', 'Materials', 'num'],
        ['center', 'مركز العمل', 'Work centre', 'num'],
        ['total', 'الإجمالي', 'Total', 'num'],
        ['unit', 'تكلفة الوحدة', 'Unit cost', 'num'],
      ],
      rows,
      totals: {
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        output: r2(rows.reduce((s, r) => s + r.output, 0)),
        materials: r2(rows.reduce((s, r) => s + r.materials, 0)),
        center: r2(rows.reduce((s, r) => s + r.center, 0)),
        total: r2(rows.reduce((s, r) => s + r.total, 0)),
      },
    }
  }

  if (type === 'wip') {
    const wip = FCT.wipByOrder(tenant)
    const rows = []
    for (const wo of c.work_orders || []) {
      const bal = wip[wo.id] || 0
      if (!bal) continue
      const cost = FCT.workOrderCost(tenant, wo)
      rows.push({
        wo: wo.number,
        date: wo.date,
        product: nameOf(products, wo.product_id),
        status: statusLabel(wo.status, 'ar'),
        qty: Number(wo.qty || 0),
        materials: cost.materialsCost,
        wip: bal,
      })
    }
    return {
      title: { ar: 'إنتاج تحت التشغيل', en: 'Work in progress' },
      columns: [
        ['wo', 'الأمر', 'Order'],
        ['date', 'التاريخ', 'Date'],
        ['product', 'المنتج', 'Product'],
        ['status', 'الحالة', 'Status'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['materials', 'مواد مصروفة', 'Materials issued', 'num'],
        ['wip', 'الرصيد تحت التشغيل', 'WIP balance', 'num'],
      ],
      rows,
      totals: {
        qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
        materials: r2(rows.reduce((s, r) => s + r.materials, 0)),
        wip: r2(rows.reduce((s, r) => s + r.wip, 0)),
      },
      note: {
        ar: 'الرصيد يساوي حساب 1330 إنتاج تحت التشغيل في دفتر الأستاذ',
        en: 'The total equals account 1330 work in progress in the ledger',
      },
      currency: baseCurrency(tenant),
    }
  }

  return base.build(tenant, type, p)
}

module.exports = { TYPES, build }
