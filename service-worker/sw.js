/*
 * Keeps the app's own files on the device so it opens without a connection.
 * The build puts `const FILES = { core, all }` (paths relative to the app's folder) above this code.
 *
 * - The page and its files are answered from the cache; a new build is fetched in the background
 *   and is used from the next time the app is opened.
 * - Built files under assets/ carry a hash in their name and never change, so they are fetched once.
 * - gold.json is always fetched fresh; the saved copy is only used when that fails.
 * - Rent receipts are not touched here: they live in IndexedDB and never leave the device.
 */
/* global FILES */
const CACHE = 'ghorer-hishab-v1'
const FONT_CACHE = 'ghorer-hishab-fonts-v1'
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']
const scope = self.registration.scope
const abs = (path) => new URL(path, scope).href
const hashed = (path) => path.startsWith('assets/')
const PAGE = abs('index.html')
const KEEP = new Set(FILES.all.map(abs))

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const have = new Set((await cache.keys()).map((request) => request.url))
      const save = async (path) => {
        const response = await fetch(abs(path), { cache: 'reload' })
        if (!response.ok) throw new Error(`${path}: ${response.status}`)
        await cache.put(abs(path), response)
      }
      const wanted = FILES.core.filter((path) => path !== 'index.html' && !(hashed(path) && have.has(abs(path))))
      await Promise.all(wanted.map(save))
      // The page goes in last, so a saved page never points at files that are not saved yet.
      await save('index.html')
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      for (const request of await cache.keys()) if (!KEEP.has(request.url)) await cache.delete(request)
      await self.clients.claim()
    })(),
  )
})

async function cacheFirst(request, key) {
  const cache = await caches.open(CACHE)
  const saved = await cache.match(key)
  if (saved) return saved
  const response = await fetch(request)
  if (response.ok && KEEP.has(key)) await cache.put(key, response.clone())
  return response
}

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(key, response.clone())
    return response
  } catch (error) {
    const saved = await cache.match(key)
    if (saved) return saved
    throw error
  }
}

/** Answer from the saved copy at once and refresh it in the background. */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(FONT_CACHE)
  const saved = await cache.match(request)
  const fresh = fetch(request)
    .then((response) => {
      if (response.ok) void cache.put(request, response.clone())
      return response
    })
    .catch(() => saved ?? Response.error())
  return saved ?? fresh
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (FONT_HOSTS.includes(url.hostname)) return event.respondWith(staleWhileRevalidate(request))
  // Other sites, and requests with a query (the "am I online?" check), go straight to the network.
  if (url.origin !== self.location.origin || !url.href.startsWith(scope) || url.search) return

  const path = url.pathname.slice(new URL(scope).pathname.length)
  if (request.mode === 'navigate') {
    if (path === '' || path === 'index.html') event.respondWith(cacheFirst(request, PAGE))
    return
  }
  if (path === 'gold.json') return event.respondWith(networkFirst(request, abs(path)))
  if (KEEP.has(abs(path))) event.respondWith(cacheFirst(request, abs(path)))
})
