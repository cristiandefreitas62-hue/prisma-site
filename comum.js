/* Funções usadas em todas as páginas (sistema Prisma, várias lojas) */
const C = window.PRISMA;

function dinheiro(v) {
  return "R$ " + Number(v || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// informações da loja que o catálogo pode ver (o resto fica só no painel)
const CFG_PUBLICO = "loja_id,id,nome,whatsapp,whatsapp2,chave_pix,pix_tipo,pix_nome,pix_cidade,frase,endereco,horario,horarios,instagram,desconto_pix,aberta,taxa_modo,taxa_unica,entrega_gratis_ate,entrega_gratis_todo_dia";

// endereço de internet seguro (só http/https); qualquer outra coisa vira "#"
function urlSegura(u) {
  try { const x = new URL(String(u || ""), location.href); return /^https?:$/.test(x.protocol) ? x.href : "#"; } catch (e) { return "#"; }
}

// "P, M, G" -> ["P", "M", "G"]
function listaOpcoes(t) { return [...new Set(String(t || "").split(/[,;\n]/).map(x => x.trim()).filter(Boolean))].slice(0, 30); }

function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function slug(t) { return String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

/* ---------- Qual loja? ----------
   O link da loja é: endereço-do-site/nome-da-loja  (ou endereço-do-site/?loja=nome-da-loja)
   O nome fica guardado no aparelho, então as outras páginas já sabem qual é a loja. */
const PAGINAS_DO_SITE = ["index", "produto", "carrinho", "pedido", "politica", "admin", "prisma", "readme", "manifest", "robots", "termos"];
const LOJA = (() => {
  let s = (new URLSearchParams(location.search).get("loja") || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!s) {   // link curto: site/nome-da-loja
    const m = location.pathname.match(/^\/([a-z0-9-]{2,40})$/i);
    if (m && !PAGINAS_DO_SITE.includes(m[1].toLowerCase())) s = m[1].toLowerCase();
  }
  try {
    if (s) localStorage.setItem("prisma_loja", s);
    else s = localStorage.getItem("prisma_loja") || "";
  } catch (e) {}
  return s;
})();
// endereço do catálogo desta loja (ex.: "mota"), usado nos botões "voltar ao catálogo"
const URL_CATALOGO = LOJA || "./";

// o endereço do site sozinho (sem loja) abre a tela de login
(() => {
  const p = location.pathname;
  const raiz = /\/(index(\.html)?)?$/.test(p) && !new URLSearchParams(location.search).has("loja");
  if (raiz) location.replace(p.replace(/(index(\.html)?)?$/, "") + "admin");
})();
document.querySelectorAll('a[href="index.html"]').forEach(a => a.setAttribute("href", URL_CATALOGO));
// botão "Painel" no catálogo: abre o painel DESTA loja
if (LOJA) document.querySelectorAll('a[href="admin.html"]').forEach(a => a.setAttribute("href", "admin.html?loja=" + LOJA));

function trocarLoja(novo) { try { localStorage.setItem("prisma_loja", novo); } catch (e) {} }

// Conexão com o Supabase. O cabeçalho "x-loja" diz ao banco qual é a loja.
let banco = null;
const configOk = !!(C.SUPABASE_URL && C.SUPABASE_CHAVE_PUBLICA && !/COLE_AQUI/.test(C.SUPABASE_URL + C.SUPABASE_CHAVE_PUBLICA));
if (configOk && window.supabase) {
  banco = window.supabase.createClient(C.SUPABASE_URL.trim(), C.SUPABASE_CHAVE_PUBLICA.trim(),
    LOJA ? { global: { headers: { "x-loja": LOJA } } } : {});
}

function linkWhats(texto, numero) {
  const n = String(numero || (window.D && D.cfg ? D.cfg.whatsapp : "") || "").replace(/\D/g, "");
  return "https://wa.me/" + n + (texto ? "?text=" + encodeURIComponent(texto) : "");
}

// o que fica guardado no aparelho é separado por loja (sacola, dados do cliente...)
const chaveLocal = k => String(k).startsWith("prisma_") ? k : "prisma_" + (LOJA || "geral") + "_" + k;
function guardar(chave, valor) { try { localStorage.setItem(chaveLocal(chave), JSON.stringify(valor)); } catch (e) {} }
function ler(chave, padrao) { try { const v = localStorage.getItem(chaveLocal(chave)); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; } }

// páginas do cliente sem loja escolhida: mostra um aviso
const PAGINA_CLIENTE = !/\/(admin|prisma)(\.html)?\/?$/.test(location.pathname);
function telaSemLoja(titulo, texto) {
  document.body.className = "";
  document.body.innerHTML = `<div class="sem-loja"><img src="logo.svg?v=p20" alt="Prisma"><h1>${esc(titulo)}</h1><p>${esc(texto)}</p><a class="btn-sem-loja" href="admin.html">🔐 Entrar no painel</a></div>`;
}
if (PAGINA_CLIENTE && (!LOJA || !configOk)) {
  document.addEventListener("DOMContentLoaded", () => telaSemLoja(
    configOk ? "Abra pelo link da loja" : "Sistema em configuração",
    configOk ? "Este endereço precisa do link completo da loja. Peça o link para a loja." : "Falta preencher o arquivo de configuração."));
}

function iconeCategoria(nome) { return ""; }

/* Carrega o catálogo da loja (do Supabase) */
async function carregarDados() {
  if (!banco || !LOJA) throw new Error("SEM_LOJA");
  const [cfg, cats, prods, adds, combos, bairros, info, fid] = await Promise.all([
    banco.from("config").select(CFG_PUBLICO).eq("id", 1).maybeSingle(),
    banco.from("categorias").select("*").order("ordem").order("nome"),
    banco.from("produtos").select("*").eq("ativo", true).order("ordem").order("nome"),
    banco.from("adicionais").select("*").eq("ativo", true).order("ordem").order("nome"),
    banco.from("combos").select("*").eq("ativo", true).order("criado_em"),
    banco.from("bairros").select("*").order("nome"),
    banco.rpc("info_loja").then(r => r, () => ({ data: null })),   // lanchonete ou loja
    banco.rpc("fidelidade", { p_tel: "" }).then(r => r, () => ({ data: null }))   // cartão fidelidade (se a loja usa)
  ]);
  if (prods.error || cfg.error) throw (prods.error || cfg.error);
  if (!cfg.data) {
    if (PAGINA_CLIENTE) {
      let sit = null;
      try { sit = (await banco.rpc("situacao_loja", { p_slug: LOJA })).data; } catch (e) {}
      if (sit === "suspensa") telaSemLoja("Loja temporariamente indisponível", "Os pedidos pelo site estão pausados no momento. Fale direto com a loja.");
      else telaSemLoja("Loja não encontrada", "Confira se o link da loja está certo.");
    }
    throw new Error("LOJA_NAO_ENCONTRADA");
  }
  const nomes = {};
  (prods.data || []).forEach(p => nomes[p.id] = p);
  const categorias = [];
  const combosAtivos = (combos.data || []);
  let catCombos = null;
  if (combosAtivos.length) {
    catCombos = ({
      nome: (info && info.data && info.data.modelo === "catalogo") ? "Kits" : "Combos",
      itens: combosAtivos.map(c => ({
        tipo: "combo", id: c.id, nome: ((info && info.data && info.data.modelo === "catalogo") ? "Kit " : "Combo ") + c.nome,
        desc: c.descricao || c.itens.map(x => x.qtd + "x " + (nomes[x.produto_id] ? nomes[x.produto_id].nome : "item")).join(" + "),
        preco: Number(c.preco), precoAntigo: null, opcoes: false, foto: null, maisVendido: false,
        esgotado: c.itens.some(x => !nomes[x.produto_id] || nomes[x.produto_id].em_falta || (nomes[x.produto_id].estoque !== null && nomes[x.produto_id].estoque < x.qtd))
      }))
    });
  }
  const itensProd = (prods.data || []).map(p => {
    const oferta = p.preco_oferta !== null && Number(p.preco_oferta) < Number(p.preco);
    return {
      tipo: "produto", id: p.id, nome: p.nome, desc: p.descricao, categoria: p.categoria,
      preco: Number(oferta ? p.preco_oferta : p.preco), precoAntigo: oferta ? Number(p.preco) : null,
      opcoes: p.tem_opcoes, foto: p.foto_url ? urlSegura(p.foto_url) : null, maisVendido: !!p.mais_vendido, combina: !!p.combina,
      codigo: p.codigo || "", marca: p.marca || "", compat: p.compatibilidade || "",
      tamanhos: listaOpcoes(p.tamanhos), cores: listaOpcoes(p.cores),
      grade: (p.grade && typeof p.grade === "object") ? p.grade : null,   // estoque por tamanho/cor
      esgotado: p.em_falta || (p.estoque !== null && p.estoque <= 0) || (p.grade && typeof p.grade === "object" && !Object.values(p.grade).some(q => Number(q) > 0))
    };
  });
  const top = itensProd.filter(i => i.maisVendido && !i.esgotado);
  if (top.length) categorias.push({ nome: "Mais vendidos", itens: top });
  const ordemCats = (cats.data || []).map(c => c.nome);
  itensProd.forEach(i => { if (!ordemCats.includes(i.categoria)) ordemCats.push(i.categoria); });
  ordemCats.forEach(nome => {
    const itens = itensProd.filter(i => i.categoria === nome);
    if (itens.length) categorias.push({ nome, itens });
  });
  if (catCombos) categorias.push(catCombos);  // combos ficam por último
  const c = cfg.data || {};
  return {
    online: true,
    modelo: (info && info.data && info.data.modelo) || "pedidos",
    fidelidade: (fid && fid.data && fid.data.meta) ? fid.data : null,
    cfg: {
      nome: c.nome || "", whatsapp: c.whatsapp || "", whatsapp2: c.whatsapp2 || "",
      chave_pix: c.chave_pix || "", pix_tipo: c.pix_tipo || "telefone", pix_nome: c.pix_nome || "", pix_cidade: c.pix_cidade || "",
      frase: c.frase || "", endereco: c.endereco || "", horario: c.horario || "", horarios: c.horarios || null, instagram: c.instagram || "",
      desconto_pix: Number(c.desconto_pix || 0), aberta: c.aberta !== false,
      taxa_modo: c.taxa_modo || "unica", taxa_unica: Number(c.taxa_unica || 0),
      entrega_gratis_ate: c.entrega_gratis_ate || null, entrega_gratis_todo_dia: !!c.entrega_gratis_todo_dia
    },
    categorias,
    adicionais: (adds.data || []).map(a => ({ id: a.id, nome: a.nome, preco: Number(a.preco) })),
    bairros: (bairros.data || []).map(b => ({ id: b.id, nome: b.nome, taxa: Number(b.taxa) }))
  };
}

const NOMES_STATUS = {
  novo: "Pedido recebido",
  andamento: "Em andamento",
  finalizado: "Pronto",
  cancelado: "Cancelado"
};

/* ---------- Horário de funcionamento (hora de Brasília) ---------- */
const DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const DIAS_NOMES = { dom: "Dom", seg: "Seg", ter: "Ter", qua: "Qua", qui: "Qui", sex: "Sex", sab: "Sáb" };
function agoraBrasilia() {
  const p = {};
  new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date()).forEach(x => p[x.type] = x.value);
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { dia, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const paraMin = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
function temHorario(h) { return !!h && DIAS_CURTOS.some(k => h[k] && h[k].aberto); }
function dentroDoHorario(h) {
  if (!temHorario(h)) return true;
  const { dia, min } = agoraBrasilia();
  const hoje = h[DIAS_CURTOS[dia]], ontem = h[DIAS_CURTOS[(dia + 6) % 7]];
  if (hoje && hoje.aberto) {
    const a = paraMin(hoje.abre), f = paraMin(hoje.fecha);
    if (a < f ? (min >= a && min < f) : min >= a) return true;
  }
  if (ontem && ontem.aberto && paraMin(ontem.abre) >= paraMin(ontem.fecha) && min < paraMin(ontem.fecha)) return true;
  return false;
}
function horaCurta(t) { const [h, m] = String(t).split(":"); return Number(h) + "h" + (m && m !== "00" ? m : ""); }
function textoHorario(h) {
  if (!temHorario(h)) return "";
  const ordem = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
  const grupos = [];
  ordem.forEach(k => {
    const d = h[k]; if (!d || !d.aberto) return;
    const faixa = horaCurta(d.abre) + "–" + horaCurta(d.fecha);
    const ult = grupos[grupos.length - 1];
    if (ult && ult.faixa === faixa && ordem.indexOf(ult.fim) === ordem.indexOf(k) - 1) ult.fim = k;
    else grupos.push({ ini: k, fim: k, faixa });
  });
  return grupos.map(g => (g.ini === g.fim ? DIAS_NOMES[g.ini] : DIAS_NOMES[g.ini] + " a " + DIAS_NOMES[g.fim].toLowerCase()) + " " + g.faixa).join(" · ");
}
function telVisivel(n) {
  const d = String(n || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (!d) return String(n || "").trim().slice(0, 40);   // lojas de demonstração: "seu número aqui"
  return d;
}

/* ---------- Pix copia e cola (padrão do Banco Central) ---------- */
function crc16(s) {
  let c = 0xFFFF;
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}
function pixCopiaCola(cfg, valor, txid) {
  if (!cfg.chave_pix) return "";
  const f = (id, v) => id + String(v.length).padStart(2, "0") + v;
  const limpa = (t, n) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, n).trim();
  let k = String(cfg.chave_pix).trim();
  if (cfg.pix_tipo === "telefone") { k = k.replace(/\D/g, ""); if (!k.startsWith("55")) k = "55" + k; k = "+" + k; }
  else if (cfg.pix_tipo === "cpf" || cfg.pix_tipo === "cnpj") k = k.replace(/\D/g, "");
  else if (cfg.pix_tipo === "email") k = k.toLowerCase();
  const conta = f("00", "br.gov.bcb.pix") + f("01", k);
  const id = String(txid || "***").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const p = f("00", "01") + f("26", conta) + f("52", "0000") + f("53", "986") +
    (valor > 0 ? f("54", Number(valor).toFixed(2)) : "") + f("58", "BR") +
    f("59", limpa(cfg.pix_nome, 25) || limpa(cfg.nome, 25) || "LOJA") + f("60", limpa(cfg.pix_cidade.split("-")[0], 15) || "BRASIL") +
    f("62", f("05", id)) + "6304";
  return p + crc16(p);
}
async function copiarTexto(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch (x) {} a.remove(); return ok;
  }
}
function caixaPix(cfg, valor, txid) {
  const cod = pixCopiaCola(cfg, valor, txid);
  if (!cod) return "";
  return `<div class="pix-caixa">
    <div><strong>💠 Pague com Pix</strong> — ${dinheiro(valor)}</div>
    <div class="dica">Copie o código e cole no app do seu banco, em "Pix copia e cola".</div>
    <textarea class="campo pix-codigo" readonly rows="3">${esc(cod)}</textarea>
    <button class="btn-principal btn-copiar-pix" data-codigo="${esc(cod)}" style="margin-top:8px">📋 Copiar código Pix</button>
    <div class="dica" style="margin-top:6px">Chave: ${esc(cfg.chave_pix)}${cfg.pix_nome ? " · " + esc(cfg.pix_nome) : ""}</div>
  </div>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest(".btn-copiar-pix"); if (!b) return;
  const ok = await copiarTexto(b.dataset.codigo);
  b.textContent = ok ? "✅ Código copiado!" : "Selecione o código acima e copie";
  setTimeout(() => b.textContent = "📋 Copiar código Pix", 2500);
});

/* ---------- Entrega grátis (promoção com hora para acabar) ---------- */
function entregaGratisAgora(cfg) {
  if (!cfg) return false;
  const ate = cfg.entrega_gratis_ate ? Date.parse(cfg.entrega_gratis_ate) : 0;
  if (ate > Date.now()) return true;
  // todo dia: grátis das 6h até a meia-noite (de madrugada volta a taxa normal)
  return !!cfg.entrega_gratis_todo_dia && agoraBrasilia().min >= 6 * 60;
}
// "meia-noite", "23h30"...
function horaGratis(cfg) {
  const ate = cfg.entrega_gratis_ate ? Date.parse(cfg.entrega_gratis_ate) : 0;
  if (cfg.entrega_gratis_todo_dia && !(ate > Date.now())) return "meia-noite";
  const d = new Date(Date.parse(cfg.entrega_gratis_ate));
  const t = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  if (t === "00:00") return "meia-noite";
  const [h, m] = t.split(":");
  return h + "h" + (m === "00" ? "" : m);
}

/* ---------- Mesa (QR Code): quando o caixa fecha a conta, o celular sai da mesa sozinho ---------- */
function vigiarContaMesa() {
  const checar = async () => {
    const m = ler("mesa", null);
    if (!m || !banco) return;
    // este celular já pediu nesta mesa? (também vale para pedidos feitos antes desta versão)
    const inicio = (m.ate || 0) - 6 * 3600000;
    const pediu = m.pediu || ler("meus_pedidos", []).some(p => Date.parse(p.data) >= inicio);
    const { data, error } = await banco.rpc("conta_mesa", { p_mesa: m.n, p_token: m.t });
    if (error || !data) return;
    if (Number(data.pedidos) > 0) { if (!m.pediu) { m.pediu = true; guardar("mesa", m); } return; }   // conta ainda aberta
    if (!pediu) return;                              // só abriu o cardápio, ainda não pediu
    guardar("mesa", null);
    const fx = document.getElementById("faixaMesa"); if (fx) fx.classList.add("escondido");
    const d = document.createElement("div"); d.className = "conta-fechada";
    d.innerHTML = `<div class="conta-fechada-caixa"><div style="font-size:44px">✅</div><strong>Conta da Mesa ${esc(m.n)} fechada!</strong>
      <p>Obrigado pela visita e volte sempre 💜</p><button class="btn-principal" type="button">OK</button></div>`;
    d.querySelector("button").onclick = () => { location.href = URL_CATALOGO; };
    document.body.appendChild(d);
  };
  setTimeout(checar, 1500); setInterval(checar, 20000);
}
vigiarContaMesa();
