-- Gedeelde productcatalogus: producten die Open Food Facts niet kent (zoals gewogen kaas) herkennen bij andere huishoudens.
-- Alleen wie dat aanzet, deelt. Nooit gedeeld: van wie het komt, voorraad, prijzen en allergenen.
alter table public.household_settings add column share_products boolean not null default false;

create table public.catalog_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6,14}$'),
  -- Bij een nummer van de winkel zelf hoort de winkel erbij; anders leeg.
  shop text not null default '' check (char_length(shop) <= 40),
  name text not null check (char_length(name) between 1 and 80),
  brand text check (char_length(brand) <= 60),
  unit text not null check (unit in ('st', 'g', 'ml')),
  pack numeric not null check (pack > 0),
  category text not null,
  organic boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (household_id, code, shop)
);
create index catalog_entries_code_idx on public.catalog_entries(code, shop);
alter table public.catalog_entries enable row level security;
-- Geen regels: alleen te gebruiken via de functies hieronder.
revoke all on public.catalog_entries from anon, authenticated;

create or replace function private.shop_key(p_name text) returns text
language sql immutable set search_path = '' as $$ select left(case when k in ('ah', 'albertheijn') then 'albertheijn' else k end, 40) from (select regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]', '', 'g') k) x $$;

/* Code die een winkel zelf uitgeeft: begint met 2, behalve de landelijke 23-nummers voor gewogen producten. */
create or replace function private.is_shop_code(p_code text) returns boolean
language sql immutable set search_path = '' as $$ select p_code ~ '^2' and (length(p_code) = 6 or length(p_code) >= 12) $$;

create or replace function public.catalog_share(p_product uuid) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); p products; v_shop text := '';
begin
  if not coalesce((select share_products from household_settings where household_id = hh), false) then raise exception 'Delen staat uit bij jullie huishouden.'; end if;
  select * into p from products where id = p_product and household_id = hh;
  if p.id is null or p.barcode is null then raise exception 'Dit product heeft geen barcode.'; end if;
  if private.is_shop_code(p.barcode) then
    v_shop := private.shop_key((select name from stores where id = p.store_id));
    if v_shop = '' then raise exception 'Kies eerst een winkel: dit nummer is van de winkel zelf.'; end if;
  end if;
  if (select count(*) from catalog_entries where household_id = hh) >= 2000 then raise exception 'Jullie delen al heel veel producten.'; end if;
  insert into catalog_entries(household_id, code, shop, name, brand, unit, pack, category, organic)
    values (hh, p.barcode, v_shop, left(p.name, 80), left(p.brand, 60), p.unit, p.pack, p.category, p.organic)
  on conflict (household_id, code, shop) do update set name = excluded.name, brand = excluded.brand, unit = excluded.unit, pack = excluded.pack,
    category = excluded.category, organic = excluded.organic, updated_at = now();
end $$;

/* Wat andere huishoudens bij deze code invulden; wat het vaakst voorkomt eerst. Zegt nooit wie. */
create or replace function public.catalog_lookup(p_code text) returns table(name text, brand text, unit text, pack numeric, category text, organic boolean, shop text, households int)
language plpgsql stable security definer set search_path = public as $$
declare hh uuid := private.need_edit();
begin
  return query select (array_agg(e.name order by e.updated_at desc))[1], (array_agg(e.brand order by e.updated_at desc))[1], (array_agg(e.unit order by e.updated_at desc))[1],
      (array_agg(e.pack order by e.updated_at desc))[1], (array_agg(e.category order by e.updated_at desc))[1], (array_agg(e.organic order by e.updated_at desc))[1], e.shop, count(*)::int
    from catalog_entries e
    where e.code = p_code and e.household_id <> hh
      and (e.shop = '' or e.shop in (select private.shop_key(s.name) from stores s where s.household_id = hh))
    group by e.shop, lower(e.name) order by count(*) desc, max(e.updated_at) desc limit 3;
end $$;

/* Delen uitzetten haalt alles weg wat dit huishouden deelde. */
create or replace function private.stop_sharing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from catalog_entries where household_id = new.household_id;
  return null;
end $$;
create trigger household_settings_stop_sharing after update of share_products on public.household_settings
  for each row when (old.share_products and not new.share_products) execute function private.stop_sharing();

create or replace function public.admin_catalog(p_search text default '') returns table(id uuid, code text, shop text, name text, brand text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_app_admin() then raise exception 'not_app_admin'; end if;
  return query select e.id, e.code, e.shop, e.name, e.brand, e.updated_at from catalog_entries e
    where coalesce(p_search, '') = '' or e.name ilike '%' || p_search || '%' or e.code = p_search order by e.updated_at desc limit 100;
end $$;
create or replace function public.admin_catalog_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_app_admin() then raise exception 'not_app_admin'; end if;
  delete from catalog_entries where id = p_id;
end $$;

revoke all on function private.shop_key(text), private.is_shop_code(text), private.stop_sharing() from public, anon, authenticated;
revoke all on function public.catalog_share(uuid), public.catalog_lookup(text), public.admin_catalog(text), public.admin_catalog_delete(uuid) from public, anon;
grant execute on function public.catalog_share(uuid), public.catalog_lookup(text), public.admin_catalog(text), public.admin_catalog_delete(uuid) to authenticated;
