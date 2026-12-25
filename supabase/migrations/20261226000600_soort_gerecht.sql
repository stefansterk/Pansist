-- Soort gerecht (avondeten, lunch, ontbijt, bakken); de weekplanning stelt alleen avondeten voor.
alter table public.recipes add column meal_type text not null default 'diner' check (meal_type in ('diner','lunch','ontbijt','bakken'));
alter table public.recipes add constraint recipes_rating_range check (rating is null or rating between 1 and 5) not valid;
