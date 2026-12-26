-- Varianten per gerecht: ingredienten met dezelfde keuzegroep zijn alternatieven (kip of tofu).
alter table public.recipe_ingredients add column choice text check (char_length(choice) between 1 and 40);
comment on column public.recipe_ingredients.choice is 'Keuzegroep: ingredienten met dezelfde waarde zijn alternatieven (kip of tofu); leeg = altijd nodig';
alter table public.meal_plans add column choices jsonb check (choices is null or (jsonb_typeof(choices) = 'object' and pg_column_size(choices) < 2000));
comment on column public.meal_plans.choices is 'Gekozen variant per keuzegroep: {keuzegroep: naam van het ingredient}; leeg = eerste optie';

do $$
declare d text; n int := 0;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  if position('''notitie'', mp.note,' in d) > 0 then n := n + 1; end if;
  d := replace(d, '''notitie'', mp.note,', '''notitie'', mp.note, ''varianten'', mp.choices,');
  if position('jsonb_build_object(''naam'', i.name, ''hoeveelheid'', i.qty,' in d) > 0 then n := n + 1; end if;
  d := replace(d, 'jsonb_build_object(''naam'', i.name, ''hoeveelheid'', i.qty,', 'jsonb_build_object(''naam'', i.name, ''keuzegroep'', i.choice, ''hoeveelheid'', i.qty,');
  if position('product_id, name, qty, unit, sort)' in d) > 0 then n := n + 1; end if;
  d := replace(d, 'product_id, name, qty, unit, sort)', 'product_id, name, qty, unit, sort, choice)');
  if position('left(v_ing->>''eenheid'', 20), v_n);' in d) > 0 then n := n + 1; end if;
  d := replace(d, 'left(v_ing->>''eenheid'', 20), v_n);', 'left(v_ing->>''eenheid'', 20), v_n, nullif(left(trim(v_ing->>''keuzegroep''), 40), ''''));');
  if position('(household_id, date, meal, kind, recipe_id, note)' in d) > 0 then n := n + 1; end if;
  d := replace(d, '(household_id, date, meal, kind, recipe_id, note)', '(household_id, date, meal, kind, recipe_id, note, choices)');
  if position('v_recipe.id, left(a->>''notitie'', 200))' in d) > 0 then n := n + 1; end if;
  d := replace(d, 'v_recipe.id, left(a->>''notitie'', 200))', 'v_recipe.id, left(a->>''notitie'', 200), case when v_name = ''recept'' and jsonb_typeof(a->''varianten'') = ''object'' then (select jsonb_object_agg(e.key, i.name) from jsonb_each_text(a->''varianten'') e join recipe_ingredients i on i.recipe_id = v_recipe.id and i.choice = e.key and lower(i.name) = lower(e.value)) end)');
  if position('note = excluded.note,' in d) > 0 then n := n + 1; end if;
  d := replace(d, 'note = excluded.note,', 'note = excluded.note, choices = excluded.choices,');
  if position('''soort'', v_name, ''gerecht'', v_recipe.name);' in d) > 0 then n := n + 1; end if;
  d := replace(d, '''soort'', v_name, ''gerecht'', v_recipe.name);', '''soort'', v_name, ''gerecht'', v_recipe.name, ''varianten'', (select choices from meal_plans where household_id = hh and date = v_from and meal = ''diner''));');
  if n <> 8 then raise exception 'mcp_call: % van 8 stukken gevonden', n; end if;
  execute d;

  select pg_get_functiondef('public.calendar_feed(text)'::regprocedure) into d;
  if position('mp.kind, r.name, mp.note' in d) = 0 then raise exception 'calendar_feed niet gevonden'; end if;
  d := replace(d, 'mp.kind, r.name, mp.note', 'mp.kind, r.name || coalesce('' ('' || (select string_agg(e.value, '', '' order by e.key) from jsonb_each_text(mp.choices) e) || '')'', ''''), mp.note');
  execute d;
end $$;
