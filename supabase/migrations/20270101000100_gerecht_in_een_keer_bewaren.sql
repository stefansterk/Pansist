-- Gerecht en ingrediënten in één transactie bewaren. Tot nu toe wiste de app eerst alle ingrediënten en zette ze daarna terug;
-- viel de verbinding daartussen weg, dan bleef er een leeg gerecht over.
-- Alleen een nieuwe functie: de versie die nu live staat merkt hier niets van.

/* p_recipe: alleen wat je meegeeft verandert, de rest blijft staan. p_ingredients: de volledige lijst, in volgorde.
   p_new: nieuw gerecht met een id van de telefoon, zodat nog een keer versturen geen tweede gerecht geeft. */
create function public.save_recipe(p_id uuid, p_recipe jsonb, p_ingredients jsonb, p_new boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare hh uuid := private.need_edit(); r recipes;
begin
  if p_id is null or jsonb_typeof(p_recipe) is distinct from 'object' or jsonb_typeof(p_ingredients) is distinct from 'array' then raise exception 'Ongeldig gerecht'; end if;
  if jsonb_array_length(p_ingredients) > 200 then raise exception 'Een gerecht kan hooguit 200 ingrediënten hebben.'; end if;
  if p_new then
    insert into recipes(id, household_id, name, created_by) values (p_id, hh, trim(p_recipe->>'name'), auth.uid()) on conflict (id) do nothing;
  end if;
  select * into r from recipes where id = p_id and household_id = hh for update;
  if not found then raise exception 'Dit gerecht bestaat niet meer. Misschien heeft een huisgenoot het verwijderd.'; end if;

  -- Huishouden, maker, sterren en archief horen hier niet bij en worden dus overgeslagen.
  r := jsonb_populate_record(r, (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(p_recipe)
    where key in ('name', 'servings', 'prep_minutes', 'diet', 'steps', 'source_url', 'image_url', 'favorite', 'meal_type', 'base', 'protein', 'yield_label', 'groups')));
  update recipes set name = trim(r.name), servings = r.servings, prep_minutes = r.prep_minutes, diet = r.diet, steps = r.steps, source_url = r.source_url, image_url = r.image_url,
    favorite = r.favorite, meal_type = r.meal_type, base = r.base, protein = r.protein, yield_label = r.yield_label, groups = r.groups
    where id = p_id returning * into r;

  delete from recipe_ingredients where recipe_id = p_id;
  insert into recipe_ingredients(household_id, recipe_id, product_id, name, qty, unit, choice, sort)
    select hh, p_id, (i->>'product_id')::uuid, i->>'name', (i->>'qty')::numeric, i->>'unit', i->>'choice', n - 1
    from jsonb_array_elements(p_ingredients) with ordinality as x(i, n);

  return jsonb_build_object('recipe', to_jsonb(r),
    'ingredients', (select coalesce(jsonb_agg(to_jsonb(i) order by i.sort), '[]') from recipe_ingredients i where i.recipe_id = p_id));
end $$;
revoke all on function public.save_recipe(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_recipe(uuid, jsonb, jsonb, boolean) to authenticated;
