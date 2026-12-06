'use strict'
// Chart of accounts, automatic journal posting and the reports.
const { vatRate } = require('./i18n')
const { uid } = require('./store')

function buildChart(industry) {
  return (industry.accounts || []).map((a) => ({
    id: 'acc-' + a.code,
    code: a.code,
    ar: a.ar,
    en: a.en,
    type: a.type,
  }))
}

// Wallet movement types: sign of the balance effect, and the journal memo.
const WALLET_SIGN = { in: 1, out: -1, refund: -1, adjust_add: 1, adjust_sub: -1 }
const WALLET_MEMO = {
  in: 'إيداع في محفظة عميل',
  out: 'صرف من محفظة عميل',
  refund: 'استرداد من محفظة عميل',
  adjust_add: 'تسوية إضافة للمحفظة',
  adjust_sub: 'تسوية خصم من المحفظة',
}

function accId(code) {
  return 'acc-' + code
}

function r2(n) {
  return Math.round(Number(n || 0) * 100) / 100
}

// Line math: qty x price, minus the line discount, then the invoice-level discount.
function docTotals(doc, currency, noTax, taxRateOverride) {
  const lines = doc.lines || []
  let subtotal = 0
  let lineDiscount = 0
  for (const l of lines) {
    const q = Number(l.qty || 0)
    const p = Number(l.price || 0)
    const d = Number(l.discount_pct || 0)
    const gross = q * p
    subtotal += gross
    lineDiscount += gross * (d / 100)
  }
  const afterLines = subtotal - lineDiscount
  let discount = 0
  const dv = Number(doc.discount_value || 0)
  if (doc.discount_type === 'percent') discount = afterLines * (dv / 100)
  else if (doc.discount_type === 'amount') discount = dv
  const net = r2(afterLines - discount)
  const rate = noTax ? 0 : taxRateOverride != null ? Number(taxRateOverride) : vatRate(currency)
  const vat = r2(net * rate)
  return {
    subtotal: r2(subtotal),
    line_discount: r2(lineDiscount),
    discount: r2(discount),
    net,
    vat,
    total: r2(net + vat),
    qty: r2(lines.reduce((s, l) => s + Number(l.qty || 0), 0)),
  }
}

function rateOfTenant(tenant, code) {
  const s = tenant.settings || {}
  const list = s.currencies || []
  const c = list.find((x) => x.code === (code || tenant.currency))
  return c && Number(c.rate) ? Number(c.rate) : 1
}

function taxOfTenant(tenant) {
  const s = tenant.settings || {}
  if (s.taxRate != null && s.taxRate !== '') return Number(s.taxRate) / 100
  return null
}

// Amount already settled against each invoice/bill by receipt and payment vouchers (in base currency).
function paidAmounts(tenant) {
  const map = {}
  for (const key of Object.keys(tenant.collections || {})) {
    const list = tenant.collections[key]
    if (!Array.isArray(list)) continue
    for (const v of list) {
      if (!v || !Array.isArray(v.lines) || v.status === 'draft') continue
      const rate = rateOfTenant(tenant, v.currency)
      for (const l of v.lines) {
        if (!l.invoice_id || !Number(l.amount)) continue
        map[l.invoice_id] = r2((map[l.invoice_id] || 0) + Number(l.amount) * rate)
      }
    }
  }
  return map
}

// Customer advances (2310): the wallet balance of one customer, read from the ledger.
function advancesBalance(tenant, partnerId) {
  let bal = 0
  for (const e of tenant.collections.journal || []) {
    for (const l of e.lines || []) {
      if (String(l.account) !== accId('2310')) continue
      if (partnerId && l.partner_id !== partnerId) continue
      bal += Number(l.credit || 0) - Number(l.debit || 0)
    }
  }
  return r2(bal)
}

// Recompute money fields on a document in document currency and base currency.
function computeDoc(tenant, ent, doc) {
  const cur = doc.currency || tenant.currency
  const rate = rateOfTenant(tenant, cur)
  const jt = ent && ent.journalType
  if (jt === 'receipt' || jt === 'payment') {
    const amt = r2((doc.lines || []).reduce((s, l) => s + Number(l.amount || 0), 0))
    doc.subtotal = amt
    doc.net = amt
    doc.vat = 0
    doc.total = amt
    doc.total_qty = 0
    doc.base_net = r2(amt * rate)
    doc.base_vat = 0
    doc.base_total = r2(amt * rate)
    doc.paid_total = 0
    doc.remaining = 0
    return doc
  }
  if (jt === 'production') {
    // Production orders carry a rolled-up cost, not sale lines.
    const c = require('./factory').workOrderCost(tenant, doc)
    doc.subtotal = c.materialsCost
    doc.line_discount = 0
    doc.discount = 0
    doc.net = c.totalCost
    doc.vat = 0
    doc.total = c.totalCost
    doc.total_qty = c.qty
    doc.base_net = c.totalCost
    doc.base_vat = 0
    doc.base_total = c.totalCost
    doc.paid_total = 0
    doc.remaining = 0
    doc.materials_cost = c.materialsCost
    doc.wc_cost = c.wcCost
    doc.total_cost = c.totalCost
    doc.unit_cost = c.unitCost
    doc.output_qty = c.outputQty
    return doc
  }
  const t = docTotals(doc, cur, ent && ent.noTax, taxOfTenant(tenant))
  // Service lines (transport, shipping, labour, anything the user types) carry
  // their own quantity, price and optional tax, and roll into the document money.
  const svcs = (doc.services || []).filter((s) => s && (Number(s.qty || 0) || Number(s.price || 0) || String(s.desc || '').trim()))
  let svcNet = 0
  let svcVat = 0
  for (const s of svcs) {
    const g = r2(Number(s.qty || 0) * Number(s.price || 0))
    svcNet = r2(svcNet + g)
    svcVat = r2(svcVat + g * (Number(s.tax_pct || 0) / 100))
  }
  // legacy landed-cost fields stay readable for documents saved before services
  const extras = ent && ent.landedCosts ? r2(Number(doc.extra_transport || 0) + Number(doc.extra_labour || 0)) : 0
  const net = r2(t.net + svcNet)
  const vat = r2(t.vat + svcVat)
  const grand = r2(net + vat + extras)
  doc.subtotal = r2(t.subtotal + svcNet)
  doc.line_discount = t.line_discount
  doc.discount = t.discount
  doc.net = net
  doc.vat = vat
  doc.services_net = svcNet
  doc.services_vat = svcVat
  doc.services_total = r2(svcNet + svcVat)
  doc.extra_total = extras
  doc.total = grand
  doc.total_qty = t.qty
  doc.base_net = r2(net * rate)
  doc.base_vat = r2(vat * rate)
  doc.base_services_net = r2(svcNet * rate)
  doc.base_services_vat = r2(svcVat * rate)
  doc.base_total = r2(grand * rate)
  const paid = paidAmounts(tenant)[doc.id] || 0
  doc.paid_total = r2(paid)
  doc.remaining = r2(doc.base_total - doc.paid_total)
  // a posted document that is now fully settled reads as paid, so the pill and the
  // status bar match the money instead of staying on "posted" forever
  if (doc.status === 'posted' && doc.paid_total > 0 && doc.remaining <= 0.004) doc.status = 'paid'
  return doc
}

// Build the double-entry lines for a document.
function documentEntry(tenant, entKey, doc) {
  const industry = tenant.industryRef
  const ent = industry && industry.entities[entKey]
  if (!ent || !ent.doc || ent.noJournal) return null
  const jt = ent.journalType || (ent.direction === 'purchase' ? 'bill' : 'invoice')
  const lines = []
  if (entKey === 'extra_bills' || entKey === 'extra_invoices') {
    // additional costs: the supplier side posts each line to its expense account,
    // the customer side bills service revenue; the document settles on its own
    const rateIn = Number(doc.total || 0) ? Number(doc.base_total || 0) / Number(doc.total || 0) : 1
    if (entKey === 'extra_bills') {
      for (const l of doc.lines || []) {
        const amt = r2(Number(l.qty || 0) * Number(l.price || 0) * rateIn)
        if (amt) lines.push({ account: accId(l.account || '5600'), debit: amt, credit: 0 })
      }
      if (doc.base_vat) lines.push({ account: accId('1210'), debit: doc.base_vat, credit: 0 })
      lines.push({ account: accId('2100'), debit: 0, credit: doc.base_total || doc.total })
    } else {
      lines.push({ account: accId('1200'), debit: doc.base_total || doc.total, credit: 0 })
      lines.push({ account: accId('4200'), debit: 0, credit: doc.base_net || doc.net })
      if (doc.base_vat) lines.push({ account: accId('2200'), debit: 0, credit: doc.base_vat })
    }
    for (const l of lines) l.partner_id = doc.partner_id || ''
    return {
      id: uid('je'),
      number: 'JV-' + (tenant.counters.journal = (tenant.counters.journal || 1000) + 1),
      date: doc.date || today(),
      ref: doc.number || '',
      source: entKey,
      sourceId: doc.id,
      memo: (ent.ar || '') + ' ' + (doc.number || ''),
      lines,
      total: doc.base_total || doc.total,
    }
  }
  if (jt === 'bill') {
    // when the goods already came in, the receipt debited inventory and the
    // bill clears that clearing account instead of debiting inventory twice
    const debitAcc = doc.clears_grni ? '2315' : ent.expenseAccount || '5100'
    const rateIn = Number(doc.total || 0) ? Number(doc.base_total || 0) / Number(doc.total || 0) : 1
    lines.push({ account: accId(debitAcc), debit: r2((doc.base_net || 0) - (doc.base_services_net || 0)) || doc.subtotal, credit: 0 })
    if (doc.base_vat) lines.push({ account: accId('1210'), debit: doc.base_vat, credit: 0 })
    // each service line posts to its own expense account (transport, labour, other)
    for (const s of doc.services || []) {
      const amt = r2(Number(s.qty || 0) * Number(s.price || 0) * rateIn)
      if (amt) lines.push({ account: accId(s.account || '5600'), debit: amt, credit: 0 })
    }
    const tr = r2(Number(doc.extra_transport || 0))
    const lb = r2(Number(doc.extra_labour || 0))
    if (tr) lines.push({ account: accId('5600'), debit: tr, credit: 0 })
    if (lb) lines.push({ account: accId('5610'), debit: lb, credit: 0 })
    lines.push({ account: accId('2100'), debit: 0, credit: doc.base_total || doc.total })
  } else if (jt === 'invoice') {
    lines.push({ account: accId('1200'), debit: doc.base_total || doc.total, credit: 0 })
    // service lines are revenue of their own, credited to the services account
    if (doc.base_services_net) lines.push({ account: accId('4200'), debit: 0, credit: doc.base_services_net })
    // Service lines earn service revenue (4200); goods earn sales revenue (4100).
    const prods = (tenant.collections && tenant.collections.products) || []
    const afterDisc = (doc.lines || []).map((l) => {
      const gross = Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)
      const p = prods.find((x) => x.id === l.product_id) || {}
      return { gross, service: p.item_type === 'service' }
    })
    const sumAfter = afterDisc.reduce((s, x) => s + x.gross, 0)
    const net = Number(doc.base_net || doc.net || 0)
    if (afterDisc.some((x) => x.service) && sumAfter > 0) {
      const svcShare = afterDisc.filter((x) => x.service).reduce((s, x) => s + x.gross, 0) / sumAfter
      const svcNet = r2(net * svcShare)
      const goodsNet = r2(net - svcNet)
      if (goodsNet) lines.push({ account: accId(ent.revenueAccount || '4100'), debit: 0, credit: goodsNet })
      if (svcNet) lines.push({ account: accId('4200'), debit: 0, credit: svcNet })
    } else {
      lines.push({ account: accId(ent.revenueAccount || '4100'), debit: 0, credit: doc.base_net || doc.net })
    }
    if (doc.base_vat) lines.push({ account: accId('2200'), debit: 0, credit: doc.base_vat })
  } else if (jt === 'sales_return') {
    // A returned sale reverses revenue and VAT, and clears the customer's debt.
    lines.push({ account: accId(ent.revenueAccount || '4100'), debit: doc.base_net || doc.net, credit: 0 })
    if (doc.base_vat) lines.push({ account: accId('2200'), debit: doc.base_vat, credit: 0 })
    lines.push({ account: accId('1200'), debit: 0, credit: doc.base_total || doc.total })
  } else if (jt === 'purchase_return') {
    // A returned purchase clears the supplier debt and takes the goods back out of stock.
    lines.push({ account: accId('2100'), debit: doc.base_total || doc.total, credit: 0 })
    // goods already delivered took their cost out of stock when the delivery
    // posted, so the invoice must not credit inventory a second time
    if (!doc.clears_delivery) lines.push({ account: accId('1300'), debit: 0, credit: doc.base_net || doc.net })
    if (doc.base_vat) lines.push({ account: accId('1210'), debit: 0, credit: doc.base_vat })
  } else if (jt === 'receipt') {
    const cashAcc = doc.method === 'wallet' ? '2310' : doc.method === 'cash' ? '1100' : '1110'
    lines.push({ account: accId(cashAcc), debit: doc.base_total, credit: 0 })
    lines.push({ account: accId('1200'), debit: 0, credit: doc.base_total })
  } else if (jt === 'payment') {
    const cashAcc = doc.method === 'cash' ? '1100' : '1110'
    lines.push({ account: accId('2100'), debit: doc.base_total, credit: 0 })
    lines.push({ account: accId(cashAcc), debit: 0, credit: doc.base_total })
  } else {
    return null
  }
  for (const l of lines) l.partner_id = doc.partner_id || ''
  return {
    id: uid('je'),
    number: 'JV-' + (tenant.counters.journal = (tenant.counters.journal || 1000) + 1),
    date: doc.date || today(),
    ref: doc.number || '',
    source: entKey,
    sourceId: doc.id,
    memo: (ent.ar || '') + ' ' + (doc.number || ''),
    lines,
    total: doc.base_total || doc.total,
  }
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

// Every expense / revenue category the tenant adds becomes a real account in its
// chart, so its entries post to a named account and show up in the P&L.
function ensureCategoryAccounts(tenant) {
  const cats = (tenant.collections && tenant.collections.expense_categories) || []
  if (!cats.length) return false
  const accs = tenant.collections.accounts || (tenant.collections.accounts = [])
  let changed = false
  for (const c of cats) {
    if (!c.code) continue
    if (accs.some((a) => String(a.code) === String(c.code))) continue
    accs.push({
      id: accId(c.code),
      code: String(c.code),
      ar: c.name || c.code,
      en: c.name || c.code,
      type: c.kind === 'revenue' ? 'revenue' : 'expense',
    })
    changed = true
  }
  return changed
}

// Statuses that never reach the journal: drafts and approvals on hold, plus the
// production states that have not started or were cancelled.
const SKIP_STATUS = { draft: 1, pending: 1, planned: 1, cancelled: 1 }

// Re-post every non-draft document (used after create/update/delete).
function rebuildJournal(tenant) {
  const industry = tenant.industryRef
  const entries = []
  tenant.counters = tenant.counters || {}
  tenant.counters.journal = 1000
  ensureCategoryAccounts(tenant)
  if (industry) {
    for (const key of Object.keys(tenant.collections)) {
      const ent = industry.entities[key]
      if (!ent || !ent.doc) continue
      for (const doc of tenant.collections[key]) {
        if (SKIP_STATUS[doc.status]) continue
        let e = null
        if (ent.journalType === 'production') {
          const pe = require('./factory').workOrderEntry(tenant, doc)
          if (pe) {
            tenant.counters.journal += 1
            e = {
              id: uid('je'),
              number: 'JV-' + tenant.counters.journal,
              date: pe.date,
              ref: pe.ref,
              source: key,
              sourceId: doc.id,
              memo: pe.memo,
              lines: pe.lines,
              total: pe.total,
            }
          }
        } else {
          e = documentEntry(tenant, key, doc)
        }
        if (e) entries.push(e)
      }
    }
  }
  // customer wallet movements: deposits raise the wallet asset against receivables,
  // withdrawals draw the wallet down.
  // Wallet movements: the wallet is customer money we hold, so it is a liability
  // (2300 customer advances). Cash only moves when money really moves.
  //   deposit        Dr cash/bank        Cr 2310
  //   refund         Dr 2310             Cr cash/bank
  //   adjustment +   Dr 5350             Cr 2310
  //   adjustment -   Dr 2310             Cr 5350
  //   drawdown/use   no entry here: applying wallet money to an invoice is posted
  //                  once by the receipt voucher with method=wallet (Dr 2300 / Cr 1200)
  for (const w of tenant.collections.wallet_txns || []) {
    const amt = r2(Number(w.amount || 0) * rateOfTenant(tenant, w.currency || tenant.currency))
    if (!amt) continue
    const type = WALLET_SIGN[w.type] ? w.type : 'in'
    // A drawdown created by a wallet receipt voucher posts nothing: the voucher
    // already posted Dr 2310 / Cr 1200 for the same money.
    if (type === 'out' && w.autoOf) continue
    const cashAcc = w.method === 'bank' ? '1110' : '1100'
    let lines
    if (type === 'in') {
      lines = [
        { account: accId(cashAcc), debit: amt, credit: 0 },
        { account: accId('2310'), debit: 0, credit: amt },
      ]
    } else if (type === 'refund') {
      lines = [
        { account: accId('2310'), debit: amt, credit: 0 },
        { account: accId(cashAcc), debit: 0, credit: amt },
      ]
    } else if (type === 'out') {
      lines = [
        { account: accId('2310'), debit: amt, credit: 0 },
        { account: accId('1200'), debit: 0, credit: amt },
      ]
    } else if (type === 'adjust_add') {
      lines = [
        { account: accId('5350'), debit: amt, credit: 0 },
        { account: accId('2310'), debit: 0, credit: amt },
      ]
    } else {
      lines = [
        { account: accId('2310'), debit: amt, credit: 0 },
        { account: accId('5350'), debit: 0, credit: amt },
      ]
    }
    for (const l of lines) l.partner_id = w.partner_id || ''
    tenant.counters.journal += 1
    entries.push({
      id: uid('je'),
      number: 'JV-' + tenant.counters.journal,
      date: w.date || today(),
      ref: w.ref || '',
      source: 'wallet_txns',
      sourceId: w.id,
      memo: WALLET_MEMO[type] + ' ' + (w.ref || ''),
      lines,
      total: amt,
    })
  }

  // Goods receipts post on their own: inventory in, goods received not
  // invoiced out, with each receipt keeping its own date and movement.
  for (const rec of tenant.collections.purchase_receipts || []) {
    if (rec.status !== 'received') continue
    const value = r2((rec.lines || []).reduce((s2, l) => s2 + Number(l.qty_done || 0) * Number(l.price || 0), 0))
    if (!value) continue
    tenant.counters.journal += 1
    entries.push({
      id: uid('je'),
      number: 'JV-' + tenant.counters.journal,
      date: rec.date || today(),
      ref: rec.number || '',
      source: 'purchase_receipts',
      sourceId: rec.id,
      memo: 'استلام بضاعة ' + (rec.number || ''),
      lines: [
        { account: accId('1300'), debit: value, credit: 0 },
        { account: accId('2315'), debit: 0, credit: value },
      ],
      total: value,
    })
  }

  // Delivery orders post on their own: the goods leave stock at cost, so the
  // cost of the sale lands when the goods ship, not when the invoice is cut.
  for (const dl of tenant.collections.sales_deliveries || []) {
    if (dl.status !== 'done') continue
    const prods = tenant.collections.products || []
    let cost = 0
    for (const l of dl.lines || []) {
      const p = prods.find((x) => x.id === l.product_id) || {}
      cost += Number(l.qty_done || 0) * Number(p.cost || 0)
    }
    cost = r2(cost)
    if (!cost) continue
    tenant.counters.journal += 1
    entries.push({
      id: uid('je'),
      number: 'JV-' + tenant.counters.journal,
      date: dl.date || today(),
      ref: dl.number || '',
      source: 'sales_deliveries',
      sourceId: dl.id,
      memo: 'تسليم بضاعة ' + (dl.number || ''),
      lines: [
        { account: accId('5100'), debit: cost, credit: 0 },
        { account: accId('1300'), debit: 0, credit: cost },
      ],
      total: cost,
    })
  }

  // Expense and revenue entries recorded straight on a category account:
  //   expense  Dr category account   Cr cash/bank
  //   revenue  Dr cash/bank          Cr category account
  const cats = tenant.collections.expense_categories || []
  for (const en of tenant.collections.entries || []) {
    const amt = r2(Number(en.amount || 0) * rateOfTenant(tenant, en.currency || tenant.currency))
    if (!amt) continue
    const cat = cats.find((c) => c.id === en.category_id)
    if (!cat || !cat.code) continue
    const cashAcc = en.method === 'bank' ? '1110' : '1100'
    const isRev = cat.kind === 'revenue'
    const lines = isRev
      ? [
          { account: accId(cashAcc), debit: amt, credit: 0 },
          { account: accId(cat.code), debit: 0, credit: amt },
        ]
      : [
          { account: accId(cat.code), debit: amt, credit: 0 },
          { account: accId(cashAcc), debit: 0, credit: amt },
        ]
    tenant.counters.journal += 1
    entries.push({
      id: uid('je'),
      number: 'JV-' + tenant.counters.journal,
      date: en.date || today(),
      ref: en.ref || '',
      source: 'entries',
      sourceId: en.id,
      memo: (isRev ? 'إيراد ' : 'مصروف ') + (cat.name || '') + (en.notes ? ' — ' + en.notes : ''),
      lines,
      total: amt,
    })
  }

  entries.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))
  tenant.collections.journal = entries
}

// Recompute every document (used after a voucher changes what an invoice has paid).
function recomputeDocs(tenant) {
  const industry = tenant.industryRef
  if (!industry) return
  for (const key of Object.keys(tenant.collections)) {
    const ent = industry.entities[key]
    if (!ent || !ent.doc) continue
    for (const doc of tenant.collections[key]) computeDoc(tenant, ent, doc)
  }
}

function balances(tenant) {
  const map = {}
  for (const a of tenant.collections.accounts || []) {
    map[a.id] = { account: a, debit: 0, credit: 0 }
  }
  for (const je of tenant.collections.journal || []) {
    for (const l of je.lines || []) {
      if (!map[l.account]) map[l.account] = { account: { id: l.account, code: l.account.replace('acc-', ''), ar: l.account, en: l.account, type: 'expense' }, debit: 0, credit: 0 }
      map[l.account].debit += Number(l.debit || 0)
      map[l.account].credit += Number(l.credit || 0)
    }
  }
  return Object.values(map)
    .map((r) => ({ ...r, balance: r2(r.debit - r.credit) }))
    .sort((a, b) => String(a.account.code).localeCompare(String(b.account.code)))
}

function trialBalance(tenant) {
  const rows = balances(tenant)
  const totalD = r2(rows.reduce((s, r) => s + r.debit, 0))
  const totalC = r2(rows.reduce((s, r) => s + r.credit, 0))
  return { rows, totalD, totalC }
}

function profitLoss(tenant) {
  const rows = balances(tenant)
  const rev = rows.filter((r) => r.account.type === 'revenue')
  const exp = rows.filter((r) => r.account.type === 'expense')
  const totalRev = r2(rev.reduce((s, r) => s + (r.credit - r.debit), 0))
  const totalExp = r2(exp.reduce((s, r) => s + (r.debit - r.credit), 0))
  return { rev, exp, totalRev, totalExp, profit: r2(totalRev - totalExp) }
}

function sumByType(tenant, type) {
  const rows = balances(tenant).filter((r) => r.account.type === type)
  return r2(rows.reduce((s, r) => s + (r.debit - r.credit), 0))
}

module.exports = {
  advancesBalance,
  paidAmounts,
  buildChart,
  docTotals,
  computeDoc,
  documentEntry,
  rebuildJournal,
  recomputeDocs,
  ensureCategoryAccounts,
  balances,
  trialBalance,
  profitLoss,
  sumByType,
  accId,
  r2,
  today,
}
