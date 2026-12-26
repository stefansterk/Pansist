-- Eigen AI: gerechten bijwerken en verwijderen.
-- Verwijderen via de AI is archiveren: het gerecht verdwijnt uit alle lijsten, de eetgeschiedenis blijft kloppen.
alter table public.recipes add column archived_at timestamptz;
comment on column public.recipes.archived_at is 'Verwijderd via de eigen AI: niet meer in lijsten, wel bewaard voor de eetgeschiedenis; terug te zetten';

-- Bakken gaat per keer (het hele recept). Verandert het aantal porties van het recept, dan blijft "2 keer" ook 2 keer.
create or replace function private.rescale_baking() returns trigger language plpgsql set search_path = public as $$
begin
  update meal_plans
    set servings = least(200, greatest(1, round(servings::numeric / old.servings)) * new.servings)
    where recipe_id = new.id and meal = 'bakken' and servings is not null
      and cooked_at is null and not skipped and date >= current_date - 3;
  return null;
end $$;
create trigger recipes_rescale_baking after update of servings on public.recipes
  for each row when (old.servings is distinct from new.servings) execute function private.rescale_baking();

-- ---------- gedeeld door de gerecht-tools ----------

/* Een gerecht van dit huishouden, vergrendeld tot het einde van de transactie. */
create or replace function private.mcp_recipe(p_hh uuid, p_id text) returns public.recipes
language plpgsql set search_path = public as $$
declare r recipes;
begin
  if p_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select * into r from recipes where id = p_id::uuid and household_id = p_hh and archived_at is null for update;
  end if;
  if r.id is null then raise exception 'Gerecht niet gevonden. Zoek het id op met gerechten_zoeken.'; end if;
  return r;
end $$;

/* Zo laat gerecht_bekijken een gerecht zien. */
create or replace function private.mcp_recipe_json(r public.recipes) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', r.id, 'naam', r.name, 'soort', r.meal_type, 'personen', r.servings,
    'minuten', r.prep_minutes, 'dieet', r.diet, 'stappen', r.steps, 'bron', r.source_url,
    'past_niet_bij', private.recipe_hits(r.id),
    'ingredienten', (select coalesce(jsonb_agg(jsonb_build_object('naam', i.name,
        'bevat', (select pa.allergens from products pa where pa.id = i.product_id),
        'keuzegroep', i.choice, 'hoeveelheid', i.qty, 'eenheid', i.unit,
        'in_voorraad', i.product_id is not null and exists (select 1 from pantry_batches b where b.product_id = i.product_id)) order by i.sort), '[]')
      from recipe_ingredients i where i.recipe_id = r.id))
$$;

/* Ingrediënten opslaan en op naam aan de voorraad koppelen. p_links = bestaande koppelingen {naam: product}, die gaan voor. */
create or replace function private.mcp_add_ingredients(p_hh uuid, p_recipe uuid, p_list jsonb, p_links jsonb default '{}') returns int
language plpgsql set search_path = public as $$
declare v_ing jsonb; v_name text; v_product uuid; v_n int := 0;
begin
  for v_ing in select * from jsonb_array_elements(coalesce(p_list, '[]')) limit 60 loop
    v_name := left(trim(coalesce(v_ing->>'naam', '')), 120);
    continue when v_name = '';
    v_product := null;
    select id into v_product from products where household_id = p_hh and id = (p_links->>lower(v_name))::uuid;
    if v_product is null then
      select id into v_product from products where household_id = p_hh and lower(name) = lower(v_name) limit 1;
    end if;
    insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, sort, choice)
    values (p_hh, p_recipe, v_product, v_name, nullif((v_ing->>'hoeveelheid')::numeric, 0), left(v_ing->>'eenheid', 20), v_n, nullif(left(trim(v_ing->>'keuzegroep'), 40), ''));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------- gerecht_bijwerken ----------

/* Alleen wat is meegegeven verandert. Eén fout en er verandert niets: alles zit in de transactie van deze aanroep. */
create or replace function private.mcp_update_recipe(p_hh uuid, a jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare r recipes; v_ing jsonb; v_nr int := 0; v_links jsonb;
begin
  r := private.mcp_recipe(p_hh, a->>'id');
  if not a ?| array['naam', 'soort', 'personen', 'minuten', 'stappen', 'bron', 'ingredienten'] then
    raise exception 'Geef minstens één veld om te wijzigen: naam, soort, personen, minuten, stappen, bron of ingredienten.';
  end if;

  if a ? 'naam' then
    if jsonb_typeof(a->'naam') <> 'string' or trim(a->>'naam') = '' then raise exception 'De naam mag niet leeg zijn.'; end if;
    if char_length(trim(a->>'naam')) > 100 then raise exception 'De naam mag hooguit 100 tekens lang zijn.'; end if;
    r.name := trim(a->>'naam');
  end if;
  if a ? 'soort' then
    if coalesce(a->>'soort', '') not in ('diner', 'lunch', 'ontbijt', 'bakken', 'overig') then raise exception 'Soort moet diner, lunch, ontbijt, bakken of overig zijn.'; end if;
    r.meal_type := a->>'soort';
  end if;
  if a ? 'personen' then
    if jsonb_typeof(a->'personen') <> 'number' or (a->>'personen')::numeric not between 1 and 50 or (a->>'personen')::numeric % 1 <> 0 then raise exception 'Personen moet een heel getal van 1 tot en met 50 zijn.'; end if;
    r.servings := (a->>'personen')::numeric::int;
  end if;
  if a ? 'minuten' then
    if a->'minuten' = 'null' then r.prep_minutes := null;
    elsif jsonb_typeof(a->'minuten') <> 'number' or (a->>'minuten')::numeric not between 1 and 1440 or (a->>'minuten')::numeric % 1 <> 0 then raise exception 'Minuten moet een heel getal van 1 tot en met 1440 zijn, of null om het leeg te maken.';
    else r.prep_minutes := (a->>'minuten')::numeric::int; end if;
  end if;
  if a ? 'stappen' then
    if jsonb_typeof(a->'stappen') not in ('string', 'null') then raise exception 'Stappen moet tekst zijn, één stap per regel.'; end if;
    if char_length(a->>'stappen') > 20000 then raise exception 'De bereiding is te lang: hooguit 20.000 tekens.'; end if;
    r.steps := nullif(trim(a->>'stappen'), '');
  end if;
  if a ? 'bron' then
    if jsonb_typeof(a->'bron') not in ('string', 'null') or (trim(a->>'bron') <> '' and trim(a->>'bron') !~ '^https?://') then raise exception 'Bron moet een link zijn die begint met http:// of https://.'; end if;
    r.source_url := nullif(trim(a->>'bron'), '');
  end if;
  if a ? 'ingredienten' and a->'ingredienten' <> 'null' then
    -- Eerst alles nakijken: deze lijst vervangt de oude, dus er mag niets stil wegvallen.
    if jsonb_typeof(a->'ingredienten') <> 'array' then raise exception 'Ingredienten moet een lijst zijn.'; end if;
    if jsonb_array_length(a->'ingredienten') > 60 then raise exception 'Een gerecht kan hooguit 60 ingrediënten hebben.'; end if;
    for v_ing in select * from jsonb_array_elements(a->'ingredienten') loop
      v_nr := v_nr + 1;
      if jsonb_typeof(v_ing) <> 'object' or trim(coalesce(v_ing->>'naam', '')) = '' then raise exception 'Ingrediënt % heeft geen naam.', v_nr; end if;
      if v_ing ? 'hoeveelheid' and v_ing->'hoeveelheid' <> 'null' then
        if jsonb_typeof(v_ing->'hoeveelheid') <> 'number' or (v_ing->>'hoeveelheid')::numeric < 0 then raise exception 'De hoeveelheid van % moet een getal zijn, 0 of hoger.', v_ing->>'naam'; end if;
      end if;
    end loop;
  end if;

  update recipes set name = r.name, meal_type = r.meal_type, servings = r.servings, prep_minutes = r.prep_minutes, steps = r.steps, source_url = r.source_url
    where id = r.id and household_id = p_hh returning * into r;

  if a ? 'ingredienten' then
    -- Een koppeling die iemand zelf legde (roomkaas → een merk) blijft bij een ingrediënt met dezelfde naam.
    select coalesce(jsonb_object_agg(n, product_id), '{}') into v_links
      from (select distinct on (lower(name)) lower(name) n, product_id from recipe_ingredients where recipe_id = r.id and product_id is not null order by lower(name), sort) x;
    delete from recipe_ingredients where recipe_id = r.id and household_id = p_hh;
    perform private.mcp_add_ingredients(p_hh, r.id, case when a->'ingredienten' = 'null' then '[]' else a->'ingredienten' end, v_links);
    -- Varianten die niet meer bestaan uit de komende planning halen; de app kiest dan weer de standaard.
    update meal_plans mp set choices = c.keep
      from (select p.id, (select jsonb_object_agg(e.key, e.value) from jsonb_each_text(p.choices) e
          where exists (select 1 from recipe_ingredients i where i.recipe_id = r.id and i.choice = e.key and i.name = e.value)) keep
        from meal_plans p where p.recipe_id = r.id and p.choices is not null and p.cooked_at is null and p.date >= current_date - 3) c
      where mp.id = c.id and mp.choices is distinct from c.keep;
  end if;
  return private.mcp_recipe_json(r);
end $$;

-- ---------- gerecht_verwijderen ----------

create or replace function private.mcp_delete_recipe(p_hh uuid, a jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare r recipes; v_days text;
begin
  r := private.mcp_recipe(p_hh, a->>'id');
  -- Vanaf maandag van deze week. Wat al gekookt is of niet doorging, is geschiedenis en houdt niets tegen.
  select string_agg((array['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'])[extract(dow from date)::int + 1]
      || ' ' || extract(day from date) || ' ' || (array['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'])[extract(month from date)::int]
      || case when meal = 'diner' then '' else ' (' || meal || ')' end, ', ' order by date, meal) into v_days
    from meal_plans where household_id = p_hh and recipe_id = r.id and cooked_at is null and not skipped
      and date >= date_trunc('week', now() at time zone 'Europe/Amsterdam')::date;
  if v_days is not null then
    raise exception '% staat nog gepland op %. Haal het daar eerst weg of kies die dag iets anders.', r.name, v_days;
  end if;
  update recipes set archived_at = now() where id = r.id and household_id = p_hh;
  return jsonb_build_object('verwijderd', true, 'id', r.id, 'naam', r.name,
    'uitleg', 'De eetgeschiedenis blijft bewaard. Terugzetten kan in de app onderaan Gerechten.');
end $$;

revoke all on function private.rescale_baking(), private.mcp_recipe(uuid, text), private.mcp_recipe_json(public.recipes),
  private.mcp_add_ingredients(uuid, uuid, jsonb, jsonb), private.mcp_update_recipe(uuid, jsonb), private.mcp_delete_recipe(uuid, jsonb) from public, anon, authenticated;

-- mcp_call: de nieuwe tools erbij, bekijken en toevoegen via de gedeelde functies, en gearchiveerde gerechten overslaan.
do $$
declare d text; r text[]; pairs text[][] := array[
  -- gerechten_zoeken
  ['      where r.household_id = hh
        and (a->>''zoek'' is null', '      where r.household_id = hh and r.archived_at is null
        and (a->>''zoek'' is null'],
  -- week_plannen
  ['where id = (a->>''gerecht_id'')::uuid and household_id = hh;', 'where id = (a->>''gerecht_id'')::uuid and household_id = hh and archived_at is null;'],
  -- gerecht_toevoegen
  ['    for v_ing in select * from jsonb_array_elements(coalesce(a->''ingredienten'', ''[]'')) limit 60 loop
      v_name := left(trim(coalesce(v_ing->>''naam'', '''')), 120);
      continue when v_name = '''';
      select id into v_product from products where household_id = hh and lower(name) = lower(v_name) limit 1;
      insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, sort, choice)
      values (hh, v_recipe.id, v_product, v_name, nullif((v_ing->>''hoeveelheid'')::numeric, 0), left(v_ing->>''eenheid'', 20), v_n, nullif(left(trim(v_ing->>''keuzegroep''), 40), ''''));
      v_n := v_n + 1; v_product := null;
    end loop;', '    v_n := private.mcp_add_ingredients(hh, v_recipe.id, a->''ingredienten'');'],
  ['  elsif p_tool = ''week_plannen'' then', '  elsif p_tool = ''gerecht_bijwerken'' then
    return private.mcp_update_recipe(hh, a);

  elsif p_tool = ''gerecht_verwijderen'' then
    return private.mcp_delete_recipe(hh, a);

  elsif p_tool = ''week_plannen'' then']
];
  v_from int; v_to int;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  foreach r slice 1 in array pairs loop
    if (length(d) - length(replace(d, r[1], ''))) / length(r[1]) <> 1 then raise exception 'mcp_call: niet precies één keer gevonden: %', left(r[1], 80); end if;
    d := replace(d, r[1], r[2]);
  end loop;
  -- gerecht_bekijken: het hele blok vervangen
  v_from := position('  elsif p_tool = ''gerecht_bekijken'' then' in d);
  v_to := position('  elsif p_tool = ''gerecht_toevoegen'' then' in d);
  if v_from = 0 or v_to <= v_from then raise exception 'mcp_call: gerecht_bekijken niet gevonden'; end if;
  d := left(d, v_from - 1) || '  elsif p_tool = ''gerecht_bekijken'' then
    return private.mcp_recipe_json(private.mcp_recipe(hh, a->>''id''));

' || substr(d, v_to);
  execute d;
end $$;
