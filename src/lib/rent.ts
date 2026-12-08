/**
 * House rent: one home, its advance (security deposit) copy, and a receipt per month.
 * Everything stays on this device (see rentStore.ts); nothing here syncs to the cloud.
 */

/** A file kept in the on-device store; the bytes live in IndexedDB under `id`. */
export interface StoredFile {
  id: string
  name: string
  /** MIME type, e.g. image/jpeg or application/pdf */
  type: string
  size: number
}

export interface RentHome {
  name: string
  /** taka a month */
  monthlyRent: number | null
  /** yyyy-mm-dd the tenancy started; months before it aren't due */
  startDate: string | null
  /** advance (security deposit), taka */
  advance: number | null
  /** yyyy-mm-dd the advance was paid */
  advancePaidOn: string | null
  advanceNote: string
  advanceFile: StoredFile | null
}

export interface RentReceipt {
  id: string
  year: number
  month: number
  amount: number | null
  /** yyyy-mm-dd */
  paidOn: string | null
  note: string
  file: StoredFile | null
  addedAt: number
}

export interface RentData {
  version: 1
  home: RentHome | null
  /** At most one per month, newest first. */
  receipts: RentReceipt[]
}

export const EMPTY_RENT: RentData = { version: 1, home: null, receipts: [] }

/** Receipts are photos or PDFs. */
export const ACCEPTED_TYPES = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/
export const MAX_FILE_BYTES = 10 * 1024 * 1024

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const money = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e9 ? v : null)
const date = (v: unknown) => (typeof v === 'string' && ISO_DATE.test(v) ? v : null)

function toFile(v: unknown): StoredFile | null {
  if (!isObj(v) || typeof v.id !== 'string' || !v.id || typeof v.type !== 'string' || !ACCEPTED_TYPES.test(v.type)) return null
  return { id: v.id, name: str(v.name) || 'file', type: v.type, size: typeof v.size === 'number' && v.size >= 0 ? v.size : 0 }
}

function toHome(v: unknown): RentHome | null {
  if (!isObj(v)) return null
  return {
    name: str(v.name, 80),
    monthlyRent: money(v.monthlyRent),
    startDate: date(v.startDate),
    advance: money(v.advance),
    advancePaidOn: date(v.advancePaidOn),
    advanceNote: str(v.advanceNote, 500),
    advanceFile: toFile(v.advanceFile),
  }
}

function toReceipt(v: unknown): RentReceipt | null {
  if (!isObj(v) || typeof v.id !== 'string') return null
  const { year, month } = v
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) return null
  if (typeof month !== 'number' || !Number.isInteger(month) || month < 1 || month > 12) return null
  return {
    id: v.id,
    year,
    month,
    amount: money(v.amount),
    paidOn: date(v.paidOn),
    note: str(v.note, 500),
    file: toFile(v.file),
    addedAt: typeof v.addedAt === 'number' ? v.addedAt : 0,
  }
}

const byMonthDesc = (a: RentReceipt, b: RentReceipt) => b.year - a.year || b.month - a.month

/** Defensive parse of stored or imported rent data. */
export function sanitizeRentData(raw: unknown): RentData {
  if (!isObj(raw)) return EMPTY_RENT
  const seen = new Set<string>()
  const receipts = (Array.isArray(raw.receipts) ? raw.receipts : [])
    .map(toReceipt)
    .filter((r): r is RentReceipt => r !== null)
    .sort(byMonthDesc)
    .filter((r) => {
      const key = `${r.year}-${r.month}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  return { version: 1, home: toHome(raw.home), receipts }
}

export function receiptFor(data: RentData, year: number, month: number): RentReceipt | undefined {
  return data.receipts.find((r) => r.year === year && r.month === month)
}

/** Adds or replaces the receipt for its month. */
export function upsertReceipt(data: RentData, receipt: RentReceipt): RentData {
  const others = data.receipts.filter((r) => r.id !== receipt.id && !(r.year === receipt.year && r.month === receipt.month))
  return { ...data, receipts: [...others, receipt].sort(byMonthDesc) }
}

export function removeReceipt(data: RentData, id: string): RentData {
  return { ...data, receipts: data.receipts.filter((r) => r.id !== id) }
}

/** Every file id the data points at, so files nothing uses can be cleaned up. */
export function fileIds(data: RentData): Set<string> {
  const ids = new Set<string>()
  if (data.home?.advanceFile) ids.add(data.home.advanceFile.id)
  for (const r of data.receipts) if (r.file) ids.add(r.file.id)
  return ids
}

export type MonthState = 'paid' | 'due' | 'upcoming' | 'before'

/**
 * Where a month stands: a receipt is saved ("paid"), it is due with no receipt yet ("due"),
 * it hasn't come yet ("upcoming"), or it's before the tenancy started ("before").
 */
export function monthState(data: RentData, year: number, month: number, today: string): MonthState {
  if (receiptFor(data, year, month)) return 'paid'
  const start = data.home?.startDate
  if (start) {
    const [sy, sm] = start.split('-').map(Number)
    if (year < sy || (year === sy && month < sm)) return 'before'
  }
  const [ty, tm] = today.split('-').map(Number)
  return year > ty || (year === ty && month > tm) ? 'upcoming' : 'due'
}

/** "Paid 11 of 12 · ৳2,75,000": receipts in the year against the months that were due. */
export function yearSummary(data: RentData, year: number, today: string) {
  let paid = 0
  let due = 0
  let total = 0
  for (let month = 1; month <= 12; month++) {
    const state = monthState(data, year, month, today)
    if (state === 'paid') {
      paid++
      due++
      total += receiptFor(data, year, month)?.amount ?? 0
    } else if (state === 'due') due++
  }
  return { paid, due, total, missing: due - paid }
}

/** Years worth showing: from the tenancy start (or first receipt) to this year. */
export function rentYears(data: RentData, today: string): number[] {
  const thisYear = Number(today.slice(0, 4))
  const starts = [
    data.home?.startDate ? Number(data.home.startDate.slice(0, 4)) : thisYear,
    ...data.receipts.map((r) => r.year),
  ]
  const first = Math.max(2000, Math.min(thisYear, ...starts))
  const last = Math.max(thisYear, ...data.receipts.map((r) => r.year))
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}

/** A readable name for downloads and backups: "rent-2026-01.jpg", "advance.pdf". */
export function friendlyName(file: StoredFile, receipt?: Pick<RentReceipt, 'year' | 'month'>): string {
  const ext = EXT[file.type] ?? 'bin'
  return receipt ? `rent-${receipt.year}-${String(receipt.month).padStart(2, '0')}.${ext}` : `advance.${ext}`
}

/* ---------- Filing several pages (one scanned PDF) at once ---------- */

export interface YearMonth {
  year: number
  month: number
}

const addMonths = ({ year, month }: YearMonth, n: number): YearMonth => {
  const i = year * 12 + (month - 1) + n
  return { year: Math.floor(i / 12), month: (i % 12) + 1 }
}
export const sameMonth = (a: YearMonth | null, b: YearMonth | null) => !!a && !!b && a.year === b.year && a.month === b.month
export const monthKey = ({ year, month }: YearMonth) => `${year}-${String(month).padStart(2, '0')}`

/** Months a receipt can be filed under, oldest first: from moving in (or two years back) to this month. */
export function receiptMonths(data: RentData, today: string): YearMonth[] {
  const now = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }
  const start = data.home?.startDate
  let from = start ? { year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) } : addMonths(now, -23)
  for (const r of data.receipts) if (r.year * 12 + r.month < from.year * 12 + from.month) from = { year: r.year, month: r.month }
  const out: YearMonth[] = []
  for (let m = from; m.year * 12 + m.month <= now.year * 12 + now.month; m = addMonths(m, 1)) out.push(m)
  return out
}

/** Where page 1 goes by default: the oldest month with no receipt, else this month. */
export function firstOpenMonth(data: RentData, months: YearMonth[]): YearMonth | null {
  return months.find((m) => !receiptFor(data, m.year, m.month)) ?? months.at(-1) ?? null
}

/** Pages from `index` on follow `from` month by month; pages that run past the last month are skipped (null). */
export function spreadPages(
  current: (YearMonth | null)[],
  index: number,
  from: YearMonth | null,
  months: YearMonth[],
): (YearMonth | null)[] {
  const start = from ? months.findIndex((m) => sameMonth(m, from)) : -1
  return current.map((m, i) => {
    if (i < index) return m
    if (i === index) return from
    if (start < 0) return m // a skipped page doesn't move the ones after it
    return months[start + (i - index)] ?? null
  })
}

/** Months picked for more than one page. */
export function duplicateMonths(assigned: (YearMonth | null)[]): Set<string> {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const m of assigned) {
    if (!m) continue
    const key = monthKey(m)
    if (seen.has(key)) dup.add(key)
    seen.add(key)
  }
  return dup
}
