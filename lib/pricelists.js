'use strict'
// Price lists the way Odoo does them: named lists with dated rules (all items,
// a category, a product or a variant), a minimum quantity, and a price that is
// a discount, a fixed price or a formula over the sale price — plus customer
// segments that decide which list a customer's quotations start from.
const { esc, card, badge, icon } = require('./ui')
const { money, fmtDate } = require('./i18n')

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

const APPLY_ON = [
  { v: 'all', ar: 'كل الأصناف', en: 'All products' },
  { v: 'category', ar: 'تصنيف', en: 'Category' },
  { v: 'product', ar: 'صنف معين', en: 'Specific product' },
  { v: 'variant', ar: 'متغير', en: 'Variant' },
]

const PRICE_TYPE = [
  { v: 'discount', ar: 'نسبة خصم %', en: 'Discount %' },
  { v: 'fixed', ar: 'سعر ثابت', en: 'Fixed price' },
  { v: 'formula', ar: 'معادلة على سعر البيع', en: 'Formula on sale price' },
]

function labelOf(list, v, lang) {
  const x = list.find((i) => i.v === v)
  return x ? (lang === 'en' ? x.en : x.ar) : v
}

// ── the model ─────────────────────────────────────────────────────────
function ensureLists(tenant) {
  const c = tenant.collections
  c.price_lists = c.price_lists || []
  c.customer_segments = c.customer_segments || []
  if (c.price_lists.length) return c.price_lists
  // start from the lists the sales settings already carry, so nothing a tenant
  // configured before this screen existed is lost
  const SAL = require('./sales')
  const s = SAL.salesSettings(tenant)
  c.price_lists = (s.pricelists || []).map((p) => ({
    id: p.id,
    name: p.name,
    en: p.en || p.name,
    currency: tenant.currency,
    customer_id: '',
    date_from: '',
    date_to: '',
    active: true,
    rules: [
      {
        id: uid('rule'),
        apply_on: 'all',
        target_id: '',
        min_qty: 0,
        price_type: Number(p.discount_pct || 0) > 0 ? 'discount' : 'discount',
        value: Number(p.discount_pct || 0),
        date_from: '',
        date_to: '',
      },
    ],
  }))
  try {
    require('./provision').save(tenant)
  } catch (e) {
    /* seeding is best effort */
  }
  return c.price_lists
}

function listOf(tenant, id) {
  return (tenant.collections.price_lists || []).find((p) => p.id === id) || null
}

function segmentOf(tenant, id) {
  return (tenant.collections.customer_segments || []).find((s) => s.id === id) || null
}

function customerOf(tenant, id) {
  return (tenant.collections.customers || []).find((c) => c.id === id) || null
}

// which list a customer's quotations should start from
function listForCustomer(tenant, customerId) {
  const lists = tenant.collections.price_lists || []
  const seg = (tenant.collections.customer_segments || []).find((s) => (s.customer_ids || []).includes(customerId))
  if (seg && seg.pricelist_id && listOf(tenant, seg.pricelist_id)) return listOf(tenant, seg.pricelist_id)
  const cust = customerOf(tenant, customerId)
  if (cust && cust.pricelist_id && listOf(tenant, cust.pricelist_id)) return listOf(tenant, cust.pricelist_id)
  const own = lists.find((l) => l.customer_id === customerId)
  if (own) return own
  return lists.find((l) => l.active !== false) || lists[0] || null
}

// ── the maths: pick the best rule, then price the line ────────────────
function inWindow(rule, date) {
  const d = date || today()
  if (rule.date_from && d < rule.date_from) return false
  if (rule.date_to && d > rule.date_to) return false
  return true
}

function matches(tenant, rule, product, qty, date, variantId) {
  if (!inWindow(rule, date)) return false
  if (Number(rule.min_qty || 0) > Number(qty || 0)) return false
  const p = product || {}
  if (rule.apply_on === 'product') return rule.target_id && rule.target_id === p.id
  // a variant rule hits only the line that picked that variant
  if (rule.apply_on === 'variant') return !!variantId && rule.target_id === variantId
  if (rule.apply_on === 'category') return rule.target_id && rule.target_id === p.group_id
  return true
}

const SPECIFICITY = { variant: 4, product: 3, category: 2, all: 1 }

function bestRule(tenant, list, product, qty, date, variantId) {
  if (!list) return null
  const hits = (list.rules || []).filter((r) => matches(tenant, r, product, qty, date, variantId))
  hits.sort((a, b) => {
    const sp = (SPECIFICITY[b.apply_on] || 0) - (SPECIFICITY[a.apply_on] || 0)
    if (sp) return sp
    return Number(b.min_qty || 0) - Number(a.min_qty || 0)
  })
  return hits[0] || null
}

// A small arithmetic evaluator for formula rules: numbers, price, cost,
// + - * / and parentheses. Anything else is rejected rather than guessed.
function evalFormula(expr, vars) {
  const src = String(expr || '')
  if (!/^[0-9pricecost+\-*/().\s]+$/.test(src)) return null
  let i = 0
  const s = src.replace(/\s+/g, '')
  function peek() {
    return s[i]
  }
  function number() {
    let start = i
    while (i < s.length && /[0-9.]/.test(s[i])) i++
    if (start === i) {
      const rest = s.slice(i)
      const key = ['price', 'cost'].find((k) => rest.startsWith(k))
      if (!key) throw new Error('bad')
      i += key.length
      return Number(vars[key] || 0)
    }
    return Number(s.slice(start, i))
  }
  function factor() {
    if (peek() === '(') {
      i++
      const v = exprParse()
      if (peek() !== ')') throw new Error('bad')
      i++
      return v
    }
    if (peek() === '-') {
      i++
      return -factor()
    }
    return number()
  }
  function term() {
    let v = factor()
    while (peek() === '*' || peek() === '/') {
      const op = s[i++]
      const r = factor()
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  function exprParse() {
    let v = term()
    while (peek() === '+' || peek() === '-') {
      const op = s[i++]
      const r = term()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  try {
    const v = exprParse()
    if (i !== s.length) return null
    return Number.isFinite(v) ? v : null
  } catch (e) {
    return null
  }
}

// unit price for a product in a list at a quantity and date
function priceFor(tenant, list, product, qty, date, variantId) {
  const base = Number((product && product.price) || 0)
  const rule = bestRule(tenant, list, product, qty, date, variantId)
  if (!rule) return { price: r2(base), rule: null }
  const value = Number(rule.value || 0)
  let price = base
  if (rule.price_type === 'discount') price = base * (1 - value / 100)
  else if (rule.price_type === 'fixed') price = value
  else if (rule.price_type === 'formula') {
    const v = evalFormula(rule.value, { price: base, cost: Number((product && product.cost) || 0) })
    price = v == null ? base : v
  }
  return { price: r2(Math.max(0, price)), rule }
}

// ── the screen: every list, its rules, and the segments, on one page ──
function listPage(ctx, params) {
  const { tenant, lang } = ctx
  ensureLists(tenant)
  const slug = tenant.slug
  const cur = tenant.currency
  const p = params || {}
  const lists = tenant.collections.price_lists || []
  const segs = tenant.collections.customer_segments || []
  const customers = tenant.collections.customers || []
  const groups = tenant.collections.item_groups || []
  const products = tenant.collections.products || []
  const sizes = tenant.collections.product_sizes || []

  const optionsFor = (rule) => {
    if (rule.apply_on === 'category') return groups.map((g) => ({ id: g.id, label: g.name || g.en || '' }))
    if (rule.apply_on === 'product') return products.map((x) => ({ id: x.id, label: (x.code ? x.code + ' · ' : '') + (x.name || x.en || '') }))
    if (rule.apply_on === 'variant') return sizes.map((x) => ({ id: x.id, label: (x.name || x.en || '') + (x.product_id ? ' · ' + ((products.find((q) => q.id === x.product_id) || {}).name || '') : '') }))
    return []
  }

  const ruleRow = (list, rule, idx) => {
    const opts = optionsFor(rule)
    return `<tr>
      <td>
        <form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" class="rule-form">
          <input type="hidden" name="rule_id" value="${esc(rule.id)}"/>
          <select name="apply_on" onchange="this.form.submit()">${APPLY_ON.map((a) => `<option value="${a.v}"${rule.apply_on === a.v ? ' selected' : ''}>${esc(lang === 'en' ? a.en : a.ar)}</option>`).join('')}</select>
          ${rule.apply_on === 'all' ? '' : `<select name="target_id"><option value="">${esc(L(lang, '— اختر —', '— pick —'))}</option>
            ${opts.map((o) => `<option value="${esc(o.id)}"${rule.target_id === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`}
          <input class="num-in" type="number" step="any" name="min_qty" value="${esc(rule.min_qty || 0)}" title="${esc(L(lang, 'أقل كمية', 'Min qty'))}"/>
          <select name="price_type">${PRICE_TYPE.map((t) => `<option value="${t.v}"${rule.price_type === t.v ? ' selected' : ''}>${esc(lang === 'en' ? t.en : t.ar)}</option>`).join('')}</select>
          <input class="num-in" name="value" value="${esc(rule.value)}" title="${esc(L(lang, 'القيمة', 'Value'))}"/>
          <input type="date" name="date_from" value="${esc(rule.date_from || '')}"/>
          <input type="date" name="date_to" value="${esc(rule.date_to || '')}"/>
          <button class="ghost-btn" type="submit">${esc(L(lang, 'حفظ', 'Save'))}</button>
        </form>
      </td>
      <td class="end"><button class="ghost-btn" type="submit" form="del-${esc(rule.id)}">✕</button>
        <form id="del-${esc(rule.id)}" method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" style="display:none">
          <input type="hidden" name="rule_id" value="${esc(rule.id)}"/><input type="hidden" name="remove" value="1"/></form>
      </td>
    </tr>`
  }

  const listCard = (list) => {
    const scope = list.customer_id ? (customerOf(tenant, list.customer_id) || {}).name || '' : L(lang, 'كل العملاء', 'All customers')
    const rules = (list.rules || []).map((r, i) => ruleRow(list, r, i)).join('')
    return `<div class="card" style="margin-bottom:14px">
      <div class="card-head" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <h2 style="margin:0"><a href="/t/${slug}/pricelists/${esc(list.id)}">${esc(lang === 'en' && list.en ? list.en : list.name)}</a></h2>
        <span class="chip">${esc(list.currency || cur)}</span>
        <span class="chip">${esc(scope)}</span>
        <span class="chip">${(list.rules || []).length} ${esc(L(lang, 'قاعدة', 'rules'))}</span>
        ${list.active === false ? badge(L(lang, 'موقوفة', 'Archived'), 'gray') : badge(L(lang, 'فعّالة', 'Active'), 'ok')}
        <span class="muted" style="font-size:12px">${esc(list.date_from || '—')} → ${esc(list.date_to || '—')}</span>
        <a class="ghost-btn" style="margin-inline-start:auto" href="/t/${slug}/pricelists/${esc(list.id)}">${esc(L(lang, 'فتح القايمة', 'Open list'))}</a>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'القاعدة (يُطبَّق على · أقل كمية · نوع السعر · القيمة · من · إلى)', 'Rule (applies to · min qty · price type · value · from · to)'))}</th><th></th>
        </tr></thead>
        <tbody>${rules || `<tr><td colspan="2" class="muted">${esc(L(lang, 'مفيش قواعد — أضف قاعدة تحت', 'No rules yet — add one below'))}</td></tr>`}</tbody>
      </table></div>
      <div class="card-body">
        <form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" class="rule-form">
          <span class="muted">${esc(L(lang, 'قاعدة جديدة', 'New rule'))}:</span>
          <select name="apply_on">${APPLY_ON.map((a) => `<option value="${a.v}">${esc(lang === 'en' ? a.en : a.ar)}</option>`).join('')}</select>
          <select name="target_id"><option value="">${esc(L(lang, '— الهدف —', '— target —'))}</option>
            ${products.map((x) => `<option value="${esc(x.id)}">${esc((x.code ? x.code + ' · ' : '') + (x.name || x.en || ''))}</option>`).join('')}
            ${groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name || g.en || '')}</option>`).join('')}
          </select>
          <input class="num-in" type="number" step="any" name="min_qty" value="0" title="${esc(L(lang, 'أقل كمية', 'Min qty'))}"/>
          <select name="price_type">${PRICE_TYPE.map((t) => `<option value="${t.v}">${esc(lang === 'en' ? t.en : t.ar)}</option>`).join('')}</select>
          <input class="num-in" name="value" value="0" title="${esc(L(lang, 'القيمة', 'Value'))}"/>
          <input type="date" name="date_from" value=""/>
          <input type="date" name="date_to" value=""/>
          <button class="btn btn-sm" type="submit">${icon('plus')} ${esc(L(lang, 'إضافة قاعدة', 'Add rule'))}</button>
        </form>
      </div>
    </div>`
  }

  const segCard = (seg) => {
    const members = (seg.customer_ids || []).map((id) => (customerOf(tenant, id) || {}).name).filter(Boolean)
    const pl = listOf(tenant, seg.pricelist_id)
    return `<div class="card" style="margin-bottom:12px"><div class="card-body" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <b><a href="/t/${slug}/segments/${esc(seg.id)}">${esc(seg.name)}</a></b>
      <span class="chip">${members.length} ${esc(L(lang, 'عميل', 'customers'))}</span>
      <span class="chip">${esc(pl ? (lang === 'en' && pl.en ? pl.en : pl.name) : L(lang, 'بدون قايمة', 'No list'))}</span>
      <span class="muted" style="font-size:12px">${esc(members.slice(0, 4).join(' · '))}</span>
      <a class="ghost-btn" style="margin-inline-start:auto" href="/t/${slug}/segments/${esc(seg.id)}">${esc(L(lang, 'فتح الشريحة', 'Open segment'))}</a>
    </div></div>`
  }

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'قوايم الأسعار', 'Price lists'))}</h2>
      <div class="lead">${lists.length} ${esc(L(lang, 'قايمة', 'lists'))} · ${segs.length} ${esc(L(lang, 'شريحة عملاء', 'customer segments'))} · ${esc(L(lang, 'القواعد هي اللي بتحسب سعر الوحدة في عروض الأسعار', 'The rules are what price a quotation line'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${slug}/pricelists/template">${esc(L(lang, 'تنزيل تمبلت', 'Download template'))}</a>
      <a class="ghost-btn" href="/t/${slug}/pricelists/export">${esc(L(lang, 'تصدير Excel', 'Export Excel'))}</a>
      <a class="btn" href="/t/${slug}/pricelists/import">${esc(L(lang, 'رفع Excel', 'Upload Excel'))}</a>
    </div>
  </div>
  ${p.flash ? `<div class="flash flash-ok">${esc(p.flash)}</div>` : ''}
  ${p.err ? `<div class="flash flash-err">${esc(p.err)}</div>` : ''}
  <form method="post" action="/t/${slug}/pricelists/new" class="card" style="margin-bottom:16px"><div class="card-body" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
    <div class="field" style="margin:0"><label>${esc(L(lang, 'قايمة جديدة', 'New price list'))}</label><input name="name" placeholder="${esc(L(lang, 'اسم القايمة', 'List name'))}" required/></div>
    <div class="field" style="margin:0"><label>${esc(L(lang, 'العملة', 'Currency'))}</label>
      <select name="currency">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD'].map((c) => `<option${c === cur ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
    <div class="field" style="margin:0"><label>${esc(L(lang, 'مخصصة لعميل', 'For one customer'))}</label>
      <select name="customer_id"><option value="">${esc(L(lang, 'كل العملاء', 'All customers'))}</option>
        ${customers.map((c) => `<option value="${esc(c.id)}">${esc(c.name || '')}</option>`).join('')}</select></div>
    <button class="btn" type="submit">${icon('plus')} ${esc(L(lang, 'إضافة قايمة', 'Add list'))}</button>
  </div></form>
  ${lists.map(listCard).join('')}
  <div class="page-head" style="margin-top:20px"><div><h2 style="font-size:18px">${esc(L(lang, 'شرائح العملاء', 'Customer segments'))}</h2>
    <div class="lead">${esc(L(lang, 'الشريحة بتربط مجموعة عملاء بقايمة أسعار، والقايمة دي بتيجي لوحدها في عرض السعر', 'A segment links a group of customers to a price list, and that list loads by itself in their quotations'))}</div></div></div>
  ${segs.map(segCard).join('') || `<div class="empty">${esc(L(lang, 'مفيش شرائح بعد', 'No segments yet'))}</div>`}
  <form method="post" action="/t/${slug}/segments/new" class="card" style="margin-top:12px"><div class="card-body" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
    <div class="field" style="margin:0"><label>${esc(L(lang, 'شريحة جديدة', 'New segment'))}</label><input name="name" placeholder="${esc(L(lang, 'اسم الشريحة', 'Segment name'))}" required/></div>
    <div class="field" style="margin:0"><label>${esc(L(lang, 'القايمة المرتبطة', 'Linked price list'))}</label>
      <select name="pricelist_id">${lists.map((l) => `<option value="${esc(l.id)}">${esc(lang === 'en' && l.en ? l.en : l.name)}</option>`).join('')}</select></div>
    <button class="btn" type="submit">${icon('plus')} ${esc(L(lang, 'إضافة شريحة', 'Add segment'))}</button>
  </div></form>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'قوايم الأسعار', 'Price lists'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'قوايم الأسعار', 'Price lists') },
    ],
  })
}

// ── one list: its own page with the header fields and all its rules ───
function formPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  ensureLists(tenant)
  const o = opts || {}
  const slug = tenant.slug
  const list = listOf(tenant, id)
  if (!list) return null
  const cur = tenant.currency
  const customers = tenant.collections.customers || []
  const groups = tenant.collections.item_groups || []
  const products = tenant.collections.products || []
  const sizes = tenant.collections.product_sizes || []
  const segs = (tenant.collections.customer_segments || []).filter((s) => s.pricelist_id === list.id)

  const targetOpts = (rule) => {
    if (rule.apply_on === 'category') return groups.map((g) => ({ id: g.id, label: g.name || g.en || '' }))
    if (rule.apply_on === 'product') return products.map((x) => ({ id: x.id, label: (x.code ? x.code + ' · ' : '') + (x.name || x.en || '') }))
    if (rule.apply_on === 'variant') return sizes.map((x) => ({ id: x.id, label: x.name || x.en || '' }))
    return []
  }

  const ruleRows = (list.rules || [])
    .map((rule) => {
      const opts2 = targetOpts(rule)
      const sample = products[0] ? priceFor(tenant, { rules: [rule] }, products[0], Math.max(1, Number(rule.min_qty || 1))) : null
      return `<tr>
      <td><form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" class="rule-form">
        <input type="hidden" name="rule_id" value="${esc(rule.id)}"/>
        <select name="apply_on">${APPLY_ON.map((a) => `<option value="${a.v}"${rule.apply_on === a.v ? ' selected' : ''}>${esc(lang === 'en' ? a.en : a.ar)}</option>`).join('')}</select>
        <select name="target_id"><option value="">${esc(L(lang, '— الهدف —', '— target —'))}</option>
          ${opts2.map((x) => `<option value="${esc(x.id)}"${rule.target_id === x.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
        <input class="num-in" type="number" step="any" name="min_qty" value="${esc(rule.min_qty || 0)}"/>
        <select name="price_type">${PRICE_TYPE.map((t) => `<option value="${t.v}"${rule.price_type === t.v ? ' selected' : ''}>${esc(lang === 'en' ? t.en : t.ar)}</option>`).join('')}</select>
        <input class="num-in" name="value" value="${esc(rule.value)}"/>
        <input type="date" name="date_from" value="${esc(rule.date_from || '')}"/>
        <input type="date" name="date_to" value="${esc(rule.date_to || '')}"/>
        <button class="ghost-btn" type="submit">${esc(L(lang, 'حفظ', 'Save'))}</button>
      </form></td>
      <td class="end muted">${esc(sample ? money(sample.price, cur, lang) : '—')}</td>
      <td class="end"><form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" style="margin:0">
        <input type="hidden" name="rule_id" value="${esc(rule.id)}"/><input type="hidden" name="remove" value="1"/>
        <button class="ghost-btn" type="submit">✕</button></form></td>
    </tr>`
    })
    .join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(lang === 'en' && list.en ? list.en : list.name)}</h2>
      <div class="lead">${esc(L(lang, 'قايمة أسعار', 'Price list'))} · ${esc(list.currency || cur)} · ${(list.rules || []).length} ${esc(L(lang, 'قاعدة', 'rules'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/pricelists">${esc(L(lang, 'كل القوايم', 'All lists'))}</a></div>
  </div>
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  <form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions"><button class="btn" type="submit">${esc(L(lang, 'حفظ', 'Save'))}</button></div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'الاسم', 'Name'))}</label><input name="name" value="${esc(list.name)}" required/></div>
        <div class="field"><label>${esc(L(lang, 'العملة', 'Currency'))}</label>
          <select name="currency">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD'].map((c) => `<option${(list.currency || cur) === c ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'مخصصة لعميل', 'For one customer'))}</label>
          <select name="customer_id"><option value="">${esc(L(lang, 'كل العملاء', 'All customers'))}</option>
            ${customers.map((c) => `<option value="${esc(c.id)}"${list.customer_id === c.id ? ' selected' : ''}>${esc(c.name || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'فعّالة من', 'Valid from'))}</label><input type="date" name="date_from" value="${esc(list.date_from || '')}"/></div>
        <div class="field"><label>${esc(L(lang, 'إلى', 'To'))}</label><input type="date" name="date_to" value="${esc(list.date_to || '')}"/></div>
        <div class="field"><label>${esc(L(lang, 'الحالة', 'Status'))}</label>
          <select name="active"><option value="1"${list.active !== false ? ' selected' : ''}>${esc(L(lang, 'فعّالة', 'Active'))}</option>
          <option value="0"${list.active === false ? ' selected' : ''}>${esc(L(lang, 'موقوفة', 'Archived'))}</option></select></div>
      </div>
    </div></div>
  </form>
  <div class="card" style="margin-top:14px">
    <div class="card-head"><h2>${esc(L(lang, 'قواعد القايمة', 'Price rules'))}</h2></div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>${esc(L(lang, 'القاعدة', 'Rule'))}</th><th class="end">${esc(L(lang, 'سعر مثال', 'Example price'))}</th><th></th></tr></thead>
      <tbody>${ruleRows || `<tr><td colspan="3" class="muted">${esc(L(lang, 'مفيش قواعد بعد', 'No rules yet'))}</td></tr>`}</tbody>
    </table></div>
    <div class="card-body">
      <form method="post" action="/t/${slug}/pricelists/${esc(list.id)}/rule" class="rule-form">
        <select name="apply_on">${APPLY_ON.map((a) => `<option value="${a.v}">${esc(lang === 'en' ? a.en : a.ar)}</option>`).join('')}</select>
        <select name="target_id"><option value="">${esc(L(lang, '— الهدف —', '— target —'))}</option>
          ${products.map((x) => `<option value="${esc(x.id)}">${esc((x.code ? x.code + ' · ' : '') + (x.name || x.en || ''))}</option>`).join('')}</select>
        <input class="num-in" type="number" step="any" name="min_qty" value="0"/>
        <select name="price_type">${PRICE_TYPE.map((t) => `<option value="${t.v}">${esc(lang === 'en' ? t.en : t.ar)}</option>`).join('')}</select>
        <input class="num-in" name="value" value="0"/>
        <input type="date" name="date_from"/><input type="date" name="date_to"/>
        <button class="btn btn-sm" type="submit">${icon('plus')} ${esc(L(lang, 'إضافة قاعدة', 'Add rule'))}</button>
      </form>
    </div>
  </div>
  ${segs.length ? `<div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'شرائح مربوطة بالقايمة', 'Segments on this list'))}</h2></div>
    <div class="card-body">${segs.map((s) => `<a class="chip" href="/t/${slug}/segments/${esc(s.id)}">${esc(s.name)} · ${(s.customer_ids || []).length}</a>`).join(' ')}</div></div>` : ''}`

  return require('./pages-tenant').tenantPage(ctx, {
    title: (list.name || '') + ' · ' + L(lang, 'قايمة أسعار', 'Price list'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'قوايم الأسعار', 'Price lists'), href: '/t/' + slug + '/pricelists' },
      { label: list.name || '' },
    ],
  })
}

// ── one segment: its members and the list it points at ────────────────
function segmentPage(ctx, id, opts) {
  const { tenant, lang } = ctx
  ensureLists(tenant)
  const o = opts || {}
  const slug = tenant.slug
  const seg = segmentOf(tenant, id)
  if (!seg) return null
  const lists = tenant.collections.price_lists || []
  const all = tenant.collections.customers || []
  const q = String(o.q || '').trim().toLowerCase()
  const shown = all.filter((c) => !q || String(c.name || '').toLowerCase().indexOf(q) !== -1)
  const members = (seg.customer_ids || []).map((cid) => customerOf(tenant, cid)).filter(Boolean)
  const pl = listOf(tenant, seg.pricelist_id)

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(seg.name)}</h2>
      <div class="lead">${esc(L(lang, 'شريحة عملاء', 'Customer segment'))} · ${members.length} ${esc(L(lang, 'عميل', 'customers'))} · ${esc(pl ? (lang === 'en' && pl.en ? pl.en : pl.name) : L(lang, 'بدون قايمة', 'No list'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${slug}/pricelists">${esc(L(lang, 'قوايم الأسعار', 'Price lists'))}</a></div>
  </div>
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  <form method="post" action="/t/${slug}/segments/${esc(seg.id)}/save">
    <div class="card"><div class="card-body">
      <div class="doc-actions"><button class="btn" type="submit">${esc(L(lang, 'حفظ الشريحة', 'Save segment'))}</button></div>
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'اسم الشريحة', 'Segment name'))}</label><input name="name" value="${esc(seg.name)}" required/></div>
        <div class="field"><label>${esc(L(lang, 'القايمة المرتبطة', 'Linked price list'))}</label>
          <select name="pricelist_id">${lists.map((l) => `<option value="${esc(l.id)}"${seg.pricelist_id === l.id ? ' selected' : ''}>${esc(lang === 'en' && l.en ? l.en : l.name)}</option>`).join('')}</select></div>
      </div>
    </div></div>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>${esc(L(lang, 'أعضاء الشريحة', 'Segment members'))}</h2></div>
      <div class="card-body">
        <p class="muted">${esc(L(lang, 'العميل الواحد بيكون في شريحة واحدة بس — لو اخترته هنا وهو في شريحة تانية، هينتقل بتحذير.', 'A customer sits in one segment only — picking them here moves them over with a warning.'))}</p>
        ${members.length ? members.map((m) => `<span class="chip">${esc(m.name || '')}</span>`).join(' ') : `<div class="empty">${esc(L(lang, 'مفيش عملاء بعد', 'No customers yet'))}</div>`}
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>${esc(L(lang, 'اختار العملاء', 'Pick customers'))}</h2></div>
      <div class="card-body">
        <form method="get" action="/t/${slug}/segments/${esc(seg.id)}" class="listbar" style="margin-bottom:10px">
          <input class="search-input" type="search" name="q" value="${esc(o.q || '')}" placeholder="${esc(L(lang, 'بحث في العملاء', 'Search customers'))}"/>
          <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
        </form>
        <form method="post" action="/t/${slug}/segments/${esc(seg.id)}/members">
          <div class="table-wrap"><table class="table">
            <thead><tr><th></th><th>${esc(L(lang, 'العميل', 'Customer'))}</th><th>${esc(L(lang, 'الشريحة الحالية', 'Current segment'))}</th></tr></thead>
            <tbody>${shown.map((c) => {
              const on = (seg.customer_ids || []).includes(c.id)
              const other = (tenant.collections.customer_segments || []).find((s) => s.id !== seg.id && (s.customer_ids || []).includes(c.id))
              return `<tr><td><input type="checkbox" name="customer" value="${esc(c.id)}"${on ? ' checked' : ''}/></td>
                <td>${esc(c.name || '')}</td>
                <td>${other ? `<span class="muted">${esc(other.name)}</span>` : '<span class="muted">—</span>'}</td></tr>`
            }).join('')}</tbody>
          </table></div>
          <div class="doc-actions" style="margin-top:12px"><button class="btn" type="submit">${esc(L(lang, 'حفظ الأعضاء', 'Save members'))}</button></div>
        </form>
      </div>
    </div>
  </form>`

  return require('./pages-tenant').tenantPage(ctx, {
    title: seg.name + ' · ' + L(lang, 'شريحة عملاء', 'Segment'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'قوايم الأسعار', 'Price lists'), href: '/t/' + slug + '/pricelists' },
      { label: seg.name },
    ],
  })
}

// ── writes ────────────────────────────────────────────────────────────
function createList(tenant, body) {
  ensureLists(tenant)
  const list = {
    id: uid('pl'),
    name: String(body.name || '').trim() || 'قائمة أسعار',
    en: String(body.name || '').trim(),
    currency: body.currency || tenant.currency,
    customer_id: body.customer_id || '',
    date_from: '',
    date_to: '',
    active: true,
    rules: [],
  }
  tenant.collections.price_lists.push(list)
  return list
}

function saveList(tenant, id, body) {
  const list = listOf(tenant, id)
  if (!list) return null
  list.name = String(body.name || list.name).trim()
  list.currency = body.currency || list.currency
  list.customer_id = body.customer_id || ''
  list.date_from = body.date_from || ''
  list.date_to = body.date_to || ''
  list.active = String(body.active) !== '0'
  return list
}

function saveRule(tenant, listId, body) {
  const list = listOf(tenant, listId)
  if (!list) return null
  if (body.remove) {
    list.rules = (list.rules || []).filter((r) => r.id !== body.rule_id)
    return list
  }
  const data = {
    apply_on: APPLY_ON.some((a) => a.v === body.apply_on) ? body.apply_on : 'all',
    target_id: body.target_id || '',
    min_qty: Number(body.min_qty || 0),
    price_type: PRICE_TYPE.some((t) => t.v === body.price_type) ? body.price_type : 'discount',
    value: body.value,
    date_from: body.date_from || '',
    date_to: body.date_to || '',
  }
  if (data.price_type === 'formula') {
    const test = evalFormula(data.value, { price: 100, cost: 60 })
    if (test == null) return { error: 'معادلة غير صحيحة — استخدم price و cost وأرقام وعمليات حسابية فقط' }
  }
  let rule = (list.rules || []).find((r) => r.id === body.rule_id)
  if (!rule) {
    rule = Object.assign({ id: uid('rule') }, data)
    list.rules = list.rules || []
    list.rules.push(rule)
  } else {
    Object.assign(rule, data)
  }
  return { list, rule }
}

function createSegment(tenant, body) {
  ensureLists(tenant)
  const seg = {
    id: uid('seg'),
    name: String(body.name || '').trim() || 'شريحة عملاء',
    pricelist_id: body.pricelist_id || ((tenant.collections.price_lists || [])[0] || {}).id || '',
    customer_ids: [],
  }
  tenant.collections.customer_segments.push(seg)
  return seg
}

function saveSegment(tenant, id, body) {
  const seg = segmentOf(tenant, id)
  if (!seg) return null
  seg.name = String(body.name || seg.name).trim()
  seg.pricelist_id = body.pricelist_id || seg.pricelist_id
  return seg
}

// membership: a customer lives in one segment, so taking one here moves them
// out of wherever they were, and the screen says who moved.
function saveMembers(tenant, id, body) {
  const seg = segmentOf(tenant, id)
  if (!seg) return { moved: [] }
  const picked = [].concat(body.customer || []).filter(Boolean)
  const moved = []
  for (const other of tenant.collections.customer_segments || []) {
    if (other.id === seg.id) continue
    const keep = []
    for (const cid of other.customer_ids || []) {
      if (picked.includes(cid)) {
        const c = customerOf(tenant, cid)
        moved.push({ name: (c && c.name) || cid, from: other.name })
      } else keep.push(cid)
    }
    other.customer_ids = keep
  }
  seg.customer_ids = picked
  return { moved }
}

// ── Excel: the template you fill in, and the export of what is there ──
const TPL_HEAD = ['اسم القايمة', 'الصنف/التصنيف', 'أقل كمية', 'نوع السعر', 'القيمة', 'من تاريخ', 'إلى تاريخ']
const TPL_HEAD_EN = ['Price list', 'Product / category', 'Min qty', 'Price type', 'Value', 'From', 'To']

function excelTemplate(lang) {
  const head = lang === 'en' ? TPL_HEAD_EN : TPL_HEAD
  return {
    title: lang === 'en' ? 'Price lists template' : 'تمبلت قوايم الأسعار',
    rows: [head, ['قائمة الجملة', 'كل الأصناف', 0, 'نسبة خصم %', 10, '', '']],
  }
}

function excelExport(tenant, lang) {
  const head = lang === 'en' ? TPL_HEAD_EN : TPL_HEAD
  const rows = [head]
  const products = tenant.collections.products || []
  const groups = tenant.collections.item_groups || []
  for (const list of tenant.collections.price_lists || []) {
    for (const r of list.rules || []) {
      let target = lang === 'en' ? 'All products' : 'كل الأصناف'
      if (r.apply_on === 'product' || r.apply_on === 'variant') {
        const pr = products.find((x) => x.id === r.target_id)
        target = pr ? pr.name || pr.en || '' : r.target_id
      } else if (r.apply_on === 'category') {
        const g = groups.find((x) => x.id === r.target_id)
        target = g ? g.name || g.en || '' : r.target_id
      }
      rows.push([list.name, target, Number(r.min_qty || 0), labelOf(PRICE_TYPE, r.price_type, lang), r.value, r.date_from || '', r.date_to || ''])
    }
  }
  return { title: lang === 'en' ? 'Price lists' : 'قوايم الأسعار', rows }
}

// ── Excel import: read, preview, then apply ───────────────────────────
const uploads = new Map()

function newUpload(file) {
  const CI = require('./chart-import')
  const table = CI.parseSheet(file)
  const id = uid('plup')
  uploads.set(id, { id, filename: (file && file.filename) || '', headers: table.headers, rows: table.rows, at: Date.now() })
  return uploads.get(id)
}

function getUpload(id) {
  return uploads.get(id) || null
}

function normDate(v) {
  const s = String(v || '').trim()
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const parts = s.split('/')
    return parts[2] + '-' + String(parts[1]).padStart(2, '0') + '-' + String(parts[0]).padStart(2, '0')
  }
  const n = Number(s)
  if (Number.isFinite(n) && n > 20000 && n < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000)
    return dt.toISOString().slice(0, 10)
  }
  return ''
}

function priceTypeOf(v) {
  const s = String(v || '').trim().toLowerCase()
  if (/ثابت|fixed/.test(s)) return 'fixed'
  if (/معادل|formula/.test(s)) return 'formula'
  if (/خصم|discount|%|نسبة/.test(s)) return 'discount'
  return ''
}

function pick(row, names) {
  for (const n of names) {
    for (const k of Object.keys(row)) if (String(k).trim() === n) return row[k]
  }
  for (const n of names) {
    for (const k of Object.keys(row)) if (String(k).indexOf(n) !== -1) return row[k]
  }
  return ''
}

// every row is checked before anything is written, and each problem says why
function previewImport(tenant, up) {
  const products = tenant.collections.products || []
  const groups = tenant.collections.item_groups || []
  const out = { total: 0, ok: [], bad: [], lists: [] }
  for (const row of (up && up.rows) || []) {
    const listName = String(pick(row, ['اسم القايمة', 'Price list', 'القايمة']) || '').trim()
    const targetRaw = String(pick(row, ['الصنف/التصنيف', 'الصنف', 'التصنيف', 'Product / category', 'Product']) || '').trim()
    const minQty = String(pick(row, ['أقل كمية', 'Min qty', 'الكمية']) || '0').trim()
    const typeRaw = String(pick(row, ['نوع السعر', 'Price type']) || '').trim()
    const value = String(pick(row, ['القيمة', 'Value', 'قيمة الخصم']) || '').trim()
    const from = normDate(pick(row, ['من تاريخ', 'From']))
    const to = normDate(pick(row, ['إلى تاريخ', 'To']))
    if (!listName && !targetRaw && !value) continue
    out.total++
    const problems = []
    if (!listName) problems.push('اسم القايمة ناقص')
    const type = priceTypeOf(typeRaw)
    if (!type) problems.push('نوع السعر غير معروف')
    if (type === 'formula') {
      if (evalFormula(value, { price: 100, cost: 60 }) == null) problems.push('المعادلة غير صحيحة')
    } else if (!Number.isFinite(Number(value))) problems.push('القيمة مش رقم')
    let applyOn = 'all'
    let targetId = ''
    const targetLabel = targetRaw || 'كل الأصناف'
    if (targetRaw && !/^(كل الأصناف|كل|All products|all)$/i.test(targetRaw)) {
      const prod = products.find((x) => String(x.name || x.en || '').trim() === targetRaw) || products.find((x) => String(x.name || x.en || '').includes(targetRaw))
      const grp = groups.find((x) => String(x.name || x.en || '').trim() === targetRaw) || groups.find((x) => String(x.name || x.en || '').includes(targetRaw))
      if (prod) {
        applyOn = 'product'
        targetId = prod.id
      } else if (grp) {
        applyOn = 'category'
        targetId = grp.id
      } else problems.push('الصنف/التصنيف «' + targetRaw + '» مش موجود في النشاط')
    }
    if (!Number.isFinite(Number(minQty))) problems.push('أقل كمية مش رقم')
    const item = { listName, applyOn, targetId, targetLabel, min_qty: Number(minQty || 0), price_type: type, value, date_from: from, date_to: to }
    if (problems.length) out.bad.push({ row: item, problems })
    else out.ok.push(item)
  }
  out.lists = Array.from(new Set(out.ok.map((i) => i.listName)))
  return out
}

function applyImport(tenant, up) {
  ensureLists(tenant)
  const pre = previewImport(tenant, up)
  let listsAdded = 0
  let rulesAdded = 0
  for (const item of pre.ok) {
    let list = (tenant.collections.price_lists || []).find((l) => String(l.name).trim() === item.listName)
    if (!list) {
      list = { id: uid('pl'), name: item.listName, en: item.listName, currency: tenant.currency, customer_id: '', date_from: '', date_to: '', active: true, rules: [] }
      tenant.collections.price_lists.push(list)
      listsAdded++
    }
    list.rules = list.rules || []
    list.rules.push({
      id: uid('rule'),
      apply_on: item.applyOn,
      target_id: item.targetId,
      min_qty: item.min_qty,
      price_type: item.price_type,
      value: item.value,
      date_from: item.date_from,
      date_to: item.date_to,
    })
    rulesAdded++
  }
  return { pre, listsAdded, rulesAdded }
}

function importPage(ctx, up, opts) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const o = opts || {}
  const pre = up ? previewImport(tenant, up) : null
  const head = ['اسم القايمة', 'الصنف/التصنيف', 'أقل كمية', 'نوع السعر', 'القيمة', 'من تاريخ', 'إلى تاريخ']
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'رفع قوايم الأسعار من Excel', 'Upload price lists from Excel'))}</h2>
      <div class="lead">${esc(L(lang, 'نزّل التمبلت، املا الصفوف، ارفع الملف — بنعرض معاينة قبل ما نطبّق', 'Download the template, fill the rows, upload it — you see a preview before anything is applied'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${slug}/pricelists/template">${esc(L(lang, 'تنزيل تمبلت', 'Download template'))}</a>
      <a class="ghost-btn" href="/t/${slug}/pricelists">${esc(L(lang, 'قوايم الأسعار', 'Price lists'))}</a>
    </div>
  </div>
  ${o.flash ? `<div class="flash flash-ok">${esc(o.flash)}</div>` : ''}
  ${o.err ? `<div class="flash flash-err">${esc(o.err)}</div>` : ''}
  <div class="card"><div class="card-body">
    <form method="post" action="/t/${slug}/pricelists/upload" enctype="multipart/form-data" style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>${esc(L(lang, 'ملف Excel أو CSV', 'Excel or CSV file'))}</label>
        <input type="file" name="file" accept=".xlsx,.csv" required/></div>
      <button class="btn" type="submit">${esc(L(lang, 'رفع ومعاينة', 'Upload and preview'))}</button>
    </form>
    <p class="muted" style="margin-top:10px">${esc(L(lang, 'أعمدة التمبلت', 'Template columns'))}: ${esc(head.join(' · '))}</p>
  </div></div>
  ${pre ? `<div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'معاينة', 'Preview'))} · ${esc((up && up.filename) || '')}</h2></div>
    <div class="card-body">
      <p><b>${pre.total}</b> ${esc(L(lang, 'صف', 'rows'))} · <b>${pre.ok.length}</b> ${esc(L(lang, 'جاهز للتطبيق', 'ready'))} · <b style="color:#b91c1c">${pre.bad.length}</b> ${esc(L(lang, 'فيهم مشكلة', 'with problems'))} · ${esc(L(lang, 'قوايم', 'lists'))}: ${esc(pre.lists.join(' · ') || '—')}</p>
      ${pre.bad.length ? `<div class="flash flash-err">${esc(L(lang, 'الصفوف اللي فيها مشكلة مش هتتطبق', 'Rows with problems are not applied'))}:<ul style="margin:6px 18px">${pre.bad.slice(0, 10).map((b) => `<li>${esc(b.row.listName || '—')} · ${esc(b.row.targetLabel)} · ${esc(b.problems.join('، '))}</li>`).join('')}</ul></div>` : ''}
      <div class="table-wrap"><table class="table">
        <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}<th>${esc(L(lang, 'الحالة', 'Status'))}</th></tr></thead>
        <tbody>${pre.ok.concat(pre.bad.map((b) => Object.assign({ _bad: b.problems.join('، ') }, b.row))).slice(0, 10).map((r) => `<tr>
          <td>${esc(r.listName || '')}</td><td>${esc(r.targetLabel || '')}</td><td>${esc(r.min_qty)}</td>
          <td>${esc(labelOf(PRICE_TYPE, r.price_type, lang))}</td><td>${esc(r.value)}</td>
          <td>${esc(r.date_from || '')}</td><td>${esc(r.date_to || '')}</td>
          <td>${r._bad ? badge(r._bad, 'danger') : badge(L(lang, 'جاهز', 'Ready'), 'ok')}</td></tr>`).join('')}</tbody>
      </table></div>
      <form method="post" action="/t/${slug}/pricelists/import/apply" style="margin-top:12px">
        <input type="hidden" name="upload_id" value="${esc((up && up.id) || '')}"/>
        <button class="btn" type="submit"${pre.ok.length ? '' : ' disabled'}>${esc(L(lang, 'طبّق', 'Apply'))} ${pre.ok.length} ${esc(L(lang, 'قاعدة', 'rules'))}</button>
      </form>
    </div></div>` : ''}`
  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'رفع قوايم الأسعار', 'Upload price lists'),
    active: 'sales',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المبيعات', 'Sales'), href: '/t/' + slug + '/sales' },
      { label: L(lang, 'قوايم الأسعار', 'Price lists'), href: '/t/' + slug + '/pricelists' },
      { label: L(lang, 'رفع Excel', 'Upload Excel') },
    ],
  })
}

module.exports = {
  listPage,
  formPage,
  segmentPage,
  ensureLists,
  listForCustomer,
  priceFor,
  bestRule,
  evalFormula,
  createList,
  saveList,
  saveRule,
  createSegment,
  saveSegment,
  saveMembers,
  excelTemplate,
  excelExport,
  newUpload,
  getUpload,
  previewImport,
  applyImport,
  importPage,
  APPLY_ON,
  PRICE_TYPE,
}
