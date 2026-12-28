-- Aanbiedingen uit een folder via de eigen AI: bekijken, toevoegen en verwijderen, met logboek en ongedaan maken.

-- ---------- velden ----------
alter table public.product_prices
  add column offer_from date,
  add column offer_text text check (char_length(offer_text) <= 60),
  add column offer_min_qty integer not null default 1 check (offer_min_qty >= 1),
  add column offer_card boolean not null default false;
comment on column public.product_prices.offer_from is 'Eerste dag van de aanbieding; null = vanaf het invoeren';
comment on column public.product_prices.offer_text is 'Zoals in de folder, bijv. 1+1 gratis';
comment on column public.product_prices.offer_min_qty is 'Zoveel verpakkingen moet je kopen voor deze prijs';
comment on column public.product_prices.offer_card is 'Alleen met klantenkaart of app van de winkel';

alter table public.ai_changes drop constraint ai_changes_tool_check;
alter table public.ai_changes add constraint ai_changes_tool_check check (tool in
  ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen', 'week_plannen', 'boodschap_toevoegen', 'aanbiedingen_toevoegen', 'aanbieding_verwijderen'));

-- ---------- hulpfuncties ----------

/* De stand van een aanbieding, voor het logboek en om terug te zetten. */
create function private.offer_state(o public.product_prices) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('product_id', o.product_id, 'store_id', o.store_id, 'winkel', (select name from stores where id = o.store_id),
    'prijs', o.price, 'van', o.offer_from, 'tot', o.offer_until, 'actie', o.offer_text, 'minimum', o.offer_min_qty, 'klantenkaart', o.offer_card,
    'organic', o.organic, 'recorded_by', o.recorded_by, 'recorded_at', o.recorded_at)
$$;

/* Is er sindsdien iets veranderd dat ertoe doet? Wie en wanneer telt niet. */
create function private.same_offer(a jsonb, b jsonb) returns boolean language sql immutable set search_path = '' as $$
  select (a - 'recorded_by' - 'recorded_at' - 'winkel') is not distinct from (b - 'recorded_by' - 'recorded_at' - 'winkel')
$$;

/* Zoals de AI een aanbieding te zien krijgt. */
create function private.mcp_offer_json(o public.product_prices) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', o.id, 'product_id', o.product_id, 'product', p.name, 'merk', p.brand, 'verpakking', p.pack, 'eenheid', p.unit,
    'winkel', (select name from stores where id = o.store_id), 'prijs', o.price, 'geldig_vanaf', o.offer_from, 'geldig_tot', o.offer_until,
    'actie', o.offer_text, 'minimum_aantal', o.offer_min_qty, 'klantenkaart', o.offer_card)
  from products p where p.id = o.product_id
$$;

/* De winkel van dit huishouden bij een naam; "AH" en "Albert Heijn" zijn hetzelfde. */
create function private.mcp_store(p_hh uuid, p_name text) returns uuid language sql stable set search_path = public as $$
  select id from stores where household_id = p_hh and private.shop_key(p_name) <> '' and private.shop_key(name) = private.shop_key(p_name) order by sort, created_at limit 1
$$;
create function private.mcp_store_hint(p_hh uuid, p_name text) returns text language sql stable set search_path = public as $$
  select 'Onbekende winkel' || case when coalesce(trim(p_name), '') = '' then '' else ' "' || left(trim(p_name), 60) || '"' end || '. '
    || coalesce('Wel bekend: ' || string_agg(name, ', ' order by sort, name) || '.', 'Er zijn nog geen winkels ingesteld.') from stores where household_id = p_hh
$$;

create function private.mcp_offers(p_hh uuid, a jsonb) returns jsonb language plpgsql stable set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_store uuid;
begin
  if nullif(trim(a->>'winkel'), '') is not null then
    v_store := private.mcp_store(p_hh, a->>'winkel');
    if v_store is null then raise exception '%', private.mcp_store_hint(p_hh, a->>'winkel'); end if;
  end if;
  return (select coalesce(jsonb_agg(private.mcp_offer_json(o) || jsonb_build_object('status', case
        when o.offer_until < v_today then 'verlopen' when o.offer_from > v_today then 'begint nog' else 'loopt' end) order by o.offer_until nulls last, o.recorded_at desc), '[]')
    from (select * from product_prices x where x.household_id = p_hh and x.is_offer and (v_store is null or x.store_id = v_store)
        and (coalesce((a->>'ook_verlopen')::boolean, false) or x.offer_until is null or x.offer_until >= v_today)
      order by x.offer_until desc nulls first, x.recorded_at desc limit 500) o);
end $$;

/*
 * Aanbiedingen toevoegen of bijwerken. Elke regel staat op zichzelf: een foute regel komt met de reden bij 'overgeslagen'.
 * Met alleen_controleren gebeurt precies hetzelfde, maar wordt alles aan het eind teruggedraaid.
 */
create function private.mcp_add_offers(k public.mcp_keys, p_user uuid, a jsonb) returns jsonb language plpgsql set search_path = public as $$
declare
  hh uuid := k.household_id; v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_check boolean := coalesce((a->>'alleen_controleren')::boolean, false);
  x jsonb; n int; p products; v_store uuid; v_price numeric; v_from date; v_until date; v_text text; v_min int; v_card boolean;
  o product_prices; v_before jsonb; v_reason text; v_seen text[] := '{}'; v_key text;
  added jsonb := '[]'; changed jsonb := '[]'; skipped jsonb := '[]';
begin
  if jsonb_typeof(a->'aanbiedingen') is distinct from 'array' or jsonb_array_length(a->'aanbiedingen') not between 1 and 100 then
    raise exception 'Geef 1 tot 100 aanbiedingen';
  end if;
  -- Twee keer tegelijk dezelfde folder: de tweede wacht, en werkt daarna bij.
  perform pg_advisory_xact_lock(hashtextextended('aanbiedingen ' || hh, 0));
  begin
    for x, n in select e.value, e.ordinality from jsonb_array_elements(a->'aanbiedingen') with ordinality e loop
      v_reason := null; p := null; o := null;
      begin
        if jsonb_typeof(x) <> 'object' then
          v_reason := 'Deze regel is geen aanbieding';
        else
          if x->>'product_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
            select * into p from products where id = (x->>'product_id')::uuid and household_id = hh;
          end if;
          v_store := private.mcp_store(hh, x->>'winkel');
          v_price := case when x->>'prijs' ~ '^\s*-?[0-9]{1,9}([.,][0-9]{1,9})?\s*$' then round(replace(trim(x->>'prijs'), ',', '.')::numeric, 2) end;
          v_until := case when x->>'geldig_tot' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (x->>'geldig_tot')::date end;
          v_from := case when nullif(x->>'geldig_vanaf', '') is null then null when x->>'geldig_vanaf' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (x->>'geldig_vanaf')::date else 'infinity'::date end;
          v_text := nullif(trim(regexp_replace(coalesce(x->>'actie', ''), '\s+', ' ', 'g')), '');
          v_min := case when nullif(x->>'minimum_aantal', '') is null then 1 when x->>'minimum_aantal' ~ '^[0-9]{1,2}$' then (x->>'minimum_aantal')::int else 0 end;
          v_card := coalesce((nullif(x->>'klantenkaart', ''))::boolean, false);
          v_reason := case
            when p.id is null then 'Onbekend product. Gebruik een id uit voorraad_bekijken.'
            when v_store is null then private.mcp_store_hint(hh, x->>'winkel')
            when v_price is null then 'Geef een prijs in euro''s, bijvoorbeeld 1.25.'
            when v_price <= 0 then 'De prijs moet hoger zijn dan 0.'
            when v_price >= 10000 then 'De prijs is te hoog.'
            when v_until is null then 'Geef de laatste dag als JJJJ-MM-DD.'
            when v_from = 'infinity' then 'Geef de eerste dag als JJJJ-MM-DD.'
            when v_until < v_today then 'De einddatum ligt in het verleden.'
            when v_until < v_from then 'De einddatum ligt vóór de begindatum.'
            when v_until > v_today + 60 then 'De einddatum ligt meer dan 60 dagen vooruit.'
            when char_length(v_text) > 60 then 'De actietekst is langer dan 60 tekens.'
            when v_min < 1 then 'Het minimum aantal moet een heel getal van 1 tot 99 zijn.' end;
        end if;
        if v_reason is null then
          v_key := concat_ws('|', p.id, v_store, v_until);
          if v_key = any(v_seen) then v_reason := 'Staat al eerder in deze lijst, met dezelfde winkel en einddatum.'; end if;
        end if;
        if v_reason is null then
          v_seen := v_seen || v_key;
          -- organic = false, zoals bij Meer > Aanbiedingen: true is voor de bio-prijs van een gewoon product.
          select * into o from product_prices where household_id = hh and product_id = p.id and store_id = v_store and is_offer and not organic and offer_until = v_until
            order by recorded_at desc limit 1 for update;
          if o.id is null then
            insert into product_prices (household_id, product_id, store_id, price, is_offer, offer_from, offer_until, offer_text, offer_min_qty, offer_card, organic, recorded_by)
            values (hh, p.id, v_store, v_price, true, coalesce(v_from, v_today), v_until, v_text, v_min, v_card, false, p_user) returning * into o;
            perform private.log_ai_change(k, 'aanbiedingen_toevoegen', o.id, p.name, null, private.offer_state(o));
            added := added || jsonb_build_array(private.mcp_offer_json(o) - case when v_check then array['id'] else '{}'::text[] end);
          else
            v_before := private.offer_state(o);
            o.price := v_price; o.offer_from := coalesce(v_from, o.offer_from); o.offer_text := v_text; o.offer_min_qty := v_min; o.offer_card := v_card;
            if private.same_offer(v_before, private.offer_state(o)) then
              changed := changed || jsonb_build_array(private.mcp_offer_json(o) || '{"was_al_zo": true}');
            else
              update product_prices set price = o.price, offer_from = o.offer_from, offer_text = o.offer_text, offer_min_qty = o.offer_min_qty, offer_card = o.offer_card,
                recorded_by = p_user, recorded_at = now() where id = o.id returning * into o;
              perform private.log_ai_change(k, 'aanbiedingen_toevoegen', o.id, p.name, v_before, private.offer_state(o));
              changed := changed || jsonb_build_array(private.mcp_offer_json(o) || jsonb_build_object('was_al_zo', false, 'vorige_prijs', v_before->'prijs'));
            end if;
          end if;
        end if;
      exception when data_exception or integrity_constraint_violation then
        v_reason := 'Deze regel klopt niet: controleer de datums, getallen en klantenkaart (true of false).';
      end;
      if v_reason is not null then
        skipped := skipped || jsonb_build_array(jsonb_build_object('regel', n, 'product_id', x->'product_id', 'product', p.name, 'winkel', x->'winkel', 'reden', v_reason));
      end if;
    end loop;
    if v_check then raise exception 'terugdraaien' using errcode = 'PA001'; end if;
  exception when sqlstate 'PA001' then null; -- alleen gecontroleerd: niets blijft staan, de uitkomst wel
  end;
  return jsonb_build_object('alleen_gecontroleerd', v_check, 'toegevoegd', added, 'bijgewerkt', changed, 'overgeslagen', skipped);
end $$;

create function private.mcp_delete_offer(k public.mcp_keys, a jsonb) returns jsonb language plpgsql set search_path = public as $$
declare o product_prices; v_out jsonb;
begin
  if a->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select * into o from product_prices where id = (a->>'id')::uuid and household_id = k.household_id and is_offer for update;
  end if;
  if o.id is null then raise exception 'Aanbieding niet gevonden; gebruik een id uit aanbiedingen_bekijken'; end if;
  v_out := private.mcp_offer_json(o);
  delete from product_prices where id = o.id;
  perform private.log_ai_change(k, 'aanbieding_verwijderen', o.id, v_out->>'product', private.offer_state(o), null);
  return jsonb_build_object('verwijderd', true, 'aanbieding', v_out);
end $$;

/* Eén wijziging aan een aanbieding terugdraaien. */
create function private.undo_offer(p_hh uuid, c public.ai_changes) returns void language plpgsql set search_path = public as $$
declare o product_prices; b jsonb := c.before;
begin
  select * into o from product_prices where id = c.target_id and household_id = p_hh for update;
  if b is not null then
    if not exists (select 1 from products where id = (b->>'product_id')::uuid and household_id = p_hh) then raise exception 'Dit product bestaat niet meer.'; end if;
    if b->>'store_id' is not null and not exists (select 1 from stores where id = (b->>'store_id')::uuid and household_id = p_hh) then raise exception 'Deze winkel bestaat niet meer.'; end if;
  end if;

  if c.tool = 'aanbieding_verwijderen' then
    if o.id is not null then raise exception 'Deze aanbieding staat al terug.'; end if;
    if exists (select 1 from product_prices where household_id = p_hh and product_id = (b->>'product_id')::uuid and store_id is not distinct from (b->>'store_id')::uuid
        and is_offer and organic = (b->>'organic')::boolean and offer_until is not distinct from (b->>'tot')::date) then
      raise exception 'Er staat intussen een nieuwe aanbieding voor % met dezelfde einddatum.', c.title;
    end if;
    insert into product_prices (id, household_id, product_id, store_id, price, is_offer, offer_from, offer_until, offer_text, offer_min_qty, offer_card, organic, recorded_by, recorded_at)
    values (c.target_id, p_hh, (b->>'product_id')::uuid, (b->>'store_id')::uuid, (b->>'prijs')::numeric, true, (b->>'van')::date, (b->>'tot')::date, b->>'actie', (b->>'minimum')::int,
      (b->>'klantenkaart')::boolean, (b->>'organic')::boolean, (select id from auth.users where id = (b->>'recorded_by')::uuid), (b->>'recorded_at')::timestamptz);
    return;
  end if;

  if o.id is null or not o.is_offer then raise exception 'Deze aanbieding staat er al niet meer.'; end if;
  if not private.same_offer(private.offer_state(o), c.after) then
    raise exception 'De aanbieding voor % is daarna nog gewijzigd. Maak eerst de latere wijziging ongedaan, of pas hem zelf aan bij Aanbiedingen.', c.title;
  end if;
  if b is null then
    delete from product_prices where id = o.id;
  else
    update product_prices set price = (b->>'prijs')::numeric, offer_from = (b->>'van')::date, offer_until = (b->>'tot')::date, offer_text = b->>'actie', offer_min_qty = (b->>'minimum')::int,
      offer_card = (b->>'klantenkaart')::boolean, recorded_by = (select id from auth.users where id = (b->>'recorded_by')::uuid), recorded_at = (b->>'recorded_at')::timestamptz
      where id = o.id;
  end if;
end $$;

revoke all on function private.offer_state(public.product_prices), private.same_offer(jsonb, jsonb), private.mcp_offer_json(public.product_prices), private.mcp_store(uuid, text),
  private.mcp_store_hint(uuid, text), private.mcp_offers(uuid, jsonb), private.mcp_add_offers(public.mcp_keys, uuid, jsonb), private.mcp_delete_offer(public.mcp_keys, jsonb),
  private.undo_offer(uuid, public.ai_changes) from public, anon, authenticated;

-- ---------- bestaande functies aanvullen, vanuit de definitie die nu draait ----------
do $$
declare d text; r text[]; pairs text[][] := array[
  -- voorraad: het product eenduidig kunnen aanwijzen
  ['public.mcp_call(text,text,jsonb)', '''naam'', p.name, ''merk'', p.brand, ''categorie'', p.category,',
    '''id'', p.id, ''streepjescode'', p.barcode, ''winkel'', (select w.name from stores w where w.id = p.store_id and w.household_id = hh), ''naam'', p.name, ''merk'', p.brand, ''categorie'', p.category,'],
  ['public.mcp_call(text,text,jsonb)', E'  else\n    raise exception ''Onbekende tool: %'', p_tool;',
    E'  elsif p_tool = ''aanbiedingen_bekijken'' then\n    return private.mcp_offers(hh, a);\n\n  elsif p_tool = ''aanbiedingen_toevoegen'' then\n    return private.mcp_add_offers(v_key, v_member.user_id, a);\n\n  elsif p_tool = ''aanbieding_verwijderen'' then\n    return private.mcp_delete_offer(v_key, a);\n\n  else\n    raise exception ''Onbekende tool: %'', p_tool;'],
  -- ongedaan maken, en nooit meer doen alsof bij een onbekende tool
  ['public.undo_ai_change(uuid)', E'    delete from shopping_items where id = v_item.id;\n  end if;',
    E'    delete from shopping_items where id = v_item.id;\n\n  elsif c.tool in (''aanbiedingen_toevoegen'', ''aanbieding_verwijderen'') then\n    perform private.undo_offer(hh, c);\n\n  else\n    raise exception ''Deze wijziging kan niet ongedaan worden gemaakt.'';\n  end if;'],
  -- prijzen delen: geen aanbieding die nog niet begonnen is of voorwaarden heeft
  ['public.shared_prices()', 'and (not pp.is_offer or pp.offer_until >= today)',
    'and (not pp.is_offer or (pp.offer_until >= today and coalesce(pp.offer_from <= today, true) and pp.offer_min_qty = 1 and not pp.offer_card))']
];
begin
  foreach r slice 1 in array pairs loop
    select pg_get_functiondef(r[1]::regprocedure) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 60); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;
