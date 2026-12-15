const CACHE_NAME = "rabindra-swarabitan-pro-v6";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png"
];
const CDN_LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
];

async function cacheCdnLibs(cache) {
  const results = [];
  for (const url of CDN_LIBS) {
    try {
      const resp = await fetch(url, { mode: "cors", cache: "reload" });
      if (!resp.ok || (resp.type !== "cors" && resp.type !== "basic")) {
        throw new Error("Invalid CORS response (" + resp.status + ", " + resp.type + ")");
      }
      await cache.put(url, resp.clone());
      results.push({ url, ok: true });
    } catch (err) {
      results.push({ url, ok: false, error: String(err && err.message || err) });
    }
  }
  return results;
}

async function verifyOfflineStatus() {
  const cache = await caches.open(CACHE_NAME);
  const missingCore = [];
  for (const asset of CORE_ASSETS) {
    const m = (await cache.match(new URL(asset, self.location.href).href)) || (await cache.match(asset));
    if (!m) missingCore.push(asset);
  }
  const missingLibs = [];
  for (const url of CDN_LIBS) {
    const m = await cache.match(url);
    if (!m) missingLibs.push(url);
  }
  return {
    cacheName: CACHE_NAME,
    coreReady: missingCore.length === 0,
    libsReady: missingLibs.length === 0,
    offlineReady: missingCore.length === 0 && missingLibs.length === 0,
    missingCore,
    missingLibs
  };
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS);
    await cacheCdnLibs(cache);
    self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("rabindra-swarabitan-pro-") && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  const msg = event.data || {};
  const port = event.ports && event.ports[0];
  if (msg.type === "CHECK_OFFLINE_STATUS") {
    event.waitUntil((async () => {
      const status = await verifyOfflineStatus();
      if (port) port.postMessage(status);
    })());
  } else if (msg.type === "RETRY_CACHE_LIBS") {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_NAME);
      try { await cache.addAll(CORE_ASSETS); } catch (e) {}
      const libResults = await cacheCdnLibs(cache);
      const status = await verifyOfflineStatus();
      if (port) port.postMessage({ ...status, libResults });
    })());
  }
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.toLowerCase().endsWith(".pdf")) return;

  if (req.mode === "navigate" || url.pathname.endsWith(".html")) {
    event.respondWith((async () => {
      try {
        const net = await fetch(req);
        if (net.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, net.clone());
        }
        return net;
      } catch (e) {
        return (await caches.match(req)) || (await caches.match(new URL("./index.html", self.location.href).href));
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const net = await fetch(req);
      if (net.ok && (url.origin === self.location.origin || url.hostname === "cdnjs.cloudflare.com")) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, net.clone());
      }
      return net;
    } catch (e) {
      return cached || Response.error();
    }
  })());
});
