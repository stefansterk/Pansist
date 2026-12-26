-- Leden zonder account: iemand eet of kookt mee, maar logt niet in. Later te koppelen via een uitnodiging.
alter table public.members alter column user_id drop not null;

-- Een uitnodiging kan voor een bestaand lid zonder account zijn.
alter table public.member_invites add column if not exists member_id uuid references public.members(id) on delete set null;
create index if not exists member_invites_member_idx on public.member_invites(member_id);

-- Iedereen in het huishouden mag de naam van een lid zonder account aanpassen (rechten per kolom: alleen naam).
create policy "naam van lid zonder account aanpassen" on public.members
  for update to authenticated
  using (user_id is null and household_id = (select private.my_household_id()))
  with check (user_id is null and household_id = (select private.my_household_id()));

create or replace function public.add_member(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id(); v_id uuid;
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'name_invalid'; end if;
  if (select count(*) from members where household_id = v_household) >= 20 then raise exception 'too_many_members'; end if;
  insert into members(household_id, user_id, name) values (v_household, null, trim(p_name)) returning id into v_id;
  return v_id;
end $$;

-- Uitnodiging die een lid zonder account aan een account koppelt.
create or replace function public.create_member_invite_for(p_member uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; v_household uuid := private.my_household_id();
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  if not exists (select 1 from members where id = p_member and household_id = v_household and user_id is null) then raise exception 'member_not_found'; end if;
  insert into member_invites(household_id, created_by, member_id) values (v_household, auth.uid(), p_member) returning code into v_code;
  return v_code;
end $$;

-- Wat staat er in deze uitnodiging? Alleen voor wie de geldige code heeft en is ingelogd.
create or replace function public.member_invite_info(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v member_invites;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select * into v from member_invites where code = p_code and used_at is null and expires_at > now();
  if not found then raise exception 'invite_invalid'; end if;
  return jsonb_build_object(
    'household', (select name from households where id = v.household_id),
    'member_id', (select id from members where id = v.member_id and user_id is null),
    'open', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at), '[]') from members where household_id = v.household_id and user_id is null)
  );
end $$;

-- Meedoen als nieuw lid (p_member leeg) of als een lid dat er al zonder account stond.
create or replace function public.accept_member_invite_as(p_code text, p_member_name text, p_member uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_household uuid; v_name text := nullif(trim(coalesce(p_member_name, '')), '');
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'already_member'; end if;
  update member_invites set used_at = now(), used_by = auth.uid()
    where code = p_code and used_at is null and expires_at > now()
    returning household_id into v_household;
  if v_household is null then raise exception 'invite_invalid'; end if;
  if p_member is null then
    insert into members(household_id, user_id, name) values (v_household, auth.uid(), v_name);
  else
    update members set user_id = auth.uid(), name = coalesce(v_name, name)
      where id = p_member and household_id = v_household and user_id is null;
    if not found then raise exception 'member_taken'; end if;
  end if;
  return v_household;
end $$;

-- Oudere versie van de app: een uitnodiging voor een bestaand lid koppelt ook dan.
create or replace function public.accept_member_invite(p_code text, p_member_name text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  return public.accept_member_invite_as(p_code, p_member_name,
    (select m.id from member_invites i join members m on m.id = i.member_id where i.code = p_code and m.user_id is null));
end $$;

-- Verwijderen kan nu ook bij leden zonder account; beheerder worden kan alleen met een account.
create or replace function public.remove_member(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if not exists (select 1 from members where user_id = auth.uid() and role = 'beheerder') then raise exception 'not_admin'; end if;
  delete from members where id = p_member and household_id = v_household and user_id is distinct from auth.uid();
  if not found then raise exception 'member_not_found'; end if;
end $$;

create or replace function public.make_admin(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if not exists (select 1 from members where user_id = auth.uid() and role = 'beheerder') then raise exception 'not_admin'; end if;
  update members set role = 'beheerder' where id = p_member and household_id = v_household and user_id is not null;
  if not found then raise exception 'member_not_found'; end if;
  update members set role = 'lid' where user_id = auth.uid() and id <> p_member;
end $$;

-- Zonder iemand met een account kan niemand er nog bij: dan verdwijnt het huishouden.
create or replace function private.after_member_left(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where household_id = p_household and user_id is not null) then
    delete from households where id = p_household;
  elsif not exists (select 1 from members where household_id = p_household and role = 'beheerder') then
    update members set role = 'beheerder'
      where id = (select id from members where household_id = p_household and user_id is not null order by created_at limit 1);
  end if;
end $$;

revoke all on function public.add_member(text), public.create_member_invite_for(uuid), public.member_invite_info(text), public.accept_member_invite_as(text, text, uuid) from public, anon;
grant execute on function public.add_member(text), public.create_member_invite_for(uuid), public.member_invite_info(text), public.accept_member_invite_as(text, text, uuid) to authenticated;

-- Instellingen uit de testversie: hoeveel dagen vooruit de lijst kijkt, prijs vragen bij afvinken, en een kok kiezen bij Week vullen.
alter table public.household_settings
  add column if not exists horizon_days int not null default 7 check (horizon_days between 1 and 14),
  add column if not exists price_on_check boolean not null default false,
  add column if not exists auto_cook boolean not null default true;

-- Allergenen per product; leeg (null) = niet bekend, {} = nagekeken en geen van deze.
alter table public.products add column if not exists allergens text[]
  check (allergens is null or allergens <@ array['gluten','lactose','noten','pinda','ei','soja','vis','schaaldieren','sesam','selderij','mosterd']);

-- Wie haalt de boodschappen bij deze winkel? Wordt gewist als de ronde klaar is.
alter table public.stores add column if not exists shoppers uuid[] not null default '{}';

-- Wat een recept oplevert, zoals 1 taart of 12 koekjes.
alter table public.recipes add column if not exists yield_label text check (char_length(yield_label) <= 40);
