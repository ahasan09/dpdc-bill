import { useEffect, useState } from 'react'

const PROBE_EVERY_MS = 15_000

/** One tiny request to our own site; it only fails when there is really no connection. */
async function reachable(): Promise<boolean> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}manifest.webmanifest?online=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    return res.ok || res.status < 500
  } catch {
    return false
  }
}

/**
 * Whether we're online. `navigator.onLine === false` alone isn't trusted: Chrome reports it
 * with some VPNs and virtual network adapters while the internet works fine. So "offline"
 * only counts once a real request fails, and it's checked again until the connection is back.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const run = { stopped: false, timer: 0 as ReturnType<typeof setTimeout> | 0 }

    const check = async () => {
      clearTimeout(run.timer)
      if (navigator.onLine) {
        setOnline(true)
        return
      }
      const ok = await reachable()
      if (run.stopped) return
      setOnline(ok)
      // The browser still says offline: keep checking so the banner clears on its own.
      if (!navigator.onLine) run.timer = setTimeout(check, PROBE_EVERY_MS)
    }

    void check()
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      run.stopped = true
      clearTimeout(run.timer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])

  return online
}
