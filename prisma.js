/* Prisma — página da administradora: criar e cuidar das lojas clientes */
const $ = id => document.getElementById(id);
let lojas = [], membros = [], editando = null;
const base = location.origin + location.pathname.replace(/[^/]*$/, "");

function aviso(msg, ruim) {
  const t = $("toast"); t.textContent = msg; t.classList.toggle("ruim", !!ruim); t.classList.remove("escondido");
  clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.add("escondido"), 2800);
}
const num = v => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".")); return isNaN(n) ? NaN : n; };

async function iniciar() {
  if (!banco) { $("semConfig").classList.remove("escondido"); return; }
  const { data } = await banco.auth.getSession();
  if (data.session) entrar(); else $("telaLogin").classList.remove("escondido");
}
$("entrar").onclick = async () => {
  $("erroLogin").textContent = ""; $("entrar").disabled = true;
  const { error } = await banco.auth.signInWithPassword({ email: $("email").value.trim(), password: $("senha").value });
  $("entrar").disabled = false;
  if (error) { $("erroLogin").textContent = "E-mail ou senha incorretos."; return; }
  entrar();
};
$("senha").addEventListener("keydown", e => { if (e.key === "Enter") $("entrar").click(); });
$("sair").onclick = async () => { await banco.auth.signOut(); location.reload(); };

async function entrar() {
  const { data: ok } = await banco.rpc("eh_prisma");
  if (!ok) {
    $("telaLogin").classList.remove("escondido");
    $("erroLogin").textContent = "Este e-mail não é da administradora da Prisma.";
    await banco.auth.signOut();
    return;
  }
  $("telaLogin").classList.add("escondido");
  $("telaLojas").classList.remove("escondido");
  $("sair").classList.remove("escondido");
  carregar();
}

async function carregar() {
  const [l, m] = await Promise.all([
    banco.from("lojas").select("*").order("nome"),
    banco.from("membros").select("*")
  ]);
  if (l.error || m.error) { $("listaLojas").innerHTML = `<p class="vazio">Não deu para carregar. Confira a internet.</p>`; return; }
  lojas = l.data; membros = m.data;
  desenhar();
}

const emailsDe = id => membros.filter(x => x.loja_id === id).map(x => x.email);

function desenhar() {
  if (!lojas.length) { $("listaLojas").innerHTML = `<p class="vazio">Nenhuma loja ainda. Crie a primeira aqui em cima.</p>`; return; }
  $("listaLojas").innerHTML = `<div class="bloco"><h3 class="titulo-serif">Lojas (${lojas.length})</h3>` + lojas.map(x => {
    const cat = base + "?loja=" + x.slug, pai = base + "admin.html?loja=" + x.slug;
    return `<div class="linha-lista ${x.ativa ? "" : "desligado"}" data-id="${x.id}" style="flex-wrap:wrap;gap:8px">
      <span style="min-width:240px;flex:1">
        <strong style="font-size:17px">${esc(x.nome)}</strong>${x.ativa ? "" : ` <span class="selo-mini vermelho">FORA DO AR</span>`}<br>
        <span class="dica">Plano ${esc(x.plano)} · ${Number(x.mensalidade) > 0 ? dinheiro(x.mensalidade) + " · vence dia " + x.vencimento_dia : "sem mensalidade"}</span><br>
        <span class="dica">Painel: ${emailsDe(x.id).map(esc).join(", ") || "ninguém ainda"}</span><br>
        <a class="dica" href="${esc(cat)}" target="_blank">${esc(cat)}</a>
      </span>
      <span class="acoes-mini">
        <button class="mini sal" data-copiar="${esc(cat)}">📋 Link do catálogo</button>
        <a class="mini sal" href="${esc(pai)}" target="_blank" style="text-decoration:none">🔐 Abrir painel</a>
        <button class="mini sal" data-acao="editar">Editar</button>
        <button class="mini del" data-acao="apagar">Apagar</button>
      </span></div>`;
  }).join("") + `</div>`;
}

function mostrarLink() {
  const s = slug($("lSlug").value);
  $("lLink").textContent = s ? "Link do catálogo: " + base + "?loja=" + s : "";
}
$("lNome").addEventListener("input", () => { if (!editando) { $("lSlug").value = slug($("lNome").value).slice(0, 40); mostrarLink(); } });
$("lSlug").addEventListener("input", mostrarLink);

function limpar() {
  editando = null;
  ["lNome", "lSlug", "lMens", "lEmails"].forEach(k => $(k).value = "");
  $("lVenc").value = "10"; $("lPlano").value = "Essencial"; $("lAtiva").checked = true;
  $("lSlug").disabled = false;
  $("formTitulo").textContent = "➕ Nova loja"; $("lCancelar").classList.add("escondido"); $("lErro").textContent = ""; mostrarLink();
}
$("lCancelar").onclick = limpar;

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
    limpar(); carregar();
  } catch (e) {
    console.error(e);
    erro(/duplicate|unique/i.test(e.message || "") ? "Esse link já é de outra loja. Escolha outro." : "Não deu certo. Confira a internet e tente de novo.");
  } finally { $("lSalvar").disabled = false; }
};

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
    $("formTitulo").textContent = "✏️ Editando " + x.nome; $("lCancelar").classList.remove("escondido"); mostrarLink();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (b.dataset.acao === "apagar") {
    const conf = prompt(`Isso apaga a loja ${x.nome} com TODOS os produtos e pedidos, sem volta.\nPara confirmar, digite: ${x.slug}`);
    if (conf !== x.slug) return;
    const r = await banco.from("lojas").delete().eq("id", x.id);
    if (r.error) return aviso("Não deu para apagar.", true);
    aviso("Loja apagada"); if (editando === x.id) limpar(); carregar();
  }
});

iniciar();
