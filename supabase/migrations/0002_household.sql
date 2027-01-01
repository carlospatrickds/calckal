-- App da casa: só membros liberados usam, e cada um vê (sem editar) os dados do outro.
-- Membros são cadastrados à mão no banco, nunca pelo app.

create table public.household_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40)
);

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- SECURITY DEFINER evita recursão quando a própria tabela de membros usa esta regra.
create function private.is_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.household_members where user_id = (select auth.uid()))
$$;
revoke execute on function private.is_member() from public;
grant execute on function private.is_member() to authenticated;

alter table public.household_members enable row level security;
revoke all on public.household_members from anon, authenticated;
grant select on public.household_members to authenticated;
create policy "members read members" on public.household_members for select to authenticated
  using ((select private.is_member()));

-- Troca as regras de 0001: leitura entre membros, escrita só do dono.
do $$
declare t record;
begin
  for t in select * from (values ('profiles', 'own profile'), ('weights', 'own weights'),
                                 ('meals', 'own meals'), ('meal_items', 'own meal items')) as x(tab, old) loop
    execute format('drop policy %I on public.%I', t.old, t.tab);
    execute format('create policy "members read" on public.%I for select to authenticated using ((select private.is_member()))', t.tab);
    execute format('create policy "owner inserts" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id and (select private.is_member()))', t.tab);
    execute format('create policy "owner updates" on public.%I for update to authenticated using ((select auth.uid()) = user_id and (select private.is_member())) with check ((select auth.uid()) = user_id)', t.tab);
    execute format('create policy "owner deletes" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t.tab);
  end loop;
end $$;

-- Lista de alimentos da casa. Valores por 100 g da parte comestível, pronta para consumo.
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  groups text[] not null check (
    cardinality(groups) between 1 and 3 and
    groups <@ array['carbo', 'proteina', 'recheio', 'feijao', 'fruta', 'verdura', 'outro']),
  unit_label text check (char_length(unit_label) <= 40),
  unit_grams numeric(6, 1) check (unit_grams between 1 and 2000),
  kcal numeric(6, 1) not null check (kcal between 0 and 900),
  protein_g numeric(5, 1) not null default 0 check (protein_g between 0 and 100),
  carbs_g numeric(5, 1) not null default 0 check (carbs_g between 0 and 100),
  fat_g numeric(5, 1) not null default 0 check (fat_g between 0 and 100),
  source text not null default 'Cadastro' check (char_length(source) <= 60)
);
create unique index foods_name_idx on public.foods (lower(name));
alter table public.foods enable row level security;
revoke all on public.foods from anon, authenticated;
grant select, insert, update, delete on public.foods to authenticated;
create policy "members manage foods" on public.foods for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));

insert into public.foods (name, groups, unit_label, unit_grams, kcal, protein_g, carbs_g, fat_g, source) values
  ('Arroz branco cozido', '{carbo}', null, null, 128.3, 2.5, 28.1, 0.2, 'TACO'),
  ('Macaxeira cozida', '{carbo}', null, null, 125.4, 0.6, 30.1, 0.3, 'TACO'),
  ('Cuscuz de milho cozido', '{carbo}', null, null, 113.5, 2.2, 25.3, 0.7, 'TACO'),
  ('Cará cozido', '{carbo}', null, null, 77.6, 1.5, 18.9, 0.1, 'TACO'),
  ('Batata-doce cozida', '{carbo}', null, null, 76.8, 0.6, 18.4, 0.1, 'TACO'),
  ('Batata inglesa cozida', '{carbo}', null, null, 51.6, 1.2, 11.9, 0, 'TACO'),
  ('Banana-da-terra', '{carbo}', null, null, 128, 1.4, 33.7, 0.2, 'TACO'),
  ('Goma de tapioca hidratada', '{carbo}', null, null, 242, 0, 60, 0, 'Rótulo (varia por marca)'),
  ('Pão francês', '{carbo}', 'unidade', 50, 299.8, 8, 58.6, 3.1, 'TACO'),
  ('Pão de forma integral', '{carbo}', 'fatia', 25, 253.2, 9.4, 49.9, 3.7, 'TACO'),
  ('Ovo de galinha cozido', '{proteina,recheio}', 'unidade', 50, 145.7, 13.3, 0.6, 9.5, 'TACO'),
  ('Ovo de galinha frito', '{proteina,recheio}', 'unidade', 50, 240.2, 15.6, 1.2, 18.6, 'TACO'),
  ('Peito de frango grelhado sem pele', '{proteina}', null, null, 159.2, 32, 0, 2.5, 'TACO'),
  ('Coxa de frango cozida sem pele', '{proteina}', null, null, 167.4, 26.9, 0, 5.9, 'TACO'),
  ('Sobrecoxa de frango assada sem pele', '{proteina}', null, null, 232.9, 29.2, 0, 12, 'TACO'),
  ('Fígado bovino grelhado', '{proteina}', null, null, 225, 29.9, 4.2, 9, 'TACO'),
  ('Patinho grelhado', '{proteina}', null, null, 219.3, 35.9, 0, 7.3, 'TACO'),
  ('Queijo coalho', '{recheio}', null, null, 373, 24.5, 0.7, 30.3, 'IBGE'),
  ('Queijo minas frescal', '{recheio}', null, null, 264.3, 17.4, 3.2, 20.2, 'TACO'),
  ('Queijo mozarela', '{recheio}', null, null, 329.9, 22.6, 3, 25.2, 'TACO'),
  ('Requeijão cremoso', '{recheio}', 'colher de sopa', 30, 257, 9.6, 2.4, 23.4, 'TACO'),
  ('Feijão carioca cozido', '{feijao}', null, null, 76.4, 4.8, 13.6, 0.5, 'TACO'),
  ('Feijão-fradinho cozido', '{feijao}', null, null, 78, 5.1, 13.5, 0.6, 'TACO'),
  ('Feijão preto cozido', '{feijao}', null, null, 77, 4.5, 14, 0.5, 'TACO'),
  ('Lentilha cozida', '{feijao}', null, null, 92.6, 6.3, 16.3, 0.5, 'TACO'),
  ('Banana-prata', '{fruta}', 'unidade', 70, 98.2, 1.3, 26, 0.1, 'TACO'),
  ('Mamão formosa', '{fruta}', null, null, 45.3, 0.8, 11.6, 0.1, 'TACO'),
  ('Mamão papaia', '{fruta}', null, null, 40.2, 0.5, 10.4, 0.1, 'TACO'),
  ('Manga Tommy', '{fruta}', null, null, 50.7, 0.9, 12.8, 0.2, 'TACO'),
  ('Melancia', '{fruta}', null, null, 32.6, 0.9, 8.1, 0, 'TACO'),
  ('Melão', '{fruta}', null, null, 29.4, 0.7, 7.5, 0, 'TACO'),
  ('Caju', '{fruta}', null, null, 43.1, 1, 10.3, 0.3, 'TACO'),
  ('Abacaxi', '{fruta}', null, null, 48.3, 0.9, 12.3, 0.1, 'TACO'),
  ('Goiaba vermelha', '{fruta}', null, null, 54.2, 1.1, 13, 0.4, 'TACO'),
  ('Laranja-pera', '{fruta}', null, null, 36.8, 1, 9, 0.1, 'TACO'),
  ('Cenoura cozida', '{verdura}', null, null, 29.9, 0.9, 6.7, 0.2, 'TACO'),
  ('Cenoura crua', '{verdura}', null, null, 34.1, 1.3, 7.7, 0.2, 'TACO'),
  ('Jerimum (abóbora cabotiá) cozido', '{verdura}', null, null, 48, 1.4, 10.8, 0.7, 'TACO'),
  ('Chuchu cozido', '{verdura}', null, null, 18.5, 0.4, 4.8, 0, 'TACO'),
  ('Tomate', '{verdura}', null, null, 15.3, 1.1, 3.1, 0.2, 'TACO'),
  ('Leite integral', '{outro}', null, null, 60, 3.2, 4.5, 3.3, 'IBGE'),
  ('Café sem açúcar', '{outro}', null, null, 9.1, 0.7, 1.5, 0.1, 'TACO'),
  ('Iogurte natural', '{outro}', null, null, 51.5, 4.1, 1.9, 3, 'TACO'),
  ('Óleo ou azeite', '{outro}', 'colher de chá', 5, 884, 0, 0, 100, 'Gordura pura');

-- A cota de IA passa a valer só para membros.
create or replace function public.consume_analysis()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_limit constant integer := 20;  -- limite diário por usuário
  v_user uuid := auth.uid();
  v_used integer;
begin
  if v_user is null or not private.is_member() then raise exception 'Acesso restrito'; end if;
  insert into public.analysis_usage as u (user_id, day, used)
    values (v_user, (now() at time zone 'America/Sao_Paulo')::date, 1)
    on conflict (user_id, day) do update set used = u.used + 1 where u.used < v_limit
    returning u.used into v_used;
  return case when v_used is null then -1 else v_limit - v_used end;
end $$;
