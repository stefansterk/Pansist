-- Voorraad erbij en eraf laten rekenen door de database, met een vergrendeld product. Tot nu toe bewaarde de app een nieuw totaal,
-- waardoor twee telefoons elkaars wijziging konden overschrijven. Alleen nieuwe functies: de versie die nu live staat merkt hier niets van.
-- Wie dit mag is niet veranderd: iedereen in het huishouden, net als bij de tabel zelf (door afvinken wijzigt ook "alleen lijst" de voorraad).
-- Gebruikt de hulpfuncties uit 20270101000200.
-- before = de partijen net voor de wijziging. Daarmee weet de app wat zijn eigen wijziging was, en draait ongedaan maken alleen die terug.

/* Erbij. p_how: stukken, los of erbij; zie private.stock_put. */
create function public.add_stock(p_product uuid, p_qty numeric, p_expires date default null, p_how text default 'stukken')
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_before jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_qty is null or p_qty <= 0 or p_how not in ('stukken', 'los', 'erbij') then raise exception 'Ongeldig aantal'; end if;
  perform private.lock_products(hh, array[p_product]);
  v_before := private.stock_json(hh, array[p_product])->'batches';
  perform private.stock_put(hh, p_product, p_qty, p_expires, p_how);
  return private.stock_json(hh, array[p_product]) || jsonb_build_object('before', v_before);
end $$;

/* Eraf: wat het eerst over datum gaat eerst, en nooit meer dan er is. used = wat er af ging. */
create function public.use_stock(p_product uuid, p_qty numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); v_used jsonb; v_before jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  perform private.lock_products(hh, array[p_product]);
  v_before := private.stock_json(hh, array[p_product])->'batches';
  v_used := private.stock_use(hh, p_product, p_qty);
  return jsonb_build_object('used', v_used, 'before', v_before) || private.stock_json(hh, array[p_product]);
end $$;

/* Erbij of eraf in één partij, zoals een open pak. Blijft er niets over, dan verdwijnt de partij. Is hij er niet meer, dan gebeurt er niets. */
create function public.change_batch(p_batch uuid, p_delta numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); pid uuid; v_before jsonb;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  select product_id into pid from pantry_batches where id = p_batch and household_id = hh;
  if pid is null then return private.stock_json(hh, '{}') || jsonb_build_object('gone', p_batch); end if;
  perform private.lock_products(hh, array[pid]);
  v_before := private.stock_json(hh, array[pid])->'batches';
  delete from pantry_batches where id = p_batch and qty + coalesce(p_delta, 0) <= 1e-9;
  if not found then update pantry_batches set qty = qty + coalesce(p_delta, 0) where id = p_batch; end if;
  return private.stock_json(hh, array[pid]) || jsonb_build_object('before', v_before);
end $$;

/* Geteld: zet het totaal van een product vast. p_today = de datum op de telefoon, p_expires = de datum voor wat er nieuw bij komt. */
create function public.count_stock(p_product uuid, p_qty numeric, p_today date, p_expires date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.my_household_id(); p products; v_last pantry_batches; v_diff numeric; v_any boolean;
begin
  if hh is null then raise exception 'not_a_member'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Ongeldig aantal'; end if;
  select * into p from products where id = p_product and household_id = hh for no key update;
  if not found then raise exception 'product_other_household'; end if;
  select p_qty - coalesce(sum(qty), 0) into v_diff from pantry_batches where product_id = p.id;
  if v_diff > 1e-9 then
    -- Een deel van een verpakking erbij is een correctie: dat hoort bij wat er al ligt, met dezelfde datum.
    select * into v_last from pantry_batches where product_id = p.id and (expires_on is null or expires_on >= p_today) order by expires_on desc nulls first, added_at desc, id desc limit 1;
    v_any := found;
    perform private.stock_put(hh, p.id, v_diff, case when v_any and (private.is_weighed(p) or v_diff < p.pack) then v_last.expires_on else p_expires end, case when v_any then 'erbij' else 'los' end);
  elsif v_diff < -1e-9 then
    perform private.stock_use(hh, p.id, -v_diff);
  end if;
  return private.stock_json(hh, array[p.id]);
end $$;

revoke all on function public.add_stock(uuid, numeric, date, text), public.use_stock(uuid, numeric), public.change_batch(uuid, numeric), public.count_stock(uuid, numeric, date, date) from public, anon;
grant execute on function public.add_stock(uuid, numeric, date, text), public.use_stock(uuid, numeric), public.change_batch(uuid, numeric), public.count_stock(uuid, numeric, date, date) to authenticated;
