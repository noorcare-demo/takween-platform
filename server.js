'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { tt, money } = require('./lib/i18n')
const { getIndustry, moduleOfEntity } = require('./lib/industries')
const { computeDoc, recomputeDocs, rebuildJournal, today } = require('./lib/accounting')
const MG = require('./lib/manager')
const XLSX = require('./lib/xlsx')
const TRD = require('./lib/trading')
const { verifyPassword, hashPassword, uid, loadPlatform, savePlatform } = require('./lib/store')
const provision = require('./lib/provision')
const P = require('./lib/pages-platform')
const T = require('./lib/pages-tenant')
const PT = require('./lib/pages-trading')
const PR = require('./lib/pages-reports')
const PA = require('./lib/pages-automation')
const AUT = require('./lib/automation')
const { esc } = require('./lib/ui')

const PORT = Number(process.env.PORT || 8080)
const HOST = '0.0.0.0'
const PUBLIC_DIR = path.join(__dirname, 'public')

provision.ensurePlatform()

// ─────────────────────────────────────────────────────────────── sessions
const sessions = new Map()

function parseCookies(req) {
  const out = {}
  const raw = req.headers.cookie || ''
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function getSession(req, res) {
  const cookies = parseCookies(req)
  let sid = cookies.sid
  if (sid && sessions.has(sid)) return sessions.get(sid)
  sid = crypto.randomBytes(16).toString('hex')
  const s = { id: sid, lang: 'ar' }
  sessions.set(sid, s)
  res.__newSid = sid
  return s
}

function setLangFromQuery(req, res, session, url) {
  const q = url.searchParams.get('lang')
  if (q === 'ar' || q === 'en') session.lang = q
}

// ─────────────────────────────────────────────────────────────── helpers
function send(res, status, body, headers, req, session) {
  const h = Object.assign(
    {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    headers || {}
  )
  if (session && req) {
    const sid = session.id || res.__newSid
    if (sid) h['Set-Cookie'] = 'sid=' + sid + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'
  }
  res.writeHead(status, h)
  res.end(body)
}

function redirect(res, location, session, req) {
  send(res, 302, '', { Location: location }, req, session)
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = ''
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > 2 * 1024 * 1024) return
      data += c
    })
    req.on('end', () => {
      const out = {}
      const params = new URLSearchParams(data)
      for (const [k, v] of params) {
        if (k.endsWith('[]') || out[k] === undefined) out[k] = v
        else if (Array.isArray(out[k])) out[k].push(v)
        else out[k] = [out[k], v]
      }
      resolve(out)
    })
  })
}

function readRaw(req) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size <= 4 * 1024 * 1024) chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

function parseMultipart(buf, boundary) {
  const out = {}
  const b = Buffer.from('--' + boundary)
  let idx = buf.indexOf(b)
  while (idx >= 0) {
    const start = idx + b.length
    const next = buf.indexOf(b, start)
    const end = next < 0 ? buf.length : next
    const part = buf.slice(start, end)
    const sep = part.indexOf('\r\n\r\n')
    if (sep > 0) {
      const head = part.slice(0, sep).toString('utf8')
      let body = part.slice(sep + 4)
      if (body.slice(-2).toString() === '\r\n') body = body.slice(0, body.length - 2)
      const nm = /name="([^"]+)"/.exec(head)
      const fn = /filename="([^"]*)"/.exec(head)
      const ct = /Content-Type:\s*([^\r\n]+)/i.exec(head)
      if (nm) {
        if (fn && fn[1]) out[nm[1]] = { filename: fn[1], mime: ct ? ct[1].trim() : 'application/octet-stream', data: body }
        else {
          const v = body.toString('utf8')
          if (out[nm[1]] === undefined) out[nm[1]] = v
          else out[nm[1]] = [].concat(out[nm[1]], v)
        }
      }
    }
    idx = next
  }
  return out
}

async function readBodyAny(req) {
  const ct = String(req.headers['content-type'] || '')
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct)
  if (ct.includes('multipart/form-data') && m) {
    const buf = await readRaw(req)
    return parseMultipart(buf, (m[1] || m[2] || '').trim())
  }
  return readBody(req)
}

function ctxFor(session, extra) {
  const lang = session.lang || 'ar'
  return Object.assign(
    {
      lang,
      t: (k, v) => tt(lang, k, v),
      platform: loadPlatform(),
      session,
    },
    extra || {}
  )
}

function flashOf(url) {
  const f = url.searchParams.get('flash')
  if (!f) return null
  const [type, msg] = f.split('|')
  return { type: type === 'err' ? 'err' : 'ok', msg: msg || '' }
}

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><g fill="#fff"><rect x="14" y="14" width="15" height="15" rx="3"/><rect x="35" y="14" width="15" height="15" rx="3" opacity=".55"/><rect x="14" y="35" width="15" height="15" rx="3" opacity=".55"/><rect x="35" y="35" width="15" height="15" rx="3"/></g></svg>`

// ─────────────────────────────────────────────────────────────── server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'))
  const pathname = decodeURIComponent(url.pathname)
  const session = getSession(req, res)
  setLangFromQuery(req, res, session, url)
  const parts = pathname.split('/').filter(Boolean)

  try {
    // ── static
    if (pathname === '/app.css') {
      const css = fs.readFileSync(path.join(PUBLIC_DIR, 'app.css'))
      return send(res, 200, css, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=300' }, req, session)
    }
    if (pathname === '/logo.svg') {
      return send(res, 200, LOGO_SVG, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }, req, session)
    }
    if (pathname === '/health') {
      return send(res, 200, 'ok', { 'Content-Type': 'text/plain' }, req, session)
    }
    if (pathname === '/version') {
      return send(
        res,
        200,
        JSON.stringify({ app: 'takween', commit: (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7), features: ['v2-settings', 'statements', 'einvoice-request', 'crm'] }),
        { 'Content-Type': 'application/json' },
        req,
        session
      )
    }

    // ── landing
    if (pathname === '/' && req.method === 'GET') {
      return send(res, 200, P.landing(ctxFor(session)), {}, req, session)
    }

    // ── platform admin
    if (pathname === '/admin/login' && req.method === 'GET') {
      return send(res, 200, P.platformLogin(ctxFor(session)), {}, req, session)
    }
    if (pathname === '/admin/login' && req.method === 'POST') {
      const body = await readBody(req)
      const staff = (loadPlatform().staff || []).find((s) => s.email.toLowerCase() === String(body.email || '').toLowerCase())
      if (!staff || !verifyPassword(body.password || '', staff.passwordHash)) {
        return send(res, 401, P.platformLogin(ctxFor(session), tt(session.lang, 'invalidLogin')), {}, req, session)
      }
      session.kind = 'platform'
      session.staffId = staff.id
      session.lang = session.lang || 'ar'
      return redirect(res, '/admin', session, req)
    }
    if (pathname === '/admin/logout' && req.method === 'POST') {
      session.kind = null
      return redirect(res, '/', session, req)
    }

    if (pathname.startsWith('/admin')) {
      if (session.kind !== 'platform') return redirect(res, '/admin/login', session, req)
      const staff = (loadPlatform().staff || []).find((s) => s.id === session.staffId) || { name: 'Admin' }
      const ctx = ctxFor(session, { staff })

      if (pathname === '/admin' && req.method === 'GET') {
        return send(res, 200, P.adminDashboard(ctx), {}, req, session)
      }
      if (pathname === '/admin/credentials' && req.method === 'GET') {
        const pl = loadPlatform()
        const { loadTenant } = require('./lib/store')
        const rows = pl.tenants
          .map((row) => {
            const t = loadTenant(row.slug)
            if (!t) return ''
            const pw = t.demoPassword ? `<code>${esc(t.demoPassword)}</code>` : '<span class="muted">—</span>'
            return `<tr><td><b>${esc(t.name)}</b><div class="muted mono">/t/${esc(t.slug)}</div></td>
              <td>${esc(t.activity)}</td><td class="mono">${esc(t.adminEmail || '')}</td><td>${pw}</td>
              <td>${esc(t.demo ? 'تجريبي' : 'عميل')}</td></tr>`
          })
          .join('')
        return send(
          res,
          200,
          `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>بيانات الدخول</title>
          <style>body{font-family:Segoe UI,Tahoma,sans-serif;margin:32px;color:#111827}
          table{border-collapse:collapse;width:100%}th,td{padding:10px;border-bottom:1px solid #e5e7eb;text-align:right;font-size:14px}
          th{background:#f1f5f9}code{background:#eef2ff;padding:2px 6px;border-radius:6px}
          .muted{color:#6b7280;font-size:12px}.mono{font-family:ui-monospace,Menlo,monospace}</style></head><body>
          <h1 style="font-size:20px">بيانات دخول النسخ</h1>
          <p class="muted">هذه الصفحة لفريق المنصة فقط. كلمات المرور المولّدة تخص النسخ التجريبية وتتغير مع كل إعادة تشغيل للنسخة المجانية.</p>
          <table><thead><tr><th>النسخة</th><th>النشاط</th><th>البريد</th><th>كلمة المرور</th><th>النوع</th></tr></thead><tbody>${rows}</tbody></table>
          <p><a href="/admin">رجوع للوحة</a></p></body></html>`,
          {},
          req,
          session
        )
      }
      if (pathname === '/admin/tenants' && req.method === 'GET') {
        return send(res, 200, P.tenantsPage(ctx, flashOf(url)), {}, req, session)
      }
      if (pathname === '/admin/tenants/new' && req.method === 'GET') {
        return send(res, 200, P.newTenantPage(ctx), {}, req, session)
      }
      if (pathname === '/admin/tenants' && req.method === 'POST') {
        const body = await readBody(req)
        if (!body.name || !body.adminEmail || !body.adminPassword || !body.activity) {
          return send(res, 400, P.newTenantPage(ctx, tt(session.lang, 'requiredFields'), body), {}, req, session)
        }
        const tenant = provision.createTenant({
          name: String(body.name).trim(),
          activity: String(body.activity),
          country: body.country,
          currency: body.currency,
          plan: body.plan,
          adminName: body.adminName,
          adminEmail: String(body.adminEmail).trim(),
          adminPassword: body.adminPassword,
          lang: body.lang === 'en' ? 'en' : 'ar',
          seedDemo: body.seedDemo === '1',
        })
        return redirect(res, '/admin/tenants/' + tenant.slug + '?new=1', session, req)
      }
      if (parts.length === 3 && parts[1] === 'tenants' && req.method === 'GET') {
        const tenant = provision.getTenant(parts[2])
        if (!tenant) return redirect(res, '/admin/tenants', session, req)
        return send(res, 200, P.provisionedPage(ctx, tenant), {}, req, session)
      }
      if (parts.length === 4 && parts[1] === 'tenants' && parts[3] === 'status' && req.method === 'POST') {
        const body = await readBody(req)
        provision.setStatus(parts[2], body.status === 'suspended' ? 'suspended' : 'active')
        const msg = body.status === 'suspended' ? tt(session.lang, 'tenantSuspended') : tt(session.lang, 'tenantActivated')
        return redirect(res, '/admin/tenants?flash=ok|' + encodeURIComponent(msg), session, req)
      }
      if (parts.length === 4 && parts[1] === 'tenants' && parts[3] === 'delete' && req.method === 'POST') {
        provision.removeTenant(parts[2])
        return redirect(res, '/admin/tenants?flash=ok|' + encodeURIComponent(tt(session.lang, 'tenantDeleted')), session, req)
      }
      if (pathname === '/admin/activities' && req.method === 'GET') {
        return send(res, 200, P.activitiesPage(ctx), {}, req, session)
      }
      return send(res, 404, P.adminDashboard(ctx), {}, req, session)
    }

    // ── tenant app
    if (parts[0] === 't' && parts[1]) {
      const slug = parts[1]
      const tenant = provision.getTenant(slug)
      if (!tenant) return send(res, 404, '<h1>404</h1>', {}, req, session)
      const industry = getIndustry(tenant.activity)
      tenant.industryRef = industry
      if (require('./lib/portal').ensureCodes(tenant) | provision.ensureChart(tenant) | provision.migrateActivity(tenant)) provision.save(tenant)
      const lang = session.lang || tenant.lang || 'ar'
      session.lang = lang
      const ctx = ctxFor(session, { tenant, user: null })
      const isLogin = parts[2] === 'login'

      if (isLogin && req.method === 'GET') {
        return send(res, 200, T.loginPage(ctx), {}, req, session)
      }
      if (isLogin && req.method === 'POST') {
        const body = await readBody(req)
        const user = (tenant.users || []).find((u) => String(u.email).toLowerCase() === String(body.email || '').toLowerCase())
        if (!user || !verifyPassword(body.password || '', user.passwordHash)) {
          return send(res, 401, T.loginPage(ctx, tt(lang, 'invalidLogin')), {}, req, session)
        }
        session.kind = 'tenant'
        session.slug = slug
        session.userId = user.id
        return redirect(res, '/t/' + slug, session, req)
      }
      if (parts[2] === 'logout' && req.method === 'POST') {
        session.kind = null
        session.slug = null
        return redirect(res, '/t/' + slug + '/login', session, req)
      }

      // ── patient portal (mobile + access code)
      if (parts[2] === 'portal') {
        const PO = require('./lib/portal')
        if (!PO.ACTIVITIES.includes(tenant.activity)) return send(res, 404, 'not found', {}, req, session)
        if (PO.ensureCodes(tenant)) provision.save(tenant)
        const sub = parts[3] || ''
        const mAr = (ar, en) => (lang === 'en' ? en : ar)
        if (sub === 'login' && req.method === 'GET') return send(res, 200, PO.loginPage(ctx), {}, req, session)
        if (sub === 'login' && req.method === 'POST') {
          const body = await readBody(req)
          const digits = (v) => String(v || '').replace(/\D/g, '')
          const mobile = digits(body.mobile)
          const p = (tenant.collections.patients || []).find(
            (x) => x.portal_on !== 'no' && digits(x.phone) && digits(x.phone) === mobile
          )
          if (!p) {
            return send(res, 401, PO.loginPage(ctx, mAr('رقم الجوال أو كلمة المرور غير صحيحة', 'Wrong mobile number or password')), {}, req, session)
          }
          if (!p.portal_hash) {
            return send(
              res,
              401,
              PO.loginPage(
                ctx,
                mAr(
                  'هذا الحساب لم يُفعّل بعد. اضغط "فعّل حسابك بكود الاستقبال" وأدخل الكود من العيادة.',
                  'This account is not activated yet. Use "activate your account with the reception code".'
                )
              ),
              {},
              req,
              session
            )
          }
          if (!verifyPassword(String(body.password || ''), p.portal_hash)) {
            return send(res, 401, PO.loginPage(ctx, mAr('رقم الجوال أو كلمة المرور غير صحيحة', 'Wrong mobile number or password')), {}, req, session)
          }
          session.kind = 'portal'
          session.slug = slug
          session.patientId = p.id
          return redirect(res, '/t/' + slug + '/portal', session, req)
        }
        if (sub === 'activate' && req.method === 'GET') {
          return send(res, 200, PO.activatePage(ctx, null, { mobile: url.searchParams.get('mobile') || '' }), {}, req, session)
        }
        if (sub === 'activate' && req.method === 'POST') {
          const body = await readBody(req)
          const digits = (v) => String(v || '').replace(/\D/g, '')
          const mobile = digits(body.mobile)
          const code = String(body.code || '').trim()
          const pw = String(body.password || '')
          const pw2 = String(body.password2 || '')
          const p = (tenant.collections.patients || []).find(
            (x) => x.portal_on !== 'no' && digits(x.phone) && digits(x.phone) === mobile && String(x.portal_code || '') === code
          )
          const fail = (msg) => send(res, 401, PO.activatePage(ctx, msg, { mobile: body.mobile || '' }), {}, req, session)
          if (!p) return fail(mAr('رقم الجوال أو كود التفعيل غير صحيح', 'Wrong mobile number or activation code'))
          if (pw.length < 6) return fail(mAr('كلمة المرور 6 أحرف على الأقل', 'The password needs at least 6 characters'))
          if (pw !== pw2) return fail(mAr('كلمتا المرور غير متطابقتين', 'The two passwords do not match'))
          p.portal_hash = hashPassword(pw)
          p.portal_activated_at = new Date().toISOString()
          provision.save(tenant)
          session.kind = 'portal'
          session.slug = slug
          session.patientId = p.id
          return redirect(res, '/t/' + slug + '/portal', session, req)
        }
        if (sub === 'logout' && req.method === 'POST') {
          session.kind = null
          session.slug = null
          session.patientId = null
          return redirect(res, '/t/' + slug + '/portal/login', session, req)
        }
        const me =
          session.kind === 'portal' && session.slug === slug
            ? (tenant.collections.patients || []).find((x) => x.id === session.patientId)
            : null
        if (!me) return redirect(res, '/t/' + slug + '/portal/login', session, req)
        if (tenant.status !== 'active') return send(res, 403, T.suspendedPage(ctx), {}, req, session)
        ctx.patient = me

        if (!sub && req.method === 'GET') return send(res, 200, PO.home(ctx), {}, req, session)
        if (sub === 'appointments' && req.method === 'GET') {
          return send(res, 200, PO.appointmentsPage(ctx, flashOf(url)), {}, req, session)
        }
        if (sub === 'appointments' && parts[4] && parts[5] === 'cancel' && req.method === 'POST') {
          const a = (tenant.collections.appointments || []).find((x) => x.id === parts[4] && x.patient_id === me.id)
          if (a && ['booked', 'confirmed', 'waiting'].includes(a.status)) {
            a.status = 'cancelled'
            a.cancelled_by = 'patient'
            a.cancelled_at = new Date().toISOString()
            provision.save(tenant)
          }
          return redirect(res, '/t/' + slug + '/portal/appointments?flash=ok|' + encodeURIComponent(mAr('تم إلغاء الموعد', 'Appointment cancelled')), session, req)
        }
        if (sub === 'book' && req.method === 'GET') {
          const q = {
            doctor: url.searchParams.get('doctor') || '',
            date: url.searchParams.get('date') || '',
            service: url.searchParams.get('service') || '',
          }
          return send(res, 200, PO.bookPage(ctx, q, flashOf(url)), {}, req, session)
        }
        if (sub === 'book' && req.method === 'POST') {
          const body = await readBody(req)
          const date = String(body.date || '')
          const time = String(body.time || '')
          const doctorId = String(body.doctor_id || '')
          const serviceId = String(body.service_id || '')
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
            return redirect(res, '/t/' + slug + '/portal/book?flash=err|' + encodeURIComponent(mAr('اختر تاريخاً ووقتاً صحيحاً', 'Pick a valid date and time')), session, req)
          }
          const free = PO.freeSlots(tenant, doctorId, date)
          if (!free.includes(time)) {
            return redirect(res, '/t/' + slug + '/portal/book?doctor=' + encodeURIComponent(doctorId) + '&date=' + encodeURIComponent(date) + '&flash=err|' + encodeURIComponent(mAr('هذا الوقت لم يعد متاحاً، اختر وقتاً آخر', 'That time is no longer free, pick another')), session, req)
          }
          const appt = {
            id: uid('rec'),
            createdAt: new Date().toISOString(),
            patient_id: me.id,
            date,
            time,
            service_id: serviceId,
            status: 'booked',
            notes: mAr('حجز من بوابة المريض', 'Booked from the patient portal'),
            source: 'portal',
          }
          if (PO.hasDoctorField(tenant)) appt.doctor_id = doctorId
          tenant.collections.appointments = tenant.collections.appointments || []
          tenant.collections.appointments.unshift(appt)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/portal/appointments?flash=ok|' + encodeURIComponent(mAr('تم حجز الموعد', 'Appointment booked')), session, req)
        }
        if (sub === 'visits' && req.method === 'GET') return send(res, 200, PO.visitsPage(ctx), {}, req, session)
        if (sub === 'invoices' && req.method === 'GET') return send(res, 200, PO.invoicesPage(ctx), {}, req, session)
        return redirect(res, '/t/' + slug + '/portal', session, req)
      }

      if (session.kind !== 'tenant' || session.slug !== slug) {
        return redirect(res, '/t/' + slug + '/login', session, req)
      }
      const user = (tenant.users || []).find((u) => u.id === session.userId)
      if (!user) return redirect(res, '/t/' + slug + '/login', session, req)
      ctx.user = user
      if (tenant.status !== 'active') {
        return send(res, 403, T.suspendedPage(ctx), {}, req, session)
      }

      // dashboard
      if (parts.length === 2 && req.method === 'GET') {
        if (industry.key === 'crm') {
          if (AUT.ensure(tenant)) provision.save(tenant)
          return send(res, 200, require('./lib/pages-crm').dashboard(ctx), {}, req, session)
        }
        return send(res, 200, T.tenantDashboard(ctx), {}, req, session)
      }

      // ── CRM screens: pipeline, customer file, follow-ups
      if (industry.key === 'crm') {
        if (AUT.ensure(tenant)) provision.save(tenant)
        const CRM = require('./lib/pages-crm')
        const mAr = (ar, en) => (lang === 'en' ? en : ar)
        const write = ['admin', 'manager', 'sales', 'accountant'].includes((ctx.user && ctx.user.role) || 'admin')
        const backTo = (loc, type, msg) => redirect(res, loc + '?flash=' + type + '|' + encodeURIComponent(msg), session, req)

        if (parts[2] === 'pipeline' && req.method === 'GET') {
          return send(res, 200, CRM.pipelinePage(ctx, flashOf(url)), {}, req, session)
        }
        if (parts[2] === 'customers' && req.method === 'GET') {
          return send(
            res,
            200,
            CRM.customersPage(ctx, url.searchParams.get('q') || '', url.searchParams.get('stage') || '', flashOf(url)),
            {},
            req,
            session
          )
        }
        if (parts[2] === 'activities' && req.method === 'GET') {
          return send(res, 200, CRM.activitiesPage(ctx, url.searchParams.get('f') || 'today', flashOf(url)), {}, req, session)
        }
        if (parts[2] === 'customer' && parts[3]) {
          const cu = (tenant.collections.customers || []).find((c) => c.id === parts[3])
          if (!cu) return redirect(res, '/t/' + slug + '/customers', session, req)
          const back = '/t/' + slug + '/customer/' + cu.id
          if (req.method === 'GET') return send(res, 200, CRM.customerPage(ctx, cu, flashOf(url)), {}, req, session)
          if (!write) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const body = await readBody(req)
          if (parts[4] === 'stage') {
            const to = String(body.stage || '')
            const from = cu.stage || 'new'
            if (!AUT.STAGES.some((x) => x.v === to)) return backTo(back, 'err', mAr('مرحلة غير معروفة', 'Unknown stage'))
            if (to !== from) {
              const at = new Date().toISOString()
              cu.stage = to
              cu.stage_changed_at = at
              cu.last_activity_at = at
              cu.history = cu.history || []
              cu.history.unshift({ at, type: 'stage', from, to, by: (ctx.user && ctx.user.name) || '' })
              try {
                AUT.onStageChanged(tenant, cu, from, to, 'manual')
              } catch (e) {
                console.error('[automation]', e && e.message)
              }
              provision.save(tenant)
              return backTo(back, 'ok', mAr('تم تحديث المرحلة إلى ' + AUT.stageLabel(to, lang), 'Stage updated'))
            }
            return backTo(back, 'ok', mAr('المرحلة كما هي', 'Stage unchanged'))
          }
          if (parts[4] === 'reply') {
            const n = AUT.onReply(tenant, cu.id)
            provision.save(tenant)
            return backTo(back, 'ok', mAr('تم تسجيل ردّ العميل' + (n ? ' وإيقاف ' + n + ' تشغيل' : ''), 'Customer reply logged' + (n ? ', ' + n + ' run(s) stopped' : '')))
          }
          if (parts[4] === 'activity') {
            const title = String(body.title || '').trim()
            if (!title) return backTo(back, 'err', mAr('اكتب عنوان المتابعة', 'Enter a follow-up title'))
            tenant.collections.activities = tenant.collections.activities || []
            tenant.collections.activities.unshift({
              id: uid('rec'),
              createdAt: new Date().toISOString(),
              title,
              customer_id: cu.id,
              type: body.type || 'task',
              due_at: body.due_at || today(),
              status: 'open',
              owner: cu.owner || (ctx.user && ctx.user.name) || '',
              note: '',
            })
            provision.save(tenant)
            return backTo(back, 'ok', mAr('تمت إضافة المتابعة', 'Follow-up added'))
          }
          if (parts[4] === 'note') {
            const txt = String(body.body || '').trim()
            if (!txt) return backTo(back, 'err', mAr('اكتب نص الملاحظة', 'Write the note first'))
            tenant.collections.notes = tenant.collections.notes || []
            tenant.collections.notes.unshift({
              id: uid('rec'),
              createdAt: new Date().toISOString(),
              customer_id: cu.id,
              body: txt,
              author: (ctx.user && ctx.user.name) || '',
            })
            provision.save(tenant)
            return backTo(back, 'ok', mAr('تم حفظ الملاحظة', 'Note saved'))
          }
          return redirect(res, back, session, req)
        }
        if (parts[2] === 'activity' && parts[3] && parts[4] === 'done' && req.method === 'POST') {
          if (!write) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const body = await readBody(req)
          const src = body.src === 'auto' ? 'auto' : 'manual'
          const coll = src === 'auto' ? tenant.collections.automation_activities || [] : tenant.collections.activities || []
          const a = coll.find((x) => x.id === parts[3])
          if (a) {
            a.status = 'done'
            a.done_at = new Date().toISOString()
            a.done_by = (ctx.user && ctx.user.name) || ''
            const cu = (tenant.collections.customers || []).find((c) => c.id === a.customer_id)
            if (cu) {
              cu.last_activity_at = a.done_at
              cu.history = cu.history || []
              cu.history.unshift({ at: a.done_at, type: 'activity', text: mAr('أُتمّت متابعة: ', 'Follow-up done: ') + (a.title || ''), by: a.done_by })
              try {
                AUT.fire(tenant, 'activity_done', cu, { source: 'event' })
              } catch (e) {
                console.error('[automation]', e && e.message)
              }
            }
            provision.save(tenant)
          }
          const back = body.back ? String(body.back) : '/t/' + slug + '/activities'
          return backTo(back, 'ok', mAr('تم إتمام المتابعة', 'Follow-up completed'))
        }
      }
      // module
      if (parts[2] === 'm' && parts[3]) {
        const mod = industry.modules.find((m) => m.key === parts[3])
        if (!mod) return send(res, 404, 'module not found', {}, req, session)
        if (mod.key === 'sales' && industry.entities.quotations) {
          const SAL = require('./lib/sales')
          return send(res, 200, SAL.listPage(ctx, { q: url.searchParams.get('q') || '', state: url.searchParams.get('state') || '', view: url.searchParams.get('view') || '' }), {}, req, session)
        }
        if (mod.key === 'purchase') {
          const PUR = require('./lib/purchases')
          return send(res, 200, PUR.listPage(ctx, { q: url.searchParams.get('q') || '', state: url.searchParams.get('state') || '', view: url.searchParams.get('view') || '' }), {}, req, session)
        }
        return send(res, 200, T.modulePage(ctx, mod), {}, req, session)
      }
      // ── a bill from a purchase order, an invoice from a sales order
      if (parts[2] === 'bills' && parts[3] === 'from-po' && req.method === 'POST') {
        const body = await readBodyAny(req)
        const po = (tenant.collections.purchase_orders || []).find((o) => o.id === body.po_id)
        if (!po) return redirect(res, '/t/' + slug + '/e/purchase_bills', session, req)
        if (po.bill_id) return redirect(res, '/t/' + slug + '/e/purchase_bills/' + po.bill_id, session, req)
        const bill = require('./lib/purchases').createBill(tenant, po)
        provision.save(tenant)
        return redirect(res, '/t/' + slug + '/e/purchase_bills/' + bill.id + '?flash=ok|' + encodeURIComponent('اتعملت الفاتورة ' + bill.number + ' من ' + po.number), session, req)
      }
      if (parts[2] === 'invoices' && parts[3] === 'from-so' && req.method === 'POST') {
        const body = await readBodyAny(req)
        const q = (tenant.collections.quotations || []).find((x) => x.id === body.so_id)
        if (!q) return redirect(res, '/t/' + slug + '/e/sales_invoices', session, req)
        if (q.invoice_id) return redirect(res, '/t/' + slug + '/e/sales_invoices/' + q.invoice_id, session, req)
        const inv = require('./lib/sales').createInvoice(tenant, q)
        provision.save(tenant)
        return redirect(res, '/t/' + slug + '/e/sales_invoices/' + inv.id + '?flash=ok|' + encodeURIComponent('اتعملت الفاتورة ' + inv.number + ' من ' + q.number), session, req)
      }
      // ── notification centre
      if (parts[2] === 'notifications') {
        const NT = require('./lib/notifications')
        const flr = flashOf(url) || {}
        if (!parts[3] && req.method === 'GET') return send(res, 200, NT.page(ctx, flr.msg), {}, req, session)
        if (parts[3] === 'read-all' && req.method === 'POST') {
          NT.markAllRead(tenant, ctx.lang)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/notifications?flash=ok|' + encodeURIComponent('اتعلم الكل كمقروء'), session, req)
        }
        if (parts[3] && parts[4] === 'read' && req.method === 'POST') {
          NT.markRead(tenant, decodeURIComponent(parts[3]))
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/notifications?flash=ok|' + encodeURIComponent('اتعلم كمقروء'), session, req)
        }
      }
      // ── sales: quotations → sales orders → invoices
      if (parts[2] === 'sales') {
        const SAL = require('./lib/sales')
        const sub = parts[3] || ''
        const sub2 = parts[4] || ''
        if (!sub && req.method === 'GET') {
          return send(res, 200, SAL.listPage(ctx, {
            q: url.searchParams.get('q') || '',
            state: url.searchParams.get('state') || '',
            view: url.searchParams.get('view') || '',
          }), {}, req, session)
        }
        if (sub === 'settings' && req.method === 'GET') return send(res, 200, SAL.settingsPage(ctx, (flashOf(url) || {}).msg), {}, req, session)
        if (sub === 'settings' && req.method === 'POST') {
          const body = await readBodyAny(req)
          SAL.saveSettings(tenant, body)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/sales/settings?flash=ok|' + encodeURIComponent('تم حفظ إعدادات المبيعات'), session, req)
        }
        // ── quotation follow-ups
        if (sub === 'followups') {
          const FU = require('./lib/followups')
          if (!sub2 && req.method === 'GET') return send(res, 200, FU.listPage(ctx, (flashOf(url) || {}).msg), {}, req, session)
          if (sub2 && parts[5] === 'done' && req.method === 'POST') {
            FU.closeFollowup(tenant, sub2)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/sales/followups?flash=ok|' + encodeURIComponent('تم إغلاق المتابعة'), session, req)
          }
        }
        // ── delivery orders: their own document in sales
        if (sub === 'deliveries') {
          const DEL = require('./lib/deliveries')
          const r1 = parts[5] || ''
          const flr = flashOf(url) || {}
          if (!sub2 && req.method === 'GET') {
            return send(res, 200, DEL.listPage(ctx, { q: url.searchParams.get('q') || '', state: url.searchParams.get('state') || '', so: url.searchParams.get('so') || '' }), {}, req, session)
          }
          if (sub2 === 'new' && !r1 && req.method === 'GET') {
            return send(res, 200, DEL.formPage(ctx, null, { soId: url.searchParams.get('so') || '' }), {}, req, session)
          }
          if ((sub2 === 'new' && r1 === 'save') || (sub2 && r1 === 'save')) {
            if (req.method !== 'POST') return redirect(res, '/t/' + slug + '/sales/deliveries', session, req)
            const body = await readBodyAny(req)
            const target = sub2 === 'new' ? '' : sub2
            const rec = DEL.saveDelivery(tenant, target, body)
            if (!rec) return redirect(res, '/t/' + slug + '/sales/deliveries?err=' + encodeURIComponent('اختار أمر بيع الأول'), session, req)
            let msg = 'تم حفظ التسليم كمسودة'
            const action = body.action || 'save'
            if (action === 'post') {
              DEL.postDelivery(tenant, rec)
              msg = 'تم التسليم وترحيله — المخزون اتحدّث بالكمية المسلَّمة'
            } else if (action === 'cancel') {
              DEL.cancelDelivery(tenant, rec)
              msg = 'تم إلغاء التسليم'
            }
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/sales/deliveries/' + rec.id + '?flash=ok|' + encodeURIComponent(msg), session, req)
          }
          if (sub2 && r1 === 'invoice' && req.method === 'POST') {
            const rec = (tenant.collections.sales_deliveries || []).find((r) => r.id === sub2)
            if (!rec || rec.status !== 'done') return redirect(res, '/t/' + slug + '/sales/deliveries', session, req)
            if (rec.invoice_id) return redirect(res, '/t/' + slug + '/sales/deliveries/' + rec.id + '?flash=ok|' + encodeURIComponent('التسليم ده ليه فاتورة بالفعل'), session, req)
            const inv = DEL.createInvoiceFromDelivery(tenant, rec)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/sales/deliveries/' + rec.id + '?flash=ok|' + encodeURIComponent('اتعملت الفاتورة ' + inv.number), session, req)
          }
          if (sub2 && !r1 && req.method === 'GET') {
            const html = DEL.formPage(ctx, sub2, { flash: flr.msg, err: flr.err })
            if (!html) return send(res, 404, 'not found', {}, req, session)
            return send(res, 200, html, {}, req, session)
          }
        }
        if (sub === 'new' && !sub2 && req.method === 'GET') return send(res, 200, SAL.formPage(ctx, null), {}, req, session)
        if ((sub === 'new' && sub2 === 'save') || (sub && sub2 === 'save')) {
          if (req.method !== 'POST') return redirect(res, '/t/' + slug + '/sales', session, req)
          const body = await readBodyAny(req)
          const targetId = sub === 'new' ? '' : sub
          const doc = SAL.saveQuotation(tenant, targetId, body)
          const action = body.action || 'save'
          let msg = 'تم حفظ عرض السعر'
          if (action === 'send') {
            doc.state = 'sent'
            msg = 'تم إرسال عرض السعر (تسجيل الإرسال)'
          } else if (action === 'confirm') {
            doc.state = 'sale'
            msg = 'تم تأكيد العرض وتحويله لأمر بيع'
          } else if (action === 'cancel') {
            doc.state = 'cancel'
            msg = 'تم إلغاء العرض'
          } else if (action === 'invoice') {
            if (doc.state !== 'sale') {
              msg = 'لازم تأكيد الأمر الأول قبل إنشاء الفاتورة'
            } else if (doc.invoice_id) {
              msg = 'العرض ده ليه فاتورة بالفعل'
            } else {
              const inv = SAL.createInvoice(tenant, doc)
              msg = 'تم إنشاء الفاتورة ' + inv.number
            }
          }
          if (action === 'followup') {
            const FU = require('./lib/followups')
            const f = FU.saveFollowup(tenant, doc.id, body)
            if (f) msg = 'اتجدولت متابعة يوم ' + f.date
          }
          if (['sale', 'cancel'].includes(doc.state)) {
            require('./lib/followups').closeForQuotation(tenant, doc.id)
          }
          Object.assign(doc, SAL.calcTotals(tenant, doc))
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/sales/' + doc.id + '?flash=ok|' + encodeURIComponent(msg), session, req)
        }
        if (sub && sub2 === 'print' && req.method === 'GET') {
          const html = SAL.printPage(ctx, sub)
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (sub && !sub2 && req.method === 'GET') {
          const html = SAL.formPage(ctx, sub, { flash: (flashOf(url) || {}).msg })
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
      }
      // ── purchases: RFQ → purchase order → receipt → vendor bill
      if (parts[2] === 'purchases') {
        const PUR = require('./lib/purchases')
        const sub = parts[3] || ''
        const sub2 = parts[4] || ''
        if (!sub && req.method === 'GET') {
          return send(res, 200, PUR.listPage(ctx, {
            q: url.searchParams.get('q') || '',
            state: url.searchParams.get('state') || '',
            view: url.searchParams.get('view') || '',
          }), {}, req, session)
        }
        // ── goods receipts: their own documents
        if (sub === 'receipts') {
          const REC = require('./lib/receipts')
          const r1 = parts[5] || ''
          const flr = flashOf(url) || {}
          if (!sub2 && req.method === 'GET') {
            return send(res, 200, REC.listPage(ctx, { q: url.searchParams.get('q') || '', state: url.searchParams.get('state') || '' }), {}, req, session)
          }
          if (sub2 === 'new' && !r1 && req.method === 'GET') {
            return send(res, 200, REC.formPage(ctx, null, { poId: url.searchParams.get('po') || '' }), {}, req, session)
          }
          if ((sub2 === 'new' && r1 === 'save') || (sub2 && r1 === 'save')) {
            if (req.method !== 'POST') return redirect(res, '/t/' + slug + '/purchases/receipts', session, req)
            const body = await readBodyAny(req)
            const target = sub2 === 'new' ? '' : sub2
            const rec = REC.saveReceipt(tenant, target, body)
            if (!rec) return redirect(res, '/t/' + slug + '/purchases/receipts?err=' + encodeURIComponent('اختار أمر شراء الأول'), session, req)
            let msg = 'تم حفظ الاستلام كمسودة'
            const action = body.action || 'save'
            if (action === 'post') {
              REC.postReceipt(tenant, rec)
              msg = 'تم الاستلام وترحيله — المخزون اتحدّث بالكمية المستلمة'
            } else if (action === 'cancel') {
              REC.cancelReceipt(tenant, rec)
              msg = 'تم إلغاء الاستلام'
            }
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/purchases/receipts/' + rec.id + '?flash=ok|' + encodeURIComponent(msg), session, req)
          }
          if (sub2 && !r1 && req.method === 'GET') {
            const html = REC.formPage(ctx, sub2, { flash: flr.msg, err: flr.err })
            if (!html) return send(res, 404, 'not found', {}, req, session)
            return send(res, 200, html, {}, req, session)
          }
        }
        if (sub === 'new' && !sub2 && req.method === 'GET') return send(res, 200, PUR.formPage(ctx, null), {}, req, session)
        if ((sub === 'new' && sub2 === 'save') || (sub && sub2 === 'save')) {
          if (req.method !== 'POST') return redirect(res, '/t/' + slug + '/purchases', session, req)
          const body = await readBodyAny(req)
          const targetId = sub === 'new' ? '' : sub
          const doc = PUR.saveOrder(tenant, targetId, body)
          const action = body.action || 'save'
          let msg = 'تم حفظ أمر الشراء'
          if (action === 'send') {
            doc.state = 'sent'
            msg = 'تم إرسال طلب عرض السعر للمورد (تسجيل الإرسال)'
          } else if (action === 'confirm') {
            doc.state = 'purchase'
            msg = 'تم تأكيد الأمر وتحويله لأمر شراء'
          } else if (action === 'receive') {
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/purchases/receipts/new?po=' + doc.id, session, req)
          } else if (action === 'bill') {
            if (doc.bill_id) {
              msg = 'الأمر ده ليه فاتورة بالفعل'
            } else if (!['purchase', 'received'].includes(doc.state)) {
              msg = 'لازم تأكيد الأمر الأول قبل إنشاء الفاتورة'
            } else {
              const bill = PUR.createBill(tenant, doc)
              msg = 'تم إنشاء فاتورة المورد ' + bill.number
            }
          } else if (action === 'debit_note') {
            if (doc.state !== 'received') {
              msg = 'الإشعار المدين بيتعمل بعد استلام البضاعة'
            } else if (doc.return_id) {
              msg = 'الأمر ده ليه إشعار مدين بالفعل'
            } else {
              const note = PUR.createDebitNote(tenant, doc)
              msg = 'تم إنشاء إشعار مدين ' + note.number
            }
          } else if (action === 'cancel') {
            doc.state = 'cancel'
            msg = 'تم إلغاء أمر الشراء'
          }
          Object.assign(doc, PUR.calcTotals(tenant, doc))
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/purchases/' + doc.id + '?flash=ok|' + encodeURIComponent(msg), session, req)
        }
        if (sub && sub2 === 'print' && req.method === 'GET') {
          const html = PUR.printPage(ctx, sub)
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (sub && !sub2 && req.method === 'GET') {
          const html = PUR.formPage(ctx, sub, { flash: (flashOf(url) || {}).msg })
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
      }
      // ── price lists and customer segments
      if (parts[2] === 'pricelists' || parts[2] === 'segments') {
        const PL = require('./lib/pricelists')
        const sub = parts[3] || ''
        const sub2 = parts[4] || ''
        const fl = flashOf(url) || {}
        if (parts[2] === 'pricelists') {
          if (!sub && req.method === 'GET') return send(res, 200, PL.listPage(ctx, { q: url.searchParams.get('q') || '', flash: fl.msg, err: fl.err }), {}, req, session)
          if (sub === 'import' && !sub2 && req.method === 'GET') {
            const up = PL.getUpload(url.searchParams.get('u') || '')
            return send(res, 200, PL.importPage(ctx, up, { flash: fl.msg, err: fl.err }), {}, req, session)
          }
          if (sub === 'upload' && req.method === 'POST') {
            const body = await readBodyAny(req)
            try {
              const up = PL.newUpload(body.file)
              return redirect(res, '/t/' + slug + '/pricelists/import?u=' + encodeURIComponent(up.id), session, req)
            } catch (e) {
              return redirect(res, '/t/' + slug + '/pricelists/import?err=' + encodeURIComponent('الملف مش مقروء: ' + (e && e.message)), session, req)
            }
          }
          if (sub === 'import' && sub2 === 'apply' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const up = PL.getUpload(body.upload_id || '')
            if (!up) return redirect(res, '/t/' + slug + '/pricelists/import?err=' + encodeURIComponent('الملف مش موجود، ارفعه تاني'), session, req)
            const out = PL.applyImport(tenant, up)
            provision.save(tenant)
            const msg = 'تم التطبيق: ' + out.rulesAdded + ' قاعدة، و' + out.listsAdded + ' قايمة جديدة' + (out.pre.bad.length ? ' · ' + out.pre.bad.length + ' صف اتجاهل' : '')
            return redirect(res, '/t/' + slug + '/pricelists?flash=ok|' + encodeURIComponent(msg), session, req)
          }
          if (sub === 'template') {
            const { rows, title } = PL.excelTemplate(lang)
            const buf = XLSX.build(rows, { sheet: title })
            return send(res, 200, buf, {
              'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'Content-Disposition': 'attachment; filename="pricelists-template.xlsx"; filename*=UTF-8\'\'' + encodeURIComponent(title + '.xlsx'),
            }, req, session)
          }
          if (sub === 'export') {
            const { rows, title } = PL.excelExport(tenant, lang)
            const buf = XLSX.build(rows, { sheet: title })
            return send(res, 200, buf, {
              'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'Content-Disposition': 'attachment; filename="pricelists.xlsx"; filename*=UTF-8\'\'' + encodeURIComponent(title + '.xlsx'),
            }, req, session)
          }
          if (sub === 'new' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const list = PL.createList(tenant, body)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/pricelists/' + list.id + '?flash=ok|' + encodeURIComponent('تم إنشاء القايمة'), session, req)
          }
          if (sub2 === 'save' && req.method === 'POST') {
            const body = await readBodyAny(req)
            PL.saveList(tenant, sub, body)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/pricelists/' + sub + '?flash=ok|' + encodeURIComponent('تم حفظ القايمة'), session, req)
          }
          if (sub2 === 'rule' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const out = PL.saveRule(tenant, sub, body)
            if (out && out.error) return redirect(res, '/t/' + slug + '/pricelists/' + sub + '?err=' + encodeURIComponent(out.error), session, req)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/pricelists/' + sub + '?flash=ok|' + encodeURIComponent('تم حفظ القاعدة'), session, req)
          }
          if (sub && !sub2 && req.method === 'GET') {
            const html = PL.formPage(ctx, sub, { flash: fl.msg, err: fl.err })
            if (!html) return send(res, 404, 'not found', {}, req, session)
            return send(res, 200, html, {}, req, session)
          }
        } else {
          if (sub === 'new' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const seg = PL.createSegment(tenant, body)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/segments/' + seg.id, session, req)
          }
          if (sub2 === 'save' && req.method === 'POST') {
            const body = await readBodyAny(req)
            PL.saveSegment(tenant, sub, body)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/segments/' + sub + '?flash=ok|' + encodeURIComponent('تم حفظ الشريحة'), session, req)
          }
          if (sub2 === 'members' && req.method === 'POST') {
            const body = await readBody(req)
            const out = PL.saveMembers(tenant, sub, body)
            provision.save(tenant)
            const msg = out.moved && out.moved.length
              ? 'تم الحفظ — اتنقل ' + out.moved.length + ' عميل من شرائح تانية'
              : 'تم حفظ أعضاء الشريحة'
            return redirect(res, '/t/' + slug + '/segments/' + sub + '?flash=ok|' + encodeURIComponent(msg), session, req)
          }
          if (sub && !sub2 && req.method === 'GET') {
            const html = PL.segmentPage(ctx, sub, { q: url.searchParams.get('q') || '', flash: fl.msg, err: fl.err })
            if (!html) return send(res, 404, 'not found', {}, req, session)
            return send(res, 200, html, {}, req, session)
          }
        }
      }
      // chatter note on a record
      if (parts[2] === 'chatter' && parts[3] && parts[4] && req.method === 'POST') {
        if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
        const body = await readBody(req)
        const txt = String(body.body || '').trim()
        if (txt) {
          require('./lib/chatter').note(tenant, parts[3], parts[4], txt, (ctx.user && ctx.user.name) || '')
          provision.save(tenant)
        }
        return redirect(res, '/t/' + slug + '/e/' + parts[3] + '/' + parts[4], session, req)
      }
      // entities
      // manager dashboard
      if (parts[2] === 'manager' && req.method === 'GET') {
        const MD = require('./lib/manager-dashboard')
        const q = {
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
          view: url.searchParams.get('view') || '',
          kpi: url.searchParams.get('kpi') || '',
          bfrom: url.searchParams.get('bfrom') || '',
          bto: url.searchParams.get('bto') || '',
          cat: url.searchParams.get('cat') || '',
          customer: url.searchParams.get('customer') || '',
        }
        if (parts[3] === 'drill') return send(res, 200, MD.managerDrill(ctx, q), {}, req, session)
        if (parts[3]) return send(res, 404, 'not found', {}, req, session)
        return send(res, 200, MD.managerDashboard(ctx, q), {}, req, session)
      }
      // Odoo-shaped accounting lists (payments, vouchers, journal entries)
      if (parts[2] === 'accounting' && parts[3] === 'list' && req.method === 'GET') {
        const ACL = require('./lib/accounting-lists')
        return send(res, 200, ACL.accountingListPage(ctx, parts[4] || 'vendor', {
          q: url.searchParams.get('q') || '',
          status: url.searchParams.get('status') || '',
          group: url.searchParams.get('group') || '',
          page: url.searchParams.get('page') || '1',
        }), {}, req, session)
      }
      // global search
      if (parts[2] === 'search' && req.method === 'GET') {
        return send(res, 200, T.searchPage(ctx, url.searchParams.get('q') || ''), {}, req, session)
      }
      // audit trail
      if (parts[2] === 'audit' && !parts[3] && req.method === 'GET') {
        return send(res, 200, MG.auditPage(ctx, { model: url.searchParams.get('model') || '', action: url.searchParams.get('action') || '', by: url.searchParams.get('by') || '', from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '' }), {}, req, session)
      }
      // manager approvals inbox
      if (parts[2] === 'approvals') {
        if (!parts[3] && req.method === 'GET') return send(res, 200, MG.approvalsPage(ctx, flashOf(url)), {}, req, session)
        if (parts[3] === 'limits' && req.method === 'POST') {
          if (!['admin', 'manager'].includes((ctx.user && ctx.user.role) || 'admin')) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const body = await readBody(req)
          MG.saveLimits(tenant, body)
          MG.audit(tenant, { by: (ctx.user && ctx.user.name) || '', role: (ctx.user && ctx.user.role) || '', action: 'limits', model: 'settings', resId: 'limits', note: lang === 'en' ? 'approval limits changed' : 'تعديل حدود الاعتماد' })
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/approvals', session, req)
        }
        if (parts[3] && parts[4] && (parts[5] === 'approve' || parts[5] === 'reject') && req.method === 'POST') {
          if (!['admin', 'manager'].includes((ctx.user && ctx.user.role) || 'admin')) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const entKey = parts[3]
          const rec = (tenant.collections[entKey] || []).find((r) => r.id === parts[4])
          if (!rec) return send(res, 404, 'not found', {}, req, session)
          const who = (ctx.user && ctx.user.name) || ''
          const en = lang === 'en'
          if (parts[5] === 'approve') {
            const _ent = (tenant.industryRef && tenant.industryRef.entities && tenant.industryRef.entities[entKey]) || {}
            const _lines = (rec.lines || []).filter((l) => l && (l.item || l.description || l.name || Number(l.qty || l.quantity || 0) > 0)).length
            const _svc = (rec.services || []).filter((l) => l && (l.description || l.name || Number(l.qty || 0) > 0)).length
            if (_ent.doc && _ent.lines && _lines === 0 && _svc === 0) {
              const msg = en ? 'Add at least one line before posting.' : 'أضف بند واحد على الأقل قبل الترحيل.'
              return redirect(res, '/t/' + tenant.slug + '/e/' + entKey + '/' + rec.id + '?err=' + encodeURIComponent(msg), session, req)
            }
            rec.approval_state = 'approved'
            rec.approved_by = who
            rec.approved_at = new Date().toISOString()
            rec.status = 'posted'
            try { require('./chatter').log(tenant, entKey, rec.id, (en ? 'Approved and posted by ' : 'اعتُمد ورُحّل بواسطة ') + who, who) } catch (e) {}
          } else {
            rec.approval_state = 'rejected'
            rec.status = 'draft'
            try { require('./chatter').log(tenant, entKey, rec.id, (en ? 'Rejected by ' : 'رُفض بواسطة ') + who, who) } catch (e) {}
          }
          MG.audit(tenant, { by: who, role: (ctx.user && ctx.user.role) || '', action: parts[5], model: entKey, resId: rec.id, ref: rec.number || '', note: MG.reasonText(rec, lang) })
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/approvals', session, req)
        }
      }
      if (parts[2] === 'e' && parts[3]) {
        const entKey = parts[3]
        const ent = industry.entities[entKey]
        if (!ent) return send(res, 404, 'entity not found', {}, req, session)

        if (parts.length === 4 && req.method === 'GET') {
          const q = url.searchParams.get('q')
          if (ent.special === 'customers' || ent.special === 'suppliers') {
            return send(res, 200, PT.partnerPage(ctx, entKey, q, flashOf(url)), {}, req, session)
          }
          return send(res, 200, T.entityPage(ctx, entKey, q, flashOf(url), url.searchParams.get('from') || '', url.searchParams.get('to') || '', url.searchParams.get('status') || '', url.searchParams.get('view') || '', url.searchParams.get('flag') || ''), {}, req, session)
        }
        if (parts[4] === 'new' && req.method === 'GET') {
          return send(res, 200, T.entityForm(ctx, entKey, {}), {}, req, session)
        }
        if (parts[4] === 'save' && req.method === 'POST') {
          if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
          const body = await readBody(req)
          const coll = tenant.collections[entKey] || (tenant.collections[entKey] = [])
          let rec = body.id ? coll.find((r) => r.id === body.id) : null
          const isNew = !rec
          const prevStage = isNew ? '' : rec.stage
          const prevStatus = isNew ? '' : rec.status
          if (!rec) {
            rec = { id: uid('rec'), createdAt: new Date().toISOString() }
            coll.unshift(rec)
          }
          for (const f of ent.fields) {
            // hidden fields (the link back to the source document) are never posted
            // by the form, so an existing value must survive a plain save
            if (f.hidden) {
              if (isNew && body[f.key] !== undefined) rec[f.key] = body[f.key]
              continue
            }
            let v = body[f.key]
            if (v === undefined) v = ''
            if (f.type === 'number' || f.type === 'money') v = Number(v || 0)
            rec[f.key] = v
          }
          if (ent.doc) {
            const lf = (ent.lines && ent.lines.fields) || []
            const colsIn = {}
            for (const f of lf) colsIn[f.key] = [].concat(body['line_' + f.key] === undefined ? [] : body['line_' + f.key])
            const n = Math.max(0, ...lf.map((f) => colsIn[f.key].length))
            const lines = []
            for (let i = 0; i < n; i++) {
              const line = {}
              let keep = false
              for (const f of lf) {
                let v = colsIn[f.key][i]
                if (v === undefined) v = ''
                if (f.type === 'number' || f.type === 'money') {
                  v = Number(v || 0)
                  if (v) keep = true
                } else if (String(v).trim()) keep = true
                line[f.key] = v
              }
              if (keep) lines.push(line)
            }
            rec.lines = lines
            // service rows: description, qty, unit price, optional tax and (on a
            // bill) the expense account each one posts to
            if (entKey === 'purchase_bills' || entKey === 'sales_invoices') {
              const arr = (k) => [].concat(body[k] === undefined ? [] : body[k])
              const sd = arr('svc_desc'), sq = arr('svc_qty'), sp = arr('svc_price'), stx = arr('svc_tax'), sac = arr('svc_account')
              const sn = Math.max(sd.length, sq.length, sp.length)
              const services = []
              for (let i = 0; i < sn; i++) {
                const desc = String(sd[i] || '').trim()
                const qty = Number(sq[i] || 0)
                const price = Number(sp[i] || 0)
                if (!desc && !price) continue
                services.push({ desc, qty: qty || 1, price, tax_pct: Number(stx[i] || 0), account: sac[i] || '' })
              }
              rec.services = services
            }
            if (!rec.currency) rec.currency = tenant.currency
            if (isNew) {
              tenant.counters[entKey] = (tenant.counters[entKey] || 1000) + 1
              rec.number = (ent.numberPrefix || 'DOC') + '-' + tenant.counters[entKey]
            }
            if (!rec.date) rec.date = today()
            if (!rec.status) rec.status = 'draft'
            if (entKey === 'sales_invoices') {
              if (!rec.is_credit_note) rec.is_credit_note = 'no'
              const TERM_DAYS = { immediate: 0, net15: 15, net30: 30, net45: 45, net60: 60 }
              const days = TERM_DAYS[rec.payment_terms]
              if (days !== undefined && rec.date) {
                const d = new Date(String(rec.date) + 'T00:00:00Z')
                d.setUTCDate(d.getUTCDate() + days)
                rec.due_date = d.toISOString().slice(0, 10)
              }
            }
            computeDoc(tenant, ent, rec)
            // limits, discount ceilings and credit caps: anything above the
            // manager's thresholds lands in the approvals inbox instead of posting
            const chk = MG.checkDoc(tenant, entKey, rec)
            if (chk.needs && !['posted', 'paid'].includes(rec.status)) {
              rec.approval_state = 'pending'
              rec.approval_reasons = chk.reasons
              if (!rec.requested_by) rec.requested_by = (ctx.user && ctx.user.name) || ''
            } else if (!chk.needs && rec.approval_state === 'pending') {
              rec.approval_state = ''
              rec.approval_reasons = []
            }
            // a wallet receipt draws the wallet down: keep the movement history in step
            // (the movement itself posts nothing; the voucher already posted Dr 2300 / Cr 1200)
            if (entKey === 'receipt_vouchers') {
              const vnum = rec.number
              tenant.collections.wallet_txns = (tenant.collections.wallet_txns || []).filter((w) => w.autoOf !== vnum)
              const wAmt = (rec.lines || []).reduce((s, l) => s + Number(l.amount || 0), 0)
              if (rec.method === 'wallet' && wAmt > 0 && rec.status !== 'draft') {
                tenant.collections.wallet_txns.push({
                  id: uid('rec'),
                  createdAt: new Date().toISOString(),
                  partner_id: rec.partner_id,
                  date: rec.date || today(),
                  type: 'out',
                  amount: wAmt,
                  currency: rec.currency || tenant.currency,
                  method: 'cash',
                  ref: (lang === 'en' ? 'Paid from wallet ' : 'سداد من المحفظة ') + vnum,
                  autoOf: vnum,
                })
              }
            }
            if (entKey === 'transfers') {
              tenant.collections.stock_moves = (tenant.collections.stock_moves || []).filter((m) => m.ref !== rec.number)
              if (rec.status !== 'draft') TRD.applyTransfer(tenant, rec)
            }
            if (entKey === 'sales_returns') TRD.applyReturnStock(tenant, rec, 'sales')
            if (entKey === 'purchase_returns') TRD.applyReturnStock(tenant, rec, 'purchase')
            if (entKey === 'work_orders') {
              require('./lib/factory').applyWorkOrder(tenant, rec)
            }
          }
          // a size row carries the product name so pickers read "product · size"
          if (entKey === 'product_sizes') {
            const pr = (tenant.collections.products || []).find((x) => x.id === rec.product_id) || {}
            rec.name = (pr.name || '') + (rec.size ? ' · ' + rec.size : '')
          }
          // a new expense/revenue category gets the next free account code
          if (entKey === 'expense_categories' && !rec.code) {
            const taken = new Set((tenant.collections.accounts || []).map((a) => String(a.code)))
            let n = rec.kind === 'revenue' ? 4910 : 5900
            while (taken.has(String(n))) n += 10
            rec.code = String(n)
          }
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          try {
            if (entKey === 'customers') {
              if (isNew) AUT.onCustomerCreated(tenant, rec)
              else if (String(prevStage || '') !== String(rec.stage || '')) AUT.onStageChanged(tenant, rec, prevStage, rec.stage, 'manual')
            }
            if (entKey === 'sales_invoices') {
              if (isNew && rec.status !== 'draft') AUT.onInvoiceCreated(tenant, rec)
              if (prevStatus !== 'paid' && rec.status === 'paid') AUT.onInvoicePaid(tenant, rec)
            }
          } catch (e) {
            console.error('[automation]', e && e.message)
          }
          try {
            const CHT = require('./lib/chatter')
            const who = (ctx.user && ctx.user.name) || ''
            if (isNew) CHT.log(tenant, entKey, rec.id, lang === 'en' ? 'Record created' : 'أُنشئ السجل', who)
            if (!isNew && rec.status && String(prevStatus || '') !== String(rec.status)) {
              CHT.log(tenant, entKey, rec.id, (lang === 'en' ? 'Status: ' : 'الحالة: ') + CHT.statusLabel(prevStatus) + ' ← ' + CHT.statusLabel(rec.status), who)
            }
          } catch (e) {
            console.error('[chatter]', e && e.message)
          }
          try {
            MG.audit(tenant, {
              by: (ctx.user && ctx.user.name) || '',
              role: (ctx.user && ctx.user.role) || '',
              action: isNew ? 'create' : 'update',
              model: entKey,
              resId: rec.id,
              ref: rec.number || rec.name || '',
              note: rec.approval_state === 'pending' ? (lang === 'en' ? 'sent to approvals' : 'يحتاج اعتماد') : '',
            })
          } catch (e) {
            console.error('[audit]', e && e.message)
          }
          // a new bill or invoice can settle the party's old outstanding in the
          // same breath: one voucher carries every document the user included
          if (isNew && ['purchase_bills', 'sales_invoices'].includes(entKey) && body.settle_choice === 'include') {
            const SET = require('./lib/settlement')
            const ids = [].concat(body.settle_ids || []).filter(Boolean)
            const v = SET.settleOld(tenant, {
              kind: entKey === 'purchase_bills' ? 'bill' : 'invoice',
              partner_id: rec.partner_id,
              ids,
              ref: rec.number,
            })
            if (v) recomputeDocs(tenant)
          }
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + entKey + '?flash=ok|' + encodeURIComponent(tt(lang, 'saveDone')), session, req)
        }
        if (parts[4] && parts[5] === 'approve' && req.method === 'POST') {
          const st = TRD.settings(tenant)
          const me = ctx.user || {}
          const allowed = me.role === 'admin' && !st.approverEmail ? true : st.approverEmail ? me.email === st.approverEmail : ['admin', 'manager', 'accountant'].includes(me.role || 'admin')
          if (!allowed) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const rec = (tenant.collections[entKey] || []).find((r) => r.id === parts[4])
          if (rec) {
            const _e2 = (tenant.industryRef && tenant.industryRef.entities && tenant.industryRef.entities[entKey]) || {}
            const _nl = (rec.lines || []).length + (rec.services || []).length
            if (_e2.doc && _e2.lines && _nl === 0) {
              const m2 = lang === 'en' ? 'Add at least one line before posting.' : 'أضف بند واحد على الأقل قبل الترحيل.'
              return redirect(res, '/t/' + slug + '/e/' + entKey + '/' + rec.id + '?err=' + encodeURIComponent(m2), session, req)
            }
            rec.status = 'posted'
            rec.approved_by = (ctx.user && ctx.user.name) || ''
            rec.approved_at = new Date().toISOString()
            try {
              require('./lib/chatter').log(tenant, entKey, rec.id, lang === 'en' ? 'Posted by ' + rec.approved_by : 'رُحّل المستند بواسطة ' + rec.approved_by, rec.approved_by)
            } catch (e) {}
            MG.audit(tenant, { by: rec.approved_by, role: (ctx.user && ctx.user.role) || '', action: 'approve', model: entKey, resId: rec.id, ref: rec.number || '' })
            recomputeDocs(tenant)
            rebuildJournal(tenant)
            provision.save(tenant)
          }
          return redirect(res, '/t/' + slug + '/e/' + entKey + '?flash=ok|' + encodeURIComponent(tt(lang, 'approved')), session, req)
        }
        if (parts[4] && parts[5] === 'extra-cost' && req.method === 'POST') {
          if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
          const coll = tenant.collections[entKey] || []
          const rec = coll.find((r) => r.id === parts[4])
          if (!rec) return send(res, 404, 'not found', {}, req, session)
          const linkKey = entKey === 'sales_invoices' ? 'extra_invoices' : 'extra_bills'
          const LENT = tenant.industryRef.entities[linkKey]
          if (!LENT) return send(res, 404, 'not found', {}, req, session)
          tenant.collections[linkKey] = tenant.collections[linkKey] || []
          tenant.counters[linkKey] = (tenant.counters[linkKey] || 5000) + 1
          const doc = {
            id: uid('rec'),
            createdAt: new Date().toISOString(),
            number: (LENT.numberPrefix || 'EXT') + '-' + tenant.counters[linkKey],
            partner_id: rec.partner_id,
            date: today(),
            due_date: rec.due_date || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
            currency: rec.currency || tenant.currency,
            status: 'draft',
            source_entity: entKey,
            source_id: rec.id,
            source_number: rec.number || '',
            lines: (rec.services || []).map((s) => ({
              desc: s.desc,
              qty: s.qty,
              price: s.price,
              account: s.account || (entKey === 'purchase_bills' ? '5600' : ''),
            })),
          }
          if (!doc.lines.length) doc.lines = [{ desc: '', qty: 1, price: 0 }]
          computeDoc(tenant, LENT, doc)
          tenant.collections[linkKey].push(doc)
          rec.extra_cost_id = doc.id
          rec.services = []
          const GENT = tenant.industryRef.entities[entKey]
          if (GENT) computeDoc(tenant, GENT, rec)
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + linkKey + '/' + doc.id + '?flash=ok|' + encodeURIComponent(tt(lang, 'saveDone')), session, req)
        }
        if (parts[4] && (parts[5] === 'print' || parts[5] === 'preview') && req.method === 'GET') {
          const html = PT.invoicePrint(ctx, entKey, parts[4], parts[5] === 'preview')
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (parts[4] && ['reset', 'credit-note', 'reverse'].includes(parts[5]) && req.method === 'POST') {
          if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
          const coll = tenant.collections[entKey] || (tenant.collections[entKey] = [])
          const rec = coll.find((r) => r.id === parts[4])
          if (!rec) return send(res, 404, 'not found', {}, req, session)
          const who = (ctx.user && ctx.user.name) || ''
          const CHT = require('./lib/chatter')
          const en = lang === 'en'
          if (parts[5] === 'reset') {
            rec.status = 'draft'
            rec.approved_by = ''
            rec.approved_at = ''
            try { CHT.log(tenant, entKey, rec.id, en ? 'Reset to draft' : 'أُعيد تعيين المستند كمسودة', who) } catch (e) {}
            recomputeDocs(tenant)
            rebuildJournal(tenant)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/e/' + entKey + '/' + rec.id, session, req)
          }
          // credit note / reverse: a new document linked to the one it corrects
          const isReverse = parts[5] === 'reverse'
          const num = (ent.numberPrefix || 'DOC') + '-CN'
          tenant.counters[entKey] = (tenant.counters[entKey] || 1000) + 1
          const doc = {
            id: uid('rec'),
            createdAt: new Date().toISOString(),
            number: num + tenant.counters[entKey],
            partner_id: rec.partner_id,
            date: today(),
            currency: rec.currency || tenant.currency,
            status: 'draft',
            price_type: rec.price_type,
            delivery_status: 'preparing',
            delivered_qty: 0,
            is_credit_note: isReverse ? 'no' : 'yes',
            original_id: rec.id,
            client_ref: rec.number || '',
            credit_reason: (isReverse ? (en ? 'Reversal of credit note ' : 'عكس إشعار مدين رقم ') : (en ? 'Credit note on invoice ' : 'إشعار مدين على الفاتورة ')) + (rec.number || ''),
            notes: (isReverse ? (en ? 'Reversal of credit note ' : 'عكس إشعار مدين رقم ') : (en ? 'Credit note on invoice ' : 'إشعار مدين على الفاتورة ')) + (rec.number || ''),
            reviewed: 'no',
            einvoice_sent: 'no',
            lines: (rec.lines || []).map((l) => Object.assign({}, l)),
          }
          coll.unshift(doc)
          computeDoc(tenant, ent, doc)
          try {
            CHT.log(tenant, entKey, rec.id, (isReverse ? (en ? 'Reversed by ' : 'عُكس بإشعار رقم ') : (en ? 'Credit note created: ' : 'أُنشئ إشعار مدين رقم ')) + doc.number, who)
            CHT.log(tenant, entKey, doc.id, (isReverse ? (en ? 'Reversal of ' : 'عكس المستند ') : (en ? 'Credit note for ' : 'إشعار مدين على ')) + (rec.number || ''), who)
          } catch (e) {}
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + entKey + '/' + doc.id, session, req)
        }
        if (parts[4] && parts[5] === 'delete' && req.method === 'POST') {
          if (!['admin', 'manager', 'accountant'].includes((ctx.user && ctx.user.role) || 'admin')) return send(res, 403, '<h1>403</h1>', {}, req, session)
          const gone = (tenant.collections[entKey] || []).find((r) => r.id === parts[4])
          tenant.collections[entKey] = (tenant.collections[entKey] || []).filter((r) => r.id !== parts[4])
          if (gone && gone.number) {
            tenant.collections.wallet_txns = (tenant.collections.wallet_txns || []).filter((w) => w.autoOf !== gone.number)
          }
          if ((entKey === 'transfers' || entKey === 'work_orders') && gone) {
            tenant.collections.stock_moves = (tenant.collections.stock_moves || []).filter((m) => m.ref !== gone.number)
          }
          if ((entKey === 'sales_returns' || entKey === 'purchase_returns') && gone) {
            tenant.collections.stock_moves = (tenant.collections.stock_moves || []).filter((m) => m.ref !== gone.number)
          }
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + entKey + '?flash=ok|' + encodeURIComponent(tt(lang, 'deleteDone')), session, req)
        }
        if (parts.length === 5 && req.method === 'GET') {
          const rec = (tenant.collections[entKey] || []).find((r) => r.id === parts[4])
          if (!rec) return redirect(res, '/t/' + slug + '/e/' + entKey, session, req)
          return send(res, 200, T.entityForm(ctx, entKey, rec, url.searchParams.get('err') || ''), {}, req, session)
        }
      }
      // one-screen payment against a single invoice / bill
      if (parts[2] === 'pay' && parts[3] && parts[4]) {
        const entKey = parts[3]
        const map = PT.PAY_MAP[entKey]
        if (!map || !industry.entities[map.voucher]) return send(res, 404, 'not found', {}, req, session)
        const docId = parts[4]
        const back = '/t/' + slug + '/pay/' + entKey + '/' + docId
        const mAr = (ar, en) => (lang === 'en' ? en : ar)
        if (req.method === 'GET') {
          const html = PT.payPage(ctx, entKey, docId, { flash: flashOf(url) })
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (req.method === 'POST') {
          if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
          const body = await readBody(req)
          const doc = (tenant.collections[entKey] || []).find((d) => d.id === docId)
          if (!doc) return send(res, 404, 'not found', {}, req, session)
          const ent = industry.entities[map.voucher]
          const cur = String(body.currency || doc.currency || tenant.currency)
          const amount = Math.round(Number(body.amount || 0) * 100) / 100
          if (!(amount > 0)) {
            return redirect(res, back + '?flash=err|' + encodeURIComponent(mAr('أدخل مبلغاً أكبر من صفر', 'Enter an amount above zero')), session, req)
          }
          const paidBase = require('./lib/accounting').paidAmounts(tenant)[docId] || 0
          const remaining = Math.round((Number(doc.base_total || 0) - paidBase) * 100) / 100
          const base = Math.round(amount * TRD.rateOf(tenant, cur) * 100) / 100
          if (base > remaining + 0.01) {
            return redirect(res, back + '?flash=err|' + encodeURIComponent(mAr('المبلغ أكبر من المتبقي على الفاتورة', 'Amount is more than the invoice remaining')), session, req)
          }
          const rec = {
            id: uid('rec'),
            createdAt: new Date().toISOString(),
            partner_id: doc.partner_id,
            date: body.date || today(),
            currency: cur,
            method: body.method || 'cash',
            status: 'posted',
            notes: body.note || '',
            lines: [{ invoice_id: doc.id, amount }],
          }
          tenant.counters[map.voucher] = (tenant.counters[map.voucher] || 1000) + 1
          rec.number = (ent.numberPrefix || 'RCP') + '-' + tenant.counters[map.voucher]
          computeDoc(tenant, ent, rec)
          tenant.collections[map.voucher] = tenant.collections[map.voucher] || []
          tenant.collections[map.voucher].unshift(rec)
          const wasPaid = doc.status === 'paid'
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          try {
            if (entKey === 'sales_invoices' && !wasPaid && doc.status === 'paid') AUT.onInvoicePaid(tenant, doc)
          } catch (e) {
            console.error('[automation]', e && e.message)
          }
          provision.save(tenant)
          return redirect(res, back + '?flash=ok|' + encodeURIComponent(mAr('تم تسجيل الدفعة ' + rec.number, 'Payment ' + rec.number + ' recorded')), session, req)
        }
      }

      // patient portal staff screen: reminders + access codes
      if (parts[2] === 'reminders') {
        const PO = require('./lib/portal')
        if (!PO.ACTIVITIES.includes(tenant.activity)) return send(res, 404, 'not found', {}, req, session)
        const days = Number(url.searchParams.get('days')) || 14
        if (parts[3] === 'reset' && parts[4] && req.method === 'POST') {
          if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
          const p = (tenant.collections.patients || []).find((x) => x.id === parts[4])
          if (p) {
            delete p.portal_hash
            p.portal_code = PO.newCode()
            p.portal_reset_at = new Date().toISOString()
            provision.save(tenant)
          }
          return redirect(res, '/t/' + slug + '/reminders?flash=ok|' + encodeURIComponent(lang === 'en' ? 'Password reset, hand over the new code' : 'تم إعادة التعيين، سلّم الكود الجديد'), session, req)
        }
        if (parts[3] === 'export.xlsx') {
          const { rows, title } = PO.remindersExcel(tenant, days, lang)
          const buf = XLSX.build(rows, { sheet: title })
          return send(res, 200, buf, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="reminders-' + days + '.xlsx"; filename*=UTF-8\'\'' + encodeURIComponent(title + '.xlsx'),
          }, req, session)
        }
        return send(res, 200, PO.staffPage(ctx, days, flashOf(url)), {}, req, session)
      }
      // sales automation
      if (parts[2] === 'automations' || parts[2] === 'automation-templates') {
        if (AUT.ensure(tenant)) provision.save(tenant)
        const mAr = (ar, en) => (lang === 'en' ? en : ar)
        const write = ['admin', 'manager', 'accountant', 'sales'].includes((ctx.user && ctx.user.role) || 'admin')
        const back = (loc, type, msg) => redirect(res, loc + '?flash=' + type + '|' + encodeURIComponent(msg), session, req)
        const needWrite = () => send(res, 403, '<h1>403</h1>', {}, req, session)

        if (parts[2] === 'automation-templates') {
          if (parts.length === 3 && req.method === 'GET') {
            return send(res, 200, PA.templatesPage(ctx, url.searchParams.get('edit') || '', flashOf(url)), {}, req, session)
          }
          if (parts[3] === 'save' && req.method === 'POST') {
            if (!write) return needWrite()
            const body = await readBody(req)
            const list = tenant.collections.automation_templates
            const name = String(body.name || '').trim()
            const text = String(body.body || '').trim()
            if (!name || !text) return back('/t/' + slug + '/automation-templates', 'err', mAr('اكتب اسم القالب ونص الرسالة', 'Enter the template name and body'))
            let rec = body.id ? list.find((x) => x.id === body.id) : null
            if (!rec) {
              rec = { id: uid('tpl'), createdAt: new Date().toISOString() }
              list.unshift(rec)
            }
            rec.name = name
            rec.body = text
            rec.channel = body.channel || 'whatsapp'
            rec.active = 'on'
            provision.save(tenant)
            return back('/t/' + slug + '/automation-templates', 'ok', mAr('تم حفظ القالب', 'Template saved'))
          }
          if (parts[3] && parts[4] === 'delete' && req.method === 'POST') {
            if (!write) return needWrite()
            tenant.collections.automation_templates = tenant.collections.automation_templates.filter((x) => x.id !== parts[3])
            provision.save(tenant)
            return back('/t/' + slug + '/automation-templates', 'ok', mAr('تم حذف القالب', 'Template deleted'))
          }
          return redirect(res, '/t/' + slug + '/automation-templates', session, req)
        }

        if (parts.length === 3 && req.method === 'GET') {
          return send(res, 200, PA.automationsPage(ctx, flashOf(url)), {}, req, session)
        }
        if (parts[3] === 'new' && req.method === 'POST') {
          if (!write) return needWrite()
          const rule = AUT.newRule(tenant)
          provision.save(tenant)
          return back('/t/' + slug + '/automations/' + rule.id, 'ok', mAr('قاعدة جديدة — اضبط المشغّل ثم أضف الخطوات', 'New rule — set the trigger then add steps'))
        }
        if (parts[3] === 'run' && parts[4]) {
          const run = (tenant.collections.automation_runs || []).find((r) => r.id === parts[4])
          if (!run) return send(res, 404, 'not found', {}, req, session)
          const runUrl = '/t/' + slug + '/automations/run/' + run.id
          if (parts[5] === 'reply' && req.method === 'POST') {
            if (!write) return needWrite()
            const n = AUT.onReply(tenant, run.customer_id)
            provision.save(tenant)
            return back(runUrl, 'ok', mAr('تم تسجيل رد العميل' + (n ? ' وإيقاف ' + n + ' تشغيل' : ''), 'Reply recorded' + (n ? ', ' + n + ' run(s) stopped' : '')))
          }
          if (parts[5] === 'stop' && req.method === 'POST') {
            if (!write) return needWrite()
            AUT.stopRun(tenant, run, mAr('إيقاف يدوي', 'Stopped manually'))
            provision.save(tenant)
            return back(runUrl, 'ok', mAr('تم إيقاف التشغيل', 'Run stopped'))
          }
          if (req.method === 'GET') return send(res, 200, PA.runPage(ctx, run, flashOf(url)), {}, req, session)
          return redirect(res, runUrl, session, req)
        }

        const rule = (tenant.collections.automations || []).find((r) => r.id === parts[3])
        if (!rule) return send(res, 404, 'not found', {}, req, session)
        const ruleUrl = '/t/' + slug + '/automations/' + rule.id

        if (parts.length === 4 && req.method === 'GET') {
          return send(res, 200, PA.rulePage(ctx, rule, url.searchParams.get('edit') || '', flashOf(url)), {}, req, session)
        }
        if (parts[4] === 'log' && req.method === 'GET') {
          return send(res, 200, PA.runLogPage(ctx, rule, flashOf(url)), {}, req, session)
        }
        if (parts[4] === 'toggle' && req.method === 'POST') {
          if (!write) return needWrite()
          rule.active = rule.active === 'on' ? 'off' : 'on'
          provision.save(tenant)
          return back(ruleUrl, 'ok', rule.active === 'on' ? mAr('تم تشغيل القاعدة', 'Rule activated') : mAr('تم إيقاف القاعدة', 'Rule paused'))
        }
        if (parts[4] === 'save' && req.method === 'POST') {
          if (!write) return needWrite()
          const body = await readBody(req)
          rule.name = String(body.name || rule.name).trim() || rule.name
          rule.trigger = body.trigger || rule.trigger
          rule.trigger_days = Number(body.trigger_days || 0)
          rule.trigger_stage = body.trigger_stage || ''
          rule.active = body.active === 'off' ? 'off' : 'on'
          rule.stop_on_reply = body.stop_on_reply === 'on' ? 'on' : 'off'
          rule.stop_on_stage = body.stop_on_stage === 'on' ? 'on' : 'off'
          provision.save(tenant)
          return back(ruleUrl, 'ok', mAr('تم حفظ القاعدة', 'Rule saved'))
        }
        if (parts[4] === 'test' && req.method === 'POST') {
          if (!write) return needWrite()
          const body = await readBody(req)
          const customer = (tenant.collections.customers || []).find((c) => c.id === body.customer_id)
          if (!customer) return back(ruleUrl, 'err', mAr('اختر عميلاً', 'Pick a customer'))
          if (!(rule.steps || []).length) return back(ruleUrl, 'err', mAr('أضف خطوة واحدة على الأقل قبل التشغيل', 'Add at least one step before running'))
          const run = AUT.startRun(tenant, rule, customer, { source: 'manual' })
          provision.save(tenant)
          return back('/t/' + slug + '/automations/run/' + run.id, 'ok', mAr('بدأ تشغيل تجريبي على ' + customer.name, 'Test run started for ' + customer.name))
        }
        if (parts[4] === 'step' && parts[5] === 'add' && req.method === 'POST') {
          if (!write) return needWrite()
          const body = await readBody(req)
          const step = AUT.newStep(body.type || 'message')
          AUT.applyStep(step, body)
          rule.steps = rule.steps || []
          rule.steps.push(step)
          provision.save(tenant)
          return back(ruleUrl, 'ok', mAr('تمت إضافة الخطوة', 'Step added'))
        }
        if (parts[4] === 'step' && parts[5] && parts[6] === 'update' && req.method === 'POST') {
          if (!write) return needWrite()
          const body = await readBody(req)
          const step = (rule.steps || []).find((x) => x.id === parts[5])
          if (step) {
            AUT.applyStep(step, body)
            provision.save(tenant)
          }
          return back(ruleUrl, 'ok', mAr('تم تعديل الخطوة', 'Step updated'))
        }
        if (parts[4] === 'step' && parts[5] && parts[6] === 'delete' && req.method === 'POST') {
          if (!write) return needWrite()
          rule.steps = (rule.steps || []).filter((x) => x.id !== parts[5])
          provision.save(tenant)
          return back(ruleUrl, 'ok', mAr('تم حذف الخطوة', 'Step deleted'))
        }
        if (parts[4] === 'step' && parts[5] && parts[6] === 'move' && req.method === 'POST') {
          if (!write) return needWrite()
          const body = await readBody(req)
          const list = rule.steps || []
          const i = list.findIndex((x) => x.id === parts[5])
          const j = body.dir === 'up' ? i - 1 : i + 1
          if (i >= 0 && j >= 0 && j < list.length) {
            const tmp = list[i]
            list[i] = list[j]
            list[j] = tmp
            provision.save(tenant)
          }
          return back(ruleUrl, 'ok', mAr('تم ترتيب الخطوات', 'Steps reordered'))
        }
        if (parts[4] === 'delete' && req.method === 'POST') {
          if (!write) return needWrite()
          tenant.collections.automations = (tenant.collections.automations || []).filter((x) => x.id !== rule.id)
          provision.save(tenant)
          return back('/t/' + slug + '/automations', 'ok', mAr('تم حذف القاعدة', 'Rule deleted'))
        }
        return redirect(res, ruleUrl, session, req)
      }

      // reports
      if (parts[2] === 'reports') {
        const type = url.searchParams.get('type') || 'sales_detail'
        const from = url.searchParams.get('from') || ''
        const to = url.searchParams.get('to') || ''
        const flt = {
          partner: url.searchParams.get('partner') || '',
          product: url.searchParams.get('product') || '',
          account: url.searchParams.get('account') || '',
          warehouse: url.searchParams.get('warehouse') || '',
        }
        if (parts.length === 3) return send(res, 200, PR.reportsHome(ctx, flashOf(url)), {}, req, session)
        if (parts[3] === 'view') return send(res, 200, PR.reportPage(ctx, type, from, to, flt), {}, req, session)
        if (parts[3] === 'print') return send(res, 200, PR.reportPrint(ctx, type, from, to, flt), {}, req, session)
        if (parts[3] === 'export.xlsx') {
          const { rows, title } = PR.reportRowsForExcel(ctx, type, from, to, flt)
          const buf = XLSX.build(rows, { sheet: title })
          return send(res, 200, buf, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': "attachment; filename=\"" + type + "-" + (from || 'all') + ".xlsx\"; filename*=UTF-8''" + encodeURIComponent(title + '.xlsx'),
          }, req, session)
        }
      }
      // statements of account
      if (parts[2] === 'statement' && parts[3] && parts[4]) {
        const kind = parts[3] === 'supplier' ? 'supplier' : 'customer'
        const pid = parts[4]
        const from = url.searchParams.get('from') || ''
        const to = url.searchParams.get('to') || ''
        if (parts[5] === 'print') {
          const html = PT.statementPrint(ctx, kind, pid, from, to)
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (parts[5] === 'export.xlsx') {
          const entKey = kind === 'supplier' ? 'suppliers' : 'customers'
          const partner = (tenant.collections[entKey] || []).find((p) => p.id === pid)
          if (!partner) return send(res, 404, 'not found', {}, req, session)
          const cur = TRD.baseCurrency(tenant)
          const l = TRD.ledger(tenant, kind, pid, from, to)
          const rows = [
            [lang === 'en' ? 'Statement of account' : 'كشف حساب', partner.name],
            [lang === 'en' ? 'Period' : 'الفترة', (from || '') + ' → ' + (to || today())],
            [],
            [lang === 'en' ? 'Date' : 'التاريخ', lang === 'en' ? 'Document' : 'المستند', lang === 'en' ? 'Description' : 'البيان', lang === 'en' ? 'Debit' : 'مدين', lang === 'en' ? 'Credit' : 'دائن', lang === 'en' ? 'Balance' : 'الرصيد'],
          ]
          if (from) rows.push([from, '', lang === 'en' ? 'Opening balance' : 'رصيد افتتاحي', l.opening > 0 ? l.opening : 0, l.opening < 0 ? -l.opening : 0, l.opening])
          for (const r of l.rows) rows.push([r.date, r.ref || '', r.desc || '', r.debit || '', r.credit || '', r.balance])
          rows.push([])
          rows.push([lang === 'en' ? 'Total' : 'الإجمالي', '', '', l.totalDebit, l.totalCredit, l.closing])
          const buf = XLSX.build(rows, { sheet: lang === 'en' ? 'Statement' : 'كشف حساب' })
          return send(res, 200, buf, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="statement-' + pid + '.xlsx"; filename*=UTF-8\'\'' + encodeURIComponent('كشف-' + partner.name + '.xlsx'),
          }, req, session)
        }
        const html = PT.statementPage(ctx, kind, pid, from, to, flashOf(url))
        if (!html) return send(res, 404, 'not found', {}, req, session)
        return send(res, 200, html, {}, req, session)
      }
      if (parts[2] === 'wallet' && req.method === 'GET') {
        return send(res, 200, PT.walletPage(ctx, flashOf(url)), {}, req, session)
      }
      if (parts[2] === 'alerts' && req.method === 'GET') {
        return send(res, 200, PT.alertsPage(ctx, flashOf(url)), {}, req, session)
      }
      // physical inventory count: the count screen and the moves it posts
      if (parts[2] === 'inventory' && parts[3] === 'adjust') {
        if (req.method === 'GET') {
          return send(res, 200, PT.adjustPage(ctx, flashOf(url)), {}, req, session)
        }
        if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
        const body = await readBody(req)
        const posted = PT.postAdjustment(tenant, body)
        provision.save(tenant)
        const mAr2 = (ar, en) => (lang === 'en' ? en : ar)
        return redirect(res, '/t/' + slug + '/inventory/adjust?flash=' + (posted ? 'ok|' : 'err|') + encodeURIComponent(posted ? mAr2('تم ترحيل الجرد: ' + posted + ' حركة مخزون', 'Count posted: ' + posted + ' stock moves') : mAr2('مفيش فروق في الأصناف اللي عدّدتها', 'No differences in the items you counted')), session, req)
      }
      // product card with movement history
      if (parts[2] === 'wo' && parts[3] && parts[4] === 'status' && req.method === 'POST') {
        if ((ctx.user && ctx.user.role) === 'viewer') return send(res, 403, '<h1>403</h1>', {}, req, session)
        const body = await readBody(req)
        const wo = (tenant.collections.work_orders || []).find((x) => x.id === parts[3])
        if (wo) {
          const next = String(body.status || '')
          if (['planned', 'progress', 'done', 'cancelled'].includes(next)) wo.status = next
          const FCT = require('./lib/factory')
          FCT.applyWorkOrder(tenant, wo)
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
        }
        return redirect(res, '/t/' + slug + '/wo/' + parts[3], session, req)
      }
      if (parts[2] === 'wo' && parts[3] && req.method === 'GET') {
        const html = require('./lib/pages-factory').workOrderPage(ctx, parts[3])
        if (!html) return send(res, 404, 'not found', {}, req, session)
        return send(res, 200, html, {}, req, session)
      }
      if (parts[2] === 'product' && parts[3] && parts[4] === 'variants') {
        const VAR = require('./lib/variants')
        if (req.method === 'GET') {
          const html = VAR.variantsPage(ctx, parts[3], (flashOf(url) || {}).msg)
          if (!html) return send(res, 404, 'not found', {}, req, session)
          return send(res, 200, html, {}, req, session)
        }
        if (req.method === 'POST') {
          const body = await readBodyAny(req)
          const sub = parts[5] || ''
          const back = '/t/' + slug + '/product/' + parts[3] + '/variants'
          if (sub === 'generate') {
            const r = VAR.generate(tenant, parts[3], body.attribute_id, VAR.splitValues(body.values))
            provision.save(tenant)
            return redirect(res, back + '?flash=ok|' + encodeURIComponent('اتولد ' + r.created + ' متغير · ' + r.skipped + ' موجود بالفعل'), session, req)
          }
          if (sub === 'save') {
            VAR.saveVariant(tenant, body.variant_id, body)
            provision.save(tenant)
            return redirect(res, back + '?flash=ok|' + encodeURIComponent('تم حفظ المتغير'), session, req)
          }
          if (sub === 'delete') {
            VAR.deleteVariant(tenant, body.variant_id)
            provision.save(tenant)
            return redirect(res, back + '?flash=ok|' + encodeURIComponent('تم حذف المتغير'), session, req)
          }
          return redirect(res, back, session, req)
        }
      }
      if (parts[2] === 'product' && parts[3] && req.method === 'GET') {
        const html = PT.productPage(ctx, parts[3])
        if (!html) return send(res, 404, 'not found', {}, req, session)
        return send(res, 200, html, {}, req, session)
      }
      // accounting
      if (parts[2] === 'accounting') {
        if (parts.length === 3) return send(res, 200, T.accountingHome(ctx, flashOf(url)), {}, req, session)
        // ── chart of accounts: import, manual entry, archive
        if (parts[3] === 'charts') {
          const CH = require('./lib/pages-charts')
          const CI = require('./lib/chart-import')
          const platform = loadPlatform()
          if (!parts[4] && req.method === 'GET') {
            return send(res, 200, CH.chartsPage(Object.assign({}, ctx, { platform }), flashOf(url)), {}, req, session)
          }
          if (parts[4] === 'upload' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const file = body.file
            try {
              const table = CI.parseSheet(file)
              const mapping = CI.autoMap(table.headers)
              const id = CH.saveUpload({
                id: '',
                filename: (file && file.filename) || '',
                name: (body.name || '').trim() || (file && file.filename) || '',
                headers: table.headers,
                rows: table.rows,
                mapping,
              })
              return redirect(res, '/t/' + slug + '/accounting/charts/import?u=' + encodeURIComponent(id), session, req)
            } catch (e) {
              return redirect(res, '/t/' + slug + '/accounting/charts?flash=err|' + encodeURIComponent('الملف مش مقروء: ' + (e && e.message)), session, req)
            }
          }
          if (parts[4] === 'import' && req.method === 'GET') {
            const up = CH.loadUpload(url.searchParams.get('u') || '')
            return send(res, 200, CH.chartImportPage(ctx, up), {}, req, session)
          }
          if (parts[4] === 'import' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const up = CH.loadUpload(body.upload_id || '')
            if (!up) return redirect(res, '/t/' + slug + '/accounting/charts?flash=err|' + encodeURIComponent('الملف مش موجود'), session, req)
            const mapping = {}
            for (const f of CI.FIELDS) {
              const v = body['map_' + f.key]
              if (v) mapping[f.key] = v
            }
            up.mapping = mapping
            if (body.name) up.name = body.name
            CH.saveUpload(Object.assign({}, up, { id: up.id }))
            return send(res, 200, CH.chartImportPage(ctx, up, mapping), {}, req, session)
          }
          if (parts[4] === 'commit' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const up = CH.loadUpload(body.upload_id || '')
            if (!up) return redirect(res, '/t/' + slug + '/accounting/charts?flash=err|' + encodeURIComponent('الملف مش موجود'), session, req)
            const mapping = {}
            for (const f of CI.FIELDS) {
              const v = body['map_' + f.key]
              if (v) mapping[f.key] = v
            }
            const pre = CI.preview(tenant, up, mapping)
            const res1 = CI.commit(tenant, pre.items)
            const chart = CI.saveChart(platform, {
              name: (body.name || up.name || up.filename || 'شجرة مستوردة').trim(),
              source: 'import · ' + (up.filename || ''),
              tenantSlug: tenant.slug,
              items: pre.items,
            })
            savePlatform(platform)
            provision.save(tenant)
            const msg = 'تم الاستيراد: ' + res1.created.length + ' حساب جديد، ' + res1.updated.length + ' تحديث، ' + res1.skipped.length + ' متجاهل · اتخزنت في الأرشيف باسم «' + chart.name + '»'
            return redirect(res, '/t/' + slug + '/accounting/charts?flash=ok|' + encodeURIComponent(msg), session, req)
          }
          if (parts[4] === 'new') {
            if (req.method === 'GET') return send(res, 200, CH.newAccountPage(ctx), {}, req, session)
            const body = await readBodyAny(req)
            const code = String(body.code || '').trim()
            const name = String(body.name || '').trim()
            const type = String(body.type || 'asset').trim()
            const parentCode = String(body.parent || '').trim()
            const accounts = tenant.collections.accounts || []
            const err = []
            if (!code) err.push('الكود مطلوب')
            if (!name) err.push('الاسم مطلوب')
            if (accounts.some((a) => String(a.code).trim() === code)) err.push('الكود ' + code + ' مستخدم بالفعل')
            if (!CI.TYPES.includes(type)) err.push('نوع غير معروف')
            if (parentCode) {
              const parent = accounts.find((a) => String(a.code).trim() === parentCode)
              if (!parent) err.push('الحساب الأب مش موجود')
              else if (parent.type !== type) err.push('نوع الحساب لازم يطابق نوع الأب')
            }
            if (err.length) return send(res, 400, CH.newAccountPage(ctx, body, err.join(' · ')), {}, req, session)
            accounts.push({
              id: 'acc-' + code,
              code,
              ar: name,
              en: name,
              type,
              parentCode,
              reconcile: !!body.reconcile,
              currency: String(body.currency || '').trim(),
              imported: true,
            })
            if (parentCode) {
              const parent = accounts.find((a) => String(a.code).trim() === parentCode)
              if (parent) parent.group = true
            }
            tenant.collections.accounts = accounts
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/accounting/charts?flash=ok|' + encodeURIComponent('تم إنشاء الحساب ' + code + ' · ' + name), session, req)
          }
          if (parts[4] === 'load' && req.method === 'POST') {
            const body = await readBodyAny(req)
            const chart = CI.findChart(platform, body.chart_id || '')
            if (!chart) return redirect(res, '/t/' + slug + '/accounting/charts?flash=err|' + encodeURIComponent('الشجرة مش موجودة'), session, req)
            const r = CI.loadChartInto(tenant, chart)
            provision.save(tenant)
            return redirect(res, '/t/' + slug + '/accounting/charts?flash=ok|' + encodeURIComponent('تم تحميل «' + chart.name + '»: ' + r.created.length + ' حساب جديد، ' + r.updated.length + ' تحديث'), session, req)
          }
          if (parts[4] === 'delete' && req.method === 'POST') {
            const body = await readBodyAny(req)
            platform.charts = (platform.charts || []).filter((c) => c.id !== body.chart_id)
            savePlatform(platform)
            return redirect(res, '/t/' + slug + '/accounting/charts?flash=ok|' + encodeURIComponent('اتحذفت من الأرشيف'), session, req)
          }
        }
        // ── accounting reports: hub + trial balance / journal book / ledger
        if (parts[3] === 'reports') {
          const AR = require('./lib/accounting-reports')
          const q = {
            from: url.searchParams.get('from') || '',
            to: url.searchParams.get('to') || '',
            account: url.searchParams.get('account') || '',
          }
          if (!parts[4]) return send(res, 200, AR.hubPage(ctx, q), {}, req, session)
          if (parts[4] && parts[5] === 'export.xlsx') {
            const { rows, title } = AR.exportRowsFor(ctx, parts[4], q)
            const buf = XLSX.build(rows, { sheet: title })
            return send(res, 200, buf, {
              'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'Content-Disposition': 'attachment; filename="' + parts[4] + '.xlsx"; filename*=UTF-8\'\'' + encodeURIComponent(title + '.xlsx'),
            }, req, session)
          }
          if (parts[4] && parts[5] === 'print') return send(res, 200, AR.printHtml(ctx, parts[4], q), {}, req, session)
          if (parts[4] === 'tb') return send(res, 200, AR.tbPage(ctx, q), {}, req, session)
          if (parts[4] === 'journal') return send(res, 200, AR.journalBookPage(ctx, q), {}, req, session)
          if (parts[4] === 'ledger') return send(res, 200, AR.ledgerPage(ctx, q), {}, req, session)
        }
        if (parts[3] === 'accounts') return send(res, 200, T.accountsPage(ctx, url.searchParams.get('q') || ''), {}, req, session)
        if (parts[3] === 'journal') return send(res, 200, T.journalPage(ctx), {}, req, session)
        if (parts[3] === 'reports') return send(res, 200, T.reportsPage(ctx), {}, req, session)
      }
      // settings
      if (parts[2] === 'settings') {
        if (req.method === 'POST') {
          const body = await readBodyAny(req)
          if (body.name) tenant.name = String(body.name).trim()
          if (body.lang === 'ar' || body.lang === 'en') {
            tenant.lang = body.lang
            session.lang = body.lang
          }
          const st = TRD.settings(tenant)
          if (body.country) st.country = String(body.country).slice(0, 2).toUpperCase()
          if (body.taxRate !== undefined) st.taxRate = String(body.taxRate) === '' ? 0 : Number(body.taxRate)
          st.profile = 'manual'
          if (body.weekendDays !== undefined) {
            st.weekendDays = String(body.weekendDays)
              .split(/[,\s]+/)
              .filter((x) => x !== '')
              .map((x) => Number(x))
              .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
          }
          if (body.absenceBasis === 'working' || body.absenceBasis === 'calendar') st.absenceBasis = body.absenceBasis
          if (body.cur_code !== undefined) {
            const codes = [].concat(body.cur_code || [])
            const rates = [].concat(body.cur_rate || [])
            const baseIdx = Number([].concat(body.cur_base || [0])[0] || 0)
            const currencies = []
            codes.forEach((code, i) => {
              const c = String(code || '').trim().toUpperCase()
              if (!c) return
              if (currencies.some((x) => x.code === c)) return
              currencies.push({ code: c, rate: Number(rates[i] || 1) || 1, base: false })
            })
            if (!currencies.length) currencies.push({ code: tenant.currency || 'SAR', rate: 1, base: true })
            const bi = Math.min(baseIdx, currencies.length - 1)
            currencies.forEach((c, i) => (c.base = i === bi))
            currencies[bi].rate = 1
            st.currencies = currencies
            tenant.currency = currencies[bi].code
          } else if (body.currency) {
            // simple settings page: switch the base currency, keep the other currencies
            const code = String(body.currency).trim().toUpperCase()
            const list = st.currencies || []
            if (!list.some((c) => c.code === code)) list.push({ code, rate: 1, base: false })
            list.forEach((c) => {
              c.base = c.code === code
              if (c.base) c.rate = 1
            })
            st.currencies = list
            tenant.currency = code
          }
          const logo = body.logo
          if (logo && logo.data && logo.data.length) {
            const ok = /^image\/(png|jpeg|jpg|svg\+xml|webp)$/i.test(logo.mime || '')
            if (ok && logo.data.length <= 700 * 1024) {
              st.logo = { mime: logo.mime, data: logo.data.toString('base64') }
            }
          }
          if (body.remove_logo === '1') st.logo = null
          if (body.approverEmail !== undefined) st.approverEmail = String(body.approverEmail || '').trim()
          if (require('./lib/portal').ACTIVITIES.includes(tenant.activity) && body.clinic_open !== undefined) {
            const timeOk = (v, def) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : def)
            const closed = [].concat(body.closed_day === undefined ? [] : body.closed_day)
              .map((x) => Number(x))
              .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
            st.clinic = {
              open: timeOk(body.clinic_open, '09:00'),
              close: timeOk(body.clinic_close, '17:00'),
              slot: Math.min(240, Math.max(5, Math.round(Number(body.clinic_slot) || 30))),
              closedDays: closed,
            }
          }
          const prov = require('./lib/countries').getEInvoice(st.country)
          const evFields = {}
          for (const [key] of prov.fields) {
            const v = body['ev_' + key]
            if (v !== undefined && String(v).trim()) evFields[key] = String(v).trim()
          }
          const evOn = body.einvoice_enabled === '1' || body.einvoice_enabled === 'on'
          st.einvoice = {
            enabled: evOn,
            provider: prov.code,
            fields: evFields,
            status: evOn ? 'pending' : 'off',
            note: evOn ? 'provider_integration_not_available' : '',
          }
          recomputeDocs(tenant)
          rebuildJournal(tenant)
          provision.save(tenant)
          const pl = provision.ensurePlatform()
          const row = pl.tenants.find((x) => x.slug === slug)
          if (row) {
            row.name = tenant.name
            row.currency = tenant.currency
            require('./lib/store').savePlatform(pl)
          }
          return redirect(res, '/t/' + slug + '/settings?flash=ok|' + encodeURIComponent(tt(session.lang, 'saveDone')), session, req)
        }
        if (['trading', 'manufacturing'].includes(tenant.activity)) return send(res, 200, PT.settingsPage(ctx, flashOf(url)), {}, req, session)
        return send(res, 200, T.settingsPage(ctx, flashOf(url)), {}, req, session)
      }
      // users
      if (parts[2] === 'users') {
        if (req.method === 'POST') {
          const body = await readBody(req)
          if (body.name && body.email && body.password) {
            tenant.users.push({
              id: uid('usr'),
              name: String(body.name),
              email: String(body.email),
              role: body.role || 'viewer',
              passwordHash: hashPassword(body.password),
              createdAt: new Date().toISOString(),
            })
            provision.save(tenant)
          }
          return redirect(res, '/t/' + slug + '/users?flash=ok|' + encodeURIComponent(tt(lang, 'saveDone')), session, req)
        }
        return send(res, 200, T.usersPage(ctx, flashOf(url)), {}, req, session)
      }
      return send(res, 404, '<h1>404</h1>', {}, req, session)
    }

    send(res, 404, '<h1>404</h1>', {}, req, session)
  } catch (err) {
    console.error('[error]', req.method, pathname, err && err.stack ? err.stack : err)
    send(res, 500, '<h1>500</h1><pre>' + esc(err.message || '') + '</pre>', {}, req, session)
  }
})

// ── automation ticker: advances waits and idle-customer rules every 20 seconds
const { listTenantSlugs, loadTenant } = require('./lib/store')
let ticking = false
setInterval(() => {
  if (ticking) return
  ticking = true
  try {
    for (const s of listTenantSlugs()) {
      try {
        const t = loadTenant(s)
        if (!t || t.activity !== 'trading') continue
        if (AUT.tick(t)) provision.save(t)
      } catch (e) {
        console.error('[automation tick]', s, e && e.message)
      }
    }
  } finally {
    ticking = false
  }
}, Number(process.env.AUTOMATION_TICK_MS || 20000))

server.listen(PORT, HOST, () => {
  console.log('[takween] listening on ' + HOST + ':' + PORT)
})
