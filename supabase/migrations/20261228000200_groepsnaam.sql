-- Eigen naam voor een groep producten die hetzelfde zijn. Staat bij elk product van de groep; leeg = de app kiest een naam.
alter table public.products add column group_name text check (group_name is null or (length(trim(group_name)) between 1 and 60));
comment on column public.products.group_name is 'Zelf gekozen naam van de groep (group_id); null = automatisch uit de productnamen';
