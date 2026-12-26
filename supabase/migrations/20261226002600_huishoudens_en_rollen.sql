-- Lid zijn van meerdere huishoudens, de rol "alleen lijst", en uitnodigingen bekijken en intrekken.

-- ---------- meerdere huishoudens per account ----------
alter table public.members drop constraint members_user_id_key;
alter table public.members add constraint members_household_user_key unique (household_id, user_id);
create index members_user_idx on public.members(user_id);

-- Beheerder en lid mogen alles in het huishouden; 'lijst' mag alleen boodschappen doen (oppas, buurvrouw).
alter table public.members drop constraint members_role_check;
alter table public.members add constraint members_role_check check (role in ('beheerder', 'lid', 'lijst'));

/* Het huishouden waar dit verzoek over gaat. De app stuurt het mee (x-household); zonder dat geldt het oudste.
   Hoor je niet bij het gevraagde huishouden, dan krijg je niets: nooit stilletjes een ander huishouden. */
create or replace function private.my_household_id() returns uuid
language sql stable security definer set search_path = public as $$
  with w as (select nullif(nullif(current_setting('request.headers', true), '')::json->>'x-household', '') h)
  select m.household_id from members m, w
    where m.user_id = auth.uid() and (w.h is null or m.household_id::text = w.h)
    order by m.created_at, m.id limit 1
$$;

/* Voor lezen. Live meldingen (Realtime) hebben geen verzoek met een huishouden erin; daar gelden al je huishoudens,
   en de app luistert per huishouden met een filter. */
create or replace function private.my_household_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select case when nullif(current_setting('request.headers', true), '') is null
    then array(select household_id from members where user_id = auth.uid())
    else array_remove(array[private.my_household_id()], null) end
$$;

/* Mag deze gebruiker hier meer dan boodschappen doen? */
create or replace function private.can_edit() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and household_id = private.my_household_id() and role in ('beheerder', 'lid'))
$$;

/* Het huishouden, of een fout als je er niets mag wijzigen. */
create or replace function private.need_edit() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare hh uuid := private.my_household_id();
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if not private.can_edit() then raise exception 'only_list'; end if;
  return hh;
end $$;

create or replace function private.need_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare hh uuid := private.my_household_id();
begin
  if not exists (select 1 from members where user_id = auth.uid() and household_id = hh and role = 'beheerder') then raise exception 'not_admin'; end if;
  return hh;
end $$;

revoke all on function private.my_household_ids(), private.can_edit(), private.need_edit(), private.need_admin() from public, anon;
grant execute on function private.my_household_ids(), private.can_edit() to authenticated;

-- Lezen: tabellen met live meldingen via my_household_ids.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual like '%my_household_id()%'
      and tablename in ('stores', 'products', 'pantry_batches', 'recipes', 'recipe_ingredients', 'meal_plans', 'shopping_items', 'household_settings', 'product_prices', 'leftovers', 'shopping_trips') loop
    execute format('alter policy %I on public.%I using (household_id = any((select private.my_household_ids())::uuid[]))', p.policyname, p.tablename);
  end loop;
end $$;

-- "Alleen lijst" wijzigt niets, behalve de lijst, de winkelronde en (door afvinken) de voorraad.
do $$
declare t text;
begin
  foreach t in array array['household_settings', 'leftovers', 'meal_plans', 'product_prices', 'products', 'recipe_ingredients', 'recipes', 'stores', 'waste_log', 'off_contributions', 'calendar_tokens'] loop
    execute format('create policy "alleen lijst voegt niets toe" on public.%I as restrictive for insert to authenticated with check ((select private.can_edit()))', t);
    execute format('create policy "alleen lijst wijzigt niets" on public.%I as restrictive for update to authenticated using ((select private.can_edit()))', t);
    if t <> 'calendar_tokens' then
      execute format('create policy "alleen lijst verwijdert niets" on public.%I as restrictive for delete to authenticated using ((select private.can_edit()))', t);
    end if;
  end loop;
end $$;
create policy "niet voor alleen lijst" on public.ai_changes as restrictive for select to authenticated using ((select private.can_edit()));

alter policy "eigen naam aanpassen" on public.members
  using (user_id = (select auth.uid()) and household_id = (select private.my_household_id()))
  with check (user_id = (select auth.uid()) and household_id = (select private.my_household_id()));
alter policy "naam van lid zonder account aanpassen" on public.members
  using (user_id is null and household_id = (select private.my_household_id()) and (select private.can_edit()))
  with check (user_id is null and household_id = (select private.my_household_id()));
alter policy "beheerder past huishouden aan" on public.households
  using (id = (select private.my_household_id()) and exists (select 1 from public.members m where m.user_id = (select auth.uid()) and m.household_id = households.id and m.role = 'beheerder'));
alter policy "eigen sleutels lezen" on public.mcp_keys using (member_id in (select m.id from public.members m where m.user_id = (select auth.uid())));
alter policy "eigen sleutels intrekken" on public.mcp_keys using (member_id in (select m.id from public.members m where m.user_id = (select auth.uid())));

/* Jouw huishoudens, om tussen te wisselen. */
create or replace function public.my_households() returns table(id uuid, name text, role text, member_id uuid, member_name text)
language sql stable security definer set search_path = public as $$
  select h.id, h.name, m.role, m.id, m.name from members m join households h on h.id = m.household_id where m.user_id = auth.uid() order by m.created_at, m.id
$$;

-- ---------- aanmaken en meedoen ----------
create or replace function private.check_can_join(p_household uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from members where user_id = auth.uid() and household_id = p_household) then raise exception 'already_member'; end if;
  if (select count(*) from members where user_id = auth.uid()) >= 5 then raise exception 'too_many_households'; end if;
end $$;

create or replace function public.create_household(p_code text, p_household_name text, p_member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_household uuid;
begin
  perform private.check_can_join(null);
  update household_create_links set used_at = now(), used_by = auth.uid()
    where code = p_code and used_at is null and expires_at > now();
  if not found then raise exception 'invite_invalid'; end if;
  insert into households(name) values (trim(p_household_name)) returning id into v_household;
  insert into members(household_id, user_id, name, role) values (v_household, auth.uid(), trim(p_member_name), 'beheerder');
  return v_household;
end $$;

alter table public.member_invites add column role text not null default 'lid' check (role in ('lid', 'lijst'));

drop function public.create_member_invite();
create or replace function public.create_member_invite(p_role text default 'lid') returns text
language plpgsql security definer set search_path = public as $$
declare v_code text; hh uuid := private.need_edit();
begin
  insert into member_invites(household_id, created_by, role) values (hh, auth.uid(), coalesce(p_role, 'lid')) returning code into v_code;
  return v_code;
end $$;

create or replace function public.create_member_invite_for(p_member uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text; hh uuid := private.need_edit();
begin
  if not exists (select 1 from members where id = p_member and household_id = hh and user_id is null) then raise exception 'member_not_found'; end if;
  insert into member_invites(household_id, created_by, member_id) values (hh, auth.uid(), p_member) returning code into v_code;
  return v_code;
end $$;

create or replace function public.member_invite_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v member_invites;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select * into v from member_invites where code = p_code and used_at is null and expires_at > now();
  if not found then raise exception 'invite_invalid'; end if;
  return jsonb_build_object(
    'household', (select name from households where id = v.household_id),
    'role', v.role,
    'already', exists (select 1 from members where household_id = v.household_id and user_id = auth.uid()),
    'member_id', (select id from members where id = v.member_id and user_id is null),
    'open', case when v.role = 'lijst' then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at), '[]') from members where household_id = v.household_id and user_id is null) end
  );
end $$;

create or replace function public.accept_member_invite_as(p_code text, p_member_name text, p_member uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v member_invites; v_name text := nullif(trim(coalesce(p_member_name, '')), '');
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select * into v from member_invites where code = p_code and used_at is null and expires_at > now() for update;
  if v.code is null then raise exception 'invite_invalid'; end if;
  perform private.check_can_join(v.household_id);
  update member_invites set used_at = now(), used_by = auth.uid() where code = v.code;
  if p_member is null then
    insert into members(household_id, user_id, name, role, auto_pick) values (v.household_id, auth.uid(), v_name, v.role, v.role <> 'lijst');
  else
    if v.role = 'lijst' then raise exception 'member_taken'; end if;
    update members set user_id = auth.uid(), name = coalesce(v_name, name)
      where id = p_member and household_id = v.household_id and user_id is null;
    if not found then raise exception 'member_taken'; end if;
  end if;
  return v.household_id;
end $$;

/* Openstaande uitnodigingen van dit huishouden. */
create or replace function public.open_invites() returns table(code text, role text, for_member text, by_member text, created_at timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare hh uuid := private.need_edit();
begin
  return query select i.code, i.role, f.name, (select b.name from members b where b.user_id = i.created_by and b.household_id = hh), i.created_at, i.expires_at
    from member_invites i left join members f on f.id = i.member_id
    where i.household_id = hh and i.used_at is null and i.expires_at > now() order by i.created_at desc;
end $$;

create or replace function public.revoke_member_invite(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit();
begin
  delete from member_invites where code = p_code and household_id = hh and used_at is null;
  if not found then raise exception 'invite_invalid'; end if;
end $$;

-- ---------- leden beheren ----------
create or replace function public.set_member_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_admin();
begin
  if p_role not in ('lid', 'lijst') then raise exception 'role_invalid'; end if;
  update members set role = p_role, auto_pick = case when p_role = 'lijst' then false else auto_pick end
    where id = p_member and household_id = hh and user_id is not null and role <> 'beheerder';
  if not found then raise exception 'member_not_found'; end if;
end $$;

create or replace function public.make_admin(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_admin();
begin
  update members set role = 'beheerder' where id = p_member and household_id = hh and user_id is not null and role <> 'lijst';
  if not found then raise exception 'member_not_found'; end if;
  update members set role = 'lid' where user_id = auth.uid() and household_id = hh and id <> p_member;
end $$;

create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_admin();
begin
  delete from members where id = p_member and household_id = hh and user_id is distinct from auth.uid();
  if not found then raise exception 'member_not_found'; end if;
end $$;

create or replace function public.add_member(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); v_id uuid;
begin
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'name_invalid'; end if;
  if (select count(*) from members where household_id = hh) >= 20 then raise exception 'too_many_members'; end if;
  insert into members(household_id, user_id, name, auto_pick) values (hh, null, trim(p_name), false) returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_auto_pick(p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit();
begin
  update members set auto_pick = coalesce(p_on, false) where id = p_member and household_id = hh and role <> 'lijst';
  if not found then raise exception 'member_not_found'; end if;
end $$;

-- Wie alleen boodschappen doet, telt niet mee als laatste bewoner en wordt geen beheerder.
create or replace function private.after_member_left(p_household uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where household_id = p_household and user_id is not null and role <> 'lijst') then
    delete from households where id = p_household;
  elsif not exists (select 1 from members where household_id = p_household and role = 'beheerder') then
    update members set role = 'beheerder'
      where id = (select id from members where household_id = p_household and user_id is not null and role <> 'lijst' order by created_at limit 1);
  end if;
end $$;

create or replace function public.leave_household() returns void
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id();
begin
  if hh is null then raise exception 'not_a_member'; end if;
  delete from members where user_id = auth.uid() and household_id = hh;
  perform private.after_member_left(hh);
end $$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare v uuid[] := array(select household_id from members where user_id = auth.uid()); hh uuid;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  delete from members where user_id = auth.uid();
  foreach hh in array v loop perform private.after_member_left(hh); end loop;
  update household_create_links set used_by = null where used_by = auth.uid();
  update member_invites set used_by = null where used_by = auth.uid();
  delete from member_invites where created_by = auth.uid() and used_at is null;
  delete from auth.users where id = auth.uid();
end $$;

create or replace function public.export_my_data() returns jsonb
language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'geexporteerd_op', now(),
    'account', (select jsonb_build_object('email', email, 'aangemaakt', created_at, 'laatst_ingelogd', last_sign_in_at) from auth.users where id = auth.uid()),
    'huishoudens', (select coalesce(jsonb_agg(jsonb_build_object('naam', h.name, 'aangemaakt', h.created_at, 'jouw_naam', me.name, 'jouw_rol', me.role,
        'leden', (select coalesce(jsonb_agg(jsonb_build_object('naam', name, 'rol', role, 'lid_sinds', created_at) order by created_at), '[]') from members where household_id = h.id)) order by me.created_at), '[]')
      from members me join households h on h.id = me.household_id where me.user_id = auth.uid()))
$$;

create or replace function public.create_mcp_key(p_label text) returns text
language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_member members; v_key text; v_count int;
begin
  select * into v_member from members where user_id = auth.uid() and household_id = hh;
  if v_member.id is null then raise exception 'Je hoort nog niet bij een huishouden'; end if;
  perform private.need_edit();
  select count(*) into v_count from mcp_keys where member_id = v_member.id;
  if v_count >= 5 then raise exception 'Je hebt al 5 sleutels. Trek er eerst een in.'; end if;
  v_key := 'pansist_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into mcp_keys (household_id, member_id, label, key_hash, hint)
  values (hh, v_member.id, left(coalesce(nullif(trim(p_label), ''), 'Mijn AI'), 40),
          encode(extensions.digest(v_key, 'sha256'), 'hex'), right(v_key, 4));
  return v_key;
end $$;

-- Bestaande functies die alleen een extra controle nodig hebben.
do $$
declare d text; r text[]; pairs text[][] := array[
  ['public.move_meals(jsonb)', 'if hh is null then raise exception ''Niet ingelogd''; end if;', 'if hh is null then raise exception ''Niet ingelogd''; end if;
  perform private.need_edit();'],
  ['public.undo_ai_change(uuid)', 'if hh is null then raise exception ''Log eerst in''; end if;', 'if hh is null then raise exception ''Log eerst in''; end if;
  perform private.need_edit();'],
  ['public.mcp_call(text,text,jsonb)', 'then raise exception ''Deze sleutel hoort niet meer bij een huishouden''; end if;', 'then raise exception ''Deze sleutel hoort niet meer bij een huishouden''; end if;
  if v_member.role = ''lijst'' then raise exception ''Met de rol alleen lijst kun je geen AI koppelen''; end if;'],
  ['public.mcp_call(text,text,jsonb)', '''leden'', (select coalesce(jsonb_agg(name order by created_at), ''[]'') from members where household_id = hh)', '''leden'', (select coalesce(jsonb_agg(name order by created_at), ''[]'') from members where household_id = hh and role <> ''lijst'')'],
  ['public.calendar_feed(text)', 'on m.id = t.member_id where t.token = p_token', 'on m.id = t.member_id and m.role <> ''lijst'' where t.token = p_token']
];
begin
  foreach r slice 1 in array pairs loop
    select pg_get_functiondef(r[1]::regprocedure) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 60); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;

revoke all on function private.check_can_join(uuid) from public, anon, authenticated;
revoke all on function public.my_households(), public.create_member_invite(text), public.open_invites(), public.revoke_member_invite(text), public.set_member_role(uuid, text) from public, anon;
grant execute on function public.my_households(), public.create_member_invite(text), public.open_invites(), public.revoke_member_invite(text), public.set_member_role(uuid, text) to authenticated;
