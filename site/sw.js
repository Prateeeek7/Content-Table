// Keeps a copy of the page on the phone, so an opened plan still works without a connection.
// Always asks the network first, so nobody is shown an old version while online.
const STORE = "table-2", FILES = ["./", "style.css", "app.js", "after.js", "desk.js", "later.js", "layout.js", "listen.js", "money.js", "planner.js", "talk.js", "text.js", "voices.js", "icon.svg", "app.webmanifest",
  "data/creators.json", "data/readings.json", "data/final.json", "data/replay.json", "data/results.json",
  "fonts/khand-500-latin.woff2", "fonts/khand-600-latin.woff2", "fonts/khand-500-latin-ext.woff2", "fonts/khand-600-latin-ext.woff2", "fonts/mukta-400-latin.woff2", "fonts/mukta-600-latin.woff2", "fonts/mukta-400-latin-ext.woff2", "fonts/mukta-600-latin-ext.woff2", "fonts/kalam-400-latin.woff2", "fonts/kalam-400-latin-ext.woff2"];

self.addEventListener("install", e => e.waitUntil(caches.open(STORE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("table-") && k !== STORE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;         // sentences to /read are never kept
  e.respondWith(caches.open(STORE).then(async store => {
    try {
      const r = await fetch(request);
      if (r.ok) store.put(request, r.clone());
      return r;
    } catch (gone) {
      const kept = await store.match(request, { ignoreSearch: true });
      if (kept) return kept;
      throw gone;
    }
  }));
});
