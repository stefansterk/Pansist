-- Pansist fase 4: prijzen per product en winkel, aanbiedingen, en betaalde prijzen.
create table public.product_prices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  store_id uuid references public.stores(id) on delete cascade,
  price numeric not null check (price >= 0 and price < 10000),
  is_offer boolean not null default false,
  offer_until date,
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index product_prices_product_idx on public.product_prices(product_id, recorded_at desc);
create index product_prices_household_idx on public.product_prices(household_id);
alter table public.shopping_items add column price_paid numeric check (price_paid >= 0 and price_paid < 10000);

create or replace function private.check_same_household_4()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from products where id = new.product_id and household_id = new.household_id) then raise exception 'product_other_household'; end if;
  if new.store_id is not null and not exists (select 1 from stores where id = new.store_id and household_id = new.household_id) then raise exception 'store_other_household'; end if;
  return new;
end $$;
create trigger product_prices_check before insert or update on public.product_prices for each row execute function private.check_same_household_4();
revoke all on function private.check_same_household_4() from public, anon, authenticated;

alter table public.product_prices enable row level security;
create policy "leden lezen" on public.product_prices for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.product_prices for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen" on public.product_prices for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen" on public.product_prices for delete to authenticated using (household_id = (select private.my_household_id()));
grant select, insert, update, delete on public.product_prices to authenticated;
alter publication supabase_realtime add table public.product_prices;
