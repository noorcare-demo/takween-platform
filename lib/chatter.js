'use strict'
// Chatter: the running log of notes and tracked changes on a record, the way a
// document keeps its own conversation in Odoo.
const { uid } = require('./store')

const STATUS_LABEL = {
  draft: 'مسودة',
  pending: 'بانتظار الاعتماد',
  posted: 'مرحّلة',
  paid: 'مدفوعة',
  planned: 'مخطط',
  progress: 'قيد التنفيذ',
  done: 'منتهي',
  cancelled: 'ملغي',
  confirmed: 'مؤكد',
  booked: 'محجوز',
  open: 'مفتوحة',
}

function ensure(tenant) {
  if (!Array.isArray(tenant.collections.chatter)) {
    tenant.collections.chatter = []
    return true
  }
  return false
}

function push(tenant, model, resId, type, body, by) {
  if (!model || !resId || !body) return
  ensure(tenant)
  tenant.collections.chatter.unshift({
    id: uid('msg'),
    model,
    res_id: resId,
    type: type === 'note' ? 'note' : 'log',
    body,
    by: by || 'النظام',
    at: new Date().toISOString(),
  })
  if (tenant.collections.chatter.length > 4000) tenant.collections.chatter.length = 4000
}

function log(tenant, model, resId, body, by) {
  push(tenant, model, resId, 'log', body, by)
}

function note(tenant, model, resId, body, by) {
  push(tenant, model, resId, 'note', body, by)
}

function list(tenant, model, resId) {
  return (tenant.collections.chatter || []).filter((x) => x.model === model && x.res_id === resId)
}

function statusLabel(v) {
  return STATUS_LABEL[v] || v || ''
}

module.exports = { ensure, log, note, list, statusLabel }
