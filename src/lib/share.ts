/** Hands text or a file to the device's share sheet (WhatsApp, e-mail, …) where the browser has one. */

export type ShareResult = 'shared' | 'cancelled' | 'unsupported' | 'failed'

export const canShare = (): boolean => typeof navigator !== 'undefined' && typeof navigator.share === 'function'

/** Whether files of this type can go to the share sheet; desktop browsers often share text only. */
export function canShareFile(type: string): boolean {
  if (!canShare() || typeof navigator.canShare !== 'function' || typeof File === 'undefined') return false
  try {
    return navigator.canShare({ files: [new File([''], 'file', { type })] })
  } catch {
    return false
  }
}

export async function share(data: ShareData): Promise<ShareResult> {
  if (!canShare()) return 'unsupported'
  if (data.files?.length && !(typeof navigator.canShare === 'function' && navigator.canShare({ files: data.files }))) return 'unsupported'
  try {
    await navigator.share(data)
    return 'shared'
  } catch (error) {
    // Closing the share sheet without picking anything is not a failure.
    return error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed'
  }
}
