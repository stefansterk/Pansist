-- Pansist fase 3: instellingen voor slim plannen en persoonlijke agenda-links.
create table public.household_settings (
  household_id uuid primary key references public.households(id) on delete cascade,
  veg_target int not null default 2 check (veg_target between 0 and 7),
  no_repeat_days int not null default 10 check (no_repeat_days between 0 and 60),
  dinner_time time not null default '18:00',
  quick_weekdays boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.household_settings enable row level security;
create policy "leden lezen" on public.household_settings for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.household_settings for insert to authenticated with check (household_id = (select private.my_household_id()));
create policy "leden wijzigen" on public.household_settings for update to authenticated using (household_id = (select private.my_household_id())) with check (household_id = (select private.my_household_id()));
grant select, insert, update on public.household_settings to authenticated;

create table public.calendar_tokens (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.members(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.calendar_tokens enable row level security;
create policy "eigen agenda-link lezen" on public.calendar_tokens for select to authenticated
  using (member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "eigen agenda-link maken" on public.calendar_tokens for insert to authenticated
  with check (member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "eigen agenda-link intrekken" on public.calendar_tokens for delete to authenticated
  using (member_id in (select id from public.members where user_id = (select auth.uid())));
grant select, insert, delete on public.calendar_tokens to authenticated;

-- Agenda-apps kunnen niet inloggen: de feed werkt alleen met het geheime token (192 bits).
create or replace function public.calendar_feed(p_token text)
returns table (id uuid, date date, kind text, recipe text, note text, cooks text, guests int, dinner_time time, household text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_member uuid; v_household uuid;
begin
  select m.id, m.household_id into v_member, v_household
  from calendar_tokens t join members m on m.id = t.member_id where t.token = p_token;
  if v_member is null then return; end if;
  update calendar_tokens set last_used_at = now() where token = p_token;
  return query
    select mp.id, mp.date, mp.kind, r.name, mp.note,
      (select string_agg(cm.name, ', ') from members cm where cm.id = any(mp.cooks)),
      mp.guests, coalesce(s.dinner_time, '18:00'::time), h.name, mp.updated_at
    from meal_plans mp
    join households h on h.id = mp.household_id
    left join recipes r on r.id = mp.recipe_id
    left join household_settings s on s.household_id = mp.household_id
    where mp.household_id = v_household and mp.meal = 'diner' and mp.kind <> 'geen'
      and mp.date between current_date - 14 and current_date + 60
      and (mp.eaters is null or v_member = any(mp.eaters));
end $$;
revoke all on function public.calendar_feed(text) from public, authenticated;
grant execute on function public.calendar_feed(text) to anon;
alter publication supabase_realtime add table public.household_settings;
