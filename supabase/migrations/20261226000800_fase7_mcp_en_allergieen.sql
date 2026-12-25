-- Fase 7: je eigen AI (Claude, ChatGPT, ...) koppelen via MCP, met een persoonlijke sleutel per lid.
-- Ook: allergieën en dingen die het huishouden niet eet, zodat app én AI daar rekening mee houden.

alter table public.household_settings
  add column allergies text[] not null default '{}' check (cardinality(allergies) <= 30),
  add column avoid text[] not null default '{}' check (cardinality(avoid) <= 30);

create table public.mcp_keys (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  key_hash text not null unique,
  hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index mcp_keys_member_idx on public.mcp_keys(member_id);
alter table public.mcp_keys enable row level security;
create policy "eigen sleutels lezen" on public.mcp_keys for select to authenticated
  using (member_id = (select m.id from public.members m where m.user_id = (select auth.uid())));
create policy "eigen sleutels intrekken" on public.mcp_keys for delete to authenticated
  using (member_id = (select m.id from public.members m where m.user_id = (select auth.uid())));
grant select (id, label, hint, created_at, last_used_at), delete on public.mcp_keys to authenticated;

-- Maakt een sleutel en geeft hem één keer terug; opgeslagen wordt alleen de hash.
create or replace function public.create_mcp_key(p_label text)
returns text language plpgsql security definer set search_path = public as $$
declare v_member members; v_key text; v_count int;
begin
  select * into v_member from members where user_id = auth.uid();
  if v_member.id is null then raise exception 'Je hoort nog niet bij een huishouden'; end if;
  select count(*) into v_count from mcp_keys where member_id = v_member.id;
  if v_count >= 5 then raise exception 'Je hebt al 5 sleutels. Trek er eerst een in.'; end if;
  v_key := 'pansist_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into mcp_keys (household_id, member_id, label, key_hash, hint)
  values (v_member.household_id, v_member.id, left(coalesce(nullif(trim(p_label), ''), 'Mijn AI'), 40),
          encode(extensions.digest(v_key, 'sha256'), 'hex'), right(v_key, 4));
  return v_key;
end $$;
revoke all on function public.create_mcp_key(text) from public, anon;
grant execute on function public.create_mcp_key(text) to authenticated;

-- Alle MCP-tools in één functie: de sleutel bepaalt het huishouden, dus elke query is daartoe beperkt.
create or replace function public.mcp_call(p_key text, p_tool text, p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_key mcp_keys; v_member members; hh uuid; a jsonb := coalesce(p_args, '{}');
  v_from date; v_days int; v_id uuid; v_recipe recipes; v_plan meal_plans; v_ing jsonb; v_n int := 0;
  v_product uuid; v_bad text[]; v_name text;
begin
  if p_key is null or p_key !~ '^pansist_[0-9a-f]{48}$' then raise exception 'Ongeldige sleutel'; end if;
  select * into v_key from mcp_keys where key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if v_key.id is null then raise exception 'Ongeldige of ingetrokken sleutel'; end if;
  select * into v_member from members where id = v_key.member_id;
  hh := v_key.household_id;
  if v_member.id is null or v_member.household_id <> hh then raise exception 'Deze sleutel hoort niet meer bij een huishouden'; end if;
  if v_key.last_used_at is null or v_key.last_used_at < now() - interval '5 minutes' then
    update mcp_keys set last_used_at = now() where id = v_key.id;
  end if;

  if p_tool = 'huishouden' then
    return jsonb_build_object(
      'huishouden', (select name from households where id = hh),
      'jij', v_member.name,
      'vandaag', (now() at time zone 'Europe/Amsterdam')::date,
      'leden', (select coalesce(jsonb_agg(name order by created_at), '[]') from members where household_id = hh),
      'allergieen', coalesce((select allergies from household_settings where household_id = hh), '{}'),
      'eten_we_niet', coalesce((select avoid from household_settings where household_id = hh), '{}'),
      'vega_dagen_per_week', coalesce((select veg_target from household_settings where household_id = hh), 2),
      'niet_herhalen_binnen_dagen', coalesce((select no_repeat_days from household_settings where household_id = hh), 10),
      'eettijd', coalesce((select to_char(dinner_time, 'HH24:MI') from household_settings where household_id = hh), '18:00'));

  elsif p_tool = 'week_bekijken' then
    v_from := coalesce((a->>'van')::date, (now() at time zone 'Europe/Amsterdam')::date);
    v_days := least(greatest(coalesce((a->>'dagen')::int, 7), 1), 31);
    return (select coalesce(jsonb_agg(jsonb_build_object(
        'datum', d::date,
        'soort', mp.kind,
        'gerecht', r.name, 'gerecht_id', r.id,
        'notitie', mp.note,
        'koks', (select coalesce(jsonb_agg(cm.name), '[]') from members cm where cm.id = any(mp.cooks)),
        'gekookt', mp.cooked_at is not null) order by d), '[]')
      from generate_series(v_from, v_from + v_days - 1, interval '1 day') d
      left join meal_plans mp on mp.household_id = hh and mp.date = d::date and mp.meal = 'diner'
      left join recipes r on r.id = mp.recipe_id);

  elsif p_tool = 'gerechten_zoeken' then
    return (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'naam', r.name, 'soort', r.meal_type, 'personen', r.servings, 'minuten', r.prep_minutes,
        'dieet', r.diet, 'favoriet', r.favorite, 'sterren', r.rating,
        'laatst_gegeten', (select max(date) from meal_plans where household_id = hh and recipe_id = r.id and date <= current_date),
        'ingredienten', (select coalesce(jsonb_agg(i.name order by i.sort), '[]') from recipe_ingredients i where i.recipe_id = r.id))
        order by r.favorite desc, r.rating desc nulls last, r.name), '[]')
      from recipes r
      where r.household_id = hh
        and (a->>'zoek' is null or r.name ilike '%' || (a->>'zoek') || '%'
             or exists (select 1 from recipe_ingredients i where i.recipe_id = r.id and i.name ilike '%' || (a->>'zoek') || '%'))
        and (a->>'soort' is null or r.meal_type = a->>'soort'));

  elsif p_tool = 'gerecht_bekijken' then
    select * into v_recipe from recipes where id = (a->>'id')::uuid and household_id = hh;
    if v_recipe.id is null then raise exception 'Gerecht niet gevonden'; end if;
    return jsonb_build_object('id', v_recipe.id, 'naam', v_recipe.name, 'soort', v_recipe.meal_type, 'personen', v_recipe.servings,
      'minuten', v_recipe.prep_minutes, 'dieet', v_recipe.diet, 'stappen', v_recipe.steps, 'bron', v_recipe.source_url,
      'ingredienten', (select coalesce(jsonb_agg(jsonb_build_object('naam', i.name, 'hoeveelheid', i.qty, 'eenheid', i.unit,
          'in_voorraad', i.product_id is not null and exists (select 1 from pantry_batches b where b.product_id = i.product_id)) order by i.sort), '[]')
        from recipe_ingredients i where i.recipe_id = v_recipe.id));

  elsif p_tool = 'gerecht_toevoegen' then
    v_name := trim(a->>'naam');
    if v_name is null or v_name = '' then raise exception 'Geef het gerecht een naam'; end if;
    insert into recipes (household_id, name, servings, prep_minutes, meal_type, steps, source_url, created_by)
    values (hh, left(v_name, 100), least(greatest(coalesce((a->>'personen')::int, 4), 1), 50),
            nullif(least(greatest(coalesce((a->>'minuten')::int, 0), 0), 1440), 0),
            coalesce(nullif(a->>'soort', ''), 'diner'), left(a->>'stappen', 20000),
            case when a->>'bron' ~ '^https?://' then a->>'bron' end, v_member.user_id)
    returning * into v_recipe;
    for v_ing in select * from jsonb_array_elements(coalesce(a->'ingredienten', '[]')) limit 60 loop
      v_name := left(trim(coalesce(v_ing->>'naam', '')), 120);
      continue when v_name = '';
      select id into v_product from products where household_id = hh and lower(name) = lower(v_name) limit 1;
      insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, sort)
      values (hh, v_recipe.id, v_product, v_name, nullif((v_ing->>'hoeveelheid')::numeric, 0), left(v_ing->>'eenheid', 20), v_n);
      v_n := v_n + 1; v_product := null;
    end loop;
    select array_agg(x) into v_bad from (
      select distinct al as x from unnest(coalesce((select allergies || avoid from household_settings where household_id = hh), '{}')) al
      where exists (select 1 from recipe_ingredients i where i.recipe_id = v_recipe.id and i.name ilike '%' || al || '%')) q;
    return jsonb_build_object('id', v_recipe.id, 'naam', v_recipe.name, 'ingredienten', v_n,
      'let_op', case when v_bad is not null then 'Bevat mogelijk: ' || array_to_string(v_bad, ', ') end);

  elsif p_tool = 'week_plannen' then
    v_from := (a->>'datum')::date;
    if v_from is null then raise exception 'Geef een datum (JJJJ-MM-DD)'; end if;
    if v_from < current_date - 1 or v_from > current_date + 60 then raise exception 'Plan binnen de komende 60 dagen'; end if;
    v_name := coalesce(nullif(a->>'soort', ''), case when a ? 'gerecht_id' then 'recept' else null end);
    if v_name is null or v_name not in ('recept', 'restjes', 'uit', 'geen') then raise exception 'Soort moet recept, restjes, uit of geen zijn'; end if;
    if v_name = 'recept' then
      select * into v_recipe from recipes where id = (a->>'gerecht_id')::uuid and household_id = hh;
      if v_recipe.id is null then raise exception 'Gerecht niet gevonden; zoek eerst met gerechten_zoeken'; end if;
    end if;
    select * into v_plan from meal_plans where household_id = hh and date = v_from and meal = 'diner';
    if v_plan.id is not null and not coalesce((a->>'overschrijven')::boolean, false) then
      raise exception 'Op % staat al iets gepland. Zet overschrijven op true om het te vervangen.', v_from;
    end if;
    if v_plan.cooked_at is not null then raise exception 'Deze dag is al gekookt en afgeboekt'; end if;
    insert into meal_plans (household_id, date, meal, kind, recipe_id, note)
    values (hh, v_from, 'diner', v_name, v_recipe.id, left(a->>'notitie', 200))
    on conflict (household_id, date, meal) do update set kind = excluded.kind, recipe_id = excluded.recipe_id, note = excluded.note,
      cooks = '{}', updated_at = now();
    return jsonb_build_object('datum', v_from, 'soort', v_name, 'gerecht', v_recipe.name);

  elsif p_tool = 'voorraad_bekijken' then
    return (select coalesce(jsonb_agg(jsonb_build_object(
        'naam', p.name, 'merk', p.brand, 'categorie', p.category, 'eenheid', p.unit, 'verpakking', p.pack,
        'in_huis', coalesce(b.qty, 0), 'minimum', p.min_qty, 'eerst_over_datum', b.exp,
        'nutriscore', case when p.nutriscore in ('a','b','c','d','e') then upper(p.nutriscore) end)
        order by p.category, p.name), '[]')
      from products p
      left join lateral (select sum(qty) qty, min(expires_on) exp from pantry_batches where product_id = p.id) b on true
      where p.household_id = hh and (not coalesce((a->>'alleen_in_huis')::boolean, false) or coalesce(b.qty, 0) > 0));

  elsif p_tool = 'boodschappenlijst' then
    return jsonb_build_object(
      'op_de_lijst', (select coalesce(jsonb_agg(jsonb_build_object('naam', s.name, 'hoeveelheid', s.qty, 'eenheid', s.unit,
          'winkel', st.name, 'besteld', s.ordered_at is not null) order by s.created_at), '[]')
        from shopping_items s left join stores st on st.id = s.store_id
        where s.household_id = hh and s.checked_at is null),
      'onder_minimum', (select coalesce(jsonb_agg(jsonb_build_object('naam', p.name, 'in_huis', coalesce(b.qty, 0), 'minimum', p.min_qty, 'eenheid', p.unit)), '[]')
        from products p left join lateral (select sum(qty) qty from pantry_batches where product_id = p.id) b on true
        where p.household_id = hh and p.min_qty > 0 and coalesce(b.qty, 0) < p.min_qty),
      'uitleg', 'De app vult de lijst ook automatisch aan met wat nodig is voor de geplande gerechten.');

  elsif p_tool = 'boodschap_toevoegen' then
    v_name := left(trim(coalesce(a->>'naam', '')), 80);
    if v_name = '' then raise exception 'Wat moet er op de lijst?'; end if;
    select count(*) into v_n from shopping_items where household_id = hh and checked_at is null and source = 'handmatig';
    if v_n >= 200 then raise exception 'De lijst is erg lang; vink eerst iets af'; end if;
    select id into v_product from products where household_id = hh and lower(name) = lower(v_name) limit 1;
    insert into shopping_items (household_id, product_id, name, qty, unit, source, added_by)
    values (hh, v_product, v_name, nullif((a->>'hoeveelheid')::numeric, 0), left(a->>'eenheid', 20), 'handmatig', v_member.user_id);
    return jsonb_build_object('toegevoegd', v_name);

  else
    raise exception 'Onbekende tool: %', p_tool;
  end if;
end $$;
revoke all on function public.mcp_call(text, text, jsonb) from public, authenticated;
grant execute on function public.mcp_call(text, text, jsonb) to anon;
