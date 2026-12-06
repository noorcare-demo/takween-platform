'use strict'
// Sales automation: rules with an ordered list of steps that actually run on the
// tenant data. Waits are held by next_run_at and advanced by the ticker in server.js.
const { uid } = require('./store')
const { r2 } = require('./accounting')
const { money } = require('./i18n')

const TRIGGERS = [
  { v: 'customer_created', ar: 'عميل جديد', en: 'New customer' },
  { v: 'stage_changed', ar: 'تغيّرت مرحلة العميل', en: 'Customer stage changed' },
  { v: 'invoice_created', ar: 'إنشاء فاتورة بيع', en: 'Invoice created' },
  { v: 'invoice_paid', ar: 'سداد فاتورة', en: 'Invoice paid' },
  { v: 'no_activity', ar: 'توقف النشاط لمدة', en: 'No activity for' },
  { v: 'activity_done', ar: 'إتمام متابعة', en: 'Follow-up completed' },
]

// The invoice triggers only make sense where there are sales invoices; a CRM
// tenant gets the customer and follow-up triggers instead.
function triggersFor(tenant) {
  if (!tenant) return TRIGGERS
  if (tenant.activity === 'crm') return TRIGGERS.filter((t) => t.v !== 'invoice_created' && t.v !== 'invoice_paid')
  return TRIGGERS
}

const STAGES = [
  { v: 'new', ar: 'عميل محتمل', en: 'New lead' },
  { v: 'contacted', ar: 'تم التواصل', en: 'Contacted' },
  { v: 'qualified', ar: 'مؤهل', en: 'Qualified' },
  { v: 'proposal', ar: 'عرض سعر', en: 'Proposal sent' },
  { v: 'negotiation', ar: 'تفاوض', en: 'Negotiation' },
  { v: 'won', ar: 'عميل فعلي', en: 'Customer won' },
  { v: 'lost', ar: 'مفقود', en: 'Lost' },
]

const STEP_TYPES = [
  { v: 'message', ar: 'إرسال رسالة من قالب', en: 'Send a message from a template' },
  { v: 'activity', ar: 'تسجيل مكالمة أو إنشاء مهمة', en: 'Log a call or create a task' },
  { v: 'wait', ar: 'انتظار مدة', en: 'Wait a delay' },
  { v: 'stage', ar: 'تحديث مرحلة العميل', en: 'Update the lifecycle stage' },
  { v: 'assign', ar: 'تعيين إلى مسؤول أو فريق', en: 'Assign to a salesperson or a team' },
  { v: 'condition', ar: 'شرط', en: 'Condition' },
]

const CHANNELS = [
  { v: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { v: 'sms', ar: 'رسالة نصية', en: 'SMS' },
  { v: 'email', ar: 'بريد إلكتروني', en: 'Email' },
]

const ACTIVITY_TYPES = [
  { v: 'call', ar: 'مكالمة', en: 'Call' },
  { v: 'task', ar: 'مهمة', en: 'Task' },
  { v: 'meeting', ar: 'اجتماع', en: 'Meeting' },
]

const UNITS = [
  { v: 'minutes', ar: 'دقيقة', en: 'minutes', ms: 60 * 1000 },
  { v: 'hours', ar: 'ساعة', en: 'hours', ms: 60 * 60 * 1000 },
  { v: 'days', ar: 'يوم', en: 'days', ms: 24 * 60 * 60 * 1000 },
]

const COND_FIELDS = [
  { v: 'stage', ar: 'مرحلة العميل', en: 'Lifecycle stage' },
  { v: 'balance', ar: 'رصيد العميل', en: 'Customer balance' },
  { v: 'total_sales', ar: 'إجمالي المبيعات', en: 'Total sales' },
  { v: 'city', ar: 'المدينة', en: 'City' },
]

const COND_OPS = [
  { v: 'eq', ar: 'يساوي', en: 'equals' },
  { v: 'neq', ar: 'لا يساوي', en: 'is not' },
  { v: 'gt', ar: 'أكبر من', en: 'is greater than' },
  { v: 'lt', ar: 'أقل من', en: 'is less than' },
]

function pick(list, v, lang) {
  const o = list.find((x) => x.v === v) || list[0]
  return lang === 'en' ? o.en : o.ar
}
const trigLabel = (v, lang) => pick(TRIGGERS, v, lang || 'ar')
const stageLabel = (v, lang) => pick(STAGES, v, lang || 'ar')
const stepLabel = (v, lang) => pick(STEP_TYPES, v, lang || 'ar')
const channelLabel = (v, lang) => pick(CHANNELS, v, lang || 'ar')
const activityLabel = (v, lang) => pick(ACTIVITY_TYPES, v, lang || 'ar')
const unitLabel = (v, lang) => pick(UNITS, v, lang || 'ar')
const condFieldLabel = (v, lang) => pick(COND_FIELDS, v, lang || 'ar')
const condOpLabel = (v, lang) => pick(COND_OPS, v, lang || 'ar')

function nowIso() {
  return new Date().toISOString()
}
function addMs(iso, ms) {
  return new Date(new Date(iso || nowIso()).getTime() + Number(ms || 0)).toISOString()
}
function unitMs(u) {
  const x = UNITS.find((y) => y.v === u) || UNITS[0]
  return x.ms
}
function stageOf(tenant, customerId) {
  const c = (tenant.collections.customers || []).find((x) => x.id === customerId)
  return (c && c.stage) || 'new'
}

// ── collections ──────────────────────────────────────────────────────────────
const COLLECTIONS = ['automation_templates', 'automations', 'automation_runs', 'automation_messages', 'automation_activities', 'sales_teams']

function ensure(tenant) {
  let created = false
  for (const k of COLLECTIONS) {
    if (!Array.isArray(tenant.collections[k])) {
      tenant.collections[k] = []
      created = true
    }
  }
  if (
    !tenant.automationSeeded &&
    (tenant.activity === 'trading' || tenant.activity === 'crm') &&
    (tenant.collections.customers || []).length
  ) {
    seedDemo(tenant)
    tenant.automationSeeded = true
    created = true
  }
  return created
}

// CRM tenants start with rules that fire on real CRM events: a lead arrives, a
// stage moves, or a customer goes quiet for a few days.
function seedCrmDemo(tenant) {
  const c = tenant.collections
  const ago = (ms) => new Date(Date.now() - ms).toISOString()
  const DAY = 86400000

  if (!(c.sales_teams || []).length) {
    c.sales_teams = [
      { id: uid('team'), name: 'فريق الرياض' },
      { id: uid('team'), name: 'فريق جدة' },
      { id: uid('team'), name: 'فريق الشرقية' },
    ]
  }
  const tpl = (name, channel, body) => ({ id: uid('tpl'), name, channel, body, active: 'on', createdAt: ago(DAY * 20) })
  const t1 = tpl('ترحيب بمهتم جديد', 'whatsapp', 'أهلاً {{customer_name}}، شكراً لتواصلك مع {{company}}. مسؤول المبيعات هيتواصل معاك قريب لتحديد احتياجاتك.')
  const t2 = tpl('متابعة عرض السعر', 'whatsapp', 'مرحباً {{customer_name}}، عرض السعر اللي بعتناه لسه متاح. تحب نعدّل حاجة فيه أو نجاوب على أي سؤال؟')
  const t3 = tpl('إحياء عميل ساكن', 'sms', 'وحشتنا {{customer_name}}، عندنا عروض جديدة الشهر ده ممكن تفيدك. تحب نكلمك؟')
  const t4 = tpl('شكر بعد إتمام الصفقة', 'whatsapp', 'مبروك {{customer_name}}، سعداء بالتعامل معاكم. فريق {{team}} هيتابع التنفيذ معاكم خطوة بخطوة.')
  c.automation_templates = [t1, t2, t3, t4]

  const users = (tenant.users || []).filter((u) => u.role !== 'viewer')
  const agent = (users[0] && users[0].name) || 'مسؤول المبيعات'
  const rep = (users[1] && users[1].name) || agent
  const teamName = (c.sales_teams[0] || {}).name || 'فريق المبيعات'

  const rule = (o) =>
    Object.assign(
      {
        id: uid('aut'),
        active: 'on',
        trigger_days: 0,
        trigger_stage: '',
        stop_on_reply: 'on',
        stop_on_stage: 'on',
        createdAt: ago(DAY * 10),
        created_by: agent,
        steps: [],
      },
      o
    )

  c.automations = [
    rule({
      name: 'ترحيب ومتابعة مهتم جديد',
      trigger: 'customer_created',
      createdAt: ago(DAY * 12),
      steps: [
        { id: uid('st'), type: 'message', template_id: t1.id, channel: 'whatsapp' },
        { id: uid('st'), type: 'wait', amount: 2, unit: 'minutes' },
        { id: uid('st'), type: 'activity', activity: 'call', title: 'مكالمة تعريفية بالمهتم' },
        { id: uid('st'), type: 'stage', stage: 'contacted' },
        { id: uid('st'), type: 'assign', assignee: 'team:' + teamName },
      ],
    }),
    rule({
      name: 'متابعة عرض السعر',
      trigger: 'stage_changed',
      trigger_stage: 'proposal',
      createdAt: ago(DAY * 9),
      steps: [
        { id: uid('st'), type: 'message', template_id: t2.id, channel: 'whatsapp' },
        { id: uid('st'), type: 'wait', amount: 1, unit: 'days' },
        { id: uid('st'), type: 'activity', activity: 'task', title: 'متابعة عرض السعر مع العميل' },
        { id: uid('st'), type: 'assign', assignee: 'user:' + rep },
      ],
    }),
    rule({
      name: 'إحياء عميل ساكن',
      trigger: 'no_activity',
      trigger_days: 3,
      createdAt: ago(DAY * 7),
      steps: [
        { id: uid('st'), type: 'message', template_id: t3.id, channel: 'sms' },
        { id: uid('st'), type: 'activity', activity: 'call', title: 'مكالمة إحياء عميل' },
        { id: uid('st'), type: 'assign', assignee: 'user:' + rep },
      ],
    }),
    rule({
      name: 'شكر وإغلاق بعد الفوز',
      trigger: 'stage_changed',
      trigger_stage: 'won',
      createdAt: ago(DAY * 5),
      steps: [
        { id: uid('st'), type: 'message', template_id: t4.id, channel: 'whatsapp' },
        { id: uid('st'), type: 'activity', activity: 'task', title: 'تسليم العميل لفريق التنفيذ' },
        { id: uid('st'), type: 'assign', assignee: 'team:' + teamName },
      ],
    }),
  ]

  // two runs already in the log so the run log is alive the first time she opens it
  const cs = tenant.collections.customers || []
  const idleRule = c.automations.find((r) => r.trigger === 'no_activity')
  const wonRule = c.automations.find((r) => r.trigger === 'stage_changed' && r.trigger_stage === 'won')
  const wonCustomer = cs.find((x) => x.stage === 'won')
  if (idleRule && cs[4]) startRun(tenant, idleRule, cs[4], { source: 'seed' })
  if (wonRule && wonCustomer) startRun(tenant, wonRule, wonCustomer, { source: 'seed' })
  return true
}

function seedDemo(tenant) {
  if (tenant.activity === 'crm') return seedCrmDemo(tenant)
  const c = tenant.collections
  const ago = (ms) => new Date(Date.now() - ms).toISOString()
  const DAY = 86400000

  c.sales_teams = [
    { id: uid('team'), name: 'فريق الرياض' },
    { id: uid('team'), name: 'فريق جدة' },
    { id: uid('team'), name: 'فريق المنطقة الشرقية' },
  ]
  const tpl = (name, channel, body) => ({ id: uid('tpl'), name, channel, body, active: 'on', createdAt: ago(DAY * 20) })
  const t1 = tpl('ترحيب بعميل جديد', 'whatsapp', 'أهلاً {{customer_name}}، شكراً لتواصلك مع {{company}}. سيتواصل معك مسؤول المبيعات خلال ساعات العمل.')
  const t2 = tpl('تذكير بفاتورة مستحقة', 'whatsapp', 'مرحباً {{customer_name}}، لديك فاتورة {{invoice_number}} بمبلغ {{amount}} مستحقة. نرجو السداد أو التواصل معنا لأي استفسار.')
  const t3 = tpl('شكر بعد السداد', 'whatsapp', 'شكراً {{customer_name}}، وصلنا سداد الفاتورة {{invoice_number}}. سعداء بالتعامل معك.')
  const t4 = tpl('متابعة عرض السعر', 'sms', 'مرحباً {{customer_name}}، عرض السعر ما زال متاحاً. هل تحتاج تفاصيل إضافية؟')
  c.automation_templates = [t1, t2, t3, t4]

  const users = (tenant.users || []).filter((u) => u.role !== 'viewer')
  const agent = (users[0] && users[0].name) || 'مسؤول المبيعات'

  const rules = []
  rules.push({
    id: uid('aut'),
    name: 'ترحيب ومتابعة عميل جديد',
    active: 'on',
    trigger: 'customer_created',
    trigger_days: 0,
    trigger_stage: '',
    stop_on_reply: 'on',
    stop_on_stage: 'on',
    createdAt: ago(DAY * 12),
    created_by: agent,
    steps: [
      { id: uid('st'), type: 'message', template_id: t1.id, channel: 'whatsapp' },
      { id: uid('st'), type: 'wait', amount: 2, unit: 'minutes' },
      { id: uid('st'), type: 'activity', activity: 'call', title: 'مكالمة تعريفية مع العميل' },
      { id: uid('st'), type: 'stage', stage: 'contacted' },
      { id: uid('st'), type: 'assign', assignee: 'team:' + c.sales_teams[0].name },
    ],
  })
  rules.push({
    id: uid('aut'),
    name: 'متابعة فاتورة غير مدفوعة',
    active: 'on',
    trigger: 'invoice_created',
    trigger_days: 0,
    trigger_stage: '',
    stop_on_reply: 'on',
    stop_on_stage: 'on',
    createdAt: ago(DAY * 9),
    created_by: agent,
    steps: [
      { id: uid('st'), type: 'message', template_id: t2.id, channel: 'whatsapp' },
      { id: uid('st'), type: 'wait', amount: 1, unit: 'days' },
      { id: uid('st'), type: 'condition', field: 'balance', op: 'gt', value: '0' },
      { id: uid('st'), type: 'message', template_id: t4.id, channel: 'sms' },
      { id: uid('st'), type: 'assign', assignee: 'user:' + ((users[1] && users[1].name) || agent) },
    ],
  })
  rules.push({
    id: uid('aut'),
    name: 'شكر بعد السداد وتثبيت العميل',
    active: 'on',
    trigger: 'invoice_paid',
    trigger_days: 0,
    trigger_stage: '',
    stop_on_reply: 'on',
    stop_on_stage: 'on',
    createdAt: ago(DAY * 6),
    created_by: agent,
    steps: [
      { id: uid('st'), type: 'message', template_id: t3.id, channel: 'whatsapp' },
      { id: uid('st'), type: 'stage', stage: 'won' },
      { id: uid('st'), type: 'activity', activity: 'task', title: 'مراجعة العميل بعد أول سداد' },
    ],
  })
  rules.push({
    id: uid('aut'),
    name: 'عميل ساكن — تنبيه بعد ٣٠ يوم',
    active: 'off',
    trigger: 'no_activity',
    trigger_days: 30,
    trigger_stage: '',
    stop_on_reply: 'on',
    stop_on_stage: 'off',
    createdAt: ago(DAY * 4),
    created_by: agent,
    steps: [
      { id: uid('st'), type: 'activity', activity: 'task', title: 'الاتصال بعميل لم يتعامل منذ ٣٠ يوماً' },
      { id: uid('st'), type: 'message', template_id: t4.id, channel: 'sms' },
    ],
  })
  c.automations = rules

  // a run that went all the way through, and one that stopped because the customer replied
  const cust = c.customers || []
  const c1 = cust[0]
  const c2 = cust[1]
  if (c1) {
    const started = ago(DAY * 2 + 40 * 60000)
    const run = {
      id: uid('run'),
      rule_id: rules[2].id,
      rule_name: rules[2].name,
      trigger: 'invoice_paid',
      customer_id: c1.id,
      customer_name: c1.name,
      ref: 'INV-1001',
      status: 'done',
      step_index: rules[2].steps.length,
      current_step: rules[2].steps.length,
      started_at: started,
      updated_at: ago(DAY * 2 + 39 * 60000),
      next_run_at: '',
      finished_at: ago(DAY * 2 + 39 * 60000),
      stopped_reason: '',
      source: 'event',
      log: [
        { at: started, step_id: '', step_index: -1, step_type: '', status: 'start', detail: 'بدأ التشغيل · سداد فاتورة' },
        { at: started, step_id: rules[2].steps[0].id, step_index: 0, step_type: 'message', status: 'ok', detail: 'رسالة واتساب: «شكراً ' + c1.name + '، وصلنا سداد الفاتورة INV-1001. سعداء بالتعامل معك.»' },
        { at: started, step_id: rules[2].steps[1].id, step_index: 1, step_type: 'stage', status: 'ok', detail: 'المرحلة ← عميل فعلي' },
        { at: started, step_id: rules[2].steps[2].id, step_index: 2, step_type: 'activity', status: 'ok', detail: 'مهمة: مراجعة العميل بعد أول سداد' },
        { at: ago(DAY * 2 + 39 * 60000), step_id: '', step_index: -1, step_type: '', status: 'done', detail: 'اكتمل التشغيل' },
      ],
    }
    c.automation_runs = [run]
    c.automation_messages = [
      {
        id: uid('msg'),
        customer_id: c1.id,
        customer_name: c1.name,
        channel: 'whatsapp',
        body: 'شكراً ' + c1.name + '، وصلنا سداد الفاتورة INV-1001. سعداء بالتعامل معك.',
        at: started,
        rule_id: rules[2].id,
        run_id: run.id,
        direction: 'out',
        status: 'recorded',
      },
    ]
    c.automation_activities = [
      {
        id: uid('act'),
        customer_id: c1.id,
        customer_name: c1.name,
        activity: 'task',
        title: 'مراجعة العميل بعد أول سداد',
        at: started,
        due_at: addMs(started, DAY),
        status: 'open',
        owner: agent,
        run_id: run.id,
      },
    ]
  }
  if (c2) {
    const started = ago(3 * 60 * 60000)
    const stopped = ago(3 * 60 * 60000 - 4 * 60000)
    c.automation_runs.unshift({
      id: uid('run'),
      rule_id: rules[1].id,
      rule_name: rules[1].name,
      trigger: 'invoice_created',
      customer_id: c2.id,
      customer_name: c2.name,
      ref: 'INV-1002',
      status: 'stopped',
      step_index: 1,
      current_step: 2,
      started_at: started,
      updated_at: stopped,
      next_run_at: '',
      stopped_reason: 'رد العميل على الرسالة',
      source: 'event',
      log: [
        { at: started, step_id: '', step_index: -1, step_type: '', status: 'start', detail: 'بدأ التشغيل · إنشاء فاتورة بيع' },
        { at: started, step_id: rules[1].steps[0].id, step_index: 0, step_type: 'message', status: 'ok', detail: 'رسالة واتساب: «مرحباً ' + c2.name + '، لديك فاتورة INV-1002 بمبلغ 2,889.38 ر.س مستحقة.»' },
        { at: started, step_id: rules[1].steps[1].id, step_index: 1, step_type: 'wait', status: 'wait', detail: 'انتظار يوم واحد' },
        { at: stopped, step_id: '', step_index: -1, step_type: '', status: 'stopped', detail: 'توقف: رد العميل على الرسالة' },
      ],
    })
  }
}

// ── templates and rendering ──────────────────────────────────────────────────
function templates(tenant) {
  return tenant.collections.automation_templates || []
}
function templateOf(tenant, id) {
  return templates(tenant).find((t) => t.id === id) || null
}

function renderBody(tenant, body, vars) {
  const v = vars || {}
  const map = {
    customer_name: v.customer_name || '',
    company: tenant.name || '',
    invoice_number: v.invoice_number || '',
    amount: v.amount != null && v.amount !== '' ? money(v.amount, tenant.currency, 'ar') : '',
    stage: v.stage ? stageLabel(v.stage, 'ar') : '',
    salesperson: v.salesperson || '',
    team: v.team || '',
  }
  return String(body || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (map[k] != null ? map[k] : m))
}

function ruleOf(tenant, id) {
  return (tenant.collections.automations || []).find((r) => r.id === id) || null
}

function stepSummary(tenant, step, lang) {
  const L = (ar, en) => (lang === 'en' ? en : ar)
  if (!step) return ''
  if (step.type === 'message') {
    const t = templateOf(tenant, step.template_id)
    return L('رسالة ' + channelLabel(step.channel, lang) + ': «' + (t ? t.name : 'بدون قالب') + '»', 'Message ' + channelLabel(step.channel, lang) + ': "' + (t ? t.name : 'no template') + '"')
  }
  if (step.type === 'wait') return L('انتظار ' + step.amount + ' ' + unitLabel(step.unit, lang), 'Wait ' + step.amount + ' ' + unitLabel(step.unit, lang))
  if (step.type === 'activity') return L('تسجيل ' + activityLabel(step.activity, lang) + ': ' + (step.title || ''), 'Log ' + activityLabel(step.activity, lang) + ': ' + (step.title || ''))
  if (step.type === 'stage') return L('المرحلة ← ' + stageLabel(step.stage, lang), 'Stage → ' + stageLabel(step.stage, lang))
  if (step.type === 'assign') {
    const a = String(step.assignee || '')
    const who = a.startsWith('team:') ? a.slice(5) : a.startsWith('user:') ? a.slice(5) : a
    return L('تعيين إلى ' + who, 'Assign to ' + who)
  }
  if (step.type === 'condition') {
    return L(condFieldLabel(step.field, lang) + ' ' + condOpLabel(step.op, lang) + ' ' + (step.field === 'stage' ? stageLabel(step.value, lang) : step.value), condFieldLabel(step.field, lang) + ' ' + condOpLabel(step.op, lang) + ' ' + step.value)
  }
  return step.type
}

// ── execution ────────────────────────────────────────────────────────────────
function customerOf(tenant, id) {
  return (tenant.collections.customers || []).find((c) => c.id === id) || null
}

function balanceOf(tenant, customerId) {
  try {
    return require('./trading').ledger(tenant, 'customer', customerId).closing
  } catch (e) {
    return 0
  }
}

function totalSalesOf(tenant, customerId) {
  const inv = (tenant.collections.sales_invoices || []).filter((d) => d.partner_id === customerId && d.status !== 'draft')
  return r2(inv.reduce((s, d) => s + Number(d.total || 0), 0))
}

function pushLog(run, step, status, detail) {
  run.log = run.log || []
  run.log.push({
    at: nowIso(),
    step_id: step ? step.id : '',
    step_index: step ? run.step_index : -1,
    step_type: step ? step.type : '',
    status,
    detail: detail || '',
  })
  run.updated_at = nowIso()
}

function execStep(tenant, rule, run, step) {
  const c = customerOf(tenant, run.customer_id)
  if (!c) return { ok: false, stop: true, detail: 'العميل غير موجود' }
  const lang = 'ar'

  if (step.type === 'message') {
    const t = templateOf(tenant, step.template_id)
    if (!t) return { ok: false, stop: false, detail: 'القالب غير موجود' }
    const body = renderBody(tenant, t.body, {
      customer_name: c.name,
      invoice_number: run.ref || '',
      amount: run.amount,
      stage: c.stage,
      salesperson: c.owner || '',
      team: c.team || '',
    })
    tenant.collections.automation_messages.unshift({
      id: uid('msg'),
      customer_id: c.id,
      customer_name: c.name,
      channel: step.channel || t.channel || 'whatsapp',
      body,
      at: nowIso(),
      rule_id: rule.id,
      run_id: run.id,
      template_id: t.id,
      direction: 'out',
      status: 'recorded',
    })
    c.last_activity_at = nowIso()
    const short = body.length > 90 ? body.slice(0, 90) + '…' : body
    return { ok: true, detail: 'رسالة ' + channelLabel(step.channel, lang) + ': «' + short + '»' }
  }

  if (step.type === 'activity') {
    const a = {
      id: uid('act'),
      customer_id: c.id,
      customer_name: c.name,
      activity: step.activity || 'call',
      title: step.title || activityLabel(step.activity, lang),
      at: nowIso(),
      due_at: addMs(nowIso(), 86400000),
      status: 'open',
      owner: c.owner || '',
      run_id: run.id,
      rule_id: rule.id,
    }
    tenant.collections.automation_activities.unshift(a)
    c.last_activity_at = nowIso()
    return { ok: true, detail: activityLabel(a.activity, lang) + ': ' + a.title }
  }

  if (step.type === 'wait') {
    const ms = Number(step.amount || 0) * unitMs(step.unit)
    if (!(ms > 0)) return { ok: false, stop: false, detail: 'مدة الانتظار غير صحيحة' }
    return { ok: true, waitMs: ms, detail: 'انتظار ' + step.amount + ' ' + unitLabel(step.unit, lang) }
  }

  if (step.type === 'stage') {
    const from = c.stage || 'new'
    if (!step.stage) return { ok: false, stop: false, detail: 'لم تُحدد المرحلة' }
    c.stage = step.stage
    c.stage_changed_at = nowIso()
    if (c.history) c.history.unshift({ at: nowIso(), type: 'stage', from, to: step.stage, by: 'الأتمتة · ' + (rule.name || '') })
    c.last_activity_at = nowIso()
    return { ok: true, detail: 'المرحلة ← ' + stageLabel(step.stage, lang) + (from !== step.stage ? ' (كانت ' + stageLabel(from, lang) + ')' : '') }
  }

  if (step.type === 'assign') {
    const a = String(step.assignee || '')
    if (a.startsWith('team:')) {
      c.team = a.slice(5)
      return { ok: true, detail: 'تعيين إلى ' + c.team }
    }
    const who = a.startsWith('user:') ? a.slice(5) : a
    c.owner = who
    return { ok: true, detail: 'تعيين إلى ' + who }
  }

  if (step.type === 'condition') {
    let actual = ''
    if (step.field === 'stage') actual = c.stage || 'new'
    else if (step.field === 'balance') actual = balanceOf(tenant, c.id)
    else if (step.field === 'total_sales') actual = totalSalesOf(tenant, c.id)
    else if (step.field === 'city') actual = c.city || ''
    const want = step.value === '' || step.value == null ? '' : step.value
    const num = step.field === 'balance' || step.field === 'total_sales'
    const a = num ? Number(actual || 0) : String(actual || '')
    const b = num ? Number(want || 0) : String(want || '')
    let pass = false
    if (step.op === 'eq') pass = a === b
    else if (step.op === 'neq') pass = a !== b
    else if (step.op === 'gt') pass = a > b
    else if (step.op === 'lt') pass = a < b
    const shown = num ? money(actual, tenant.currency, lang) : step.field === 'stage' ? stageLabel(actual, lang) : actual
    if (!pass) {
      return { ok: true, stopAfter: true, detail: 'الشرط لم يتحقق (' + condFieldLabel(step.field, lang) + ' = ' + shown + ') — توقف المسار' }
    }
    return { ok: true, detail: 'الشرط تحقق (' + condFieldLabel(step.field, lang) + ' = ' + shown + ')' }
  }

  return { ok: false, stop: false, detail: 'نوع خطوة غير معروف' }
}

function advance(tenant, rule, run) {
  if (run.status === 'waiting') {
    if (run.next_run_at && run.next_run_at > nowIso()) return false
    run.status = 'running'
    pushLog(run, null, 'resume', 'انتهت مدة الانتظار، استكمال المسار')
  }
  if (run.status !== 'running') return false
  let guard = 0
  while (run.status === 'running' && run.step_index < rule.steps.length && guard++ < 60) {
    const step = rule.steps[run.step_index]
    run.current_step = run.step_index + 1
    const res = execStep(tenant, rule, run, step)
    pushLog(run, step, res.ok ? (res.waitMs ? 'wait' : 'ok') : res.stop ? 'stopped' : 'failed', res.detail)
    if (!res.ok) {
      run.status = res.stop ? 'stopped' : 'failed'
      run.stopped_reason = res.detail
      run.step_index += 1
      break
    }
    if (res.stopAfter) {
      run.status = 'stopped'
      run.stopped_reason = res.detail
      run.step_index += 1
      break
    }
    run.step_index += 1
    if (res.waitMs) {
      run.status = 'waiting'
      run.next_run_at = addMs(nowIso(), res.waitMs)
      break
    }
  }
  if (run.status === 'running' && run.step_index >= rule.steps.length) {
    run.status = 'done'
    run.finished_at = nowIso()
    pushLog(run, null, 'done', 'اكتمل التشغيل')
  }
  run.updated_at = nowIso()
  return true
}

function activeRunExists(tenant, ruleId, customerId, ref) {
  return (tenant.collections.automation_runs || []).some(
    (r) => r.rule_id === ruleId && r.customer_id === customerId && (r.status === 'running' || r.status === 'waiting') && (!ref || r.ref === ref)
  )
}

function startRun(tenant, rule, customer, extra) {
  const e = extra || {}
  const run = {
    id: uid('run'),
    rule_id: rule.id,
    rule_name: rule.name,
    trigger: rule.trigger,
    customer_id: customer.id,
    customer_name: customer.name || '',
    ref: e.ref || '',
    amount: e.amount != null ? e.amount : '',
    status: 'running',
    step_index: 0,
    current_step: 0,
    started_at: nowIso(),
    updated_at: nowIso(),
    next_run_at: '',
    stopped_reason: '',
    finished_at: '',
    source: e.source || 'event',
    log: [],
  }
  pushLog(run, null, 'start', 'بدأ التشغيل · ' + trigLabel(rule.trigger, 'ar') + (e.ref ? ' · ' + e.ref : ''))
  tenant.collections.automation_runs.unshift(run)
  advance(tenant, rule, run)
  return run
}

function stopRuns(tenant, customerId, reason, opts) {
  const o = opts || {}
  let n = 0
  for (const run of tenant.collections.automation_runs || []) {
    if (run.customer_id !== customerId) continue
    if (run.status !== 'running' && run.status !== 'waiting') continue
    if (o.onlyStopOnReply) {
      const rule = ruleOf(tenant, run.rule_id)
      if (!rule || rule.stop_on_reply !== 'on') continue
    }
    if (o.onlyStopOnStage) {
      const rule = ruleOf(tenant, run.rule_id)
      if (!rule || rule.stop_on_stage !== 'on') continue
    }
    if (o.exceptRunId && run.id === o.exceptRunId) continue
    run.status = 'stopped'
    run.stopped_reason = reason
    run.next_run_at = ''
    pushLog(run, null, 'stopped', 'توقف: ' + reason)
    n += 1
  }
  return n
}

function fire(tenant, trigger, customer, extra) {
  if (!customer) return []
  const out = []
  for (const rule of tenant.collections.automations || []) {
    if (rule.active !== 'on' || rule.trigger !== trigger) continue
    if (trigger === 'stage_changed' && rule.trigger_stage && rule.trigger_stage !== (customer.stage || 'new')) continue
    if (!(rule.steps || []).length) continue
    if (activeRunExists(tenant, rule.id, customer.id)) continue
    out.push(startRun(tenant, rule, customer, extra || {}))
    try {
      const CHT = require('./chatter')
      const en = tenant.lang === 'en'
      const target = extra && extra.entKey && extra.recId ? { k: extra.entKey, id: extra.recId } : { k: 'customers', id: customer.id }
      CHT.log(tenant, target.k, target.id, (en ? 'Automation «' : 'أتمتة «') + (rule.name || '') + (en ? '» started' : '» اشتغلت'), en ? 'Automation' : 'الأتمتة')
    } catch (e) {}
  }
  return out
}

function onCustomerCreated(tenant, customer) {
  ensure(tenant)
  return fire(tenant, 'customer_created', customer, { source: 'event' })
}

function onStageChanged(tenant, customer, from, to, source) {
  ensure(tenant)
  if (source === 'automation') return []
  stopRuns(tenant, customer.id, 'تغيّرت مرحلة العميل', { onlyStopOnStage: true })
  return fire(tenant, 'stage_changed', customer, { source: 'event' })
}

function onInvoiceCreated(tenant, invoice) {
  ensure(tenant)
  const c = customerOf(tenant, invoice.partner_id)
  if (!c) return []
  return fire(tenant, 'invoice_created', c, { ref: invoice.number, amount: invoice.total, source: 'event', entKey: 'sales_invoices', recId: invoice.id })
}

function onInvoicePaid(tenant, invoice) {
  ensure(tenant)
  const c = customerOf(tenant, invoice.partner_id)
  if (!c) return []
  return fire(tenant, 'invoice_paid', c, { ref: invoice.number, amount: invoice.total, source: 'event', entKey: 'sales_invoices', recId: invoice.id })
}

function onReply(tenant, customerId) {
  const c = customerOf(tenant, customerId)
  if (!c) return 0
  c.last_reply_at = nowIso()
  c.last_activity_at = nowIso()
  return stopRuns(tenant, customerId, 'رد العميل على الرسالة', { onlyStopOnReply: true })
}

function lastActivityMs(tenant, c) {
  const times = []
  const push = (v) => {
    if (!v) return
    const t = new Date(v).getTime()
    if (!isNaN(t)) times.push(t)
  }
  push(c.last_reply_at)
  push(c.last_activity_at)
  push(c.createdAt)
  push(c.stage_changed_at)
  for (const m of tenant.collections.automation_messages || []) if (m.customer_id === c.id) push(m.at)
  for (const a of tenant.collections.automation_activities || []) if (a.customer_id === c.id) push(a.at)
  for (const d of tenant.collections.sales_invoices || []) if (d.partner_id === c.id) push(d.date)
  for (const v of tenant.collections.receipt_vouchers || []) if (v.partner_id === c.id) push(v.date)
  return times.length ? Math.max.apply(null, times) : Date.now()
}

function tick(tenant) {
  ensure(tenant)
  let changed = false
  const rules = tenant.collections.automations || []

  for (const run of tenant.collections.automation_runs || []) {
    if (run.status !== 'running' && run.status !== 'waiting') continue
    const rule = rules.find((r) => r.id === run.rule_id)
    if (!rule) {
      run.status = 'stopped'
      run.stopped_reason = 'القاعدة لم تعد موجودة'
      pushLog(run, null, 'stopped', 'توقف: القاعدة لم تعد موجودة')
      changed = true
      continue
    }
    if (rule.active !== 'on') {
      run.status = 'stopped'
      run.stopped_reason = 'القاعدة موقوفة'
      run.next_run_at = ''
      pushLog(run, null, 'stopped', 'توقف: القاعدة موقوفة')
      changed = true
      continue
    }
    if (advance(tenant, rule, run)) changed = true
  }

  for (const rule of rules) {
    if (rule.active !== 'on' || rule.trigger !== 'no_activity') continue
    const days = Number(rule.trigger_days || 3)
    const idle = days * 86400000
    for (const c of tenant.collections.customers || []) {
      if (['won', 'lost'].includes(c.stage || 'new')) continue
      if (activeRunExists(tenant, rule.id, c.id)) continue
      const recent = (tenant.collections.automation_runs || []).some(
        (r) => r.rule_id === rule.id && r.customer_id === c.id && new Date(r.started_at).getTime() > Date.now() - idle
      )
      if (recent) continue
      if (Date.now() - lastActivityMs(tenant, c) < idle) continue
      startRun(tenant, rule, c, { source: 'idle' })
      changed = true
    }
  }
  return changed
}

function runsOf(tenant, ruleId) {
  return (tenant.collections.automation_runs || []).filter((r) => !ruleId || r.rule_id === ruleId)
}

function stats(tenant, ruleId) {
  const list = runsOf(tenant, ruleId)
  return {
    total: list.length,
    active: list.filter((r) => r.status === 'running' || r.status === 'waiting').length,
    done: list.filter((r) => r.status === 'done').length,
    stopped: list.filter((r) => r.status === 'stopped').length,
    failed: list.filter((r) => r.status === 'failed').length,
    last: list.reduce((m, r) => (!m || r.updated_at > m ? r.updated_at : m), ''),
  }
}

function newRule(tenant) {
  const rule = {
    id: uid('aut'),
    name: 'قاعدة أتمتة جديدة',
    active: 'off',
    trigger: 'customer_created',
    trigger_days: 0,
    trigger_stage: '',
    stop_on_reply: 'on',
    stop_on_stage: 'on',
    createdAt: nowIso(),
    created_by: '',
    steps: [],
  }
  tenant.collections.automations.unshift(rule)
  return rule
}

function applyStep(step, body) {
  const b = body || {}
  const t = step.type
  if (t === 'message') {
    step.template_id = b.template_id || ''
    step.channel = b.channel || 'whatsapp'
  } else if (t === 'activity') {
    step.activity = b.activity || 'call'
    step.title = String(b.title || '')
  } else if (t === 'wait') {
    step.amount = Number(b.amount || 1)
    step.unit = b.unit || 'hours'
  } else if (t === 'stage') {
    step.stage = b.stage || ''
  } else if (t === 'assign') {
    step.assignee = b.assignee || ''
  } else if (t === 'condition') {
    step.field = b.field || 'balance'
    step.op = b.op || 'gt'
    step.value = b.value != null ? String(b.value) : ''
  }
  return step
}

function stopRun(tenant, run, reason) {
  if (!run || (run.status !== 'running' && run.status !== 'waiting')) return false
  run.status = 'stopped'
  run.stopped_reason = reason || 'إيقاف يدوي'
  run.next_run_at = ''
  pushLog(run, null, 'stopped', 'توقف: ' + run.stopped_reason)
  return true
}

function newStep(type) {
  const s = { id: uid('st'), type }
  if (type === 'wait') {
    s.amount = 1
    s.unit = 'hours'
  }
  if (type === 'activity') {
    s.activity = 'call'
    s.title = ''
  }
  if (type === 'condition') {
    s.field = 'balance'
    s.op = 'gt'
    s.value = '0'
  }
  return s
}

module.exports = {
  triggersFor,
  TRIGGERS,
  STAGES,
  STEP_TYPES,
  CHANNELS,
  ACTIVITY_TYPES,
  UNITS,
  COND_FIELDS,
  COND_OPS,
  trigLabel,
  stageLabel,
  stepLabel,
  channelLabel,
  activityLabel,
  unitLabel,
  condFieldLabel,
  condOpLabel,
  ensure,
  templates,
  templateOf,
  renderBody,
  ruleOf,
  stepSummary,
  startRun,
  stopRuns,
  advance,
  tick,
  fire,
  onCustomerCreated,
  onStageChanged,
  onInvoiceCreated,
  onInvoicePaid,
  onReply,
  runsOf,
  stats,
  newRule,
  newStep,
  applyStep,
  stopRun,
  customerOf,
  balanceOf,
  totalSalesOf,
  stageOf,
}
