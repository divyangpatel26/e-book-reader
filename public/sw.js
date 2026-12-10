/* Folio service worker — offline app shell, asset caching, background sync.
 *
 * - Static assets (/_next/static, /pdfjs, /icons): cache-first (content-hashed / versioned).
 * - Page navigations: network-first, falling back to the last cached copy, then /offline.html.
 * - Book covers: stale-while-revalidate.
 * - API + PDF bytes: never cached here (the app keeps per-account data in IndexedDB,
 *   and downloaded books are stored there explicitly).
 * - Background Sync: replays the IndexedDB outbox (bookmarks, notes, highlights,
 *   session heartbeats) when connectivity returns, even if no tab is open.
 */
const VERSION = "v1";
const STATIC = `folio-static-${VERSION}`;
const PAGES = `folio-pages-${VERSION}`;
const COVERS = `folio-covers-${VERSION}`;
const PRECACHE = ["/offline.html", "/icons/icon.svg", "/icons/icon-192.png", "/manifest.webmanifest", "/pdfjs/pdf.worker.min.mjs"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("folio-") && ![STATIC, PAGES, COVERS].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/pdfjs/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(req, STATIC));
    return;
  }
  if (/^\/api\/books\/[^/]+\/cover$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(req, COVERS));
    return;
  }
  if (url.pathname.startsWith("/api/")) return; // network only
  if (req.mode === "navigate") {
    event.respondWith(networkFirstPage(req));
  }
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || network;
}

async function networkFirstPage(req) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    // Only cache successful, non-redirected app pages.
    if (res.ok && !res.redirected) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = (await cache.match(req)) || (await cache.match(new URL(req.url).pathname));
    if (hit) return hit;
    return (await caches.match("/offline.html")) || new Response("Offline", { status: 503 });
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_CACHES") {
    event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(COVERS)]));
  }
});

// ── Background sync: replay the offline outbox ──
self.addEventListener("sync", (event) => {
  if (event.tag === "folio-outbox") event.waitUntil(replayOutboxes());
});

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function replayOutboxes() {
  const dbs = (await indexedDB.databases?.()) || [];
  for (const info of dbs) {
    if (!info.name?.startsWith("folio-")) continue;
    const db = await idbRequest(indexedDB.open(info.name));
    if (!db.objectStoreNames.contains("outbox")) {
      db.close();
      continue;
    }
    const items = await idbRequest(db.transaction("outbox").objectStore("outbox").getAll());
    items.sort((a, b) => a.createdAt - b.createdAt);
    for (const item of items) {
      try {
        const res = await fetch(item.url, {
          method: item.method,
          headers: item.body !== undefined ? { "Content-Type": "application/json" } : {},
          body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
          credentials: "same-origin",
        });
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
          await idbRequest(db.transaction("outbox", "readwrite").objectStore("outbox").delete(item.id));
        }
      } catch {
        db.close();
        throw new Error("still offline"); // lets the browser retry the sync later
      }
    }
    db.close();
  }
  const clients = await self.clients.matchAll();
  clients.forEach((c) => c.postMessage({ type: "FLUSH_OUTBOX" }));
}
