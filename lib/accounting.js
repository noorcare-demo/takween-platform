'use strict'
// Chart of accounts, automatic journal posting and the two reports.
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

function accId(code) {
  return 'acc-' + code
}

function docTotals(doc, currency, noTax) {
  const lines = doc.lines || []
  const subtotal = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.price || 0), 0)
  const rate = noTax ? 0 : vatRate(currency)
  const vat = Math.round(subtotal * rate * 100) / 100
  return { subtotal: r2(subtotal), vat, total: r2(subtotal + vat) }
}

function r2(n) {
  return Math.round(Number(n || 0) * 100) / 100
}

// Build the double-entry lines for a sales invoice / purchase bill.
function documentEntry(tenant, entKey, doc) {
  const industry = tenant.industryRef
  const ent = industry && industry.entities[entKey]
  if (!ent || !ent.doc) return null
  const cur = tenant.currency
  const t = docTotals(doc, cur, ent.noTax)
  const lines = []
  if (ent.direction === 'purchase') {
    lines.push({ account: accId(ent.expenseAccount || '5100'), debit: t.subtotal, credit: 0 })
    if (t.vat) lines.push({ account: accId('1210'), debit: t.vat, credit: 0 })
    lines.push({ account: accId('2100'), debit: 0, credit: t.total })
  } else {
    lines.push({ account: accId('1200'), debit: t.total, credit: 0 })
    lines.push({ account: accId(ent.revenueAccount || '4100'), debit: 0, credit: t.subtotal })
    if (t.vat) lines.push({ account: accId('2200'), debit: 0, credit: t.vat })
  }
  return {
    id: uid('je'),
    number: 'JV-' + (tenant.counters.journal = (tenant.counters.journal || 1000) + 1),
    date: doc.date || today(),
    ref: doc.number || '',
    source: entKey,
    sourceId: doc.id,
    memo: (ent.ar || '') + ' ' + (doc.number || ''),
    lines,
    total: t.total,
  }
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

// Re-post every non-draft document (used after create/update/delete).
function rebuildJournal(tenant) {
  const industry = tenant.industryRef
  const entries = []
  tenant.counters.journal = 1000
  if (industry) {
    for (const key of Object.keys(tenant.collections)) {
      const ent = industry.entities[key]
      if (!ent || !ent.doc) continue
      for (const doc of tenant.collections[key]) {
        if (doc.status === 'draft') continue
        const e = documentEntry(tenant, key, doc)
        if (e) entries.push(e)
      }
    }
  }
  entries.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)))
  tenant.collections.journal = entries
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

module.exports = { buildChart, docTotals, documentEntry, rebuildJournal, balances, trialBalance, profitLoss, sumByType, accId, r2, today }
