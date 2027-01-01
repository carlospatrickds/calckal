-- Objetivo passa a ser um plano: quantos quilos, em quantos dias, a partir de quando.
alter table public.profiles drop constraint profiles_goal_check;
update public.profiles set goal = 'manter';
alter table public.profiles
  add column goal_kg numeric(4, 1) check (goal_kg between 0.5 and 10),
  add column goal_days integer check (goal_days between 14 and 365),
  add column goal_start date,
  add column goal_start_kg numeric(5, 2) check (goal_start_kg between 30 and 350),
  add constraint profiles_goal_check check (
    goal = 'manter' or
    (goal = 'perder' and num_nonnulls(goal_kg, goal_days, goal_start, goal_start_kg) = 4));
