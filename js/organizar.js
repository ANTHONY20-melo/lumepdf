/* LUMEPDF - organizar.js
   Organizador visual de páginas: miniaturas renderizadas com pdf.js,
   juntar vários PDFs, reordenar, rotacionar e excluir páginas. */

(function () {
  "use strict";

  if (typeof pdfjsLib === "undefined" || typeof PDFLib === "undefined") {
    document.getElementById("app").innerHTML =
      '<p class="status erro">Bibliotecas não carregaram - verifique a conexão e recarregue a página.</p>';
    return;
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";

  var app = document.getElementById("app");
  var estado = {
    leitores: [],   /* pdf.js docs */
    docsLib: [],    /* pdf-lib docs */
    nomes: [],
    paginas: []     /* [{doc, indice, rotacao}] */
  };

  app.innerHTML =
    '<div class="zona" id="zona">' +
      '<div class="zona-icone"><svg viewBox="0 0 24 24">' +
        '<rect x="3" y="4" width="8" height="16" rx="1"/><rect x="14" y="4" width="8" height="16" rx="1"/>' +
        '<path d="M6 9h2M6 12h2M17 9h2M17 12h2"/>' +
      "</svg></div>" +
      "<strong>Selecione um ou vários PDFs</strong>" +
      "<span>ou arraste e solte aqui - você verá todas as páginas como miniaturas</span>" +
      '<input type="file" id="inputArq" accept=".pdf,application/pdf" multiple hidden>' +
    "</div>" +
    '<div id="painelPaginas" hidden>' +
      '<div class="opcoes" style="margin-top:22px">' +
        '<h3>Páginas do documento <span id="contador"></span></h3>' +
        '<p class="ajuda-opcao" style="margin-bottom:12px">Use as setas para reordenar, &#10227; para rotacionar só a página e &#10005; para excluir. Depois gere o novo PDF.</p>' +
        '<div class="miniaturas" id="thumbs"></div>' +
      "</div>" +
      '<div class="ferr-rodape">' +
        '<button class="btn-ghost" id="btnAdicionar">Adicionar PDFs</button>' +
        '<button class="btn-ghost" id="btnLimpar">Recomeçar</button>' +
        '<button class="btn-barra" id="btnAplicar">Organizar PDF</button>' +
      "</div>" +
    "</div>" +
    '<div class="status" id="status" hidden></div>' +
    '<div class="resultados" id="resultados"></div>';

  var zona = document.getElementById("zona");
  var inputArq = document.getElementById("inputArq");
  var painel = document.getElementById("painelPaginas");
  var thumbs = document.getElementById("thumbs");
  var contador = document.getElementById("contador");
  var btnAplicar = document.getElementById("btnAplicar");
  var statusEl = document.getElementById("status");
  var resultadosEl = document.getElementById("resultados");

  function statusTexto(txt, classe) {
    statusEl.hidden = !txt;
    statusEl.className = classe || "";
    statusEl.textContent = txt;
  }

  /* ---------- carregar ---------- */
  zona.addEventListener("click", function () { inputArq.click(); });
  document.getElementById("btnAdicionar").addEventListener("click", function () { inputArq.click(); });
  inputArq.addEventListener("change", function () {
    if (inputArq.files.length) carregar(Array.prototype.slice.call(inputArq.files));
    inputArq.value = "";
  });
  zona.addEventListener("dragover", function (e) { e.preventDefault(); zona.classList.add("arrastando"); });
  zona.addEventListener("dragleave", function () { zona.classList.remove("arrastando"); });
  zona.addEventListener("drop", function (e) {
    e.preventDefault(); zona.classList.remove("arrastando");
    if (e.dataTransfer.files.length) carregar(Array.prototype.slice.call(e.dataTransfer.files));
  });

  async function carregar(arquivos) {
    var validos = arquivos.filter(function (a) {
      return /\.pdf$/i.test(a.name) || a.type === "application/pdf";
    });
    if (!validos.length) { statusTexto("O arquivo precisa ser um PDF.", "status erro"); return; }
    statusTexto("Lendo " + validos.length + " documento(s)…", "");
    resultadosEl.innerHTML = "";

    for (var k = 0; k < validos.length; k++) {
      try {
        var bytesOriginais = new Uint8Array(await validos[k].arrayBuffer());
        var copiaLeitor = new Uint8Array(bytesOriginais);
        var copiaLib = new Uint8Array(bytesOriginais);
        var leitor = await pdfjsLib.getDocument({ data: copiaLeitor }).promise;
        var docLib = await PDFLib.PDFDocument.load(copiaLib, { ignoreEncryption: true });
        var indiceDoc = estado.leitores.length;
        estado.leitores.push(leitor);
        estado.docsLib.push(docLib);
        estado.nomes.push(validos[k].name);
        for (var i = 0; i < leitor.numPages; i++) {
          estado.paginas.push({ doc: indiceDoc, indice: i, rotacao: 0 });
        }
      } catch (erro) {
        statusTexto("Erro ao abrir " + validos[k].name + ": " +
          (erro && erro.message || "arquivo inválido ou protegido."), "status erro");
      }
    }

    if (!estado.paginas.length) return;
    zona.hidden = true;
    painel.hidden = false;
    statusTexto("");
    await renderizar();
  }

  document.getElementById("btnLimpar").addEventListener("click", function () {
    estado.leitores = []; estado.docsLib = []; estado.nomes = []; estado.paginas = [];
    painel.hidden = true;
    zona.hidden = false;
    resultadosEl.innerHTML = "";
    statusTexto("");
  });

  /* ---------- miniaturas ---------- */
  async function renderizar() {
    contador.textContent = "(" + estado.paginas.length + ")";
    thumbs.innerHTML = "";
    statusTexto("Carregando miniaturas…", "");
    for (var pos = 0; pos < estado.paginas.length; pos++) {
      var cfg = estado.paginas[pos];
      var div = document.createElement("div");
      div.className = "thumb";
      div.innerHTML =
        '<div class="thumb-frame"><span>pag. ' + (cfg.indice + 1) + "</span></div>" +
        '<div class="thumb-rot">' + (cfg.rotacao % 360 !== 0 ? cfg.rotacao + "\u00B0" : "") + "</div>" +
        '<div class="thumb-ops">' +
          '<button data-mover="' + pos + '" data-dir="-1" title="Mover antes">\u2190</button>' +
          '<button data-mover="' + pos + '" data-dir="1" title="Mover depois">\u2192</button>' +
          '<button data-rot="' + pos + '" title="Rotacionar 90\u00B0">\u27F3</button>' +
          '<button data-excluir="' + pos + '" title="Excluir página">\u2715</button>' +
        "</div>";
      thumbs.appendChild(div);

      try {
        var pag = await estado.leitores[cfg.doc].getPage(cfg.indice + 1);
        var base = pag.getViewport({ scale: 1 });
        var escala = 150 / base.width;
        var viewport = pag.getViewport({ scale: escala });
        var canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pag.render({ canvasContext: ctx, viewport: viewport }).promise;
        var frame = div.querySelector(".thumb-frame");
        frame.innerHTML = "";
        frame.appendChild(canvas);
      } catch (eMini) {
        console.warn("thumb falhou:", eMini && eMini.message || eMini);
      }
    }
    statusTexto("");
    thumbs.querySelectorAll("[data-mover]").forEach(function (b) {
      b.addEventListener("click", function () {
        var pos = +b.getAttribute("data-mover"), dir = +b.getAttribute("data-dir");
        var alvo = pos + dir;
        if (alvo < 0 || alvo >= estado.paginas.length) return;
        var temp = estado.paginas[pos];
        estado.paginas[pos] = estado.paginas[alvo];
        estado.paginas[alvo] = temp;
        renderizar();
      });
    });
    thumbs.querySelectorAll("[data-rot]").forEach(function (b) {
      b.addEventListener("click", function () {
        var pos = +b.getAttribute("data-rot");
        estado.paginas[pos].rotacao = (estado.paginas[pos].rotacao + 90) % 360;
        renderizar();
      });
    });
    thumbs.querySelectorAll("[data-excluir]").forEach(function (b) {
      b.addEventListener("click", function () {
        estado.paginas.splice(+b.getAttribute("data-excluir"), 1);
        if (!estado.paginas.length) {
          document.getElementById("btnLimpar").click();
          return;
        }
        renderizar();
      });
    });
  }

  /* ---------- gerar ---------- */
  btnAplicar.addEventListener("click", async function () {
    if (!estado.paginas.length) return;
    btnAplicar.disabled = true;
    statusTexto("Organizando…", "");
    try {
      var saida = await PDFLib.PDFDocument.create();
      for (var i = 0; i < estado.paginas.length; i++) {
        var cfg = estado.paginas[i];
        var copiadas = await saida.copyPages(estado.docsLib[cfg.doc], [cfg.indice]);
        var pagina = copiadas[0];
        if (cfg.rotacao % 360 !== 0) {
          var atual = (pagina.getRotation().angle || 0) + cfg.rotacao;
          pagina.setRotation(PDFLib.degrees(atual % 360));
        }
        saida.addPage(pagina);
      }
      var bytes = await saida.save({ useObjectStreams: true });
      var timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      var nomeSaida = "lumpdf-organizado-" + timestamp + ".pdf";
      var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      statusTexto("Concluído! Baixe o arquivo abaixo.", "status ok");
      resultadosEl.innerHTML =
        '<div class="resultado-card">' +
          '<span class="arquivo-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg></span>' +
          '<span class="arquivo-nome"><strong>' + nomeSaida + '</strong>' +
          '<span class="arquivo-tam" style="display:block">' + bytes.length + " bytes \u2022 " + estado.paginas.length + ' páginas</span></span>' +
          '<a href="' + url + '" download="' + nomeSaida + '">Baixar</a></div>';
    } catch (erro) {
      statusTexto("Erro: " + (erro && erro.message || "falha ao gerar o PDF."), "status erro");
    }
    btnAplicar.disabled = false;
  });
})();
