-- Despensa da casa: o que há disponível, ligado (quando possível) à lista de alimentos.
create table public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  quantity text not null default '' check (char_length(quantity) <= 40),
  food_id uuid references public.foods (id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index pantry_items_name_idx on public.pantry_items (lower(name));
create index pantry_items_food_idx on public.pantry_items (food_id);
alter table public.pantry_items enable row level security;
revoke all on public.pantry_items from anon, authenticated;
grant select, insert, update, delete on public.pantry_items to authenticated;
create policy "members manage pantry" on public.pantry_items for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));

-- Junta itens à despensa ou troca a lista inteira, numa transação só.
create function public.save_pantry(p_items jsonb, p_replace boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'A lista precisa ter de 1 a 200 itens';
  end if;
  if p_replace then delete from public.pantry_items where true; end if;
  insert into public.pantry_items (name, quantity, food_id)
    select distinct on (lower(trim(i.name))) trim(i.name), coalesce(i.quantity, ''), i.food_id
    from jsonb_to_recordset(p_items) as i(name text, quantity text, food_id uuid)
    order by lower(trim(i.name))
  on conflict (lower(name)) do update
    set quantity = excluded.quantity, updated_at = now(),
        food_id = coalesce(excluded.food_id, public.pantry_items.food_id);
end $$;
revoke execute on function public.save_pantry(jsonb, boolean) from public, anon;
grant execute on function public.save_pantry(jsonb, boolean) to authenticated;
