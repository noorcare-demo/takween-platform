'use strict'
// Chart of accounts import: CSV or XLSX sheet -> column mapping -> preview -> commit,
// plus a library of saved charts that can be loaded into any tenant in one action.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense']
const TYPE_WORDS = {
  asset: ['asset', 'أصول', 'اصل', 'أصل', 'اصول', 'مدين'],
  liability: ['liability', 'التزام', 'التزامات', 'خصوم', 'دائن'],
  equity: ['equity', 'حقوق ملكية', 'حق ملكية', 'رأس مال'],
  revenue: ['revenue', 'income', 'إيراد', 'ايراد', 'إيرادات', 'مبيعات'],
  expense: ['expense', 'مصروف', 'مصروفات', 'تكلفة'],
}

// ── CSV ───────────────────────────────────────────────────────────────
function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (ch !== '\r') cell += ch
  }
  if (cell.length || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return tableFromRows(rows)
}

function tableFromRows(rows) {
  const body = rows.filter((r) => r.some((c) => String(c || '').trim() !== ''))
  if (!body.length) return { headers: [], rows: [] }
  const headers = body[0].map((h, i) => String(h || '').trim() || 'عمود ' + (i + 1))
  const out = body.slice(1).map((r) => {
    const o = {}
    headers.forEach((h, i) => (o[h] = String(r[i] == null ? '' : r[i]).trim()))
    return o
  })
  return { headers, rows: out }
}

// ── XLSX (first worksheet, values only) ───────────────────────────────
function unzip(buf) {
  const files = {}
  let i = buf.length - 22
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--
  if (i < 0) throw new Error('not a zip')
  const count = buf.readUInt16LE(i + 10)
  let off = buf.readUInt32LE(i + 16)
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break
    const method = buf.readUInt16LE(off + 10)
    const compSize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOff = buf.readUInt32LE(off + 42)
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8')
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const dataStart = localOff + 30 + lNameLen + lExtraLen
    const raw = buf.slice(dataStart, dataStart + compSize)
    try {
      files[name] = method === 0 ? raw : zlib.inflateRawSync(raw)
    } catch (e) {
      files[name] = Buffer.alloc(0)
    }
    off += 46 + nameLen + extraLen + commentLen
  }
  return files
}

function xmlText(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')
}

function colIndex(ref) {
  const letters = String(ref || '').replace(/[^A-Z]/g, '')
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return Math.max(0, n - 1)
}

function parseXlsx(buf) {
  const files = unzip(buf)
  const shared = []
  const ss = files['xl/sharedStrings.xml']
  if (ss) {
    const text = ss.toString('utf8')
    const items = text.match(/<si[\s\S]*?<\/si>/g) || []
    for (const item of items) {
      const parts = item.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []
      shared.push(parts.map((p) => xmlText(p.replace(/<[^>]+>/g, ''))).join(''))
    }
  }
  const sheetName = Object.keys(files).find((n) => /^xl\/worksheets\/sheet1\.xml$/.test(n)) || Object.keys(files).find((n) => /^xl\/worksheets\//.test(n))
  if (!sheetName) throw new Error('no worksheet')
  const sheet = files[sheetName].toString('utf8')
  const rows = []
  const rowMatches = sheet.match(/<row[\s\S]*?<\/row>/g) || []
  for (const r of rowMatches) {
    const cells = []
    const cellMatches = r.match(/<c[^>]*\/>|<c[^>]*>[\s\S]*?<\/c>/g) || []
    for (const c of cellMatches) {
      const ref = /r="([A-Z]+\d+)"/.exec(c)
      const t = /t="([^"]+)"/.exec(c)
      const idx = ref ? colIndex(ref[1]) : cells.length
      let value = ''
      if (t && t[1] === 'inlineStr') {
        const m = /<t[^>]*>([\s\S]*?)<\/t>/.exec(c)
        value = m ? xmlText(m[1]) : ''
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(c)
        if (v) value = t && t[1] === 's' ? shared[Number(v[1])] || '' : xmlText(v[1])
      }
      while (cells.length < idx) cells.push('')
      cells[idx] = value
    }
    rows.push(cells)
  }
  return tableFromRows(rows)
}

function parseSheet(file) {
  if (!file || !file.data || !file.data.length) throw new Error('empty file')
  const name = String(file.filename || '').toLowerCase()
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return parseXlsx(file.data)
  return parseCsv(file.data.toString('utf8'))
}

// ── mapping + preview ─────────────────────────────────────────────────
const FIELDS = [
  { key: 'code', ar: 'الكود', en: 'Code', required: true },
  { key: 'name', ar: 'الاسم', en: 'Name', required: true },
  { key: 'type', ar: 'النوع', en: 'Type' },
  { key: 'parent', ar: 'الحساب الأب', en: 'Parent' },
  { key: 'reconcile', ar: 'قابل للتسوية', en: 'Allow reconciliation' },
  { key: 'currency', ar: 'العملة', en: 'Currency' },
]

function autoMap(headers) {
  const m = {}
  const norm = (h) => String(h || '').toLowerCase().replace(/[\s_\-.]/g, '')
  const hints = {
    code: ['code', 'accountcode', 'الكود', 'كود', 'رقمالحساب', 'رقم'],
    name: ['name', 'accountname', 'الاسم', 'اسمالحساب', 'بيان', 'البيان'],
    type: ['type', 'accounttype', 'النوع', 'نوعالحساب'],
    parent: ['parent', 'parentcode', 'الأب', 'الاب', 'الحسابالأب', 'حسابالأب'],
    reconcile: ['reconcile', 'allowreconciliation', 'التسوية', 'قابلللتسوية'],
    currency: ['currency', 'العملة', 'عملة'],
  }
  for (const f of FIELDS) {
    const hit = headers.find((h) => hints[f.key].includes(norm(h)))
    if (hit) m[f.key] = hit
  }
  return m
}

function normType(value) {
  const v = String(value || '').trim().toLowerCase()
  if (!v) return ''
  if (TYPES.includes(v)) return v
  for (const t of TYPES) {
    if (TYPE_WORDS[t].some((w) => v.includes(w))) return t
  }
  return ''
}

function preview(tenant, table, mapping) {
  const accounts = tenant.collections.accounts || []
  const byCode = new Map(accounts.map((a) => [String(a.code || '').trim(), a]))
  const seen = new Map()
  const items = table.rows.map((row, i) => {
    const code = String(row[mapping.code] || '').trim()
    const name = String(row[mapping.name] || '').trim()
    const typeRaw = mapping.type ? row[mapping.type] : ''
    const type = normType(typeRaw) || 'asset'
    const parentCode = mapping.parent ? String(row[mapping.parent] || '').trim() : ''
    const reconcile = mapping.reconcile ? /^(1|true|yes|نعم|نعم)$/i.test(String(row[mapping.reconcile] || '').trim()) : false
    const currency = mapping.currency ? String(row[mapping.currency] || '').trim() : ''
    const item = { line: i + 2, code, name, type, typeRaw, parentCode, reconcile, currency, action: 'create', reason: '' }
    if (!code) {
      item.action = 'skip'
      item.reason = 'no_code'
    } else if (!name) {
      item.action = 'skip'
      item.reason = 'no_name'
    } else if (seen.has(code)) {
      item.action = 'skip'
      item.reason = 'duplicate_in_file'
    } else if (byCode.has(code)) {
      item.action = 'update'
      item.reason = 'exists'
      item.existingId = byCode.get(code).id
    }
    if (mapping.type && typeRaw && !normType(typeRaw)) {
      item.action = 'skip'
      item.reason = 'bad_type'
    }
    seen.set(code, true)
    return item
  })
  const counts = { create: 0, update: 0, skip: 0 }
  for (const it of items) counts[it.action] += 1
  return { items, counts }
}

function commit(tenant, items) {
  const accounts = tenant.collections.accounts || []
  const byCode = new Map(accounts.map((a) => [String(a.code || '').trim(), a]))
  const created = []
  const updated = []
  const skipped = []
  for (const it of items) {
    if (it.action === 'skip') {
      skipped.push(it)
      continue
    }
    if (it.action === 'update') {
      const acc = byCode.get(it.code)
      if (acc) {
        acc.ar = it.name
        acc.en = it.name
        acc.type = it.type
        updated.push(it.code)
      } else skipped.push(it)
      continue
    }
    const acc = {
      id: 'acc-' + it.code,
      code: it.code,
      ar: it.name,
      en: it.name,
      type: it.type,
      reconcile: !!it.reconcile,
      currency: it.currency || '',
      parentCode: it.parentCode || '',
      imported: true,
    }
    accounts.push(acc)
    byCode.set(it.code, acc)
    created.push(it.code)
  }
  // a parent that has children is a group (non-postable), like Odoo
  const codes = new Set(accounts.map((a) => a.code))
  for (const acc of accounts) {
    if (acc.parentCode) {
      const parent = byCode.get(acc.parentCode)
      if (parent) parent.group = true
    }
    if (!codes.has(acc.code)) acc.group = false
  }
  tenant.collections.accounts = accounts
  return { created, updated, skipped }
}

// ── saved charts (platform level) ─────────────────────────────────────
function listCharts(platform) {
  return (platform.charts || []).slice().reverse()
}

function saveChart(platform, chart) {
  platform.charts = platform.charts || []
  const rec = Object.assign(
    {
      id: 'cht-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString(),
    },
    chart
  )
  platform.charts.push(rec)
  return rec
}

function findChart(platform, id) {
  return (platform.charts || []).find((c) => c.id === id)
}

function loadChartInto(tenant, chart) {
  const items = (chart.items || []).map((it) => Object.assign({}, it, { action: it.action === 'skip' ? 'skip' : 'create' }))
  return commit(tenant, items)
}

module.exports = { parseSheet, parseCsv, parseXlsx, autoMap, preview, commit, listCharts, saveChart, findChart, loadChartInto, FIELDS, TYPES, normType }
