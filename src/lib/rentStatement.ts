/**
 * A year's rent on one page: every month that has come, what was paid for it and when.
 * Built from the data only, so the same rows feed the on-screen table, the CSV and the printout.
 */
import { monthState, receiptFor, type RentData } from './rent'

export interface StatementRow {
  month: number
  /** Whether a receipt is saved, the month is still within its due day, or the due day has passed. */
  state: 'paid' | 'due' | 'overdue'
  amount: number | null
  serviceCharge: number | null
  /** yyyy-mm-dd */
  paidOn: string | null
  note: string
}

/** The year's months, oldest first, leaving out those before the tenancy and those still to come. */
export function statementRows(data: RentData, year: number, today: string): StatementRow[] {
  const rows: StatementRow[] = []
  for (let month = 1; month <= 12; month++) {
    const state = monthState(data, year, month, today)
    if (state === 'before' || state === 'upcoming') continue
    const receipt = receiptFor(data, year, month)
    rows.push({
      month,
      state,
      amount: receipt?.amount ?? null,
      serviceCharge: receipt?.serviceCharge ?? null,
      paidOn: receipt?.paidOn ?? null,
      note: receipt?.note ?? '',
    })
  }
  return rows
}

export function statementTotals(rows: StatementRow[]) {
  let amount = 0
  let serviceCharge = 0
  let paid = 0
  for (const row of rows) {
    if (row.state !== 'paid') continue
    paid++
    amount += row.amount ?? 0
    serviceCharge += row.serviceCharge ?? 0
  }
  return { amount, serviceCharge, paid, months: rows.length }
}

type Cell = string | number | null

/**
 * CSV text for a spreadsheet. Starts with a byte-order mark so Excel reads Bangla correctly, and
 * text that a spreadsheet could run as a formula is kept as plain text.
 */
export function toCsv(lines: Cell[][]): string {
  const cell = (v: Cell) => {
    if (v === null) return ''
    if (typeof v === 'number') return String(v)
    const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return `﻿${lines.map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** A plain, printable page with the same table; every value is escaped. */
export function statementHtml(opts: { lang: string; title: string; subtitle: string; head: string[]; body: string[][]; foot: string[] }): string {
  const row = (cells: string[], tag: 'td' | 'th') => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`
  return [
    `<!doctype html><html lang="${escapeHtml(opts.lang)}"><head><meta charset="utf-8"><title>${escapeHtml(opts.title)}</title>`,
    '<style>body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#111}h1{font-size:20px;margin:0}p{margin:4px 0 20px;color:#555}',
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:6px 10px;text-align:left;vertical-align:top}',
    'th{background:#f1f1f1}tfoot td{font-weight:600}</style></head><body>',
    `<h1>${escapeHtml(opts.title)}</h1><p>${escapeHtml(opts.subtitle)}</p>`,
    `<table><thead>${row(opts.head, 'th')}</thead><tbody>${opts.body.map((cells) => row(cells, 'td')).join('')}</tbody>`,
    `<tfoot>${row(opts.foot, 'td')}</tfoot></table></body></html>`,
  ].join('')
}

/** The statement as plain text, one month per line, for a chat message or an e-mail. */
export function statementText(opts: { title: string; subtitle: string; lines: [label: string, value: string][]; total: [label: string, value: string] }): string {
  const line = ([label, value]: [string, string]) => `${label}: ${value}`
  const heading = opts.subtitle ? [opts.title, opts.subtitle] : [opts.title]
  return [...heading, '', ...opts.lines.map(line), '', line(opts.total)].join('\n')
}
