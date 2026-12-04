/* LUMEPDF - teste de QUALIDADE das conversões
   Valida o que separa o LumePDF de um "dump de texto":
   - compressão real (reamostragem de imagens) mantendo o texto pesquisável
   - PDF -> Excel com colunas de verdade
   - PowerPoint -> PDF com posições, fontes e imagens
   - Word -> PDF com título, negrito e tabela
   - PDF -> Word com tabela nativa
   - Excel -> PDF com grade e colunas alinhadas
*/

"use strict";
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const { PDFDocument, rgb, StandardFonts } = require("pdf-lib");
const JSZip = require("jszip");
const XLSX = require("xlsx");
const PptxGenJS = require("pptxgenjs");

const ROOT = path.join(__dirname, "..");
const TMP = path.join(__dirname, "tmp-qualidade");
const OUT = path.join(__dirname, "downloads-qualidade");

let ok = 0, falhas = 0;
const casos = [];

function log(tag, msg) { console.log(`[${tag}] ${msg}`); }
function url(tela) { return `file:///${path.join(ROOT, tela).replace(/\\/g, "/")}`; }

function validar(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function executar(pagina, tela, arquivos, preparar) {
  await pagina.goto(url(tela), { waitUntil: "load", timeout: 60000 });
  await pagina.setInputFiles("#inputArq", arquivos);
  if (preparar) await preparar(pagina);
  await pagina.click("#btnAcao");
  await pagina.waitForSelector(".resultado-card a", { timeout: 180000 });
  const nome = await pagina.locator(".resultado-card a").first().getAttribute("download");
  const espera = pagina.waitForEvent("download");
  await pagina.locator(".resultado-card a").first().click();
  const dl = await espera;
  const destino = path.join(OUT, `${Date.now()}-${nome}`);
  await dl.saveAs(destino);
  return { caminho: destino, nome };
}

async function lerPdf(pagina, arquivo) {
  const temLib = await pagina.evaluate(() => typeof pdfjsLib !== "undefined");
  if (!temLib) {
    await pagina.goto(url("pdf-para-excel.html"), { waitUntil: "load", timeout: 60000 });
  }
  const b64 = fs.readFileSync(arquivo).toString("base64");
  return pagina.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const doc = await pdfjsLib.getDocument({ data: arr }).promise;
    const paginas = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n);
      const vp = p.getViewport({ scale: 1 });
      const tc = await p.getTextContent();
      paginas.push({
        numero: n, largura: vp.width, altura: vp.height,
        itens: tc.items.map((it) => ({
          texto: it.str, x: it.transform[4], y: it.transform[5],
          h: it.height, w: it.width
        }))
      });
    }
    return { total: doc.numPages, paginas };
  }, b64);
}

async function teste(nome, fn) {
  try {
    await fn();
    ok++;
    casos.push({ nome, estado: "PASS" });
    log("OK", nome);
  } catch (e) {
    falhas++;
    casos.push({ nome, estado: "FAIL", erro: String(e).split("\n")[0] });
    log("FALHA", nome + ": " + String(e).split("\n")[0]);
  }
}

(async () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  const edge = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ].find((p) => fs.existsSync(p));
  if (!edge) throw new Error("Edge não encontrado");

  const browser = await chromium.launch({ executablePath: edge, headless: true });
  const contexto = await browser.newContext({ acceptDownloads: true, viewport: { width: 1300, height: 900 } });
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(180000);

  /* ---------- fixtures ---------- */

  /* JPEG grande com ruído (difícil de comprimir) */
  await pagina.goto("about:blank");
  const dataJpg = await pagina.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 2400; c.height = 1800;
    const g = c.getContext("2d");
    const img = g.createImageData(c.width, c.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const px = (i / 4) % c.width, py = Math.floor((i / 4) / c.width);
      img.data[i] = (px * 7 + py * 3) % 256;
      img.data[i + 1] = (px * 11 + py * 5) % 256;
      img.data[i + 2] = (px * 13 + py * 7) % 256;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL("image/jpeg", 0.95);
  });
  const jpgPath = path.join(TMP, "grande.jpg");
  fs.writeFileSync(jpgPath, Buffer.from(dataJpg.split(",")[1], "base64"));

  /* PDF pesado com imagem em todas as páginas + texto pesquisável */
  const fonte = await (async () => {
    const d = await PDFDocument.create();
    return d.embedFont(StandardFonts.Helvetica);
  })();
  const pesado = await PDFDocument.create();
  const imgPesada = await pesado.embedJpg(fs.readFileSync(jpgPath));
  const fontePesada = await pesado.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 6; i++) {
    const p = pesado.addPage([595.28, 841.89]);
    p.drawImage(imgPesada, { x: 0, y: 0, width: 595.28, height: 841.89 });
    p.drawText(`Texto pesquisavel pagina ${i}`, {
      x: 40, y: 40, size: 12, font: fontePesada, color: rgb(1, 1, 1)
    });
  }
  const pesadoPath = path.join(TMP, "pesado.pdf");
  fs.writeFileSync(pesadoPath, await pesado.save());

  /* PDF com tabela real (colunas em X fixos) */
  const tab = await PDFDocument.create();
  const fTab = await tab.embedFont(StandardFonts.Helvetica);
  const linhasTabela = [
    ["Produto", "Valor", "Data"],
    ["Teclado", "120", "01/01/2026"],
    ["Mouse", "45", "02/02/2026"],
    ["Monitor", "899", "03/03/2026"],
    ["Cadeira", "1500", "04/04/2026"]
  ];
  const pagTab = tab.addPage([595.28, 841.89]);
  linhasTabela.forEach((linha, i) => {
    const y = 760 - i * 26;
    pagTab.drawText(linha[0], { x: 60, y, size: 11, font: fTab });
    pagTab.drawText(linha[1], { x: 300, y, size: 11, font: fTab });
    pagTab.drawText(linha[2], { x: 450, y, size: 11, font: fTab });
  });
  const tabelaPath = path.join(TMP, "tabela.pdf");
  fs.writeFileSync(tabelaPath, await tab.save());

  /* PPTX com posições, negrito e imagem */
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  const slide = pptx.addSlide();
  slide.addText("Titulo posicionado", {
    x: 0.6, y: 0.5, w: 8, h: 0.9, fontSize: 32, bold: true, color: "1A1A1E"
  });
  slide.addText("Corpo do slide em 16 pontos", {
    x: 0.6, y: 1.7, w: 7, h: 1, fontSize: 16, color: "333333"
  });
  slide.addImage({ path: jpgPath, x: 9, y: 1.2, w: 3.4, h: 2.55 });
  const pptxPath = path.join(TMP, "posicionado.pptx");
  await pptx.writeFile({ fileName: pptxPath });

  /* DOCX com título, negrito e tabela */
  const zip = new JSZip();
  zip.file("[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    "</Types>");
  zip.file("_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    "</Relationships>");
  zip.file("word/document.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    "<w:body>" +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Titulo Grande do Documento</w:t></w:r></w:p>' +
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Texto em negrito de verdade</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Paragrafo normal depois do negrito.</w:t></w:r></w:p>' +
    "<w:tbl>" +
    '<w:tr><w:tc><w:p><w:r><w:t>Cabecalho A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cabecalho B</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>Celula 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Celula 2</w:t></w:r></w:p></w:tc></w:tr>' +
    "</w:tbl>" +
    "</w:body></w:document>");
  const docxPath = path.join(TMP, "estruturado.docx");
  fs.writeFileSync(docxPath, await zip.generateAsync({ type: "nodebuffer" }));

  /* planilha */
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ["Produto", "Valor", "Data"],
    ["Teclado", 120, "01/01/2026"],
    ["Mouse", 45, "02/02/2026"],
    ["Monitor", 899, "03/03/2026"]
  ]), "Lista");
  const xlsxPath = path.join(TMP, "planilha.xlsx");
  fs.writeFileSync(xlsxPath, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));

  log("fixtures", "geradas em " + TMP);

  /* ---------- 1. compressão real ---------- */
  await teste("compressão real reduz o arquivo e preserva o texto", async () => {
    const antes = fs.statSync(pesadoPath).size;
    const r = await executar(pagina, "comprimir.html", [pesadoPath], async (p) => {
      await p.check('input[name="opt-modo"][value="forte"]');
    });
    const depois = fs.statSync(r.caminho).size;
    validar(depois < antes * 0.75, `esperava redução >25%, foi de ${antes} para ${depois}`);
    const pdf = await lerPdf(pagina, r.caminho);
    validar(pdf.total === 6, "perdeu páginas na compressão");
    const texto = pdf.paginas[0].itens.map((i) => i.texto).join(" ");
    validar(/pesquisavel/i.test(texto), "o texto deixou de ser pesquisável");
    log("INFO", `compresão: ${(antes / 1024 / 1024).toFixed(2)} MB -> ${(depois / 1024 / 1024).toFixed(2)} MB (${Math.round((1 - depois / antes) * 100)}%)`);
  });

  /* ---------- 2. PDF -> Excel com colunas ---------- */
  await teste("PDF -> Excel detecta colunas reais", async () => {
    const r = await executar(pagina, "pdf-para-excel.html", [tabelaPath]);
    const livro = XLSX.readFile(r.caminho);
    const ws = livro.Sheets[livro.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
    validar(aoa.length >= 5, "perdeu linhas da tabela");
    validar(Array.isArray(aoa[0]) && aoa[0].length >= 3, "não gerou 3 colunas: " + JSON.stringify(aoa[0]));
    const linhaTeclado = aoa.find((l) => l.some((c) => String(c).includes("Teclado")));
    validar(!!linhaTeclado, "não achou a linha do Teclado");
    validar(linhaTeclado.some((c) => String(c).includes("120")), "valor 120 não caiu em outra célula");
    validar(linhaTeclado.some((c) => String(c).includes("01/01/2026")), "data não caiu em outra célula");
  });

  /* ---------- 3. PowerPoint -> PDF com posições ---------- */
  await teste("PowerPoint -> PDF mantém posição e tamanho do título", async () => {
    const r = await executar(pagina, "powerpoint-para-pdf.html", [pptxPath]);
    const pdf = await lerPdf(pagina, r.caminho);
    validar(pdf.total === 1, "esperava 1 slide");
    const p = pdf.paginas[0];
    validar(Math.abs(p.largura / p.altura - 16 / 9) < 0.02,
      `proporção do slide errada: ${p.largura}x${p.altura}`);
    const texto = p.itens.map((i) => i.texto).join(" ");
    validar(/Titulo\s+posicionado/i.test(texto), "título não foi desenhado: " + texto);
    const titulo = p.itens.find((i) => /Titulo/i.test(i.texto));
    validar(Math.abs(titulo.x - 0.6 * 72) < 14, `x do título fora do lugar: ${titulo.x}`);
    validar(titulo.h >= 24, `título pequeno demais: ${titulo.h}`);
    const corpo = p.itens.find((i) => /Corpo/i.test(i.texto));
    validar(!!corpo, "corpo do slide não foi desenhado");
    validar(Math.abs(corpo.y - titulo.y) > 40, "corpo colado no título (posição vertical ignorada)");
  });

  /* ---------- 4. Word -> PDF com estrutura ---------- */
  await teste("Word -> PDF preserva título, negrito e tabela", async () => {
    const r = await executar(pagina, "word-para-pdf.html", [docxPath]);
    const pdf = await lerPdf(pagina, r.caminho);
    const itens = pdf.paginas.flatMap((p) => p.itens);
    const texto = itens.map((i) => i.texto).join(" ");
    validar(/Titulo Grande/i.test(texto), "título ausente");
    validar(/Texto em negrito/i.test(texto), "negrito ausente");
    validar(/Celula 1/.test(texto) && /Cabecalho B/.test(texto), "tabela ausente");
    const titulo = itens.find((i) => /Titulo Grande/i.test(i.texto));
    validar(titulo.h >= 15, `título sem hierarquia (altura ${titulo.h})`);
  });

  /* ---------- 5. PDF -> Word com tabela nativa ---------- */
  await teste("PDF -> Word gera tabela nativa no .docx", async () => {
    const r = await executar(pagina, "pdf-para-word.html", [tabelaPath]);
    const docx = await JSZip.loadAsync(fs.readFileSync(r.caminho));
    const xml = await docx.file("word/document.xml").async("string");
    validar(/<w:tbl>/.test(xml), "não gerou tabela nativa");
    validar(/Produto/.test(xml) && /Teclado/.test(xml), "conteúdo da tabela ausente");
  });

  /* ---------- 6. Excel -> PDF com colunas ---------- */
  await teste("Excel -> PDF desenha colunas alinhadas", async () => {
    const r = await executar(pagina, "excel-para-pdf.html", [xlsxPath]);
    const pdf = await lerPdf(pagina, r.caminho);
    const itens = pdf.paginas[0].itens;
    const produto = itens.find((i) => /Produto/.test(i.texto));
    const valor = itens.find((i) => /Valor/.test(i.texto));
    const data = itens.find((i) => /Data/.test(i.texto));
    validar(produto && valor && data, "cabeçalhos não foram desenhados");
    validar(Math.abs(produto.y - valor.y) < 3, "colunas em linhas diferentes");
    validar(valor.x - produto.x > 40 && data.x - valor.x > 40, "colunas não estão lado a lado");
  });

  /* ---------- 7. marca d'água em mosaico ---------- */
  await teste("Marca d'água em mosaico cobre a página", async () => {
    const r = await executar(pagina, "marca-dagua.html", [tabelaPath], async (p) => {
      await p.fill("#opt-texto", "USO INTERNO");
      await p.check('input[name="opt-repeticao"][value="mosaico"]');
    });
    const pdf = await lerPdf(pagina, r.caminho);
    const marcas = pdf.paginas[0].itens.filter((i) => /USO INTERNO/i.test(i.texto));
    validar(marcas.length >= 4, `esperava várias marcas, achou ${marcas.length}`);
  });

  await browser.close();

  console.log("\n============ QUALIDADE ============");
  casos.forEach((c) => console.log(`${c.estado}  ${c.nome}${c.erro ? "  -> " + c.erro : ""}`));
  console.log(`\n${ok} OK / ${falhas} FALHA / ${casos.length} total`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error("FATAL:", e); process.exit(1); });
