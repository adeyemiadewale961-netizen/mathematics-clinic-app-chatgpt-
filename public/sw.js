const CACHE_PREFIX = "mathematics-clinic-shell-v3";
const APP_BASE = new URL("./", self.registration.scope);
const SHELL_CACHE = CACHE_PREFIX + ":" + APP_BASE.pathname;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.add(new URL("./", APP_BASE).href);
    await cache.add(new URL("index.html", APP_BASE).href).catch(() => undefined);
    // Precache every built app chunk, including lazy-loaded tab screens, so offline
    // navigation works even when a learner has never opened those tabs.
    try {
      const manifestResponse = await fetch(new URL(".vite/manifest.json", APP_BASE));
      if (manifestResponse.ok) {
        const manifest = await manifestResponse.json();
        const assets = new Set();
        const visited = new Set();
        const visit = (entry) => {
          if (!entry || typeof entry !== "object" || visited.has(entry)) return;
          visited.add(entry);
          if (entry.file) assets.add(entry.file);
          for (const file of [...(entry.css || []), ...(entry.assets || [])]) assets.add(file);
          for (const key of [...(entry.imports || []), ...(entry.dynamicImports || [])]) visit(manifest[key]);
        };
        for (const entry of Object.values(manifest)) visit(entry);
        await Promise.all([...assets].map((file) => cache.add(new URL(file, APP_BASE).href).catch(() => undefined)));
      }
    } catch { /* Older deployments still cache assets as they are first requested. */ }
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
    const shellUrl = new URL("./", APP_BASE).href;
    const networkFirst = caches.open(SHELL_CACHE).then(async (cache) => {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(shellUrl, response.clone());
      return response;
    }).catch(() => null);
    event.waitUntil(networkFirst.then(() => undefined));
    event.respondWith((async () => {
      // Prefer the newest HTML on every online launch. Use the saved shell only
      // when offline, preventing an installed PWA from reopening an obsolete app bundle.
      const fresh = await networkFirst;
      if (fresh) return fresh;
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match(request)) || (await cache.match(shellUrl)) || Response.error();
    })());
    return;
  }

  // Cache only versioned app assets. Never cache API responses, auth, or user records.
  if (!/\.(?:js|css|mjs|svg|png|jpe?g|webp|avif|woff2?|ttf|ico|mp3|m4a|ogg|wav)$/i.test(url.pathname)) return;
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
