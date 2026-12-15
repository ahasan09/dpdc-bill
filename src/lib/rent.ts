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

/** What the rent used to be: it applied up to and including the month `until`. */
export interface PastRent {
  until: YearMonth
  monthlyRent: number
  serviceCharge: number | null
}

/** Rent for a month is due by this day of the same month unless the home says otherwise. */
export const DEFAULT_DUE_DAY = 10

export interface RentHome {
  name: string
  /** taka a month: everything paid to the landlord, service charge included */
  monthlyRent: number | null
  /** the part of monthlyRent that is service charge, taka; null when there is no split */
  serviceCharge: number | null
  /** Earlier rents, oldest first; monthlyRent and serviceCharge above are the current ones. */
  pastRents: PastRent[]
  /** yyyy-mm-dd the tenancy started; months before it aren't due */
  startDate: string | null
  /** day of the month (1-31) the rent is due by */
  dueDay: number
  /** months of notice to give before moving out */
  noticeMonths: number | null
  /** anything else agreed with the landlord */
  terms: string
  /** advance (security deposit), taka */
  advance: number | null
  /** yyyy-mm-dd the advance was paid */
  advancePaidOn: string | null
  advanceNote: string
  /** The advance copy, page by page (the receipt or agreement often has two sides). */
  advanceFiles: StoredFile[]
}

/** Pages the advance copy can hold. */
export const MAX_ADVANCE_FILES = 6

export interface RentReceipt {
  id: string
  year: number
  month: number
  amount: number | null
  /** the part of amount that is service charge, taka; null when the receipt doesn't split it */
  serviceCharge: number | null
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
  /** when a backup was last downloaded (or restored) on this device, ms since epoch */
  lastBackupAt: number | null
}

export const EMPTY_RENT: RentData = { version: 1, home: null, receipts: [], lastBackupAt: null }

export const EMPTY_HOME: RentHome = {
  name: '',
  monthlyRent: null,
  serviceCharge: null,
  pastRents: [],
  startDate: null,
  dueDay: DEFAULT_DUE_DAY,
  noticeMonths: null,
  terms: '',
  advance: null,
  advancePaidOn: null,
  advanceNote: '',
  advanceFiles: [],
}

/** A backup older than this is worth a nudge. */
export const BACKUP_STALE_DAYS = 30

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

const wholeIn = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null)
const ymIndex = ({ year, month }: YearMonth) => year * 12 + (month - 1)
const fromIndex = (i: number): YearMonth => ({ year: Math.floor(i / 12), month: (i % 12) + 1 })

function toPastRents(v: unknown): PastRent[] {
  const seen = new Set<number>()
  return (Array.isArray(v) ? v : [])
    .map((p): PastRent | null => {
      if (!isObj(p) || !isObj(p.until)) return null
      const year = wholeIn(p.until.year, 2000, 2100)
      const month = wholeIn(p.until.month, 1, 12)
      const monthlyRent = money(p.monthlyRent)
      if (year === null || month === null || monthlyRent === null) return null
      return { until: { year, month }, monthlyRent, serviceCharge: money(p.serviceCharge) }
    })
    .filter((p): p is PastRent => p !== null)
    .sort((a, b) => ymIndex(a.until) - ymIndex(b.until))
    .filter((p) => !seen.has(ymIndex(p.until)) && !!seen.add(ymIndex(p.until)))
    .slice(-50)
}

/** The advance copy's pages; homes saved before it could hold several have a single `advanceFile`. */
function toAdvanceFiles(v: Record<string, unknown>): StoredFile[] {
  const seen = new Set<string>()
  return (Array.isArray(v.advanceFiles) ? v.advanceFiles : [v.advanceFile])
    .map(toFile)
    .filter((f): f is StoredFile => f !== null && !seen.has(f.id) && !!seen.add(f.id))
    .slice(0, MAX_ADVANCE_FILES)
}

function toHome(v: unknown): RentHome | null {
  if (!isObj(v)) return null
  return {
    name: str(v.name, 80),
    monthlyRent: money(v.monthlyRent),
    serviceCharge: money(v.serviceCharge),
    pastRents: toPastRents(v.pastRents),
    startDate: date(v.startDate),
    dueDay: wholeIn(v.dueDay, 1, 31) ?? DEFAULT_DUE_DAY,
    noticeMonths: wholeIn(v.noticeMonths, 0, 24),
    terms: str(v.terms, 1000),
    advance: money(v.advance),
    advancePaidOn: date(v.advancePaidOn),
    advanceNote: str(v.advanceNote, 500),
    advanceFiles: toAdvanceFiles(v),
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
    serviceCharge: money(v.serviceCharge),
    paidOn: date(v.paidOn),
    note: str(v.note, 500),
    file: toFile(v.file),
    addedAt: typeof v.addedAt === 'number' ? v.addedAt : 0,
  }
}

/** "Rent 30,000 + service charge 4,000" out of a monthly 34,000; null when there is no usable split. */
export function rentBreakdown(home: Pick<RentHome, 'monthlyRent' | 'serviceCharge'>): { rent: number; service: number } | null {
  const { monthlyRent: total, serviceCharge: service } = home
  if (total == null || service == null || service <= 0 || service > total) return null
  return { rent: total - service, service }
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
  const lastBackupAt = typeof raw.lastBackupAt === 'number' && raw.lastBackupAt > 0 ? raw.lastBackupAt : null
  return { version: 1, home: toHome(raw.home), receipts, lastBackupAt }
}

/* ---------- What the rent was in a given month ---------- */

type RentTerms = Pick<RentHome, 'monthlyRent' | 'serviceCharge'>

/** The rent that applied in a month: an earlier rent if one covers it, else the current one. */
export function rentFor(home: Pick<RentHome, 'monthlyRent' | 'serviceCharge' | 'pastRents'>, year: number, month: number): RentTerms {
  const at = ymIndex({ year, month })
  const past = home.pastRents.find((p) => ymIndex(p.until) >= at)
  return past
    ? { monthlyRent: past.monthlyRent, serviceCharge: past.serviceCharge }
    : { monthlyRent: home.monthlyRent, serviceCharge: home.serviceCharge }
}

/**
 * The rent changes starting with the month `from`: earlier months keep what they had, and the
 * rent that was current until now is remembered for the months it still covers.
 */
export function changeRent(home: RentHome, from: YearMonth, next: RentTerms): RentHome {
  if (home.monthlyRent == null) return { ...home, ...next }
  const cut = ymIndex(from) - 1
  const until = fromIndex(cut)
  // Earlier rents can't reach into the months the new rent covers.
  const seen = new Set<number>()
  const pastRents = home.pastRents
    .map((p) => (ymIndex(p.until) > cut ? { ...p, until } : p))
    .filter((p) => !seen.has(ymIndex(p.until)) && !!seen.add(ymIndex(p.until)))
  if (!seen.has(cut)) pastRents.push({ until, monthlyRent: home.monthlyRent, serviceCharge: home.serviceCharge })
  return { ...home, ...next, pastRents }
}

/** A rent change that is saved but hasn't started yet: the month it starts with and the rent from then. */
export function upcomingRent(home: Pick<RentHome, 'monthlyRent' | 'serviceCharge' | 'pastRents'>, today: string): (RentTerms & { from: YearMonth }) | null {
  const now = ymIndex({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })
  const current = home.pastRents.find((p) => ymIndex(p.until) >= now)
  if (!current) return null
  const from = fromIndex(ymIndex(current.until) + 1)
  return { from, ...rentFor(home, from.year, from.month) }
}

/** How far a receipt is from that month's rent: negative when short, null when either isn't known. */
export function amountGap(data: RentData, receipt: Pick<RentReceipt, 'year' | 'month' | 'amount'>): number | null {
  const expected = data.home ? rentFor(data.home, receipt.year, receipt.month).monthlyRent : null
  return expected == null || receipt.amount == null ? null : receipt.amount - expected
}

/* ---------- When the rent is due ---------- */

/** yyyy-mm-dd the month's rent is due by; a due day past the end of a short month means its last day. */
export function dueDate(dueDay: number, year: number, month: number): string {
  const day = Math.min(dueDay, new Date(year, month, 0).getDate())
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Whole days from `today` to `iso` (both yyyy-mm-dd); negative when it has passed. */
export function daysUntil(iso: string, today: string): number {
  const utc = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
  return Math.round((utc(iso) - utc(today)) / 86_400_000)
}

/** yyyy-mm-dd `months` after `iso`, staying in the month it lands in (31 Dec + 2 months is 28 Feb). */
export function addMonthsToDate(iso: string, months: number): string {
  const target = fromIndex(ymIndex({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) }) + months)
  return dueDate(Number(iso.slice(8, 10)), target.year, target.month)
}

/** Whether to remind about a backup: there is something to lose and no recent backup of it. */
export function backupIsStale(data: RentData, now: number): boolean {
  if (!data.home && data.receipts.length === 0) return false
  return data.lastBackupAt == null || now - data.lastBackupAt > BACKUP_STALE_DAYS * 86_400_000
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
  for (const f of data.home?.advanceFiles ?? []) ids.add(f.id)
  for (const r of data.receipts) if (r.file) ids.add(r.file.id)
  return ids
}

export type MonthState = 'paid' | 'due' | 'overdue' | 'upcoming' | 'before'

/**
 * Where a month stands: a receipt is saved ("paid"), it is this month and the due day hasn't
 * passed ("due"), the due day passed with no receipt ("overdue"), it hasn't come yet
 * ("upcoming"), or it's before the tenancy started ("before").
 */
export function monthState(data: RentData, year: number, month: number, today: string): MonthState {
  if (receiptFor(data, year, month)) return 'paid'
  const start = data.home?.startDate
  if (start) {
    const [sy, sm] = start.split('-').map(Number)
    if (year < sy || (year === sy && month < sm)) return 'before'
  }
  const [ty, tm] = today.split('-').map(Number)
  if (year > ty || (year === ty && month > tm)) return 'upcoming'
  return today <= dueDate(data.home?.dueDay ?? DEFAULT_DUE_DAY, year, month) ? 'due' : 'overdue'
}

/**
 * "Paid 11 of 12 · ৳2,75,000": receipts in the year against the months that have come.
 * `missing` counts the overdue months; `odd` the receipts that aren't for that month's rent.
 */
export function yearSummary(data: RentData, year: number, today: string) {
  let paid = 0
  let due = 0
  let total = 0
  let missing = 0
  let odd = 0
  for (let month = 1; month <= 12; month++) {
    const state = monthState(data, year, month, today)
    if (state === 'paid') {
      const receipt = receiptFor(data, year, month)
      paid++
      due++
      total += receipt?.amount ?? 0
      if (receipt && amountGap(data, receipt)) odd++
    } else if (state === 'due') due++
    else if (state === 'overdue') {
      due++
      missing++
    }
  }
  return { paid, due, total, missing, odd }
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

/** A readable name for downloads and backups: "rent-2026-01.jpg", "advance.pdf", "advance-2.jpg" for its second page. */
export function friendlyName(file: StoredFile, receipt?: Pick<RentReceipt, 'year' | 'month'>, page = 0): string {
  const ext = EXT[file.type] ?? 'bin'
  if (receipt) return `rent-${receipt.year}-${String(receipt.month).padStart(2, '0')}.${ext}`
  return page > 0 ? `advance-${page + 1}.${ext}` : `advance.${ext}`
}

/* ---------- Filing several pages (one scanned PDF) at once ---------- */

export interface YearMonth {
  year: number
  month: number
}

const addMonths = (m: YearMonth, n: number): YearMonth => fromIndex(ymIndex(m) + n)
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

/** Months a new rent can start with, oldest first: the receipt months and the year ahead. */
export function rentChangeMonths(data: RentData, today: string): YearMonth[] {
  const months = receiptMonths(data, today)
  const now = months.at(-1) ?? { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }
  return [...months, ...Array.from({ length: 12 }, (_, i) => addMonths(now, i + 1))]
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
