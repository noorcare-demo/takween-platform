'use strict'
const nodeCrypto = require('crypto')
// Tenant provisioning: one isolated data file, its own users, modules, chart and data.
const {
  loadPlatform,
  savePlatform,
  loadTenant,
  saveTenant,
  listTenantSlugs,
  uid,
  hashPassword,
  slugify,
} = require('./store')
const { getIndustry, entityList } = require('./industries')
const { buildChart, computeDoc, rebuildJournal, recomputeDocs } = require('./accounting')
const { getCountry } = require('./countries')
const { applyTransfer, applyReturnStock } = require('./trading')

function now() {
  return new Date().toISOString()
}

function uniqueSlug(platform, name, activity) {
  let base = slugify(name)
  if (!base || base.length < 2) base = activity + '-' + require('crypto').randomBytes(2).toString('hex')
  base = base.slice(0, 28)
  let slug = base
  let i = 1
  const taken = new Set(platform.tenants.map((t) => t.slug))
  while (taken.has(slug)) {
    i += 1
    slug = base + '-' + i
  }
  return slug
}

function seedCollections(tenant, industry, withData) {
  const cols = {}
  const counters = { journal: 1000 }
  const keys = Object.keys(industry.entities)

  for (const k of keys) cols[k] = []

  // pass 1 — create records
  for (const k of keys) {
    const ent = industry.entities[k]
    const rows = withData ? ent.seed || [] : []
    counters[k] = 1000
    for (const row of rows) {
      const rec = { id: uid('rec'), createdAt: now() }
      for (const f of ent.fields) {
        let v = row[f.key]
        if (v === undefined) {
          v = f.default != null ? f.default : f.type === 'number' || f.type === 'money' ? 0 : ''
        }
        rec[f.key] = v
      }
      if (ent.doc) {
        counters[k] += 1
        rec.number = (ent.numberPrefix || 'DOC') + '-' + counters[k]
        rec.__rawLines = row.lines || []
        rec.lines = []
        // service lines seeded with the document (transport, shipping, labour)
        if (Array.isArray(row.services)) rec.services = row.services.map((x) => Object.assign({}, x))
        if (row.extra) rec.__extra = Object.assign({}, row.extra)
        if (!rec.status) rec.status = 'draft'
        if (!rec.currency) rec.currency = tenant.currency
      }
      cols[k].push(rec)
    }
  }

  // pass 2 — resolve reference placeholders like '@0'
  for (const k of keys) {
    const ent = industry.entities[k]
    for (const rec of cols[k]) {
      for (const f of ent.fields) {
        if (f.type !== 'ref') continue
        const v = rec[f.key]
        if (typeof v === 'string' && v.startsWith('@')) {
          const idx = Number(v.slice(1))
          const target = cols[f.ref] || []
          rec[f.key] = target[idx] ? target[idx].id : ''
        }
      }
    }
  }

  tenant.collections = cols
  // pass 3 — build document lines (resolving item references), compute totals.
  // vouchers are computed first so invoice paid amounts can pick them up.
  const docKeys = keys.filter((k) => industry.entities[k].doc)
  docKeys.sort((a, b) => rank(a) - rank(b))
  function rank(k) {
    const jt = industry.entities[k].journalType
    return jt === 'receipt' || jt === 'payment' ? 0 : 1
  }
  for (const k of docKeys) {
    const ent = industry.entities[k]
    if (!ent.doc) continue
    const lf = (ent.lines && ent.lines.fields) || []
    for (const rec of cols[k]) {
      rec.lines = (rec.__rawLines || []).map((arr) => {
        const line = {}
        lf.forEach((f, i) => {
          let v = arr[i]
          if (f.type === 'ref' && typeof v === 'string' && v.startsWith('@')) {
            const idx = Number(v.slice(1))
            const target = cols[f.ref] || []
            v = target[idx] ? target[idx].id : ''
          }
          line[f.key] = f.type === 'number' || f.type === 'money' ? Number(v || 0) : v == null ? '' : v
        })
        return line
      })
      delete rec.__rawLines
      computeDoc(tenant, ent, rec)
    }
  }

  // seeded goods documents that carry service lines get their own additional-costs document
  // (EXTC for customers, EXTS for suppliers) with a number, due date and outstanding
  for (const [goodsKey, linkKey] of [['sales_invoices', 'extra_invoices'], ['purchase_bills', 'extra_bills']]) {
    const LENT = industry.entities[linkKey]
    if (!LENT || !cols[goodsKey]) continue
    cols[linkKey] = cols[linkKey] || []
    for (const rec of cols[goodsKey]) {
      const x = rec.__extra
      delete rec.__extra
      if (!x || !(rec.services || []).length) continue
      counters[linkKey] = (counters[linkKey] || 1000) + 1
      const doc = {
        id: uid('rec'),
        createdAt: now(),
        number: (LENT.numberPrefix || 'EXT') + '-' + counters[linkKey],
        partner_id: rec.partner_id,
        date: x.date || rec.date,
        due_date: x.due_date || '',
        currency: rec.currency || tenant.currency,
        status: x.status || 'posted',
        source_entity: goodsKey,
        source_id: rec.id,
        source_number: rec.number || '',
        lines: rec.services.map((sv) => ({ desc: sv.desc, qty: sv.qty, price: sv.price, account: sv.account || (goodsKey === 'purchase_bills' ? '5600' : '') })),
      }
      computeDoc(tenant, LENT, doc)
      cols[linkKey].push(doc)
      rec.extra_cost_id = doc.id
      rec.services = []
      computeDoc(tenant, industry.entities[goodsKey], rec)
    }
  }

  tenant.collections = cols
  tenant.counters = counters
  tenant.collections.accounts = buildChart(industry)
  tenant.collections.journal = []
  tenant.industryRef = industry

  // opening stock from the product card becomes a stock move in the first warehouse
  const wh0 = (cols.warehouses || [])[0]
  if (wh0) {
    for (const p of cols.products || []) {
      const q = Number(p.stock || 0)
      if (!q) continue
      ;(cols.stock_moves = cols.stock_moves || []).push({
        id: uid('mv'),
        product_id: p.id,
        warehouse_id: wh0.id,
        date: (cols.warehouses[0].createdAt || '2026-11-01').slice(0, 10),
        type: 'in',
        qty: q,
        value: Math.round(q * Number(p.cost || 0) * 100) / 100,
        ref: 'رصيد افتتاحي',
      })
    }
  }

  // apply seeded warehouse transfers to stock
  for (const tr of cols.transfers || []) {
    if (tr.status && tr.status !== 'draft') applyTransfer(tenant, tr)
  }
  // seeded returns move stock back in / out
  for (const r of cols.sales_returns || []) if (r.status && r.status !== 'draft') applyReturnStock(tenant, r, 'sales')
  for (const r of cols.purchase_returns || []) if (r.status && r.status !== 'draft') applyReturnStock(tenant, r, 'purchase')
  // seeded production orders consume components and receive finished goods
  const FCT = require('./factory')
  for (const wo of cols.work_orders || []) FCT.applyWorkOrder(tenant, wo)
  recomputeDocs(tenant)
  rebuildJournal(tenant)
}

function genPassword() {
  // avoid lookalike characters (l/1/I, O/0) so a password read off the screen can be typed back
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  let raw = ''
  for (let i = 0; i < 9; i++) raw += alphabet[nodeCrypto.randomInt(alphabet.length)]
  return 'Tk' + raw + '!7'
}

function createTenant(input) {
  const platform = loadPlatform()
  const industry = getIndustry(input.activity)
  if (!industry) throw new Error('unknown_activity')

  const slug = input.slug || uniqueSlug(platform, input.name, input.activity)
  const country = input.country || 'SA'
  const currency = input.currency || industry.currency || 'SAR'

  const demoPw = input.demo ? genPassword() : ''
  const adminPw = input.adminPassword || demoPw || genPassword()
  const tenant = {
    id: uid('tnt'),
    slug,
    name: input.name,
    activity: industry.key,
    country,
    currency,
    plan: input.plan || 'growth',
    lang: input.lang === 'en' ? 'en' : 'ar',
    status: 'active',
    createdAt: now(),
    adminEmail: input.adminEmail || '',
    brand: { nameAr: input.name, nameEn: input.name },
    users: [
      {
        id: uid('usr'),
        name: input.adminName || 'مدير النظام',
        email: input.adminEmail,
        role: 'admin',
        passwordHash: hashPassword(adminPw),
        createdAt: now(),
      },
    ],
    modules: industry.modules.map((m) => m.key),
    settings: {
      country: country,
      profile: 'manual',
      taxRate: input.taxRate != null ? Number(input.taxRate) : 0,
      weekendDays: [],
      absenceBasis: '',
      currencies: [
        { code: currency, rate: 1, base: true },
        { code: 'USD', rate: currency === 'USD' ? 1 : 3.75, base: currency === 'USD' },
      ],
      logo: null,
      clinic: require('./portal').ACTIVITIES.includes(industry.key)
        ? { open: '09:00', close: '17:00', slot: 30, closedDays: [5] }
        : undefined,
    },
    provisionLog: [],
    dbName: 'db_' + slug.replace(/-/g, '_'),
  }
  // demo tenants can ship a manager and an accountant so the roles are visible
  for (const u of input.extraUsers || []) {
    tenant.users.push({
      id: uid('usr'),
      name: u.name,
      email: u.email,
      role: u.role,
      passwordHash: hashPassword(u.password || 'Demo@1234'),
      createdAt: now(),
    })
  }

  tenant.demo = !!input.demo
  if (tenant.demo) tenant.demoPassword = adminPw
  const withData = input.seedDemo !== false
  seedCollections(tenant, industry, withData)
  if (withData && typeof industry.seedExtra === 'function') {
    try {
      industry.seedExtra(tenant)
    } catch (e) {
      console.error('[seedExtra]', e && e.message)
    }
  }
  if (industry.key === 'trading') {
    try {
      require('./alfalah-chart').applyChart(tenant)
    } catch (e) {
      console.error('[chart]', e && e.message)
    }
  }
  require('./portal').ensureCodes(tenant)

  tenant.provisionLog = [
    { key: 'stepDb', ok: true, detail: tenant.dbName },
    { key: 'stepAdmin', ok: true, detail: input.adminEmail },
    { key: 'stepModules', ok: true, modules: industry.modules.length, entities: Object.keys(industry.entities).length },
    { key: 'stepCoa', ok: true, accounts: tenant.collections.accounts.length },
    { key: 'stepSeed', ok: true, records: withData ? countRecords(tenant) : 0 },
  ]

  saveTenant(tenant)
  platform.tenants.push({
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    activity: tenant.activity,
    country: tenant.country,
    currency: tenant.currency,
    plan: tenant.plan,
    status: 'active',
    createdAt: tenant.createdAt,
    adminEmail: tenant.adminEmail,
  })
  platform.audit = platform.audit || []
  platform.audit.unshift({ at: now(), event: 'tenant.created', slug: tenant.slug })
  savePlatform(platform)
  return tenant
}

function countRecords(tenant) {
  let n = 0
  for (const k of Object.keys(tenant.collections || {})) {
    if (k === 'accounts' || k === 'journal') continue
    n += (tenant.collections[k] || []).length
  }
  return n
}

// Keep the tenant chart in step with the activity: add new accounts, retire 1250
// (customer wallets moved to 2300 advances), and give wallet movements a cash box.
function ensureChart(tenant) {
  if (!tenant || !tenant.industryRef || !tenant.collections) return false
  let changed = false
  const accs = tenant.collections.accounts || (tenant.collections.accounts = [])
  for (const a of tenant.industryRef.accounts || []) {
    if (!accs.some((x) => x.code === a.code)) {
      accs.push(Object.assign({}, a))
      changed = true
    }
  }
  const kept = accs.filter((x) => x.code !== '1250')
  if (kept.length !== accs.length) {
    tenant.collections.accounts = kept
    changed = true
  }
  for (const w of tenant.collections.wallet_txns || []) {
    if (!w.method) {
      w.method = 'cash'
      changed = true
    }
  }
  return changed
}

// Bring an older factory tenant onto the current shape: raw materials used to be
// a separate list, they are products now, and orders gained a work centre,
// stores, scrap and by-product columns.
function migrateActivity(tenant) {
  if (!tenant || !tenant.collections) return false
  if (tenant.activity !== 'manufacturing') return false
  const c = tenant.collections
  let changed = false
  if (Array.isArray(c.materials)) {
    c.products = c.products || []
    for (const m of c.materials) {
      if (!c.products.some((p) => p.id === m.id)) {
        c.products.push(Object.assign({}, m, { kind: 'raw', price: m.price || 0, sell_by_carton: 'no' }))
      }
    }
    for (const b of c.boms || []) {
      if (b.material_id !== undefined && !b.component_id) {
        b.component_id = b.material_id
        delete b.material_id
      }
    }
    delete c.materials
    changed = true
  }
  for (const wo of c.work_orders || []) {
    if (wo.hours === undefined) {
      wo.hours = 0
      changed = true
    }
    if (wo.warehouse_id === undefined) {
      const whs = c.warehouses || []
      wo.warehouse_id = (whs[0] || {}).id || ''
      wo.fg_warehouse_id = (whs[1] || whs[0] || {}).id || ''
      changed = true
    }
  }
  for (const p of c.products || []) {
    if (!p.kind) {
      p.kind = 'finished'
      changed = true
    }
  }
  return changed
}

function attach(tenant) {
  if (!tenant) return null
  tenant.industryRef = getIndustry(tenant.activity)
  return tenant
}

function getTenant(slug) {
  return attach(loadTenant(slug))
}

function save(tenant) {
  const copy = Object.assign({}, tenant)
  delete copy.industryRef
  saveTenant(copy)
}

function setStatus(slug, status) {
  const platform = loadPlatform()
  const t = platform.tenants.find((x) => x.slug === slug)
  if (!t) return false
  t.status = status
  savePlatform(platform)
  const tenant = loadTenant(slug)
  if (tenant) {
    tenant.status = status
    saveTenant(tenant)
  }
  return true
}

function removeTenant(slug) {
  const platform = loadPlatform()
  platform.tenants = platform.tenants.filter((x) => x.slug !== slug)
  savePlatform(platform)
  const { deleteTenantFile } = require('./store')
  deleteTenantFile(slug)
}

const DEMO_TENANTS = [
  {
    slug: 'alofoq',
    taxRate: 15,
    name: 'شركة الأفق للتجارة',
    activity: 'trading',
    country: 'SA',
    currency: 'SAR',
    plan: 'growth',
    adminName: 'سامي العتيبي',
    adminEmail: 'admin@alofoq.sa',
    extraUsers: [
      { name: 'هدى الشمري', email: 'manager@alofoq.sa', role: 'manager' },
      { name: 'خالد العمري', email: 'accountant@alofoq.sa', role: 'accountant' },
    ],
    demo: true,
  },
  {
    slug: 'riyadh-plast',
    taxRate: 15,
    name: 'مصنع الرياض للبلاستيك',
    activity: 'manufacturing',
    country: 'SA',
    currency: 'SAR',
    plan: 'enterprise',
    adminName: 'فهد الدوسري',
    adminEmail: 'admin@riyadh-plast.sa',
    demo: true,
  },
  {
    slug: 'shifa',
    name: 'عيادات الشفاء',
    activity: 'clinic',
    country: 'SA',
    currency: 'SAR',
    plan: 'growth',
    adminName: 'د. مها الزهراني',
    adminEmail: 'admin@shifa.sa',
    demo: true,
  },
  {
    slug: 'albinaa',
    name: 'مؤسسة البناء الحديث',
    activity: 'contracting',
    country: 'SA',
    currency: 'SAR',
    plan: 'enterprise',
    adminName: 'م. عبدالعزيز الشهري',
    adminEmail: 'admin@albinaa.sa',
    demo: true,
  },
  {
    slug: 'nabd',
    name: 'شركة نبض للتسويق',
    activity: 'crm',
    country: 'SA',
    currency: 'SAR',
    plan: 'growth',
    adminName: 'منى عبد الرحمن',
    adminEmail: 'admin@nabd.sa',
    extraUsers: [
      { name: 'سامي العتيبي', email: 'sami@nabd.sa', role: 'sales' },
      { name: 'هدى الشمري', email: 'huda@nabd.sa', role: 'manager' },
    ],
    demo: true,
  },
  {
    slug: 'thawq',
    name: 'مطعم بيت الذوق',
    activity: 'restaurant',
    country: 'SA',
    currency: 'SAR',
    plan: 'starter',
    adminName: 'ريم القحطاني',
    adminEmail: 'admin@thawq.sa',
    demo: true,
  },
]

function ensurePlatform() {
  let platform = loadPlatform()
  if (!platform) {
    platform = {
      brand: { nameAr: 'تكوين', nameEn: 'Takween' },
      staff: [
        {
          id: uid('usr'),
          name: 'مدير المنصة',
          email: 'admin@takween.io',
          role: 'owner',
          passwordHash: hashPassword('Admin@1234'),
          createdAt: now(),
        },
      ],
      tenants: [],
      audit: [],
    }
    savePlatform(platform)
  }
  // demo tenants (idempotent — re-created after a redeploy wipes the disk)
  const existing = new Set(listTenantSlugs())
  for (const d of DEMO_TENANTS) {
    if (existing.has(d.slug)) continue
    createTenant(Object.assign({ seedDemo: true, lang: 'ar' }, d))
  }
  return loadPlatform()
}

module.exports = {
  ensureChart,
  migrateActivity,
  genPassword,
  createTenant,
  getTenant,
  save,
  setStatus,
  removeTenant,
  ensurePlatform,
  attach,
  countRecords,
  DEMO_TENANTS,
}
