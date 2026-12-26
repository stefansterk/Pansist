-- Week van maandag t/m zondag, hoe lang restjes goed blijven, volkoren als voorkeur, bio per gerecht en zelf een bezorgdag kiezen.
alter table public.household_settings
  add column week_start text not null default 'vandaag' check (week_start in ('vandaag', 'maandag')),
  add column fridge_days int not null default 3 check (fridge_days between 1 and 7),
  add column prefer_wholegrain boolean not null default false;
alter table public.meal_plans add column bio boolean;
comment on column public.meal_plans.bio is 'Biologisch voor dit gerecht: ja, nee, of leeg = zoals het huishouden heeft ingesteld';
alter table public.stores add column chosen_delivery date;
comment on column public.stores.chosen_delivery is 'Zelf gekozen bezorgdag; leeg of voorbij = de eerstvolgende bezorgdag';
