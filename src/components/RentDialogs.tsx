import { Camera, Download, ExternalLink, FileText, ImagePlus, LoaderCircle, Share2, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useFileUrl } from '../hooks/useRent'
import { useI18n } from '../lib/i18n'
import {
  changeRent,
  DEFAULT_DUE_DAY,
  EMPTY_HOME,
  friendlyName,
  monthKey,
  type RentHome,
  type RentReceipt,
  type StoredFile,
  type YearMonth,
} from '../lib/rent'
import { ReceiptFileError } from '../lib/receiptFile'
import { getFile } from '../lib/rentStore'
import { canShareFile, share } from '../lib/share'
import { todayIso } from '../lib/userData'
import { Dialog } from './Dialog'
import { useToast } from './Toast'
import { Button } from './ui/button'
import { DialogFooter } from './ui/dialog'
import { Field, FieldMessage } from './ui/field'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

const toNumber = (s: string) => {
  const n = Number(s.replace(/[,\s]/g, ''))
  return s.trim() && Number.isFinite(n) && n >= 0 ? n : null
}
const fromNumber = (n: number | null) => (n == null ? '' : String(n))

/* ---------- Home details ---------- */

export type HomeDetails = Pick<
  RentHome,
  'name' | 'monthlyRent' | 'serviceCharge' | 'pastRents' | 'startDate' | 'dueDay' | 'noticeMonths' | 'terms'
>

/** "Every month" in the picker for when a new rent starts: the old figure was simply wrong. */
const EVERY_MONTH = 'all'

export function HomeDialog({
  open,
  home,
  months,
  thisMonth,
  onClose,
  onSave,
}: {
  open: boolean
  home: RentHome | null
  /** Months a new rent can start from, oldest first; they run into the year ahead. */
  months: YearMonth[]
  /** yyyy-mm, the month a new rent starts with unless another is picked. */
  thisMonth: string
  onClose: () => void
  onSave: (details: HomeDetails) => Promise<void>
}) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onClose={onClose} title={home ? t('rentEditHome') : t('rentSetUp')} subtitle={t('rentHomeHint')}>
      {open && <HomeForm home={home} months={months} thisMonth={thisMonth} onClose={onClose} onSave={onSave} />}
    </Dialog>
  )
}

function HomeForm({
  home,
  months,
  thisMonth,
  onClose,
  onSave,
}: {
  home: RentHome | null
  months: YearMonth[]
  thisMonth: string
  onClose: () => void
  onSave: (d: HomeDetails) => Promise<void>
}) {
  const { t, formatMoney, formatNumber, formatPeriod } = useI18n()
  const id = useId()
  const [name, setName] = useState(home?.name ?? '')
  const [rent, setRent] = useState(fromNumber(home?.monthlyRent ?? null))
  const [service, setService] = useState(fromNumber(home?.serviceCharge ?? null))
  const [pastRents, setPastRents] = useState(home?.pastRents ?? [])
  const [from, setFrom] = useState(months.some((m) => monthKey(m) === thisMonth) ? thisMonth : EVERY_MONTH)
  const [start, setStart] = useState(home?.startDate ?? '')
  const [dueDay, setDueDay] = useState(home?.dueDay ?? DEFAULT_DUE_DAY)
  const [notice, setNotice] = useState(fromNumber(home?.noticeMonths ?? null))
  const [terms, setTerms] = useState(home?.terms ?? '')
  const [saving, setSaving] = useState(false)

  const rentAmount = toNumber(rent)
  const rentInvalid = rent.trim() !== '' && rentAmount === null
  const serviceAmount = toNumber(service)
  // The service charge is a part of the monthly rent, so it can't be more than it.
  const serviceInvalid = service.trim() !== '' && (serviceAmount === null || serviceAmount > (rentAmount ?? 0))
  const noticeAmount = toNumber(notice)
  const noticeInvalid = notice.trim() !== '' && (noticeAmount === null || !Number.isInteger(noticeAmount) || noticeAmount > 24)
  // A different rent on a home that already had one: ask which month it starts with.
  const oldRent = home?.monthlyRent ?? null
  const rentChanged = oldRent !== null && rentAmount !== null && rentAmount !== oldRent
  const invalid = rentInvalid || serviceInvalid || noticeInvalid

  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (invalid) return
        const next = { monthlyRent: rentAmount, serviceCharge: serviceAmount || null }
        const base = { ...(home ?? EMPTY_HOME), pastRents }
        const fromMonth = rentChanged && from !== EVERY_MONTH ? months.find((m) => monthKey(m) === from) : undefined
        const withRent = fromMonth ? changeRent(base, fromMonth, next) : { ...base, ...next }
        setSaving(true)
        try {
          await onSave({
            name: name.trim(),
            monthlyRent: withRent.monthlyRent,
            serviceCharge: withRent.serviceCharge,
            pastRents: withRent.pastRents,
            startDate: start || null,
            dueDay,
            noticeMonths: noticeAmount,
            terms: terms.trim(),
          })
        } finally {
          setSaving(false)
        }
      }}
    >
      <Field>
        <Label htmlFor={`${id}-name`}>{t('rentHomeName')}</Label>
        <Input id={`${id}-name`} value={name} maxLength={80} placeholder={t('rentHomeNamePlaceholder')} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <Label htmlFor={`${id}-rent`}>{t('rentMonthly')}</Label>
            <Input
              id={`${id}-rent`}
              inputMode="decimal"
              value={rent}
              placeholder="25000"
              aria-invalid={rentInvalid}
              onChange={(e) => setRent(e.target.value)}
            />
          </Field>
          <Field>
            <Label htmlFor={`${id}-service`}>{t('rentServiceCharge')}</Label>
            <Input
              id={`${id}-service`}
              inputMode="decimal"
              value={service}
              placeholder="0"
              aria-invalid={serviceInvalid}
              aria-describedby={`${id}-service-hint`}
              onChange={(e) => setService(e.target.value)}
            />
          </Field>
        </div>
        <FieldMessage id={`${id}-service-hint`} tone={serviceInvalid ? 'error' : 'hint'}>
          {t(serviceInvalid ? 'rentServiceTooBig' : 'rentServiceHint')}
        </FieldMessage>
      </div>
      {rentChanged && (
        <Field>
          <Label htmlFor={`${id}-from`}>{t('rentChangeFrom')}</Label>
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger id={`${id}-from`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months
                .slice()
                .reverse()
                .map((m) => (
                  <SelectItem key={monthKey(m)} value={monthKey(m)}>
                    {formatPeriod(m.year, m.month)}
                  </SelectItem>
                ))}
              <SelectItem value={EVERY_MONTH}>{t('rentChangeEvery')}</SelectItem>
            </SelectContent>
          </Select>
          <FieldMessage>
            {from === EVERY_MONTH ? t('rentChangeEveryHint') : t('rentChangeFromHint', { rent: formatMoney(oldRent) })}
          </FieldMessage>
        </Field>
      )}
      {pastRents.length > 0 && (
        <div className="grid grid-cols-1 gap-1.5">
          <span className="text-sm font-medium">{t('rentPast')}</span>
          <ul className="grid grid-cols-1 gap-1">
            {pastRents.map((p) => (
              <li key={monthKey(p.until)} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1 text-sm tabular">
                <span>{t('rentPastUntil', { rent: formatMoney(p.monthlyRent), month: formatPeriod(p.until.year, p.until.month) })}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={t('rentPastRemove', { month: formatPeriod(p.until.year, p.until.month) })}
                  onClick={() => setPastRents((cur) => cur.filter((x) => x !== p))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-1 gap-2">
        <Field>
          <Label htmlFor={`${id}-start`}>{t('rentStart')}</Label>
          <Input id={`${id}-start`} type="date" value={start} max={todayIso()} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <FieldMessage>{t('rentStartHint')}</FieldMessage>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <Label htmlFor={`${id}-due`}>{t('rentDueDay')}</Label>
          <Select value={String(dueDay)} onValueChange={(v) => setDueDay(Number(v))}>
            <SelectTrigger id={`${id}-due`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {formatNumber(d)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <Label htmlFor={`${id}-notice`}>{t('rentNotice')}</Label>
          <Input
            id={`${id}-notice`}
            inputMode="numeric"
            value={notice}
            placeholder="2"
            aria-invalid={noticeInvalid}
            onChange={(e) => setNotice(e.target.value)}
          />
        </Field>
      </div>
      <Field>
        <Label htmlFor={`${id}-terms`}>{t('rentTerms')}</Label>
        <textarea
          id={`${id}-terms`}
          value={terms}
          rows={3}
          maxLength={1000}
          placeholder={t('rentTermsPlaceholder')}
          className="w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 md:text-sm"
          onChange={(e) => setTerms(e.target.value)}
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={saving || invalid}>
          {t('save')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/* ---------- A receipt (monthly rent or the advance) ---------- */

export interface DocValues {
  amount: number | null
  /** The part of the amount that is service charge; always null for the advance. */
  serviceCharge: number | null
  paidOn: string | null
  note: string
  /** One file for a month's receipt; the advance copy can have several pages. */
  files: StoredFile[]
}

interface DocumentOptions {
  initial: DocValues | null
  defaultAmount: number | null
  /** The rent for this month, to point out an amount that differs; omitted for the advance. */
  expectedAmount?: number | null
  /** Ask how much of the amount is service charge, starting from this figure; omitted for the advance. */
  service?: { defaultAmount: number | null }
  /** How many files can be kept; 1 unless given. */
  maxFiles?: number
  /** Month for receipts, so a download is named rent-2026-01.jpg; omitted for the advance. */
  downloadAs?: Pick<RentReceipt, 'year' | 'month'>
  onClose: () => void
  onSave: (values: DocValues) => Promise<void>
  onDelete?: () => Promise<void>
  addFile: (file: File) => Promise<StoredFile>
}

export function DocumentDialog({ open, title, subtitle, ...options }: DocumentOptions & { open: boolean; title: string; subtitle?: string }) {
  return (
    <Dialog open={open} onClose={options.onClose} title={title} subtitle={subtitle}>
      {open && <DocumentForm {...options} shareTitle={[title, subtitle].filter(Boolean).join(' · ')} />}
    </Dialog>
  )
}

function DocumentForm({
  initial,
  defaultAmount,
  expectedAmount,
  service,
  maxFiles = 1,
  downloadAs,
  onClose,
  onSave,
  onDelete,
  addFile,
  shareTitle,
}: DocumentOptions & { shareTitle: string }) {
  const { t, formatMoney } = useI18n()
  const id = useId()
  const today = todayIso()
  const [files, setFiles] = useState<StoredFile[]>(initial?.files ?? [])
  const [amount, setAmount] = useState(fromNumber(initial ? initial.amount : defaultAmount))
  const [serviceText, setServiceText] = useState(fromNumber(initial ? initial.serviceCharge : (service?.defaultAmount ?? null)))
  const [paidOn, setPaidOn] = useState(initial ? (initial.paidOn ?? '') : today)
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState<'file' | 'save' | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const entered = toNumber(amount)
  const amountInvalid = amount.trim() !== '' && entered === null
  const serviceAmount = service ? toNumber(serviceText) : null
  const serviceInvalid = !!service && serviceText.trim() !== '' && (serviceAmount === null || serviceAmount > (entered ?? 0))
  const dateInvalid = paidOn !== '' && paidOn > today
  const gap = entered !== null && expectedAmount != null ? entered - expectedAmount : 0
  const invalid = amountInvalid || serviceInvalid || dateInvalid

  async function pick(list: FileList | null) {
    // A single copy is replaced by the new pick; pages are added until the limit.
    const room = maxFiles === 1 ? 1 : maxFiles - files.length
    const picked = Array.from(list ?? []).slice(0, room)
    if (!picked.length) return
    setFileError(null)
    setBusy('file')
    try {
      for (const file of picked) {
        const stored = await addFile(file)
        setFiles((cur) => (maxFiles === 1 ? [stored] : [...cur, stored]))
      }
    } catch (error) {
      setFileError(
        error instanceof ReceiptFileError ? t(error.reason === 'type' ? 'rentFileType' : 'rentFileTooBig') : t('rentStorageError'),
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (invalid) return
        setBusy('save')
        try {
          await onSave({ amount: entered, serviceCharge: serviceAmount || null, paidOn: paidOn || null, note: note.trim(), files })
        } finally {
          setBusy(null)
        }
      }}
    >
      <FilePicker
        files={files}
        maxFiles={maxFiles}
        downloadName={(file, page) => friendlyName(file, downloadAs, page)}
        shareTitle={shareTitle}
        loading={busy === 'file'}
        error={fileError}
        onPick={pick}
        onRemove={(file) => setFiles((cur) => cur.filter((f) => f.id !== file.id))}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <Label htmlFor={`${id}-amount`}>{t('rentAmount')}</Label>
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            aria-invalid={amountInvalid}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {service && (
          <Field>
            <Label htmlFor={`${id}-service`}>{t('rentReceiptService')}</Label>
            <Input
              id={`${id}-service`}
              inputMode="decimal"
              value={serviceText}
              placeholder="0"
              aria-invalid={serviceInvalid}
              onChange={(e) => setServiceText(e.target.value)}
            />
          </Field>
        )}
        <Field>
          <Label htmlFor={`${id}-paid`}>{t('paidOn')}</Label>
          <Input
            id={`${id}-paid`}
            type="date"
            value={paidOn}
            max={today}
            aria-invalid={dateInvalid}
            onChange={(e) => setPaidOn(e.target.value)}
          />
        </Field>
      </div>
      {serviceInvalid ? (
        <FieldMessage tone="error" className="-mt-2" role="alert">
          {t('rentReceiptServiceTooBig')}
        </FieldMessage>
      ) : (
        gap !== 0 &&
        expectedAmount != null && (
          <FieldMessage tone="warn" className="-mt-2" role="status">
            {t(gap < 0 ? 'rentAmountShort' : 'rentAmountOver', { gap: formatMoney(Math.abs(gap)), rent: formatMoney(expectedAmount) })}
          </FieldMessage>
        )
      )}
      <Field>
        <Label htmlFor={`${id}-note`}>{t('rentNote')}</Label>
        <Input id={`${id}-note`} value={note} maxLength={500} placeholder={t('rentNotePlaceholder')} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <DialogFooter>
        {onDelete && (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:text-destructive sm:mr-auto"
            disabled={busy !== null}
            onClick={onDelete}
          >
            {t('delete')}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={busy !== null || invalid}>
          {t('save')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Previews of the saved copy, page by page, with take-photo / choose-file buttons. */
function FilePicker({
  files,
  maxFiles,
  downloadName,
  shareTitle,
  loading,
  error,
  onPick,
  onRemove,
}: {
  files: StoredFile[]
  maxFiles: number
  downloadName: (file: StoredFile, page: number) => string
  shareTitle: string
  loading: boolean
  error: string | null
  onPick: (files: FileList | null) => void
  onRemove: (file: StoredFile) => void
}) {
  const { t } = useI18n()
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pages = maxFiles > 1
  const full = pages && files.length >= maxFiles

  const inputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf,.pdf,.heic"
        multiple={pages}
        hidden
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ''
        }}
      />
    </>
  )
  const pickButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => cameraRef.current?.click()}>
        <Camera /> {t('rentTakePhoto')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => fileRef.current?.click()}>
        <ImagePlus /> {files.length === 0 ? t('rentChooseFile') : pages ? t('rentAddPage') : t('rentReplaceFile')}
      </Button>
      {loading && files.length > 0 && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label={t('rentPreparing')} />}
    </div>
  )

  return (
    <div className="grid grid-cols-1 gap-2">
      {inputs}
      {files.map((file, page) => (
        <FilePreview
          key={file.id}
          file={file}
          label={pages && files.length > 1 ? t('rentPdfPage', { page: page + 1 }) : undefined}
          downloadName={downloadName(file, page)}
          shareTitle={shareTitle}
          onRemove={() => onRemove(file)}
        />
      ))}
      {files.length === 0 && (
        <div className="grid place-items-center gap-3 rounded-lg border-2 border-dashed bg-muted/40 px-4 py-6 text-center">
          {loading ? (
            <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label={t('rentPreparing')} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('rentNoFile')}</p>
          )}
          {pickButtons}
        </div>
      )}
      {files.length > 0 && !full && pickButtons}
      <FieldMessage tone={error ? 'error' : 'hint'} role={error ? 'alert' : undefined}>
        {error ?? (pages ? t('rentFileHintPages', { max: maxFiles }) : t('rentFileHint'))}
      </FieldMessage>
    </div>
  )
}

function FilePreview({
  file,
  label,
  downloadName,
  shareTitle,
  onRemove,
}: {
  file: StoredFile
  label?: string
  downloadName: string
  shareTitle: string
  onRemove: () => void
}) {
  const { t } = useI18n()
  const toast = useToast()
  const shareable = canShareFile(file.type)

  /** Sends the saved copy itself to the share sheet, under its download name. */
  async function shareFile() {
    const blob = await getFile(file.id).catch(() => null)
    if (!blob) return toast(t('rentShareFailed'), { tone: 'error' })
    const result = await share({ title: shareTitle, text: shareTitle, files: [new File([blob], downloadName, { type: file.type })] })
    if (result === 'failed') toast(t('rentShareFailed'), { tone: 'error' })
    if (result === 'unsupported') toast(t('rentShareUnsupported'), { tone: 'error' })
  }
  const url = useFileUrl(file)
  const isImage = file.type.startsWith('image/') && file.type !== 'image/heic' && file.type !== 'image/heif'
  return (
    <div className="overflow-hidden rounded-lg border bg-muted/40">
      {isImage && url ? (
        <a href={url} target="_blank" rel="noopener" className="block bg-muted">
          <img src={url} alt={label ?? t('rentCopyAlt')} className="mx-auto max-h-72 w-full object-contain" />
        </a>
      ) : (
        <div className="flex items-center gap-3 p-4">
          <FileText className="size-8 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate text-sm font-medium">{file.name}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t bg-card px-2 py-1.5">
        {label && <span className="px-1 text-xs font-medium text-muted-foreground">{label}</span>}
        {url && (
          <>
            <Button asChild variant="ghost" size="xs">
              <a href={url} target="_blank" rel="noopener">
                <ExternalLink /> {t('rentOpenFile')}
              </a>
            </Button>
            <Button asChild variant="ghost" size="xs">
              <a href={url} download={downloadName}>
                <Download /> {t('rentDownload')}
              </a>
            </Button>
            {shareable && (
              <Button type="button" variant="ghost" size="xs" onClick={shareFile}>
                <Share2 /> {t('share')}
              </Button>
            )}
          </>
        )}
        <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={onRemove}>
          <X /> {t('rentRemoveFile')}
        </Button>
      </div>
    </div>
  )
}
