-- 1. Zelfde regels als in de app om een allergie of "eten we niet" in een naam te herkennen:
--    prei is geen ei, fruit is geen ui, en "glutenvrij" gaat juist over wat er niet in zit.
create or replace function private.mentions(p_name text, p_word text) returns boolean
language plpgsql immutable set search_path to ''
as $$
declare n text; w text; esc text;
begin
  w := trim(regexp_replace(normalize(lower(coalesce(p_word, '')), nfd), '[\u0300-\u036f]', '', 'g'));
  n := trim(regexp_replace(normalize(lower(coalesce(p_name, '')), nfd), '[\u0300-\u036f]', '', 'g'));
  if w = '' then return false; end if;
  esc := regexp_replace(w, '([^a-z0-9])', '\\\1', 'g');
  n := regexp_replace(n, esc || '(en)?-?vrije?(?![a-z])|(zonder|geen) (toegevoegde )?' || esc || '\w*', ' ', 'g');
  if length(w) > 3 then return position(w in n) > 0; end if;
  return exists (
    select 1 from regexp_split_to_table(n, '[^a-z0-9]+') t
    where t = w or (
      t !~ '^(preien?|prei\w*|\w*bei(en|tjes)?|\w*brei|\w*wei|allerlei|eigen\w*|eiken\w*|uit(?!je)\w*|slag\w*|hamburger\w*)$'
      and (starts_with(t, w) or t ~ (esc || '(en|eren|tje|tjes)?$'))));
end $$;
revoke all on function private.mentions(text, text) from public, anon, authenticated;

create or replace function private.recipe_hits(p_recipe uuid) returns text[]
language sql stable security definer set search_path to 'public'
as $$
  select coalesce(array_agg(distinct al), '{}')
  from recipes r join household_settings s on s.household_id = r.household_id
  cross join lateral (select unnest(s.allergies) as al, true as allergy union all select unnest(s.avoid), false) w
  where r.id = p_recipe and trim(al) <> '' and (private.mentions(r.name, al) or exists (
    select 1 from recipe_ingredients i left join products p on p.id = i.product_id
    where i.recipe_id = r.id and (private.mentions(i.name, al) or private.mentions(p.name, al)
      or (w.allergy and private.allergen_of(al) = any(p.allergens))
      or (w.allergy and s.traces_count and private.allergen_of(al) = any(p.traces)))))
$$;

-- 2. De eigen AI ziet ook de overige voorkeuren en welke producten volkoren zijn.
do $$
declare d text; a text; b text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  a := '''vega_dagen_per_week'', coalesce((select veg_target from household_settings where household_id = hh), 2),';
  b := '''biologisch'', p.organic or p.bio_of is not null,';
  if (length(d) - length(replace(d, a, ''))) <> length(a) or (length(d) - length(replace(d, b, ''))) <> length(b) then raise exception 'mcp_call ziet er anders uit'; end if;
  d := replace(d, a, a || '
      ''liever_volkoren'', coalesce((select prefer_wholegrain from household_settings where household_id = hh), false),
      ''doordeweeks_liever_snel'', coalesce((select quick_weekdays from household_settings where household_id = hh), true),');
  d := replace(d, b, b || ' ''volkoren'', coalesce(p.whole_grain, lower(p.name) ~ ''volkoren|zilvervlies''),');
  execute d;
end $$;
