-- =====================================================================
--  PRISMA — SISTEMA DAS LOJAS (várias lojas num banco só)
--  Feito a partir do sistema da Mota Lanches.
--  Rodar UMA vez no Supabase (projeto "sistema-lojas"):
--  SQL Editor > New query > colar tudo > Run
--
--  Como o banco sabe qual é a loja: o site manda o cabeçalho "x-loja"
--  com o nome curto da loja (ex.: ?loja=mota). Cada loja só enxerga
--  e só mexe nas próprias coisas.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- LOJAS, ADMINISTRADORA DA PRISMA E QUEM ACESSA CADA PAINEL
-- ---------------------------------------------------------------------
create table if not exists prisma_admins (
  email text primary key
);
insert into prisma_admins(email) values ('cristiandefreitas62@gmail.com') on conflict do nothing;

create table if not exists lojas (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,40}$'),
  nome text not null,
  ativa boolean not null default true,
  plano text not null default 'Essencial',
  mensalidade numeric(10,2) not null default 0,
  vencimento_dia int not null default 10 check (vencimento_dia between 1 and 31),
  criado_em timestamptz not null default now()
);

create table if not exists membros (
  loja_id uuid not null references lojas(id) on delete cascade,
  email text not null,
  primary key (loja_id, email)
);

-- ---------------------------------------------------------------------
-- FUNÇÕES DE PERMISSÃO
-- ---------------------------------------------------------------------
create or replace function meu_email() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt()->>'email', ''));
$$;

create or replace function eh_prisma() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from prisma_admins where email = meu_email());
$$;

create or replace function eh_membro(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select l is not null and (eh_prisma() or exists(select 1 from membros where loja_id = l and email = meu_email()));
$$;

-- a loja que o site pediu (cabeçalho x-loja)
create or replace function loja_atual() returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from lojas l
  where l.slug = lower(nullif(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json->>'x-loja', ''))
    and (l.ativa or eh_membro(l.id));
$$;

-- "pode usar o painel desta loja?" (o painel chama esta função)
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(eh_membro(loja_atual()), false);
$$;

-- ---------------------------------------------------------------------
-- DADOS DE CADA LOJA
-- ---------------------------------------------------------------------
create table if not exists config (
  loja_id uuid primary key default loja_atual() references lojas(id) on delete cascade,
  id int not null default 1,
  nome text not null default '',
  whatsapp text not null default '',
  whatsapp2 text not null default '',
  chave_pix text not null default '',
  pix_tipo text not null default 'telefone',
  pix_nome text not null default '',
  pix_cidade text not null default '',
  frase text not null default '',
  endereco text not null default '',
  horario text not null default '',
  horarios jsonb,
  instagram text not null default '',
  desconto_pix numeric(5,2) not null default 0,
  aberta boolean not null default true,
  taxa_modo text not null default 'unica',
  taxa_unica numeric(10,2) not null default 0,
  entrega_gratis_ate timestamptz,
  entrega_gratis_todo_dia boolean not null default false,
  proximo_numero int not null default 1
);

-- código secreto dos QR Codes das mesas (só o painel vê)
create table if not exists mesa_codigos (
  loja_id uuid primary key default loja_atual() references lojas(id) on delete cascade,
  codigo text not null default encode(gen_random_bytes(6), 'hex')
);

create table if not exists categorias (
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  nome text not null,
  ordem int not null default 0,
  primary key (loja_id, nome)
);

create table if not exists produtos (
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  id text not null,
  nome text not null,
  categoria text not null,
  codigo text,
  descricao text not null default '',
  preco numeric(10,2) not null default 0 check (preco >= 0),
  preco_oferta numeric(10,2) check (preco_oferta >= 0),
  tem_opcoes boolean not null default true,
  ativo boolean not null default true,
  em_falta boolean not null default false,
  mais_vendido boolean not null default false,
  combina boolean not null default false,
  foto_url text,
  ordem int not null default 0,
  estoque int,
  primary key (loja_id, id),
  foreign key (loja_id, categoria) references categorias(loja_id, nome) on update cascade
);

create table if not exists adicionais (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  nome text not null,
  preco numeric(10,2) not null default 0 check (preco >= 0),
  ativo boolean not null default true,
  ordem int not null default 0
);

create table if not exists combos (
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  id text not null,
  nome text not null,
  preco numeric(10,2) not null default 0 check (preco >= 0),
  descricao text not null default '',
  itens jsonb not null default '[]',
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  primary key (loja_id, id)
);

create table if not exists bairros (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  nome text not null,
  taxa numeric(10,2) not null default 0
);

create table if not exists cupons (
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  codigo text not null,
  percentual numeric(5,2) not null check (percentual > 0 and percentual <= 100),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  primary key (loja_id, codigo)
);

create table if not exists ingredientes (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  nome text not null,
  unidade text not null default 'un',
  quantidade numeric(12,3) not null default 0,
  avisar_em numeric(12,3),
  por_lanche numeric(12,3),
  ordem int not null default 0
);

create table if not exists pedidos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  numero int not null,
  criado_em timestamptz not null default now(),
  status text not null default 'novo' check (status in ('novo','andamento','finalizado','cancelado')),
  tipo text not null check (tipo in ('entrega','retirada','mesa')),
  mesa text,
  cliente_nome text not null default '',
  telefone text not null default '',
  endereco text,
  bairro text,
  referencia text,
  itens jsonb not null default '[]',
  subtotal numeric(10,2) not null default 0,
  desconto numeric(10,2) not null default 0,
  cupom text,
  taxa numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  pagamento text not null default '',
  troco_para numeric(10,2),
  observacao text not null default '',
  pago boolean not null default false,
  pago_em timestamptz,
  baixas jsonb not null default '{}'
);
create index if not exists pedidos_loja_data on pedidos(loja_id, criado_em desc);
create index if not exists pedidos_loja_status on pedidos(loja_id, status);

create table if not exists caixas (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz,
  valor_inicial numeric(10,2) not null default 0,
  valor_contado numeric(10,2),
  resumo jsonb
);

create table if not exists caixa_movimentos (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  caixa_id bigint not null references caixas(id) on delete cascade,
  tipo text not null check (tipo in ('entrada','saida')),
  valor numeric(10,2) not null check (valor >= 0),
  descricao text not null default '',
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- AUTOMÁTICOS (gatilhos)
-- ---------------------------------------------------------------------
-- loja nova: já cria os dados da loja e o código das mesas
create or replace function nova_loja() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into config(loja_id, nome) values (new.id, new.nome) on conflict do nothing;
  insert into mesa_codigos(loja_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists t_nova_loja on lojas;
create trigger t_nova_loja after insert on lojas for each row execute function nova_loja();

-- nome da loja trocado pela Prisma: muda também no site
create or replace function nome_loja() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.nome is distinct from old.nome then
    perform set_config('prisma.interno', '1', true);
    update config set nome = new.nome where loja_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists t_nome_loja on lojas;
create trigger t_nome_loja after update on lojas for each row execute function nome_loja();

-- a loja não troca o próprio nome nem a numeração direto (só pelo sistema)
create or replace function proteger_config() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('prisma.interno', true), '') <> '1' and not eh_prisma() then
    new.loja_id := old.loja_id;
    new.nome := old.nome;
    new.proximo_numero := old.proximo_numero;
  end if;
  return new;
end $$;
drop trigger if exists t_proteger_config on config;
create trigger t_proteger_config before update on config for each row execute function proteger_config();

-- e-mails sempre em minúsculas
create or replace function email_minusculo() returns trigger language plpgsql as $$
begin new.email := lower(trim(new.email)); return new; end $$;
drop trigger if exists t_email_membros on membros;
create trigger t_email_membros before insert or update on membros for each row execute function email_minusculo();
drop trigger if exists t_email_prisma on prisma_admins;
create trigger t_email_prisma before insert or update on prisma_admins for each row execute function email_minusculo();

-- pedido cancelado: devolve o estoque que tinha baixado
create or replace function devolver_estoque() returns trigger
language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if new.status = 'cancelado' and old.status <> 'cancelado' then
    for x in select value from jsonb_array_elements(coalesce(old.baixas->'ingr', '[]')) loop
      update ingredientes set quantidade = quantidade + (x->>'q')::numeric
        where id = (x->>'id')::bigint and loja_id = old.loja_id;
    end loop;
    for x in select value from jsonb_array_elements(coalesce(old.baixas->'prod', '[]')) loop
      update produtos set estoque = estoque + (x->>'q')::int
        where id = x->>'id' and loja_id = old.loja_id and estoque is not null;
    end loop;
    new.baixas := '{}';
  end if;
  return new;
end $$;
drop trigger if exists t_devolver_estoque on pedidos;
create trigger t_devolver_estoque before update on pedidos for each row execute function devolver_estoque();

-- ---------------------------------------------------------------------
-- SEGURANÇA (cada loja só vê e mexe no que é dela)
-- ---------------------------------------------------------------------
alter table prisma_admins enable row level security;
alter table lojas enable row level security;
alter table membros enable row level security;

drop policy if exists lojas_ver on lojas;
create policy lojas_ver on lojas for select to authenticated using (eh_membro(id));
drop policy if exists lojas_prisma on lojas;
create policy lojas_prisma on lojas for all to authenticated using (eh_prisma()) with check (eh_prisma());

drop policy if exists membros_ver on membros;
create policy membros_ver on membros for select to authenticated using (eh_prisma() or email = meu_email());
drop policy if exists membros_prisma on membros;
create policy membros_prisma on membros for all to authenticated using (eh_prisma()) with check (eh_prisma());

do $$
declare t text;
begin
  -- o cliente do site pode LER (só da loja do link); só a loja mexe
  foreach t in array array['config','categorias','produtos','adicionais','combos','bairros'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ler', t);
    execute format('create policy %I on %I for select to anon, authenticated using (loja_id = (select loja_atual()))', t || '_ler', t);
    execute format('drop policy if exists %I on %I', t || '_loja', t);
    execute format('create policy %I on %I for all to authenticated using (loja_id = (select loja_atual()) and eh_membro(loja_id)) with check (loja_id = (select loja_atual()) and eh_membro(loja_id))', t || '_loja', t);
  end loop;
  -- só a loja vê e mexe
  foreach t in array array['mesa_codigos','cupons','ingredientes','pedidos','caixas','caixa_movimentos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_loja', t);
    execute format('create policy %I on %I for all to authenticated using (loja_id = (select loja_atual()) and eh_membro(loja_id)) with check (loja_id = (select loja_atual()) and eh_membro(loja_id))', t || '_loja', t);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select on config, categorias, produtos, adicionais, combos, bairros to anon;
grant select, insert, update, delete on config, categorias, produtos, adicionais, combos, bairros,
  mesa_codigos, cupons, ingredientes, pedidos, caixas, caixa_movimentos, lojas, membros to authenticated;
revoke all on mesa_codigos, cupons, ingredientes, pedidos, caixas, caixa_movimentos, lojas, membros, prisma_admins from anon;
revoke all on prisma_admins from authenticated;
-- pedidos só entram pela função criar_pedido (que confere os preços)
revoke insert on pedidos from authenticated;
-- config é criada sozinha junto com a loja
revoke insert, delete on config, mesa_codigos from authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
-- AJUDANTES
-- ---------------------------------------------------------------------
create or replace function sem_acento(t text) returns text language sql immutable as $$
  select translate(lower(trim(coalesce(t, ''))), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
$$;

create or replace function minutos(t text) returns int language sql immutable as $$
  select coalesce(nullif(split_part(t, ':', 1), '')::int, 0) * 60 + coalesce(nullif(split_part(t, ':', 2), '')::int, 0);
$$;

-- está dentro do horário de funcionamento? (hora de Brasília; sem dia marcado = sempre)
create or replace function dentro_horario(h jsonb) returns boolean
language plpgsql stable as $$
declare
  dias text[] := array['dom','seg','ter','qua','qui','sex','sab'];
  agora timestamp := now() at time zone 'America/Sao_Paulo';
  d int := extract(dow from agora)::int;
  m int := extract(hour from agora)::int * 60 + extract(minute from agora)::int;
  hoje jsonb; ontem jsonb; a int; f int; k text; tem boolean := false;
begin
  if h is null or jsonb_typeof(h) <> 'object' then return true; end if;
  foreach k in array dias loop
    if coalesce((h->k->>'aberto')::boolean, false) then tem := true; end if;
  end loop;
  if not tem then return true; end if;
  hoje := h->dias[d + 1];
  ontem := h->dias[((d + 6) % 7) + 1];
  if coalesce((hoje->>'aberto')::boolean, false) then
    a := minutos(hoje->>'abre'); f := minutos(hoje->>'fecha');
    if (a < f and m >= a and m < f) or (a >= f and m >= a) then return true; end if;
  end if;
  if coalesce((ontem->>'aberto')::boolean, false) then
    a := minutos(ontem->>'abre'); f := minutos(ontem->>'fecha');
    if a >= f and m < f then return true; end if;
  end if;
  return false;
end $$;

-- ---------------------------------------------------------------------
-- CRIAR PEDIDO (site, QR Code da mesa e comanda do painel)
-- O preço é calculado AQUI, então ninguém muda o valor pelo navegador.
-- ---------------------------------------------------------------------
create or replace function criar_pedido(p jsonb)
returns table(pedido_id uuid, pedido_numero int, pedido_total numeric)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare
  v_loja uuid := loja_atual();
  c config%rowtype;
  painel boolean;
  v_tipo text := coalesce(p->>'tipo', '');
  v_mesa text := nullif(left(trim(coalesce(p->>'mesa', '')), 20), '');
  v_nome text := left(trim(coalesce(p->>'cliente_nome', '')), 80);
  v_tel text := left(trim(coalesce(p->>'telefone', '')), 20);
  v_pag text := coalesce(p->>'pagamento', '');
  v_item jsonb; v_add jsonb; x jsonb;
  pr produtos%rowtype; cb combos%rowtype; ad adicionais%rowtype; ing record;
  v_qtd int; v_aq int; v_unit numeric; v_sub numeric := 0;
  v_itens jsonb := '[]'; v_adds jsonb; v_sem jsonb;
  v_prod_baixa jsonb := '{}';      -- produto -> quantidade (estoque de produto)
  v_uso jsonb := '[]';             -- [{desc, sem[], add[{nome,qtd}], qtd}] para baixar o estoque
  v_ingr_baixa jsonb := '[]';
  v_q numeric; v_desc_itens text[]; v_conta numeric;
  v_pct numeric; v_desc_cupom numeric := 0; v_desc_pix numeric := 0; v_taxa numeric := 0; v_total numeric;
  v_cupom text := nullif(upper(trim(coalesce(p->>'cupom', ''))), '');
  v_troco numeric; v_num int; v_id uuid;
  agora_min int := extract(hour from now() at time zone 'America/Sao_Paulo')::int * 60
                 + extract(minute from now() at time zone 'America/Sao_Paulo')::int;
begin
  if v_loja is null then raise exception 'LOJA_NAO_ENCONTRADA'; end if;
  select * into c from config where loja_id = v_loja for update;   -- trava: numeração sem repetir
  if not found then raise exception 'LOJA_NAO_ENCONTRADA'; end if;
  painel := eh_membro(v_loja);

  if v_tipo not in ('entrega', 'retirada', 'mesa') then raise exception 'DADOS_INVALIDOS'; end if;

  if v_tipo = 'mesa' then
    if nullif(p->>'mesa_token', '') is not null then
      -- cliente pelo QR Code da mesa
      if not exists(select 1 from mesa_codigos where loja_id = v_loja and codigo = p->>'mesa_token')
         or v_mesa is null or v_mesa !~ '^\d{1,4}$' then
        raise exception 'MESA_INVALIDA';
      end if;
      v_pag := 'Pagar no final';
      painel := false;
    elsif not painel then
      raise exception 'SO_PAINEL';
    else
      v_mesa := coalesce(v_mesa, 'Balcão');
      if v_pag not in ('Pagar no final', 'Dinheiro', 'Pix', 'Cartão de crédito', 'Cartão de débito', 'A prazo') then
        raise exception 'DADOS_INVALIDOS';
      end if;
      if v_pag = 'A prazo' and length(v_nome) < 2 then raise exception 'DADOS_INVALIDOS'; end if;
    end if;
    if v_nome = '' then v_nome := case when v_mesa ~ '^\d+$' then 'Mesa ' || v_mesa else v_mesa end; end if;
  else
    if length(v_nome) < 2 or length(regexp_replace(v_tel, '\D', '', 'g')) < 10 then raise exception 'DADOS_INVALIDOS'; end if;
    if v_tipo = 'entrega' and (length(trim(coalesce(p->>'endereco', ''))) < 3 or length(trim(coalesce(p->>'bairro', ''))) < 2) then
      raise exception 'DADOS_INVALIDOS';
    end if;
    if v_pag not in ('Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito') then raise exception 'DADOS_INVALIDOS'; end if;
    v_mesa := null;
  end if;

  -- loja aberta e no horário (a comanda do painel pode lançar mesmo fechada)
  if not painel then
    if not c.aberta then raise exception 'LOJA_FECHADA'; end if;
    if not dentro_horario(c.horarios) then raise exception 'FORA_DO_HORARIO'; end if;
    -- muitos pedidos seguidos do mesmo telefone
    if v_tipo <> 'mesa' and (select count(*) from pedidos
        where loja_id = v_loja and regexp_replace(telefone, '\D', '', 'g') = regexp_replace(v_tel, '\D', '', 'g')
          and criado_em > now() - interval '10 minutes') >= 4 then
      raise exception 'MUITOS_PEDIDOS';
    end if;
  end if;

  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens') = 0
     or jsonb_array_length(p->'itens') > 80 then
    raise exception 'DADOS_INVALIDOS';
  end if;

  -- ---------- itens ----------
  for v_item in select value from jsonb_array_elements(p->'itens') loop
    v_qtd := greatest(1, least(99, coalesce((v_item->>'qtd')::int, 1)));

    if coalesce(v_item->>'tipo', 'produto') = 'combo' then
      select * into cb from combos where loja_id = v_loja and id = v_item->>'id' and ativo;
      if not found then raise exception 'ITEM_INDISPONIVEL'; end if;
      for x in select value from jsonb_array_elements(cb.itens) loop
        select * into pr from produtos where loja_id = v_loja and id = x->>'produto_id' and ativo and not em_falta;
        if not found then raise exception 'ITEM_INDISPONIVEL'; end if;
        v_prod_baixa := jsonb_set(v_prod_baixa, array[pr.id],
          to_jsonb(coalesce((v_prod_baixa->>pr.id)::int, 0) + (x->>'qtd')::int * v_qtd));
        if pr.tem_opcoes then
          v_uso := v_uso || jsonb_build_array(jsonb_build_object('desc', pr.descricao, 'sem', '[]'::jsonb, 'add', '[]'::jsonb, 'qtd', (x->>'qtd')::int * v_qtd));
        end if;
      end loop;
      v_unit := cb.preco;
      v_itens := v_itens || jsonb_build_array(jsonb_build_object(
        'tipo', 'combo', 'id', cb.id, 'codigo', null, 'nome', 'Combo ' || cb.nome, 'qtd', v_qtd,
        'preco', v_unit, 'sem', '[]'::jsonb, 'add', '[]'::jsonb, 'obs', left(coalesce(v_item->>'obs', ''), 140)));
    else
      select * into pr from produtos where loja_id = v_loja and id = v_item->>'id' and ativo and not em_falta;
      if not found then raise exception 'ITEM_INDISPONIVEL'; end if;
      v_unit := case when pr.preco_oferta is not null and pr.preco_oferta < pr.preco then pr.preco_oferta else pr.preco end;
      v_adds := '[]';
      if pr.tem_opcoes and jsonb_typeof(v_item->'add') = 'array' then
        for v_add in select value from jsonb_array_elements(v_item->'add') limit 30 loop
          select * into ad from adicionais where loja_id = v_loja and id = (v_add->>'id')::bigint and ativo;
          if not found then raise exception 'ITEM_INDISPONIVEL'; end if;
          v_aq := greatest(1, least(5, coalesce((v_add->>'qtd')::int, 1)));
          v_unit := v_unit + ad.preco * v_aq;
          v_adds := v_adds || jsonb_build_array(jsonb_build_object('id', ad.id, 'nome', ad.nome, 'preco', ad.preco, 'qtd', v_aq));
        end loop;
      end if;
      v_sem := '[]';
      if pr.tem_opcoes and jsonb_typeof(v_item->'sem') = 'array' then
        select coalesce(jsonb_agg(left(value, 60)), '[]') into v_sem
          from (select value from jsonb_array_elements_text(v_item->'sem') limit 30) s;
      end if;
      v_prod_baixa := jsonb_set(v_prod_baixa, array[pr.id], to_jsonb(coalesce((v_prod_baixa->>pr.id)::int, 0) + v_qtd));
      if pr.tem_opcoes then
        v_uso := v_uso || jsonb_build_array(jsonb_build_object('desc', pr.descricao, 'sem', v_sem, 'add', v_adds, 'qtd', v_qtd));
      end if;
      v_itens := v_itens || jsonb_build_array(jsonb_build_object(
        'tipo', 'produto', 'id', pr.id, 'codigo', pr.codigo, 'nome', pr.nome, 'qtd', v_qtd,
        'preco', v_unit, 'sem', v_sem, 'add', v_adds, 'obs', left(coalesce(v_item->>'obs', ''), 140)));
    end if;
    v_sub := v_sub + v_unit * v_qtd;
  end loop;

  -- ---------- estoque dos produtos (quando a loja controla) ----------
  for x in select jsonb_build_object('id', key, 'q', value) from jsonb_each(v_prod_baixa) loop
    update produtos set estoque = estoque - (x->>'q')::int
      where loja_id = v_loja and id = x->>'id' and estoque is not null and estoque >= (x->>'q')::int;
    if not found and exists(select 1 from produtos where loja_id = v_loja and id = x->>'id' and estoque is not null) then
      raise exception 'SEM_ESTOQUE:%', (select nome from produtos where loja_id = v_loja and id = x->>'id');
    end if;
  end loop;

  -- ---------- valores ----------
  if v_cupom is not null and v_tipo <> 'mesa' then
    select percentual into v_pct from cupons where loja_id = v_loja and codigo = v_cupom and ativo;
    if not found then raise exception 'CUPOM_INVALIDO'; end if;
    v_desc_cupom := round(v_sub * v_pct) / 100;
  else
    v_cupom := null;
  end if;
  if v_pag = 'Pix' and c.desconto_pix > 0 then
    v_desc_pix := round((v_sub - v_desc_cupom) * c.desconto_pix) / 100;
  end if;
  if v_tipo = 'entrega' and not (coalesce(c.entrega_gratis_ate > now(), false) or (c.entrega_gratis_todo_dia and agora_min >= 360)) then
    v_taxa := c.taxa_unica;
  end if;
  v_total := v_sub - v_desc_cupom - v_desc_pix + v_taxa;
  if v_pag = 'Dinheiro' and coalesce(p->>'troco_para', '') ~ '^\d{1,6}([.,]\d{1,2})?$' then
    v_troco := replace(p->>'troco_para', ',', '.')::numeric;
  end if;

  -- ---------- estoque de insumos (baixa sozinho; não trava a venda) ----------
  for ing in select * from ingredientes where loja_id = v_loja and por_lanche is not null loop
    v_conta := 0;
    for x in select value from jsonb_array_elements(v_uso) loop
      select array_agg(sem_acento(regexp_replace(trim(t), '\.$', ''))) into v_desc_itens
        from unnest(string_to_array(coalesce(x->>'desc', ''), ',')) t;
      if sem_acento(ing.nome) = any(coalesce(v_desc_itens, '{}'))
         and not exists(select 1 from jsonb_array_elements_text(x->'sem') s where sem_acento(s) = sem_acento(ing.nome)) then
        v_conta := v_conta + (x->>'qtd')::int;
      end if;
      select v_conta + coalesce(sum((a->>'qtd')::int), 0) * (x->>'qtd')::int into v_conta
        from jsonb_array_elements(x->'add') a where sem_acento(a->>'nome') = sem_acento(ing.nome);
    end loop;
    if v_conta > 0 then
      v_q := least(ing.quantidade, v_conta * ing.por_lanche);
      update ingredientes set quantidade = quantidade - v_q where id = ing.id;
      v_ingr_baixa := v_ingr_baixa || jsonb_build_array(jsonb_build_object('id', ing.id, 'q', v_q));
    end if;
  end loop;

  -- ---------- número e gravação ----------
  v_num := c.proximo_numero;
  perform set_config('prisma.interno', '1', true);
  update config set proximo_numero = proximo_numero + 1 where loja_id = v_loja;

  insert into pedidos(loja_id, numero, tipo, mesa, cliente_nome, telefone, endereco, bairro, referencia, itens,
                      subtotal, desconto, cupom, taxa, total, pagamento, troco_para, observacao, baixas)
  values (v_loja, v_num, v_tipo, v_mesa, v_nome, case when v_tipo = 'mesa' then '' else v_tel end,
          case when v_tipo = 'entrega' then left(trim(p->>'endereco'), 160) end,
          case when v_tipo = 'entrega' then left(trim(p->>'bairro'), 80) end,
          case when v_tipo = 'entrega' then nullif(left(trim(coalesce(p->>'referencia', '')), 200), '') end,
          v_itens, v_sub, v_desc_cupom + v_desc_pix, v_cupom, v_taxa, v_total, v_pag, v_troco,
          left(coalesce(p->>'observacao', ''), 300),
          jsonb_build_object('ingr', v_ingr_baixa,
            'prod', (select coalesce(jsonb_agg(jsonb_build_object('id', key, 'q', value::int)), '[]')
                     from jsonb_each_text(v_prod_baixa) e
                     where exists(select 1 from produtos where loja_id = v_loja and id = e.key and estoque is not null))))
  returning id into v_id;

  return query select v_id, v_num, v_total;
end $$;

-- ---------------------------------------------------------------------
-- OUTRAS FUNÇÕES DO SITE
-- ---------------------------------------------------------------------
-- acompanhar o pedido (página "Meu pedido")
create or replace function ver_pedido(p_id uuid)
returns table(numero int, criado_em timestamptz, tipo text, total numeric, status text, pagamento text, pago boolean)
language sql stable security definer set search_path = public as $$
  select p.numero, p.criado_em, p.tipo, p.total, p.status, p.pagamento, p.pago
  from pedidos p where p.id = p_id and p.loja_id = loja_atual();
$$;

-- cupom vale? devolve o % de desconto (ou nada)
create or replace function validar_cupom(p_codigo text) returns numeric
language sql stable security definer set search_path = public as $$
  select percentual from cupons
  where loja_id = loja_atual() and codigo = upper(trim(p_codigo)) and ativo;
$$;

-- conta da mesa (QR Code): o que a mesa já pediu e ainda não pagou
create or replace function conta_mesa(p_mesa text, p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_loja uuid := loja_atual(); n int; tot numeric; its json;
begin
  if v_loja is null or not exists(select 1 from mesa_codigos where loja_id = v_loja and codigo = p_token) then
    return null;
  end if;
  select count(*), coalesce(sum(total), 0) into n, tot from pedidos
    where loja_id = v_loja and tipo = 'mesa' and mesa = p_mesa and not pago
      and pagamento = 'Pagar no final' and status <> 'cancelado';
  select coalesce(json_agg(json_build_object('qtd', i->'qtd', 'nome', i->'nome', 'preco', i->'preco', 'add', coalesce(i->'add', '[]'::jsonb))), '[]'::json)
    into its
    from pedidos p, jsonb_array_elements(p.itens) i
    where p.loja_id = v_loja and p.tipo = 'mesa' and p.mesa = p_mesa and not p.pago
      and p.pagamento = 'Pagar no final' and p.status <> 'cancelado';
  return json_build_object('pedidos', n, 'total', tot, 'itens', its);
end $$;

-- recomeçar a numeração (só com a lista de pedidos vazia)
create or replace function recomecar_numeracao() returns void
language plpgsql security definer set search_path = public as $$
declare v_loja uuid := loja_atual();
begin
  if not eh_membro(v_loja) then raise exception 'SO_PAINEL'; end if;
  if exists(select 1 from pedidos where loja_id = v_loja) then raise exception 'TEM_PEDIDOS'; end if;
  perform set_config('prisma.interno', '1', true);
  update config set proximo_numero = 1 where loja_id = v_loja;
end $$;

revoke all on function criar_pedido(jsonb), ver_pedido(uuid), validar_cupom(text), conta_mesa(text, text) from public;
grant execute on function criar_pedido(jsonb), ver_pedido(uuid), validar_cupom(text), conta_mesa(text, text) to anon, authenticated;
revoke all on function recomecar_numeracao() from public;
grant execute on function recomecar_numeracao() to authenticated;
grant execute on function is_admin(), eh_prisma(), eh_membro(uuid), loja_atual() to anon, authenticated;

-- ---------------------------------------------------------------------
-- FOTOS DOS PRODUTOS (cada loja na sua pasta)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', true) on conflict (id) do nothing;

create or replace function pasta_loja(caminho text) returns uuid
language sql immutable as $$
  select case when split_part(caminho, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(caminho, '/', 1)::uuid end;
$$;

drop policy if exists "prisma fotos ver" on storage.objects;
create policy "prisma fotos ver" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and eh_membro(pasta_loja(name)));
drop policy if exists "prisma fotos enviar" on storage.objects;
create policy "prisma fotos enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and eh_membro(pasta_loja(name)));
drop policy if exists "prisma fotos trocar" on storage.objects;
create policy "prisma fotos trocar" on storage.objects for update to authenticated
  using (bucket_id = 'fotos' and eh_membro(pasta_loja(name)));
drop policy if exists "prisma fotos apagar" on storage.objects;
create policy "prisma fotos apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and eh_membro(pasta_loja(name)));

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

-- PRISMA: coluna "loja_nome" ao lado de "loja_id" nas tabelas caixas e pedidos
-- (o nome é preenchido sozinho e acompanha se a loja mudar de nome)

alter table caixas  add column if not exists loja_nome text;
alter table pedidos add column if not exists loja_nome text;

-- preenche o que já existe
update caixas  c set loja_nome = l.nome from lojas l where l.id = c.loja_id and c.loja_nome is distinct from l.nome;
update pedidos p set loja_nome = l.nome from lojas l where l.id = p.loja_id and p.loja_nome is distinct from l.nome;

-- novos caixas e pedidos já entram com o nome
create or replace function por_nome_loja() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select nome into new.loja_nome from lojas where id = new.loja_id;
  return new;
end $$;
drop trigger if exists t_nome_caixa on caixas;
create trigger t_nome_caixa before insert or update of loja_id on caixas for each row execute function por_nome_loja();
drop trigger if exists t_nome_pedido on pedidos;
create trigger t_nome_pedido before insert or update of loja_id on pedidos for each row execute function por_nome_loja();

-- loja mudou de nome: atualiza também
create or replace function nome_loja_tabelas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.nome is distinct from old.nome then
    update caixas  set loja_nome = new.nome where loja_id = new.id;
    update pedidos set loja_nome = new.nome where loja_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists t_nome_loja_tabelas on lojas;
create trigger t_nome_loja_tabelas after update on lojas for each row execute function nome_loja_tabelas();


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

-- ---------- alerta de pedido atrasado (minutos; 0 = não avisar) ----------
alter table config add column if not exists alerta_minutos int not null default 30;

-- ---------- despesas (contas a pagar) de cada loja ----------
create table if not exists despesas (
  id bigint generated by default as identity primary key,
  loja_id uuid not null default loja_atual() references lojas(id) on delete cascade,
  descricao text not null,
  categoria text not null default 'Outros',
  valor numeric(10,2) not null check (valor >= 0),
  vencimento date not null default (now() at time zone 'America/Sao_Paulo')::date,
  pago boolean not null default false,
  pago_em date,
  criado_em timestamptz not null default now()
);
create index if not exists despesas_loja_venc on despesas(loja_id, vencimento);
alter table despesas enable row level security;
drop policy if exists despesas_loja on despesas;
create policy despesas_loja on despesas for all to authenticated
  using (loja_id = (select loja_atual()) and eh_membro(loja_id))
  with check (loja_id = (select loja_atual()) and eh_membro(loja_id));
grant select, insert, update, delete on despesas to authenticated;
revoke all on despesas from anon;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- último acesso de cada loja (o painel da loja avisa quando a dona entra) ----------
alter table lojas add column if not exists ultimo_acesso timestamptz;

create or replace function registrar_acesso() returns void
language sql security definer set search_path = public as $$
  update lojas set ultimo_acesso = now()
  where id = loja_atual()
    and exists(select 1 from membros where loja_id = lojas.id and email = meu_email())  -- só a própria loja
    and not eh_prisma();                                                                -- você entrando não conta
$$;
revoke all on function registrar_acesso() from public, anon;
grant execute on function registrar_acesso() to authenticated;



-- ---------- novos campos das lojas ----------
alter table lojas add column if not exists teste_ate date;                 -- teste grátis até
alter table lojas add column if not exists suspensa boolean not null default false;
alter table lojas add column if not exists motivo_suspensao text;

-- ---------- ficha da loja (só a Prisma vê) ----------
create table if not exists fichas (
  loja_id uuid primary key references lojas(id) on delete cascade,
  dono text not null default '',
  telefone text not null default '',
  documento text not null default '',      -- CNPJ ou CPF
  endereco text not null default '',
  inicio date,
  observacoes text not null default ''
);

-- ---------- anotações por loja (só a Prisma vê) ----------
create table if not exists anotacoes (
  id bigint generated by default as identity primary key,
  loja_id uuid not null references lojas(id) on delete cascade,
  texto text not null,
  criado_em timestamptz not null default now()
);

-- ---------- recados da Prisma para as lojas ----------
create table if not exists recados (
  id bigint generated by default as identity primary key,
  texto text not null,
  lojas uuid[],                             -- vazio = todas as lojas
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------- possíveis clientes (comércios que você está procurando) ----------
create table if not exists prospects (
  id bigint generated by default as identity primary key,
  nome text not null,
  contato text not null default '',
  telefone text not null default '',
  cidade text not null default '',
  segmento text not null default '',
  situacao text not null default 'A visitar',
  proximo_contato date,
  observacoes text not null default '',
  criado_em timestamptz not null default now()
);

-- ---------- ajustes da Prisma (suspensão automática e metas) ----------
create table if not exists prisma_ajustes (
  id int primary key default 1 check (id = 1),
  suspender_apos_dias int not null default 0,   -- 0 = não suspende sozinho
  meta_lojas int not null default 0,
  meta_receita numeric(10,2) not null default 0
);
insert into prisma_ajustes(id) values (1) on conflict do nothing;

-- ---------- segurança: só a Prisma mexe nessas tabelas ----------
do $$ declare t text; begin
  foreach t in array array['fichas','anotacoes','recados','prospects','prisma_ajustes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_prisma', t);
    execute format('create policy %I on %I for all to authenticated using (eh_prisma()) with check (eh_prisma())', t || '_prisma', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- loja suspensa: catálogo sai do ar (o painel da dona continua abrindo) ----------
create or replace function loja_atual() returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from lojas l
  where l.slug = lower(nullif(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json->>'x-loja', ''))
    and ((l.ativa and not l.suspensa) or eh_membro(l.id));
$$;

-- o catálogo pergunta: "a loja está suspensa?" (para mostrar o aviso certo)
create or replace function situacao_loja(p_slug text) returns text
language sql stable security definer set search_path = public as $$
  select case when suspensa then 'suspensa' else 'ok' end from lojas where slug = lower(p_slug) and ativa;
$$;
revoke all on function situacao_loja(text) from public;
grant execute on function situacao_loja(text) to anon, authenticated;

-- recados que aparecem no painel da loja
create or replace function meus_recados()
returns table(id bigint, texto text, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.texto, r.criado_em from recados r
  where r.ativo and eh_membro(loja_atual()) and not eh_prisma()
    and (r.lojas is null or cardinality(r.lojas) = 0 or loja_atual() = any(r.lojas))
  order by r.criado_em desc limit 5;
$$;
revoke all on function meus_recados() from public, anon;
grant execute on function meus_recados() to authenticated;

-- suspende as lojas com mensalidade atrasada há mais de X dias (o Painel Prisma chama ao abrir)
create or replace function aplicar_suspensoes() returns int
language plpgsql security definer set search_path = public as $$
declare dias int; hoje date := (now() at time zone 'America/Sao_Paulo')::date; l record; venc date; n int := 0;
begin
  if not eh_prisma() then return 0; end if;
  select suspender_apos_dias into dias from prisma_ajustes where id = 1;
  if coalesce(dias, 0) <= 0 then return 0; end if;
  for l in select * from lojas where ativa and not suspensa and mensalidade > 0
             and (teste_ate is null or teste_ate < hoje) loop
    venc := make_date(extract(year from hoje)::int, extract(month from hoje)::int,
              least(l.vencimento_dia, extract(day from (date_trunc('month', hoje) + interval '1 month - 1 day'))::int));
    if hoje > venc + dias and not exists(select 1 from mensalidades_pagas
         where loja_id = l.id and competencia = to_char(venc, 'YYYY-MM')) then
      update lojas set suspensa = true, motivo_suspensao = 'atraso' where id = l.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function aplicar_suspensoes() from public, anon;
grant execute on function aplicar_suspensoes() to authenticated;

-- pagou: se estava suspensa por atraso, volta sozinha
create or replace function reativar_ao_pagar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update lojas set suspensa = false, motivo_suspensao = null
   where id = new.loja_id and suspensa and motivo_suspensao = 'atraso';
  return new;
end $$;
drop trigger if exists t_reativar_ao_pagar on mensalidades_pagas;
create trigger t_reativar_ao_pagar after insert on mensalidades_pagas for each row execute function reativar_ao_pagar();



-- pronto! ✦
