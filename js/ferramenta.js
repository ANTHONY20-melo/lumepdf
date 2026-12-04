/* LUMEPDF — ferramenta.js
   Motor genérico das páginas de ferramenta + lógica das 6 ferramentas.
   Todas rodam 100% no navegador com pdf-lib (nenhum upload a servidores). */

(function () {
  "use strict";

  if (!window.LUME_FERRAMENTA_ID) return;
  var ID = window.LUME_FERRAMENTA_ID;

  /* ---------------- utilidades ---------------- */
  function fmtTam(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(2) + " MB";
  }

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var MARGEM_TEXTO = 24;
  var POSICAO = {
    "topo-esq":   function (w, h) { return { x: MARGEM_TEXTO, y: h - MARGEM_TEXTO }; },
    "topo-centro": function (w, h) { return { x: w / 2, y: h - MARGEM_TEXTO }; },
    "topo-dir":   function (w, h) { return { x: w - MARGEM_TEXTO, y: h - MARGEM_TEXTO }; },
    "baixo-esq":  function (w, h) { return { x: MARGEM_TEXTO, y: MARGEM_TEXTO / 2 }; },
    "baixo-centro": function (w, h) { return { x: w / 2, y: MARGEM_TEXTO / 2 }; },
    "baixo-dir":  function (w, h) { return { x: w - MARGEM_TEXTO, y: MARGEM_TEXTO / 2 }; }
  };

  function baixar(blob, nome) {
    // Adiciona timestamp para evitar sobrescrever arquivo anterior no Downloads
    var ext = nome.slice(nome.lastIndexOf("."));
    var base = nome.slice(0, nome.lastIndexOf("."));
    var timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19); // 2026-11-18T14-30-00
    var nomeComTimestamp = base + "-" + timestamp + ext;
    return {
      nome: nomeComTimestamp,
      tamanho: fmtTam(blob.size),
      url: URL.createObjectURL(blob)
    };
  }

  /* ---------------- registro de ferramentas ---------------- */
  var TOOLS = {

    juntar: {
      titulo: "Juntar PDF",
      accept: ".pdf,application/pdf",
      multi: true,
      reordenar: true,
      textoZona: "Selecione os arquivos PDF",
      descricaoOpcoes: "Arraste os PDFs; a ordem da lista é a ordem do documento final.",
      opcoes: null,
      processar: async function (arquivos) {
        var saida = await PDFLib.PDFDocument.create();
        for (var i = 0; i < arquivos.length; i++) {
          var doc = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer(), { ignoreEncryption: false });
          var paginas = await saida.copyPages(doc, doc.getPageIndices());
          paginas.forEach(function (p) { saida.addPage(p); });
        }
        var bytes = await saida.save({ useObjectStreams: true });
        return [baixar(new Blob([bytes], { type: "application/pdf" }), "lumpdf-juntado.pdf")];
      }
    },

    dividir: {
      titulo: "Dividir PDF",
      accept: ".pdf,application/pdf",
      multi: true,
      reordenar: false,
      textoZona: "Selecione o arquivo PDF",
      opcoes: {
        modo: {
          tipo: "radio", nome: "Modo de divisão",
          valores: [
            { v: "intervalo", t: "Intervalo de páginas" },
            { v: "a-cada", t: "A cada N páginas" },
            { v: "cada", t: "Cada página em arquivo separado" },
            { v: "tamanho", t: "Por tamanho máximo (MB)" }
          ],
          padrao: "intervalo"
        },
        intervalo: {
          tipo: "text", nome: "Intervalo",
          padrao: "1-3",
          ajuda: "Ex.: <b>1-3,5,8-10</b> — usado apenas no modo intervalo",
          depende: { chave: "modo", valores: ["intervalo"] }
        },
        porBloco: {
          tipo: "number", nome: "Páginas por arquivo",
          padrao: "5", ajuda: "Ex.: 5 gera arquivos de 5 em 5 páginas",
          depende: { chave: "modo", valores: ["a-cada"] }
        },
        tamanhoMax: {
          tipo: "number", nome: "Tamanho máximo (MB)",
          padrao: "5", ajuda: "O arquivo é cortado antes de passar desse tamanho",
          depende: { chave: "modo", valores: ["tamanho"] }
        }
      },
      _parseIntervalo: function (txt, total) {
        var partes = [];
        txt.split(",").forEach(function (pedaco) {
          pedaco = pedaco.trim();
          if (!pedaco) return;
          var m = pedaco.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
          if (!m) throw new Error('Intervalo inválido: "' + pedaco + '". Use algo como 1-3,5.');
          var ini = parseInt(m[1], 10), fim = m[2] ? parseInt(m[2], 10) : ini;
          if (ini < 1 || fim > total || ini > fim)
            throw new Error('Páginas fora do documento (o PDF tem ' + total + ' páginas): "' + pedaco + '".');
          partes.push([ini - 1, fim - 1]);
        });
        if (!partes.length) throw new Error("Informe ao menos um intervalo, ex.: 1-3");
        return partes;
      },
      _extrair: async function (doc, indices) {
        var novo = await PDFLib.PDFDocument.create();
        var pags = await novo.copyPages(doc, indices);
        pags.forEach(function (p) { novo.addPage(p); });
        var bytes = await novo.save({ useObjectStreams: true });
        return bytes;
      },
      processar: async function (arquivos, opts) {
        var saidas = [];
        for (var i = 0; i < arquivos.length; i++) {
          var doc = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer());
          var total = doc.getPageCount();
          var base = arquivos[i].name.replace(/\.pdf$/i, "");

          if (opts.modo === "intervalo") {
            var faixas = this._parseIntervalo(opts.intervalo, total);
            for (var f = 0; f < faixas.length; f++) {
              var idx = [];
              for (var pg = faixas[f][0]; pg <= faixas[f][1]; pg++) idx.push(pg);
              var bytesF = await this._extrair(doc, idx);
              saidas.push(baixar(new Blob([bytesF], { type: "application/pdf" }),
                base + "-pag" + (faixas[f][0] + 1) + "-" + (faixas[f][1] + 1) + ".pdf"));
            }
            continue;
          }

          if (opts.modo === "cada") {
            for (var pg2 = 0; pg2 < total; pg2++) {
              var b2 = await this._extrair(doc, [pg2]);
              saidas.push(baixar(new Blob([b2], { type: "application/pdf" }), base + "-pag" + (pg2 + 1) + ".pdf"));
            }
            continue;
          }

          if (opts.modo === "a-cada") {
            var n = Math.max(1, parseInt(opts.porBloco, 10) || 1);
            for (var ini = 0; ini < total; ini += n) {
              var grupo = [];
              for (var k = ini; k < Math.min(ini + n, total); k++) grupo.push(k);
              var b3 = await this._extrair(doc, grupo);
              saidas.push(baixar(new Blob([b3], { type: "application/pdf" }),
                base + "-pag" + (ini + 1) + "-" + (ini + grupo.length) + ".pdf"));
            }
            continue;
          }

          /* por tamanho: estima o peso de cada página e agrupa respeitando o limite */
          var limite = Math.max(0.2, parseFloat(opts.tamanhoMax) || 5) * 1024 * 1024;
          var pesos = [];
          for (var p = 0; p < total; p++) {
            var tmp = await PDFLib.PDFDocument.create();
            var copia = await tmp.copyPages(doc, [p]);
            tmp.addPage(copia[0]);
            var bb = await tmp.save({ useObjectStreams: true });
            pesos.push(bb.length);
          }
          var grupos = [], atual = [], soma = 0;
          for (var q = 0; q < total; q++) {
            var estimado = pesos[q] + 1200; /* overhead do novo documento */
            if (atual.length && soma + estimado > limite) {
              grupos.push(atual); atual = []; soma = 0;
            }
            atual.push(q); soma += estimado;
          }
          if (atual.length) grupos.push(atual);
          for (var g = 0; g < grupos.length; g++) {
            var b4 = await this._extrair(doc, grupos[g]);
            saidas.push(baixar(new Blob([b4], { type: "application/pdf" }),
              base + "-parte" + (g + 1) + ".pdf"));
          }
        }
        return saidas;
      }
    },

    comprimir: {
      titulo: "Comprimir PDF",
      accept: ".pdf,application/pdf",
      multi: true,
      reordenar: false,
      textoZona: "Selecione o arquivo PDF",
      opcoes: {
        modo: {
          tipo: "radio", nome: "Nível de compressão",
          valores: [
            { v: "leve", t: "Leve — mantém a qualidade" },
            { v: "forte", t: "Forte — menor arquivo" },
            { v: "maxima", t: "Máxima — achata as páginas" }
          ],
          padrao: "leve",
          ajuda: "Leve/Forte recomprimem as imagens e mantêm o texto pesquisável. Máxima transforma cada página em imagem (perde o texto, mas reduz muito PDFs escaneados)."
        }
      },
      processar: async function (arquivos, opts) {
        var saidas = [];
        var modo = opts.modo || "leve";
        for (var i = 0; i < arquivos.length; i++) {
          var original = await arquivos[i].arrayBuffer();
          var antes = original.byteLength;
          var bytes;
          var extra = "";

          if (modo === "maxima") {
            /* rasteriza cada página em JPEG e monta um PDF só de imagens */
            var leitor = await abrirPdf(arquivos[i]);
            var novo = await PDFLib.PDFDocument.create();
            for (var n = 1; n <= leitor.numPages; n++) {
              var pag = await leitor.getPage(n);
              var vp = pag.getViewport({ scale: 1 });
              var escala = 110 / 72; /* ~110 dpi */
              var r = await renderPaginaJpeg(pag, escala, 0.62);
              var img = await novo.embedJpg(new Uint8Array(await r.blob.arrayBuffer()));
              var pg = novo.addPage([vp.width, vp.height]);
              pg.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
            }
            novo.setProducer("LumePDF");
            novo.setCreator("LumePDF");
            bytes = await novo.save({ useObjectStreams: true });
          } else {
            var doc = await PDFLib.PDFDocument.load(original, { ignoreEncryption: false });
            doc.setProducer("LumePDF");
            doc.setCreator("LumePDF");
            var maxDim = modo === "forte" ? 1300 : 2000;
            var qualidade = modo === "forte" ? 0.55 : 0.72;
            var stats = await recomprimirImagensPdf(doc, maxDim, qualidade);
            if (modo === "forte") {
              doc.setTitle("");
              doc.setSubject("");
              doc.setKeywords([]);
              doc.setAuthor("");
            }
            bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
            if (stats.trocadas) {
              extra = stats.trocadas + " imagem(ns) recomprimida(s)";
            }
          }

          var depois = bytes.length;
          var saida = baixar(new Blob([bytes], { type: "application/pdf" }),
            arquivos[i].name.replace(/\.pdf$/i, "") + "-comprimido.pdf");
          var pct = antes > depois ? Math.round((1 - depois / antes) * 100) : 0;
          saida.desc = antes > depois
            ? "Reduzido: " + fmtTam(antes) + " → " + fmtTam(depois) + " (" + pct + "% menor)" +
              (extra ? " • " + extra : "")
            : "Este arquivo já estava otimizado — tamanho mantido (" + fmtTam(antes) + ")" +
              (extra ? " • " + extra : "");
          saidas.push(saida);
        }
        return saidas;
      }
    },

    rodar: {
      titulo: "Rodar PDF",
      accept: ".pdf,application/pdf",
      multi: true,
      reordenar: false,
      textoZona: "Selecione o arquivo PDF",
      opcoes: {
        angulo: {
          tipo: "select", nome: "Girar",
          valores: [
            { v: "90", t: "90\u00B0 \u00E0 direita" },
            { v: "180", t: "180\u00B0" },
            { v: "270", t: "90\u00B0 \u00E0 esquerda" }
          ],
          padrao: "90"
        }
      },
      processar: async function (arquivos, opts) {
        var delta = parseInt(opts.angulo, 10);
        var saidas = [];
        for (var i = 0; i < arquivos.length; i++) {
          var doc = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer());
          doc.getPages().forEach(function (p) {
            var atual = p.getRotation().angle || 0;
            p.setRotation(PDFLib.degrees((atual + delta) % 360));
          });
          var bytes = await doc.save({ useObjectStreams: true });
          saidas.push(baixar(new Blob([bytes], { type: "application/pdf" }),
            arquivos[i].name.replace(/\.pdf$/i, "") + "-girado.pdf"));
        }
        return saidas;
      }
    },

    "jpg-para-pdf": {
      titulo: "JPG para PDF",
      accept: ".jpg,.jpeg,.png,image/jpeg,image/png",
      multi: true,
      reordenar: true,
      textoZona: "Selecione imagens JPG ou PNG",
      opcoes: {
        tamanho: {
          tipo: "select", nome: "Tamanho da página",
          valores: [
            { v: "a4", t: "A4 (com imagem ajustada)" },
            { v: "ajustada", t: "Do tamanho de cada imagem" }
          ],
          padrao: "a4"
        },
        margem: {
          tipo: "select", nome: "Margem",
          valores: [
            { v: "0", t: "Nenhuma" }, { v: "18", t: "Pequena" },
            { v: "40", t: "Média" }, { v: "72", t: "Grande" }
          ],
          padrao: "18"
        }
      },
      processar: async function (arquivos, opts) {
        var doc = await PDFLib.PDFDocument.create();
        var A4W = 595.28, A4H = 841.89, mg = parseFloat(opts.margem);
        for (var i = 0; i < arquivos.length; i++) {
          var bytes = await arquivos[i].arrayBuffer();
          var ext = (arquivos[i].name.split(".").pop() || "").toLowerCase();
          var img = ext === "png"
            ? await doc.embedPng(bytes)
            : await doc.embedJpg(bytes);
          var isA4 = opts.tamanho === "a4";
          var w = isA4 ? A4W : img.width;
          var h = isA4 ? A4H : img.height;
          var pagina = doc.addPage([w, h]);
          var mq = isA4 ? mg : 0;
          var escala = Math.min((w - mq * 2) / img.width, (h - mq * 2) / img.height);
          var fw = img.width * escala, fh = img.height * escala;
          pagina.drawImage(img, {
            x: (w - fw) / 2, y: (h - fh) / 2,
            width: fw, height: fh
          });
        }
        var out = await doc.save({ useObjectStreams: true });
        return [baixar(new Blob([out], { type: "application/pdf" }), "lumpdf-imagens.pdf")];
      }
    },

    numerar: {
      titulo: "Números de página",
      accept: ".pdf,application/pdf",
      multi: false,
      reordenar: false,
      textoZona: "Selecione o arquivo PDF",
      opcoes: {
        posicao: {
          tipo: "select", nome: "Posição",
          valores: [
            { v: "baixo-centro", t: "Rodap\u00E9 ao centro" },
            { v: "baixo-dir", t: "Rodap\u00E9 \u00E0 direita" },
            { v: "baixo-esq", t: "Rodap\u00E9 \u00E0 esquerda" },
            { v: "topo-centro", t: "Topo ao centro" },
            { v: "topo-dir", t: "Topo \u00E0 direita" },
            { v: "topo-esq", t: "Topo \u00E0 esquerda" }
          ],
          padrao: "baixo-centro"
        },
        inicio: { tipo: "number", nome: "Começar em", padrao: "1" },
        formato: {
          tipo: "select", nome: "Formato",
          valores: [
            { v: "n", t: "1" },
            { v: "pag", t: "Página 1" },
            { v: "nden", t: "1 / N" }
          ],
          padrao: "n"
        },
        tamanho: {
          tipo: "select", nome: "Tamanho da fonte",
          valores: [{ v: "9", t: "9 pt" }, { v: "11", t: "11 pt" }, { v: "14", t: "14 pt" }],
          padrao: "11"
        }
      },
      processar: async function (arquivos, opts) {
        var doc = await PDFLib.PDFDocument.load(await arquivos[0].arrayBuffer());
        var fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var total = doc.getPageCount();
        var inicio = parseInt(opts.inicio, 10) || 1;
        var tam = parseFloat(opts.tamanho);
        doc.getPages().forEach(function (p, i) {
          var n = inicio + i;
          var texto = opts.formato === "n" ? String(n)
            : opts.formato === "pag" ? "Página " + n
            : n + " / " + (inicio + total - 1);
          var pos = POSICAO[opts.posicao](p.getWidth(), p.getHeight());
          var largura = fonte.widthOfTextAtSize(texto, tam);
          var alvoX = pos.x === p.getWidth() - MARGEM_TEXTO ? pos.x - largura
            : pos.x === p.getWidth() / 2 ? pos.x - largura / 2 : pos.x;
          p.drawText(texto, { x: alvoX, y: pos.y, size: tam, font: fonte, color: PDFLib.rgb(0.28, 0.27, 0.27) });
        });
        var bytes = await doc.save({ useObjectStreams: true });
        return [baixar(new Blob([bytes], { type: "application/pdf" }),
          arquivos[0].name.replace(/\.pdf$/i, "") + "-numerado.pdf")];
      }
    }
  };

  /* =====================================================================
     HELPERS — leitura e geração (pdf.js, JSZip, docx, pptxgenjs, XLSX)
     ===================================================================== */

  function blobParaBytes(arquivo) {
    return arquivo.arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /* pdf.js: configura worker e abre documento */
  var LEITOR = (function () {
    if (typeof pdfjsLib === "undefined") return null;
    pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
    return pdfjsLib;
  })();

  function abrirPdf(arquivo) {
    if (!LEITOR) throw new Error("Leitor de PDF (pdf.js) não carregou — verifique a conexão e recarregue.");
    return blobParaBytes(arquivo).then(function (bytes) {
      return LEITOR.getDocument({ data: bytes }).promise;
    });
  }

  /* agrupa itens de texto por linha (Y), ordena por X */
  function agruparLinhas(itens) {
    var mapa = {};
    var grupos = [];
    itens.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = Math.round(it.transform[5] / 2) * 2;
      if (!mapa[y]) { mapa[y] = []; grupos.push(mapa[y]); }
      mapa[y].push(it);
    });
    grupos.sort(function (a, b) { return b[0].transform[5] - a[0].transform[5]; });
    return grupos.map(function (g) {
      g.sort(function (a, b) { return a.transform[4] - b.transform[4]; });
      var linha = "", fimAnterior = null;
      g.forEach(function (it) {
        if (fimAnterior !== null && it.transform[4] - fimAnterior > 1 &&
            !/\s$/.test(linha) && !/^\s/.test(it.str)) linha += " ";
        linha += it.str;
        fimAnterior = it.transform[4] + it.width;
      });
      return linha.replace(/\s+/g, " ").trim();
    }).filter(function (l) { return l; });
  }

  /* extrai as linhas de texto de cada página: [[linha, linha], ...] */
  async function extrairTexto(arquivo) {
    var doc = await abrirPdf(arquivo);
    var paginas = [];
    for (var i = 1; i <= doc.numPages; i++) {
      var pag = await doc.getPage(i);
      var tc = await pag.getTextContent();
      paginas.push({ numero: i, linhas: agruparLinhas(tc.items) });
    }
    return paginas;
  }

  /* renderiza página de PDF em JPEG (para imagem em docx/pptx/jpg) */
  async function renderPaginaJpeg(pag, escala, qualidade, mime) {
    var viewport = pag.getViewport({ scale: escala });
    var canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pag.render({ canvasContext: ctx, viewport: viewport }).promise;
    var blob = await new Promise(function (res, rej) {
      canvas.toBlob(function (b) { return b ? res(b) : rej(new Error("Falha ao renderizar página.")); },
        mime || "image/jpeg", qualidade || 0.92);
    });
    return { blob: blob, largura: viewport.width, altura: viewport.height };
  }

  function decodificarXml(t) {
    return t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
      .replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); })
      .replace(/&amp;/g, "&");
  }

  /* =====================================================================
     IMAGENS - decodificação e recompressão real (compressão de PDF)
     ===================================================================== */

  function canvasParaJpeg(canvas, qualidade) {
    return new Promise(function (res, rej) {
      canvas.toBlob(function (b) {
        b ? res(b) : rej(new Error("Falha ao gerar a imagem comprimida."));
      }, "image/jpeg", qualidade);
    });
  }

  async function bitmapDeJpeg(bytes) {
    try {
      return await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    } catch (e) {
      return null; /* CMYK ou JPEG exótico - mantém o original */
    }
  }

  /* Reamostra e recomprime as imagens JPEG embutidas no PDF.
     Não rasteriza texto: o conteúdo vetorial continua intacto. */
  async function recomprimirImagensPdf(doc, maxDim, qualidade) {
    var Nome = PDFLib.PDFName, Num = PDFLib.PDFNumber;
    var pares = doc.context.enumerateIndirectObjects();
    var antes = 0, depois = 0, trocadas = 0;
    for (var i = 0; i < pares.length; i++) {
      var ref = pares[i][0], obj = pares[i][1];
      if (!(obj instanceof PDFLib.PDFRawStream)) continue;
      var dict = obj.dict;
      var sub = dict.get(Nome.of("Subtype"));
      if (!sub || sub.toString() !== "/Image") continue;
      var filtro = dict.get(Nome.of("Filter"));
      if (!filtro || filtro.toString() !== "/DCTDecode") continue;
      if (dict.get(Nome.of("ImageMask"))) continue;
      var wNum = dict.get(Nome.of("Width")), hNum = dict.get(Nome.of("Height"));
      if (!wNum || !hNum) continue;
      var w = wNum.asNumber(), h = hNum.asNumber();
      var bytes = obj.contents;
      if (!bytes || !bytes.length || bytes.length < 12000) continue;

      var escala = Math.min(1, maxDim / Math.max(w, h));
      var nw = Math.max(1, Math.round(w * escala));
      var nh = Math.max(1, Math.round(h * escala));
      var bmp = await bitmapDeJpeg(bytes);
      if (!bmp) continue;
      var canvas = document.createElement("canvas");
      canvas.width = nw;
      canvas.height = nh;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, nw, nh);
      ctx.drawImage(bmp, 0, 0, nw, nh);
      if (bmp.close) bmp.close();

      var blob = await canvasParaJpeg(canvas, qualidade);
      var novos = new Uint8Array(await blob.arrayBuffer());
      antes += bytes.length;
      depois += novos.length;
      if (novos.length >= bytes.length * 0.97) continue;

      var nd = dict.clone(doc.context);
      nd.set(Nome.of("Filter"), Nome.of("DCTDecode"));
      nd.set(Nome.of("Width"), Num.of(nw));
      nd.set(Nome.of("Height"), Num.of(nh));
      nd.set(Nome.of("BitsPerComponent"), Num.of(8));
      nd.set(Nome.of("ColorSpace"), Nome.of("DeviceRGB"));
      nd.set(Nome.of("Length"), Num.of(novos.length));
      nd.delete(Nome.of("DecodeParms"));
      doc.context.assign(ref, PDFLib.PDFRawStream.of(nd, novos));
      trocadas++;
    }
    return { trocadas: trocadas, antes: antes, depois: depois };
  }

  /* =====================================================================
     TEXTO POSICIONADO - base para tabelas (PDF -> Excel/Word)
     ===================================================================== */

  async function lerTextoPosicionado(arquivo) {
    var doc = await abrirPdf(arquivo);
    var paginas = [];
    for (var i = 1; i <= doc.numPages; i++) {
      var pag = await doc.getPage(i);
      var vp = pag.getViewport({ scale: 1 });
      var tc = await pag.getTextContent();
      var itens = (tc.items || []).filter(function (it) {
        return it.str && it.str.trim();
      }).map(function (it) {
        return {
          texto: it.str,
          x: it.transform[4],
          y: it.transform[5],
          largura: it.width || 0,
          altura: Math.abs(it.height) || Math.abs(it.transform[3]) || 10
        };
      });
      paginas.push({ numero: i, largura: vp.width, altura: vp.height, itens: itens });
    }
    return paginas;
  }

  /* agrupa itens em linhas e separa células por espaçamento horizontal */
  function montarTabela(itens) {
    var ordenados = itens.slice().sort(function (a, b) { return b.y - a.y; });
    var linhas = [];
    ordenados.forEach(function (it) {
      var linha = linhas[linhas.length - 1];
      if (!linha || Math.abs(linha.y - it.y) > 4) {
        linha = { y: it.y, itens: [] };
        linhas.push(linha);
      }
      linha.itens.push(it);
    });
    return linhas.map(function (l) {
      l.itens.sort(function (a, b) { return a.x - b.x; });
      var celulas = [], atual = null;
      l.itens.forEach(function (it) {
        if (!atual) {
          atual = { x: it.x, fim: it.x + it.largura, texto: it.texto };
          return;
        }
        var gap = it.x - atual.fim;
        var limite = Math.max(7, it.altura * 0.9);
        if (gap > limite) {
          celulas.push(atual);
          atual = { x: it.x, fim: it.x + it.largura, texto: it.texto };
        } else {
          atual.texto += (/ $/.test(atual.texto) || /^\s/.test(it.texto) ? "" : " ") + it.texto;
          atual.fim = Math.max(atual.fim, it.x + it.largura);
        }
      });
      if (atual) celulas.push(atual);
      return { y: l.y, celulas: celulas };
    });
  }

  /* alinha as células em colunas usando as posições X como âncoras */
  function linhasParaMatriz(linhas) {
    var xs = [];
    linhas.forEach(function (l) { l.celulas.forEach(function (c) { xs.push(c.x); }); });
    xs.sort(function (a, b) { return a - b; });
    var ancoras = [];
    xs.forEach(function (x) {
      var ultimo = ancoras[ancoras.length - 1];
      if (ultimo === undefined || x - ultimo > 16) ancoras.push(x);
    });
    if (!ancoras.length) return [];
    var matriz = linhas.map(function (l) {
      var linha = new Array(ancoras.length).fill("");
      l.celulas.forEach(function (c) {
        var idx = 0, melhor = Infinity;
        ancoras.forEach(function (a, i) {
          var d = Math.abs(a - c.x);
          if (d < melhor) { melhor = d; idx = i; }
        });
        while (idx < linha.length && linha[idx] !== "") idx++;
        if (idx >= linha.length) idx = linha.length - 1;
        linha[idx] = linha[idx] ? linha[idx] + " " + c.texto : c.texto;
      });
      return linha;
    });
    /* remove colunas totalmente vazias */
    var uteis = [];
    for (var c = 0; c < ancoras.length; c++) {
      if (matriz.some(function (l) { return l[c] !== ""; })) uteis.push(c);
    }
    return matriz.map(function (l) { return uteis.map(function (c) { return l[c]; }); });
  }

  function corHex(valor, padrao) {
    if (!valor) return padrao || [0.1, 0.1, 0.1];
    var v = String(valor).replace("#", "");
    if (v.length === 8) v = v.slice(2); /* ARGB */
    if (v.length !== 6) return padrao || [0.1, 0.1, 0.1];
    return [parseInt(v.slice(0, 2), 16) / 255,
      parseInt(v.slice(2, 4), 16) / 255,
      parseInt(v.slice(4, 6), 16) / 255];
  }

  /* As fontes padrão usam WinAnsi: troca o que não é representável */
  function limparTexto(t) {
    return String(t == null ? "" : t).replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2026/g, "...").replace(/\u00A0/g, " ")
      .replace(/[^\x00-\xFF\u20AC]/g, "?");
  }

  /* desenha linhas de texto em um PDF novo (A4), quebrando e paginando */
  async function linhasParaPdf(linhas, nome, grandes) {
    var doc = await PDFLib.PDFDocument.create();
    var A4W = 595.28, A4H = 841.89;
    var fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    var fonteTitulo = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var tam = grandes ? 12 : 11;
    var entre = grandes ? 6 : 4.5;
    var y = A4H - 60;
    var pag = doc.addPage([A4W, A4H]);
    function novaPag() { pag = doc.addPage([A4W, A4H]); y = A4H - 60; }
    function desenha(t, forte) {
      var f = forte ? fonteTitulo : fonte;
      var wMax = A4W - 2 * MARGEM_TEXTO;
      if (f.widthOfTextAtSize(t, tam) <= wMax) {
        if (y < 60) novaPag();
        pag.drawText(t, { x: MARGEM_TEXTO, y: y, size: tam, font: f, color: PDFLib.rgb(0.13, 0.13, 0.13) });
        y -= tam + entre;
        return;
      }
      var palavras = t.split(" ");
      var atual = "";
      palavras.forEach(function (pw) {
        var teste = atual ? atual + " " + pw : pw;
        if (f.widthOfTextAtSize(teste, tam) > wMax) {
          if (y < 60) novaPag();
          pag.drawText(atual, { x: MARGEM_TEXTO, y: y, size: tam, font: f, color: PDFLib.rgb(0.13, 0.13, 0.13) });
          y -= tam + entre;
          atual = pw;
        } else atual = teste;
      });
      if (atual) {
        if (y < 60) novaPag();
        pag.drawText(atual, { x: MARGEM_TEXTO, y: y, size: tam, font: f, color: PDFLib.rgb(0.13, 0.13, 0.13) });
        y -= tam + entre;
      }
    }
    linhas.forEach(function (l) {
      var texto = typeof l === "string" ? l : (l && typeof l.texto === "string" ? l.texto : "");
      if (texto === "" && (l === "" || (l && typeof l === "object"))) { y -= (tam + entre) / 2; return; }
      if (!texto) return;
      desenha(texto, !!(l && l.grande));
    });
    var bytes = await doc.save({ useObjectStreams: true });
    return baixar(new Blob([bytes], { type: "application/pdf" }), nome);
  }

  /* =====================================================================
     FERRAMENTAS DE CONVERSÃO E EDIÇÃO AVANÇADA
     ===================================================================== */

  /* ---- PDF para WORD ---- */
  TOOLS["pdf-para-word"] = {
    titulo: "PDF para Word", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: {
      modo: {
        tipo: "radio", nome: "Conteúdo do Word",
        valores: [
          { v: "layout", t: "Layout preservado (editável)" },
          { v: "texto", t: "Só texto (simples)" },
          { v: "imagem", t: "Páginas como imagem (visual fiel)" }
        ],
        padrao: "layout",
        ajuda: "Layout preservado mantém títulos, parágrafos, indentação e detecta tabelas."
      }
    },
    processar: async function (arquivos, opts) {
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var nomeBase = arquivos[i].name.replace(/\.pdf$/i, "");
        var paginas = null;
        var usarImagem = opts.modo === "imagem";
        if (!usarImagem) {
          paginas = await lerTextoPosicionado(arquivos[i]);
          usarImagem = !paginas.some(function (p) { return p.itens.length >= 2; });
        }

        if (usarImagem) {
          var docPdf = await abrirPdf(arquivos[i]);
          var blocos = [];
          for (var n = 1; n <= docPdf.numPages; n++) {
            var pag = await docPdf.getPage(n);
            var r = await renderPaginaJpeg(pag, 2, 0.9);
            var bytes = new Uint8Array(await r.blob.arrayBuffer());
            var largPx = 600, altPx = Math.round(largPx * r.altura / r.largura);
            blocos.push(new docx.Paragraph({
              children: [new docx.ImageRun({ data: bytes, transformation: { width: largPx, height: altPx } })]
            }));
          }
          var docW = new docx.Document({ sections: [{ properties: {}, children: blocos }] });
          saidas.push(baixar(await docx.Packer.toBlob(docW), nomeBase + ".docx"));
          continue;
        }

        var filhos = [];
        if (opts.modo === "texto") {
          var extra = await extrairTexto(arquivos[i]);
          extra.forEach(function (p) {
            if (p.numero > 1) filhos.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
            if (!p.linhas.length) {
              filhos.push(new docx.Paragraph({ children: [new docx.TextRun({ text: "(página sem texto pesquisável)", italics: true, color: "888888", size: 20 })] }));
              return;
            }
            p.linhas.forEach(function (l) {
              filhos.push(new docx.Paragraph({
                children: [new docx.TextRun({ text: l, size: 22, font: "Calibri" })],
                spacing: { after: 80 }
              }));
            });
          });
        } else {
          paginas.forEach(function (p, pi) {
            if (pi > 0) filhos.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
            if (!p.itens.length) {
              filhos.push(new docx.Paragraph({ children: [new docx.TextRun({ text: "(página sem texto pesquisável)", italics: true, color: "888888", size: 20 })] }));
              return;
            }
            var linhas = montarTabela(p.itens);
            var matriz = linhasParaMatriz(linhas);
            var nCols = matriz.length ? matriz[0].length : 0;
            var comCelulas = matriz.filter(function (l) {
              return l.filter(function (c) { return String(c).trim(); }).length >= 2;
            }).length;
            var ehTabela = nCols >= 2 && nCols <= 14 && matriz.length >= 3 &&
              comCelulas >= Math.ceil(matriz.length * 0.6);

            if (ehTabela) {
              var rows = matriz.map(function (linha, ri) {
                return new docx.TableRow({
                  tableHeader: ri === 0,
                  children: linha.map(function (cel) {
                    return new docx.TableCell({
                      children: [new docx.Paragraph({
                        children: [new docx.TextRun({ text: String(cel == null ? "" : cel), bold: ri === 0, size: 20, font: "Calibri" })]
                      })],
                      margins: { top: 60, bottom: 60, left: 80, right: 80 }
                    });
                  })
                });
              });
              filhos.push(new docx.Table({ rows: rows, width: { size: 100, type: docx.WidthType.PERCENTAGE } }));
              filhos.push(new docx.Paragraph({ children: [], spacing: { after: 120 } }));
              return;
            }

            var alturas = p.itens.map(function (it) { return it.altura || 10; }).sort(function (a, b) { return a - b; });
            var mediana = alturas[Math.floor(alturas.length / 2)] || 11;
            var minX = Math.min.apply(null, p.itens.map(function (it) { return it.x; }));
            var anteriorY = null;
            linhas.forEach(function (l) {
              var texto = l.celulas.map(function (c) { return c.texto; }).join(" ").replace(/\s+/g, " ").trim();
              if (!texto) return;
              var alturaLinha = Math.max.apply(null, l.celulas.map(function (c) { return c.altura || mediana; }));
              var titulo = alturaLinha > mediana * 1.22;
              var tamPt = titulo ? Math.min(24, Math.round(alturaLinha * 0.95))
                : Math.max(8, Math.min(14, Math.round(mediana * 0.95)));
              var indent = Math.max(0, Math.round((l.celulas[0].x - minX) * 20));
              if (anteriorY !== null && (anteriorY - l.y) > mediana * 1.7) {
                filhos.push(new docx.Paragraph({ children: [], spacing: { after: 60 } }));
              }
              anteriorY = l.y;
              filhos.push(new docx.Paragraph({
                children: [new docx.TextRun({ text: texto, bold: titulo, size: tamPt * 2, font: "Calibri" })],
                spacing: { after: titulo ? 120 : 60 },
                indent: { left: indent }
              }));
            });
          });
        }

        var docW2 = new docx.Document({
          sections: [{
            properties: { page: { margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
            children: filhos
          }]
        });
        saidas.push(baixar(await docx.Packer.toBlob(docW2), nomeBase + ".docx"));
      }
      return saidas;
    }
  };

  /* ---- WORD para PDF ---- */
  TOOLS["word-para-pdf"] = {
    titulo: "Word para PDF", accept: ".docx", multi: true,
    textoZona: "Selecione o arquivo Word (.docx)",
    opcoes: null,
    processar: async function (arquivos) {
      if (!window.JSZip) throw new Error("Biblioteca JSZip não carregou - verifique a conexão e recarregue.");
      var saidas = [];

      for (var i = 0; i < arquivos.length; i++) {
        var zip = await JSZip.loadAsync(await arquivos[i].arrayBuffer());
        var xmlArq = zip.file("word/document.xml");
        if (!xmlArq) throw new Error('"' + arquivos[i].name + '" não parece um .docx válido.');
        var xml = await xmlArq.async("string");

        /* relacionamentos (imagens) */
        var rels = {};
        var relArq = zip.file("word/_rels/document.xml.rels");
        if (relArq) {
          var rx = await relArq.async("string");
          (rx.match(/<Relationship\b[^>]*>/g) || []).forEach(function (tag) {
            var id = (tag.match(/Id="([^"]+)"/) || [])[1];
            var alvo = (tag.match(/Target="([^"]+)"/) || [])[1];
            if (id && alvo) rels[id] = alvo;
          });
        }
        function caminhoMidia(id) {
          var alvo = rels[id];
          if (!alvo) return null;
          var partes = ("word/" + alvo).split("/"), fim = [];
          partes.forEach(function (p) {
            if (p === "..") fim.pop();
            else if (p && p !== ".") fim.push(p);
          });
          return fim.join("/");
        }

        /* ---- parser ---- */
        function atributo(tag, nome) {
          var m = tag.match(new RegExp(nome + '="([^"]*)"'));
          return m ? m[1] : "";
        }

        function parseParagrafo(p) {
          var pPr = (p.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/) || [])[1] || "";
          var estilo = atributo((pPr.match(/<w:pStyle\b[^>]*>/) || [""])[0], "w:val");
          var alinh = atributo((pPr.match(/<w:jc\b[^>]*>/) || [""])[0], "w:val") || "left";
          var numerado = /<w:numPr\b/.test(pPr);
          var runs = [];
          var reR = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g, m;
          while ((m = reR.exec(p))) {
            var corpoRun = m[1];
            var rPr = (corpoRun.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || "";
            var negrito = /<w:b\b/.test(rPr) && !/<w:b\b[^>]*w:val="(?:0|false)"/.test(rPr);
            var italico = /<w:i\b/.test(rPr) && !/<w:i\b[^>]*w:val="(?:0|false)"/.test(rPr);
            var sz = atributo((rPr.match(/<w:sz\b[^>]*>/) || [""])[0], "w:val");
            var cor = atributo((rPr.match(/<w:color\b[^>]*>/) || [""])[0], "w:val");
            var texto = "";
            var reT = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g, mt;
            while ((mt = reT.exec(corpoRun))) texto += decodificarXml(mt[1]);
            if (/<w:tab\b/.test(corpoRun)) texto = "    " + texto;
            if (/<w:br\b/.test(corpoRun)) texto += "\n";
            var blip = (corpoRun.match(/<a:blip\b[^>]*r:embed="([^"]+)"/) || [])[1];
            if (blip) {
              var ext = corpoRun.match(/<wp:extent\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/) || [];
              runs.push({ imagem: blip, cx: +ext[1] || 0, cy: +ext[2] || 0 });
              continue;
            }
            if (texto) runs.push({
              texto: texto, negrito: negrito, italico: italico,
              sz: sz ? Math.min(48, parseInt(sz, 10) / 2) : 0,
              cor: cor
            });
          }
          return { estilo: estilo, alinh: alinh, numerado: numerado, runs: runs };
        }

        function parseTabela(tbl) {
          var linhas = [];
          var reTr = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g, m;
          while ((m = reTr.exec(tbl))) {
            var cels = [];
            var reTc = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g, c;
            while ((c = reTc.exec(m[1]))) {
              var ts = c[1].match(/<w:t\b[^>]*>[\s\S]*?<\/w:t>/g) || [];
              cels.push(decodificarXml(ts.join("").replace(/<[^>]+>/g, "")).trim());
            }
            linhas.push(cels);
          }
          return linhas;
        }

        var corpo = (xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/) || [])[1] || xml;
        var blocosXml = corpo.match(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
        var blocos = blocosXml.map(function (b) {
          if (/^<w:tbl/.test(b)) return { tipo: "tabela", dados: parseTabela(b) };
          var par = parseParagrafo(b);
          if (!par.runs.length) return { tipo: "vazio" };
          return { tipo: "paragrafo", dados: par };
        }).filter(function (b) { return b.tipo !== "vazio"; });

        if (!blocos.length) throw new Error('"' + arquivos[i].name + '" não contém texto extraível.');

        /* ---- renderização ---- */
        var doc = await PDFLib.PDFDocument.create();
        var fonte = {
          normal: await doc.embedFont(PDFLib.StandardFonts.Helvetica),
          negrito: await doc.embedFont(PDFLib.StandardFonts.HelveticaBold),
          italico: await doc.embedFont(PDFLib.StandardFonts.HelveticaOblique),
          negritoItalico: await doc.embedFont(PDFLib.StandardFonts.HelveticaBoldOblique)
        };
        var A4 = [595.28, 841.89], ME = 56.7, MT = 56.7;
        var L = A4[0], A = A4[1], larguraUtil = L - ME * 2;
        var pag = doc.addPage(A4), y = A - MT;
        var corPadrao = PDFLib.rgb(0.1, 0.1, 0.12);

        function novaPagina() { pag = doc.addPage(A4); y = A - MT; }
        function garantir(alt) { if (y - alt < MT) novaPagina(); }
        function escolherFonte(run, negritoEstilo) {
          var b = run.negrito || negritoEstilo, it = run.italico;
          return b && it ? fonte.negritoItalico : b ? fonte.negrito : it ? fonte.italico : fonte.normal;
        }
        function quebrar(f, texto, size, maxW) {
          var palavras = String(texto).split(/(\s+|\n)/).filter(function (t) { return t !== ""; });
          var linhas = [], atual = "";
          palavras.forEach(function (tok) {
            if (tok === "\n") { linhas.push(atual); atual = ""; return; }
            var teste = atual + tok;
            if (f.widthOfTextAtSize(limparTexto(teste), size) > maxW && atual.trim()) {
              linhas.push(atual);
              atual = /^\s+$/.test(tok) ? "" : tok;
            } else {
              atual = teste;
            }
          });
          linhas.push(atual);
          return linhas;
        }

        async function desenharParagrafo(par) {
          var est = (par.estilo || "").toLowerCase().replace(/\s+/g, "");
          var tamBase = 11, negritoEstilo = false, antes = 0, depois = 6;
          var mHead = est.match(/^(?:heading|t[ií]tulo)(\d)/);
          if (est === "title" || est === "t[ií]tulo") { tamBase = 24; negritoEstilo = true; depois = 12; }
          else if (mHead) {
            var nivel = parseInt(mHead[1], 10);
            tamBase = nivel === 1 ? 19 : nivel === 2 ? 15.5 : nivel === 3 ? 13 : 11.5;
            negritoEstilo = true; antes = nivel <= 2 ? 14 : 10; depois = 8;
          }
          par.runs.forEach(function (r) { if (r.sz) tamBase = r.sz; });

          var indent = par.numerado ? 18 : 0;
          var maxX = L - ME;
          var alturaLinha = tamBase * 1.4;
          y -= antes;
          garantir(alturaLinha + depois);

          /* calcula a largura para alinhamento (só quando não quebra) */
          var larguraTotal = 0, temImagem = false;
          par.runs.forEach(function (run) {
            if (run.imagem) { temImagem = true; return; }
            var f = escolherFonte(run, negritoEstilo);
            larguraTotal += f.widthOfTextAtSize(limparTexto(run.texto.replace(/\n/g, " ")), run.sz || tamBase);
          });
          var offAlinh = 0;
          if (!temImagem && larguraTotal <= larguraUtil) {
            if (par.alinh === "center" || par.alinh === "both") offAlinh = Math.max(0, (larguraUtil - larguraTotal) / 2);
            else if (par.alinh === "right" || par.alinh === "end") offAlinh = Math.max(0, larguraUtil - larguraTotal);
          }
          var x = ME + indent + offAlinh;

          for (var ri = 0; ri < par.runs.length; ri++) {
            var run = par.runs[ri];
            if (run.imagem) {
              var caminho = caminhoMidia(run.imagem);
              var arqImg = caminho ? zip.file(caminho) : null;
              if (!arqImg) continue;
              var dados = new Uint8Array(await arqImg.async("arraybuffer"));
              var extImg = (caminho.split(".").pop() || "").toLowerCase();
              var img = null;
              try {
                img = (extImg === "png") ? await doc.embedPng(dados) : await doc.embedJpg(dados);
              } catch (eImg) { continue; }
              var wImg = run.cx ? run.cx / 12700 : Math.min(300, larguraUtil);
              wImg = Math.min(wImg, larguraUtil);
              var hImg = run.cy && run.cx ? wImg * (run.cy / run.cx) : wImg * (img.height / img.width);
              if (hImg > A - MT * 2) { hImg = A - MT * 2; wImg = hImg * (img.width / img.height); }
              garantir(hImg + 8);
              y -= hImg;
              pag.drawImage(img, { x: ME, y: y, width: wImg, height: hImg });
              y -= 8;
              x = ME + indent;
              continue;
            }
            var f = escolherFonte(run, negritoEstilo);
            var size = run.sz || tamBase;
            var cor = corHex(run.cor, [0.1, 0.1, 0.12]);
            var linhasRun = quebrar(f, run.texto, size, Math.max(40, maxX - x));
            for (var li = 0; li < linhasRun.length; li++) {
              if (li > 0) {
                y -= size * 1.4;
                x = ME + indent;
                garantir(size * 1.4);
              }
              var trecho = limparTexto(linhasRun[li]);
              if (trecho.trim()) {
                pag.drawText(trecho, {
                  x: x, y: y, size: size, font: f,
                  color: PDFLib.rgb(cor[0], cor[1], cor[2])
                });
                x += f.widthOfTextAtSize(trecho, size);
              }
            }
          }
          y -= alturaLinha * 0.35 + depois;
        }

        async function desenharTabela(linhasTabela) {
          var nCols = 1;
          linhasTabela.forEach(function (l) { nCols = Math.max(nCols, l.length); });
          if (!nCols) return;
          var colW = larguraUtil / nCols;
          var tam = 10;
          for (var r = 0; r < linhasTabela.length; r++) {
            var linha = linhasTabela[r];
            var celulas = [];
            var maxLinhas = 1;
            for (var c = 0; c < nCols; c++) {
              var txt = limparTexto(linha[c] || "");
              var f = r === 0 ? fonte.negrito : fonte.normal;
              var quebrado = quebrar(f, txt, tam, colW - 10);
              celulas.push(quebrado);
              maxLinhas = Math.max(maxLinhas, quebrado.length);
            }
            var alturaCel = maxLinhas * (tam + 4) + 6;
            garantir(alturaCel);
            var x = ME;
            for (var c2 = 0; c2 < nCols; c2++) {
              pag.drawRectangle({
                x: x, y: y - alturaCel, width: colW, height: alturaCel,
                borderColor: PDFLib.rgb(0.72, 0.74, 0.78), borderWidth: 0.6
              });
              var fy = y - tam - 4;
              var f2 = r === 0 ? fonte.negrito : fonte.normal;
              celulas[c2].forEach(function (linhaTxt) {
                if (linhaTxt.trim()) {
                  pag.drawText(linhaTxt, { x: x + 5, y: fy, size: tam, font: f2, color: corPadrao });
                }
                fy -= tam + 4;
              });
              x += colW;
            }
            y -= alturaCel;
          }
          y -= 8;
        }

        for (var b = 0; b < blocos.length; b++) {
          if (blocos[b].tipo === "tabela") await desenharTabela(blocos[b].dados);
          else await desenharParagrafo(blocos[b].dados);
        }

        doc.setProducer("LumePDF");
        doc.setCreator("LumePDF");
        var bytes = await doc.save({ useObjectStreams: true });
        saidas.push(baixar(new Blob([bytes], { type: "application/pdf" }),
          arquivos[i].name.replace(/\.docx$/i, "") + ".pdf"));
      }
      return saidas;
    }
  };

  /* ---- PDF para EXCEL ---- */
  TOOLS["pdf-para-excel"] = {
    titulo: "PDF para Excel", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: {
      modo: {
        tipo: "radio", nome: "Como extrair",
        valores: [
          { v: "tabela", t: "Detectar tabelas (recomendado)" },
          { v: "texto", t: "Uma linha de texto por linha" }
        ],
        padrao: "tabela",
        ajuda: "No modo tabela, as colunas são identificadas pela posição do texto na página."
      }
    },
    processar: async function (arquivos, opts) {
      if (!window.XLSX) throw new Error("Biblioteca XLSX não carregou - verifique a conexão e recarregue.");
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var paginas = await lerTextoPosicionado(arquivos[i]);
        var wb = XLSX.utils.book_new();
        var algumaCoisa = false;

        paginas.forEach(function (p) {
          var matriz;
          if (!p.itens.length) {
            matriz = [["(página sem texto pesquisável — use OCR para PDFs escaneados)"]];
          } else if (opts.modo === "texto") {
            matriz = [[p.itens.map(function (it) { return it.texto; }).join(" ")]];
          } else {
            matriz = linhasParaMatriz(montarTabela(p.itens));
            if (!matriz.length) matriz = [["(sem texto)"]];
          }
          var ws = XLSX.utils.aoa_to_sheet(matriz);
          var larguras = [];
          matriz.forEach(function (linha) {
            linha.forEach(function (celula, c) {
              var tam = String(celula == null ? "" : celula).length + 2;
              larguras[c] = Math.min(60, Math.max(larguras[c] || 10, tam));
            });
          });
          ws["!cols"] = larguras.map(function (w) { return { wch: w }; });
          var nomeAba = ("Página " + p.numero).slice(0, 31);
          XLSX.utils.book_append_sheet(wb, ws, nomeAba);
          algumaCoisa = true;
        });

        if (!algumaCoisa) throw new Error('"' + arquivos[i].name + '" não tem páginas legíveis.');
        var bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" });
        saidas.push(baixar(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
          arquivos[i].name.replace(/\.pdf$/i, "") + ".xlsx"));
      }
      return saidas;
    }
  };

  /* ---- EXCEL para PDF ---- */
  TOOLS["excel-para-pdf"] = {
    titulo: "Excel para PDF", accept: ".xlsx,.xls,.csv", multi: true,
    textoZona: "Selecione a planilha (XLSX, XLS ou CSV)",
    opcoes: null,
    processar: async function (arquivos) {
      if (!window.XLSX) throw new Error("Biblioteca XLSX não carregou - verifique a conexão e recarregue.");
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var wb = XLSX.read(await arquivos[i].arrayBuffer(), { type: "array" });
        var doc = await PDFLib.PDFDocument.create();
        var fonte = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var negrito = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
        var corTexto = PDFLib.rgb(0.12, 0.12, 0.14);
        var corGrade = PDFLib.rgb(0.74, 0.76, 0.8);
        var corCabecalho = PDFLib.rgb(0.93, 0.94, 0.96);
        var MARGEM = 36;
        var nomeBase = arquivos[i].name.replace(/\.(xlsx|xls|csv)$/i, "");
        var TAM = 8.5;

        function quebrarLinhas(f, texto, size, larguraMax, maxLinhas) {
          var palavras = String(texto == null ? "" : texto).replace(/\s+/g, " ").trim().split(" ");
          var linhas = [], atual = "";
          for (var p = 0; p < palavras.length; p++) {
            var teste = atual ? atual + " " + palavras[p] : palavras[p];
            if (f.widthOfTextAtSize(teste, size) <= larguraMax) {
              atual = teste;
            } else {
              if (atual) linhas.push(atual);
              atual = palavras[p];
              if (f.widthOfTextAtSize(atual, size) > larguraMax) {
                /* palavra maior que a célula: corta por caracteres */
                var resto = atual;
                while (f.widthOfTextAtSize(resto, size) > larguraMax && resto.length > 1) {
                  var corte = resto.length;
                  while (corte > 1 && f.widthOfTextAtSize(resto.slice(0, corte), size) > larguraMax) corte--;
                  linhas.push(resto.slice(0, corte));
                  resto = resto.slice(corte);
                }
                atual = resto;
              }
              if (linhas.length >= maxLinhas) { atual = ""; break; }
            }
          }
          if (atual) linhas.push(atual);
          if (!linhas.length) linhas.push("");
          if (linhas.length > maxLinhas) {
            linhas = linhas.slice(0, maxLinhas);
            linhas[maxLinhas - 1] = linhas[maxLinhas - 1].slice(0, Math.max(1, linhas[maxLinhas - 1].length - 1)) + "\u2026";
          }
          return linhas;
        }

        wb.SheetNames.forEach(function (nomeAba) {
          var ws = wb.Sheets[nomeAba];
          var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
          while (aoa.length && aoa[aoa.length - 1].every(function (v) { return String(v == null ? "" : v).trim() === ""; })) aoa.pop();
          if (!aoa.length) aoa = [["(planilha vazia)"]];
          var nCols = Math.max.apply(null, aoa.map(function (l) { return l.length; }));
          var dados = aoa.map(function (l) {
            var r = [];
            for (var c = 0; c < nCols; c++) r.push(String(l[c] == null ? "" : l[c]));
            return r;
          });
          var colsInfo = ws["!cols"] || [];
          var larguras = [];
          for (var c = 0; c < nCols; c++) {
            var maxChars = 7;
            dados.forEach(function (l) { maxChars = Math.max(maxChars, String(l[c] || "").length); });
            var wch = colsInfo[c] && colsInfo[c].wch ? colsInfo[c].wch : maxChars;
            larguras.push(Math.min(168, Math.max(30, wch * 5.2 + 10)));
          }
          var totalW = larguras.reduce(function (a, b) { return a + b; }, 0);
          var paisagem = totalW > 520;
          var L = paisagem ? 841.89 : 595.28;
          var A = paisagem ? 595.28 : 841.89;
          var disp = L - MARGEM * 2;
          if (totalW > disp) {
            var fator = disp / totalW;
            larguras = larguras.map(function (w) { return Math.max(22, w * fator); });
          }

          var pag = null, y = 0, primeira = true;
          function novaPagina() {
            pag = doc.addPage([L, A]);
            y = A - MARGEM;
            if (primeira) {
              pag.drawText(nomeBase + " — " + nomeAba, {
                x: MARGEM, y: y - 8, size: 11, font: negrito, color: corTexto
              });
              y -= 24;
              primeira = false;
            } else {
              y -= 6;
            }
          }
          novaPagina();

          function desenharLinha(linha, cabecalho) {
            var celulas = linha.map(function (txt, c) {
              return quebrarLinhas(cabecalho ? negrito : fonte, txt, TAM, larguras[c] - 8, cabecalho ? 2 : 3);
            });
            var maxLinhas = Math.max.apply(null, celulas.map(function (l) { return l.length; }));
            var altura = Math.max(16, 5 + maxLinhas * (TAM + 3));
            if (y - altura < MARGEM) {
              novaPagina();
              if (!cabecalho && dados.length > 1) desenharLinha(dados[0], true);
            }
            var x = MARGEM;
            for (var c = 0; c < linha.length; c++) {
              if (cabecalho) {
                pag.drawRectangle({
                  x: x, y: y - altura, width: larguras[c], height: altura,
                  color: corCabecalho, borderColor: corGrade, borderWidth: 0.5
                });
              } else {
                pag.drawRectangle({
                  x: x, y: y - altura, width: larguras[c], height: altura,
                  borderColor: corGrade, borderWidth: 0.5
                });
              }
              var f = cabecalho ? negrito : fonte;
              var ty = y - 4 - TAM;
              celulas[c].forEach(function (linhaTexto) {
                pag.drawText(linhaTexto, { x: x + 4, y: ty, size: TAM, font: f, color: corTexto });
                ty -= TAM + 2.5;
              });
              x += larguras[c];
            }
            y -= altura;
          }

          dados.forEach(function (linha, indice) {
            desenharLinha(linha, indice === 0);
          });
        });

        var bytes = await doc.save({ useObjectStreams: true });
        saidas.push(baixar(new Blob([bytes], { type: "application/pdf" }), nomeBase + ".pdf"));
      }
      return saidas;
    }
  };

  function blobParaBase64(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var binario = "";
      var passo = 8192;
      for (var i = 0; i < bytes.length; i += passo) {
        binario += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + passo, bytes.length)));
      }
      return btoa(binario);
    });
  }

  /* ---- PDF para POWERPOINT ---- */
  TOOLS["pdf-para-powerpoint"] = {
    titulo: "PDF para PowerPoint", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: null,
    processar: async function (arquivos) {
      if (!window.PptxGenJS) throw new Error("Biblioteca PptxGenJS não carregou — verifique a conexão e recarregue.");
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var docPdf = await abrirPdf(arquivos[i]);
        var pptx = new PptxGenJS();
        pptx.defineLayout({ name: "LUME_FULL", width: 13.333, height: 7.5 });
        pptx.layout = "LUME_FULL";
        for (var n = 1; n <= docPdf.numPages; n++) {
          var pag = await docPdf.getPage(n);
          var r = await renderPaginaJpeg(pag, 2, 0.9);
          var b64 = await blobParaBase64(r.blob);
          var slide = pptx.addSlide();
          slide.addImage({
            data: "image/jpeg;base64," + b64,
            x: 0, y: 0, w: 13.333, h: 7.5
          });
        }
        var blob = await pptx.write({ outputType: "blob" });
        saidas.push(baixar(blob, arquivos[i].name.replace(/\.pdf$/i, "") + ".pptx"));
      }
      return saidas;
    }
  };

  /* ---- POWERPOINT para PDF ---- */
  TOOLS["powerpoint-para-pdf"] = {
    titulo: "PowerPoint para PDF", accept: ".pptx", multi: true,
    textoZona: "Selecione a apresentação (.pptx)",
    opcoes: null,
    processar: async function (arquivos) {
      if (!window.JSZip) throw new Error("Biblioteca JSZip não carregou - verifique a conexão e recarregue.");
      var saidas = [];

      for (var i = 0; i < arquivos.length; i++) {
        var zip = await JSZip.loadAsync(await arquivos[i].arrayBuffer());
        var nomes = Object.keys(zip.files).filter(function (n) {
          return /^ppt\/slides\/slide\d+\.xml$/.test(n);
        }).sort(function (a, b) {
          return (+a.match(/\d+/)[0]) - (+b.match(/\d+/)[0]);
        });
        if (!nomes.length) throw new Error('"' + arquivos[i].name + '" não parece um .pptx válido.');

        function attr(tag, nome) {
          var m = String(tag || "").match(new RegExp(nome + '="([^"]*)"'));
          return m ? m[1] : "";
        }

        /* dimensões do slide (EMU -> pontos) */
        var apres = zip.file("ppt/presentation.xml");
        var xmlApres = apres ? await apres.async("string") : "";
        var tagSz = (xmlApres.match(/<p:sldSz\b[^>]*>/) || [""])[0];
        var W = (+attr(tagSz, "cx") || 12192000) / 12700;
        var H = (+attr(tagSz, "cy") || 6858000) / 12700;

        var doc = await PDFLib.PDFDocument.create();
        var fonte = {
          normal: await doc.embedFont(PDFLib.StandardFonts.Helvetica),
          negrito: await doc.embedFont(PDFLib.StandardFonts.HelveticaBold),
          italico: await doc.embedFont(PDFLib.StandardFonts.HelveticaOblique),
          negritoItalico: await doc.embedFont(PDFLib.StandardFonts.HelveticaBoldOblique)
        };

        for (var s = 0; s < nomes.length; s++) {
          var xml = await zip.file(nomes[s]).async("string");
          var numSlide = (nomes[s].match(/slide(\d+)\.xml$/) || [])[1];

          /* relações da página (imagens) */
          var rels = {};
          var arqRels = zip.file("ppt/slides/_rels/slide" + numSlide + ".xml.rels");
          if (arqRels) {
            var rx = await arqRels.async("string");
            (rx.match(/<Relationship\b[^>]*>/g) || []).forEach(function (tag) {
              var id = attr(tag, "Id"), alvo = attr(tag, "Target");
              if (id && alvo) rels[id] = alvo;
            });
          }
          function caminhoMidia(id) {
            var alvo = rels[id];
            if (!alvo) return null;
            var partes = ("ppt/slides/" + alvo).split("/"), fim = [];
            partes.forEach(function (p) {
              if (p === "..") fim.pop();
              else if (p && p !== ".") fim.push(p);
            });
            return fim.join("/");
          }

          var pag = doc.addPage([W, H]);

          /* fundo */
          var bg = (xml.match(/<p:bg\b[\s\S]*?<\/p:bg>/) || [""])[0];
          var corFundo = (bg.match(/<a:srgbClr val="([0-9A-Fa-f]{6})"/) || [])[1];
          if (corFundo) {
            var cf = corHex(corFundo, [1, 1, 1]);
            pag.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PDFLib.rgb(cf[0], cf[1], cf[2]) });
          }

          /* formas na ordem do documento (texto e imagens) */
          var elementos = [];
          var reEl = /<p:(sp|pic)\b[\s\S]*?<\/p:\1>/g, me;
          while ((me = reEl.exec(xml))) elementos.push({ tipo: me[1], xml: me[0] });

          for (var e = 0; e < elementos.length; e++) {
            var bloco = elementos[e].xml;
            var xfrm = (bloco.match(/<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/) || [])[1] || "";
            var tagOff = (xfrm.match(/<a:off\b[^>]*>/) || [""])[0];
            var tagExt = (xfrm.match(/<a:ext\b[^>]*>/) || [""])[0];
            if (!tagOff || !tagExt) continue;
            var ox = (+attr(tagOff, "x") || 0) / 12700;
            var oy = (+attr(tagOff, "y") || 0) / 12700;
            var ew = (+attr(tagExt, "cx") || 0) / 12700;
            var eh = (+attr(tagExt, "cy") || 0) / 12700;
            if (ew <= 0 || eh <= 0) continue;
            var topo = H - oy;          /* borda superior em coordenadas PDF */
            var esq = ox;

            if (elementos[e].tipo === "pic") {
              var blip = (bloco.match(/<a:blip\b[^>]*r:embed="([^"]+)"/) || [])[1];
              var caminho = blip ? caminhoMidia(blip) : null;
              var arqImg = caminho ? zip.file(caminho) : null;
              if (!arqImg) continue;
              var dados = new Uint8Array(await arqImg.async("arraybuffer"));
              var extImg = (caminho.split(".").pop() || "").toLowerCase();
              var img = null;
              try {
                img = extImg === "png" ? await doc.embedPng(dados) : await doc.embedJpg(dados);
              } catch (eImg) { continue; }
              var escala = Math.min(ew / img.width, eh / img.height);
              var dw = img.width * escala, dh = img.height * escala;
              pag.drawImage(img, {
                x: esq + (ew - dw) / 2,
                y: topo - eh + (eh - dh) / 2,
                width: dw, height: dh
              });
              continue;
            }

            /* texto */
            var parags = bloco.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];
            var cursorY = topo - 4;
            var boxW = Math.max(20, ew - 8);

            for (var pi = 0; pi < parags.length; pi++) {
              var pXml = parags[pi];
              var pPr = (pXml.match(/<a:pPr\b[^>]*\/?>/) || [""])[0];
              var algn = attr(pPr, "algn") || "l";
              var temMarcador = /<a:buChar\b/.test(pPr) || /<a:buAutoNum\b/.test(pPr);

              var tokens = [];
              var reR = /<a:r\b[^>]*>([\s\S]*?)<\/a:r>/g, mr;
              var maxSize = 0;
              while ((mr = reR.exec(pXml))) {
                var runXml = mr[1];
                var rPr = (runXml.match(/<a:rPr\b[^>]*\/?>/) || [""])[0];
                var size = (+attr(rPr, "sz") || 1800) / 100;
                var neg = attr(rPr, "b") === "1";
                var ita = attr(rPr, "i") === "1";
                var cor = (runXml.match(/<a:srgbClr val="([0-9A-Fa-f]{6})"/) || [])[1] || "1A1A1E";
                var t = runXml.match(/<a:t>([\s\S]*?)<\/a:t>/);
                if (!t) continue;
                maxSize = Math.max(maxSize, size);
                var texto = decodificarXml(t[1]);
                texto.split(/(\s+)/).forEach(function (tok) {
                  if (tok === "") return;
                  tokens.push({ tok: tok, size: size, neg: neg, ita: ita, cor: cor });
                });
              }
              if (!tokens.length) { cursorY -= 8; continue; }
              if (temMarcador) cursorY -= maxSize * 0.6;

              var negPar = tokens.some(function (t) { return t.neg; });
              function fonteDe(t) {
                var b = t.neg, it = t.ita;
                return b && it ? fonte.negritoItalico : b ? fonte.negrito : it ? fonte.italico : fonte.normal;
              }

              /* largura total para alinhamento */
              var larguraPar = 0;
              tokens.forEach(function (t) {
                larguraPar += fonteDe(t).widthOfTextAtSize(limparTexto(t.tok), t.size);
              });
              var offsetAlinh = 0;
              if (larguraPar <= boxW) {
                if (algn === "ctr") offsetAlinh = (boxW - larguraPar) / 2;
                else if (algn === "r") offsetAlinh = boxW - larguraPar;
              }

              var x = esq + 4 + offsetAlinh;
              var linhaAlt = maxSize * 1.22;
              var primeiroTok = true;
              for (var ti = 0; ti < tokens.length; ti++) {
                var tk = tokens[ti];
                var f = fonteDe(tk);
                var tt = limparTexto(tk.tok);
                var larg = f.widthOfTextAtSize(tt, tk.size);
                if (x + larg > esq + 4 + boxW && tk.tok.trim()) {
                  x = esq + 4;
                  cursorY -= linhaAlt;
                }
                if (tk.tok.trim()) {
                  var corRgb = corHex(tk.cor, [0.1, 0.1, 0.12]);
                  if (cursorY - tk.size > 4 && cursorY < H) {
                    pag.drawText(tt, {
                      x: x, y: cursorY - tk.size, size: tk.size, font: f,
                      color: PDFLib.rgb(corRgb[0], corRgb[1], corRgb[2])
                    });
                  }
                  if (primeiroTok && temMarcador) {
                    pag.drawText("\u2022", {
                      x: esq + 2, y: cursorY - tk.size, size: tk.size, font: f,
                      color: PDFLib.rgb(0.1, 0.1, 0.12)
                    });
                  }
                  primeiroTok = false;
                }
                x += larg;
              }
              cursorY -= linhaAlt * 0.82;
            }
          }
        }

        doc.setProducer("LumePDF");
        doc.setCreator("LumePDF");
        var bytes = await doc.save({ useObjectStreams: true });
        saidas.push(baixar(new Blob([bytes], { type: "application/pdf" }),
          arquivos[i].name.replace(/\.pptx$/i, "") + ".pdf"));
      }
      return saidas;
    }
  };

  /* ---- PDF para JPG ---- */
  TOOLS["pdf-para-jpg"] = {
    titulo: "PDF para JPG", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: {
      dpi: {
        tipo: "select", nome: "Qualidade",
        valores: [
          { v: "1.5", t: "Padrão (108 dpi)" },
          { v: "3", t: "Alta (216 dpi)" },
          { v: "5", t: "Máxima (360 dpi)" }
        ],
        padrao: "1.5"
      },
      formato: {
        tipo: "select", nome: "Formato",
        valores: [{ v: "jpg", t: "JPG (menor)" }, { v: "png", t: "PNG (sem perdas)" }],
        padrao: "jpg"
      },
      paginas: {
        tipo: "text", nome: "Páginas",
        padrao: "",
        ajuda: "Deixe vazio para todas, ou use <b>1-3,5</b>"
      }
    },
    processar: async function (arquivos, opts) {
      var saidas = [];
      var mime = opts.formato === "png" ? "image/png" : "image/jpeg";
      var ext = opts.formato === "png" ? ".png" : ".jpg";
      for (var i = 0; i < arquivos.length; i++) {
        var docPdf = await abrirPdf(arquivos[i]);
        var base = arquivos[i].name.replace(/\.pdf$/i, "");

        var indices = [];
        var faixa = (opts.paginas || "").trim();
        if (faixa && !/^todas?$/i.test(faixa)) {
          faixa.split(",").forEach(function (pedaco) {
            var m = pedaco.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
            if (!m) throw new Error('Páginas inválidas: "' + pedaco + '". Use 1-3,5.');
            var ini = parseInt(m[1], 10), fim = m[2] ? parseInt(m[2], 10) : ini;
            if (ini < 1 || fim > docPdf.numPages || ini > fim)
              throw new Error('Página fora do documento (o PDF tem ' + docPdf.numPages + ' páginas).');
            for (var p = ini; p <= fim; p++) indices.push(p);
          });
        } else {
          for (var n = 1; n <= docPdf.numPages; n++) indices.push(n);
        }

        for (var k = 0; k < indices.length; k++) {
          var pag = await docPdf.getPage(indices[k]);
          var r = await renderPaginaJpeg(pag, parseFloat(opts.dpi), 0.95, mime);
          saidas.push(baixar(r.blob, base + "-pag" + indices[k] + ext));
        }
      }
      return saidas;
    }
  };

  /* ---- MARCA D'ÁGUA ---- */
  TOOLS["marca-dagua"] = {
    titulo: "Marca d'água", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: {
      texto: { tipo: "text", nome: "Texto da marca", padrao: "CONFIDENCIAL", ajuda: "Aplicado em todas as páginas" },
      cor: {
        tipo: "select", nome: "Cor",
        valores: [
          { v: "cinza", t: "Cinza" }, { v: "azul", t: "Azul Lume" }, { v: "preto", t: "Preto" }
        ],
        padrao: "cinza"
      },
      opacidade: {
        tipo: "select", nome: "Opacidade",
        valores: [{ v: "0.12", t: "12% — sutil" }, { v: "0.2", t: "20%" }, { v: "0.35", t: "35% — forte" }],
        padrao: "0.12"
      },
      posicao: {
        tipo: "radio", nome: "Posição",
        valores: [
          { v: "diagonal", t: "Diagonal" },
          { v: "horizontal", t: "Horizontal ao centro" },
          { v: "rodape", t: "Rodapé" }
        ],
        padrao: "diagonal"
      },
      tamanho: {
        tipo: "select", nome: "Tamanho",
        valores: [
          { v: "auto", t: "Automático" },
          { v: "28", t: "Pequeno (28 pt)" },
          { v: "48", t: "Médio (48 pt)" },
          { v: "72", t: "Grande (72 pt)" }
        ],
        padrao: "auto"
      },
      repeticao: {
        tipo: "radio", nome: "Repetição",
        valores: [{ v: "unica", t: "Uma por página" }, { v: "mosaico", t: "Mosaico" }],
        padrao: "unica"
      }
    },
    processar: async function (arquivos, opts) {
      var texto = (opts.texto || "").trim();
      if (!texto) throw new Error("Digite o texto da marca d'água.");
      var cores = {
        cinza: [0.62, 0.6, 0.58],
        azul: [0.15, 0.39, 0.92],
        preto: [0.1, 0.1, 0.1]
      };
      var cor = cores[opts.cor] || cores.cinza;
      var opac = parseFloat(opts.opacidade) || 0.12;
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var doc = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer());
        var fonte = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
        doc.getPages().forEach(function (p) {
          var w = p.getWidth(), h = p.getHeight();
          var tam = opts.tamanho === "auto"
            ? Math.min(90, Math.max(16, texto.length * 5.6, w / 22))
            : parseFloat(opts.tamanho);
          var largura = fonte.widthOfTextAtSize(texto, tam);
          var rgb = PDFLib.rgb(cor[0], cor[1], cor[2]);

          if (opts.repeticao === "mosaico") {
            var passoX = Math.max(160, largura * 0.9);
            var passoY = Math.max(130, tam * 2.6);
            for (var mx = -w * 0.15; mx < w + passoX; mx += passoX) {
              for (var my = -h * 0.1; my < h + passoY; my += passoY) {
                p.drawText(texto, {
                  x: mx, y: my, size: tam * 0.55, font: fonte,
                  rotate: PDFLib.degrees(45), opacity: opac, color: rgb
                });
              }
            }
            return;
          }

          if (opts.posicao === "diagonal") {
            p.drawText(texto, {
              x: w / 2 - largura / 2 - h * 0.12, y: h / 2 - tam / 2 - w * 0.12,
              rotate: PDFLib.degrees(45), opacity: opac, font: fonte,
              size: tam, color: rgb
            });
          } else if (opts.posicao === "rodape") {
            p.drawText(texto, {
              x: 24, y: 16, opacity: Math.min(1, opac * 2.2),
              font: fonte, size: Math.max(9, tam / 3), color: rgb
            });
          } else {
            p.drawText(texto, {
              x: w / 2 - largura / 2, y: h / 2 - tam / 2,
              font: fonte, size: tam, opacity: opac, color: rgb
            });
          }
        });
        var bytes = await doc.save({ useObjectStreams: true });
        saidas.push(baixar(new Blob([bytes], { type: "application/pdf" }),
          arquivos[i].name.replace(/\.pdf$/i, "") + "-marca.pdf"));
      }
      return saidas;
    }
  };

  /* ---- REPARAR ---- */
  TOOLS["reparar"] = {
    titulo: "Reparar PDF", accept: ".pdf,application/pdf", multi: true,
    textoZona: "Selecione o arquivo PDF",
    opcoes: null,
    processar: async function (arquivos) {
      var saidas = [];
      for (var i = 0; i < arquivos.length; i++) {
        var bytesNovos;
        try {
          var doc = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer(), { ignoreEncryption: false });
          doc.setProducer("LumePDF"); doc.setCreator("LumePDF");
          bytesNovos = await doc.save({ useObjectStreams: true });
        } catch (e1) {
          try {
            var doc2 = await PDFLib.PDFDocument.load(await arquivos[i].arrayBuffer(), { ignoreEncryption: true, throwOnInvalidObject: false });
            doc2.setProducer("LumePDF"); doc2.setCreator("LumePDF");
            bytesNovos = await doc2.save({ useObjectStreams: true });
          } catch (e2) {
            throw new Error('"' + arquivos[i].name + '" está danificado além do reparo local (' + (e2 && e2.message || "erro desconhecido") + ').');
          }
        }
        var nó = baixar(new Blob([bytesNovos], { type: "application/pdf" }),
          arquivos[i].name.replace(/\.pdf$/i, "") + "-reparado.pdf");
        nó.desc = "Estrutura reconstruída e metadados normalizados.";
        saidas.push(nó);
      }
      return saidas;
    }
  };

  var TOOL = TOOLS[ID];
  if (!TOOL) { console.error("Ferramenta desconhecida: " + ID); return; }

  /* ---------------- estado + DOM ---------------- */
  var state = { arquivos: [] };

  var app = document.getElementById("app");
  app.innerHTML =
    '<div class="zona" id="zona">' +
      '<div class="zona-icone"><svg viewBox="0 0 24 24">' +
        '<path d="M12 16V4m0 0 4 4m-4-4L8 8"/>' +
        '<path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>' +
      "</svg></div>" +
      '<strong id="zonaTxt">' + esc(TOOL.textoZona) + "</strong>" +
      '<span>ou arraste e solte aqui — os arquivos não saem do seu computador</span>' +
      '<input type="file" id="inputArq" accept="' + esc(TOOL.accept) + '"' + (TOOL.multi ? " multiple" : "") + " hidden>" +
    "</div>" +
    '<div class="lista-arquivos" id="lista"></div>' +
    '<div class="opcoes" id="painelOpcoes"' + (TOOL.opcoes ? "" : " hidden") + ">" +
      (TOOL.descricaoOpcoes ? '<p class="ajuda-opcao" style="margin-bottom:12px">' + esc(TOOL.descricaoOpcoes) + "</p>" : "") +
      '<h3>Opções</h3><div id="opcoes"></div>' +
    "</div>" +
    '<div class="ferr-rodape">' +
      '<button class="btn-barra" id="btnAcao" disabled>Processar</button>' +
    "</div>" +
    '<div class="status" id="status" hidden></div>' +
    '<div class="resultados" id="resultados"></div>';

  var zona = document.getElementById("zona");
  var inputArq = document.getElementById("inputArq");
  var lista = document.getElementById("lista");
  var opcoesDiv = document.getElementById("opcoes");
  var btnAcao = document.getElementById("btnAcao");
  var statusEl = document.getElementById("status");
  var resultadosEl = document.getElementById("resultados");

  /* HTML de ícone de documento usado nas linhas */
  var ICO_DOC =
    '<svg class="arquivo-ico" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4z"/><path d="M15 4v5h5"/><path d="M9 13h6M9 17h6"/></svg>';

  /* ---------------- opções ---------------- */
  var valoresOpts = {};
  var DEPENDENCIAS = {};
  function montarOpcoes() {
    if (!TOOL.opcoes) { valoresOpts = {}; return; }
    var html = "";
    Object.keys(TOOL.opcoes).forEach(function (chave) {
      var o = TOOL.opcoes[chave];
      valoresOpts[chave] = o.padrao;
      if (o.depende) DEPENDENCIAS[chave] = o.depende;
      var dc = '<div class="opcao" data-opcao="' + esc(chave) + '">';
      if (o.tipo === "radio") {
        html += dc + '<label>' + esc(o.nome) +
          '<span class="ajuda-opcao">' + (o.ajuda || "") + "</span></label>" +
          '<div class="opcao-radio" data-opt="' + esc(chave) + '">' +
          o.valores.map(function (v) {
            return '<label><input type="radio" name="opt-' + esc(chave) + '" value="' + esc(v.v) + '"' +
              (v.v === o.padrao ? " checked" : "") + "> " + esc(v.t) + "</label>";
          }).join("") + "</div></div>";
      } else if (o.tipo === "select") {
        html += dc + '<label for="opt-' + esc(chave) + '">' + esc(o.nome) + "</label>" +
          '<select id="opt-' + esc(chave) + '" data-opt="' + esc(chave) + '">' +
          o.valores.map(function (v) {
            return '<option value="' + esc(v.v) + '"' + (v.v === o.padrao ? " selected" : "") + ">" + esc(v.t) + "</option>";
          }).join("") + "</select></div>";
      } else {
        html += dc + '<label for="opt-' + esc(chave) + '">' + esc(o.nome) +
          '<span class="ajuda-opcao">' + (o.ajuda || "") + "</span></label>" +
          '<input id="opt-' + esc(chave) + '" type="' + o.tipo + '" data-opt="' + esc(chave) +
          '" value="' + esc(o.padrao) + '"></div>';
      }
    });
    opcoesDiv.innerHTML = html;
    opcoesDiv.querySelectorAll("[data-opt]").forEach(function (el) {
      el.addEventListener("change", function () {
        var t = el.getAttribute("data-opt");
        var def = TOOL.opcoes[t];
        if (def && def.tipo === "radio") {
          var marcado = opcoesDiv.querySelector('input[name="opt-' + t + '"]:checked');
          valoresOpts[t] = marcado ? marcado.value : def.padrao;
        } else {
          valoresOpts[t] = el.value;
        }
        atualizarDependencias();
      });
    });
    atualizarDependencias();
  }
  function atualizarDependencias() {
    Object.keys(DEPENDENCIAS).forEach(function (chave) {
      var dep = DEPENDENCIAS[chave];
      var alvo = opcoesDiv.querySelector('[data-opcao="' + chave + '"]');
      if (!alvo) return;
      var atual = String(valoresOpts[dep.chave]);
      var visivel = dep.valores.map(String).indexOf(atual) >= 0;
      alvo.style.display = visivel ? "" : "none";
    });
  }
  montarOpcoes();

  /* ---------------- arquivos ---------------- */
  function renderLista() {
    lista.innerHTML = state.arquivos.map(function (f, i) {
      var ops = "";
      if (TOOL.multi) {
        if (i > 0) ops += '<a href="#" data-mover="' + i + '" data-dir="-1" class="arquivo-btn" title="Mover para cima">\u2191</a>';
        if (i < state.arquivos.length - 1) ops += '<a href="#" data-mover="' + i + '" data-dir="1" class="arquivo-btn" title="Mover para baixo">\u2193</a>';
      }
      ops += '<a href="#" data-remover="' + i + '" class="arquivo-btn" title="Remover">\u2715</a>';
      return '<div class="arquivo-linha">' + ICO_DOC +
        '<span class="arquivo-nome">' + esc(f.name) + "</span>" +
        '<span class="arquivo-tam">' + fmtTam(f.size) + "</span>" + ops + "</div>";
    }).join("");
    lista.querySelectorAll("[data-remover]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        state.arquivos.splice(parseInt(a.getAttribute("data-remover"), 10), 1);
        renderLista();
      });
    });
    lista.querySelectorAll("[data-mover]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var i = parseInt(a.getAttribute("data-mover"), 10);
        var d = parseInt(a.getAttribute("data-dir"), 10);
        var temp = state.arquivos[i];
        state.arquivos[i] = state.arquivos[i + d];
        state.arquivos[i + d] = temp;
        renderLista();
      });
    });
    btnAcao.disabled = state.arquivos.length === 0;
    if (state.arquivos.length > 1 && !TOOL.multi) {
      statusEl.hidden = false;
      statusEl.className = "status erro";
      statusEl.textContent = "Esta ferramenta aceita apenas 1 arquivo por vez.";
    }
  }

  function aceitar(novos) {
    var listaNova = Array.prototype.slice.call(novos);
    state.arquivos = TOOL.multi ? state.arquivos.concat(listaNova) : listaNova.slice(0, 1);
    statusEl.hidden = true;
    renderLista();
  }

  zona.addEventListener("click", function () { inputArq.click(); });
  inputArq.addEventListener("change", function () { aceitar(inputArq.files); inputArq.value = ""; });
  zona.addEventListener("dragover", function (e) { e.preventDefault(); zona.classList.add("arrastando"); });
  zona.addEventListener("dragleave", function () { zona.classList.remove("arrastando"); });
  zona.addEventListener("drop", function (e) {
    e.preventDefault();
    zona.classList.remove("arrastando");
    aceitar(e.dataTransfer.files);
  });

  /* ---------------- processar ---------------- */
  btnAcao.addEventListener("click", async function () {
    if (!state.arquivos.length) return;
    btnAcao.disabled = true;
    btnAcao.textContent = "Processando\u2026";
    statusEl.hidden = false;
    statusEl.className = "";
    statusEl.textContent = "Trabalhando no seu navegador\u2026";
    resultadosEl.innerHTML = "";
    try {
      var resultados = await TOOL.processar(state.arquivos, valoresOpts);
      statusEl.hidden = false;
      statusEl.className = "status ok";
      statusEl.textContent = "Conclu\u00EDdo! Baixe o arquivo abaixo.";
      resultadosEl.innerHTML = resultados.map(function (r) {
        return '<div class="resultado-card">' +
          '<span class="arquivo-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg></span>' +
          '<span class="arquivo-nome"><strong>' + esc(r.nome) + "</strong>" +
          '<span class="arquivo-tam" style="display:block">' + esc(r.tamanho) + (r.desc ? "<br>" + esc(r.desc) : "") +
          '</span></span>' +
          '<a href="' + r.url + '" download="' + esc(r.nome) + '">Baixar</a></div>';
      }).join("");
    } catch (erro) {
      statusEl.hidden = false;
      statusEl.className = "status erro";
      var msg = erro && erro.message ? erro.message : "Erro ao processar o arquivo.";
      if (/password|Encrypted|encrypt/i.test(msg))
        msg = "Este PDF \u00E9 protegido por senha \u2014 remova a prote\u00E7\u00E3o antes de continuar.";
      else if (/JPG|jpeg|formato/im.test(msg))
        msg = "Formato de imagem n\u00E3o suportado. Use JPG ou PNG.";
      statusEl.textContent = "Erro: " + msg;
    }
    btnAcao.disabled = state.arquivos.length === 0;
    btnAcao.textContent = "Processar";
  });
})();
