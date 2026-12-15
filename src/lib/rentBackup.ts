/**
 * Backups of the rent section: one .zip with rent.json (the data) and every receipt under
 * receipts/ with a readable name, so the zip is also useful opened by hand.
 */
import { friendlyName, sanitizeRentData, type RentData, type StoredFile } from './rent'
import { makeZip, readZip } from './zip'

const MANIFEST = 'rent.json'
const KIND = 'dpdc-bill-check/rent-backup'

export class BackupError extends Error {}

interface Manifest {
  kind: typeof KIND
  version: 1
  exportedAt: string
  data: RentData
  /** file id → path inside the zip */
  files: Record<string, string>
}

export async function buildBackup(
  data: RentData,
  readFile: (id: string) => Promise<Blob | null>,
  now: Date = new Date(),
): Promise<Uint8Array> {
  const items: { file: StoredFile; path: string }[] = []
  for (const [page, file] of (data.home?.advanceFiles ?? []).entries()) items.push({ file, path: `receipts/${friendlyName(file, undefined, page)}` })
  for (const r of data.receipts) if (r.file) items.push({ file: r.file, path: `receipts/${friendlyName(r.file, r)}` })

  const entries: { name: string; data: Uint8Array }[] = []
  const files: Record<string, string> = {}
  for (const { file, path } of items) {
    const blob = await readFile(file.id)
    if (!blob) continue // missing bytes: keep the record, skip the file
    files[file.id] = path
    entries.push({ name: path, data: new Uint8Array(await blob.arrayBuffer()) })
  }
  const manifest: Manifest = { kind: KIND, version: 1, exportedAt: now.toISOString(), data, files }
  entries.unshift({ name: MANIFEST, data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) })
  return makeZip(entries, now)
}

export function readBackup(bytes: Uint8Array): { data: RentData; files: Map<string, Blob> } {
  let entries
  try {
    entries = readZip(bytes)
  } catch (error) {
    throw new BackupError('not a backup', { cause: error })
  }
  const byName = new Map(entries.map((e) => [e.name, e.data]))
  const manifestBytes = byName.get(MANIFEST)
  if (!manifestBytes) throw new BackupError('not a backup')

  let manifest: Partial<Manifest>
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes))
  } catch (error) {
    throw new BackupError('not a backup', { cause: error })
  }
  if (manifest.kind !== KIND) throw new BackupError('not a backup')

  const data = sanitizeRentData(manifest.data)
  const paths = typeof manifest.files === 'object' && manifest.files ? manifest.files : {}
  const files = new Map<string, Blob>()
  const typeOf = new Map<string, string>()
  for (const f of data.home?.advanceFiles ?? []) typeOf.set(f.id, f.type)
  for (const r of data.receipts) if (r.file) typeOf.set(r.file.id, r.file.type)
  for (const [id, type] of typeOf) {
    const path = paths[id]
    const bytesFor = typeof path === 'string' ? byName.get(path) : undefined
    if (bytesFor) files.set(id, new Blob([bytesFor as BlobPart], { type }))
  }
  // Records whose file didn't come along keep their details but lose the file link.
  const keep = (f: StoredFile | null) => (f && files.has(f.id) ? f : null)
  return {
    data: {
      ...data,
      home: data.home ? { ...data.home, advanceFiles: data.home.advanceFiles.filter((f) => files.has(f.id)) } : null,
      receipts: data.receipts.map((r) => ({ ...r, file: keep(r.file) })),
    },
    files,
  }
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `rent-receipts-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`
}
