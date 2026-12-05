'use strict'
// Production order card: BOM explosion, what was issued, cost roll-up, the stock
// movements it created and the journal entry it posted.
const { esc, card, table, badge, kpi, dateCell } = require('./ui')
const { money } = require('./i18n')
const FCT = require('./factory')
const { baseCurrency } = require('./trading')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function page(ctx, opts) {
  return require('./pages-tenant').tenantPage(ctx, opts)
}

function statusBadge(v, lang) {
  const map = {
    planned: ['gray', L(lang, 'مخطط', 'Planned')],
    progress: ['warn', L(lang, 'قيد التنفيذ', 'In progress')],
    done: ['ok', L(lang, 'منتهي', 'Done')],
    cancelled: ['gray', L(lang, 'ملغي', 'Cancelled')],
  }
  const m = map[v] || ['gray', v || '']
  return badge(m[1], m[0])
}

function workOrderPage(ctx, woId) {
  const { tenant, lang, t } = ctx
  const wo = (tenant.collections.work_orders || []).find((x) => x.id === woId)
  if (!wo) return null
  const cur = baseCurrency(tenant)
  const cost = FCT.workOrderCost(tenant, wo)
  const issued = FCT.issuedOf(tenant, wo)
  const whs = tenant.collections.warehouses || []
  const product = FCT.productOf(tenant, wo.product_id) || {}
  const can = require('./pages-tenant').can(ctx, 'write')

  const compCols = [
    { label: L(lang, 'المكوّن', 'Component'), render: (r) => `<b>${esc(r.name)}</b><div class="muted mono" style="font-size:11px">${esc(r.sku || '')}</div>` },
    { label: L(lang, 'لكل وحدة', 'Per unit'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.per_unit))}</span>` },
    { label: L(lang, 'الهالك %', 'Scrap %'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.scrap_pct || 0))}</span>` },
    { label: L(lang, 'الكمية المخططة', 'Planned qty'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.qty))}</span>` },
    {
      label: L(lang, 'المصروف فعلياً', 'Issued'),
      cls: 'end',
      render: (r) => {
        const actual = issued[r.component_id] || 0
        const diff = Math.round((actual - r.qty) * 100) / 100
        return `<b class="num">${esc(String(actual))}</b>${diff ? `<div class="muted" style="font-size:11px">${esc(L(lang, 'فرق', 'diff'))}: ${esc(String(diff))}</div>` : ''}`
      },
    },
    { label: L(lang, 'تكلفة الوحدة', 'Unit cost'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.unit_cost, cur, lang))}</span>` },
    { label: L(lang, 'التكلفة', 'Cost'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.cost, cur, lang))}</b>` },
  ]

  const moves = (tenant.collections.stock_moves || []).filter((m) => m.ref === (wo.number || ''))
  const moveCols = [
    { label: t('date'), render: (r) => dateCell(r.date, lang) },
    { label: L(lang, 'الصنف', 'Item'), render: (r) => esc((FCT.productOf(tenant, r.product_id) || {}).name || '') },
    { label: L(lang, 'المستودع', 'Store'), render: (r) => esc(((whs.find((w) => w.id === r.warehouse_id) || {}).name) || '') },
    { label: L(lang, 'النوع', 'Type'), render: (r) => badge(r.type === 'in' ? L(lang, 'إدخال', 'In') : L(lang, 'إخراج', 'Issue'), r.type === 'in' ? 'ok' : 'warn') },
    { label: L(lang, 'الكمية', 'Qty'), cls: 'end', render: (r) => `<span class="num">${esc(String(r.qty))}</span>` },
    { label: L(lang, 'القيمة', 'Value'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.value, cur, lang))}</span>` },
  ]

  const entries = (tenant.collections.journal || []).filter((e) => e.sourceId === wo.id)
  const entryCols = [
    { label: L(lang, 'القيد', 'Entry'), render: (r) => `<span class="mono">${esc(r.number)}</span>` },
    { label: L(lang, 'الحساب', 'Account'), render: (r) => esc(r.name ? (lang === 'en' ? r.name.en : r.name.ar) : r.account) },
    { label: t('debit'), cls: 'end', render: (r) => `<span class="num">${r.debit ? esc(money(r.debit, cur, lang)) : ''}</span>` },
    { label: t('credit'), cls: 'end', render: (r) => `<span class="num">${r.credit ? esc(money(r.credit, cur, lang)) : ''}</span>` },
  ]
  const entryRows = []
  for (const e of entries) {
    for (const l of e.lines || []) {
      entryRows.push({
        ...l,
        number: e.number,
        name: (tenant.collections.accounts || []).find((a) => a.id === l.account),
      })
    }
  }

  const actions = can
    ? `<form method="post" action="/t/${esc(tenant.slug)}/wo/${esc(wo.id)}/status" class="toolbar">
        <select name="status" style="max-width:170px">
          ${['planned', 'progress', 'done', 'cancelled']
            .map((v) => `<option value="${v}"${wo.status === v ? ' selected' : ''}>${esc(
              { planned: L(lang, 'مخطط', 'Planned'), progress: L(lang, 'قيد التنفيذ', 'In progress'), done: L(lang, 'منتهي', 'Done'), cancelled: L(lang, 'ملغي', 'Cancelled') }[v]
            )}</option>`)
            .join('')}
        </select>
        <button class="btn btn-sm" type="submit">${esc(L(lang, 'تغيير الحالة', 'Change status'))}</button>
      </form>`
    : ''

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(wo.number || '')} · ${esc(product.name || '')}</h2>
      <div class="lead">${esc(L(lang, 'أمر تصنيع', 'Production order'))} · ${esc(cost.workCenter || '—')}</div></div>
    <div class="toolbar">
      ${statusBadge(wo.status, lang)}
      ${can ? `<a class="btn btn-line" href="/t/${esc(tenant.slug)}/e/work_orders/${esc(wo.id)}">${esc(t('edit'))}</a>` : ''}
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/work_orders">${esc(L(lang, 'رجوع', 'Back'))}</a>
    </div>
  </div>
  <div class="grid grid-4" style="margin-bottom:16px">
    ${kpi(L(lang, 'تكلفة المواد', 'Materials'), money(cost.materialsCost, cur, lang), L(lang, 'مصروفة من المخزن', 'Issued from store'))}
    ${kpi(L(lang, 'تكلفة مركز العمل', 'Work centre'), money(cost.wcCost, cur, lang), esc(String(cost.hours)) + ' ' + esc(L(lang, 'ساعة', 'hours')) + ' × ' + esc(money(cost.rate, cur, lang)))}
    ${kpi(L(lang, 'إجمالي التكلفة', 'Total cost'), money(cost.totalCost, cur, lang), esc(L(lang, 'منتج', 'Output')) + ': ' + esc(String(cost.outputQty)))}
    ${kpi(L(lang, 'تكلفة الوحدة', 'Unit cost'), money(cost.unitCost, cur, lang), L(lang, 'تقييم المنتج التام', 'Finished-goods valuation'), 'ok')}
  </div>
  ${actions}
  <div class="grid grid-2" style="align-items:start">
    ${card(
      L(lang, 'بيانات الأمر', 'Order details'),
      `<div class="kv"><span>${esc(L(lang, 'المنتج', 'Product'))}</span><b>${esc(product.name || '')}</b></div>
       <div class="kv"><span>${esc(L(lang, 'الكمية المطلوبة', 'Planned qty'))}</span><b>${esc(String(wo.qty || 0))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'الوحدات التالفة', 'Scrapped units'))}</span><b>${esc(String(cost.scrapQty || 0))}</b></div>
       <div class="kv"><span>${esc(L(lang, 'تاريخ البدء', 'Start date'))}</span><b>${dateCell(wo.date, lang)}</b></div>
       <div class="kv"><span>${esc(L(lang, 'مستودع الصرف', 'Issue store'))}</span><b>${esc(((whs.find((w) => w.id === wo.warehouse_id) || {}).name) || '—')}</b></div>
       <div class="kv"><span>${esc(L(lang, 'مستودع الاستلام', 'Receipt store'))}</span><b>${esc(((whs.find((w) => w.id === wo.fg_warehouse_id) || {}).name) || '—')}</b></div>
       <div class="kv"><span>${esc(L(lang, 'المنتج الثانوي', 'By-product'))}</span><b>${esc(cost.byproductName || '—')}${cost.byproductQty ? ' · ' + esc(String(cost.byproductQty)) : ''}</b></div>`
    )}
    ${card(
      L(lang, 'ملاحظات', 'Notes'),
      `<div class="muted" style="font-size:13px;line-height:1.9">${esc(wo.notes || L(lang, 'لا توجد ملاحظات', 'No notes'))}</div>
       <div class="muted" style="font-size:12px;margin-top:10px">${esc(
         L(
           lang,
           'المواد تُصرف من المخزن عند بدء التنفيذ، والمنتج التام يُستلم بالتكلفة المرحّلة عند إنهاء الأمر. القيود: مواد ← 1330 / 1320، مركز العمل ← 1330 / 5220، المنتج التام ← 1340 / 1330.',
           'Materials are issued when the order starts and finished goods are received at the rolled-up cost when it is finished. Entries: materials 1330 / 1320, work centre 1330 / 5220, finished goods 1340 / 1330.'
         )
       )}</div>`
    )}
  </div>
  ${card(L(lang, 'المكوّنات وقائمة المواد', 'Components and bill of material'), table(compCols, cost.components, { empty: L(lang, 'لا توجد قائمة مواد لهذا المنتج', 'No bill of material for this product') }), { flush: true })}
  ${card(L(lang, 'حركات المخزون الناتجة', 'Stock movements'), table(moveCols, moves, { empty: t('noRecords') }), { flush: true })}
  ${card(L(lang, 'القيود المحاسبية', 'Journal entries'), table(entryCols, entryRows, { empty: L(lang, 'لا يوجد قيد بعد — الأمر مخطط', 'No entry yet: the order is still planned') }), { flush: true })}`
  return page(ctx, { title: wo.number || L(lang, 'أمر تصنيع', 'Production order'), active: 'manufacturing', body })
}

module.exports = { workOrderPage }
