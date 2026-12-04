'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { tt, money } = require('./lib/i18n')
const { getIndustry, moduleOfEntity } = require('./lib/industries')
const { docTotals, rebuildJournal, today } = require('./lib/accounting')
const { verifyPassword, hashPassword, uid, loadPlatform } = require('./lib/store')
const provision = require('./lib/provision')
const P = require('./lib/pages-platform')
const T = require('./lib/pages-tenant')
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
        return send(res, 200, T.tenantDashboard(ctx), {}, req, session)
      }
      // module
      if (parts[2] === 'm' && parts[3]) {
        const mod = industry.modules.find((m) => m.key === parts[3])
        if (!mod) return send(res, 404, 'module not found', {}, req, session)
        return send(res, 200, T.modulePage(ctx, mod), {}, req, session)
      }
      // entities
      if (parts[2] === 'e' && parts[3]) {
        const entKey = parts[3]
        const ent = industry.entities[entKey]
        if (!ent) return send(res, 404, 'entity not found', {}, req, session)

        if (parts.length === 4 && req.method === 'GET') {
          return send(res, 200, T.entityPage(ctx, entKey, url.searchParams.get('q'), flashOf(url)), {}, req, session)
        }
        if (parts[4] === 'new' && req.method === 'GET') {
          return send(res, 200, T.entityForm(ctx, entKey, {}), {}, req, session)
        }
        if (parts[4] === 'save' && req.method === 'POST') {
          const body = await readBody(req)
          const coll = tenant.collections[entKey] || (tenant.collections[entKey] = [])
          let rec = body.id ? coll.find((r) => r.id === body.id) : null
          const isNew = !rec
          if (!rec) {
            rec = { id: uid('rec'), createdAt: new Date().toISOString() }
            coll.unshift(rec)
          }
          for (const f of ent.fields) {
            let v = body[f.key]
            if (v === undefined) v = ''
            if (f.type === 'number' || f.type === 'money') v = Number(v || 0)
            rec[f.key] = v
          }
          if (ent.doc) {
            const desc = [].concat(body.line_desc || [])
            const qty = [].concat(body.line_qty || [])
            const price = [].concat(body.line_price || [])
            rec.lines = desc
              .map((d, i) => ({ desc: d, qty: Number(qty[i] || 0), price: Number(price[i] || 0) }))
              .filter((l) => l.desc || l.qty || l.price)
            const tot = docTotals(rec, tenant.currency, ent.noTax)
            rec.subtotal = tot.subtotal
            rec.vat = tot.vat
            rec.total = tot.total
            if (isNew) {
              tenant.counters[entKey] = (tenant.counters[entKey] || 1000) + 1
              rec.number = (ent.numberPrefix || 'DOC') + '-' + tenant.counters[entKey]
            }
            if (!rec.date) rec.date = today()
            if (!rec.status) rec.status = 'draft'
          }
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + entKey + '?flash=ok|' + encodeURIComponent(tt(lang, 'saveDone')), session, req)
        }
        if (parts[4] && parts[5] === 'delete' && req.method === 'POST') {
          tenant.collections[entKey] = (tenant.collections[entKey] || []).filter((r) => r.id !== parts[4])
          rebuildJournal(tenant)
          provision.save(tenant)
          return redirect(res, '/t/' + slug + '/e/' + entKey + '?flash=ok|' + encodeURIComponent(tt(lang, 'deleteDone')), session, req)
        }
        if (parts.length === 5 && req.method === 'GET') {
          const rec = (tenant.collections[entKey] || []).find((r) => r.id === parts[4])
          if (!rec) return redirect(res, '/t/' + slug + '/e/' + entKey, session, req)
          return send(res, 200, T.entityForm(ctx, entKey, rec), {}, req, session)
        }
      }
      // accounting
      if (parts[2] === 'accounting') {
        if (parts.length === 3) return send(res, 200, T.accountingHome(ctx, flashOf(url)), {}, req, session)
        if (parts[3] === 'accounts') return send(res, 200, T.accountsPage(ctx), {}, req, session)
        if (parts[3] === 'journal') return send(res, 200, T.journalPage(ctx), {}, req, session)
        if (parts[3] === 'reports') return send(res, 200, T.reportsPage(ctx), {}, req, session)
      }
      // settings
      if (parts[2] === 'settings') {
        if (req.method === 'POST') {
          const body = await readBody(req)
          if (body.name) tenant.name = String(body.name).trim()
          if (body.currency) tenant.currency = body.currency
          if (body.lang === 'ar' || body.lang === 'en') {
            tenant.lang = body.lang
            session.lang = body.lang
          }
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

server.listen(PORT, HOST, () => {
  console.log('[takween] listening on ' + HOST + ':' + PORT)
})
