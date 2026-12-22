/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare let self: ServiceWorkerGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Suporte a Web Push Notifications (PWA)
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: {
    title?: string;
    body?: string;
    tag?: string;
    url?: string;
    icon?: string;
  } = {};

  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'ATLAS', body: event.data.text() };
  }

  const defaultIcon = new URL('icons/atlas-192.png', self.registration.scope).href;
  const title = payload.title || 'ATLAS';
  const options: NotificationOptions = {
    body: payload.body || 'Você tem uma atualização pendente no ATLAS.',
    icon: payload.icon || defaultIcon,
    badge: defaultIcon,
    tag: payload.tag || 'atlas-notification',
    data: { url: payload.url || self.registration.scope },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data as { url?: string } | undefined)?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
