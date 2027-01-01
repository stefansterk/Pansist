-- Zelf kiezen hoe je Pansist gebruikt: alleen koken, koken met een boodschappenlijst, of alles met voorraad.
-- Bestaande huishoudens blijven op alles staan. Er wordt niets gewist: de voorraad staat stil zolang hij uit staat.

alter table public.household_settings
  add column use_mode text not null default 'alles' check (use_mode in ('koken', 'boodschappen', 'alles')),
  add column staples text[] check (cardinality(staples) <= 200);
comment on column public.household_settings.use_mode is 'koken = gerechten en weekmenu; boodschappen = ook een lijst uit het weekmenu, zonder voorraad; alles = met voorraad';
comment on column public.household_settings.staples is 'Ingrediënten die altijd in de kast staan en dus niet vanzelf op de lijst komen, in kleine letters. Leeg (null) = de standaardlijst van de app';

/* Zonder voorraad hoort een aankoop bij de geplande gerechten waar hij voor is: [{"plan", "key", "qty"}]. key = product of naam met eenheid.
   no_stock = gekocht terwijl de voorraad uit stond, dus bij terugzetten gaat er ook niets af. thuis = had je al. */
alter table public.shopping_items
  add column meals jsonb check (meals is null or (jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) <= 100 and pg_column_size(meals) < 20000)),
  add column no_stock boolean not null default false;
alter table public.shopping_items drop constraint shopping_items_source_check;
alter table public.shopping_items add constraint shopping_items_source_check check (source in ('handmatig', 'auto', 'thuis'));
create index shopping_items_meals_idx on public.shopping_items(household_id, checked_at) where meals is not null;

create function private.keeps_stock(hh uuid) returns boolean language sql stable set search_path = public as $$
  select coalesce((select use_mode from household_settings where household_id = hh), 'alles') = 'alles'
$$;

create function private.mark_no_stock() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.checked_at is null then new.no_stock := false;
  elsif tg_op = 'INSERT' or old.checked_at is null then new.no_stock := not private.keeps_stock(new.household_id);
  end if;
  return new;
end $$;
create trigger shopping_items_no_stock before insert or update of checked_at on public.shopping_items for each row execute function private.mark_no_stock();

/* Dezelfde functies als in 20270101000200, met één verschil: staat de voorraad uit, dan gaat er niets bij en niets af. */
create or replace function private.stock_put(hh uuid, pid uuid, p_qty numeric, p_expires date, how text) returns void language plpgsql set search_path = public as $$
declare p products; n int := 1; apart boolean;
begin
  if coalesce(p_qty, 0) <= 0 or not private.keeps_stock(hh) then return; end if;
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

create or replace function private.stock_use(hh uuid, pid uuid, p_qty numeric) returns jsonb language plpgsql set search_path = public as $$
declare p products; b pantry_batches; v_left numeric := p_qty; v_used jsonb := '[]';
begin
  if not private.keeps_stock(hh) then return v_used; end if;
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

/* Ook te bewaren: voor welke gerechten het was. */
create or replace function public.check_items(p_items jsonb, p_at timestamptz default null)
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
        where key in ('store_id', 'alt_for_store', 'product_id', 'name', 'qty', 'unit', 'meals')));
      update shopping_items set store_id = i.store_id, alt_for_store = i.alt_for_store, product_id = i.product_id, name = i.name, qty = i.qty, unit = i.unit, meals = i.meals,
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

/* Gekocht zonder voorraad: er ging niets bij, dus ook niets af. */
create or replace function public.uncheck_item(p_id uuid, p_checked_at timestamptz default null)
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
  if i.product_id is not null and not i.no_stock then
    select pack into v_pack from products where id = i.product_id;
    -- Zonder aantal kwam er één verpakking bij, dus gaat die er ook weer af.
    perform private.stock_take_back(hh, i.product_id, coalesce(i.qty, v_pack));
  end if;
  if i.source in ('auto', 'thuis') then
    delete from shopping_items where id = i.id;
    insert into private.undone_buys(household_id, id, product_id) values (hh, i.id, i.product_id) on conflict (household_id, id) do update set product_id = excluded.product_id;
    return jsonb_build_object('items', '[]'::jsonb, 'removed', jsonb_build_array(i.id)) || private.stock_json(hh, array[i.product_id]);
  end if;
  update shopping_items set checked_at = null, checked_by = null where id = i.id returning * into i;
  return jsonb_build_object('items', jsonb_build_array(to_jsonb(i)), 'removed', '[]'::jsonb) || private.stock_json(hh, array[i.product_id]);
end $$;

/* Gekocht of al in huis, zonder voorraad. Mag ook iets zijn dat geen product is. p_id komt van de telefoon: dezelfde tik telt maar één keer.
   p_line: {"product_id", "name", "qty", "unit", "store_id", "source": auto, handmatig of thuis, "meals", "from": een deel van deze eigen regel}. */
create function public.buy_for_meals(p_id uuid, p_line jsonb, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); p products; i shopping_items; f shopping_items; v_items jsonb; v_gone jsonb := '[]'; v_rest numeric;
  v_name text := nullif(btrim(p_line->>'name'), ''); v_qty numeric := (p_line->>'qty')::numeric; v_source text := coalesce(p_line->>'source', 'auto');
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_id is null or jsonb_typeof(p_line) is distinct from 'object' or v_qty <= 0 then raise exception 'Ongeldige boodschap'; end if;
  if v_source not in ('auto', 'handmatig', 'thuis') then raise exception 'Ongeldige boodschap'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select 1 from private.undone_buys u where u.household_id = hh and u.id = p_id) then
    return jsonb_build_object('items', '[]'::jsonb, 'removed', jsonb_build_array(p_id)) || private.stock_json(hh, '{}');
  end if;
  if p_line->>'product_id' is not null then
    select * into p from products where id = (p_line->>'product_id')::uuid and household_id = hh;
    if not found then raise exception 'product_other_household'; end if;
  elsif v_name is null then raise exception 'Ongeldige boodschap';
  end if;
  insert into shopping_items(id, household_id, product_id, name, qty, unit, store_id, source, meals, added_by, checked_at, checked_by)
    values (p_id, hh, p.id, left(coalesce(p.name, v_name), 80), v_qty, left(coalesce(p.unit, p_line->>'unit'), 20), (p_line->>'store_id')::uuid, v_source,
      case when jsonb_typeof(p_line->'meals') = 'array' then p_line->'meals' end, auth.uid(), coalesce(p_at, now()), auth.uid())
    on conflict (id) do nothing returning * into i;
  if found then
    v_items := jsonb_build_array(to_jsonb(i));
    if p_line->>'from' is not null and p.id is not null then
      select * into f from shopping_items where id = (p_line->>'from')::uuid and household_id = hh and checked_at is null and product_id = p.id for update;
      if found then
        v_rest := coalesce(f.qty, p.pack) - v_qty;
        if v_rest > 1e-9 then
          update shopping_items set qty = v_rest where id = f.id returning * into f;
          v_items := v_items || to_jsonb(f);
        else
          delete from shopping_items where id = f.id;
          v_gone := jsonb_build_array(f.id);
        end if;
      end if;
    end if;
    -- Zette een huisgenoot de voorraad intussen weer aan, dan hoort wat je net kocht daar wel bij.
    if p.id is not null and v_source <> 'thuis' then perform private.stock_put(hh, p.id, coalesce(v_qty, p.pack), (p_line->>'expires_on')::date, 'stukken'); end if;
  else
    select * into i from shopping_items where id = p_id and household_id = hh;
    if not found then raise exception 'item_other_household'; end if;
    v_items := jsonb_build_array(to_jsonb(i));
  end if;
  return jsonb_build_object('items', v_items, 'removed', v_gone) || private.stock_json(hh, array_remove(array[p.id], null));
end $$;

/* De voorraad weer aanzetten en leeg beginnen. Alleen samen, zodat er nooit een lege voorraad overblijft zonder dat je dat koos. */
create function public.restart_stock() returns void language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit();
begin
  delete from pantry_batches where household_id = hh;
  insert into household_settings(household_id, use_mode) values (hh, 'alles') on conflict (household_id) do update set use_mode = 'alles';
end $$;

revoke all on function private.keeps_stock(uuid), private.mark_no_stock() from public, anon, authenticated;
revoke all on function public.buy_for_meals(uuid, jsonb, timestamptz), public.restart_stock() from public, anon;
grant execute on function public.buy_for_meals(uuid, jsonb, timestamptz), public.restart_stock() to authenticated;
