/* Prisma — painel da administradora: visão geral, lojas, nova loja e mensalidades */
const $ = id => document.getElementById(id);
let lojas = [], membros = [], resumo = {}, editando = null;
const base = location.origin + location.pathname.replace(/[^/]*$/, "");
const DIA = 86400000;

function aviso(msg, ruim) {
  const t = $("toast"); t.textContent = msg; t.classList.toggle("ruim", !!ruim); t.classList.remove("escondido");
  clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.add("escondido"), 2800);
}
const num = v => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return isNaN(n) ? NaN : n; };
const emailsDe = id => membros.filter(x => x.loja_id === id).map(x => x.email);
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
  const [l, m, r] = await Promise.all([
    banco.from("lojas").select("*").order("nome"),
    banco.from("membros").select("*"),
    banco.rpc("resumo_lojas")
  ]);
  if (l.error || m.error) { $("listaLojas").innerHTML = `<p class="vazio-p">Não deu para carregar. Confira a internet.</p>`; return; }
  lojas = l.data; membros = m.data;
  resumo = {}; (r.data || []).forEach(x => resumo[x.loja_id] = x);
  $("nLojas").textContent = lojas.length;
  desenharGeral(); desenharLojas(); desenharMens();
}

// próximo vencimento de uma loja (hoje conta; atrasada até 5 dias aparece como atrasada)
function vencimento(x) {
  const h = new Date(); const hoje = new Date(h.getFullYear(), h.getMonth(), h.getDate());
  const dia = (a, m) => new Date(a, m, Math.min(x.vencimento_dia, new Date(a, m + 1, 0).getDate()));
  let v = dia(hoje.getFullYear(), hoje.getMonth());
  const passou = Math.round((hoje - v) / DIA);
  if (passou > 5) v = dia(hoje.getFullYear(), hoje.getMonth() + 1);
  return { data: v, faltam: Math.round((v - hoje) / DIA) };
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
  $("cardsGeral").innerHTML =
    card("Lojas no ar", ativas.length, `${lojas.length - ativas.length} fora do ar`) +
    card("Você recebe por mês", dinheiro(receita), `${pagantes.length} loja${pagantes.length === 1 ? "" : "s"} pagando`, true) +
    card("Pedidos hoje", pedHoje, "somando todas as lojas") +
    card("Vendas das lojas no mês", dinheiro(vendasMes), "pedidos não cancelados");

  const venc = pagantes.map(x => ({ x, v: vencimento(x) })).filter(o => o.v.faltam <= 10).sort((a, b) => a.v.faltam - b.v.faltam);
  const alerta = venc.filter(o => o.v.faltam <= 3).length;
  $("nVence").textContent = alerta; $("nVence").classList.toggle("escondido", !alerta); $("nVence").classList.add("alerta-n");
  $("listaVenc").innerHTML = venc.length ? venc.map(o => `<div class="lin">
      <div><div class="nm">${esc(o.x.nome)}</div><div class="dc">${dinheiro(o.x.mensalidade)} · dia ${dataCurta(o.v.data)}</div></div>
      ${seloFalta(o.v.faltam)}</div>`).join("") : `<p class="vazio-p">Nenhuma mensalidade vence nos próximos 10 dias.</p>`;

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
  if (!lojas.length) { $("listaLojas").innerHTML = `<div class="painel-p vazio-p">Nenhuma loja ainda.<br><br><button class="btn-principal curto" onclick="irPara('nova')">➕ Criar a primeira loja</button></div>`; return; }
  $("listaLojas").innerHTML = lista.map(x => {
    const r = res(x.id), cat = base + "?loja=" + x.slug, pai = base + "admin.html?loja=" + x.slug;
    const ult = r.ultimo_pedido ? new Date(r.ultimo_pedido).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
    return `<div class="loja-card ${x.ativa ? "" : "desl"}" data-id="${x.id}">
      <div>
        <h3>${esc(x.nome)} <span class="selo ${x.ativa ? "ok" : "off"}">${x.ativa ? "NO AR" : "FORA DO AR"}</span> <span class="selo plano">${esc(x.plano)}</span></h3>
        <div class="inf">${Number(x.mensalidade) > 0 ? dinheiro(x.mensalidade) + " por mês · vence dia " + x.vencimento_dia : "Sem mensalidade"} · Painel: ${emailsDe(x.id).map(esc).join(", ") || "ninguém ainda"}</div>
        <div class="inf"><a href="${esc(cat)}" target="_blank" style="color:var(--amarelo-texto)">${esc(cat)}</a></div>
        <div class="nums">
          <div><b>${r.pedidos_hoje}</b>pedidos hoje</div>
          <div><b>${r.pedidos_mes}</b>pedidos no mês</div>
          <div><b>${dinheiro(r.vendas_mes)}</b>vendas no mês</div>
          <div><b>${ult}</b>último pedido</div>
        </div>
      </div>
      <div class="bts">
        <a class="mini sal" href="${esc(pai)}">🔐 Abrir painel da loja</a>
        <button class="mini sal" data-copiar="${esc(cat)}">📋 Copiar link</button>
        <button class="mini sal" data-acao="editar">✏️ Editar</button>
        <button class="mini del" data-acao="apagar">Apagar</button>
      </div></div>`;
  }).join("") || `<p class="vazio-p">Nenhuma loja encontrada.</p>`;
}
$("buscaLoja").addEventListener("input", desenharLojas);

$("listaLojas").addEventListener("click", async e => {
  const cp = e.target.closest("[data-copiar]");
  if (cp) { const ok = await copiarTexto(cp.dataset.copiar); aviso(ok ? "Link copiado!" : "Copie o link da lista"); return; }
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const x = lojas.find(l => l.id === b.closest("[data-id]").dataset.id);
  if (b.dataset.acao === "editar") {
    editando = x.id;
    $("lNome").value = x.nome; $("lSlug").value = x.slug; $("lSlug").disabled = true;
    $("lPlano").value = x.plano; $("lMens").value = Number(x.mensalidade).toFixed(2).replace(".", ",");
    $("lVenc").value = x.vencimento_dia; $("lAtiva").checked = x.ativa;
    $("lEmails").value = emailsDe(x.id).join("\n");
    $("formTitulo").textContent = "Editar " + x.nome; $("txtNova").textContent = "Editando loja";
    $("lCancelar").classList.remove("escondido"); mostrarLink();
    irPara("nova");
  }
  if (b.dataset.acao === "apagar") {
    const conf = prompt(`Isso apaga a loja ${x.nome} com TODOS os produtos e pedidos, sem volta.\nPara confirmar, digite: ${x.slug}`);
    if (conf !== x.slug) return;
    const r = await banco.from("lojas").delete().eq("id", x.id);
    if (r.error) return aviso("Não deu para apagar.", true);
    aviso("Loja apagada"); if (editando === x.id) limpar(); carregar();
  }
});

/* ---------- nova / editar loja ---------- */
function mostrarLink() {
  const s = slug($("lSlug").value);
  $("lLink").innerHTML = s ? "Link do catálogo: <strong>" + esc(base + "?loja=" + s) + "</strong>" : "";
}
$("lNome").addEventListener("input", () => { if (!editando) { $("lSlug").value = slug($("lNome").value).slice(0, 40); mostrarLink(); } });
$("lSlug").addEventListener("input", mostrarLink);

function limpar() {
  editando = null;
  ["lNome", "lSlug", "lMens", "lEmails"].forEach(k => $(k).value = "");
  $("lVenc").value = "10"; $("lPlano").value = "Essencial"; $("lAtiva").checked = true; $("lSlug").disabled = false;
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
  if (isNaN(mens) || mens < 0) return erro("Mensalidade inválida.");
  if (!(venc >= 1 && venc <= 31)) return erro("Dia do vencimento: de 1 a 31.");
  const emails = [...new Set($("lEmails").value.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.some(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) return erro("Confira os e-mails (um por linha).");
  const dados = { nome, plano: $("lPlano").value, mensalidade: mens, vencimento_dia: venc, ativa: $("lAtiva").checked };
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
    if (tirar.length) { const r = await banco.from("membros").delete().eq("loja_id", id).in("email", tirar); if (r.error) throw r.error; }
    if (por.length) { const r = await banco.from("membros").insert(por.map(e => ({ loja_id: id, email: e }))); if (r.error) throw r.error; }
    aviso(editando ? "Loja salva!" : `Loja ${nome} criada! ✦`);
    limpar(); await carregar(); irPara("lojas");
  } catch (e) {
    console.error(e);
    erro(/duplicate|unique/i.test(e.message || "") ? "Esse link já é de outra loja. Escolha outro." : "Não deu certo. Confira a internet e tente de novo.");
  } finally { $("lSalvar").disabled = false; }
};

/* ---------- mensalidades ---------- */
function desenharMens() {
  const pag = lojas.filter(x => Number(x.mensalidade) > 0).map(x => ({ x, v: vencimento(x) })).sort((a, b) => a.v.faltam - b.v.faltam);
  const ativas = pag.filter(o => o.x.ativa);
  const total = ativas.reduce((s, o) => s + Number(o.x.mensalidade), 0);
  const porPlano = {};
  ativas.forEach(o => porPlano[o.x.plano] = (porPlano[o.x.plano] || 0) + 1);
  const card = (rot, val, sub, dest) => `<div class="card-p ${dest ? "destaque" : ""}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
  $("cardsMens").innerHTML =
    card("Total por mês", dinheiro(total), "lojas no ar", true) +
    card("Por ano", dinheiro(total * 12), "se todas continuarem") +
    card("Lojas pagando", ativas.length, Object.entries(porPlano).map(([p, n]) => `${n} ${p}`).join(" · ") || "—");
  $("tabelaMens").innerHTML = pag.length ? `<tr><th>Loja</th><th>Plano</th><th>Vencimento</th><th>Situação</th><th class="dir">Valor</th></tr>` +
    pag.map(o => `<tr style="${o.x.ativa ? "" : "opacity:.55"}"><td><strong>${esc(o.x.nome)}</strong>${o.x.ativa ? "" : ` <span class="selo off">fora do ar</span>`}</td>
      <td><span class="selo plano">${esc(o.x.plano)}</span></td><td>todo dia ${o.x.vencimento_dia} · próximo ${dataCurta(o.v.data)}</td>
      <td>${seloFalta(o.v.faltam)}</td><td class="dir"><strong>${dinheiro(o.x.mensalidade)}</strong></td></tr>`).join("") +
    `<tr><td colspan="4"><strong>Total (lojas no ar)</strong></td><td class="dir"><strong>${dinheiro(total)}</strong></td></tr>`
    : `<tr><td class="vazio-p">Nenhuma loja com mensalidade ainda.</td></tr>`;
}

iniciar();
