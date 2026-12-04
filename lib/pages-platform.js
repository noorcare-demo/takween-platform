'use strict'
const { esc, icon, authLayout, appLayout, logoMark, card, table, badge, kpi, fieldInput, dateCell } = require('./ui')
const { INDUSTRIES } = require('./industries')
const { COUNTRIES, PLANS } = require('./industries/_shared')
const { fmtDate, money } = require('./i18n')

function actLabel(a, lang) {
  return lang === 'en' ? a.en : a.ar
}

function brandName(ctx) {
  const b = (ctx.platform && ctx.platform.brand) || { nameAr: 'تكوين', nameEn: 'Takween' }
  return ctx.lang === 'en' ? b.nameEn : b.nameAr
}

// ─────────────────────────────────────────────────────────────── landing page
function landing(ctx) {
  const { t, lang } = ctx
  const brand = brandName(ctx)
  const cards = INDUSTRIES.map(
    (a) => `<div class="act-card">
      <div class="act-ico" style="background:${a.color}">${icon(a.icon)}</div>
      <h3>${esc(actLabel(a, lang))}</h3>
      <p>${esc(lang === 'en' ? a.descEn : a.descAr)}</p>
      <div class="act-tags">${a.modules.map((m) => '<span class="act-tag">' + esc(lang === 'en' ? m.en : m.ar) + '</span>').join('')}</div>
    </div>`
  ).join('')

  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'en' ? 'ltr' : 'rtl'}">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="theme-color" content="#4f46e5"/><title>${esc(brand)} · ${esc(t('brandTagline'))}</title>
<link rel="icon" href="/logo.svg"/><link rel="stylesheet" href="/app.css"/></head>
<body class="land">
<header class="land-nav">
  <div class="land-brand">${logoMark(32)}<span>${esc(brand)}</span></div>
  <div class="toolbar">
    <a class="ghost-btn" href="?lang=${lang === 'en' ? 'ar' : 'en'}">${lang === 'en' ? 'العربية' : 'English'}</a>
    <a class="btn btn-sm" href="/admin/login">${esc(t('platformLogin'))}</a>
  </div>
</header>
<section class="land-hero">
  <div>
    <h1>${esc(lang === 'en' ? 'One platform. Every business activity.' : 'منصة واحدة، وكل الأنشطة.')}</h1>
    <p>${esc(t('landingLead'))}</p>
    <div class="land-cta">
      <a class="btn" href="/admin/login">${esc(t('startNow'))}</a>
      <a class="btn btn-line" href="#activities">${esc(t('activityStats'))}</a>
    </div>
  </div>
  <div class="hero-card">
    <div class="hero-row"><span class="hero-chip">${icon('plus')} ${esc(lang === 'en' ? 'New client' : 'عميل جديد')}</span><span class="badge badge-brand">${esc(lang === 'en' ? '1 min' : 'دقيقة')}</span></div>
    <div class="hero-row"><span class="hero-chip">${icon('sales')} ${esc(lang === 'en' ? 'Activity' : 'النشاط')}</span><span class="badge">${esc(lang === 'en' ? 'Trading' : 'تجارة')}</span></div>
    <div class="hero-row"><span class="hero-chip">${icon('accounting')} ${esc(lang === 'en' ? 'Chart of accounts' : 'شجرة الحسابات')}</span><span class="badge badge-ok">${esc(lang === 'en' ? 'Ready' : 'جاهزة')}</span></div>
    <div class="hero-row"><span class="hero-chip">${icon('inventory')} ${esc(lang === 'en' ? 'Sample data' : 'بيانات تجريبية')}</span><span class="badge badge-ok">${esc(lang === 'en' ? 'Loaded' : 'تم التحميل')}</span></div>
    <div class="hero-row"><span class="hero-chip">${icon('users')} ${esc(lang === 'en' ? 'Client login' : 'دخول العميل')}</span><span class="badge badge-brand">${esc(lang === 'en' ? 'Active' : 'نشط')}</span></div>
  </div>
</section>
<section class="land-feats" id="activities">
  <div class="feat"><h3>${esc(lang === 'en' ? 'Isolated per client' : 'بيانات منفصلة لكل عميل')}</h3><p>${esc(lang === 'en' ? 'Every client gets its own database, users and settings.' : 'كل عميل له قاعدة بياناته ومستخدميه وإعداداته الخاصة.')}</p></div>
  <div class="feat"><h3>${esc(lang === 'en' ? 'Configured by activity' : 'تجهيز حسب النشاط')}</h3><p>${esc(lang === 'en' ? 'Modules, menus, accounts and sample data follow the activity you pick.' : 'الوحدات والقوائم والحسابات والبيانات تتبع النشاط المختار.')}</p></div>
  <div class="feat"><h3>${esc(lang === 'en' ? 'Arabic first' : 'عربي أولاً')}</h3><p>${esc(lang === 'en' ? 'Right-to-left interface with an English switch.' : 'واجهة عربية كاملة من اليمين لليسار مع تبديل للإنجليزية.')}</p></div>
</section>
<section class="land-feats">${cards}</section>
</body></html>`
}

// ─────────────────────────────────────────────────────────────── admin login
function platformLogin(ctx, err) {
  const { t } = ctx
  const body = `
  <h2>${esc(t('platformLogin'))}</h2>
  <div class="sub">${esc(t('platform'))}</div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  <form method="post" action="/admin/login" class="form-grid one">
    <div class="field"><label>${esc(t('email'))}</label><input name="email" type="email" required autofocus/></div>
    <div class="field"><label>${esc(t('password'))}</label><input name="password" type="password" required/></div>
    <button class="btn btn-block" type="submit">${esc(t('login'))}</button>
  </form>
  <div class="login-hint">admin@takween.io · Admin@1234</div>`
  return authLayout({ lang: ctx.lang, title: t('platformLogin'), brand: brandName(ctx), body })
}

// ─────────────────────────────────────────────────────────────── admin shell
function adminNav(ctx, active) {
  return [
    {
      items: [
        { key: 'dashboard', label: ctx.t('platform'), href: '/admin', icon: 'dashboard' },
        { key: 'tenants', label: ctx.t('tenants'), href: '/admin/tenants', icon: 'users' },
        { key: 'activities', label: ctx.t('activities'), href: '/admin/activities', icon: 'inventory' },
      ],
    },
  ].map((g) => ({ label: '', items: g.items }))
}

function adminPage(ctx, opts) {
  return appLayout({
    lang: ctx.lang,
    title: opts.title,
    brand: brandName(ctx),
    nav: adminNav(ctx, opts.active),
    active: opts.active,
    body: opts.body,
    user: ctx.staff,
    flash: opts.flash,
    logoutAction: '/admin/logout',
    logoutLabel: ctx.t('logout'),
    sidebarFoot: `<span style="opacity:.7">${esc(brandName(ctx))} · v1.0</span>`,
  })
}

function adminDashboard(ctx) {
  const { t, lang, platform } = ctx
  const tenants = platform.tenants || []
  const active = tenants.filter((x) => x.status === 'active').length
  const newest = tenants.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
  const byAct = {}
  for (const x of tenants) byAct[x.activity] = (byAct[x.activity] || 0) + 1

  const kpis = `<div class="grid grid-4">
    ${kpi(t('totalTenants'), tenants.length)}
    ${kpi(t('activeTenants'), active, '', 'ok')}
    ${kpi(t('activities'), INDUSTRIES.length, t('configDriven'))}
    ${kpi(t('newestTenant'), esc(newest ? newest.name : '—'), newest ? fmtDate(newest.createdAt, lang) : '')}
  </div>`

  const rows = tenants
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 6)
    .map((x) => ({ ...x, act: actLabel(INDUSTRIES.find((a) => a.key === x.activity) || {}, lang) }))

  const recent = table(
    [
      { label: t('clientName'), render: (r) => `<b>${esc(r.name)}</b>` },
      { label: t('activity'), render: (r) => badge(r.act, 'brand') },
      { label: t('status'), render: (r) => (r.status === 'active' ? badge(t('active'), 'ok') : badge(t('suspended'), 'warn')) },
      { label: t('created'), render: (r) => dateCell(r.createdAt, lang) },
      { label: '', cls: 'end', render: (r) => `<a class="ghost-btn" href="/t/${esc(r.slug)}">${esc(t('open'))}</a>` },
    ],
    rows,
    { empty: t('noTenants') }
  )

  const actCards = INDUSTRIES.map(
    (a) => `<div class="act-card">
      <div class="act-ico" style="background:${a.color}">${icon(a.icon)}</div>
      <h3>${esc(actLabel(a, lang))}</h3>
      <p>${esc(lang === 'en' ? a.descEn : a.descAr)}</p>
      <div class="act-tags"><span class="act-tag">${(byAct[a.key] || 0)} ${esc(t('tenants'))}</span>${a.modules
      .slice(0, 4)
      .map((m) => '<span class="act-tag">' + esc(lang === 'en' ? m.en : m.ar) + '</span>')
      .join('')}</div>
    </div>`
  ).join('')

  const body = `${kpis}
  <div class="split" style="margin-top:18px">
    ${card(t('recent'), recent, { flush: true, action: `<a class="ghost-btn" href="/admin/tenants">${esc(t('viewAll'))}</a>` })}
    ${card(t('activityStats'), `<div class="act-grid" style="grid-template-columns:1fr">${actCards}</div>`)}
  </div>`

  return adminPage(ctx, { title: t('platform'), active: 'dashboard', body })
}

function tenantsPage(ctx, flash) {
  const { t, lang, platform } = ctx
  const rows = (platform.tenants || []).map((x) => {
    const a = INDUSTRIES.find((i) => i.key === x.activity) || {}
    return { ...x, act: actLabel(a, lang), color: a.color || '#4f46e5' }
  })
  const body = `
  <div class="page-head">
    <div><div class="lead">${esc(t('tenantList'))} · ${rows.length}</div></div>
    <div class="toolbar"><a class="btn" href="/admin/tenants/new">${icon('plus')} ${esc(t('newTenant'))}</a></div>
  </div>
  ${card(
    null,
    table(
      [
        { label: t('clientName'), render: (r) => `<b>${esc(r.name)}</b><div class="muted mono">${esc(r.slug)}</div>` },
        { label: t('activity'), render: (r) => `<span class="badge" style="background:${r.color}1a;color:${r.color}">${esc(r.act)}</span>` },
        { label: t('country'), render: (r) => esc(r.country + ' · ' + r.currency) },
        { label: t('plan'), render: (r) => esc(r.plan) },
        { label: t('status'), render: (r) => (r.status === 'active' ? badge(t('active'), 'ok') : badge(t('suspended'), 'warn')) },
        { label: t('created'), render: (r) => dateCell(r.createdAt, lang) },
        {
          label: t('actions'),
          cls: 'end',
          render: (r) => `<div class="row-actions">
            <a class="ghost-btn" href="/t/${esc(r.slug)}">${esc(t('open'))}</a>
            <form method="post" action="/admin/tenants/${esc(r.slug)}/status" class="inline">
              <input type="hidden" name="status" value="${r.status === 'active' ? 'suspended' : 'active'}"/>
              <button class="ghost-btn" type="submit">${esc(r.status === 'active' ? t('suspend') : t('activate'))}</button>
            </form>
            <form method="post" action="/admin/tenants/${esc(r.slug)}/delete" class="inline" onsubmit="return confirm('${esc(t('confirmDelete'))}')">
              <button class="btn btn-sm btn-danger" type="submit">${esc(t('remove'))}</button>
            </form>
          </div>`,
        },
      ],
      rows,
      { empty: t('noTenants') }
    ),
    { flush: true }
  )}`
  return adminPage(ctx, { title: t('tenantList'), active: 'tenants', body, flash })
}

function newTenantPage(ctx, err, values) {
  const { t, lang } = ctx
  const v = values || {}
  const actCards = INDUSTRIES.map(
    (a) => `<label class="act-card sel-card${v.activity === a.key || (!v.activity && a.key === 'trading') ? ' on' : ''}" data-act="${a.key}">
      <input type="radio" name="activity" value="${a.key}"${v.activity === a.key || (!v.activity && a.key === 'trading') ? ' checked' : ''}/>
      <div class="act-ico" style="background:${a.color}">${icon(a.icon)}</div>
      <h3>${esc(actLabel(a, lang))}</h3>
      <p>${esc(lang === 'en' ? a.descEn : a.descAr)}</p>
      <div class="act-tags">${a.modules
        .map((m) => '<span class="act-tag">' + esc(lang === 'en' ? m.en : m.ar) + '</span>')
        .join('')}</div>
    </label>`
  ).join('')

  const body = `
  <div class="page-head">
    <div><div class="lead">${esc(t('newTenantSub'))}</div></div>
    <a class="ghost-btn" href="/admin/tenants">${esc(t('tenantList'))}</a>
  </div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  <form method="post" action="/admin/tenants">
    <div class="card"><div class="card-head"><h2>${esc(t('activity'))}</h2></div>
      <div class="card-body"><div class="act-grid">${actCards}</div></div>
    </div>
    <div class="card"><div class="card-head"><h2>${esc(t('clientName'))}</h2></div>
      <div class="card-body"><div class="form-grid">
        <div class="field"><label>${esc(t('clientName'))} <i>*</i></label><input name="name" required value="${esc(v.name || '')}" placeholder="شركة / مؤسسة ..."/></div>
        <div class="field"><label>${esc(t('country'))}</label><select name="country">${COUNTRIES.map(
          (c) => `<option value="${c.v}"${(v.country || 'SA') === c.v ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`
        ).join('')}</select></div>
        <div class="field"><label>${esc(t('currency'))}</label><select name="currency">${['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'USD']
          .map((c) => `<option${(v.currency || 'SAR') === c ? ' selected' : ''}>${c}</option>`)
          .join('')}</select></div>
        <div class="field"><label>${esc(t('plan'))}</label><select name="plan">${PLANS.map(
          (p) => `<option value="${p.v}"${(v.plan || 'growth') === p.v ? ' selected' : ''}>${esc(lang === 'en' ? p.en : p.ar)}</option>`
        ).join('')}</select></div>
        <div class="field"><label>${esc(t('adminName'))} <i>*</i></label><input name="adminName" required value="${esc(v.adminName || '')}"/></div>
        <div class="field"><label>${esc(t('adminEmail'))} <i>*</i></label><input name="adminEmail" type="email" required value="${esc(v.adminEmail || '')}"/></div>
        <div class="field"><label>${esc(t('adminPassword'))} <i>*</i></label><input name="adminPassword" required value="${esc(v.adminPassword || 'Demo@1234')}"/><small>${esc(
    lang === 'en' ? 'At least 8 characters' : '٨ أحرف على الأقل'
  )}</small></div>
        <div class="field"><label>${esc(t('lang'))}</label><select name="lang"><option value="ar"${(v.lang || 'ar') === 'ar' ? ' selected' : ''}>العربية</option><option value="en"${v.lang === 'en' ? ' selected' : ''}>English</option></select></div>
        <div class="field wide"><label style="display:flex;gap:8px;align-items:center;font-weight:600">
          <input type="checkbox" name="seedDemo" value="1" checked style="width:16px;height:16px"/> ${esc(t('seedDemo'))}</label></div>
      </div>
      <div class="form-actions"><button class="btn" type="submit">${icon('plus')} ${esc(t('createTenant'))}</button>
      <a class="btn btn-line" href="/admin/tenants">${esc(t('cancel'))}</a></div>
      </div>
    </div>
  </form>
  <script>
  document.querySelectorAll('.sel-card').forEach(function(c){c.addEventListener('click',function(){
    document.querySelectorAll('.sel-card').forEach(function(x){x.classList.remove('on')});c.classList.add('on');
    c.querySelector('input').checked=true;});});
  </script>`
  return adminPage(ctx, { title: t('newTenant'), active: 'new', body })
}

function provisionedPage(ctx, tenant) {
  const { t, lang } = ctx
  const a = INDUSTRIES.find((i) => i.key === tenant.activity) || {}
  const L = (a, e) => (lang === 'en' ? e : a)
  const detailOf = (s) => {
    if (s.detail) return s.detail
    if (s.modules != null) return `${s.modules} ${L('وحدات', 'modules')} · ${s.entities} ${L('كيانات', 'entities')}`
    if (s.accounts != null) return `${s.accounts} ${L('حساب', 'accounts')}`
    return `${s.records} ${L('سجل', 'records')}`
  }
  const steps = tenant.provisionLog
    .map((s) => `<li><span>${esc(t(s.key))}</span><span class="muted mono" style="margin-inline-start:auto">${esc(detailOf(s))}</span></li>`)
    .join('')
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(tenant.name)}</h2><div class="lead">${esc(actLabel(a, lang))} · ${esc(t('tenantCreated'))}</div></div>
    <a class="ghost-btn" href="/admin/tenants">${esc(t('tenantList'))}</a>
  </div>
  <div class="split">
    ${card(
      t('steps'),
      `<ul class="steps">${steps}</ul>
       <div class="sep"></div>
       <div class="muted" style="font-size:12.6px">${esc(t('provisionedOn'))} ${esc(fmtDate(tenant.createdAt, lang))}</div>`
    )}
    ${card(
      t('tenantApp'),
      `<div class="field" style="margin-bottom:10px"><label>${esc(t('adminEmail'))}</label><input value="${esc(tenant.adminEmail)}" readonly/></div>
       <div class="field" style="margin-bottom:14px"><label>${esc(t('adminPassword'))}</label><input value="Demo@1234" readonly/></div>
       <a class="btn btn-block" href="/t/${esc(tenant.slug)}/login">${esc(t('openTenant'))}</a>
       <div class="login-hint mono">/t/${esc(tenant.slug)}/login</div>`
    )}
  </div>`
  return adminPage(ctx, { title: tenant.name, active: 'tenants', body })
}

function activitiesPage(ctx) {
  const { t, lang } = ctx
  const cards = INDUSTRIES.map((a) => {
    const entCount = Object.keys(a.entities).length
    return `<div class="card">
      <div class="card-head"><h2>${icon(a.icon)} ${esc(actLabel(a, lang))}</h2>${badge(a.key, 'gray')}</div>
      <div class="card-body">
        <p class="muted" style="margin:0 0 10px">${esc(lang === 'en' ? a.descEn : a.descAr)}</p>
        <div class="act-tags">${a.modules
          .map((m) => '<span class="act-tag">' + esc(lang === 'en' ? m.en : m.ar) + '</span>')
          .join('')}</div>
        <div class="sep"></div>
        <div class="toolbar" style="font-size:12.8px">
          <span class="badge badge-brand">${entCount} ${esc(t('entities'))}</span>
          <span class="badge">${a.accounts.length} ${esc(lang === 'en' ? 'accounts' : 'حساب')}</span>
          <span class="badge">${a.currency}</span>
        </div>
      </div>
    </div>`
  }).join('')
  const body = `
  <div class="page-head"><div><div class="lead">${esc(t('configDriven'))}</div></div></div>
  <div class="grid grid-2">${cards}</div>`
  return adminPage(ctx, { title: t('activities'), active: 'activities', body })
}

module.exports = {
  landing,
  platformLogin,
  adminDashboard,
  tenantsPage,
  newTenantPage,
  provisionedPage,
  activitiesPage,
  brandName,
  actLabel,
}
