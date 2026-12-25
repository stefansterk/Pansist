-- Pansist fase 2a: winkels, producten en voorraad (partijen met houdbaarheid).

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  kind text not null default 'winkel' check (kind in ('winkel', 'bezorg')),
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index stores_household_idx on public.stores(household_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  brand text check (char_length(brand) <= 60),
  barcode text check (barcode ~ '^[0-9]{6,14}$'),
  category text not null default 'overig' check (category in ('groente','brood','vlees','zuivel','droog','conserven','diepvries','drinken','snoep','huishouden','overig')),
  unit text not null default 'st' check (unit in ('st','g','ml')),
  pack numeric not null default 1 check (pack > 0),
  min_qty numeric not null default 0 check (min_qty >= 0),
  shelf_days int check (shelf_days between 1 and 3650),
  diet text not null default 'vegan' check (diet in ('vegan','vega','vis','vlees')),
  store_id uuid references public.stores(id) on delete set null,
  image_url text check (image_url ~ '^https://'),
  off_code text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, barcode)
);
create index products_household_idx on public.products(household_id);
create index products_store_idx on public.products(store_id);

create table public.pantry_batches (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty numeric not null check (qty > 0),
  expires_on date,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now()
);
create index pantry_product_idx on public.pantry_batches(product_id);
create index pantry_household_idx on public.pantry_batches(household_id);

create or replace function private.check_same_household()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'products' then
    new.updated_at := now();
    if new.store_id is not null and not exists (select 1 from stores where id = new.store_id and household_id = new.household_id) then
      raise exception 'store_other_household';
    end if;
  elsif tg_table_name = 'pantry_batches' then
    if not exists (select 1 from products where id = new.product_id and household_id = new.household_id) then
      raise exception 'product_other_household';
    end if;
  end if;
  return new;
end $$;
create trigger products_check before insert or update on public.products for each row execute function private.check_same_household();
create trigger pantry_check before insert or update on public.pantry_batches for each row execute function private.check_same_household();

alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.pantry_batches enable row level security;

create policy "leden lezen winkels" on public.stores for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen winkels toe" on public.stores for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen winkels" on public.stores for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen winkels" on public.stores for delete to authenticated using (household_id = (select private.my_household_id()));

create policy "leden lezen producten" on public.products for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen producten toe" on public.products for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen producten" on public.products for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen producten" on public.products for delete to authenticated using (household_id = (select private.my_household_id()));

create policy "leden lezen voorraad" on public.pantry_batches for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen voorraad toe" on public.pantry_batches for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen voorraad" on public.pantry_batches for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
create policy "leden verwijderen voorraad" on public.pantry_batches for delete to authenticated using (household_id = (select private.my_household_id()));

grant select, insert, update, delete on public.stores, public.products, public.pantry_batches to authenticated;
revoke all on function private.check_same_household() from public, anon, authenticated;

alter publication supabase_realtime add table public.stores, public.products, public.pantry_batches;
