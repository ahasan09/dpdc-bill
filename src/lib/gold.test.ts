import { describe, expect, it } from 'vitest'
import { goldFileJson, parseBajusPerGram, perVori, priceSteps, sanitizeGoldPrices } from './gold'

// Trimmed from the real bajus.org/gold-price table.
const row = (karat: string, price: string) => `
  <tr>
    <th scope="row"><h6>
        ${karat} Gold
    </h6></th>
    <td class="align-middle"><p>CADMIUM (HALLMARKED GOLD)</p></td>
    <td class="align-middle text-center"><span class="price">${price} BDT/GRAM</span></td>
  </tr>`
const page = `<table>${row('22 KARAT', '19,455')}${row('21 KARAT', '18,580')}${row('18 KARAT', '15,955')}</table>`

describe('parseBajusPerGram', () => {
  it('reads the price for the asked karat', () => {
    expect(parseBajusPerGram(page, 21)).toBe(18580)
    expect(parseBajusPerGram(page, 22)).toBe(19455)
  })

  it('returns null when the price is missing or implausible', () => {
    expect(parseBajusPerGram('<p>Maintenance</p>', 21)).toBeNull()
    expect(parseBajusPerGram(row('21 KARAT', '12'), 21)).toBeNull()
  })
})

describe('gold price file', () => {
  it('converts grams to vori (11.664 g)', () => {
    expect(perVori(18580)).toBe(216717)
  })

  it('reads several karats, highest first', () => {
    const gold = sanitizeGoldPrices({
      prices: [
        { karat: 21, perGram: 18580 },
        { karat: 22, perGram: 19455 },
        { karat: 18, perGram: 'x' },
      ],
      since: '2026-11-08T16:43:43.967Z',
      source: 'https://www.bajus.org/gold-price',
    })
    expect(gold?.prices.map((p) => [p.karat, p.perVori])).toEqual([
      [22, 226923],
      [21, 216717],
    ])
  })

  it('still reads the older single-price file', () => {
    const gold = sanitizeGoldPrices({ karat: 21, perGram: 18580, since: '2026-11-08T16:43:43.967Z' })
    expect(gold?.prices).toEqual([{ karat: 21, perGram: 18580, perVori: 216717 }])
  })

  it('rejects a broken file and an unsafe source link', () => {
    expect(sanitizeGoldPrices({ prices: [], since: '2026-11-08' })).toBeNull()
    expect(sanitizeGoldPrices({ karat: 21, perGram: 'x', since: 'now' })).toBeNull()
    expect(sanitizeGoldPrices({ karat: 21, perGram: 18580, since: '2026-11-08', source: 'javascript:alert(1)' })?.source).toBe(
      'https://www.bajus.org/gold-price',
    )
  })
})

describe('gold price history', () => {
  const change = (since: string, p22: number, p21: number) => ({
    since,
    prices: [
      { karat: 22, perGram: p22 },
      { karat: 21, perGram: p21 },
    ],
  })
  const file = {
    prices: [
      { karat: 22, perGram: 17460 },
      { karat: 21, perGram: 16675 },
    ],
    since: '2026-11-30T15:46:01.790Z',
    source: 'https://www.bajus.org/gold-price',
    history: [
      change('2026-11-12T16:01:25.180Z', 19030, 18175),
      change('2026-11-08T16:43:43.967Z', 19455, 18580),
      change('2026-11-12T16:01:25.180Z', 1, 1), // duplicate time: first kept
      { since: 'nope', prices: [] },
      change('2026-12-30T00:00:00.000Z', 1, 1), // after the current price: dropped
    ],
  }

  it('keeps valid changes oldest first and closes with the current price', () => {
    const gold = sanitizeGoldPrices(file)!
    expect(gold.history.map((c) => [c.since.slice(0, 10), c.prices[0].perGram])).toEqual([
      ['2026-11-08', 19455],
      ['2026-11-12', 19030],
      ['2026-11-30', 17460],
    ])
  })

  it('treats a file without history as a single change', () => {
    const gold = sanitizeGoldPrices({ ...file, history: undefined })!
    expect(gold.history).toEqual([{ since: file.since, prices: gold.prices }])
  })

  it('writes a file it can read back', () => {
    const gold = sanitizeGoldPrices(file)!
    const text = goldFileJson(gold)
    expect(sanitizeGoldPrices(JSON.parse(text))).toEqual(gold)
    expect(text.split('\n').filter((l) => l.includes('"since":"2026-'))).toHaveLength(3)
  })

  it('builds a step series for one karat inside the window', () => {
    const { history } = sanitizeGoldPrices(file)!
    const t = (iso: string) => Date.parse(iso)
    const from = t('2026-11-10T00:00:00Z')
    const to = t('2026-12-01T00:00:00Z')
    expect(priceSteps(history, 21, from, to).map((p) => [p.time, p.perGram])).toEqual([
      [from, 18580], // in effect when the window opens
      [t('2026-11-12T16:01:25.180Z'), 18175],
      [t('2026-11-30T15:46:01.790Z'), 16675],
      [to, 16675],
    ])
    // Window opening before the first record starts at that record.
    expect(priceSteps(history, 22, t('2026-10-01T00:00:00Z'), to)[0].time).toBe(t('2026-11-08T16:43:43.967Z'))
    // Nothing known yet.
    expect(priceSteps(history, 22, 0, t('2026-11-01T00:00:00Z'))).toEqual([])
  })
})
