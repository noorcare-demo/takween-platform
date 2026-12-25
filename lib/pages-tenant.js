'use strict'
const { esc, icon, authLayout, appLayout, card, table, badge, kpi, fieldInput, dateCell } = require('./ui')
const { INDUSTRIES, entityList, moduleOfEntity } = require('./industries')
const { money, fmtDate } = require('./i18n')
const { balances, trialBalance, profitLoss, docTotals } = require('./accounting')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function can(ctx, action) {
  const role = (ctx.user && ctx.user.role) || 'admin'
  if (role === 'admin' || role === 'manager') return true
  if (action === 'write') return role === 'accountant' || role === 'sales'
  if (action === 'delete') return role === 'accountant'
  return true
}

function brandName(ctx) {
  const b = (ctx.platform && ctx.platform.brand) || { nameAr: 'تكوين', nameEn: 'Takween' }
  return ctx.lang === 'en' ? b.nameEn : b.nameAr
}

function optLabel(f, v, lang) {
  const o = (f.options || []).find((x) => (typeof x === 'string' ? x : x.v) === v)
  if (!o) return v || ''
  return typeof o === 'string' ? o : lang === 'en' ? o.en || o.ar : o.ar || o.en
}

function refLabel(tenant, refKey, id) {
  const list = (tenant.collections && tenant.collections[refKey]) || []
  const r = list.find((x) => x.id === id)
  if (!r) return ''
  return r.name || r.title || r.number || ''
}

function cellValue(tenant, f, rec, lang) {
  const v = rec[f.key]
  if (f.type === 'ref') return refLabel(tenant, f.ref, v) || '—'
  if (f.type === 'money') return money(v, tenant.currency, lang)
  if (f.type === 'select') return optLabel(f, v, lang)
  if (f.type === 'date') return fmtDate(v, lang)
  if (v === '' || v == null) return '—'
  return v
}

function partnerRefOf(ind, entKey) {
  const ent = ind.entities[entKey] || {}
  if (ent.partner) return { ref: ent.partner, key: 'partner_id' }
  const fields = ent.fields || []
  const f = fields.find((x) => x.type === 'ref' && x.key === 'partner_id') || fields.find((x) => x.type === 'ref')
  return f ? { ref: f.ref, key: f.key } : { ref: 'customers', key: 'partner_id' }
}

function statusBadge(v, lang) {
  const map = {
    draft: ['gray', L(lang, 'مسودة', 'Draft')],
    pending: ['warn', L(lang, 'بانتظار الاعتماد', 'Pending approval')],
    posted: ['brand', L(lang, 'مرحّلة', 'Posted')],
    paid: ['ok', L(lang, 'مدفوعة', 'Paid')],
    planned: ['gray', L(lang, 'مخطط', 'Planned')],
    progress: ['warn', L(lang, 'قيد التنفيذ', 'In progress')],
    done: ['ok', L(lang, 'منتهي', 'Done')],
    cancelled: ['gray', L(lang, 'ملغي', 'Cancelled')],
  }
  const m = map[v] || ['gray', v]
  return badge(m[1], m[0])
}

// ─────────────────────────────────────────────────────────────── tenant nav
function tenantNav(ctx, active) {
  const { tenant, lang, t } = ctx
  const s = tenant.slug
  const items = [{ key: 'dashboard', label: t('dashboard'), href: '/t/' + s, icon: 'dashboard' }]
  const specialHref = (m) => {
    if (m.special === 'accounting') return '/t/' + s + '/accounting'
    if (m.special === 'automation') return '/t/' + s + '/automations'
    if (m.special === 'pipeline') return '/t/' + s + '/pipeline'
    if (m.special === 'crm_customers') return '/t/' + s + '/customers'
    if (m.special === 'crm_activities') return '/t/' + s + '/activities'
    return '/t/' + s + '/m/' + m.key
  }
  for (const m of tenant.industryRef.modules) {
    items.push({
      key: m.key,
      label: lang === 'en' ? m.en : m.ar,
      href: specialHref(m),
      icon: m.icon,
    })
  }
  return [
    { label: '', items },
    {
      label: L(lang, 'إدارة', 'Admin'),
      items: [
        { key: 'manager', label: L(lang, 'لوحة المدير', 'Manager dashboard'), href: '/t/' + s + '/manager', icon: 'dashboard' },
        { key: 'approvals', label: L(lang, 'الموافقات', 'Approvals'), href: '/t/' + s + '/approvals', icon: 'reports' },
        { key: 'audit', label: L(lang, 'سجل التدقيق', 'Audit log'), href: '/t/' + s + '/audit', icon: 'reports' },
        { key: 'users', label: t('users'), href: '/t/' + s + '/users', icon: 'users' },
        { key: 'settings', label: t('settings'), href: '/t/' + s + '/settings', icon: 'settings' },
      ],
    },
  ]
}

function moduleHref(tenant, mod) {
  const s = tenant.slug
  if (!mod || !mod.key) return '/t/' + s
  if (mod.special === 'accounting') return '/t/' + s + '/accounting'
  if (mod.special === 'automation') return '/t/' + s + '/automations'
  if (mod.special === 'pipeline') return '/t/' + s + '/pipeline'
  if (mod.special === 'crm_customers') return '/t/' + s + '/customers'
  if (mod.special === 'crm_activities') return '/t/' + s + '/activities'
  return '/t/' + s + '/m/' + mod.key
}

function docHref(tenant, entKey, ent, rec) {
  const s = tenant.slug
  if (ent && ent.special === 'products') return '/t/' + s + '/product/' + rec.id
  if (ent && ent.special === 'work_orders') return '/t/' + s + '/wo/' + rec.id
  return '/t/' + s + '/e/' + entKey + '/' + rec.id
}

function tenantPage(ctx, opts) {
  const { tenant, lang, t } = ctx
  return appLayout({
    lang,
    title: opts.title,
    crumbs: opts.crumbs,
    searchAction: '/t/' + tenant.slug + '/search',
    searchValue: opts.searchValue,
    brand: brandName(ctx),
    nav: tenantNav(ctx, opts.active),
    active: opts.active,
    body: opts.body,
    user: ctx.user,
    tenantName: tenant.name,
    flash: opts.flash,
    notifHref: '/t/' + tenant.slug + '/notifications',
    notifCount: require('./notifications').unreadCount(tenant, lang),
    logoutAction: '/t/' + tenant.slug + '/logout',
    logoutLabel: t('logout'),
    sidebarFoot: `<a href="/t/${esc(tenant.slug)}">${esc(L(lang, 'نظام العميل', 'Client system'))}</a>`,
  })
}

function loginPage(ctx, err) {
  const { tenant, lang, t } = ctx
  const a = INDUSTRIES.find((i) => i.key === tenant.activity) || {}
  const body = `
  <h2>${esc(tenant.name)}</h2>
  <div class="sub">${esc(L(lang, 'دخول نظام', 'Sign in to') + ' · ' + (lang === 'en' ? a.en : a.ar))}</div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  <form method="post" action="/t/${esc(tenant.slug)}/login" class="form-grid one">
    <div class="field"><label>${esc(t('email'))}</label><input name="email" type="email" required autofocus/></div>
    <div class="field"><label>${esc(t('password'))}</label><input name="password" type="password" required/></div>
    <button class="btn btn-block" type="submit">${esc(t('login'))}</button>
  </form>
  ${tenant.demo && tenant.demoPassword ? `<div class="login-hint mono">${esc(tenant.adminEmail)} · ${esc(tenant.demoPassword)}</div>` : ''}`
  return authLayout({
    lang,
    title: tenant.name,
    brand: brandName(ctx),
    body,
    footer:
      (require('./portal').ACTIVITIES.includes(tenant.activity)
        ? `<a href="/t/${esc(tenant.slug)}/portal">${esc(L(lang, 'بوابة المريض', 'Patient portal'))}</a> · `
        : '') + `<a href="/">${esc(t('backToPlatform'))}</a>`,
  })
}

// ─────────────────────────────────────────────────────────────── dashboard
function tenantDashboard(ctx) {
  const { tenant, lang, t } = ctx
  const ind = tenant.industryRef
  let revenue = 0
  let docs = []
  for (const key of Object.keys(tenant.collections)) {
    const ent = ind.entities[key]
    if (!ent || !ent.doc) continue
    for (const d of tenant.collections[key]) {
      const moneyIn = !['receipt', 'payment', 'production', 'sales_return', 'purchase_return'].includes(ent.journalType)
      if (d.status !== 'draft' && ent.direction !== 'purchase' && moneyIn) revenue += Number(d.total || 0)
      docs.push({ ...d, _ent: key, _label: lang === 'en' ? ent.en : ent.ar })
    }
  }
  docs.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  const pl = profitLoss(tenant)
  const ar = (balances(tenant).find((r) => r.account.code === '1200') || {}).balance || 0
  const partners = ind.entities[ind.modules[0].entities[0]]
  const partnerCount = (tenant.collections[ind.modules[0].entities[0]] || []).length

  const FU = require('./followups')
  const fuOpen = FU.openCount(tenant)
  const fuLate = FU.overdueCount(tenant)
  const kpis = `<div class="grid grid-4">
    ${kpi(t('revenue'), money(revenue, tenant.currency, lang), L(lang, 'فواتير مرحّلة', 'Posted documents'))}
    ${kpi(L(lang, 'مديونية العملاء', 'Receivables'), money(ar, tenant.currency, lang), L(lang, 'رصيد العملاء', 'AR balance'))}
    ${kpi(L(lang, 'عدد ' + (lang === 'en' ? partners.en : partners.ar), lang === 'en' ? partners.en : partners.ar), partnerCount)}
    ${kpi(t('profit'), money(pl.profit, tenant.currency, lang), L(lang, 'من القيود المرحّلة', 'From posted entries'), pl.profit >= 0 ? 'ok' : 'danger')}
  </div>
  <div class="grid grid-4" style="margin-top:12px">
    ${kpi(L(lang, 'متابعات عروض الأسعار', 'Quotation follow-ups'), fuOpen, fuLate ? fuLate + ' ' + L(lang, 'متأخرة', 'overdue') : L(lang, 'مفيش متأخر', 'none overdue'), fuLate ? 'warn' : 'ok')}
  </div>`

  const recent = table(
    [
      {
        label: t('number'),
        render: (r) => `<b class="mono">${esc(r.number || '')}</b><div class="muted" style="font-size:11px">${esc(r._label)}</div>`,
      },
      { label: L(lang, 'الطرف', 'Party'), render: (r) => { const p = partnerRefOf(ind, r._ent); return esc(refLabel(tenant, p.ref, r[p.key]) || '—') } },
      { label: t('date'), render: (r) => dateCell(r.date, lang) },
      { label: t('status'), render: (r) => statusBadge(r.status, lang) },
      { label: t('total'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.total, tenant.currency, lang))}</b>` },
    ],
    docs.slice(0, 6),
    { empty: t('noRecords') }
  )

  const alerts = require('./trading').stockAlerts(tenant)
  const outCount = alerts.filter((a) => a.state === 'out').length
  const lowCount = alerts.length - outCount
  const alertBar = alerts.length
    ? `<a href="/t/${esc(tenant.slug)}/alerts" style="display:flex;align-items:center;gap:12px;margin-top:16px;padding:12px 16px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;text-decoration:none">
        <b>${esc(L(lang, 'تنبيهات المخزون', 'Stock alerts'))}</b>
        <span>${esc(L(lang, outCount + ' صنف نافذ · ' + lowCount + ' صنف تحت حد إعادة الطلب', outCount + ' out of stock · ' + lowCount + ' below reorder level'))}</span>
        <span style="margin-inline-start:auto">←</span></a>`
    : ''
  const modCards = ind.modules
    .map((m) => {
      const href =
        m.special === 'accounting'
          ? '/t/' + tenant.slug + '/accounting'
          : m.special === 'automation'
          ? '/t/' + tenant.slug + '/automations'
          : m.special === 'pipeline'
          ? '/t/' + tenant.slug + '/pipeline'
          : m.special === 'crm_customers'
          ? '/t/' + tenant.slug + '/customers'
          : m.special === 'crm_activities'
          ? '/t/' + tenant.slug + '/activities'
          : '/t/' + tenant.slug + '/m/' + m.key
      return `<a class="act-card" href="${href}">
        <div class="act-ico" style="background:${ind.color}">${icon(m.icon)}</div>
        <h3>${esc(lang === 'en' ? m.en : m.ar)}</h3>
        <p>${esc(
          m.special === 'accounting'
            ? L(lang, 'شجرة الحسابات والقيود والتقارير', 'Chart, entries and reports')
            : m.special === 'automation'
            ? L(lang, 'قواعد تعمل وحدها على العملاء والمبيعات', 'Rules that run on customers and sales')
            : (m.entities || []).map((k) => (lang === 'en' ? ind.entities[k].en : ind.entities[k].ar)).join(' · ')
        )}</p>
      </a>`
    })
    .join('')

  const body = `${kpis}${alertBar}
  <div class="split" style="margin-top:18px">
    ${card(t('lastRecords'), recent, { flush: true })}
    ${card(t('activityModules'), `<div class="act-grid" style="grid-template-columns:1fr">${modCards}</div>`)}
  </div>`

  return tenantPage(ctx, { title: t('dashboard'), active: 'dashboard', body })
}

// ─────────────────────────────────────────────────────────────── module page
function modulePage(ctx, mod) {
  const { tenant, lang, t } = ctx
  const ind = tenant.industryRef
  if (mod.special === 'accounting') return accountingHome(ctx)
  if (mod.special === 'reports') return require('./pages-reports').reportsHome(ctx)
  if (mod.special === 'automation') return require('./pages-automation').automationsPage(ctx)
  if (mod.special === 'portal') return require('./portal').staffPage(ctx)
  const cards = (mod.entities || [])
    .map((k) => {
      const e = ind.entities[k]
      const n = (tenant.collections[k] || []).length
      return `<a class="act-card" href="/t/${esc(tenant.slug)}/e/${esc(k)}">
        <div class="act-ico" style="background:${ind.color}">${icon(e.icon || 'inventory')}</div>
        <h3>${esc(lang === 'en' ? e.en : e.ar)}</h3>
        <p>${n} ${esc(t('records'))}</p>
        <div class="act-tags"><span class="act-tag">${e.doc ? L(lang, 'مستندات', 'Documents') : L(lang, 'بيانات', 'Records')}</span></div>
      </a>`
    })
    .join('')
  const alertLink =
    mod.key === 'inventory' && ind.entities.products
      ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/alerts">${esc(L(lang, 'تنبيهات المخزون', 'Stock alerts'))}</a>
         <a class="btn btn-line" href="/t/${esc(tenant.slug)}/inventory/adjust">${esc(L(lang, 'الجرد الفعلي', 'Physical inventory'))}</a>`
      : ''
  const body = `<div class="page-head"><div><div class="lead">${esc(lang === 'en' ? mod.en : mod.ar)}</div></div>
    <div class="toolbar">${alertLink}</div></div>
    <div class="act-grid">${cards}</div>`
  return tenantPage(ctx, { title: lang === 'en' ? mod.en : mod.ar, active: mod.key, body })
}

// ─────────────────────────────────────────────────────────────── entity list
// A bill can be raised straight from a purchase order, and a customer invoice
// from a sales order: the order is picked here and every line comes across with
// its quantity, price, tax and totals, linked back to the order.
function fromOrderForm(ctx, kind) {
  const { tenant, lang } = ctx
  const slug = tenant.slug
  const c = tenant.collections
  const isPo = kind === 'po'
  // the orders have to exist before they can be offered here
  if (isPo) { try { require('./purchases').ensureOrders(tenant) } catch (e) { /* seeding is best effort */ } }
  else { try { require('./sales').ensureQuotations(tenant) } catch (e) { /* seeding is best effort */ } }
  const orders = isPo
    ? (c.purchase_orders || []).filter((o) => ['purchase', 'received'].includes(o.state) && !o.bill_id)
    : (c.quotations || []).filter((q) => q.state === 'sale' && !q.invoice_id)
  if (!orders.length) {
    return `<form style="display:flex;gap:6px;align-items:center">
      <select disabled style="max-width:260px"><option>${esc(isPo ? L(lang, 'مفيش أوامر شراء جاهزة للفاتورة', 'No orders waiting for a bill') : L(lang, 'مفيش أوامر بيع جاهزة للفاتورة', 'No orders waiting for an invoice'))}</option></select>
    </form>`
  }
  const partners = isPo ? c.suppliers || [] : c.customers || []
  const name = (id) => (partners.find((x) => x.id === id) || {}).name || ''
  return `<form method="post" action="/t/${esc(slug)}/${isPo ? 'bills/from-po' : 'invoices/from-so'}" style="display:flex;gap:6px;align-items:center">
    <select name="${isPo ? 'po_id' : 'so_id'}" style="max-width:260px">
      ${orders.map((o) => `<option value="${esc(o.id)}">${esc((o.number || '') + ' · ' + name(o.partner_id))}</option>`).join('')}
    </select>
    <button class="ghost-btn" type="submit">${esc(isPo ? L(lang, 'فاتورة من أمر الشراء', 'Bill from order') : L(lang, 'فاتورة من أمر البيع', 'Invoice from order'))}</button>
  </form>`
}

function entityPage(ctx, entKey, q, flash) {
  const { tenant, lang, t } = ctx
  const ind = tenant.industryRef
  const ent = ind.entities[entKey]
  const mod = moduleOfEntity(ind, entKey) || { key: '' }
  const fFrom = arguments[4] || ''
  const fTo = arguments[5] || ''
  const fStatus = arguments[6] || ''
  const view = arguments[7] === 'kanban' ? 'kanban' : 'list'
  const fFlag = arguments[8] || ''
  const rows = (tenant.collections[entKey] || []).filter((r) => {
    if (fStatus && r.status !== fStatus) return false
    if (fFlag === 'review' && r.reviewed !== 'yes') return false
    if (fFlag === 'noeinvoice' && r.einvoice_sent === 'yes') return false
    if (fFlag === 'credit' && r.is_credit_note !== 'yes') return false
    if (fFrom && String(r.date || '') < fFrom) return false
    if (fTo && String(r.date || '') > fTo) return false
    if (!q) return true
    return JSON.stringify(r).toLowerCase().includes(q.toLowerCase())
  })

  const cols = []
  if (ent.doc) {
    cols.push({ label: t('number'), render: (r) => `<b class="mono">${esc(r.number || '')}</b>` })
  }
  const used = []
  const priority = (f) => (f.key === 'status' ? 0 : f.key === 'date' || f.key === 'time' ? 1 : 2)
  const ordered = ent.fields.filter((f) => f.list !== false).sort((a, b) => priority(a) - priority(b))
  for (const f of ordered) {
    used.push(f)
    if (used.length >= (ent.doc ? 4 : 5)) break
  }
  used.sort((a, b) => ent.fields.indexOf(a) - ent.fields.indexOf(b))
  for (const f of used) {
    const first = used[0] === f
    cols.push({
      label: lang === 'en' ? f.en : f.ar,
      cls: !first && f.type === 'ref' ? 'wrap' : '',
      render: (r) =>
        first && ent.special === 'products'
          ? `<a href="/t/${esc(tenant.slug)}/product/${esc(r.id)}"><b>${esc(cellValue(tenant, f, r, lang))}</b></a>`
          : first && ent.special === 'work_orders'
          ? `<a href="/t/${esc(tenant.slug)}/wo/${esc(r.id)}"><b>${esc(cellValue(tenant, f, r, lang))}</b></a>`
          : esc(cellValue(tenant, f, r, lang)),
    })
  }
  if (ent.doc && ent.fields.some((f) => f.key === 'delivery_status')) {
    cols.push({
      label: L(lang, 'التسليم', 'Delivery'),
      render: (r) => {
        const f = ent.fields.find((x) => x.key === 'delivery_status')
        const state = r.delivery_status || ''
        const label = (state ? optLabel(f, state, lang) : '') || L(lang, 'لم يُسلَّم', 'Not delivered')
        const rest = Number(r.total_qty || 0) - Number(r.delivered_qty || 0)
        const tone = state === 'delivered' ? 'ok' : state === 'partial' ? 'warn' : 'gray'
        const showRest = state === 'partial' && rest > 0
        return badge(label, tone) + (showRest ? `<div class="muted" style="font-size:11px">${esc(L(lang, 'متبقي', 'left'))}: ${esc(String(rest))}</div>` : '')
      },
    })
  }
  if (ent.doc) {
    cols.push({ label: t('total'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.total, r.currency || tenant.currency, lang))}</b>` })
    if (ent.partner) {
      cols.push({
        label: L(lang, 'المتبقي', 'Remaining'),
        cls: 'end',
        render: (r) => `<span class="num" style="color:${Number(r.remaining || 0) > 0 ? '#b45309' : '#047857'}">${esc(money(r.remaining, tenant.currency, lang))}</span>`,
      })
    }
  }
  if (entKey === 'sales_invoices') {
    cols.push({
      label: L(lang, 'المراجعة', 'Review'),
      render: (r) =>
        r.is_credit_note === 'yes'
          ? badge(L(lang, 'إشعار مدين', 'Credit note'), 'warn')
          : r.reviewed === 'yes'
          ? badge(L(lang, 'تمت مراجعتها', 'Reviewed'), 'ok')
          : badge(L(lang, 'مفتوحة', 'Open'), 'gray'),
    })
  }
  if (!ent.doc) cols.push({
    label: t('actions'),
    cls: 'end',
    render: (r) => `<div class="row-actions">
      ${ent.doc && ent.partner && ['sales_invoices', 'purchase_bills', 'invoices'].includes(entKey) && Number(r.remaining || 0) > 0 && !['draft', 'pending', 'cancelled'].includes(r.status) && can(ctx, 'write')
        ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/pay/${esc(entKey)}/${esc(r.id)}">${esc(L(lang, 'دفع', 'Pay'))}</a>`
        : ''}
      ${can(ctx, 'write') ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(r.id)}">${esc(t('edit'))}</a>` : ''}
      ${r.status === 'pending' && can(ctx, 'delete') ? `<form method="post" action="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(r.id)}/approve" class="inline">
        <button class="btn btn-sm" type="submit">${esc(L(lang, 'اعتماد', 'Approve'))}</button></form>` : ''}
      ${can(ctx, 'delete') ? `<form method="post" action="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(r.id)}/delete" class="inline" onsubmit="return confirm('${esc(t('confirmDelete'))}')">
        <button class="btn btn-sm btn-danger" type="submit">${esc(t('delete'))}</button></form>` : ''}
    </div>`,
  })

  const groupField = ent.fields.find((f) => f.key === 'status') || ent.fields.find((f) => f.key === 'stage')
  const rowHref = (r) => docHref(tenant, entKey, ent, r)
  let listHtml = card(null, table(cols, rows, { empty: t('noRecords'), rowHref }), { flush: true })
  if (view === 'kanban' && groupField) {
    const opts = groupField.options || []
    const qs = q ? '&q=' + encodeURIComponent(q) : ''
    const kcols = opts
      .map((o) => {
        const items = rows.filter((r) => String(r[groupField.key] || '') === o.v)
        const cardsHtml = items
          .slice(0, 80)
          .map((r) => {
            const title = r.number || r.name || r.id
            const pField = ent.fields.find((f) => f.type === 'ref' && (f.ref === 'customers' || f.ref === 'suppliers'))
            const pName = pField ? ((tenant.collections[pField.ref] || []).find((x) => x.id === r[pField.key]) || {}).name || '' : ''
            const sub = pName || r.partner || r.customer || r.vendor || r.supplier || ''
            const amt = ent.doc ? money(r.total, r.currency || tenant.currency, lang) : ''
            const href =
              ent.special === 'products'
                ? `/t/${esc(tenant.slug)}/product/${esc(r.id)}`
                : ent.special === 'work_orders'
                ? `/t/${esc(tenant.slug)}/wo/${esc(r.id)}`
                : `/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(r.id)}`
            return `<a class="kcard" href="${href}">
              <div class="kcard-t">${esc(title)}</div>
              ${sub ? `<div class="kcard-s">${esc(sub)}</div>` : ''}
              ${amt ? `<div class="kcard-a num">${esc(amt)}</div>` : ''}
            </a>`
          })
          .join('')
        return `<div class="kcol"><div class="kcol-h"><span>${esc(optLabel(groupField, o.v, lang))}</span><b>${items.length}</b></div>
          <div class="kcol-b">${cardsHtml || `<div class="empty" style="padding:12px;font-size:12px">${esc(L(lang, 'لا شيء', 'Empty'))}</div>`}</div></div>`
      })
      .join('')
    listHtml = `<div class="kboard">${kcols}</div>`
  }
  const viewToggle = groupField
    ? `<div class="viewtoggle">
        <a class="${view === 'list' ? 'on' : ''}" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}?view=list${q ? '&q=' + encodeURIComponent(q) : ''}">${esc(L(lang, 'قائمة', 'List'))}</a>
        <a class="${view === 'kanban' ? 'on' : ''}" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}?view=kanban${q ? '&q=' + encodeURIComponent(q) : ''}">${esc(L(lang, 'كانبان', 'Kanban'))}</a>
      </div>`
    : ''

  const tabs = (mod.entities || [])
    .map(
      (k) =>
        `<a class="chip${k === entKey ? ' on' : ''}" href="/t/${esc(tenant.slug)}/e/${esc(k)}">${esc(
          lang === 'en' ? ind.entities[k].en : ind.entities[k].ar
        )}</a>`
    )
    .join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(lang === 'en' ? ent.en : ent.ar)}</h2>
      <div class="lead">${rows.length} ${esc(t('records'))} · ${esc(lang === 'en' ? mod.en : mod.ar)}</div></div>
    <div class="toolbar">
      ${viewToggle}
      ${entKey === 'purchase_bills' ? fromOrderForm(ctx, 'po') : ''}
      ${entKey === 'sales_invoices' ? fromOrderForm(ctx, 'so') : ''}
      ${can(ctx, 'write') ? `<a class="btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}/new">${icon('plus')} ${esc(t('add'))}</a>` : ''}
    </div>
  </div>
  <div class="listtop">
  <form method="get" class="listbar">
    <input class="search-input" name="q" value="${esc(q || '')}" placeholder="${esc(t('search'))}"/>
    ${ent.doc ? `<input type="date" name="from" value="${esc(fFrom)}"/>
    <span class="listbar-sep">—</span>
    <input type="date" name="to" value="${esc(fTo)}"/>
    <select name="status"><option value="">${esc(L(lang, 'كل الحالات', 'All statuses'))}</option>
      ${(ent.fields.find((f) => f.key === 'status') || {}).options?.map((o) => `<option value="${esc(o.v)}"${fStatus === o.v ? ' selected' : ''}>${esc(optLabel(ent.fields.find((f) => f.key === 'status'), o.v, lang))}</option>`).join('') || ''}
    </select>
    <button class="ghost-btn" type="submit">${esc(L(lang, 'تصفية', 'Filter'))}</button>` : ''}
  </form>
  ${tabs ? `<div class="chips listtop-chips">${tabs}</div>` : ''}
  </div>
  ${entKey === 'sales_invoices'
    ? `<div class="chips">
        <a class="chip${fFlag === '' ? ' on' : ''}" href="/t/${esc(tenant.slug)}/e/sales_invoices">${esc(L(lang, 'الكل', 'All'))}</a>
        <a class="chip${fFlag === 'review' ? ' on' : ''}" href="/t/${esc(tenant.slug)}/e/sales_invoices?flag=review">${esc(L(lang, 'تمت مراجعتها', 'Reviewed'))}</a>
        <a class="chip${fFlag === 'noeinvoice' ? ' on' : ''}" href="/t/${esc(tenant.slug)}/e/sales_invoices?flag=noeinvoice">${esc(L(lang, 'لم تُرسل إلكترونيًا', 'E-invoice pending'))}</a>
        <a class="chip${fFlag === 'credit' ? ' on' : ''}" href="/t/${esc(tenant.slug)}/e/sales_invoices?flag=credit">${esc(L(lang, 'إشعارات مدينة', 'Credit notes'))}</a>
      </div>`
    : ''}
  ${listHtml}`
  return tenantPage(ctx, {
    title: lang === 'en' ? ent.en : ent.ar,
    active: mod.key,
    body,
    flash,
    searchValue: q || '',
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: lang === 'en' ? mod.en || '' : mod.ar || '', href: moduleHref(tenant, mod) },
      { label: lang === 'en' ? ent.en : ent.ar },
    ],
  })
}

// ─────────────────────────────────────────────────────────────── status bar + chatter
function statusBar(ctx, entKey, rec, ent, extraActions) {
  if (!ent.doc || !rec.id) return ''
  const { tenant, lang } = ctx
  const CHT = require('./chatter')
  const money = ['sales_invoices', 'purchase_bills'].includes(entKey)
  const seq = ['draft', 'pending', 'posted']
  // invoices and bills walk the money states the way Odoo does: posted, then
  // partially paid, then paid. Returns stop at posted, they carry no payment.
  if (money) seq.push('in_payment', 'paid')
  const cur = rec.status || 'draft'
  const label = (s) => (s === 'in_payment' ? L(lang, 'مدفوعة جزئياً', 'Partially paid') : CHT.statusLabel(s))
  const partial = money && cur === 'posted' && Number(rec.paid_total || 0) > 0 && Number(rec.remaining || 0) > 0.004
  let idx = seq.indexOf(partial ? 'in_payment' : cur)
  if (['cancel', 'cancelled'].includes(cur)) idx = -1
  const curKey = partial ? 'in_payment' : cur
  const steps = seq
    .map((s, i) => `<span class="st-step${i <= idx ? ' on' : ''}${s === curKey ? ' cur' : ''}">${esc(label(s))}</span>`)
    .join('<span class="st-sep">›</span>')
  const actions = []
  if (cur === 'draft' || cur === 'pending') {
    actions.push(`<form method="post" action="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(rec.id)}/approve" style="margin:0">
      <button class="btn btn-sm" type="submit">${esc(L(lang, 'ترحيل المستند', 'Post it'))}</button></form>`)
  }
  if (['sales_invoices', 'purchase_bills'].includes(entKey) && cur !== 'paid') {
    actions.push(`<a class="btn btn-sm btn-line" href="/t/${esc(tenant.slug)}/pay/${esc(entKey)}/${esc(rec.id)}">${esc(L(lang, 'تسجيل دفعة', 'Register payment'))}</a>`)
  }
  // a cancelled document reads as cancelled, not as a dim track with nothing on
  if (['cancel', 'cancelled'].includes(cur)) {
    return `<div class="statusbar">
    <div class="st-track"><span class="st-step cur" style="background:#fee2e2;color:#b91c1c;border-color:#fecaca">${esc(L(lang, 'ملغي', 'Cancelled'))}</span>
      <span class="muted" style="margin-inline-start:10px">${esc(rec.number || '')}</span></div>
    <div class="st-actions">${actions.join('')}${extraActions || ''}</div>
  </div>`
  }
  return `<div class="statusbar">
    <div class="st-track">${steps}</div>
    <div class="st-actions">${actions.join('')}${extraActions || ''}</div>
  </div>`
}

function chatterCard(ctx, entKey, rec) {
  if (!rec.id) return ''
  const { tenant, lang } = ctx
  const CHT = require('./chatter')
  const entries = CHT.list(tenant, entKey, rec.id)
  const rows = entries.length
    ? entries
        .slice(0, 40)
        .map(
          (e) => `<div class="tl-row">
        <span class="tl-dot ${e.type === 'note' ? 'tl-brand' : ''}"></span>
        <div class="tl-main">
          <div class="tl-head"><b>${esc(e.by || '')}</b><span class="muted">${esc(fmtDate(e.at, lang))}</span></div>
          <div class="tl-detail">${esc(e.body)}</div>
        </div>
      </div>`
        )
        .join('')
    : `<div class="empty">${esc(L(lang, 'لا ملاحظات ولا تغييرات مسجلة بعد', 'No notes or tracked changes yet'))}</div>`
  return card(
    L(lang, 'سجل المستند', 'Chatter'),
    `<form method="post" action="/t/${esc(tenant.slug)}/chatter/${esc(entKey)}/${esc(rec.id)}" style="margin-bottom:12px">
      <div class="field"><textarea name="body" rows="2" placeholder="${esc(L(lang, 'اكتب ملاحظة داخلية على المستند…', 'Log an internal note on this record…'))}"></textarea></div>
      <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm btn-line" type="submit">${esc(L(lang, 'إضافة ملاحظة', 'Post note'))}</button></div>
    </form>
    <div class="chatter">${rows}</div>`
  )
}

// ─────────────────────────────────────────────────────────────── entity form
// What the party already owes or is owed: on a new vendor bill this is the
// received-but-unbilled orders plus the open bills; on a new customer invoice it
// is the open invoices. The user decides whether the old ones settle with this
// document or whether it stands alone.
// Service lines on a bill or an invoice: the user adds whatever is charged
// besides the goods (transport, shipping, labour, any other service), each with
// its own quantity, price and tax, and the total rolls into the document money.
function servicesCard(ctx, entKey, rec) {
  const { tenant, lang } = ctx
  const isBill = entKey === 'purchase_bills'
  const taxes = (tenant.collections.taxes || []).filter((x) => x && x.rate != null && x.rate !== '')
  const defTax = tenant.settings && tenant.settings.taxRate != null && tenant.settings.taxRate !== '' ? Number(tenant.settings.taxRate) : 0
  const accs = (tenant.collections.accounts || []).filter((a) => a.type === 'expense')
  const rows = rec.services && rec.services.length ? rec.services : [{}]
  const taxOpts = (sel) =>
    `<option value="0"${Number(sel || 0) === 0 ? ' selected' : ''}>${esc(L(lang, 'بدون ضريبة', 'No tax'))}</option>` +
    taxes
      .map((x) => `<option value="${esc(Number(x.rate))}"${Number(sel || 0) === Number(x.rate) ? ' selected' : ''}>${esc((lang === 'en' ? x.en || x.ar : x.ar || x.en) || '')} ${esc(Number(x.rate))}%</option>`)
      .join('')
  const rowHtml = (s) =>
    `<tr>
      <td><input name="svc_desc" value="${esc(s.desc || '')}" placeholder="${esc(L(lang, 'تكلفة نقل', 'Transport cost'))}"/></td>
      <td style="width:90px"><input name="svc_qty" type="number" step="0.01" value="${esc(s.qty != null && s.qty !== '' ? s.qty : 1)}" oninput="svcCalc()"/></td>
      <td style="width:120px"><input name="svc_price" type="number" step="0.01" value="${esc(s.price != null && s.price !== '' ? s.price : '')}" oninput="svcCalc()"/></td>
      <td style="width:150px"><select name="svc_tax" onchange="svcCalc()">${taxOpts(s.tax_pct != null ? s.tax_pct : defTax)}</select></td>
      ${
        isBill
          ? `<td style="width:170px"><select name="svc_account">${accs
              .map((a) => `<option value="${esc(a.code)}"${String(s.account || '5600') === String(a.code) ? ' selected' : ''}>${esc(a.code + ' · ' + (lang === 'en' ? a.en : a.ar))}</option>`)
              .join('')}</select></td>`
          : ''
      }
      <td class="end" style="width:100px"><b class="svc-amt num">0.00</b></td>
      <td style="width:44px"><button type="button" class="ghost-btn" onclick="this.closest('tr').remove();svcCalc()">×</button></td>
    </tr>`
  return `<div class="card" id="svcCard" style="margin-top:14px">
    <div class="card-head"><h2>${esc(L(lang, 'بنود خدمية', 'Service lines'))}</h2>
      <button class="ghost-btn" type="button" onclick="addSvc()">${esc(L(lang, 'إضافة خدمة', 'Add a service'))} +</button></div>
    <div class="card-body flush"><div class="table-wrap"><table class="table" id="svcTable">
      <thead><tr>
        <th>${esc(L(lang, 'الوصف', 'Description'))}</th>
        <th>${esc(L(lang, 'الكمية', 'Qty'))}</th>
        <th>${esc(L(lang, 'سعر الوحدة', 'Unit price'))}</th>
        <th>${esc(L(lang, 'الضريبة', 'Tax'))}</th>
        ${isBill ? `<th>${esc(L(lang, 'حساب المصروف', 'Expense account'))}</th>` : ''}
        <th class="end">${esc(L(lang, 'الإجمالي', 'Amount'))}</th><th></th>
      </tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div></div>
    <div class="card-body" style="border-top:1px solid #eef2f7"><span class="muted" style="font-size:12px">${esc(
      L(lang, 'أي تكلفة غير البضاعة (نقل، شحن، عمالة، خدمات) تكتبها هنا وتُضاف لإجمالي المستند وتنزل في القيد على حسابها', 'Anything charged besides the goods (transport, shipping, labour, services) goes here, adds to the document total and posts to its own account')
    )}</span></div>
  </div>
  <script>
  function addSvc(){
    var tb=document.querySelector('#svcTable tbody');
    var tpl=tb.querySelector('tr'); if(!tpl) return;
    var r=tpl.cloneNode(true);
    r.querySelectorAll('input').forEach(function(i){ if(i.name==='svc_qty'){i.value=1} else {i.value=''} });
    tb.appendChild(r); svcCalc();
  }
  function svcCalc(){ if(typeof calcTotals==='function') calcTotals(); }
  svcCalc();
  </script>`
}

// The additional-costs invoice that belongs to this goods invoice: its own
// document, number, due date, payment status and outstanding, opened from here.
function extraCostCard(ctx, entKey, rec) {
  const linkKey = entKey === 'sales_invoices' ? 'extra_invoices' : entKey === 'purchase_bills' ? 'extra_bills' : ''
  if (!linkKey) return ''
  const { tenant, lang } = ctx
  const cur = tenant.currency
  const linked = (tenant.collections[linkKey] || []).find((d) => d.source_id === rec.id) || null
  const svcCount = (rec.services || []).length
  const head = `<div class="card-head"><h2>${esc(L(lang, 'تكاليف إضافية', 'Additional costs'))}</h2>${
    linked ? `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(linkKey)}/${esc(linked.id)}">${esc(L(lang, 'افتح الفاتورة', 'Open the invoice'))}</a>` : ''
  }</div>`
  if (!rec.id) {
    return `<div class="card" id="extraCostCard" style="margin-top:14px">${head}
      <div class="card-body"><p class="muted" style="margin:0">${esc(
        L(lang, 'احفظ الفاتورة الأول، وبعدها تقدر تعمل فاتورة التكاليف الإضافية (نقل، شحن، عمالة) كمستند لوحده بيتسدد لوحده.', 'Save the invoice first, then you can raise the additional-costs invoice (transport, shipping, labour) as its own document that settles on its own.')
      )}</p></div></div>`
  }
  if (linked) {
    return `<div class="card" id="extraCostCard" style="margin-top:14px">${head}
      <div class="card-body flush"><div class="table-wrap"><table class="table"><thead><tr>
        <th>${esc(L(lang, 'الرقم', 'Number'))}</th><th>${esc(L(lang, 'التاريخ', 'Date'))}</th>
        <th>${esc(L(lang, 'الاستحقاق', 'Due'))}</th><th>${esc(L(lang, 'الحالة', 'Status'))}</th>
        <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th><th class="end">${esc(L(lang, 'المتبقي', 'Remaining'))}</th>
        </tr></thead><tbody><tr>
        <td><a class="mono" href="/t/${esc(tenant.slug)}/e/${esc(linkKey)}/${esc(linked.id)}">${esc(linked.number || '')}</a></td>
        <td>${esc(fmtDate(linked.date, lang))}</td>
        <td>${esc(fmtDate(linked.due_date || '', lang))}</td>
        <td>${esc(linked.status || '')}</td>
        <td class="end"><b class="num">${esc(money(linked.total, cur, lang))}</b></td>
        <td class="end"><b class="num">${esc(money(linked.remaining, cur, lang))}</b></td>
        </tr></tbody></table></div></div>
      <div class="card-body" style="border-top:1px solid #eef2f7"><span class="muted" style="font-size:12px">${esc(
        L(lang, 'الفاتورة دي للبضاعة بس. التكاليف الإضافية مستند منفصل بيتسدد لوحده ويظهر في كشف حساب الطرف.', 'This invoice covers the goods only. Additional costs are a separate document, settled on its own and shown on the party statement.')
      )}</span></div></div>`
  }
  return `<div class="card" id="extraCostCard" style="margin-top:14px">${head}
    <div class="card-body">
      <p class="muted" style="margin:0 0 10px">${esc(
        svcCount
          ? L(lang, 'عندك ' + svcCount + ' بند خدمة على الفاتورة دي. اعمل بيهم فاتورة تكاليف إضافية منفصلة برقمها واستحقاقها وسدادها.', 'You have ' + svcCount + ' service line(s) on this invoice. Turn them into a separate additional-costs invoice with its own number, due date and settlement.')
          : L(lang, 'فاتورة التكاليف الإضافية بتتعمل من هنا: نقل، شحن، عمالة — مستند لوحده بيتسدد لوحده.', 'Raise the additional-costs invoice from here: transport, shipping, labour — its own document, settled on its own.')
      )}</p>
      <button class="btn" type="submit" formaction="/t/${esc(tenant.slug)}/e/${esc(entKey)}/${esc(rec.id)}/extra-cost" formmethod="post">${esc(L(lang, 'إنشاء فاتورة تكاليف إضافية', 'Create the additional-costs invoice'))}</button>
    </div></div>`
}

// The other half of that link: the extra-costs document points back at its goods invoice.
function extraCostSourceCard(ctx, entKey, rec) {
  if (!['extra_invoices', 'extra_bills'].includes(entKey) || !rec.source_id) return ''
  const { tenant, lang } = ctx
  return `<div class="card" style="margin-top:14px"><div class="card-head"><h2>${esc(L(lang, 'الفاتورة الأصلية', 'Source invoice'))}</h2></div>
    <div class="card-body"><a class="mono" href="/t/${esc(tenant.slug)}/e/${esc(rec.source_entity || 'sales_invoices')}/${esc(rec.source_id)}">${esc(rec.source_number || '')}</a>
    <span class="muted" style="font-size:12px;margin-inline-start:10px">${esc(L(lang, 'الفاتورة دي بتتسدد لوحدها، منفصلة عن فاتورة البضاعة.', 'This invoice settles on its own, separate from the goods invoice.'))}</span></div></div>`
}

function outstandingBlock(ctx, entKey, rec) {
  const { tenant, lang } = ctx
  const c = tenant.collections
  const cur = tenant.currency
  const isBill = entKey === 'purchase_bills'
  const partners = isBill ? c.suppliers || [] : c.customers || []
  const docs = (isBill ? c.purchase_bills || [] : c.sales_invoices || []).concat((isBill ? c.extra_bills : c.extra_invoices) || [])
  const orders = isBill ? c.purchase_orders || [] : c.quotations || []
  const todayStr = new Date().toISOString().slice(0, 10)

  const rows = []
  for (const p of partners) {
    if (isBill) {
      // received and not yet billed
      for (const o of orders) {
        if (o.partner_id !== p.id) continue
        if (!['purchase', 'received'].includes(o.state) || o.bill_id) continue
        rows.push({
          partner: p.id,
          kind: 'order',
          id: o.id,
          ref: o.number,
          date: o.date || '',
          amount: Number(o.total || 0),
          label: L(lang, 'أمر شراء', 'Purchase order'),
          href: '/t/' + tenant.slug + '/purchases/' + o.id,
        })
      }
    }
    for (const d of docs) {
      if (d.partner_id !== p.id) continue
      if (['draft', 'cancel', 'cancelled', 'paid'].includes(d.status)) continue
      if (!(Number(d.remaining || 0) > 0.005)) continue
      rows.push({
        partner: p.id,
        kind: 'doc',
        id: d.id,
        ref: d.number,
        date: d.due_date || d.date || '',
        amount: Number(d.remaining || 0),
        label: isBill ? L(lang, 'فاتورة مورد', 'Vendor bill') : L(lang, 'فاتورة بيع', 'Invoice'),
        href: '/t/' + tenant.slug + '/e/' + entKey + '/' + d.id,
      })
    }
  }
  if (!rows.length) return ''

  const rowsHtml = rows
    .map(
      (r) => `<tr data-partner="${esc(r.partner)}" data-amount="${esc(r.amount)}" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}">
      <td>${esc(r.label)}</td>
      <td><a class="mono" href="${esc(r.href)}">${esc(r.ref)}</a></td>
      <td>${esc(fmtDate(r.date, lang))}${r.date && r.date < todayStr ? ` · <span style="color:#b91c1c">${esc(L(lang, 'متأخر', 'late'))}</span>` : ''}</td>
      <td class="end"><b class="num">${esc(money(r.amount, cur, lang))}</b></td>
      <td><input type="checkbox" name="settle_ids" value="${esc(r.id)}" data-kind="${esc(r.kind)}" checked onchange="outstandingSum()"/></td>
    </tr>`
    )
    .join('')

  return `<div class="card" style="margin-top:14px" id="outstanding-card">
    <div class="card-head"><h2>${esc(isBill ? L(lang, 'المستحق على المورد', 'Outstanding with the vendor') : L(lang, 'المستحق على العميل', 'Outstanding with the customer'))}</h2>
      <span class="muted" id="outstanding-total">—</span></div>
    <div class="card-body">
      <p class="muted" style="margin:0 0 8px">${esc(
        isBill
          ? L(lang, 'أوامر الشراء المستلمة وغير المفوترة، وفواتير المورد المفتوحة. اختار اللي يتحسب مع الفاتورة دي.', 'Received orders not yet billed, and open vendor bills. Pick what settles with this bill.')
          : L(lang, 'فواتير العميل المفتوحة والمتأخرة. اختار اللي يتحسب مع الفاتورة دي.', 'The customer\'s open and overdue invoices. Pick what settles with this invoice.')
      )}</p>
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'النوع', 'Type'))}</th>
          <th>${esc(L(lang, 'المستند', 'Document'))}</th>
          <th>${esc(L(lang, 'التاريخ / الاستحقاق', 'Date / due'))}</th>
          <th class="end">${esc(L(lang, 'المتبقي', 'Remaining'))}</th>
          <th>${esc(L(lang, 'ضم', 'Include'))}</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
      <div class="form-grid one" style="margin-top:10px">
        <div class="field"><label>${esc(L(lang, 'الفاتورة دي', 'This document'))}</label>
          <select name="settle_choice" id="settle-choice">
            <option value="new">${esc(L(lang, 'الفاتورة الجديدة بس', 'The new document only'))}</option>
            <option value="include">${esc(L(lang, 'أضم المستحق القديم وأسدده معاها', 'Include the old outstanding and settle it together'))}</option>
          </select></div>
      </div>
    </div>
    <script>
    (function(){
      function partnerSel(){
        return document.querySelector('select[name="partner_id"]');
      }
      function outstandingSum(){
        var sel = partnerSel();
        var pid = sel ? sel.value : '';
        var total = 0;
        document.querySelectorAll('#outstanding-card tbody tr').forEach(function(tr){
          var mine = !pid || tr.getAttribute('data-partner') === pid;
          tr.style.display = mine ? '' : 'none';
          var cb = tr.querySelector('input[name="settle_ids"]');
          var choice = document.getElementById('settle-choice');
          if (cb) cb.disabled = !mine || (choice && choice.value !== 'include');
          if (mine && cb && cb.checked) total += Number(tr.getAttribute('data-amount') || 0);
        });
        var box = document.getElementById('outstanding-total');
        if (box) box.textContent = total ? total.toFixed(2) : '—';
      }
      var sel = partnerSel();
      if (sel) sel.addEventListener('change', outstandingSum);
      var choice = document.getElementById('settle-choice');
      if (choice) choice.addEventListener('change', outstandingSum);
      outstandingSum();
    })();
    </script>
  </div>`
}

function entityForm(ctx, entKey, rec, err) {
  const { tenant, lang, t } = ctx
  const ind = tenant.industryRef
  const ent = ind.entities[entKey]
  const mod = moduleOfEntity(ind, entKey) || { key: '' }
  const isNew = !rec.id
  const refs = {}
  for (const f of ent.fields) {
    if (f.type === 'ref') refs[f.ref] = (tenant.collections[f.ref] || []).map((r) => ({ id: r.id, name: r.name || r.number || '' }))
  }
  const _st = tenant.settings || {}
  const brandLogo = _st.logo && _st.logo.data
    ? `<img src="data:${esc(_st.logo.mime)};base64,${esc(_st.logo.data)}" alt="" style="height:44px;border-radius:8px;object-fit:contain"/>`
    : `<span style="width:44px;height:44px;border-radius:8px;border:1px dashed #cbd5e1;display:inline-flex;align-items:center;justify-content:center;color:#94a3b8;font-size:10px">${esc(L(lang, 'شعار', 'Logo'))}</span>`
  const isInvoice = entKey === 'sales_invoices' && ent.fields.some((f) => f.tab)
  const tabFields = (tab) => ent.fields.filter((f) => !f.hidden && (f.tab || 'main') === tab)
  const shownFields = ent.fields.filter((f) => !f.hidden)
  const fieldsHtml = (isInvoice ? tabFields('main') : shownFields).map((f) => fieldInput(f, rec[f.key], { lang, refs })).join('')
  // Odoo-style layout: two aligned columns, each a titled group separated by a rule
  const group = (title, list) =>
    list.length
      ? `<div class="osection">${title ? `<h4>${esc(title)}</h4>` : ''}${list.map((f) => fieldInput(f, rec[f.key], { lang, refs })).join('')}</div>`
      : ''
  const twoCols = (list, tA, tB) => {
    const half = Math.ceil(list.length / 2)
    return `<div class="oform">
      <div class="ocol">${group(tA, list.slice(0, half))}</div>
      <div class="ocol">${group(tB, list.slice(half))}</div>
    </div>`
  }
  const mainList = isInvoice ? tabFields('main') : shownFields
  const mainFieldsCard = `<div class="card"><div class="card-body">${twoCols(mainList, L(lang, 'البيانات الأساسية', 'Main data'), L(lang, 'تفاصيل إضافية', 'More details'))}</div></div>`
  const outstanding = isNew && ['purchase_bills', 'sales_invoices'].includes(entKey) ? outstandingBlock(ctx, entKey, rec) : ''
  const svcCard = ['purchase_bills', 'sales_invoices'].includes(entKey) ? servicesCard(ctx, entKey, rec) : ''
  const extraCard = extraCostCard(ctx, entKey, rec) + extraCostSourceCard(ctx, entKey, rec)

  let linesHtml = ''
  if (ent.doc && (ent.journalType === 'receipt' || ent.journalType === 'payment')) {
    const refKey = ent.journalType === 'receipt' ? 'sales_invoices' : 'purchase_bills'
    const pKey = ent.journalType === 'receipt' ? 'customers' : 'suppliers'
    const partners = tenant.collections[pKey] || []
    const extraKey = refKey === 'sales_invoices' ? 'extra_invoices' : 'extra_bills'
    const docs = (tenant.collections[refKey] || []).concat(tenant.collections[extraKey] || []).filter((d) => d.status !== 'draft' && Number(d.remaining || 0) > 0)
    const allocated = {}
    let allocTotal = 0
    for (const l of rec.lines || []) {
      if (l.invoice_id) allocated[l.invoice_id] = Number(l.amount || 0)
      allocTotal += Number(l.amount || 0) || 0
    }
    const rowsHtml = docs
      .map(
        (d) => `<tr data-partner="${esc(d.partner_id)}">
        <td class="mono">${esc(d.number || '')}</td>
        <td>${esc(fmtDate(d.date, lang))}</td>
        <td>${esc((partners.find((p) => p.id === d.partner_id) || {}).name || '')}</td>
        <td class="end"><span class="num">${esc(money(d.base_total, tenant.currency, lang))}</span></td>
        <td class="end"><span class="num">${esc(money(d.paid_total, tenant.currency, lang))}</span></td>
        <td class="end"><b class="num conv" data-base="${esc(String(d.remaining || 0))}" data-inv="${esc(d.currency || tenant.currency)}">${esc(money(d.remaining, tenant.currency, lang))}</b></td>
        <td style="width:160px">
          <input type="hidden" name="line_invoice_id" value="${esc(d.id)}"/>
          <input name="line_amount" type="number" step="0.01" min="0" value="${allocated[d.id] ? esc(allocated[d.id]) : ''}" placeholder="0.00" oninput="sumAlloc()"/>
        </td>
      </tr>`
      )
      .join('')
    linesHtml = `<div class="card"><div class="card-head"><h2>${esc(lang === 'en' ? ent.lines.en : ent.lines.ar)}</h2>
      <span class="muted" style="font-size:12px">${esc(L(lang, 'اكتب المبلغ المخصص لكل فاتورة — المتبقي يظهر لكل سطر', 'Enter the amount allocated to each invoice — remaining is shown per line'))}</span></div>
      <div class="card-body flush"><div class="table-wrap"><table class="table" id="allocTable">
        <thead><tr>
          <th>${esc(L(lang, 'المستند', 'Document'))}</th><th>${esc(L(lang, 'التاريخ', 'Date'))}</th><th>${esc(L(lang, 'الطرف', 'Party'))}</th>
          <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th><th class="end">${esc(L(lang, 'المسدّد', 'Paid'))}</th>
          <th class="end">${esc(L(lang, 'المتبقي', 'Remaining'))}</th><th>${esc(L(lang, 'المبلغ المخصص', 'Allocated'))}</th>
        </tr></thead><tbody>${rowsHtml}<tr id="allocNoRows" style="display:none"><td colspan="7" class="muted" style="text-align:center;padding:18px">${esc(L(lang, 'مفيش فواتير مفتوحة على الطرف المختار — السند بيتسجل بدون توزيع', 'No open invoices for the selected party — the voucher is saved without allocation'))}</td></tr></tbody></table></div></div>
      <div class="card-body" style="border-top:1px solid #eef2f7"><div class="totals-box">
        <div class="totals-final"><span>${esc(L(lang, 'إجمالي السند', 'Voucher total'))}</span><b id="allocSum" data-initial="${esc(String(allocTotal))}">${esc(money(allocTotal, tenant.currency, lang))}</b></div>
      </div></div></div>
      <script>
      var RATES = ${JSON.stringify(Object.fromEntries((require('./trading').settings(tenant).currencies || []).map((c) => [c.code, Number(c.rate) || 1])))};
      function voucherCur(){var sel=document.querySelector('[name=currency]');return (sel&&sel.value)?sel.value:'${esc(tenant.currency)}'}
      function convertAll(){
        var vc=voucherCur(), vr=RATES[vc]||1;
        document.querySelectorAll('#allocTable .conv').forEach(function(el){
          var base=parseFloat(el.getAttribute('data-base')||0)||0;
          var ir=RATES[el.getAttribute('data-inv')]||1;
          var amt=(base/ir)*vr;
          el.textContent=amt.toLocaleString('en-US',{maximumFractionDigits:2})+(vc!=='${esc(tenant.currency)}'?' '+vc:'');
        });
      }
      function sumAlloc(){var t=0,n=0;document.querySelectorAll('#allocTable [name=line_amount]').forEach(function(i){
          var v=(i.value||'').trim(); if(v==='')return; t+=parseFloat(v)||0; n++;});
        var el=document.getElementById('allocSum');
        if(el){var ini=parseFloat(el.getAttribute('data-initial')||0)||0;
          el.textContent=(n?t:ini).toFixed(2)+' '+voucherCur();}}
      function filterAlloc(){var p=(document.querySelector('[name=partner_id]')||{}).value;var shown=0;
        document.querySelectorAll('#allocTable tbody tr').forEach(function(tr){
          if(!tr.hasAttribute('data-partner'))return;
          var vis=(!p||tr.getAttribute('data-partner')===p);tr.style.display=vis?'':'none';if(vis)shown++;});
        var msg=document.getElementById('allocNoRows'); if(msg) msg.style.display=shown?'none':'';}
      document.addEventListener('change',function(e){if(e.target.name==='partner_id')filterAlloc(); if(e.target.name==='currency'){convertAll();sumAlloc();}});
      filterAlloc(); convertAll(); sumAlloc();
      </script>`
  } else if (ent.doc && ent.lines) {
    const lf = ent.lines.fields
    const hasExtras = ent.fields.some((f) => f.key === 'extra_transport' || f.key === 'extra_labour')
    const hasServices = entKey === 'purchase_bills' || entKey === 'sales_invoices'
    const st = require('./trading').settings(tenant)
    const lines = rec.lines && rec.lines.length ? rec.lines : [{}]
    const refOpts = (f, line) =>
      `<option value=""></option>` +
      (tenant.collections[f.ref] || [])
        .map((r) => {
          let label = r.name || r.number || r.title || ''
          if (f.ref === 'products') {
            const onHand = require('./trading').stockOf(tenant, r.id)
            if (r.item_type === 'service') label += ' · ' + L(lang, 'خدمي', 'service')
            else label += ' · ' + L(lang, 'رصيد', 'on hand') + ': ' + onHand
            if (r.price_wholesale) label += ' · ' + L(lang, 'قطاعي', 'retail') + ' ' + r.price + ' / ' + L(lang, 'جملة', 'wholesale') + ' ' + r.price_wholesale
            if (r.sell_by_carton === 'yes' && r.carton_price) label += ' · ' + L(lang, 'كرتون', 'carton') + ': ' + r.carton_price
          }
          if (f.ref === 'product_sizes') {
            label += ' · ' + L(lang, 'قطاعي', 'retail') + ' ' + Number(r.price_retail || 0) + ' / ' + L(lang, 'جملة', 'wholesale') + ' ' + Number(r.price_wholesale || 0)
          }
          const extra = f.ref === 'sales_invoices' || f.ref === 'purchase_bills' ? ` data-partner="${esc(r.partner_id || '')}"` : ''
          return `<option value="${esc(r.id)}"${line[f.key] === r.id ? ' selected' : ''}${extra}>${esc((r.number ? r.number + ' · ' : '') + label)}</option>`
        })
        .join('')
    const cell = (f, line) => {
      if (f.type === 'ref')
        return `<select name="line_${esc(f.key)}" style="width:${f.key === 'size_id' ? 120 : 190}px;max-width:100%">${refOpts(f, line)}</select>`
      if (f.type === 'money' || f.type === 'number')
        return `<input name="line_${esc(f.key)}" type="number" step="${f.type === 'money' ? '0.01' : '1'}" value="${esc(line[f.key] != null ? line[f.key] : 0)}"/>`
      return `<input name="line_${esc(f.key)}" value="${esc(line[f.key] || '')}"/>`
    }
    const rowHtml = (l) =>
      `<tr>${lf.map((f) => `<td style="${f.type === 'ref' ? (f.key === 'size_id' ? 'width:130px' : 'width:200px') : f.type === 'text' ? 'width:130px' : 'width:100px'}">${cell(f, l)}</td>`).join('')}
        <td style="width:40px"><button class="btn btn-sm btn-danger" type="button" onclick="this.closest('tr').remove();calcTotals()">×</button></td></tr>`
    const taxPct = Number(st.taxRate || 0)
    // Prices per product and per size: a sale prices from retail or wholesale, a
    // purchase from the item cost.
    const PMETA = {}
    for (const p of tenant.collections.products || []) {
      PMETA[p.id] = {
        n: p.name || '',
        r: Number(p.price || 0),
        w: Number(p.price_wholesale != null && p.price_wholesale !== '' ? p.price_wholesale : p.price || 0),
        c: Number(p.cost || 0),
        s: p.item_type === 'service' ? 1 : 0,
      }
    }
    const SMETA = {}
    for (const z of tenant.collections.product_sizes || []) {
      SMETA[z.id] = {
        n: z.name || z.size || '',
        p: z.product_id || '',
        r: Number(z.price_retail || 0),
        w: Number(z.price_wholesale != null && z.price_wholesale !== '' ? z.price_wholesale : z.price_retail || 0),
      }
    }
    const priceMode = ent.direction === 'purchase' || ent.journalType === 'purchase_return' ? 'cost' : 'sale'
    linesHtml = `<div class="card"><div class="card-head"><h2>${esc(lang === 'en' ? ent.lines.en : ent.lines.ar)}</h2>
      <button class="ghost-btn" type="button" onclick="addLine()">${esc(t('add'))} +</button></div>
      <div class="card-body flush"><div class="table-wrap"><table class="table" id="linesTable" style="table-layout:fixed">
      <thead><tr>${lf.map((f) => '<th>' + esc(lang === 'en' ? f.en : f.ar) + '</th>').join('')}<th></th></tr></thead>
      <tbody>${lines.map(rowHtml).join('')}</tbody></table></div></div>
      <div class="card-body" style="border-top:1px solid #eef2f7">
        <div class="totals-box">
          <div><span>${esc(L(lang, 'الإجمالي قبل الخصم', 'Subtotal'))}</span><b id="tSub">0</b></div>
          <div><span>${esc(L(lang, 'خصم البنود', 'Line discounts'))}</span><b id="tDisc">0</b></div>
          <div><span>${esc(L(lang, 'خصم على الإجمالي', 'Total discount'))}</span><b id="tInvDisc">0</b></div>
          <div><span>${esc(L(lang, 'قبل الضريبة', 'Net'))}</span><b id="tNet">0</b></div>
          <div><span>${esc(L(lang, 'الضريبة', 'VAT'))} ${esc(String(taxPct))}%</span><b id="tVat">0</b></div>
          ${hasExtras ? `<div><span>${esc(L(lang, 'مصاريف نقل وتحميل', 'Transport & labour'))}</span><b id="tExtra">0</b></div>` : ''}
          ${hasServices ? `<div><span>${esc(L(lang, 'بنود خدمية', 'Services'))}</span><b id="tSvc">0</b></div>` : ''}
          <div class="totals-final"><span>${esc(L(lang, 'الإجمالي', 'Total'))}</span><b id="tTotal">0</b></div>
        </div>
      </div></div>
      <script>
      var TAX = ${Number(taxPct) / 100};
      var PMETA = ${JSON.stringify(PMETA)};
      var SMETA = ${JSON.stringify(SMETA)};
      var PRICE_MODE = '${priceMode}';
      function priceFor(pid, sid){
        var pt = (document.querySelector('[name=price_type]') || {}).value || 'retail';
        if (PRICE_MODE === 'cost') { var mm = PMETA[pid] || {}; return mm.c || 0 }
        if (sid && SMETA[sid]) { var z = SMETA[sid]; return pt === 'wholesale' ? (z.w || z.r || 0) : (z.r || 0) }
        var m = PMETA[pid] || {};
        return pt === 'wholesale' ? (m.w || m.r || 0) : (m.r || 0);
      }
      function labelFor(pid, sid){
        var z = sid && SMETA[sid];
        if (z) return z.n || '';
        return (PMETA[pid] || {}).n || '';
      }
      function rowFill(tr, force){
        if (!tr || !tr.querySelector) return;
        var p = tr.querySelector('[name=line_product_id]'); if (!p) return;
        var s = tr.querySelector('[name=line_size_id]');
        var pr = tr.querySelector('[name=line_price]');
        var d = tr.querySelector('[name=line_desc]');
        var pid = p.value, sid = s ? s.value : '';
        if (d && !d.value) d.value = labelFor(pid, sid);
        if (pr && (force || !parseFloat(pr.value || 0))) pr.value = priceFor(pid, sid);
      }
      document.addEventListener('change', function(e){
        var n = (e.target && e.target.name) || '';
        if (n === 'line_size_id') {
          var tr = e.target.closest('tr');
          var z = SMETA[e.target.value];
          var p = tr && tr.querySelector('[name=line_product_id]');
          if (z && p && z.p) p.value = z.p;
          rowFill(tr, true); calcTotals(); return;
        }
        if (n === 'line_product_id') { rowFill(e.target.closest('tr'), true); calcTotals(); return; }
        if (n === 'price_type') { document.querySelectorAll('#linesTable tbody tr').forEach(function(r){ rowFill(r, true) }); calcTotals(); }
      });
      function addLine(){var b=document.querySelector('#linesTable tbody');var r=b.rows[0].cloneNode(true);
        r.querySelectorAll('input').forEach(function(i){if(i.type==='number'){i.value=(i.name==='line_qty')?1:0}else{i.value=''}});
        r.querySelectorAll('select').forEach(function(s){s.value=''});b.appendChild(r);calcTotals();}
      function num(n){return isFinite(n)?n:0}
      function calcTotals(){
        var rows=document.querySelectorAll('#linesTable tbody tr'),sub=0,disc=0;
        rows.forEach(function(r){
          var q=num(parseFloat((r.querySelector('[name=line_qty]')||{}).value||0));
          var p=num(parseFloat((r.querySelector('[name=line_price]')||{}).value||0));
          var d=num(parseFloat((r.querySelector('[name=line_discount_pct]')||{}).value||0));
          var a=num(parseFloat((r.querySelector('[name=line_amount]')||{}).value||0));
          if(a){sub+=a;return}
          var g=q*p;sub+=g;disc+=g*d/100;
        });
        var dt=document.querySelector('[name=discount_type]'),dv=document.querySelector('[name=discount_value]');
        var after=sub-disc, inv=0;
        if(dt&&dv){var v=num(parseFloat(dv.value||0)); if(dt.value==='percent')inv=after*v/100; else if(dt.value==='amount')inv=v;}
        var svcN=0,svcV=0;
        document.querySelectorAll('#svcTable tbody tr').forEach(function(r){
          var sq=num(parseFloat((r.querySelector('[name=svc_qty]')||{}).value||0));
          var sp=num(parseFloat((r.querySelector('[name=svc_price]')||{}).value||0));
          var stx=num(parseFloat((r.querySelector('[name=svc_tax]')||{}).value||0));
          var sa=sq*sp; svcN+=sa; svcV+=sa*stx/100;
          var cell=r.querySelector('.svc-amt'); if(cell) cell.textContent=sa.toFixed(2);
        });
        var net=after-inv, vat=net*TAX;
        function fmt(x){return x.toFixed(2)}
        document.getElementById('tSub').textContent=fmt(sub);
        document.getElementById('tDisc').textContent=fmt(disc);
        var idEl=document.getElementById('tInvDisc'); if(idEl) idEl.textContent=fmt(inv);
        document.getElementById('tNet').textContent=fmt(net+svcN);
        document.getElementById('tVat').textContent=fmt(vat+svcV);
        var xt=num(parseFloat((document.querySelector('[name=extra_transport]')||{}).value||0));
        var xl=num(parseFloat((document.querySelector('[name=extra_labour]')||{}).value||0));
        var exEl=document.getElementById('tExtra'); if(exEl) exEl.textContent=fmt(xt+xl);
        var svEl=document.getElementById('tSvc'); if(svEl) svEl.textContent=fmt(svcN);
        document.getElementById('tTotal').textContent=fmt(net+vat+svcN+svcV+xt+xl);
      }
      document.addEventListener('input',function(e){var nm=(e.target.name||'');if(e.target.closest('#linesTable')||nm.indexOf('discount')===0||nm.indexOf('extra_')===0||nm.indexOf('svc_')===0)calcTotals()});
      calcTotals();
      </script>`
  }

  let docActions = ''
  let tabsHtml = linesHtml
  let tabsScript = ''
  if (isInvoice) {
    const otherFields = tabFields('other')
    const batchFields = tabFields('batch')
    const je = (tenant.collections.journal || []).filter((j) => j.sourceId === rec.id)
    const jeRows = []
    for (const e of je) for (const l of e.lines || []) jeRows.push(Object.assign({}, l, { entry: e.number, acc: (tenant.collections.accounts || []).find((a) => a.id === l.account) || {} }))
    const jeHtml = je.length
      ? `<div class="table-wrap"><table class="table"><thead><tr>
          <th>${esc(L(lang, 'القيد', 'Entry'))}</th><th>${esc(t('account'))}</th><th>${esc(L(lang, 'البيان', 'Label'))}</th>
          <th class="end">${esc(t('debit'))}</th><th class="end">${esc(t('credit'))}</th></tr></thead><tbody>
          ${jeRows
            .map(
              (r) => `<tr><td class="mono">${esc(r.entry || '')}</td><td>${esc(lang === 'en' ? r.acc.en || '' : r.acc.ar || '')}</td><td>${esc(r.name || '')}</td>
              <td class="end"><span class="num">${esc(money(r.debit, tenant.currency, lang))}</span></td>
              <td class="end"><span class="num">${esc(money(r.credit, tenant.currency, lang))}</span></td></tr>`
            )
            .join('')}</tbody></table></div>`
      : `<div class="empty">${esc(L(lang, 'تُنشأ عناصر اليومية تلقائيًا عند ترحيل الفاتورة', 'Journal items are generated when the invoice is posted'))}</div>`
    const nav = `<div class="doctabs">
      <button type="button" class="doctab on" data-pane="lines">${esc(L(lang, 'بنود الفاتورة', 'Invoice lines'))}</button>
      <button type="button" class="doctab" data-pane="batch">${esc(L(lang, 'إصدار اللوحات والتخمير', 'Plates & brewing'))}</button>
      <button type="button" class="doctab" data-pane="journal">${esc(L(lang, 'عناصر اليومية', 'Journal items'))}</button>
      <button type="button" class="doctab" data-pane="other">${esc(L(lang, 'معلومات أخرى', 'Other info'))}</button>
    </div>`
    tabsHtml = `${nav}
      <div class="tabpane on" data-pane="lines">${linesHtml}</div>
      <div class="tabpane" data-pane="batch">${card(L(lang, 'إصدار اللوحات والتخمير', 'Issuing plates & brewing'), twoCols(batchFields, L(lang, 'بيانات الدفعة', 'Batch data'), L(lang, 'التواريخ', 'Dates')))}</div>
      <div class="tabpane" data-pane="journal">${card(L(lang, 'عناصر اليومية', 'Journal items'), jeHtml, { flush: true })}</div>
      <div class="tabpane" data-pane="other">${card(L(lang, 'معلومات أخرى', 'Other info'), twoCols(otherFields, L(lang, 'بيانات تجارية', 'Commercial'), L(lang, 'حالات ومراجع', 'Flags & references')))}</div>`
    const base = '/t/' + tenant.slug + '/e/sales_invoices/' + rec.id
    if (rec.id) {
      docActions = `<details class="docmenu">
        <summary class="ghost-btn">${esc(L(lang, 'إجراءات', 'Actions'))}</summary>
        <div class="docmenu-body">
          <a href="${base}/print" target="_blank">${esc(L(lang, 'طباعة', 'Print'))}</a>
          <a href="${base}/preview" target="_blank">${esc(L(lang, 'معاينة', 'Preview'))}</a>
          ${['posted', 'paid', 'pending'].includes(rec.status) ? `<form method="post" action="${base}/reset" class="inline"><button type="submit">${esc(L(lang, 'إعادة تعيين كمسودة', 'Reset to draft'))}</button></form>` : ''}
          ${rec.is_credit_note !== 'yes' ? `<form method="post" action="${base}/credit-note" class="inline"><button type="submit">${esc(L(lang, 'إشعار مدين', 'Credit note'))}</button></form>` : `<form method="post" action="${base}/reverse" class="inline"><button type="submit">${esc(L(lang, 'إشعار مدين عكسي', 'Reverse credit note'))}</button></form>`}
        </div>
      </details>`
    }
    tabsScript = `<script>
    (function(){
      var TERMS={immediate:0,net15:15,net30:30,net45:45,net60:60};
      function syncDue(){
        var d=document.querySelector('[name=date]'), pt=document.querySelector('[name=payment_terms]'), dd=document.querySelector('[name=due_date]');
        if(!d||!pt||!dd||!d.value) return;
        var days=TERMS[pt.value]; if(days===undefined) return;
        var x=new Date(d.value+'T00:00:00'); if(isNaN(x.getTime())) return;
        x.setDate(x.getDate()+days);
        dd.value=x.toISOString().slice(0,10);
      }
      document.addEventListener('change',function(e){ var n=(e.target&&e.target.name)||''; if(n==='date'||n==='payment_terms') syncDue(); });
      document.addEventListener('click',function(e){
        var b=e.target.closest?e.target.closest('.doctab'):null; if(!b) return;
        var p=b.getAttribute('data-pane');
        document.querySelectorAll('.doctab').forEach(function(x){x.classList.toggle('on',x===b)});
        document.querySelectorAll('.tabpane').forEach(function(x){x.classList.toggle('on',x.getAttribute('data-pane')===p)});
      });
    })();
    </script>`
  }

  const coll = tenant.collections[entKey] || []
  const idx = rec.id ? coll.findIndex((r) => r.id === rec.id) : -1
  const prevRec = idx > 0 ? coll[idx - 1] : null
  const nextRec = idx >= 0 && idx < coll.length - 1 ? coll[idx + 1] : null
  const docNav = idx >= 0
    ? `<div class="docnav">
        ${prevRec ? `<a class="ghost-btn" href="${esc(docHref(tenant, entKey, ent, prevRec))}">${esc(L(lang, 'السابق', 'Prev'))} · ${esc(prevRec.number || prevRec.name || '')}</a>` : `<span class="ghost-btn is-off">${esc(L(lang, 'السابق', 'Prev'))}</span>`}
        <span class="docnav-count">${idx + 1} / ${coll.length}</span>
        ${nextRec ? `<a class="ghost-btn" href="${esc(docHref(tenant, entKey, ent, nextRec))}">${esc(L(lang, 'التالي', 'Next'))} · ${esc(nextRec.number || nextRec.name || '')}</a>` : `<span class="ghost-btn is-off">${esc(L(lang, 'التالي', 'Next'))}</span>`}
      </div>`
    : ''
  const body = `
  <div class="page-head">
    ${brandLogo}
    <div><h2 style="font-size:20px">${esc((isNew ? t('add') : t('edit')) + ' · ' + (lang === 'en' ? ent.en : ent.ar))}</h2>
    <div class="lead">${esc(lang === 'en' ? mod.en : mod.ar)}</div></div>
    <div class="toolbar">${docNav}<a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}">${esc(t('cancel'))}</a></div>
  </div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  ${statusBar(ctx, entKey, rec, ent, docActions)}
  <form method="post" action="/t/${esc(tenant.slug)}/e/${esc(entKey)}/save">
    <input type="hidden" name="id" value="${esc(rec.id || '')}"/>
    ${mainFieldsCard}
    ${outstanding}
    ${tabsHtml}
    ${extraCard}
    ${svcCard}
    ${tabsScript}
    <div class="form-actions"><button class="btn" type="submit">${esc(t('save'))}</button>
      <a class="btn btn-line" href="/t/${esc(tenant.slug)}/e/${esc(entKey)}">${esc(t('cancel'))}</a></div>
  </form>
  ${chatterCard(ctx, entKey, rec)}`
  return tenantPage(ctx, {
    title: lang === 'en' ? ent.en : ent.ar,
    active: mod.key,
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: lang === 'en' ? mod.en || '' : mod.ar || '', href: moduleHref(tenant, mod) },
      { label: lang === 'en' ? ent.en : ent.ar, href: '/t/' + tenant.slug + '/e/' + entKey },
      { label: rec.number || rec.name || (isNew ? t('add') : '') },
    ],
  })
}

// ─────────────────────────────────────────────────────────────── accounting
function accountingHome(ctx, flash) {
  const { tenant, lang, t } = ctx
  const tb = trialBalance(tenant)
  const pl = profitLoss(tenant)
  const assets = tb.rows.filter((r) => r.account.type === 'asset').reduce((s, r) => s + r.balance, 0)
  const liab = tb.rows.filter((r) => r.account.type === 'liability').reduce((s, r) => s + r.balance, 0)
  const entries = (tenant.collections.journal || []).slice().reverse().slice(0, 6)
  const kpis = `<div class="grid grid-4">
    ${kpi(L(lang, 'الأصول', 'Assets'), money(assets, tenant.currency, lang))}
    ${kpi(L(lang, 'الالتزامات', 'Liabilities'), money(liab, tenant.currency, lang))}
    ${kpi(t('revenue'), money(pl.totalRev, tenant.currency, lang))}
    ${kpi(t('profit'), money(pl.profit, tenant.currency, lang), '', pl.profit >= 0 ? 'ok' : 'danger')}
  </div>`
  const rows = entries.map((e) => ({
    ...e,
    debit: e.lines.reduce((s, l) => s + Number(l.debit || 0), 0),
  }))
  const recent = table(
    [
      { label: t('number'), render: (r) => `<b class="mono">${esc(r.number)}</b>` },
      { label: t('date'), render: (r) => dateCell(r.date, lang) },
      { label: t('description'), render: (r) => esc(r.memo || '') },
      { label: t('amount'), cls: 'end', render: (r) => `<b class="num">${esc(money(r.debit, tenant.currency, lang))}</b>` },
    ],
    rows,
    { empty: t('noRecords') }
  )
  const slug = tenant.slug
  const c = tenant.collections
  const invoices = (c.sales_invoices || []).filter((d) => d.status !== 'draft').length
  const bills = (c.purchase_bills || []).filter((d) => d.status !== 'draft').length
  const expenseDocs = (c.entries || c.expenses || []).length
  const returnsDocs = (c.sales_returns || []).length + (c.purchase_returns || []).length
  const menu = [
    { href: '/e/sales_invoices', ar: 'الفواتير', en: 'Invoices', n: invoices, note: ['فواتير البيع وإشعاراتها', 'Customer invoices and credit notes'] },
    { href: '/e/purchase_bills', ar: 'فواتير الموردين', en: 'Vendor bills', n: bills, note: ['فواتير الشراء المسجلة', 'Recorded vendor bills'] },
    { href: '/m/expenses', ar: 'المصروفات', en: 'Expenses', n: expenseDocs, mod: 'expenses', note: ['مصروفات وإيرادات مسجلة', 'Recorded expenses and revenues'] },
    { href: '/m/returns', ar: 'المرتجعات', en: 'Returns', n: returnsDocs, mod: 'returns', note: ['مرتجعات بيع وشراء', 'Sales and purchase returns'] },
    { href: '/accounting/accounts', ar: 'شجرة الحسابات', en: 'Chart of accounts', n: (c.accounts || []).length, note: ['الحسابات وأكوادها وأرصدتها', 'Accounts, codes and balances'] },
    { href: '/accounting/reports', ar: 'التقارير', en: 'Reports', n: null, note: ['ميزان المراجعة والدفاتر والضريبة', 'Trial balance, books and VAT'] },
  ]
    .filter((m) => !m.mod || (tenant.modules || []).includes(m.mod))
    .map(
      (m) => `<a class="act-card" href="/t/${esc(slug)}${esc(m.href)}">
      <div class="act-ico" style="background:#0e7490">${icon('accounting')}</div>
      <h3>${esc(L(lang, m.ar, m.en))}</h3>
      <p>${esc(L(lang, m.note[0], m.note[1]))}</p>
      ${m.n === null ? '' : `<div class="act-tags"><span class="act-tag">${m.n} ${esc(L(lang, 'سجل', 'records'))}</span></div>`}
    </a>`
    )
    .join('')
  const lists = [
    { href: '/accounting/list/vendor', ar: 'مدفوعات الموردين', en: 'Vendor payments' },
    { href: '/accounting/list/customer', ar: 'مدفوعات العملاء', en: 'Customer payments' },
    { href: '/accounting/list/receipts', ar: 'سندات القبض', en: 'Receipt vouchers' },
    { href: '/accounting/list/payments', ar: 'سندات الصرف', en: 'Payment vouchers' },
    { href: '/accounting/list/journal', ar: 'قيود اليومية', en: 'Journal entries' },
    { href: '/accounting/journal', ar: 'دفتر اليومية', en: 'Journal book' },
    { href: '/accounting/charts', ar: 'استيراد وأرشيف الشجرات', en: 'Import and chart library' },
  ]
    .map((m) => `<a class="ghost-btn" href="/t/${esc(slug)}${esc(m.href)}">${esc(L(lang, m.ar, m.en))}</a>`)
    .join('')
  const body = `<div class="act-grid">${menu}</div>
  ${kpis}
  <div class="toolbar" style="margin:18px 0">${lists}</div>
  ${card(t('journal'), recent, { flush: true })}`
  return tenantPage(ctx, { title: t('accounting'), active: 'accounting', body, flash })
}

function accountsPage(ctx, q) {
  const { tenant, lang, t } = ctx
  const query = String(q || '').trim().toLowerCase()
  const all = balances(tenant)
  const rows = query
    ? all.filter((r) => (String(r.account.code) + ' ' + (r.account.ar || '') + ' ' + (r.account.en || '')).toLowerCase().includes(query))
    : all
  const order = ['asset', 'liability', 'equity', 'revenue', 'expense']
  const groups = order
    .map((type) => {
      const list = rows.filter((r) => r.account.type === type)
      if (!list.length) return ''
      const sum = list.reduce((s, r) => s + Number(r.balance || 0), 0)
      return `<tr class="olist-group"><td colspan="4">${esc(typeLabel(type, lang))} · ${list.length}</td>
        <td class="end" colspan="2"><b class="num">${esc(money(sum, tenant.currency, lang))}</b></td></tr>` +
        list
          .map(
            (r) => `<tr>
            <td><b class="mono">${esc(r.account.code)}</b></td>
            <td class="wrap">${esc(lang === 'en' ? r.account.en : r.account.ar)}</td>
            <td>${badge(typeLabel(r.account.type, lang), 'gray')}</td>
            <td class="end"><span class="num">${esc(money(r.debit, tenant.currency, lang))}</span></td>
            <td class="end"><span class="num">${esc(money(r.credit, tenant.currency, lang))}</span></td>
            <td class="end"><b class="num">${esc(money(r.balance, tenant.currency, lang))}</b></td>
          </tr>`
          )
          .join('')
    })
    .join('')
  const journals = tenant.collections.journals || []
  const taxes = tenant.collections.taxes || []
  const jType = { sale: ['بيع', 'Sales'], purchase: ['شراء', 'Purchase'], bank: ['بنك', 'Bank'], cash: ['نقدية', 'Cash'], general: ['عام', 'Miscellaneous'] }
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(t('chartOfAccounts'))}</h2>
    <div class="lead">${rows.length} ${esc(L(lang, 'حساب', 'accounts'))} · ${journals.length} ${esc(L(lang, 'دفتر', 'journals'))} · ${taxes.length} ${esc(L(lang, 'ضريبة', 'taxes'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting">${esc(t('accounting'))}</a></div></div>
  <div class="listtop">
    <form method="get" class="listbar">
      <input class="search-input" name="q" value="${esc(q || '')}" placeholder="${esc(L(lang, 'بحث بالكود أو اسم الحساب', 'Search by code or account name'))}"/>
      <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
    </form>
  </div>
  ${card(null, `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th>${esc(L(lang, 'الكود', 'Code'))}</th>
        <th>${esc(t('account'))}</th>
        <th>${esc(L(lang, 'النوع', 'Type'))}</th>
        <th class="end">${esc(t('debit'))}</th>
        <th class="end">${esc(t('credit'))}</th>
        <th class="end">${esc(t('balance'))}</th>
      </tr></thead>
      <tbody>${groups || `<tr><td colspan="6"><div class="empty">${esc(t('noRecords'))}</div></td></tr>`}</tbody>
    </table></div>`, { flush: true })}
  <div class="grid grid-2">
    ${card(
      L(lang, 'دفاتر اليومية', 'Journals'),
      `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الكود', 'Code'))}</th><th>${esc(L(lang, 'الاسم', 'Name'))}</th><th>${esc(L(lang, 'النوع', 'Type'))}</th></tr></thead><tbody>
        ${journals.map((j) => `<tr><td><b class="mono">${esc(j.code)}</b></td><td class="wrap">${esc(j.name)}</td><td>${badge((jType[j.type] || jType.general)[lang === 'en' ? 1 : 0], 'gray')}</td></tr>`).join('')}
      </tbody></table></div>`,
      { flush: true }
    )}
    ${card(
      L(lang, 'الضرايب', 'Taxes'),
      `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(L(lang, 'الاسم', 'Name'))}</th><th class="end">${esc(L(lang, 'النسبة', 'Rate'))}</th><th>${esc(L(lang, 'الاستخدام', 'Applies to'))}</th></tr></thead><tbody>
        ${taxes.map((x) => `<tr><td class="wrap">${esc(x.name)}</td><td class="end"><b class="num">${esc(String(x.rate))}%</b></td><td>${badge(x.use === 'purchase' ? L(lang, 'شراء', 'Purchase') : L(lang, 'بيع', 'Sales'), 'brand')}</td></tr>`).join('')}
      </tbody></table></div>`,
      { flush: true }
    )}
  </div>`
  return tenantPage(ctx, {
    title: t('chartOfAccounts'),
    active: 'accounting',
    body,
    searchValue: q || '',
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + tenant.slug + '/accounting' },
      { label: t('chartOfAccounts') },
    ],
  })
}

function typeLabel(type, lang) {
  const m = { asset: ['أصول', 'Asset'], liability: ['التزامات', 'Liability'], equity: ['حقوق ملكية', 'Equity'], revenue: ['إيراد', 'Revenue'], expense: ['مصروف', 'Expense'] }
  const v = m[type] || ['', type]
  return lang === 'en' ? v[1] : v[0]
}

function journalPage(ctx) {
  const { tenant, lang, t } = ctx
  const entries = (tenant.collections.journal || []).slice().reverse()
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(t('journal'))}</h2>
    <div class="lead">${entries.length} ${esc(L(lang, 'قيد', 'entries'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting">${esc(t('accounting'))}</a></div></div>
  ${entries
    .map((e) => {
      const rows = e.lines.map((l) => ({
        ...l,
        name: (tenant.collections.accounts.find((a) => a.id === l.account) || {}),
      }))
      return card(
        e.number + ' · ' + fmtDate(e.date, lang) + ' · ' + (e.memo || ''),
        table(
          [
            { label: t('account'), render: (r) => esc(r.name ? (lang === 'en' ? r.name.en : r.name.ar) : r.account) },
            { label: t('debit'), cls: 'end', render: (r) => `<span class="num">${r.debit ? esc(money(r.debit, tenant.currency, lang)) : ''}</span>` },
            { label: t('credit'), cls: 'end', render: (r) => `<span class="num">${r.credit ? esc(money(r.credit, tenant.currency, lang)) : ''}</span>` },
          ],
          rows
        ),
        { flush: true }
      )
    })
    .join('') || card(t('journal'), `<div class="empty">${esc(t('noRecords'))}</div>`)}`
  return tenantPage(ctx, { title: t('journal'), active: 'accounting', body })
}

function reportsPage(ctx) {
  const { tenant, lang, t } = ctx
  const tb = trialBalance(tenant)
  const pl = profitLoss(tenant)
  const tbTable = table(
    [
      { label: L(lang, 'الكود', 'Code'), render: (r) => `<span class="mono">${esc(r.account.code)}</span>` },
      { label: t('account'), render: (r) => esc(lang === 'en' ? r.account.en : r.account.ar) },
      { label: t('debit'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.debit, tenant.currency, lang))}</span>` },
      { label: t('credit'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.credit, tenant.currency, lang))}</span>` },
    ],
    tb.rows.filter((r) => r.debit || r.credit)
  )
  const plRows = pl.rev.concat(pl.exp).map((r) => ({
    ...r,
    amount: r.account.type === 'revenue' ? r.credit - r.debit : r.debit - r.credit,
  }))
  const plTable = table(
    [
      { label: t('account'), render: (r) => esc(lang === 'en' ? r.account.en : r.account.ar) },
      { label: L(lang, 'النوع', 'Type'), render: (r) => badge(typeLabel(r.account.type, lang), r.account.type === 'revenue' ? 'ok' : 'warn') },
      { label: t('amount'), cls: 'end', render: (r) => `<span class="num">${esc(money(r.amount, tenant.currency, lang))}</span>` },
    ],
    plRows
  )
  const body = `
  <div class="page-head"><div><h2 style="font-size:20px">${esc(t('reports'))}</h2>
    <div class="lead">${esc(L(lang, 'ميزان المراجعة والأرباح والخسائر', 'Trial balance and profit & loss'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting">${esc(t('accounting'))}</a></div></div>
  <div class="grid grid-4" style="margin-bottom:18px">
    ${kpi(t('revenue'), money(pl.totalRev, tenant.currency, lang))}
    ${kpi(t('expenses'), money(pl.totalExp, tenant.currency, lang))}
    ${kpi(t('profit'), money(pl.profit, tenant.currency, lang), '', pl.profit >= 0 ? 'ok' : 'danger')}
    ${kpi(L(lang, 'إجمالي المدين', 'Total debit'), money(tb.totalD, tenant.currency, lang))}
  </div>
  ${card(t('trialBalance'), tbTable, { flush: true })}
  ${card(t('profitLoss'), plTable, { flush: true })}`
  return tenantPage(ctx, { title: t('reports'), active: 'accounting', body })
}

// ─────────────────────────────────────────────────────────────── settings/users
function settingsPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const PO = require('./portal')
  const isClinic = PO.ACTIVITIES.includes(tenant.activity)
  const ch = PO.clinicHours(tenant)
  const DAYS = [
    [0, 'الأحد', 'Sunday'],
    [1, 'الاثنين', 'Monday'],
    [2, 'الثلاثاء', 'Tuesday'],
    [3, 'الأربعاء', 'Wednesday'],
    [4, 'الخميس', 'Thursday'],
    [5, 'الجمعة', 'Friday'],
    [6, 'السبت', 'Saturday'],
  ]
  const clinicCard = isClinic
    ? `<div class="card" style="margin-top:16px">
    <div class="card-head"><h2>${esc(L(lang, 'مواعيد حجز العيادة', 'Clinic booking hours'))}</h2></div>
    <div class="card-body">
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'بداية العمل', 'Opens at'))}</label><input type="time" name="clinic_open" value="${esc(ch.open)}"/></div>
        <div class="field"><label>${esc(L(lang, 'نهاية العمل', 'Closes at'))}</label><input type="time" name="clinic_close" value="${esc(ch.close)}"/></div>
        <div class="field"><label>${esc(L(lang, 'طول الفترة (دقيقة)', 'Slot length (minutes)'))}</label><input type="number" name="clinic_slot" min="5" max="240" step="5" value="${esc(
          String(ch.slot)
        )}"/></div>
        <div class="field"><label>${esc(L(lang, 'أيام الإغلاق', 'Closed days'))}</label><div style="display:flex;flex-wrap:wrap;gap:10px;padding-top:6px">${DAYS.map(
          (d) =>
            `<label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" name="closed_day" value="${d[0]}"${
              ch.closedDays.includes(d[0]) ? ' checked' : ''
            }/> ${esc(lang === 'en' ? d[2] : d[1])}</label>`
        ).join('')}</div></div>
      </div>
      <small class="muted">${esc(
        L(
          lang,
          'تُستخدم هذه المواعيد في شبكة الحجز ببوابة المريض وفي فحص الإتاحة قبل تثبيت الحجز.',
          'These hours drive the patient portal booking grid and the availability check before a booking is accepted.'
        )
      )}</small>
    </div></div>`
    : ''
  const body = `
  <div class="page-head"><div><div class="lead">${esc(t('settingsSub'))}</div></div></div>
  <form method="post" action="/t/${esc(tenant.slug)}/settings">
    <div class="card"><div class="card-body"><div class="form-grid">
      <div class="field"><label>${esc(t('companyName'))}</label><input name="name" value="${esc(tenant.name)}" required/></div>
      <div class="field"><label>${esc(t('currency'))}</label><select name="currency">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD']
        .map((c) => `<option${tenant.currency === c ? ' selected' : ''}>${c}</option>`)
        .join('')}</select></div>
      <div class="field"><label>${esc(t('lang'))}</label><select name="lang"><option value="ar"${tenant.lang === 'ar' ? ' selected' : ''}>العربية</option><option value="en"${tenant.lang === 'en' ? ' selected' : ''}>English</option></select></div>
      <div class="field"><label>${esc(t('activity'))}</label><input value="${esc(lang === 'en' ? tenant.industryRef.en : tenant.industryRef.ar)}" readonly/></div>
    </div>
    ${clinicCard}
    <div class="form-actions"><button class="btn" type="submit">${esc(t('saveSettings'))}</button></div>
    </div></div>
  </form>`
  return tenantPage(ctx, { title: t('settings'), active: 'settings', body, flash })
}

function usersPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  const roleLabel = (r) => ({ admin: t('admin'), manager: t('manager'), accountant: t('accountant'), sales: t('salesRep'), viewer: t('viewer') }[r] || r)
  const rows = tenant.users.map((u) => ({ ...u, roleLabel: roleLabel(u.role) }))
  const body = `
  <div class="page-head"><div><div class="lead">${tenant.users.length} ${esc(L(lang, 'مستخدم', 'users'))}</div></div></div>
  ${card(
    null,
    table(
      [
        { label: t('name'), render: (r) => `<b>${esc(r.name)}</b>` },
        { label: t('email'), render: (r) => `<span class="mono">${esc(r.email)}</span>` },
        { label: t('role'), render: (r) => badge(r.roleLabel, 'brand') },
        { label: t('created'), render: (r) => dateCell(r.createdAt, lang) },
      ],
      rows,
      { empty: t('noRecords') }
    ),
    { flush: true }
  )}
  <form method="post" action="/t/${esc(tenant.slug)}/users">
    <div class="card"><div class="card-head"><h2>${esc(t('addUser'))}</h2></div><div class="card-body">
      <div class="form-grid">
        <div class="field"><label>${esc(t('name'))}</label><input name="name" required/></div>
        <div class="field"><label>${esc(t('email'))}</label><input name="email" type="email" required/></div>
        <div class="field"><label>${esc(t('password'))}</label><input name="password" required value="Demo@1234"/></div>
        <div class="field"><label>${esc(t('role'))}</label><select name="role">
          <option value="admin">${esc(t('admin'))}</option><option value="manager">${esc(t('manager'))}</option><option value="accountant">${esc(t('accountant'))}</option>
          <option value="sales">${esc(t('salesRep'))}</option><option value="viewer">${esc(t('viewer'))}</option></select></div>
      </div>
      <div class="form-actions"><button class="btn" type="submit">${esc(t('addUser'))}</button></div>
    </div></div>
  </form>`
  return tenantPage(ctx, { title: t('users'), active: 'users', body, flash })
}

function suspendedPage(ctx) {
  const { tenant, lang, t } = ctx
  return authLayout({
    lang,
    title: tenant.name,
    brand: brandName(ctx),
    body: `<h2>${esc(tenant.name)}</h2><p class="sub">${esc(t('suspendedMsg'))}</p><a class="btn btn-block" href="/">${esc(t('backToPlatform'))}</a>`,
  })
}

// ─────────────────────────────────────────────────────────────── global search
function partyName(tenant, ent, r) {
  const f = ent.fields.find((x) => x.type === 'ref' && (x.ref === 'customers' || x.ref === 'suppliers'))
  if (!f) return r.name || ''
  const p = (tenant.collections[f.ref] || []).find((x) => x.id === r[f.key]) || {}
  return p.name || ''
}

function searchPage(ctx, q) {
  const { tenant, lang } = ctx
  const ind = tenant.industryRef
  const query = String(q || '').trim().toLowerCase()
  const groups = []
  if (query) {
    for (const key of Object.keys(ind.entities)) {
      const ent = ind.entities[key]
      const partnerFields = ent.fields.filter((f) => f.type === 'ref')
      const recs = (tenant.collections[key] || []).filter((r) => {
        const names = partnerFields.map((f) => {
          const p = (tenant.collections[f.ref] || []).find((x) => x.id === r[f.key]) || {}
          return p.name || ''
        })
        const hay = [r.number, r.name, r.title, r.desc, r.phone, r.partner, r.customer, r.vendor, r.supplier]
          .concat(names)
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(query)
      })
      if (recs.length) groups.push({ key, ent, recs: recs.slice(0, 30), total: recs.length })
    }
  }
  const blocks = groups
    .map((g) => {
      const html = `<div class="table-wrap"><table class="table"><thead><tr>
        <th>${esc(L(lang, 'المستند', 'Document'))}</th>
        <th>${esc(L(lang, 'الاسم / الطرف', 'Name / party'))}</th>
        <th>${esc(L(lang, 'التاريخ', 'Date'))}</th>
        <th class="end">${esc(L(lang, 'الإجمالي', 'Total'))}</th>
      </tr></thead><tbody>
        ${g.recs
          .map(
            (r) => `<tr data-href="${esc(docHref(tenant, g.key, g.ent, r))}" class="row-link">
            <td><b class="mono">${esc(r.number || r.name || r.id)}</b></td>
            <td>${esc(r.number && r.name ? r.name : partyName(tenant, g.ent, r))}</td>
            <td>${esc(fmtDate(r.date, lang))}</td>
            <td class="end"><span class="num">${r.total != null ? esc(money(r.total, r.currency || tenant.currency, lang)) : ''}</span></td>
          </tr>`
          )
          .join('')}
      </tbody></table></div>`
      return card((lang === 'en' ? g.ent.en : g.ent.ar) + ' · ' + g.total, html, { flush: true })
    })
    .join('')
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'نتائج البحث', 'Search results'))}</h2>
    <div class="lead">${query ? esc(L(lang, 'بحث عن', 'Search for') + ': ' + (q || '')) : esc(L(lang, 'اكتب رقم مستند أو اسم عميل في شريط البحث بالأعلى', 'Type a document number or customer name in the search box above'))}</div></div>
  </div>
  ${query && !groups.length ? `<div class="empty">${esc(L(lang, 'لا نتائج مطابقة', 'No matching records'))}</div>` : blocks}`
  return tenantPage(ctx, {
    title: L(lang, 'البحث', 'Search'),
    active: '',
    body,
    searchValue: q || '',
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'البحث', 'Search') },
    ],
  })
}

module.exports = {
  searchPage,
  tenantPage,
  loginPage,
  tenantDashboard,
  modulePage,
  entityPage,
  entityForm,
  accountingHome,
  accountsPage,
  journalPage,
  reportsPage,
  settingsPage,
  usersPage,
  suspendedPage,
  tenantNav,
  can,
  cellValue,
  optLabel,
}
