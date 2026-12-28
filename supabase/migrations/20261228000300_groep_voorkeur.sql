-- Welk product van een groep erbij komt met één tik op plus. Nergens aangezet = wat het laatst in huis kwam.
alter table public.products add column group_first boolean not null default false;
comment on column public.products.group_first is 'Voorkeur binnen de groep (group_id) bij plus op de groepsregel';
