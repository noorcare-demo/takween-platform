'use strict'
// Tiny file-backed JSON store. No external dependencies.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data')
const TENANTS_DIR = path.join(DATA_DIR, 'tenants')

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true })
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return fallback
  }
}

function writeJson(file, obj) {
  ensureDir(path.dirname(file))
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj))
  fs.renameSync(tmp, file)
}

function platformFile() {
  return path.join(DATA_DIR, 'platform.json')
}

function loadPlatform() {
  return readJson(platformFile(), null)
}

function savePlatform(p) {
  writeJson(platformFile(), p)
}

function tenantFile(slug) {
  return path.join(TENANTS_DIR, slug + '.json')
}

function loadTenant(slug) {
  if (!/^[a-z0-9-]+$/.test(slug || '')) return null
  return readJson(tenantFile(slug), null)
}

function saveTenant(t) {
  writeJson(tenantFile(t.slug), t)
}

function listTenantSlugs() {
  try {
    return fs
      .readdirSync(TENANTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
  } catch (e) {
    return []
  }
}

function deleteTenantFile(slug) {
  try {
    fs.unlinkSync(tenantFile(slug))
  } catch (e) {}
}

function uid(prefix) {
  return (prefix || 'id') + '-' + crypto.randomBytes(6).toString('hex')
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(12).toString('hex')
  const h = crypto.scryptSync(String(pw), salt, 32).toString('hex')
  return salt + ':' + h
}

function verifyPassword(pw, stored) {
  if (!stored || stored.indexOf(':') < 0) return false
  const [salt, h] = stored.split(':')
  const cand = crypto.scryptSync(String(pw), salt, 32).toString('hex')
  const a = Buffer.from(cand, 'hex')
  const b = Buffer.from(h, 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function slugify(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base
}

module.exports = {
  DATA_DIR,
  TENANTS_DIR,
  readJson,
  writeJson,
  loadPlatform,
  savePlatform,
  loadTenant,
  saveTenant,
  listTenantSlugs,
  deleteTenantFile,
  uid,
  hashPassword,
  verifyPassword,
  slugify,
}
