-- Waar de lijst deze keer gehaald wordt: alles bij één winkel, of verdeeld waar het het goedkoopst is.
-- De vaste winkel van een product verandert er niet door; leeg = zoals altijd.
alter table public.household_settings add column list_plan jsonb
  constraint household_settings_list_plan_check check (list_plan is null or (jsonb_typeof(list_plan) = 'object' and list_plan ? 'to' and list_plan ? 'since' and pg_column_size(list_plan) < 20000));
comment on column public.household_settings.list_plan is 'Tijdelijke winkelkeuze voor de boodschappenlijst: {to, since, stay, also}';
