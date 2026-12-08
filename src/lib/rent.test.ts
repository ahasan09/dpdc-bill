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
  removeReceipt,
  rentYears,
  sanitizeRentData,
  upsertReceipt,
  yearSummary,
  type RentData,
  type RentReceipt,
} from './rent'
import { buildBackup, readBackup, BackupError } from './rentBackup'
import { fileType } from './receiptFile'
import { crc32, makeZip, readZip } from './zip'

const jpg = (id: string) => ({ id, name: `${id}.jpg`, type: 'image/jpeg', size: 3 })
const receipt = (year: number, month: number, extra: Partial<RentReceipt> = {}): RentReceipt => ({
  id: `r-${year}-${month}`,
  year,
  month,
  amount: 25000,
  paidOn: `${year}-${String(month).padStart(2, '0')}-05`,
  note: '',
  file: jpg(`f-${year}-${month}`),
  addedAt: 1,
  ...extra,
})
const home = {
  name: 'Flat',
  monthlyRent: 25000,
  startDate: '2025-03-15',
  advance: 50000,
  advancePaidOn: '2025-03-01',
  advanceNote: '',
  advanceFile: jpg('adv'),
}

describe('rent data', () => {
  it('keeps one receipt per month, newest first, and drops broken records', () => {
    const data = sanitizeRentData({
      home: { ...home, monthlyRent: -5, advanceFile: { id: 'x', type: 'text/html' } },
      receipts: [receipt(2026, 1), receipt(2026, 3), { ...receipt(2026, 1), id: 'dup' }, { id: 'bad', year: 2026, month: 13 }, null],
    })
    expect(data.receipts.map((r) => [r.year, r.month])).toEqual([
      [2026, 3],
      [2026, 1],
    ])
    expect(data.home?.monthlyRent).toBeNull()
    expect(data.home?.advanceFile).toBeNull()
    expect(sanitizeRentData('nope')).toEqual(EMPTY_RENT)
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
    const data: RentData = { version: 1, home, receipts: [receipt(2025, 4), receipt(2025, 6)] }
    const today = '2025-08-10'
    expect(monthState(data, 2025, 2, today)).toBe('before')
    expect(monthState(data, 2025, 3, today)).toBe('due') // moved in mid-March
    expect(monthState(data, 2025, 4, today)).toBe('paid')
    expect(monthState(data, 2025, 8, today)).toBe('due')
    expect(monthState(data, 2025, 9, today)).toBe('upcoming')
    expect(yearSummary(data, 2025, today)).toEqual({ paid: 2, due: 6, total: 50000, missing: 4 })
  })

  it('lists years from moving in to now, and names files for download', () => {
    const data: RentData = { version: 1, home, receipts: [] }
    expect(rentYears(data, '2026-12-08')).toEqual([2025, 2026])
    expect(rentYears(EMPTY_RENT, '2026-12-08')).toEqual([2026])
    expect(friendlyName(jpg('a'), { year: 2026, month: 1 })).toBe('rent-2026-01.jpg')
    expect(friendlyName({ ...jpg('a'), type: 'application/pdf' })).toBe('advance.pdf')
    expect([...fileIds({ version: 1, home, receipts: [receipt(2026, 1)] })].sort()).toEqual(['adv', 'f-2026-1'])
  })

  it('guesses a missing file type from the extension', () => {
    expect(fileType({ type: '', name: 'IMG_1.HEIC' })).toBe('image/heic')
    expect(fileType({ type: 'image/PNG', name: 'x' })).toBe('image/png')
    expect(fileType({ type: '', name: 'notes.txt' })).toBe('')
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
  const data: RentData = { version: 1, home, receipts: [receipt(2026, 2, { file: null }), receipt(2026, 1)] }
  const bytes: Record<string, Uint8Array> = { adv: new Uint8Array([1]), 'f-2026-1': new Uint8Array([2, 2]) }
  const read = async (id: string) => (bytes[id] ? new Blob([bytes[id] as BlobPart]) : null)

  it('round-trips the data and every file', async () => {
    const zip = await buildBackup(data, read, new Date(2026, 11, 8))
    expect(readZip(zip).map((e) => e.name)).toEqual(['rent.json', 'receipts/advance.jpg', 'receipts/rent-2026-01.jpg'])
    const back = readBackup(zip)
    expect(back.data).toEqual(data)
    expect([...back.files.keys()].sort()).toEqual(['adv', 'f-2026-1'])
    expect(new Uint8Array(await back.files.get('f-2026-1')!.arrayBuffer())).toEqual(bytes['f-2026-1'])
    expect(back.files.get('adv')!.type).toBe('image/jpeg')
  })

  it('keeps a record whose file is missing, without the file link', async () => {
    const zip = await buildBackup(data, async (id) => (id === 'adv' ? null : read(id)))
    expect(readBackup(zip).data.home?.advanceFile).toBeNull()
  })

  it('refuses a zip that is not a backup', () => {
    expect(() => readBackup(makeZip([{ name: 'x.txt', data: new Uint8Array([1]) }]))).toThrow(BackupError)
    expect(() => readBackup(new Uint8Array([1, 2, 3]))).toThrow(BackupError)
  })
})

describe('filing a multi-page PDF', () => {
  const ym = (year: number, month: number) => ({ year, month })
  const data: RentData = { version: 1, home: { ...home, startDate: '2026-08-01' }, receipts: [receipt(2026, 9)] }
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
