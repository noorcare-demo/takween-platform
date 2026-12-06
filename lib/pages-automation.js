'use strict'
// Sales automation screens: rule list, rule editor with ordered steps, run log,
// run timeline and the message template list.
const { esc, icon, card, table, badge, kpi } = require('./ui')
const { money } = require('./i18n')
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

function tzOf(tenant) {
  const c = (tenant.settings && tenant.settings.country) || tenant.country || 'SA'
  if (c === 'SA') return 'Asia/Riyadh'
  if (c === 'EG') return 'Africa/Cairo'
  if (c === 'AE') return 'Asia/Dubai'
  if (c === 'KW') return 'Asia/Kuwait'
  if (c === 'QA') return 'Asia/Qatar'
  return 'UTC'
}

function fmtWhen(tenant, iso, lang) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  try {
    const raw = d.toLocaleString('en-GB', {
      timeZone: tzOf(tenant),
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    // Latin digits inside LTR marks so the date never reorders inside Arabic text
    return '\u200e' + raw.replace(',', '') + '\u200e'
  } catch (e) {
    return '\u200e' + d.toISOString().slice(0, 16).replace('T', ' ') + '\u200e'
  }
}

const RUN_STATUS = {
  running: { ar: 'قيد التنفيذ', en: 'Running', tone: 'brand' },
  waiting: { ar: 'بانتظار مدة', en: 'Waiting', tone: 'warn' },
  done: { ar: 'مكتمل', en: 'Done', tone: 'ok' },
  stopped: { ar: 'متوقف', en: 'Stopped', tone: 'gray' },
  failed: { ar: 'فشل', en: 'Failed', tone: 'danger' },
}

function runBadge(v, lang) {
  const m = RUN_STATUS[v] || { ar: v, en: v, tone: 'gray' }
  return badge(lang === 'en' ? m.en : m.ar, m.tone)
}

function onOff(v) {
  return v === 'on'
}

function switchForm(tenant, rule, lang) {
  const on = onOff(rule.active)
  return `<form method="post" action="/t/${esc(tenant.slug)}/automations/${esc(rule.id)}/toggle" style="margin:0">
    <button class="switch${on ? ' on' : ''}" type="submit" title="${esc(L(lang, on ? 'موقوفة — اضغط للإيقاف' : 'مفعّلة — اضغط للتشغيل', on ? 'On — click to pause' : 'Off — click to activate'))}">
      <span class="switch-dot"></span><span class="switch-label">${esc(L(lang, on ? 'مفعّلة' : 'موقوفة', on ? 'On' : 'Off'))}</span>
    </button>
  </form>`
}

// ────────────────────────────────────────────────────────────── rules list
function automationsPage(ctx, flash) {
  const { tenant, lang, t } = ctx
  AU.ensure(tenant)
  const rules = tenant.collections.automations || []
  const all = tenant.collections.automation_runs || []
  const activeRuns = all.filter((r) => r.status === 'running' || r.status === 'waiting')
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayRuns = all.filter((r) => new Date(r.started_at).getTime() >= todayStart.getTime())

  const rows = rules.map((r) => {
    const st = AU.stats(tenant, r.id)
    return { rule: r, st }
  })

  const cols = [
    {
      label: L(lang, 'القاعدة', 'Rule'),
      render: ({ rule, st }) => `<a href="/t/${esc(tenant.slug)}/automations/${esc(rule.id)}"><b>${esc(rule.name)}</b></a>
        <div class="muted" style="font-size:12px">${esc(AU.trigLabel(rule.trigger, lang))}${rule.trigger === 'no_activity' ? ' · ' + esc(String(rule.trigger_days || 3)) + ' ' + esc(L(lang, 'يوم', 'days')) : ''}</div>`,
    },
    {
      label: L(lang, 'الخطوات', 'Steps'),
      render: ({ rule }) =>
        `<b class="num">${esc(String((rule.steps || []).length))}</b>
         <div class="muted" style="font-size:12px">${esc((rule.steps || []).slice(0, 2).map((s) => AU.stepLabel(s.type, lang)).join(' · '))}${(rule.steps || []).length > 2 ? ' …' : ''}</div>`,
    },
    { label: L(lang, 'الحالة', 'Status'), render: ({ rule }) => switchForm(tenant, rule, lang) },
    {
      label: L(lang, 'التشغيلات', 'Runs'),
      cls: 'end',
      render: ({ st }) =>
        `<div class="row-actions" style="justify-content:flex-end">
          ${st.active ? badge(st.active + ' ' + L(lang, 'قيد التنفيذ', 'running'), 'warn') : ''}
          ${st.done ? badge(st.done + ' ' + L(lang, 'مكتمل', 'done'), 'ok') : ''}
          ${st.stopped ? badge(st.stopped + ' ' + L(lang, 'متوقف', 'stopped'), 'gray') : ''}
          ${!st.total ? '<span class="muted">—</span>' : ''}
        </div>`,
    },
    { label: L(lang, 'آخر نشاط', 'Last activity'), render: ({ st }) => `<span class="muted">${esc(fmtWhen(tenant, st.last, lang))}</span>` },
    {
      label: t('actions'),
      cls: 'end',
      render: ({ rule }) => `<div class="row-actions">
        <a class="ghost-btn" href="/t/${esc(tenant.slug)}/automations/${esc(rule.id)}">${esc(L(lang, 'الخطوات', 'Steps'))}</a>
        <a class="ghost-btn" href="/t/${esc(tenant.slug)}/automations/${esc(rule.id)}/log">${esc(L(lang, 'السجل', 'Log'))}</a>
      </div>`,
    },
  ]

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'الأتمتة', 'Automation'))}</h2>
      <div class="lead">${esc(L(lang, 'قواعد تعمل وحدها على العملاء: رسالة، انتظار، مكالمة، تحديث المرحلة، تعيين للمبيعات', 'Rules that run on their own: message, wait, call, stage update, assignment'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(tenant.slug)}/automation-templates">${esc(L(lang, 'قوالب الرسائل', 'Message templates'))}</a>
      <form method="post" action="/t/${esc(tenant.slug)}/automations/new" style="margin:0">
        <button class="btn" type="submit">${icon('plus')} ${esc(L(lang, 'قاعدة جديدة', 'New rule'))}</button>
      </form>
    </div>
  </div>
  ${flashBar(flash)}
  <div class="grid grid-4" style="margin-bottom:16px">
    ${kpi(L(lang, 'القواعد', 'Rules'), String(rules.length))}
    ${kpi(L(lang, 'مفعّلة', 'Active'), String(rules.filter((r) => onOff(r.active)).length), '', 'ok')}
    ${kpi(L(lang, 'تشغيلات جارية', 'Running now'), String(activeRuns.length), L(lang, 'داخل مسار أو بانتظار مدة', 'In a path or waiting'), activeRuns.length ? 'warn' : '')}
    ${kpi(L(lang, 'تشغيلات اليوم', 'Runs today'), String(todayRuns.length))}
  </div>
  ${card(null, table(cols, rows, { empty: L(lang, 'لا توجد قواعد بعد — أضف أول قاعدة أتمتة', 'No rules yet — add your first automation') }), { flush: true })}
  <div class="muted" style="margin-top:14px;font-size:13px">
    ${esc(L(lang, 'الرسائل تُسجَّل في سجل العميل داخل النظام. لا يوجد مزوّد رسائل (واتساب أو SMS) موصول، فلا تخرج رسالة إلى خارج النظام.', 'Messages are recorded in the customer timeline inside the system. No WhatsApp or SMS provider is connected, so nothing leaves the system.'))}
  </div>`
  return page(ctx, { title: L(lang, 'الأتمتة', 'Automation'), active: 'automation', body })
}

// ────────────────────────────────────────────────────────── step add/edit form
function assigneeOptions(tenant) {
  const users = (tenant.users || []).map((u) => ({ v: 'user:' + u.name, label: u.name + ' · ' + (u.role || '') }))
  const teams = (tenant.collections.sales_teams || []).map((tm) => ({ v: 'team:' + tm.name, label: tm.name }))
  return users.concat(teams)
}

function stepFields(ctx, step, prefix) {
  const { tenant, lang } = ctx
  const s = step || {}
  const id = (k) => prefix + '_' + k
  const tplOptions = (AU.templates(tenant) || [])
    .map((x) => `<option value="${esc(x.id)}"${String(s.template_id) === String(x.id) ? ' selected' : ''}>${esc(x.name)}</option>`)
    .join('')
  const chOptions = AU.CHANNELS.map((c) => `<option value="${esc(c.v)}"${String(s.channel) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const actOptions = AU.ACTIVITY_TYPES.map((c) => `<option value="${esc(c.v)}"${String(s.activity) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const unitOptions = AU.UNITS.map((c) => `<option value="${esc(c.v)}"${String(s.unit) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const stageOptions = AU.STAGES.map((c) => `<option value="${esc(c.v)}"${String(s.stage) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const fieldOptions = AU.COND_FIELDS.map((c) => `<option value="${esc(c.v)}"${String(s.field) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const opOptions = AU.COND_OPS.map((c) => `<option value="${esc(c.v)}"${String(s.op) === String(c.v) ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')
  const assignOptions = assigneeOptions(tenant)
    .map((o) => `<option value="${esc(o.v)}"${String(s.assignee) === String(o.v) ? ' selected' : ''}>${esc(o.label)}</option>`)
    .join('')

  return `
  <div class="step-fields" data-for="message">
    <div class="field"><label>${esc(L(lang, 'القالب', 'Template'))}</label>
      <select name="template_id"><option value="">—</option>${tplOptions}</select></div>
    <div class="field"><label>${esc(L(lang, 'القناة', 'Channel'))}</label><select name="channel">${chOptions}</select></div>
  </div>
  <div class="step-fields" data-for="activity">
    <div class="field"><label>${esc(L(lang, 'النوع', 'Type'))}</label><select name="activity">${actOptions}</select></div>
    <div class="field wide"><label>${esc(L(lang, 'العنوان', 'Title'))}</label><input name="title" type="text" value="${esc(s.title || '')}" placeholder="${esc(L(lang, 'مكالمة تعريفية مع العميل', 'Intro call with the customer'))}"/></div>
  </div>
  <div class="step-fields" data-for="wait">
    <div class="field"><label>${esc(L(lang, 'المدة', 'Delay'))}</label><input name="amount" type="number" min="1" step="1" value="${esc(s.amount != null ? s.amount : 1)}"/></div>
    <div class="field"><label>${esc(L(lang, 'الوحدة', 'Unit'))}</label><select name="unit">${unitOptions}</select></div>
  </div>
  <div class="step-fields" data-for="stage">
    <div class="field"><label>${esc(L(lang, 'المرحلة الجديدة', 'New stage'))}</label><select name="stage">${stageOptions}</select></div>
  </div>
  <div class="step-fields" data-for="assign">
    <div class="field wide"><label>${esc(L(lang, 'إلى', 'Assign to'))}</label><select name="assignee">${assignOptions}</select></div>
  </div>
  <div class="step-fields" data-for="condition">
    <div class="field"><label>${esc(L(lang, 'الحقل', 'Field'))}</label><select name="field">${fieldOptions}</select></div>
    <div class="field"><label>${esc(L(lang, 'المقارنة', 'Operator'))}</label><select name="op">${opOptions}</select></div>
    <div class="field"><label>${esc(L(lang, 'القيمة', 'Value'))}</label><input name="value" type="text" value="${esc(s.value != null ? s.value : '')}"/></div>
  </div>`
}

const STEP_SCRIPT = `<script>
(function(){
  function sync(){
    var el = document.getElementById('step-type');
    if(!el) return;
    var v = el.value;
    document.querySelectorAll('.step-fields').forEach(function(g){
      g.style.display = g.getAttribute('data-for') === v ? '' : 'none';
    });
  }
  var s = document.getElementById('step-type');
  if(s){ s.addEventListener('change', sync); sync(); }
})();
</script>`

// ───────────────────────────────────────────────────────────── rule editor
function rulePage(ctx, rule, editStepId, flash) {
  const { tenant, lang, t } = ctx
  const slug = tenant.slug
  const steps = rule.steps || []
  const st = AU.stats(tenant, rule.id)
  const editStep = editStepId ? steps.find((s) => s.id === editStepId) : null

  const typeOptions = AU.STEP_TYPES.map((s) => `<option value="${esc(s.v)}">${esc(lang === 'en' ? s.en : s.ar)}</option>`).join('')
  const trigOptions = AU.triggersFor(tenant).map((s) => `<option value="${esc(s.v)}"${rule.trigger === s.v ? ' selected' : ''}>${esc(lang === 'en' ? s.en : s.ar)}</option>`).join('')

  const stepsHtml = steps.length
    ? steps
        .map((s, i) => {
          const isEdit = editStep && editStep.id === s.id
          const inner = isEdit
            ? `<form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/step/${esc(s.id)}/update" class="step-edit">
                 <input type="hidden" name="type" value="${esc(s.type)}"/>
                 ${stepFields(ctx, s, 'edit')}
                 <div class="form-actions" style="margin-top:8px">
                   <button class="btn btn-sm" type="submit">${esc(t('save'))}</button>
                   <a class="ghost-btn" href="/t/${esc(slug)}/automations/${esc(rule.id)}">${esc(L(lang, 'إلغاء', 'Cancel'))}</a>
                 </div>
               </form>`
            : ''
          return `<div class="auto-step${isEdit ? ' editing' : ''}">
            <div class="step-num">${i + 1}</div>
            <div class="step-main">
              <div class="step-head">
                <b>${esc(AU.stepLabel(s.type, lang))}</b>
                ${s.type === 'wait' ? badge(L(lang, 'انتظار', 'Wait'), 'warn') : ''}
                ${s.type === 'condition' ? badge(L(lang, 'شرط', 'Condition'), 'gray') : ''}
              </div>
              <div class="step-sub">${esc(AU.stepSummary(tenant, s, lang))}</div>
              ${inner}
            </div>
            <div class="step-actions">
              <form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/step/${esc(s.id)}/move" style="margin:0">
                <input type="hidden" name="dir" value="up"/><button class="icon-btn" type="submit" ${i === 0 ? 'disabled' : ''} title="${esc(L(lang, 'أعلى', 'Up'))}">▲</button>
              </form>
              <form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/step/${esc(s.id)}/move" style="margin:0">
                <input type="hidden" name="dir" value="down"/><button class="icon-btn" type="submit" ${i === steps.length - 1 ? 'disabled' : ''} title="${esc(L(lang, 'أسفل', 'Down'))}">▼</button>
              </form>
              <a class="icon-btn" href="/t/${esc(slug)}/automations/${esc(rule.id)}?edit=${esc(s.id)}" title="${esc(L(lang, 'تعديل', 'Edit'))}">✎</a>
              <form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/step/${esc(s.id)}/delete" style="margin:0">
                <button class="icon-btn danger" type="submit" title="${esc(L(lang, 'حذف', 'Delete'))}">✕</button>
              </form>
            </div>
          </div>`
        })
        .join('')
    : `<div class="empty">${esc(L(lang, 'لا توجد خطوات — أضف أول خطوة من الأسفل', 'No steps yet — add the first one below'))}</div>`

  const customers = (tenant.collections.customers || []).slice(0, 200)
  const custOptions = customers.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')
  const recent = AU.runsOf(tenant, rule.id).slice(0, 6)
  const runCols = [
    { label: L(lang, 'العميل', 'Customer'), render: (r) => `<a href="/t/${esc(slug)}/automations/run/${esc(r.id)}"><b>${esc(r.customer_name)}</b></a>` },
    { label: L(lang, 'الحالة', 'Status'), render: (r) => runBadge(r.status, lang) },
    {
      label: L(lang, 'الخطوة', 'Step'),
      render: (r) => `<span class="mono">${esc(String(r.current_step || 0))} / ${esc(String(steps.length))}</span>`,
    },
    { label: L(lang, 'بدأ', 'Started'), render: (r) => `<span class="muted">${esc(fmtWhen(tenant, r.started_at, lang))}</span>` },
    { label: L(lang, 'آخر حدث', 'Last event'), render: (r) => esc(((r.log || []).slice(-1)[0] || {}).detail || '—').slice(0, 70) },
  ]

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(rule.name)}</h2>
      <div class="lead">${esc(AU.trigLabel(rule.trigger, lang))}${rule.trigger === 'no_activity' ? ' · ' + esc(String(rule.trigger_days || 3)) + ' ' + esc(L(lang, 'يوم بلا نشاط', 'days of silence')) : ''} · ${esc(String(steps.length))} ${esc(L(lang, 'خطوات', 'steps'))}</div></div>
    <div class="toolbar">
      ${switchForm(tenant, rule, lang)}
      <a class="ghost-btn" href="/t/${esc(slug)}/automations/${esc(rule.id)}/log">${esc(L(lang, 'سجل التشغيل', 'Run log'))}</a>
      <a class="ghost-btn" href="/t/${esc(slug)}/automations">${esc(L(lang, 'كل القواعد', 'All rules'))}</a>
    </div>
  </div>
  ${flashBar(flash)}

  ${card(
    L(lang, 'بيانات القاعدة', 'Rule settings'),
    `<form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/save">
      <div class="form-grid">
        <div class="field wide"><label>${esc(L(lang, 'اسم القاعدة', 'Rule name'))}</label><input name="name" type="text" value="${esc(rule.name)}" required/></div>
        <div class="field"><label>${esc(L(lang, 'المشغّل', 'Trigger'))}</label><select name="trigger">${trigOptions}</select></div>
        <div class="field"><label>${esc(L(lang, 'عدد الأيام (لتوقف النشاط)', 'Days (for no activity)'))}</label><input name="trigger_days" type="number" min="0" step="1" value="${esc(String(rule.trigger_days || 0))}"/></div>
        <div class="field"><label>${esc(L(lang, 'تحديث المرحلة عند', 'Stage change on'))}</label>
          <select name="trigger_stage"><option value="">—</option>${AU.STAGES.map((s) => `<option value="${esc(s.v)}"${rule.trigger_stage === s.v ? ' selected' : ''}>${esc(lang === 'en' ? s.en : s.ar)}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(L(lang, 'حالة القاعدة', 'Rule state'))}</label>
          <select name="active"><option value="on"${onOff(rule.active) ? ' selected' : ''}>${esc(L(lang, 'مفعّلة', 'Active'))}</option><option value="off"${!onOff(rule.active) ? ' selected' : ''}>${esc(L(lang, 'موقوفة', 'Paused'))}</option></select></div>
      </div>
      <div class="check-line" style="margin-top:12px">
        <label class="check"><input type="checkbox" name="stop_on_reply" value="on"${onOff(rule.stop_on_reply) ? ' checked' : ''}/> ${esc(L(lang, 'إيقاف المسار إذا ردّ العميل على الرسالة', 'Stop the flow when the customer replies'))}</label>
        <label class="check"><input type="checkbox" name="stop_on_stage" value="on"${onOff(rule.stop_on_stage) ? ' checked' : ''}/> ${esc(L(lang, 'إيقاف المسار إذا تغيّرت مرحلة العميل', 'Stop the flow when the stage changes'))}</label>
      </div>
      <div class="form-actions"><button class="btn" type="submit">${esc(t('save'))}</button></div>
    </form>`
  )}

  ${card(
    L(lang, 'الخطوات', 'Steps'),
    `<div class="auto-steps">${stepsHtml}</div>
     <form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/step/add" class="step-add">
       <div class="step-add-head">
         <div class="field"><label>${esc(L(lang, 'نوع الخطوة', 'Step type'))}</label>
           <select name="type" id="step-type">${typeOptions}</select></div>
         ${stepFields(ctx, {}, 'new')}
         <div class="form-actions" style="margin:0;align-self:end"><button class="btn" type="submit">${icon('plus')} ${esc(L(lang, 'إضافة خطوة', 'Add step'))}</button></div>
       </div>
     </form>
     ${STEP_SCRIPT}`,
    { action: `<span class="muted" style="font-size:12px">${esc(L(lang, 'الخطوات تعمل بالترتيب من الأعلى للأسفل', 'Steps run top to bottom'))}</span>` }
  )}

  ${card(
    L(lang, 'آخر التشغيلات', 'Recent runs'),
    table(runCols, recent, { empty: L(lang, 'لم تُشغَّل القاعدة بعد', 'The rule has not run yet') }) +
      (recent.length ? `<div style="margin-top:12px"><a class="ghost-btn" href="/t/${esc(slug)}/automations/${esc(rule.id)}/log">${esc(L(lang, 'كل التشغيلات', 'All runs'))}</a></div>` : '')
  )}

  ${card(
    L(lang, 'تشغيل تجريبي', 'Test run'),
    `<form method="post" action="/t/${esc(slug)}/automations/${esc(rule.id)}/test" class="inline" style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <div class="field" style="min-width:260px"><label>${esc(L(lang, 'العميل', 'Customer'))}</label><select name="customer_id">${custOptions}</select></div>
      <button class="btn btn-line" type="submit">${esc(L(lang, 'ابدأ المسار الآن', 'Start the flow now'))}</button>
      <span class="muted" style="font-size:12px">${esc(L(lang, 'يبدأ تشغيلاً حقيقياً على بيانات العميل ويظهر في السجل', 'Starts a real run on that customer and shows in the log'))}</span>
    </form>`
  )}`
  return page(ctx, { title: rule.name, active: 'automation', body })
}

// ─────────────────────────────────────────────────────────────── run log
function runLogPage(ctx, rule, flash) {
  const { tenant, lang, t } = ctx
  const slug = tenant.slug
  const runs = AU.runsOf(tenant, rule.id)
  const cols = [
    {
      label: L(lang, 'العميل', 'Customer'),
      render: (r) => `<a href="/t/${esc(slug)}/automations/run/${esc(r.id)}"><b>${esc(r.customer_name)}</b></a>
        <div class="muted" style="font-size:12px">${esc(AU.trigLabel(r.trigger, lang))}${r.ref ? ' · ' + esc(r.ref) : ''}</div>`,
    },
    { label: L(lang, 'الحالة', 'Status'), render: (r) => runBadge(r.status, lang) },
    { label: L(lang, 'الخطوة الحالية', 'Current step'), render: (r) => `<span class="mono">${esc(String(r.current_step || 0))} / ${esc(String((rule.steps || []).length))}</span>` },
    { label: L(lang, 'بدأ', 'Started'), render: (r) => `<span class="muted">${esc(fmtWhen(tenant, r.started_at, lang))}</span>` },
    { label: L(lang, 'آخر تحديث', 'Updated'), render: (r) => `<span class="muted">${esc(fmtWhen(tenant, r.updated_at, lang))}</span>` },
    {
      label: L(lang, 'آخر حدث', 'Last event'),
      render: (r) => esc(((r.log || []).slice(-1)[0] || {}).detail || '—').slice(0, 80),
    },
    { label: t('actions'), cls: 'end', render: (r) => `<a class="ghost-btn" href="/t/${esc(slug)}/automations/run/${esc(r.id)}">${esc(L(lang, 'التفصيل', 'Details'))}</a>` },
  ]
  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'سجل التشغيل', 'Run log'))} — ${esc(rule.name)}</h2>
      <div class="lead">${esc(L(lang, 'كل عميل دخل المسار، وأين وصل، وماذا نُفّذ ومتى', 'Every customer that entered the flow, where they are and what ran'))}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(slug)}/automations/${esc(rule.id)}">${esc(L(lang, 'القاعدة', 'Rule'))}</a>
      <a class="ghost-btn" href="/t/${esc(slug)}/automations">${esc(L(lang, 'كل القواعد', 'All rules'))}</a>
    </div>
  </div>
  ${flashBar(flash)}
  ${card(null, table(cols, runs, { empty: L(lang, 'لا توجد تشغيلات بعد', 'No runs yet') }), { flush: true })}`
  return page(ctx, { title: L(lang, 'سجل التشغيل', 'Run log'), active: 'automation', body })
}

// ─────────────────────────────────────────────────────────────── run detail
function runPage(ctx, run, flash) {
  const { tenant, lang, t } = ctx
  const slug = tenant.slug
  const rule = AU.ruleOf(tenant, run.rule_id)
  const total = rule ? (rule.steps || []).length : 0
  const entries = run.log || []
  const timeline = entries
    .map((e) => {
      const isStep = e.step_type
      const title = isStep ? AU.stepLabel(e.step_type, lang) : e.status === 'start' ? L(lang, 'بدء التشغيل', 'Run started') : e.status === 'done' ? L(lang, 'اكتمل', 'Completed') : e.status === 'stopped' ? L(lang, 'توقف', 'Stopped') : e.status === 'resume' ? L(lang, 'استكمال', 'Resumed') : L(lang, 'حدث', 'Event')
      const tone = e.status === 'ok' ? 'ok' : e.status === 'wait' ? 'warn' : e.status === 'failed' ? 'danger' : e.status === 'stopped' ? 'gray' : e.status === 'done' ? 'ok' : 'brand'
      return `<div class="tl-row">
        <div class="tl-dot tl-${tone}"></div>
        <div class="tl-main">
          <div class="tl-head"><b>${isStep ? esc(String(e.step_index + 1)) + '. ' : ''}${esc(title)}</b>
            <span class="muted" style="font-size:12px">${esc(fmtWhen(tenant, e.at, lang))}</span></div>
          <div class="tl-detail">${esc(e.detail || '')}</div>
        </div>
      </div>`
    })
    .join('')

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(run.customer_name)}</h2>
      <div class="lead">${esc(run.rule_name)} · ${esc(AU.trigLabel(run.trigger, lang))}${run.ref ? ' · ' + esc(run.ref) : ''}</div></div>
    <div class="toolbar">
      <a class="ghost-btn" href="/t/${esc(slug)}/automations/${esc(run.rule_id)}/log">${esc(L(lang, 'السجل', 'Run log'))}</a>
      <a class="ghost-btn" href="/t/${esc(slug)}/e/customers/${esc(run.customer_id)}">${esc(L(lang, 'بطاقة العميل', 'Customer'))}</a>
    </div>
  </div>
  ${flashBar(flash)}
  <div class="grid grid-4" style="margin-bottom:16px">
    ${kpi(L(lang, 'الحالة', 'Status'), runBadge(run.status, lang))}
    ${kpi(L(lang, 'الخطوة', 'Step'), esc(String(run.current_step || 0)) + ' / ' + esc(String(total)))}
    ${kpi(L(lang, 'بدأ', 'Started'), `<span style="font-size:16px">${esc(fmtWhen(tenant, run.started_at, lang))}</span>`)}
    ${kpi(L(lang, 'آخر تحديث', 'Updated'), `<span style="font-size:16px">${esc(fmtWhen(tenant, run.updated_at, lang))}</span>`)}
  </div>
  ${run.status === 'waiting' && run.next_run_at ? `<div class="flash flash-ok" style="margin:0 0 14px">${esc(L(lang, 'بانتظار انتهاء المدة — الخطوة التالية تعمل في ', 'Waiting — next step runs at '))}${esc(fmtWhen(tenant, run.next_run_at, lang))}</div>` : ''}
  ${run.stopped_reason ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(L(lang, 'سبب التوقف: ', 'Stopped because: '))}${esc(run.stopped_reason)}</div>` : ''}
  ${card(L(lang, 'مسار التنفيذ', 'Execution timeline'), timeline || `<div class="empty">${esc(L(lang, 'لا توجد أحداث', 'No events'))}</div>`)}
  <div class="toolbar" style="margin-top:4px">
    <form method="post" action="/t/${esc(slug)}/automations/run/${esc(run.id)}/reply" style="margin:0">
      <button class="btn btn-line" type="submit">${esc(L(lang, 'تسجيل رد العميل', 'Record a customer reply'))}</button>
    </form>
    ${
      run.status === 'running' || run.status === 'waiting'
        ? `<form method="post" action="/t/${esc(slug)}/automations/run/${esc(run.id)}/stop" style="margin:0"><button class="ghost-btn" type="submit">${esc(L(lang, 'إيقاف التشغيل', 'Stop the run'))}</button></form>`
        : ''
    }
    <span class="muted" style="font-size:12px">${esc(L(lang, 'تسجيل الرد يوقف كل مسار لهذا العميل مضبوط على الإيقاف عند الرد', 'Recording a reply stops every flow for this customer that is set to stop on reply'))}</span>
  </div>`
  return page(ctx, { title: L(lang, 'تشغيل', 'Run'), active: 'automation', body })
}

// ──────────────────────────────────────────────────────────── templates page
function templatesPage(ctx, editId, flash) {
  const { tenant, lang, t } = ctx
  const slug = tenant.slug
  AU.ensure(tenant)
  const list = AU.templates(tenant)
  const edit = editId ? list.find((x) => x.id === editId) : null
  const chOptions = (cur) => AU.CHANNELS.map((c) => `<option value="${esc(c.v)}"${cur === c.v ? ' selected' : ''}>${esc(lang === 'en' ? c.en : c.ar)}</option>`).join('')

  const rows = list.map((x) => ({ ...x, editing: edit && edit.id === x.id }))
  const cols = [
    { label: L(lang, 'القالب', 'Template'), render: (r) => `<b>${esc(r.name)}</b>` },
    { label: L(lang, 'القناة', 'Channel'), render: (r) => badge(AU.channelLabel(r.channel, lang), 'brand') },
    {
      label: L(lang, 'النص', 'Body'),
      render: (r) => `<div class="muted" style="max-width:520px">${esc(r.body)}</div><div class="mono" style="font-size:11px;color:#6b7280">${esc(L(lang, 'المتغيّرات: ', 'Variables: '))}${esc((String(r.body).match(/\{\{[a-z_]+\}\}/g) || []).join(' '))}</div>`,
    },
    {
      label: t('actions'),
      cls: 'end',
      render: (r) => `<div class="row-actions">
        <a class="ghost-btn" href="/t/${esc(slug)}/automation-templates?edit=${esc(r.id)}">${esc(t('edit'))}</a>
        <form method="post" action="/t/${esc(slug)}/automation-templates/${esc(r.id)}/delete" style="margin:0"><button class="ghost-btn" type="submit">${esc(L(lang, 'حذف', 'Delete'))}</button></form>
      </div>`,
    },
  ]

  const form = `<form method="post" action="/t/${esc(slug)}/automation-templates/save">
    ${edit ? `<input type="hidden" name="id" value="${esc(edit.id)}"/>` : ''}
    <div class="form-grid">
      <div class="field"><label>${esc(L(lang, 'اسم القالب', 'Template name'))}</label><input name="name" type="text" value="${esc(edit ? edit.name : '')}" required/></div>
      <div class="field"><label>${esc(L(lang, 'القناة', 'Channel'))}</label><select name="channel">${chOptions(edit ? edit.channel : 'whatsapp')}</select></div>
      <div class="field wide"><label>${esc(L(lang, 'نص الرسالة', 'Message body'))}</label>
        <textarea name="body" rows="4" required>${esc(edit ? edit.body : '')}</textarea>
        <small>${esc(L(lang, 'المتغيّرات: {{customer_name}} {{company}} {{invoice_number}} {{amount}} {{stage}}', 'Variables: {{customer_name}} {{company}} {{invoice_number}} {{amount}} {{stage}}'))}</small></div>
    </div>
    <div class="form-actions">
      <button class="btn" type="submit">${esc(edit ? t('save') : L(lang, 'إضافة القالب', 'Add template'))}</button>
      ${edit ? `<a class="ghost-btn" href="/t/${esc(slug)}/automation-templates">${esc(L(lang, 'إلغاء', 'Cancel'))}</a>` : ''}
    </div>
  </form>`

  const body = `
  <div class="page-head">
    <div><h2 style="font-size:20px">${esc(L(lang, 'قوالب الرسائل', 'Message templates'))}</h2>
      <div class="lead">${esc(L(lang, 'نصوص جاهزة بمتغيّرات تُستخدم في خطوات الأتمتة', 'Ready texts with variables used by automation steps'))}</div></div>
    <div class="toolbar"><a class="ghost-btn" href="/t/${esc(slug)}/automations">${esc(L(lang, 'الأتمتة', 'Automation'))}</a></div>
  </div>
  ${flashBar(flash)}
  ${card(null, table(cols, rows, { empty: L(lang, 'لا توجد قوالب', 'No templates') }), { flush: true })}
  ${card(edit ? L(lang, 'تعديل القالب', 'Edit template') : L(lang, 'قالب جديد', 'New template'), form)}`
  return page(ctx, { title: L(lang, 'قوالب الرسائل', 'Message templates'), active: 'automation', body })
}

module.exports = {
  automationsPage,
  rulePage,
  runLogPage,
  runPage,
  templatesPage,
  fmtWhen,
  tzOf,
}
