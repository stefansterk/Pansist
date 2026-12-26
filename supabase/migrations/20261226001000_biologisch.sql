-- Biologisch: bio-prijzen, keuze per product en per huishouden, en korting op bio per winkel (bijv. Mijn AH Premium 10%).
alter table public.product_prices add column organic boolean not null default false;
alter table public.products add column bio_pref text not null default 'auto' check (bio_pref in ('auto','ja','nee'));
alter table public.household_settings add column bio_mode text not null default 'niet' check (bio_mode in ('niet','vers','altijd'));
alter table public.stores add column bio_discount numeric not null default 0 check (bio_discount >= 0 and bio_discount <= 50);
