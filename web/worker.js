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
