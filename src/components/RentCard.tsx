import {
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  FileStack,
  FileText,
  House,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useFileUrl, useRent } from '../hooks/useRent'
import { buildReminderIcs, downloadFile } from '../lib/calendar'
import { useI18n } from '../lib/i18n'
import {
  addMonthsToDate,
  amountGap,
  backupIsStale,
  daysUntil,
  dueDate,
  EMPTY_HOME,
  MAX_ADVANCE_FILES,
  monthState,
  receiptFor,
  removeReceipt,
  rentBreakdown,
  rentChangeMonths,
  rentFor,
  rentYears,
  upcomingRent,
  upsertReceipt,
  yearSummary,
  type RentHome,
  type RentReceipt,
  type StoredFile,
} from '../lib/rent'
import { BackupError } from '../lib/rentBackup'
import { newId, todayIso } from '../lib/userData'
import { Dialog } from './Dialog'
import { DocumentDialog, HomeDialog, type DocValues, type HomeDetails } from './RentDialogs'
import { RentPdfDialog, type FiledPage } from './RentPdfDialog'
import { RentStatementDialog } from './RentStatementDialog'
import { useToast } from './Toast'
import { Button } from './ui/button'
import { Field } from './ui/field'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { DialogFooter } from './ui/dialog'
import { Card, CardHeader, CardTitle } from './ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Skeleton } from './ui/skeleton'
import { cn } from '@/lib/utils'

const ORDINALS = new Intl.PluralRules('en', { type: 'ordinal' })
const SUFFIX: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }
/** 10 → "10th" */
const ordinal = (n: number) => `${n}${SUFFIX[ORDINALS.select(n)] ?? 'th'}`

type Open = { kind: 'home' } | { kind: 'advance' } | { kind: 'terms' } | { kind: 'statement' } | { kind: 'reminder' } | { kind: 'month'; year: number; month: number } | null

/** House rent: the home, its advance copy, and a receipt for each month. Stored only on this device. */
export function RentCard() {
  const { t, lang, formatMoney, formatDate, formatNumber, formatPeriod, shortMonth, relativeTime } = useI18n()
  const toast = useToast()
  const { data, status, update, addFile, addImage, exportBackup, importBackup } = useRent()
  const today = todayIso()
  const years = rentYears(data, today)
  const [pickedYear, setPickedYear] = useState<number | null>(null)
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : years[years.length - 1]
  const [open, setOpen] = useState<Open>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const pdfRef = useRef<HTMLInputElement>(null)
  const [pdf, setPdf] = useState<File | null>(null)

  const home = data.home
  // What is paid this month; a saved rise that starts later is shown separately until then.
  const nowRent = home ? rentFor(home, Number(today.slice(0, 4)), Number(today.slice(5, 7))) : null
  const split = nowRent ? rentBreakdown(nowRent) : null
  const nextRent = home ? upcomingRent(home, today) : null
  const dueDayText = home ? (lang === 'en' ? ordinal(home.dueDay) : formatNumber(home.dueDay)) : ''
  const summary = yearSummary(data, year, today)
  const openReceipt = open?.kind === 'month' ? receiptFor(data, open.year, open.month) : undefined
  const openTerms = open?.kind === 'month' && home ? rentFor(home, open.year, open.month) : null
  const openRent = openTerms?.monthlyRent ?? null
  const [openedAt] = useState(() => Date.now())
  const backupStale = backupIsStale(data, openedAt)

  /** Runs a storage write and reports failure; returns whether it worked. */
  async function save(fn: Parameters<typeof update>[0], message?: string) {
    try {
      await update(fn)
      if (message) toast(message)
      return true
    } catch {
      toast(t('rentStorageError'), { tone: 'error' })
      return false
    }
  }

  async function saveHome(details: HomeDetails) {
    if (await save((d) => ({ ...d, home: { ...(d.home ?? EMPTY_HOME), ...details } }), t('rentHomeSaved'))) setOpen(null)
  }

  async function saveAdvance(v: DocValues) {
    const ok = await save(
      (d) => ({
        ...d,
        home: { ...(d.home ?? EMPTY_HOME), advance: v.amount, advancePaidOn: v.paidOn, advanceNote: v.note, advanceFiles: v.files },
      }),
      t('rentSaved'),
    )
    if (ok) setOpen(null)
  }

  async function saveMonth(year: number, month: number, v: DocValues) {
    const existing = receiptFor(data, year, month)
    const receipt: RentReceipt = {
      id: existing?.id ?? newId(),
      year,
      month,
      amount: v.amount,
      serviceCharge: v.serviceCharge,
      paidOn: v.paidOn,
      note: v.note,
      file: v.files[0] ?? null,
      addedAt: existing?.addedAt ?? Date.now(),
    }
    if (await save((d) => upsertReceipt(d, receipt), t('rentSaved'))) setOpen(null)
  }

  async function deleteMonth(receipt: RentReceipt) {
    if (!window.confirm(t('rentDeleteConfirm', { month: formatPeriod(receipt.year, receipt.month) }))) return
    if (await save((d) => removeReceipt(d, receipt.id), t('rentDeleted'))) setOpen(null)
  }

  /** Files each picked PDF page as its month's receipt, keeping any details already saved for that month. */
  async function savePages(pages: FiledPage[]) {
    let stored: { page: FiledPage; file: Awaited<ReturnType<typeof addImage>> }[]
    try {
      stored = []
      for (const page of pages) stored.push({ page, file: await addImage(page.blob, `${pdf?.name.replace(/\.pdf$/i, '') ?? 'scan'}-p${page.page}.jpg`) })
    } catch {
      toast(t('rentStorageError'), { tone: 'error' })
      return
    }
    const ok = await save(
      (d) =>
        stored.reduce((acc, { page, file }) => {
          const existing = receiptFor(acc, page.month.year, page.month.month)
          const rent = acc.home ? rentFor(acc.home, page.month.year, page.month.month) : null
          return upsertReceipt(acc, {
            id: existing?.id ?? newId(),
            year: page.month.year,
            month: page.month.month,
            amount: existing ? existing.amount : (rent?.monthlyRent ?? null),
            serviceCharge: existing ? existing.serviceCharge : (rent?.serviceCharge ?? null),
            paidOn: existing?.paidOn ?? null,
            note: existing?.note ?? '',
            file,
            addedAt: existing?.addedAt ?? Date.now(),
          })
        }, d),
      t('rentPdfSaved', { count: stored.length }),
    )
    if (ok) {
      setPdf(null)
      // Show the year the last page went to.
      const last = pages.at(-1)
      if (last) setPickedYear(last.month.year)
    }
  }

  async function onImport(file: File | undefined) {
    if (!file) return
    if ((home || data.receipts.length) && !window.confirm(t('rentImportConfirm'))) return
    try {
      await importBackup(file)
      toast(t('rentImported'))
    } catch (error) {
      toast(error instanceof BackupError ? t('rentImportError') : t('rentStorageError'), { tone: 'error' })
    }
  }

  async function onExport() {
    try {
      await exportBackup()
    } catch {
      toast(t('rentStorageError'), { tone: 'error' })
    }
  }

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t('moreOptions')}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {home && (
          <>
            <DropdownMenuItem onSelect={() => setOpen({ kind: 'home' })}>
              <Pencil /> {t('rentEditHome')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setOpen({ kind: 'statement' })}>
              <ReceiptText /> {t('rentStatement', { year: formatNumber(year) })}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setOpen({ kind: 'reminder' })}>
              <CalendarPlus /> {t('rentReminder')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem disabled={!home && data.receipts.length === 0} onSelect={onExport}>
          <Download /> {t('rentExport')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => importRef.current?.click()}>
          <Upload /> {t('rentImport')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <Card aria-labelledby="rent-title" aria-busy={status === 'loading'}>
      <CardHeader>
        <CardTitle id="rent-title" className="min-w-0">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-secondary text-primary" aria-hidden="true">
            <House className="size-4" />
          </span>
          <span className="truncate">{home?.name || t('rentTitle')}</span>
        </CardTitle>
        {status === 'ready' && home && (
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" aria-label={t('rentPdfButton')} onClick={() => pdfRef.current?.click()}>
              <FileStack /> <span className="hidden min-[400px]:inline">{t('rentPdfButton')}</span>
            </Button>
            {menu}
          </div>
        )}
        {status === 'ready' && !home && menu}
        <input
          ref={pdfRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            setPdf(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
        />
        <input
          ref={importRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            void onImport(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </CardHeader>

      {status === 'loading' ? (
        <Skeleton className="h-72 rounded-lg" />
      ) : status === 'error' ? (
        <p className="text-sm text-muted-foreground" role="alert">
          {t('rentLoadError')}
        </p>
      ) : !home ? (
        <button
          type="button"
          className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed bg-muted/40 px-6 py-10 text-center outline-none transition-colors hover:border-primary/50 hover:bg-secondary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={() => setOpen({ kind: 'home' })}
        >
          <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
            <House className="size-5" />
          </span>
          <span className="font-semibold">{t('rentSetUp')}</span>
          <span className="max-w-md text-sm text-muted-foreground">{t('rentIntro')}</span>
        </button>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
            <div className="grid grid-cols-1 gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-1">
                <dl className="grid grid-cols-2 content-start gap-x-3 gap-y-2.5 rounded-lg border p-3.5 text-sm tabular">
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('rentMonthly')}</dt>
                    <dd className="text-lg font-semibold">{nowRent?.monthlyRent != null ? formatMoney(nowRent.monthlyRent) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('rentAdvance')}</dt>
                    <dd className="text-lg font-semibold">{home.advance != null ? formatMoney(home.advance) : '—'}</dd>
                  </div>
                  {split && (
                    <div className="col-span-2">
                      <dt className="sr-only">{t('rentServiceCharge')}</dt>
                      <dd className="text-xs text-muted-foreground">
                        {t('rentSplit', { rent: formatMoney(split.rent), service: formatMoney(split.service) })}
                      </dd>
                    </div>
                  )}
                  {nextRent?.monthlyRent != null && (
                    <div className="col-span-2">
                      <dt className="sr-only">{t('rentChangeFrom')}</dt>
                      <dd className="text-xs font-medium text-warning">
                        {t('rentUpcoming', { rent: formatMoney(nextRent.monthlyRent), month: formatPeriod(nextRent.from.year, nextRent.from.month) })}
                      </dd>
                    </div>
                  )}
                  <div className="col-span-2">
                    <dt className="sr-only">{t('rentStart')}</dt>
                    <dd className="text-xs text-muted-foreground">
                      {home.startDate ? t('rentSince', { date: formatDate(home.startDate) }) : t('rentNoStart')}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="sr-only">{t('rentDueDay')}</dt>
                    <dd className="text-xs text-muted-foreground">
                      {t('rentDueBy', { day: dueDayText })}
                      {home.noticeMonths != null && ` · ${t('rentNoticeLine', { count: home.noticeMonths })}`}
                    </dd>
                  </div>
                  {(home.terms || home.noticeMonths != null) && (
                    <div className="col-span-2 min-w-0">
                      <dt className="sr-only">{t('rentTerms')}</dt>
                      <dd className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
                        {home.terms && <span className="min-w-0 truncate">{home.terms}</span>}
                        <button
                          type="button"
                          className="shrink-0 font-medium text-foreground underline underline-offset-4"
                          onClick={() => setOpen({ kind: 'terms' })}
                        >
                          {t('rentViewTerms')}
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>
                <AdvanceTile
                  files={home.advanceFiles}
                  paidOn={home.advancePaidOn}
                  onOpen={() => setOpen({ kind: 'advance' })}
                />
              </div>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                {backupStale ? (
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                )}
                <span>
                  {data.lastBackupAt == null
                    ? t('rentDeviceOnly')
                    : t(backupStale ? 'rentBackupOld' : 'rentBackupRecent', { when: relativeTime(data.lastBackupAt) })}{' '}
                  <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={onExport}>
                    {t('rentExport')}
                  </button>
                </span>
              </p>
            </div>

            <section className="grid gap-3" aria-labelledby="rent-year-title">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('rentPrevYear')}
                    disabled={year === years[0]}
                    onClick={() => setPickedYear(year - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <h3 id="rent-year-title" className="min-w-14 text-center text-base font-semibold tabular">
                    {formatNumber(year)}
                  </h3>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('rentNextYear')}
                    disabled={year === years[years.length - 1]}
                    onClick={() => setPickedYear(year + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
                <p className="text-sm tabular" role="status">
                  <span className="font-semibold">{t('rentYearSummary', { paid: summary.paid, due: summary.due })}</span>
                  {summary.total > 0 && <span className="text-muted-foreground"> · {formatMoney(summary.total)}</span>}
                  {summary.missing > 0 && <span className="text-destructive"> · {t('rentMissing', { count: summary.missing })}</span>}
                  {summary.odd > 0 && <span className="text-warning"> · {t('rentOdd', { count: summary.odd })}</span>}
                </p>
              </div>

              <ol className="grid grid-cols-3 gap-2 min-[480px]:grid-cols-4 md:grid-cols-6 lg:grid-cols-4">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
                  const receipt = receiptFor(data, year, month)
                  return (
                    <li key={month}>
                      <MonthTile
                        label={shortMonth(month)}
                        fullLabel={formatPeriod(year, month)}
                        state={monthState(data, year, month, today)}
                        receipt={receipt}
                        gap={receipt ? amountGap(data, receipt) : null}
                        dueIn={daysUntil(dueDate(home.dueDay, year, month), today)}
                        onOpen={() => setOpen({ kind: 'month', year, month })}
                      />
                    </li>
                  )
                })}
              </ol>
            </section>
          </div>
        </>
      )}

      <RentPdfDialog file={pdf} data={data} onClose={() => setPdf(null)} onSave={savePages} />

      <RentStatementDialog open={open?.kind === 'statement'} data={data} year={year} today={today} onClose={() => setOpen(null)} />

      <HomeDialog
        open={open?.kind === 'home'}
        home={home}
        months={rentChangeMonths(data, today)}
        thisMonth={today.slice(0, 7)}
        onClose={() => setOpen(null)}
        onSave={saveHome}
      />

      {home && (
        <TermsDialog
          open={open?.kind === 'terms'}
          home={home}
          dueDayText={dueDayText}
          today={today}
          onClose={() => setOpen(null)}
          onEdit={() => setOpen({ kind: 'home' })}
        />
      )}

      {home && <ReminderDialog open={open?.kind === 'reminder'} home={home} dueDayText={dueDayText} onClose={() => setOpen(null)} />}

      <DocumentDialog
        open={open?.kind === 'advance'}
        title={t('rentAdvanceCopy')}
        subtitle={home?.name || undefined}
        initial={
          home && (home.advance != null || home.advanceFiles.length > 0 || home.advancePaidOn)
            ? { amount: home.advance, serviceCharge: null, paidOn: home.advancePaidOn, note: home.advanceNote, files: home.advanceFiles }
            : null
        }
        defaultAmount={null}
        maxFiles={MAX_ADVANCE_FILES}
        onClose={() => setOpen(null)}
        onSave={saveAdvance}
        addFile={addFile}
      />

      <DocumentDialog
        open={open?.kind === 'month'}
        title={t('rentReceiptTitle')}
        subtitle={open?.kind === 'month' ? formatPeriod(open.year, open.month) : undefined}
        initial={
          openReceipt
            ? {
                amount: openReceipt.amount,
                serviceCharge: openReceipt.serviceCharge,
                paidOn: openReceipt.paidOn,
                note: openReceipt.note,
                files: openReceipt.file ? [openReceipt.file] : [],
              }
            : null
        }
        defaultAmount={openRent}
        expectedAmount={openRent}
        // Only homes that split out a service charge are asked for it on the receipt.
        service={
          openTerms?.serviceCharge != null || openReceipt?.serviceCharge != null
            ? { defaultAmount: openTerms?.serviceCharge ?? null }
            : undefined
        }
        downloadAs={open?.kind === 'month' ? open : undefined}
        onClose={() => setOpen(null)}
        onSave={(v) => (open?.kind === 'month' ? saveMonth(open.year, open.month, v) : Promise.resolve())}
        onDelete={openReceipt ? () => deleteMonth(openReceipt) : undefined}
        addFile={addFile}
      />
    </Card>
  )
}

function Thumb({ file, className }: { file: StoredFile; className?: string }) {
  const url = useFileUrl(file)
  const isImage = file.type.startsWith('image/') && file.type !== 'image/heic' && file.type !== 'image/heif'
  if (isImage && url) return <img src={url} alt="" className={cn('object-cover', className)} />
  return (
    <span className={cn('grid place-items-center bg-muted text-muted-foreground', className)}>
      <FileText className="size-5" />
    </span>
  )
}

/** The agreement in full: when the rent is due, the notice to give, and the other terms as written. */
function TermsDialog({
  open,
  home,
  dueDayText,
  today,
  onClose,
  onEdit,
}: {
  open: boolean
  home: RentHome
  dueDayText: string
  today: string
  onClose: () => void
  onEdit: () => void
}) {
  const { t, formatDate } = useI18n()
  return (
    <Dialog open={open} onClose={onClose} title={t('rentTermsTitle')} subtitle={home.name || undefined}>
      <div className="grid grid-cols-1 gap-3 text-sm">
        <p>{t('rentDueBy', { day: dueDayText })}</p>
        {home.noticeMonths != null && (
          <p>
            {t('rentNoticeLine', { count: home.noticeMonths })}
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t('rentNoticeToday', { date: formatDate(addMonthsToDate(today, home.noticeMonths)) })}
            </span>
          </p>
        )}
        {home.terms && <p className="whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 leading-relaxed">{home.terms}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onEdit}>
          <Pencil /> {t('edit')}
        </Button>
        <Button type="button" onClick={onClose}>
          {t('close')}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

const EARLY_KEY = 'dpdc-bill-check:rent-reminder-early'
const EARLY_CHOICES = [0, 1, 2, 3, 5, 7]

/** Makes a calendar file with a repeating "pay the rent" event on the due day, and one a few days ahead if wanted. */
function ReminderDialog({ open, home, dueDayText, onClose }: { open: boolean; home: RentHome; dueDayText: string; onClose: () => void }) {
  const { t } = useI18n()
  const toast = useToast()
  const id = useId()
  const [early, setEarly] = useState(() => {
    try {
      const saved = localStorage.getItem(EARLY_KEY)
      const n = Number(saved)
      return saved !== null && EARLY_CHOICES.includes(n) ? n : 3
    } catch {
      return 3
    }
  })

  function add() {
    try {
      localStorage.setItem(EARLY_KEY, String(early))
    } catch {
      /* ignore */
    }
    const appUrl = window.location.origin + window.location.pathname
    downloadFile(
      'rent-reminder.ics',
      buildReminderIcs({
        day: home.dueDay,
        title: home.name ? t('rentReminderTitleFor', { name: home.name }) : t('rentReminderTitle'),
        description: `${t('rentDueBy', { day: dueDayText })}. ${appUrl}#rent`,
        url: `${appUrl}#rent`,
        early: {
          days: early,
          title: home.name ? t('rentReminderEarlyTitleFor', { day: dueDayText, name: home.name }) : t('rentReminderEarlyTitle', { day: dueDayText }),
        },
      }),
      'text/calendar',
    )
    toast(t('reminderDownloaded'))
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('rentReminder')} subtitle={t('rentDueBy', { day: dueDayText })}>
      <p className="text-sm text-muted-foreground">{t('rentReminderBody')}</p>
      <Field>
        <Label htmlFor={id}>{t('rentReminderEarly')}</Label>
        <Select value={String(early)} onValueChange={(v) => setEarly(Number(v))}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EARLY_CHOICES.map((days) => (
              <SelectItem key={days} value={String(days)}>
                {days === 0 ? t('rentReminderEarlyNone') : days === 1 ? t('rentReminderEarlyOne') : t('rentReminderEarlyDays', { count: days })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="button" onClick={add}>
          <CalendarPlus /> {t('reminderButton')}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

function AdvanceTile({ files, paidOn, onOpen }: { files: StoredFile[]; paidOn: string | null; onOpen: () => void }) {
  const { t, formatDate } = useI18n()
  const file = files[0] ?? null
  const status = file ? (paidOn ? t('rentPaidDate', { date: formatDate(paidOn) }) : t('rentTapToView')) : t('rentAdvanceHint')
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex items-center gap-3 rounded-lg border p-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
        !file && 'border-2 border-dashed bg-muted/40',
      )}
    >
      {file ? (
        <Thumb file={file} className="size-16 shrink-0 rounded-md border" />
      ) : (
        <span className="grid size-16 shrink-0 place-items-center rounded-md bg-secondary text-primary">
          <Plus className="size-5" />
        </span>
      )}
      <span className="grid min-w-0 gap-0.5">
        <span className="text-sm font-semibold">{file ? t('rentAdvanceCopy') : t('rentAddAdvance')}</span>
        <span className="text-xs text-muted-foreground">
          {files.length > 1 ? `${status} · ${t('rentPageCount', { count: files.length })}` : status}
        </span>
      </span>
    </button>
  )
}

function MonthTile({
  label,
  fullLabel,
  state,
  receipt,
  gap,
  dueIn,
  onOpen,
}: {
  label: string
  fullLabel: string
  state: ReturnType<typeof monthState>
  receipt: RentReceipt | undefined
  /** How far the receipt is from that month's rent; null or 0 when there is nothing to point out. */
  gap: number | null
  /** Days until this month's rent is due. */
  dueIn: number
  onOpen: () => void
}) {
  const { t, formatMoney } = useI18n()
  const dueText = dueIn === 0 ? t('rentDueToday') : dueIn === 1 ? t('rentDueTomorrow') : t('rentDueIn', { count: dueIn })
  const gapText = gap ? t(gap < 0 ? 'rentGapShort' : 'rentGapOver', { gap: formatMoney(Math.abs(gap)) }) : ''
  const stateText = {
    paid: gapText ? `${t('rentMonthPaid')}, ${gapText}` : t('rentMonthPaid'),
    due: `${t('rentMonthDue')}, ${dueText}`,
    overdue: t('rentMonthOverdue'),
    upcoming: t('rentMonthUpcoming'),
    before: t('rentMonthBefore'),
  }[state]
  const quiet = state === 'upcoming' || state === 'before'

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'relative flex h-20 w-full flex-col justify-between overflow-hidden rounded-lg border p-2 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
        state === 'paid' && 'border-success/40 bg-success/5 hover:bg-success/10',
        state === 'due' && 'border-2 border-dashed border-warning/50 bg-warning-soft/40 hover:bg-warning-soft',
        state === 'overdue' && 'border-2 border-dashed border-destructive/50 bg-destructive/5 hover:bg-destructive/10',
        quiet && 'bg-muted/30 text-muted-foreground hover:bg-muted/60',
      )}
    >
      <span className="relative flex items-center justify-between gap-1">
        <span className="text-sm font-semibold">
          {label}
          {/* Read out after the short name, so what is spoken still starts with what is shown. */}
          <span className="sr-only">{`, ${fullLabel}: ${stateText}. `}</span>
        </span>
        {state === 'paid' && (
          <span className="grid size-5 place-items-center rounded-full bg-success text-white" aria-hidden="true">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        )}
        {state === 'due' && <Plus className="size-4 text-warning" aria-hidden="true" />}
        {state === 'overdue' && <Plus className="size-4 text-destructive" aria-hidden="true" />}
      </span>
      <span className="relative flex items-center justify-between gap-1 text-xs tabular">
        <span
          className={cn('truncate', gapText && 'font-medium text-warning', state === 'overdue' && 'font-medium text-destructive')}
          title={gapText || undefined}
        >
          {state === 'paid'
            ? receipt?.amount != null
              ? formatMoney(receipt.amount)
              : ''
            : state === 'due'
              ? dueText
              : state === 'overdue'
                ? t('rentOverdueShort')
                : ''}
        </span>
        {state === 'paid' &&
          (receipt?.file ? (
            <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <span className="shrink-0 text-muted-foreground">{t('rentNoCopyShort')}</span>
          ))}
      </span>
    </button>
  )
}
