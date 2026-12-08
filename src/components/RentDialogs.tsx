import { Camera, Download, ExternalLink, FileText, ImagePlus, LoaderCircle, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useFileUrl } from '../hooks/useRent'
import { useI18n } from '../lib/i18n'
import { friendlyName, type RentHome, type RentReceipt, type StoredFile } from '../lib/rent'
import { ReceiptFileError } from '../lib/receiptFile'
import { todayIso } from '../lib/userData'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { DialogFooter } from './ui/dialog'
import { Field, FieldMessage } from './ui/field'
import { Input } from './ui/input'
import { Label } from './ui/label'

const toNumber = (s: string) => {
  const n = Number(s.replace(/[,\s]/g, ''))
  return s.trim() && Number.isFinite(n) && n >= 0 ? n : null
}
const fromNumber = (n: number | null) => (n == null ? '' : String(n))

/* ---------- Home details ---------- */

export type HomeDetails = Pick<RentHome, 'name' | 'monthlyRent' | 'startDate'>

export function HomeDialog({
  open,
  home,
  onClose,
  onSave,
}: {
  open: boolean
  home: RentHome | null
  onClose: () => void
  onSave: (details: HomeDetails) => Promise<void>
}) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onClose={onClose} title={home ? t('rentEditHome') : t('rentSetUp')} subtitle={t('rentHomeHint')}>
      {open && <HomeForm home={home} onClose={onClose} onSave={onSave} />}
    </Dialog>
  )
}

function HomeForm({ home, onClose, onSave }: { home: RentHome | null; onClose: () => void; onSave: (d: HomeDetails) => Promise<void> }) {
  const { t } = useI18n()
  const id = useId()
  const [name, setName] = useState(home?.name ?? '')
  const [rent, setRent] = useState(fromNumber(home?.monthlyRent ?? null))
  const [start, setStart] = useState(home?.startDate ?? '')
  const [saving, setSaving] = useState(false)
  const rentInvalid = rent.trim() !== '' && toNumber(rent) === null

  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (rentInvalid) return
        setSaving(true)
        try {
          await onSave({ name: name.trim(), monthlyRent: toNumber(rent), startDate: start || null })
        } finally {
          setSaving(false)
        }
      }}
    >
      <Field>
        <Label htmlFor={`${id}-name`}>{t('rentHomeName')}</Label>
        <Input id={`${id}-name`} value={name} maxLength={80} placeholder={t('rentHomeNamePlaceholder')} onChange={(e) => setName(e.target.value)} />
      </Field>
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
          <Label htmlFor={`${id}-start`}>{t('rentStart')}</Label>
          <Input id={`${id}-start`} type="date" value={start} max={todayIso()} onChange={(e) => setStart(e.target.value)} />
        </Field>
      </div>
      <FieldMessage>{t('rentStartHint')}</FieldMessage>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={saving || rentInvalid}>
          {t('save')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/* ---------- A receipt (monthly rent or the advance) ---------- */

export interface DocValues {
  amount: number | null
  paidOn: string | null
  note: string
  file: StoredFile | null
}

export function DocumentDialog({
  open,
  title,
  subtitle,
  initial,
  defaultAmount,
  downloadAs,
  onClose,
  onSave,
  onDelete,
  addFile,
}: {
  open: boolean
  title: string
  subtitle?: string
  initial: DocValues | null
  defaultAmount: number | null
  /** Month for receipts, so a download is named rent-2026-01.jpg; omitted for the advance. */
  downloadAs?: Pick<RentReceipt, 'year' | 'month'>
  onClose: () => void
  onSave: (values: DocValues) => Promise<void>
  onDelete?: () => Promise<void>
  addFile: (file: File) => Promise<StoredFile>
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title} subtitle={subtitle}>
      {open && (
        <DocumentForm
          initial={initial}
          defaultAmount={defaultAmount}
          downloadAs={downloadAs}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
          addFile={addFile}
        />
      )}
    </Dialog>
  )
}

function DocumentForm({
  initial,
  defaultAmount,
  downloadAs,
  onClose,
  onSave,
  onDelete,
  addFile,
}: {
  initial: DocValues | null
  defaultAmount: number | null
  downloadAs?: Pick<RentReceipt, 'year' | 'month'>
  onClose: () => void
  onSave: (values: DocValues) => Promise<void>
  onDelete?: () => Promise<void>
  addFile: (file: File) => Promise<StoredFile>
}) {
  const { t } = useI18n()
  const id = useId()
  const today = todayIso()
  const [file, setFile] = useState<StoredFile | null>(initial?.file ?? null)
  const [amount, setAmount] = useState(fromNumber(initial ? initial.amount : defaultAmount))
  const [paidOn, setPaidOn] = useState(initial ? (initial.paidOn ?? '') : today)
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState<'file' | 'save' | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const amountInvalid = amount.trim() !== '' && toNumber(amount) === null
  const dateInvalid = paidOn !== '' && paidOn > today

  async function pick(list: FileList | null) {
    const picked = list?.[0]
    if (!picked) return
    setFileError(null)
    setBusy('file')
    try {
      setFile(await addFile(picked))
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
        if (amountInvalid || dateInvalid) return
        setBusy('save')
        try {
          await onSave({ amount: toNumber(amount), paidOn: paidOn || null, note: note.trim(), file })
        } finally {
          setBusy(null)
        }
      }}
    >
      <FilePicker
        file={file}
        downloadName={file ? friendlyName(file, downloadAs) : ''}
        loading={busy === 'file'}
        error={fileError}
        onPick={pick}
        onRemove={() => setFile(null)}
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
        <Button type="submit" disabled={busy !== null || amountInvalid || dateInvalid}>
          {t('save')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Preview of the saved copy with take-photo / choose-file buttons. */
function FilePicker({
  file,
  downloadName,
  loading,
  error,
  onPick,
  onRemove,
}: {
  file: StoredFile | null
  downloadName: string
  loading: boolean
  error: string | null
  onPick: (files: FileList | null) => void
  onRemove: () => void
}) {
  const { t } = useI18n()
  const url = useFileUrl(file)
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const isImage = file?.type.startsWith('image/') && file.type !== 'image/heic' && file.type !== 'image/heif'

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
        hidden
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ''
        }}
      />
    </>
  )
  const pickButtons = (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => cameraRef.current?.click()}>
        <Camera /> {t('rentTakePhoto')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => fileRef.current?.click()}>
        <ImagePlus /> {file ? t('rentReplaceFile') : t('rentChooseFile')}
      </Button>
    </div>
  )

  return (
    <div className="grid grid-cols-1 gap-2">
      {inputs}
      {file ? (
        <div className="overflow-hidden rounded-lg border bg-muted/40">
          {isImage && url ? (
            <a href={url} target="_blank" rel="noopener" className="block bg-muted">
              <img src={url} alt={t('rentCopyAlt')} className="mx-auto max-h-72 w-full object-contain" />
            </a>
          ) : (
            <div className="flex items-center gap-3 p-4">
              <FileText className="size-8 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 truncate text-sm font-medium">{file.name}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1 border-t bg-card px-2 py-1.5">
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
              </>
            )}
            <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={onRemove}>
              <X /> {t('rentRemoveFile')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid place-items-center gap-3 rounded-lg border-2 border-dashed bg-muted/40 px-4 py-6 text-center">
          {loading ? (
            <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label={t('rentPreparing')} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('rentNoFile')}</p>
          )}
          {pickButtons}
        </div>
      )}
      {file && pickButtons}
      <FieldMessage tone={error ? 'error' : 'hint'} role={error ? 'alert' : undefined}>
        {error ?? t('rentFileHint')}
      </FieldMessage>
    </div>
  )
}
