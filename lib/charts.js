'use strict'
// Dependency-free chart helpers: CSS columns (clickable segments), an SVG line
// chart for trends and an SVG donut for splits. Everything renders server-side
// into plain HTML, so no chart library and no client JS is needed.
const { esc } = require('./ui')

const PALETTE = ['#4f46e5', '#0e7490', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#0891b2', '#65a30d']

function fmt(v) {
  const n = Number(v || 0)
  const abs = Math.abs(n)
  if (abs >= 1000000) return (n / 1000000).toFixed(abs >= 10000000 ? 0 : 1) + 'م'
  if (abs >= 1000) return (n / 1000).toFixed(abs >= 10000 ? 0 : 1) + 'ألف'
  return String(Math.round(n))
}

// columns: labels[] + series[{name, color, values[], hrefs[]}]
// Each column is a stack of clickable segments; a column with one series is a
// plain bar. Hovering shows the exact number in the title attribute.
function columnChart(opts) {
  const labels = opts.labels || []
  const series = opts.series || []
  const max = Math.max(1, ...series.flatMap((s) => s.values.map((v) => Math.abs(Number(v || 0)))))
  const height = opts.height || 190
  const cols = labels
    .map((label, i) => {
      const segs = series
        .map((s, si) => {
          const v = Number(s.values[i] || 0)
          const h = Math.max(v === 0 ? 0 : 3, Math.round((Math.abs(v) / max) * height))
          const href = (s.hrefs && s.hrefs[i]) || opts.hrefs?.[i] || ''
          const inner = `<span class="chg-seg" style="height:${h}px;background:${s.color || PALETTE[si % PALETTE.length]}" title="${esc(
            s.name + ': ' + v.toLocaleString('en-US')
          )}"></span>`
          return href ? `<a class="chg-col-hit" href="${esc(href)}">${inner}</a>` : `<span class="chg-col-hit">${inner}</span>`
        })
        .join('')
      return `<div class="chg-col"><div class="chg-stack" style="height:${height}px">${segs}</div>
        <div class="chg-lbl">${esc(label)}</div></div>`
    })
    .join('')
  const legend = series
    .map(
      (s, si) =>
        `<span class="chg-key"><i style="background:${s.color || PALETTE[si % PALETTE.length]}"></i>${esc(s.name)}</span>`
    )
    .join('')
  return `<div class="chg"><div class="chg-legend">${legend}</div><div class="chg-cols">${cols}</div></div>`
}

// SVG line chart; points link to their drill-down when hrefs are given
function lineChart(opts) {
  const labels = opts.labels || []
  const series = opts.series || []
  const w = 640
  const h = opts.height || 190
  const pad = 28
  const all = series.flatMap((s) => s.values.map((v) => Number(v || 0)))
  const max = Math.max(1, ...all.map((v) => Math.abs(v)))
  const min = Math.min(0, ...all)
  const span = max - min || 1
  const x = (i) => pad + (labels.length <= 1 ? (w - pad * 2) / 2 : (i * (w - pad * 2)) / (labels.length - 1))
  const y = (v) => h - pad - ((Number(v || 0) - min) / span) * (h - pad * 2)
  const zero = y(0)
  const paths = series
    .map((s, si) => {
      const color = s.color || PALETTE[si % PALETTE.length]
      const pts = s.values.map((v, i) => x(i) + ',' + y(v)).join(' ')
      const dots = s.values
        .map((v, i) => {
          const href = (s.hrefs && s.hrefs[i]) || ''
          const c = `<circle cx="${x(i)}" cy="${y(v)}" r="3.4" fill="${color}"><title>${esc(
            s.name + ' · ' + labels[i] + ': ' + Number(v || 0).toLocaleString('en-US')
          )}</title></circle>`
          return href ? `<a href="${esc(href)}">${c}</a>` : c
        })
        .join('')
      return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>${dots}`
    })
    .join('')
  const ticks = labels
    .map((l, i) => `<text x="${x(i)}" y="${h - 8}" text-anchor="middle" font-size="10.5" fill="#94a3b8">${esc(l)}</text>`)
    .join('')
  const legend = series
    .map((s, si) => `<span class="chg-key"><i style="background:${s.color || PALETTE[si % PALETTE.length]}"></i>${esc(s.name)}</span>`)
    .join('')
  return `<div class="chg"><div class="chg-legend">${legend}</div>
    <svg class="chg-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img">
      <line x1="${pad}" y1="${zero}" x2="${w - pad}" y2="${zero}" stroke="#e2e8f0" stroke-width="1"/>
      ${paths}${ticks}
    </svg></div>`
}

// SVG donut from [{label, value, href, color}]
function donut(opts) {
  const rows = (opts.rows || []).filter((r) => Number(r.value || 0) > 0)
  const total = rows.reduce((s, r) => s + Number(r.value || 0), 0)
  if (!total) return `<div class="empty">${esc(opts.empty || 'لا توجد بيانات')}</div>`
  const r = 54
  const cx = 70
  const cy = 70
  const circ = 2 * Math.PI * r
  let offset = 0
  const segs = rows
    .map((row, i) => {
      const frac = Number(row.value || 0) / total
      const len = frac * circ
      const color = row.color || PALETTE[i % PALETTE.length]
      const dash = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="22"
        stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})">
        <title>${esc(row.label + ': ' + Number(row.value).toLocaleString('en-US') + ' (' + Math.round(frac * 100) + '%)')}</title></circle>`
      offset += len
      return row.href ? `<a href="${esc(row.href)}">${dash}</a>` : dash
    })
    .join('')
  const legend = rows
    .map(
      (row, i) =>
        `<li><a href="${esc(row.href || '#')}"><i style="background:${row.color || PALETTE[i % PALETTE.length]}"></i>
        <span>${esc(row.label)}</span><b class="num">${Math.round((Number(row.value) / total) * 100)}%</b></a></li>`
    )
    .join('')
  return `<div class="chg-donut"><svg viewBox="0 0 140 140" role="img">${segs}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="12" fill="#64748b">${esc(opts.centerLabel || 'الإجمالي')}</text>
      <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#0f172a">${esc(fmt(total))}</text>
    </svg><ul class="chg-donut-key">${legend}</ul></div>`
}

// horizontal bars from [{label, value, href, sub}]
function hbars(opts) {
  const rows = opts.rows || []
  if (!rows.length) return `<div class="empty">${esc(opts.empty || 'لا توجد بيانات')}</div>`
  const max = Math.max(1, ...rows.map((r) => Math.abs(Number(r.value || 0))))
  return `<div class="chg-hbars">${rows
    .map((r, i) => {
      const pct = Math.max(2, Math.round((Math.abs(Number(r.value || 0)) / max) * 100))
      const color = r.color || PALETTE[i % PALETTE.length]
      return `<a class="chg-hbar" href="${esc(r.href || '#')}">
        <span class="chg-hbar-lbl">${esc(r.label)}${r.sub ? `<i>${esc(r.sub)}</i>` : ''}</span>
        <span class="chg-hbar-track"><i style="width:${pct}%;background:${color}"></i></span>
        <b class="num">${esc(r.valueLabel || fmt(r.value))}</b>
      </a>`
    })
    .join('')}</div>`
}

module.exports = { columnChart, lineChart, donut, hbars, PALETTE, fmt }
