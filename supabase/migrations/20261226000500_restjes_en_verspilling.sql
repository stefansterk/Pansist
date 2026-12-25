-- Restjes (porties, koelkast of vriezer, houdbaar tot) en een logboek van wat er weggegooid is.
create table public.leftovers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  recipe_id uuid references public.recipes(id) on delete set null,
  name text not null check (char_length(name) between 1 and 100),
  portions int not null check (portions between 1 and 50),
  location text not null default 'koelkast' check (location in ('koelkast','vriezer')),
  until date not null,
  created_at timestamptz not null default now()
);
create index leftovers_household_idx on public.leftovers(household_id);
alter table public.meal_plans add column leftover_id uuid references public.leftovers(id) on delete set null;
alter table public.leftovers enable row level security;
create policy "leden lezen" on public.leftovers for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.leftovers for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen" on public.leftovers for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen" on public.leftovers for delete to authenticated using (household_id = (select private.my_household_id()));
grant select, insert, update, delete on public.leftovers to authenticated;
alter publication supabase_realtime add table public.leftovers;

create table public.waste_log (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  qty numeric,
  unit text,
  created_at timestamptz not null default now()
);
alter table public.waste_log enable row level security;
create policy "leden lezen" on public.waste_log for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.waste_log for insert to authenticated with check (household_id = (select private.my_household_id()));
grant select, insert on public.waste_log to authenticated;
