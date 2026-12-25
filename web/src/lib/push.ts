import { api } from './api';
import {
  isNative,
  nativeNotificationPermission,
  nativeNotificationPermissionRead,
  nativeNotify,
} from './native';

export type NotificationPermissionState = NotificationPermission | 'unsupported';
export type PushSetupState = 'enabled' | 'unavailable' | 'denied' | 'unsupported';

export type NotificationEnableResult = {
  permission: NotificationPermissionState;
  push: PushSetupState;
};

export type NotificationState = {
  permission: NotificationPermissionState;
  pushKeyConfigured: boolean;
  subscribed: boolean;
};

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

async function activeRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;
    const ready = navigator.serviceWorker.ready;
    const winner = await Promise.race([
      ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
    return winner || existing || null;
  } catch {
    return null;
  }
}

export async function fetchPushKey(): Promise<string | null> {
  try {
    const response = await api<{ publicKey: string | null }>('/push/key');
    return response.publicKey || null;
  } catch {
    return null;
  }
}

export async function readNotificationState(): Promise<NotificationState> {
  if (isNative) {
    return {
      permission: await nativeNotificationPermissionRead(),
      pushKeyConfigured: false,
      subscribed: false,
    };
  }
  const permission: NotificationPermissionState =
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const pushKey = await fetchPushKey();
  let subscribed = false;
  const registration = await activeRegistration();
  if (registration && 'PushManager' in window) {
    try {
      subscribed = Boolean(await registration.pushManager.getSubscription());
    } catch {
      subscribed = false;
    }
  }
  return { permission, pushKeyConfigured: Boolean(pushKey), subscribed };
}

export async function enableNotifications(): Promise<NotificationEnableResult> {
  if (isNative) {
    const permission = await nativeNotificationPermission();
    if (permission === 'unsupported') return { permission: 'unsupported', push: 'unsupported' };
    if (permission === 'denied') return { permission: 'denied', push: 'denied' };
    if (permission !== 'granted') return { permission: 'default', push: 'denied' };
    return { permission: 'granted', push: 'unavailable' };
  }
  if (typeof Notification === 'undefined') {
    return { permission: 'unsupported', push: 'unsupported' };
  }
  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      return { permission: Notification.permission, push: 'unavailable' };
    }
  }
  if (permission !== 'granted') return { permission, push: 'denied' };
  const registration = await activeRegistration();
  if (!registration || !('PushManager' in window)) return { permission, push: 'unsupported' };
  const publicKey = await fetchPushKey();
  if (!publicKey) return { permission, push: 'unavailable' };
  try {
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
    }
    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) return { permission, push: 'unavailable' };
    await api('/push/subscribe', {
      method: 'POST',
      body: { endpoint: json.endpoint, keys: { p256dh, auth } },
    });
    return { permission, push: 'enabled' };
  } catch {
    return { permission, push: 'unavailable' };
  }
}

export async function disablePush(): Promise<boolean> {
  if (isNative) return false;
  const registration = await activeRegistration();
  if (!registration || !('PushManager' in window)) return false;
  let subscription: PushSubscription | null = null;
  try {
    subscription = await registration.pushManager.getSubscription();
  } catch {
    return false;
  }
  if (!subscription) return true;
  try {
    await api('/push/subscribe', { method: 'DELETE', body: { endpoint: subscription.endpoint } });
  } catch {
    void 0;
  }
  try {
    await subscription.unsubscribe();
    return true;
  } catch {
    return false;
  }
}

export async function showTestNotification(): Promise<boolean> {
  if (isNative) return nativeNotify('Vesten', 'Notifications are working on this device.');
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const options: NotificationOptions = {
    body: 'Notifications are working on this device.',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: 'hearth-test',
  };
  const registration = await activeRegistration();
  if (registration && 'showNotification' in registration) {
    try {
      await registration.showNotification('Vesten', options);
      return true;
    } catch {
      void 0;
    }
  }
  try {
    new Notification('Vesten', options);
    return true;
  } catch {
    return false;
  }
}
