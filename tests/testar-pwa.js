/* LUMEPDF — teste PWA/offline
   Sobe um servidor estático temporário, carrega a home, espera o Service Worker
   assumir, corta a rede e confirma que uma ferramenta abre e processa um PDF. */

"use strict";
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const PORTA = 8099;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

function servir() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = url === "/" ? "index.html" : url.replace(/^\/+/, "");
      const arq = path.join(ROOT, rel);
      if (!arq.startsWith(ROOT) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) {
        res.writeHead(404); res.end("404"); return;
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(arq)] || "application/octet-stream" });
      fs.createReadStream(arq).pipe(res);
    });
    server.listen(PORTA, "127.0.0.1", () => resolve(server));
  });
}

(async () => {
  const BASE = process.env.LUME_URL ? process.env.LUME_URL.replace(/\/$/, "") : null;
  const server = BASE ? null : await servir();
  const base = BASE || `http://127.0.0.1:${PORTA}`;
  const edge = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((p) => fs.existsSync(p));
  if (!edge) throw new Error("Edge não encontrado");

  const browser = await chromium.launch({ executablePath: edge, headless: true });
  const contexto = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const pagina = await contexto.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(String(e)));

  await pagina.goto(`${base}/`, { waitUntil: "load" });
  await pagina.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await pagina.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });

  const cacheInfo = await pagina.evaluate(async () => {
    const nomes = await caches.keys();
    const detalhes = {};
    for (const nome of nomes) {
      const cache = await caches.open(nome);
      detalhes[nome] = (await cache.keys()).length;
    }
    return detalhes;
  });

  const manifest = await pagina.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const resp = await fetch(link.href);
    return resp.json();
  });

  /* corta a internet e recarrega direto numa ferramenta */
  await contexto.setOffline(true);
  await pagina.goto(`${base}/juntar.html`, { waitUntil: "load", timeout: 30000 });
  const offlineOk = await pagina.evaluate(() => ({
    titulo: document.title,
    temLib: typeof window.PDFLib !== "undefined",
    temApp: !!document.getElementById("app"),
  }));

  /* processa um PDF de verdade sem rede */
  const fixture = path.join(__dirname, "tmp", "t1.pdf");
  if (!fs.existsSync(fixture)) throw new Error("fixture tests/tmp/t1.pdf ausente — rode npm test antes");
  await pagina.setInputFiles("#inputArq", [fixture, fixture]);
  await pagina.click("#btnAcao");
  await pagina.waitForSelector(".resultado-card a", { timeout: 60000 });
  const resultado = await pagina.locator(".resultado-card a").first().getAttribute("download");

  await browser.close();
  if (server) server.close();

  const totalCacheado = Object.values(cacheInfo).reduce((a, b) => a + b, 0);
  console.log("CACHES:", JSON.stringify(cacheInfo));
  console.log("MANIFEST:", manifest.name, "| start_url:", manifest.start_url, "| icones:", manifest.icons.length);
  console.log("OFFLINE:", JSON.stringify(offlineOk));
  console.log("PROCESSOU OFFLINE:", resultado);
  if (erros.length) throw new Error("pageerror: " + erros[0]);
  if (!offlineOk.temLib || !offlineOk.temApp) throw new Error("ferramenta não funcionou offline");
  if (totalCacheado < 20) throw new Error("cache do SW incompleto: " + totalCacheado);
  if (!/\.pdf$/i.test(resultado || "")) throw new Error("resultado offline inválido");
  console.log("PWA/offline: TUDO BEM");
})().catch((e) => { console.error("FALHOU:", e); process.exit(1); });
