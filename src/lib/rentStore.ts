/**
 * On-device storage for rent receipts: IndexedDB, because receipt photos are far too big for
 * localStorage. One "meta" record holds the RentData; "files" holds each file's bytes by id.
 * Nothing here leaves the device.
 */
import { EMPTY_RENT, sanitizeRentData, type RentData } from './rent'

const DB_NAME = 'dpdc-bill-check-rent'
const META = 'meta'
const FILES = 'files'
const META_KEY = 'rent'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META)
      req.result.createObjectStore(FILES)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('storage blocked'))
  }).catch((error) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

/** Runs one transaction and resolves when it commits. */
async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    const req = fn(tx)
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T))
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('aborted'))
  })
}

export async function loadRent(): Promise<RentData> {
  const raw = await run<unknown>([META], 'readonly', (tx) => tx.objectStore(META).get(META_KEY))
  return raw ? sanitizeRentData(raw) : EMPTY_RENT
}

export function saveRent(data: RentData): Promise<void> {
  return run([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(data, META_KEY)
  })
}

export function putFile(id: string, blob: Blob): Promise<void> {
  return run([FILES], 'readwrite', (tx) => {
    tx.objectStore(FILES).put(blob, id)
  })
}

export async function getFile(id: string): Promise<Blob | null> {
  const blob = await run<unknown>([FILES], 'readonly', (tx) => tx.objectStore(FILES).get(id))
  return blob instanceof Blob ? blob : null
}

/** Deletes every stored file whose id isn't in `keep`. */
export function pruneFiles(keep: Set<string>): Promise<void> {
  return run([FILES], 'readwrite', (tx) => {
    const store = tx.objectStore(FILES)
    const req = store.getAllKeys()
    req.onsuccess = () => {
      for (const key of req.result) if (typeof key === 'string' && !keep.has(key)) store.delete(key)
    }
  })
}

/** Replaces everything (used by backup import) in one transaction. */
export function replaceAll(data: RentData, files: Map<string, Blob>): Promise<void> {
  return run([META, FILES], 'readwrite', (tx) => {
    const fileStore = tx.objectStore(FILES)
    fileStore.clear()
    for (const [id, blob] of files) fileStore.put(blob, id)
    tx.objectStore(META).put(data, META_KEY)
  })
}

/** Asks the browser not to clear this site's storage on its own. Returns whether it's persistent. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    return (await navigator.storage.persisted()) || (await navigator.storage.persist())
  } catch {
    return false
  }
}
