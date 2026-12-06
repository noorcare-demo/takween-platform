'use strict'
// Screens for the chart of accounts: the archive of saved charts, the import
// (upload -> column mapping -> preview -> commit) and the manual new account form.
const fs = require('fs')
const path = require('path')
const { esc, card, badge, icon } = require('./ui')
const { tenantPage, can } = require('./pages-tenant')
const CI = require('./chart-import')
const STORE = require('./store')

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

const UPLOAD_DIR = path.join(STORE.DATA_DIR, 'uploads')

function uploadFile(id) {
  return path.join(UPLOAD_DIR, id + '.json')
}

function saveUpload(payload) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  const id = payload && payload.id ? payload.id : 'up-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  STORE.writeJson(uploadFile(id), Object.assign({}, payload, { id }))
  return id
}

function loadUpload(id) {
  if (!/^up-[a-z0-9]+$/.test(String(id || ''))) return null
  return STORE.readJson(uploadFile(id), null)
}

const REASON = {
  no_code: ['بدون كود', 'No code'],
  no_name: ['بدون اسم', 'No name'],
  duplicate_in_file: ['كود مكرر داخل الشيت', 'Duplicate code in the sheet'],
  bad_type: ['نوع غير معروف', 'Unknown type'],
  exists: ['موجود — هيتم تحديثه', 'Exists — will be updated'],
}

function typeLabel(type, lang) {
  const m = { asset: ['أصول', 'Asset'], liability: ['التزامات', 'Liability'], equity: ['حقوق ملكية', 'Equity'], revenue: ['إيراد', 'Revenue'], expense: ['مصروف', 'Expense'] }
  const v = m[type] || ['', type]
  return lang === 'en' ? v[1] : v[0]
}

// ── archive + upload ──────────────────────────────────────────────────
function chartsPage(ctx, flash) {
  const { tenant, lang, platform } = ctx
  const charts = CI.listCharts(platform)
  const accounts = (tenant.collections.accounts || []).length
  const rows = charts
    .map(
      (c) => `<tr>
      <td><b>${esc(c.name)}</b><div class="muted" style="font-size:11.4px">${esc(c.source || '')}</div></td>
      <td>${esc(String(c.createdAt || '').slice(0, 10))}</td>
      <td class="end"><b class="num">${esc(String((c.items || []).filter((i) => i.action !== 'skip').length))}</b></td>
      <td>${esc(c.tenantSlug || '—')}</td>
      <td class="end"><div class="row-actions">
        <form method="post" action="/t/${esc(tenant.slug)}/accounting/charts/load" class="inline">
          <input type="hidden" name="chart_id" value="${esc(c.id)}"/>
          <button class="ghost-btn" type="submit">${esc(L(lang, 'تحميل على النشاط', 'Load into tenant'))}</button>
        </form>
        <form method="post" action="/t/${esc(tenant.slug)}/accounting/charts/delete" class="inline">
          <input type="hidden" name="chart_id" value="${esc(c.id)}"/>
          <button class="ghost-btn" type="submit">${esc(L(lang, 'حذف', 'Delete'))}</button>
        </form>
      </div></td>
    </tr>`
    )
    .join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'شجرة الحسابات', 'Chart of accounts'))}</h2>
      <div class="lead">${accounts} ${esc(L(lang, 'حساب في النشاط', 'accounts in this tenant'))} · ${charts.length} ${esc(L(lang, 'شجرة محفوظة', 'saved charts'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting/accounts">${esc(L(lang, 'عرض الشجرة', 'View the chart'))}</a>
      <a class="btn" href="/t/${esc(tenant.slug)}/accounting/charts/new">${icon('plus')} ${esc(L(lang, 'حساب جديد', 'New account'))}</a>
    </div>
  </div>
  ${flash ? `<div class="flash flash-${flash.type || 'ok'}">${esc(flash.msg)}</div>` : ''}
  ${card(
    L(lang, 'استيراد شجرة من ملف Excel أو CSV', 'Import a chart from Excel or CSV'),
    `<form method="post" action="/t/${esc(tenant.slug)}/accounting/charts/upload" enctype="multipart/form-data">
      <div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'الملف', 'File'))}</label><input type="file" name="file" accept=".csv,.xlsx,.xlsm,.txt" required/></div>
        <div class="field"><label>${esc(L(lang, 'اسم الشجرة (للأرشيف)', 'Chart name (for the archive)'))}</label><input name="name" placeholder="${esc(L(lang, 'مثال: شجرة عميل التجزئة', 'e.g. Retail client chart'))}"/></div>
      </div>
      <div class="form-actions"><button class="btn" type="submit">${esc(L(lang, 'تحميل الشيت ومعاينته', 'Upload and preview'))}</button></div>
      <div class="muted" style="font-size:12px;margin-top:10px">${esc(
        L(
          lang,
          'بعد الرفع بتختار الأعمدة (الكود، الاسم، النوع، الحساب الأب، التسوية، العملة)، بتشوف معاينة بما هيتعمل وبالتعارضات، وبعدها تعتمد.',
          'After uploading you map the columns (code, name, type, parent, reconciliation, currency), see a preview of what will be created and what conflicts, then commit.'
        )
      )}</div>
    </form>`
  )}
  ${card(
    L(lang, 'أرشيف الشجرات', 'Chart library'),
    rows
      ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>${esc(L(lang, 'الاسم', 'Name'))}</th><th>${esc(L(lang, 'التاريخ', 'Date'))}</th>
          <th class="end">${esc(L(lang, 'عدد الحسابات', 'Accounts'))}</th><th>${esc(L(lang, 'النشاط', 'Tenant'))}</th><th class="end"></th></tr></thead>
          <tbody>${rows}</tbody></table></div>`
      : `<div class="empty">${esc(L(lang, 'مفيش شجرات محفوظة بعد — استوردي شيت أو اعملي شجرة يدوي.', 'No saved charts yet — import a sheet or build one by hand.'))}</div>`,
    { flush: !!rows }
  )}`
  return tenantPage(ctx, {
    title: L(lang, 'شجرة الحسابات', 'Chart of accounts'),
    active: 'accounting',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + tenant.slug + '/accounting' },
      { label: L(lang, 'الاستيراد والأرشيف', 'Import and archive') },
    ],
  })
}

// ── mapping + preview ─────────────────────────────────────────────────
function chartImportPage(ctx, upload, mapping) {
  const { tenant, lang } = ctx
  if (!upload) {
    return tenantPage(ctx, {
      title: L(lang, 'استيراد شجرة', 'Import a chart'),
      active: 'accounting',
      body: `<div class="card"><div class="card-body"><div class="empty">${esc(
        L(lang, 'الملف مش موجود أو انتهت صلاحيته — ارفعي الشيت تاني.', 'That upload is gone — upload the sheet again.')
      )}</div></div></div>`,
    })
  }
  const map = mapping || upload.mapping || CI.autoMap(upload.headers)
  const pre = CI.preview(tenant, upload, map)
  const select = (f) =>
    `<div class="field"><label>${esc(lang === 'en' ? f.en : f.ar)}${f.required ? ' *' : ''}</label>
      <select name="map_${f.key}">
        <option value="">${esc(L(lang, '— بدون —', '— none —'))}</option>
        ${upload.headers.map((h) => `<option value="${esc(h)}"${map[f.key] === h ? ' selected' : ''}>${esc(h)}</option>`).join('')}
      </select></div>`

  const previewRows = pre.items
    .slice(0, 60)
    .map((it) => {
      const tone = it.action === 'create' ? 'ok' : it.action === 'update' ? 'warn' : 'danger'
      const label = it.action === 'create' ? L(lang, 'جديد', 'New') : it.action === 'update' ? L(lang, 'تحديث', 'Update') : L(lang, 'متجاهل', 'Skipped')
      return `<tr>
        <td class="mono">${esc(it.line)}</td>
        <td><b class="mono">${esc(it.code || '—')}</b></td>
        <td class="wrap">${esc(it.name || '—')}</td>
        <td>${esc(typeLabel(it.type, lang))}</td>
        <td class="mono">${esc(it.parentCode || '—')}</td>
        <td>${badge(label, tone)}</td>
        <td class="wrap muted" style="font-size:11.6px">${esc(it.reason ? (REASON[it.reason] || ['', it.reason])[lang === 'en' ? 1 : 0] : '')}</td>
      </tr>`
    })
    .join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'معاينة الاستيراد', 'Import preview'))}</h2>
      <div class="lead">${esc(upload.filename || '')} · ${upload.rows.length} ${esc(L(lang, 'سطر', 'rows'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting/charts">${esc(L(lang, 'رجوع', 'Back'))}</a></div>
  </div>
  <div class="grid grid-3" style="margin-bottom:16px">
    <div class="kpi kpi-ok"><div class="kpi-label">${esc(L(lang, 'هيتم إنشاؤها', 'To create'))}</div><div class="kpi-value">${pre.counts.create}</div></div>
    <div class="kpi"><div class="kpi-label">${esc(L(lang, 'هيتم تحديثها', 'To update'))}</div><div class="kpi-value">${pre.counts.update}</div></div>
    <div class="kpi kpi-danger"><div class="kpi-label">${esc(L(lang, 'هتتجاهل', 'Skipped'))}</div><div class="kpi-value">${pre.counts.skip}</div></div>
  </div>
  <form method="post" action="/t/${esc(tenant.slug)}/accounting/charts/commit">
    <input type="hidden" name="upload_id" value="${esc(upload.id)}"/>
    <input type="hidden" name="name" value="${esc(upload.name || '')}"/>
    ${card(
      L(lang, 'ربط الأعمدة', 'Column mapping'),
      `<div class="form-grid">${CI.FIELDS.map(select).join('')}</div>
      <div class="form-actions">
        <button class="btn btn-line" type="submit" formaction="/t/${esc(tenant.slug)}/accounting/charts/import" name="refresh" value="1">${esc(L(lang, 'تحديث المعاينة', 'Refresh preview'))}</button>
      </div>`
    )}
    ${card(
      L(lang, 'اللي هيحصل', 'What will happen'),
      `<div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${esc(L(lang, 'سطر', 'Line'))}</th><th>${esc(L(lang, 'الكود', 'Code'))}</th><th>${esc(L(lang, 'الاسم', 'Name'))}</th>
          <th>${esc(L(lang, 'النوع', 'Type'))}</th><th>${esc(L(lang, 'الأب', 'Parent'))}</th><th>${esc(L(lang, 'الإجراء', 'Action'))}</th><th></th>
        </tr></thead><tbody>${previewRows}</tbody></table></div>
        ${pre.items.length > 60 ? `<div class="muted" style="padding:10px 16px;font-size:12px">${esc(L(lang, 'معروض أول 60 سطر', 'Showing the first 60 rows'))}</div>` : ''}`,
      { flush: true }
    )}
    <div class="form-actions">
      <button class="btn" type="submit">${esc(L(lang, 'اعتماد الاستيراد', 'Commit import'))}</button>
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting/charts">${esc(L(lang, 'إلغاء', 'Cancel'))}</a>
    </div>
  </form>`
  return tenantPage(ctx, {
    title: L(lang, 'استيراد شجرة', 'Import a chart'),
    active: 'accounting',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + tenant.slug + '/accounting' },
      { label: L(lang, 'شجرة الحسابات', 'Chart of accounts'), href: '/t/' + tenant.slug + '/accounting/charts' },
      { label: L(lang, 'معاينة الاستيراد', 'Import preview') },
    ],
  })
}

// ── manual new account ────────────────────────────────────────────────
function newAccountPage(ctx, form, err) {
  const { tenant, lang } = ctx
  const f = form || {}
  const accounts = tenant.collections.accounts || []
  const parents = accounts.filter((a) => a.group || accounts.some((x) => x.parentCode === a.code))
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'حساب جديد', 'New account'))}</h2>
      <div class="lead">${esc(L(lang, 'كود فريد، وأب من نوع مجموعة، ونوع متوافق مع الأب', 'Unique code, a parent that is a group, and a type consistent with the parent'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/accounting/charts">${esc(L(lang, 'رجوع', 'Back'))}</a></div>
  </div>
  ${err ? `<div class="flash flash-err">${esc(err)}</div>` : ''}
  <form method="post" action="/t/${esc(tenant.slug)}/accounting/charts/new">
    ${card(
      null,
      `<div class="form-grid">
        <div class="field"><label>${esc(L(lang, 'الكود', 'Code'))} *</label><input name="code" value="${esc(f.code || '')}" required/></div>
        <div class="field"><label>${esc(L(lang, 'الاسم', 'Name'))} *</label><input name="name" value="${esc(f.name || '')}" required/></div>
        <div class="field"><label>${esc(L(lang, 'النوع', 'Type'))}</label><select name="type">
          ${CI.TYPES.map((t) => `<option value="${esc(t)}"${f.type === t ? ' selected' : ''}>${esc(typeLabel(t, lang))}</option>`).join('')}
        </select></div>
        <div class="field"><label>${esc(L(lang, 'الحساب الأب', 'Parent'))}</label><select name="parent">
          <option value="">${esc(L(lang, '— بدون —', '— none —'))}</option>
          ${parents.map((a) => `<option value="${esc(a.code)}"${f.parent === a.code ? ' selected' : ''}>${esc(a.code)} · ${esc(a.ar || a.name || '')}</option>`).join('')}
        </select></div>
        <div class="field"><label>${esc(L(lang, 'العملة', 'Currency'))}</label><input name="currency" value="${esc(f.currency || '')}" placeholder="${esc(tenant.currency)}"/></div>
        <div class="field"><label>${esc(L(lang, 'قابل للتسوية', 'Allow reconciliation'))}</label>
          <label class="check" style="padding-top:8px"><input type="checkbox" name="reconcile" value="1"${f.reconcile ? ' checked' : ''}/> ${esc(L(lang, 'نعم', 'Yes'))}</label></div>
      </div>
      <div class="form-actions"><button class="btn" type="submit">${esc(L(lang, 'إنشاء الحساب', 'Create account'))}</button>
        <a class="btn btn-line" href="/t/${esc(tenant.slug)}/accounting/charts">${esc(L(lang, 'إلغاء', 'Cancel'))}</a></div>`
    )}
  </form>`
  return tenantPage(ctx, {
    title: L(lang, 'حساب جديد', 'New account'),
    active: 'accounting',
    body,
    crumbs: [
      { label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + tenant.slug },
      { label: L(lang, 'المحاسبة', 'Accounting'), href: '/t/' + tenant.slug + '/accounting' },
      { label: L(lang, 'شجرة الحسابات', 'Chart of accounts'), href: '/t/' + tenant.slug + '/accounting/charts' },
      { label: L(lang, 'حساب جديد', 'New account') },
    ],
  })
}

module.exports = { chartsPage, chartImportPage, newAccountPage, saveUpload, loadUpload }
