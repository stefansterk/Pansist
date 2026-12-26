-- Sporen van allergenen, sterren per persoon, en vezels en zout per product.

-- ---------- sporen ----------
alter table public.products add column traces text[]
  check (traces is null or traces <@ array['gluten','lactose','noten','pinda','ei','soja','vis','schaaldieren','sesam','selderij','mosterd']);
comment on column public.products.traces is '"Kan sporen bevatten van" volgens het etiket; null = niet bekend, {} = nagekeken en niets genoemd';
alter table public.household_settings add column traces_count boolean not null default false;
comment on column public.household_settings.traces_count is 'Sporen tellen mee als allergie: dezelfde waarschuwing als wanneer het erin zit';

create or replace function private.recipe_hits(p_recipe uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct al), '{}')
  from recipes r join household_settings s on s.household_id = r.household_id
  cross join lateral (select unnest(s.allergies) as al, true as allergy union all select unnest(s.avoid), false) w
  where r.id = p_recipe and trim(al) <> '' and (r.name ilike '%' || al || '%' or exists (
    select 1 from recipe_ingredients i left join products p on p.id = i.product_id
    where i.recipe_id = r.id and (i.name ilike '%' || al || '%'
      or (w.allergy and private.allergen_of(al) = any(p.allergens))
      or (w.allergy and s.traces_count and private.allergen_of(al) = any(p.traces)))))
$$;

do $$
declare d text; r text[]; pairs text[][] := array[
  ['private.mcp_recipe_json(public.recipes)', '''bevat'', (select pa.allergens from products pa where pa.id = i.product_id),', '''bevat'', (select pa.allergens from products pa where pa.id = i.product_id), ''sporen'', (select pa.traces from products pa where pa.id = i.product_id),'],
  ['public.mcp_call(text,text,jsonb)', '''bevat'', p.allergens, ', '''bevat'', p.allergens, ''sporen'', p.traces, '],
  ['public.mcp_call(text,text,jsonb)', 'Wijs de gebruiker bij een allergie op het etiket.''', 'Bij sporen staat waar het sporen van kan bevatten; noem dat altijd bij een allergie. Wijs de gebruiker bij een allergie op het etiket.''']
];
begin
  foreach r slice 1 in array pairs loop
    select pg_get_functiondef(r[1]::regprocedure) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 60); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;

-- ---------- sterren per persoon ----------
alter table public.recipes alter column rating type numeric(2, 1);
comment on column public.recipes.rating is 'Gemiddelde van de sterren per persoon (recipe_ratings). Van voor die tijd: de sterren van het huishouden, tot iemand zelf sterren geeft';

create table public.recipe_ratings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  updated_at timestamptz not null default now(),
  unique (recipe_id, member_id)
);
create index recipe_ratings_household_idx on public.recipe_ratings(household_id);
create index recipe_ratings_member_idx on public.recipe_ratings(member_id);
alter table public.recipe_ratings enable row level security;
create policy "leden lezen" on public.recipe_ratings for select to authenticated using (household_id = any((select private.my_household_ids())::uuid[]));
-- Voor jezelf, of voor iemand zonder account (een kind). Niet voor een ander die zelf kan inloggen.
create policy "eigen sterren toevoegen" on public.recipe_ratings for insert to authenticated with check (household_id = (select private.my_household_id()) and (select private.can_edit())
  and member_id in (select m.id from public.members m where m.household_id = recipe_ratings.household_id and (m.user_id is null or m.user_id = (select auth.uid()))));
create policy "eigen sterren wijzigen" on public.recipe_ratings for update to authenticated using (household_id = (select private.my_household_id()) and (select private.can_edit())
  and member_id in (select m.id from public.members m where m.household_id = recipe_ratings.household_id and (m.user_id is null or m.user_id = (select auth.uid()))));
create policy "eigen sterren weghalen" on public.recipe_ratings for delete to authenticated using (household_id = (select private.my_household_id()) and (select private.can_edit())
  and member_id in (select m.id from public.members m where m.household_id = recipe_ratings.household_id and (m.user_id is null or m.user_id = (select auth.uid()))));
revoke all on public.recipe_ratings from anon, authenticated;
grant select, insert, update, delete on public.recipe_ratings to authenticated;

create or replace function private.rate_recipe() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid uuid := case when tg_op = 'DELETE' then old.recipe_id else new.recipe_id end;
begin
  if tg_op <> 'DELETE' then
    if tg_op = 'UPDATE' and (new.recipe_id <> old.recipe_id or new.member_id <> old.member_id or new.household_id <> old.household_id) then raise exception 'rating_fixed'; end if;
    if not exists (select 1 from recipes where id = new.recipe_id and household_id = new.household_id)
      or not exists (select 1 from members where id = new.member_id and household_id = new.household_id) then raise exception 'recipe_other_household'; end if;
  end if;
  update recipes set rating = (select round(avg(rating), 1) from recipe_ratings where recipe_id = rid) where id = rid;
  return null;
end $$;
revoke all on function private.rate_recipe() from public, anon, authenticated;
create trigger recipe_ratings_average after insert or update or delete on public.recipe_ratings for each row execute function private.rate_recipe();
alter publication supabase_realtime add table public.recipe_ratings;

-- ---------- vezels en zout ----------
alter table public.products add column nutrition jsonb check (nutrition is null or (jsonb_typeof(nutrition) = 'object' and pg_column_size(nutrition) < 500));
comment on column public.products.nutrition is 'Per 100 g of ml: {"fiber": 3.2, "salt": 0.1, "by": "off" of "zelf"}; null = nog niet opgezocht, {} = opgezocht en niets gevonden';
