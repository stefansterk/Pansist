-- Ook de plus- en minknop, een open pak en restjes veilig te herhalen. Raakte alleen het antwoord kwijt, dan telt nog een keer versturen niet dubbel.
-- Vervangt add_stock, use_stock en change_batch uit 20270101000300 door dezelfde functies met een id erbij; zonder id werken ze als voorheen.
-- De versie die nu live staat gebruikt deze functies niet en merkt hier niets van.

/* Wijzigingen in de voorraad die al gedaan zijn, met de partijen ervoor en erna. Alleen nodig zolang een telefoon het nog eens kan proberen. */
create table private.done_changes (
  household_id uuid not null references public.households(id) on delete cascade,
  id uuid not null,
  product_id uuid not null,
  before jsonb not null,
  after jsonb not null,
  used jsonb,
  done_at timestamptz not null default now(),
  primary key (household_id, id)
);
alter table private.done_changes enable row level security;
revoke all on private.done_changes from public, anon, authenticated;

/* Is deze wijziging al gedaan, dan het antwoord van toen met de voorraad van nu. Anders null, en dan wacht een tweede verzoek met hetzelfde id tot dit klaar is. */
create function private.change_done(hh uuid, p_id uuid) returns jsonb language plpgsql set search_path = public as $$
declare d private.done_changes;
begin
  if p_id is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into d from private.done_changes x where x.household_id = hh and x.id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('used', d.used, 'before', d.before, 'after', d.after) || private.stock_json(hh, array[d.product_id]);
end $$;

/* Onthoudt een wijziging en geeft het antwoord voor de app. */
create function private.change_keep(hh uuid, p_id uuid, pid uuid, p_before jsonb, p_used jsonb default null) returns jsonb language plpgsql set search_path = public as $$
declare v_now jsonb := private.stock_json(hh, array[pid]);
begin
  if p_id is not null then
    delete from private.done_changes where household_id = hh and done_at < now() - interval '2 days';
    insert into private.done_changes(household_id, id, product_id, before, after, used) values (hh, p_id, pid, p_before, v_now->'batches', p_used);
  end if;
  return jsonb_build_object('used', p_used, 'before', p_before) || v_now;
end $$;

drop function public.add_stock(uuid, numeric, date, text);
drop function public.use_stock(uuid, numeric);
drop function public.change_batch(uuid, numeric);

/* Erbij. p_how: stukken, los of erbij; zie private.stock_put. p_id komt van de telefoon: dezelfde tik telt maar één keer. */
create function public.add_stock(p_product uuid, p_qty numeric, p_expires date default null, p_how text default 'stukken', p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_before jsonb; v_done jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_qty is null or p_qty <= 0 or p_how not in ('stukken', 'los', 'erbij') then raise exception 'Ongeldig aantal'; end if;
  v_done := private.change_done(hh, p_id);
  if v_done is not null then return v_done; end if;
  perform private.lock_products(hh, array[p_product]);
  v_before := private.stock_json(hh, array[p_product])->'batches';
  perform private.stock_put(hh, p_product, p_qty, p_expires, p_how);
  return private.change_keep(hh, p_id, p_product, v_before);
end $$;

/* Eraf: wat het eerst over datum gaat eerst, en nooit meer dan er is. used = wat er af ging. */
create function public.use_stock(p_product uuid, p_qty numeric, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_before jsonb; v_done jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  v_done := private.change_done(hh, p_id);
  if v_done is not null then return v_done; end if;
  perform private.lock_products(hh, array[p_product]);
  v_before := private.stock_json(hh, array[p_product])->'batches';
  return private.change_keep(hh, p_id, p_product, v_before, private.stock_use(hh, p_product, p_qty));
end $$;

/* Erbij of eraf in één partij, zoals een open pak. Blijft er niets over, dan verdwijnt de partij. Is hij er niet meer, dan gebeurt er niets. */
create function public.change_batch(p_batch uuid, p_delta numeric, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); pid uuid; v_before jsonb; v_done jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  v_done := private.change_done(hh, p_id);
  if v_done is not null then return v_done; end if;
  select product_id into pid from pantry_batches where id = p_batch and household_id = hh;
  if pid is null then return private.stock_json(hh, '{}') || jsonb_build_object('gone', p_batch); end if;
  perform private.lock_products(hh, array[pid]);
  v_before := private.stock_json(hh, array[pid])->'batches';
  delete from pantry_batches where id = p_batch and qty + coalesce(p_delta, 0) <= 1e-9;
  if not found then update pantry_batches set qty = qty + coalesce(p_delta, 0) where id = p_batch; end if;
  return private.change_keep(hh, p_id, pid, v_before);
end $$;

/* Een deel van een partij krijgt een eigen datum, zoals een open pak. Dat was eerst erbij en daarna eraf; nu in één keer.
   p_id = het id van de nieuwe partij. part = de partij waar het nu in zit. */
create function public.split_batch(p_batch uuid, p_qty numeric, p_expires date, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); b pantry_batches; v_before jsonb; v_done jsonb; v_part uuid := p_id;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_id is null or p_qty is null or p_qty <= 0 then raise exception 'Ongeldig aantal'; end if;
  v_done := private.change_done(hh, p_id);
  if v_done is not null then
    return v_done || jsonb_build_object('part', case when exists (select 1 from jsonb_array_elements(v_done->'after') e where e->>'id' = p_id::text) then p_id else p_batch end);
  end if;
  select * into b from pantry_batches where id = p_batch and household_id = hh;
  if not found then raise exception 'Dit pak is er niet meer. Misschien heeft een huisgenoot het opgemaakt.'; end if;
  perform private.lock_products(hh, array[b.product_id]);
  select * into b from pantry_batches where id = p_batch for update;
  if not found then raise exception 'Dit pak is er niet meer. Misschien heeft een huisgenoot het opgemaakt.'; end if;
  v_before := private.stock_json(hh, array[b.product_id])->'batches';
  if b.qty - p_qty <= 1e-9 then
    update pantry_batches set expires_on = p_expires where id = b.id;
    v_part := b.id;
  else
    update pantry_batches set qty = qty - p_qty where id = b.id;
    insert into pantry_batches(id, household_id, product_id, qty, expires_on, added_at, added_by) values (p_id, hh, b.product_id, p_qty, p_expires, b.added_at, auth.uid());
  end if;
  return private.change_keep(hh, p_id, b.product_id, v_before) || jsonb_build_object('part', v_part);
end $$;

/* Restjes gegeten: porties eraf en de dag afgevinkt, in één keer. Was de dag al afgevinkt, dan verandert er niets. Op = weg. */
create function public.eat_leftover(p_plan uuid, p_portions int, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); mp meal_plans; l leftovers; v_id uuid;
begin
  select * into mp from meal_plans where id = p_plan and household_id = hh for update;
  if not found then raise exception 'Deze maaltijd staat niet meer in de planning.'; end if;
  v_id := mp.leftover_id;
  if mp.cooked_at is null then
    update meal_plans set cooked_at = coalesce(p_at, now()), cooking_at = null, skipped = false, used = null where id = mp.id;
    select * into l from leftovers where id = v_id and household_id = hh for update;
    if found then
      if l.portions <= greatest(1, coalesce(p_portions, 1)) then delete from leftovers where id = l.id;
      else update leftovers set portions = portions - greatest(1, coalesce(p_portions, 1)) where id = l.id;
      end if;
    end if;
    select * into mp from meal_plans where id = mp.id;
  end if;
  return jsonb_build_object('plan', to_jsonb(mp), 'leftovers', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from leftovers x where x.id = v_id and x.household_id = hh));
end $$;

revoke all on function private.change_done(uuid, uuid), private.change_keep(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.add_stock(uuid, numeric, date, text, uuid), public.use_stock(uuid, numeric, uuid), public.change_batch(uuid, numeric, uuid), public.split_batch(uuid, numeric, date, uuid),
  public.eat_leftover(uuid, int, timestamptz) from public, anon;
grant execute on function public.add_stock(uuid, numeric, date, text, uuid), public.use_stock(uuid, numeric, uuid), public.change_batch(uuid, numeric, uuid), public.split_batch(uuid, numeric, date, uuid),
  public.eat_leftover(uuid, int, timestamptz) to authenticated;
