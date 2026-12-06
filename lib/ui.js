'use strict'
const CSS_VER = process.env.RENDER_GIT_COMMIT || process.env.APP_VERSION || String(Date.now()).slice(0, 8)
// Server-rendered UI components (Arabic-first, RTL).
const { money, fmtDate } = require('./i18n')

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const ICONS = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  sales: 'M7 18c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm10 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zM7.2 14h9.5c.75 0 1.4-.4 1.7-1l3.6-6.5-1.7-1-3.6 6.5H7.5L5.3 2H2v2h2l3.6 7.6-1.3 2.4C5.5 15.6 6.6 17 8.2 17H20v-2H8.2l.9-1.6',
  purchase: 'M19 7h-3V6a4 4 0 0 0-8 0v1H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zm-9-1a2 2 0 0 1 4 0v1h-4V6z',
  inventory: 'M12 2 2 7v10l10 5 10-5V7L12 2zm0 2.2 7.2 3.6L12 11.4 4.8 7.8 12 4.2zM4 9.6l7 3.5v7.3l-7-3.5V9.6zm9 10.8v-7.3l7-3.5v7.3l-7 3.5z',
  crm: 'M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 0a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-2.7 0-8 1.3-8 4v3h9v-3c0-1 .4-1.9 1.1-2.6A14 14 0 0 0 8 13zm8 0c-.9 0-1.9.1-2.9.3A5 5 0 0 1 15 17v3h9v-3c0-2.7-5.3-4-8-4z',
  hr: 'M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-3.3 0-10 1.7-10 5v3h20v-3c0-3.3-6.7-5-10-5z',
  accounting: 'M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5l-9-4zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm0 13c-1.9 0-3.6-.9-4.7-2.3.2-1.6 3.1-2.4 4.7-2.4s4.5.8 4.7 2.4A5.9 5.9 0 0 1 12 18z',
  reports: 'M5 21h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2zm2-4V9h2v8H7zm4 0V6h2v11h-2zm4 0v-6h2v6h-2z',
  settings: 'M19.4 13a7.9 7.9 0 0 0 0-2l2-1.6-2-3.4-2.4 1a8 8 0 0 0-1.7-1L15 3H9l-.3 2.6a8 8 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11a7.9 7.9 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a8 8 0 0 0 1.7 1L9 21h6l.3-2.6a8 8 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6zM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5z',
  users: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4z',
  manufacturing: 'M22 10V6l-6 4V6l-6 4V4H4v16h18V10zM8 18H6v-2h2v2zm4 0h-2v-2h2v2zm4 0h-2v-2h2v2z',
  projects: 'M20 6h-4V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-10-2h4v2h-4V4z',
  clinic: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-3 11h-3v3h-2v-3H8v-2h3V9h2v3h3v2z',
  pos: 'M6 2h12a2 2 0 0 1 2 2v3H4V4a2 2 0 0 1 2-2zm-2 7h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9zm5 3v2h6v-2H9z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5z',
  building: 'M4 21V3h10v18H4zm12 0V7h4v14h-4z',
  automation: 'M13 2 4 14h6l-1 8 9-12h-6l1-8z',
  bell: 'M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm7-6v-5a7 7 0 0 0-5.5-6.84V3a1.5 1.5 0 0 0-3 0v1.16A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2z',
}

function icon(name, cls) {
  const p = ICONS[name] || ICONS.dashboard
  return (
    '<svg class="ico ' +
    (cls || '') +
    '" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    p +
    '"/></svg>'
  )
}

function authLayout(opts) {
  const { lang, title, brand, body, footer } = opts
  const dir = lang === 'en' ? 'ltr' : 'rtl'
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="theme-color" content="#4f46e5"/>
<meta name="robots" content="noindex"/>
<title>${esc(title)} · ${esc(brand)}</title>
<link rel="icon" href="/logo.svg"/>
<link rel="stylesheet" href="/app.css?v=${CSS_VER}"/>
</head>
<body class="auth-body">
<div class="auth-wrap">
  <div class="auth-card">
    <div class="auth-brand">${logoMark(34)}<span>${esc(brand)}</span></div>
    ${body}
  </div>
  ${footer ? '<div class="auth-foot">' + footer + '</div>' : ''}
</div>
</body></html>`
}

function logoMark(size) {
  const s = size || 30
  return `<span class="logomark" style="width:${s}px;height:${s}px"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4z" fill="currentColor" opacity=".95"/><path d="M13 4h7v7h-7z" fill="currentColor" opacity=".55"/><path d="M4 13h7v7H4z" fill="currentColor" opacity=".55"/><path d="M13 13h7v7h-7z" fill="currentColor" opacity=".95"/></svg></span>`
}

function appLayout(opts) {
  const { lang, title, brand, nav, active, body, user, tenantName, flash, sidebarFoot, dir, crumbs, searchAction, searchValue } = opts
  const d = dir || (lang === 'en' ? 'ltr' : 'rtl')
  const navHtml = nav
    .map((group) => {
      const items = group.items
        .map(
          (it) =>
            `<a class="nav-item${it.key === active ? ' on' : ''}" href="${it.href}">${icon(
              it.icon
            )}<span>${esc(it.label)}</span>${it.count != null ? '<b class="nav-count">' + it.count + '</b>' : ''}</a>`
        )
        .join('')
      return (group.label ? `<div class="nav-label">${esc(group.label)}</div>` : '') + items
    })
    .join('')
  return `<!doctype html>
<html lang="${lang}" dir="${d}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="theme-color" content="#4f46e5"/>
<meta name="robots" content="noindex"/>
<title>${esc(title)} · ${esc(tenantName || brand)}</title>
<link rel="icon" href="/logo.svg"/>
<link rel="stylesheet" href="/app.css?v=${CSS_VER}"/>
</head>
<body class="app-body">
<aside class="sidebar">
  <div class="side-brand">${logoMark(30)}<div><b>${esc(tenantName || brand)}</b><small>${esc(brand)}</small></div></div>
  <nav class="side-nav">${navHtml}</nav>
  <div class="side-foot">${sidebarFoot || ''}</div>
</aside>
<main class="main">
  <header class="topbar">
    <div class="topbar-left">
      ${crumbs && crumbs.length ? `<nav class="crumbs">${crumbs.map((c) => (c.href ? `<a href="${c.href}">${esc(c.label)}</a>` : `<span>${esc(c.label)}</span>`)).join('<i>/</i>')}</nav>` : ''}
      <h1 class="page-title">${esc(title)}</h1>
    </div>
    <div class="topbar-right">
      ${searchAction ? `<form class="topsearch" method="get" action="${searchAction}">${lang === 'en' ? '<input type="hidden" name="lang" value="en"/>' : ''}<input type="search" name="q" value="${esc(searchValue || '')}" placeholder="${esc(lang === 'en' ? 'Search: document no. or customer' : 'بحث: رقم المستند أو العميل')}"/></form>` : ''}
      ${opts.notifHref ? `<a class="ghost-btn notif-bell" href="${opts.notifHref}" title="${esc(lang === 'en' ? 'Notifications' : 'الإشعارات')}">${icon('bell')} ${esc(lang === 'en' ? 'Notifications' : 'الإشعارات')}${opts.notifCount ? ` <span class="notif-count">${esc(opts.notifCount)}</span>` : ''}</a>` : ''}
      <a class="ghost-btn" href="?lang=${lang === 'en' ? 'ar' : 'en'}">${lang === 'en' ? 'العربية' : 'English'}</a>
      <span class="user-chip">${esc((user && user.name) || '')}</span>
      <form method="post" action="${opts.logoutAction || '/logout'}"><button class="ghost-btn" type="submit">${esc(
        opts.logoutLabel || 'خروج'
      )}</button></form>
    </div>
  </header>
  ${flash ? `<div class="flash flash-${flash.type || 'ok'}">${esc(flash.msg)}</div>` : ''}
  <div class="content">${body}</div>
</main>
<script>
document.addEventListener('click', function (e) {
  if (e.target.closest('a,button,input,select,textarea,label,form')) return;
  var tr = e.target.closest('tr[data-href]');
  if (tr) window.location.href = tr.getAttribute('data-href');
});
</script>
</body></html>`
}

function kpi(label, value, sub, tone) {
  return `<div class="kpi${tone ? ' kpi-' + tone : ''}">
    <div class="kpi-label">${esc(label)}</div>
    <div class="kpi-value">${value}</div>
    ${sub ? '<div class="kpi-sub">' + esc(sub) + '</div>' : ''}
  </div>`
}

function badge(text, tone) {
  return `<span class="badge badge-${tone || 'gray'}">${esc(text)}</span>`
}

function card(title, body, opts) {
  const o = opts || {}
  return `<section class="card${o.cls ? ' ' + o.cls : ''}">
    ${
      title
        ? `<div class="card-head"><h2>${esc(title)}</h2>${o.action || ''}</div>`
        : ''
    }
    <div class="card-body${o.flush ? ' flush' : ''}">${body}</div>
  </section>`
}

function table(cols, rows, opts) {
  const o = opts || {}
  if (!rows.length) {
    return `<div class="empty">${esc(o.empty || 'لا توجد سجلات')}</div>`
  }
  const head = cols.map((c) => `<th${c.cls ? ' class="' + c.cls + '"' : ''}>${esc(c.label)}</th>`).join('')
  const body = rows
    .map(
      (r) =>
        `<tr${o.rowHref ? ' data-href="' + esc(o.rowHref(r)) + '" class="row-link"' : ''}>` +
        cols
          .map((c) => `<td${c.cls ? ' class="' + c.cls + '"' : ''}>${c.render ? c.render(r) : esc(r[c.key])}</td>`)
          .join('') +
        '</tr>'
    )
    .join('')
  return `<div class="table-wrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
}

function fieldInput(f, value, ctx) {
  const id = 'f_' + f.key
  const label = ctx.lang === 'en' ? f.en : f.ar
  const v = value == null ? f.default != null ? f.default : '' : value
  const req = f.required ? ' required' : ''
  let input = ''
  if (f.type === 'select') {
    const opts = (f.options || [])
      .map((o) => {
        const ov = typeof o === 'string' ? o : o.v
        const ol = typeof o === 'string' ? o : ctx.lang === 'en' ? o.en || o.ar : o.ar || o.en
        return `<option value="${esc(ov)}"${String(v) === String(ov) ? ' selected' : ''}>${esc(ol)}</option>`
      })
      .join('')
    input = `<select id="${id}" name="${f.key}"${req}>${f.emptyOption !== false ? '<option value="">—</option>' : ''}${opts}</select>`
  } else if (f.type === 'textarea') {
    input = `<textarea id="${id}" name="${f.key}" rows="3"${req}>${esc(v)}</textarea>`
  } else if (f.type === 'ref') {
    const list = (ctx.refs && ctx.refs[f.ref]) || []
    const opts = list
      .map((r) => `<option value="${esc(r.id)}"${String(v) === String(r.id) ? ' selected' : ''}>${esc(r.name || r.title || r.id)}</option>`)
      .join('')
    input = `<select id="${id}" name="${f.key}"${req}><option value="">—</option>${opts}</select>`
  } else if (f.type === 'number' || f.type === 'money') {
    input = `<input id="${id}" name="${f.key}" type="number" step="${f.type === 'money' ? '0.01' : '1'}" value="${esc(
      v
    )}"${req}/>`
  } else if (f.type === 'date') {
    // a brand-new document should open with today's date filled in, otherwise the
    // browser blocks submit on the required field and the save button looks dead
    const dv = v === '' || v == null ? new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) : v
    input = `<input id="${id}" name="${f.key}" type="date" value="${esc(dv)}"${req}/>`
  } else {
    input = `<input id="${id}" name="${f.key}" type="text" value="${esc(v)}"${req}/>`
  }
  return `<div class="field${f.wide ? ' wide' : ''}"><label for="${id}">${esc(label)}${
    f.required ? ' <i>*</i>' : ''
  }</label>${input}${f.hint ? '<small>' + esc(f.hint) + '</small>' : ''}</div>`
}

function moneyCell(n, cur, lang) {
  return `<span class="num">${esc(money(n, cur, lang))}</span>`
}

function dateCell(iso, lang) {
  return `<span class="muted">${esc(fmtDate(iso, lang))}</span>`
}

module.exports = {
  esc,
  icon,
  authLayout,
  appLayout,
  logoMark,
  kpi,
  badge,
  card,
  table,
  fieldInput,
  moneyCell,
  dateCell,
}
