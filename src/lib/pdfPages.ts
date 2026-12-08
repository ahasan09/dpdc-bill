/**
 * Turns each page of a PDF into a JPEG in the browser with pdf.js, so one scan with several
 * receipts can be filed page by page. The file never leaves the device; pdf.js is loaded only
 * when it's needed.
 */
import { MAX_PDF_BYTES, PdfReadError } from './pdfText'

export const MAX_SPLIT_PAGES = 24
/** Longest side of a page image: sharp enough to read a receipt, small enough to store many. */
const MAX_SIDE = 2000
const QUALITY = 0.85

export async function renderPdfPages(
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<{ pages: Blob[]; totalPages: number }> {
  if (file.size > MAX_PDF_BYTES * 3) throw new PdfReadError('tooBig')
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...head) !== '%PDF-') throw new PdfReadError('notPdf')

  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  let doc: Awaited<typeof task.promise>
  try {
    doc = await task.promise
  } catch (error) {
    void task.destroy()
    throw new PdfReadError((error as { name?: string })?.name === 'PasswordException' ? 'protected' : 'broken', error)
  }

  try {
    const total = Math.min(doc.numPages, MAX_SPLIT_PAGES)
    const pages: Blob[] = []
    for (let p = 1; p <= total; p++) {
      const page = await doc.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new PdfReadError('broken')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      pages.push(
        await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new PdfReadError('broken'))), 'image/jpeg', QUALITY),
        ),
      )
      page.cleanup()
      onProgress?.(p, total)
    }
    return { pages, totalPages: doc.numPages }
  } finally {
    void task.destroy()
  }
}
