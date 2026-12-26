-- Tweede huiskleur van een winkel: de hoofdkleur is de ring, de tweede de vulling. Leeg = één kleur.
alter table public.stores add column color2 text check (color2 ~ '^#[0-9A-Fa-f]{6}$');
comment on column public.stores.color2 is 'Tweede huiskleur (vulling van het bolletje); leeg = één kleur';
update public.stores set color2 = '#FFF000' where name = 'Lidl' and color = '#0050AA';
update public.stores set color2 = '#00B4DC' where name = 'Aldi' and color = '#00005F';
update public.stores set color2 = '#000000' where name = 'Jumbo' and color = '#EEB717';
