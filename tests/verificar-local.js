/* LUMEPDF — auditoria "100% local"
   Abre todas as páginas num servidor local e falha se qualquer requisição
   sair para um domínio externo (CDN, fontes, analytics). */

"use strict";
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const PORTA = 8097;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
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
  const server = await servir();
  const edge = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((p) => fs.existsSync(p));
  if (!edge) throw new Error("Edge não encontrado");

  const browser = await chromium.launch({ executablePath: edge, headless: true });
  const contexto = await browser.newContext();
  const pagina = await contexto.newPage();
  const externos = new Set();
  const erros = [];
  pagina.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "http:" || u.protocol === "https:") {
      if (u.hostname !== "127.0.0.1") externos.add(u.hostname);
    }
  });
  pagina.on("requestfailed", (r) => erros.push("requestfailed " + r.url()));
  pagina.on("pageerror", (e) => erros.push("pageerror " + e));

  const htmls = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html")).sort();
  let ok = 0;
  for (const html of htmls) {
    await pagina.goto(`http://127.0.0.1:${PORTA}/${html}`, { waitUntil: "networkidle", timeout: 30000 });
    const fontesOk = await pagina.evaluate(async () => {
      await Promise.all([
        document.fonts.load('16px "Source Sans 3"'),
        document.fonts.load('700 16px "Source Serif 4"'),
      ]);
      await document.fonts.ready;
      return document.fonts.check('16px "Source Sans 3"') && document.fonts.check('700 16px "Source Serif 4"');
    });
    if (!fontesOk) erros.push(html + ": fontes locais não carregaram");
    ok++;
    console.log("OK", html);
  }

  await browser.close();
  server.close();

  if (externos.size) throw new Error("requisições externas: " + [...externos].join(", "));
  if (erros.length) throw new Error(erros.join(" | "));
  console.log(`\n${ok} páginas auditadas — nenhuma requisição externa. 100% LOCAL.`);
})().catch((e) => { console.error("FALHOU:", e); process.exit(1); });
