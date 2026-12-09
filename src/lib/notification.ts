/**
 * Notification helpers. Uses the official OpenCloud `useMessages` Pinia store
 * to show in-page toasts — the same mechanism the main app uses, so styling
 * and theming are consistent everywhere.
 */
import { useMessages } from '@opencloud-eu/web-pkg'

export function notificationsSupported(): boolean {
  return typeof Notification !== 'undefined' && 'permission' in Notification
}

const NOTIF_PREF_KEY = 'oc-duplicates-notifications'

export function isNotificationPreferred(): boolean {
  try {
    return localStorage.getItem(NOTIF_PREF_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setNotificationPreferred(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIF_PREF_KEY, String(enabled))
  } catch {
    // storage unavailable; ignore
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied'
  return Notification.requestPermission()
}

/**
 * Show an in-page toast using the official OpenCloud messages store.
 * Works whether or not the duplicates view is mounted, because Pinia stores
 * are app-level and the messages UI is rendered by the main OpenCloud shell.
 */
export function showInPageToast(message: string, duration = 6000): void {
  const messages = useMessages()
  messages.showMessage({
    title: message,
    status: 'success',
    timeout: duration / 1000,
  })
}

/** OS-level browser notification (for when the tab is in the background). */
export function notifyBrowser(title: string, body: string): void {
  if (!isNotificationPreferred()) return
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  try {
    const n = new Notification(title, { body })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // Some environments throw; ignore.
  }
}

export function formatBytesForNotification(bytes: number): string {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(1) + ' GB'
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB'
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB'
  return bytes + ' B'
}
