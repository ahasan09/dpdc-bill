import { Smartphone, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { isInstalled, needsManualInstall, type InstallPromptEvent } from '../lib/install'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Button } from './ui/button'

const KEY = 'dpdc-bill-check:install-hint-dismissed'

/** A one-time offer to put the app on the home screen, now that it opens without a connection. */
export function InstallHint() {
  const { t } = useI18n()
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })
  const [manual] = useState(
    () =>
      !isInstalled(navigator as { standalone?: boolean }, window.matchMedia('(display-mode: standalone)').matches) &&
      needsManualInstall(navigator.userAgent, navigator.maxTouchPoints),
  )

  useEffect(() => {
    const onPrompt = (event: Event) => {
      // Keep the browser's own banner away; the button below opens the same dialog.
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => setPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  function dismiss() {
    setDismissed(true)
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      /* ignore */
    }
  }

  async function install() {
    if (!prompt) return
    await prompt.prompt()
    // Asked once either way; the browser will not let the same event be used again.
    dismiss()
  }

  if (dismissed || (!prompt && !manual)) return null
  return (
    <Alert variant="info" className="relative mb-3 pr-10">
      <Smartphone />
      <AlertTitle>{t('installTitle')}</AlertTitle>
      <AlertDescription>
        <p>{prompt ? t('installBody') : t('installBodyIos')}</p>
        {prompt && (
          <Button size="sm" className="mt-2 w-fit" onClick={install}>
            {t('installButton')}
          </Button>
        )}
      </AlertDescription>
      <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label={t('close')} onClick={dismiss}>
        <X />
      </Button>
    </Alert>
  )
}
