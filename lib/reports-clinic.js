'use strict'
// Clinic reports. Same shape as the trading reports so one renderer serves all.
const { r2 } = require('./accounting')
const { baseCurrency } = require('./trading')

const TYPES = [
  { key: 'collections', ar: 'التحصيل اليومي', en: 'Daily collections' },
  { key: 'visits', ar: 'الزيارات', en: 'Visits' },
  { key: 'doctor_productivity', ar: 'إنتاجية الأطباء', en: 'Doctor productivity' },
  { key: 'appointments', ar: 'المواعيد حسب الحالة', en: 'Appointments by status' },
  { key: 'insurance_claims', ar: 'مطالبات التأمين', en: 'Insurance claims' },
  { key: 'patient_balances', ar: 'أرصدة المرضى', en: 'Patient balances' },
  { key: 'pharmacy_stock', ar: 'مخزون الصيدلية', en: 'Pharmacy stock' },
  { key: 'dispensing', ar: 'سجل صرف الأدوية', en: 'Dispensing register' },
  { key: 'services_revenue', ar: 'إيراد الخدمات', en: 'Service revenue' },
]

function inRange(d, from, to) {
  const day = String(d || '').slice(0, 10)
  if (from && day < from) return false
  if (to && day > to) return false
  return true
}

function nameOf(list, id) {
  const r = (list || []).find((x) => x.id === id)
  return r ? r.name || r.number || '' : ''
}

function build(tenant, type, params) {
  const p = params || {}
  const c = tenant.collections
  const cur = baseCurrency(tenant)
  const patients = c.patients || []
  const doctors = c.doctors || []
  const services = c.services || []
  const insurers = c.insurers || []
  const invoices = (c.invoices || []).filter((d) => d.status !== 'draft' && inRange(d.date, p.from, p.to))
  const payments = (c.payments || []).filter((d) => d.status !== 'draft' && inRange(d.date, p.from, p.to))

  if (type === 'collections') {
    const rows = payments.map((d) => ({
      date: d.date,
      doc: d.number,
      patient: nameOf(patients, d.partner_id),
      method: d.method === 'cash' ? 'نقدي' : d.method === 'card' ? 'شبكة' : 'تحويل',
      amount: Number(d.base_total || d.total || 0),
    }))
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      title: { ar: 'التحصيل اليومي', en: 'Daily collections' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['doc', 'السند', 'Receipt'],
        ['patient', 'المريض', 'Patient'],
        ['method', 'طريقة الدفع', 'Method'],
        ['amount', 'المبلغ', 'Amount', 'num'],
      ],
      rows,
      totals: { amount: r2(rows.reduce((s, r) => s + r.amount, 0)) },
    }
  }

  if (type === 'visits') {
    const visits = (c.patient_visits || []).filter((v) => inRange(v.date, p.from, p.to))
    const rows = visits.map((v) => ({
      date: v.date,
      patient: nameOf(patients, v.patient_id),
      doctor: nameOf(doctors, v.doctor_id),
      complaint: v.complaint || '',
      diagnosis: v.diagnosis || '',
      bp: v.bp || '',
      temp: v.temp || '',
    }))
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      title: { ar: 'الزيارات', en: 'Visits' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['patient', 'المريض', 'Patient'],
        ['doctor', 'الطبيب', 'Doctor'],
        ['complaint', 'الشكوى', 'Complaint'],
        ['diagnosis', 'التشخيص', 'Diagnosis'],
        ['bp', 'الضغط', 'BP'],
        ['temp', 'الحرارة', 'Temp'],
      ],
      rows,
      totals: {},
    }
  }

  if (type === 'doctor_productivity') {
    const map = {}
    for (const d of invoices) {
      for (const l of d.lines || []) {
        const svc = services.find((s) => s.id === l.service_id)
        if (!svc) continue
        const doc = doctors.find((x) => x.id === (d.doctor_id || '')) || null
        const key = (svc.doctor_share_pct ? 'svc' : 'none') + ':' + (doc ? doc.id : '—')
        void key
      }
    }
    // productivity from visits joined to invoice lines by doctor of the visit day
    const rows = doctors.map((doc) => {
      const visits = (c.patient_visits || []).filter((v) => v.doctor_id === doc.id && inRange(v.date, p.from, p.to))
      let revenue = 0
      let share = 0
      for (const v of visits) {
        for (const inv of invoices.filter((i) => i.partner_id === v.patient_id && i.date === v.date)) {
          for (const l of inv.lines || []) {
            const svc = services.find((s) => s.id === l.service_id)
            if (!svc) continue
            const net = Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)
            revenue += net
            share += net * (Number(svc.doctor_share_pct || doc.share_pct || 0) / 100)
          }
        }
      }
      return {
        doctor: doc.name,
        specialty: doc.specialty || '',
        visits: visits.length,
        revenue: r2(revenue),
        share: r2(share),
      }
    })
    rows.sort((a, b) => b.revenue - a.revenue)
    return {
      title: { ar: 'إنتاجية الأطباء', en: 'Doctor productivity' },
      columns: [
        ['doctor', 'الطبيب', 'Doctor'],
        ['specialty', 'التخصص', 'Specialty'],
        ['visits', 'عدد الزيارات', 'Visits', 'num'],
        ['revenue', 'الإيراد', 'Revenue', 'num'],
        ['share', 'نصيب الطبيب', 'Doctor share', 'num'],
      ],
      rows,
      totals: {
        visits: rows.reduce((s, r) => s + r.visits, 0),
        revenue: r2(rows.reduce((s, r) => s + r.revenue, 0)),
        share: r2(rows.reduce((s, r) => s + r.share, 0)),
      },
    }
  }

  if (type === 'appointments') {
    const list = (c.appointments || []).filter((a) => inRange(a.date, p.from, p.to))
    const labels = {
      booked: 'محجوز',
      confirmed: 'مؤكد',
      waiting: 'في الانتظار',
      in_progress: 'داخل العيادة',
      completed: 'منتهي',
      cancelled: 'ملغي',
      no_show: 'لم يحضر',
    }
    const map = {}
    for (const a of list) {
      const k = a.status || 'booked'
      map[k] = (map[k] || 0) + 1
    }
    const rows = Object.keys(map).map((k) => ({ status: labels[k] || k, count: map[k] }))
    return {
      title: { ar: 'المواعيد حسب الحالة', en: 'Appointments by status' },
      columns: [
        ['status', 'الحالة', 'Status'],
        ['count', 'العدد', 'Count', 'num'],
      ],
      rows,
      totals: { count: rows.reduce((s, r) => s + r.count, 0) },
    }
  }

  if (type === 'insurance_claims') {
    const approvals = (c.insurance_approvals || []).filter((a) => inRange(a.date, p.from, p.to))
    const rows = approvals.map((a) => ({
      date: a.date,
      patient: nameOf(patients, a.patient_id),
      insurer: nameOf(insurers, a.insurer_id),
      service: nameOf(services, a.service_id),
      approval_no: a.approval_no || '',
      amount: Number(a.approved_amount || 0),
      status: { requested: 'مطلوب', approved: 'معتمد', rejected: 'مرفوض', used: 'مستخدم' }[a.status] || a.status || '',
    }))
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      title: { ar: 'مطالبات التأمين', en: 'Insurance claims' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['patient', 'المريض', 'Patient'],
        ['insurer', 'الشركة', 'Insurer'],
        ['service', 'الخدمة', 'Service'],
        ['approval_no', 'رقم الموافقة', 'Approval no.'],
        ['amount', 'المبلغ', 'Amount', 'num'],
        ['status', 'الحالة', 'Status'],
      ],
      rows,
      totals: { amount: r2(rows.reduce((s, r) => s + r.amount, 0)) },
    }
  }

  if (type === 'patient_balances') {
    const rows = patients
      .map((pt) => {
        const mine = (c.invoices || []).filter((d) => d.partner_id === pt.id && d.status !== 'draft')
        const total = mine.reduce((s, d) => s + Number(d.base_total || 0), 0)
        const paid = mine.reduce((s, d) => s + Number(d.paid_total || 0), 0)
        return { patient: pt.name, file_no: pt.file_no || '', invoices: mine.length, total: r2(total), paid: r2(paid), remaining: r2(total - paid) }
      })
      .filter((r) => r.total > 0)
    rows.sort((a, b) => b.remaining - a.remaining)
    return {
      title: { ar: 'أرصدة المرضى', en: 'Patient balances' },
      columns: [
        ['patient', 'المريض', 'Patient'],
        ['file_no', 'رقم الملف', 'File no.'],
        ['invoices', 'الفواتير', 'Invoices', 'num'],
        ['total', 'الإجمالي', 'Total', 'num'],
        ['paid', 'المدفوع', 'Paid', 'num'],
        ['remaining', 'المتبقي', 'Remaining', 'num'],
      ],
      rows,
      totals: {
        total: r2(rows.reduce((s, r) => s + r.total, 0)),
        paid: r2(rows.reduce((s, r) => s + r.paid, 0)),
        remaining: r2(rows.reduce((s, r) => s + r.remaining, 0)),
      },
    }
  }

  if (type === 'pharmacy_stock') {
    const rows = (c.medicines || []).map((m) => ({
      item: m.name,
      form: m.form || '',
      stock: Number(m.stock || 0),
      cost: Number(m.cost || 0),
      value: r2(Number(m.stock || 0) * Number(m.cost || 0)),
      price: Number(m.price || 0),
      expiry: m.expiry || '',
    }))
    rows.sort((a, b) => b.value - a.value)
    return {
      title: { ar: 'مخزون الصيدلية', en: 'Pharmacy stock' },
      columns: [
        ['item', 'الصنف', 'Item'],
        ['form', 'الشكل', 'Form'],
        ['stock', 'الرصيد', 'Stock', 'num'],
        ['cost', 'التكلفة', 'Cost', 'num'],
        ['value', 'القيمة', 'Value', 'num'],
        ['price', 'سعر البيع', 'Price', 'num'],
        ['expiry', 'الانتهاء', 'Expiry'],
      ],
      rows,
      totals: {
        stock: rows.reduce((s, r) => s + r.stock, 0),
        value: r2(rows.reduce((s, r) => s + r.value, 0)),
      },
    }
  }

  if (type === 'dispensing') {
    const docs = (c.dispenses || []).filter((d) => d.status !== 'draft' && inRange(d.date, p.from, p.to))
    const rows = []
    for (const d of docs) {
      for (const l of d.lines || []) {
        rows.push({
          date: d.date,
          doc: d.number,
          patient: nameOf(patients, d.patient_id),
          doctor: nameOf(doctors, d.doctor_id),
          item: nameOf(c.medicines, l.item_id),
          dose: l.desc || '',
          qty: Number(l.qty || 0),
          price: Number(l.price || 0),
          value: r2(Number(l.qty || 0) * Number(l.price || 0)),
        })
      }
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      title: { ar: 'سجل صرف الأدوية', en: 'Dispensing register' },
      columns: [
        ['date', 'التاريخ', 'Date'],
        ['doc', 'السند', 'Document'],
        ['patient', 'المريض', 'Patient'],
        ['doctor', 'الطبيب', 'Doctor'],
        ['item', 'الصنف', 'Item'],
        ['dose', 'الجرعة', 'Dose'],
        ['qty', 'الكمية', 'Qty', 'num'],
        ['value', 'القيمة', 'Value', 'num'],
      ],
      rows,
      totals: { qty: rows.reduce((s, r) => s + r.qty, 0), value: r2(rows.reduce((s, r) => s + r.value, 0)) },
    }
  }

  if (type === 'services_revenue') {
    const map = {}
    for (const d of invoices) {
      for (const l of d.lines || []) {
        const key = l.service_id || l.desc || '—'
        if (!map[key]) map[key] = { service: nameOf(services, l.service_id) || l.desc || '—', qty: 0, revenue: 0 }
        const net = Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100)
        map[key].qty = r2(map[key].qty + Number(l.qty || 0))
        map[key].revenue = r2(map[key].revenue + net)
      }
    }
    const rows = Object.values(map).sort((a, b) => b.revenue - a.revenue)
    return {
      title: { ar: 'إيراد الخدمات', en: 'Service revenue' },
      columns: [
        ['service', 'الخدمة', 'Service'],
        ['qty', 'العدد', 'Qty', 'num'],
        ['revenue', 'الإيراد', 'Revenue', 'num'],
      ],
      rows,
      totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), revenue: r2(rows.reduce((s, r) => s + r.revenue, 0)) },
      note: { ar: 'العملة: ' + cur, en: 'Currency: ' + cur },
    }
  }

  return { title: { ar: 'تقرير', en: 'Report' }, columns: [['x', '—', '—']], rows: [], totals: {} }
}

module.exports = { TYPES, build }
