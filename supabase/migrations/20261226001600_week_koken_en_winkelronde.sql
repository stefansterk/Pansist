-- Week en koken: extra porties, niet gekookt, voorraad terugzetten, lunch en bakken, basis en eiwit voor afwisseling.
alter table public.meal_plans
  add column extra_portions int not null default 0 check (extra_portions between 0 and 20),
  add column servings int check (servings between 1 and 200),
  add column skipped boolean not null default false,
  add column used jsonb check (used is null or (jsonb_typeof(used) = 'array' and pg_column_size(used) < 20000));
comment on column public.meal_plans.extra_portions is 'Bewust meer koken, voor restjes; telt mee voor de boodschappen';
comment on column public.meal_plans.servings is 'Vast aantal porties, bijvoorbeeld bij bakken; leeg = wie er mee-eet plus gasten';
comment on column public.meal_plans.skipped is 'Stond gepland maar is niet gekookt of gegeten';
comment on column public.meal_plans.used is 'Wat er bij het koken van de voorraad af ging, om terug te kunnen zetten: [{product_id, qty, expires_on}]';
alter table public.meal_plans drop constraint meal_plans_meal_check;
alter table public.meal_plans add constraint meal_plans_meal_check check (meal in ('ontbijt', 'lunch', 'diner', 'bakken'));

alter table public.recipes
  add column base text check (base in ('pasta', 'rijst', 'aardappel', 'brood', 'noedels', 'granen', 'anders')),
  add column protein text check (protein in ('kip', 'rund', 'varken', 'vis', 'vega', 'peul', 'ei', 'kaas', 'anders'));
comment on column public.recipes.base is 'Basis voor afwisseling; leeg = de app leidt het af uit de ingredienten';

-- Gerechten naar een andere dag. In een keer, zodat twee dagen kunnen wisselen zonder half resultaat.
create function public.move_meals(p_moves jsonb)
returns setof public.meal_plans language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_ids uuid[]; v_n int;
begin
  if hh is null then raise exception 'Niet ingelogd'; end if;
  if jsonb_typeof(p_moves) <> 'object' then raise exception 'Ongeldige verplaatsing'; end if;
  select array_agg(key::uuid), count(*) into v_ids, v_n from jsonb_each_text(p_moves);
  if v_n is null or v_n = 0 or v_n > 31 then raise exception 'Ongeldige verplaatsing'; end if;
  perform 1 from meal_plans where id = any(v_ids) and household_id = hh for update;
  if (select count(*) from meal_plans where id = any(v_ids) and household_id = hh and meal = 'diner') <> v_n then raise exception 'Deze planning is intussen veranderd. Probeer het opnieuw.'; end if;
  if exists (select 1 from meal_plans where id = any(v_ids) and (cooked_at is not null or skipped)) then raise exception 'Een gekookt gerecht kun je niet verplaatsen'; end if;
  if exists (select 1 from jsonb_each_text(p_moves) where value::date < current_date - 1 or value::date > current_date + 90)
    or (select count(distinct value) from jsonb_each_text(p_moves)) <> v_n then raise exception 'Ongeldige dag'; end if;
  if exists (select 1 from meal_plans mp join jsonb_each_text(p_moves) m on mp.date = m.value::date
             where mp.household_id = hh and mp.meal = 'diner' and mp.id <> all(v_ids)) then raise exception 'Op die dag staat intussen iets anders. Probeer het opnieuw.'; end if;
  update meal_plans set date = date + 36500 where id = any(v_ids);
  return query update meal_plans mp set date = m.value::date from jsonb_each_text(p_moves) m where mp.id = m.key::uuid returning mp.*;
end $$;
revoke all on function public.move_meals(jsonb) from public, anon;
grant execute on function public.move_meals(jsonb) to authenticated;

-- Lijst: niet op voorraad, dus via een andere winkel.
alter table public.shopping_items add column alt_for_store uuid references public.stores(id) on delete set null;
comment on column public.shopping_items.alt_for_store is 'Was niet op voorraad bij deze winkel en wordt nu ergens anders gehaald';
create index shopping_items_alt_store_idx on public.shopping_items(alt_for_store) where alt_for_store is not null;
create or replace function private.check_same_household_3()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null and not exists (select 1 from products where id = new.product_id and household_id = new.household_id) then raise exception 'product_other_household'; end if;
  if new.store_id is not null and not exists (select 1 from stores where id = new.store_id and household_id = new.household_id) then raise exception 'store_other_household'; end if;
  if new.alt_for_store is not null and not exists (select 1 from stores where id = new.alt_for_store and household_id = new.household_id) then raise exception 'store_other_household'; end if;
  return new;
end $$;

-- Voorraad: wanneer voor het laatst nagekeken, en wat op moet.
alter table public.products add column checked_at timestamptz, add column use_up boolean not null default false;

-- Winkelronde: wie is er aan het winkelen, en wat stond er bij het begin op de lijst.
create table public.shopping_trips (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  shoppers uuid[] not null default '{}',
  snapshot jsonb not null default '{}' check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) < 60000),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  items int not null default 0 check (items between 0 and 1000),
  total numeric check (total >= 0)
);
create unique index shopping_trips_open_idx on public.shopping_trips(household_id, store_id) where finished_at is null;
create index shopping_trips_household_idx on public.shopping_trips(household_id, started_at);
create index shopping_trips_store_idx on public.shopping_trips(store_id);
create function private.check_trip_household()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from stores where id = new.store_id and household_id = new.household_id) then raise exception 'store_other_household'; end if;
  return new;
end $$;
revoke all on function private.check_trip_household() from public, anon, authenticated;
create trigger shopping_trips_check before insert or update on public.shopping_trips for each row execute function private.check_trip_household();
alter table public.shopping_trips enable row level security;
create policy "leden lezen" on public.shopping_trips for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.shopping_trips for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen" on public.shopping_trips for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen" on public.shopping_trips for delete to authenticated using (household_id = (select private.my_household_id()));
revoke all on public.shopping_trips from anon;
grant select, insert, update, delete on public.shopping_trips to authenticated;
alter publication supabase_realtime add table public.shopping_trips;

-- Plant de eigen AI een dag opnieuw, dan vervallen extra porties en "niet gekookt" van het oude plan.
do $$
declare d text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  if position('choices = excluded.choices,' in d) = 0 then raise exception 'mcp_call niet gevonden'; end if;
  d := replace(d, 'choices = excluded.choices,', 'choices = excluded.choices, skipped = false, extra_portions = 0, servings = null, leftover_id = null,');
  execute d;
end $$;
