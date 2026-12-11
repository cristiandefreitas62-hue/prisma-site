/* Painel da loja (sistema Prisma) */
let minhasLojas = [], lojaInfo = null;
const $ = id => document.getElementById(id);
let secaoAtual = "pedidos", pedidos = [], vistos = null, timer = null, timerRecados = null;
let produtos = [], adicionais = [], cfg = {}, combos = [], itensCombo = [], editandoCombo = null;

/* ---------- Ajudantes ---------- */
function num(v) { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return isNaN(n) ? NaN : n; }
function inteiroOuNulo(v) { const t = String(v ?? "").trim(); if (!t) return null; const n = parseInt(t, 10); return isNaN(n) ? NaN : n; }
let toastTimer;
function aviso(msg, ruim) {
  const t = $("toast"); t.textContent = msg; t.classList.toggle("ruim", !!ruim); t.classList.remove("escondido");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("escondido"), 2600);
}
function deuErro(error) { if (error) { console.error(error); aviso("Não deu certo. Confira a internet e tente de novo.", true); return true; } return false; }
function confirmar(msg) { try { return window.confirm(msg); } catch (e) { return true; } }
function dataHora(d) { return new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
function hora(d) { return new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function textoAdd(add) { return (add || []).map(a => (a.qtd > 1 ? a.qtd + "x " : "") + a.nome).join(", "); }

/* ---------- Som de pedido novo (campainha "ding-dong") ---------- */
let audio;
let somLigado = ler("som", true);
let jaTocou = new Set();          // pedidos que já tocaram a campainha
let novosPendentes = [];          // pedidos em "Novos"
function contextoSom() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  if (audio.state === "suspended") audio.resume().catch(() => {});
  return audio;
}
function nota(ctx, freq, inicio, dur, vol) {
  // sino: som principal + harmônicos, com batida forte e fim suave
  [[1, 1], [2.01, 0.35], [3.02, 0.15]].forEach(([mult, peso]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.value = freq * mult;
    o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.exponentialRampToValueAtTime(vol * peso, inicio + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + dur);
    o.start(inicio); o.stop(inicio + dur + 0.05);
  });
}
function tocar() {
  const ctx = contextoSom(); if (!ctx) return;
  const t = ctx.currentTime + 0.05;
  nota(ctx, 1318.5, t, 0.9, 0.55);        // ding (Mi)
  nota(ctx, 1046.5, t + 0.45, 1.3, 0.55); // dong (Dó)
  nota(ctx, 1318.5, t + 1.6, 0.9, 0.45);  // ding
  nota(ctx, 1046.5, t + 2.05, 1.3, 0.45); // dong
}
function mostrarBotaoSom() {
  $("somLiga").textContent = somLigado ? "🔔 Som ligado" : "🔕 Som desligado";
  $("somLiga").classList.toggle("som-off", !somLigado);
}
$("somLiga").onclick = () => { somLigado = !somLigado; guardar("som", somLigado); mostrarBotaoSom(); if (somLigado) tocar(); };
// o navegador só deixa tocar som depois de um toque na tela
function conferirSomLiberado() {
  const preso = somLigado && (!audio || audio.state !== "running");
  $("avisoSom").classList.toggle("escondido", !preso);
}
document.addEventListener("pointerdown", () => { contextoSom(); setTimeout(conferirSomLiberado, 300); });
$("avisoSom").onclick = () => { tocar(); setTimeout(conferirSomLiberado, 300); };

// cada pedido novo toca a campainha 2 vezes ("ding-dong, ding-dong") e o som desliga sozinho
function atualizarAlarme() {
  const chegaram = novosPendentes.filter(id => !jaTocou.has(id));
  chegaram.forEach(id => jaTocou.add(id));
  if (chegaram.length && somLigado) { tocar(); setTimeout(conferirSomLiberado, 400); }
  $("faixaAlarme").classList.toggle("escondido", !novosPendentes.length);
  $("qtdNovosFaixa").textContent = novosPendentes.length === 1 ? "1 pedido novo esperando" : novosPendentes.length + " pedidos novos esperando";
}
$("verNovos").onclick = () => { document.querySelector('#menu [data-sec="pedidos"]').click(); };

/* ---------- Login ---------- */
let modoNovaSenha = /type=recovery/.test(location.hash);
async function iniciar() {
  if (!banco) { $("semConfig").classList.remove("escondido"); return; }
  banco.auth.onAuthStateChange(ev => { if (ev === "PASSWORD_RECOVERY") { modoNovaSenha = true; mostrarNovaSenha(); } });
  // "Continuar conectada" desmarcado: quando o navegador é fechado e aberto de novo, pede a senha outra vez
  try {
    if (localStorage.getItem("prisma_sair_ao_fechar") === "1" && !sessionStorage.getItem("prisma_sessao_aberta")) {
      await banco.auth.signOut({ scope: "local" });
    }
  } catch (e) {}
  const { data } = await banco.auth.getSession();
  if (modoNovaSenha) { mostrarNovaSenha(); return; }
  if (data.session) entrarPainel(); else $("telaLogin").classList.remove("escondido");
}
$("entrar").onclick = async () => {
  $("erroLogin").textContent = "";
  if (modoLogin === "esqueci") {
    const email = $("email").value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return $("erroLogin").textContent = "Escreva o seu e-mail.";
    const espera = esperaEmail(); if (espera) return $("erroLogin").textContent = espera;
    $("entrar").disabled = true;
    await banco.auth.resetPasswordForEmail(email, { redirectTo: linkVolta() });
    guardar("ultimo_email_enviado", Date.now());
    $("entrar").disabled = false;
    okLogin("✅ Se esse e-mail tiver acesso, chegou um link para criar a nova senha. Olhe também a caixa de spam.");
    return;
  }
  // limite de tentativas: depois de 5 erros, espera um pouco (o Supabase também limita no servidor)
  const bloq = JSON.parse(localStorage.getItem("prisma_login_bloq") || '{"n":0,"ate":0}');
  if (Date.now() < bloq.ate) {
    const s = Math.ceil((bloq.ate - Date.now()) / 1000);
    return $("erroLogin").textContent = `Muitas tentativas. Espere ${s > 60 ? Math.ceil(s / 60) + " minuto(s)" : s + " segundos"} e tente de novo.`;
  }
  const email = $("email").value.trim().toLowerCase(), senha = $("senha").value;
  if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(email) || !senha || senha.length > 128) return $("erroLogin").textContent = "Confira o e-mail e a senha.";
  $("entrar").disabled = true;
  const { error } = await banco.auth.signInWithPassword({ email, password: senha });
  $("entrar").disabled = false;
  if (error) {
    bloq.n++;
    if (bloq.n >= 5) { bloq.ate = Date.now() + Math.min(15, 2 ** (bloq.n - 5)) * 60000; }
    localStorage.setItem("prisma_login_bloq", JSON.stringify(bloq));
    $("erroLogin").textContent = /rate|too many/i.test(error.message) ? "Muitas tentativas. Espere alguns minutos." : "E-mail ou senha incorretos.";
    return;
  }
  localStorage.removeItem("prisma_login_bloq");
  try {
    localStorage.setItem("prisma_ultimo_email", email);
    localStorage.setItem("prisma_sair_ao_fechar", $("lembrar").checked ? "0" : "1");
    sessionStorage.setItem("prisma_sessao_aberta", "1");
  } catch (e) {}
  tocar(); // libera o som no navegador
  entrarPainel();
};
// o login fica num formulário: assim o navegador oferece "Salvar senha" e preenche sozinho da próxima vez
$("formLogin").addEventListener("submit", e => e.preventDefault());
$("formLogin").addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.target.tagName === "BUTTON") return;
  e.preventDefault();
  ($("criarSenha").classList.contains("escondido") ? $("entrar") : $("criarSenha")).click();
});
// lembra o último e-mail usado neste aparelho
try { const ult = localStorage.getItem("prisma_ultimo_email"); if (ult && !$("email").value) $("email").value = ult; } catch (e) {}


/* ---------- Primeiro acesso, esqueci a senha e nova senha ---------- */
let modoLogin = "entrar";
function trocarModo(m) {
  modoLogin = m;
  $("erroLogin").textContent = ""; $("okLogin").classList.add("escondido");
  $("campoConfirma").classList.toggle("escondido", m !== "primeiro");
  $("senha").closest(".cartao").querySelector('label[for="senha"]').classList.toggle("escondido", m === "esqueci");
  $("senha").classList.toggle("escondido", m === "esqueci");
  $("entrar").classList.toggle("escondido", m === "primeiro");
  $("entrar").textContent = m === "esqueci" ? "Mandar link para criar nova senha" : "Entrar";
  $("criarSenha").classList.toggle("escondido", m !== "primeiro");
  $("modoPrimeiro").classList.toggle("escondido", m !== "entrar");
  $("modoEsqueci").classList.toggle("escondido", m !== "entrar");
  $("modoEntrar").classList.toggle("escondido", m === "entrar");
  document.querySelector("#telaLogin h2").textContent = m === "primeiro" ? "Primeiro acesso" : m === "esqueci" ? "Esqueci a senha" : "Entrar";
}
$("modoPrimeiro").onclick = () => trocarModo("primeiro");
$("modoEsqueci").onclick = () => trocarModo("esqueci");
$("modoEntrar").onclick = () => trocarModo("entrar");
const linkVolta = () => location.origin + "/admin";
const okLogin = t => { $("okLogin").textContent = t; $("okLogin").classList.remove("escondido"); };

$("criarSenha").onclick = async () => {
  const email = $("email").value.trim().toLowerCase(), s1 = $("senha").value, s2 = $("senha2").value;
  $("erroLogin").textContent = "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return $("erroLogin").textContent = "Escreva o seu e-mail.";
  if (s1.length < 6) return $("erroLogin").textContent = "A senha precisa ter pelo menos 6 letras ou números.";
  if (s1 !== s2) return $("erroLogin").textContent = "As duas senhas estão diferentes.";
  $("criarSenha").disabled = true;
  try {
    const lib = await banco.rpc("email_liberado", { p_email: email });
    if (!lib.data) { $("erroLogin").textContent = "Esse e-mail ainda não foi liberado. Fale com a Prisma."; return; }
    const espera = esperaEmail(); if (espera) return $("erroLogin").textContent = espera;
    guardar("ultimo_email_enviado", Date.now());
    const { data, error } = await banco.auth.signUp({ email, password: s1, options: { emailRedirectTo: linkVolta() } });
    if (error) {
      $("erroLogin").textContent = /registered|exists/i.test(error.message) ? "Esse e-mail já tem senha. Use \"Entrar\" ou \"Esqueci a senha\"." : "Não deu certo. Tente de novo em alguns minutos.";
      return;
    }
    if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
      $("erroLogin").textContent = "Esse e-mail já tem senha. Use \"Entrar\" ou \"Esqueci a senha\"."; return;
    }
    if (data.session) { entrarPainel(); return; }
    okLogin("✅ Pronto! Enviamos um e-mail para " + email + ". Abra o e-mail e toque no link para confirmar. Depois é só entrar.");
  } finally { $("criarSenha").disabled = false; }
};

function mostrarNovaSenha() {
  ["telaLogin", "telaPainel"].forEach(id => $(id).classList.add("escondido"));
  $("telaNovaSenha").classList.remove("escondido");
}
$("salvarNovaSenha").onclick = async () => {
  const s1 = $("novaSenha").value, s2 = $("novaSenha2").value;
  $("erroNovaSenha").textContent = "";
  if (s1.length < 6) return $("erroNovaSenha").textContent = "A senha precisa ter pelo menos 6 letras ou números.";
  if (s1 !== s2) return $("erroNovaSenha").textContent = "As duas senhas estão diferentes.";
  $("salvarNovaSenha").disabled = true;
  const { error } = await banco.auth.updateUser({ password: s1 });
  if (!error) await banco.auth.signOut({ scope: "others" }).catch(() => {});   // senha nova: os outros aparelhos saem
  $("salvarNovaSenha").disabled = false;
  if (error) return $("erroNovaSenha").textContent = "O link venceu. Peça outro em \"Esqueci a senha\".";
  history.replaceState(null, "", location.pathname + location.search);
  modoNovaSenha = false;
  $("telaNovaSenha").classList.add("escondido");
  aviso("Senha nova salva ✅");
  entrarPainel();
};
$("sair").onclick = async () => { sessionStorage.removeItem("prisma_na_loja"); await banco.auth.signOut(); location.href = "admin.html"; };

async function entrarPainel() {
  // administradora da Prisma: vai para o painel dela (a não ser que tenha aberto o painel de uma loja)
  const { data: souPrisma } = await banco.rpc("eh_prisma");
  const pediuLoja = new URLSearchParams(location.search).has("loja") || sessionStorage.getItem("prisma_na_loja") === "1";
  if (souPrisma && !pediuLoja) { location.href = "prisma.html"; return; }
  if (souPrisma) sessionStorage.setItem("prisma_na_loja", "1");
  ehContaPrisma = !!souPrisma;
  // lojas que este e-mail pode usar
  const { data: lista } = await banco.from("lojas").select("*").order("nome");
  minhasLojas = lista || [];
  if (!minhasLojas.length) {
    await banco.auth.signOut();
    $("telaLogin").classList.remove("escondido");
    $("erroLogin").textContent = "Este e-mail ainda não tem acesso a nenhuma loja. Fale com a Prisma.";
    return;
  }
  lojaInfo = minhasLojas.find(l => l.slug === LOJA);
  if (!lojaInfo) { trocarLoja(minhasLojas[0].slug); location.href = "admin.html?loja=" + minhasLojas[0].slug; return; }   // abre a primeira loja
  const { data: ok } = await banco.rpc("is_admin");
  if (!ok) {
    await banco.auth.signOut();
    $("telaLogin").classList.remove("escondido");
    $("erroLogin").textContent = "Este e-mail não tem acesso ao painel desta loja.";
    return;
  }
  $("nomeLojaPainel").textContent = lojaInfo.nome;
  document.body.classList.toggle("modelo-catalogo", lojaInfo.modelo === "catalogo");
  trocarPalavraCombo(document.querySelector('#menu [data-sec="combos"]')); trocarPalavraCombo($("sec-combos")); ajustarVendaLoja();
  document.title = "Painel | " + lojaInfo.nome;
  if (minhasLojas.length > 1) {
    const sel = $("selLoja");
    sel.innerHTML = minhasLojas.map(l => `<option value="${esc(l.slug)}" ${l.slug === LOJA ? "selected" : ""}>${esc(l.nome)}</option>`).join("");
    sel.classList.remove("escondido");
    sel.onchange = () => { trocarLoja(sel.value); location.href = "admin.html?loja=" + sel.value; };
  }
  $("telaLogin").classList.add("escondido");
  $("telaPainel").classList.remove("escondido");
  await carregarConfig();
  carregarPedidos();
  carregarCardapio();
  carregarEstoque();
  clearInterval(timer); timer = setInterval(carregarPedidos, 10000);
  mostrarMensalidade();
  banco.rpc("registrar_acesso").then(() => {}, () => {});   // avisa a Prisma que a loja entrou
  mostrarAvisosPrisma();
  if (!ehContaPrisma) pedirTermos();   // termo de uso: a dona aceita no primeiro acesso
  clearInterval(timerRecados); timerRecados = setInterval(mostrarAvisosPrisma, 60000);   // recado novo aparece sozinho (confere a cada 1 minuto)
  carregarDespesas(true);
  mostrarBotaoSom(); setTimeout(conferirSomLiberado, 500);
}

/* ---------- Menu ---------- */
$("menu").addEventListener("click", e => {
  const b = e.target.closest("button[data-sec]"); if (!b) return;
  secaoAtual = b.dataset.sec;
  document.querySelectorAll("#menu button[data-sec]").forEach(x => x.classList.toggle("ativa", x === b));
  document.querySelectorAll(".sec").forEach(s => s.classList.toggle("escondido", s.id !== "sec-" + secaoAtual));
  if (secaoAtual === "pedidos") { carregarPedidos(); document.title = "Painel | " + (lojaInfo ? lojaInfo.nome : "Prisma"); }
  if (secaoAtual === "relatorios") { gerarRelatorio(); carregarPrazo(); }
  if (secaoAtual === "mesa") abrirMesa();
  if (secaoAtual === "caixa") { carregarCaixa(); carregarContas(); carregarPrazo(); }
  if (secaoAtual === "cardapio") carregarCardapio();
  if (secaoAtual === "clientes") carregarClientes();
  if (secaoAtual === "orcamentos") carregarOrcamentos();
  if (secaoAtual === "estoque") carregarEstoque();
  if (secaoAtual === "promocoes") carregarPromocoes();
  if (secaoAtual === "combos") carregarCombos();
  if (secaoAtual === "config") carregarConfig();
  if (secaoAtual === "inicio") carregarResumo();
  if (secaoAtual === "despesas") carregarDespesas();
  window.scrollTo(0, 0);
});

/* ---------- Config (loja aberta, numeração, bairros, dados da loja) ---------- */
const DIAS = [["seg", "Segunda"], ["ter", "Terça"], ["qua", "Quarta"], ["qui", "Quinta"], ["sex", "Sexta"], ["sab", "Sábado"], ["dom", "Domingo"]];

function telBanco(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d;
}

async function carregarConfig() {
  const { data } = await banco.from("config").select("*").eq("id", 1).maybeSingle();
  cfg = data || {};
  // o código do aviso no celular fica numa área que só a loja vê
  const pv = await banco.from("config_privada").select("ntfy_topico").maybeSingle();
  if (!pv.error) cfg.ntfy_topico = pv.data ? pv.data.ntfy_topico || "" : "";
  $("chaveLoja").checked = cfg.aberta !== false;
  $("textoLoja").textContent = $("chaveLoja").checked ? "Loja aberta" : "Loja fechada";
  $("descPix").value = String(cfg.desconto_pix ?? 0).replace(".", ",");
  if (secaoAtual === "config") preencherConfig();
}

function preencherConfig() {
  $("cfProximo").textContent = "Nº " + String(cfg.proximo_numero || 1).padStart(2, "0");
  $("taxaUnica").value = Number(cfg.taxa_unica || 0).toFixed(2).replace(".", ",");
  $("cfWhats").value = telVisivel(cfg.whatsapp);
  $("cfWhats2").value = telVisivel(cfg.whatsapp2);
  $("cfPix").value = cfg.chave_pix || "";
  $("cfPixTipo").value = cfg.pix_tipo || "telefone";
  $("cfPixNome").value = cfg.pix_nome || "";
  $("cfPixCidade").value = cfg.pix_cidade || "";
  $("cfFrase").value = cfg.frase || "";
  $("cfEndereco").value = cfg.endereco || "";
  $("cfHorario").value = cfg.horario || "";
  $("cfInsta").value = cfg.instagram || "";
  $("cfAlerta").value = cfg.alerta_minutos ?? 30;
  $("cfFidMeta").value = cfg.fidelidade_meta || 0; $("cfFidPct").value = cfg.fidelidade_pct || 0;
  const h = cfg.horarios || {};
  $("cfHorarios").innerHTML = DIAS.map(([k, nome]) => {
    const d = h[k] || { aberto: false, abre: "18:00", fecha: "23:30" };
    return `<div class="dia ${d.aberto ? "" : "fechado"}" data-dia="${k}">
      <label class="check"><input type="checkbox" data-c="aberto" ${d.aberto ? "checked" : ""}> ${nome}</label>
      <input class="campo" type="time" data-c="abre" value="${esc(d.abre || "18:00")}">
      <span class="as">às</span>
      <input class="campo" type="time" data-c="fecha" value="${esc(d.fecha || "23:30")}">
    </div>`;
  }).join("");
}
$("cfHorarios").addEventListener("change", e => {
  if (e.target.dataset.c === "aberto") e.target.closest(".dia").classList.toggle("fechado", !e.target.checked);
});

// guarda o código do aviso no celular na área privada da loja
// (se o banco ainda não foi atualizado, guarda do jeito antigo)
async function salvarTopico(t) {
  const r = await banco.from("config_privada").upsert({ loja_id: cfg.loja_id, ntfy_topico: t }, { onConflict: "loja_id" });
  if (!r.error) { cfg.ntfy_topico = t; return {}; }
  return { ntfy_topico: t };
}
async function salvarConfig(campos, msg) {
  const { error } = await banco.from("config").update(campos).eq("id", 1);
  if (deuErro(error)) return false;
  Object.assign(cfg, campos); aviso(msg || "Salvo!"); return true;
}
$("chaveLoja").onchange = async e => {
  const aberta = e.target.checked;
  if (!(await salvarConfig({ aberta }, aberta ? "Loja aberta para pedidos" : "Loja fechada"))) { e.target.checked = !aberta; return; }
  $("textoLoja").textContent = aberta ? "Loja aberta" : "Loja fechada";
};

$("cfSalvar").onclick = async () => {
  const whatsapp = telBanco($("cfWhats").value), whatsapp2 = telBanco($("cfWhats2").value);
  if (whatsapp.length < 12) return aviso("Confira o WhatsApp principal, com DDD. Ex.: (16) 99153-0000", true);
  if (whatsapp2 && whatsapp2.length < 12) return aviso("Confira o WhatsApp 2, com DDD.", true);
  const horarios = {};
  for (const linha of document.querySelectorAll("#cfHorarios .dia")) {
    const g = c => linha.querySelector(`[data-c="${c}"]`);
    const d = { aberto: g("aberto").checked, abre: g("abre").value || "18:00", fecha: g("fecha").value || "23:30" };
    if (d.aberto && d.abre === d.fecha) return aviso("Num dos dias o horário de abrir e fechar está igual.", true);
    horarios[linha.dataset.dia] = d;
  }
  let insta = $("cfInsta").value.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "").replace(/^@/, "");
  const b = $("cfSalvar"); b.disabled = true;
  await salvarConfig({
    whatsapp, whatsapp2, chave_pix: $("cfPix").value.trim(), pix_tipo: $("cfPixTipo").value,
    pix_nome: $("cfPixNome").value.trim(), pix_cidade: $("cfPixCidade").value.trim(),
    frase: $("cfFrase").value.trim(), endereco: $("cfEndereco").value.trim(),
    horarios, horario: $("cfHorario").value.trim(), instagram: insta ? "@" + insta : "",
    ...("alerta_minutos" in cfg ? { alerta_minutos: Math.max(0, Math.min(600, parseInt($("cfAlerta").value, 10) || 0)) } : {}),
    ...("fidelidade_meta" in cfg ? (() => { const m = Math.max(0, Math.min(100, parseInt($("cfFidMeta").value, 10) || 0)), p = Math.max(0, Math.min(90, parseInt($("cfFidPct").value, 10) || 0));
      return { fidelidade_meta: m >= 2 && p > 0 ? m : 0, fidelidade_pct: m >= 2 && p > 0 ? p : 0 }; })() : {})
  }, "Dados da loja salvos!");
  b.disabled = false;
  preencherConfig();
};

$("cfRecomecar").onclick = async () => {
  const { count, error } = await banco.from("pedidos").select("id", { count: "exact", head: true });
  if (deuErro(error)) return;
  if (count > 0) return aviso(`Ainda tem ${count} pedido(s) na lista. Cancele e exclua todos na aba 📋 Pedidos antes.`, true);
  if (!confirmar("Recomeçar a numeração? O próximo pedido será o Nº 01.")) return;
  const r = await banco.rpc("recomecar_numeracao");
  if (r.error && /TEM_PEDIDOS/.test(r.error.message)) return aviso("Ainda tem pedidos na lista. Exclua todos antes.", true);
  if (deuErro(r.error)) return;
  cfg.proximo_numero = 1; preencherConfig(); aviso("Pronto! O próximo pedido será o Nº 01.");
};

/* Taxa de entrega: um valor só para a cidade */
$("salvarTaxaUnica").onclick = async () => {
  const v = num($("taxaUnica").value || "0");
  if (isNaN(v) || v < 0) return aviso("Valor inválido.", true);
  if (await salvarConfig({ taxa_unica: v, taxa_modo: "unica" }, v > 0 ? `Taxa de entrega: ${dinheiro(v)}` : "Taxa de entrega: a combinar"))
    $("taxaUnica").value = v.toFixed(2).replace(".", ",");
};

/* =========================================================
   PEDIDOS
   ========================================================= */
async function carregarPedidos() {
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data, error } = await banco.from("pedidos").select("*")
    .or(`status.in.(novo,andamento),criado_em.gte."${desde}"`)
    .order("criado_em", { ascending: true }).limit(300);
  if (error) { if (/JWT|auth/i.test(error.message)) location.reload(); return; }
  pedidos = data;
  const novos = pedidos.filter(p => p.status === "novo");
  const ids = new Set(novos.map(p => p.id));
  const chegaram = vistos ? [...ids].filter(i => !vistos.has(i)) : [];
  if (chegaram.length && (document.hidden || secaoAtual !== "pedidos")) document.title = "🔔 Pedido novo! | " + (lojaInfo ? lojaInfo.nome : "Prisma");
  vistos = ids;
  novosPendentes = [...ids];
  atualizarAlarme();
  $("nNovos").textContent = novos.length;
  $("nNovos").classList.toggle("escondido", !novos.length);
  $("horaAtualizacao").textContent = "última: " + hora(new Date());
  desenharPedidos(new Set(chegaram));
  if (secaoAtual === "caixa") carregarContas();
}

// "Mesa 5" quando é número; senão o próprio texto (ex.: "Balcão · João")
const nomeMesa = m => /^\d+$/.test(String(m || "").trim()) ? "Mesa " + String(m).trim() : String(m || "Balcão");

/* ---------- Comanda para impressora térmica de 58 mm ----------
   Imprime só a comanda (num quadro escondido), do tamanho do papel,
   para a impressora não puxar papel em branco. */
function imprimirComanda(p) {
  const L = "<div class='lin'></div>";
  const quando = new Date(p.criado_em || Date.now()).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const itens = (p.itens || []).map(i => `
    <div class="it"><b>${i.qtd}x ${i.codigo ? "[" + esc(i.codigo) + "] " : ""}${esc(i.nome)}</b><span>${dinheiro(i.preco * i.qtd)}</span></div>
    ${(i.sem || []).length ? `<div class="sub">SEM: ${esc(i.sem.join(", "))}</div>` : ""}
    ${(i.add || []).length ? `<div class="sub">+ ${esc(i.add.map(a => (a.qtd > 1 ? a.qtd + "x " : "") + a.nome).join(", "))}</div>` : ""}
    ${i.obs ? `<div class="sub">OBS: ${esc(i.obs)}</div>` : ""}`).join("");
  const linha = (a, b) => `<div class="it"><span>${a}</span><span>${b}</span></div>`;
  const entrega = p.tipo === "entrega";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pedido ${p.numero}</title><style>
    @page{size:58mm auto;margin:0}
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:58mm;background:#fff;color:#000}
    body{padding:2mm 5mm 4mm;font:12px/1.3 Arial,Helvetica,sans-serif}
    .c{text-align:center}.g{font-size:16px;font-weight:900}.num{font-size:22px;font-weight:900}
    .lin{border-top:1px dashed #000;margin:4px 0}
    .it{display:flex;justify-content:space-between;gap:4px}.it span:last-child{white-space:nowrap}
    .sub{padding-left:8px;font-size:11px}.tot{font-size:15px;font-weight:900}
  </style></head><body>
    <div class="c g">${esc(String(cfg.nome || "").toUpperCase())}</div>
    <div class="c num">#${p.numero}</div>
    <div class="c">${quando} · <b>${entrega ? "ENTREGA" : p.tipo === "mesa" ? esc(nomeMesa(p.mesa)).toUpperCase() : "RETIRADA"}</b></div>${L}
    ${p.tipo === "mesa" ? `<div class="c num">${esc(nomeMesa(p.mesa)).toUpperCase()}</div>` : ""}
    <div><b>${esc(p.cliente_nome)}</b></div>${p.telefone ? `<div>${esc(p.telefone)}</div>` : ""}
    ${entrega ? `<div>${esc(p.endereco || "")}${p.bairro ? " - " + esc(p.bairro) : ""}</div>${p.referencia ? `<div>Ref.: ${esc(p.referencia)}</div>` : ""}` : ""}${L}
    ${itens}${L}
    ${linha("Subtotal", dinheiro(p.subtotal))}
    ${Number(p.desconto) > 0 ? linha("Desconto" + (p.cupom ? " (" + esc(p.cupom) + ")" : ""), "- " + dinheiro(p.desconto)) : ""}
    ${entrega ? linha("Entrega", Number(p.taxa) > 0 ? dinheiro(p.taxa) : Number(cfg.taxa_unica) > 0 ? "Grátis" : "a combinar") : ""}
    <div class="it tot"><span>TOTAL</span><span>${dinheiro(p.total)}</span></div>${L}
    <div>Pagamento: <b>${esc(p.pagamento)}</b>${String(p.pagamento).startsWith("Cartão") && entrega ? " (levar maquininha)" : ""}</div>
    ${p.troco_para ? `<div>Troco para: <b>${dinheiro(p.troco_para)}</b></div>` : ""}
    ${String(p.pagamento) === "Pix" ? `<div><b>${p.pago ? "PIX PAGO" : "AGUARDANDO PIX"}</b></div>` : ""}
    ${p.observacao ? `${L}<div>OBS: ${esc(p.observacao)}</div>` : ""}
    ${L}<div class="c">${esc(cfg.frase || "Obrigado pela preferência!")}</div>
  </body></html>`;
  let q = $("quadroImpressao");
  if (q) q.remove();
  q = document.createElement("iframe");
  q.id = "quadroImpressao";
  q.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(q);
  q.contentDocument.open(); q.contentDocument.write(html); q.contentDocument.close();
  setTimeout(() => {
    try {
      // altura do papel = altura da comanda (assim a impressora não puxa papel a mais)
      const d = q.contentDocument;
      const mm = Math.ceil(d.body.scrollHeight * 25.4 / 96) + 4;
      const st = d.createElement("style");
      st.textContent = `@page{size:58mm ${mm}mm;margin:0}`;
      d.head.appendChild(st);
      q.contentWindow.focus(); q.contentWindow.print();
    } catch (x) { aviso("Não consegui abrir a impressão.", true); }
  }, 250);
}

function mensagemCliente(p) {
  const nome = p.cliente_nome.split(" ")[0];
  const pix = String(p.pagamento) === "Pix" && p.status !== "cancelado" ? (p.pago ? " ✅ Pix concluído." : " ⏳ Aguardando o Pix.") : "";
  return mensagemBase(p, nome) + pix;
}
function mensagemBase(p, nome) {
  if (p.status === "novo") return `Olá, ${nome}! Recebemos seu pedido #${p.numero} na ${cfg.nome}. Total: ${dinheiro(p.total)}. Já já começamos! ✨`;
  if (p.status === "andamento") return `Olá, ${nome}! Seu pedido #${p.numero} está em andamento. ✨`;
  if (p.status === "finalizado") return p.tipo === "entrega"
    ? `Olá, ${nome}! Seu pedido #${p.numero} saiu para entrega! 🛵 Total: ${dinheiro(p.total)}${p.pagamento === "Dinheiro" && p.troco_para ? ` (troco para ${dinheiro(p.troco_para)})` : ""}.`
    : `Olá, ${nome}! Seu pedido #${p.numero} está pronto para retirar! 🏪`;
  return `Olá, ${nome}. Infelizmente seu pedido #${p.numero} foi cancelado. Qualquer dúvida, é só chamar aqui.`;
}

// lembra quais "Mais opções" estão abertos (o painel se atualiza sozinho a cada 10 s)
const maisAbertos = new Set();
document.addEventListener("toggle", e => {
  const d = e.target; if (!d.classList || !d.classList.contains("mais-opcoes")) return;
  if (d.open) maisAbertos.add(d.dataset.ped); else maisAbertos.delete(d.dataset.ped);
}, true);

// pedido atrasado: passou do tempo do alerta e ainda não foi finalizado
function minutosAtraso(p) {
  const lim = Number(cfg.alerta_minutos ?? 30);
  if (!(lim > 0) || (p.status !== "novo" && p.status !== "andamento")) return 0;
  const min = Math.floor((Date.now() - new Date(p.criado_em)) / 60000);
  return min >= lim ? min : 0;
}
function cartaoPedido(p, chegou) {
  const tel = String(p.telefone).replace(/\D/g, "");
  const atraso = minutosAtraso(p);
  const whats = "https://wa.me/" + (tel.startsWith("55") ? tel : "55" + tel) + "?text=" + encodeURIComponent(mensagemCliente(p));
  // botões principais (o que a loja usa sempre) e "Mais opções" (o resto, escondido)
  let botoes = "", extras = "";
  const ativo = p.status === "novo" || p.status === "andamento";
  if (p.status === "novo") botoes += `<button class="b-andamento b-grande" data-st="andamento" data-id="${p.id}">▶ Aceitar e começar</button>`;
  if (p.status === "andamento") botoes += `<button class="b-finalizar b-grande" data-st="finalizado" data-id="${p.id}">✅ Pronto / Entregue</button>`;
  const ehPix = String(p.pagamento) === "Pix";
  const noFinal = String(p.pagamento) === "Pagar no final";
  if (p.status !== "cancelado") {
    if (p.pago) extras += `<button class="b-despagar" data-pago="${p.id}" data-v="0">↩ ${ehPix ? "Voltar para aguardando Pix" : "Desmarcar pago"}</button>`;
    else if (noFinal) { if (p.status === "finalizado") botoes += `<p class="pagar-no-caixa">💵 A conta da mesa fecha na aba <strong>Caixa</strong></p>`; }
    else if (String(p.pagamento) !== "A prazo") botoes += `<button class="b-pago" data-pago="${p.id}" data-v="1">✅ ${ehPix ? "Pix recebido" : "Marcar como pago"}</button>`;
  }
  if (tel) extras += `<a class="b-whats" target="_blank" href="${whats}">💬 Avisar cliente no WhatsApp</a>`;
  // Pix ainda não pago: mandar a chave/código Pix ao cliente
  const codPix = tel && ehPix && !p.pago && p.status !== "cancelado" ? pixCopiaCola(Object.assign({ pix_nome: "", pix_cidade: "" }, cfg), Number(p.total), "PED" + p.numero) : "";
  if (codPix) {
    const nome = esc(p.cliente_nome.split(" ")[0]);
    const msgPix = `Olá, ${p.cliente_nome.split(" ")[0]}! Segue o Pix do seu pedido #${p.numero} na ${cfg.nome}.\n\n` +
      `Valor: *${dinheiro(p.total)}*\nChave Pix: ${cfg.chave_pix}${cfg.pix_nome ? "\nNome: " + cfg.pix_nome : ""}\n\n` +
      `Ou use o *Pix copia e cola* (copie o código abaixo e cole no app do banco):\n\n${codPix}`;
    extras += `<a class="b-whats b-enviar-pix" target="_blank" href="https://wa.me/${tel.startsWith("55") ? tel : "55" + tel}?text=${encodeURIComponent(msgPix)}">💠 Enviar Pix para ${nome}</a>`;
    extras += `<button class="b-copiar-pix btn-copiar-pix" data-codigo="${esc(codPix)}">📋 Copiar código Pix</button>`;
  }
  extras += `<button class="b-print" data-imprimir="${p.id}">🖨️ Imprimir comanda</button>`;
  if (ativo) extras += `<button class="b-cancelar" data-st="cancelado" data-id="${p.id}">✕ Cancelar pedido</button>`;
  extras += `<button class="b-excluir" data-excluir="${p.id}">🗑 Excluir</button>`;
  botoes += `<div class="mais-opcoes-lista">${extras}</div>`;   // outras opções sempre à mostra
  return `<div class="ped st-${p.status} ${chegou ? "chegou" : ""} ${atraso ? "atrasado" : ""}" id="p-${p.id}">
    <div class="ped-topo"><span class="ped-num">#${p.numero}</span><span>${hora(p.criado_em)} · <strong>${p.tipo === "entrega" ? "🛵 ENTREGA" : p.tipo === "mesa" ? "🍽️ " + esc(nomeMesa(p.mesa)).toUpperCase() : "🏪 RETIRADA"}</strong></span></div>
    ${p.status === "cancelado" ? `<span class="selo-cancelado">CANCELADO</span>` : p.status === "finalizado" ? `<span class="selo-fim">FINALIZADO</span>` : ""}
    ${atraso ? `<span class="selo-atrasado">⏰ ATRASADO · ${atraso >= 60 ? Math.floor(atraso / 60) + "h" + String(atraso % 60).padStart(2, "0") : atraso + " min"}</span>` : ""}
    ${p.status === "cancelado" ? "" : String(p.pagamento) === "Pix"
      ? (p.pago ? `<span class="selo-pago">✅ PIX CONCLUÍDO</span>` : `<span class="selo-aguardando">⏳ AGUARDANDO PIX</span>`)
      : (p.pago ? `<span class="selo-pago">✅ PAGO</span>` : String(p.pagamento) === "A prazo" ? `<span class="selo-aguardando">📒 A PRAZO</span>` : "")}
    <div style="margin-top:4px"><strong>${esc(p.cliente_nome)}</strong>${p.telefone ? " · " + esc(p.telefone) : ""}</div>
    ${p.tipo === "entrega" ? `<div>📍 ${esc(p.endereco)} — ${esc(p.bairro)}${p.referencia ? ` <span class="dica">(${esc(p.referencia)})</span>` : ""}</div>` : ""}
    <ul>${p.itens.map(i => `<li><strong>${i.qtd}x</strong> ${i.codigo ? `<span class="cod">${esc(i.codigo)}</span> ` : ""}${esc(i.nome)} <span class="dica">${dinheiro(i.preco * i.qtd)}</span>
      ${i.sem && i.sem.length ? `<div class="obs sem">✕ SEM ${esc(i.sem.join(", "))}</div>` : ""}
      ${i.add && i.add.length ? `<div class="obs add">+ ${esc(textoAdd(i.add))}</div>` : ""}
      ${i.obs ? `<div class="obs">📝 ${esc(i.obs)}</div>` : ""}</li>`).join("")}</ul>
    ${p.observacao ? `<div class="obs" style="margin:0 0 6px">📝 Pedido: ${esc(p.observacao)}</div>` : ""}
    <div>💳 ${esc(p.pagamento)}${p.troco_para ? ` — troco para <strong>${dinheiro(p.troco_para)}</strong> (devolver ${dinheiro(p.troco_para - p.total)})` : ""}</div>
    ${String(p.pagamento).startsWith("Cartão") && p.tipo === "entrega" ? `<div class="maquininha">🛵 LEVAR MAQUININHA</div>` : ""}
    ${Number(p.desconto) > 0 ? `<div class="dica">Desconto: − ${dinheiro(p.desconto)}${p.cupom ? ` (cupom ${esc(p.cupom)})` : ""}</div>` : ""}
    ${p.tipo === "entrega" ? `<div class="dica">Entrega: ${Number(p.taxa) > 0 ? dinheiro(p.taxa) : "a combinar"}</div>` : ""}
    <div style="font-size:18px;font-weight:800;color:var(--amarelo-texto,var(--amarelo));margin-top:4px">Total ${dinheiro(p.total)}</div>
    <div class="acoes">${botoes}</div>
  </div>`;
}

function desenharPedidos(chegaram = new Set()) {
  const novo = pedidos.filter(p => p.status === "novo");
  const and = pedidos.filter(p => p.status === "andamento");
  const fim = pedidos.filter(p => p.status === "finalizado" || p.status === "cancelado").reverse();
  const vazio = `<p class="vazio">Nenhum pedido aqui.</p>`;
  $("colNovo").innerHTML = novo.map(p => cartaoPedido(p, chegaram.has(p.id))).join("") || vazio;
  $("colAndamento").innerHTML = and.map(p => cartaoPedido(p)).join("") || vazio;
  $("colFim").innerHTML = fim.map(p => cartaoPedido(p)).join("") || vazio;
  $("cNovo").textContent = novo.length; $("cAndamento").textContent = and.length; $("cFim").textContent = fim.length;
  const atrasados = novo.concat(and).filter(p => minutosAtraso(p)).length;
  $("faixaAtraso").classList.toggle("escondido", !atrasados);
  $("faixaAtraso").textContent = `⏰ ${atrasados} pedido${atrasados > 1 ? "s" : ""} passou${atrasados > 1 ? "aram" : ""} de ${cfg.alerta_minutos ?? 30} minutos sem ser finalizado${atrasados > 1 ? "s" : ""}.`;
}

$("sec-pedidos").addEventListener("click", async e => {
  const imp = e.target.closest("[data-imprimir]");
  if (imp) {
    const pd = pedidos.find(x => x.id === imp.dataset.imprimir);
    if (pd) imprimirComanda(pd);
    return;
  }
  const pg = e.target.closest("[data-pago]");
  if (pg) {
    const valor = pg.dataset.v === "1";
    pg.disabled = true;
    const mudar = { pago: valor, pago_em: valor ? new Date().toISOString() : null };
    if (valor && pg.dataset.forma) mudar.pagamento = pg.dataset.forma;
    const { error } = await banco.from("pedidos").update(mudar).eq("id", pg.dataset.pago);
    if (deuErro(error)) { pg.disabled = false; return; }
    const pd = pedidos.find(x => x.id === pg.dataset.pago);
    const pix = pd && String(pd.pagamento) === "Pix";
    aviso(valor ? (pix ? "✅ Pix concluído" : "Pedido marcado como pago ✅") : (pix ? "⏳ Voltou para aguardando Pix" : "Pagamento desmarcado"));
    carregarPedidos();
    return;
  }
  const ex = e.target.closest("[data-excluir]");
  if (ex) {
    const p = pedidos.find(x => x.id === ex.dataset.excluir);
    if (!confirmar(`Excluir o pedido #${p.numero} para sempre? Ele some também dos relatórios.`)) return;
    ex.disabled = true;
    if (!deuErro((await banco.from("pedidos").delete().eq("id", p.id)).error)) { aviso("Pedido excluído"); carregarPedidos(); }
    else ex.disabled = false;
    return;
  }
  const b = e.target.closest("button[data-st]"); if (!b) return;
  const p = pedidos.find(x => x.id === b.dataset.id);
  if (b.dataset.st === "cancelado" && !confirmar(`Cancelar o pedido #${p.numero}?`)) return;
  b.disabled = true;
  const { error } = await banco.from("pedidos").update({ status: b.dataset.st }).eq("id", b.dataset.id);
  if (deuErro(error)) { b.disabled = false; return; }
  carregarPedidos();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && secaoAtual === "pedidos") document.title = "Painel | " + (lojaInfo ? lojaInfo.nome : "Prisma"); });

/* =========================================================
   RELATÓRIOS
   ========================================================= */
function periodo() {
  const v = $("relPeriodo").value, hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const dia = 86400000;
  if (v === "hoje") return [hoje, new Date(+hoje + dia)];
  if (v === "ontem") return [new Date(+hoje - dia), hoje];
  if (v === "7") return [new Date(+hoje - 6 * dia), new Date(+hoje + dia)];
  if (v === "30") return [new Date(+hoje - 29 * dia), new Date(+hoje + dia)];
  if (v === "mes") return [new Date(hoje.getFullYear(), hoje.getMonth(), 1), new Date(+hoje + dia)];
  const de = $("relDe").value ? new Date($("relDe").value + "T00:00:00") : hoje;
  const ate = $("relAte").value ? new Date(+new Date($("relAte").value + "T00:00:00") + dia) : new Date(+hoje + dia);
  return [de, ate];
}
$("relPeriodo").onchange = () => {
  $("relDatas").classList.toggle("escondido", $("relPeriodo").value !== "custom");
  if ($("relPeriodo").value !== "custom") gerarRelatorio();
};
$("relGerar").onclick = () => gerarRelatorio();

async function buscarPeriodo() {
  const [de, ate] = periodo();
  const { data, error } = await banco.from("pedidos").select("*")
    .gte("criado_em", de.toISOString()).lt("criado_em", ate.toISOString())
    .order("criado_em", { ascending: true }).limit(5000);
  if (deuErro(error)) return null;
  return data;
}

async function gerarRelatorio() {
  $("relResultado").innerHTML = `<p class="vazio">Calculando...</p>`;
  const lista = await buscarPeriodo(); if (!lista) return;
  const validos = lista.filter(p => p.status !== "cancelado");
  const cancel = lista.length - validos.length;
  const soma = (arr, f) => arr.reduce((s, p) => s + Number(f(p) || 0), 0);
  const fat = soma(validos, p => p.total);
  const porPag = {}, porItem = {}, porDia = {}, porTipo = { entrega: 0, retirada: 0, mesa: 0 };
  validos.forEach(p => {
    porPag[p.pagamento] = (porPag[p.pagamento] || 0) + Number(p.total);
    porTipo[p.tipo] = (porTipo[p.tipo] || 0) + 1;
    const d = new Date(p.criado_em).toLocaleDateString("pt-BR");
    porDia[d] = porDia[d] || { n: 0, v: 0 }; porDia[d].n++; porDia[d].v += Number(p.total);
    p.itens.forEach(i => { porItem[i.nome] = porItem[i.nome] || { q: 0, v: 0 }; porItem[i.nome].q += i.qtd; porItem[i.nome].v += i.preco * i.qtd; });
  });
  const top = Object.entries(porItem).sort((a, b) => b[1].q - a[1].q).slice(0, 10);
  const maxQ = top.length ? top[0][1].q : 1;
  const card = (r, v) => `<div class="card"><div class="rotulo">${r}</div><div class="valor">${v}</div></div>`;
  $("relResultado").innerHTML = `
    <div class="cards">
      ${card("Faturamento", dinheiro(fat))}
      ${card("Pedidos", validos.length)}
      ${card("Ticket médio", dinheiro(validos.length ? fat / validos.length : 0))}
      ${card("Descontos dados", dinheiro(soma(validos, p => p.desconto)))}
      ${card("Taxas de entrega", dinheiro(soma(validos, p => p.taxa)))}
      ${card("Cancelados", cancel)}
    </div>
    <div class="cards">
      <div class="bloco" style="margin:0"><h3>Por pagamento</h3>
        ${Object.entries(porPag).map(([k, v]) => `<div class="linha-lista"><span>${esc(k)}</span><strong>${dinheiro(v)}</strong></div>`).join("") || `<p class="dica">Sem vendas.</p>`}
        <div class="linha-lista"><span>🛵 Entregas</span><strong>${porTipo.entrega}</strong></div>
        <div class="linha-lista"><span>🏪 Retiradas</span><strong>${porTipo.retirada}</strong></div>
        <div class="linha-lista"><span>🍽️ Balcão / mesa</span><strong>${porTipo.mesa}</strong></div>
      </div>
      <div class="bloco" style="margin:0;grid-column:span 2"><h3>Mais vendidos</h3>
        ${top.map(([n, x]) => `<div style="margin-top:8px"><div style="display:flex;justify-content:space-between"><span>${esc(n)}</span><span><strong>${x.q}</strong> · ${dinheiro(x.v)}</span></div>
          <div class="barra-h" style="width:${Math.max(4, x.q / maxQ * 100)}%"></div></div>`).join("") || `<p class="dica">Sem vendas.</p>`}
      </div>
    </div>
    <div class="bloco"><h3>Por dia</h3>
      <table class="tabela"><thead><tr><th>Dia</th><th class="num">Pedidos</th><th class="num">Faturamento</th></tr></thead><tbody>
      ${Object.entries(porDia).map(([d, x]) => `<tr><td>${d}</td><td class="num">${x.n}</td><td class="num">${dinheiro(x.v)}</td></tr>`).join("") || `<tr><td colspan="3" class="dica">Nenhum pedido no período.</td></tr>`}
      </tbody></table>
    </div>`;
}

$("relCsv").onclick = async () => {
  const lista = await buscarPeriodo(); if (!lista) return;
  if (!lista.length) return aviso("Nenhum pedido no período.", true);
  const c = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const n = v => Number(v || 0).toFixed(2).replace(".", ",");
  const linhas = [["Número", "Data", "Status", "Cliente", "Telefone", "Tipo", "Bairro", "Endereço", "Pagamento", "Itens", "Subtotal", "Desconto", "Cupom", "Taxa entrega", "Total"].map(c).join(";")];
  lista.forEach(p => linhas.push([
    p.numero, new Date(p.criado_em).toLocaleString("pt-BR"), p.status, p.cliente_nome, p.telefone, p.tipo, p.bairro || "", p.endereco || "", p.pagamento,
    p.itens.map(i => `${i.qtd}x ${i.nome}${i.sem && i.sem.length ? " (sem " + i.sem.join(", ") + ")" : ""}${i.add && i.add.length ? " (+ " + textoAdd(i.add) + ")" : ""}`).join(" | ")
  ].map(c).concat([n(p.subtotal), n(p.desconto), c(p.cupom || ""), n(p.taxa), n(p.total)]).join(";")));
  const [de, ate] = periodo();
  const nome = `pedidos-${LOJA}-${de.toISOString().slice(0, 10)}-a-${new Date(+ate - 1).toISOString().slice(0, 10)}.csv`;
  const blob = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* =========================================================
   CARDÁPIO (categorias, produtos com foto, em falta, adicionais)
   ========================================================= */
let categorias = [], editandoProduto = null, fotoNova = null, fotoRemover = false;

async function carregarCardapio() {
  const [c, p, a] = await Promise.all([
    banco.from("categorias").select("*").order("ordem").order("nome"),
    banco.from("produtos").select("*").order("ordem").order("nome"),
    banco.from("adicionais").select("*").order("ordem").order("nome")
  ]);
  if (deuErro(c.error || p.error || a.error)) return;
  categorias = c.data; produtos = p.data; adicionais = a.data;
  desenharCats(); desenharProdutos(); desenharAdicionais(); alertaEstoque(); preencherSelects();
}

function alertaEstoque() {
  const falta = produtos.filter(p => p.ativo && p.em_falta);
  $("nBaixo").textContent = falta.length; $("nBaixo").classList.toggle("escondido", !falta.length);
  $("alertaEstoque").innerHTML = falta.length
    ? `<div class="alerta" style="margin-top:12px"><strong>🚫 Em falta:</strong> ${falta.map(p => esc(p.nome)).join(" · ")}</div>` : "";
}

/* ----- Categorias ----- */
function desenharCats() {
  $("listaCats").innerHTML = categorias.map((c, n) => `<div class="cat-linha" data-nome="${esc(c.nome)}">
      <input class="campo" value="${esc(c.nome)}" data-campo="nome">
      <button class="icone-btn" data-acao="subir" ${n === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
      <button class="icone-btn" data-acao="descer" ${n === categorias.length - 1 ? "disabled" : ""} aria-label="Descer">↓</button>
      <button class="icone-btn" data-acao="apagar" aria-label="Apagar">🗑️</button>
    </div>`).join("") || `<p class="dica">Nenhuma categoria.</p>`;
  $("jpCategoria").innerHTML = categorias.map(c => `<option value="${esc(c.nome)}">${esc(c.nome)}</option>`).join("");
}
$("listaCats").addEventListener("change", async e => {
  if (e.target.dataset.campo !== "nome") return;
  const linha = e.target.closest("[data-nome]"), antigo = linha.dataset.nome, novo = e.target.value.trim();
  if (!novo || novo === antigo) { e.target.value = antigo; return; }
  if (categorias.some(c => c.nome === novo)) { e.target.value = antigo; return aviso("Já existe uma categoria com esse nome.", true); }
  // os produtos da categoria acompanham o novo nome automaticamente
  if (deuErro((await banco.from("categorias").update({ nome: novo }).eq("nome", antigo)).error)) { e.target.value = antigo; return; }
  aviso("Categoria renomeada!"); carregarCardapio();
});
$("listaCats").addEventListener("click", async e => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const nome = b.closest("[data-nome]").dataset.nome, i = categorias.findIndex(c => c.nome === nome);
  if (b.dataset.acao === "apagar") {
    const qtd = produtos.filter(p => p.categoria === nome).length;
    if (qtd) return aviso(`Essa categoria tem ${qtd} item(ns). Mude eles de categoria ou apague antes.`, true);
    if (!confirmar(`Apagar a categoria "${nome}"?`)) return;
    if (!deuErro((await banco.from("categorias").delete().eq("nome", nome)).error)) { aviso("Categoria apagada"); carregarCardapio(); }
    return;
  }
  const j = b.dataset.acao === "subir" ? i - 1 : i + 1;
  if (j < 0 || j >= categorias.length) return;
  // renumera todas para garantir a ordem
  const nova = categorias.slice(); [nova[i], nova[j]] = [nova[j], nova[i]];
  b.disabled = true;
  const res = await Promise.all(nova.map((c, n) => c.ordem === (n + 1) * 10 ? { error: null } : banco.from("categorias").update({ ordem: (n + 1) * 10 }).eq("nome", c.nome)));
  if (deuErro(res.find(r => r.error)?.error)) return;
  carregarCardapio();
});
$("addCat").onclick = async () => {
  const nome = $("novaCat").value.trim();
  if (!nome) return aviso("Escreva o nome da categoria.", true);
  if (categorias.some(c => c.nome.toLowerCase() === nome.toLowerCase())) return aviso("Essa categoria já existe.", true);
  const ordem = Math.max(0, ...categorias.map(c => c.ordem)) + 10;
  if (deuErro((await banco.from("categorias").insert({ nome, ordem })).error)) return;
  $("novaCat").value = ""; aviso("Categoria criada!"); carregarCardapio();
};

/* ----- Produtos ----- */
function desenharProdutos() {
  const f = slug($("buscaProd").value).replace(/-/g, " ").trim();
  const visiveis = produtos.filter(p => !f || slug(p.nome + " " + p.descricao + " " + (p.codigo || "")).replace(/-/g, " ").includes(f));
  $("nProdutos").textContent = produtos.length;
  const nomesCat = categorias.map(c => c.nome);
  produtos.forEach(p => { if (!nomesCat.includes(p.categoria)) nomesCat.push(p.categoria); });
  $("listaProdutos").innerHTML = nomesCat.map(cat => {
    const lista = visiveis.filter(p => p.categoria === cat);
    if (!lista.length) return "";
    return `<div class="grupo-titulo">${iconeCategoria(cat)} ${esc(cat)}</div>` + lista.map(p => {
      return `<div class="prod ${p.ativo ? "" : "desligado"}" data-id="${esc(p.id)}">
        <div class="prod-foto">${p.foto_url ? `<img class="prod-foto" src="${esc(p.foto_url)}" alt="">` : "✦"}</div>
        <div style="min-width:0">
          <div class="prod-nome">${esc(p.nome)}${!p.ativo ? `<span class="selo-mini cinza">FORA DO SITE</span>` : ""}${p.em_falta ? `<span class="selo-mini vermelho">EM FALTA</span>` : ""}${p.combina ? `<span class="selo-mini cinza">✨ COMBINA COM</span>` : ""}${p.preco_oferta !== null ? `<span class="selo-mini vermelho">OFERTA ${dinheiro(p.preco_oferta)}</span>` : ""}</div>
          <div class="prod-desc">${dinheiro(p.preco)}${p.codigo ? " · Cód. " + esc(p.codigo) : ""}${p.descricao ? " · " + esc(p.descricao) : ""}</div>
        </div>
        <div class="prod-ctrl">
          <span class="rot" style="color:var(--verde)">$</span><input class="campo" data-campo="preco" value="${Number(p.preco).toFixed(2).replace(".", ",")}" inputmode="decimal" aria-label="Preço">
          <div class="flags">
            <label class="flag ${p.em_falta ? "on-falta" : ""}"><input type="checkbox" data-campo="em_falta" ${p.em_falta ? "checked" : ""}> Em falta</label>
            <label class="flag ${p.mais_vendido ? "on-top" : ""}"><input type="checkbox" data-campo="mais_vendido" ${p.mais_vendido ? "checked" : ""}> ⭐ Mais vendido</label>
          </div>
          <button class="btn-editar" data-acao="editar">Editar</button>
          <button class="icone-btn" data-acao="apagar" aria-label="Apagar">🗑️</button>
        </div>
      </div>`;
    }).join("");
  }).join("") || `<p class="vazio">Nenhum item encontrado.</p>`;
}
$("buscaProd").addEventListener("input", desenharProdutos);

// preço e marcações salvam sozinhos
$("listaProdutos").addEventListener("change", async e => {
  const campo = e.target.dataset.campo; if (!campo) return;
  const id = e.target.closest("[data-id]").dataset.id, p = produtos.find(x => x.id === id);
  let valor;
  if (campo === "preco") {
    valor = num(e.target.value);
    if (isNaN(valor) || valor < 0) { e.target.value = Number(p.preco).toFixed(2).replace(".", ","); return aviso("Preço inválido.", true); }
    if (p.preco_oferta !== null && p.preco_oferta >= valor) { e.target.value = Number(p.preco).toFixed(2).replace(".", ","); return aviso("O preço precisa ser maior que a oferta. Tire a oferta antes.", true); }
  } else valor = e.target.checked;
  const { error } = await banco.from("produtos").update({ [campo]: valor }).eq("id", id);
  if (deuErro(error)) { carregarCardapio(); return; }
  p[campo] = valor;
  const nomes = { preco: "Preço", em_falta: valor ? "Marcado em falta" : "Voltou ao catálogo", mais_vendido: valor ? "Agora é ⭐ Mais vendido" : "Saiu dos mais vendidos" };
  aviso(`${p.nome}: ${campo === "preco" ? "Preço salvo" : nomes[campo]}`);
  desenharProdutos(); alertaEstoque();
});
$("listaProdutos").addEventListener("click", async e => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const id = b.closest("[data-id]").dataset.id, p = produtos.find(x => x.id === id);
  if (b.dataset.acao === "editar") return abrirProduto(p);
  if (!confirmar(`Apagar "${p.nome}" do catálogo? (Para só esconder, use Editar → desmarque "Mostrar no site".)`)) return;
  if (deuErro((await banco.from("produtos").delete().eq("id", id)).error)) return;
  if (p.foto_url) apagarFoto(p.foto_url);
  aviso("Item apagado"); carregarCardapio();
});

/* ----- Janela novo / editar ----- */
function mostrarFotoPrev(url) {
  $("jpFotoPrev").innerHTML = url ? `<img src="${esc(url)}" alt="">` : "✦";
  $("jpTirarFoto").classList.toggle("escondido", !url);
}
function abrirProduto(p) {
  editandoProduto = p || null; fotoNova = null; fotoRemover = false;
  $("jpTitulo").textContent = p ? "Editar " + p.nome : "Novo produto";
  $("jpNome").value = p ? p.nome : "";
  $("jpCategoria").value = p ? p.categoria : (categorias[0] ? categorias[0].nome : "");
  $("jpDesc").value = p ? p.descricao : "";
  $("jpPreco").value = p ? Number(p.preco).toFixed(2).replace(".", ",") : "";
  $("jpOferta").value = p && p.preco_oferta !== null ? Number(p.preco_oferta).toFixed(2).replace(".", ",") : "";
  $("jpCodigo").value = p ? (p.codigo || "") : proximoCodigo();
  $("jpMarca").value = p ? (p.marca || "") : "";
  $("jpTamanhos").value = p ? (p.tamanhos || "") : "";
  $("jpCores").value = p ? (p.cores || "") : "";
  $("jpCompat").value = p ? (p.compatibilidade || "") : "";
  gradeEditando = p && p.grade && typeof p.grade === "object" ? Object.assign({}, p.grade) : {};
  desenharGrade();
  $("jpOpcoes").checked = p ? p.tem_opcoes : !document.body.classList.contains("modelo-catalogo");
  $("jpAtivo").checked = p ? p.ativo : true;
  $("jpFalta").checked = p ? p.em_falta : false;
  $("jpTop").checked = p ? p.mais_vendido : false;
  $("jpCombina").checked = p ? !!p.combina : false;
  $("jpErro").textContent = ""; $("jpFoto").value = "";
  mostrarFotoPrev(p ? p.foto_url : null);
  $("janelaProduto").classList.remove("escondido");
  document.querySelector("#janelaProduto .janela").scrollTop = 0;
}
function proximoCodigo() {
  const maior = Math.max(0, ...produtos.map(x => parseInt(x.codigo, 10)).filter(n => !isNaN(n)));
  return String(maior + 1).padStart(2, "0");
}
function fecharProduto() { $("janelaProduto").classList.add("escondido"); }
$("btnNovoProduto").onclick = () => { if (!categorias.length) return aviso("Crie uma categoria primeiro.", true); abrirProduto(null); };
$("jpFechar").onclick = fecharProduto;
$("janelaProduto").addEventListener("click", e => { if (e.target.id === "janelaProduto") fecharProduto(); });

// diminui a foto antes de enviar (máx. 1000px). Salva em WebP (bem mais leve);
// se o aparelho não souber gerar WebP, salva em JPG.
function reduzirFoto(arquivo) {
  return new Promise((ok, erro) => {
    const img = new Image();
    img.onload = () => {
      const max = 1000, esc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => {
        if (b && b.type === "image/webp") return ok(b);
        c.toBlob(j => j ? ok(j) : erro(new Error("foto")), "image/jpeg", 0.82);
      }, "image/webp", 0.8);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => erro(new Error("foto"));
    img.src = URL.createObjectURL(arquivo);
  });
}
$("jpFoto").addEventListener("change", async e => {
  const arq = e.target.files[0]; if (!arq) return;
  try {
    fotoNova = await reduzirFoto(arq); fotoRemover = false;
    mostrarFotoPrev(URL.createObjectURL(fotoNova));
  } catch (x) { aviso("Não deu para abrir essa foto. Tente outra.", true); }
});
$("jpTirarFoto").onclick = () => { fotoNova = null; fotoRemover = true; $("jpFoto").value = ""; mostrarFotoPrev(null); };

async function enviarFoto(blob, id) {
  const webp = blob.type === "image/webp";
  const caminho = `${cfg.loja_id}/produtos/${slug(id)}-${Date.now().toString(36)}.${webp ? "webp" : "jpg"}`;
  const { error } = await banco.storage.from("fotos").upload(caminho, blob, { contentType: webp ? "image/webp" : "image/jpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw error;
  return banco.storage.from("fotos").getPublicUrl(caminho).data.publicUrl;
}
function apagarFoto(url) {
  const marca = "/fotos/", i = String(url).indexOf(marca);
  if (i >= 0) banco.storage.from("fotos").remove([url.slice(i + marca.length)]).catch(() => {});
}

$("jpSalvar").onclick = async () => {
  const nome = $("jpNome").value.trim(), categoria = $("jpCategoria").value;
  const preco = num($("jpPreco").value);
  const oferta = $("jpOferta").value.trim() ? num($("jpOferta").value) : null;
  const codigo = $("jpCodigo").value.trim() || null;
  const erro = t => { $("jpErro").textContent = t; };
  if (!nome) return erro("Escreva o nome.");
  if (!categoria) return erro("Escolha a categoria.");
  if (isNaN(preco) || preco < 0) return erro("Preço inválido.");
  if (oferta !== null && (isNaN(oferta) || oferta < 0 || oferta >= preco)) return erro("A oferta precisa ser menor que o preço.");
  if (codigo && produtos.some(x => x.codigo === codigo && (!editandoProduto || x.id !== editandoProduto.id))) return erro("Já existe outro item com esse código.");
  $("jpSalvar").disabled = true; $("jpSalvar").textContent = "Salvando...";
  try {
    const p = editandoProduto;
    let id = p ? p.id : slug(nome) || "item";
    if (!p && produtos.some(x => x.id === id)) id += "-" + Date.now().toString(36);
    const dados = {
      nome, categoria, codigo, descricao: $("jpDesc").value.trim(), preco, preco_oferta: oferta,
      tem_opcoes: $("jpOpcoes").checked, ativo: $("jpAtivo").checked, em_falta: $("jpFalta").checked, mais_vendido: $("jpTop").checked, combina: $("jpCombina").checked
    };
    if (document.body.classList.contains("modelo-catalogo")) {   // detalhes de loja (roupas, autopeças...)
      dados.grade = lerGrade();
      const lista = id => [...new Set($(id).value.split(",").map(x => x.trim()).filter(Boolean))].join(", ");
      Object.assign(dados, { marca: $("jpMarca").value.trim().slice(0, 60), tamanhos: lista("jpTamanhos").slice(0, 300),
        cores: lista("jpCores").slice(0, 300), compatibilidade: $("jpCompat").value.trim().slice(0, 1000) });
    }
    if (fotoNova) dados.foto_url = await enviarFoto(fotoNova, id);
    else if (fotoRemover) dados.foto_url = null;
    let res;
    if (p) {
      if (p.categoria !== categoria) dados.ordem = Math.max(0, ...produtos.filter(x => x.categoria === categoria).map(x => x.ordem)) + 10;
      res = await banco.from("produtos").update(dados).eq("id", id);
    } else {
      dados.id = id;
      dados.ordem = Math.max(0, ...produtos.filter(x => x.categoria === categoria).map(x => x.ordem), ...(produtos.some(x => x.categoria === categoria) ? [] : produtos.map(x => x.ordem))) + 10;
      res = await banco.from("produtos").insert(dados);
    }
    if (res.error) throw res.error;
    if (p && p.foto_url && (fotoNova || fotoRemover)) apagarFoto(p.foto_url);
    aviso(p ? `"${nome}" salvo!` : `"${nome}" entrou no catálogo!`);
    fecharProduto(); carregarCardapio();
  } catch (x) {
    console.error(x);
    erro("Não deu certo. Confira a internet e tente de novo.");
  } finally {
    $("jpSalvar").disabled = false; $("jpSalvar").textContent = "Salvar";
  }
};

/* ----- Adicionais ----- */
function desenharAdicionais() {
  $("listaAdicionais").innerHTML = adicionais.length ? `<table class="tabela"><thead><tr><th>Extra</th><th>Preço (R$)</th><th>No site</th><th></th></tr></thead><tbody>` +
    adicionais.map(a => `<tr data-id="${a.id}" class="${a.ativo ? "" : "desligado"}">
      <td><input class="campo" data-campo="nome" value="${esc(a.nome)}"></td>
      <td><input class="campo" data-campo="preco" value="${String(a.preco).replace(".", ",")}" inputmode="decimal" style="max-width:100px"></td>
      <td><label class="check"><input type="checkbox" data-campo="ativo" ${a.ativo ? "checked" : ""}></label></td>
      <td class="num"><button class="mini sal" data-acao="salvar">Salvar</button> <button class="mini del" data-acao="apagar">Apagar</button></td>
    </tr>`).join("") + `</tbody></table>` : `<p class="dica">Nenhum extra.</p>`;
}
$("listaAdicionais").addEventListener("click", async e => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const tr = b.closest("tr"), id = tr.dataset.id;
  if (b.dataset.acao === "apagar") {
    if (!confirmar("Apagar este extra?")) return;
    if (!deuErro((await banco.from("adicionais").delete().eq("id", id)).error)) { aviso("Extra apagado"); carregarCardapio(); }
    return;
  }
  const nome = tr.querySelector('[data-campo="nome"]').value.trim(), preco = num(tr.querySelector('[data-campo="preco"]').value);
  if (!nome || isNaN(preco) || preco < 0) return aviso("Confira o nome e o preço.", true);
  const { error } = await banco.from("adicionais").update({ nome, preco, ativo: tr.querySelector('[data-campo="ativo"]').checked }).eq("id", id);
  if (!deuErro(error)) { aviso("Extra salvo!"); carregarCardapio(); }
});
$("naSalvar").onclick = async () => {
  const nome = $("naNome").value.trim(), preco = num($("naPreco").value);
  if (!nome || isNaN(preco) || preco < 0) return aviso("Escreva o nome e o preço.", true);
  const ordem = Math.max(0, ...adicionais.map(a => a.ordem)) + 10;
  if (deuErro((await banco.from("adicionais").insert({ nome, preco, ordem })).error)) return;
  $("naNome").value = ""; $("naPreco").value = ""; aviso("Extra criado!"); carregarCardapio();
};

function preencherSelects() {
  const opts = produtos.map(p => `<option value="${esc(p.id)}">${esc(p.nome)} — ${dinheiro(p.preco)}</option>`).join("");
  $("ofProduto").innerHTML = `<option value="">Escolha o item</option>` + opts;
  $("cbProduto").innerHTML = `<option value="">Escolha o item</option>` + opts;
}

/* =========================================================
   ESTOQUE DE INGREDIENTES
   ========================================================= */
const UNIDADES = ["un", "kg", "g", "L", "ml", "pct", "cx", "lata", "pé", "fatias"];
let ingredientes = [];
$("niUnidade").innerHTML = UNIDADES.map(u => `<option>${u}</option>`).join("");

function numTela(v) { return v === null || v === undefined ? "" : String(Number(v)).replace(".", ","); }
function situacao(i) {
  if (i.avisar_em === null || i.avisar_em === undefined) return Number(i.quantidade) <= 0 ? "zerado" : "ok";
  if (Number(i.quantidade) <= 0) return "acabou";
  if (Number(i.quantidade) <= Number(i.avisar_em)) return "acabando";
  return "ok";
}

async function carregarEstoque() {
  const { data, error } = await banco.from("ingredientes").select("*").order("ordem").order("nome");
  if (error) return;
  ingredientes = data;
  avisoEstoque();
  if (secaoAtual === "estoque") desenharIngr();
}

function avisoEstoque() {
  const acabou = ingredientes.filter(i => situacao(i) === "acabou");
  const acabando = ingredientes.filter(i => situacao(i) === "acabando");
  const n = acabou.length + acabando.length;
  $("nEstoque").textContent = n; $("nEstoque").classList.toggle("escondido", !n);
  $("alertaIngr").innerHTML =
    (acabou.length ? `<div class="alerta" style="margin-top:12px"><strong>🚫 Acabou:</strong> ${acabou.map(i => esc(i.nome)).join(" · ")}</div>` : "") +
    (acabando.length ? `<div class="alerta" style="margin-top:8px;border-color:#ffb35c;background:rgba(255,179,92,.10)"><strong style="color:#a35b00">⚠️ Acabando:</strong> ` +
      acabando.map(i => `${esc(i.nome)} (restam ${numTela(i.quantidade)} ${esc(i.unidade)})`).join(" · ") + `</div>` : "");
}

function desenharIngr() {
  const f = slug($("buscaIngr").value).replace(/-/g, " ").trim();
  const lista = ingredientes.filter(i => !f || slug(i.nome).replace(/-/g, " ").includes(f));
  $("nIngr").textContent = ingredientes.length;
  $("listaIngr").innerHTML = lista.map(i => {
    const st = situacao(i);
    const txt = { ok: "✓ Tem no estoque", zerado: "Estoque zerado", acabando: "⚠️ Acabando", acabou: "🚫 Acabou" }[st];
    return `<div class="ingr ${st === "acabando" ? "acabando" : st === "acabou" ? "acabou" : ""}" data-id="${i.id}">
      <div><div class="ingr-nome">${esc(i.nome)}</div><div class="ingr-status">${txt}</div></div>
      <div class="qtd-ctrl">
        <button data-acao="menos" aria-label="Tirar 1">−</button>
        <input class="campo" data-campo="quantidade" value="${numTela(i.quantidade)}" inputmode="decimal" aria-label="Quantidade">
        <button data-acao="mais" aria-label="Pôr 1">+</button>
      </div>
      <select class="campo" data-campo="unidade" aria-label="Unidade">${UNIDADES.concat(UNIDADES.includes(i.unidade) ? [] : [i.unidade]).map(u => `<option ${u === i.unidade ? "selected" : ""}>${esc(u)}</option>`).join("")}</select>
      <label class="avisar">Avisar quando ficar em <input class="campo" data-campo="avisar_em" value="${numTela(i.avisar_em)}" placeholder="—" inputmode="decimal"></label>
      <label class="avisar">Gasta por unidade <input class="campo" data-campo="por_lanche" value="${numTela(i.por_lanche)}" placeholder="—" inputmode="decimal"> ${esc(i.unidade)}</label>
      <button class="icone-btn" data-acao="apagar" aria-label="Apagar ${esc(i.nome)}">🗑️</button>
    </div>`;
  }).join("") || `<p class="vazio">Nada encontrado no estoque.</p>`;
}
$("buscaIngr").addEventListener("input", desenharIngr);

async function salvarIngr(i, campos, msg) {
  const { error } = await banco.from("ingredientes").update(campos).eq("id", i.id);
  if (deuErro(error)) { desenharIngr(); return; }
  Object.assign(i, campos);
  if (msg) aviso(msg);
  avisoEstoque(); desenharIngr();
}
$("listaIngr").addEventListener("change", e => {
  const campo = e.target.dataset.campo; if (!campo) return;
  const i = ingredientes.find(x => String(x.id) === e.target.closest("[data-id]").dataset.id);
  if (campo === "unidade") return salvarIngr(i, { unidade: e.target.value }, `${i.nome}: unidade salva`);
  const t = e.target.value.trim();
  if (campo === "avisar_em" && !t) return salvarIngr(i, { avisar_em: null }, `${i.nome}: sem aviso`);
  if (campo === "por_lanche" && !t) return salvarIngr(i, { por_lanche: null }, `${i.nome}: não baixa sozinho`);
  const v = num(t || "0");
  if (isNaN(v) || v < 0) { desenharIngr(); return aviso("Número inválido.", true); }
  salvarIngr(i, { [campo]: v }, campo === "quantidade" ? `${i.nome}: ${numTela(v)} ${i.unidade}` : campo === "por_lanche" ? `${i.nome}: cada unidade vendida gasta ${numTela(v)} ${i.unidade}` : `${i.nome}: avisa com ${numTela(v)} ${i.unidade}`);
});
$("listaIngr").addEventListener("click", async e => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const i = ingredientes.find(x => String(x.id) === b.closest("[data-id]").dataset.id);
  if (b.dataset.acao === "apagar") {
    if (!confirmar(`Apagar "${i.nome}" do estoque?`)) return;
    if (!deuErro((await banco.from("ingredientes").delete().eq("id", i.id)).error)) { aviso("Item apagado do estoque"); carregarEstoque(); }
    return;
  }
  const nova = Math.max(0, Math.round((Number(i.quantidade) + (b.dataset.acao === "mais" ? 1 : -1)) * 1000) / 1000);
  salvarIngr(i, { quantidade: nova });
});
$("niSalvar").onclick = async () => {
  const nome = $("niNome").value.trim();
  if (!nome) return aviso("Escreva o nome do item.", true);
  if (ingredientes.some(i => i.nome.toLowerCase() === nome.toLowerCase())) return aviso("Esse item já está no estoque.", true);
  const ordem = Math.max(0, ...ingredientes.map(i => i.ordem || 0)) + 10;
  if (deuErro((await banco.from("ingredientes").insert({ nome, unidade: $("niUnidade").value, quantidade: 0, ordem })).error)) return;
  $("niNome").value = ""; aviso(`${nome} entrou no estoque!`); carregarEstoque();
};

/* =========================================================
   PROMOÇÕES (Pix, cupons, ofertas)
   ========================================================= */
async function carregarPromocoes() {
  if (!produtos.length) await carregarCardapio();
  $("descPix").value = String(cfg.desconto_pix ?? 0).replace(".", ",");
  mostrarGratis(); carregarCupons(); desenharOfertas();
}
/* Entrega grátis até um horário */
function mostrarGratis() {
  const on = entregaGratisAgora(cfg), todoDia = !!cfg.entrega_gratis_todo_dia;
  $("gratisTodoDia").checked = todoDia;
  $("gratisStatus").innerHTML = todoDia ? (on ? "✅ Ligada agora. Desliga sozinha à meia-noite e liga de novo às 6h." : "🌙 Madrugada: taxa normal. Liga sozinha às 6h.")
    : on ? `✅ Ligada só hoje, até <strong>${horaGratis(cfg)}</strong>.`
    : "Desligada. O cliente paga a taxa normal.";
}
$("gratisTodoDia").onchange = async e => {
  const on = e.target.checked;
  if (!(await salvarConfig({ entrega_gratis_todo_dia: on }, on ? "Entrega grátis todo dia até meia-noite 🎉" : "Entrega grátis automática desligada"))) { e.target.checked = !on; return; }
  mostrarGratis();
};
// próxima vez que o relógio de Brasília marcar "hh:mm" (hoje ou amanhã)
function proximoHorario(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const agora = new Date();
  const br = new Date(agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const alvo = new Date(br); alvo.setHours(h, m, 0, 0);
  if (alvo <= br) alvo.setDate(alvo.getDate() + 1);
  return new Date(agora.getTime() + (alvo - br)).toISOString();
}
async function ligarGratis(hhmm) {
  if (await salvarConfig({ entrega_gratis_ate: proximoHorario(hhmm) }, "Entrega grátis ligada! 🎉")) mostrarGratis();
}
$("gratisMeiaNoite").onclick = () => ligarGratis("00:00");
$("gratisLigar").onclick = () => { if (!$("gratisHora").value) return aviso("Escolha o horário.", true); ligarGratis($("gratisHora").value); };
$("gratisDesligar").onclick = async () => {
  const campos = { entrega_gratis_ate: null }; if (cfg.entrega_gratis_todo_dia) campos.entrega_gratis_todo_dia = false;
  if (await salvarConfig(campos, "Entrega grátis desligada")) mostrarGratis();
};
$("salvarPix").onclick = () => {
  const v = num($("descPix").value || "0");
  if (isNaN(v) || v < 0 || v > 50) return aviso("Use um número de 0 a 50.", true);
  salvarConfig({ desconto_pix: v }, v > 0 ? `Desconto no Pix: ${v}%` : "Desconto no Pix desligado");
};

async function carregarCupons() {
  const { data, error } = await banco.from("cupons").select("*").order("criado_em", { ascending: false });
  if (deuErro(error)) return;
  $("listaCupons").innerHTML = data.map(c => `<div class="linha-lista ${c.ativo ? "" : "desligado"}" data-codigo="${esc(c.codigo)}">
      <span><strong style="font-size:17px">${esc(c.codigo)}</strong> · ${String(c.percentual).replace(".", ",")}% OFF</span>
      <span class="acoes-mini">
        <label class="chave"><input type="checkbox" data-acao="ativo" ${c.ativo ? "checked" : ""}><span>${c.ativo ? "Ativo" : "Desativado"}</span></label>
        <button class="mini del" data-acao="apagar">Apagar</button>
      </span></div>`).join("") || `<p class="dica" style="margin-top:10px">Nenhum cupom criado.</p>`;
}
$("ncSalvar").onclick = async () => {
  const codigo = $("ncCodigo").value.trim().toUpperCase().replace(/\s/g, ""), pct = num($("ncPct").value);
  $("ncErro").textContent = "";
  if (!/^[A-Z0-9_-]{3,30}$/.test(codigo)) return $("ncErro").textContent = "Código: de 3 a 30 letras ou números, sem espaço.";
  if (isNaN(pct) || pct <= 0 || pct > 100) return $("ncErro").textContent = "Desconto: de 1 a 100%.";
  const { error } = await banco.from("cupons").insert({ codigo, percentual: pct });
  if (error && /duplicate|unique/i.test(error.message)) return $("ncErro").textContent = "Já existe um cupom com esse código.";
  if (deuErro(error)) return;
  $("ncCodigo").value = ""; $("ncPct").value = ""; aviso(`Cupom ${codigo} criado!`); carregarCupons();
};
$("listaCupons").addEventListener("change", async e => {
  if (e.target.dataset.acao !== "ativo") return;
  const codigo = e.target.closest("[data-codigo]").dataset.codigo;
  if (!deuErro((await banco.from("cupons").update({ ativo: e.target.checked }).eq("codigo", codigo)).error)) { aviso(e.target.checked ? "Cupom ativado" : "Cupom desativado"); carregarCupons(); }
});
$("listaCupons").addEventListener("click", async e => {
  const b = e.target.closest('button[data-acao="apagar"]'); if (!b) return;
  const codigo = b.closest("[data-codigo]").dataset.codigo;
  if (!confirmar(`Apagar o cupom ${codigo}?`)) return;
  if (!deuErro((await banco.from("cupons").delete().eq("codigo", codigo)).error)) { aviso("Cupom apagado"); carregarCupons(); }
});

function desenharOfertas() {
  const of = produtos.filter(p => p.preco_oferta !== null);
  $("listaOfertas").innerHTML = of.map(p => `<div class="linha-lista" data-id="${esc(p.id)}">
      <span><strong>${esc(p.nome)}</strong> · <span class="preco-antigo">${dinheiro(p.preco)}</span> <strong style="color:var(--amarelo-texto,var(--amarelo))">${dinheiro(p.preco_oferta)}</strong></span>
      <button class="mini del" data-acao="tirar">Tirar oferta</button></div>`).join("") || `<p class="dica" style="margin-top:10px">Nenhum item em oferta.</p>`;
}
$("ofSalvar").onclick = async () => {
  const id = $("ofProduto").value, preco = num($("ofPreco").value), p = produtos.find(x => x.id === id);
  $("ofErro").textContent = "";
  if (!p) return $("ofErro").textContent = "Escolha o item.";
  if (isNaN(preco) || preco < 0 || preco >= Number(p.preco)) return $("ofErro").textContent = `O preço de oferta precisa ser menor que ${dinheiro(p.preco)}.`;
  if (deuErro((await banco.from("produtos").update({ preco_oferta: preco }).eq("id", id)).error)) return;
  $("ofPreco").value = ""; aviso(`${p.nome} em oferta!`); await carregarCardapio(); desenharOfertas();
};
$("listaOfertas").addEventListener("click", async e => {
  const b = e.target.closest('button[data-acao="tirar"]'); if (!b) return;
  const id = b.closest("[data-id]").dataset.id;
  if (deuErro((await banco.from("produtos").update({ preco_oferta: null }).eq("id", id)).error)) return;
  aviso("Oferta retirada"); await carregarCardapio(); desenharOfertas();
});

/* =========================================================
   COMBOS
   ========================================================= */
async function carregarCombos() {
  if (!produtos.length) await carregarCardapio();
  const { data, error } = await banco.from("combos").select("*").order("criado_em");
  if (deuErro(error)) return;
  combos = data;
  const nomeDe = id => (produtos.find(p => p.id === id) || { nome: "(item apagado)" }).nome;
  $("listaCombos").innerHTML = combos.map(c => `<div class="bloco ${c.ativo ? "" : "desligado"}" data-id="${esc(c.id)}">
      <div class="linha-lista" style="border:0;padding:0">
        <span><strong style="font-size:18px;color:var(--amarelo-texto,var(--amarelo))">Combo ${esc(c.nome)}</strong> · <strong>${dinheiro(c.preco)}</strong></span>
        <span class="acoes-mini">
          <label class="chave"><input type="checkbox" data-acao="ativo" ${c.ativo ? "checked" : ""}><span>${c.ativo ? "No site" : "Fora do site"}</span></label>
          <button class="mini sal" data-acao="editar">Editar</button>
          <button class="mini del" data-acao="apagar">Apagar</button>
        </span>
      </div>
      <div class="dica">${c.itens.map(i => `${i.qtd}x ${esc(nomeDe(i.produto_id))}`).join(" + ")}${c.descricao ? " — " + esc(c.descricao) : ""}</div>
    </div>`).join("") || `<p class="vazio">Nenhum combo criado ainda.</p>`;
  desenharItensCombo();
  trocarPalavraCombo($("sec-combos"));
}
function desenharItensCombo() {
  const precoDe = id => { const p = produtos.find(x => x.id === id); return p ? Number(p.preco) : 0; };
  $("cbItens").innerHTML = itensCombo.map((i, n) => `<div class="cb-item"><span>${i.qtd}x ${esc((produtos.find(p => p.id === i.produto_id) || {}).nome || "?")}</span>
    <button class="mini del" data-n="${n}">Tirar</button></div>`).join("") || `<p class="dica">Nenhum item ainda.</p>`;
  const soma = itensCombo.reduce((s, i) => s + precoDe(i.produto_id) * i.qtd, 0);
  $("cbSomaItens").textContent = itensCombo.length ? `Separados, esses itens custam ${dinheiro(soma)}.` : "";
}
$("cbItens").addEventListener("click", e => {
  const b = e.target.closest("button[data-n]"); if (!b) return;
  itensCombo.splice(b.dataset.n, 1); desenharItensCombo();
});
$("cbAddItem").onclick = () => {
  const id = $("cbProduto").value, qtd = inteiroOuNulo($("cbQtd").value) || 1;
  if (!id) return aviso("Escolha o item.", true);
  const ja = itensCombo.find(i => i.produto_id === id);
  if (ja) ja.qtd += qtd; else itensCombo.push({ produto_id: id, qtd });
  $("cbQtd").value = 1; desenharItensCombo();
};
function limparCombo() {
  editandoCombo = null; itensCombo = [];
  ["cbNome", "cbPreco", "cbDesc"].forEach(k => $(k).value = "");
  $("cbTitulo").textContent = kit("Novo combo"); $("cbCancelar").classList.add("escondido"); $("cbErro").textContent = "";
  desenharItensCombo();
}
$("cbCancelar").onclick = limparCombo;
$("cbSalvar").onclick = async () => {
  const nome = $("cbNome").value.trim(), preco = num($("cbPreco").value);
  $("cbErro").textContent = "";
  if (!nome) return $("cbErro").textContent = kit("Dê um nome ao combo.");
  if (isNaN(preco) || preco < 0) return $("cbErro").textContent = "Preço inválido.";
  if (!itensCombo.length) return $("cbErro").textContent = kit("Coloque pelo menos um item no combo.");
  const dados = { nome, preco, descricao: $("cbDesc").value.trim(), itens: itensCombo };
  const { error } = editandoCombo
    ? await banco.from("combos").update(dados).eq("id", editandoCombo)
    : await banco.from("combos").insert(Object.assign({ id: (slug(nome) || "combo") + "-" + Date.now().toString(36) }, dados));
  if (deuErro(error)) return;
  aviso(kit(editandoCombo ? "Combo atualizado!" : `Combo ${nome} criado! Já aparece no site.`));
  limparCombo(); carregarCombos();
};
$("listaCombos").addEventListener("click", async e => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const id = b.closest("[data-id]").dataset.id, c = combos.find(x => x.id === id);
  if (b.dataset.acao === "editar") {
    editandoCombo = id; itensCombo = c.itens.map(i => ({ ...i }));
    $("cbNome").value = c.nome; $("cbPreco").value = String(c.preco).replace(".", ","); $("cbDesc").value = c.descricao || "";
    $("cbTitulo").textContent = kit("Editando combo " + c.nome); $("cbCancelar").classList.remove("escondido");
    desenharItensCombo(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (b.dataset.acao === "apagar") {
    if (!confirmar(kit(`Apagar o combo ${c.nome}?`))) return;
    if (!deuErro((await banco.from("combos").delete().eq("id", id)).error)) { aviso("Combo apagado"); carregarCombos(); }
  }
});
$("listaCombos").addEventListener("change", async e => {
  if (e.target.dataset.acao !== "ativo") return;
  const id = e.target.closest("[data-id]").dataset.id;
  if (!deuErro((await banco.from("combos").update({ ativo: e.target.checked }).eq("id", id)).error)) { aviso(e.target.checked ? "Combo no site" : "Combo fora do site"); carregarCombos(); }
});

iniciar();


/* =========================================================
   COMANDA — pedido feito no balcão ou na mesa, pelo painel
   ========================================================= */
let comanda = [], pagMesa = "Pagar no final", combosMesa = [];
const precoProd = p => Number(p.preco_oferta ?? p.preco);
function ingrDoLanche(desc) {
  return String(desc || "").split(",").map(t => t.trim().replace(/\.$/, ""))
    .filter(t => t && !/^p[ãa]o$/i.test(t) && !/^porção/i.test(t));
}
async function abrirMesa() {
  carregarContas();
  if (!produtos.length) await carregarCardapio();
  const { data } = await banco.from("combos").select("*").eq("ativo", true).order("criado_em");
  combosMesa = data || [];
  desenharMesaCardapio(); desenharComanda();
}
function desenharMesaCardapio() {
  const f = slug($("mesaBusca").value).replace(/-/g, " ").trim();
  const bate = (p) => !f || slug(p.nome + " " + (p.codigo || "") + " " + (p.marca || "")).replace(/-/g, " ").includes(f);
  let html = "", chips = [];
  const naComanda = (tipo, id) => comanda.filter(l => l.tipo === tipo && l.id === id).reduce((s, l) => s + l.qtd, 0);
  const qtdTag = n => n ? `<em class="mesa-qtd">${n}</em>` : "";
  categorias.forEach((c, k) => {
    const lista = produtos.filter(p => p.categoria === c.nome && p.ativo && bate(p));
    if (!lista.length) return;
    chips.push(`<button type="button" class="chip-cat" data-ir="mcat${k}">${esc(c.nome)}</button>`);
    html += `<p class="grupo-titulo" id="mcat${k}">${esc(c.nome)}</p><div class="mesa-lista">` + lista.map(p =>
      `<button class="mesa-item ${naComanda("produto", p.id) ? "tem" : ""}" data-tipo="produto" data-id="${esc(p.id)}" data-nome="${esc(p.nome)}" ${p.em_falta ? "disabled" : ""}>
        <span>${qtdTag(naComanda("produto", p.id))}${p.codigo ? `<span class="cod">${esc(p.codigo)}</span> ` : ""}${esc(p.nome)}${p.em_falta ? " (em falta)" : ""}</span><strong>${dinheiro(precoProd(p))}</strong></button>`).join("") + `</div>`;
  });
  const cb = combosMesa.filter(bate);
  if (cb.length) {
    chips.push(`<button type="button" class="chip-cat" data-ir="mcatcombo">${kit("🔥 Combos")}</button>`);
    html += `<p class="grupo-titulo" id="mcatcombo">${kit("Combos")}</p><div class="mesa-lista">` + cb.map(c =>
    `<button class="mesa-item ${naComanda("combo", c.id) ? "tem" : ""}" data-tipo="combo" data-id="${esc(c.id)}" data-nome="${kit("Combo")} ${esc(c.nome)}"><span>${qtdTag(naComanda("combo", c.id))}🔥 ${esc(c.nome)}</span><strong>${dinheiro(c.preco)}</strong></button>`).join("") + `</div>`;
  }
  $("mesaCats").innerHTML = chips.length > 1 ? chips.join("") : "";
  $("mesaCardapio").innerHTML = html || `<p class="vazio">Nada encontrado.</p>`;
}
$("mesaBusca").addEventListener("input", desenharMesaCardapio);
$("mesaCardapio").addEventListener("click", e => {
  const b = e.target.closest(".mesa-item"); if (!b) return;
  const pv = b.dataset.tipo === "produto" ? produtos.find(x => x.id === b.dataset.id) : null;
  const lista = t => String(t || "").split(",").map(x => x.trim()).filter(Boolean);
  const tams = pv ? lista(pv.tamanhos) : [], cores = pv ? lista(pv.cores) : [];
  const igual = (tams.length || cores.length) ? null : comanda.find(l => l.tipo === b.dataset.tipo && l.id === b.dataset.id && !l.sem.length && !l.add.length && !l.obs);
  if (igual) igual.qtd++;
  else if (b.dataset.tipo === "combo") {
    const c = combosMesa.find(x => x.id === b.dataset.id);
    comanda.push({ tipo: "combo", id: c.id, nome: kit("Combo ") + c.nome, preco: Number(c.preco), qtd: 1, obs: "", sem: [], add: [], opcoes: false, ingr: [] });
  } else {
    const p = produtos.find(x => x.id === b.dataset.id);
    comanda.push({ tipo: "produto", id: p.id, nome: p.nome, bebida: /bebida/i.test(p.categoria || ""), preco: precoProd(p), qtd: 1, obs: "", sem: [], add: [], opcoes: p.tem_opcoes, ingr: p.tem_opcoes ? ingrDoLanche(p.descricao) : [],
      tams, cores, tam: "", cor: "" });
  }
  desenharComanda();
  aviso("✓ " + b.dataset.nome + (ehVendaLoja() ? " na venda" : " na comanda"));
});
function totalLinha(l) { return (l.preco + l.add.reduce((s, a) => s + a.preco * a.qtd, 0)) * l.qtd; }
function desenharComanda() {
  const ativos = adicionais.filter(a => a.ativo !== false);
  $("mesaItens").innerHTML = comanda.length ? comanda.map((l, n) => `
    <div class="mesa-linha" data-n="${n}">
      <div class="mesa-linha-topo">
        <strong>${esc(l.nome)}</strong>
        <div class="qtd-ctrl"><button data-m="menos" aria-label="Diminuir">−</button><span>${l.qtd}</span><button data-m="mais" aria-label="Aumentar">+</button></div>
        <span class="mesa-valor">${dinheiro(totalLinha(l))}</span>
      </div>
      ${mudancas(l) ? `<p class="mesa-mudancas">${mudancas(l)}</p>` : ""}
      ${(l.tams || []).length ? `<div class="mesa-escolha"><span>Tamanho</span>${l.tams.map(t => { const n = qtdGrade(l, t, l.cor || null);
        return `<button class="chip-mesa ${l.tam === t ? "marcado" : ""}" data-m="tam" data-v="${esc(t)}" ${n === 0 ? "disabled" : ""}>${esc(t)}${n != null ? ` <small>(${n})</small>` : ""}</button>`; }).join("")}</div>` : ""}
      ${(l.cores || []).length ? `<div class="mesa-escolha"><span>Cor</span>${l.cores.map(t => { const n = qtdGrade(l, l.tam || null, t);
        return `<button class="chip-mesa ${l.cor === t ? "marcado" : ""}" data-m="cor" data-v="${esc(t)}" ${n === 0 ? "disabled" : ""}>${esc(t)}${n != null ? ` <small>(${n})</small>` : ""}</button>`; }).join("")}</div>` : ""}
      ${l.ingr.length || (l.opcoes && ativos.length) ? `<div class="mesa-abas">
        ${l.ingr.length ? `<button class="mesa-aba ${l.painel === "tirar" ? "on" : ""}" data-m="painel" data-v="tirar">➖ Tirar</button>` : ""}
        ${l.opcoes && ativos.length ? `<button class="mesa-aba ${l.painel === "add" ? "on" : ""}" data-m="painel" data-v="add">➕ Extra</button>` : ""}
      </div>` : ""}
      ${l.painel === "tirar" ? `<div class="mesa-painel"><p class="dica">Toque no que é para <strong>tirar</strong>:</p><div class="mesa-chips">${l.ingr.map(t => `<button class="chip-mesa ${l.sem.includes(t) ? "tirado" : ""}" data-m="sem" data-v="${esc(t)}">${l.sem.includes(t) ? "✕ sem " : ""}${esc(t)}</button>`).join("")}</div></div>` : ""}
      ${l.painel === "add" ? `<div class="mesa-painel"><p class="dica">Toque para <strong>colocar</strong> (toque de novo para tirar):</p><div class="add-lista">
        ${ativos.map(a => { const tem = l.add.some(x => x.id === a.id);
          return `<button class="add-linha ${tem ? "on" : ""}" data-m="addchip" data-id="${a.id}"><span>${tem ? "✅" : "⬜"} ${esc(a.nome)}</span><strong>+ ${dinheiro(Number(a.preco))}</strong></button>`; }).join("")}</div></div>` : ""}
      ${l.bebida ? "" : `<label class="mesa-obs-rot">📝 Observação</label>
      <input class="campo mesa-obs" data-m="obs" value="${esc(l.obs)}" placeholder="Algum detalhe?" maxlength="140">`}
    </div>`).join("") : `<p class="vazio">Nenhum item ainda. Toque nos produtos para colocar aqui.</p>`;
  const total = comanda.reduce((s, l) => s + totalLinha(l), 0), qtd = comanda.reduce((s, l) => s + l.qtd, 0);
  $("mesaTotal").textContent = dinheiro(total);
  if ($("mesaCardapio").childElementCount) desenharMesaCardapio();
  // barrinha do celular: mostra a comanda e leva até ela
  $("mesaBarra").classList.toggle("escondido", !qtd);
  $("mesaBarra").innerHTML = `<span>🧾 Comanda · ${qtd} ${qtd === 1 ? "item" : "itens"}</span><strong>${dinheiro(total)} ▸</strong>`;
}
// resumo do que mudou no produto (aparece mesmo com o "Tirar, adicional..." fechado)
function mudancas(l) {
  const partes = [];
  if (l.sem.length) partes.push("sem " + l.sem.map(esc).join(", "));
  l.add.forEach(a => partes.push("+ " + (a.qtd > 1 ? a.qtd + "x " : "") + esc(a.nome)));
  return partes.join(" · ");
}
$("mesaItens").addEventListener("toggle", e => {
  const d = e.target; if (!d.classList || !d.classList.contains("mesa-mudar")) return;
  const l = comanda[d.closest("[data-n]").dataset.n]; if (l) l.aberto = d.open;
}, true);
$("mesaCats").addEventListener("click", e => {
  const c = e.target.closest("[data-ir]"); if (c) $(c.dataset.ir).scrollIntoView({ behavior: "smooth", block: "start" });
});
// números das mesas para tocar (em vez de digitar)
$("mesaNums").innerHTML = Array.from({ length: 6 }, (_, i) => `<button type="button" class="chip-cat" data-mesa="${i + 1}">${i + 1}</button>`).join("");
const marcarMesa = () => $("mesaNums").querySelectorAll("[data-mesa]").forEach(b => b.classList.toggle("marcado", b.dataset.mesa === $("mesaNum").value.trim()));
$("mesaNums").addEventListener("click", e => {
  const b = e.target.closest("[data-mesa]"); if (!b) return;
  $("mesaNum").value = $("mesaNum").value.trim() === b.dataset.mesa ? "" : b.dataset.mesa; marcarMesa();
});
$("mesaNum").addEventListener("input", marcarMesa);
$("mesaBarra").onclick = () => $("mesaComanda").scrollIntoView({ behavior: "smooth", block: "start" });
$("mesaItens").addEventListener("click", e => {
  const b = e.target.closest("button[data-m]"); if (!b) return;
  const l = comanda[b.closest("[data-n]").dataset.n];
  if (b.dataset.m === "tam") l.tam = l.tam === b.dataset.v ? "" : b.dataset.v;
  if (b.dataset.m === "cor") l.cor = l.cor === b.dataset.v ? "" : b.dataset.v;
  if (b.dataset.m === "mais") l.qtd++;
  if (b.dataset.m === "menos") { l.qtd--; if (l.qtd <= 0) comanda.splice(comanda.indexOf(l), 1); }
  if (b.dataset.m === "sem") { const v = b.dataset.v; l.sem = l.sem.includes(v) ? l.sem.filter(x => x !== v) : l.sem.concat(v); }
  if (b.dataset.m === "painel") l.painel = l.painel === b.dataset.v ? null : b.dataset.v;   // abre um, fecha o outro
  if (b.dataset.m === "addchip") {   // toca para colocar, toca de novo para tirar
    const a = adicionais.find(x => String(x.id) === b.dataset.id);
    const k = l.add.findIndex(x => x.id === a.id);
    if (k >= 0) l.add.splice(k, 1); else l.add.push({ id: a.id, nome: a.nome, preco: Number(a.preco), qtd: 1 });
  }
  if (b.dataset.m === "tiraadd") { const a = l.add[b.dataset.k]; a.qtd > 1 ? a.qtd-- : l.add.splice(b.dataset.k, 1); }
  desenharComanda();
});
$("mesaItens").addEventListener("change", e => {
  const el = e.target; const box = el.closest("[data-n]"); if (!box) return;
  const l = comanda[box.dataset.n];
  if (el.dataset.m === "add" && el.value) {
    const a = adicionais.find(x => String(x.id) === el.value);
    const ja = l.add.find(x => x.id === a.id);
    if (ja) ja.qtd++; else l.add.push({ id: a.id, nome: a.nome, preco: Number(a.preco), qtd: 1 });
    desenharComanda();
  }
  if (el.dataset.m === "obs") { l.obs = el.value.trim(); desenharComanda(); }
});
$("mesaPag").addEventListener("click", e => {
  const b = e.target.closest(".opcao"); if (!b) return;
  pagMesa = b.dataset.valor;
  $("mesaPag").querySelectorAll(".opcao").forEach(o => o.classList.toggle("marcada", o === b));
});
$("mesaEnviar").onclick = async () => {
  const erro = $("mesaErro"); erro.textContent = "";
  document.querySelectorAll(".mesa-obs").forEach(el => { comanda[el.closest("[data-n]").dataset.n].obs = el.value.trim(); });
  const nomeCli = $("mesaNome").value.trim();
  const mesa = $("mesaNum").value.trim() || (nomeCli ? ("Balcão · " + nomeCli).slice(0, 20) : "Balcão");   // mesa é opcional
  if (!comanda.length) { erro.textContent = ehVendaLoja() ? "Coloque pelo menos um produto na venda." : "Coloque pelo menos um item na comanda."; return; }
  const semEscolha = comanda.find(l => ((l.tams || []).length && !l.tam) || ((l.cores || []).length && !l.cor));
  if (semEscolha) { erro.textContent = `Escolha ${(semEscolha.tams || []).length && !semEscolha.tam ? "o tamanho" : "a cor"} de ${semEscolha.nome}.`; return; }
  if (pagMesa === "A prazo" && !$("mesaNome").value.trim()) { erro.textContent = "Para vender a prazo, escreva o nome do cliente."; $("mesaNome").focus(); return; }
  let trocoMsg = "", trCmd = null;
  if (pagMesa === "Dinheiro") {
    const totalCmd = comanda.reduce((s, l) => s + totalLinha(l), 0);
    trCmd = await pedirTroco(totalCmd, nomeMesa(mesa));
    if (!trCmd) return;
    if (trCmd.troco > 0) trocoMsg = ` · Troco: ${dinheiro(trCmd.troco)} 💵`;
  }
  const botao = $("mesaEnviar"); botao.disabled = true; botao.textContent = "Enviando...";
  const pedido = {
    tipo: "mesa", mesa, cliente_nome: nomeCli || (/^\d+$/.test(mesa) ? null : "Balcão"), pagamento: pagMesa,
    observacao: $("mesaObs").value.trim(),
    itens: comanda.map(l => ({ tipo: l.tipo, id: l.id, qtd: l.qtd, sem: l.sem, add: l.add.map(a => ({ id: a.id, qtd: a.qtd })),
      tam: l.tam || "", cor: l.cor || "",
      obs: [l.tam ? "Tamanho " + l.tam : "", l.cor ? "Cor " + l.cor : "", l.obs].filter(Boolean).join(" · ").slice(0, 140) }))
  };
  const { data, error } = await banco.rpc("criar_pedido", { p: pedido });
  botao.disabled = false; botao.textContent = ehVendaLoja() ? "Registrar venda" : "Enviar pedido";
  if (error || !data || !data.length) {
    const m = error ? error.message || "" : "";
    erro.textContent = m.includes("SEM_ESTOQUE") ? "Acabou o estoque de: " + m.split("SEM_ESTOQUE:")[1]
      : m.includes("ITEM_INDISPONIVEL") ? "Um item da comanda está em falta. Tire ele e tente de novo."
      : m.includes("SO_PAINEL") ? "Entre no painel de novo (saia e entre) e tente outra vez."
      : m.includes("DADOS_INVALIDOS") ? "Confira a mesa e o pagamento."
      : "Não deu para enviar. Confira a internet e tente de novo.";
    return;
  }
  const { pedido_id, pedido_numero } = data[0];
  if (ehVendaLoja() && !["Pagar no final", "A prazo"].includes(pagMesa)) {
    await banco.from("pedidos").update({ status: "finalizado", pago: true, pago_em: new Date().toISOString() }).eq("id", pedido_id);
  }
  if (trCmd) {
    const totSrv = Number(data[0].pedido_total) || trCmd.total;   // o total oficial vem do banco
    trCmd.total = totSrv; trCmd.troco = Math.max(0, Math.round((trCmd.recebido - totSrv) * 100) / 100);
    trocoMsg = trCmd.troco > 0 ? ` · Troco: ${dinheiro(trCmd.troco)} 💵` : "";
    trocoMsg += await lancarTroco(nomeMesa(mesa) + " #" + pedido_numero, trCmd);
  }
  aviso(ehVendaLoja() ? `Venda #${pedido_numero} registrada ✅${trocoMsg}` : `Pedido #${pedido_numero} (${nomeMesa(mesa)}) enviado! 🍽️${trocoMsg}`);
  if ($("mesaImprimir").checked) {
    const { data: pd } = await banco.from("pedidos").select("*").eq("id", pedido_id).maybeSingle();
    if (pd) imprimirComanda(pd);
  }
  orcamentoVirouVenda();
  comanda = []; $("mesaNum").value = ""; $("mesaNome").value = ""; if ($("mesaTel")) $("mesaTel").value = ""; $("mesaObs").value = ""; marcarMesa();
  desenharComanda(); carregarEstoque(); carregarCardapio();   // atualiza o estoque por tamanho/cor
};


/* ---------- A prazo (fiado) em aberto ---------- */
async function carregarPrazo() {
  const { data, error } = await banco.from("pedidos").select("*")
    .eq("pagamento", "A prazo").eq("pago", false).neq("status", "cancelado").order("criado_em", { ascending: true });
  if (error) { $("listaPrazo").innerHTML = ""; $("blocoPrazoCx").classList.add("escondido"); return; }
  const total = data.reduce((s, p) => s + Number(p.total), 0);
  // na aba Caixa: lista simples com o botão "Pago"
  $("blocoPrazoCx").classList.toggle("escondido", !data.length);
  $("listaPrazoCx").innerHTML = data.map(p => `<div class="prazo-cx" data-id="${p.id}">
      <div class="prazo-cx-topo"><span><strong>${esc(p.cliente_nome)}</strong> <small>#${p.numero} · ${new Date(p.criado_em).toLocaleDateString("pt-BR")}</small></span>
        <strong>${dinheiro(p.total)}</strong><button class="b-pago" data-abrir-pago="${p.id}">✅ Pago</button></div>
      <div class="prazo-cx-formas escondido" id="formas-${p.id}"><span>Pagou em:</span>
        <button class="b-pago" data-recebi="${p.id}" data-forma="Dinheiro">💵 Dinheiro</button>
        <button class="b-pago" data-recebi="${p.id}" data-forma="Pix">💠 Pix</button>
        <button class="b-pago" data-recebi="${p.id}" data-forma="Cartão de débito">💳 Débito</button>
        <button class="b-pago" data-recebi="${p.id}" data-forma="Cartão de crédito">💳 Crédito</button></div>
    </div>`).join("") + (data.length ? `<div class="linha-lista"><span><strong>Total a receber</strong></span><strong>${dinheiro(total)}</strong></div>` : "");
  $("listaPrazo").innerHTML = data.length
    ? data.map(p => `<div class="linha-lista" data-id="${p.id}">
        <span><strong>${esc(p.cliente_nome)}</strong> · #${p.numero}${p.mesa ? " · mesa " + esc(p.mesa) : ""} · ${new Date(p.criado_em).toLocaleDateString("pt-BR")}</span>
        <span style="display:flex;gap:8px;align-items:center"><strong>${dinheiro(p.total)}</strong>
          <span class="recebi-em">Recebi em:
            <button class="btn-sec" data-recebi="${p.id}" data-forma="Dinheiro">💵 Dinheiro</button>
            <button class="btn-sec" data-recebi="${p.id}" data-forma="Pix">💠 Pix</button>
            <button class="btn-sec" data-recebi="${p.id}" data-forma="Cartão de débito">💳 Débito</button>
            <button class="btn-sec" data-recebi="${p.id}" data-forma="Cartão de crédito">💳 Crédito</button></span></span>
      </div>`).join("") + `<div class="linha-lista"><span><strong>Total a receber</strong></span><strong>${dinheiro(total)}</strong></div>`
    : `<p class="vazio">Ninguém devendo. 🎉</p>`;
}
$("listaPrazoCx").addEventListener("click", e => {
  const a = e.target.closest("[data-abrir-pago]"); if (a) $("formas-" + a.dataset.abrirPago).classList.toggle("escondido");
});
$("listaPrazo").addEventListener("click", e => receberPrazo(e));
$("listaPrazoCx").addEventListener("click", e => receberPrazo(e));
async function receberPrazo(e) {
  const b = e.target.closest("[data-recebi]"); if (!b) return;
  const forma = b.dataset.forma || "Dinheiro";
  const { data: ped } = await banco.from("pedidos").select("*").eq("id", b.dataset.recebi).maybeSingle();
  if (!ped) return;
  let trPrazo = null;
  if (forma === "Dinheiro") { trPrazo = await pedirTroco(ped.total, ped.cliente_nome + " · #" + ped.numero); if (!trPrazo) return; }
  else if (!confirm(`Recebeu ${dinheiro(ped.total)} de ${ped.cliente_nome} em ${forma}?`)) return;
  b.disabled = true;
  const { error } = await banco.from("pedidos").update({ pago: true, pago_em: new Date().toISOString() }).eq("id", ped.id);
  if (deuErro(error)) { b.disabled = false; return; }
  // fiado recebido em dinheiro entra sozinho no caixa aberto
  let extra = "";
  if (forma === "Dinheiro") {
    const { data: cx } = await banco.from("caixas").select("*").order("aberto_em", { ascending: false }).limit(5);
    const aberto = (cx || []).find(c => !c.fechado_em);
    if (aberto) {
      const { error: e2 } = await banco.from("caixa_movimentos").insert({ caixa_id: aberto.id, tipo: "entrada", valor: Number(ped.total),
        descricao: ("📒 A prazo recebido: " + ped.cliente_nome + " #" + ped.numero).slice(0, 120) });
      extra = e2 ? " (lance a entrada no caixa à mão)" : " e entrou no caixa 💵";
    } else extra = " (o caixa está fechado: lance a entrada quando abrir)";
  }
  if (trPrazo) extra += await lancarTroco("A prazo " + ped.cliente_nome + " #" + ped.numero, trPrazo);
  aviso("A prazo recebido ✅" + (trPrazo && trPrazo.troco > 0 ? ` · Troco: ${dinheiro(trPrazo.troco)}` : "") + extra); carregarPrazo();
  if (secaoAtual === "caixa") carregarCaixa();
}



/* ---------- Lembrete da mensalidade do site (config.js → MENSALIDADE) ---------- */
async function mostrarMensalidade() {
  const M = Object.assign({}, C.MENSALIDADE || {}, lojaInfo ? { VALOR: lojaInfo.mensalidade, DIA_VENCIMENTO: lojaInfo.vencimento_dia } : {}), el = $("faixaMensalidade");
  if (!el || !lojaInfo || !(Number(M.VALOR) > 0)) return;
  // data de hoje no horário de Brasília
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const hoje = new Date(br.getFullYear(), br.getMonth(), br.getDate());
  const venc = (ano, mes) => new Date(ano, mes, Math.min(Number(M.DIA_VENCIMENTO) || 10, new Date(ano, mes + 1, 0).getDate()));
  // vencimento mais próximo: o deste mês, o do mês que vem ou o do mês passado
  const opcoes = [-1, 0, 1].map(k => venc(hoje.getFullYear(), hoje.getMonth() + k));
  const dia = 86400000, antes = Number(M.AVISAR_DIAS_ANTES ?? 5), depois = Number(M.AVISAR_DIAS_DEPOIS ?? 5);
  const v = opcoes.find(d => (d - hoje) / dia <= antes && (hoje - d) / dia <= depois);
  if (!v) return;
  const chave = "mensalidade_paga_" + v.getFullYear() + "-" + (v.getMonth() + 1);
  if (ler(chave, false)) return;
  const comp = v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0");
  try { const r = await banco.rpc("mensalidade_paga", { p_competencia: comp }); if (r.data === true) return; } catch (e) {}
  const falta = Math.round((v - hoje) / dia);
  const quando = falta > 1 ? `vence em ${falta} dias (dia ${v.getDate()})` : falta === 1 ? `vence amanhã (dia ${v.getDate()})`
    : falta === 0 ? "vence hoje" : `venceu dia ${v.getDate()}`;
  const pixTxt = M.CHAVE_PIX ? ` Pix: <strong>${esc(M.CHAVE_PIX)}</strong>${M.NOME ? " (" + esc(M.NOME) + ")" : ""}.` : "";
  el.className = "faixa-mensalidade" + (falta < 0 ? " atrasada" : "");
  el.innerHTML = `<span>💳 A mensalidade Prisma (<strong>${dinheiro(Number(M.VALOR) || 0)}</strong>) ${quando}.${pixTxt}</span>
    <span class="faixa-mensalidade-botoes">
      ${M.CHAVE_PIX ? `<button class="btn-sec" id="mensCopiar">📋 Copiar chave</button>` : ""}
      ${M.WHATSAPP ? `<a class="btn-sec" target="_blank" href="${linkWhats("Olá! Segue o comprovante da mensalidade Prisma da " + lojaInfo.nome + ".", M.WHATSAPP)}">💬 Enviar comprovante</a>` : ""}
      <button class="btn-sec" id="mensPaguei">Já paguei</button>
    </span>`;
  if ($("mensCopiar")) $("mensCopiar").onclick = async () => {
    const ok = await copiarTexto(String(M.CHAVE_PIX).trim());
    $("mensCopiar").textContent = ok ? "✅ Copiada!" : "Copie a chave ao lado";
  };
  $("mensPaguei").onclick = () => { guardar(chave, true); el.classList.add("escondido"); };
}


/* =========================================================
   CAIXA — dinheiro na gaveta, entradas e saídas
   ========================================================= */
let caixaAtual = null, caixaResumo = null;
const dataHoraCaixa = d => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const lerValor = id => { const n = parseFloat(String($(id).value).replace(/\./g, "").replace(",", ".")); return isNaN(n) ? null : Math.round(n * 100) / 100; };

// "Recebido" anotado à mão no caixa (venda no balcão). Pix e cartão não entram na gaveta.
const RECEBIDO = { dinheiro: "💵 Recebido em dinheiro", pix: "💠 Recebido no Pix", debito: "💳 Recebido no cartão de débito", credito: "💳 Recebido no cartão de crédito" };
// lançamentos do troco: só detalham a venda em dinheiro (a venda já entra na gaveta pelo pedido)
const DETALHE = { recebido: "🧾 Recebido em dinheiro · ", troco: "🪙 Troco devolvido · " };
const ehDetalhe = m => [DETALHE.recebido, DETALHE.troco].some(t => String(m.descricao || "").startsWith(t));
const foraDaGaveta = m => m.tipo === "entrada" && [RECEBIDO.pix, "💳 Recebido no cartão"].some(t => String(m.descricao || "").startsWith(t));
const somaMov = (movs, t) => movs.filter(m => m.tipo === "entrada" && String(m.descricao || "").startsWith(t)).reduce((s, m) => s + Number(m.valor), 0);

function resumoCaixa(c, movs, peds) {
  const vale = peds.filter(p => p.status !== "cancelado");
  const pag = p => String(p.pagamento || "");
  const grupo = f => { const l = vale.filter(f); return { n: l.length, v: l.reduce((s, p) => s + Number(p.total), 0) }; };
  const r = {
    inicial: Number(c.valor_inicial) || 0,
    dinheiro: grupo(p => pag(p) === "Dinheiro"),
    dinEntrega: grupo(p => pag(p) === "Dinheiro" && p.tipo !== "mesa"),
    dinMesa: grupo(p => pag(p) === "Dinheiro" && p.tipo === "mesa"),
    pix: grupo(p => pag(p) === "Pix"),
    cartao: grupo(p => pag(p).startsWith("Cartão")),
    debito: grupo(p => pag(p) === "Cartão de débito"),
    credito: grupo(p => pag(p).startsWith("Cartão") && pag(p) !== "Cartão de débito"),   // "Cartão" sem dizer qual conta como crédito
    prazo: grupo(p => pag(p) === "A prazo"),
    noFinal: grupo(p => pag(p) === "Pagar no final"),
    entradas: movs.filter(m => m.tipo === "entrada" && !foraDaGaveta(m) && !ehDetalhe(m)).reduce((s, m) => s + Number(m.valor), 0),
    recDinheiro: somaMov(movs, RECEBIDO.dinheiro), recPix: somaMov(movs, RECEBIDO.pix), recDebito: somaMov(movs, RECEBIDO.debito), recCredito: somaMov(movs, RECEBIDO.credito),
    saidas: movs.filter(m => m.tipo === "saida" && !ehDetalhe(m)).reduce((s, m) => s + Number(m.valor), 0),
    total: vale.reduce((s, p) => s + Number(p.total), 0), pedidos: vale.length
  };
  r.recebido = r.recDinheiro + r.recPix + r.recDebito + r.recCredito;
  // Pix e cartão recebidos no caixa somam junto com os do site (valor e quantidade)
  const nMovDe = t => movs.filter(m => m.tipo === "entrada" && String(m.descricao || "").startsWith(t)).length;
  r.pixTudo = { n: r.pix.n + nMovDe(RECEBIDO.pix), v: r.pix.v + r.recPix };
  r.debitoTudo = { n: r.debito.n + nMovDe(RECEBIDO.debito), v: r.debito.v + r.recDebito };
  r.creditoTudo = { n: r.credito.n + nMovDe(RECEBIDO.credito), v: r.credito.v + r.recCredito };
  // a prazo pago em dinheiro (aparece numa linha separada na gaveta)
  r.prazoRec = movs.filter(m => m.tipo === "entrada" && /^📒 (A prazo|Fiado) recebido/.test(String(m.descricao || ""))).reduce((s, m) => s + Number(m.valor), 0);
  r.total += r.recebido;
  r.naGaveta = Math.round((r.inicial + r.dinheiro.v + r.entradas - r.saidas) * 100) / 100;
  return r;
}

async function carregarCaixa() {
  const box = $("caixaConteudo");
  const { data: cx, error } = await banco.from("caixas").select("*").order("aberto_em", { ascending: false }).limit(10);
  if (error) { box.innerHTML = `<div class="bloco"><p class="dica">Para usar o caixa, rode no Supabase o código do caixa.</p></div>`; return; }
  caixaAtual = (cx || []).find(c => !c.fechado_em) || null;
  const historico = (cx || []).filter(c => c.fechado_em);
  const htmlHistorico = historico.length ? `<div class="bloco"><h3>Caixas fechados</h3>${historico.map(c => {
      const esp = c.resumo ? Number(c.resumo.naGaveta) : null, cont = c.valor_contado != null ? Number(c.valor_contado) : null;
      const dif = esp != null && cont != null ? Math.round((cont - esp) * 100) / 100 : null;
      return `<div class="linha-lista"><span>${dataHoraCaixa(c.aberto_em)} → ${dataHoraCaixa(c.fechado_em)}${c.resumo ? ` · vendeu <strong>${dinheiro(c.resumo.total)}</strong>` : ""}</span>
        <span>esperado ${esp != null ? dinheiro(esp) : "—"} · contado ${cont != null ? dinheiro(cont) : "—"}${dif != null ? ` · <strong class="${dif < 0 ? "dif-menos" : dif > 0 ? "dif-mais" : ""}">${dif === 0 ? "certinho ✅" : (dif > 0 ? "sobrou " : "faltou ") + dinheiro(Math.abs(dif))}</strong>` : ""}</span></div>`;
    }).join("")}</div>` : "";

  if (!caixaAtual) {
    box.innerHTML = `<div class="bloco caixa-abrir">
        <h3 class="titulo-serif">Abrir o caixa</h3>
        <p class="dica" style="margin-top:6px">Abra o caixa no começo do expediente. Coloque quanto dinheiro tem na gaveta para troco.</p>
        <div class="linha-form" style="margin-top:10px">
          <label style="flex:0 0 220px">Dinheiro para troco (R$)<input class="campo" id="cxInicial" inputmode="decimal" placeholder="Ex.: 100,00"></label>
          <button class="btn-principal curto" id="cxAbrir" style="align-self:flex-end">Abrir caixa</button>
        </div>
      </div>${htmlHistorico}`;
    $("cxAbrir").onclick = async () => {
      const v = lerValor("cxInicial") ?? 0;
      if (v < 0) return aviso("Valor inválido.", true);
      $("cxAbrir").disabled = true;
      const { error } = await banco.from("caixas").insert({ valor_inicial: v });
      if (deuErro(error)) { $("cxAbrir").disabled = false; return; }
      aviso("Caixa aberto 💵"); carregarCaixa();
    };
    return;
  }

  const ab = caixaAtual.aberto_em, tAb = Date.parse(ab);
  const [{ data: movs }, { data: pedsTodos }] = await Promise.all([
    banco.from("caixa_movimentos").select("*").eq("caixa_id", caixaAtual.id).order("criado_em", { ascending: false }),
    // pedidos feitos com o caixa aberto + contas de mesa pagas com o caixa aberto (mesmo se pediram antes)
    banco.from("pedidos").select("*").or(`criado_em.gte."${ab}",pago_em.gte."${ab}"`)
  ]);
  const peds = (pedsTodos || []).filter(p => Date.parse(p.criado_em) >= tAb || (p.pago_em && Date.parse(p.pago_em) >= tAb));
  const contasPagas = peds.filter(p => p.tipo === "mesa" && p.pago && p.pago_em && Date.parse(p.pago_em) >= tAb)
    .sort((a, b) => Date.parse(b.pago_em) - Date.parse(a.pago_em));
  const r = caixaResumo = resumoCaixa(caixaAtual, movs || [], peds);
  const linha = (a, b, cls = "") => `<div class="linha-lista ${cls}"><span>${a}</span><strong>${b}</strong></div>`;
  const nMov = (movs || []).length;
  box.innerHTML = `
    <div class="caixa-saldo">
      <span>💵 Dinheiro no caixa agora</span>
      <strong>${dinheiro(r.naGaveta)}</strong>
      <small>Vendido hoje: ${dinheiro(r.total)} · aberto em ${dataHoraCaixa(caixaAtual.aberto_em)}</small>
    </div>

    <div class="cx-acoes">
      <button class="cx-grande cx-tirar" id="cxAbrirSaida">➖ Retirada</button>
      <button class="cx-grande cx-colocar" id="cxAbrirEntrada">➕ Receber</button>
    </div>

    <div class="bloco escondido" id="cxForm">
      <h3 id="cxFormTitulo">Retirada</h3>
      <div class="linha-form" style="margin-top:8px">
        <label style="flex:0 0 150px">Valor (R$)<input class="campo" id="cxValor" inputmode="decimal" placeholder="0,00"></label>
        <label style="flex:1;min-width:180px">Motivo <span class="dica">(opcional)</span><input class="campo" id="cxMotivo" maxlength="120" placeholder="Ex.: compra de pão"></label>
      </div>
      <div class="cx-rapidos">
        ${["🛒 Compras", "🛵 Entregador", "🪙 Troco", "🏦 Retirada para o cofre"].map(t => `<button type="button" class="chip-rapido" data-lado="saida" data-motivo="${t}">${t}</button>`).join("")}
        ${[RECEBIDO.dinheiro, RECEBIDO.pix, RECEBIDO.debito, RECEBIDO.credito, "📒 A prazo recebido"].map(t => `<button type="button" class="chip-rapido" data-lado="entrada" data-motivo="${t}">${t}</button>`).join("")}
      </div>
      <p class="dica escondido" id="cxAvisoFora">💡 Pix e cartão ficam anotados no caixa, mas <strong>não mudam o dinheiro da gaveta</strong>.</p>
      <div class="linha-form" style="margin-top:10px">
        <button class="btn-principal curto" id="cxConfirmar">Confirmar</button>
        <button class="btn-sec" id="cxCancelarForm">Cancelar</button>
      </div>
    </div>

    <details class="bloco cx-detalhe" id="cxDetalhes">
      <summary>📋 Detalhes do caixa</summary>
      <div class="caixa-grade" style="margin-top:10px">
        <div>
          <h3>Dinheiro na gaveta</h3>
          ${linha("Troco inicial", dinheiro(r.inicial))}
          ${linha(`Vendas em dinheiro (${r.dinheiro.n})`, "+ " + dinheiro(r.dinheiro.v))}
          ${linha("Recebido em dinheiro", "+ " + dinheiro(r.entradas - r.prazoRec))}
          ${linha("A prazo recebido", "+ " + dinheiro(r.prazoRec))}
          ${linha("Tirado", "− " + dinheiro(r.saidas), "saida")}
          ${linha("= Dinheiro no caixa", dinheiro(r.naGaveta), "total")}
        </div>
        <div>
          <h3>Vendas (${r.pedidos} pedidos)</h3>
          ${linha(`💵 Dinheiro (entregas) (${r.dinEntrega.n})`, dinheiro(r.dinEntrega.v))}
          ${r.dinMesa.n ? linha(`🍽️ Dinheiro (mesas) (${r.dinMesa.n})`, dinheiro(r.dinMesa.v)) : ""}
          ${linha(`💠 Pix (${r.pixTudo.n})`, dinheiro(r.pixTudo.v))}
          ${linha(`💳 Cartão de débito (${r.debitoTudo.n})`, dinheiro(r.debitoTudo.v))}
          ${linha(`💳 Cartão de crédito (${r.creditoTudo.n})`, dinheiro(r.creditoTudo.v))}
          ${r.recDinheiro ? linha("💵 Recebido no balcão (dinheiro)", dinheiro(r.recDinheiro)) : ""}
          ${r.prazo.n ? linha(`📒 A prazo (${r.prazo.n})`, dinheiro(r.prazo.v)) : ""}
          ${r.noFinal.n ? linha(`⏳ Mesa, ainda sem pagar (${r.noFinal.n})`, dinheiro(r.noFinal.v)) : ""}
          ${linha("Total vendido", dinheiro(r.total), "total")}
        </div>
      </div>
      ${contasPagas.length ? `<h3 style="margin-top:12px">Contas de mesa pagas (${contasPagas.length})</h3>
        ${contasPagas.map(p => `<div class="linha-lista"><span>${dataHoraCaixa(p.pago_em)} · 🍽️ ${esc(nomeMesa(p.mesa))} · ${String(p.pagamento) === "Dinheiro" ? "💵" : String(p.pagamento) === "Pix" ? "💠" : "💳"} ${esc(p.pagamento)}</span><strong class="${String(p.pagamento) === "Dinheiro" ? "dif-mais" : ""}">+ ${dinheiro(p.total)}</strong></div>`).join("")}` : ""}
      <h3 style="margin-top:12px">Dinheiro tirado e recebido (${nMov})</h3>
      ${nMov ? (movs || []).map(m => `
        <div class="linha-lista"><span>${dataHoraCaixa(m.criado_em)} · ${esc(m.descricao || (m.tipo === "saida" ? "Tirado" : "Recebido"))}</span>
          <span style="display:flex;gap:8px;align-items:center"><strong class="${m.tipo === "saida" ? "dif-menos" : foraDaGaveta(m) || ehDetalhe(m) ? "" : "dif-mais"}">${m.tipo === "saida" ? "− " : "+ "}${dinheiro(m.valor)}${foraDaGaveta(m) ? ' <small class="dica">(fora da gaveta)</small>' : ehDetalhe(m) ? ' <small class="dica">(detalhe da venda)</small>' : ""}</strong>
          <button class="mini del" data-apagar-mov="${m.id}" aria-label="Apagar">🗑</button></span></div>`).join("") : `<p class="vazio">Nada ainda.</p>`}
    </details>

    <button class="cx-grande cx-fechar" id="cxAbrirFechar">🔒 Fechar o caixa</button>
    <div class="bloco escondido" id="cxFechamento">
      <h3>Fechar o caixa</h3>
      <p class="dica">Se quiser, conte o dinheiro da gaveta e escreva o total. Pode deixar em branco.</p>
      <div class="linha-form" style="margin-top:10px">
        <label style="flex:0 0 220px">Dinheiro contado (R$) <span class="dica">(opcional)</span><input class="campo" id="cxContado" inputmode="decimal" placeholder="0,00"></label>
        <button class="btn-principal curto" id="cxFechar" style="align-self:flex-end">Fechar caixa</button>
      </div>
      <p id="cxDiferenca" style="margin-top:8px;font-weight:800"></p>
      <details class="cx-notas">
        <summary>🧮 Contar as notas (o painel soma para você)</summary>
        <div class="cx-notas-grade">
          ${[200, 100, 50, 20, 10, 5, 2].map(n => `<label>Notas de R$ ${n}<input class="campo" data-nota="${n}" inputmode="numeric" placeholder="0"></label>`).join("")}
          <label>Moedas (total em R$)<input class="campo" id="cxMoedas" inputmode="decimal" placeholder="0,00"></label>
        </div>
        <p class="dica" id="cxSomaNotas"></p>
      </details>
    </div>
    ${htmlHistorico ? htmlHistorico.replace('<div class="bloco"><h3>Caixas fechados</h3>', '<details class="bloco cx-detalhe"><summary>🗂️ Caixas anteriores</summary>').replace(/<\/div>$/, "</details>") : ""}`;

  // tirar / colocar dinheiro: abre um formulário pequeno
  let tipoForm = "saida";
  const abrirForm = t => {
    tipoForm = t;
    $("cxForm").classList.remove("escondido");
    $("cxFormTitulo").textContent = t === "saida" ? "➖ Retirada" : "➕ Receber";
    $("cxConfirmar").className = "btn-principal curto" + (t === "saida" ? " cx-saida" : "");
    $("cxValor").value = ""; $("cxMotivo").value = "";
    $("cxMotivo").placeholder = t === "saida" ? "Ex.: compra de material" : "Ex.: venda no balcão";
    box.querySelectorAll("[data-motivo]").forEach(x => { x.classList.remove("marcado"); x.classList.toggle("escondido", x.dataset.lado !== t); });
    $("cxAvisoFora").classList.add("escondido");
    $("cxValor").focus();
  };
  $("cxAbrirSaida").onclick = () => abrirForm("saida");
  $("cxAbrirEntrada").onclick = () => abrirForm("entrada");
  $("cxCancelarForm").onclick = () => $("cxForm").classList.add("escondido");
  $("cxAbrirFechar").onclick = () => { $("cxFechamento").classList.toggle("escondido"); $("cxContado").focus(); };

  const p_nome = p => p.tipo === "mesa" ? "a conta da " + nomeMesa(p.mesa) : "o pedido #" + p.numero;
  const lancar = tipo => async () => {
    const v = lerValor("cxValor");
    if (!v || v <= 0) return aviso("Escreva o valor.", true);
    const motivo = $("cxMotivo").value.trim();
    // evita lançar duas vezes: pedido/conta de mesa com o mesmo valor já entra no caixa sozinho
    if (tipo === "entrada") {
      const ja = peds.find(p => p.status !== "cancelado" && !["A prazo", "Pagar no final"].includes(String(p.pagamento))
        && Math.abs(Number(p.total) - v) < 0.01 && Date.now() - Date.parse(p.pago_em || p.criado_em) < 3 * 3600000);
      if (ja && !confirm(`Atenção: ${p_nome(ja)} de ${dinheiro(v)} (${ja.pagamento}) já entrou no caixa sozinho.\n\nSe for o mesmo dinheiro, toque em Cancelar.\nSe for outra venda, toque em OK.`)) return;
    }
    const { error } = await banco.from("caixa_movimentos").insert({ caixa_id: caixaAtual.id, tipo, valor: v, descricao: motivo });
    if (deuErro(error)) return;
    aviso(tipo === "saida" ? "Retirada anotada ✅" : "Recebido anotado ✅"); carregarCaixa();
  };
  box.querySelectorAll("[data-motivo]").forEach(c => c.onclick = () => {
    $("cxMotivo").value = c.dataset.motivo;
    box.querySelectorAll("[data-motivo]").forEach(x => x.classList.toggle("marcado", x === c));
    $("cxAvisoFora").classList.toggle("escondido", !foraDaGaveta({ tipo: "entrada", descricao: c.dataset.motivo }));
    $("cxValor").focus();
  });
  $("cxConfirmar").onclick = () => lancar(tipoForm)();
  box.querySelectorAll("[data-apagar-mov]").forEach(b => b.onclick = async () => {
    if (!confirm("Apagar este lançamento?")) return;
    const { error } = await banco.from("caixa_movimentos").delete().eq("id", b.dataset.apagarMov);
    if (deuErro(error)) return;
    await carregarCaixa(); if ($("cxDetalhes")) $("cxDetalhes").open = true;   // continua com os detalhes abertos
  });
  const somarNotas = () => {
    let s = 0;
    box.querySelectorAll("[data-nota]").forEach(i => { s += (parseInt(i.value, 10) || 0) * Number(i.dataset.nota); });
    s += lerValor("cxMoedas") || 0;
    s = Math.round(s * 100) / 100;
    $("cxSomaNotas").textContent = "Total contado: " + dinheiro(s);
    $("cxContado").value = s.toFixed(2).replace(".", ",");
    $("cxContado").oninput();
  };
  box.querySelectorAll("[data-nota], #cxMoedas").forEach(i => i.oninput = somarNotas);
  $("cxContado").oninput = () => {
    const v = lerValor("cxContado"), el = $("cxDiferenca");
    if (v == null) { el.textContent = ""; return; }
    const d = Math.round((v - r.naGaveta) * 100) / 100;
    el.className = d < 0 ? "dif-menos" : d > 0 ? "dif-mais" : "";
    el.textContent = d === 0 ? "Certinho ✅" : (d > 0 ? "Sobrou " : "Faltou ") + dinheiro(Math.abs(d));
  };
  $("cxFechar").onclick = async () => {
    const v = lerValor("cxContado");
    if (!confirm("Fechar o caixa agora?")) return;
    const { error } = await banco.from("caixas").update({ fechado_em: new Date().toISOString(), valor_contado: v, resumo: r }).eq("id", caixaAtual.id);
    if (deuErro(error)) return;
    aviso("Caixa fechado ✅"); carregarCaixa();
  };
}

/* =========================================================
   RELATÓRIO EM PDF (botão "📄 Salvar em PDF" ao lado do CSV)
   ========================================================= */
(function () {
  const btn = document.createElement("button");
  btn.className = "btn-sec"; btn.id = "relPdf"; btn.type = "button";
  btn.textContent = "📄 Salvar em PDF";
  $("relCsv").insertAdjacentElement("afterend", btn);
  $("relCsv").style.display = "none";

  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const lista = await buscarPeriodo(); if (!lista) return;
      if (!lista.length) return aviso("Nenhum pedido no período.", true);
      const [de, ate] = periodo();
      const fmt = d => d.toLocaleDateString("pt-BR");
      const fim = new Date(+ate - 1);
      const titPer = fmt(de) === fmt(fim) ? fmt(de) : fmt(de) + " a " + fmt(fim);
      const nomeArq = "Relatorio " + (cfg.nome || "loja") + " " + titPer.replace(/\//g, "-");

      const validos = lista.filter(p => p.status !== "cancelado");
      const cancel = lista.length - validos.length;
      const soma = (arr, f) => arr.reduce((s, p) => s + Number(f(p) || 0), 0);
      const fat = soma(validos, p => p.total);
      const porPag = {}, porItem = {}, porDia = {}, porTipo = { entrega: 0, retirada: 0, mesa: 0 };
      validos.forEach(p => {
        porPag[p.pagamento] = (porPag[p.pagamento] || 0) + Number(p.total);
        porTipo[p.tipo] = (porTipo[p.tipo] || 0) + 1;
        const d = new Date(p.criado_em).toLocaleDateString("pt-BR");
        porDia[d] = porDia[d] || { n: 0, v: 0 }; porDia[d].n++; porDia[d].v += Number(p.total);
        (p.itens || []).forEach(i => { porItem[i.nome] = porItem[i.nome] || { q: 0, v: 0 }; porItem[i.nome].q += i.qtd; porItem[i.nome].v += i.preco * i.qtd; });
      });
      const top = Object.entries(porItem).sort((a, b) => b[1].q - a[1].q).slice(0, 15);
      const lin = (a, b) => `<tr><td>${a}</td><td class="n">${b}</td></tr>`;
      const tipoTxt = p => p.tipo === "entrega" ? "Entrega" : p.tipo === "mesa" ? esc(nomeMesa(p.mesa)) : "Retirada";
      const stTxt = { novo: "Novo", andamento: "Em andamento", finalizado: "Finalizado", cancelado: "Cancelado" };

      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(nomeArq)}</title><style>
        @page{size:A4;margin:14mm}
        *{box-sizing:border-box}
        body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111;margin:0}
        h1{font-size:20px;margin:0}
        h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #16a34a;padding-bottom:3px}
        .sub{color:#555;margin:2px 0 10px}
        .cards{display:flex;flex-wrap:wrap;gap:8px}
        .card{border:1px solid #ccc;border-radius:6px;padding:6px 10px;min-width:120px}
        .card small{display:block;color:#555}.card b{font-size:15px}
        table{width:100%;border-collapse:collapse}
        td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
        th{background:#f3f3f3}
        .n{text-align:right;white-space:nowrap}
        .canc td{color:#999;text-decoration:line-through}
        .duas{display:flex;gap:16px}.duas>div{flex:1}
        tr{page-break-inside:avoid}
      </style></head><body>
        <h1>${esc(String(cfg.nome || "").toUpperCase())} — Relatório de vendas</h1>
        <p class="sub">Período: <b>${esc(titPer)}</b> · Gerado em ${new Date().toLocaleString("pt-BR")}</p>
        <div class="cards">
          <div class="card"><small>Faturamento</small><b>${dinheiro(fat)}</b></div>
          <div class="card"><small>Pedidos</small><b>${validos.length}</b></div>
          <div class="card"><small>Ticket médio</small><b>${dinheiro(validos.length ? fat / validos.length : 0)}</b></div>
          <div class="card"><small>Descontos dados</small><b>${dinheiro(soma(validos, p => p.desconto))}</b></div>
          <div class="card"><small>Taxas de entrega</small><b>${dinheiro(soma(validos, p => p.taxa))}</b></div>
          <div class="card"><small>Cancelados</small><b>${cancel}</b></div>
        </div>
        <div class="duas">
          <div><h2>Por forma de pagamento</h2><table>
            ${Object.entries(porPag).map(([k, v]) => lin(esc(k), dinheiro(v))).join("") || lin("Sem vendas", "")}
            ${lin("🛵 Entregas", porTipo.entrega)}${lin("🏪 Retiradas", porTipo.retirada)}${lin("🍽️ Balcão / mesa", porTipo.mesa)}
          </table></div>
          <div><h2>Por dia</h2><table><tr><th>Dia</th><th class="n">Pedidos</th><th class="n">Faturamento</th></tr>
            ${Object.entries(porDia).map(([d, x]) => `<tr><td>${d}</td><td class="n">${x.n}</td><td class="n">${dinheiro(x.v)}</td></tr>`).join("")}
          </table></div>
        </div>
        <h2>Mais vendidos</h2><table><tr><th>Item</th><th class="n">Qtd.</th><th class="n">Valor</th></tr>
          ${top.map(([n, x]) => `<tr><td>${esc(n)}</td><td class="n">${x.q}</td><td class="n">${dinheiro(x.v)}</td></tr>`).join("") || `<tr><td colspan="3">Sem vendas.</td></tr>`}
        </table>
        <h2>Lista de pedidos (${lista.length})</h2><table>
          <tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Tipo</th><th>Pagamento</th><th>Status</th><th class="n">Total</th></tr>
          ${lista.map(p => `<tr class="${p.status === "cancelado" ? "canc" : ""}"><td>#${esc(p.numero)}</td><td>${new Date(p.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td><td>${esc(p.cliente_nome || "")}</td><td>${tipoTxt(p)}</td><td>${esc(p.pagamento || "")}</td><td>${stTxt[p.status] || esc(p.status)}</td><td class="n">${dinheiro(p.total)}</td></tr>`).join("")}
        </table>
      </body></html>`;

      let q = $("quadroRelatorio");
      if (q) q.remove();
      q = document.createElement("iframe");
      q.id = "quadroRelatorio";
      q.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
      document.body.appendChild(q);
      q.contentDocument.open(); q.contentDocument.write(html); q.contentDocument.close();
      setTimeout(() => {
        try { q.contentWindow.focus(); q.contentWindow.print(); }
        catch (x) { aviso("Não consegui abrir a janela do PDF.", true); }
      }, 300);
      aviso("Em \"Destino\", escolha \"Salvar como PDF\" 📄");
    } finally {
      btn.disabled = false;
    }
  };
})();


/* =========================================================
   CONTAS DAS MESAS — soma sozinha os pedidos "Pagar no final" de cada mesa
   ========================================================= */
let contasMesas = {};
async function carregarContas() {
  const el = $("listaContas"); if (!el) return;
  const { data, error } = await banco.from("pedidos").select("*")
    .eq("tipo", "mesa").eq("pago", false).eq("pagamento", "Pagar no final").neq("status", "cancelado")
    .order("criado_em", { ascending: true });
  if (error) return;
  contasMesas = {};
  (data || []).forEach(p => { (contasMesas[p.mesa] = contasMesas[p.mesa] || []).push(p); });
  const mesas = Object.keys(contasMesas).sort((a, b) => Number(a) - Number(b));
  $("blocoContas").classList.toggle("escondido", !mesas.length);
  el.innerHTML = mesas.length ? mesas.map(m => {
    const lista = contasMesas[m];
    const total = lista.reduce((s, p) => s + Number(p.total), 0);
    const itens = lista.flatMap(p => p.itens || []);
    return `<div class="conta-card">
      <div class="conta-card-topo"><strong>🍽️ ${esc(nomeMesa(m))}</strong><span>${lista.length} pedido${lista.length > 1 ? "s" : ""} · desde ${hora(new Date(lista[0].criado_em))}</span></div>
      <ul>${itens.map(i => `<li><span>${i.qtd}x ${esc(i.nome)}${(i.add || []).length ? ` <small>+ ${esc(i.add.map(a => a.nome).join(", "))}</small>` : ""}</span><span>${dinheiro(i.preco * i.qtd)}</span></li>`).join("")}</ul>
      <div class="conta-card-total"><span>Total</span><strong>${dinheiro(total)}</strong></div>
      <div class="conta-card-botoes">
        <span>Fechar conta, pago em:</span>
        <button class="b-pago" data-fechar-conta="${esc(m)}" data-forma="Dinheiro">💵 Dinheiro</button>
        <button class="b-pago" data-fechar-conta="${esc(m)}" data-forma="Pix">💠 Pix</button>
        <button class="b-pago" data-fechar-conta="${esc(m)}" data-forma="Cartão de débito">💳 Débito</button>
        <button class="b-pago" data-fechar-conta="${esc(m)}" data-forma="Cartão de crédito">💳 Crédito</button>
        <button class="btn-sec" data-fechar-conta="${esc(m)}" data-forma="A prazo">📒 A prazo</button>
        <button class="btn-sec" data-imprimir-conta="${esc(m)}">🖨️ Imprimir conta</button>
      </div>
    </div>`;
  }).join("") : `<p class="vazio">Nenhuma mesa com conta aberta.</p>`;
}
$("listaContas").addEventListener("click", async e => {
  const imp = e.target.closest("[data-imprimir-conta]");
  if (imp) {
    const m = imp.dataset.imprimirConta, lista = contasMesas[m] || [];
    const total = lista.reduce((s, p) => s + Number(p.total), 0);
    imprimirComanda({ numero: "Conta", tipo: "mesa", mesa: m, cliente_nome: "Conta: " + nomeMesa(m), telefone: "",
      itens: lista.flatMap(p => p.itens || []), subtotal: total, desconto: lista.reduce((s, p) => s + Number(p.desconto || 0), 0),
      taxa: 0, total, pagamento: "Conta da mesa", criado_em: new Date().toISOString() });
    return;
  }
  const b = e.target.closest("[data-fechar-conta]"); if (!b) return;
  const m = b.dataset.fecharConta, forma = b.dataset.forma, lista = contasMesas[m] || [];
  if (!lista.length) return;
  const total = lista.reduce((s, p) => s + Number(p.total), 0);
  let mudar, trConta = null;
  if (forma === "A prazo") {
    const nome = (prompt(`${nomeMesa(m)}: ${dinheiro(total)} a prazo.\nNome de quem vai pagar depois:`) || "").trim();
    if (!nome) return;
    mudar = { pagamento: "A prazo", cliente_nome: nome };
  } else {
    if (forma === "Dinheiro") {
      trConta = await pedirTroco(total, "Conta de " + nomeMesa(m));
      if (!trConta) return;
    } else if (!confirm(`Fechar a conta de ${nomeMesa(m)} (${dinheiro(total)}) pago em ${forma}?`)) return;
    mudar = { pagamento: forma, pago: true, pago_em: new Date().toISOString() };
  }
  b.disabled = true;
  for (const p of lista) {
    const { error } = await banco.from("pedidos").update(mudar).eq("id", p.id);
    if (deuErro(error)) { b.disabled = false; return; }
  }
  const obsTroco = trConta ? await lancarTroco(nomeMesa(m), trConta) : "";
  aviso(`Conta de ${nomeMesa(m)} fechada ✅` + (trConta && trConta.troco > 0 ? ` · Troco: ${dinheiro(trConta.troco)}` : "") + obsTroco);
  carregarContas(); carregarPedidos(); carregarCaixa();
});


/* ---------- Menu simples: abas do dia a dia + "☰ Mais" ---------- */
(() => {
  const extra = $("menuExtra"), botao = $("menuMais");
  const abrir = on => { extra.classList.toggle("escondido", !on); botao.classList.toggle("ativa", on); guardar("menu_mais", on); };
  abrir(!!ler("menu_mais", false));
  botao.onclick = () => abrir(extra.classList.contains("escondido"));
  // avisa no "Mais" quando o estoque está acabando
  const marcar = () => $("nMais").classList.toggle("escondido", ["nEstoque", "nBaixo", "nDesp"].every(id => $(id).classList.contains("escondido")));
  ["nEstoque", "nBaixo", "nDesp"].forEach(id => new MutationObserver(marcar).observe($(id), { attributes: true, attributeFilter: ["class"] }));
  marcar();
})();


/* =========================================================
   LINKS DA LOJA e QR CODE DAS MESAS (aba Configurações)
   ========================================================= */
(() => {
  const base = location.origin + location.pathname.replace(/[^/]*$/, "");
  const preencher = () => {
    if (!LOJA || !$("lkCatalogo")) return;
    $("lkCatalogo").value = base + LOJA;
    $("lkPainel").value = base + "admin.html?loja=" + LOJA;
  };
  preencher();
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-copiar]"); if (!b) return;
    const ok = await copiarTexto($(b.dataset.copiar).value);
    b.textContent = ok ? "✅ Copiado!" : "Copie ao lado";
    setTimeout(() => b.textContent = "📋 Copiar", 2000);
  });

  let codigoMesa = null;
  async function pegarCodigo() {
    if (codigoMesa) return codigoMesa;
    const { data, error } = await banco.from("mesa_codigos").select("codigo").maybeSingle();
    if (deuErro(error) || !data) return null;
    return (codigoMesa = data.codigo);
  }
  const imagemQr = link => "https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=" + encodeURIComponent(link);
  async function gerar() {
    const cod = await pegarCodigo(); if (!cod) return null;
    const n = Math.max(1, Math.min(60, parseInt($("qrQtd").value, 10) || 1));
    const lista = Array.from({ length: n }, (_, i) => ({ n: i + 1, link: base + "?loja=" + LOJA + "&mesa=" + (i + 1) + "&t=" + cod }));
    $("qrLista").innerHTML = lista.map(m => `<div class="qr-card"><img src="${imagemQr(m.link)}" alt="QR Code da mesa ${m.n}" loading="lazy"><strong>Mesa ${m.n}</strong></div>`).join("");
    return lista;
  }
  if ($("qrGerar")) $("qrGerar").onclick = gerar;

  // aviso no celular (ntfy)
  if ($("cfNtfyGerar")) $("cfNtfyGerar").onclick = () => {
    const rnd = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
    $("cfNtfy").value = "prisma-" + (LOJA || "loja") + "-" + rnd;
    aviso("Código criado. Agora toque em Salvar dados 👇");
  };
  if ($("cfNtfyTestar")) $("cfNtfyTestar").onclick = async () => {
    const t = $("cfNtfy").value.trim();
    if (!t) return aviso("Primeiro gere o código.", true);
    try {
      await fetch("https://ntfy.sh/" + encodeURIComponent(t), { method: "POST", headers: { Title: "Teste da Prisma ✦" }, body: "Se apareceu no celular, está funcionando!" });
      aviso("Aviso de teste enviado 📲");
    } catch (e) { aviso("Não deu para enviar o teste.", true); }
  };
  if ($("qrImprimir")) $("qrImprimir").onclick = async () => {
    const lista = await gerar(); if (!lista) return;
    const nome = esc(cfg.nome || "");
    const w = window.open("", "_blank");
    if (!w) return aviso("Libere as janelas (pop-up) para imprimir.", true);
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>QR Codes das mesas</title><style>
      body{font-family:Arial,sans-serif;margin:0}.g{display:grid;grid-template-columns:repeat(2,1fr);gap:10mm;padding:10mm}
      .c{border:1px dashed #999;border-radius:8px;padding:6mm;text-align:center;page-break-inside:avoid}
      .c img{width:55mm;height:55mm}.c b{display:block;font-size:22px;margin-top:3mm}.c small{display:block;color:#555}
    </style></head><body><div class="g">${lista.map(m => `<div class="c"><small>${nome}</small><img src="${imagemQr(m.link)}"><b>Mesa ${m.n}</b><small>Aponte a câmera e faça seu pedido</small></div>`).join("")}</div>
    </body></html>`);
    w.document.close();
    let imprimiu = false;
    const imprimir = () => { if (imprimiu) return; imprimiu = true; try { w.print(); } catch (e) {} };
    w.addEventListener("load", () => setTimeout(imprimir, 800));
    setTimeout(imprimir, 2500);   // garantia, se o "load" já tiver passado
  };
})();



/* =========================================================
   RESUMO COM GRÁFICOS (aba 📈 Resumo)
   ========================================================= */
const umDia = 86400000;
const meiaNoite = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const curto = v => v >= 1000 ? "R$ " + (v / 1000).toFixed(1).replace(".", ",") + "mil" : "R$ " + Math.round(v);

async function carregarResumo() {
  const hoje0 = meiaNoite(new Date());
  const desde = new Date(hoje0.getTime() - 29 * umDia);
  const { data, error } = await banco.from("pedidos").select("criado_em,total,itens,status")
    .gte("criado_em", desde.toISOString()).neq("status", "cancelado").limit(5000);
  if (deuErro(error)) return;
  const ps = (data || []).map(p => Object.assign(p, { t: new Date(p.criado_em) }));
  const entre = (a, b) => ps.filter(p => p.t >= a && p.t < b);
  const soma = l => l.reduce((s, p) => s + Number(p.total), 0);
  const amanha0 = new Date(hoje0.getTime() + umDia), ontem0 = new Date(hoje0.getTime() - umDia);
  const hoje = entre(hoje0, amanha0), ontem = entre(ontem0, hoje0);
  const dias = [];
  for (let i = 6; i >= 0; i--) {
    const a = new Date(hoje0.getTime() - i * umDia), l = entre(a, new Date(a.getTime() + umDia));
    dias.push({ a, v: soma(l), n: l.length });
  }
  const v7 = dias.reduce((s, d) => s + d.v, 0), n7 = dias.reduce((s, d) => s + d.n, 0);
  const vh = soma(hoje), vo = soma(ontem);
  const comp = vo > 0 ? Math.round((vh - vo) / vo * 100) : null;
  const card = (rot, val, sub, cls, subCls) => `<div class="card-r ${cls || ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub ${subCls || ""}">${sub}</div>` : ""}</div>`;
  $("resCards").innerHTML =
    card("Vendas hoje", dinheiro(vh), comp === null ? "ontem: " + dinheiro(vo) : (comp >= 0 ? "▲ " : "▼ ") + Math.abs(comp) + "% em relação a ontem", "dest", comp === null ? "" : comp >= 0 ? "sobe" : "desce") +
    card("Pedidos hoje", hoje.length, "ontem: " + ontem.length) +
    card("Valor médio por pedido", dinheiro(n7 ? v7 / n7 : 0), "nos últimos 7 dias") +
    card("Vendas em 7 dias", dinheiro(v7), n7 + " pedidos");

  // vendas por dia
  const nomesDia = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const maxD = Math.max(1, ...dias.map(d => d.v));
  $("resSemana").innerHTML = dias.map((d, i) => `<div class="col ${d.v === maxD && d.v > 0 ? "top" : ""}" title="${dinheiro(d.v)} · ${d.n} pedidos">
      <span class="vl">${d.v ? curto(d.v) : ""}</span><div class="bar" style="height:${d.v / maxD * 100}%"></div>
      <span class="lb">${i === 6 ? "hoje" : nomesDia[d.a.getDay()]}</span></div>`).join("");

  // horário de pico
  const porHora = Array(24).fill(0);
  ps.forEach(p => porHora[p.t.getHours()]++);
  const usadas = porHora.map((n, h) => ({ h, n })).filter(x => x.n);
  if (!usadas.length) { $("resPico").innerHTML = `<p class="vazio" style="width:100%">Ainda sem pedidos para mostrar.</p>`; $("resPicoTxt").textContent = ""; }
  else {
    const de = Math.min(...usadas.map(x => x.h)), ate = Math.max(...usadas.map(x => x.h));
    const maxH = Math.max(...porHora), pico = porHora.indexOf(maxH);
    const horas = []; for (let h = de; h <= ate; h++) horas.push(h);
    $("resPico").innerHTML = horas.map(h => `<div class="col ${h === pico ? "top" : ""}" title="${porHora[h]} pedidos">
        <span class="vl">${porHora[h] || ""}</span><div class="bar" style="height:${porHora[h] / maxH * 100}%"></div><span class="lb">${h}h</span></div>`).join("");
    $("resPicoTxt").innerHTML = `🔥 O horário mais movimentado é das <strong>${pico}h às ${pico + 1}h</strong>.`;
  }

  // mais vendidos
  const cont = {};
  ps.forEach(p => (p.itens || []).forEach(i => {
    const c = cont[i.nome] || (cont[i.nome] = { qtd: 0, valor: 0 });
    c.qtd += Number(i.qtd) || 0; c.valor += (Number(i.preco) || 0) * (Number(i.qtd) || 0);
  }));
  const top = Object.entries(cont).sort((a, b) => b[1].qtd - a[1].qtd).slice(0, 5);
  const maxT = top.length ? top[0][1].qtd : 1;
  $("resTop").innerHTML = top.length ? top.map(([nome, c], i) => `<div class="top-linha">
      <div class="tl"><span><strong>${i + 1}º</strong> ${esc(nome)}</span><span class="dica">${c.qtd} vendidos · <strong style="color:var(--branco)">${dinheiro(c.valor)}</strong></span></div>
      <div class="barra-bg"><i style="width:${Math.max(4, c.qtd / maxT * 100)}%"></i></div></div>`).join("")
    : `<p class="vazio">Ainda sem vendas nos últimos 30 dias.</p>`;
}


/* =========================================================
   DESPESAS E LUCRO (aba 💸)
   ========================================================= */
let despesas = [];
const doisD = n => String(n).padStart(2, "0");
const dataISO = d => d.getFullYear() + "-" + doisD(d.getMonth() + 1) + "-" + doisD(d.getDate());
const dataBR = iso => { const [a, m, d] = String(iso).split("-"); return d + "/" + m; };

async function carregarDespesas(soAviso) {
  const hojeS = dataISO(new Date());
  if (!$("dMes").value) $("dMes").value = hojeS.slice(0, 7);
  if (!$("dVenc").value) $("dVenc").value = hojeS;
  const [a, m] = $("dMes").value.split("-").map(Number);
  const ini = new Date(a, m - 1, 1), fim = new Date(a, m, 1);
  const iniS = dataISO(ini), fimS = dataISO(fim);

  // aviso no menu: contas vencidas ou vencendo hoje
  const av = await banco.from("despesas").select("id", { count: "exact", head: true }).eq("pago", false).lte("vencimento", hojeS);
  if (!av.error) { $("nDesp").textContent = av.count; $("nDesp").classList.toggle("escondido", !av.count); }
  if (soAviso) return;

  const [d, pv, cx] = await Promise.all([
    banco.from("despesas").select("*").or(`and(vencimento.gte.${iniS},vencimento.lt.${fimS}),and(pago_em.gte.${iniS},pago_em.lt.${fimS}),and(pago.eq.false,vencimento.lt.${iniS})`).order("vencimento"),
    banco.from("pedidos").select("total").neq("status", "cancelado").gte("criado_em", ini.toISOString()).lt("criado_em", fim.toISOString()).limit(20000),
    banco.from("caixa_movimentos").select("valor,descricao").eq("tipo", "saida").gte("criado_em", ini.toISOString()).lt("criado_em", fim.toISOString())
  ]);
  if (d.error) {
    $("dLista").innerHTML = /despesas|relation|schema cache/i.test(d.error.message)
      ? `<p class="vazio">Falta rodar a <strong>atualização 3</strong> no Supabase.</p>` : `<p class="vazio">Não deu para carregar. Confira a internet.</p>`;
    return;
  }
  despesas = d.data || [];
  const vendas = (pv.data || []).reduce((s, p) => s + Number(p.total), 0);
  const saidas = (cx.data || []).filter(x => !ehDetalhe(x)).reduce((s, x) => s + Number(x.valor), 0);
  const pagasMes = despesas.filter(x => x.pago && x.pago_em >= iniS && x.pago_em < fimS);
  const gastos = pagasMes.reduce((s, x) => s + Number(x.valor), 0);
  const abertas = despesas.filter(x => !x.pago);
  const aPagar = abertas.reduce((s, x) => s + Number(x.valor), 0);
  const vencidas = abertas.filter(x => x.vencimento < hojeS).length;
  const lucro = vendas - gastos - saidas;
  const card = (rot, val, sub, cls) => `<div class="card-r ${cls || ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
  $("dCards").innerHTML =
    card("Vendas do mês", dinheiro(vendas), "pedidos não cancelados") +
    card("Despesas pagas", dinheiro(gastos), pagasMes.length + " conta" + (pagasMes.length === 1 ? "" : "s")) +
    card("Saídas do caixa", dinheiro(saidas), "retiradas e compras pelo caixa") +
    card(lucro >= 0 ? "Lucro do mês" : "Prejuízo do mês", dinheiro(Math.abs(lucro)), vendas ? Math.round(lucro / vendas * 100) + "% das vendas" : "", lucro >= 0 ? "lucro dest" : "prejuizo") +
    card("Falta pagar", dinheiro(aPagar), vencidas ? `⚠️ ${vencidas} vencida${vencidas > 1 ? "s" : ""}` : "nenhuma vencida");

  $("dLista").innerHTML = despesas.length ? despesas.map(x => {
    const st = x.pago ? `<span class="selo-d pago">✅ Paga ${x.pago_em ? dataBR(x.pago_em) : ""}</span>`
      : x.vencimento < hojeS ? `<span class="selo-d venc">⚠️ Vencida ${dataBR(x.vencimento)}</span>`
      : x.vencimento === hojeS ? `<span class="selo-d venc">Vence hoje</span>` : `<span class="selo-d aberta">Vence ${dataBR(x.vencimento)}</span>`;
    return `<div class="desp" data-id="${x.id}">
      <div class="d-info"><strong>${esc(x.descricao)}</strong><br><span class="dica">${esc(x.categoria)}</span></div>
      ${st}<span class="d-val">${dinheiro(x.valor)}</span>
      <span class="acoes-mini">${x.pago ? `<button class="mini" data-d="desfazer">↩ Desfazer</button>` : `<button class="mini sal" data-d="pagar">✅ Paguei</button>`}
      <button class="mini del" data-d="apagar">Apagar</button></span></div>`;
  }).join("") : `<p class="vazio">Nenhuma despesa neste mês. Lance aqui em cima.</p>`;
}
$("dMes").addEventListener("change", () => carregarDespesas());

$("dSalvar").onclick = async () => {
  const descricao = $("dDesc").value.trim();
  const valor = parseFloat(String($("dValor").value).replace(/\s|R\$/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (!descricao) return aviso("Escreva o que é a despesa.", true);
  if (!(valor > 0)) return aviso("Coloque o valor da despesa.", true);
  if (!$("dVenc").value) return aviso("Escolha a data de vencimento.", true);
  const pago = $("dPago").checked, hojeS = dataISO(new Date());
  $("dSalvar").disabled = true;
  const { error } = await banco.from("despesas").insert({ descricao, categoria: $("dCat").value, valor, vencimento: $("dVenc").value, pago, pago_em: pago ? hojeS : null });
  $("dSalvar").disabled = false;
  if (deuErro(error)) return;
  $("dDesc").value = ""; $("dValor").value = ""; $("dPago").checked = false;
  aviso("Despesa lançada!");
  carregarDespesas();
};

$("dLista").addEventListener("click", async e => {
  const b = e.target.closest("button[data-d]"); if (!b) return;
  const id = Number(b.closest("[data-id]").dataset.id);
  const x = despesas.find(d => d.id === id); if (!x) return;
  let r;
  if (b.dataset.d === "pagar") r = await banco.from("despesas").update({ pago: true, pago_em: dataISO(new Date()) }).eq("id", id);
  if (b.dataset.d === "desfazer") r = await banco.from("despesas").update({ pago: false, pago_em: null }).eq("id", id);
  if (b.dataset.d === "apagar") { if (!confirmar(`Apagar "${x.descricao}"?`)) return; r = await banco.from("despesas").delete().eq("id", id); }
  if (r && deuErro(r.error)) return;
  carregarDespesas();
});



/* =========================================================
   AVISOS DA PRISMA no painel da loja (loja suspensa e recados)
   ========================================================= */
async function mostrarAvisosPrisma() {
  if (lojaInfo && lojaInfo.suspensa) {
    const w = (C.MENSALIDADE || {}).WHATSAPP;
    $("faixaSuspensa").innerHTML = `<span>⛔ <strong>Sua loja está suspensa${lojaInfo.motivo_suspensao === "atraso" ? " por mensalidade atrasada" : ""}.</strong> O catálogo está fora do ar para os clientes. ${lojaInfo.motivo_suspensao === "atraso" ? "Assim que o pagamento for confirmado, ele volta sozinho." : ""}</span>
      ${w ? `<a class="btn-sec" target="_blank" href="${linkWhats("Olá! Sou da " + lojaInfo.nome + " e minha loja está suspensa. Pode me ajudar?", w)}">💬 Falar com a Prisma</a>` : ""}`;
    $("faixaSuspensa").classList.remove("escondido");
  }
  try {
    const { data } = await banco.rpc("meus_recados");
    const fechados = ler("recados_fechados", []);
    const lista = (data || []).filter(r => !fechados.includes(r.id));
    $("faixaRecados").innerHTML = lista.map(r => `<div class="faixa-recado" data-recado="${r.id}">
        <span><strong>Recado da Prisma:</strong> ${esc(r.texto)}</span><button class="btn-sec" data-fechar-recado="${r.id}">Ok, entendi</button></div>`).join("");
  } catch (e) {}
}
$("faixaRecados").addEventListener("click", e => {
  const b = e.target.closest("[data-fechar-recado]"); if (!b) return;
  const id = Number(b.dataset.fecharRecado);
  guardar("recados_fechados", ler("recados_fechados", []).concat(id).slice(-50));
  b.closest(".faixa-recado").remove();
});

/* ---------- Trocar minha senha (Configurações) ---------- */
if ($("tsSalvar")) $("tsSalvar").onclick = async () => {
  const s1 = $("tsSenha").value, s2 = $("tsSenha2").value;
  $("tsErro").textContent = "";
  if (s1.length < 8) return $("tsErro").textContent = "A senha precisa ter pelo menos 8 letras ou números.";
  if (s1 !== s2) return $("tsErro").textContent = "As duas senhas estão diferentes.";
  $("tsSalvar").disabled = true;
  const { error } = await banco.auth.updateUser({ password: s1 });
  if (!error) await banco.auth.signOut({ scope: "others" }).catch(() => {});   // derruba os outros aparelhos que estavam logados
  $("tsSalvar").disabled = false;
  if (error) return $("tsErro").textContent = /same|different/i.test(error.message) ? "A senha nova precisa ser diferente da atual." : "Não deu para trocar agora. Saia, entre de novo e tente outra vez.";
  $("tsSenha").value = ""; $("tsSenha2").value = "";
  aviso("Senha trocada ✅");
};

/* ---------- Lojas do tipo Catálogo: "Combos" vira "Kits" ---------- */
function kit(t) {
  if (!document.body.classList.contains("modelo-catalogo")) return t;
  return String(t).replace(/Combos/g, "Kits").replace(/COMBOS/g, "KITS").replace(/combos/g, "kits")
    .replace(/Combo/g, "Kit").replace(/COMBO/g, "KIT").replace(/combo/g, "kit");
}
function trocarPalavraCombo(el) {
  if (!el || !document.body.classList.contains("modelo-catalogo")) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (/combo/i.test(n.nodeValue)) n.nodeValue = kit(n.nodeValue); }
  el.querySelectorAll("[placeholder]").forEach(i => { if (/combo/i.test(i.placeholder)) i.placeholder = kit(i.placeholder); });
  // exemplos de loja (autopeças) no lugar dos de lanchonete
  if ($("cbNome")) $("cbNome").placeholder = "Ex.: Revisão, Troca de óleo";
  if ($("cbDesc")) $("cbDesc").placeholder = "Ex.: Filtro de óleo + filtro de ar + 4 litros de óleo";
}

/* ---------- Troco automático (pagamento em dinheiro) ----------
   Abre uma janela: a pessoa digita (ou toca) quanto recebeu e o troco aparece na hora.
   Devolve { recebido, troco } ou null se cancelar. */
function pedirTroco(total, quem) {
  total = Math.round(Number(total) * 100) / 100;
  return new Promise(resolve => {
    const j = $("janelaTroco");
    $("trQuem").textContent = quem || "";
    $("trTotal").textContent = dinheiro(total);
    $("trRecebido").value = ""; $("trErro").textContent = "";
    // atalhos: valor certinho e as notas que fazem sentido
    const notas = [...new Set([total, ...[5, 10, 20, 50, 100, 200].map(n => Math.ceil(total / n) * n).filter(v => v > total)])]
      .sort((a, b) => a - b).slice(0, 5);
    $("trNotas").innerHTML = notas.map((v, i) => `<button type="button" data-v="${v}">${i === 0 && v === total ? "Valor certo" : dinheiro(v)}</button>`).join("");
    const ler = () => { const v = num($("trRecebido").value); return isNaN(v) ? 0 : Math.round(v * 100) / 100; };
    const mostrar = () => {
      const r = ler(), t = Math.round((r - total) * 100) / 100;
      $("trTroco").textContent = r ? (t >= 0 ? dinheiro(t) : "faltam " + dinheiro(-t)) : "R$ 0,00";
      $("trResultado").classList.toggle("falta", r > 0 && t < 0);
      $("trResultado").classList.toggle("ok", r > 0 && t >= 0);
      $("trNotas").querySelectorAll("button").forEach(b => b.classList.toggle("on", Number(b.dataset.v) === r));
    };
    const fim = res => {
      j.classList.add("escondido");
      $("trRecebido").oninput = $("trNotas").onclick = $("trConfirmar").onclick = $("trFechar").onclick = j.onclick = $("trRecebido").onkeydown = null;
      resolve(res);
    };
    $("trRecebido").oninput = mostrar;
    $("trNotas").onclick = e => { const b = e.target.closest("button"); if (!b) return; $("trRecebido").value = Number(b.dataset.v).toFixed(2).replace(".", ","); mostrar(); };
    $("trConfirmar").onclick = () => {
      const r = ler() || total;   // vazio = recebeu o valor certo
      if (r < total) return $("trErro").textContent = "O valor recebido é menor que o total.";
      fim({ total, recebido: r, troco: Math.round((r - total) * 100) / 100 });
    };
    $("trRecebido").onkeydown = e => { if (e.key === "Enter") $("trConfirmar").click(); };
    $("trFechar").onclick = () => fim(null);
    j.onclick = e => { if (e.target === j) fim(null); };
    mostrar();
    j.classList.remove("escondido");
    setTimeout(() => $("trRecebido").focus(), 50);
  });
}

// lança no caixa aberto o detalhe do pagamento em dinheiro: quanto entrou e o troco que saiu
async function lancarTroco(onde, tr) {
  if (!tr) return "";
  const { data: cx } = await banco.from("caixas").select("id,fechado_em").order("aberto_em", { ascending: false }).limit(5);
  const aberto = (cx || []).find(c => !c.fechado_em);
  if (!aberto) return " (caixa fechado: o troco não foi lançado)";
  const linhas = [{ caixa_id: aberto.id, tipo: "entrada", valor: tr.recebido,
    descricao: (DETALHE.recebido + onde + " · total " + dinheiro(tr.total)).slice(0, 120) }];
  if (tr.troco > 0) linhas.push({ caixa_id: aberto.id, tipo: "saida", valor: tr.troco, descricao: (DETALHE.troco + onde).slice(0, 120) });
  const { error } = await banco.from("caixa_movimentos").insert(linhas);
  if (secaoAtual === "caixa") carregarCaixa();
  return error ? " (lance o troco no caixa à mão)" : "";
}

/* ---------- Lojas (Catálogo): a aba "Comanda" vira "Venda" (venda no balcão) ---------- */
function ehVendaLoja() { return document.body.classList.contains("modelo-catalogo"); }
function ajustarVendaLoja() {
  if (!ehVendaLoja()) return;
  const bt = document.querySelector('#menu [data-sec="mesa"]'); if (bt) bt.textContent = "Venda";
  const tit = document.querySelector("#mesaComanda h3"); if (tit) tit.textContent = "Venda no balcão";
  $("mesaEnviar").textContent = "Registrar venda";
  const imp = $("mesaImprimir").closest("label"); if (imp) imp.lastChild.nodeValue = " Imprimir o comprovante";
  $("mesaBusca").placeholder = "🔎 Procurar produto (nome, código ou marca)";
  if (pagMesa === "Pagar no final") {   // na loja, o cliente paga na hora: começa em Dinheiro
    pagMesa = "Dinheiro";
    $("mesaPag").querySelectorAll(".opcao").forEach(o => o.classList.toggle("marcada", o.dataset.valor === "Dinheiro"));
  }
}

// e-mails de senha: no máximo 1 por minuto neste aparelho (o Supabase também limita por hora)
function esperaEmail() {
  const falta = 60 - Math.floor((Date.now() - Number(ler("ultimo_email_enviado", 0))) / 1000);
  return falta > 0 ? `Espere ${falta} segundos para pedir outro e-mail.` : "";
}

/* ---------- Estoque por tamanho e cor (cadastro do produto) ---------- */
let gradeEditando = {};
const listaCampo = id => [...new Set(($(id).value || "").split(",").map(x => x.trim()).filter(Boolean))].slice(0, 30);
function desenharGrade() {
  const el = $("jpGrade"); if (!el) return;
  // guarda o que já foi digitado antes de redesenhar
  el.querySelectorAll("input[data-k]").forEach(i => { if (i.value !== "") gradeEditando[i.dataset.k] = Number(i.value); else delete gradeEditando[i.dataset.k]; });
  const tams = listaCampo("jpTamanhos"), cores = listaCampo("jpCores");
  if (!tams.length && !cores.length) { el.innerHTML = `<p class="dica">Preencha os tamanhos e/ou as cores acima para controlar o estoque de cada um.</p>`; return; }
  const linhas = tams.length ? tams : [""], colunas = cores.length ? cores : [""];
  const total = Object.values(gradeEditando).reduce((s, n) => s + (Number(n) || 0), 0);
  el.innerHTML = `<table><thead><tr><th></th>${colunas.map(c => `<th>${esc(c || "Quantidade")}</th>`).join("")}</tr></thead><tbody>
    ${linhas.map(t => `<tr><th>${esc(t || "—")}</th>${colunas.map(c => { const k = t + "|" + c, v = gradeEditando[k];
      return `<td><input class="campo" type="number" min="0" max="9999" inputmode="numeric" data-k="${esc(k)}" value="${v != null ? v : ""}" placeholder="—"></td>`; }).join("")}</tr>`).join("")}
    </tbody></table><p class="dica" style="margin-top:6px">${total ? `Total: <strong>${total}</strong> peça(s). Quando um tamanho/cor chega a 0, ele fica indisponível no catálogo.` : "Vazio = a loja não controla o estoque desse produto."}</p>`;
}
function lerGrade() {
  desenharGrade();
  const tams = listaCampo("jpTamanhos"), cores = listaCampo("jpCores");
  if (!tams.length && !cores.length) return null;
  const ks = []; (tams.length ? tams : [""]).forEach(t => (cores.length ? cores : [""]).forEach(c => ks.push(t + "|" + c)));
  if (!ks.some(k => gradeEditando[k] != null)) return null;   // nada preenchido: não controla
  const g = {}; ks.forEach(k => g[k] = Math.max(0, Math.min(9999, Math.round(Number(gradeEditando[k]) || 0))));
  return g;
}
["jpTamanhos", "jpCores"].forEach(id => { if ($(id)) $(id).addEventListener("change", desenharGrade); });
if ($("jpGrade")) $("jpGrade").addEventListener("input", e => {
  const i = e.target.closest("input[data-k]"); if (!i) return;
  if (i.value !== "") gradeEditando[i.dataset.k] = Number(i.value); else delete gradeEditando[i.dataset.k];
});
// quantas peças tem de um tamanho/cor (null = não controla)
function qtdGrade(l, t, c) {
  const p = produtos.find(x => x.id === l.id); const g = p && p.grade;
  if (!g || typeof g !== "object") return null;
  return Object.keys(g).filter(k => { const [kt, kc] = k.split("|"); return (t == null || kt === t) && (c == null || kc === c); })
    .reduce((s, k) => s + Math.max(0, Number(g[k]) || 0), 0);
}

/* =========================================================
   ORÇAMENTOS — monta na Venda/Comanda, salva, imprime, WhatsApp e vira venda
   ========================================================= */
let orcamentos = [], filtroOrc = "aberto", orcEmUso = null;
$("mesaOrcamento").onclick = async () => {
  const erro = $("mesaErro"); erro.textContent = "";
  if (!comanda.length) return erro.textContent = "Coloque os produtos antes de salvar o orçamento.";
  const itens = comanda.map(l => ({ tipo: l.tipo, id: l.id, nome: l.nome, qtd: l.qtd, preco: Number(l.preco) + l.add.reduce((s, a) => s + a.preco * a.qtd, 0),
    tam: l.tam || "", cor: l.cor || "", obs: [l.tam ? "Tamanho " + l.tam : "", l.cor ? "Cor " + l.cor : "", l.obs].filter(Boolean).join(" · ").slice(0, 140) }));
  const total = comanda.reduce((s, l) => s + totalLinha(l), 0);
  const dias = parseInt(prompt("Esse orçamento vale por quantos dias?", "7"), 10);
  if (!dias || dias < 1) return;
  const val = new Date(); val.setDate(val.getDate() + Math.min(dias, 90));
  const { data, error } = await banco.from("orcamentos").insert({
    cliente_nome: $("mesaNome").value.trim().slice(0, 80), telefone: ($("mesaTel") ? $("mesaTel").value : "").replace(/\D/g, "").slice(0, 13),
    itens, total: Math.round(total * 100) / 100, validade: val.toISOString().slice(0, 10), observacao: $("mesaObs").value.trim().slice(0, 500)
  }).select().single();
  if (error) return erro.textContent = /orcamentos|relation/i.test(error.message) ? "Falta rodar a atualização 14 no Supabase." : "Não deu para salvar. Tente de novo.";
  aviso(`Orçamento #${data.numero} salvo ✅`);
  comanda = []; $("mesaNome").value = ""; if ($("mesaTel")) $("mesaTel").value = ""; $("mesaObs").value = ""; desenharComanda();
  imprimirOrcamento(data);
};
async function carregarOrcamentos() {
  const { data, error } = await banco.from("orcamentos").select("*").order("criado_em", { ascending: false }).limit(300);
  if (error) { $("listaOrc").innerHTML = `<p class="vazio">Falta rodar a <strong>atualização 14</strong> no Supabase.</p>`; return; }
  orcamentos = data || [];
  const abertos = orcamentos.filter(o => o.status === "aberto").length;
  $("nOrc").textContent = abertos; $("nOrc").classList.toggle("escondido", !abertos);
  $("orcAba").textContent = ehVendaLoja() ? "Venda" : "Comanda";
  const hoje = new Date().toISOString().slice(0, 10);
  const lista = orcamentos.filter(o => o.status === filtroOrc);
  $("listaOrc").innerHTML = lista.length ? lista.map(o => {
    const vencido = o.status === "aberto" && o.validade && o.validade < hoje;
    return `<div class="orc-card" data-orc="${o.id}">
      <div class="orc-topo"><strong>Orçamento #${o.numero}</strong><span>${esc(o.cliente_nome || "Sem nome")}${o.telefone ? " · " + esc(telVisivel(o.telefone)) : ""}</span>
        <span class="${vencido ? "dif-menos" : "dica"}">${new Date(o.criado_em).toLocaleDateString("pt-BR")} · ${o.validade ? (vencido ? "venceu " : "vale até ") + o.validade.split("-").reverse().join("/") : ""}</span>
        <strong class="orc-total">${dinheiro(o.total)}</strong></div>
      <ul>${(o.itens || []).map(i => `<li>${i.qtd}x ${esc(i.nome)}${i.obs ? ` <small>(${esc(i.obs)})</small>` : ""} <span>${dinheiro(i.preco * i.qtd)}</span></li>`).join("")}</ul>
      <div class="orc-botoes">
        <button class="btn-sec" data-o="imprimir">🖨️ Imprimir / PDF</button>
        <button class="btn-sec" data-o="whats">💬 WhatsApp</button>
        ${o.status === "aberto" ? `<button class="btn-principal curto" data-o="venda">✅ Virar venda</button><button class="btn-sec" data-o="recusar">Recusado</button>` : `<button class="btn-sec" data-o="reabrir">Reabrir</button>`}
        <button class="mini del" data-o="apagar" aria-label="Apagar">🗑</button>
      </div></div>`;
  }).join("") : `<p class="vazio">Nenhum orçamento ${filtroOrc === "aberto" ? "em aberto" : filtroOrc === "aprovado" ? "aprovado" : "recusado"}.</p>`;
}
$("orcFiltro").addEventListener("click", e => {
  const b = e.target.closest("[data-f]"); if (!b) return;
  filtroOrc = b.dataset.f; $("orcFiltro").querySelectorAll(".opcao").forEach(x => x.classList.toggle("marcada", x === b)); carregarOrcamentos();
});
function textoOrcamento(o) {
  return `*Orçamento #${o.numero} — ${cfg.nome || ""}*\n` + (o.cliente_nome ? `Para: ${o.cliente_nome}\n` : "") + `\n` +
    (o.itens || []).map(i => `${i.qtd}x ${i.nome}${i.obs ? " (" + i.obs + ")" : ""} — ${dinheiro(i.preco * i.qtd)}`).join("\n") +
    `\n\n*Total: ${dinheiro(o.total)}*` + (o.validade ? `\nVálido até ${o.validade.split("-").reverse().join("/")}` : "") +
    (o.observacao ? `\n\n${o.observacao}` : "") + `\n\nPosso separar para você? 😊`;
}
function imprimirOrcamento(o) {
  const w = window.open("", "_blank"); if (!w) return aviso("Libere as janelas (pop-up) para imprimir.", true);
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Orçamento ${o.numero} - ${esc(cfg.nome || "")}</title><style>
    body{font:14px/1.5 Georgia,'Times New Roman',serif;color:#111;max-width:720px;margin:30px auto;padding:0 24px}
    h1{font-weight:400;font-style:italic;font-size:30px;margin:0}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:10px}
    table{width:100%;border-collapse:collapse;margin-top:18px}th,td{padding:8px 6px;border-bottom:1px solid #ddd;text-align:left}td.v,th.v{text-align:right}
    .tot{font-size:20px;text-align:right;margin-top:14px}.peq{color:#555;font-size:12px}.imp{margin-top:24px;padding:10px 18px;border:1px solid #111;background:#fff;cursor:pointer}
    @media print{.imp{display:none}body{margin:0 auto}}
  </style></head><body>
    <div class="top"><div><h1>${esc(cfg.nome || "")}</h1><div class="peq">${esc(cfg.endereco || "")}${cfg.whatsapp ? " · WhatsApp " + esc(telVisivel(cfg.whatsapp)) : ""}</div></div>
      <div style="text-align:right"><strong>ORÇAMENTO #${o.numero}</strong><div class="peq">${new Date(o.criado_em || Date.now()).toLocaleDateString("pt-BR")}${o.validade ? " · válido até " + o.validade.split("-").reverse().join("/") : ""}</div></div></div>
    ${o.cliente_nome ? `<p><strong>Cliente:</strong> ${esc(o.cliente_nome)}${o.telefone ? " · " + esc(telVisivel(o.telefone)) : ""}</p>` : ""}
    <table><thead><tr><th>Qtd</th><th>Produto</th><th class="v">Unitário</th><th class="v">Total</th></tr></thead><tbody>
      ${(o.itens || []).map(i => `<tr><td>${i.qtd}</td><td>${esc(i.nome)}${i.obs ? `<div class="peq">${esc(i.obs)}</div>` : ""}</td><td class="v">${dinheiro(i.preco)}</td><td class="v">${dinheiro(i.preco * i.qtd)}</td></tr>`).join("")}
    </tbody></table>
    <div class="tot">Total: <strong>${dinheiro(o.total)}</strong></div>
    ${o.observacao ? `<p><strong>Observação:</strong> ${esc(o.observacao)}</p>` : ""}
    <p class="peq">Valores sujeitos a alteração após a validade do orçamento.</p>
    <button class="imp">Imprimir / salvar em PDF</button>
  </body></html>`);
  w.document.close();
  const b = w.document.querySelector(".imp"); if (b) b.addEventListener("click", () => w.print());
}
$("listaOrc").addEventListener("click", async e => {
  const b = e.target.closest("[data-o]"); if (!b) return;
  const o = orcamentos.find(x => x.id === Number(b.closest("[data-orc]").dataset.orc)); if (!o) return;
  const acao = b.dataset.o;
  if (acao === "imprimir") return imprimirOrcamento(o);
  if (acao === "whats") return window.open(linkWhats(textoOrcamento(o), o.telefone || ""), "_blank");
  if (acao === "apagar") { if (!confirmar(`Apagar o orçamento #${o.numero}?`)) return; await banco.from("orcamentos").delete().eq("id", o.id); return carregarOrcamentos(); }
  if (acao === "recusar" || acao === "reabrir") { await banco.from("orcamentos").update({ status: acao === "recusar" ? "recusado" : "aberto" }).eq("id", o.id); return carregarOrcamentos(); }
  if (acao === "venda") {
    // coloca os itens na Venda/Comanda; quando registrar, o orçamento fica "aprovado"
    comanda = [];
    (o.itens || []).forEach(i => {
      if (i.tipo === "combo") { const c = combosMesa.find(x => x.id === i.id); if (c) comanda.push({ tipo: "combo", id: c.id, nome: kit("Combo ") + c.nome, preco: Number(c.preco), qtd: i.qtd, obs: "", sem: [], add: [], opcoes: false, ingr: [] }); return; }
      const p = produtos.find(x => x.id === i.id); if (!p) return;
      const lista = t => String(t || "").split(",").map(x => x.trim()).filter(Boolean);
      comanda.push({ tipo: "produto", id: p.id, nome: p.nome, bebida: false, preco: precoProd(p), qtd: i.qtd, obs: "", sem: [], add: [], opcoes: false, ingr: [],
        tams: lista(p.tamanhos), cores: lista(p.cores), tam: i.tam || "", cor: i.cor || "" });
    });
    orcEmUso = o.id;
    $("mesaNome").value = o.cliente_nome || ""; if ($("mesaTel")) $("mesaTel").value = o.telefone ? telVisivel(o.telefone) : "";
    document.querySelector('#menu [data-sec="mesa"]').click();
    desenharComanda();
    $("mesaOrcAviso").textContent = `Orçamento #${o.numero} carregado. Os preços são os de hoje. Toque em "${$("mesaEnviar").textContent}" para concluir.`;
    $("mesaOrcAviso").classList.remove("escondido");
  }
});
// quando a venda do orçamento é registrada, ele vira "aprovado"
async function orcamentoVirouVenda() {
  if (!orcEmUso) return;
  await banco.from("orcamentos").update({ status: "aprovado" }).eq("id", orcEmUso);
  orcEmUso = null; $("mesaOrcAviso").classList.add("escondido");
}

/* =========================================================
   CLIENTES — histórico, sumidos, melhores e "me avise quando chegar"
   ========================================================= */
let clientes = [], filtroCli = "todos";
async function carregarClientes() {
  const [pd, av] = await Promise.all([
    banco.from("pedidos").select("cliente_nome,telefone,total,criado_em,status").neq("status", "cancelado").neq("telefone", "").order("criado_em", { ascending: false }).limit(10000),
    banco.from("avisos_estoque").select("*").eq("avisado", false).order("criado_em")
  ]);
  const mapa = {};
  (pd.data || []).forEach(p => {
    const t = String(p.telefone || "").replace(/\D/g, ""); if (t.length < 10) return;
    const c = mapa[t] || (mapa[t] = { tel: t, nome: p.cliente_nome || "", pedidos: 0, total: 0, ultima: p.criado_em, primeira: p.criado_em });
    c.pedidos++; c.total += Number(p.total) || 0;
    if (p.criado_em > c.ultima) { c.ultima = p.criado_em; c.nome = p.cliente_nome || c.nome; }
    if (p.criado_em < c.primeira) c.primeira = p.criado_em;
  });
  clientes = Object.values(mapa);
  desenharClientes();
  desenharAvisos(av.error ? null : av.data || []);
}
function desenharClientes() {
  const dias = d => Math.floor((Date.now() - new Date(d)) / 86400000);
  const f = slug($("cliBusca").value).replace(/-/g, " ").trim(), fNum = $("cliBusca").value.replace(/\D/g, "");
  let lista = clientes.filter(c => (!f || slug(c.nome).replace(/-/g, " ").includes(f) || (fNum && c.tel.includes(fNum))));
  if (filtroCli === "sumidos") lista = lista.filter(c => dias(c.ultima) >= 30).sort((a, b) => b.total - a.total);
  else if (filtroCli === "melhores") lista = lista.sort((a, b) => b.total - a.total).slice(0, 30);
  else lista = lista.sort((a, b) => b.ultima.localeCompare(a.ultima));
  const sumidos = clientes.filter(c => dias(c.ultima) >= 30).length, voltaram = clientes.filter(c => c.pedidos > 1).length;
  $("cliCards").innerHTML = `<div class="card-r"><div class="rot">Clientes</div><div class="val">${clientes.length}</div></div>
    <div class="card-r"><div class="rot">Compraram mais de 1 vez</div><div class="val">${voltaram}</div></div>
    <div class="card-r ${sumidos ? "dest" : ""}"><div class="rot">Sumidos há 30+ dias</div><div class="val">${sumidos}</div></div>`;
  $("listaClientes").innerHTML = lista.length ? lista.slice(0, 200).map(c => `<div class="linha-lista cli-linha">
      <span><strong>${esc(c.nome || "Sem nome")}</strong> <small>${esc(telVisivel(c.tel))}</small><br>
        <small class="dica">${c.pedidos} pedido${c.pedidos > 1 ? "s" : ""} · ${dinheiro(c.total)} · última compra há ${dias(c.ultima)} dia${dias(c.ultima) === 1 ? "" : "s"}</small></span>
      <button class="btn-sec" data-cli="${c.tel}">💬 ${dias(c.ultima) >= 30 ? "Chamar de volta" : "WhatsApp"}</button></div>`).join("")
    : `<p class="vazio">${clientes.length ? "Ninguém nesse filtro." : "Os clientes aparecem aqui conforme os pedidos chegam."}</p>`;
}
$("cliBusca").addEventListener("input", desenharClientes);
$("cliFiltro").addEventListener("click", e => {
  const b = e.target.closest("[data-f]"); if (!b) return;
  filtroCli = b.dataset.f; $("cliFiltro").querySelectorAll(".opcao").forEach(x => x.classList.toggle("marcada", x === b)); desenharClientes();
});
$("listaClientes").addEventListener("click", e => {
  const b = e.target.closest("[data-cli]"); if (!b) return;
  const c = clientes.find(x => x.tel === b.dataset.cli); if (!c) return;
  const primeiro = (c.nome || "").split(" ")[0];
  const sumido = (Date.now() - new Date(c.ultima)) / 86400000 >= 30;
  const txt = sumido ? `Oi${primeiro ? ", " + primeiro : ""}! 😊 Aqui é da *${cfg.nome || ""}*. Sentimos sua falta! Tem novidade por aqui — dá uma olhada: ${location.origin}/${LOJA}`
    : `Oi${primeiro ? ", " + primeiro : ""}! 😊 Aqui é da *${cfg.nome || ""}*.`;
  window.open(linkWhats(txt, c.tel), "_blank");
});
function desenharAvisos(avs) {
  if (avs === null) { $("listaAvisos").innerHTML = `<p class="vazio">Falta rodar a <strong>atualização 14</strong> no Supabase.</p>`; return; }
  $("nAvisos").textContent = avs.length; $("nAvisos").classList.toggle("escondido", !avs.length);
  const grupos = {};
  avs.forEach(a => (grupos[a.produto_id] = grupos[a.produto_id] || []).push(a));
  const nome = id => (produtos.find(p => p.id === id) || {}).nome || id;
  $("listaAvisos").innerHTML = Object.keys(grupos).length ? Object.keys(grupos).map(id => `<div class="aviso-grupo">
      <strong>${esc(nome(id))}</strong> <small class="dica">${grupos[id].length} esperando</small>
      ${grupos[id].map(a => `<div class="linha-lista"><span>${esc(a.nome || "Cliente")} <small>${esc(telVisivel(a.telefone))}</small></span>
        <span style="display:flex;gap:6px"><button class="btn-sec" data-avisar="${a.id}">💬 Avisar</button><button class="mini" data-feito="${a.id}" title="Já avisei">✓</button></span></div>`).join("")}
    </div>`).join("") : `<p class="vazio">Ninguém esperando produto. 🎉</p>`;
  $("listaAvisos").onclick = async e => {
    const b = e.target.closest("[data-avisar],[data-feito]"); if (!b) return;
    const id = Number(b.dataset.avisar || b.dataset.feito), a = avs.find(x => x.id === id); if (!a) return;
    if (b.dataset.avisar) {
      const primeiro = (a.nome || "").split(" ")[0];
      window.open(linkWhats(`Oi${primeiro ? ", " + primeiro : ""}! 😊 Aqui é da *${cfg.nome || ""}*. O *${nome(a.produto_id)}* que você pediu para avisar *chegou*! Veja aqui: ${location.origin}/produto.html?loja=${LOJA}&item=${encodeURIComponent("produto:" + a.produto_id)}`, a.telefone), "_blank");
    }
    await banco.from("avisos_estoque").update({ avisado: true }).eq("id", id);
    carregarClientes();
  };
}

/* ---------- Termo de uso: aceite registrado no primeiro acesso ---------- */
const VERSAO_TERMOS = "v1";
let ehContaPrisma = false;
async function pedirTermos() {
  try {
    const { data: ses } = await banco.auth.getSession();
    const email = ses && ses.session && ses.session.user ? String(ses.session.user.email || "").toLowerCase() : "";
    if (!email || !lojaInfo) return;
    const { data, error } = await banco.from("termos_aceites").select("id").eq("loja_id", lojaInfo.id).eq("email", email).eq("versao", VERSAO_TERMOS).limit(1);
    if (error || (data && data.length)) return;   // sem a atualização 14 ou já aceitou
    const j = $("janelaTermos"); j.classList.remove("escondido");
    $("tmAceito").checked = false; $("tmAceitar").disabled = true;
    $("tmAceito").onchange = () => { $("tmAceitar").disabled = !$("tmAceito").checked; };
    $("tmAceitar").onclick = async () => {
      $("tmAceitar").disabled = true;
      const r = await banco.from("termos_aceites").insert({ loja_id: lojaInfo.id, email, versao: VERSAO_TERMOS });
      if (r.error && !/duplicate|unique/i.test(r.error.message)) { $("tmAceitar").disabled = false; return aviso("Não deu para salvar. Tente de novo.", true); }
      j.classList.add("escondido"); aviso("Obrigada! Termos aceitos ✅");
    };
  } catch (e) {}
}
