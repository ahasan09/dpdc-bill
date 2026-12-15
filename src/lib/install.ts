/** Helpers for the one-time "add to home screen" hint. */

/** Chrome's event that lets a page offer its own install button. */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Already opened from the home screen, so there is nothing to offer. */
export function isInstalled(nav: { standalone?: boolean }, standaloneDisplay: boolean): boolean {
  return standaloneDisplay || nav.standalone === true
}

/** iPhone and iPad have no install event; people add the app from the Share menu, so they get instructions instead. */
export function needsManualInstall(userAgent: string, maxTouchPoints: number): boolean {
  // iPadOS calls itself a Mac, but a real Mac has no touch screen.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}
