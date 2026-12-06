'use strict'
// Activity registry. Adding an activity = adding a config file here.
const list = [
  require('./trading'),
  require('./manufacturing'),
  require('./clinic'),
  require('./contracting'),
  require('./restaurant'),
  require('./singleclinic'),
  require('./crm'),
]

const byKey = {}
for (const a of list) byKey[a.key] = a

function getIndustry(key) {
  return byKey[key] || null
}

function entityOf(industry, key) {
  return (industry && industry.entities && industry.entities[key]) || null
}

// Flat list of every entity of an activity, in module order.
function entityList(industry) {
  const out = []
  const seen = new Set()
  for (const m of industry.modules) {
    for (const k of m.entities || []) {
      if (seen.has(k)) continue
      const e = industry.entities[k]
      if (!e) continue
      seen.add(k)
      out.push(Object.assign({ key: k, module: m.key }, e))
    }
  }
  return out
}

function moduleOfEntity(industry, key) {
  for (const m of industry.modules) {
    if ((m.entities || []).includes(key)) return m
  }
  return null
}

module.exports = { INDUSTRIES: list, getIndustry, entityOf, entityList, moduleOfEntity }
