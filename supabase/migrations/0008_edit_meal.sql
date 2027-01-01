-- Edita uma refeição já registrada numa transação só. Roda com as permissões do usuário.
create function public.update_meal(p_id uuid, p_kind text, p_eaten_at timestamptz, p_items jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'A refeição precisa ter de 1 a 40 itens';
  end if;
  update public.meals set kind = p_kind, eaten_at = p_eaten_at
    where id = p_id and user_id = (select auth.uid());
  if not found then raise exception 'Refeição não encontrada'; end if;
  delete from public.meal_items where meal_id = p_id and user_id = (select auth.uid());
  insert into public.meal_items (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g)
    select p_id, i.name, i.grams, i.kcal,
           coalesce(i.protein_g, 0), coalesce(i.carbs_g, 0), coalesce(i.fat_g, 0)
    from jsonb_to_recordset(p_items)
      as i(name text, grams numeric, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric);
end $$;

revoke execute on function public.update_meal(uuid, text, timestamptz, jsonb) from public, anon;
grant execute on function public.update_meal(uuid, text, timestamptz, jsonb) to authenticated;
