/* LumePDF Service Worker — cache offline real (sem CDN)
   Todas as bibliotecas agora são locais (vendor/), então o app funciona
   offline após a primeira visita — inclusive instalado como PWA. */

const CACHE_NAME = "lumepdf-v1.2.0";

const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./juntar.html",
  "./dividir.html",
  "./organizar.html",
  "./comprimir.html",
  "./rodar.html",
  "./numerar.html",
  "./jpg-para-pdf.html",
  "./pdf-para-word.html",
  "./word-para-pdf.html",
  "./pdf-para-excel.html",
  "./excel-para-pdf.html",
  "./pdf-para-powerpoint.html",
  "./powerpoint-para-pdf.html",
  "./pdf-para-jpg.html",
  "./marca-dagua.html",
  "./reparar.html",
  "./css/estilo.css",
  "./css/fontes.css",
  "./fonts/source-sans-3-400.woff2",
  "./fonts/source-sans-3-600.woff2",
  "./fonts/source-sans-3-700.woff2",
  "./fonts/source-serif-4-600.woff2",
  "./fonts/source-serif-4-700.woff2",
  "./js/comum.js",
  "./js/ferramenta.js",
  "./js/organizar.js",
  "./vendor/pdf-lib.min.js",
  "./vendor/pdf.min.js",
  "./vendor/pdf.worker.min.js",
  "./vendor/jszip.min.js",
  "./vendor/docx.umd.js",
  "./vendor/pptxgen.bundle.js",
  "./vendor/xlsx.full.min.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // nada externo para cachear

  // Navegação/HTML: rede primeiro, cache como fallback offline
  if (request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return caches.match("./index.html");
        })
    );
    return;
  }

  // CSS/JS/ícones/bibliotecas: cache primeiro (rápido e offline)
  if (STATIC_ASSETS.some((asset) => request.url.endsWith(asset.replace("./", "")))) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // Demais requisições do mesmo domínio: rede primeiro com fallback de cache
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

console.log("[SW] LumePDF Service Worker pronto");
