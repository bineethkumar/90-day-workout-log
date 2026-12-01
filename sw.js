// Service worker: lets the app open instantly and work offline.
// Bump VERSION whenever app files change so phones pick up the new build.
const VERSION = "wl90-v13";
const SHELL = ["./", "index.html", "styles.css", "app.js", "plan.js", "recipes.js", "config.js", "manifest.json", "install.js", "icon.svg",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-64.png", "icons/apple-touch-icon.png", "assets/hero.jpg", "assets/barbell.jpg", "assets/medal.png",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.hostname.endsWith("supabase.co")) return;            // live data: always network
  if (url.origin === location.origin) {
    // App files: network first so updates arrive, cache when offline.
    e.respondWith(fetch(req, { cache: "no-cache" }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match(new URL("index.html", self.registration.scope).href))));
    return;
  }
  // Fonts and the supabase library: cache first.
  e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
    const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res;
  })));
});
