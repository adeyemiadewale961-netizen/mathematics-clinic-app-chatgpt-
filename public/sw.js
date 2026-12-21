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
    const refresh = caches.open(SHELL_CACHE).then((cache) => fetch(request).then(async (response) => {
      if (response.ok && response.type === "basic") await cache.put(shellUrl, response.clone());
      return response;
    })).catch(() => null);
    event.waitUntil(refresh.then(() => undefined));
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request) || await cache.match(shellUrl);
      // Open the previously saved app shell immediately when available (WhatsApp-like
      // offline launch); refresh it quietly so the next launch receives the latest build.
      return cached || (await refresh) || Response.error();
    })());
    return;
  }

  // Cache only versioned app assets. Never cache API responses, auth, or user records.
  if (!/\.(?:js|css|mjs|svg|png|jpe?g|webp|avif|woff2?|ttf|ico|mp3|m4a|ogg|wav)$/i.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    const network = fetch(request).then(async (response) => {
      if (response.ok && response.type === "basic") {
        // Keep the worker alive until the Cache API write has completed.
        await cache.put(request, response.clone());
      }
      return response;
    }).catch(() => null);

    // Cache-first keeps the current screen responsive; the network refresh updates
    // the cache for the next visit without blocking the cached response.
    event.waitUntil(network.then(() => undefined));
    return cached || (await network) || Response.error();
  })());
});
