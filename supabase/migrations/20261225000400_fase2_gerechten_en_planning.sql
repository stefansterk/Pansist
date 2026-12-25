-- Pansist fase 2b: gerechten met ingrediënten, en de weekplanning.

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  servings int not null default 4 check (servings between 1 and 50),
  prep_minutes int check (prep_minutes between 1 and 1440),
  diet text check (diet in ('vegan','vega','vis','vlees')),
  steps text check (char_length(steps) <= 20000),
  source_url text check (source_url ~ '^https?://'),
  image_url text check (image_url ~ '^https://'),
  favorite boolean not null default false,
  rating int check (rating between 1 and 5),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recipes_household_idx on public.recipes(household_id);

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  qty numeric check (qty >= 0),
  unit text check (char_length(unit) <= 20),
  sort int not null default 0
);
create index recipe_ingredients_recipe_idx on public.recipe_ingredients(recipe_id);
create index recipe_ingredients_household_idx on public.recipe_ingredients(household_id);

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  date date not null,
  meal text not null default 'diner' check (meal in ('ontbijt','lunch','diner')),
  kind text not null default 'recept' check (kind in ('recept','restjes','uit','geen')),
  recipe_id uuid references public.recipes(id) on delete set null,
  note text check (char_length(note) <= 200),
  cooks uuid[] not null default '{}',
  eaters uuid[],
  guests int not null default 0 check (guests between 0 and 30),
  cooked_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (household_id, date, meal)
);
create index meal_plans_household_date_idx on public.meal_plans(household_id, date);

create or replace function private.check_same_household_2()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'recipes' then
    new.updated_at := now();
  elsif tg_table_name = 'recipe_ingredients' then
    if not exists (select 1 from recipes where id = new.recipe_id and household_id = new.household_id) then raise exception 'recipe_other_household'; end if;
    if new.product_id is not null and not exists (select 1 from products where id = new.product_id and household_id = new.household_id) then raise exception 'product_other_household'; end if;
  elsif tg_table_name = 'meal_plans' then
    new.updated_at := now();
    if new.recipe_id is not null and not exists (select 1 from recipes where id = new.recipe_id and household_id = new.household_id) then raise exception 'recipe_other_household'; end if;
  end if;
  return new;
end $$;
create trigger recipes_check before insert or update on public.recipes for each row execute function private.check_same_household_2();
create trigger recipe_ingredients_check before insert or update on public.recipe_ingredients for each row execute function private.check_same_household_2();
create trigger meal_plans_check before insert or update on public.meal_plans for each row execute function private.check_same_household_2();

alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.meal_plans enable row level security;

do $$
declare t text;
begin
  foreach t in array array['recipes','recipe_ingredients','meal_plans'] loop
    execute format('create policy "leden lezen" on public.%I for select to authenticated using (household_id = (select private.my_household_id()))', t);
    execute format('create policy "leden voegen toe" on public.%I for insert to authenticated with check (household_id = (select private.my_household_id()))', t);
    execute format('create policy "leden wijzigen" on public.%I for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()))', t);
    execute format('create policy "leden verwijderen" on public.%I for delete to authenticated using (household_id = (select private.my_household_id()))', t);
  end loop;
end $$;

grant select, insert, update, delete on public.recipes, public.recipe_ingredients, public.meal_plans to authenticated;
revoke all on function private.check_same_household_2() from public, anon, authenticated;
alter publication supabase_realtime add table public.recipes, public.recipe_ingredients, public.meal_plans;
