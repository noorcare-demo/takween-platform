'use strict'
// CRM screens: sales dashboard, pipeline board, customers, the customer file
// with its timeline, and the follow-up list.
const { esc, icon, card, table, badge, kpi } = require('./ui')
const { money, fmtDate } = require('./i18n')
const AU = require('./automation')

function page(ctx, opts) {
  return require('./pages-tenant').tenantPage(ctx, opts)
}

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}

function flashBar(flash) {
  if (!flash) return ''
  return `<div class="flash flash-${flash.type === 'err' ? 'err' : 'ok'}" style="margin:0 0 14px">${esc(flash.msg)}</div>`
}

const STAGE_TONE = { new: 'gray', contacted: 'brand', qualified: 'brand', proposal: 'warn', negotiation: 'warn', won: 'ok', lost: 'danger' }
const OPEN_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation']

function stageBadge(v, lang) {
  return badge(AU.stageLabel(v, lang), STAGE_TONE[v] || 'gray')
}

function optOf(ctx, entKey, fieldKey, v) {
  const ind = ctx.tenant.industryRef
  const ent = (ind && ind.entities[entKey]) || {}
  const f = (ent.fields || []).find((x) => x.key === fieldKey) || {}
  const o = (f.options || []).find((x) => x.v === v)
  if (!o) return v || '—'
  return ctx.lang === 'en' ? o.en || o.ar : o.ar || o.en
}

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function daysSince(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (isNaN(t)) return ''
  const d = Math.floor((Date.now() - t) / 86400000)
  if (d <= 0) return L('ar', 'اليوم', 'today')
  return String(d)
}

function idleText(iso, lang) {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (isNaN(t)) return '—'
  const d = Math.floor((Date.now() - t) / 86400000)
  if (d <= 0) return L(lang, 'اليوم', 'today')
  if (d === 1) return L(lang, 'أمس', 'yesterday')
  return L(lang, 'منذ ' + d + ' يوم', d + ' days ago')
}

// manual follow-ups and the ones the automation created, in one list
function allActivities(tenant) {
  const manual = (tenant.collections.activities || []).map((a) => ({
    id: a.id,
    title: a.title || '',
    customer_id: a.customer_id || '',
    type: a.type || 'task',
    due_at: String(a.due_at || '').slice(0, 10),
    status: a.status || 'open',
    owner: a.owner || '',
    note: a.note || '',
    at: a.createdAt || '',
    src: 'manual',
  }))
  const auto = (tenant.collections.automation_activities || []).map((a) => ({
    id: a.id,
    title: a.title || '',
    customer_id: a.customer_id || '',
    type: a.activity || 'call',
    due_at: String(a.due_at || a.at || '').slice(0, 10),
    status: a.status || 'open',
    owner: a.owner || '',
    note: '',
    at: a.at || '',
    src: 'auto',
    rule_id: a.rule_id || '',
  }))
  return manual.concat(auto)
}

function customerName(tenant, id) {
  const c = (tenant.collections.customers || []).find((x) => x.id === id)
  return c ? c.name : ''
}

function runTone(v) {
  if (v === 'done') return 'ok'
  if (v === 'running' || v === 'waiting') return 'warn'
  if (v === 'failed') return 'danger'
  return 'gray'
}

function runLabel(v, lang) {
  const m = {
    running: L(lang, 'قيد التنفيذ', 'Running'),
    waiting: L(lang, 'بانتظار مدة', 'Waiting'),
    done: L(lang, 'مكتمل', 'Done'),
    stopped: L(lang, 'متوقف', 'Stopped'),
    failed: L(lang, 'فشل', 'Failed'),
  }
  return m[v] || v
}

function actRowActions(tenant, a, lang) {
  if (a.status !== 'open') return `<span class="muted">${esc(L(lang, 'منتهية', 'done'))}</span>`
  return `<form method="post" action="/t/${esc(tenant.slug)}/activity/${esc(a.id)}/done" style="margin:0">
    <input type="hidden" name="src" value="${esc(a.src)}"/>
    <input type="hidden" name="back" value="${esc(lang === 'en' ? '' : '')}"/>
    <button class="btn btn-sm btn-line" type="submit">${esc(L(lang, 'تم', 'Done'))}</button>
  </form>`
}

// ─────────────────────────────────────────────────────────────── dashboard
function dashboard(ctx) {
  const { tenant, lang } = ctx
  AU.ensure(tenant)
  const customers = tenant.collections.customers || []
  const openCs = customers.filter((c) => OPEN_STAGES.includes(c.stage || 'new'))
  const openValue = openCs.reduce((s, c) => s + Number(c.value || 0), 0)
  const acts = allActivities(tenant)
  const openActs = acts.filter((a) => a.status === 'open')
  const today = todayStr()
  const overdue = openActs.filter((a) => a.due_at && a.due_at < today)
  const dueToday = openActs.filter((a) => a.due_at === today)
  const runs = tenant.collections.automation_runs || []
  const todayRuns = runs.filter((r) => String(r.started_at || '').slice(0, 10) === today)
  const won = customers.filter((c) => c.stage === 'won').length

  const kpis = `<div class="grid grid-4">
    ${kpi(L(lang, 'العملاء والفرص', 'Customers & leads'), String(customers.length), L(lang, won + ' عميل فعلي', won + ' won'))}
    ${kpi(L(lang, 'قيمة الفرص المفتوحة', 'Open pipeline'), money(openValue, tenant.currency, lang), L(lang, openCs.length + ' فرصة مفتوحة', openCs.length + ' open opportunities'))}
    ${kpi(L(lang, 'متابعات متأخرة', 'Overdue follow-ups'), String(overdue.length), L(lang, dueToday.length + ' مستحقة اليوم', dueToday.length + ' due today'), overdue.length ? 'danger' : 'ok')}
    ${kpi(L(lang, 'تشغيلات الأتمتة اليوم', 'Automation runs today'), String(todayRuns.length), L(lang, runs.filter((r) => r.status === 'waiting' || r.status === 'running').length + ' قيد التنفيذ الآن', runs.filter((r) => r.status === 'waiting' || r.status === 'running').length + ' running now'))}
  </div>`

  // pipeline strip
  const byStage = AU.STAGES.map((s) => {
    const list = customers.filter((c) => (c.stage || 'new') === s.v)
    return { s, list, value: list.reduce((a, c) => a + Number(c.value || 0), 0) }
  })
  const maxCount = Math.max(1, ...byStage.map((x) => x.list.length))
  const strip = byStage
    .map(
      (x) => `<a class="pipe-row" href="/t/${esc(tenant.slug)}/pipeline">
        <span class="pipe-name">${esc(lang === 'en' ? x.s.en : x.s.ar)}</span>
        <span class="pipe-bar"><i style="width:${Math.round((x.list.length / maxCount) * 100)}%"></i></span>
        <span class="pipe-num"><b>${x.list.length}</b> · ${esc(money(x.value, tenant.currency, lang))}</span>
      </a>`
    )
    .join('')

  const dueList = openActs
    .filter((a) => a.due_at && a.due_at <= today)
    .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))
    .slice(0, 6)
  const dueCols = [
    { label: L(lang, 'المتابعة', 'Follow-up'), render: (a) => `<b>${esc(a.title)}</b><div class="muted" style="font-size:12px">${esc(optOf(ctx, 'activities', 'type', a.type))}${a.src === 'auto' ? ' · ' + esc(L(lang, 'من الأتمتة', 'from automation')) : ''}</div>` },
    { label: L(lang, 'العميل', 'Customer'), render: (a) => `<a href="/t/${esc(tenant.slug)}/customer/${esc(a.customer_id)}">${esc(customerName(tenant, a.customer_id) || '—')}</a>` },
    { label: L(lang, 'الاستحقاق', 'Due'), render: (a) => (a.due_at && a.due_at < today ? badge(L(lang, 'متأخرة', 'Overdue'), 'danger') : badge(L(lang, 'اليوم', 'Today'), 'warn')) },
    { label: L(lang, 'المسؤول', 'Owner'), render: (a) => esc(a.owner || '—') },
    { label: '', cls: 'end', render: (a) => actRowActions(tenant, a, lang) },
  ]

  const runRows = runs.slice(0, 5)
  const runCols = [
    { label: L(lang, 'القاعدة', 'Rule'), render: (r) => `<b>${esc(r.rule_name || '')}</b>` },
    { label: L(lang, 'العميل', 'Customer'), render: (r) => `<a href="/t/${esc(tenant.slug)}/customer/${esc(r.customer_id)}">${esc(r.customer_name || '')}</a>` },
    { label: L(lang, 'الحالة', 'Status'), render: (r) => badge(runLabel(r.status, lang), runTone(r.status)) },
    { label: L(lang, 'آخر خطوة', 'Last step'), render: (r) => esc(((r.log || []).slice(-1)[0] || {}).detail || '—').slice(0, 60) },
  ]

  const msgs = (tenant.collections.automation_messages || []).slice(0, 4)
  const msgList = msgs.length
    ? msgs
        .map(
          (m) => `<div class="mini-row">
        <div><b>${esc(m.customer_name || '')}</b> <span class="badge badge-gray">${esc(m.channel || '')}</span></div>
        <div class="muted" style="font-size:13px">${esc((m.body || '').slice(0, 120))}</div>
        <div class="muted" style="font-size:11px">${esc(fmtDate(m.at, lang))}</div>
      </div>`
        )
        .join('')
    : `<div class="empty">${esc(L(lang, 'لا رسائل بعد', 'No messages yet'))}</div>`

  const body = `${kpis}
  <div class="split" style="margin-top:18px">
    ${card(L(lang, 'خط المبيعات', 'Pipeline'), strip, { action: `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/pipeline">${esc(L(lang, 'اللوحة', 'Board'))}</a>` })}
    ${card(L(lang, 'متابعات اليوم والمتأخرة', 'Due and overdue'), table(dueCols, dueList, { empty: L(lang, 'لا متابعات مستحقة — تمام', 'Nothing due — all clear') }), { flush: true })}
  </div>
  <div class="split" style="margin-top:18px">
    ${card(L(lang, 'آخر تشغيلات الأتمتة', 'Recent automation runs'), table(runCols, runRows, { empty: L(lang, 'لم تعمل قاعدة بعد', 'No rule has run yet') }), { flush: true, action: `<a class="ghost-btn" href="/t/${esc(tenant.slug)}/automations">${esc(L(lang, 'القواعد', 'Rules'))}</a>` })}
    ${card(L(lang, 'آخر الرسائل المسجلة', 'Latest messages'), msgList)}
  </div>`
  return page(ctx, { title: L(lang, 'لوحة المبيعات', 'Sales dashboard'), active: 'dashboard', body })
}

// ─────────────────────────────────────────────────────────────── pipeline board
function pipelinePage(ctx, flash) {
  const { tenant, lang } = ctx
  AU.ensure(tenant)
  const customers = tenant.collections.customers || []
  const cols = AU.STAGES.map((s) => {
    const list = customers.filter((c) => (c.stage || 'new') === s.v)
    const value = list.reduce((a, c) => a + Number(c.value || 0), 0)
    const cards = list.length
      ? list
          .map(
            (c) => `<a class="lead" href="/t/${esc(tenant.slug)}/customer/${esc(c.id)}">
          <div class="lead-top"><b>${esc(c.name)}</b></div>
          <div class="lead-val">${esc(money(c.value, tenant.currency, lang))}</div>
          <div class="lead-meta">
            <span>${esc(c.contact || '')}</span>
            <span>${esc(c.owner || L(lang, 'غير معيّن', 'unassigned'))}</span>
          </div>
          <div class="lead-foot">${esc(optOf(ctx, 'customers', 'source', c.source))} · ${esc(idleText(c.last_activity_at || c.createdAt, lang))}</div>
        </a>`
          )
          .join('')
      : `<div class="empty" style="padding:14px">${esc(L(lang, 'لا فرص هنا', 'No leads here'))}</div>`
    return `<div class="board-col">
      <div class="board-head"><b>${esc(lang === 'en' ? s.en : s.ar)}</b><span>${list.length} · ${esc(money(value, tenant.currency, lang))}</span></div>
      <div class="board-body">${cards}</div>
    </div>`
  }).join('')

  const body = `<div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'خط المبيعات', 'Pipeline'))}</h2>
      <div class="lead">${esc(L(lang, 'كل عميل في عموده حسب المرحلة — اضغط الكارت تفتح ملف العميل', 'Every lead in its stage column — click a card to open the customer file'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/customers">${esc(L(lang, 'قائمة العملاء', 'Customer list'))}</a>
      <a class="btn" href="/t/${esc(tenant.slug)}/e/customers/new">${icon('plus')} ${esc(L(lang, 'عميل جديد', 'New customer'))}</a>
    </div>
  </div>
  ${flashBar(flash)}
  <div class="board">${cols}</div>`
  return page(ctx, { title: L(lang, 'خط المبيعات', 'Pipeline'), active: 'pipeline', body })
}

// ─────────────────────────────────────────────────────────────── customer list
function customersPage(ctx, q, stage, flash) {
  const { tenant, lang } = ctx
  AU.ensure(tenant)
  let list = tenant.collections.customers || []
  const query = String(q || '').trim()
  if (query) {
    const t = query.toLowerCase()
    list = list.filter((c) =>
      [c.name, c.contact, c.phone, c.email, c.city, c.owner].some((v) => String(v || '').toLowerCase().includes(t))
    )
  }
  if (stage) list = list.filter((c) => (c.stage || 'new') === stage)

  const chips = [{ v: '', ar: 'الكل', en: 'All' }]
    .concat(AU.STAGES.map((s) => ({ v: s.v, ar: s.ar, en: s.en })))
    .map(
      (s) => `<a class="chip${String(stage || '') === s.v ? ' on' : ''}" href="/t/${esc(tenant.slug)}/customers?${s.v ? 'stage=' + esc(s.v) : ''}${query ? (s.v ? '&' : '') + 'q=' + encodeURIComponent(query) : ''}">${esc(lang === 'en' ? s.en : s.ar)}</a>`
    )
    .join('')

  const cols = [
    {
      label: L(lang, 'العميل', 'Customer'),
      render: (c) => `<a href="/t/${esc(tenant.slug)}/customer/${esc(c.id)}"><b>${esc(c.name)}</b></a>
        <div class="muted" style="font-size:12px">${esc(c.contact || '')}${c.city ? ' · ' + esc(c.city) : ''}</div>`,
    },
    { label: L(lang, 'الجوال', 'Mobile'), render: (c) => `<span class="mono">${esc(c.phone || '—')}</span>` },
    { label: L(lang, 'المصدر', 'Source'), render: (c) => esc(optOf(ctx, 'customers', 'source', c.source)) },
    { label: L(lang, 'المرحلة', 'Stage'), render: (c) => stageBadge(c.stage || 'new', lang) },
    { label: L(lang, 'المسؤول', 'Owner'), render: (c) => esc(c.owner || '—') },
    { label: L(lang, 'القيمة', 'Value'), cls: 'end', render: (c) => `<b class="num">${esc(money(c.value, tenant.currency, lang))}</b>` },
    { label: L(lang, 'آخر تواصل', 'Last touch'), render: (c) => `<span class="muted">${esc(idleText(c.last_activity_at || c.createdAt, lang))}</span>` },
    {
      label: '',
      cls: 'end',
      render: (c) => `<div class="row-actions"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/customer/${esc(c.id)}">${esc(L(lang, 'الملف', 'Open'))}</a></div>`,
    },
  ]

  const body = `<div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'العملاء والفرص', 'Customers & leads'))}</h2>
      <div class="lead">${esc(list.length + ' ' + L(lang, 'سجل', 'records'))}</div></div>
    <div class="toolbar">
      <form method="get" action="/t/${esc(tenant.slug)}/customers" class="inline" style="display:flex;gap:8px;margin:0">
        ${stage ? `<input type="hidden" name="stage" value="${esc(stage)}"/>` : ''}
        <input class="search-input" name="q" value="${esc(query)}" placeholder="${esc(L(lang, 'ابحث بالاسم أو الجوال أو المدينة', 'Search name, mobile or city'))}"/>
        <button class="ghost-btn" type="submit">${esc(L(lang, 'بحث', 'Search'))}</button>
      </form>
      <a class="btn" href="/t/${esc(tenant.slug)}/e/customers/new">${icon('plus')} ${esc(L(lang, 'عميل جديد', 'New customer'))}</a>
    </div>
  </div>
  ${flashBar(flash)}
  <div class="chips">${chips}</div>
  ${card(null, table(cols, list, { empty: L(lang, 'لا نتائج', 'No results') }), { flush: true })}`
  return page(ctx, { title: L(lang, 'العملاء والفرص', 'Customers & leads'), active: 'customers', body })
}

// ─────────────────────────────────────────────────────────────── customer file
function customerPage(ctx, cu, flash) {
  const { tenant, lang } = ctx
  AU.ensure(tenant)
  const slug = tenant.slug
  const acts = allActivities(tenant).filter((a) => a.customer_id === cu.id)
  const openActs = acts.filter((a) => a.status === 'open')
  const notes = (tenant.collections.notes || []).filter((n) => n.customer_id === cu.id)
  const msgs = (tenant.collections.automation_messages || []).filter((m) => m.customer_id === cu.id)
  const runs = (tenant.collections.automation_runs || []).filter((r) => r.customer_id === cu.id)

  const stageOptions = AU.STAGES.map((s) => `<option value="${esc(s.v)}"${(cu.stage || 'new') === s.v ? ' selected' : ''}>${esc(lang === 'en' ? s.en : s.ar)}</option>`).join('')
  const typeOptions = (tenant.industryRef.entities.activities.fields.find((f) => f.key === 'type').options || [])
    .map((o) => `<option value="${esc(o.v)}">${esc(lang === 'en' ? o.en : o.ar)}</option>`)
    .join('')

  // ── timeline
  const ev = []
  for (const m of msgs) ev.push({ at: m.at, kind: 'message', title: L(lang, 'رسالة ' + (m.channel || ''), 'Message ' + (m.channel || '')), text: m.body || '' })
  for (const a of acts) {
    ev.push({
      at: a.at || a.due_at,
      kind: a.src === 'auto' ? 'auto' : 'activity',
      title: optOf(ctx, 'activities', 'type', a.type) + ' · ' + a.title,
      text: (a.status === 'done' ? L(lang, 'منتهية', 'done') : L(lang, 'مفتوحة · استحقاق ', 'open · due ') + (a.due_at || '')) + (a.note ? ' — ' + a.note : ''),
    })
  }
  for (const n of notes) ev.push({ at: n.createdAt, kind: 'note', title: L(lang, 'ملاحظة', 'Note') + (n.author ? ' · ' + n.author : ''), text: n.body || '' })
  for (const h of cu.history || []) {
    if (h.type === 'stage') ev.push({ at: h.at, kind: 'stage', title: L(lang, 'تغيّرت المرحلة', 'Stage changed'), text: AU.stageLabel(h.from, lang) + ' ← ' + AU.stageLabel(h.to, lang) + (h.by ? ' · ' + h.by : '') })
    else ev.push({ at: h.at, kind: 'created', title: L(lang, 'إنشاء السجل', 'Record created'), text: h.text || '' })
  }
  for (const r of runs) ev.push({ at: r.started_at, kind: 'run', title: L(lang, 'تشغيل أتمتة', 'Automation run') + ' · ' + (r.rule_name || ''), text: runLabel(r.status, lang) })
  ev.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
  const dot = { message: 'ok', auto: 'brand', activity: 'brand', note: 'gray', stage: 'warn', created: 'gray', run: 'brand' }
  const timeline = ev.length
    ? ev
        .slice(0, 40)
        .map(
          (e) => `<div class="tl-row">
        <span class="tl-dot tl-${esc(dot[e.kind] || 'gray')}"></span>
        <div class="tl-main">
          <div class="tl-head"><b>${esc(e.title)}</b><span class="muted">${esc(fmtDate(e.at, lang))}</span></div>
          <div class="tl-detail">${esc(e.text)}</div>
        </div>
      </div>`
        )
        .join('')
    : `<div class="empty">${esc(L(lang, 'لا حركة بعد', 'No history yet'))}</div>`

  const openCols = [
    { label: L(lang, 'المتابعة', 'Follow-up'), render: (a) => `<b>${esc(a.title)}</b>${a.src === 'auto' ? ' ' + badge(L(lang, 'أتمتة', 'auto'), 'brand') : ''}` },
    { label: L(lang, 'النوع', 'Type'), render: (a) => esc(optOf(ctx, 'activities', 'type', a.type)) },
    { label: L(lang, 'الاستحقاق', 'Due'), render: (a) => `<span class="muted">${esc(a.due_at || '—')}</span>` },
    { label: '', cls: 'end', render: (a) => actRowActions(tenant, a, lang) },
  ]

  const header = `<div class="card"><div class="card-body">
    <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <div style="flex:1;min-width:240px">
        <h2 style="margin:0 0 4px;font-size:20px">${esc(cu.name)}</h2>
        <div class="muted">${esc(cu.contact || '')}${cu.city ? ' · ' + esc(cu.city) : ''} · ${esc(optOf(ctx, 'customers', 'source', cu.source))}</div>
      </div>
      <div style="text-align:end">
        ${stageBadge(cu.stage || 'new', lang)}
        <div class="kpi-value" style="font-size:20px;margin-top:6px">${esc(money(cu.value, tenant.currency, lang))}</div>
        <div class="muted" style="font-size:12px">${esc(L(lang, 'القيمة المتوقعة', 'Expected value'))}</div>
      </div>
    </div>
    <div class="kv-grid" style="margin-top:14px">
      <div><span class="muted">${esc(L(lang, 'الجوال', 'Mobile'))}</span> <a class="mono" href="tel:${esc(cu.phone || '')}">${esc(cu.phone || '—')}</a></div>
      <div><span class="muted">${esc(L(lang, 'البريد', 'Email'))}</span> ${cu.email ? `<a href="mailto:${esc(cu.email)}">${esc(cu.email)}</a>` : '—'}</div>
      <div><span class="muted">${esc(L(lang, 'المسؤول', 'Owner'))}</span> ${esc(cu.owner || L(lang, 'غير معيّن', 'unassigned'))}</div>
      <div><span class="muted">${esc(L(lang, 'الفريق', 'Team'))}</span> ${esc(cu.team || '—')}</div>
      <div><span class="muted">${esc(L(lang, 'آخر تواصل', 'Last touch'))}</span> ${esc(idleText(cu.last_activity_at || cu.createdAt, lang))}</div>
      <div><span class="muted">${esc(L(lang, 'أُضيف', 'Added'))}</span> ${esc(fmtDate(cu.createdAt, lang))}</div>
    </div>
  </div></div>`

  const actions = `<div class="grid grid-3" style="margin-top:16px">
    ${card(
      L(lang, 'تغيير المرحلة', 'Move the stage'),
      `<form method="post" action="/t/${esc(slug)}/customer/${esc(cu.id)}/stage">
        <div class="field"><label>${esc(L(lang, 'المرحلة الجديدة', 'New stage'))}</label><select name="stage">${stageOptions}</select></div>
        <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm" type="submit">${esc(L(lang, 'حفظ المرحلة', 'Save stage'))}</button></div>
      </form>
      <form method="post" action="/t/${esc(slug)}/customer/${esc(cu.id)}/reply" style="margin-top:10px">
        <button class="ghost-btn" type="submit" style="width:100%">${esc(L(lang, 'سجّل ردّ العميل (يوقف مسارات الانتظار)', 'Log a customer reply (stops waiting runs)'))}</button>
      </form>`
    )}
    ${card(
      L(lang, 'متابعة جديدة', 'New follow-up'),
      `<form method="post" action="/t/${esc(slug)}/customer/${esc(cu.id)}/activity">
        <div class="field"><label>${esc(L(lang, 'المتابعة', 'Follow-up'))}</label><input name="title" required placeholder="${esc(L(lang, 'مثال: مكالمة متابعة العرض', 'e.g. call about the proposal'))}"/></div>
        <div class="form-grid" style="margin-top:8px">
          <div class="field"><label>${esc(L(lang, 'النوع', 'Type'))}</label><select name="type">${typeOptions}</select></div>
          <div class="field"><label>${esc(L(lang, 'الاستحقاق', 'Due'))}</label><input type="date" name="due_at" value="${esc(todayStr())}"/></div>
        </div>
        <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm" type="submit">${esc(L(lang, 'إضافة', 'Add'))}</button></div>
      </form>`
    )}
    ${card(
      L(lang, 'ملاحظة', 'Note'),
      `<form method="post" action="/t/${esc(slug)}/customer/${esc(cu.id)}/note">
        <div class="field"><textarea name="body" rows="4" required placeholder="${esc(L(lang, 'اكتب ملاحظة عن العميل…', 'Write a note about this customer…'))}"></textarea></div>
        <div class="form-actions" style="margin-top:8px"><button class="btn btn-sm" type="submit">${esc(L(lang, 'حفظ الملاحظة', 'Save note'))}</button></div>
      </form>`
    )}
  </div>`

  const body = `${header}${flashBar(flash)}${actions}
  <div class="split" style="margin-top:16px">
    ${card(L(lang, 'سجل الحركة', 'Activity timeline'), timeline, { action: `<span class="muted" style="font-size:12px">${esc(L(lang, ev.length + ' حدث', ev.length + ' events'))}</span>` })}
    <div>
      ${card(L(lang, 'المتابعات المفتوحة', 'Open follow-ups'), table(openCols, openActs, { empty: L(lang, 'لا متابعات مفتوحة', 'No open follow-ups') }), { flush: true })}
      <div style="margin-top:16px">
        ${card(
          L(lang, 'تشغيلات الأتمتة على هذا العميل', 'Automation runs on this customer'),
          runs.length
            ? runs
                .slice(0, 5)
                .map(
                  (r) => `<div class="mini-row"><div style="display:flex;justify-content:space-between;gap:8px">
                <b>${esc(r.rule_name || '')}</b>${badge(runLabel(r.status, lang), runTone(r.status))}</div>
                <div class="muted" style="font-size:12px">${esc(((r.log || []).slice(-1)[0] || {}).detail || '')}</div>
                <a class="ghost-btn" href="/t/${esc(slug)}/automations/run/${esc(r.id)}" style="margin-top:6px">${esc(L(lang, 'تفاصيل التشغيل', 'Run detail'))}</a></div>`
                )
                .join('')
            : `<div class="empty">${esc(L(lang, 'لم يعمل مسار على هذا العميل بعد', 'No rule has run for this customer yet'))}</div>`
        )}
      </div>
    </div>
  </div>`
  return page(ctx, { title: cu.name, active: 'customers', body })
}

// ─────────────────────────────────────────────────────────────── follow-ups list
function activitiesPage(ctx, filter, flash) {
  const { tenant, lang } = ctx
  AU.ensure(tenant)
  const today = todayStr()
  const all = allActivities(tenant)
  const f = filter || 'today'
  let list = all
  if (f === 'today') list = all.filter((a) => a.status === 'open' && a.due_at && a.due_at <= today)
  else if (f === 'overdue') list = all.filter((a) => a.status === 'open' && a.due_at && a.due_at < today)
  else if (f === 'upcoming') list = all.filter((a) => a.status === 'open' && a.due_at && a.due_at > today)
  else if (f === 'open') list = all.filter((a) => a.status === 'open')
  else if (f === 'done') list = all.filter((a) => a.status !== 'open')
  list = list.sort((a, b) => String(a.due_at || '').localeCompare(String(b.due_at || '')))

  const tabs = [
    { v: 'today', ar: 'اليوم والمتأخرة', en: 'Today & overdue' },
    { v: 'overdue', ar: 'المتأخرة', en: 'Overdue' },
    { v: 'upcoming', ar: 'القادمة', en: 'Upcoming' },
    { v: 'open', ar: 'كل المفتوحة', en: 'All open' },
    { v: 'done', ar: 'المنتهية', en: 'Done' },
    { v: 'all', ar: 'الكل', en: 'Everything' },
  ]
    .map((t) => `<a class="chip${f === t.v ? ' on' : ''}" href="/t/${esc(tenant.slug)}/activities?f=${esc(t.v)}">${esc(lang === 'en' ? t.en : t.ar)}</a>`)
    .join('')

  const cols = [
    { label: L(lang, 'المتابعة', 'Follow-up'), render: (a) => `<b>${esc(a.title)}</b>${a.note ? `<div class="muted" style="font-size:12px">${esc(a.note)}</div>` : ''}` },
    { label: L(lang, 'العميل', 'Customer'), render: (a) => `<a href="/t/${esc(tenant.slug)}/customer/${esc(a.customer_id)}">${esc(customerName(tenant, a.customer_id) || '—')}</a>` },
    { label: L(lang, 'النوع', 'Type'), render: (a) => esc(optOf(ctx, 'activities', 'type', a.type)) },
    {
      label: L(lang, 'الاستحقاق', 'Due'),
      render: (a) => {
        if (!a.due_at) return '—'
        if (a.status !== 'open') return `<span class="muted">${esc(a.due_at)}</span>`
        if (a.due_at < today) return badge(a.due_at + ' · ' + L(lang, 'متأخرة', 'overdue'), 'danger')
        if (a.due_at === today) return badge(a.due_at + ' · ' + L(lang, 'اليوم', 'today'), 'warn')
        return `<span class="muted">${esc(a.due_at)}</span>`
      },
    },
    { label: L(lang, 'المسؤول', 'Owner'), render: (a) => esc(a.owner || '—') },
    { label: L(lang, 'المصدر', 'Source'), render: (a) => badge(a.src === 'auto' ? L(lang, 'أتمتة', 'automation') : L(lang, 'يدوي', 'manual'), a.src === 'auto' ? 'brand' : 'gray') },
    { label: '', cls: 'end', render: (a) => actRowActions(tenant, a, lang) },
  ]

  const body = `<div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'المتابعات', 'Follow-ups'))}</h2>
      <div class="lead">${esc(L(lang, 'كل ما يجب عمله اليوم، من إنشائك أو من قواعد الأتمتة', 'Everything to do today, yours or created by an automation rule'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(tenant.slug)}/e/activities/new">${icon('plus')} ${esc(L(lang, 'متابعة جديدة', 'New follow-up'))}</a></div>
  </div>
  ${flashBar(flash)}
  <div class="chips">${tabs}</div>
  ${card(null, table(cols, list, { empty: L(lang, 'لا متابعات في هذا العرض', 'Nothing in this view') }), { flush: true })}`
  return page(ctx, { title: L(lang, 'المتابعات', 'Follow-ups'), active: 'activities', body })
}

module.exports = { dashboard, pipelinePage, customersPage, customerPage, activitiesPage, allActivities }
