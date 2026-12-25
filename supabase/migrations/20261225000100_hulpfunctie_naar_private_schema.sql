-- De hulpfunctie hoeft niet via de API bereikbaar te zijn: verplaats naar een eigen schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
alter function public.my_household_id() set schema private;
alter function private.my_household_id() set search_path = public;
create or replace function public.create_member_invite()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; v_household uuid := private.my_household_id();
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  insert into member_invites(household_id, created_by) values (v_household, auth.uid()) returning code into v_code;
  return v_code;
end $$;
