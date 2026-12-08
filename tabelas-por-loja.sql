-- PRISMA: tabelas de cada loja no Supabase (caixa_, pedidos_ e produtos_ + nome da loja)
-- Ex.: caixa_mota_lanches, pedidos_mota_lanches, produtos_mota_lanches
-- Loja nova ganha as dela sozinha; loja apagada perde as dela.

create or replace function criar_tabelas_loja(p_loja uuid, p_slug text) returns void
language plpgsql security definer set search_path = public as $$
declare s text := replace(p_slug, '-', '_');
begin
  -- CAIXA
  execute format($v$
    create or replace view %I with (security_invoker = true) as
    select c.id as caixa,
           case when c.fechado_em is null then 'Aberto' else 'Fechado' end as situacao,
           to_char(c.aberto_em  at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as aberto_em,
           to_char(c.fechado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as fechado_em,
           c.valor_inicial as troco_inicial,
           (c.resumo->>'total')::numeric as total_vendido,
           (c.resumo->>'pedidos')::int as pedidos,
           (c.resumo->>'naGaveta')::numeric as dinheiro_esperado,
           c.valor_contado as dinheiro_contado,
           c.valor_contado - (c.resumo->>'naGaveta')::numeric as diferenca
    from caixas c where c.loja_id = %L
    order by c.aberto_em desc $v$, 'caixa_' || s, p_loja);

  -- PEDIDOS
  execute format($v$
    create or replace view %I with (security_invoker = true) as
    select p.numero,
           to_char(p.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as data,
           case p.status when 'novo' then 'Novo' when 'andamento' then 'Em andamento'
                         when 'finalizado' then 'Finalizado' else 'Cancelado' end as situacao,
           case p.tipo when 'entrega' then 'Entrega' when 'retirada' then 'Retirada'
                       else case when p.mesa ~ '^\d+$' then 'Mesa ' || p.mesa else coalesce(p.mesa, 'Balcão') end end as tipo,
           p.cliente_nome as cliente,
           p.telefone,
           nullif(concat_ws(' - ', p.endereco, p.bairro), '') as endereco,
           (select string_agg((i->>'qtd') || 'x ' || (i->>'nome'), ' | ') from jsonb_array_elements(p.itens) i) as itens,
           p.subtotal, p.desconto, p.cupom, p.taxa as taxa_entrega, p.total,
           p.pagamento,
           case when p.pago then 'Sim' else 'Não' end as pago,
           p.troco_para,
           nullif(p.observacao, '') as observacao
    from pedidos p where p.loja_id = %L
    order by p.criado_em desc $v$, 'pedidos_' || s, p_loja);

  -- PRODUTOS
  execute format($v$
    create or replace view %I with (security_invoker = true) as
    select p.codigo, p.nome, p.categoria, p.preco, p.preco_oferta,
           case when p.ativo then 'Sim' else 'Não' end as no_site,
           case when p.em_falta then 'Sim' else 'Não' end as em_falta,
           case when p.mais_vendido then 'Sim' else 'Não' end as mais_vendido,
           p.estoque, nullif(p.descricao, '') as descricao, p.foto_url as foto
    from produtos p
    left join categorias c on c.loja_id = p.loja_id and c.nome = p.categoria
    where p.loja_id = %L
    order by c.ordem nulls last, p.categoria, p.ordem, p.nome $v$, 'produtos_' || s, p_loja);

  execute format('revoke all on %I, %I, %I from anon, authenticated', 'caixa_' || s, 'pedidos_' || s, 'produtos_' || s);
end $$;
revoke all on function criar_tabelas_loja(uuid, text) from public, anon, authenticated;

create or replace function tabelas_loja_auto() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if tg_op = 'INSERT' then
    perform criar_tabelas_loja(new.id, new.slug);
  elsif tg_op = 'DELETE' then
    s := replace(old.slug, '-', '_');
    execute format('drop view if exists %I, %I, %I', 'caixa_' || s, 'pedidos_' || s, 'produtos_' || s);
  end if;
  return null;
end $$;

-- troca o gatilho antigo (só caixa) pelo novo (caixa, pedidos e produtos)
drop trigger if exists t_tabela_caixa on lojas;
drop trigger if exists t_tabelas_loja on lojas;
create trigger t_tabelas_loja after insert or delete on lojas for each row execute function tabelas_loja_auto();

-- cria para as lojas que já existem
do $$ declare l record; begin
  for l in select id, slug from lojas loop perform criar_tabelas_loja(l.id, l.slug); end loop;
end $$;
