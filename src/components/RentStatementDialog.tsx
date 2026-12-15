import { Download, Printer } from 'lucide-react'
import { downloadFile } from '../lib/calendar'
import { useI18n } from '../lib/i18n'
import type { RentData } from '../lib/rent'
import { statementHtml, statementRows, statementTotals, toCsv, type StatementRow } from '../lib/rentStatement'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { DialogFooter } from './ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'

/** The year's rent month by month, to read, save as a spreadsheet or print. */
export function RentStatementDialog({
  open,
  data,
  year,
  today,
  onClose,
}: {
  open: boolean
  data: RentData
  year: number
  today: string
  onClose: () => void
}) {
  const { t, lang, monthName, formatMoney, formatDate, formatNumber } = useI18n()
  const rows = open ? statementRows(data, year, today) : []
  const totals = statementTotals(rows)
  // The service charge column only appears when some receipt records one.
  const withService = rows.some((r) => r.serviceCharge != null)
  const title = t('rentStatementTitle', { year: formatNumber(year) })
  const subtitle = [data.home?.name, t('rentYearSummary', { paid: totals.paid, due: totals.months })].filter(Boolean).join(' · ')
  const stateText = (row: StatementRow) => (row.state === 'overdue' ? t('rentOverdueShort') : t('rentStatementNotPaid'))
  const head = [t('month'), t('rentAmount'), ...(withService ? [t('rentServiceCharge')] : []), t('paidOn'), t('rentNote')]

  function downloadCsv() {
    const lines = rows.map((r) => [
      `${monthName(r.month)} ${year}`,
      r.amount,
      ...(withService ? [r.serviceCharge] : []),
      r.state === 'paid' ? r.paidOn : stateText(r),
      r.note,
    ])
    const total = [t('rentStatementTotal'), totals.amount, ...(withService ? [totals.serviceCharge] : []), null, null]
    downloadFile(`rent-statement-${year}.csv`, toCsv([head, ...lines, total]), 'text/csv;charset=utf-8')
  }

  function print() {
    const money = (n: number | null) => (n == null ? '' : formatMoney(n))
    const html = statementHtml({
      lang,
      title,
      subtitle,
      head,
      body: rows.map((r) => [
        monthName(r.month),
        money(r.amount),
        ...(withService ? [money(r.serviceCharge)] : []),
        r.state === 'paid' ? (r.paidOn ? formatDate(r.paidOn) : '') : stateText(r),
        r.note,
      ]),
      foot: [t('rentStatementTotal'), formatMoney(totals.amount), ...(withService ? [formatMoney(totals.serviceCharge)] : []), '', ''],
    })
    // A hidden frame of its own, so only the statement is printed and not the app around it.
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    frame.srcdoc = html
    frame.onload = () => {
      const page = frame.contentWindow
      if (!page) return frame.remove()
      page.onafterprint = () => frame.remove()
      page.focus()
      page.print()
    }
    document.body.appendChild(frame)
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} subtitle={subtitle} wide>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('rentStatementEmpty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table className="tabular">
            <TableHeader>
              <TableRow>
                {head.map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.month}>
                  <TableCell className="font-medium">{monthName(r.month)}</TableCell>
                  <TableCell>{r.amount != null ? formatMoney(r.amount) : '—'}</TableCell>
                  {withService && <TableCell>{r.serviceCharge != null ? formatMoney(r.serviceCharge) : '—'}</TableCell>}
                  <TableCell className={r.state === 'overdue' ? 'font-medium text-destructive' : undefined}>
                    {r.state === 'paid' ? (r.paidOn ? formatDate(r.paidOn) : '—') : stateText(r)}
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal text-muted-foreground">{r.note}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>{t('rentStatementTotal')}</TableCell>
                <TableCell>{formatMoney(totals.amount)}</TableCell>
                {withService && <TableCell>{formatMoney(totals.serviceCharge)}</TableCell>}
                <TableCell />
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={rows.length === 0} onClick={print}>
          <Printer /> {t('rentStatementPrint')}
        </Button>
        <Button type="button" disabled={rows.length === 0} onClick={downloadCsv}>
          <Download /> {t('rentStatementCsv')}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
