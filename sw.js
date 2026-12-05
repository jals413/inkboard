// loosedraw service worker. The cache version and file list below are
// filled in at build time (see vite.config.ts).
const CACHE = "loosedraw-2bb5409fe339";
const FONTS = "loosedraw-fonts";
const FILES = ["./","favicon.svg","manifest.webmanifest","assets/index-B_0ZlW2R.js","assets/AllPackages-CvO8jTRV.js","assets/BaseConfiguration-BqeAOllg.js","assets/Entities-ef7tFfjH.js","assets/InputJax-Cz0igKDX.js","assets/MathItem-y2kA9Kh0.js","assets/Options-CxB68ucq.js","assets/PrioritizedList-UfgvILrz.js","assets/Styles-5KGIYtkR.js","assets/TeXAtom-b7zYfcg8.js","assets/html-osdKOvZ7.js","assets/lengths-BAQA7a3B.js","assets/liteAdaptor-BKmyHIov.js","assets/mathjax-C4_KjV7f.js","assets/mo-uTjuZKLl.js","assets/svg-DnHChPhL.js","assets/tex-GdkaKJC0.js","assets/index-DH8kbUY8.css","assets/shantell-sans-cyrillic-400-normal-Cp5KOPMv.woff2","assets/shantell-sans-cyrillic-400-normal-yzKE5QnF.woff","assets/shantell-sans-cyrillic-ext-400-normal-CRITSbCX.woff","assets/shantell-sans-cyrillic-ext-400-normal-CmnrvRWX.woff2","assets/shantell-sans-latin-400-normal-CcMlhG-a.woff2","assets/shantell-sans-latin-400-normal-p77rJlyL.woff","assets/shantell-sans-latin-ext-400-normal-CtgLysDE.woff","assets/shantell-sans-latin-ext-400-normal-Dvojt9UL.woff2","assets/shantell-sans-vietnamese-400-normal-BGbVhMdP.woff","assets/shantell-sans-vietnamese-400-normal-CRDTjqOo.woff2"];

// Download the whole app up front so it opens with no network.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(FILES.map((file) => cache.add(file))))
      .then(() => self.skipWaiting()),
  );
});

// Drop caches left by older versions of the app.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // "inkboard-" caches are from the product's earlier name.
            .filter((key) => /^(loosedraw|inkboard)-/.test(key) && key !== CACHE && key !== FONTS)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  // Pages: try the network for the newest version. Only the app itself is
  // kept as the offline fallback; other pages (privacy, terms) are cached
  // under their own address, so they never replace the app.
  if (request.mode === "navigate") {
    const isApp = url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
    const key = isApp ? "./" : request;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(key, copy));
          }
          return response;
        })
        .catch(() => caches.match(key, { cacheName: CACHE })),
    );
    return;
  }

  // Everything else is content-hashed or static: cache first, then network.
  // ignoreVary: a page's <script> and a plain fetch send different headers,
  // and must still find the same cached file.
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            const name = url.pathname.includes("/fonts/") ? FONTS : CACHE;
            caches.open(name).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
