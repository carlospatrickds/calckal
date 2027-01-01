-- Alergias e restrições de cada pessoa, em palavras dela (ex.: {leite, amendoim}).
alter table public.profiles
  add column avoid text[] not null default '{}'
  check (cardinality(avoid) <= 20 and char_length(array_to_string(avoid, ',')) <= 400);
