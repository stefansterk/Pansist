-- Nutri-Score per product, overgenomen van Open Food Facts.
alter table public.products add column nutriscore text check (nutriscore in ('a','b','c','d','e','onbekend'));
comment on column public.products.nutriscore is 'Nutri-Score volgens Open Food Facts; onbekend = opgezocht maar geen score, null = nog niet opgezocht';
