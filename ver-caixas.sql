-- PRISMA: tabela "caixas_lojas" para ver os caixas com o NOME da loja
-- (aparece no Table Editor do Supabase; só você vê, o site não acessa)
create or replace view caixas_lojas with (security_invoker = true) as
select
  l.nome                                                                   as loja,
  c.id                                                                     as caixa,
  case when c.fechado_em is null then 'Aberto' else 'Fechado' end          as situacao,
  to_char(c.aberto_em  at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as aberto_em,
  to_char(c.fechado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as fechado_em,
  c.valor_inicial                                                          as troco_inicial,
  (c.resumo->>'total')::numeric                                            as total_vendido,
  (c.resumo->>'pedidos')::int                                              as pedidos,
  (c.resumo->>'naGaveta')::numeric                                         as dinheiro_esperado,
  c.valor_contado                                                          as dinheiro_contado,
  c.valor_contado - (c.resumo->>'naGaveta')::numeric                       as diferenca
from caixas c
join lojas l on l.id = c.loja_id
order by c.aberto_em desc;

revoke all on caixas_lojas from anon, authenticated;
