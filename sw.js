// Offline: the app and the emulator kept on install; firmware packages kept the first time they
// play (so a firmware already tried plays without internet); the lists go to the network first.
const VERSION = "fm1a-v3";
const SHELL = [
  "./", "index.html", "css/app.css", "js/app.js", "js/catalog.js", "js/wheel.js", "js/midi.js",
  "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/fm1-emu/fm1_web.wasm", "vendor/fm1-emu/worklet.js", "vendor/fm1-emu/fwsc.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("fm1a-") && k !== VERSION && k !== "fm1a-fw").map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // firmware packages: cache first (they are versioned by name)
  if (url.pathname.endsWith(".fwsc")) {
    e.respondWith(caches.open("fm1a-fw").then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    }));
    return;
  }
  // the catalogs are kept by the page (localStorage): straight to the network
  if (url.origin !== location.origin) return;
  // the app: network first (updates arrive), cache when offline
  // (no-cache: ask the server every time, so an update is never held back by the HTTP cache)
  e.respondWith(fetch(req.url, { cache: "no-cache" }).then((r) => {   // (the URL: a navigation request takes no init)
    if (r.ok) caches.open(VERSION).then((c) => c.put(req, r.clone()));
    return r;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match("index.html"))));
});
