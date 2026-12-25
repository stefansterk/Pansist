-- Pansist fase 1: beheer van leden, vertrekken, account verwijderen en gegevens exporteren.

-- Na vertrek: als er geen beheerder meer is, wordt het langst aanwezige lid beheerder;
-- vertrekt het laatste lid, dan verdwijnt het huishouden.
create or replace function private.after_member_left(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where household_id = p_household) then
    delete from households where id = p_household;
  elsif not exists (select 1 from members where household_id = p_household and role = 'beheerder') then
    update members set role = 'beheerder'
      where id = (select id from members where household_id = p_household order by created_at limit 1);
  end if;
end $$;

create or replace function public.leave_household()
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  delete from members where user_id = auth.uid();
  perform private.after_member_left(v_household);
end $$;

create or replace function public.remove_member(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if not exists (select 1 from members where user_id = auth.uid() and role = 'beheerder') then raise exception 'not_admin'; end if;
  delete from members where id = p_member and household_id = v_household and user_id <> auth.uid();
  if not found then raise exception 'member_not_found'; end if;
end $$;

create or replace function public.make_admin(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if not exists (select 1 from members where user_id = auth.uid() and role = 'beheerder') then raise exception 'not_admin'; end if;
  update members set role = 'beheerder' where id = p_member and household_id = v_household;
  if not found then raise exception 'member_not_found'; end if;
  update members set role = 'lid' where user_id = auth.uid();
end $$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare v_household uuid := private.my_household_id();
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  delete from members where user_id = auth.uid();
  if v_household is not null then perform private.after_member_left(v_household); end if;
  update household_create_links set used_by = null where used_by = auth.uid();
  update member_invites set used_by = null where used_by = auth.uid();
  delete from member_invites where created_by = auth.uid() and used_at is null;
  delete from auth.users where id = auth.uid();
end $$;

create or replace function public.export_my_data()
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'geexporteerd_op', now(),
    'account', (select jsonb_build_object('email', email, 'aangemaakt', created_at, 'laatst_ingelogd', last_sign_in_at) from auth.users where id = auth.uid()),
    'huishouden', (select jsonb_build_object('naam', h.name, 'aangemaakt', h.created_at) from households h where h.id = private.my_household_id()),
    'leden', (select coalesce(jsonb_agg(jsonb_build_object('naam', name, 'rol', role, 'lid_sinds', created_at) order by created_at), '[]') from members where household_id = private.my_household_id())
  )
$$;

revoke all on function public.leave_household(), public.remove_member(uuid), public.make_admin(uuid), public.delete_my_account(), public.export_my_data() from public, anon;
grant execute on function public.leave_household(), public.remove_member(uuid), public.make_admin(uuid), public.delete_my_account(), public.export_my_data() to authenticated;
revoke all on function private.after_member_left(uuid) from public, anon, authenticated;
