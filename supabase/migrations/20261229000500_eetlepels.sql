-- Eetlepels en theelepels tellen mee voor voorraad en boodschappen: 1 el = 15 ml, 1 tl = 5 ml.
-- Een product in gram heeft daar een gewicht per eetlepel voor nodig; leeg = 15 g.
alter table public.products add column spoon_g numeric constraint products_spoon_g_check check (spoon_g > 0 and spoon_g <= 50);
comment on column public.products.spoon_g is 'Gram per eetlepel (15 ml), voor producten in g. Leeg = 15.';

/* Is deze hoeveelheid om te rekenen naar de eenheid van het product? Zelfde regels als inProductUnit in src/lib/ingredients.ts.
   Hoeveel het wordt, rekent de app uit; hier telt alleen of het kan. */
create or replace function private.unit_fits(p_qty numeric, p_unit text, p products) returns boolean language sql immutable set search_path = 'public' as $$
  select p_qty is null or u = p.unit or u in ('pak', 'blik', 'zak') or (u in ('g', 'ml', 'el', 'tl') and p.unit in ('g', 'ml'))
    or (u in ('st', 'plak') and p.unit <> 'st' and p.pieces is not null) or (u = 'teen' and p.unit = 'st')
  from (select case
      when w ~ '^(kg|kilo|kilogram|g|gr|gram)$' then 'g'
      when w ~ '^(l|liter|ltr|dl|deciliter|cl|centiliter|ml|milliliter)$' then 'ml'
      when w ~ '^(el|eetl|eetlepels?)$' then 'el'
      when w ~ '^(tl|theel|theelepels?)$' then 'tl'
      when w ~ '^(|st|stuks?)$' then 'st'
      when w ~ '^(tenen|teentjes?|teen)$' then 'teen'
      when w ~ '^(blikken|blikjes?|blik)$' then 'blik'
      when w ~ '^(pakken|pakjes?|pak)$' then 'pak'
      when w ~ '^(zakken|zakjes?|zak)$' then 'zak'
      when w ~ '^(plakken|plakjes?|plak)$' then 'plak' else w end u
    from (select lower(trim(coalesce(p_unit, ''))) w) x) y
$$;
-- create or replace laat de rechten staan; voor de zekerheid nog eens vastgelegd.
revoke all on function private.unit_fits(numeric, text, products) from public, anon, authenticated;
