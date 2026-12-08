/**
 * Gets a picked receipt ready to store: photos are scaled down to a size that still reads
 * clearly (longest side 2000px, JPEG), PDFs are kept as they are.
 */
import { ACCEPTED_TYPES, MAX_FILE_BYTES } from './rent'

const MAX_SIDE = 2000
const QUALITY = 0.85

export class ReceiptFileError extends Error {
  readonly reason: 'type' | 'tooBig'
  constructor(reason: ReceiptFileError['reason']) {
    super(reason)
    this.reason = reason
  }
}

/** Some phones leave the type empty (HEIC especially); fall back to the extension. */
export function fileType(file: Pick<File, 'type' | 'name'>): string {
  if (file.type) return file.type.toLowerCase()
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    heif: 'image/heif',
    gif: 'image/gif',
    pdf: 'application/pdf',
  }
  return (ext && byExt[ext]) || ''
}

export async function prepareReceiptFile(file: File): Promise<{ blob: Blob; type: string; name: string }> {
  const type = fileType(file)
  if (!ACCEPTED_TYPES.test(type)) throw new ReceiptFileError('type')
  if (file.size > MAX_FILE_BYTES * 3) throw new ReceiptFileError('tooBig')

  if (type.startsWith('image/') && type !== 'image/gif') {
    const smaller = await shrink(file).catch(() => null)
    if (smaller && smaller.size < file.size) {
      return { blob: smaller, type: 'image/jpeg', name: file.name.replace(/\.[^.]+$/, '') + '.jpg' }
    }
  }
  // PDFs, GIFs and images the browser can't decode (e.g. HEIC outside Safari) are kept as is.
  if (file.size > MAX_FILE_BYTES) throw new ReceiptFileError('tooBig')
  return { blob: file, type, name: file.name }
}

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const w = Math.round(bitmap.width * scale)
    const h = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.fillStyle = '#fff' // transparent PNGs would turn black in JPEG
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0, w, h)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', QUALITY),
    )
  } finally {
    bitmap.close()
  }
}
