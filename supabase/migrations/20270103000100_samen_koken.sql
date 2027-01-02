-- Samen koken: wat is afgevinkt en welke timers lopen, gelijk op elk toestel in het huishouden.
-- Eén regel per gerecht. items = { "d:2": { "v": "2027-01-03", "at": 1767447600000 }, ... }: elk vinkje en elke timer apart,
-- met het tijdstip van de laatste wijziging. De laatste wint per onderdeel, dus twee mensen wissen elkaars vinkjes niet.
create table public.cook_progress (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  recipe_id uuid not null unique references public.recipes(id) on delete cascade,
  items jsonb not null default '{}' check (jsonb_typeof(items) = 'object' and pg_column_size(items) < 60000),
  updated_at timestamptz not null default now()
);
create index cook_progress_household_idx on public.cook_progress(household_id);
create index cook_progress_updated_idx on public.cook_progress(updated_at);
alter table public.cook_progress enable row level security;
create policy "leden lezen" on public.cook_progress for select to authenticated using (household_id = any((select private.my_household_ids())::uuid[]));
-- Schrijven kan alleen via cook_sync, want dat voegt samen.
revoke all on public.cook_progress from anon, authenticated;
grant select on public.cook_progress to authenticated;
alter publication supabase_realtime add table public.cook_progress;

/* Wat langer dan twee dagen stilstaat, kookt niemand meer. */
create function private.tidy_cooking() returns void
language sql security definer set search_path = public as $$
  delete from cook_progress where id in (select id from cook_progress where updated_at < now() - interval '2 days' for update skip locked)
$$;
revoke all on function private.tidy_cooking() from public, anon, authenticated;

/* Eigen wijzigingen erbij en de stand van het huishouden terug. p_changes = { gerecht: { onderdeel: { v, at } } }.
   Onderdeel x betekent: dit gerecht is klaar of gestopt; alles van daarvoor vervalt. */
create function public.cook_sync(p_changes jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  hh uuid := private.need_edit();
  v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  c record; i record; v_old jsonb; v_new jsonb; v_at bigint;
begin
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or pg_column_size(p_changes) > 60000 then raise exception 'Ongeldige voortgang'; end if;
  perform private.tidy_cooking();
  -- Op volgorde, zodat twee toestellen niet op elkaar blijven wachten.
  for c in select key, value from jsonb_each(p_changes) order by key loop
    -- Een gerecht dat intussen weg is, mag de rest niet tegenhouden.
    continue when jsonb_typeof(c.value) <> 'object' or not exists (select 1 from recipes where id::text = c.key and household_id = hh);
    insert into cook_progress(household_id, recipe_id) values (hh, c.key::uuid) on conflict (recipe_id) do nothing;
    select items into v_old from cook_progress where recipe_id = c.key::uuid for update;
    v_new := v_old;
    for i in select key, value from jsonb_each(c.value) loop
      continue when i.key !~ '^(x|[gdrt]:[0-9a-zA-Z|-]{1,60})$' or jsonb_typeof(i.value->'at') is distinct from 'number' or (i.value->>'at')::numeric not between 0 and 1e14 or pg_column_size(i.value) > 1000;
      -- Loopt een klok ver voor, dan mag die de rest niet dagen blokkeren.
      v_at := least(floor((i.value->>'at')::numeric), v_now + 86400000);
      if v_at > coalesce((v_new->i.key->>'at')::bigint, -1) then
        v_new := v_new || jsonb_build_object(i.key, jsonb_build_object('v', coalesce(i.value->'v', 'null'), 'at', v_at));
      end if;
    end loop;
    if v_new ? 'x' then
      select jsonb_object_agg(key, value) into v_new from jsonb_each(v_new) where key = 'x' or (value->>'at')::bigint > (v_new->'x'->>'at')::bigint;
    end if;
    if v_new <> v_old and pg_column_size(v_new) < 60000 then
      update cook_progress set items = v_new, updated_at = now() where recipe_id = c.key::uuid;
    end if;
  end loop;
  return jsonb_build_object('now', v_now, 'rows', (select coalesce(jsonb_object_agg(recipe_id, items), '{}') from cook_progress where household_id = hh));
end $$;
revoke all on function public.cook_sync(jsonb) from public, anon;
grant execute on function public.cook_sync(jsonb) to authenticated;

-- Elke nacht opruimen, ook als niemand kookt. Lokaal bij de tests bestaat pg_cron niet.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kookvoortgang-opruimen', '23 2 * * *', 'select private.tidy_cooking()');
  end if;
end $$;
