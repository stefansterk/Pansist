-- Vervangers: producten met dezelfde group_id mogen elkaar vervangen (bijv. twee merken olijfolie).
-- Bio-variant: bio_of verwijst naar het gewone product; de bio-keuze van het huishouden bepaalt welke op de lijst komt.
alter table public.products add column group_id uuid;
alter table public.products add column bio_of uuid references public.products(id) on delete set null;
alter table public.products add constraint products_bio_of_self check (bio_of is null or bio_of <> id);
create index products_group_idx on public.products(household_id, group_id) where group_id is not null;
create index products_bio_of_idx on public.products(bio_of) where bio_of is not null;

create or replace function private.check_bio_of()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.bio_of is not null then
    if not exists (select 1 from products where id = new.bio_of and household_id = new.household_id) then
      raise exception 'bio_of_other_household';
    end if;
    if exists (select 1 from products where id = new.bio_of and bio_of is not null)
       or exists (select 1 from products where bio_of = new.id) then
      raise exception 'Een bio-variant kan niet zelf weer een bio-variant hebben';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.check_bio_of() from public, anon, authenticated;
create trigger products_check_bio_of before insert or update of bio_of, household_id on public.products
  for each row execute function private.check_bio_of();

do $$
declare d text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  d := replace(d, '''stuks_per_verpakking'', p.pieces,', '''stuks_per_verpakking'', p.pieces, ''biologische_variant'', p.bio_of is not null, ''vervangbaar_door'', (select coalesce(jsonb_agg(s.name order by s.name), ''[]'') from products s where p.group_id is not null and s.household_id = hh and s.group_id = p.group_id and s.id <> p.id),');
  if position('vervangbaar_door' in d) = 0 then raise exception 'mcp_call niet aangepast'; end if;
  execute d;
end $$;
