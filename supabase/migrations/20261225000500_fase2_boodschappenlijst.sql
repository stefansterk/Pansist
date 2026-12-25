-- Pansist fase 2c: boodschappenlijst. Automatische regels worden in de app berekend uit de
-- weekplanning en de minimale voorraad; deze tabel bevat handmatige items en het logboek van
-- wat er is afgevinkt (zodat iedereen live ziet wat al gekocht is en het kan terugzetten).
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  qty numeric check (qty > 0),
  unit text check (char_length(unit) <= 20),
  store_id uuid references public.stores(id) on delete set null,
  source text not null default 'handmatig' check (source in ('handmatig','auto')),
  batch_id uuid references public.pantry_batches(id) on delete set null,
  added_by uuid references auth.users(id) on delete set null,
  checked_at timestamptz,
  checked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index shopping_items_household_idx on public.shopping_items(household_id, checked_at);

create or replace function private.check_same_household_3()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null and not exists (select 1 from products where id = new.product_id and household_id = new.household_id) then raise exception 'product_other_household'; end if;
  if new.store_id is not null and not exists (select 1 from stores where id = new.store_id and household_id = new.household_id) then raise exception 'store_other_household'; end if;
  return new;
end $$;
create trigger shopping_items_check before insert or update on public.shopping_items for each row execute function private.check_same_household_3();

alter table public.shopping_items enable row level security;
create policy "leden lezen" on public.shopping_items for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.shopping_items for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen" on public.shopping_items for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen" on public.shopping_items for delete to authenticated using (household_id = (select private.my_household_id()));
grant select, insert, update, delete on public.shopping_items to authenticated;
revoke all on function private.check_same_household_3() from public, anon, authenticated;
alter publication supabase_realtime add table public.shopping_items;
