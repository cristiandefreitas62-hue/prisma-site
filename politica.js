/* Política de privacidade: mostra o nome e o WhatsApp da loja */
  (async () => {
    let w = "", nome = "";
    try { if (banco && LOJA) { const r = await banco.from("config").select("whatsapp,nome").eq("id", 1).maybeSingle(); if (r.data) { w = r.data.whatsapp || ""; nome = r.data.nome || ""; } } } catch (e) {}
    if (nome) { document.getElementById("nomeLoja").textContent = nome; document.querySelectorAll(".nome-loja-txt").forEach(e => e.textContent = nome); document.title = "Política de privacidade | " + nome; }
    const a = document.getElementById("polWhats"); a.textContent = telVisivel(w) || "—"; a.href = linkWhats("Olá, " + (nome || "loja") + "!", w);
  })();
