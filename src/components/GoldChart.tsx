import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { priceSteps, type GoldChange } from '../lib/gold'
import { useI18n } from '../lib/i18n'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

const HEIGHT = 176
const PAD = { top: 12, right: 8, bottom: 22, left: 48 }
const DAY = 86_400_000

type Range = 'month' | 'year'

/** yyyy-mm-dd in local time, for formatDate. */
const isoDay = (time: number) => {
  const d = new Date(time)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * How one karat's BAJUS price moved over the last 30 days or 12 months. One series, so no
 * legend: the title and the karat toggle name it, and the list of changes below is the table view.
 */
export function GoldChart({ history, karats }: { history: GoldChange[]; karats: number[] }) {
  const { t, locale, formatMoney, formatNumber, formatDate, shortMonth } = useI18n()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(560)
  const [range, setRange] = useState<Range>('month')
  const [karat, setKarat] = useState(karats[0])
  const [hover, setHover] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const [now] = useState(() => Date.now())
  const from = range === 'month' ? now - 30 * DAY : new Date(new Date(now).setFullYear(new Date(now).getFullYear() - 1)).getTime()
  const points = useMemo(() => priceSteps(history, karat, from, now), [history, karat, from, now])

  if (points.length === 0) return null

  const first = points[0]
  const last = points[points.length - 1]
  const startsLate = first.time > from
  // The changes themselves (not the closing point at "now"), newest first, for the table view.
  const changes = points.slice(0, -1).reverse()

  // y: the window's own low/high with a little air, on round ticks.
  const values = points.map((p) => p.perVori)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const step = niceStep(Math.max(hi - lo, hi * 0.02) / 3)
  const yMin = Math.floor((lo - step * 0.25) / step) * step
  const yMax = Math.ceil((hi + step * 0.25) / step) * step
  const ticks = Array.from({ length: Math.round((yMax - yMin) / step) + 1 }, (_, i) => yMin + i * step)

  const plotW = width - PAD.left - PAD.right
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const x = (time: number) => PAD.left + ((time - from) / (now - from)) * plotW
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH

  // Step-after line: a price holds until the next change.
  const line = points.map((p, i) => (i === 0 ? `M${x(p.time)},${y(p.perVori)}` : `H${x(p.time)} V${y(p.perVori)}`)).join(' ')
  const area = `${line} H${x(last.time)} V${PAD.top + plotH} H${x(first.time)} Z`

  const xTicks = range === 'month' ? weekTicks(from, now) : monthTicks(from, now)
  const minGap = range === 'month' ? 52 : 34
  const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const xLabel = (time: number) => {
    if (range === 'month') return dayFmt.format(time)
    const d = new Date(time)
    return d.getMonth() === 0 ? `${shortMonth(1)} ${formatNumber(d.getFullYear()).slice(-2)}` : shortMonth(d.getMonth() + 1)
  }
  const every = Math.ceil(xTicks.length / Math.max(1, Math.floor(plotW / minGap)))
  const shownTicks = xTicks.filter((_, i) => i % every === 0)

  // A dot on each change, skipping any that would sit within 10px of the last one drawn.
  const markers = changes
    .slice()
    .reverse()
    .reduce<typeof changes>((kept, p) => (kept.length && x(p.time) - x(kept[kept.length - 1].time) < 10 ? kept : [...kept, p]), [])

  const diff = last.perVori - first.perVori
  const pct = first.perVori ? (diff / first.perVori) * 100 : 0
  const TrendIcon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus
  const changeWhen = startsLate
    ? t('goldChangeSince', { date: formatDate(isoDay(first.time)) })
    : t(range === 'month' ? 'goldChangeMonth' : 'goldChangeYear')

  // Hover: the change in effect at the pointer (index into points, never the closing point).
  const hovered = hover !== null ? points[hover] : null
  const hoverX = hover !== null ? Math.max(x(points[hover].time), PAD.left) : 0
  const onMove = (clientX: number, rect: DOMRect) => {
    const time = from + ((clientX - rect.left - PAD.left) / plotW) * (now - from)
    if (time < first.time) return setHover(null)
    let idx = 0
    for (let i = 0; i < points.length - 1; i++) if (points[i].time <= time) idx = i
    setHover(idx)
  }

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="gold-trend-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="gold-trend-title" className="text-sm font-semibold">
          {t('goldTrend')}
        </h3>
        <div className="flex gap-2">
          <ToggleGroup
            type="single"
            className="w-auto"
            value={String(karat)}
            onValueChange={(v) => v && setKarat(Number(v))}
            aria-label={t('goldKaratLabel')}
          >
            {karats.map((k) => (
              <ToggleGroupItem key={k} value={String(k)} className="h-7 px-2.5 text-xs">
                {formatNumber(k)}K
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            type="single"
            className="w-auto"
            value={range}
            onValueChange={(v) => {
              if (!v) return
              setRange(v as Range)
              setHover(null)
            }}
            aria-label={t('goldRangeLabel')}
          >
            <ToggleGroupItem value="month" className="h-7 px-2.5 text-xs">
              {t('goldRangeMonth')}
            </ToggleGroupItem>
            <ToggleGroupItem value="year" className="h-7 px-2.5 text-xs">
              {t('goldRangeYear')}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <p className="flex flex-wrap items-center gap-x-1.5 text-sm tabular">
        <TrendIcon className="size-4 text-gold" aria-hidden="true" />
        {diff === 0 ? (
          <span className="font-medium">{t('goldNoChange')}</span>
        ) : (
          <span className="font-semibold">
            {diff > 0 ? '+' : '−'}
            {formatMoney(Math.abs(diff))} ({diff > 0 ? '+' : '−'}
            {formatNumber(Math.round(Math.abs(pct) * 10) / 10)}%)
          </span>
        )}
        <span className="text-muted-foreground">{changeWhen}</span>
      </p>

      <div className="relative -mx-1 min-w-0" ref={wrapRef}>
        <svg
          className="block touch-pan-y overflow-visible"
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${t('goldChartLabel', { karat })}: ${changes
            .slice()
            .reverse()
            .map((p) => `${formatDate(isoDay(p.time))} ${formatMoney(p.perVori)}`)
            .join(', ')}`}
          onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id="gold-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--gold)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((v, i) => (
            <g key={v}>
              <line
                className={i === 0 ? 'stroke-border' : 'stroke-border/60 [stroke-dasharray:3_3]'}
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(v)}
                y2={y(v)}
              />
              <text className="pointer-events-none fill-muted-foreground text-[11px] tabular" x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end">
                {compact(v, formatNumber)}
              </text>
            </g>
          ))}
          {shownTicks.map((tick) => (
            <text
              key={tick}
              className="pointer-events-none fill-muted-foreground text-[11px] tabular"
              x={x(tick)}
              y={HEIGHT - PAD.bottom + 15}
              textAnchor="middle"
            >
              {xLabel(tick)}
            </text>
          ))}
          <path className="pointer-events-none" d={area} fill="url(#gold-area)" />
          <path className="pointer-events-none fill-none stroke-gold" d={line} strokeWidth={2} strokeLinejoin="round" />
          {markers.map((p) => (
            <circle
              key={p.time}
              className="pointer-events-none fill-gold stroke-card"
              cx={x(p.time)}
              cy={y(p.perVori)}
              r={hovered === p ? 5 : 3.5}
              strokeWidth={2}
            />
          ))}
          <circle className="pointer-events-none fill-gold stroke-card" cx={x(last.time)} cy={y(last.perVori)} r={4} strokeWidth={2} />
          {hovered && (
            <line className="pointer-events-none stroke-foreground/30" x1={hoverX} x2={hoverX} y1={PAD.top} y2={PAD.top + plotH} />
          )}
        </svg>
        {hovered && hover !== null && (
          <div
            className="pointer-events-none absolute z-10 grid min-w-32 -translate-x-1/2 -translate-y-full gap-0.5 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg whitespace-nowrap tabular"
            style={{ left: Math.min(Math.max(hoverX, 70), width - 70), top: Math.max(0, y(hovered.perVori) - 10) }}
          >
            <strong>{formatDate(isoDay(hovered.time))}</strong>
            <span>
              {formatMoney(hovered.perVori)} {t('goldPerVori')}
            </span>
            <span className="text-muted-foreground">{t('goldPerGram', { price: formatMoney(hovered.perGram) })}</span>
            {hover > 0 && points[hover - 1].perVori !== hovered.perVori && (
              <span className="text-muted-foreground">
                {hovered.perVori > points[hover - 1].perVori ? '+' : '−'}
                {formatMoney(Math.abs(hovered.perVori - points[hover - 1].perVori))}
              </span>
            )}
          </div>
        )}
      </div>

      {startsLate && <p className="text-xs text-muted-foreground">{t('goldHistoryStarts', { date: formatDate(isoDay(first.time)) })}</p>}

      <details className="group text-sm">
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
          {t('goldChanges')} ({formatNumber(changes.length)})
        </summary>
        <table className="mt-2 w-full text-xs tabular">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">{t('goldDate')}</th>
              <th className="py-1 text-right font-medium">{t('goldPrice')}</th>
              <th className="py-1 text-right font-medium" aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {changes.map((p, i) => {
              const before = changes[i + 1]
              const delta = before ? p.perVori - before.perVori : 0
              return (
                <tr key={p.time} className="border-t">
                  <td className="py-1.5">{formatDate(isoDay(p.time))}</td>
                  <td className="py-1.5 text-right font-medium">{formatMoney(p.perVori)}</td>
                  <td className="py-1.5 pl-3 text-right text-muted-foreground">
                    {before && delta !== 0 ? `${delta > 0 ? '+' : '−'}${formatMoney(Math.abs(delta))}` : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </details>
    </section>
  )
}

/** Mondays inside the window. */
function weekTicks(from: number, to: number): number[] {
  const d = new Date(from)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7))
  const out: number[] = []
  for (; d.getTime() <= to; d.setDate(d.getDate() + 7)) out.push(d.getTime())
  return out
}

/** The first of each month inside the window. */
function monthTicks(from: number, to: number): number[] {
  const d = new Date(from)
  d.setHours(0, 0, 0, 0)
  d.setDate(1)
  d.setMonth(d.getMonth() + 1)
  const out: number[] = []
  for (; d.getTime() <= to; d.setMonth(d.getMonth() + 1)) out.push(d.getTime())
  return out
}

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)))
  const n = raw / pow
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow
}

function compact(v: number, fmt: (n: number) => string): string {
  if (v >= 1000) return `${fmt(Math.round((v / 1000) * 10) / 10)}k`
  return fmt(v)
}
