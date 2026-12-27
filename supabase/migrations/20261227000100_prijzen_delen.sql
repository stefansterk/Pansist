-- Prijzen delen tussen huishoudens. Staat uit tot een beheerder het aanzet; wie deelt, ziet ook de prijzen van anderen.
-- Er wordt niets gekopieerd: stopt een huishouden, dan zijn zijn prijzen meteen nergens meer te zien.
create table public.price_sharing (
  household_id uuid primary key references public.households(id) on delete cascade,
  since timestamptz not null default now()
);
alter table public.price_sharing enable row level security;
create policy "leden lezen" on public.price_sharing for select to authenticated using (household_id = (select private.my_household_id()));
-- Wijzigen kan alleen via set_price_sharing.
revoke all on public.price_sharing from anon, authenticated;
grant select on public.price_sharing to authenticated;

create index products_barcode_idx on public.products(barcode) where barcode is not null;

create or replace function public.set_price_sharing(p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_admin();
begin
  if p_on then insert into price_sharing(household_id) values (hh) on conflict do nothing;
  else delete from price_sharing where household_id = hh;
  end if;
  return coalesce(p_on, false);
end $$;

/*
 * Prijzen van andere huishoudens die delen, voor onze producten bij onze winkels. Zegt nooit van wie.
 *   product   dezelfde barcode, eenheid en verpakking; bij gewogen producten omgerekend
 *   winkel    dezelfde naam (AH = Albert Heijn)
 *   leeftijd  gewone prijzen hooguit 60 dagen oud, aanbiedingen zolang ze gelden en hooguit 21 dagen oud
 *   fouten    vanaf drie huishoudens valt weg wat ver van het midden ligt; daarna telt de nieuwste
 */
create or replace function public.shared_prices()
returns table(product_id uuid, store_id uuid, price numeric, organic boolean, is_offer boolean, offer_until date, seen_on date, households int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  hh uuid := private.my_household_id();
  today date := (now() at time zone 'Europe/Amsterdam')::date;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if not exists (select 1 from price_sharing s where s.household_id = hh) then return; end if;
  return query
  with mine as (
    -- Een code van zes cijfers die met 2 begint is van de winkel zelf; zeven cijfers met 23 is landelijk. Beide zijn gewogen producten.
    -- Langere codes met een 2 vooraan horen bij één stuk en zeggen niets over een ander.
    select p.id, p.barcode, p.unit, p.pack, p.barcode ~ '^2[0-9]{5}$' as shop_code, p.barcode ~ '^2[0-9]{5,6}$' as weighed, private.shop_key(ps.name) as shop
    from products p left join stores ps on ps.id = p.store_id
    where p.household_id = hh and p.barcode is not null and not (p.barcode ~ '^2' and length(p.barcode) >= 12) and not p.barcode ~ '^02'
  ), our_stores as (
    select s.id, private.shop_key(s.name) as shop from stores s where s.household_id = hh
  ), seen as (
    select distinct on (m.id, os.id, pp.organic, pp.is_offer, pp.household_id)
      m.id as pid, os.id as sid, pp.organic as bio, pp.is_offer as offer, pp.offer_until as until, pp.recorded_at as at,
      case when m.weighed then round(pp.price / op.pack * m.pack, 5) else pp.price end as amount
    from mine m
    join products op on op.barcode = m.barcode and op.household_id <> hh and op.unit = m.unit and (m.weighed or op.pack = m.pack)
    join price_sharing sh on sh.household_id = op.household_id
    join product_prices pp on pp.product_id = op.id and pp.price > 0 and pp.recorded_at <= now() + interval '1 hour'
      and pp.recorded_at > now() - case when pp.is_offer then interval '21 days' else interval '60 days' end
      and (not pp.is_offer or pp.offer_until >= today)
    join stores s on s.id = pp.store_id
    join our_stores os on os.shop <> '' and os.shop = private.shop_key(s.name)
    left join stores ops on ops.id = op.store_id
    where not m.shop_code or (m.shop = os.shop and private.shop_key(ops.name) = os.shop)
    order by m.id, os.id, pp.organic, pp.is_offer, pp.household_id, pp.recorded_at desc
  ), middle as (
    select pid, sid, bio, offer, count(*) as n, percentile_cont(0.5) within group (order by amount) as mid
    from seen group by pid, sid, bio, offer
  ), good as (
    select s.* from seen s join middle m on m.pid = s.pid and m.sid = s.sid and m.bio = s.bio and m.offer = s.offer
    where m.n < 3 or s.amount between m.mid * 0.6 and m.mid * 1.6
  ), newest as (
    select distinct on (pid, sid, bio, offer) * from good order by pid, sid, bio, offer, at desc
  )
  select n.pid, n.sid, n.amount, n.bio, n.offer, n.until, (n.at at time zone 'Europe/Amsterdam')::date,
    (select count(*)::int from good g where g.pid = n.pid and g.sid = n.sid and g.bio = n.bio and g.offer = n.offer and abs(g.amount - n.amount) < 0.01)
  from newest n;
end $$;

revoke all on function public.set_price_sharing(boolean), public.shared_prices() from public, anon;
grant execute on function public.set_price_sharing(boolean), public.shared_prices() to authenticated;
