-- Testa permissões num Postgres local vazio: psql -v ON_ERROR_STOP=1 -f tests/rls.sql
create role anon; create role authenticated;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
-- Imita o padrão antigo do Supabase, que libera tudo para anon/authenticated.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
\ir ../supabase/migrations/0001_initial_schema.sql
\ir ../supabase/migrations/0002_household.sql
\ir ../supabase/migrations/0003_goal_plan.sql
\ir ../supabase/migrations/0004_pantry.sql
\ir ../supabase/migrations/0005_allergies.sql
\ir ../supabase/migrations/0006_ai_limit.sql
\ir ../supabase/migrations/0007_dishes.sql
\ir ../supabase/migrations/0008_edit_meal.sql
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
insert into public.household_members values ('00000000-0000-0000-0000-00000000000a', 'A'), ('00000000-0000-0000-0000-00000000000b', 'B');

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';
select public.save_meal('almoco', 'foto', now(), '[{"name":"Arroz","grams":120,"kcal":154,"protein_g":3},{"name":"Feijão","grams":100,"kcal":76}]') as meal \gset
insert into public.weights (measured_on, weight_kg) values (current_date, 72.9);
insert into public.weights (measured_on, weight_kg) values (current_date, 72.5)
  on conflict (user_id, measured_on) do update set weight_kg = excluded.weight_kg;
select public.update_meal(:'meal', 'jantar', now(), '[{"name":"Arroz","grams":100,"kcal":128},{"name":"Feijão","grams":100,"kcal":76},{"name":"Ovo","grams":50,"kcal":88}]');
do $$ begin
  assert (select count(*) from public.meal_items) = 3 and (select kind from public.meals) = 'jantar', 'edição não gravou';
end $$;
select set_config('test.meal', :'meal', false);

do $$ begin
  assert (select count(*) from public.meal_items) = 3, 'itens salvos';
  insert into public.profiles (sex, birth_date, height_cm, activity) values ('F', '1990-01-01', 165, 1.2);
  update public.profiles set goal = 'perder', goal_kg = 1.5, goal_days = 40, goal_start = current_date, goal_start_kg = 70;
  begin update public.profiles set goal_days = null; assert false, 'plano incompleto';
  exception when check_violation then null; end;
  for i in 1..40 loop assert public.consume_analysis() = 40 - i, 'cota'; end loop;
  assert public.consume_analysis() = -1 and public.consume_analysis() = -1, 'limite';
  begin update public.analysis_usage set used = 0; assert false, 'zerou a cota';
  exception when insufficient_privilege then null; end;
  begin perform public.save_meal('almoco', 'foto', now(), '[{"name":"x","grams":-1,"kcal":1}]'); assert false, 'aceitou inválido';
  exception when check_violation then null; end;
  assert (select count(*) from public.meals) = 1, 'refeição órfã';
end $$;

set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ declare n int; begin
  assert (select count(*) from public.meal_items) = 3 and (select count(*) from public.weights) = 1, 'B deveria ver A';
  assert (select count(*) from public.household_members) = 2 and (select count(*) from public.foods) > 40, 'lista da casa';
  delete from public.meals; get diagnostics n = row_count; assert n = 0, 'B apagou de A';
  update public.weights set weight_kg = 99; get diagnostics n = row_count; assert n = 0, 'B editou A';
  begin perform public.update_meal(current_setting('test.meal')::uuid, 'cafe', now(), '[{"name":"x","grams":1,"kcal":1}]'); assert false, 'B editou refeição de A';
  exception when raise_exception then null; end;
  perform public.save_pantry('[{"name":"Arroz","quantity":"2 kg"},{"name":"arroz ","quantity":"1 kg"},{"name":"Ovo"}]', false);
  perform public.save_pantry(jsonb_build_array(jsonb_build_object('name', 'ARROZ', 'quantity', '5 kg', 'food_id', (select id from public.foods limit 1))), false);
  assert (select count(*) from public.pantry_items) = 2, 'duplicou';
  assert (select quantity = '5 kg' and food_id is not null from public.pantry_items where lower(name) = 'arroz'), 'atualização';
  perform public.save_pantry('[{"name":"Leite"}]', true);
  assert (select count(*) from public.pantry_items) = 1, 'troca da lista';
  insert into public.dishes (name, kind, items) values ('Pão com ovo', 'cafe', '[{"name":"Pão","grams":50,"kcal":150}]');
  begin insert into public.dishes (name, items) values ('pão com OVO', '[{}]'); assert false, 'prato repetido'; exception when unique_violation then null; end;
  begin insert into public.dishes (name, items) values ('Vazio', '[]'); assert false, 'prato vazio'; exception when check_violation then null; end;
  begin insert into public.household_members values ('00000000-0000-0000-0000-00000000000c', 'C'); assert false, 'membro pelo app';
  exception when insufficient_privilege then null; end;
  begin insert into public.meal_items (meal_id, name, grams, kcal) values (current_setting('test.meal')::uuid, 'x', 1, 1); assert false, 'B anexou item em A';
  exception when foreign_key_violation then null; end;
  begin insert into public.weights (user_id, measured_on, weight_kg) values ('00000000-0000-0000-0000-00000000000a', '2026-01-01', 70); assert false, 'B gravou como A';
  exception when insufficient_privilege then null; end;
end $$;

-- C tem conta, mas não foi liberado.
set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.meals) + (select count(*) from public.weights) + (select count(*) from public.foods) + (select count(*) from public.pantry_items) + (select count(*) from public.dishes)
       + (select count(*) from public.household_members) = 0, 'C viu dados';
  begin insert into public.weights (measured_on, weight_kg) values (current_date, 70); assert false, 'C gravou';
  exception when insufficient_privilege then null; end;
  begin perform public.consume_analysis(); assert false, 'C usou a IA'; exception when raise_exception then null; end;
end $$;

set role anon; set test.uid = '';
do $$ begin
  begin perform 1 from public.meals; assert false, 'anon leu'; exception when insufficient_privilege then null; end;
  begin perform public.consume_analysis(); assert false, 'anon usou cota'; exception when insufficient_privilege then null; end;
end $$;
\echo RLS OK
