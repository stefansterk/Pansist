-- Geleerde looproute per winkel: categorie -> positie (0 = vooraan, 1 = achteraan).
alter table public.stores add column route jsonb not null default '{}'::jsonb check (jsonb_typeof(route) = 'object' and pg_column_size(route) < 4000);
comment on column public.stores.route is 'Geleerde looproute: categorie -> positie (0 = vooraan in de winkel, 1 = achteraan), bijgewerkt na het afvinken';
