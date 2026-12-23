'use strict'
// Product variants, the way Odoo builds them: a product carries attributes
// (المقاس، اللون…) with a set of values, and the variants are generated from
// the values. Each variant keeps its own price and barcode.
const { esc, card, table } = require('./ui')
const { money } = require('./i18n')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function variantsOf(tenant, productId) {
  return (tenant.collections.product_sizes || []).filter((z) => z.product_id === productId)
}

function attrName(tenant, id) {
  return ((tenant.collections.product_attributes || []).find((a) => a.id === id) || {}).name || ''
}

function splitValues(v) {
  return String(v || '')
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function slugCode(s) {
  return String(s || '')
    .replace(/\s+/g, '-')
    .replace(/[^\w\u0600-\u06FF-]/g, '')
    .toUpperCase()
}

// Create the variants for one attribute, skipping values that already exist.
function generate(tenant, productId, attributeId, values) {
  const product = (tenant.collections.products || []).find((p) => p.id === productId)
  if (!product) return { created: 0, skipped: 0 }
  const list = variantsOf(tenant, productId)
  let created = 0
  let skipped = 0
  for (const value of values) {
    const exists = list.find((z) => String(z.size || '').trim() === value && (z.attribute_id || '') === (attributeId || ''))
    if (exists) {
      skipped++
      continue
    }
    const rec = {
      id: 'rec-' + Math.random().toString(16).slice(2, 14),
      name: (product.name || '') + ' · ' + value,
      product_id: productId,
      attribute_id: attributeId || '',
      size: value,
      uom_id: product.uom_id || '',
      uom: product.uom || '',
      price_retail: Number(product.price || 0),
      price_wholesale: Number(product.price_wholesale || 0),
      barcode: (product.sku || product.sku === '' ? product.sku : '') + '-' + slugCode(value),
      createdAt: new Date().toISOString(),
    }
    tenant.collections.product_sizes.unshift(rec)
    created++
  }
  return { created, skipped }
}

function saveVariant(tenant, variantId, body) {
  const v = (tenant.collections.product_sizes || []).find((z) => z.id === variantId)
  if (!v) return false
  if (body.price_retail !== undefined && body.price_retail !== '') v.price_retail = Number(body.price_retail)
  if (body.price_wholesale !== undefined && body.price_wholesale !== '') v.price_wholesale = Number(body.price_wholesale)
  if (body.barcode !== undefined) v.barcode = String(body.barcode || '')
  return true
}

function deleteVariant(tenant, variantId) {
  const before = (tenant.collections.product_sizes || []).length
  tenant.collections.product_sizes = (tenant.collections.product_sizes || []).filter((z) => z.id !== variantId)
  return tenant.collections.product_sizes.length < before
}

function variantsPage(ctx, productId, flash) {
  const { tenant, lang, t } = ctx
  const slug = tenant.slug
  const product = (tenant.collections.products || []).find((p) => p.id === productId)
  if (!product) return null
  const cur = tenant.currency || 'SAR'
  const attrs = tenant.collections.product_attributes || []
  const variants = variantsOf(tenant, productId)

  const attrOptions = attrs
    .map((a) => `<option value="${esc(a.id)}" data-values="${esc(splitValues(a.values).join(','))}">${esc(a.name)}</option>`)
    .join('')

  const cols = [
    { label: L(lang, 'القيمة', 'Value'), render: (r) => `<b>${esc(r.size || r.name)}</b>` },
    { label: L(lang, 'الخاصية', 'Attribute'), render: (r) => esc(attrName(tenant, r.attribute_id) || '—') },
    { label: L(lang, 'الباركود', 'Barcode'), render: (r) => `<span class="mono">${esc(r.barcode || '')}</span>` },
    { label: L(lang, 'سعر قطاعي', 'Retail'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.price_retail, cur, lang))}</span>` },
    { label: L(lang, 'سعر جملة', 'Wholesale'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.price_wholesale, cur, lang))}</span>` },
    {
      label: L(lang, 'تعديل', 'Edit'),
      render: (r) => `<form method="post" action="/t/${esc(slug)}/product/${esc(productId)}/variants/save" style="display:flex;gap:6px;align-items:center">
          <input type="hidden" name="variant_id" value="${esc(r.id)}"/>
          <input class="num-in" name="price_retail" type="number" step="0.01" value="${esc(r.price_retail == null ? '' : r.price_retail)}" style="width:80px" title="${esc(L(lang, 'سعر قطاعي', 'Retail price'))}"/>
          <input class="num-in" name="price_wholesale" type="number" step="0.01" value="${esc(r.price_wholesale == null ? '' : r.price_wholesale)}" style="width:80px" title="${esc(L(lang, 'سعر جملة', 'Wholesale price'))}"/>
          <input name="barcode" value="${esc(r.barcode || '')}" style="width:110px" title="${esc(L(lang, 'الباركود', 'Barcode'))}"/>
          <button class="btn btn-line" type="submit">${esc(t('save'))}</button>
        </form>`,
    },
    {
      label: '',
      render: (r) => `<form method="post" action="/t/${esc(slug)}/product/${esc(productId)}/variants/delete"><input type="hidden" name="variant_id" value="${esc(r.id)}"/><button class="ghost-btn" type="submit">✕</button></form>`,
    },
  ]

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(product.name)}</h2>
      <div class="lead">${esc(L(lang, 'متغيرات الصنف', 'Product variants'))} · ${variants.length} ${esc(L(lang, 'متغير', 'variants'))}</div></div>
    <div class="toolbar">
      <a class="btn btn-line" href="/t/${esc(slug)}/product/${esc(productId)}">${esc(L(lang, 'صفحة الصنف', 'Product page'))}</a>
      <a class="ghost-btn" href="/t/${esc(slug)}/e/products">${esc(L(lang, 'رجوع', 'Back'))}</a>
    </div>
  </div>
  ${flash ? `<div class="flash flash-ok" style="margin-bottom:14px">${esc(flash)}</div>` : ''}
  ${card(
    L(lang, 'توليد المتغيرات من خاصية', 'Generate variants from an attribute'),
    `<form method="post" action="/t/${esc(slug)}/product/${esc(productId)}/variants/generate">
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'الخاصية', 'Attribute'))}</label>
          <select name="attribute_id" id="attr-select">${attrOptions || `<option value="">${esc(L(lang, 'لا توجد خصائص', 'No attributes'))}</option>`}</select></div>
        <div class="field"><label>${esc(L(lang, 'القيم (مفصولة بفاصلة)', 'Values (comma separated)'))}</label>
          <input name="values" id="attr-values" placeholder="S, M, L, XL"/></div>
        <div class="field"><label>&nbsp;</label>
          <button class="btn" type="submit">${esc(L(lang, 'توليد المتغيرات', 'Generate variants'))}</button></div>
      </div>
      <p class="muted">${esc(L(lang, 'كل قيمة بتولّد متغير بباركود وسعر مستقل. القيم الموجودة بالفعل مش هتتكرر.', 'Each value creates a variant with its own barcode and price. Existing values are not duplicated.'))}</p>
    </form>`
  )}
  ${card(
    L(lang, 'المتغيرات', 'Variants'),
    table(cols, variants, { empty: L(lang, 'لا توجد متغيرات بعد', 'No variants yet') }),
    { flush: true }
  )}
  <script>(function(){var s=document.getElementById('attr-select'),v=document.getElementById('attr-values');
  function fill(){var o=s&&s.options[s.selectedIndex];if(o&&v&&!v.value)v.value=o.getAttribute('data-values')||'';}
  if(s){s.addEventListener('change',function(){if(v)v.value=(s.options[s.selectedIndex]||{}).getAttribute? (s.options[s.selectedIndex].getAttribute('data-values')||''):''});fill();}})();</script>`
  return require('./pages-tenant').tenantPage(ctx, {
    title: product.name + ' · ' + L(lang, 'المتغيرات', 'Variants'),
    active: 'inventory',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + slug },
      { label: L(lang, 'المخزون', 'Inventory'), href: '/t/' + slug + '/m/inventory' },
      { label: product.name, href: '/t/' + slug + '/product/' + productId },
      { label: L(lang, 'المتغيرات', 'Variants') },
    ],
  })
}

module.exports = { variantsOf, generate, saveVariant, deleteVariant, variantsPage, splitValues }
