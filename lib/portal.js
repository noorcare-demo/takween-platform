'use strict'
// Patient portal: patient sign-in by mobile + access code, appointments, online
// booking into the clinic calendar, visits, invoices, and the staff reminders screen.
const { esc, icon, appLayout, authLayout, card, table, kpi, badge } = require('./ui')
const { money, fmtDate } = require('./i18n')
const { today, paidAmounts } = require('./accounting')
const TRD = require('./trading')
const XLSX = require('./xlsx')

const ACTIVITIES = ['clinic', 'clinic-single']
const DEFAULT_HOURS = { open: '09:00', close: '17:00', slot: 30, closedDays: [5] } // 09:00-17:00, 30 min, Friday closed
const ACTIVE_APPT = ['booked', 'confirmed', 'waiting', 'in_progress']

function L(lang, ar, en) {
  return lang === 'en' ? en : ar
}
function pad(n) {
  return String(n).padStart(2, '0')
}
function r2(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}
function code6() {
  return String(Math.floor(100000 + Math.random() * 900000))
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}
function coll(tenant, k) {
  return tenant.collections[k] || []
}
function byId(tenant, k, id) {
  return coll(tenant, k).find((r) => r.id === id)
}
function nm(tenant, k, id) {
  const r = byId(tenant, k, id)
  return r ? r.name || r.number || '' : ''
}

// Give every patient an access code once; staff hand the code out at reception.
function ensureCodes(tenant) {
  if (!ACTIVITIES.includes(tenant.activity)) return false
  let changed = false
  for (const p of coll(tenant, 'patients')) {
    if (!p.portal_code) {
      p.portal_code = code6()
      changed = true
    }
    if (!p.portal_on) {
      p.portal_on = 'yes'
      changed = true
    }
  }
  return changed
}

function patientInvoices(tenant, pid) {
  return coll(tenant, 'invoices').filter(
    (d) => d.partner_id === pid && d.status !== 'draft' && d.status !== 'cancelled'
  )
}

function patientBalance(tenant, pid) {
  const paid = paidAmounts(tenant)
  let total = 0
  let pay = 0
  for (const d of patientInvoices(tenant, pid)) {
    const rate = TRD.rateOf(tenant, d.currency)
    total += Number(d.base_total || 0)
    pay += Number(paid[d.id] || 0) * rate
  }
  return { total: r2(total), paid: r2(pay), remaining: r2(total - pay) }
}

function patientAppointments(tenant, pid) {
  return coll(tenant, 'appointments')
    .filter((a) => a.patient_id === pid)
    .sort((a, b) => (String(a.date) + ' ' + String(a.time)).localeCompare(String(b.date) + ' ' + String(b.time)))
}

function upcomingOf(tenant, pid) {
  const d0 = today()
  return patientAppointments(tenant, pid).filter((a) => a.date >= d0 && ACTIVE_APPT.includes(a.status))
}

function hasDoctorField(tenant) {
  const ind = tenant.industryRef
  const ent = ind && ind.entities.appointments
  return !!(ent && (ent.fields || []).some((f) => f.key === 'doctor_id'))
}

function takenSlots(tenant, doctorId, date) {
  const set = new Set()
  for (const a of coll(tenant, 'appointments')) {
    if (a.date !== date) continue
    if (a.status === 'cancelled') continue
    if (doctorId && a.doctor_id && a.doctor_id !== doctorId) continue
    set.add(String(a.time || '').slice(0, 5))
  }
  return set
}

function minutesOf(hhmm) {
  const parts = String(hhmm || '').split(':')
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (!Number.isInteger(h) || !Number.isInteger(m)) return 0
  return h * 60 + m
}

// Each clinic sets its own opening hours, slot length and closed days in settings.
function clinicHours(tenant) {
  const c = (tenant.settings && tenant.settings.clinic) || {}
  const time = (v, def) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : def)
  const slot = Number(c.slot) > 0 ? Math.min(240, Math.max(5, Math.round(Number(c.slot)))) : DEFAULT_HOURS.slot
  const closedDays = Array.isArray(c.closedDays)
    ? c.closedDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    : DEFAULT_HOURS.closedDays.slice()
  return { open: time(c.open, DEFAULT_HOURS.open), close: time(c.close, DEFAULT_HOURS.close), slot, closedDays }
}

function freeSlots(tenant, doctorId, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return []
  const d = new Date(date + 'T00:00:00')
  if (isNaN(d.getTime())) return []
  const H = clinicHours(tenant)
  if (H.closedDays.includes(d.getDay())) return []
  const start = minutesOf(H.open)
  const end = minutesOf(H.close)
  if (end <= start) return []
  const taken = takenSlots(tenant, doctorId, date)
  const out = []
  for (let m = start; m + H.slot <= end; m += H.slot) {
    const t = pad(Math.floor(m / 60)) + ':' + pad(m % 60)
    if (!taken.has(t)) out.push(t)
  }
  return out
}

function relDay(lang, date) {
  const d0 = today()
  if (date === d0) return L(lang, 'اليوم', 'Today')
  if (date === addDays(d0, 1)) return L(lang, 'غداً', 'Tomorrow')
  const diff = Math.round((new Date(date + 'T00:00:00') - new Date(d0 + 'T00:00:00')) / 86400000)
  if (diff > 1) return L(lang, 'بعد ' + diff + ' يوم', 'In ' + diff + ' days')
  if (diff < 0) return L(lang, 'سابق', 'Past')
  return ''
}

function brandName(ctx) {
  const b = (ctx.platform && ctx.platform.brand) || { nameAr: 'تكوين', nameEn: 'Takween' }
  return ctx.lang === 'en' ? b.nameEn : b.nameAr
}

// ─────────────────────────────────────────────────────────────── portal shell
function portalPage(ctx, opts) {
  const { tenant, lang } = ctx
  const s = tenant.slug
  const nav = [
    {
      label: '',
      items: [
        { key: 'home', label: L(lang, 'الرئيسية', 'Home'), href: '/t/' + s + '/portal', icon: 'dashboard' },
        {
          key: 'appointments',
          label: L(lang, 'مواعيدي', 'My appointments'),
          href: '/t/' + s + '/portal/appointments',
          icon: 'clinic',
        },
        { key: 'book', label: L(lang, 'حجز موعد', 'Book appointment'), href: '/t/' + s + '/portal/book', icon: 'plus' },
        { key: 'visits', label: L(lang, 'زياراتي', 'My visits'), href: '/t/' + s + '/portal/visits', icon: 'reports' },
        { key: 'invoices', label: L(lang, 'فواتيري', 'My invoices'), href: '/t/' + s + '/portal/invoices', icon: 'sales' },
      ],
    },
  ]
  return appLayout({
    lang,
    title: opts.title,
    brand: brandName(ctx),
    nav,
    active: opts.active,
    body: opts.body,
    user: ctx.patient ? { name: ctx.patient.name } : null,
    tenantName: tenant.name,
    flash: opts.flash,
    logoutAction: '/t/' + s + '/portal/logout',
    logoutLabel: L(lang, 'خروج', 'Sign out'),
    sidebarFoot: `<a href="/t/${esc(s)}/login">${esc(L(lang, 'دخول الموظفين', 'Staff sign in'))}</a>`,
  })
}

function loginPage(ctx, err) {
  const { tenant, lang } = ctx
  const s = tenant.slug
  const body = `
  <h2>${esc(tenant.name)}</h2>
  <div class="sub">${esc(L(lang, 'بوابة المريض', 'Patient portal'))}</div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  <form method="post" action="/t/${esc(s)}/portal/login" class="form-grid one">
    <div class="field"><label>${esc(L(lang, 'رقم الجوال', 'Mobile number'))}</label><input name="mobile" inputmode="tel" required autofocus/></div>
    <div class="field"><label>${esc(L(lang, 'كلمة المرور', 'Password'))}</label><input name="password" type="password" required/></div>
    <button class="btn btn-block" type="submit">${esc(L(lang, 'دخول', 'Sign in'))}</button>
  </form>
  <div class="login-hint">
    ${esc(L(lang, 'أول مرة تدخل؟', 'First time here?'))} <a href="/t/${esc(s)}/portal/activate">${esc(
      L(lang, 'فعّل حسابك بكود الاستقبال', 'activate your account with the reception code')
    )}</a><br/>
    ${esc(
      L(
        lang,
        'نسيت كلمة المرور؟ اطلب من استقبال العيادة إعادة التعيين، ثم فعّل حسابك من جديد بالكود.',
        'Forgot your password? Ask clinic reception to reset it, then activate again with the code.'
      )
    )}
  </div>`
  return authLayout({
    lang,
    title: L(lang, 'بوابة المريض', 'Patient portal'),
    brand: brandName(ctx),
    body,
    footer: `<a href="/t/${esc(s)}/login">${esc(L(lang, 'دخول الموظفين', 'Staff sign in'))}</a>`,
  })
}

// First entry (and after a reception reset): mobile + one-time code + a password the patient sets.
function activatePage(ctx, err, prefill) {
  const { tenant, lang } = ctx
  const s = tenant.slug
  const body = `
  <h2>${esc(L(lang, 'تفعيل حساب المريض', 'Activate your patient account'))}</h2>
  <div class="sub">${esc(
    L(
      lang,
      'أدخل رقم جوالك والكود الذي سلّمك إياه الاستقبال، ثم اختر كلمة مرور لحسابك.',
      'Enter your mobile number and the code reception gave you, then choose a password for your account.'
    )
  )}</div>
  ${err ? `<div class="flash flash-err" style="margin:0 0 14px">${esc(err)}</div>` : ''}
  <form method="post" action="/t/${esc(s)}/portal/activate" class="form-grid one">
    <div class="field"><label>${esc(L(lang, 'رقم الجوال', 'Mobile number'))}</label><input name="mobile" inputmode="tel" value="${esc(
      (prefill && prefill.mobile) || ''
    )}" required autofocus/></div>
    <div class="field"><label>${esc(L(lang, 'كود الاستقبال', 'Reception code'))}</label><input name="code" inputmode="numeric" required/></div>
    <div class="field"><label>${esc(L(lang, 'كلمة المرور الجديدة', 'New password'))}</label><input name="password" type="password" required/></div>
    <div class="field"><label>${esc(L(lang, 'تأكيد كلمة المرور', 'Confirm password'))}</label><input name="password2" type="password" required/></div>
    <button class="btn btn-block" type="submit">${esc(L(lang, 'تفعيل ودخول', 'Activate and sign in'))}</button>
  </form>
  <div class="login-hint">${esc(
    L(lang, 'كلمة المرور 6 أحرف على الأقل.', 'Use at least 6 characters.')
  )}</div>`
  return authLayout({
    lang,
    title: L(lang, 'تفعيل حساب المريض', 'Activate account'),
    brand: brandName(ctx),
    body,
    footer: `<a href="/t/${esc(s)}/portal/login">${esc(L(lang, 'العودة لتسجيل الدخول', 'Back to sign in'))}</a>`,
  })
}

// ─────────────────────────────────────────────────────────────── portal home
function home(ctx) {
  const { tenant, lang } = ctx
  const pid = ctx.patient.id
  const bal = patientBalance(tenant, pid)
  const ups = upcomingOf(tenant, pid)
  const visits = coll(tenant, 'patient_visits').filter((v) => v.patient_id === pid)
  const next = ups[0]
  const cur = TRD.baseCurrency(tenant)

  const nextBody = next
    ? `<div class="appt-next">
        <div class="appt-when"><b>${esc(relDay(lang, next.date))}</b><span>${esc(next.time || '')}</span></div>
        <div class="appt-what">
          <div>${esc(nm(tenant, 'doctors', next.doctor_id) || L(lang, 'الطبيب', 'Doctor'))}</div>
          <small class="muted">${esc(nm(tenant, 'services', next.service_id))} · ${esc(fmtDate(next.date, lang))}</small>
        </div>
        <a class="btn btn-line" href="/t/${esc(tenant.slug)}/portal/appointments">${esc(L(lang, 'كل المواعيد', 'All appointments'))}</a>
      </div>`
    : `<div class="empty">${esc(L(lang, 'لا يوجد موعد قادم.', 'No upcoming appointment.'))}</div>
       <a class="btn" href="/t/${esc(tenant.slug)}/portal/book">${esc(L(lang, 'احجز موعداً', 'Book an appointment'))}</a>`

  const reminders = ups
    .slice(0, 4)
    .map(
      (a) => `<div class="remind-row">
        <span class="badge badge-blue">${esc(relDay(lang, a.date))}</span>
        <b>${esc(a.time || '')}</b>
        <span>${esc(nm(tenant, 'doctors', a.doctor_id))}</span>
        <small class="muted">${esc(fmtDate(a.date, lang))}</small>
      </div>`
    )
    .join('')

  const body = `
  <div class="page-head"><div><div class="lead">${esc(L(lang, 'أهلاً', 'Welcome') + ' ' + (ctx.patient.name || ''))}</div>
  <small class="muted">${esc(L(lang, 'ملف رقم', 'File no.') + ' ' + (ctx.patient.file_no || '-'))}</small></div>
  <a class="btn" href="/t/${esc(tenant.slug)}/portal/book">${esc(L(lang, 'حجز موعد', 'Book appointment'))}</a></div>
  <div class="grid grid-4">
    ${kpi(L(lang, 'موعدك القادم', 'Next appointment'), next ? esc(relDay(lang, next.date) + ' · ' + (next.time || '')) : '—', next ? fmtDate(next.date, lang) : L(lang, 'لا يوجد', 'None'))}
    ${kpi(L(lang, 'الرصيد المستحق', 'Balance due'), money(bal.remaining, cur, lang), L(lang, 'إجمالي ' + bal.total, 'Total ' + bal.total))}
    ${kpi(L(lang, 'الزيارات', 'Visits'), String(visits.length), L(lang, 'سجل طبي', 'Medical record'))}
    ${kpi(L(lang, 'الفواتير', 'Invoices'), String(patientInvoices(tenant, pid).length), L(lang, 'المدفوع ' + bal.paid, 'Paid ' + bal.paid))}
  </div>
  ${card(L(lang, 'الموعد القادم', 'Next appointment'), nextBody)}
  ${ups.length ? card(L(lang, 'تذكيرات', 'Reminders'), reminders) : ''}`
  return portalPage(ctx, { title: L(lang, 'بوابة المريض', 'Patient portal'), active: 'home', body })
}

// ─────────────────────────────────────────────────────────────── appointments
function appointmentsPage(ctx, flash) {
  const { tenant, lang } = ctx
  const list = patientAppointments(tenant, ctx.patient.id)
  const d0 = today()
  const up = list.filter((a) => a.date >= d0 && ACTIVE_APPT.includes(a.status))
  const past = list.filter((a) => !(a.date >= d0 && ACTIVE_APPT.includes(a.status))).reverse()

  const rowOf = (a) => ({
    a,
    when: `<b>${esc(fmtDate(a.date, lang))}</b> <span class="muted">${esc(a.time || '')}</span>`,
    doctor: nm(tenant, 'doctors', a.doctor_id),
    service: nm(tenant, 'services', a.service_id),
  })
  const cols = (withAction) =>
    [
      { label: L(lang, 'الموعد', 'Appointment'), render: (r) => r.when },
      { label: L(lang, 'الطبيب', 'Doctor'), render: (r) => esc(r.doctor || '—') },
      { label: L(lang, 'الخدمة', 'Service'), render: (r) => esc(r.service || '—') },
      { label: L(lang, 'الحالة', 'Status'), render: (r) => statusBadge(r.a.status, lang) },
    ].concat(
      withAction
        ? [
            {
              label: '',
              render: (r) =>
                `<form method="post" action="/t/${esc(tenant.slug)}/portal/appointments/${esc(r.a.id)}/cancel" onsubmit="return confirm('${esc(
                  L(lang, 'إلغاء الموعد؟', 'Cancel this appointment?')
                )}')"><button class="btn btn-ghost btn-sm" type="submit">${esc(L(lang, 'إلغاء', 'Cancel'))}</button></form>`,
            },
          ]
        : []
    )

  const body = `
  <div class="page-head"><div><div class="lead">${esc(L(lang, 'مواعيدي', 'My appointments'))}</div></div>
  <a class="btn" href="/t/${esc(tenant.slug)}/portal/book">${esc(L(lang, 'حجز موعد', 'Book appointment'))}</a></div>
  ${card(L(lang, 'المواعيد القادمة', 'Upcoming'), table(cols(true), up.map(rowOf), { empty: L(lang, 'لا مواعيد قادمة', 'No upcoming appointments') }))}
  ${card(L(lang, 'المواعيد السابقة', 'Past'), table(cols(false), past.map(rowOf), { empty: L(lang, 'لا مواعيد سابقة', 'No past appointments') }))}`
  return portalPage(ctx, { title: L(lang, 'مواعيدي', 'My appointments'), active: 'appointments', body, flash })
}

function statusBadge(v, lang) {
  const map = {
    booked: [L(lang, 'محجوز', 'Booked'), 'brand'],
    confirmed: [L(lang, 'مؤكد', 'Confirmed'), 'ok'],
    waiting: [L(lang, 'في الانتظار', 'Waiting'), 'warn'],
    in_progress: [L(lang, 'داخل العيادة', 'In progress'), 'warn'],
    completed: [L(lang, 'منتهي', 'Completed'), 'gray'],
    cancelled: [L(lang, 'ملغي', 'Cancelled'), 'danger'],
    no_show: [L(lang, 'لم يحضر', 'No show'), 'danger'],
  }
  const m = map[v] || [v || '—', 'gray']
  return badge(m[0], m[1])
}

// ─────────────────────────────────────────────────────────────── booking
function bookPage(ctx, q, flash) {
  const { tenant, lang } = ctx
  const s = tenant.slug
  const withDoctor = hasDoctorField(tenant)
  const doctors = coll(tenant, 'doctors').filter((d) => !d.active || d.active === 'yes')
  const services = coll(tenant, 'services')
  const doctorId = q.doctor || (withDoctor ? (doctors[0] && doctors[0].id) || '' : '')
  const date = q.date || addDays(today(), 1)
  const serviceId = q.service || ''

  const doctorField = withDoctor
    ? `<div class="field"><label>${esc(L(lang, 'الطبيب', 'Doctor'))}</label>
        <select name="doctor">${doctors
          .map(
            (d) =>
              `<option value="${esc(d.id)}"${d.id === doctorId ? ' selected' : ''}>${esc(
                d.name + (d.specialty ? ' · ' + d.specialty : '')
              )}</option>`
          )
          .join('')}</select></div>`
    : ''

  const slots = freeSlots(tenant, withDoctor ? doctorId : '', date)
  const slotHtml = slots.length
    ? `<div class="slot-grid">${slots
        .map(
          (t) =>
            `<form method="post" action="/t/${esc(s)}/portal/book">
               <input type="hidden" name="doctor_id" value="${esc(doctorId)}"/>
               <input type="hidden" name="date" value="${esc(date)}"/>
               <input type="hidden" name="time" value="${esc(t)}"/>
               <input type="hidden" name="service_id" value="${esc(serviceId)}"/>
               <button class="slot" type="submit">${esc(t)}</button>
             </form>`
        )
        .join('')}</div>`
    : `<div class="empty">${esc(
        L(lang, 'لا توجد أوقات متاحة في هذا اليوم. جرّب يوماً آخر.', 'No free times that day. Try another date.')
      )}</div>`

  const body = `
  <div class="page-head"><div><div class="lead">${esc(L(lang, 'حجز موعد', 'Book an appointment'))}</div>
  <small class="muted">${esc(L(lang, 'اختر الطبيب والتاريخ ثم اضغط على الوقت المناسب.', 'Pick the doctor and date, then tap a time.'))}</small></div></div>
  ${card(
    L(lang, 'اختيار الطبيب والتاريخ', 'Doctor and date'),
    `<form method="get" action="/t/${esc(s)}/portal/book" class="form-grid">
      ${doctorField}
      <div class="field"><label>${esc(L(lang, 'الخدمة', 'Service'))}</label>
        <select name="service"><option value="">—</option>${services
          .map(
            (v) =>
              `<option value="${esc(v.id)}"${v.id === serviceId ? ' selected' : ''}>${esc(
                v.name + (v.price ? ' · ' + v.price : '')
              )}</option>`
          )
          .join('')}</select></div>
      <div class="field"><label>${esc(L(lang, 'التاريخ', 'Date'))}</label>
        <input type="date" name="date" value="${esc(date)}" min="${esc(today())}" max="${esc(addDays(today(), 30))}"/></div>
      <div class="field"><label>&nbsp;</label><button class="btn" type="submit">${esc(L(lang, 'عرض الأوقات', 'Show times'))}</button></div>
    </form>`
  )}
  ${card(L(lang, 'الأوقات المتاحة · ' + fmtDate(date, lang), 'Free times · ' + fmtDate(date, lang)), slotHtml)}`
  return portalPage(ctx, { title: L(lang, 'حجز موعد', 'Book appointment'), active: 'book', body, flash })
}

// ─────────────────────────────────────────────────────────────── visits
function visitsPage(ctx) {
  const { tenant, lang } = ctx
  const pid = ctx.patient.id
  const recs = coll(tenant, 'patient_visits').filter((v) => v.patient_id === pid)
  let content
  if (recs.length) {
    content = table(
      [
        { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
        { label: L(lang, 'الطبيب', 'Doctor'), render: (r) => esc(nm(tenant, 'doctors', r.doctor_id)) },
        { label: L(lang, 'الشكوى', 'Complaint'), render: (r) => esc(r.complaint || '') },
        { label: L(lang, 'التشخيص', 'Diagnosis'), render: (r) => esc(r.diagnosis || '') },
        { label: L(lang, 'الخطة العلاجية', 'Treatment plan'), render: (r) => esc(r.treatment || '') },
      ],
      recs.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))),
      { empty: L(lang, 'لا زيارات', 'No visits') }
    )
  } else {
    const done = patientAppointments(tenant, pid)
      .filter((a) => a.status === 'completed')
      .reverse()
    content = table(
      [
        { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang) + ' ' + (r.time || '')) },
        { label: L(lang, 'الطبيب', 'Doctor'), render: (r) => esc(nm(tenant, 'doctors', r.doctor_id)) },
        { label: L(lang, 'الخدمة', 'Service'), render: (r) => esc(nm(tenant, 'services', r.service_id)) },
      ],
      done,
      { empty: L(lang, 'لا زيارات مسجلة', 'No recorded visits') }
    )
  }
  const body = `<div class="page-head"><div><div class="lead">${esc(L(lang, 'زياراتي', 'My visits'))}</div></div></div>
  ${card(L(lang, 'السجل الطبي', 'Medical record'), content)}`
  return portalPage(ctx, { title: L(lang, 'زياراتي', 'My visits'), active: 'visits', body })
}

// ─────────────────────────────────────────────────────────────── invoices
function invoicesPage(ctx) {
  const { tenant, lang } = ctx
  const pid = ctx.patient.id
  const cur = TRD.baseCurrency(tenant)
  const bal = patientBalance(tenant, pid)
  const paid = paidAmounts(tenant)
  const invs = patientInvoices(tenant, pid).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))

  const invRows = invs.map((d) => {
    const rate = TRD.rateOf(tenant, d.currency)
    const p = r2(Number(paid[d.id] || 0) * rate)
    return { d, p, rem: r2(Number(d.base_total || 0) - p) }
  })

  const payRows = coll(tenant, 'payments')
    .filter((v) => v.partner_id === pid && v.status !== 'draft')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))

  const body = `
  <div class="page-head"><div><div class="lead">${esc(L(lang, 'فواتيري', 'My invoices'))}</div></div></div>
  <div class="grid grid-4">
    ${kpi(L(lang, 'إجمالي الفواتير', 'Total invoiced'), money(bal.total, cur, lang), '')}
    ${kpi(L(lang, 'المدفوع', 'Paid'), money(bal.paid, cur, lang), '')}
    ${kpi(L(lang, 'المستحق', 'Balance due'), money(bal.remaining, cur, lang), '', bal.remaining > 0 ? 'danger' : '')}
  </div>
  ${card(
    L(lang, 'الفواتير', 'Invoices'),
    table(
      [
        { label: L(lang, 'رقم الفاتورة', 'Invoice'), render: (r) => esc(r.d.number || '') },
        { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.d.date, lang)) },
        { label: L(lang, 'الإجمالي', 'Total'), cls: 'num', render: (r) => esc(money(r.d.base_total || 0, cur, lang)) },
        { label: L(lang, 'المدفوع', 'Paid'), cls: 'num', render: (r) => esc(money(r.p, cur, lang)) },
        { label: L(lang, 'المتبقي', 'Remaining'), cls: 'num', render: (r) => esc(money(r.rem, cur, lang)) },
        { label: L(lang, 'الحالة', 'Status'), render: (r) => statusBadge(r.d.status, lang) },
      ],
      invRows,
      { empty: L(lang, 'لا فواتير', 'No invoices') }
    )
  )}
  ${card(
    L(lang, 'المدفوعات', 'Payments'),
    table(
      [
        { label: L(lang, 'رقم السند', 'Receipt'), render: (r) => esc(r.number || '') },
        { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
        { label: L(lang, 'الطريقة', 'Method'), render: (r) => esc(methodLabel(r.method, lang)) },
        { label: L(lang, 'المبلغ', 'Amount'), cls: 'num', render: (r) => esc(money(r.total || 0, r.currency || cur, lang)) },
      ],
      payRows,
      { empty: L(lang, 'لا مدفوعات', 'No payments') }
    )
  )}`
  return portalPage(ctx, { title: L(lang, 'فواتيري', 'My invoices'), active: 'invoices', body })
}

function methodLabel(v, lang) {
  const map = { cash: L(lang, 'نقدي', 'Cash'), card: L(lang, 'شبكة / بطاقة', 'Card'), bank: L(lang, 'تحويل بنكي', 'Bank transfer') }
  return map[v] || v || ''
}

// ─────────────────────────────────────────────────────────────── staff: reminders
function reminderRows(tenant, days, lang) {
  const d0 = today()
  const end = addDays(d0, days)
  return coll(tenant, 'appointments')
    .filter((a) => a.date >= d0 && a.date <= end && ACTIVE_APPT.includes(a.status))
    .sort((a, b) => (String(a.date) + ' ' + String(a.time)).localeCompare(String(b.date) + ' ' + String(b.time)))
    .map((a) => {
      const p = byId(tenant, 'patients', a.patient_id) || {}
      return {
        date: a.date,
        time: a.time || '',
        patient: p.name || '',
        mobile: p.phone || '',
        doctor: nm(tenant, 'doctors', a.doctor_id),
        service: nm(tenant, 'services', a.service_id),
        status: a.status || '',
        rel: relDay(lang, a.date),
      }
    })
}

function remindersExcel(tenant, days, lang) {
  const rows = reminderRows(tenant, days, lang)
  const head =
    lang === 'en'
      ? ['Date', 'Time', 'Patient', 'Mobile', 'Doctor', 'Service', 'Status']
      : ['التاريخ', 'الوقت', 'المريض', 'الجوال', 'الطبيب', 'الخدمة', 'الحالة']
  const out = [[lang === 'en' ? 'Appointment reminders' : 'تذكيرات المواعيد'], [tenant.name], [], head]
  for (const r of rows) out.push([r.date, r.time, r.patient, r.mobile, r.doctor, r.service, r.status])
  return {
    rows: out,
    title: (lang === 'en' ? 'reminders-' : 'تذكيرات-') + days + (lang === 'en' ? 'd' : 'يوم'),
  }
}

function staffPage(ctx, days, flash) {
  const { tenant, lang } = ctx
  const s = tenant.slug
  const d = Number(days) > 0 ? Number(days) : 14
  const rows = reminderRows(tenant, d, lang)
  const todayRows = rows.filter((r) => r.date === today())
  const patients = coll(tenant, 'patients')
  const portalUrl = '/t/' + s + '/portal'

  const body = `
  <div class="page-head"><div><div class="lead">${esc(L(lang, 'بوابة المرضى والتذكيرات', 'Patient portal & reminders'))}</div>
  <small class="muted">${esc(L(lang, 'بوابة المريض:', 'Patient portal:'))} <a href="${esc(portalUrl)}" target="_blank" rel="noopener">${esc(portalUrl)}</a></small></div>
  <a class="btn btn-line" href="/t/${esc(s)}/reminders/export.xlsx?days=${d}">${esc(L(lang, 'تصدير التذكيرات Excel', 'Export reminders (Excel)'))}</a></div>
  <div class="grid grid-4">
    ${kpi(L(lang, 'تذكيرات اليوم', "Today's reminders"), String(todayRows.length), fmtDate(today(), lang))}
    ${kpi(L(lang, 'خلال ' + d + ' يوم', 'Next ' + d + ' days'), String(rows.length), L(lang, 'مواعيد قادمة', 'Upcoming appointments'))}
    ${kpi(L(lang, 'مرضى البوابة', 'Portal patients'), String(patients.filter((p) => p.portal_on !== 'no').length), L(lang, 'حساب مفعّل', 'Active accounts'))}
  </div>
  ${card(
    L(lang, 'تذكيرات المواعيد', 'Appointment reminders'),
    table(
      [
        { label: L(lang, 'متى', 'When'), render: (r) => `<b>${esc(r.rel)}</b> <span class="muted">${esc(r.time)}</span>` },
        { label: L(lang, 'التاريخ', 'Date'), render: (r) => esc(fmtDate(r.date, lang)) },
        { label: L(lang, 'المريض', 'Patient'), render: (r) => esc(r.patient) },
        { label: L(lang, 'الجوال', 'Mobile'), render: (r) => esc(r.mobile) },
        { label: L(lang, 'الطبيب', 'Doctor'), render: (r) => esc(r.doctor || '—') },
        { label: L(lang, 'الخدمة', 'Service'), render: (r) => esc(r.service || '—') },
        { label: L(lang, 'الحالة', 'Status'), render: (r) => statusBadge(r.status, lang) },
      ],
      rows,
      { empty: L(lang, 'لا مواعيد في هذه الفترة', 'No appointments in this period') }
    )
  )}
  ${card(
    L(lang, 'أكواد دخول البوابة', 'Portal access codes'),
    `<p class="muted" style="margin:0 0 10px">${esc(
      L(
        lang,
        'سلّم المريض كود التفعيل مرة واحدة: يدخل به مع رقم جواله ويضع كلمة مروره، وبعدها يدخل بالجوال وكلمة المرور. لإعادة التعيين اضغط "إعادة تعيين" وسلّمه الكود الجديد. لا يوجد إرسال رسائل تلقائي.',
        'Give the patient the activation code once: they enter it with their mobile and set a password, then sign in with mobile and password. To reset, press Reset and hand over the new code. No automatic message delivery.'
      )
    )}</p>` +
      table(
        [
          { label: L(lang, 'المريض', 'Patient'), render: (r) => esc(r.name) },
          { label: L(lang, 'الجوال', 'Mobile'), render: (r) => esc(r.phone || '—') },
          { label: L(lang, 'رقم الملف', 'File no.'), render: (r) => esc(r.file_no || '—') },
          { label: L(lang, 'كود التفعيل', 'Activation code'), render: (r) => `<span class="mono">${esc(r.portal_code || '')}</span>` },
          {
            label: L(lang, 'كلمة المرور', 'Password'),
            render: (r) =>
              r.portal_on === 'no'
                ? badge(L(lang, 'البوابة موقوفة', 'Portal off'), 'danger')
                : r.portal_hash
                ? badge(L(lang, 'مفعّلة', 'Set'), 'ok')
                : badge(L(lang, 'بانتظار التفعيل', 'Not activated'), 'warn'),
          },
          {
            label: '',
            render: (r) =>
              `<form method="post" action="/t/${esc(s)}/reminders/reset/${esc(r.id)}" class="inline" onsubmit="return confirm('${esc(
                L(lang, 'إعادة تعيين كلمة المرور وإصدار كود جديد؟', 'Reset the password and issue a new code?')
              )}')"><button class="btn btn-sm btn-line" type="submit">${esc(L(lang, 'إعادة تعيين', 'Reset'))}</button></form>`,
          },
        ],
        patients,
        { empty: L(lang, 'لا مرضى', 'No patients') }
      )
  )}`
  return require('./pages-tenant').tenantPage(ctx, {
    title: L(lang, 'بوابة المرضى والتذكيرات', 'Patient portal & reminders'),
    active: 'portal',
    body,
    flash,
  })
}

module.exports = {
  ACTIVITIES,
  ensureCodes,
  hasDoctorField,
  freeSlots,
  reminderRows,
  remindersExcel,
  loginPage,
  home,
  appointmentsPage,
  bookPage,
  visitsPage,
  invoicesPage,
  staffPage,
  activatePage,
  clinicHours,
  newCode: code6,
  addDays,
  XLSX,
}
