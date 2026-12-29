-- Volkoren per product. Leeg = de app leidt het af uit de naam; ja of nee = door iemand gekozen of bekend via Open Food Facts.
alter table public.products add column whole_grain boolean;
comment on column public.products.whole_grain is 'Volkoren: null = afleiden uit de naam, true/false = vastgelegd';
