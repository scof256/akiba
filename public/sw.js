// Only this public shell can enter Cache Storage. Licensed bytes stay encrypted in IndexedDB.
const version = "akiba-shell-v2",
  files = ["/offline.html", "/offline.js", "/images/akiba.svg"];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(version)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("akiba-shell-") && name !== version)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (files.includes(url.pathname))
    event.respondWith(
      caches.match(url.pathname).then((r) => r || fetch(request)),
    );
  // Auth navigations redirect off-site. Let the browser handle them directly.
  else if (
    request.mode === "navigate" &&
    !url.pathname.startsWith("/api/") &&
    !["/login", "/signup"].includes(url.pathname)
  )
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html")),
    );
});
