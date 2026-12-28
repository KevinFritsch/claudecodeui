import { api } from '@/shared/api';

const READY_TIMEOUT_MS = 10_000;

/** `ready` never settles when the service worker could not install, which left the button spinning. */
export function readyServiceWorker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error('The background worker did not start. Close the app completely and open it again.')), READY_TIMEOUT_MS);
    }),
  ]);
}

/** Used by the push button in Settings, and below when the app opens. */
export async function saveSubscription(subscription: PushSubscription, isSync: boolean): Promise<void> {
  const { endpoint, keys } = subscription.toJSON();
  const response = await api.settings.push.subscribe({ endpoint, keys, isSync });
  if (!response.ok) throw new Error(`The server did not accept this device (${response.status}).`);
}

/**
 * Used by ProjectEffects when the app opens: a device that has push on tells
 * the server again. The server may have lost it, and the settings page only
 * looks at the browser, so it would say "enabled" while nothing arrives.
 */
export async function syncPushSubscription(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const subscription = await (await readyServiceWorker()).pushManager.getSubscription();
    if (subscription) await saveSubscription(subscription, true);
  } catch (error) {
    console.warn('Push registration was not refreshed:', error);
  }
}
