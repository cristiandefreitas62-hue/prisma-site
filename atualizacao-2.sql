-- =====================================================================
--  PRISMA — ATUALIZAÇÃO 2
--  (pagamento das mensalidades, primeiro acesso, modelo catálogo,
--   aviso no celular e loja de demonstração)
--  Rodar UMA vez no Supabase: SQL Editor > New query > colar > Run
-- =====================================================================

-- ---------- modelo da loja: "pedidos" (lanchonete, doceria...) ou "catalogo" (lojas em geral) ----------
alter table lojas add column if not exists modelo text not null default 'pedidos';
do $$ begin
  alter table lojas add constraint lojas_modelo_ok check (modelo in ('pedidos', 'catalogo'));
exception when duplicate_object then null; end $$;

-- ---------- aviso no celular (app ntfy) ----------
alter table config add column if not exists ntfy_topico text not null default '';

-- ---------- mensalidades recebidas (só a Prisma mexe) ----------
create table if not exists mensalidades_pagas (
  loja_id uuid not null references lojas(id) on delete cascade,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),   -- mês da mensalidade, ex.: 2026-12
  valor numeric(10,2) not null default 0,
  forma text not null default 'Pix',
  pago_em timestamptz not null default now(),
  primary key (loja_id, competencia)
);
alter table mensalidades_pagas enable row level security;
drop policy if exists mens_prisma on mensalidades_pagas;
create policy mens_prisma on mensalidades_pagas for all to authenticated using (eh_prisma()) with check (eh_prisma());
grant select, insert, update, delete on mensalidades_pagas to authenticated;
revoke all on mensalidades_pagas from anon;

-- o painel da loja pergunta: "a mensalidade deste mês já foi paga?" (para esconder o lembrete)
create or replace function mensalidade_paga(p_competencia text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from mensalidades_pagas
                where loja_id = loja_atual() and competencia = p_competencia and eh_membro(loja_atual()));
$$;
revoke all on function mensalidade_paga(text) from public;
grant execute on function mensalidade_paga(text) to authenticated;

-- ---------- primeiro acesso: este e-mail foi liberado pela Prisma? ----------
create or replace function email_liberado(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from membros where email = lower(trim(p_email)))
      or exists(select 1 from prisma_admins where email = lower(trim(p_email)));
$$;
revoke all on function email_liberado(text) from public;
grant execute on function email_liberado(text) to anon, authenticated;

-- ---------- LOJA DE DEMONSTRAÇÃO (link: /demo) ----------
do $$
declare d uuid;
begin
  if exists(select 1 from lojas where slug = 'demo') then return; end if;
  insert into lojas(slug, nome, plano, mensalidade, modelo) values ('demo', 'Loja Demonstração', 'Premium', 0, 'pedidos') returning id into d;
  update config set frase = 'Assim fica o catálogo da sua loja ✦', whatsapp = '5516994253489',
         endereco = 'Ituverava - SP', taxa_unica = 5, desconto_pix = 5, aberta = true
   where loja_id = d;
  insert into categorias(loja_id, nome, ordem) values
    (d, 'Lanches', 10), (d, 'Doces', 20), (d, 'Bebidas', 30), (d, 'Presentes', 40);
  insert into produtos(loja_id, id, nome, categoria, codigo, descricao, preco, preco_oferta, tem_opcoes, mais_vendido, combina, ordem) values
    (d, 'x-burguer', 'X-Burguer', 'Lanches', '01', 'Pão, hambúrguer, queijo, alface, tomate, maionese', 22.00, null, true, true, false, 10),
    (d, 'x-salada', 'X-Salada Especial', 'Lanches', '02', 'Pão, hambúrguer, queijo, presunto, alface, tomate, milho', 26.00, 23.90, true, false, false, 20),
    (d, 'bolo-pote', 'Bolo de Pote', 'Doces', '10', 'Massa de chocolate, brigadeiro, granulado', 14.00, null, true, true, true, 10),
    (d, 'brigadeiros', 'Caixa com 6 Brigadeiros', 'Doces', '11', 'Brigadeiro gourmet tradicional', 18.00, null, false, false, true, 20),
    (d, 'refri-lata', 'Refrigerante Lata', 'Bebidas', '20', '350 ml', 6.00, null, false, false, true, 10),
    (d, 'suco', 'Suco Natural', 'Bebidas', '21', '500 ml, laranja ou limão', 9.00, null, false, false, true, 20),
    (d, 'cesta', 'Cesta de Presente', 'Presentes', '30', 'Cesta com doces, cartão e laço', 79.90, null, false, false, false, 10);
  insert into adicionais(loja_id, nome, preco, ordem) values
    (d, 'Bacon', 4.00, 10), (d, 'Queijo extra', 3.00, 20), (d, 'Embalagem para presente', 5.00, 30);
  insert into combos(loja_id, id, nome, preco, descricao, itens) values
    (d, 'combo-casal', 'Casal', 49.90, '2 X-Burguer + 2 Refrigerantes',
     '[{"produto_id":"x-burguer","qtd":2},{"produto_id":"refri-lata","qtd":2}]');
  insert into cupons(loja_id, codigo, percentual) values (d, 'PRISMA10', 10);
end $$;

-- PRISMA: resumo de todas as lojas (só a administradora vê)
create or replace function resumo_lojas()
returns table(loja_id uuid, pedidos_hoje int, pedidos_mes int, vendas_mes numeric, ultimo_pedido timestamptz)
language sql stable security definer set search_path = public as $$
  with t as (
    select (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as hoje,
           (date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as mes
  )
  select l.id,
         (count(p.id) filter (where p.criado_em >= t.hoje))::int,
         (count(p.id) filter (where p.criado_em >= t.mes))::int,
         coalesce(sum(p.total) filter (where p.criado_em >= t.mes), 0),
         max(p.criado_em)
  from lojas l
  cross join t
  left join pedidos p on p.loja_id = l.id and p.status <> 'cancelado'
  where eh_prisma()
  group by l.id;
$$;
revoke all on function resumo_lojas() from public;
grant execute on function resumo_lojas() to authenticated;

-- pronto! ✦
