/* Prisma — sacola (fica guardada no celular do cliente)
   e página carrinho.html (finalizar o pedido).
   Usado em: index.html, produto.html e carrinho.html */
const $ = id => document.getElementById(id);
let D = null;                       // dados do catálogo (vêm do banco)
let todosItens = {}, adicionaisPorId = {};
let sacola = ler("sacola", []);

/* ---------- Pedido pela mesa (QR Code: ?mesa=5&t=codigo) ---------- */
const MESA = (() => {
  const p = new URLSearchParams(location.search);
  const n = parseInt(p.get("mesa"), 10), t = (p.get("t") || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  if (n > 0 && t) {
    const m = { n: String(n), t, ate: Date.now() + 6 * 3600000 };   // vale por 6 horas
    guardar("mesa", m);
    history.replaceState(null, "", URL_CATALOGO);              // tira o código da barra de endereço
    return m;
  }
  const m = ler("mesa", null);
  if (m && m.ate > Date.now()) return m;
  if (m) guardar("mesa", null);
  return null;
})();
function sairDaMesa() { guardar("mesa", null); location.href = URL_CATALOGO; }
// faixa "Você está na Mesa X" com a conta da mesa (soma sozinha tudo o que a mesa pediu)
function montarFaixaMesa() {
  const el = $("faixaMesa"); if (!el || !MESA) return;
  el.classList.remove("escondido");
  el.innerHTML = `<div class="faixa-mesa-topo"><span>🍽️ Você está na <strong>Mesa ${esc(MESA.n)}</strong>. Seu pedido vai direto para a loja.</span>
      <button class="btn-sec" id="verConta" type="button">🧾 Ver conta</button></div>
    <div id="contaMesa" class="escondido"></div>`;
  $("verConta").onclick = async () => {
    const box = $("contaMesa");
    if (!box.classList.contains("escondido")) { box.classList.add("escondido"); return; }
    box.classList.remove("escondido"); box.innerHTML = `<p class="dica">Carregando a conta...</p>`;
    if (!banco) { box.innerHTML = `<p class="dica">Peça a conta para o atendente.</p>`; return; }
    const { data, error } = await banco.rpc("conta_mesa", { p_mesa: MESA.n, p_token: MESA.t });
    if (error || !data) { box.innerHTML = `<p class="dica">Não conseguimos abrir a conta. Peça para o atendente.</p>`; return; }
    const itens = data.itens || [];
    box.innerHTML = itens.length
      ? itens.map(i => `<div class="conta-linha"><span>${i.qtd}x ${esc(i.nome)}${(i.add || []).length ? ` <small>+ ${esc(i.add.map(a => a.nome).join(", "))}</small>` : ""}</span><span>${dinheiro(i.preco * i.qtd)}</span></div>`).join("")
        + `<div class="conta-linha conta-total"><span>Total da mesa</span><span>${dinheiro(Number(data.total))}</span></div>
           <p class="dica">Para pagar, chame o atendente ou vá até o caixa.</p>`
      : `<p class="dica">A mesa ainda não tem pedidos abertos.</p>`;
  };
}

const chaveItem = (tipo, id) => tipo + ":" + id;
const itemDaLinha = l => todosItens[chaveItem(l.tipo, l.id)];
function precoUnit(l) { return itemDaLinha(l).preco + l.add.reduce((s, a) => s + a.preco * a.qtd, 0); }
function textoAdd(add) { return add.map(a => (a.qtd > 1 ? a.qtd + "x " : "") + a.nome).join(", "); }
function lojaAbertaAgora() { return !!D && D.cfg.aberta && dentroDoHorario(D.cfg.horarios); }

/* ---------- Carregar dados (todas as páginas) ---------- */
async function prepararDados() {
  D = await carregarDados();
  todosItens = {};
  D.categorias.forEach(c => c.itens.forEach(i => todosItens[chaveItem(i.tipo, i.id)] = i));
  adicionaisPorId = {};
  D.adicionais.forEach(a => adicionaisPorId[a.id] = a);
  lerSacola();
  return D;
}
// lê a sacola guardada e acerta com os preços de agora
function lerSacola() {
  sacola = ler("sacola", []);
  if (!D) return;
  sacola = sacola.filter(l => itemDaLinha({ tipo: l.tipo || "produto", id: l.id })).map(l => ({
    tipo: l.tipo || "produto", id: l.id, qtd: l.qtd, obs: l.obs || "", sem: l.sem || [], tam: l.tam || "", cor: l.cor || "",
    add: (l.add || []).filter(a => adicionaisPorId[a.id]).map(a => ({ id: a.id, nome: adicionaisPorId[a.id].nome, qtd: a.qtd, preco: adicionaisPorId[a.id].preco }))
  }));
  guardar("sacola", sacola);
}
function salvarSacola() {
  guardar("sacola", sacola);
  if (typeof aoMudarSacola === "function") aoMudarSacola();
}
// junta itens iguais (mesmo lanche, mesmas escolhas) numa linha só
function juntarNaSacola(nova) {
  const chave = l => JSON.stringify([l.tipo, l.id, l.obs, l.sem.slice().sort(), l.add.map(a => a.id + "x" + a.qtd).sort()]);
  const igual = sacola.find(l => chave(l) === chave(nova));
  if (igual) igual.qtd += nova.qtd; else sacola.push(nova);
}
const qtdNaSacola = () => sacola.reduce((s, l) => s + l.qtd, 0);
const subtotalSacola = () => sacola.reduce((s, l) => s + precoUnit(l) * l.qtd, 0);

// confere de minuto em minuto se a loja abriu/fechou
let estavaAberta = null;
async function vigiarLoja(aoMudar) {
  estavaAberta = lojaAbertaAgora();
  setInterval(async () => {
    if (!D) return;
    if (banco) {
      const { data } = await banco.from("config").select("aberta,horarios,entrega_gratis_ate,entrega_gratis_todo_dia").eq("id", 1).maybeSingle();
      if (data) { D.cfg.aberta = data.aberta; D.cfg.horarios = data.horarios; D.cfg.entrega_gratis_ate = data.entrega_gratis_ate; D.cfg.entrega_gratis_todo_dia = !!data.entrega_gratis_todo_dia; }
    }
    const agora = lojaAbertaAgora();
    if (agora !== estavaAberta) { estavaAberta = agora; aoMudar(); }
  }, 60000);
}

// rodapé com os dados da loja
function montarRodape() {
  const el = $("rodape"); if (!el || !D) return;
  const cfg = D.cfg;
  const txtHorario = cfg.horario || textoHorario(cfg.horarios);
  const insta = String(cfg.instagram || "").replace(/^@/, "");
  el.innerHTML = `
    <p class="rodape-marca"><span>${esc(cfg.nome)}</span>${cfg.frase ? ` · <em>${esc(cfg.frase)}</em>` : ""}</p>
    ${txtHorario ? `<p>${esc(txtHorario)}</p>` : ""}
    <p>Atendimento pelo WhatsApp <a href="${linkWhats("Olá, " + cfg.nome + "!", cfg.whatsapp)}" target="_blank">${esc(telVisivel(cfg.whatsapp))}</a>${cfg.whatsapp2 ? ` · <a href="${linkWhats("Olá, " + cfg.nome + "!", cfg.whatsapp2)}" target="_blank">${esc(telVisivel(cfg.whatsapp2))}</a>` : ""}</p>
    ${insta ? `<p>Instagram <a href="https://instagram.com/${encodeURIComponent(insta)}" target="_blank">@${esc(insta)}</a></p>` : ""}
    ${cfg.endereco ? `<p>${esc(cfg.endereco)}</p>` : ""}
    <p><a class="rodape-politica" href="politica.html">Política de privacidade</a></p>
    <p class="rodape-prisma">catálogo digital <a href="https://prisma-site-a9z.pages.dev" target="_blank" rel="noopener">✦ PRISMA</a></p>`;
}

// quando o cliente volta para a página pelo botão "voltar" do celular, relê a sacola
window.addEventListener("pageshow", e => {
  if (e.persisted && D) { lerSacola(); if (typeof aoMudarSacola === "function") aoMudarSacola(); }
});

/* =====================================================================
   Página carrinho.html — sacola e finalização do pedido
   ===================================================================== */
if ($("paginaCarrinho")) {
  let tipo = MESA ? "mesa" : "entrega", pagamento = MESA ? "Pagar no final" : "", tipoCartao = "", cupomAtual = null; // cupom: {codigo, pct}
  let fid = null;   // cartão fidelidade do telefone digitado: {meta, pct, faltam, ganha}

  const contas = () => {
    const sub = subtotalSacola();
    const descCupom = cupomAtual ? Math.round(sub * cupomAtual.pct) / 100 : 0;
    const descFid = !MESA && fid && fid.ganha ? Math.round((sub - descCupom) * fid.pct) / 100 : 0;   // cartão fidelidade
    const descPix = pagamento === "Pix" && D.cfg.desconto_pix > 0 ? Math.round((sub - descCupom - descFid) * D.cfg.desconto_pix) / 100 : 0;
    const taxa = tipo === "entrega" && !entregaGratisAgora(D.cfg) ? (D.cfg.taxa_unica || 0) : 0;   // uma taxa só para a cidade toda
    return { sub, descCupom, descFid, descPix, taxa, total: sub - descCupom - descFid - descPix + taxa };
  };

  window.aoMudarSacola = desenharSacola;

  // cartão fidelidade: ao digitar o WhatsApp, vê quantos pedidos faltam
  let fidTimer = null;
  async function conferirFidelidade() {
    if (!D || !D.fidelidade || MESA || !banco || !$("telefone")) return;
    const tel = $("telefone").value.replace(/\D/g, "");
    if (tel.length < 10) { fid = null; return atualizarResumo(); }
    const { data } = await banco.rpc("fidelidade", { p_tel: tel }).then(r => r, () => ({ data: null }));
    fid = data && data.meta ? data : null; atualizarResumo();
  }
  if ($("telefone")) $("telefone").addEventListener("input", () => { clearTimeout(fidTimer); fidTimer = setTimeout(conferirFidelidade, 500); });

  function mostrarLoja() {
    const aberta = lojaAbertaAgora();
    const txt = D.cfg.horario || textoHorario(D.cfg.horarios);
    $("avisoFechada").classList.toggle("escondido", aberta);
    $("avisoFechada").textContent = "Estamos fechados agora" + (txt ? " — nosso horário: " + txt + "." : ". Os pedidos voltam quando abrirmos.");
    $("fazerPedido").disabled = !aberta;
  }

  function desenharSacola() {
    if (!sacola.length) {
      $("itensSacola").innerHTML = `<div class="vazio"><p style="font-size:40px">🛍️</p><p>Sua sacola está vazia.</p>
        <a class="btn-principal" style="display:block;text-decoration:none;text-align:center" href="${URL_CATALOGO}">Ver o catálogo</a></div>`;
      $("areaFinalizar").classList.add("escondido");
      return;
    }
    $("areaFinalizar").classList.remove("escondido");
    $("itensSacola").innerHTML = sacola.map((l, n) => {
      const i = itemDaLinha(l);
      return `<div class="linha-item">
        <div style="flex:1">
          <div class="nome">${esc(i.nome)}</div>
          ${l.sem.length ? `<div class="sem">✕ Sem ${esc(l.sem.join(", "))}</div>` : ""}
          ${l.add.length ? `<div class="add">+ ${esc(textoAdd(l.add))}</div>` : ""}
          ${l.obs ? `<div class="obs">📝 ${esc(l.obs)}</div>` : ""}
          <div class="mini-contador"><button data-n="${n}" data-acao="-" aria-label="Diminuir">−</button><strong>${l.qtd}</strong><button data-n="${n}" data-acao="+" aria-label="Aumentar">+</button></div>
        </div>
        <div class="valor">${dinheiro(precoUnit(l) * l.qtd)}</div>
      </div>`;
    }).join("") + `<a class="btn-sec" href="${URL_CATALOGO}" style="display:inline-block;margin-top:12px;text-decoration:none">+ Adicionar mais itens</a>`;
    atualizarResumo();
  }
  $("itensSacola").addEventListener("click", e => {
    const b = e.target.closest("button[data-n]"); if (!b) return;
    const l = sacola[b.dataset.n];
    l.qtd += b.dataset.acao === "+" ? 1 : -1;
    if (l.qtd <= 0) sacola.splice(b.dataset.n, 1);
    salvarSacola();
  });

  function atualizarResumo() {
    const c = contas();
    $("rSubtotal").textContent = dinheiro(c.sub);
    $("linhaCupom").classList.toggle("escondido", !c.descCupom);
    $("rCupomNome").textContent = cupomAtual ? `Cupom ${cupomAtual.codigo} (${cupomAtual.pct}%)` : "Cupom";
    $("rCupom").textContent = "− " + dinheiro(c.descCupom);
    $("linhaFid").classList.toggle("escondido", !c.descFid);
    $("rFidNome").textContent = fid ? `Cartão fidelidade (${fid.pct}%)` : "Cartão fidelidade";
    $("rFid").textContent = "− " + dinheiro(c.descFid);
    $("avisoFid").classList.toggle("escondido", !(D.fidelidade && !MESA));
    if (D.fidelidade && !MESA) $("avisoFid").innerHTML = fid && fid.ganha ? `🎁 <strong>Parabéns!</strong> Este pedido ganha <strong>${fid.pct}% de desconto</strong> do cartão fidelidade.`
      : fid && fid.faltam != null ? `🎁 Cartão fidelidade: faltam <strong>${fid.faltam + 1} pedido${fid.faltam ? "s" : ""}</strong> para ganhar ${fid.pct}% de desconto.`
      : `🎁 Cartão fidelidade: a cada <strong>${D.fidelidade.meta} pedidos</strong>, ganhe <strong>${D.fidelidade.pct}% de desconto</strong>. Coloque seu WhatsApp para ver.`;
    $("linhaPix").classList.toggle("escondido", !c.descPix);
    $("rPixNome").textContent = `Desconto no Pix (${D.cfg.desconto_pix}%)`;
    $("rPix").textContent = "− " + dinheiro(c.descPix);
    $("linhaTaxa").classList.toggle("escondido", tipo !== "entrega");
    const gratis = entregaGratisAgora(D.cfg);
    $("rTaxa").textContent = gratis ? "Grátis 🎉" : c.taxa > 0 ? dinheiro(c.taxa) : "a combinar";
    $("avisoTaxa").innerHTML = gratis ? `🎉 <strong>Entrega GRÁTIS</strong> até ${horaGratis(D.cfg)}!`
      : D.cfg.taxa_unica > 0 ? `🛵 Taxa de entrega: <strong>${dinheiro(D.cfg.taxa_unica)}</strong>` : "🛵 Taxa de entrega: <strong>a combinar</strong>";
    $("rTotal").textContent = dinheiro(c.total);
    $("camposEntrega").classList.toggle("escondido", tipo !== "entrega");
    $("campoTroco").classList.toggle("escondido", pagamento !== "Dinheiro");
    $("campoCartao").classList.toggle("escondido", pagamento !== "Cartão");
    $("avisoMaquininha").classList.toggle("escondido", tipo !== "entrega");
    const pix = $("campoPix"), chave = D.cfg.chave_pix;
    pix.classList.toggle("escondido", pagamento !== "Pix" || !chave);
    pix.innerHTML = chave ? `<div class="pix pix-chave"><span>Chave Pix: <strong>${esc(chave)}</strong></span>
      <button class="btn-sec" id="copiarChave" type="button">📋 Copiar</button></div>` : "";
    const ret = $("enderecoRetirada");
    ret.classList.toggle("escondido", tipo !== "retirada" || !D.cfg.endereco);
    ret.innerHTML = D.cfg.endereco ? `<div class="pix">📍 Retire em: <strong>${esc(D.cfg.endereco)}</strong></div>` : "";
  }

  // copia a chave Pix (telefone, CPF e CNPJ vão só com os números)
  $("campoPix").addEventListener("click", async e => {
    const b = e.target.closest("#copiarChave"); if (!b) return;
    let k = String(D.cfg.chave_pix).trim();
    if (["telefone", "cpf", "cnpj"].includes(D.cfg.pix_tipo)) k = k.replace(/\D/g, "");
    const ok = await copiarTexto(k);
    b.textContent = ok ? "✅ Copiada!" : "Copie a chave acima";
    setTimeout(() => b.textContent = "📋 Copiar", 2500);
  });

  function escolha(grupo, cb) {
    $(grupo).addEventListener("click", e => {
      const b = e.target.closest(".opcao"); if (!b) return;
      $(grupo).querySelectorAll(".opcao").forEach(o => o.classList.toggle("marcada", o === b));
      cb(b.dataset.valor); atualizarResumo();
    });
  }
  escolha("opTipo", v => tipo = v);
  escolha("opPagamento", v => pagamento = v);
  escolha("opCartao", v => tipoCartao = v);
  const pagamentoFinal = () => pagamento === "Cartão" ? "Cartão de " + tipoCartao : pagamento;

  $("aplicarCupom").onclick = async () => {
    const codigo = $("cupom").value.trim().toUpperCase();
    const msg = $("msgCupom");
    if (!codigo) { cupomAtual = null; msg.textContent = ""; atualizarResumo(); return; }
    if (!banco) return;
    $("aplicarCupom").disabled = true;
    const { data, error } = await banco.rpc("validar_cupom", { p_codigo: codigo });
    $("aplicarCupom").disabled = false;
    if (error || data === null || data === undefined) {
      cupomAtual = null; msg.style.color = "#ff8a8d"; msg.textContent = "Cupom inválido ou vencido.";
    } else {
      cupomAtual = { codigo, pct: Number(data) }; msg.style.color = "#8fe3a9";
      msg.textContent = `Cupom aplicado: ${String(data).replace(".", ",")}% de desconto!`;
    }
    atualizarResumo();
  };

  function montarMensagem(p, c, numero) {
    let t = `*Pedido ${D.cfg.nome}*${numero ? " #" + numero : ""}\n\n`;
    p.itensTexto.forEach(i => {
      t += `${i.qtd}x ${i.nome} — ${dinheiro(i.preco * i.qtd)}\n`;
      if (i.sem.length) t += `   SEM: ${i.sem.join(", ")}\n`;
      if (i.add.length) t += `   EXTRA: ${textoAdd(i.add)}\n`;
      if (i.obs) t += `   _Obs.: ${i.obs}_\n`;
    });
    t += `\nSubtotal: ${dinheiro(c.sub)}\n`;
    if (c.descCupom) t += `Cupom ${p.cupom}: − ${dinheiro(c.descCupom)}\n`;
    if (c.descFid) t += `Cartão fidelidade: − ${dinheiro(c.descFid)}\n`;
    if (c.descPix) t += `Desconto Pix: − ${dinheiro(c.descPix)}\n`;
    if (p.tipo === "entrega") t += `Entrega: ${entregaGratisAgora(D.cfg) ? "GRÁTIS" : c.taxa > 0 ? dinheiro(c.taxa) : "a combinar"}\n`;
    t += `*Total: ${dinheiro(c.total)}*\n\n`;
    t += `Nome: ${p.cliente_nome}\nWhatsApp: ${p.telefone}\n`;
    t += p.tipo === "entrega" ? `Entregar em: ${p.endereco} — ${p.bairroNome}${p.referencia ? " (" + p.referencia + ")" : ""}\n` : p.tipo === "mesa" ? `Mesa ${p.mesa}\n` : `Vou retirar na loja\n`;
    t += `Pagamento: ${p.pagamento}${p.troco_para ? " (troco para " + dinheiro(p.troco_para) + ")" : ""}${p.pagamento.startsWith("Cartão") && p.tipo === "entrega" ? " — levar maquininha" : ""}\n`;
    if (p.observacao) t += `Obs.: ${p.observacao}\n`;
    return t;
  }

  const ERROS = {
    LOJA_FECHADA: "A loja acabou de fechar. Tente de novo mais tarde.",
    FORA_DO_HORARIO: "Estamos fora do horário de funcionamento agora. Tente de novo quando abrirmos.",
    CUPOM_INVALIDO: "O cupom não vale mais. Apague o cupom e tente de novo.",
    ITEM_INDISPONIVEL: "Um item da sua sacola não está mais disponível. Recarregue a página.",
    BAIRRO_INVALIDO: "Confira o bairro, por favor.",
    DADOS_INVALIDOS: "Confira seus dados (nome, WhatsApp e endereço).",
    MESA_INVALIDA: "Esse QR Code da mesa não está valendo. Chame o atendente, por favor.",
    MUITOS_PEDIDOS: "Recebemos vários pedidos seguidos deste número. Aguarde alguns minutos ou fale com a loja pelo WhatsApp."
  };

  $("fazerPedido").onclick = async () => {
    const erro = $("erroPedido"); erro.textContent = "";
    const v = k => $(k).value.trim();
    if (!lojaAbertaAgora()) return erro.textContent = "A loja está fechada agora.";
    if (!MESA && v("nome").length < 2) return erro.textContent = "Escreva seu nome.";
    if (!MESA && v("telefone").replace(/\D/g, "").length < 10) return erro.textContent = "Escreva seu WhatsApp com DDD.";
    if (tipo === "entrega") {
      if (v("rua").length < 3) return erro.textContent = "Escreva a rua para entrega.";
      if (!v("numero")) return erro.textContent = "Escreva o número da casa (ou \"s/n\").";
      if (v("bairro").length < 2) return erro.textContent = "Escreva o bairro para entrega.";
    }
    if (!pagamento) return erro.textContent = "Escolha a forma de pagamento.";
    if (pagamento === "Cartão" && !tipoCartao) return erro.textContent = "Escolha se o cartão é de crédito ou débito.";
    const c = contas();
    const troco = parseFloat(v("troco").replace(",", ".")) || null;
    if (pagamento === "Dinheiro" && troco && troco < c.total) return erro.textContent = "O valor do troco precisa ser maior que o total.";

    const entrega = tipo === "entrega";
    const pedido = {
      cliente_nome: v("nome"), telefone: MESA ? "" : v("telefone"), tipo, site: ($("site") ? $("site").value : ""),
      mesa: MESA ? MESA.n : null, mesa_token: MESA ? MESA.t : null,
      endereco: entrega ? v("rua") + ", " + v("numero") : null,
      bairro_id: null,
      bairro: entrega ? v("bairro") : null,
      referencia: entrega ? v("referencia") : null,
      pagamento: pagamentoFinal(), troco_para: pagamento === "Dinheiro" ? troco : null,
      cupom: cupomAtual ? cupomAtual.codigo : null,
      observacao: v("obsGeral"),
      itens: sacola.map(l => ({ tipo: l.tipo, id: l.id, qtd: l.qtd, obs: l.obs, sem: l.sem, add: l.add.map(a => ({ id: a.id, qtd: a.qtd })), tam: l.tam || "", cor: l.cor || "" }))
    };
    const extra = {
      bairroNome: v("bairro"),
      itensTexto: sacola.map(l => ({ nome: itemDaLinha(l).nome, preco: precoUnit(l), qtd: l.qtd, obs: l.obs, sem: l.sem, add: l.add }))
    };
    if (!MESA) guardar("cliente", { nome: pedido.cliente_nome, telefone: pedido.telefone, rua: v("rua"), numero: v("numero"), bairro: v("bairro"), referencia: v("referencia") });

    const botao = $("fazerPedido");
    botao.disabled = true; botao.textContent = "Enviando...";
    const mensagem = montarMensagem(Object.assign({}, pedido, extra), c);

    // Sem Supabase configurado: o pedido vai pelo WhatsApp
    if (!banco) {
      botao.disabled = false; botao.textContent = "Fazer pedido";
      $("areaFinalizar").classList.add("escondido");
      $("itensSacola").innerHTML = `<div class="vazio">
          <p style="font-size:40px">✅</p>
          <p><strong>Falta só um toque!</strong><br>Envie o pedido para a loja pelo WhatsApp:</p>
          <a class="btn-whats" id="enviarWhats" target="_blank" href="${linkWhats(mensagem, D.cfg.whatsapp)}">Enviar pedido no WhatsApp</a>
        </div>${pagamento === "Pix" ? caixaPix(D.cfg, c.total, "PEDIDO") : ""}`;
      $("enviarWhats").onclick = () => { sacola = []; guardar("sacola", sacola); };
      return;
    }

    // chave do envio: se a internet cair e o cliente tocar de novo, o banco devolve o mesmo pedido (não duplica)
    const marca = JSON.stringify(pedido);
    let envio = ler("envio_pedido", null);
    if (!envio || envio.marca !== marca) { envio = { marca, chave: (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)) }; guardar("envio_pedido", envio); }
    pedido.chave = envio.chave;
    const { data, error } = await banco.rpc("criar_pedido", { p: pedido });
    if (!error && data && data.length) guardar("envio_pedido", null);
    if (error || !data || !data.length) {
      if (error && /fetch|network|Failed|Load failed/i.test(error.message || "")) {
        botao.disabled = false; botao.textContent = "Tentar de novo";
        erro.textContent = "📶 A internet falhou. Toque em \"Tentar de novo\" — o pedido não vai sair repetido.";
        return;
      }
      botao.disabled = false; botao.textContent = "Fazer pedido";
      const m = error ? error.message || "" : "";
      const cod = Object.keys(ERROS).find(k => m.includes(k));
      if (m.includes("SEM_ESTOQUE")) {
        erro.textContent = "Acabou o estoque de: " + m.split("SEM_ESTOQUE:")[1] + ". Diminua a quantidade ou escolha outro item.";
      } else if (cod) {
        erro.textContent = ERROS[cod];
      } else {
        erro.innerHTML = `Não conseguimos enviar. <a href="${linkWhats(mensagem, D.cfg.whatsapp)}" target="_blank">Clique aqui para pedir pelo WhatsApp</a>.`;
      }
      return;
    }
    const { pedido_id, pedido_numero, pedido_total } = data[0];
    if (MESA) { MESA.pediu = true; guardar("mesa", MESA); }   // para sair da mesa quando a conta for fechada

    // o aviso no celular da loja (app ntfy) agora é enviado pelo próprio banco, sem expor o código

    // guarda a mensagem do pedido neste celular, para o botão "Enviar também no WhatsApp"
    guardar("msg_" + pedido_id, montarMensagem(Object.assign({}, pedido, extra), Object.assign({}, c, { total: Number(pedido_total) }), pedido_numero));
    const meus = ler("meus_pedidos", []);
    meus.unshift({ id: pedido_id, numero: pedido_numero, data: new Date().toISOString(), total: pedido_total });
    guardar("meus_pedidos", meus.slice(0, 20));
    sacola = []; guardar("sacola", sacola);
    location.href = "pedido.html?id=" + pedido_id;
  };

  (async () => {
    try { await prepararDados(); }
    catch (e) { $("itensSacola").innerHTML = `<p class="vazio">Não conseguimos carregar. Confira a internet e recarregue a página.</p>`; return; }
    const d = ler("cliente", {});
    ["nome", "telefone", "rua", "numero", "bairro", "referencia"].forEach(k => { if (d[k] && !$(k).value) $(k).value = d[k]; });
    setTimeout(conferirFidelidade, 300);   // cartão fidelidade do WhatsApp que já estava salvo
    $("blocoCupom").classList.toggle("escondido", !D.online || !!MESA);
    if (MESA) {
      // pedido na mesa: sem entrega, sem telefone e paga tudo no final
      ["blocoTipo", "camposEntrega", "blocoTelefone", "blocoPagamento"].forEach(id => $(id).classList.add("escondido"));
      $("rotuloNome").textContent = "Seu nome (opcional)";
      $("avisoMesa").classList.remove("escondido");
      $("avisoMesa").innerHTML = `🍽️ Pedido da <strong>Mesa ${esc(MESA.n)}</strong>`;
      $("fazerPedido").textContent = "Enviar pedido";
      $("obsGeral").placeholder = "Algum recado para a loja? (opcional)";
      montarFaixaMesa();
    }
    montarRodape();
    if ($("marcaMini")) $("marcaMini").textContent = D.cfg.nome;
    document.title = "Sua sacola | " + D.cfg.nome;
    desenharSacola();
    mostrarLoja();
    vigiarLoja(mostrarLoja);
    setInterval(atualizarResumo, 60000);   // a entrega grátis pode acabar
  })();
}
