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
