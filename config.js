/* =========================================================
   CONFIGURAÇÕES DO SISTEMA PRISMA (vale para TODAS as lojas)
   Os dados de cada loja (nome, WhatsApp, Pix, horário...)
   ficam no banco e são mudados pelo painel de cada loja.
   ========================================================= */
window.PRISMA = {
  // ---- Supabase (projeto "sistema-lojas") ----
  // Use SOMENTE a chave pública (publishable / anon). NUNCA a "secret" ou "service_role".
  SUPABASE_URL: "https://peaygaxmsabqfcvhbpuv.supabase.co",
  SUPABASE_CHAVE_PUBLICA: "sb_publishable_GdLuVJR_bk2viNN6F7YAlA_HjDhe7U8",

  // ---- Dados da Prisma (aparecem no lembrete da mensalidade, no painel das lojas) ----
  // O valor e o dia de vencimento de cada loja ficam na página prisma.html.
  MENSALIDADE: {
    AVISAR_DIAS_ANTES: 2,     // começa a avisar quantos dias antes
    AVISAR_DIAS_DEPOIS: 5,    // continua avisando quantos dias depois (atrasada)
    CHAVE_PIX: "16994253489", // chave Pix da Prisma
    NOME: "Cristian de Freitas Pereira",
    WHATSAPP: "5516994253489"
  }
};
