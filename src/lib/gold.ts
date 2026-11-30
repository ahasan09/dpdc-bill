/**
 * Bangladesh gold price as set by BAJUS (Bangladesh Jewellers Association).
 *
 * bajus.org sends no CORS headers, so the browser can't read it. A scheduled
 * scheduled job on a Mac (scripts/sync-gold.sh → scripts/fetch-gold.ts) reads
 * the page and publishes gold.json next to the app; the card reads that file.
 */

export const BAJUS_URL = 'https://www.bajus.org/gold-price'

/** 1 vori (ভরি) = 16 ana = 11.664 g */
export const GRAMS_PER_VORI = 11.664

/** Karats shown in the card, highest first. */
export const KARATS = [22, 21] as const

export interface KaratPrice {
  karat: number
  /** taka per gram, as BAJUS lists it */
  perGram: number
  /** taka per vori, rounded */
  perVori: number
}

export interface GoldChange {
  /** ISO time these prices were first seen on bajus.org */
  since: string
  prices: KaratPrice[]
}

export interface GoldPrices {
  prices: KaratPrice[]
  /** ISO time these prices were first seen on bajus.org */
  since: string
  source: string
  /** Every price change the sync job has seen, oldest first; the last one is the current price. */
  history: GoldChange[]
}

/** Reads "21 KARAT Gold … 18,580 BDT/GRAM" from the BAJUS page. Returns null if the layout changed. */
export function parseBajusPerGram(html: string, karat: number): number | null {
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
  const match = new RegExp(`\\b${karat} KARAT Gold\\b.{0,200}?([\\d,]+(?:\\.\\d+)?) BDT/GRAM`, 'i').exec(text)
  if (!match) return null
  const value = Number(match[1].replace(/,/g, ''))
  // Sanity range so a layout change can't publish nonsense.
  return Number.isFinite(value) && value >= 1000 && value <= 200000 ? value : null
}

export function perVori(perGram: number): number {
  return Math.round(perGram * GRAMS_PER_VORI)
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const toKaratPrice = (v: unknown): KaratPrice | null =>
  isObj(v) && typeof v.karat === 'number' && typeof v.perGram === 'number' && v.perGram > 0
    ? { karat: v.karat, perGram: v.perGram, perVori: perVori(v.perGram) }
    : null

const toKaratPrices = (list: unknown[]): KaratPrice[] =>
  list
    .map(toKaratPrice)
    .filter((p): p is KaratPrice => p !== null)
    .sort((a, b) => b.karat - a.karat)

const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))

const toChange = (v: unknown): GoldChange | null => {
  if (!isObj(v) || !isTime(v.since) || !Array.isArray(v.prices)) return null
  const prices = toKaratPrices(v.prices)
  return prices.length ? { since: v.since, prices } : null
}

/** Defensive parse of gold.json. Also reads the older single-price file ({ karat, perGram, … }). */
export function sanitizeGoldPrices(raw: unknown): GoldPrices | null {
  if (!isObj(raw)) return null
  const prices = toKaratPrices(Array.isArray(raw.prices) ? raw.prices : [raw])
  const { since, source } = raw
  if (!prices.length || !isTime(since)) return null

  // Oldest first, one entry per time, never past the current price; the current price always closes it.
  const now = Date.parse(since)
  const history = (Array.isArray(raw.history) ? raw.history : [])
    .map(toChange)
    .filter((c): c is GoldChange => c !== null && Date.parse(c.since) < now)
    .sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
    .filter((c, i, all) => i === 0 || Date.parse(c.since) !== Date.parse(all[i - 1].since))
  history.push({ since, prices })

  return {
    prices,
    since,
    source: typeof source === 'string' && /^https:\/\//.test(source) ? source : BAJUS_URL,
    history,
  }
}

/**
 * gold.json as the sync job writes it: the current price on top for older readers,
 * then the history with one change per line so the file stays easy to diff.
 */
export function goldFileJson(gold: Pick<GoldPrices, 'prices' | 'since' | 'source' | 'history'>): string {
  const slim = (prices: KaratPrice[]) => prices.map(({ karat, perGram }) => ({ karat, perGram }))
  const head = JSON.stringify({ prices: gold.prices, since: gold.since, source: gold.source }, null, 2).slice(0, -2)
  const rows = gold.history.map((c) => `    ${JSON.stringify({ since: c.since, prices: slim(c.prices) })}`)
  return `${head},\n  "history": [\n${rows.join(',\n')}\n  ]\n}\n`
}

export interface PricePoint {
  /** ms since epoch */
  time: number
  perVori: number
  perGram: number
}

/**
 * The price of one karat over [from, to] as a step series: the price already in effect at
 * `from` (when known), every change inside the window, and a closing point at `to`.
 * Empty when nothing is known before `to`.
 */
export function priceSteps(history: GoldChange[], karat: number, from: number, to: number): PricePoint[] {
  const points: PricePoint[] = []
  for (const change of history) {
    const price = change.prices.find((p) => p.karat === karat)
    if (!price) continue
    const time = Date.parse(change.since)
    if (time > to) break
    const point = { time: Math.max(time, from), perVori: price.perVori, perGram: price.perGram }
    if (points.length && points[points.length - 1].time === point.time) points[points.length - 1] = point
    else points.push(point)
  }
  const last = points[points.length - 1]
  if (last && last.time < to) points.push({ ...last, time: to })
  return points
}
