'use strict'
// Mirrors the accounting structure of the client's Odoo database (chart of accounts,
// journals, taxes) inside a demo tenant. Structure only: the tenant keeps its own
// partners, amounts and documents.
const fs = require('fs')
const path = require('path')

const DATA = path.join(__dirname, '..', 'data')

// core account code (internal id suffix) -> account code used in the client's chart
const MAP = {
  '1100': { code: '1211001', ar: 'نقدية بالصندوق', en: 'Cash on hand' },
  '1110': { code: '1212000', ar: 'البنوك - إجمالي', en: 'Banks' },
  '1200': { code: '1330000', ar: 'المدينون', en: 'Accounts receivable' },
  '1210': { code: '1341006', ar: 'ضريبة القيمة المضافة - المدخلات', en: 'VAT input' },
  '1300': { code: '1310000', ar: 'المخزون', en: 'Inventory' },
  '1500': { code: '1150000', ar: 'مشروعات رأسمالية تحت التنفيذ', en: 'Capital work in progress' },
  '2100': { code: '2110000', ar: 'الموردون', en: 'Accounts payable' },
  '2200': { code: '2211005', ar: 'ضريبة القيمة المضافة - المخرجات', en: 'VAT output' },
  '2300': { code: '2213000', ar: 'قروض وتسهيلات', en: 'Loans' },
  '2400': { code: '2214000', ar: 'مصروفات مستحقة', en: 'Accrued expenses' },
  '3100': { code: '3100001', ar: 'رأس المال', en: 'Capital' },
  '3200': { code: '3100003', ar: 'أرباح وخسائر مرحلة (مبقاة)', en: 'Retained earnings' },
  '4100': { code: '4100000', ar: 'إجمالي المبيعات', en: 'Total sales' },
  '4200': { code: '4120000', ar: 'مبيعات مركز الصيانة', en: 'Service sales' },
  '4900': { code: '4310000', ar: 'إيرادات أخرى', en: 'Other income' },
  '5100': { code: '5100000', ar: 'تكلفة البضاعة المباعة', en: 'Cost of goods sold' },
  '5200': { code: '5210000', ar: 'رواتب ومزايا العاملين', en: 'Salaries and benefits' },
  '5300': { code: '5000201118', ar: 'إيجارات الفروع', en: 'Branch rent' },
  '5400': { code: '5220015', ar: 'مياه وكهرباء', en: 'Water and electricity' },
  '5500': { code: '5000200', ar: 'مصروفات عمومية وإدارية', en: 'General and admin expenses' },
}

const TYPE = {
  asset_cash: 'asset',
  asset_current: 'asset',
  asset_fixed: 'asset',
  asset_prepayments: 'asset',
  asset_receivable: 'asset',
  liability_current: 'liability',
  liability_non_current: 'liability',
  liability_payable: 'liability',
  equity: 'equity',
  income: 'revenue',
  income_other: 'revenue',
  expense: 'expense',
  expense_direct_cost: 'expense',
}

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'))
  } catch (e) {
    return fallback
  }
}

function applyChart(tenant) {
  if (!tenant || !tenant.collections) return false
  const refAccounts = readJson('alf-accounts.json', [])
  if (!refAccounts.length) return false
  const refJournals = readJson('alf-journals.json', [])
  const refTaxes = readJson('alf-taxes.json', [])

  const accounts = tenant.collections.accounts || []
  const usedCodes = new Set()

  // 1) relabel the tenant's own core accounts with the client's codes and Arabic names
  for (const acc of accounts) {
    const key = String(acc.code || '')
    const m = MAP[key]
    if (!m) continue
    acc.legacyCode = acc.code
    acc.code = m.code
    acc.ar = m.ar
    acc.en = m.en
    usedCodes.add(m.code)
  }

  // 2) add the rest of the client's chart, minus anything already present
  const haveIds = new Set(accounts.map((a) => a.id))
  for (const ref of refAccounts) {
    const code = String(ref.code || '')
    if (!code || usedCodes.has(code)) continue
    const id = 'acc-' + code
    if (haveIds.has(id)) continue
    accounts.push({
      id,
      code,
      ar: ref.name || code,
      en: ref.name || code,
      type: TYPE[ref.account_type] || 'asset',
      mirrored: true,
    })
    usedCodes.add(code)
    haveIds.add(id)
  }
  tenant.collections.accounts = accounts

  // 3) journals
  tenant.collections.journals = refJournals.map((j) => ({
    id: 'jrn-' + String(j.code || j.id).trim().replace(/\s+/g, '_'),
    code: String(j.code || '').trim(),
    name: j.name || '',
    type: j.type || 'general',
  }))

  // 4) taxes
  tenant.collections.taxes = refTaxes.map((t) => ({
    id: 'tax-' + t.id,
    name: t.name || '',
    rate: Number(t.amount || 0),
    use: t.type_tax_use === 'purchase' ? 'purchase' : 'sale',
  }))

  return true
}

module.exports = { applyChart, MAP }
