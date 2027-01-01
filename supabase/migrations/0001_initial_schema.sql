-- Calculadora de Déficit Calórico: esquema inicial.
-- Cada usuário só enxerga e altera as próprias linhas (RLS).

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  sex text not null check (sex in ('F', 'M')),
  birth_date date not null check (birth_date > date '1900-01-01'),
  height_cm numeric(5, 1) not null check (height_cm between 120 and 230),
  activity numeric(4, 3) not null check (activity between 1.2 and 1.9),
  goal text not null default 'manter' check (goal in ('manter', 'leve', 'moderado')),
  -- Uma única marca, sem dizer qual condição: guarda o mínimo de dado de saúde.
  needs_professional boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on date not null,
  weight_kg numeric(5, 2) not null check (weight_kg between 30 and 350),
  unique (user_id, measured_on)
);

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('cafe', 'almoco', 'lanche', 'jantar')),
  source text not null check (source in ('foto', 'manual')),
  eaten_at timestamptz not null default now(),
  unique (id, user_id)
);
create index meals_user_eaten_idx on public.meals (user_id, eaten_at desc);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null,
  user_id uuid not null default auth.uid(),
  name text not null check (char_length(name) between 1 and 120),
  grams numeric(7, 1) not null check (grams between 0 and 5000),
  kcal numeric(7, 1) not null check (kcal between 0 and 10000),
  protein_g numeric(6, 1) not null default 0 check (protein_g between 0 and 1000),
  carbs_g numeric(6, 1) not null default 0 check (carbs_g between 0 and 1000),
  fat_g numeric(6, 1) not null default 0 check (fat_g between 0 and 1000),
  -- A chave composta impede pendurar um item na refeição de outra pessoa.
  foreign key (meal_id, user_id) references public.meals (id, user_id) on delete cascade
);
create index meal_items_meal_idx on public.meal_items (meal_id, user_id);

-- Contador diário de análises de foto (protege o custo da OpenAI).
create table public.analysis_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  used integer not null default 0,
  primary key (user_id, day)
);

alter table public.profiles enable row level security;
alter table public.weights enable row level security;
alter table public.meals enable row level security;
alter table public.meal_items enable row level security;
alter table public.analysis_usage enable row level security;

create policy "own profile" on public.profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own weights" on public.weights for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own meals" on public.meals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own meal items" on public.meal_items for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "read own usage" on public.analysis_usage for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.profiles, public.weights, public.meals, public.meal_items, public.analysis_usage
  from anon, authenticated;
grant select, insert, update, delete
  on public.profiles, public.weights, public.meals, public.meal_items to authenticated;
grant select on public.analysis_usage to authenticated;

-- Grava refeição e itens numa transação só. Roda com as permissões do usuário.
create function public.save_meal(p_kind text, p_source text, p_eaten_at timestamptz, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'A refeição precisa ter de 1 a 40 itens';
  end if;
  insert into public.meals (kind, source, eaten_at)
    values (p_kind, p_source, p_eaten_at) returning id into v_id;
  insert into public.meal_items (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g)
    select v_id, i.name, i.grams, i.kcal,
           coalesce(i.protein_g, 0), coalesce(i.carbs_g, 0), coalesce(i.fat_g, 0)
    from jsonb_to_recordset(p_items)
      as i(name text, grams numeric, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric);
  return v_id;
end $$;

-- Consome uma análise do dia. Devolve quantas restam, ou -1 se o limite acabou.
-- SECURITY DEFINER porque o usuário não pode alterar o próprio contador.
create function public.consume_analysis()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_limit constant integer := 20;  -- limite diário por usuário
  v_user uuid := auth.uid();
  v_used integer;
begin
  if v_user is null then raise exception 'Sessão obrigatória'; end if;
  insert into public.analysis_usage as u (user_id, day, used)
    values (v_user, (now() at time zone 'America/Sao_Paulo')::date, 1)
    on conflict (user_id, day) do update set used = u.used + 1 where u.used < v_limit
    returning u.used into v_used;
  return case when v_used is null then -1 else v_limit - v_used end;
end $$;

revoke execute on function public.save_meal(text, text, timestamptz, jsonb) from public, anon;
revoke execute on function public.consume_analysis() from public, anon;
grant execute on function public.save_meal(text, text, timestamptz, jsonb) to authenticated;
grant execute on function public.consume_analysis() to authenticated;
