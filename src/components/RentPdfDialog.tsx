import { LoaderCircle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useI18n, type MessageKey } from '../lib/i18n'
import { MAX_SPLIT_PAGES, renderPdfPages } from '../lib/pdfPages'
import { PdfReadError } from '../lib/pdfText'
import {
  duplicateMonths,
  firstOpenMonth,
  monthKey,
  receiptFor,
  receiptMonths,
  spreadPages,
  type RentData,
  type YearMonth,
} from '../lib/rent'
import { todayIso } from '../lib/userData'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { DialogFooter } from './ui/dialog'
import { FieldMessage } from './ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

export interface FiledPage {
  blob: Blob
  month: YearMonth
  page: number
}

const readErrors: Record<PdfReadError['reason'], MessageKey> = {
  tooBig: 'errTooBig',
  notPdf: 'errNotPdf',
  protected: 'errProtected',
  broken: 'errBroken',
}

const SKIP = 'skip'

/**
 * Splits one scanned PDF into its pages and files each page as a month's receipt.
 * Pages follow on month by month from the first, and each can be moved or skipped.
 */
export function RentPdfDialog({
  file,
  data,
  onClose,
  onSave,
}: {
  file: File | null
  data: RentData
  onClose: () => void
  onSave: (pages: FiledPage[]) => Promise<void>
}) {
  const { t } = useI18n()
  return (
    <Dialog open={file !== null} onClose={onClose} title={t('rentPdfTitle')} subtitle={file?.name} wide>
      {file && <PdfPages key={`${file.name}-${file.size}-${file.lastModified}`} file={file} data={data} onClose={onClose} onSave={onSave} />}
    </Dialog>
  )
}

type Read =
  | { status: 'reading'; done: number; total: number }
  | { status: 'error'; message: MessageKey }
  | { status: 'ready'; pages: { blob: Blob; url: string }[]; truncated: boolean }

function PdfPages({
  file,
  data,
  onClose,
  onSave,
}: {
  file: File
  data: RentData
  onClose: () => void
  onSave: (pages: FiledPage[]) => Promise<void>
}) {
  const { t, formatPeriod, formatNumber } = useI18n()
  const months = useMemo(() => receiptMonths(data, todayIso()), [data])
  const [read, setRead] = useState<Read>({ status: 'reading', done: 0, total: 0 })
  const [assigned, setAssigned] = useState<(YearMonth | null)[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const run = { cancelled: false, urls: [] as string[] }
    renderPdfPages(file, (done, total) => !run.cancelled && setRead({ status: 'reading', done, total }))
      .then(({ pages: blobs, totalPages }) => {
        if (run.cancelled) return
        const pages = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))
        run.urls = pages.map((p) => p.url)
        setAssigned(spreadPages(pages.map(() => null), 0, firstOpenMonth(data, months), months))
        setRead({ status: 'ready', pages, truncated: totalPages > blobs.length })
      })
      .catch((error) => {
        if (!run.cancelled) setRead({ status: 'error', message: error instanceof PdfReadError ? readErrors[error.reason] : 'errBroken' })
      })
    return () => {
      run.cancelled = true
      run.urls.forEach((u) => URL.revokeObjectURL(u))
    }
    // Read the file once; the month list doesn't change while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  if (read.status === 'reading') {
    return (
      <div className="grid place-items-center gap-3 py-10 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-6 animate-spin" aria-hidden="true" />
        {read.total ? t('rentPdfReading', { done: read.done, total: read.total }) : t('rentPdfOpening')}
      </div>
    )
  }
  if (read.status === 'error') {
    return (
      <>
        <FieldMessage tone="error" role="alert" className="text-sm">
          {t(read.message)}
        </FieldMessage>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('close')}
          </Button>
        </DialogFooter>
      </>
    )
  }

  const dups = duplicateMonths(assigned)
  const count = assigned.filter(Boolean).length
  const replacing = assigned.filter((m) => m && receiptFor(data, m.year, m.month)).length

  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (dups.size || !count) return
        setSaving(true)
        try {
          await onSave(
            read.pages.flatMap((p, i) => {
              const month = assigned[i]
              return month ? [{ blob: p.blob, month, page: i + 1 }] : []
            }),
          )
        } finally {
          setSaving(false)
        }
      }}
    >
      <p className="text-sm text-muted-foreground">
        {t('rentPdfHint', { count: read.pages.length })}
        {read.truncated && ` ${t('rentPdfTruncated', { max: MAX_SPLIT_PAGES })}`}
      </p>

      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {read.pages.map((p, i) => {
          const month = assigned[i]
          const existing = month && receiptFor(data, month.year, month.month)
          const dup = month && dups.has(monthKey(month))
          return (
            <li key={p.url} className="flex gap-3 rounded-lg border p-2.5">
              <a href={p.url} target="_blank" rel="noopener" className="shrink-0" aria-label={t('rentPdfOpenPage', { page: i + 1 })}>
                <img src={p.url} alt="" className="h-24 w-[4.5rem] rounded border bg-white object-cover object-top" />
              </a>
              <div className="grid min-w-0 flex-1 content-start gap-1.5">
                <span className="text-sm font-semibold">{t('rentPdfPage', { page: formatNumber(i + 1) })}</span>
                <Select
                  value={month ? monthKey(month) : SKIP}
                  onValueChange={(v) => {
                    const picked = v === SKIP ? null : (months.find((m) => monthKey(m) === v) ?? null)
                    setAssigned((cur) => spreadPages(cur, i, picked, months))
                  }}
                >
                  <SelectTrigger aria-label={t('rentPdfMonthFor', { page: i + 1 })} aria-invalid={!!dup}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SKIP}>{t('rentPdfSkip')}</SelectItem>
                    {months
                      .slice()
                      .reverse()
                      .map((m) => (
                        <SelectItem key={monthKey(m)} value={monthKey(m)}>
                          {formatPeriod(m.year, m.month)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {dup ? (
                  <FieldMessage tone="error">{t('rentPdfDuplicate')}</FieldMessage>
                ) : existing ? (
                  <FieldMessage tone="warn">{t('rentPdfReplaces')}</FieldMessage>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>

      {replacing > 0 && !dups.size && <FieldMessage tone="warn">{t('rentPdfReplacesCount', { count: replacing })}</FieldMessage>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={saving || dups.size > 0 || count === 0}>
          {t('rentPdfSave', { count })}
        </Button>
      </DialogFooter>
    </form>
  )
}
