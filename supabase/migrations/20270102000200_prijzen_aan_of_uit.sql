-- Prijzen en aanbiedingen aan of uit voor het hele huishouden. Bestaande prijzen blijven bewaard.
alter table public.household_settings add column show_prices boolean not null default true;
comment on column public.household_settings.show_prices is 'Prijzen, kosten en aanbiedingen laten zien in de app. Uit = niets gewist, alleen niet in beeld';
