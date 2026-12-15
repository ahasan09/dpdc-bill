import { useCallback, useEffect, useRef, useState } from 'react'
import { buildBackup, backupFileName, readBackup } from '../lib/rentBackup'
import { EMPTY_RENT, fileIds, type RentData, type StoredFile } from '../lib/rent'
import { getFile, loadRent, pruneFiles, putFile, replaceAll, requestPersistence, saveRent } from '../lib/rentStore'
import { prepareReceiptFile } from '../lib/receiptFile'
import { newId } from '../lib/userData'

export type RentStatus = 'loading' | 'ready' | 'error'

/** The rent section's data, kept in IndexedDB on this device. */
export function useRent() {
  const [data, setData] = useState<RentData>(EMPTY_RENT)
  const [status, setStatus] = useState<RentStatus>('loading')
  const latest = useRef(data)

  useEffect(() => {
    const run = { cancelled: false }
    loadRent()
      .then((loaded) => {
        if (run.cancelled) return
        latest.current = loaded
        setData(loaded)
        setStatus('ready')
      })
      .catch(() => !run.cancelled && setStatus('error'))
    return () => {
      run.cancelled = true
    }
  }, [])

  /** Saves the next state, then drops files nothing points at any more. Throws if storage fails. */
  const update = useCallback(async (fn: (d: RentData) => RentData) => {
    const next = fn(latest.current)
    await saveRent(next)
    latest.current = next
    setData(next)
    void requestPersistence()
    void pruneFiles(fileIds(next)).catch(() => {})
  }, [])

  /** Stores a picked file right away and returns its record, ready to attach to a receipt. */
  const addFile = useCallback(async (file: File): Promise<StoredFile> => {
    const { blob, type, name } = await prepareReceiptFile(file)
    const stored: StoredFile = { id: newId(), name, type, size: blob.size }
    await putFile(stored.id, blob)
    return stored
  }, [])

  /** Stores an image the app made itself (a PDF page), without resizing it again. */
  const addImage = useCallback(async (blob: Blob, name: string): Promise<StoredFile> => {
    const stored: StoredFile = { id: newId(), name, type: blob.type || 'image/jpeg', size: blob.size }
    await putFile(stored.id, blob)
    return stored
  }, [])

  const exportBackup = useCallback(async () => {
    const bytes = await buildBackup(latest.current, getFile)
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
    const a = document.createElement('a')
    a.href = url
    a.download = backupFileName()
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    // Remember when, so the Rent tab can say how old the last backup is.
    await update((d) => ({ ...d, lastBackupAt: Date.now() })).catch(() => {})
  }, [update])

  /** Throws BackupError for a file that isn't a backup. */
  const importBackup = useCallback(async (file: File) => {
    const read = readBackup(new Uint8Array(await file.arrayBuffer()))
    // What is on the device now matches a backup file the user has.
    const next = { ...read.data, lastBackupAt: Date.now() }
    const files = read.files
    await replaceAll(next, files)
    latest.current = next
    setData(next)
    void requestPersistence()
  }, [])

  return { data, status, update, addFile, addImage, exportBackup, importBackup }
}

/** An object URL for a stored file, revoked when it changes or the component unmounts. */
export function useFileUrl(file: StoredFile | null | undefined): string | null {
  const id = file?.id ?? null
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null)

  useEffect(() => {
    if (!id) return
    const run: { cancelled: boolean; url: string | null } = { cancelled: false, url: null }
    getFile(id)
      .then((blob) => {
        if (run.cancelled || !blob) return
        run.url = URL.createObjectURL(blob)
        setLoaded({ id, url: run.url })
      })
      .catch(() => {})
    return () => {
      run.cancelled = true
      if (run.url) URL.revokeObjectURL(run.url)
    }
  }, [id])

  return loaded && loaded.id === id ? loaded.url : null
}
