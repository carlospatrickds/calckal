-- Pratos prontos da casa: ingredientes já medidos e o modo de preparo.
-- items guarda uma cópia dos valores, no mesmo formato aceito por save_meal.
create table public.dishes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  kind text check (kind in ('cafe', 'almoco', 'lanche', 'jantar')),
  prep text not null default '' check (char_length(prep) <= 1500),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40
    and pg_column_size(items) < 20000),
  updated_at timestamptz not null default now()
);
create unique index dishes_name_idx on public.dishes (lower(name));
alter table public.dishes enable row level security;
revoke all on public.dishes from anon, authenticated;
grant select, insert, update, delete on public.dishes to authenticated;
create policy "members manage dishes" on public.dishes for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
