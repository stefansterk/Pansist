-- Meer soorten producten, groepen bij gerechten, en avondeten met gangen.

-- 1. Soorten producten. "Conserven, olie & sauzen" was te vol; verzorging los van huishouden.
alter table public.products drop constraint products_category_check;
alter table public.products add constraint products_category_check check (category in
  ('groente', 'brood', 'beleg', 'vlees', 'zuivel', 'droog', 'kruiden', 'conserven', 'sauzen', 'diepvries', 'drinken', 'snoep', 'huishouden', 'verzorging', 'overig'));
alter table public.stores drop constraint stores_delivers_check;
alter table public.stores add constraint stores_delivers_check check (delivers is null or delivers <@ array
  ['groente', 'brood', 'beleg', 'vlees', 'zuivel', 'droog', 'kruiden', 'conserven', 'sauzen', 'diepvries', 'drinken', 'snoep', 'huishouden', 'verzorging', 'overig']);
-- Een bezorgwinkel die een soort bracht, brengt ook wat daar nu van is afgesplitst. Producten zelf verandert deze stap niet.
update public.stores set delivers = (
  select array_agg(distinct x) from unnest(delivers
    || case when 'conserven' = any(delivers) then array['sauzen', 'beleg'] else '{}' end
    || case when 'droog' = any(delivers) then array['kruiden'] else '{}' end
    || case when 'huishouden' = any(delivers) then array['verzorging'] else '{}' end) x)
where delivers is not null and delivers && array['conserven', 'droog', 'huishouden'];

-- 2. Groepen: een gerecht kan er meer hebben. Leeg (null) = de app leidt het af uit de naam.
alter table public.recipes add column groups text[] check (groups is null or groups <@ array['soep', 'salade', 'oven', 'stamppot', 'pan', 'bbq']);
comment on column public.recipes.groups is 'Groepen zoals soep of ovengerecht; null = automatisch, leeg = bewust geen';

-- 3. Gangen bij het avondeten, en dezelfde soorten bij gerechten.
alter table public.recipes drop constraint recipes_meal_type_check;
alter table public.recipes add constraint recipes_meal_type_check check (meal_type in ('diner', 'voorgerecht', 'bijgerecht', 'toetje', 'lunch', 'ontbijt', 'bakken', 'overig'));
alter table public.meal_plans drop constraint meal_plans_meal_check;
alter table public.meal_plans add constraint meal_plans_meal_check check (meal in ('ontbijt', 'lunch', 'diner', 'voorgerecht', 'bijgerecht', 'toetje', 'bakken', 'overig'));

-- 4. Verplaatsen: nu ook gangen, lunch, ontbijt en bakken. Alleen avondeten is er één per dag.
create or replace function public.move_meals(p_moves jsonb)
returns setof public.meal_plans language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_ids uuid[]; v_n int;
begin
  if hh is null then raise exception 'Niet ingelogd'; end if;
  perform private.need_edit();
  if jsonb_typeof(p_moves) <> 'object' then raise exception 'Ongeldige verplaatsing'; end if;
  select array_agg(key::uuid), count(*) into v_ids, v_n from jsonb_each_text(p_moves);
  if v_n is null or v_n = 0 or v_n > 120 then raise exception 'Ongeldige verplaatsing'; end if;
  perform 1 from meal_plans where id = any(v_ids) and household_id = hh for update;
  if (select count(*) from meal_plans where id = any(v_ids) and household_id = hh) <> v_n then raise exception 'Deze planning is intussen veranderd. Probeer het opnieuw.'; end if;
  if exists (select 1 from meal_plans where id = any(v_ids) and (cooked_at is not null or skipped)) then raise exception 'Een gekookt gerecht kun je niet verplaatsen'; end if;
  if exists (select 1 from jsonb_each_text(p_moves) where value::date < current_date - 1 or value::date > current_date + 90) then raise exception 'Ongeldige dag'; end if;
  if exists (select 1 from jsonb_each_text(p_moves) m join meal_plans mp on mp.id = m.key::uuid where mp.meal = 'diner' group by m.value::date having count(*) > 1) then raise exception 'Ongeldige dag'; end if;
  if exists (select 1 from jsonb_each_text(p_moves) m join meal_plans me on me.id = m.key::uuid and me.meal = 'diner'
             join meal_plans mp on mp.date = m.value::date and mp.household_id = hh and mp.meal = 'diner'
             where mp.id <> all(v_ids)) then raise exception 'Op die dag staat intussen iets anders. Probeer het opnieuw.'; end if;
  update meal_plans set date = date + 36500 where id = any(v_ids);
  return query update meal_plans mp set date = m.value::date from jsonb_each_text(p_moves) m where mp.id = m.key::uuid returning mp.*;
end $$;

-- 5. Eigen AI: kent de nieuwe soorten en gangen ook.
do $$
declare d text; r text[]; f regprocedure; pairs text[][] := array[
  ['public.mcp_call(text,text,jsonb)', 'not in (''ontbijt'', ''lunch'', ''bakken'', ''overig'') then raise exception ''Maaltijd moet diner, ontbijt, lunch, bakken of overig zijn''', 'not in (''ontbijt'', ''lunch'', ''voorgerecht'', ''bijgerecht'', ''toetje'', ''bakken'', ''overig'') then raise exception ''Maaltijd moet diner, voorgerecht, bijgerecht, toetje, ontbijt, lunch, bakken of overig zijn'''],
  ['public.mcp_call(text,text,jsonb)', 'Bij ontbijt, lunch, bakken en overig kies je een gerecht', 'Bij alles naast het avondeten kies je een gerecht'],
  ['private.mcp_update_recipe', 'not in (''diner'', ''lunch'', ''ontbijt'', ''bakken'', ''overig'') then raise exception ''Soort moet diner, lunch, ontbijt, bakken of overig zijn.''', 'not in (''diner'', ''voorgerecht'', ''bijgerecht'', ''toetje'', ''lunch'', ''ontbijt'', ''bakken'', ''overig'') then raise exception ''Soort moet diner, voorgerecht, bijgerecht, toetje, lunch, ontbijt, bakken of overig zijn.''']
];
begin
  foreach r slice 1 in array pairs loop
    f := case when position('(' in r[1]) > 0 then r[1]::regprocedure else (select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = r[1]) end;
    select pg_get_functiondef(f) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 60); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;
