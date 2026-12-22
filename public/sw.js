// Offline: a página vem da rede quando há rede; os arquivos com hash no nome vêm do cache.
const CACHE = 'chessken-1';
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE), html = await (await fetch('./', { cache: 'reload' })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
    const css = await Promise.all(assets.filter((a) => a.endsWith('.css')).map(async (a) => {
      const base = new URL(a, self.registration.scope);
      return [...(await (await fetch(base)).text()).matchAll(/url\(["']?([^"')]+\.woff2)/g)].map((m) => new URL(m[1], base).href);
    }));
    await c.addAll(['./', ...assets, ...css.flat()]);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = page ? './' : e.request;
    const hit = await c.match(key, { ignoreVary: true });
    if (hit && !page) return hit;
    try {
      const r = await fetch(e.request);
      if (r.ok) c.put(key, r.clone());
      return r;
    } catch { return hit ?? Response.error(); }
  })());
});
