/* Prisma — painel da administradora: visão geral, lojas, mensalidades, financeiro, possíveis clientes, recados e ajustes */
const $ = id => document.getElementById(id);
let lojas = [], membros = [], resumo = {}, pagas = [], editando = null;
let fichas = {}, ajustes = {}, prospects = [], recados = [], fichaAtual = null;
const RESERVADOS = ["index", "produto", "carrinho", "pedido", "politica", "admin", "prisma", "readme", "manifest", "robots", "termos"];
const base = location.origin + location.pathname.replace(/[^/]*$/, "");
const DIA = 86400000;

function aviso(msg, ruim) {
  const t = $("toast"); t.textContent = msg; t.classList.toggle("ruim", !!ruim); t.classList.remove("escondido");
  clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.add("escondido"), 2800);
}
const num = v => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return isNaN(n) ? NaN : n; };
const emailsDe = id => membros.filter(x => x.loja_id === id).map(x => x.email);
let criouSenha = {}, acessosOk = false;
// e-mail do painel com o aviso "já criou a senha" ou "ainda não"
const emailComStatus = e => esc(e) + (acessosOk ? (criouSenha[e] ? ` <span class="selo ok" title="Já criou a senha">✓ senha criada</span>` : ` <span class="selo teste" title="Ainda não fez o primeiro acesso">aguardando 1º acesso</span>`) : "");
const res = id => resumo[id] || { pedidos_hoje: 0, pedidos_mes: 0, vendas_mes: 0, ultimo_pedido: null };

/* ---------- entrar (o login é um só: admin.html) ---------- */
async function iniciar() {
  if (!banco) { document.body.innerHTML = `<p class="vazio-p">Falta preencher o arquivo config.js.</p>`; return; }
  const { data } = await banco.auth.getSession();
  if (!data.session) { location.href = "admin.html"; return; }
  const { data: ok } = await banco.rpc("eh_prisma");
  if (!ok) { location.href = "admin.html"; return; }
  $("app").classList.remove("escondido"); $("topoMovel").classList.remove("escondido");
  $("meuEmail").textContent = data.session.user.email;
  const h = new Date().getHours();
  $("saudacao").textContent = (h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite") + "! Aqui está o resumo das suas lojas.";
  carregar();
}
$("sair").onclick = async () => { await banco.auth.signOut(); location.href = "admin.html"; };

/* ---------- menu lateral ---------- */
document.addEventListener("click", e => {   // botões que levam para outra parte do painel
  const b = e.target.closest("[data-ir]");
  if (b) { e.preventDefault(); irPara(b.dataset.ir); }
});
function irPara(sec) {
  document.querySelectorAll(".item-menu[data-sec]").forEach(b => b.classList.toggle("ativa", b.dataset.sec === sec));
  document.querySelectorAll(".secp").forEach(s => s.classList.toggle("escondido", s.id !== "sec-" + sec));
  $("lateral").classList.remove("aberta");
  window.scrollTo(0, 0);
}
document.querySelectorAll(".item-menu[data-sec]").forEach(b => b.onclick = () => { if (b.dataset.sec === "nova" && !editando) limpar(); irPara(b.dataset.sec); });
$("abrirMenu").onclick = () => $("lateral").classList.toggle("aberta");
document.addEventListener("click", e => {
  if ($("lateral").classList.contains("aberta") && !e.target.closest("#lateral") && !e.target.closest("#abrirMenu")) $("lateral").classList.remove("aberta");
});

/* ---------- dados ---------- */
async function carregar() {
  if (!carregar.jaSuspendeu) {   // suspende sozinho quem passou do prazo (regra em Ajustes)
    carregar.jaSuspendeu = true;
    const s = await banco.rpc("aplicar_suspensoes");
    if (s.data > 0) aviso(`⛔ ${s.data} loja${s.data > 1 ? "s" : ""} suspensa${s.data > 1 ? "s" : ""} por atraso na mensalidade`);
    banco.rpc("limpar_dados_antigos").then(() => {}, () => {});   // privacidade: apaga contato de pedidos antigos
  }
  const [l, m, r, pg, fc, aj, pr, rc, ac] = await Promise.all([
    banco.from("lojas").select("*").order("nome"),
    banco.from("membros").select("*"),
    banco.rpc("resumo_lojas"),
    banco.from("mensalidades_pagas").select("*").order("competencia", { ascending: false }),
    banco.from("fichas").select("*"),
    banco.from("prisma_ajustes").select("*").eq("id", 1).maybeSingle(),
    banco.from("prospects").select("*").order("criado_em", { ascending: false }),
    banco.from("recados").select("*").order("criado_em", { ascending: false }),
    banco.rpc("acessos_criados")
  ]);
  criouSenha = {}; (ac.data || []).forEach(a => criouSenha[a.email] = a.criou);
  acessosOk = !ac.error;
  pagas = pg.data || [];
  fichas = {}; (fc.data || []).forEach(f => fichas[f.loja_id] = f);
  ajustes = aj.data || {}; prospects = pr.data || []; recados = rc.data || [];
  if (l.error || m.error) { $("listaLojas").innerHTML = `<p class="vazio-p">Não deu para carregar. Confira a internet.</p>`; return; }
  lojas = l.data; membros = m.data;
  resumo = {}; (r.data || []).forEach(x => resumo[x.loja_id] = x);
  $("nLojas").textContent = lojas.length;
  // termos de uso aceitos (atualização 14)
  const tm = await banco.from("termos_aceites").select("loja_id,email,aceito_em").order("aceito_em", { ascending: false }).then(r => r, () => ({ data: [] }));
  termosAceitos = {}; (tm.data || []).forEach(t => { if (!termosAceitos[t.loja_id]) termosAceitos[t.loja_id] = t; });
  desenharGeral(); desenharLojas(); desenharMens();
  desenharFinanceiro(); desenharProspects(); desenharRecados(); preencherAjustes();
  if (fichaAtual) abrirFicha(fichaAtual, true);
}

// situação da mensalidade deste mês: pago? quando vence? (atrasada = faltam negativo)
const competencia = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
const nomeMes = comp => { const [a, m] = comp.split("-").map(Number); return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", ""); };
const pagamento = (id, comp) => pagas.find(p => p.loja_id === id && p.competencia === comp);
function vencimento(x) {
  const h = new Date(); const hoje = new Date(h.getFullYear(), h.getMonth(), h.getDate());
  const dia = (a, m) => new Date(a, m, Math.min(x.vencimento_dia, new Date(a, m + 1, 0).getDate()));
  const vMes = dia(hoje.getFullYear(), hoje.getMonth()), comp = competencia(vMes);
  const pg = pagamento(x.id, comp);
  if (pg) { const prox = dia(hoje.getFullYear(), hoje.getMonth() + 1); return { pago: pg, comp, data: prox, faltam: Math.round((prox - hoje) / DIA) }; }
  return { pago: null, comp, data: vMes, faltam: Math.round((vMes - hoje) / DIA) };
}
// último acesso da dona ao painel
function acesso(x) {
  if (!x.ultimo_acesso) return { txt: "nunca entrou", dias: 9999, cls: "parada" };
  const t = new Date(x.ultimo_acesso), h = new Date();
  const dias = Math.floor((new Date(h.getFullYear(), h.getMonth(), h.getDate()) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / DIA);
  const hr = t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const txt = dias === 0 ? "hoje às " + hr : dias === 1 ? "ontem às " + hr : `há ${dias} dias`;
  return { txt, dias, cls: dias <= 2 ? "ativo" : dias <= 6 ? "morno" : "parada" };
}
const textoFalta = f => f < 0 ? `atrasada ${-f} dia${f < -1 ? "s" : ""}` : f === 0 ? "vence hoje" : f === 1 ? "vence amanhã" : `em ${f} dias`;
const seloFalta = f => `<span class="selo ${f < 0 ? "atras" : f <= 1 ? "hoje" : "plano"}">${textoFalta(f)}</span>`;
const dataCurta = d => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/* ---------- visão geral ---------- */
function desenharGeral() {
  const ativas = lojas.filter(x => x.ativa);
  const pagantes = ativas.filter(x => Number(x.mensalidade) > 0);
  const receita = pagantes.reduce((s, x) => s + Number(x.mensalidade), 0);
  const pedHoje = lojas.reduce((s, x) => s + res(x.id).pedidos_hoje, 0);
  const vendasMes = lojas.reduce((s, x) => s + Number(res(x.id).vendas_mes), 0);
  const card = (rot, val, sub, dest) => `<div class="card-p ${dest ? "destaque" : ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
  const mesAtual = competencia(new Date());
  const recebido = pagas.filter(p => p.competencia === mesAtual).reduce((s, p) => s + Number(p.valor), 0);
  $("cardsGeral").innerHTML =
    card("Lojas no ar", ativas.length, `${lojas.length - ativas.length} fora do ar`) +
    card("Você recebe por mês", dinheiro(receita), `já recebido este mês: ${dinheiro(recebido)}`, true) +
    card("Pedidos hoje", pedHoje, "somando todas as lojas") +
    card("Vendas das lojas no mês", dinheiro(vendasMes), "pedidos não cancelados");

  const venc = pagantes.map(x => ({ x, v: vencimento(x) })).filter(o => !o.v.pago && o.v.faltam <= 10).sort((a, b) => a.v.faltam - b.v.faltam);
  const alerta = venc.filter(o => o.v.faltam <= 3).length;
  $("nVence").textContent = alerta; $("nVence").classList.toggle("escondido", !alerta); $("nVence").classList.add("alerta-n");
  $("listaVenc").innerHTML = venc.length ? venc.map(o => `<div class="lin">
      <div><div class="nm">${esc(o.x.nome)}</div><div class="dc">${dinheiro(o.x.mensalidade)} · dia ${dataCurta(o.v.data)}</div></div>
      <span>${seloFalta(o.v.faltam)}<button class="bt-receber" data-receber="${o.x.id}">Recebi</button></span></div>`).join("") : `<p class="vazio-p">Nenhuma mensalidade para receber nos próximos 10 dias. 🎉</p>`;

  const porAcesso = lojas.filter(x => x.ativa).map(x => ({ x, a: acesso(x) })).sort((a, b) => b.a.dias - a.a.dias);
  const paradas = porAcesso.filter(o => o.a.dias >= 7).length;
  $("listaAcesso").innerHTML = porAcesso.length ? (paradas ? `<p class="dica" style="color:#ff8a8a;margin-bottom:4px">⚠️ ${paradas} loja${paradas > 1 ? "s" : ""} sem entrar há 7 dias ou mais. Vale ligar para saber se está tudo bem.</p>` : "") +
    porAcesso.map(o => `<div class="lin"><div><div class="nm">${esc(o.x.nome)}</div><div class="dc">${res(o.x.id).pedidos_mes} pedidos no mês</div></div>
      <span class="selo ${o.a.cls}">${o.a.dias >= 7 ? "😴 " : ""}${esc(o.a.txt)}</span></div>`).join("")
    : `<p class="vazio-p">Nenhuma loja no ar ainda.</p>`;

  // metas
  const metaL = Number(ajustes.meta_lojas) || 0, metaR = Number(ajustes.meta_receita) || 0;
  const barraMeta = (rot, atual, meta, fmt) => `<div class="meta"><div class="tl"><span>${rot}</span><span><b style="color:var(--branco)">${fmt(atual)}</b> de ${fmt(meta)}</span></div>
      <div class="barra-bg"><i style="width:${Math.min(100, Math.max(3, atual / meta * 100))}%"></i></div><div class="dc" style="font-size:12px;margin-top:3px">${atual >= meta ? "🎉 Meta batida!" : "faltam " + fmt(meta - atual)}</div></div>`;
  $("painelMetas").innerHTML = (metaL || metaR)
    ? (metaL ? barraMeta("Lojas pagando", pagantes.length, metaL, n => n) : "") + (metaR ? barraMeta("Recebimento por mês", receita, metaR, dinheiro) : "")
    : `<p class="vazio-p">Nenhuma meta ainda. <button class="btn-link" data-ir="ajustes">Definir metas</button></p>`;

  // testes grátis
  const hojeS = isoHoje();
  const testes = lojas.filter(x => x.teste_ate).map(x => ({ x, d: Math.round((new Date(x.teste_ate + "T00:00") - new Date(hojeS + "T00:00")) / DIA) }))
    .filter(o => o.d >= -7).sort((a, b) => a.d - b.d);
  $("listaTestes").innerHTML = testes.length ? testes.map(o => `<div class="lin"><div><div class="nm">${esc(o.x.nome)}</div><div class="dc">teste até ${dataBR(o.x.teste_ate)}</div></div>
      <span><span class="selo ${o.d < 0 ? "atras" : o.d <= 5 ? "hoje" : "teste"}">${o.d < 0 ? "acabou há " + -o.d + " dia" + (o.d < -1 ? "s" : "") : o.d === 0 ? "acaba hoje" : "faltam " + o.d + " dia" + (o.d > 1 ? "s" : "")}</span>
      ${o.d <= 5 ? `<button class="bt-receber" data-oferecer="${o.x.id}">💬 Oferecer plano</button>` : ""}</span></div>`).join("")
    : `<p class="vazio-p">Nenhuma loja em teste grátis.</p>`;

  // possíveis clientes para retornar
  const ret = prospects.filter(p => p.proximo_contato && p.proximo_contato <= hojeS && !["Fechou", "Não quis"].includes(p.situacao));
  $("nRetornar").textContent = ret.length; $("nRetornar").classList.toggle("escondido", !ret.length); $("nRetornar").classList.add("alerta-n");
  $("painelRetornar").classList.toggle("escondido", !ret.length);
  $("listaRetornar").innerHTML = ret.map(p => `<div class="lin"><div><div class="nm">${esc(p.nome)}</div><div class="dc">${esc(p.situacao)} · ${p.proximo_contato < hojeS ? "era para " + dataBR(p.proximo_contato) : "hoje"}</div></div>
      <button class="bt-receber" data-ir="prospects">Ver</button></div>`).join("");

  const top = lojas.filter(x => res(x.id).pedidos_mes > 0).sort((a, b) => res(b.id).vendas_mes - res(a.id).vendas_mes).slice(0, 6);
  const max = top.length ? Number(res(top[0].id).vendas_mes) || 1 : 1;
  $("listaTop").innerHTML = top.length ? top.map(x => `<div class="lin" style="display:block">
      <div style="display:flex;justify-content:space-between;gap:8px"><span class="nm">${esc(x.nome)}</span><span class="dc">${res(x.id).pedidos_mes} pedidos · <b style="color:var(--branco)">${dinheiro(res(x.id).vendas_mes)}</b></span></div>
      <div class="barra-bg"><i style="width:${Math.max(4, Number(res(x.id).vendas_mes) / max * 100)}%"></i></div></div>`).join("")
    : `<p class="vazio-p">Ainda não teve pedidos este mês.</p>`;
}

/* ---------- lojas ---------- */
function desenharLojas() {
  const f = slug($("buscaLoja").value).replace(/-/g, " ").trim();
  const lista = lojas.filter(x => !f || slug(x.nome + " " + x.slug).replace(/-/g, " ").includes(f));
  if (!lojas.length) { $("listaLojas").innerHTML = `<div class="painel-p vazio-p">Nenhuma loja ainda.<br><br><button class="btn-principal curto" data-ir="nova">➕ Criar a primeira loja</button></div>`; return; }
  $("listaLojas").innerHTML = lista.map(x => {
    const r = res(x.id), cat = base + x.slug, pai = base + "admin?loja=" + x.slug;
    const ult = r.ultimo_pedido ? new Date(r.ultimo_pedido).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
    return `<div class="loja-card ${x.ativa ? "" : "desl"}" data-id="${x.id}">
      <div>
        <h3>${esc(x.nome)} ${x.suspensa ? `<span class="selo susp">⛔ SUSPENSA</span>` : `<span class="selo ${x.ativa ? "ok" : "off"}">${x.ativa ? "NO AR" : "FORA DO AR"}</span>`}${x.teste_ate && x.teste_ate >= isoHoje() ? ` <span class="selo teste">TESTE ATÉ ${dataBR(x.teste_ate)}</span>` : ""} <span class="selo plano">${esc(x.plano)}</span> <span class="selo plano">${x.modelo === "catalogo" ? "Catálogo" : "Pedidos"}</span></h3>
        <div class="inf">${Number(x.mensalidade) > 0 ? dinheiro(x.mensalidade) + " por mês · vence dia " + x.vencimento_dia : "Sem mensalidade"} · Painel: ${emailsDe(x.id).map(emailComStatus).join(", ") || "ninguém ainda"}</div>
        ${fichas[x.id] && (fichas[x.id].dono || fichas[x.id].telefone) ? `<div class="inf">👤 ${esc(fichas[x.id].dono || "")}${fichas[x.id].telefone ? " · " + esc(telVisivel(fichas[x.id].telefone)) : ""}</div>` : ""}
        <div class="inf"><a href="${esc(cat)}" target="_blank" style="color:var(--amarelo-texto)">${esc(cat)}</a></div>
        ${emailsDe(x.id).length ? `<div class="inf">${termosAceitos[x.id] ? `📜 Termos aceitos em ${new Date(termosAceitos[x.id].aceito_em).toLocaleDateString("pt-BR")} por ${esc(termosAceitos[x.id].email)}` : `📜 <span style="color:var(--cinza)">Termos ainda não aceitos (aparece no próximo acesso da dona)</span>`}</div>` : ""}
        <div class="nums">
          <div><b>${r.pedidos_hoje}</b>pedidos hoje</div>
          <div><b>${r.pedidos_mes}</b>pedidos no mês</div>
          <div><b>${dinheiro(r.vendas_mes)}</b>vendas no mês</div>
          <div><b>${ult}</b>último pedido</div>
          <div><b><span class="selo ${acesso(x).cls}">${esc(acesso(x).txt)}</span></b>último acesso ao painel</div>
        </div>
      </div>
      <div class="bts">
        <button class="mini sal" data-acao="ficha">📇 Ficha e anotações</button>
        <button class="mini sal" data-acao="relatorio">📊 Relatório do mês</button>
        ${emailsDe(x.id).length ? `<button class="mini sal" data-acao="senha">🔑 Senha e usuários</button>` : ""}
        ${emailsDe(x.id).length ? `<button class="mini sal" data-acao="convite">📨 Enviar convite de acesso</button>` : ""}
        ${Number(x.mensalidade) > 0 ? `<button class="mini sal" data-acao="cobrar">💬 Cobrar mensalidade</button>` : ""}
        <a class="mini sal" href="${esc(pai)}">🔐 Abrir painel da loja</a>
        <button class="mini sal" data-copiar="${esc(cat)}">📋 Copiar link</button>
        <button class="mini sal" data-acao="editar">✏️ Editar</button>
        <button class="mini ${x.suspensa ? "sal" : "del"}" data-acao="suspender">${x.suspensa ? "✅ Reativar" : "⛔ Suspender"}</button>
        <button class="mini del" data-acao="apagar">🗑 Excluir loja</button>
      </div></div>`;
  }).join("") || `<p class="vazio-p">Nenhuma loja encontrada.</p>`;
}
$("buscaLoja").addEventListener("input", desenharLojas);

$("listaLojas").addEventListener("click", async e => {
  const cp = e.target.closest("[data-copiar]");
  if (cp) { const ok = await copiarTexto(cp.dataset.copiar); aviso(ok ? "Link copiado!" : "Copie o link da lista"); return; }
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const x = lojas.find(l => l.id === b.closest("[data-id]").dataset.id);
  if (b.dataset.acao === "ficha") return abrirFicha(x.id);
  if (b.dataset.acao === "convite") return enviarConvite(x);
  if (b.dataset.acao === "relatorio") return abrirRelatorio(x);
  if (b.dataset.acao === "senha") return abrirSenha(x);
  if (b.dataset.acao === "cobrar") return cobrar(x);
  if (b.dataset.acao === "suspender") return suspender(x);
  if (b.dataset.acao === "editar") return editarLoja(x);
  if (b.dataset.acao === "apagar") {
    const conf = prompt(`Isso apaga a loja ${x.nome} com TODOS os produtos, pedidos, fotos e os usuários do painel dela, sem volta.\nPara confirmar, digite: ${x.slug}`);
    if (conf !== x.slug) return;
    const emails = emailsDe(x.id);
    const r = await banco.from("lojas").delete().eq("id", x.id);
    if (r.error) return aviso("Não deu para apagar.", true);
    await limparAcessos(emails, x.id);
    aviso("Loja e usuários apagados"); if (editando === x.id) limpar(); carregar();
  }
});

/* ---------- nova / editar loja ---------- */
function editarLoja(x) {
  editando = x.id;
  const f = fichas[x.id] || {};
  $("lNome").value = x.nome; $("lSlug").value = x.slug; $("lSlug").disabled = true;
  $("lPlano").value = x.plano; $("lMens").value = Number(x.mensalidade).toFixed(2).replace(".", ",");
  $("lVenc").value = x.vencimento_dia; $("lAtiva").checked = x.ativa; $("lModelo").value = x.modelo || "pedidos";
  $("lTeste").value = x.teste_ate || ""; $("lDono").value = f.dono || ""; $("lTel").value = f.telefone ? telVisivel(f.telefone) : "";
  $("lEmails").value = emailsDe(x.id).join("\n");
  $("formTitulo").textContent = "Editar " + x.nome; $("txtNova").textContent = "Editando loja";
  $("lCancelar").classList.remove("escondido"); mostrarLink();
  irPara("nova");
}
function mostrarLink() {
  const s = slug($("lSlug").value);
  $("lLink").innerHTML = s ? "Link do catálogo: <strong>" + esc(base + s) + "</strong>" : "";
}
$("lNome").addEventListener("input", () => { if (!editando) { $("lSlug").value = slug($("lNome").value).slice(0, 40); mostrarLink(); } });
$("lSlug").addEventListener("input", mostrarLink);

function limpar() {
  editando = null;
  ["lNome", "lSlug", "lMens", "lEmails", "lTeste", "lDono", "lTel", "lSenha"].forEach(k => $(k).value = "");
  $("lVenc").value = "10"; $("lPlano").value = "Essencial"; $("lAtiva").checked = true; $("lSlug").disabled = false; $("lModelo").value = "pedidos";
  $("formTitulo").textContent = "Nova loja"; $("txtNova").textContent = "Nova loja";
  $("lCancelar").classList.add("escondido"); $("lErro").textContent = ""; mostrarLink();
}
$("lCancelar").onclick = () => { limpar(); irPara("lojas"); };

$("lSalvar").onclick = async () => {
  const erro = t => { $("lErro").textContent = t; };
  erro("");
  const nome = $("lNome").value.trim(), s = slug($("lSlug").value).slice(0, 40);
  const mens = $("lMens").value.trim() ? num($("lMens").value) : 0, venc = parseInt($("lVenc").value, 10);
  if (!nome) return erro("Escreva o nome da loja.");
  if (!/^[a-z0-9-]{2,40}$/.test(s)) return erro("Escolha um link com pelo menos 2 letras (sem espaço nem acento).");
  if (!editando && RESERVADOS.includes(s)) return erro("Esse nome de link é reservado do sistema. Escolha outro.");
  if (isNaN(mens) || mens < 0) return erro("Mensalidade inválida.");
  if (!(venc >= 1 && venc <= 31)) return erro("Dia do vencimento: de 1 a 31.");
  const emails = [...new Set($("lEmails").value.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.some(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) return erro("Confira os e-mails (um por linha).");
  const senhaNova = $("lSenha").value.trim();
  if (senhaNova && senhaNova.length < 8) return erro("A senha precisa ter pelo menos 8 letras ou números.");
  if (senhaNova && !emails.length) return erro("Para criar a senha, coloque o e-mail da dona na lista.");
  const dados = { nome, plano: $("lPlano").value, mensalidade: mens, vencimento_dia: venc, ativa: $("lAtiva").checked, modelo: $("lModelo").value, teste_ate: $("lTeste").value || null };
  $("lSalvar").disabled = true;
  try {
    let id = editando;
    if (editando) {
      const r = await banco.from("lojas").update(dados).eq("id", editando);
      if (r.error) throw r.error;
    } else {
      const r = await banco.from("lojas").insert(Object.assign({ slug: s }, dados)).select("id").single();
      if (r.error) throw r.error;
      id = r.data.id;
    }
    const antes = emailsDe(id);
    const tirar = antes.filter(e => !emails.includes(e)), por = emails.filter(e => !antes.includes(e));
    if (tirar.length) { const r = await banco.from("membros").delete().eq("loja_id", id).in("email", tirar); if (r.error) throw r.error; await limparAcessos(tirar); }
    if (por.length) { const r = await banco.from("membros").insert(por.map(e => ({ loja_id: id, email: e }))); if (r.error) throw r.error; }
    // dono e WhatsApp vão para a ficha
    const dono = $("lDono").value.trim(), tel = soNumeros($("lTel").value);
    if (dono || tel || fichas[id]) {
      const f = Object.assign({ loja_id: id, inicio: isoHoje() }, fichas[id] || {}, { dono, telefone: tel });
      const r = await banco.from("fichas").upsert(f);
      if (r.error) throw r.error;
    }
    // senha do painel: cria (ou troca) no Supabase pela função criar-acesso
    let senhaOk = null, senhaErro = "";
    if (senhaNova) {
      const { data, error } = await banco.functions.invoke("criar-acesso", { body: { email: emails[0], senha: senhaNova } });
      let cod = data && data.erro;
      if (error) { try { cod = (await error.context.json()).erro; } catch (x) {} if (!cod) cod = "SEM_FUNCAO"; }
      if (cod) senhaErro = ERROS_SENHA[cod] || (cod === "SEM_FUNCAO" ? "A senha não foi criada: falta ativar a função criar-acesso no Supabase." : "A senha não foi criada agora. Tente de novo em 🔑 Senha e usuários.");
      else senhaOk = { email: emails[0], senha: senhaNova };
    }
    aviso(senhaErro || (editando ? "Loja salva!" : `Loja ${nome} criada! ✦`), !!senhaErro);
    limpar(); await carregar(); irPara("lojas");
    if (senhaOk) {   // abre a janela pronta para mandar o acesso no WhatsApp
      const loja = lojas.find(l => l.id === id);
      if (loja) {
        abrirSenha(loja);
        $("jsEmail").value = senhaOk.email; $("jsSenha").value = senhaOk.senha;
        criouSenha[senhaOk.email] = true; $("jsPronto").classList.remove("escondido");
      }
    }
  } catch (e) {
    console.error(e);
    erro(/duplicate|unique/i.test(e.message || "") ? "Esse link já é de outra loja. Escolha outro." : "Não deu certo. Confira a internet e tente de novo.");
  } finally { $("lSalvar").disabled = false; }
};

/* ---------- mensalidades ---------- */
function desenharMens() {
  const pag = lojas.filter(x => Number(x.mensalidade) > 0).map(x => ({ x, v: vencimento(x) }))
    .sort((a, b) => (!!a.v.pago - !!b.v.pago) || (a.v.faltam - b.v.faltam));
  const ativas = pag.filter(o => o.x.ativa);
  const total = ativas.reduce((s, o) => s + Number(o.x.mensalidade), 0);
  const mesAtual = competencia(new Date());
  const recebido = pagas.filter(p => p.competencia === mesAtual).reduce((s, p) => s + Number(p.valor), 0);
  const falta = ativas.filter(o => !o.v.pago).reduce((s, o) => s + Number(o.x.mensalidade), 0);
  const atrasadas = ativas.filter(o => !o.v.pago && o.v.faltam < 0).length;
  const card = (rot, val, sub, dest) => `<div class="card-p ${dest ? "destaque" : ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
  $("cardsMens").innerHTML =
    card("Total por mês", dinheiro(total), `${ativas.length} loja${ativas.length === 1 ? "" : "s"} no ar`, true) +
    card("Recebido este mês", dinheiro(recebido), nomeMes(mesAtual)) +
    card("Falta receber", dinheiro(falta), atrasadas ? `${atrasadas} atrasada${atrasadas > 1 ? "s" : ""}` : "nenhuma atrasada") +
    card("Por ano", dinheiro(total * 12), "se todas continuarem");
  $("tabelaMens").innerHTML = pag.length ? `<tr><th>Loja</th><th>Plano</th><th>Vencimento</th><th>Situação</th><th class="dir">Valor</th></tr>` +
    pag.map(o => {
      const hist = pagas.filter(p => p.loja_id === o.x.id).slice(0, 12);
      const sit = o.v.pago
        ? `<span class="selo pago">✅ ${esc(nomeMes(o.v.comp))} pago</span><button class="bt-receber" data-recibo="${o.x.id}" data-comp="${o.v.comp}">🧾 Recibo</button><button class="bt-receber desf" data-desfazer="${o.x.id}" data-comp="${o.v.comp}" title="Desfazer">↩</button>`
        : `${seloFalta(o.v.faltam)}<button class="bt-receber" data-receber="${o.x.id}">Recebi</button><button class="bt-receber desf" data-cobrar="${o.x.id}" title="Cobrar no WhatsApp">💬</button>`;
      return `<tr style="${o.x.ativa ? "" : "opacity:.55"}"><td><strong>${esc(o.x.nome)}</strong>${o.x.ativa ? "" : ` <span class="selo off">fora do ar</span>`}
          ${hist.length ? `<br><button class="btn-link" style="font-size:12px" data-hist="${o.x.id}">histórico (${hist.length})</button>` : ""}</td>
        <td><span class="selo plano">${esc(o.x.plano)}</span></td><td>todo dia ${o.x.vencimento_dia} · ${o.v.pago ? "próximo" : "vence"} ${dataCurta(o.v.data)}</td>
        <td style="white-space:nowrap">${sit}</td><td class="dir"><strong>${dinheiro(o.x.mensalidade)}</strong></td></tr>
        <tr class="hist escondido" id="hist-${o.x.id}"><td colspan="5">${hist.map(p => `✅ ${esc(nomeMes(p.competencia))}: ${dinheiro(p.valor)} em ${new Date(p.pago_em).toLocaleDateString("pt-BR")} (${esc(p.forma)}) <button class="btn-link" style="font-size:12px" data-recibo="${o.x.id}" data-comp="${p.competencia}">recibo</button>`).join("<br>")}</td></tr>`;
    }).join("") +
    `<tr><td colspan="4"><strong>Total (lojas no ar)</strong></td><td class="dir"><strong>${dinheiro(total)}</strong></td></tr>`
    : `<tr><td class="vazio-p">Nenhuma loja com mensalidade ainda.</td></tr>`;
}

// "Recebi" e "desfazer" (na visão geral e na tabela)
document.addEventListener("click", async e => {
  const h = e.target.closest("[data-hist]");
  if (h) { $("hist-" + h.dataset.hist).classList.toggle("escondido"); return; }
  const rc = e.target.closest("[data-recibo]");
  if (rc) { recibo(lojas.find(l => l.id === rc.dataset.recibo), rc.dataset.comp); return; }
  const cb = e.target.closest("[data-cobrar]");
  if (cb) { cobrar(lojas.find(l => l.id === cb.dataset.cobrar)); return; }
  const of = e.target.closest("[data-oferecer]");
  if (of) { oferecerPlano(lojas.find(l => l.id === of.dataset.oferecer)); return; }
  const r = e.target.closest("[data-receber]");
  if (r) {
    const x = lojas.find(l => l.id === r.dataset.receber), v = vencimento(x);
    const forma = prompt(`Recebeu ${dinheiro(x.mensalidade)} da ${x.nome} (${nomeMes(v.comp)})?\nComo pagou? (Pix, Dinheiro, Cartão...)`, "Pix");
    if (forma === null) return;
    r.disabled = true;
    const { error } = await banco.from("mensalidades_pagas").insert({ loja_id: x.id, competencia: v.comp, valor: Number(x.mensalidade), forma: forma.trim().slice(0, 30) || "Pix" });
    if (error) { r.disabled = false; return aviso(/relation|does not exist/i.test(error.message) ? "Falta rodar a atualização no Supabase." : "Não deu certo. Tente de novo.", true); }
    aviso(`Mensalidade da ${x.nome} recebida ✅ Toque em 🧾 Recibo para mandar o comprovante.`); carregar();
    return;
  }
  const d = e.target.closest("[data-desfazer]");
  if (d) {
    if (!confirm("Desfazer esse pagamento?")) return;
    const { error } = await banco.from("mensalidades_pagas").delete().eq("loja_id", d.dataset.desfazer).eq("competencia", d.dataset.comp);
    if (error) return aviso("Não deu certo.", true);
    aviso("Pagamento desfeito"); carregar();
  }
});

/* =========================================================
   AJUDANTES
   ========================================================= */
const doisD = n => String(n).padStart(2, "0");
const isoData = d => d.getFullYear() + "-" + doisD(d.getMonth() + 1) + "-" + doisD(d.getDate());
const isoHoje = () => isoData(new Date());
const dataBR = iso => { if (!iso) return ""; const [a, m, d] = String(iso).slice(0, 10).split("-"); return d + "/" + m + "/" + a; };
const soNumeros = t => { let d = String(t || "").replace(/\D/g, ""); if (d.length === 10 || d.length === 11) d = "55" + d; return d; };
const P = () => C.MENSALIDADE || {};
function abrirWhats(tel, texto) {
  if (!tel) { aviso("Cadastre o WhatsApp do dono na ficha da loja primeiro.", true); return false; }
  window.open(linkWhats(texto, tel), "_blank");
  return true;
}

// valor por extenso (para o recibo)
function porExtenso(valor) {
  const u = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  const d = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const c = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
  const ate999 = n => {
    if (n === 0) return ""; if (n === 100) return "cem";
    const p = []; const ce = Math.floor(n / 100), r = n % 100;
    if (ce) p.push(c[ce]);
    if (r < 20) { if (r) p.push(u[r]); } else { p.push(d[Math.floor(r / 10)] + (r % 10 ? " e " + u[r % 10] : "")); }
    return p.join(" e ");
  };
  const ext = n => { if (n === 0) return "zero"; const mil = Math.floor(n / 1000), r = n % 1000;
    return [mil ? (mil === 1 ? "mil" : ate999(mil) + " mil") : "", r ? ate999(r) : ""].filter(Boolean).join(r && (r < 100 || r % 100 === 0) ? " e " : " "); };
  const reais = Math.floor(valor), cent = Math.round((valor - reais) * 100);
  let t = reais ? ext(reais) + (reais === 1 ? " real" : " reais") : "";
  if (cent) t += (t ? " e " : "") + ext(cent) + (cent === 1 ? " centavo" : " centavos");
  return t || "zero reais";
}

/* =========================================================
   COBRAR, OFERECER PLANO, RECIBO, SUSPENDER
   ========================================================= */
function cobrar(x) {
  const f = fichas[x.id] || {}, v = vencimento(x);
  const nome = (f.dono || "").split(" ")[0];
  const quando = v.faltam < 0 ? `venceu dia ${dataCurta(v.data)} (está em atraso)` : v.faltam === 0 ? "vence hoje" : `vence dia ${dataCurta(v.data)}`;
  const txt = `Olá${nome ? ", " + nome : ""}! Tudo bem? 😊\n\nPassando para lembrar da mensalidade do sistema *Prisma* da *${x.nome}*:\n\n` +
    `💳 Valor: *${dinheiro(x.mensalidade)}*\n📅 ${quando[0].toUpperCase() + quando.slice(1)}\n\n` +
    `Pix: *${P().CHAVE_PIX || ""}*${P().NOME ? "\n(" + P().NOME + ")" : ""}\n\nDepois é só me mandar o comprovante por aqui. Obrigada! ✦`;
  abrirWhats(f.telefone, txt);
}

function oferecerPlano(x) {
  const f = fichas[x.id] || {}, nome = (f.dono || "").split(" ")[0];
  const txt = `Olá${nome ? ", " + nome : ""}! Tudo bem? 😊\n\nO teste grátis da *${x.nome}* no sistema *Prisma* ${x.teste_ate < isoHoje() ? "terminou" : "termina dia " + dataBR(x.teste_ate).slice(0, 5)}.\n\n` +
    `Gostou? Para continuar com o catálogo e o painel funcionando, o plano *${x.plano}* fica ${Number(x.mensalidade) > 0 ? "*" + dinheiro(x.mensalidade) + " por mês*" : "a combinar"}.\n\nPosso deixar ativo para você? ✦`;
  abrirWhats(f.telefone, txt);
}

function recibo(x, comp) {
  const pg = pagamento(x.id, comp); if (!pg) return aviso("Não achei esse pagamento.", true);
  const f = fichas[x.id] || {};
  const quem = f.dono ? `${f.dono} (${x.nome})` : x.nome;
  const valor = Number(pg.valor);
  const data = new Date(pg.pago_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const num = comp.replace("-", "") + "-" + x.slug.slice(0, 6).toUpperCase();
  const txtWhats = `✅ *Recibo de pagamento — Prisma*\n\nRecebemos de *${quem}* o valor de *${dinheiro(valor)}* (${porExtenso(valor)}), referente à mensalidade do sistema Prisma, competência *${nomeMes(comp)}*, plano ${x.plano}.\n\nForma de pagamento: ${pg.forma}\nData: ${data}\nRecibo nº ${num}\n\nObrigada pela confiança! ✦`;
  const w = window.open("", "_blank");
  if (!w) return aviso("Libere as janelas (pop-up) para abrir o recibo.", true);
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Recibo ${esc(num)}</title><style>
    body{font-family:"Times New Roman",serif;background:#f4f1ea;margin:0;padding:30px;color:#111}
    .r{max-width:680px;margin:0 auto;background:#fff;border:1px solid #ddd;border-radius:12px;padding:40px 46px;position:relative}
    .r:before{content:"";position:absolute;left:0;top:0;right:0;height:8px;background:#16a34a;border-radius:12px 12px 0 0}
    .top{display:flex;justify-content:space-between;align-items:center}
    .top img{width:60px;height:60px;border-radius:14px}
    h1{font-family:"Cormorant Garamond",Georgia,serif;font-size:34px;margin:0;letter-spacing:2px}
    .val{font-size:26px;font-weight:bold;border:2px solid #16a34a;border-radius:10px;padding:8px 16px}
    p{font-size:18px;line-height:1.7}.ass{margin-top:60px;text-align:center}.ass div{border-top:1px solid #111;width:300px;margin:0 auto;padding-top:6px}
    .bts{text-align:center;margin:20px}.bts button,.bts a{font-size:16px;padding:12px 18px;border-radius:10px;border:0;margin:4px;cursor:pointer;text-decoration:none;display:inline-block}
    .imp{background:#16a34a;color:#fff}.wpp{background:#25d366;color:#fff}
    @media print{.bts{display:none}body{background:#fff;padding:0}.r{border:0}}
  </style></head><body>
    <div class="bts"><button class="imp">🖨️ Imprimir / salvar PDF</button>${f.telefone ? `<a class="wpp" target="_blank" href="${esc(linkWhats(txtWhats, f.telefone))}">💬 Enviar no WhatsApp</a>` : ""}</div>
    <div class="r">
      <div class="top"><div><h1>RECIBO</h1><div style="color:#666">nº ${esc(num)}</div></div><img src="${esc(base)}icone.png" alt=""><div class="val">${dinheiro(valor)}</div></div>
      <p style="margin-top:30px">Recebi de <strong>${esc(quem)}</strong>${f.documento ? `, CPF/CNPJ ${esc(f.documento)},` : ""} a quantia de <strong>${dinheiro(valor)}</strong> (${esc(porExtenso(valor))}), referente à <strong>mensalidade do sistema Prisma</strong> — catálogo digital e painel de pedidos — competência <strong>${esc(nomeMes(comp))}</strong>, plano ${esc(x.plano)}.</p>
      <p>Forma de pagamento: <strong>${esc(pg.forma)}</strong>.</p>
      <p>Ituverava - SP, ${esc(data)}.</p>
      <div class="ass"><div>${esc(P().NOME || "Prisma")}<br><small>Prisma — sistemas de pedidos</small></div></div>
    </div></body></html>`);
  w.document.close();
  const bImp = w.document.querySelector(".imp");
  if (bImp) bImp.addEventListener("click", () => w.print());
}

// ---------- Criar senha do painel (direto daqui, vai sozinho para o Supabase) ----------
// Quem cria a senha de verdade é a função "criar-acesso" dentro do Supabase,
// que guarda a chave secreta lá dentro. O site só manda o e-mail e a senha nova.
let lojaSenha = null;
function gerarSenha() {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(10)), n => letras[n % letras.length]).join("");
}
function abrirSenha(x) {
  lojaSenha = x;
  $("jsLoja").textContent = x.nome;
  $("jsEmail").innerHTML = emailsDe(x.id).map(e => `<option>${esc(e)}</option>`).join("");
  $("jsSenha").value = gerarSenha();
  $("jsErro").textContent = ""; $("jsPronto").classList.add("escondido"); $("jsCriar").disabled = false;
  $("janelaSenha").classList.remove("escondido");
}
$("lGerarSenha").onclick = () => { $("lSenha").value = gerarSenha(); };
// CPF/CNPJ da ficha: escondido até tocar em "Mostrar" (volta a esconder sozinho em 20 segundos)
let docTimer = null;
$("fDocVer").onclick = () => {
  const ver = $("fDoc").type === "password";
  $("fDoc").type = ver ? "text" : "password"; $("fDocVer").textContent = ver ? "Esconder" : "Mostrar";
  clearTimeout(docTimer);
  if (ver) docTimer = setTimeout(() => { $("fDoc").type = "password"; $("fDocVer").textContent = "Mostrar"; }, 20000);
};
$("jsFechar").onclick = () => $("janelaSenha").classList.add("escondido");
$("janelaSenha").addEventListener("click", e => { if (e.target.id === "janelaSenha") $("janelaSenha").classList.add("escondido"); });
$("jsGerar").onclick = () => { $("jsSenha").value = gerarSenha(); $("jsPronto").classList.add("escondido"); };
const ERROS_SENHA = {
  SEM_LOGIN: "Sua sessão acabou. Saia e entre de novo.",
  SO_PRISMA: "Só a conta da Prisma pode criar senhas.",
  EMAIL_INVALIDO: "Esse e-mail não parece certo.",
  SENHA_CURTA: "A senha precisa ter pelo menos 8 letras ou números.",
  EMAIL_NAO_LIBERADO: "Esse e-mail não está em nenhuma loja. Salve a loja com ele primeiro.",
};
function textoAcesso() {
  return `Olá! 😊 Seu acesso ao painel da *${lojaSenha.nome}* na Prisma está pronto.\n\n` +
    `Entre em: ${base}admin?loja=${lojaSenha.slug}\nE-mail: ${$("jsEmail").value}\nSenha: ${$("jsSenha").value}\n\n` +
    `Depois de entrar, você pode trocar a senha em *Configurações → Trocar minha senha*.`;
}
$("jsCriar").onclick = async () => {
  const email = $("jsEmail").value, senha = $("jsSenha").value.trim();
  $("jsErro").textContent = "";
  if (senha.length < 8) return $("jsErro").textContent = ERROS_SENHA.SENHA_CURTA;
  $("jsCriar").disabled = true;
  try {
    const { data, error } = await banco.functions.invoke("criar-acesso", { body: { email, senha } });
    let cod = data && data.erro;
    if (error) {
      try { cod = (await error.context.json()).erro; } catch (e) {}
      if (!cod) cod = "SEM_FUNCAO";
    }
    if (cod) {
      $("jsErro").textContent = ERROS_SENHA[cod] || (cod === "SEM_FUNCAO"
        ? "O criador de senhas ainda não foi ativado no Supabase (função \"criar-acesso\")."
        : "Não deu para criar a senha agora. Tente de novo.");
      return;
    }
    criouSenha[email] = true;
    $("jsPronto").classList.remove("escondido");
    desenharLojas();
  } finally { $("jsCriar").disabled = false; }
};
// excluir usuário: sai da loja e, se não estiver em outra, é apagado do Supabase
$("jsExcluir").onclick = async () => {
  const email = $("jsEmail").value; if (!email) return;
  if (!confirm(`Excluir ${email} da ${lojaSenha.nome}?\nEle não vai mais conseguir entrar no painel desta loja.`)) return;
  $("jsExcluir").disabled = true;
  try {
    const { data, error } = await banco.functions.invoke("criar-acesso", { body: { acao: "excluir", email, loja_id: lojaSenha.id } });
    if (error || !data || !data.ok) {
      // sem a função no Supabase: pelo menos tira o e-mail da loja
      const r = await banco.from("membros").delete().eq("loja_id", lojaSenha.id).eq("email", email);
      if (r.error) return aviso("Não deu para excluir.", true);
      aviso("E-mail tirado da loja. (Para apagar também do Supabase, ative a função criar-acesso.)");
    } else {
      aviso(data.usuario === "continua_em_outra_loja" ? "Tirado desta loja (ele continua em outra loja)." : "Usuário excluído ✅");
    }
    $("janelaSenha").classList.add("escondido");
    carregar();
  } finally { $("jsExcluir").disabled = false; }
};
// apaga do Supabase os usuários que ficaram sem loja (e as fotos de loja apagada)
async function limparAcessos(emails, lojaId) {
  if (!emails.length && !lojaId) return;
  try { await banco.functions.invoke("criar-acesso", { body: { acao: "limpar", emails, loja_id: lojaId || null } }); } catch (e) {}
}
$("jsWhats").onclick = () => {
  const tel = (fichas[lojaSenha.id] || {}).telefone;
  if (tel) return window.open(linkWhats(textoAcesso(), tel), "_blank");
  navigator.clipboard.writeText(textoAcesso()).then(() => aviso("Mensagem copiada! Cole no WhatsApp da loja."), () => prompt("Copie:", textoAcesso()));
};
$("jsCopiar").onclick = () => navigator.clipboard.writeText(textoAcesso()).then(() => aviso("Copiado!"), () => prompt("Copie:", textoAcesso()));

// convite pelo WhatsApp: a pessoa cria a própria senha (ninguém mais fica sabendo dela)
function enviarConvite(x) {
  const f = fichas[x.id] || {}, nome = (f.dono || "").split(" ")[0];
  const emails = emailsDe(x.id);
  const txt = `Olá${nome ? ", " + nome : ""}! 😊 O painel da *${x.nome}* na Prisma já está pronto.\n\n` +
    `Para entrar pela primeira vez:\n` +
    `1. Abra: ${base}admin\n` +
    `2. Toque em *Primeiro acesso? Criar senha*\n` +
    `3. Use ${emails.length > 1 ? "um destes e-mails" : "este e-mail"}: ${emails.join(", ")}\n` +
    `4. Crie a sua senha e confirme pelo link que chega no e-mail (olhe também o spam).\n\n` +
    `Depois é só entrar com o e-mail e a senha. Seu catálogo: ${base}${x.slug}`;
  if (f.telefone) return window.open(linkWhats(txt, f.telefone), "_blank");
  navigator.clipboard.writeText(txt).then(() => aviso("Convite copiado! Cole no WhatsApp da loja. (Dica: salve o WhatsApp do dono na ficha.)"),
    () => prompt("Copie o convite:", txt));
}

async function suspender(x) {
  const vai = !x.suspensa;
  if (vai && !confirm(`Suspender a ${x.nome}? O catálogo sai do ar para os clientes (o painel da dona continua abrindo, com um aviso).`)) return;
  const { error } = await banco.from("lojas").update({ suspensa: vai, motivo_suspensao: vai ? "manual" : null }).eq("id", x.id);
  if (error) return aviso(/suspensa|column/i.test(error.message) ? "Falta rodar a atualização 4 no Supabase." : "Não deu certo.", true);
  aviso(vai ? `${x.nome} suspensa ⛔` : `${x.nome} reativada ✅`);
  carregar();
}

/* =========================================================
   FICHA DA LOJA + ANOTAÇÕES
   ========================================================= */
async function abrirFicha(id, soAtualizar) {
  const x = lojas.find(l => l.id === id); if (!x) return;
  fichaAtual = id;
  const f = fichas[id] || {};
  $("fTitulo").textContent = x.nome;
  $("fSub").textContent = `${x.plano} · ${Number(x.mensalidade) > 0 ? dinheiro(x.mensalidade) + " por mês" : "sem mensalidade"} · ${base}${x.slug}`;
  if (!soAtualizar) {
    $("fDono").value = f.dono || ""; $("fTel").value = f.telefone ? telVisivel(f.telefone) : ""; $("fDoc").value = f.documento || ""; $("fDoc").type = "password"; $("fDocVer").textContent = "Mostrar";
    $("fInicio").value = f.inicio || ""; $("fEnd").value = f.endereco || ""; $("fObs").value = f.observacoes || ""; $("fNota").value = "";
  }
  $("fSuspender").textContent = x.suspensa ? "✅ Reativar loja" : "⛔ Suspender loja";
  $("fCobrar").classList.toggle("escondido", !(Number(x.mensalidade) > 0));
  $("fPainel").href = base + "admin?loja=" + x.slug;
  if (!soAtualizar) irPara("ficha");
  const { data } = await banco.from("anotacoes").select("*").eq("loja_id", id).order("criado_em", { ascending: false });
  $("fNotas").innerHTML = (data || []).map(n => `<div class="nota"><div><small>${new Date(n.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</small>${esc(n.texto).replace(/\n/g, "<br>")}</div>
      <button class="btn-link" data-apagar-nota="${n.id}" style="color:#ff8a8a">apagar</button></div>`).join("") || `<p class="vazio-p">Nenhuma anotação ainda.</p>`;
}
$("fSalvar").onclick = async () => {
  const f = { loja_id: fichaAtual, dono: $("fDono").value.trim(), telefone: soNumeros($("fTel").value), documento: $("fDoc").value.trim(),
    inicio: $("fInicio").value || null, endereco: $("fEnd").value.trim(), observacoes: $("fObs").value.trim() };
  const { error } = await banco.from("fichas").upsert(f);
  if (error) return aviso(/fichas|relation/i.test(error.message) ? "Falta rodar a atualização 4 no Supabase." : "Não deu certo.", true);
  fichas[fichaAtual] = f; aviso("Ficha salva ✅"); desenharLojas();
};
$("fAddNota").onclick = async () => {
  const texto = $("fNota").value.trim(); if (!texto) return;
  const { error } = await banco.from("anotacoes").insert({ loja_id: fichaAtual, texto });
  if (error) return aviso("Não deu certo.", true);
  $("fNota").value = ""; abrirFicha(fichaAtual, true);
};
$("fNotas").addEventListener("click", async e => {
  const b = e.target.closest("[data-apagar-nota]"); if (!b || !confirm("Apagar essa anotação?")) return;
  await banco.from("anotacoes").delete().eq("id", b.dataset.apagarNota); abrirFicha(fichaAtual, true);
});
$("fCobrar").onclick = () => cobrar(lojas.find(l => l.id === fichaAtual));
$("fSuspender").onclick = () => suspender(lojas.find(l => l.id === fichaAtual));
$("fEditar").onclick = () => editarLoja(lojas.find(l => l.id === fichaAtual));

/* =========================================================
   FINANCEIRO
   ========================================================= */
function desenharFinanceiro() {
  const h = new Date(), meses = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(h.getFullYear(), h.getMonth() - i, 1); meses.push(competencia(d)); }
  const porMes = meses.map(m => ({ m, v: pagas.filter(p => p.competencia === m).reduce((s, p) => s + Number(p.valor), 0) }));
  const total12 = porMes.reduce((s, x) => s + x.v, 0), comValor = porMes.filter(x => x.v > 0);
  const media = comValor.length ? total12 / comValor.length : 0;
  const atual = porMes[11].v, ant = porMes[10].v;
  const atrasadas = lojas.filter(x => x.ativa && Number(x.mensalidade) > 0 && !(x.teste_ate && x.teste_ate >= isoHoje()))
    .map(x => ({ x, v: vencimento(x) })).filter(o => !o.v.pago && o.v.faltam < 0);
  const emAtraso = atrasadas.reduce((s, o) => s + Number(o.x.mensalidade), 0);
  const card = (rot, val, sub, dest) => `<div class="card-p ${dest ? "destaque" : ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
  $("cardsFin").innerHTML =
    card("Recebido este mês", dinheiro(atual), ant ? (atual >= ant ? "▲ " : "▼ ") + dinheiro(Math.abs(atual - ant)) + " em relação ao mês passado" : "", true) +
    card("Últimos 12 meses", dinheiro(total12), "total recebido") +
    card("Média por mês", dinheiro(media), "nos meses com recebimento") +
    card("Em atraso", dinheiro(emAtraso), atrasadas.length + " loja" + (atrasadas.length === 1 ? "" : "s"));
  const max = Math.max(1, ...porMes.map(x => x.v));
  $("graf12").innerHTML = porMes.map((x, i) => `<div class="col ${i === 11 ? "atual" : ""}" title="${nomeMes(x.m)}: ${dinheiro(x.v)}">
      <span class="vl">${x.v ? (x.v >= 1000 ? (x.v / 1000).toFixed(1).replace(".", ",") + "mil" : Math.round(x.v)) : ""}</span>
      <div class="bar" style="height:${x.v / max * 100}%"></div><span class="lb">${nomeMes(x.m).split(" ")[0]}</span></div>`).join("");
  $("listaAtraso").innerHTML = atrasadas.length ? atrasadas.sort((a, b) => a.v.faltam - b.v.faltam).map(o => `<div class="lin">
      <div><div class="nm">${esc(o.x.nome)} ${o.x.suspensa ? `<span class="selo susp">suspensa</span>` : ""}</div><div class="dc">${dinheiro(o.x.mensalidade)} · venceu ${dataCurta(o.v.data)}</div></div>
      <span>${seloFalta(o.v.faltam)}<button class="bt-receber" data-receber="${o.x.id}">Recebi</button><button class="bt-receber desf" data-cobrar="${o.x.id}">💬 Cobrar</button></span></div>`).join("")
    : `<p class="vazio-p">Nenhuma mensalidade atrasada. 🎉</p>`;
}

/* =========================================================
   POSSÍVEIS CLIENTES
   ========================================================= */
const SITUACOES = ["A visitar", "Visitei", "Mostrei a demo", "Em teste", "Fechou", "Não quis"];
let filtroP = "Abertos", editandoP = null;
$("pSit").innerHTML = SITUACOES.map(s => `<option>${s}</option>`).join("");
function desenharProspects() {
  const hojeS = isoHoje();
  const conta = s => prospects.filter(p => s === "Abertos" ? !["Fechou", "Não quis"].includes(p.situacao) : s === "Todos" || p.situacao === s).length;
  $("pFiltros").innerHTML = ["Abertos", ...SITUACOES, "Todos"].map(s => `<button class="${s === filtroP ? "on" : ""}" data-filtro="${s}">${s} (${conta(s)})</button>`).join("");
  const lista = prospects.filter(p => filtroP === "Todos" || (filtroP === "Abertos" ? !["Fechou", "Não quis"].includes(p.situacao) : p.situacao === filtroP))
    .sort((a, b) => (a.proximo_contato || "9999") < (b.proximo_contato || "9999") ? -1 : 1);
  $("pLista").innerHTML = lista.map(p => {
    const voltar = p.proximo_contato && p.proximo_contato <= hojeS && !["Fechou", "Não quis"].includes(p.situacao);
    return `<div class="prosp ${voltar ? "retornar" : ""}" data-pid="${p.id}">
      <div><h3>${esc(p.nome)} ${p.segmento ? `<span class="selo plano">${esc(p.segmento)}</span>` : ""}</h3>
        <div class="inf">${[p.contato, p.telefone ? telVisivel(p.telefone) : "", p.cidade].filter(Boolean).map(esc).join(" · ") || "sem contato"}</div>
        ${p.proximo_contato ? `<div class="inf">${voltar ? "🔔 <b style='color:var(--amarelo-texto)'>Retornar" + (p.proximo_contato < hojeS ? " (era " + dataBR(p.proximo_contato).slice(0, 5) + ")" : " hoje") + "</b>" : "📅 Próximo contato: " + dataBR(p.proximo_contato).slice(0, 5)}</div>` : ""}
        ${p.observacoes ? `<div class="inf">📝 ${esc(p.observacoes)}</div>` : ""}</div>
      <div class="bts">
        <select class="campo" data-p="sit">${SITUACOES.map(s => `<option ${s === p.situacao ? "selected" : ""}>${s}</option>`).join("")}</select>
        ${p.telefone ? `<a class="mini sal" style="text-decoration:none" target="_blank" href="${esc(linkWhats("Olá" + (p.contato ? ", " + p.contato.split(" ")[0] : "") + "! Aqui é da Prisma ✦", p.telefone))}">💬 WhatsApp</a>` : ""}
        <a class="mini sal" style="text-decoration:none" target="_blank" href="${esc(base)}demo">🎬 Demo</a>
        ${p.situacao !== "Fechou" ? `<button class="mini sal" data-p="virou">✅ Virou cliente</button>` : ""}
        <button class="mini sal" data-p="editar">✏️</button><button class="mini del" data-p="apagar">🗑</button>
      </div></div>`;
  }).join("") || `<p class="vazio-p">Nenhum comércio aqui. Toque em "➕ Adicionar comércio".</p>`;
}
$("pFiltros").addEventListener("click", e => { const b = e.target.closest("[data-filtro]"); if (b) { filtroP = b.dataset.filtro; desenharProspects(); } });
function limparP() {
  editandoP = null; ["pNome", "pSeg", "pContato", "pTel", "pCidade", "pProx", "pObs"].forEach(k => $(k).value = "");
  $("pSit").value = "A visitar"; $("pFormTit").textContent = "➕ Adicionar comércio"; $("pCancelar").classList.add("escondido");
}
$("pCancelar").onclick = () => { limparP(); $("pForm").open = false; };
$("pSalvar").onclick = async () => {
  const d = { nome: $("pNome").value.trim(), segmento: $("pSeg").value.trim(), contato: $("pContato").value.trim(), telefone: soNumeros($("pTel").value),
    cidade: $("pCidade").value.trim(), situacao: $("pSit").value, proximo_contato: $("pProx").value || null, observacoes: $("pObs").value.trim() };
  if (!d.nome) return aviso("Escreva o nome do comércio.", true);
  const r = editandoP ? await banco.from("prospects").update(d).eq("id", editandoP) : await banco.from("prospects").insert(d);
  if (r.error) return aviso(/prospects|relation/i.test(r.error.message) ? "Falta rodar a atualização 4 no Supabase." : "Não deu certo.", true);
  aviso(editandoP ? "Salvo!" : `${d.nome} adicionado ✅`); limparP(); $("pForm").open = false; carregar();
};
$("pLista").addEventListener("change", async e => {
  if (e.target.dataset.p !== "sit") return;
  const id = Number(e.target.closest("[data-pid]").dataset.pid);
  await banco.from("prospects").update({ situacao: e.target.value }).eq("id", id);
  aviso("Situação atualizada"); carregar();
});
$("pLista").addEventListener("click", async e => {
  const b = e.target.closest("button[data-p]"); if (!b) return;
  const p = prospects.find(x => x.id === Number(b.closest("[data-pid]").dataset.pid)); if (!p) return;
  if (b.dataset.p === "editar") {
    editandoP = p.id;
    $("pNome").value = p.nome; $("pSeg").value = p.segmento; $("pContato").value = p.contato; $("pTel").value = p.telefone ? telVisivel(p.telefone) : "";
    $("pCidade").value = p.cidade; $("pSit").value = p.situacao; $("pProx").value = p.proximo_contato || ""; $("pObs").value = p.observacoes;
    $("pFormTit").textContent = "✏️ Editando " + p.nome; $("pCancelar").classList.remove("escondido"); $("pForm").open = true;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (b.dataset.p === "apagar") { if (!confirm(`Apagar ${p.nome}?`)) return; await banco.from("prospects").delete().eq("id", p.id); carregar(); }
  if (b.dataset.p === "virou") {
    await banco.from("prospects").update({ situacao: "Fechou" }).eq("id", p.id);
    limpar(); $("lNome").value = p.nome; $("lSlug").value = slug(p.nome).slice(0, 40); $("lDono").value = p.contato; $("lTel").value = p.telefone ? telVisivel(p.telefone) : "";
    mostrarLink(); irPara("nova"); aviso("🎉 Agora é só completar e salvar a loja!"); carregar();
  }
});

/* =========================================================
   RECADOS
   ========================================================= */
function desenharRecados() {
  $("rLojas").innerHTML = lojas.map(x => `<label class="check"><input type="checkbox" value="${x.id}"> ${esc(x.nome)}</label>`).join("");
  $("rLista").innerHTML = recados.map(r => {
    const para = !r.lojas || !r.lojas.length ? "todas as lojas" : r.lojas.map(id => (lojas.find(l => l.id === id) || {}).nome || "loja apagada").join(", ");
    return `<div class="recado-lin" data-rid="${r.id}" style="${r.ativo ? "" : "opacity:.5"}"><div><div style="color:var(--branco)">${esc(r.texto)}</div>
      <div class="dc" style="color:var(--cinza);font-size:13px">${new Date(r.criado_em).toLocaleDateString("pt-BR")} · para ${esc(para)} · ${r.ativo ? "aparecendo" : "parado"}</div></div>
      <span><button class="bt-receber desf" data-r="ativo">${r.ativo ? "⏸ Parar" : "▶ Mostrar de novo"}</button><button class="bt-receber desf" data-r="apagar">🗑</button></span></div>`;
  }).join("") || `<p class="vazio-p">Nenhum recado enviado ainda.</p>`;
}
$("rTodas").onchange = () => $("rLojas").classList.toggle("escondido", $("rTodas").checked);
$("rEnviar").onclick = async () => {
  const texto = $("rTexto").value.trim(); if (!texto) return aviso("Escreva o recado.", true);
  const escolhidas = $("rTodas").checked ? null : [...document.querySelectorAll("#rLojas input:checked")].map(c => c.value);
  if (escolhidas && !escolhidas.length) return aviso("Escolha pelo menos uma loja.", true);
  const { error } = await banco.from("recados").insert({ texto, lojas: escolhidas });
  if (error) return aviso(/recados|relation/i.test(error.message) ? "Falta rodar a atualização 4 no Supabase." : "Não deu certo.", true);
  $("rTexto").value = ""; aviso("Recado enviado 📣"); carregar();
};
$("rLista").addEventListener("click", async e => {
  const b = e.target.closest("button[data-r]"); if (!b) return;
  const r = recados.find(x => x.id === Number(b.closest("[data-rid]").dataset.rid));
  if (b.dataset.r === "ativo") await banco.from("recados").update({ ativo: !r.ativo }).eq("id", r.id);
  if (b.dataset.r === "apagar") { if (!confirm("Apagar esse recado?")) return; await banco.from("recados").delete().eq("id", r.id); }
  carregar();
});

/* =========================================================
   AJUSTES (suspensão automática e metas)
   ========================================================= */
function preencherAjustes() {
  $("aDias").value = ajustes.suspender_apos_dias ?? 0;
  $("aPrivMeses").value = ajustes.apagar_dados_meses ?? 6;
  $("aMetaLojas").value = ajustes.meta_lojas || "";
  $("aMetaRec").value = Number(ajustes.meta_receita) ? String(ajustes.meta_receita).replace(".", ",") : "";
}
$("aSalvar").onclick = async () => {
  const d = { id: 1, suspender_apos_dias: Math.max(0, parseInt($("aDias").value, 10) || 0),
    meta_lojas: Math.max(0, parseInt($("aMetaLojas").value, 10) || 0), meta_receita: Math.max(0, num($("aMetaRec").value) || 0) };
  if ("apagar_dados_meses" in ajustes) d.apagar_dados_meses = Math.max(0, Math.min(120, parseInt($("aPrivMeses").value, 10) || 0));
  const { error } = await banco.from("prisma_ajustes").upsert(d);
  if (error) return aviso(/prisma_ajustes|relation/i.test(error.message) ? "Falta rodar a atualização 4 no Supabase." : "Não deu certo.", true);
  ajustes = Object.assign({}, ajustes, d); aviso("Ajustes salvos ✅"); carregar.jaSuspendeu = false; carregar();
};

iniciar();

/* ---------- Demonstrações: abrir, copiar link e mandar no WhatsApp ---------- */
(() => {
  const link = s => base + s;
  const nomes = { "demo": "lanchonete", "demo-moda": "loja de roupas", "demo-autopecas": "autopeças" };
  document.querySelectorAll("[data-demo]").forEach(p => p.textContent = link(p.dataset.demo));
  document.querySelectorAll("[data-abrir]").forEach(a => a.href = link(a.dataset.abrir));
  document.querySelectorAll("[data-copiar]").forEach(b => b.onclick = () =>
    navigator.clipboard.writeText(link(b.dataset.copiar)).then(() => aviso("Link copiado!"), () => prompt("Copie o link:", link(b.dataset.copiar))));
  document.querySelectorAll("[data-enviar]").forEach(b => b.onclick = () => {
    const txt = `Olá! 😊 Veja como fica o catálogo da sua loja com a Prisma (exemplo de ${nomes[b.dataset.enviar]}):\n${link(b.dataset.enviar)}\n\nO cliente escolhe, faz o pedido e você recebe tudo organizado no seu painel.`;
    window.open(linkWhats(txt, ""), "_blank");
  });
})();

/* =========================================================
   RELATÓRIO DO MÊS de cada loja (imprimir/PDF + resumo no WhatsApp)
   ========================================================= */
let termosAceitos = {}, lojaRel = null;
function abrirRelatorio(x) {
  lojaRel = x;
  const d = new Date(); d.setMonth(d.getMonth() - (d.getDate() <= 5 ? 1 : 0));   // começo do mês: sugere o mês que fechou
  $("relLoja").textContent = x.nome;
  $("relMes").value = d.toISOString().slice(0, 7);
  $("janelaRel").classList.remove("escondido");
}
$("relFechar").onclick = () => $("janelaRel").classList.add("escondido");
$("janelaRel").addEventListener("click", e => { if (e.target.id === "janelaRel") $("janelaRel").classList.add("escondido"); });
const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS_SEM = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
async function dadosRelatorio() {
  const mes = $("relMes").value;
  if (!/^\d{4}-\d{2}$/.test(mes)) { aviso("Escolha o mês.", true); return null; }
  const { data, error } = await banco.rpc("relatorio_loja", { p_loja: lojaRel.id, p_mes: mes });
  if (error) { aviso(/relatorio_loja|function/i.test(error.message) ? "Falta rodar a atualização 14 no Supabase." : "Não deu certo.", true); return null; }
  const [a, m] = mes.split("-").map(Number);
  return Object.assign(data, { mesNome: NOMES_MES[m - 1] + " de " + a });
}
const variacao = (agora, antes) => antes > 0 ? Math.round((agora - antes) / antes * 100) : null;
$("relGerar").onclick = async () => {
  const r = await dadosRelatorio(); if (!r) return;
  const ticket = r.pedidos ? r.vendas / r.pedidos : 0, v = variacao(Number(r.vendas), Number(r.vendas_ant));
  const maxH = Math.max(1, ...r.horas.map(h => h.n)), maxD = Math.max(1, ...r.dias.map(d => d.n));
  const pico = r.horas.length ? r.horas.reduce((a, b) => b.n > a.n ? b : a) : null;
  const melhorDia = r.dias.length ? r.dias.reduce((a, b) => b.n > a.n ? b : a) : null;
  const w = window.open("", "_blank"); if (!w) return aviso("Libere as janelas (pop-up) para abrir o relatório.", true);
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Relatório ${esc(r.loja)} - ${esc(r.mesNome)}</title><style>
    body{font:14px/1.5 Georgia,'Times New Roman',serif;color:#111;max-width:760px;margin:28px auto;padding:0 24px}
    h1{font-weight:400;font-style:italic;font-size:34px;margin:0}h2{font-weight:400;font-style:italic;font-size:22px;margin:26px 0 8px;border-bottom:1px solid #ccc;padding-bottom:4px}
    .top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:10px}
    .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px}.card{border:1px solid #ccc;border-radius:6px;padding:10px 12px}
    .card small{display:block;text-transform:uppercase;letter-spacing:1.5px;font-size:9.5px;color:#666}.card b{font-size:22px;font-weight:600}
    .up{color:#16803a}.down{color:#b42318}table{width:100%;border-collapse:collapse}td,th{padding:6px;border-bottom:1px solid #eee;text-align:left}td.v,th.v{text-align:right}
    .barra{display:flex;align-items:center;gap:8px;margin:3px 0}.barra span{width:70px;font-size:12px;color:#555}.barra i{display:block;height:12px;background:#16a34a;border-radius:2px}
    .barra em{font-style:normal;font-size:12px;color:#555}.peq{color:#666;font-size:12px}.imp{margin-top:24px;padding:10px 18px;border:1px solid #111;background:#fff;cursor:pointer}
    @media print{.imp{display:none}body{margin:0 auto}}
  </style></head><body>
    <div class="top"><div><h1>${esc(r.loja)}</h1><div class="peq">Relatório de ${esc(r.mesNome)}</div></div><div class="peq" style="text-align:right">Prisma ✦<br>${new Date().toLocaleDateString("pt-BR")}</div></div>
    <div class="cards">
      <div class="card"><small>Vendas</small><b>${dinheiro(r.vendas)}</b>${v != null ? `<div class="${v >= 0 ? "up" : "down"}">${v >= 0 ? "▲" : "▼"} ${Math.abs(v)}% vs. mês anterior</div>` : ""}</div>
      <div class="card"><small>Pedidos</small><b>${r.pedidos}</b><div class="peq">mês anterior: ${r.pedidos_ant}</div></div>
      <div class="card"><small>Valor médio</small><b>${dinheiro(ticket)}</b><div class="peq">por pedido</div></div>
      <div class="card"><small>Clientes</small><b>${r.clientes}</b><div class="peq">telefones diferentes</div></div>
    </div>
    <h2>Mais vendidos</h2>
    ${r.top.length ? `<table><thead><tr><th>Produto</th><th class="v">Qtd</th><th class="v">Valor</th></tr></thead><tbody>${r.top.map(t => `<tr><td>${esc(t.nome)}</td><td class="v">${t.qtd}</td><td class="v">${dinheiro(t.valor)}</td></tr>`).join("")}</tbody></table>` : `<p class="peq">Sem vendas no mês.</p>`}
    <h2>Horário de pico</h2>
    ${r.horas.map(h => `<div class="barra"><span>${String(h.h).padStart(2, "0")}h</span><i style="width:${Math.round(h.n / maxH * 420)}px"></i><em>${h.n}</em></div>`).join("") || `<p class="peq">—</p>`}
    <h2>Dias da semana</h2>
    ${r.dias.map(d => `<div class="barra"><span>${DIAS_SEM[d.d]}</span><i style="width:${Math.round(d.n / maxD * 420)}px"></i><em>${d.n} · ${dinheiro(d.valor)}</em></div>`).join("") || `<p class="peq">—</p>`}
    <h2>Formas de pagamento</h2>
    ${r.pagamentos.length ? `<table><tbody>${r.pagamentos.map(p => `<tr><td>${esc(p.pagamento || "—")}</td><td class="v">${p.n} pedido(s)</td><td class="v">${dinheiro(p.valor)}</td></tr>`).join("")}</tbody></table>` : `<p class="peq">—</p>`}
    ${pico || melhorDia ? `<h2>Para o próximo mês</h2><p>${pico ? `O movimento é maior às <strong>${String(pico.h).padStart(2, "0")}h</strong>` : ""}${pico && melhorDia ? " e " : ""}${melhorDia ? `o melhor dia é <strong>${DIAS_SEM[melhorDia.d].toLowerCase()}</strong>` : ""}. Vale reforçar a equipe e as divulgações nesses momentos.</p>` : ""}
    <button class="imp">Imprimir / salvar em PDF</button>
  </body></html>`);
  w.document.close();
  const bi = w.document.querySelector(".imp"); if (bi) bi.addEventListener("click", () => w.print());
};
$("relWhats").onclick = async () => {
  const r = await dadosRelatorio(); if (!r) return;
  const v = variacao(Number(r.vendas), Number(r.vendas_ant)), f = fichas[lojaRel.id] || {}, nome = (f.dono || "").split(" ")[0];
  const top = r.top.slice(0, 3).map((t, i) => `${i + 1}. ${t.nome} (${t.qtd})`).join("\n");
  const pico = r.horas.length ? r.horas.reduce((a, b) => b.n > a.n ? b : a) : null;
  const txt = `Olá${nome ? ", " + nome : ""}! 😊 Saiu o resumo de *${r.mesNome}* da *${r.loja}*:\n\n` +
    `💰 Vendas: *${dinheiro(r.vendas)}*${v != null ? ` (${v >= 0 ? "+" : ""}${v}% vs. mês anterior)` : ""}\n` +
    `🧾 Pedidos: *${r.pedidos}* · valor médio ${dinheiro(r.pedidos ? r.vendas / r.pedidos : 0)}\n` +
    `👥 Clientes: *${r.clientes}*\n` + (top ? `\n🏆 Mais vendidos:\n${top}\n` : "") +
    (pico ? `\n⏰ Horário de pico: ${String(pico.h).padStart(2, "0")}h\n` : "") + `\nSe quiser, te mando o relatório completo em PDF. Bom mês! ✦ Prisma`;
  abrirWhats(f.telefone, txt);
};
