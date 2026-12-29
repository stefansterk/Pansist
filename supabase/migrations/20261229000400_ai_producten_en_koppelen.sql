-- De eigen AI kan producten aanmaken en ingrediënten aan producten koppelen.
-- Ook: ingrediënten houden hun id bij gerecht_bijwerken, een koppeling die iemand losmaakt blijft los,
-- en beide nieuwe tools zijn terug te draaien bij Veranderd door je AI.

alter table public.ai_changes drop constraint ai_changes_tool_check;
alter table public.ai_changes add constraint ai_changes_tool_check check (tool in
  ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen', 'week_plannen', 'boodschap_toevoegen', 'aanbiedingen_toevoegen', 'aanbieding_verwijderen', 'prijzen_opslaan', 'restjes_toevoegen', 'product_toevoegen', 'ingredient_koppelen'));

-- ---------- hulpjes ----------

/* Controlecijfer van EAN en UPC, zoals validChecksum in src/lib/barcode.ts. */
create function private.valid_barcode(p_code text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_code ~ '^([0-9]{8}|[0-9]{12,14})$' and
    (select (10 - sum(d * case when (length(p_code) - n) % 2 = 1 then 3 else 1 end) % 10) % 10
       from (select substr(p_code, n, 1)::int d, n from generate_series(1, length(p_code) - 1) n) x) = right(p_code, 1)::int, false)
$$;

/* Is deze hoeveelheid om te rekenen naar de eenheid van het product? Zelfde regels als inProductUnit in src/lib/ingredients.ts. */
create function private.unit_fits(p_qty numeric, p_unit text, p products) returns boolean language sql immutable set search_path = 'public' as $$
  select p_qty is null or u = p.unit or u in ('pak', 'blik', 'zak') or (u in ('st', 'plak') and p.unit <> 'st' and p.pieces is not null) or (u = 'teen' and p.unit = 'st')
  from (select case
      when w ~ '^(kg|kilo|kilogram|g|gr|gram)$' then 'g'
      when w ~ '^(l|liter|ltr|dl|deciliter|cl|centiliter|ml|milliliter)$' then 'ml'
      when w ~ '^(|st|stuks?)$' then 'st'
      when w ~ '^(tenen|teentjes?|teen)$' then 'teen'
      when w ~ '^(blikken|blikjes?|blik)$' then 'blik'
      when w ~ '^(pakken|pakjes?|pak)$' then 'pak'
      when w ~ '^(zakken|zakjes?|zak)$' then 'zak'
      when w ~ '^(plakken|plakjes?|plak)$' then 'plak' else w end u
    from (select lower(trim(coalesce(p_unit, ''))) w) x) y
$$;

create function private.mcp_product_json(p products) returns jsonb language sql stable set search_path = 'public' as $$
  select jsonb_build_object('id', p.id, 'naam', p.name, 'merk', p.brand, 'streepjescode', p.barcode, 'winkel', (select name from stores where id = p.store_id and household_id = p.household_id),
    'categorie', p.category, 'eenheid', p.unit, 'verpakking', p.pack, 'stuks_per_verpakking', p.pieces, 'minimum', p.min_qty,
    'biologisch', p.organic or p.bio_of is not null, 'volkoren', coalesce(p.whole_grain, lower(p.name) ~ 'volkoren|zilvervlies'), 'dieet', p.diet, 'bevat', p.allergens, 'sporen', p.traces,
    'in_huis', (select coalesce(sum(qty), 0) from pantry_batches where product_id = p.id))
$$;

/* Wat er van een product bewaard wordt om later te zien of iemand het zelf nog wijzigde. */
create function private.product_state(p products) returns jsonb language sql immutable set search_path = 'public' as $$
  select jsonb_build_object('naam', p.name, 'merk', p.brand, 'streepjescode', p.barcode, 'store_id', p.store_id, 'categorie', p.category, 'eenheid', p.unit, 'verpakking', p.pack,
    'stuks', p.pieces, 'minimum', p.min_qty, 'biologisch', p.organic, 'volkoren', p.whole_grain, 'dieet', p.diet, 'bevat', p.allergens, 'sporen', p.traces, 'groep', p.group_id, 'bio_of', p.bio_of)
$$;

/* Allergenen uit een lijst: null = niet nagekeken, een lege lijst = nagekeken en niets gevonden. Bij onzin een foutmelding. */
create function private.allergen_list(p_in jsonb, p_field text) returns text[] language plpgsql immutable set search_path = '' as $$
declare v text[]; ok text[] := array['gluten', 'lactose', 'noten', 'pinda', 'ei', 'soja', 'vis', 'schaaldieren', 'sesam', 'selderij', 'mosterd'];
begin
  if p_in is null or p_in = 'null' then return null; end if;
  if jsonb_typeof(p_in) <> 'array' then raise exception '% moet een lijst zijn, of null als het niet is nagekeken.', p_field using errcode = 'PA002'; end if;
  select coalesce(array_agg(distinct lower(trim(x))), '{}') into v from jsonb_array_elements_text(p_in) x;
  if not v <@ ok then raise exception '% mag alleen deze waarden hebben: %.', p_field, array_to_string(ok, ', ') using errcode = 'PA002'; end if;
  return v;
end $$;

-- ---------- product_toevoegen ----------

create function private.mcp_add_products(k mcp_keys, p_user uuid, a jsonb) returns jsonb
language plpgsql set search_path = 'public' as $$
declare
  hh uuid := k.household_id; v_check boolean := coalesce((a->>'alleen_controleren')::boolean, false);
  x jsonb; n int; p products; e products; v_reason text; v_name text; v_code text; v_food boolean; v_new uuid[] := '{}'; v_note text[]; v_bad text[];
  added jsonb := '[]'; known jsonb := '[]'; skipped jsonb := '[]';
begin
  if jsonb_typeof(a->'producten') is distinct from 'array' or jsonb_array_length(a->'producten') not between 1 and 50 then raise exception 'Geef 1 tot 50 producten'; end if;
  -- Twee keer tegelijk dezelfde lijst: de tweede wacht, en vindt daarna de producten van de eerste.
  perform pg_advisory_xact_lock(hashtextextended('producten ' || hh, 0));
  begin
    for x, n in select v.value, v.ordinality from jsonb_array_elements(a->'producten') with ordinality v loop
      v_reason := null; p := null; e := null; v_name := null;
      begin
        if jsonb_typeof(x) <> 'object' then raise exception 'Deze regel is geen product.' using errcode = 'PA002'; end if;
        v_name := trim(regexp_replace(coalesce(x->>'naam', ''), '\s+', ' ', 'g'));
        p.name := v_name;
        p.brand := nullif(trim(regexp_replace(coalesce(x->>'merk', ''), '\s+', ' ', 'g')), '');
        p.unit := x->>'eenheid'; p.category := x->>'categorie';
        v_food := p.category not in ('huishouden', 'verzorging');
        p.diet := coalesce(x->>'dieet', case when not v_food then 'vegan' end);
        v_code := nullif(regexp_replace(coalesce(x->>'streepjescode', ''), '[\s-]', '', 'g'), '');
        v_reason := case
          when v_name = '' then 'Geef het product een naam.'
          when char_length(v_name) > 80 then 'De naam mag hooguit 80 tekens lang zijn.'
          when char_length(p.brand) > 60 then 'Het merk mag hooguit 60 tekens lang zijn.'
          when coalesce(p.unit, '') not in ('st', 'g', 'ml') then 'Eenheid moet st, g of ml zijn.'
          when coalesce(p.category, '') not in ('groente', 'brood', 'beleg', 'vlees', 'zuivel', 'droog', 'kruiden', 'conserven', 'sauzen', 'diepvries', 'drinken', 'snoep', 'huishouden', 'verzorging', 'overig')
            then 'Categorie moet groente, brood, beleg, vlees, zuivel, droog, kruiden, conserven, sauzen, diepvries, drinken, snoep, huishouden, verzorging of overig zijn.'
          when coalesce(p.diet, '') not in ('vegan', 'vega', 'vis', 'vlees') then 'Geef het dieet: vegan (plantaardig), vega (met zuivel of ei), vis of vlees. Vraag het als je het niet zeker weet.'
          when x->'verpakking' is not null and x->'verpakking' <> 'null' and (jsonb_typeof(x->'verpakking') <> 'number' or (x->>'verpakking')::numeric <= 0 or (x->>'verpakking')::numeric > 100000) then 'Verpakking moet een getal hoger dan 0 zijn, in de gekozen eenheid.'
          when p.unit <> 'st' and coalesce(x->'verpakking', 'null') = 'null' then 'Geef bij g en ml ook de verpakking, bijvoorbeeld 500 voor een pak van 500 gram.'
          when p.unit = 'st' and (x->>'verpakking')::numeric % 1 <> 0 then 'Bij stuks moet de verpakking een heel getal zijn.'
          when coalesce(x->'stuks_per_verpakking', 'null') <> 'null' and (jsonb_typeof(x->'stuks_per_verpakking') <> 'number' or (x->>'stuks_per_verpakking')::numeric not between 2 and 500 or (x->>'stuks_per_verpakking')::numeric % 1 <> 0) then 'Stuks per verpakking moet een heel getal van 2 tot en met 500 zijn.'
          when coalesce(x->'stuks_per_verpakking', 'null') <> 'null' and p.unit = 'st' then 'Stuks per verpakking hoort alleen bij g en ml. Zet bij st het aantal in verpakking.'
          when coalesce(x->'minimum', 'null') <> 'null' and (jsonb_typeof(x->'minimum') <> 'number' or (x->>'minimum')::numeric not between 0 and 100000) then 'Minimum moet een getal van 0 of hoger zijn, in de eenheid van het product.'
          when jsonb_typeof(coalesce(x->'biologisch', 'null')) not in ('boolean', 'null') or jsonb_typeof(coalesce(x->'volkoren', 'null')) not in ('boolean', 'null') then 'Biologisch en volkoren zijn true of false.'
          when v_code ~ '^(2[0-9]{12}|02[0-9]{11}|2[0-9]{11})$' then 'Dit is een code van de winkel zelf, zoals op gewogen kaas of vlees. Laat de code weg en scan hem later in de app.'
          when v_code is not null and not private.valid_barcode(v_code) then 'De streepjescode klopt niet: het controlecijfer past er niet bij. Kijk hem na op de verpakking, of laat hem weg.'
          when nullif(trim(x->>'winkel'), '') is not null and private.mcp_store(hh, x->>'winkel') is null then private.mcp_store_hint(hh, x->>'winkel') end;
        if v_reason is not null then raise exception '%', v_reason using errcode = 'PA002'; end if;
        p.allergens := private.allergen_list(x->'bevat', 'Bevat');
        p.traces := private.allergen_list(x->'sporen', 'Sporen');
        -- Waar het al in zit, hoeft niet ook als spoor.
        if p.traces is not null and p.allergens is not null then select coalesce(array_agg(t), '{}') into p.traces from unnest(p.traces) t where t <> all(p.allergens); end if;

        -- Eerst op code, dan op naam met merk. Een code met of zonder voorloopnul is dezelfde.
        if v_code is not null then
          select * into e from products where household_id = hh and (ltrim(barcode, '0') = ltrim(v_code, '0') or ltrim(off_code, '0') = ltrim(v_code, '0')) order by (ltrim(barcode, '0') = ltrim(v_code, '0')) desc nulls last limit 1;
          if e.id is not null then v_reason := 'Deze streepjescode staat al bij dit product.'; end if;
        end if;
        if e.id is null then
          select * into e from products where household_id = hh and lower(trim(name)) = lower(v_name) and lower(coalesce(trim(brand), '')) = lower(coalesce(p.brand, '')) order by created_at limit 1;
          if e.id is not null then
            v_reason := 'Dit product staat er al, met dezelfde naam en hetzelfde merk.' || case
              when v_code is not null and e.barcode is null then ' Het heeft nog geen streepjescode; die vul je aan in de app.'
              when v_code is not null then ' Wel met een andere streepjescode. Is het echt iets anders, geef het dan een duidelijkere naam.' else '' end;
          end if;
        end if;
        if e.id is not null then
          known := known || jsonb_build_array(jsonb_build_object('regel', n, 'reden', v_reason, 'product', private.mcp_product_json(e) - case when v_check and e.id = any(v_new) then array['id'] else '{}'::text[] end));
          continue;
        end if;
        if (select count(*) from products where household_id = hh) >= 3000 then raise exception 'Er staan al 3000 producten in Pansist. Ruim er eerst een paar op in de app.' using errcode = 'PA002'; end if;

        insert into products (household_id, name, brand, barcode, category, unit, pack, pieces, min_qty, diet, store_id, organic, whole_grain, allergens, traces, created_by)
        values (hh, v_name, p.brand, v_code, p.category, p.unit, coalesce((x->>'verpakking')::numeric, 1), (x->>'stuks_per_verpakking')::numeric::int, coalesce((x->>'minimum')::numeric, 0), p.diet,
          private.mcp_store(hh, x->>'winkel'), coalesce((x->>'biologisch')::boolean, v_name ~* '\mbio\M|biologisch'), (x->>'volkoren')::boolean, p.allergens, p.traces, p_user) returning * into p;
        v_new := v_new || p.id;
        perform private.log_ai_change(k, 'product_toevoegen', p.id, p.name, null, private.product_state(p));

        v_note := '{}';
        if p.min_qty > 0 then v_note := v_note || 'Door het minimum staat dit meteen op de boodschappenlijst.'::text; end if;
        select array_agg(distinct w) into v_bad from household_settings s cross join lateral (select unnest(s.allergies) w, true al union all select unnest(s.avoid), false) q
          where s.household_id = hh and trim(w) <> '' and (private.mentions(p.name, w) or (al and private.allergen_of(w) = any(p.allergens)) or (al and s.traces_count and private.allergen_of(w) = any(p.traces)));
        if v_bad is not null then v_note := v_note || ('Past niet bij: ' || array_to_string(v_bad, ', ') || '.'); end if;
        added := added || jsonb_build_array((private.mcp_product_json(p) - case when v_check then array['id'] else '{}'::text[] end) || jsonb_build_object('regel', n, 'let_op', nullif(array_to_string(v_note, ' '), ''),
          'lijkt_op', (select coalesce(jsonb_agg(s.v), '[]') from (select jsonb_build_object('id', o.id, 'naam', o.name, 'merk', o.brand) v from products o
            where o.household_id = hh and o.id <> p.id and o.id <> all(v_new) and (private.mentions(o.name, p.name) or private.mentions(p.name, o.name)) order by o.name limit 5) s)));
      exception
        when sqlstate 'PA002' then v_reason := sqlerrm; skipped := skipped || jsonb_build_array(jsonb_build_object('regel', n, 'naam', v_name, 'reden', v_reason));
        when data_exception or integrity_constraint_violation then
          skipped := skipped || jsonb_build_array(jsonb_build_object('regel', n, 'naam', v_name, 'reden', 'Deze regel klopt niet: controleer de getallen, de streepjescode en de lijsten.'));
      end;
    end loop;
    if v_check then raise exception 'terugdraaien' using errcode = 'PA001'; end if;
  exception when sqlstate 'PA001' then null; -- alleen gecontroleerd: niets blijft staan, de uitkomst wel
  end;
  return jsonb_build_object('alleen_gecontroleerd', v_check, 'aangemaakt', added, 'bestond_al', known, 'overgeslagen', skipped);
end $$;

create function private.undo_product(p_hh uuid, c ai_changes) returns void language plpgsql set search_path = 'public' as $$
declare p products; v_where text;
begin
  select * into p from products where id = c.target_id and household_id = p_hh for update;
  if p.id is null then raise exception 'Dit product staat er al niet meer.'; end if;
  select string_agg(distinct r.name, ', ') into v_where from recipe_ingredients i join recipes r on r.id = i.recipe_id where i.product_id = p.id;
  if v_where is not null then raise exception '% is gekoppeld aan een ingrediënt van %. Maak dat eerst los.', p.name, v_where; end if;
  if exists (select 1 from pantry_batches where product_id = p.id) or exists (select 1 from shopping_items where product_id = p.id) or exists (select 1 from product_prices where product_id = p.id) then
    raise exception '% is al in gebruik: het ligt in huis, stond op de lijst of heeft een prijs. Verwijder het zelf bij Voorraad als het weg mag.', p.name;
  end if;
  if private.product_state(p) is distinct from c.after then raise exception '% is daarna nog gewijzigd. Verwijder het zelf bij Voorraad als het weg mag.', p.name; end if;
  delete from products where id = p.id;
end $$;

-- ---------- ingrediënten bewaren met hun eigen id ----------

/* Varianten in de komende planning volgen mee als hun naam verandert door een andere koppeling. p_old = de namen van daarvoor. */
create function private.relabel_choices(p_recipe uuid, p_old jsonb) returns void language sql set search_path = 'public' as $$
  update meal_plans mp set choices = c.keep
    from (select p.id, (select jsonb_object_agg(e.key, coalesce((select l.label from jsonb_array_elements(p_old) o join private.option_labels(p_recipe) l on l.id = (o->>'id')::uuid where o->>'choice' = e.key and o->>'label' = e.value limit 1), e.value))
        from jsonb_each_text(p.choices) e) keep
      from meal_plans p where p.recipe_id = p_recipe and jsonb_typeof(p.choices) = 'object' and p.choices <> '{}' and p.cooked_at is null and p.date >= current_date - 3) c
    where mp.id = c.id and mp.choices is distinct from c.keep
$$;
create function private.choice_labels(p_recipe uuid) returns jsonb language sql stable set search_path = 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'choice', l.choice, 'label', l.label)), '[]') from private.option_labels(p_recipe) l
$$;

/* De ingrediëntenlijst van een gerecht vervangen. Wat hetzelfde ingrediënt is, houdt zijn id.
   product_id: een id koppelt, null maakt los, weglaten laat de koppeling staan; alleen een nieuw ingrediënt zoekt dan op naam. */
create function private.mcp_put_ingredients(p_hh uuid, p_recipe uuid, p_list jsonb) returns int
language plpgsql set search_path = 'public' as $$
declare v_list jsonb[] := '{}'; v_ids uuid[]; v_used uuid[] := '{}'; x jsonb; v_id uuid; v_product uuid; v_name text; i int; v_step int; v_old recipe_ingredients;
begin
  select coalesce(array_agg(e.value order by e.ordinality), '{}') into v_list from (select * from jsonb_array_elements(coalesce(nullif(p_list, 'null'), '[]')) with ordinality limit 60) e where trim(coalesce(e.value->>'naam', '')) <> '';
  v_ids := array_fill(null::uuid, array[greatest(cardinality(v_list), 1)]);
  -- Wie is wie: eerst op ingredient_id, dan op naam met hetzelfde product, dan op naam in volgorde.
  for v_step in 1..3 loop
    for i in 1..cardinality(v_list) loop
      continue when v_ids[i] is not null;
      x := v_list[i]; v_name := left(trim(x->>'naam'), 120); v_id := null;
      if v_step = 1 then
        continue when x->>'ingredient_id' is null;
        select id into v_id from recipe_ingredients where recipe_id = p_recipe and household_id = p_hh and id::text = lower(x->>'ingredient_id');
        if v_id is null then raise exception 'Het ingredient_id bij % hoort niet bij dit gerecht. Haal het opnieuw op met gerecht_bekijken.', v_name; end if;
        if v_id = any(v_used) then raise exception 'Het ingredient_id bij % staat twee keer in de lijst.', v_name; end if;
      else
        select o.id into v_id from recipe_ingredients o where o.recipe_id = p_recipe and o.id <> all(v_used) and lower(o.name) = lower(v_name)
          and (v_step = 3 or (o.product_id is not null and o.product_id::text = lower(x->>'product_id'))) order by o.sort, o.id limit 1;
      end if;
      if v_id is not null then v_ids[i] := v_id; v_used := v_used || v_id; end if;
    end loop;
  end loop;
  delete from recipe_ingredients where recipe_id = p_recipe and household_id = p_hh and id <> all(v_used);
  for i in 1..cardinality(v_list) loop
    x := v_list[i]; v_name := left(trim(x->>'naam'), 120); v_product := null; v_old := null;
    if x->>'product_id' is not null then
      select id into v_product from products where household_id = p_hh and id::text = lower(x->>'product_id');
      if v_product is null then raise exception 'Het product bij % is niet gevonden. Gebruik een id uit voorraad_bekijken.', v_name; end if;
    elsif v_ids[i] is not null and not x ? 'product_id' then
      select product_id into v_product from recipe_ingredients where id = v_ids[i];
    elsif not x ? 'product_id' then
      select id into v_product from products where household_id = p_hh and lower(name) = lower(v_name) order by created_at limit 1;
    end if;
    if v_ids[i] is null then
      insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, sort, choice)
      values (p_hh, p_recipe, v_product, v_name, nullif((x->>'hoeveelheid')::numeric, 0), left(x->>'eenheid', 20), i - 1, nullif(left(trim(x->>'keuzegroep'), 40), ''));
    else
      update recipe_ingredients set product_id = v_product, name = v_name, qty = nullif((x->>'hoeveelheid')::numeric, 0), unit = left(x->>'eenheid', 20), sort = i - 1, choice = nullif(left(trim(x->>'keuzegroep'), 40), '') where id = v_ids[i];
    end if;
  end loop;
  return cardinality(v_list);
end $$;

/* Welke ingrediënten aan een product hangen en welke niet, met een waarschuwing als de hoeveelheid niet om te rekenen is. */
create function private.link_note(i recipe_ingredients, p products) returns text language sql stable set search_path = 'public' as $$
  select case when p.id is not null and not private.unit_fits(i.qty, i.unit, p) then
    'De hoeveelheid (' || private.qty_text(i.qty, coalesce(nullif(i.unit, 'st'), 'stuks')) || ') is niet om te rekenen naar ' || case p.unit when 'st' then 'stuks' else p.unit end || '. Dit telt nu niet mee voor de voorraad en de boodschappenlijst.'
    || case when p.unit <> 'st' and lower(trim(coalesce(i.unit, ''))) ~ '^(|st|stuks?|plak(jes?|ken)?)$' then ' Vul in de app bij het product in hoeveel stuks er in een verpakking zitten.' else ' Kies een passende eenheid bij het ingrediënt.' end end
$$;
create function private.link_report(p_recipe uuid) returns jsonb language sql stable set search_path = 'public' as $$
  select jsonb_build_object(
    'gekoppeld', coalesce(jsonb_agg(jsonb_build_object('ingredient_id', i.id, 'ingredient', i.name, 'product_id', p.id, 'product', p.name, 'let_op', private.link_note(i, p)) order by i.sort, i.id) filter (where p.id is not null), '[]'),
    'niet_gekoppeld', coalesce(jsonb_agg(jsonb_build_object('ingredient_id', i.id, 'ingredient', i.name) order by i.sort, i.id) filter (where p.id is null), '[]'))
  from recipe_ingredients i left join products p on p.id = i.product_id where i.recipe_id = p_recipe
$$;

-- ---------- ingredient_koppelen ----------

create function private.mcp_link_ingredients(k mcp_keys, a jsonb) returns jsonb
language plpgsql set search_path = 'public' as $$
declare
  hh uuid := k.household_id; v_check boolean := coalesce((a->>'alleen_controleren')::boolean, false); v_uuid text := '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
  x jsonb; n int; r recipes; i recipe_ingredients; p products; w products; v_reason text; v_rid text; v_seen uuid[] := '{}'; v_todo jsonb := '[]'; v_labels jsonb; v_old jsonb; v_lines jsonb; g record;
  linked jsonb := '[]'; loose jsonb := '[]'; skipped jsonb := '[]'; recipes_out jsonb := '[]';
begin
  if jsonb_typeof(a->'koppelingen') is distinct from 'array' or jsonb_array_length(a->'koppelingen') not between 1 and 100 then raise exception 'Geef 1 tot 100 koppelingen'; end if;
  -- Eerst alles nakijken, zodat elk gerecht daarna in één keer verandert.
  for x, n in select v.value, v.ordinality from jsonb_array_elements(a->'koppelingen') with ordinality v loop
    v_reason := null; r := null; i := null; p := null; v_rid := coalesce(x->>'gerecht_id', a->>'gerecht_id');
    if jsonb_typeof(x) <> 'object' then
      v_reason := 'Deze regel is geen koppeling.';
    else
      if v_rid ~* v_uuid then select * into r from recipes where id = v_rid::uuid and household_id = hh and archived_at is null; end if;
      if r.id is not null and x->>'ingredient_id' ~* v_uuid then select * into i from recipe_ingredients where id = (x->>'ingredient_id')::uuid and recipe_id = r.id and household_id = hh; end if;
      if x->>'product_id' ~* v_uuid then select * into p from products where id = (x->>'product_id')::uuid and household_id = hh; end if;
      v_reason := case
        when r.id is null then 'Gerecht niet gevonden. Gebruik een id uit gerechten_zoeken.'
        when i.id is null then 'Dit ingrediënt staat niet in dit gerecht. Haal het ingredient_id op met gerecht_bekijken.'
        when not x ? 'product_id' then 'Geef een product_id, of null om de koppeling los te maken.'
        when x->'product_id' <> 'null' and p.id is null then 'Onbekend product. Gebruik een id uit voorraad_bekijken.'
        when i.id = any(v_seen) then 'Dit ingrediënt staat al eerder in deze lijst.'
        when i.product_id is not distinct from p.id then case when p.id is null then 'Was al niet gekoppeld.' else 'Was al zo gekoppeld.' end end;
    end if;
    if v_reason is null then
      v_seen := v_seen || i.id;
      v_todo := v_todo || jsonb_build_array(jsonb_build_object('n', n, 'r', r.id, 'i', i.id, 'p', p.id));
    else
      skipped := skipped || jsonb_build_array(jsonb_build_object('regel', n, 'gerecht', r.name, 'ingredient_id', x->'ingredient_id', 'ingredient', i.name, 'product_id', x->'product_id', 'product', p.name, 'reden', v_reason));
    end if;
  end loop;

  begin
    for g in select (t->>'r')::uuid rid, jsonb_agg(t order by (t->>'n')::int) list from jsonb_array_elements(v_todo) t group by 1 order by min((t->>'n')::int) loop
      select * into r from recipes where id = g.rid for update;
      v_labels := private.choice_labels(r.id); v_old := private.recipe_links(r.id); v_lines := '[]';
      for x in select * from jsonb_array_elements(g.list) loop
        select * into i from recipe_ingredients where id = (x->>'i')::uuid;
        w := null; p := null;
        select * into w from products where id = i.product_id;
        select * into p from products where id = (x->>'p')::uuid;
        update recipe_ingredients set product_id = p.id where id = i.id returning * into i;
        v_lines := v_lines || jsonb_build_array(jsonb_build_object('ingredient', i.name, 'was', w.name, 'wordt', p.name));
        if p.id is null then
          loose := loose || jsonb_build_array(jsonb_build_object('regel', (x->>'n')::int, 'gerecht', r.name, 'ingredient_id', i.id, 'ingredient', i.name, 'was', w.name));
        else
          linked := linked || jsonb_build_array(jsonb_build_object('regel', (x->>'n')::int, 'gerecht', r.name, 'ingredient_id', i.id, 'ingredient', i.name, 'hoeveelheid', i.qty, 'eenheid', i.unit,
            'product_id', p.id, 'product', p.name, 'merk', p.brand, 'was', w.name, 'let_op', private.link_note(i, p)));
        end if;
      end loop;
      perform private.relabel_choices(r.id, v_labels);
      perform private.log_ai_change(k, 'ingredient_koppelen', r.id, r.name, jsonb_build_object('koppelingen', v_old), jsonb_build_object('koppelingen', private.recipe_links(r.id), 'regels', v_lines));
      recipes_out := recipes_out || jsonb_build_array(jsonb_build_object('id', r.id, 'naam', r.name, 'past_niet_bij', private.recipe_hits(r.id),
        'gepland_op', (select coalesce(jsonb_agg(distinct m.date), '[]') from meal_plans m where m.recipe_id = r.id and m.cooked_at is null and not m.skipped and m.date >= (now() at time zone 'Europe/Amsterdam')::date),
        'nog_niet_gekoppeld', (select coalesce(jsonb_agg(o.name order by o.sort, o.id), '[]') from recipe_ingredients o where o.recipe_id = r.id and o.product_id is null)));
    end loop;
    if v_check then raise exception 'terugdraaien' using errcode = 'PA001'; end if;
  exception when sqlstate 'PA001' then null;
  end;
  return jsonb_build_object('alleen_gecontroleerd', v_check, 'gekoppeld', linked, 'losgemaakt', loose, 'overgeslagen', skipped, 'gerechten', recipes_out);
end $$;

/* Koppelingen terugzetten die door deze wijziging veranderden. Wat iemand daarna zelf koppelde, blijft staan. */
create function private.undo_links(p_recipe uuid, p_before jsonb, p_after jsonb) returns int language plpgsql set search_path = 'public' as $$
declare v_labels jsonb := private.choice_labels(p_recipe); v_n int;
begin
  with x as (select i.id, i.product_id, private.link_key(i.name, row_number() over (partition by lower(i.name) order by i.sort, i.id)) lk from recipe_ingredients i where i.recipe_id = p_recipe)
  update recipe_ingredients t set product_id = (select p.id from products p where p.id = (p_before->>x.lk)::uuid and p.household_id = t.household_id)
    from x where t.id = x.id and (p_before->>x.lk) is distinct from (p_after->>x.lk) and x.product_id::text is not distinct from (p_after->>x.lk);
  get diagnostics v_n = row_count;
  perform private.relabel_choices(p_recipe, v_labels);
  return v_n;
end $$;

-- ---------- bestaande functies aanpassen ----------

do $$
declare d text; r record;
begin
  -- Elke tekst moet er precies één keer staan; anders is de functie intussen gewijzigd en stopt de migratie.
  for r in select * from (values
    ('private.mcp_recipe_json(recipes)', 'jsonb_build_object(''naam'', i.name,', 'jsonb_build_object(''ingredient_id'', i.id, ''naam'', i.name,'),

    ('private.mcp_update_recipe(uuid,jsonb)', E'    -- Een koppeling die iemand zelf legde (roomkaas → een merk) blijft bij een ingrediënt met dezelfde naam.\n    v_links := private.recipe_links(r.id);\n', ''),
    ('private.mcp_update_recipe(uuid,jsonb)', 'count(*) filter (where e->>''product_id'' is null) open', 'count(*) filter (where not e ? ''product_id'' and e->>''ingredient_id'' is null) open'),
    ('private.mcp_update_recipe(uuid,jsonb)', 'Geef bij elk het product_id mee uit gerecht_bekijken.', 'Geef bij elk het ingredient_id of product_id mee uit gerecht_bekijken.'),
    ('private.mcp_update_recipe(uuid,jsonb)', E'    delete from recipe_ingredients where recipe_id = r.id and household_id = p_hh;\n    perform private.mcp_add_ingredients(p_hh, r.id, case when a->''ingredienten'' = ''null'' then ''[]'' else a->''ingredienten'' end, v_links);\n', E'    perform private.mcp_put_ingredients(p_hh, r.id, a->''ingredienten'');\n'),
    ('private.mcp_update_recipe(uuid,jsonb)', '  return private.mcp_recipe_json(r);', '  return private.mcp_recipe_json(r) || case when a ? ''ingredienten'' then private.link_report(r.id) else ''{}'' end;'),
    ('private.mcp_update_recipe(uuid,jsonb)', 'v_nr int := 0; v_links jsonb; v_twice text;', 'v_nr int := 0; v_twice text;'),

    ('public.mcp_call(text,text,jsonb)', 'v_n := private.mcp_add_ingredients(hh, v_recipe.id, a->''ingredienten'');', 'v_n := private.mcp_put_ingredients(hh, v_recipe.id, a->''ingredienten'');'),
    ('public.mcp_call(text,text,jsonb)', 'then ''Bevat mogelijk: '' || array_to_string(v_bad, '', '') end);', 'then ''Bevat mogelijk: '' || array_to_string(v_bad, '', '') end) || private.link_report(v_recipe.id);'),
    ('public.mcp_call(text,text,jsonb)', '''bevat'', p.allergens, ''sporen'', p.traces, ''in_huis''', '''dieet'', p.diet, ''bevat'', p.allergens, ''sporen'', p.traces, ''in_huis'''),
    ('public.mcp_call(text,text,jsonb)', E'  elsif p_tool = ''restjes_bekijken'' then\n', E'  elsif p_tool = ''product_toevoegen'' then\n    return private.mcp_add_products(v_key, v_member.user_id, a);\n\n  elsif p_tool = ''ingredient_koppelen'' then\n    return private.mcp_link_ingredients(v_key, a);\n\n  elsif p_tool = ''restjes_bekijken'' then\n'),

    ('public.undo_ai_change(uuid)', 'if c.tool in (''gerecht_toevoegen'', ''gerecht_bijwerken'', ''gerecht_verwijderen'') then', 'if c.tool in (''gerecht_toevoegen'', ''gerecht_bijwerken'', ''gerecht_verwijderen'', ''ingredient_koppelen'') then'),
    -- Wat voor de wijziging los was, blijft los; alleen als het product van toen weg is, zoeken we op naam.
    ('public.undo_ai_change(uuid)', 'where p.household_id = hh and lower(p.name) = lower(i.x->>''naam'') limit 1)),', 'where p.household_id = hh and lower(p.name) = lower(i.x->>''naam'') and c.before->''koppelingen'' ? private.link_key(i.x->>''naam'', i.nth) limit 1)),'),
    ('public.undo_ai_change(uuid)', E'    end if;\n\n  elsif c.tool = ''week_plannen'' then\n', E'    elsif c.before->''koppelingen'' is distinct from c.after->''koppelingen'' then\n      perform private.undo_links(r.id, c.before->''koppelingen'', c.after->''koppelingen'');\n    end if;\n\n  elsif c.tool = ''ingredient_koppelen'' then\n    if r.archived_at is not null then raise exception ''% is intussen verwijderd. Zet het eerst terug.'', r.name; end if;\n    if private.undo_links(r.id, c.before->''koppelingen'', c.after->''koppelingen'') = 0 then raise exception ''De koppelingen van % zijn daarna al gewijzigd. Pas ze zelf aan bij het gerecht.'', r.name; end if;\n\n  elsif c.tool = ''product_toevoegen'' then\n    perform private.undo_product(hh, c);\n\n  elsif c.tool = ''week_plannen'' then\n')
  ) v(f, van, naar) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if length(d) - length(replace(d, r.van, '')) <> length(r.van) then raise exception '% ziet er anders uit dan verwacht bij: %', r.f, left(r.van, 80); end if;
    execute replace(d, r.van, r.naar);
  end loop;
end $$;
drop function private.mcp_add_ingredients(uuid, uuid, jsonb, jsonb);

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname in ('valid_barcode', 'unit_fits', 'mcp_product_json', 'product_state', 'allergen_list', 'mcp_add_products', 'undo_product', 'relabel_choices', 'choice_labels', 'mcp_put_ingredients', 'link_note', 'link_report', 'mcp_link_ingredients', 'undo_links') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
