-- Mag de app dit lid zelf aanwijzen als kok of voor de boodschappen? Leden zonder account staan eerst uit: dat kan een kind zijn.
alter table public.members add column if not exists auto_pick boolean not null default true;
update public.members set auto_pick = false where user_id is null;

create or replace function public.add_member(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id(); v_id uuid;
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'name_invalid'; end if;
  if (select count(*) from members where household_id = v_household) >= 20 then raise exception 'too_many_members'; end if;
  insert into members(household_id, user_id, name, auto_pick) values (v_household, null, trim(p_name), false) returning id into v_id;
  return v_id;
end $$;

-- Iedereen in het huishouden kan dit aan- of uitzetten, ook voor een ander lid.
create or replace function public.set_auto_pick(p_member uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_household uuid := private.my_household_id();
begin
  if v_household is null then raise exception 'not_a_member'; end if;
  update members set auto_pick = coalesce(p_on, false) where id = p_member and household_id = v_household;
  if not found then raise exception 'member_not_found'; end if;
end $$;
revoke all on function public.set_auto_pick(uuid, boolean) from public, anon;
grant execute on function public.set_auto_pick(uuid, boolean) to authenticated;

-- Wat een bezorgwinkel levert; leeg (null) = alles.
alter table public.stores add column if not exists delivers text[]
  check (delivers is null or delivers <@ array['groente','brood','vlees','zuivel','droog','conserven','diepvries','drinken','snoep','huishouden','overig']);

-- Geplande bezorging: {"date": "2026-12-30", "picks": [producten die mee mogen], "skips": [liever zelf halen]}.
alter table public.stores add column if not exists delivery_plan jsonb
  check (delivery_plan is null or (jsonb_typeof(delivery_plan) = 'object' and pg_column_size(delivery_plan) < 60000));
