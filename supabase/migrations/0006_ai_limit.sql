-- Limite diário de IA sobe de 20 para 40 por pessoa: ler a despensa gasta um uso por print.
create or replace function public.consume_analysis()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_limit constant integer := 40;  -- limite diário por usuário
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
