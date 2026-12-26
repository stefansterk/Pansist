-- Meer dan één lunch, ontbijt of baksel per dag, en een soort 'overig'. Avondeten blijft één per dag.
alter table public.meal_plans drop constraint meal_plans_household_id_date_meal_key;
create unique index meal_plans_one_dinner on public.meal_plans(household_id, date) where meal = 'diner';
alter table public.meal_plans drop constraint meal_plans_meal_check;
alter table public.meal_plans add constraint meal_plans_meal_check check (meal in ('ontbijt', 'lunch', 'diner', 'bakken', 'overig'));
alter table public.recipes drop constraint recipes_meal_type_check;
alter table public.recipes add constraint recipes_meal_type_check check (meal_type in ('diner', 'lunch', 'ontbijt', 'bakken', 'overig'));

-- Bezig met koken: zichtbaar voor je huisgenoten tot het gekookt is.
alter table public.meal_plans add column cooking_at timestamptz;
-- Hoe vaak was dit product op, per winkel: {"winkel-id": 2}.
alter table public.products add column out_counts jsonb not null default '{}' check (jsonb_typeof(out_counts) = 'object' and pg_column_size(out_counts) < 4000);
-- Hoe lang het eten duurt, voor de agenda.
alter table public.household_settings add column dinner_minutes int not null default 60 check (dinner_minutes between 15 and 300);

-- Welk allergeen hoort bij een ingevulde allergie, zoals 'melk' of 'glutenvrij'? Zelfde regels als in de app (allergens.ts).
create or replace function private.allergen_of(p_word text) returns text language sql immutable set search_path = '' as $$
  select case
    when w ~ 'gluten|tarwe|coeliakie' then 'gluten'
    when w ~ 'lactose|melk|zuivel' then 'lactose'
    when w ~ 'pinda' then 'pinda'
    when w ~ '\mnoot|\mnoten|notenallergie' then 'noten'
    when w ~ '^ei$|eieren|kippenei' then 'ei'
    when w ~ 'soja' then 'soja'
    when w ~ '^vis|visallergie' then 'vis'
    when w ~ 'schaal|schelp|garna' then 'schaaldieren'
    when w ~ 'sesam' then 'sesam'
    when w ~ 'selderij' then 'selderij'
    when w ~ 'mosterd' then 'mosterd' end
  from (select lower(trim(p_word)) as w) x
$$;
-- Welke allergieën en 'eten we niet' van het huishouden zitten in dit gerecht, op naam of volgens de producten?
create or replace function private.recipe_hits(p_recipe uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct al), '{}')
  from recipes r join household_settings s on s.household_id = r.household_id
  cross join lateral (select unnest(s.allergies) as al, true as allergy union all select unnest(s.avoid), false) w
  where r.id = p_recipe and trim(al) <> '' and (r.name ilike '%' || al || '%' or exists (
    select 1 from recipe_ingredients i left join products p on p.id = i.product_id
    where i.recipe_id = r.id and (i.name ilike '%' || al || '%' or (w.allergy and private.allergen_of(al) = any(p.allergens)))))
$$;
revoke all on function private.allergen_of(text), private.recipe_hits(uuid) from public, anon, authenticated;

-- Eigen AI: allergenen per product, waarschuwingen per gerecht, en ontbijt, lunch en bakken.
do $$
declare d text; r text[]; pairs text[][] := array[
  ['''eettijd'', coalesce(', '''allergenen_uitleg'', ''Bij producten en gerechten staat wat ze bevatten, voor zover ingevuld. Null of onbekend betekent: niet nagekeken, dus niet dat het veilig is; ook een lege lijst bij past_niet_bij is geen garantie. Wijs de gebruiker bij een allergie op het etiket.'', ''eettijd'', coalesce('],
  ['''gekookt'', mp.cooked_at is not null) order by d), ''[]'')', '''gekookt'', mp.cooked_at is not null,
        ''ook'', (select coalesce(jsonb_agg(jsonb_build_object(''maaltijd'', x.meal, ''gerecht'', xr.name, ''gerecht_id'', xr.id, ''gemaakt'', x.cooked_at is not null) order by x.meal), ''[]'')
          from meal_plans x left join recipes xr on xr.id = x.recipe_id where x.household_id = hh and x.date = d::date and x.meal <> ''diner'' and not x.skipped)) order by d), ''[]'')'],
  ['''dieet'', r.diet, ''favoriet'', r.favorite,', '''dieet'', r.diet, ''past_niet_bij'', private.recipe_hits(r.id), ''favoriet'', r.favorite,'],
  ['''ingredienten'', (select coalesce(jsonb_agg(jsonb_build_object(''naam'', i.name,', '''past_niet_bij'', private.recipe_hits(v_recipe.id), ''ingredienten'', (select coalesce(jsonb_agg(jsonb_build_object(''naam'', i.name, ''bevat'', (select pa.allergens from products pa where pa.id = i.product_id),'],
  ['    select array_agg(x) into v_bad from (
      select distinct al as x from unnest(coalesce((select allergies || avoid from household_settings where household_id = hh), ''{}'')) al
      where exists (select 1 from recipe_ingredients i where i.recipe_id = v_recipe.id and i.name ilike ''%'' || al || ''%'')) q;', '    v_bad := nullif(private.recipe_hits(v_recipe.id), ''{}'');'],
  ['    select * into v_plan from meal_plans where household_id = hh and date = v_from and meal = ''diner'';', '    if coalesce(nullif(a->>''maaltijd'', ''''), ''diner'') <> ''diner'' then
      if a->>''maaltijd'' not in (''ontbijt'', ''lunch'', ''bakken'', ''overig'') then raise exception ''Maaltijd moet diner, ontbijt, lunch, bakken of overig zijn''; end if;
      if v_name <> ''recept'' then raise exception ''Bij ontbijt, lunch, bakken en overig kies je een gerecht''; end if;
      if exists (select 1 from meal_plans where household_id = hh and date = v_from and meal = a->>''maaltijd'' and recipe_id = v_recipe.id) then raise exception ''Dat staat die dag al gepland''; end if;
      if (select count(*) from meal_plans where household_id = hh and date = v_from) >= 12 then raise exception ''Er staat al veel op deze dag''; end if;
      insert into meal_plans (household_id, date, meal, kind, recipe_id, note, servings)
      values (hh, v_from, a->>''maaltijd'', ''recept'', v_recipe.id, left(a->>''notitie'', 200), case when a->>''maaltijd'' = ''bakken'' then v_recipe.servings end);
      return jsonb_build_object(''datum'', v_from, ''maaltijd'', a->>''maaltijd'', ''gerecht'', v_recipe.name, ''let_op'', case when private.recipe_hits(v_recipe.id) <> ''{}'' then ''Past niet bij: '' || array_to_string(private.recipe_hits(v_recipe.id), '', '') end);
    end if;
    select * into v_plan from meal_plans where household_id = hh and date = v_from and meal = ''diner'';'],
  ['on conflict (household_id, date, meal) do update set', 'on conflict (household_id, date) where meal = ''diner'' do update set cooking_at = null,'],
  ['return jsonb_build_object(''datum'', v_from, ''soort'', v_name, ''gerecht'', v_recipe.name,', 'return jsonb_build_object(''datum'', v_from, ''soort'', v_name, ''gerecht'', v_recipe.name, ''let_op'', case when private.recipe_hits(v_recipe.id) <> ''{}'' then ''Past niet bij: '' || array_to_string(private.recipe_hits(v_recipe.id), '', '') end,'],
  ['''in_huis'', coalesce(b.qty, 0), ''minimum'', p.min_qty, ''eerst_over_datum'', b.exp,', '''bevat'', p.allergens, ''in_huis'', coalesce(b.qty, 0), ''minimum'', p.min_qty, ''eerst_over_datum'', b.exp,']
];
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  foreach r slice 1 in array pairs loop
    if (length(d) - length(replace(d, r[1], ''))) / length(r[1]) <> 1 then raise exception 'mcp_call: niet precies één keer gevonden: %', left(r[1], 60); end if;
    d := replace(d, r[1], r[2]);
  end loop;
  execute d;

  -- Agenda: minuten is bij het eten de duur van het eten, bij koken de bereidingstijd.
  select pg_get_functiondef('public.calendar_feed(text)'::regprocedure) into d;
  if position('least(greatest(coalesce(r.prep_minutes, 30), 10), 240) as mins' in d) = 0 or position('p.hh_name, p.updated_at, p.mins
    from p where p.eaters is null' in d) = 0 then raise exception 'calendar_feed niet gevonden'; end if;
  d := replace(d, 'least(greatest(coalesce(r.prep_minutes, 30), 10), 240) as mins', 'least(greatest(coalesce(r.prep_minutes, 30), 10), 240) as mins, coalesce(s.dinner_minutes, 60) as dur');
  d := replace(d, 'p.hh_name, p.updated_at, p.mins
    from p where p.eaters is null', 'p.hh_name, p.updated_at, p.dur
    from p where p.eaters is null');
  execute d;
end $$;
