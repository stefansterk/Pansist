-- Kopen, afvinken, bezorgd melden, koken en terugzetten: elk in één transactie, en veilig te herhalen.
-- Tot nu toe waren dat losse verzoeken. Ging het halverwege mis, dan telde een nieuwe poging de voorraad dubbel.
-- Alleen nieuwe functies en één nieuwe tabel: de versie die nu live staat merkt hier niets van.

-- ---------- hulpfuncties voor de voorraad ----------
-- Alleen te gebruiken vanuit de functies hieronder. hh is daar al vastgesteld met private.my_household_id().

/* Vergrendelt producten tot het einde van de transactie, altijd in dezelfde volgorde. Wie dezelfde voorraad wil wijzigen, wacht even. */
create function private.lock_products(hh uuid, p_ids uuid[]) returns void language plpgsql set search_path = public as $$
begin
  perform 1 from products where household_id = hh and id = any(p_ids) order by id for no key update;
end $$;

/* Wordt per stuk gewogen, zoals kaas. Zelfde regel als isWeighed in src/lib/weighed.ts. */
create function private.is_weighed(p products) returns boolean language sql immutable set search_path = public as $$
  select p.unit = 'g' and coalesce(p.barcode, '') ~ '^(2[128][0-9]{4}|23[0-9]{5})$'
$$;

/* Voorraad erbij. Bij dezelfde datum in dezelfde partij; gewogen stukken blijven apart.
   how: stukken = zoveel gewone stukken, los = één eigen partij, erbij = ook bij gewogen in de partij met die datum. */
create function private.stock_put(hh uuid, pid uuid, p_qty numeric, p_expires date, how text) returns void language plpgsql set search_path = public as $$
declare p products; n int := 1; apart boolean;
begin
  if coalesce(p_qty, 0) <= 0 then return; end if;
  select * into p from products where id = pid and household_id = hh for no key update;
  if not found then raise exception 'product_other_household'; end if;
  apart := private.is_weighed(p);
  if apart and how = 'stukken' then
    n := greatest(1, least(200, round(p_qty / p.pack)));
    if abs(p_qty / p.pack - n) >= 1e-6 then n := 1; end if;
  end if;
  -- Was het op, dan geldt "moet op" niet voor wat er nu nieuw bij komt.
  if p.use_up and (select coalesce(sum(qty), 0) from pantry_batches where product_id = pid) <= 1e-9 then
    update products set use_up = false where id = pid;
  end if;
  if not apart or how = 'erbij' then
    update pantry_batches set qty = qty + p_qty where id = (
      select id from pantry_batches where product_id = pid and expires_on is not distinct from p_expires order by added_at, id limit 1);
    if found then return; end if;
  end if;
  insert into pantry_batches(household_id, product_id, qty, expires_on, added_by)
    select hh, pid, case when n > 1 then p.pack else p_qty end, p_expires, auth.uid() from generate_series(1, n);
end $$;

/* Verbruiken: wat het eerst over datum gaat gaat eerst, en nooit meer dan er is. Geeft terug wat er af ging, zoals in meal_plans.used. */
create function private.stock_use(hh uuid, pid uuid, p_qty numeric) returns jsonb language plpgsql set search_path = public as $$
declare p products; b pantry_batches; v_left numeric := p_qty; v_used jsonb := '[]';
begin
  select * into p from products where id = pid and household_id = hh for no key update;
  if not found then raise exception 'product_other_household'; end if;
  for b in select * from pantry_batches where product_id = pid order by expires_on nulls last, added_at, id for update loop
    exit when coalesce(v_left, 0) <= 1e-9;
    if b.qty <= v_left + 1e-9 then
      delete from pantry_batches where id = b.id;
      v_used := v_used || jsonb_build_object('product_id', pid, 'qty', b.qty, 'expires_on', b.expires_on);
      v_left := v_left - b.qty;
    else
      update pantry_batches set qty = qty - v_left where id = b.id;
      -- part: van een gewogen stuk is nog iets over, dus bij terugdraaien gaat dit terug in dat stuk.
      v_used := v_used || (jsonb_build_object('product_id', pid, 'qty', v_left, 'expires_on', b.expires_on) || case when private.is_weighed(p) then '{"part": true}'::jsonb else '{}' end);
      v_left := 0;
    end if;
  end loop;
  return v_used;
end $$;

/* Een aankoop terugdraaien. Bij gewogen producten gaan de stukken die er het laatst bij kwamen eruit, niet een stukje van een ander. */
create function private.stock_take_back(hh uuid, pid uuid, p_qty numeric) returns void language plpgsql set search_path = public as $$
declare p products; v_have numeric;
begin
  select * into p from products where id = pid and household_id = hh for no key update;
  if not found then return; end if;
  if not private.is_weighed(p) then
    perform private.stock_use(hh, pid, p_qty);
    return;
  end if;
  select coalesce(sum(qty), 0) into v_have from pantry_batches where product_id = pid;
  delete from pantry_batches where id in (
    select id from pantry_batches where product_id = pid order by added_at desc, id limit greatest(1, round(least(p_qty, v_have) / p.pack))::int);
end $$;

/* De voorraad van deze producten zoals die nu is, zodat de app niets zelf hoeft uit te rekenen. */
create function private.stock_json(hh uuid, p_ids uuid[]) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('products', to_jsonb(coalesce((select array_agg(distinct x) from unnest(p_ids) x where x is not null), '{}')),
    'batches', (select coalesce(jsonb_agg(to_jsonb(b) order by b.expires_on nulls last, b.added_at, b.id), '[]') from pantry_batches b where b.household_id = hh and b.product_id = any(p_ids)))
$$;

-- ---------- lijst ----------

/* Aankopen die zijn teruggezet. Komt zo'n aankoop door slecht bereik later alsnog binnen, dan telt hij niet meer. */
create table private.undone_buys (
  household_id uuid not null references public.households(id) on delete cascade,
  id uuid not null,
  product_id uuid,
  undone_at timestamptz not null default now(),
  primary key (household_id, id)
);
alter table private.undone_buys enable row level security;
revoke all on private.undone_buys from public, anon, authenticated;

/* Gekocht wat niet als eigen regel op de lijst staat. p_id komt van de telefoon: alleen als die nieuw is, komt er voorraad bij.
   p_from: een deel van deze eigen regel, de rest blijft staan. */
create function public.buy_item(p_id uuid, p_product uuid, p_qty numeric, p_store uuid default null, p_expires date default null,
  p_source text default 'auto', p_at timestamptz default null, p_from uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); p products; i shopping_items; f shopping_items; v_items jsonb; v_gone jsonb := '[]'; v_rest numeric;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_id is null or p_qty is null or p_qty <= 0 then raise exception 'Ongeldig aantal'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select 1 from private.undone_buys u where u.household_id = hh and u.id = p_id) then
    return jsonb_build_object('items', '[]'::jsonb, 'removed', jsonb_build_array(p_id)) || private.stock_json(hh, array[p_product]);
  end if;
  select * into p from products where id = p_product and household_id = hh;
  if not found then raise exception 'product_other_household'; end if;
  insert into shopping_items(id, household_id, product_id, name, qty, unit, store_id, source, added_by, checked_at, checked_by)
    values (p_id, hh, p.id, p.name, p_qty, p.unit, p_store, p_source, auth.uid(), coalesce(p_at, now()), auth.uid())
    on conflict (id) do nothing returning * into i;
  if found then
    v_items := jsonb_build_array(to_jsonb(i));
    if p_from is not null then
      select * into f from shopping_items where id = p_from and household_id = hh and checked_at is null and product_id = p.id for update;
      if found then
        v_rest := coalesce(f.qty, p.pack) - p_qty;
        if v_rest > 1e-9 then
          update shopping_items set qty = v_rest where id = f.id returning * into f;
          v_items := v_items || to_jsonb(f);
        else
          delete from shopping_items where id = f.id;
          v_gone := jsonb_build_array(f.id);
        end if;
      end if;
    end if;
    perform private.stock_put(hh, p.id, p_qty, p_expires, 'stukken');
  else
    select * into i from shopping_items where id = p_id and household_id = hh;
    if not found then raise exception 'item_other_household'; end if;
    v_items := jsonb_build_array(to_jsonb(i));
  end if;
  return jsonb_build_object('items', v_items, 'removed', v_gone) || private.stock_json(hh, array[p.id]);
end $$;

/* Eigen regels afvinken, of een bezorging melden. Alleen wat nog open stond komt in de voorraad.
   p_items: [{"id", "expires_on", "set": wat er deze keer anders was, zoals winkel of product}]. Regels die er niet (meer) zijn, staan niet in het antwoord. */
create function public.check_items(p_items jsonb, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); i shopping_items; x jsonb; v_ids uuid[]; v_products uuid[]; v_items jsonb := '[]'; v_pack numeric;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then raise exception 'Ongeldige lijst'; end if;
  select array_agg((e->>'id')::uuid) into v_ids from jsonb_array_elements(p_items) e;
  perform 1 from shopping_items where household_id = hh and id = any(v_ids) order by id for update;
  select array_agg(pid) into v_products from (
    select product_id as pid from shopping_items where household_id = hh and id = any(v_ids)
    union select (e->'set'->>'product_id')::uuid from jsonb_array_elements(p_items) e) s where pid is not null;
  perform private.lock_products(hh, v_products);
  for x in select * from jsonb_array_elements(p_items) loop
    select * into i from shopping_items where id = (x->>'id')::uuid and household_id = hh;
    continue when not found;
    if i.checked_at is null then
      i := jsonb_populate_record(i, (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(case when jsonb_typeof(x->'set') = 'object' then x->'set' else '{}' end)
        where key in ('store_id', 'alt_for_store', 'product_id', 'name', 'qty', 'unit')));
      update shopping_items set store_id = i.store_id, alt_for_store = i.alt_for_store, product_id = i.product_id, name = i.name, qty = i.qty, unit = i.unit,
        checked_at = coalesce(p_at, now()), checked_by = auth.uid() where id = i.id returning * into i;
      if i.product_id is not null then
        select pack into v_pack from products where id = i.product_id;
        perform private.stock_put(hh, i.product_id, coalesce(i.qty, v_pack), (x->>'expires_on')::date, 'stukken');
      end if;
    end if;
    v_items := v_items || to_jsonb(i);
  end loop;
  return jsonb_build_object('items', v_items, 'removed', '[]'::jsonb) || private.stock_json(hh, v_products);
end $$;

/* Toch niet gekocht. Alleen als de regel afgevinkt is gaat er voorraad af.
   p_checked_at: het afvinken dat je terugdraait; heeft een huisgenoot hem daarna opnieuw afgevinkt, dan blijft dat staan. */
create function public.uncheck_item(p_id uuid, p_checked_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); i shopping_items; v_pack numeric; v_product uuid;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into i from shopping_items where id = p_id and household_id = hh for update;
  if not found then
    delete from private.undone_buys where household_id = hh and undone_at < now() - interval '60 days';
    insert into private.undone_buys(household_id, id) values (hh, p_id) on conflict do nothing;
    -- Was hij al teruggezet en raakte alleen het antwoord kwijt, dan krijgt de app alsnog de juiste voorraad.
    select u.product_id into v_product from private.undone_buys u where u.household_id = hh and u.id = p_id;
    return jsonb_build_object('items', '[]'::jsonb, 'removed', jsonb_build_array(p_id)) || private.stock_json(hh, array[v_product]);
  end if;
  if i.checked_at is null or i.checked_at <> coalesce(p_checked_at, i.checked_at) then
    return jsonb_build_object('items', jsonb_build_array(to_jsonb(i)), 'removed', '[]'::jsonb) || private.stock_json(hh, array[i.product_id]);
  end if;
  if i.product_id is not null then
    select pack into v_pack from products where id = i.product_id;
    -- Zonder aantal kwam er één verpakking bij, dus gaat die er ook weer af.
    perform private.stock_take_back(hh, i.product_id, coalesce(i.qty, v_pack));
  end if;
  if i.source = 'auto' then
    delete from shopping_items where id = i.id;
    insert into private.undone_buys(household_id, id, product_id) values (hh, i.id, i.product_id) on conflict (household_id, id) do update set product_id = excluded.product_id;
    return jsonb_build_object('items', '[]'::jsonb, 'removed', jsonb_build_array(i.id)) || private.stock_json(hh, array[i.product_id]);
  end if;
  update shopping_items set checked_at = null, checked_by = null where id = i.id returning * into i;
  return jsonb_build_object('items', jsonb_build_array(to_jsonb(i)), 'removed', '[]'::jsonb) || private.stock_json(hh, array[i.product_id]);
end $$;

-- ---------- koken ----------

/* Gekookt: de ingrediënten gaan eraf en de dag wordt gemarkeerd, met alle gangen in één keer. Wat al gekookt was, wordt overgeslagen.
   p_meals: [{"id": regel in de planning, "uses": [{"product_id", "qty"}]}]. */
create function public.cook_meals(p_meals jsonb, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); mp meal_plans; m jsonb; u jsonb; v_products uuid[]; v_used jsonb; v_plans jsonb := '[]';
begin
  if jsonb_typeof(p_meals) is distinct from 'array' or jsonb_array_length(p_meals) not between 1 and 30 then raise exception 'Ongeldige maaltijd'; end if;
  perform 1 from meal_plans where household_id = hh and id in (select (e->>'id')::uuid from jsonb_array_elements(p_meals) e) order by id for update;
  select array_agg(distinct (e2->>'product_id')::uuid) into v_products from jsonb_array_elements(p_meals) e, jsonb_array_elements(coalesce(e->'uses', '[]')) e2;
  perform private.lock_products(hh, v_products);
  for m in select * from jsonb_array_elements(p_meals) loop
    select * into mp from meal_plans where id = (m->>'id')::uuid and household_id = hh;
    if not found then raise exception 'Deze maaltijd staat niet meer in de planning.'; end if;
    if mp.cooked_at is null then
      v_used := '[]';
      for u in select * from jsonb_array_elements(coalesce(m->'uses', '[]')) loop
        v_used := v_used || private.stock_use(hh, (u->>'product_id')::uuid, (u->>'qty')::numeric);
      end loop;
      update meal_plans set cooked_at = coalesce(p_at, now()), cooking_at = null, skipped = false, used = nullif(v_used, '[]') where id = mp.id returning * into mp;
    end if;
    v_plans := v_plans || to_jsonb(mp);
  end loop;
  return jsonb_build_object('plans', v_plans) || private.stock_json(hh, v_products);
end $$;

/* Toch niet gekookt: wat er af ging komt terug, met de oude houdbaarheidsdatum. Alleen voor wat nog als gekookt staat. */
create function public.uncook_meals(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); mp meal_plans; u jsonb; v_products uuid[]; v_plans jsonb := '[]';
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 30 then raise exception 'Ongeldige maaltijd'; end if;
  perform 1 from meal_plans where household_id = hh and id = any(p_ids) order by id for update;
  -- Een product dat intussen is verwijderd, kan niet terug.
  select array_agg(distinct p.id) into v_products from meal_plans x, jsonb_array_elements(coalesce(x.used, '[]')) e, products p
    where x.household_id = hh and x.id = any(p_ids) and p.id = (e->>'product_id')::uuid and p.household_id = hh;
  perform private.lock_products(hh, v_products);
  for mp in select * from meal_plans where household_id = hh and id = any(p_ids) order by id loop
    if mp.cooked_at is not null then
      for u in select * from jsonb_array_elements(coalesce(mp.used, '[]')) loop
        if (u->>'product_id')::uuid = any(v_products) then
          perform private.stock_put(hh, (u->>'product_id')::uuid, (u->>'qty')::numeric, (u->>'expires_on')::date, case when u->>'part' = 'true' then 'erbij' else 'los' end);
        end if;
      end loop;
      update meal_plans set cooked_at = null, used = null where id = mp.id returning * into mp;
    end if;
    v_plans := v_plans || to_jsonb(mp);
  end loop;
  return jsonb_build_object('plans', v_plans) || private.stock_json(hh, v_products);
end $$;

-- ---------- rechten ----------

revoke all on function private.lock_products(uuid, uuid[]), private.is_weighed(public.products), private.stock_put(uuid, uuid, numeric, date, text), private.stock_use(uuid, uuid, numeric),
  private.stock_take_back(uuid, uuid, numeric), private.stock_json(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.buy_item(uuid, uuid, numeric, uuid, date, text, timestamptz, uuid), public.check_items(jsonb, timestamptz), public.uncheck_item(uuid, timestamptz),
  public.cook_meals(jsonb, timestamptz), public.uncook_meals(uuid[]) from public, anon;
grant execute on function public.buy_item(uuid, uuid, numeric, uuid, date, text, timestamptz, uuid), public.check_items(jsonb, timestamptz), public.uncheck_item(uuid, timestamptz),
  public.cook_meals(jsonb, timestamptz), public.uncook_meals(uuid[]) to authenticated;
