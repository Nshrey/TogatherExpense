// Lets the installed app open without internet. It always tries the network first,
// so a new version shows up on the next open. If you add a file the page needs, list it here.
const CACHE = "together-v1";
const FILES = [
  "/",
  "/src/css/styles.css",
  "/src/js/app.js",
  "/src/js/supabase-config.js",
  "/src/js/supabase.js",
  "/src/js/sync.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (ev) => {
  // Only the app's own files. Supabase requests are never cached.
  if (
    ev.request.method !== "GET" ||
    new URL(ev.request.url).origin !== location.origin
  )
    return;
  ev.respondWith(
    fetch(ev.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          ev.waitUntil(caches.open(CACHE).then((c) => c.put(ev.request, copy)));
        }
        return res;
      })
      .catch(async () => (await caches.match(ev.request)) || Response.error()),
  );
});
