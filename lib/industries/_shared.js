'use strict'
// Shared helpers + the base chart of accounts every activity starts from.
// Activities are pure data: add a file here and the platform can provision it.

function F(key, ar, en, type, o) {
  return Object.assign({ key, ar, en, type: type || 'text', list: true }, o || {})
}

function baseAccounts() {
  return [
    { code: '1100', ar: 'النقدية بالصندوق', en: 'Cash on hand', type: 'asset' },
    { code: '1110', ar: 'النقدية بالبنك', en: 'Bank', type: 'asset' },
    { code: '1200', ar: 'العملاء (مدينون)', en: 'Accounts receivable', type: 'asset' },
    { code: '1210', ar: 'ضريبة القيمة المضافة - مشتريات', en: 'VAT input', type: 'asset' },
    { code: '1300', ar: 'المخزون', en: 'Inventory', type: 'asset' },
    { code: '1500', ar: 'الأصول الثابتة', en: 'Fixed assets', type: 'asset' },
    { code: '2100', ar: 'الموردون (دائنون)', en: 'Accounts payable', type: 'liability' },
    { code: '2200', ar: 'ضريبة القيمة المضافة - مبيعات', en: 'VAT output', type: 'liability' },
    { code: '2300', ar: 'قروض وتسهيلات', en: 'Loans', type: 'liability' },
    { code: '2400', ar: 'مصروفات مستحقة', en: 'Accrued expenses', type: 'liability' },
    { code: '3100', ar: 'رأس المال', en: 'Capital', type: 'equity' },
    { code: '3200', ar: 'أرباح محتجزة', en: 'Retained earnings', type: 'equity' },
    { code: '4100', ar: 'إيرادات المبيعات', en: 'Sales revenue', type: 'revenue' },
    { code: '4200', ar: 'إيرادات خدمات', en: 'Service revenue', type: 'revenue' },
    { code: '4900', ar: 'إيرادات أخرى', en: 'Other income', type: 'revenue' },
    { code: '5100', ar: 'تكلفة المبيعات', en: 'Cost of sales', type: 'expense' },
    { code: '5200', ar: 'الرواتب والأجور', en: 'Salaries', type: 'expense' },
    { code: '5300', ar: 'الإيجارات', en: 'Rent', type: 'expense' },
    { code: '5400', ar: 'الكهرباء والاتصالات', en: 'Utilities', type: 'expense' },
    { code: '5500', ar: 'مصروفات تشغيلية أخرى', en: 'Other operating expenses', type: 'expense' },
  ]
}

const COUNTRIES = [
  { v: 'SA', ar: 'السعودية', en: 'Saudi Arabia', cur: 'SAR' },
  { v: 'EG', ar: 'مصر', en: 'Egypt', cur: 'EGP' },
  { v: 'AE', ar: 'الإمارات', en: 'UAE', cur: 'AED' },
  { v: 'KW', ar: 'الكويت', en: 'Kuwait', cur: 'KWD' },
  { v: 'QA', ar: 'قطر', en: 'Qatar', cur: 'QAR' },
]

const PLANS = [
  { v: 'starter', ar: 'الأساسية', en: 'Starter' },
  { v: 'growth', ar: 'النمو', en: 'Growth' },
  { v: 'enterprise', ar: 'المؤسسات', en: 'Enterprise' },
]

const DOC_STATUS = [
  { v: 'draft', ar: 'مسودة', en: 'Draft' },
  { v: 'pending', ar: 'بانتظار الاعتماد', en: 'Pending approval' },
  { v: 'posted', ar: 'مرحّلة', en: 'Posted' },
  { v: 'paid', ar: 'مدفوعة', en: 'Paid' },
]

module.exports = { F, baseAccounts, COUNTRIES, PLANS, DOC_STATUS }
