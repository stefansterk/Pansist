-- Kookblok in de agenda van de kok; per persoon aan te zetten, standaard uit.
alter table public.calendar_tokens add column cook_block boolean not null default false;
create policy "eigen agenda-keuze wijzigen" on public.calendar_tokens for update to authenticated
  using (member_id in (select id from public.members where user_id = (select auth.uid())))
  with check (member_id in (select id from public.members where user_id = (select auth.uid())));
grant update (cook_block) on public.calendar_tokens to authenticated;

drop function public.calendar_feed(text);
create function public.calendar_feed(p_token text)
returns table (id uuid, date date, kind text, recipe text, note text, cooks text, guests int, dinner_time time, household text, updated_at timestamptz, minutes int)
language plpgsql security definer set search_path = public as $$
declare v_member uuid; v_household uuid; v_block boolean;
begin
  select m.id, m.household_id, t.cook_block into v_member, v_household, v_block
  from calendar_tokens t join members m on m.id = t.member_id where t.token = p_token;
  if v_member is null then return; end if;
  update calendar_tokens set last_used_at = now() where token = p_token;
  return query
    with p as (
      select mp.*, r.name || coalesce(' (' || (select string_agg(e.value, ', ' order by e.key) from jsonb_each_text(mp.choices) e) || ')', '') as title,
        (select string_agg(cm.name, ', ') from members cm where cm.id = any(mp.cooks)) as cook_names,
        coalesce(s.dinner_time, '18:00'::time) as dt, h.name as hh_name, least(greatest(coalesce(r.prep_minutes, 30), 10), 240) as mins
      from meal_plans mp
      join households h on h.id = mp.household_id
      left join recipes r on r.id = mp.recipe_id
      left join household_settings s on s.household_id = mp.household_id
      where mp.household_id = v_household and mp.meal = 'diner' and mp.kind <> 'geen' and not mp.skipped
        and mp.date between current_date - 14 and current_date + 60
    )
    select p.id, p.date, p.kind, p.title, p.note, p.cook_names, p.guests, p.dt, p.hh_name, p.updated_at, p.mins
    from p where p.eaters is null or v_member = any(p.eaters)
    union all
    select p.id, p.date, 'koken'::text, p.title, p.note, p.cook_names, p.guests, p.dt, p.hh_name, p.updated_at, p.mins
    from p where v_block and p.kind = 'recept' and p.title is not null and v_member = any(p.cooks);
end $$;
revoke all on function public.calendar_feed(text) from public, authenticated;
grant execute on function public.calendar_feed(text) to anon;
