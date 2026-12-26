-- Laten zien wat de eigen AI heeft veranderd, met ongedaan maken.
-- Elke wijziging via mcp_call bewaart de stand ervoor en erna, 90 dagen lang.
create table public.ai_changes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  member_id uuid references public.members(id) on delete set null,
  app text not null default '' check (char_length(app) <= 60),
  tool text not null check (tool in ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen', 'week_plannen', 'boodschap_toevoegen')),
  target_id uuid not null,
  title text not null check (char_length(title) <= 200),
  before jsonb,
  after jsonb,
  created_at timestamptz not null default clock_timestamp(),
  undone_at timestamptz,
  undone_by uuid references public.members(id) on delete set null
);
comment on table public.ai_changes is 'Wat er via de eigen AI is gewijzigd, met de stand ervoor en erna. Alleen mcp_call schrijft hierin; na 90 dagen weg.';
create index ai_changes_household_idx on public.ai_changes(household_id, created_at desc);
create index ai_changes_member_idx on public.ai_changes(member_id);
create index ai_changes_undone_by_idx on public.ai_changes(undone_by);
alter table public.ai_changes enable row level security;
create policy "leden lezen" on public.ai_changes for select to authenticated using (household_id = (select private.my_household_id()));
revoke all on public.ai_changes from anon, authenticated;
grant select on public.ai_changes to authenticated;

-- ---------- de stand van iets ----------

/* Wat gerecht_bijwerken kan veranderen. Koppelingen en gekozen varianten staan apart: die tellen niet mee bij het vergelijken. */
create or replace function private.recipe_state(p_id uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('naam', r.name, 'soort', r.meal_type, 'personen', r.servings, 'minuten', r.prep_minutes, 'stappen', r.steps, 'bron', r.source_url,
    'ingredienten', (select coalesce(jsonb_agg(jsonb_build_object('naam', i.name, 'hoeveelheid', i.qty, 'eenheid', i.unit, 'keuzegroep', i.choice) order by i.sort, i.id), '[]') from recipe_ingredients i where i.recipe_id = r.id),
    'koppelingen', (select coalesce(jsonb_object_agg(x.n, x.product_id), '{}') from (select distinct on (lower(name)) lower(name) n, product_id from recipe_ingredients where recipe_id = r.id and product_id is not null order by lower(name), sort) x),
    'varianten', (select coalesce(jsonb_object_agg(p.id, p.choices), '{}') from meal_plans p where p.recipe_id = r.id and p.choices is not null and p.cooked_at is null and p.date >= current_date - 3))
  from recipes r where r.id = p_id
$$;

create or replace function private.plan_state(p public.meal_plans) returns jsonb
language sql stable set search_path = public as $$
  select to_jsonb(p) - 'household_id' || jsonb_build_object('gerecht', (select name from recipes where id = p.recipe_id)) where p.id is not null
$$;

create or replace function private.log_ai_change(k public.mcp_keys, p_tool text, p_target uuid, p_title text, p_before jsonb, p_after jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if p_before is not distinct from p_after then return; end if; -- er veranderde niets
  delete from ai_changes where household_id = k.household_id and created_at < now() - interval '90 days';
  insert into ai_changes (household_id, member_id, app, tool, target_id, title, before, after)
  values (k.household_id, k.member_id, left(coalesce(k.label, ''), 60), p_tool, p_target, left(p_title, 200), p_before, p_after);
end $$;

-- ---------- ongedaan maken ----------

/* Eén wijziging terugdraaien. Is hetzelfde daarna nog veranderd, dan gebeurt er niets: latere keuzes worden nooit overschreven. */
create or replace function public.undo_ai_change(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  hh uuid := private.my_household_id(); c ai_changes; r recipes; mp meal_plans; b meal_plans; cur jsonb; v_changed text[]; v_later text[]; v_item shopping_items;
begin
  if hh is null then raise exception 'Log eerst in'; end if;
  select * into c from ai_changes where id = p_id and household_id = hh for update;
  if c.id is null then raise exception 'Deze wijziging is niet gevonden.'; end if;
  if c.undone_at is not null then raise exception 'Deze wijziging is al ongedaan gemaakt.'; end if;

  if c.tool in ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen') then
    select * into r from recipes where id = c.target_id and household_id = hh for update;
    if r.id is null then raise exception 'Dit gerecht is definitief gewist en kan niet meer terug.'; end if;
  end if;

  if c.tool = 'gerecht_toevoegen' then
    if r.archived_at is not null then raise exception 'Dit gerecht is al verwijderd.'; end if;
    perform private.mcp_delete_recipe(hh, jsonb_build_object('id', r.id));

  elsif c.tool = 'gerecht_verwijderen' then
    if r.archived_at is null then raise exception 'Dit gerecht staat al terug.'; end if;
    update recipes set archived_at = null where id = r.id;

  elsif c.tool = 'gerecht_bijwerken' then
    if r.archived_at is not null then raise exception '% is intussen verwijderd. Zet het eerst terug.', r.name; end if;
    cur := private.recipe_state(r.id);
    select array_agg(k), array_agg(k) filter (where cur->k is distinct from c.after->k) into v_changed, v_later
      from unnest(array['naam', 'soort', 'personen', 'minuten', 'stappen', 'bron', 'ingredienten']) k where c.before->k is distinct from c.after->k;
    if v_later is not null then
      raise exception '% is daarna nog gewijzigd (%). Maak eerst de latere wijziging ongedaan, of pas het gerecht zelf aan.', r.name,
        replace(replace(replace(array_to_string(v_later, ', '), 'stappen', 'bereiding'), 'ingredienten', 'ingrediënten'), 'minuten', 'tijd');
    end if;
    update recipes set
      name = case when 'naam' = any(v_changed) then c.before->>'naam' else name end,
      meal_type = case when 'soort' = any(v_changed) then c.before->>'soort' else meal_type end,
      servings = case when 'personen' = any(v_changed) then (c.before->>'personen')::int else servings end,
      prep_minutes = case when 'minuten' = any(v_changed) then (c.before->>'minuten')::int else prep_minutes end,
      steps = case when 'stappen' = any(v_changed) then c.before->>'stappen' else steps end,
      source_url = case when 'bron' = any(v_changed) then c.before->>'bron' else source_url end
      where id = r.id;
    if 'ingredienten' = any(v_changed) then
      delete from recipe_ingredients where recipe_id = r.id;
      -- Koppeling: wat er nu bij die naam hoort, anders die van toen (als het product nog bestaat), anders op naam.
      insert into recipe_ingredients (household_id, recipe_id, product_id, name, qty, unit, choice, sort)
      select hh, r.id, coalesce(
          (select p.id from products p where p.household_id = hh and p.id = (cur->'koppelingen'->>lower(i.x->>'naam'))::uuid),
          (select p.id from products p where p.household_id = hh and p.id = (c.before->'koppelingen'->>lower(i.x->>'naam'))::uuid),
          (select p.id from products p where p.household_id = hh and lower(p.name) = lower(i.x->>'naam') limit 1)),
        i.x->>'naam', (i.x->>'hoeveelheid')::numeric, i.x->>'eenheid', i.x->>'keuzegroep', i.n - 1
      from jsonb_array_elements(c.before->'ingredienten') with ordinality i(x, n);
      -- Gekozen varianten (kip of tofu) die door de wijziging uit de planning vielen.
      update meal_plans m set choices = v.value
        from jsonb_each(c.before->'varianten') v
        where m.id = v.key::uuid and m.household_id = hh and m.recipe_id = r.id and m.cooked_at is null
          and v.value is distinct from (c.after->'varianten'->v.key)
          and coalesce(m.choices, 'null') is not distinct from coalesce(c.after->'varianten'->v.key, 'null');
    end if;

  elsif c.tool = 'week_plannen' then
    select * into mp from meal_plans where id = c.target_id and household_id = hh for update;
    if mp.id is null then raise exception 'Dit staat al niet meer in de planning.'; end if;
    if mp.cooked_at is not null or mp.cooking_at is not null then raise exception 'Dit is al gekookt, of jullie zijn ermee bezig.'; end if;
    cur := private.plan_state(mp);
    if exists (select 1 from unnest(array['date', 'meal', 'kind', 'recipe_id', 'note', 'choices', 'skipped']) k where cur->k is distinct from c.after->k) then
      raise exception 'Deze dag is daarna nog gewijzigd. Pas hem zelf aan bij Week.';
    end if;
    if c.before is null then
      delete from meal_plans where id = mp.id;
    else
      b := jsonb_populate_record(null::meal_plans, c.before);
      if b.kind = 'recept' and b.recipe_id is not null and not exists (select 1 from recipes where id = b.recipe_id and household_id = hh and archived_at is null) then
        raise exception 'Het vorige gerecht (%) is intussen verwijderd. Zet dat eerst terug.', c.before->>'gerecht';
      end if;
      update meal_plans set kind = b.kind, recipe_id = b.recipe_id, note = b.note, choices = b.choices, skipped = b.skipped, extra_portions = b.extra_portions,
        servings = b.servings, bio = b.bio, used = b.used, leftover_id = (select l.id from leftovers l where l.id = b.leftover_id and l.household_id = hh),
        cooks = array(select x from unnest(b.cooks) x where exists (select 1 from members where id = x and household_id = hh))
        where id = mp.id;
    end if;

  elsif c.tool = 'boodschap_toevoegen' then
    select * into v_item from shopping_items where id = c.target_id and household_id = hh for update;
    if v_item.id is null then raise exception 'Dit staat al niet meer op de lijst.'; end if;
    if v_item.checked_at is not null or v_item.ordered_at is not null then raise exception 'Dit is al gehaald of besteld.'; end if;
    delete from shopping_items where id = v_item.id;
  end if;

  update ai_changes set undone_at = now(), undone_by = (select id from members where user_id = auth.uid() and household_id = hh) where id = c.id;
end $$;

revoke all on function private.recipe_state(uuid), private.plan_state(public.meal_plans), private.log_ai_change(public.mcp_keys, text, uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.undo_ai_change(uuid) from public, anon;
grant execute on function public.undo_ai_change(uuid) to authenticated;

-- ---------- mcp_call: elke wijziging vastleggen ----------
do $$
declare d text; r text[]; pairs text[][] := array[
  ['v_product uuid; v_bad text[]; v_name text;', 'v_product uuid; v_bad text[]; v_name text; v_old jsonb; v_res jsonb;'],
  -- gerecht_toevoegen
  ['    v_bad := nullif(private.recipe_hits(v_recipe.id), ''{}'');', '    perform private.log_ai_change(v_key, p_tool, v_recipe.id, v_recipe.name, null, private.recipe_state(v_recipe.id));
    v_bad := nullif(private.recipe_hits(v_recipe.id), ''{}'');'],
  ['    return private.mcp_update_recipe(hh, a);', '    v_recipe := private.mcp_recipe(hh, a->>''id'');
    v_old := private.recipe_state(v_recipe.id);
    v_res := private.mcp_update_recipe(hh, a);
    perform private.log_ai_change(v_key, p_tool, v_recipe.id, v_recipe.name, v_old, private.recipe_state(v_recipe.id));
    return v_res;'],
  ['    return private.mcp_delete_recipe(hh, a);', '    v_recipe := private.mcp_recipe(hh, a->>''id'');
    v_res := private.mcp_delete_recipe(hh, a);
    perform private.log_ai_change(v_key, p_tool, v_recipe.id, v_recipe.name, jsonb_build_object(''naam'', v_recipe.name), null);
    return v_res;'],
  -- week_plannen: ontbijt, lunch, bakken, overig
  ['case when a->>''maaltijd'' = ''bakken'' then v_recipe.servings end);', 'case when a->>''maaltijd'' = ''bakken'' then v_recipe.servings end)
      returning * into v_plan;
      perform private.log_ai_change(v_key, p_tool, v_plan.id, v_recipe.name, null, private.plan_state(v_plan));'],
  -- week_plannen: avondeten
  ['    if v_plan.cooked_at is not null then raise exception ''Deze dag is al gekookt en afgeboekt''; end if;', '    if v_plan.cooked_at is not null then raise exception ''Deze dag is al gekookt en afgeboekt''; end if;
    v_old := private.plan_state(v_plan);'],
  ['      cooks = ''{}'', updated_at = now();', '      cooks = ''{}'', updated_at = now()
    returning * into v_plan;
    perform private.log_ai_change(v_key, p_tool, v_plan.id, coalesce(v_recipe.name, case v_name when ''restjes'' then ''Restjes'' when ''uit'' then ''Uit eten'' else ''Niet koken'' end), v_old, private.plan_state(v_plan));'],
  -- boodschap_toevoegen
  ['left(a->>''eenheid'', 20), ''handmatig'', v_member.user_id);', 'left(a->>''eenheid'', 20), ''handmatig'', v_member.user_id)
    returning id into v_id;
    perform private.log_ai_change(v_key, p_tool, v_id, v_name, null, jsonb_build_object(''hoeveelheid'', nullif((a->>''hoeveelheid'')::numeric, 0), ''eenheid'', left(a->>''eenheid'', 20)));']
];
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  foreach r slice 1 in array pairs loop
    if (length(d) - length(replace(d, r[1], ''))) / length(r[1]) <> 1 then raise exception 'mcp_call: niet precies één keer gevonden: %', left(r[1], 80); end if;
    d := replace(d, r[1], r[2]);
  end loop;
  execute d;
end $$;
