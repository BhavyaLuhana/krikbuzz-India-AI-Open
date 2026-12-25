const prefix = 'krikbuzz-shell-';
const version = prefix + '__VERSION__';
const files = __ASSETS__;

self.addEventListener('install', event => {
  // Install atomically. Leave an existing worker in charge until its tabs close.
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(files.map(path => new Request(path, {cache: 'reload'})))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const home = request.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname);
  if (!home && !files.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    if (home) {
      // Prefer the current deployment. Don't wait for a sleeping host to show a saved score.
      try {
        const response = await fetch(request, {signal: AbortSignal.timeout(3000)});
        if (response.ok) return response;
      } catch { /* Offline or server still starting. */ }
      return await cache.match('/index.html') ?? fetch(request);
    }
    return await cache.match(url.pathname) ?? fetch(request);
  })());
});

// A first visit after the upgrade may still be controlled by the offline-only worker.
self.addEventListener('message', event => {
  if (event.data === 'wicket-support') event.ports[0]?.postMessage('ready');
});

self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (data?.type !== 'wicket' || !Number.isSafeInteger(data.seq) || data.seq < 1 ||
      typeof data.title !== 'string' || typeof data.body !== 'string') return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body, icon: '/icon-192.png', tag: 'wicket-' + data.seq
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const home = self.location.origin + '/';
    const tab = tabs.find(client => client.url.split(/[?#]/)[0] === home);
    if (tab) return tab.focus();
    return self.clients.openWindow('/');
  })());
});
