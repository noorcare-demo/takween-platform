'use strict'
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
const { buildChart, docTotals, rebuildJournal } = require('./accounting')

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
        rec.lines = (row.lines || []).map((l) => ({ desc: l[0], qty: Number(l[1] || 0), price: Number(l[2] || 0) }))
        const tot = docTotals(rec, tenant.currency, ent.noTax)
        rec.subtotal = tot.subtotal
        rec.vat = tot.vat
        rec.total = tot.total
        if (!rec.status) rec.status = 'draft'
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
  tenant.counters = counters
  tenant.collections.accounts = buildChart(industry)
  tenant.collections.journal = []
  tenant.industryRef = industry
  rebuildJournal(tenant)
}

function createTenant(input) {
  const platform = loadPlatform()
  const industry = getIndustry(input.activity)
  if (!industry) throw new Error('unknown_activity')

  const slug = input.slug || uniqueSlug(platform, input.name, input.activity)
  const country = input.country || 'SA'
  const currency = input.currency || industry.currency || 'SAR'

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
        passwordHash: hashPassword(input.adminPassword || 'Demo@1234'),
        createdAt: now(),
      },
    ],
    modules: industry.modules.map((m) => m.key),
    provisionLog: [],
    dbName: 'db_' + slug.replace(/-/g, '_'),
  }

  tenant.demo = !!input.demo
  const withData = input.seedDemo !== false
  seedCollections(tenant, industry, withData)

  tenant.provisionLog = [
    { key: 'stepDb', ok: true, detail: tenant.dbName },
    { key: 'stepAdmin', ok: true, detail: input.adminEmail },
    { key: 'stepModules', ok: true, detail: industry.modules.length + ' / ' + Object.keys(industry.entities).length },
    { key: 'stepCoa', ok: true, detail: tenant.collections.accounts.length + '' },
    { key: 'stepSeed', ok: true, detail: withData ? countRecords(tenant) + '' : '0' },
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
    name: 'شركة الأفق للتجارة',
    activity: 'trading',
    country: 'SA',
    currency: 'SAR',
    plan: 'growth',
    adminName: 'سامي العتيبي',
    adminEmail: 'admin@alofoq.sa',
    adminPassword: 'Demo@1234',
    demo: true,
  },
  {
    slug: 'riyadh-plast',
    name: 'مصنع الرياض للبلاستيك',
    activity: 'manufacturing',
    country: 'SA',
    currency: 'SAR',
    plan: 'enterprise',
    adminName: 'فهد الدوسري',
    adminEmail: 'admin@riyadh-plast.sa',
    adminPassword: 'Demo@1234',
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
    adminPassword: 'Demo@1234',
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
    adminPassword: 'Demo@1234',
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
    adminPassword: 'Demo@1234',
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
