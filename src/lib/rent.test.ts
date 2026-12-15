import { describe, expect, it } from 'vitest'
import {
  duplicateMonths,
  EMPTY_RENT,
  firstOpenMonth,
  receiptMonths,
  spreadPages,
  fileIds,
  friendlyName,
  monthState,
  addMonthsToDate,
  amountGap,
  backupIsStale,
  changeRent,
  daysUntil,
  dueDate,
  removeReceipt,
  rentBreakdown,
  rentChangeMonths,
  rentFor,
  upcomingRent,
  rentYears,
  sanitizeRentData,
  upsertReceipt,
  yearSummary,
  type RentData,
  type RentReceipt,
} from './rent'
import { buildBackup, readBackup, BackupError } from './rentBackup'
import { statementHtml, statementRows, statementTotals, statementText, toCsv } from './rentStatement'
import { canShareFile, share } from './share'
import { fileType } from './receiptFile'
import { crc32, makeZip, readZip } from './zip'

const jpg = (id: string) => ({ id, name: `${id}.jpg`, type: 'image/jpeg', size: 3 })
const receipt = (year: number, month: number, extra: Partial<RentReceipt> = {}): RentReceipt => ({
  id: `r-${year}-${month}`,
  year,
  month,
  amount: 25000,
  serviceCharge: null,
  paidOn: `${year}-${String(month).padStart(2, '0')}-05`,
  note: '',
  file: jpg(`f-${year}-${month}`),
  addedAt: 1,
  ...extra,
})
const home = {
  name: 'Flat',
  monthlyRent: 25000,
  serviceCharge: null,
  pastRents: [],
  startDate: '2025-03-15',
  dueDay: 10,
  noticeMonths: null,
  terms: '',
  advance: 50000,
  advancePaidOn: '2025-03-01',
  advanceNote: '',
  advanceFiles: [jpg('adv')],
}

describe('rent data', () => {
  it('keeps one receipt per month, newest first, and drops broken records', () => {
    const data = sanitizeRentData({
      home: { ...home, monthlyRent: -5, advanceFiles: [{ id: 'x', type: 'text/html' }, jpg('p2'), jpg('p2')] },
      receipts: [receipt(2026, 1), receipt(2026, 3), { ...receipt(2026, 1), id: 'dup' }, { id: 'bad', year: 2026, month: 13 }, null],
    })
    expect(data.receipts.map((r) => [r.year, r.month])).toEqual([
      [2026, 3],
      [2026, 1],
    ])
    expect(data.home?.monthlyRent).toBeNull()
    expect(data.home?.advanceFiles.map((f) => f.id)).toEqual(['p2'])
    // a home saved when the advance copy was a single file keeps it as page 1
    const { advanceFiles: _pages, ...old } = home
    expect(sanitizeRentData({ home: { ...old, advanceFile: jpg('one') }, receipts: [] }).home?.advanceFiles).toEqual([jpg('one')])
    expect(sanitizeRentData({ home: { ...old, advanceFile: null }, receipts: [] }).home?.advanceFiles).toEqual([])
    expect(sanitizeRentData('nope')).toEqual(EMPTY_RENT)
  })

  it('splits the monthly rent into house rent and service charge', () => {
    expect(rentBreakdown({ monthlyRent: 34000, serviceCharge: 4000 })).toEqual({ rent: 30000, service: 4000 })
    expect(rentBreakdown({ monthlyRent: 34000, serviceCharge: null })).toBeNull()
    expect(rentBreakdown({ monthlyRent: 34000, serviceCharge: 0 })).toBeNull()
    expect(rentBreakdown({ monthlyRent: 3000, serviceCharge: 4000 })).toBeNull()
    expect(rentBreakdown({ monthlyRent: null, serviceCharge: 4000 })).toBeNull()
    // data saved before the field existed
    expect(sanitizeRentData({ home, receipts: [] }).home?.serviceCharge).toBeNull()
    expect(sanitizeRentData({ home: { ...home, serviceCharge: 4000 }, receipts: [] }).home?.serviceCharge).toBe(4000)
  })

  it('replaces the receipt for a month and removes by id', () => {
    let data: RentData = { ...EMPTY_RENT, receipts: [receipt(2026, 1)] }
    data = upsertReceipt(data, receipt(2026, 1, { id: 'new', amount: 26000 }))
    data = upsertReceipt(data, receipt(2026, 2))
    expect(data.receipts.map((r) => [r.month, r.amount])).toEqual([
      [2, 25000],
      [1, 26000],
    ])
    expect(removeReceipt(data, 'new').receipts).toHaveLength(1)
  })

  it('knows which months are paid, due, upcoming or before moving in', () => {
    const data: RentData = { version: 1, home, receipts: [receipt(2025, 4), receipt(2025, 6)], lastBackupAt: null }
    const today = '2025-08-10'
    expect(monthState(data, 2025, 2, today)).toBe('before')
    expect(monthState(data, 2025, 3, today)).toBe('overdue') // moved in mid-March
    expect(monthState(data, 2025, 4, today)).toBe('paid')
    expect(monthState(data, 2025, 8, today)).toBe('due') // the 10th is the last day to pay
    expect(monthState(data, 2025, 8, '2025-08-11')).toBe('overdue')
    expect(monthState(data, 2025, 9, today)).toBe('upcoming')
    expect(yearSummary(data, 2025, today)).toEqual({ paid: 2, due: 6, total: 50000, missing: 3, odd: 0 })
  })

  it('works out the due date and how far away it is', () => {
    expect(dueDate(10, 2026, 12)).toBe('2026-12-10')
    expect(dueDate(31, 2026, 2)).toBe('2026-02-28')
    expect(daysUntil('2026-12-10', '2026-12-07')).toBe(3)
    expect(daysUntil('2026-12-10', '2026-12-10')).toBe(0)
    expect(daysUntil('2026-12-10', '2027-01-02')).toBe(-23)
    // homes saved before the due day existed are due on the 10th
    expect(sanitizeRentData({ home: { ...home, dueDay: undefined }, receipts: [] }).home?.dueDay).toBe(10)
    expect(sanitizeRentData({ home: { ...home, dueDay: 5 }, receipts: [] }).home?.dueDay).toBe(5)
  })

  it('remembers what the rent was when it changes', () => {
    const ym = (year: number, month: number) => ({ year, month })
    // 25,000 until June 2026, then 34,000 (4,000 of it service charge)
    let h = changeRent(home, ym(2026, 7), { monthlyRent: 34000, serviceCharge: 4000 })
    expect(h.pastRents).toEqual([{ until: ym(2026, 6), monthlyRent: 25000, serviceCharge: null }])
    expect(rentFor(h, 2026, 6).monthlyRent).toBe(25000)
    expect(rentFor(h, 2026, 7)).toEqual({ monthlyRent: 34000, serviceCharge: 4000 })
    // a later rise keeps both earlier rents
    h = changeRent(h, ym(2027, 1), { monthlyRent: 36000, serviceCharge: 4000 })
    expect([rentFor(h, 2026, 6), rentFor(h, 2026, 12), rentFor(h, 2027, 1)].map((r) => r.monthlyRent)).toEqual([25000, 34000, 36000])
    // a change dated before an earlier one replaces what came after it
    h = changeRent(h, ym(2026, 5), { monthlyRent: 40000, serviceCharge: null })
    expect(h.pastRents).toEqual([{ until: ym(2026, 4), monthlyRent: 25000, serviceCharge: null }])
    expect(rentFor(h, 2026, 5).monthlyRent).toBe(40000)
    // the first rent ever set has nothing to remember
    expect(changeRent({ ...home, monthlyRent: null }, ym(2026, 7), { monthlyRent: 1, serviceCharge: null }).pastRents).toEqual([])
    // stored history survives a reload, broken entries don't
    const stored = sanitizeRentData({ home: { ...h, pastRents: [...h.pastRents, { until: ym(2026, 13), monthlyRent: 1 }, null] }, receipts: [] })
    expect(stored.home?.pastRents).toEqual(h.pastRents)
  })

  it('knows about a rent change that has not started yet', () => {
    const today = '2026-12-15'
    expect(upcomingRent(home, today)).toBeNull()
    const h = changeRent(home, { year: 2027, month: 2 }, { monthlyRent: 36000, serviceCharge: 4000 })
    expect(rentFor(h, 2026, 12).monthlyRent).toBe(25000)
    expect(upcomingRent(h, today)).toEqual({ from: { year: 2027, month: 2 }, monthlyRent: 36000, serviceCharge: 4000 })
    expect(upcomingRent(h, '2027-02-01')).toBeNull()
    const data: RentData = { version: 1, home: { ...home, startDate: '2026-11-01' }, receipts: [], lastBackupAt: null }
    const months = rentChangeMonths(data, today)
    expect([months[0], months[1], months.at(-1), months.length]).toEqual([{ year: 2026, month: 11 }, { year: 2026, month: 12 }, { year: 2027, month: 12 }, 14])
  })

  it('works out the date a notice given today runs to', () => {
    expect(addMonthsToDate('2026-12-15', 2)).toBe('2027-02-15')
    expect(addMonthsToDate('2026-12-31', 2)).toBe('2027-02-28')
    expect(addMonthsToDate('2026-12-15', 0)).toBe('2026-12-15')
  })

  it('spots a receipt that is not for that month’s rent', () => {
    const h = changeRent(home, { year: 2026, month: 7 }, { monthlyRent: 34000, serviceCharge: 4000 })
    const data: RentData = {
      version: 1,
      home: h,
      receipts: [receipt(2026, 6), receipt(2026, 7), receipt(2026, 8, { amount: 34000 }), receipt(2026, 9, { amount: null })],
      lastBackupAt: null,
    }
    expect(data.receipts.map((r) => amountGap(data, r))).toEqual([0, -9000, 0, null])
    expect(yearSummary(data, 2026, '2026-09-05').odd).toBe(1)
    expect(amountGap({ ...data, home: null }, receipt(2026, 7))).toBeNull()
  })

  it('nudges for a backup when there is none or it is old', () => {
    const day = 86_400_000
    const data: RentData = { version: 1, home, receipts: [], lastBackupAt: null }
    expect(backupIsStale(EMPTY_RENT, 100 * day)).toBe(false)
    expect(backupIsStale(data, 100 * day)).toBe(true)
    expect(backupIsStale({ ...data, lastBackupAt: 80 * day }, 100 * day)).toBe(false)
    expect(backupIsStale({ ...data, lastBackupAt: 60 * day }, 100 * day)).toBe(true)
  })

  it('lists years from moving in to now, and names files for download', () => {
    const data: RentData = { version: 1, home, receipts: [], lastBackupAt: null }
    expect(rentYears(data, '2026-12-08')).toEqual([2025, 2026])
    expect(rentYears(EMPTY_RENT, '2026-12-08')).toEqual([2026])
    expect(friendlyName(jpg('a'), { year: 2026, month: 1 })).toBe('rent-2026-01.jpg')
    expect(friendlyName({ ...jpg('a'), type: 'application/pdf' })).toBe('advance.pdf')
    expect([...fileIds({ version: 1, home, receipts: [receipt(2026, 1)], lastBackupAt: null })].sort()).toEqual(['adv', 'f-2026-1'])
  })

  it('guesses a missing file type from the extension', () => {
    expect(fileType({ type: '', name: 'IMG_1.HEIC' })).toBe('image/heic')
    expect(fileType({ type: 'image/PNG', name: 'x' })).toBe('image/png')
    expect(fileType({ type: '', name: 'notes.txt' })).toBe('')
  })
})

describe('rent statement', () => {
  const data: RentData = {
    version: 1,
    home: { ...home, startDate: '2026-08-01' },
    receipts: [receipt(2026, 8, { amount: 34000, serviceCharge: 4000 }), receipt(2026, 9, { amount: 30000, note: 'part' })],
    lastBackupAt: null,
  }

  it('lists the months that have come, with what was paid', () => {
    const rows = statementRows(data, 2026, '2026-11-05')
    expect(rows.map((r) => [r.month, r.state, r.amount, r.serviceCharge])).toEqual([
      [8, 'paid', 34000, 4000],
      [9, 'paid', 30000, null],
      [10, 'overdue', null, null],
      [11, 'due', null, null],
    ])
    expect(statementTotals(rows)).toEqual({ amount: 64000, serviceCharge: 4000, paid: 2, months: 4 })
    expect(statementRows(data, 2025, '2026-11-05')).toEqual([])
  })

  it('writes CSV a spreadsheet reads safely', () => {
    const csv = toCsv([
      ['Month', 'Amount', 'Note'],
      ['August 2026', 34000, 'cash, to "caretaker" now'],
      ['September 2026', null, '=1+1'],
    ])
    expect(csv).toBe('\uFEFFMonth,Amount,Note\r\nAugust 2026,34000,"cash, to ""caretaker"" now"\r\nSeptember 2026,,\'=1+1\r\n')
  })

  it('escapes everything it prints', () => {
    const html = statementHtml({ lang: 'en', title: 'A <b>', subtitle: 's', head: ['h'], body: [['<script>x</script>']], foot: ['f&g'] })
    expect(html).not.toContain('<script>')
    expect(html).toContain('&#60;script&#62;')
    expect(html).toContain('f&#38;g')
  })
})

describe('zip', () => {
  it('matches the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('reads back what it writes, UTF-8 names included', () => {
    const entries = [
      { name: 'rent.json', data: new TextEncoder().encode('{"a":1}') },
      { name: 'receipts/ভাড়া.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0x00]) },
    ]
    expect(readZip(makeZip(entries))).toEqual(entries)
  })

  it('rejects a damaged file', () => {
    const zip = makeZip([{ name: 'a', data: new Uint8Array([1, 2, 3]) }])
    zip[30 + 1] ^= 0xff // flip a data byte
    expect(() => readZip(zip)).toThrow(/damaged/)
    expect(() => readZip(new Uint8Array(10))).toThrow(/not a zip/)
  })
})

describe('rent backup', () => {
  const data: RentData = {
    version: 1,
    home: { ...home, advanceFiles: [jpg('adv'), jpg('adv2')] },
    receipts: [receipt(2026, 2, { file: null }), receipt(2026, 1)],
    lastBackupAt: null,
  }
  const bytes: Record<string, Uint8Array> = { adv: new Uint8Array([1]), adv2: new Uint8Array([3]), 'f-2026-1': new Uint8Array([2, 2]) }
  const read = async (id: string) => (bytes[id] ? new Blob([bytes[id] as BlobPart]) : null)

  it('round-trips the data and every file', async () => {
    const zip = await buildBackup(data, read, new Date(2026, 11, 8))
    expect(readZip(zip).map((e) => e.name)).toEqual(['rent.json', 'receipts/advance.jpg', 'receipts/advance-2.jpg', 'receipts/rent-2026-01.jpg'])
    const back = readBackup(zip)
    expect(back.data).toEqual(data)
    expect([...back.files.keys()].sort()).toEqual(['adv', 'adv2', 'f-2026-1'])
    expect(new Uint8Array(await back.files.get('f-2026-1')!.arrayBuffer())).toEqual(bytes['f-2026-1'])
    expect(back.files.get('adv')!.type).toBe('image/jpeg')
  })

  it('keeps a record whose file is missing, without the file link', async () => {
    const zip = await buildBackup(data, async (id) => (id === 'adv' ? null : read(id)))
    expect(readBackup(zip).data.home?.advanceFiles.map((f) => f.id)).toEqual(['adv2'])
  })

  it('refuses a zip that is not a backup', () => {
    expect(() => readBackup(makeZip([{ name: 'x.txt', data: new Uint8Array([1]) }]))).toThrow(BackupError)
    expect(() => readBackup(new Uint8Array([1, 2, 3]))).toThrow(BackupError)
  })
})

describe('filing a multi-page PDF', () => {
  const ym = (year: number, month: number) => ({ year, month })
  const data: RentData = { version: 1, home: { ...home, startDate: '2026-08-01' }, receipts: [receipt(2026, 9)], lastBackupAt: null }
  const today = '2026-12-08'
  const months = receiptMonths(data, today)

  it('offers the months from moving in to now, and starts at the first one without a receipt', () => {
    expect(months).toEqual([ym(2026, 8), ym(2026, 9), ym(2026, 10), ym(2026, 11), ym(2026, 12)])
    expect(firstOpenMonth(data, months)).toEqual(ym(2026, 8))
    // No move-in date: two years back, across the new year.
    const open = receiptMonths({ ...EMPTY_RENT }, '2026-01-15')
    expect([open[0], open.at(-1), open.length]).toEqual([ym(2024, 2), ym(2026, 1), 24])
  })

  it('spreads pages month by month and skips pages past this month', () => {
    const six = spreadPages(Array(6).fill(null), 0, ym(2026, 8), months)
    expect(six).toEqual([ym(2026, 8), ym(2026, 9), ym(2026, 10), ym(2026, 11), ym(2026, 12), null])
  })

  it('moves the later pages along when one page changes, and leaves them when a page is skipped', () => {
    const start = spreadPages(Array(3).fill(null), 0, ym(2026, 8), months)
    expect(spreadPages(start, 1, ym(2026, 10), months)).toEqual([ym(2026, 8), ym(2026, 10), ym(2026, 11)])
    expect(spreadPages(start, 1, null, months)).toEqual([ym(2026, 8), null, ym(2026, 10)])
  })

  it('flags a month picked for two pages', () => {
    expect([...duplicateMonths([ym(2026, 8), null, ym(2026, 8), ym(2026, 9)])]).toEqual(['2026-08'])
    expect(duplicateMonths([ym(2026, 8), null, null]).size).toBe(0)
  })
})

describe('sharing', () => {
  it('writes the statement as one line per month', () => {
    const text = statementText({ title: 'Rent 2026', subtitle: '', lines: [['January', '34,000 · 5 Jan'], ['February', 'Not paid']], total: ['Total', '34,000'] })
    expect(text).toBe('Rent 2026\n\nJanuary: 34,000 · 5 Jan\nFebruary: Not paid\n\nTotal: 34,000')
    expect(statementText({ title: 'T', subtitle: 'Home', lines: [], total: ['Total', '0'] }).split('\n').slice(0, 2)).toEqual(['T', 'Home'])
  })

  it('reports what the share sheet did', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    const use = (nav: unknown) => Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true })
    try {
      use({})
      expect(await share({ text: 'x' })).toBe('unsupported')
      expect(canShareFile('image/jpeg')).toBe(false)

      use({ share: async () => {}, canShare: () => false })
      expect(await share({ text: 'x' })).toBe('shared')
      expect(await share({ files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] })).toBe('unsupported')

      use({ share: async () => Promise.reject(new DOMException('closed', 'AbortError')), canShare: () => true })
      expect(await share({ text: 'x' })).toBe('cancelled')
      expect(canShareFile('image/jpeg')).toBe(true)

      use({ share: async () => Promise.reject(new Error('boom')), canShare: () => true })
      expect(await share({ text: 'x' })).toBe('failed')
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original)
    }
  })
})
