-- Volgorde van de producten binnen een groep. Bovenaan staat de voorkeur: die komt erbij met plus op de groepsregel.
alter table public.products add column group_order smallint check (group_order is null or group_order >= 0);
comment on column public.products.group_order is 'Plaats binnen de groep (group_id), 0 = voorkeur; null = nog niet gesorteerd, komt achteraan';
