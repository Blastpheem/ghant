/* Lets the web version open offline once it has been loaded.
   Only the app's own files are cached. Charts are never sent anywhere.
   Always asks the site for the newest copy first (so updates arrive straight away),
   and falls back to the saved copy only when offline. */
const VERSION = "2026.11.30.7";
const CACHE = "ghant-" + VERSION;
const FILES = ["./", "index.html", "styles.css?v=" + VERSION, "store.js?v=" + VERSION, "xlsx.js?v=" + VERSION,
  "csvimport.js?v=" + VERSION, "templates.js?v=" + VERSION, "app.js?v=" + VERSION, "icon.svg", "manifest.webmanifest",
  "manual.html", "manual.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  // pages: normal fetch (keeps redirects working); everything else: skip the browser's HTTP cache
  const net = req.mode === "navigate" ? fetch(req) : fetch(req.url, { cache: "no-cache", credentials: "same-origin" });
  e.respondWith(
    net.then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }))
  );
});
