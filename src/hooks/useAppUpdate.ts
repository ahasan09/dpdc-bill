import { useEffect } from 'react'

/**
 * Registers the service worker that keeps the app on the device, and calls `onReady` when a newer
 * build has finished downloading. That build is already saved, so a plain reload switches to it.
 * Only in the built app, never while developing.
 */
export function useAppUpdate(onReady: () => void): void {
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const run = { stopped: false }
    const register = () => {
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`)
        .then((registration) => {
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing
            if (!worker) return
            worker.addEventListener('statechange', () => {
              // No controller means this is the very first install, not an update.
              if (worker.state === 'installed' && navigator.serviceWorker.controller && !run.stopped) onReady()
            })
          })
        })
        .catch(() => {})
    }
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register, { once: true })
    return () => {
      run.stopped = true
      window.removeEventListener('load', register)
    }
    // Registered once; the callback only shows a notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
