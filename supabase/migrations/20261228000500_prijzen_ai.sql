-- Gewone prijzen van een kassabon of schaplabel opslaan via de eigen AI, met logboek en ongedaan maken.

alter table public.ai_changes drop constraint ai_changes_tool_check;
alter table public.ai_changes add constraint ai_changes_tool_check check (tool in
  ('gerecht_toevoegen', 'gerecht_bijwerken', 'gerecht_verwijderen', 'week_plannen', 'boodschap_toevoegen', 'aanbiedingen_toevoegen', 'aanbieding_verwijderen', 'prijzen_opslaan'));

/*
 * Prijzen opslaan bij één winkel, van één dag. Elke regel staat op zichzelf: een foute regel komt met de reden bij 'overgeslagen'.
 * Een prijs van een oudere bon komt op zijn eigen datum te staan en vervangt een nieuwere prijs dus niet.
 * Met alleen_controleren gebeurt precies hetzelfde, maar wordt alles aan het eind teruggedraaid.
 */
create function private.mcp_save_prices(k public.mcp_keys, p_user uuid, a jsonb) returns jsonb language plpgsql set search_path = public as $$
declare
  hh uuid := k.household_id; v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_check boolean := coalesce((a->>'alleen_controleren')::boolean, false);
  v_store uuid := private.mcp_store(k.household_id, a->>'winkel'); v_day date; v_at timestamptz;
  x jsonb; n int; p products; v_price numeric; o product_prices; v_last product_prices; v_before jsonb; v_reason text; v_seen uuid[] := '{}'; v_row jsonb;
  added jsonb := '[]'; changed jsonb := '[]'; skipped jsonb := '[]';
begin
  if v_store is null then raise exception '%', private.mcp_store_hint(hh, a->>'winkel'); end if;
  if jsonb_typeof(a->'prijzen') is distinct from 'array' or jsonb_array_length(a->'prijzen') not between 1 and 100 then raise exception 'Geef 1 tot 100 prijzen'; end if;
  begin
    v_day := case when nullif(a->>'datum', '') is null then v_today when a->>'datum' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (a->>'datum')::date end;
  exception when data_exception then v_day := null; end;
  if v_day is null then raise exception 'Geef de datum van de bon als JJJJ-MM-DD.'; end if;
  if v_day > v_today then raise exception 'De datum van de bon ligt in de toekomst.'; end if;
  if v_day < v_today - 90 then raise exception 'De bon is ouder dan 90 dagen; die prijzen zeggen te weinig over nu.'; end if;
  v_at := case when v_day = v_today then now() else (v_day + time '12:00') at time zone 'Europe/Amsterdam' end;
  -- Twee keer tegelijk dezelfde bon: de tweede wacht, en werkt daarna bij.
  perform pg_advisory_xact_lock(hashtextextended('prijzen ' || hh, 0));
  begin
    for x, n in select e.value, e.ordinality from jsonb_array_elements(a->'prijzen') with ordinality e loop
      v_reason := null; p := null; o := null; v_last := null;
      if jsonb_typeof(x) <> 'object' then
        v_reason := 'Deze regel is geen prijs';
      else
        if x->>'product_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
          select * into p from products where id = (x->>'product_id')::uuid and household_id = hh;
        end if;
        v_price := case when x->>'prijs' ~ '^\s*-?[0-9]{1,9}([.,][0-9]{1,9})?\s*$' then round(replace(trim(x->>'prijs'), ',', '.')::numeric, 2) end;
        v_reason := case
          when p.id is null then 'Onbekend product. Gebruik een id uit voorraad_bekijken.'
          when v_price is null then 'Geef een prijs in euro''s, bijvoorbeeld 1.25.'
          when v_price <= 0 then 'De prijs moet hoger zijn dan 0.'
          when v_price >= 10000 then 'De prijs is te hoog.'
          when p.id = any(v_seen) then 'Staat al eerder in deze lijst.' end;
      end if;
      if v_reason is null then
        v_seen := v_seen || p.id;
        -- organic = false, zoals bij Prijs invullen: true is voor de bio-prijs van een gewoon product.
        select * into o from product_prices where household_id = hh and product_id = p.id and store_id = v_store and not is_offer and not organic
          and (recorded_at at time zone 'Europe/Amsterdam')::date = v_day order by recorded_at desc limit 1 for update;
        select * into v_last from product_prices where household_id = hh and product_id = p.id and store_id = v_store and not is_offer and not organic
          and (o.id is null or id <> o.id) order by recorded_at desc limit 1;
        v_row := jsonb_build_object('product_id', p.id, 'product', p.name, 'merk', p.brand, 'verpakking', p.pack, 'eenheid', p.unit, 'prijs', v_price)
          || case when coalesce(o.price, v_last.price) is null then '{}' else jsonb_build_object('vorige_prijs', coalesce(o.price, v_last.price)) end
          || case when v_last.price > 0 and (v_price > v_last.price * 1.5 or v_price < v_last.price * 0.6)
               then jsonb_build_object('let_op', 'Wijkt veel af van de vorige prijs. Is dit de prijs van één verpakking, en geen actieprijs?') else '{}' end
          || case when o.id is null and v_last.recorded_at > v_at then jsonb_build_object('nieuwere_prijs', true) else '{}' end;
        if o.id is null then
          insert into product_prices (household_id, product_id, store_id, price, is_offer, organic, recorded_by, recorded_at)
          values (hh, p.id, v_store, v_price, false, false, p_user, v_at) returning * into o;
          perform private.log_ai_change(k, 'prijzen_opslaan', o.id, p.name, null, private.offer_state(o));
          added := added || jsonb_build_array(v_row);
        elsif o.price = v_price then
          changed := changed || jsonb_build_array(v_row || '{"was_al_zo": true}');
        else
          v_before := private.offer_state(o);
          update product_prices set price = v_price, recorded_by = p_user where id = o.id returning * into o;
          perform private.log_ai_change(k, 'prijzen_opslaan', o.id, p.name, v_before, private.offer_state(o));
          changed := changed || jsonb_build_array(v_row || '{"was_al_zo": false}');
        end if;
      else
        skipped := skipped || jsonb_build_array(jsonb_build_object('regel', n, 'product_id', x->'product_id', 'product', p.name, 'reden', v_reason));
      end if;
    end loop;
    if v_check then raise exception 'terugdraaien' using errcode = 'PA001'; end if;
  exception when sqlstate 'PA001' then null; -- alleen gecontroleerd: niets blijft staan, de uitkomst wel
  end;
  return jsonb_build_object('alleen_gecontroleerd', v_check, 'winkel', (select name from stores where id = v_store), 'datum', v_day, 'toegevoegd', added, 'bijgewerkt', changed, 'overgeslagen', skipped);
end $$;

/* Eén opgeslagen prijs terugdraaien. */
create function private.undo_price(p_hh uuid, c public.ai_changes) returns void language plpgsql set search_path = public as $$
declare o product_prices; b jsonb := c.before;
begin
  select * into o from product_prices where id = c.target_id and household_id = p_hh for update;
  if o.id is null or o.is_offer then raise exception 'Deze prijs staat er al niet meer.'; end if;
  if not private.same_offer(private.offer_state(o), c.after) then
    raise exception 'De prijs van % is daarna nog gewijzigd. Maak eerst de latere wijziging ongedaan, of pas hem zelf aan bij het product.', c.title;
  end if;
  if b is null then
    delete from product_prices where id = o.id;
  else
    update product_prices set price = (b->>'prijs')::numeric, recorded_by = (select id from auth.users where id = (b->>'recorded_by')::uuid) where id = o.id;
  end if;
end $$;

revoke all on function private.mcp_save_prices(public.mcp_keys, uuid, jsonb), private.undo_price(uuid, public.ai_changes) from public, anon, authenticated;

-- ---------- bestaande functies aanvullen, vanuit de definitie die nu draait ----------
do $$
declare d text; r text[]; pairs text[][] := array[
  ['public.mcp_call(text,text,jsonb)', E'  else\n    raise exception ''Onbekende tool: %'', p_tool;',
    E'  elsif p_tool = ''prijzen_opslaan'' then\n    return private.mcp_save_prices(v_key, v_member.user_id, a);\n\n  else\n    raise exception ''Onbekende tool: %'', p_tool;'],
  ['public.undo_ai_change(uuid)', E'  else\n    raise exception ''Deze wijziging kan niet ongedaan worden gemaakt.'';',
    E'  elsif c.tool = ''prijzen_opslaan'' then\n    perform private.undo_price(hh, c);\n\n  else\n    raise exception ''Deze wijziging kan niet ongedaan worden gemaakt.'';']
];
begin
  foreach r slice 1 in array pairs loop
    select pg_get_functiondef(r[1]::regprocedure) into d;
    if (length(d) - length(replace(d, r[2], ''))) / length(r[2]) <> 1 then raise exception '%: niet precies één keer gevonden: %', r[1], left(r[2], 60); end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $$;
