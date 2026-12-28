-- Eigen AI: restjes bekijken, toevoegen en inplannen, en kiezen tussen varianten met dezelfde naam (rulgehakt van AH of van Lidl).

alter table public.ai_changes drop constraint ai_changes_tool_check;
alter table public.ai_changes add constraint ai_changes_tool_check check (tool in
  ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen', 'week_plannen', 'boodschap_toevoegen', 'aanbiedingen_toevoegen', 'aanbieding_verwijderen', 'prijzen_opslaan', 'restjes_toevoegen'));

-- ---------- varianten ----------

/* Hoeveelheid zoals de app hem schrijft: 175 g, 1,5 kg, 2. */
create function private.qty_text(q numeric, u text) returns text language sql immutable set search_path = '' as $$
  select replace(to_char(trunc(v), 'FM999,999,999,990'), ',', '.')
      || case when v = trunc(v) then '' else ',' || rtrim(lpad(((v - trunc(v)) * 100)::int::text, 2, '0'), '0') end
      || case when coalesce(u, '') in ('', 'st') then '' when u = 'g' and q >= 1000 then ' kg' when u = 'ml' and q >= 1000 then ' l' else ' ' || u end
  from (select round(case when u in ('g', 'ml') and q >= 1000 then q / 1000 else q end, 2) v) x
$$;

/* Hoe de alternatieven van een gerecht heten; precies zoals optionLabels in src/lib/variants.ts, want hiermee bewaart de app de keuze. */
create function private.option_labels(p_recipe uuid) returns table(id uuid, choice text, name text, product_id uuid, sort int, label text)
language sql stable set search_path = public as $$
  with o as (
    select i.id, i.choice, i.sort, i.name, i.qty, i.unit, i.product_id, p.name as pname,
      count(*) over (partition by i.choice) as options, count(*) over (partition by i.choice, lower(trim(i.name))) as same
    from recipe_ingredients i left join products p on p.id = i.product_id where i.recipe_id = p_recipe and i.choice is not null
  ), a as (select *, case when same > 1 and pname <> '' then pname else name end as l1 from o where options > 1
  ), b as (select *, count(*) over (partition by choice, lower(trim(l1))) as same1 from a
  ), c as (select *, case when same1 > 1 and qty is not null then l1 || ' (' || private.qty_text(qty, unit) || ')' else l1 end as l2 from b)
  select c.id, c.choice, c.name, c.product_id, c.sort, case when count(*) over w > 1 then l2 || ' ' || row_number() over (partition by c.choice, lower(trim(l2)) order by c.sort, c.id) else l2 end
  from c window w as (partition by c.choice, lower(trim(l2)))
$$;

/* Wat de AI koos, omgezet naar de namen die de app gebruikt. Een keuze die niet bestaat of niet duidelijk is, wordt niet stil overgeslagen. */
create function private.pick_choices(p_recipe uuid, p_in jsonb) returns jsonb language plpgsql stable set search_path = public as $$
declare e record; v_label text; v_n int; out jsonb := '{}';
begin
  if p_in is null or jsonb_typeof(p_in) <> 'object' then return null; end if;
  for e in select key, trim(value) as value from jsonb_each_text(p_in) loop
    if not exists (select 1 from private.option_labels(p_recipe) l where l.choice = e.key) then
      raise exception 'Dit gerecht heeft geen keuzegroep "%". %', left(e.key, 40), coalesce('Wel: ' || (select string_agg(distinct l.choice, ', ') from private.option_labels(p_recipe) l) || '.', 'Er valt niets te kiezen.');
    end if;
    select l.label into v_label from private.option_labels(p_recipe) l where l.choice = e.key and (lower(l.label) = lower(e.value) or l.product_id::text = lower(e.value)) limit 1;
    if v_label is null then
      select count(*), min(l.label) into v_n, v_label from private.option_labels(p_recipe) l where l.choice = e.key and lower(trim(l.name)) = lower(e.value);
      if v_n <> 1 then
        raise exception '% Kies bij "%" uit: %.', case when v_n > 1 then 'Van ' || left(e.value, 60) || ' zijn er meer.' else 'Onbekende variant "' || left(coalesce(e.value, ''), 60) || '".' end, e.key,
          (select string_agg(l.label, ', ' order by l.sort, l.id) from private.option_labels(p_recipe) l where l.choice = e.key);
      end if;
    end if;
    out := out || jsonb_build_object(e.key, v_label);
  end loop;
  return nullif(out, '{}');
end $$;

create or replace function private.mcp_recipe_json(r public.recipes) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', r.id, 'naam', r.name, 'soort', r.meal_type, 'personen', r.servings,
    'minuten', r.prep_minutes, 'dieet', r.diet, 'stappen', r.steps, 'bron', r.source_url,
    'past_niet_bij', private.recipe_hits(r.id),
    'ingredienten', (select coalesce(jsonb_agg(jsonb_build_object('naam', i.name,
        'bevat', p.allergens, 'sporen', p.traces,
        'keuzegroep', i.choice, 'hoeveelheid', i.qty, 'eenheid', i.unit, 'product_id', p.id, 'product', p.name,
        'in_voorraad', i.product_id is not null and exists (select 1 from pantry_batches b where b.product_id = i.product_id))
        || case when l.label is null then '{}' else jsonb_build_object('variant', l.label) end order by i.sort, i.id), '[]')
      from recipe_ingredients i left join products p on p.id = i.product_id left join private.option_labels(r.id) l on l.id = i.id where i.recipe_id = r.id))
$$;

-- ---------- koppeling met de voorraad ----------
-- Twee ingrediënten met dezelfde naam konden na een wijziging aan hetzelfde product vastzitten.
-- Een koppeling hoort daarom bij de naam én het hoeveelste ingrediënt met die naam: "rulgehakt", "rulgehakt#2".

create function private.link_key(p_name text, p_nth bigint) returns text language sql immutable set search_path = '' as $$
  select lower(p_name) || case when p_nth > 1 then '#' || p_nth else '' end
$$;
create function private.recipe_links(p_recipe uuid) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(private.link_key(x.name, x.nth), x.product_id) filter (where x.product_id is not null), '{}')
  from (select name, product_id, row_number() over (partition by lower(name) order by sort, id) nth from recipe_ingredients where recipe_id = p_recipe) x
$$;

create or replace function private.mcp_add_ingredients(p_hh uuid, p_recipe uuid, p_list jsonb, p_links jsonb default '{}') returns int language plpgsql set search_path = public as $$
declare v_ing jsonb; v_name text; v_product uuid; v_n int := 0; v_nth jsonb := '{}'; v_i int;
begin
  for v_ing in select * from jsonb_array_elements(coalesce(p_list, '[]')) limit 60 loop
    v_name := left(trim(coalesce(v_ing->>'naam', '')), 120);
    continue when v_name = '';
    v_i := coalesce((v_nth->>lower(v_name))::int, 0) + 1;
    v_nth := v_nth || jsonb_build_object(lower(v_name), v_i);
    v_product := null;
    if v_ing->>'product_id' is not null then
      select id into v_product from products where household_id = p_hh and id::text = lower(v_ing->>'product_id');
      if v_product is null then raise exception 'Het product bij % is niet gevonden. Gebruik een id uit voorraad_bekijken.', v_name; end if;
    end if;
    if v_product is null then
      select id into v_product from products where household_id = p_hh and id = (p_links->>private.link_key(v_name, v_i))::uuid;
    end if;
    if v_product is null then
      select id into v_product from products where household_id = p_hh and lower(name) = lower(v_name) limit 1;
    end if;
    insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, sort, choice)
    values (p_hh, p_recipe, v_product, v_name, nullif((v_ing->>'hoeveelheid')::numeric, 0), left(v_ing->>'eenheid', 20), v_n, nullif(left(trim(v_ing->>'keuzegroep'), 40), ''));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------- restjes ----------

create function private.leftover_state(l public.leftovers) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('naam', l.name, 'porties', l.portions, 'plek', l.location, 'goed_tot', l.until, 'recipe_id', l.recipe_id)
$$;

create function private.mcp_leftovers(p_hh uuid) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'naam', l.name, 'porties', l.portions, 'plek', l.location, 'goed_tot', l.until,
      'over_datum', l.until < (now() at time zone 'Europe/Amsterdam')::date, 'gerecht_id', r.id,
      'past_niet_bij', case when r.id is not null then to_jsonb(private.recipe_hits(r.id)) end,
      'gepland_op', (select min(m.date) from meal_plans m where m.leftover_id = l.id and m.cooked_at is null and not m.skipped)) order by l.until, l.name), '[]')
  from leftovers l left join recipes r on r.id = l.recipe_id where l.household_id = p_hh
$$;

create function private.mcp_add_leftover(k public.mcp_keys, a jsonb) returns jsonb language plpgsql set search_path = public as $$
declare hh uuid := k.household_id; v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_name text := left(trim(coalesce(a->>'naam', '')), 100); v_until date; r recipes; l leftovers;
begin
  if v_name = '' then raise exception 'Wat voor restjes zijn het?'; end if;
  if coalesce(a->>'porties', '') !~ '^[0-9]{1,2}$' or (a->>'porties')::int not between 1 and 50 then raise exception 'Porties moet een heel getal van 1 tot en met 50 zijn.'; end if;
  if coalesce(a->>'plek', '') not in ('vriezer', 'koelkast') then raise exception 'Plek moet vriezer of koelkast zijn.'; end if;
  if (select count(*) from leftovers where household_id = hh) >= 100 then raise exception 'Er staan al 100 restjes. Ruim er eerst een paar op in de app.'; end if;
  begin
    v_until := case when nullif(a->>'goed_tot', '') is null then v_today + case when a->>'plek' = 'vriezer' then 90 else coalesce((select fridge_days from household_settings where household_id = hh), 3) end
      when a->>'goed_tot' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (a->>'goed_tot')::date end;
  exception when data_exception then v_until := null; end;
  if v_until is null then raise exception 'Geef goed_tot als JJJJ-MM-DD.'; end if;
  if v_until < v_today then raise exception 'De datum bij goed_tot is al voorbij.'; end if;
  if v_until > v_today + 730 then raise exception 'De datum bij goed_tot ligt meer dan twee jaar vooruit.'; end if;
  if nullif(a->>'gerecht_id', '') is not null then
    r := private.mcp_recipe(hh, a->>'gerecht_id');
  else
    select * into r from recipes where household_id = hh and archived_at is null and lower(name) = lower(v_name) limit 1;
  end if;
  insert into leftovers (household_id, recipe_id, name, portions, location, until) values (hh, r.id, v_name, (a->>'porties')::int, a->>'plek', v_until) returning * into l;
  perform private.log_ai_change(k, 'restjes_toevoegen', l.id, l.name, null, private.leftover_state(l));
  return jsonb_build_object('id', l.id, 'naam', l.name, 'porties', l.portions, 'plek', l.location, 'goed_tot', l.until,
    'let_op', case when r.id is null and coalesce(array_length((select allergies from household_settings where household_id = hh), 1), 0) > 0
      then 'Pansist weet niet wat hierin zit en waarschuwt dus niet voor allergieën. Zeg dat tegen de gebruiker.' end);
end $$;

/* Restjes voor een dag: bestaan ze, zijn ze dan nog goed, en liggen ze niet al op een andere dag? */
create function private.mcp_leftover_for(p_hh uuid, p_id text, p_date date) returns public.leftovers language plpgsql stable set search_path = public as $$
declare l leftovers; v_day date;
begin
  select * into l from leftovers where household_id = p_hh and id::text = lower(p_id);
  if l.id is null then raise exception 'Restjes niet gevonden; gebruik een id uit restjes_bekijken'; end if;
  if l.until < p_date then raise exception 'Deze restjes zijn goed tot en met %, dus niet meer op %.', l.until, p_date; end if;
  select min(date) into v_day from meal_plans where household_id = p_hh and leftover_id = l.id and cooked_at is null and not skipped and date <> p_date;
  if v_day is not null then raise exception 'Deze restjes staan al gepland op %.', v_day; end if;
  return l;
end $$;

create function private.undo_leftover(p_hh uuid, c public.ai_changes) returns void language plpgsql set search_path = public as $$
declare l leftovers; v_day date;
begin
  select * into l from leftovers where id = c.target_id and household_id = p_hh for update;
  if l.id is null then raise exception 'Deze restjes staan er al niet meer.'; end if;
  if private.leftover_state(l) - 'recipe_id' is distinct from c.after - 'recipe_id' then raise exception 'Deze restjes zijn daarna nog gewijzigd. Pas ze zelf aan bij Voorraad.'; end if;
  select min(date) into v_day from meal_plans where leftover_id = l.id and cooked_at is null and not skipped;
  if v_day is not null then raise exception 'Deze restjes staan gepland op %. Haal ze daar eerst weg.', to_char(v_day, 'DD-MM-YYYY'); end if;
  delete from leftovers where id = l.id;
end $$;

revoke all on function private.qty_text(numeric, text), private.option_labels(uuid), private.pick_choices(uuid, jsonb), private.link_key(text, bigint), private.recipe_links(uuid),
  private.leftover_state(public.leftovers), private.mcp_leftovers(uuid), private.mcp_add_leftover(public.mcp_keys, jsonb), private.mcp_leftover_for(uuid, text, date), private.undo_leftover(uuid, public.ai_changes)
  from public, anon, authenticated;

-- ---------- bestaande functies aanvullen, vanuit de definitie die nu draait ----------
do $$
declare d text; r text[]; pairs text[][] := array[
  -- koppelingen; bij terugdraaien telt een koppeling die iemand daarna zelf legde, en anders die van voor de wijziging
  ['private.mcp_update_recipe(uuid,jsonb)', 'v_nr int := 0; v_links jsonb;', 'v_nr int := 0; v_links jsonb; v_twice text;'],
  ['private.recipe_state(uuid)', '(select coalesce(jsonb_object_agg(x.n, x.product_id), ''{}'') from (select distinct on (lower(name)) lower(name) n, product_id from recipe_ingredients where recipe_id = r.id and product_id is not null order by lower(name), sort) x)', 'private.recipe_links(r.id)'],
  ['private.mcp_update_recipe(uuid,jsonb)', 'select coalesce(jsonb_object_agg(n, product_id), ''{}'') into v_links
      from (select distinct on (lower(name)) lower(name) n, product_id from recipe_ingredients where recipe_id = r.id and product_id is not null order by lower(name), sort) x;',
    'v_links := private.recipe_links(r.id);
    -- Van twee met dezelfde naam er één weg of erbij: dan is niet te zien welke bij welk product hoort.
    select min(o.n) into v_twice from (select lower(name) n, count(*) c, count(distinct product_id) p from recipe_ingredients where recipe_id = r.id group by 1) o
      cross join lateral (select count(*) c, count(*) filter (where e->>''product_id'' is null) open from jsonb_array_elements(case when jsonb_typeof(a->''ingredienten'') = ''array'' then a->''ingredienten'' else ''[]'' end) e where lower(left(trim(e->>''naam''), 120)) = o.n) nw
      where o.p > 1 and nw.c > 0 and nw.c <> o.c and nw.open > 0;
    if v_twice is not null then raise exception ''Er zijn meer ingrediënten die % heten. Geef bij elk het product_id mee uit gerecht_bekijken.'', v_twice; end if;'],
  ['private.mcp_update_recipe(uuid,jsonb)', 'where exists (select 1 from recipe_ingredients i where i.recipe_id = r.id and i.choice = e.key and i.name = e.value)) keep',
    'where exists (select 1 from recipe_ingredients i where i.recipe_id = r.id and i.choice = e.key and i.name = e.value)
             or exists (select 1 from private.option_labels(r.id) l where l.choice = e.key and l.label = e.value)) keep'],
  ['public.undo_ai_change(uuid)', '(cur->''koppelingen''->>lower(i.x->>''naam''))::uuid', '(case when cur->''koppelingen''->>private.link_key(i.x->>''naam'', i.nth) is distinct from c.after->''koppelingen''->>private.link_key(i.x->>''naam'', i.nth) then cur->''koppelingen''->>private.link_key(i.x->>''naam'', i.nth) end)::uuid'],
  ['public.undo_ai_change(uuid)', '(c.before->''koppelingen''->>lower(i.x->>''naam''))::uuid', '(c.before->''koppelingen''->>private.link_key(i.x->>''naam'', i.nth))::uuid'],
  ['public.undo_ai_change(uuid)', 'from jsonb_array_elements(c.before->''ingredienten'') with ordinality i(x, n);',
    'from (select e.x, e.n, row_number() over (partition by lower(e.x->>''naam'') order by e.n) nth from jsonb_array_elements(c.before->''ingredienten'') with ordinality e(x, n)) i;'],
  ['public.undo_ai_change(uuid)', '''recipe_id'', ''note'', ''choices'', ''skipped'']', '''recipe_id'', ''leftover_id'', ''note'', ''choices'', ''skipped'']'],
  ['public.undo_ai_change(uuid)', E'  else\n    raise exception ''Deze wijziging kan niet ongedaan worden gemaakt.'';',
    E'  elsif c.tool = ''restjes_toevoegen'' then\n    perform private.undo_leftover(hh, c);\n\n  else\n    raise exception ''Deze wijziging kan niet ongedaan worden gemaakt.'';'],
  -- week
  ['public.mcp_call(text,text,jsonb)', '''notitie'', mp.note, ''varianten'', mp.choices,', '''notitie'', mp.note, ''varianten'', mp.choices, ''restjes_id'', mp.leftover_id,'],
  ['public.mcp_call(text,text,jsonb)', 'v_product uuid; v_bad text[];', 'v_product uuid; v_left leftovers; v_bad text[];'],
  ['public.mcp_call(text,text,jsonb)', 'case when a ? ''gerecht_id'' then ''recept'' else null end);', 'case when nullif(a->>''gerecht_id'', '''') is not null then ''recept'' when nullif(a->>''restjes_id'', '''') is not null then ''restjes'' end);'],
  ['public.mcp_call(text,text,jsonb)', E'  elsif p_tool = ''week_plannen'' then\n    v_from := (a->>''datum'')::date;', E'  elsif p_tool = ''restjes_bekijken'' then\n    return private.mcp_leftovers(hh);\n\n  elsif p_tool = ''restjes_toevoegen'' then\n    return private.mcp_add_leftover(v_key, a);\n\n  elsif p_tool = ''week_plannen'' then\n    v_from := (a->>''datum'')::date;'],
  ['public.mcp_call(text,text,jsonb)', 'insert into meal_plans (household_id, date, meal, kind, recipe_id, note, servings)
      values (hh, v_from, a->>''maaltijd'', ''recept'', v_recipe.id, left(a->>''notitie'', 200), case when a->>''maaltijd'' = ''bakken'' then v_recipe.servings end)',
    'insert into meal_plans (household_id, date, meal, kind, recipe_id, note, choices, servings)
      values (hh, v_from, a->>''maaltijd'', ''recept'', v_recipe.id, left(a->>''notitie'', 200), private.pick_choices(v_recipe.id, a->''varianten''), case when a->>''maaltijd'' = ''bakken'' then v_recipe.servings end)'],
  ['public.mcp_call(text,text,jsonb)', '    v_old := private.plan_state(v_plan);
    insert into meal_plans (household_id, date, meal, kind, recipe_id, note, choices)', '    v_old := private.plan_state(v_plan);
    if v_name = ''restjes'' and nullif(a->>''restjes_id'', '''') is not null then v_left := private.mcp_leftover_for(hh, a->>''restjes_id'', v_from); end if;
    insert into meal_plans (household_id, date, meal, kind, recipe_id, leftover_id, note, choices)'],
  ['public.mcp_call(text,text,jsonb)', 'values (hh, v_from, ''diner'', v_name, v_recipe.id, left(a->>''notitie'', 200), case when v_name = ''recept'' and jsonb_typeof(a->''varianten'') = ''object'' then (select jsonb_object_agg(e.key, i.name) from jsonb_each_text(a->''varianten'') e join recipe_ingredients i on i.recipe_id = v_recipe.id and i.choice = e.key and lower(i.name) = lower(e.value)) end)',
    'values (hh, v_from, ''diner'', v_name, v_recipe.id, v_left.id, coalesce(left(nullif(trim(a->>''notitie''), ''''), 200), v_left.name), case when v_name = ''recept'' then private.pick_choices(v_recipe.id, a->''varianten'') end)'],
  ['public.mcp_call(text,text,jsonb)', 'servings = null, leftover_id = null,', 'servings = null, leftover_id = excluded.leftover_id,'],
  ['public.mcp_call(text,text,jsonb)', 'coalesce(v_recipe.name, case v_name when ''restjes''', 'coalesce(v_recipe.name, ''Restjes: '' || v_left.name, case v_name when ''restjes'''],
  ['public.mcp_call(text,text,jsonb)', 'return jsonb_build_object(''datum'', v_from, ''soort'', v_name, ''gerecht'', v_recipe.name,', 'return jsonb_build_object(''datum'', v_from, ''soort'', v_name, ''gerecht'', v_recipe.name, ''restjes'', v_left.name, ''porties'', v_left.portions,']
];
begin
  foreach r slice 1 in array pairs loop
    select pg_get_functiondef(r[1]::regprocedure) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 80); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;
