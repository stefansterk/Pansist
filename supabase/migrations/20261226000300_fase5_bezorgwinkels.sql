-- Pansist fase 5: bezorgwinkels met bezorgdagen, besteldeadline en minimum; bestellingen onderweg.
alter table public.stores
  add column delivery_days int[] not null default '{}' check (delivery_days <@ array[0,1,2,3,4,5,6]),
  add column order_cutoff_hours int not null default 24 check (order_cutoff_hours between 0 and 168),
  add column min_order numeric check (min_order >= 0 and min_order < 1000);
alter table public.shopping_items
  add column ordered_at timestamptz,
  add column delivery_date date;
