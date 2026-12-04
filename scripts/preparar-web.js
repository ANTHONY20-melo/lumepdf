/* LUMEPDF — prepara a pasta www/ para o Capacitor.
   Copia apenas os arquivos de runtime (sem node_modules, dist, tests),
   evitando que o app mobile carregue o projeto inteiro. */

"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");

const ARQUIVOS = ["manifest.json", "sw.js", "icon-192.png", "icon-512.png"];
const PASTAS = ["css", "js", "vendor", "fonts"];

function copiar(origem, destino) {
  fs.cpSync(origem, destino, { recursive: true });
}

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

const htmls = fs.readdirSync(ROOT)
  .filter((nome) => nome.endsWith(".html"))
  .sort();

for (const html of htmls) copiar(path.join(ROOT, html), path.join(WWW, html));
for (const arquivo of ARQUIVOS) {
  if (fs.existsSync(path.join(ROOT, arquivo))) copiar(path.join(ROOT, arquivo), path.join(WWW, arquivo));
}
for (const pasta of PASTAS) {
  if (!fs.existsSync(path.join(ROOT, pasta))) throw new Error("Pasta ausente: " + pasta);
  copiar(path.join(ROOT, pasta), path.join(WWW, pasta));
}

const total = fs.readdirSync(WWW).length;
console.log(`OK  www/ preparada com ${total} entradas (${htmls.length} páginas HTML)`);
