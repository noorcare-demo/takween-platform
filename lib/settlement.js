'use strict'
// Settling the old outstanding together with a new document: one payment or
// receipt voucher that carries every old bill/invoice the user included, so the
// money shows up on each document and on the party's statement.
const ACC = require('./accounting')

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function settleOld(tenant, opts) {
  const o = opts || {}
  const c = tenant.collections
  const isBill = o.kind === 'bill'
  const entKey = isBill ? 'payment_vouchers' : 'receipt_vouchers'
  const docKey = isBill ? 'purchase_bills' : 'sales_invoices'
  const docs = c[docKey] || []
  const picked = (o.ids || []).filter((id) => docs.some((d) => d.id === id && Number(d.remaining || 0) > 0.005))
  if (!picked.length) return null
  c[entKey] = c[entKey] || []
  tenant.counters = tenant.counters || {}
  tenant.counters[entKey] = (tenant.counters[entKey] || 3000) + 1
  const ent = tenant.industryRef && tenant.industryRef.entities[entKey]
  const lines = picked.map((id) => {
    const d = docs.find((x) => x.id === id)
    return { invoice_id: id, amount: Number(d.remaining || 0) }
  })
  const v = {
    id: uid('rec'),
    createdAt: new Date().toISOString(),
    number: (ent && ent.numberPrefix ? ent.numberPrefix : isBill ? 'PAY' : 'RCP') + '-' + tenant.counters[entKey],
    partner_id: o.partner_id || '',
    date: today(),
    method: 'bank',
    currency: tenant.currency,
    status: 'posted',
    lines,
    note: (isBill ? 'تسوية مع فاتورة ' : 'تسوية مع فاتورة ') + (o.ref || ''),
  }
  if (ent) ACC.computeDoc(tenant, ent, v)
  c[entKey].push(v)
  try {
    ACC.rebuildJournal(tenant)
  } catch (e) {
    /* the journal rebuilds on the next save anyway */
  }
  return v
}

module.exports = { settleOld }
