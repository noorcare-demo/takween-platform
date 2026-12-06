'use strict'
// Trading-activity business logic: settings, partner ledgers, stock, transfers.
const { getCountry } = require('./countries')
const { r2, today } = require('./accounting')

function settings(tenant) {
  if (!tenant.settings) tenant.settings = {}
  const s = tenant.settings
  if (!s.country) s.country = tenant.country || 'SA'
  if (!s.currencies || !s.currencies.length) {
    s.currencies = [{ code: tenant.currency || 'SAR', rate: 1, base: true }]
  }
  if (!s.currencies.some((c) => c.base)) s.currencies[0].base = true
  if (s.taxRate == null) s.taxRate = 0
  if (!s.profile) s.profile = 'manual'
  return s
}

const WALLET_TYPES = [
  { v: 'in', ar: 'إيداع', en: 'Deposit', sign: 1, descAr: 'إيداع في المحفظة', descEn: 'Wallet deposit' },
  { v: 'out', ar: 'صرف / سداد', en: 'Withdrawal', sign: -1, descAr: 'صرف من المحفظة', descEn: 'Wallet withdrawal' },
  { v: 'refund', ar: 'استرداد', en: 'Refund', sign: -1, descAr: 'استرداد من المحفظة', descEn: 'Wallet refund' },
  { v: 'adjust_add', ar: 'تسوية إضافة', en: 'Adjustment (+)', sign: 1, descAr: 'تسوية إضافة للمحفظة', descEn: 'Wallet adjustment (add)' },
  { v: 'adjust_sub', ar: 'تسوية خصم', en: 'Adjustment (−)', sign: -1, descAr: 'تسوية خصم من المحفظة', descEn: 'Wallet adjustment (deduct)' },
]

function walletType(type) {
  return WALLET_TYPES.find((x) => x.v === type) || WALLET_TYPES[0]
}
function walletSign(type) {
  return walletType(type).sign
}
function walletLabel(type, lang) {
  const w = walletType(type)
  return lang === 'en' ? w.en : w.ar
}

function baseCurrency(tenant) {
  const s = settings(tenant)
  const b = s.currencies.find((c) => c.base) || s.currencies[0]
  return b.code
}

function rateOf(tenant, code) {
  const s = settings(tenant)
  const c = s.currencies.find((x) => x.code === code)
  return c ? Number(c.rate) || 1 : 1
}

function toBase(tenant, amount, code) {
  return r2(Number(amount || 0) * rateOf(tenant, code || baseCurrency(tenant)))
}

function taxRate(tenant) {
  const s = settings(tenant)
  return Number(s.taxRate || 0) / 100
}

function logoHtml(tenant) {
  const s = tenant.settings || {}
  if (s.logo && s.logo.data) return `<img class="brand-logo" src="data:${s.logo.mime};base64,${s.logo.data}" alt=""/>`
  return ''
}

// ── ledgers ──────────────────────────────────────────────────────────────────
// kind: 'customer' | 'supplier'. Returns dated movements with a running balance.
function ledger(tenant, kind, partnerId, from, to) {
  const c = tenant.collections
  const rows = []
  const isCust = kind === 'customer'
  const docs = isCust ? c.sales_invoices || [] : c.purchase_bills || []
  for (const d of docs) {
    if (d.partner_id !== partnerId) continue
    if (d.status === 'draft') continue
    const total = Number(d.base_total != null ? d.base_total : d.total || 0)
    rows.push({
      date: d.date || today(),
      type: isCust ? 'invoice' : 'bill',
      ref: d.number || '',
      desc: (isCust ? 'فاتورة بيع' : 'فاتورة شراء') + (d.currency && d.currency !== baseCurrency(tenant) ? ' (' + d.currency + ')' : ''),
      debit: isCust ? total : 0,
      credit: isCust ? 0 : total,
      docId: d.id,
    })
  }
  // additional-cost invoices are their own documents and show on the statement too
  for (const d of c[isCust ? 'extra_invoices' : 'extra_bills'] || []) {
    if (d.partner_id !== partnerId || d.status === 'draft') continue
    const total = Number(d.base_total != null ? d.base_total : d.total || 0)
    rows.push({
      date: d.date || today(),
      type: isCust ? 'invoice' : 'bill',
      ref: d.number || '',
      desc: (isCust ? 'فاتورة تكاليف إضافية' : 'فاتورة تكاليف إضافية') + (d.currency && d.currency !== baseCurrency(tenant) ? ' (' + d.currency + ')' : ''),
      debit: isCust ? total : 0,
      credit: isCust ? 0 : total,
      docId: d.id,
    })
  }
  if (isCust) {
    for (const v of c.receipt_vouchers || []) {
      if (v.partner_id !== partnerId || v.status === 'draft') continue
      rows.push({
        date: v.date || today(),
        type: 'receipt',
        ref: v.number || '',
        desc: 'سند قبض',
        debit: 0,
        credit: Number(v.base_total != null ? v.base_total : v.amount || 0),
        docId: v.id,
      })
    }
    for (const r of c.sales_returns || []) {
      if (r.partner_id !== partnerId || r.status === 'draft') continue
      rows.push({
        date: r.date || today(),
        type: 'return',
        ref: r.number || '',
        desc: 'مرتجع مبيعات' + (r.reason ? ' · ' + r.reason : ''),
        debit: 0,
        credit: Number(r.base_total != null ? r.base_total : r.total || 0),
        docId: r.id,
      })
    }
    // Wallet money is a customer advance (liability 2310), not a receivable movement,
    // so it stays out of the AR statement and is shown as an advances balance instead.
  } else {
    for (const v of c.payment_vouchers || []) {
      if (v.partner_id !== partnerId || v.status === 'draft') continue
      rows.push({
        date: v.date || today(),
        type: 'payment',
        ref: v.number || '',
        desc: 'سند صرف',
        debit: Number(v.base_total != null ? v.base_total : v.amount || 0),
        credit: 0,
        docId: v.id,
      })
    }
    for (const r of c.purchase_returns || []) {
      if (r.partner_id !== partnerId || r.status === 'draft') continue
      rows.push({
        date: r.date || today(),
        type: 'return',
        ref: r.number || '',
        desc: 'مرتجع مشتريات' + (r.reason ? ' · ' + r.reason : ''),
        debit: Number(r.base_total != null ? r.base_total : r.total || 0),
        credit: 0,
        docId: r.id,
      })
    }
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.ref).localeCompare(String(b.ref)))
  let bal = 0
  for (const r of rows) {
    bal = r2(bal + r.debit - r.credit)
    r.balance = bal
  }
  const filtered = rows.filter((r) => (!from || r.date >= from) && (!to || r.date <= to))
  const opening = rows.filter((r) => from && r.date < from).reduce((s, r) => r2(s + r.debit - r.credit), 0)
  return {
    rows: filtered,
    opening,
    totalDebit: r2(filtered.reduce((s, r) => s + r.debit, 0)),
    totalCredit: r2(filtered.reduce((s, r) => s + r.credit, 0)),
    closing: r2(opening + filtered.reduce((s, r) => s + r.debit - r.credit, 0)),
  }
}

function partnerBalances(tenant, kind) {
  const list = (tenant.collections[kind === 'customer' ? 'customers' : 'suppliers'] || [])
  const out = {}
  for (const p of list) {
    const l = ledger(tenant, kind, p.id)
    out[p.id] = { balance: l.closing, total: l.totalDebit || l.totalCredit }
  }
  return out
}

// ── stock ────────────────────────────────────────────────────────────────────
function stockOf(tenant, productId, warehouseId) {
  const moves = tenant.collections.stock_moves || []
  let qty = 0
  for (const m of moves) {
    if (m.product_id !== productId) continue
    if (warehouseId && m.warehouse_id !== warehouseId) continue
    const q = Number(m.qty || 0)
    if (m.type === 'in') qty += q
    else if (m.type === 'out') qty -= q
  }
  return r2(qty)
}

function stockValueOf(tenant, productId) {
  const p = (tenant.collections.products || []).find((x) => x.id === productId)
  return r2(stockOf(tenant, productId) * Number((p && p.cost) || 0))
}

function productMoves(tenant, productId) {
  const moves = (tenant.collections.stock_moves || []).filter((m) => m.product_id === productId)
  moves.sort((a, b) => String(a.date).localeCompare(String(b.date)))
  let qty = 0
  return moves.map((m) => {
    const q = Number(m.qty || 0)
    qty += m.type === 'in' ? q : -q
    return { ...m, balance: r2(qty) }
  })
}

// Transfer between warehouses moves quantity and value.
function applyTransfer(tenant, transfer) {
  const moves = tenant.collections.stock_moves || (tenant.collections.stock_moves = [])
  for (const l of transfer.lines || []) {
    if (!l.product_id || !Number(l.qty)) continue
    const cost = Number(l.cost || 0)
    moves.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: transfer.from_warehouse,
      date: transfer.date || today(),
      type: 'out',
      qty: Number(l.qty),
      value: r2(Number(l.qty) * cost),
      ref: transfer.number || '',
    })
    moves.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: transfer.to_warehouse,
      date: transfer.date || today(),
      type: 'in',
      qty: Number(l.qty),
      value: r2(Number(l.qty) * cost),
      ref: transfer.number || '',
    })
  }
}

// Returns move stock back in (a customer return) or out (a return to the supplier).
function applyReturnStock(tenant, rec, kind) {
  if (!rec) return
  const moves = tenant.collections.stock_moves || []
  tenant.collections.stock_moves = rec.number ? moves.filter((m) => m.ref !== rec.number) : moves
  if (!rec.number || rec.status === 'draft') return
  const wh = (tenant.collections.warehouses || [])[0]
  const prods = tenant.collections.products || []
  const list = tenant.collections.stock_moves
  for (const l of rec.lines || []) {
    if (!l.product_id || !Number(l.qty)) continue
    const p = prods.find((x) => x.id === l.product_id) || {}
    list.push({
      id: 'mv-' + Math.random().toString(16).slice(2, 10),
      product_id: l.product_id,
      warehouse_id: wh ? wh.id : '',
      date: rec.date || today(),
      type: kind === 'sales' ? 'in' : 'out',
      qty: Number(l.qty),
      value: r2(Number(l.qty) * Number(p.cost || 0)),
      ref: rec.number,
    })
  }
}

// Stock items at or below their reorder level, plus anything that ran out.
function stockAlerts(tenant) {
  const products = (tenant.collections.products || []).filter((p) => (p.item_type || 'stock') !== 'service')
  const rows = []
  for (const p of products) {
    const qty = stockOf(tenant, p.id)
    const reorder = Number(p.reorder_level || 0)
    let state = ''
    if (qty <= 0) state = 'out'
    else if (reorder > 0 && qty <= reorder) state = 'low'
    if (state) rows.push(Object.assign({}, p, { qty, reorder, state }))
  }
  rows.sort((a, b) => (a.state === b.state ? a.qty - b.qty : a.state === 'out' ? -1 : 1))
  return rows
}

module.exports = {
  WALLET_TYPES,
  walletType,
  walletSign,
  walletLabel,
  settings,
  baseCurrency,
  rateOf,
  toBase,
  taxRate,
  logoHtml,
  ledger,
  partnerBalances,
  stockOf,
  stockValueOf,
  productMoves,
  applyTransfer,
  applyReturnStock,
  stockAlerts,
}
