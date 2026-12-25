-- Pansist fase 1: huishoudens, leden en uitnodigingen.
-- Uitvoeren in het eigen Supabase-project van Pansist (SQL Editor of `supabase db push`).

create extension if not exists pgcrypto with schema extensions;

-- Huishoudens
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

-- Leden: één huishouden per account.
create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  role text not null default 'lid' check (role in ('beheerder', 'lid')),
  created_at timestamptz not null default now()
);
create index members_household_idx on public.members(household_id);

-- Aanmaaklinks: alleen de app-beheerder maakt deze aan (via de SQL Editor), één huishouden per link.
create table public.household_create_links (
  code text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  note text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by uuid references auth.users(id)
);

-- Uitnodigingen binnen een huishouden: één keer bruikbaar, 7 dagen geldig.
create table public.member_invites (
  code text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  used_by uuid references auth.users(id)
);

-- Hulpfunctie voor de regels hieronder.
create or replace function public.my_household_id()
returns uuid language sql stable security definer set search_path = public as $$
  select household_id from public.members where user_id = auth.uid()
$$;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.household_create_links enable row level security;
alter table public.member_invites enable row level security;

-- Je ziet alleen je eigen huishouden en de leden daarvan.
create policy "eigen huishouden lezen" on public.households
  for select to authenticated using (id = public.my_household_id());
create policy "beheerder past huishouden aan" on public.households
  for update to authenticated using (id = public.my_household_id()
    and exists (select 1 from public.members m where m.user_id = auth.uid() and m.role = 'beheerder'));
create policy "leden van eigen huishouden lezen" on public.members
  for select to authenticated using (household_id = public.my_household_id());
create policy "eigen naam aanpassen" on public.members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Aanmaaklinks en uitnodigingen zijn alleen via de functies hieronder te gebruiken (geen policies = geen directe toegang).

-- Nieuw huishouden via een aanmaaklink.
create or replace function public.create_household(p_code text, p_household_name text, p_member_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_household uuid;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'already_member'; end if;
  update household_create_links set used_at = now(), used_by = auth.uid()
    where code = p_code and used_at is null and expires_at > now();
  if not found then raise exception 'invite_invalid'; end if;
  insert into households(name) values (trim(p_household_name)) returning id into v_household;
  insert into members(household_id, user_id, name, role) values (v_household, auth.uid(), trim(p_member_name), 'beheerder');
  return v_household;
end $$;

-- Uitnodiging maken (elk lid mag uitnodigen).
create or replace function public.create_member_invite()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; v_household uuid := public.my_household_id();
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  insert into member_invites(household_id, created_by) values (v_household, auth.uid()) returning code into v_code;
  return v_code;
end $$;

-- Uitnodiging gebruiken.
create or replace function public.accept_member_invite(p_code text, p_member_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_household uuid;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'already_member'; end if;
  update member_invites set used_at = now(), used_by = auth.uid()
    where code = p_code and used_at is null and expires_at > now()
    returning household_id into v_household;
  if v_household is null then raise exception 'invite_invalid'; end if;
  insert into members(household_id, user_id, name) values (v_household, auth.uid(), trim(p_member_name));
  return v_household;
end $$;

revoke all on function public.create_household(text, text, text) from public, anon;
revoke all on function public.create_member_invite() from public, anon;
revoke all on function public.accept_member_invite(text, text) from public, anon;
grant execute on function public.create_household(text, text, text) to authenticated;
grant execute on function public.create_member_invite() to authenticated;
grant execute on function public.accept_member_invite(text, text) to authenticated;

-- Rechten per kolom: leden mogen alleen hun naam wijzigen (niet hun rol of huishouden),
-- de beheerder alleen de naam van het huishouden.
revoke all on public.households, public.members, public.household_create_links, public.member_invites from anon, authenticated;
grant select on public.households, public.members to authenticated;
grant update (name) on public.households to authenticated;
grant update (name) on public.members to authenticated;
revoke all on function public.my_household_id() from public, anon;
grant execute on function public.my_household_id() to authenticated;
