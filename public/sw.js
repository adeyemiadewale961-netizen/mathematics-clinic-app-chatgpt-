const CACHE_PREFIX = "mathematics-clinic-shell-v1";
const APP_BASE = new URL("./", self.registration.scope);
const SHELL_CACHE = CACHE_PREFIX + ":" + APP_BASE.pathname;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.add(new URL("./", APP_BASE).href);
    await cache.add(new URL("index.html", APP_BASE).href).catch(() => undefined);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX + ":") && key !== SHELL_CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== APP_BASE.origin || !url.pathname.startsWith(APP_BASE.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(new URL("./", APP_BASE).href, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || (await cache.match(new URL("./", APP_BASE).href)) || Response.error();
      }
    })());
    return;
  }

  // Cache only versioned app assets. Never cache API responses, auth, or user records.
  if (!/\.(?:js|css|mjs|svg|png|jpe?g|webp|avif|woff2?|ttf|ico)$/i.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    const network = fetch(request).then((response) => {
      if (response.ok && response.type === "basic") void cache.put(request, response.clone());
      return response;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});
