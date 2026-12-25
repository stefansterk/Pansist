-- Bijdragen aan Open Food Facts bijhouden (ook om misbruik van het Pansist-account te beperken).
create table public.off_contributions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  barcode text not null check (barcode ~ '^[0-9]{8,14}$'),
  status text not null check (status in ('toegevoegd','bestond_al','mislukt')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index off_contributions_household_idx on public.off_contributions(household_id, created_at);
alter table public.off_contributions enable row level security;
create policy "leden lezen" on public.off_contributions for select to authenticated using (household_id = (select private.my_household_id()));
create policy "leden voegen toe" on public.off_contributions for insert to authenticated with check (household_id = (select private.my_household_id()) and created_by = (select auth.uid()));
grant select, insert on public.off_contributions to authenticated;
