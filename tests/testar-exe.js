/* LUMEPDF — smoke test do EXE empacotado via CDP
   Abre win-unpacked\LumePDF.exe, percorre as 17 páginas, desliga a rede
   e confirma que a ferramenta Juntar processa um PDF local (offline real). */

"use strict";
const { chromium } = require("playwright-core");
const { spawn, execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const EXE = path.join(ROOT, "dist", "win-unpacked", "LumePDF.exe");
const FIXTURE = path.join(__dirname, "tmp", "t1.pdf");
const PORTA = 9333;

function esperarCdp(tentativa) {
  return new Promise((resolve, reject) => {
    const limite = setTimeout(() => reject(new Error("CDP não subiu")), tentativa || 30000);
    const pedir = () => {
      http.get(`http://127.0.0.1:${PORTA}/json/version`, (res) => {
        res.resume();
        clearTimeout(limite);
        resolve(true);
      }).on("error", () => setTimeout(pedir, 500));
    };
    setTimeout(pedir, 500);
  });
}

function matar() {
  try { execSync("taskkill /IM LumePDF.exe /F", { stdio: "ignore" }); } catch (_) { /* nada */ }
}

(async () => {
  if (!fs.existsSync(EXE)) throw new Error("EXE ausente: rode npm run dist antes");
  if (!fs.existsSync(FIXTURE)) throw new Error("Fixture ausente: rode npm test antes");

  const proc = spawn(EXE, [`--remote-debugging-port=${PORTA}`], { detached: false });
  const erros = [];
  try {
    await esperarCdp();
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`);
    const ctx = browser.contexts()[0];
    const page = ctx.pages()[0];
    page.on("pageerror", (e) => erros.push("pageerror: " + e));

    console.log("TITULO ATUAL:", await page.title());
    await page.reload({ waitUntil: "load" });

    await page.waitForSelector(".card-ferramenta", { timeout: 30000 });
    const cards = await page.locator(".card-ferramenta").count();
    console.log("CARDS NA HOME:", cards);
    if (cards < 16) throw new Error("home incompleta: " + cards + " cards");

    const rotas = ["juntar", "dividir", "comprimir", "rodar", "jpg-para-pdf", "numerar",
      "organizar", "marca-dagua", "reparar", "pdf-para-word", "word-para-pdf",
      "pdf-para-excel", "excel-para-pdf", "pdf-para-powerpoint", "powerpoint-para-pdf",
      "pdf-para-jpg"];
    let paginasOk = 0;
    for (const r of rotas) {
      await page.goto(`file:///${path.join(ROOT, r + ".html").replace(/\\/g, "/")}`, { waitUntil: "load" });
      const app = await page.locator("#app").count();
      if (app) paginasOk++;
      else erros.push(`${r}: #app ausente`);
    }
    console.log("PAGINAS COM APP:", paginasOk, "/", rotas.length);
    if (paginasOk !== rotas.length) throw new Error("páginas com falha");

    /* offline: desliga a rede e processa um PDF local */
    const client = await ctx.newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.emulateNetworkConditions", {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });

    await page.goto(`file:///${path.join(ROOT, "juntar.html").replace(/\\/g, "/")}`, { waitUntil: "load" });
    const libs = await page.evaluate(() => ({ pdfLib: typeof window.PDFLib, app: !!document.getElementById("app") }));
    await page.setInputFiles("#inputArq", [FIXTURE, FIXTURE]);
    await page.click("#btnAcao");
    await page.waitForSelector(".resultado-card a", { timeout: 60000 });
    const saida = await page.locator(".resultado-card a").first().getAttribute("download");
    console.log("OFFLINE:", JSON.stringify(libs), "=>", saida);
    if (libs.pdfLib !== "object" || !libs.app) throw new Error("bibliotecas locais não carregaram no EXE");
    if (!/\.pdf$/i.test(saida || "")) throw new Error("não gerou PDF offline");

    if (erros.length) throw new Error(erros.join(" | "));
    console.log("EXE EMPACOTADO: TUDO BEM (offline incluso)");
  } finally {
    try { process.kill(-proc.pid); } catch (_) { /* já fechou */ }
    try { proc.kill(); } catch (_) { /* já fechou */ }
    matar();
  }
})().catch((e) => {
  console.error("SMOKE FALHOU:", e);
  matar();
  process.exit(1);
});
