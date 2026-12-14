/* Mathematics Clinic offline app-shell cache.
 * Only the static application shell and versioned same-origin assets are cached.
 * Authenticated API, Supabase, uploads, and user data are never intercepted/cached.
 */
const CACHE_NAME = "mathematics-clinic-shell-v1";
const ASSET_PATTERN = /\\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|jpe?g|webp|ico)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shell = new URL("./index.html", self.registration.scope);
    try {
      const response = await fetch(shell, { cache: "reload" });
      if (response.ok) await cache.put(shell, response);
    } catch {
      // The installed bundle can still start from its already packaged files.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("mathematics-clinic-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const shell = new URL("./index.html", self.registration.scope);
      try {
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(shell, response.clone());
          return response;
        }
        return (await cache.match(shell)) || response;
      } catch {
        return (await cache.match(shell)) || new Response(
          "Mathematics Clinic is temporarily unavailable offline. Reopen the app when its files have been installed.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
    })());
    return;
  }

  // App bundles are immutable/hash-versioned. Serve the cached copy immediately
  // and refresh it quietly; never cache API or authenticated user responses.
  if (ASSET_PATTERN.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      const network = fetch(request).then((response) => {
        if (response.ok && response.type === "basic") void cache.put(request, response.clone());
        return response;
      });
      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      try { return await network; } catch { return new Response("", { status: 504 }); }
    })());
  }
});
