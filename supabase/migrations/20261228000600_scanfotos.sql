-- Schaplabels die misgaan delen om de scanner te verbeteren. Staat uit; iedereen zet het voor zichzelf aan.
create table public.scan_sharing (
  user_id uuid primary key references auth.users(id) on delete cascade,
  since timestamptz not null default now()
);
create table public.scan_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- prijs: de prijs of actie klopte niet; product: het product moest gekozen worden; lezen: er was niets te lezen
  kind text not null check (kind in ('prijs', 'product', 'lezen')),
  store text check (char_length(store) <= 60),
  photo text not null check (photo ~ '^/9j/[A-Za-z0-9+/]+={0,2}$' and char_length(photo) <= 200000), -- JPEG in base64, hooguit 150 KB
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and pg_column_size(lines) <= 20000),
  read jsonb not null check (jsonb_typeof(read) = 'object' and pg_column_size(read) <= 4000),
  truth jsonb not null check (jsonb_typeof(truth) = 'object' and pg_column_size(truth) <= 4000)
);
comment on table public.scan_photos is 'Alleen om de scanner te testen en te verbeteren. Verdwijnt na 90 dagen, en bij meer dan 200 de oudste.';
create index scan_photos_user_idx on public.scan_photos(user_id, created_at desc);
create index scan_photos_created_idx on public.scan_photos(created_at);

alter table public.scan_sharing enable row level security;
alter table public.scan_photos enable row level security;
create policy "zelf lezen" on public.scan_sharing for select to authenticated using (user_id = (select auth.uid()));
create policy "zelf lezen" on public.scan_photos for select to authenticated using (user_id = (select auth.uid()));
create policy "zelf verwijderen" on public.scan_photos for delete to authenticated using (user_id = (select auth.uid()));
-- Aanzetten en insturen kan alleen via de functies hieronder.
revoke all on public.scan_sharing, public.scan_photos from anon, authenticated;
grant select on public.scan_sharing to authenticated;
grant select, delete on public.scan_photos to authenticated;

create function private.tidy_scans() returns void language sql security definer set search_path = public as $$
  delete from scan_photos where created_at < now() - interval '90 days'
    or id in (select id from scan_photos order by created_at desc offset 200);
$$;

/* Aan- of uitzetten. Uit: wat je deelde is meteen weg. */
create function public.set_scan_sharing(p_on boolean) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Log eerst in'; end if;
  if p_on then
    insert into scan_sharing(user_id) values (auth.uid()) on conflict do nothing;
  else
    delete from scan_sharing where user_id = auth.uid();
    delete from scan_photos where user_id = auth.uid();
  end if;
  return coalesce(p_on, false);
end $$;

create function public.share_scan(p_kind text, p_store text, p_photo text, p_lines jsonb, p_read jsonb, p_truth jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from scan_sharing where user_id = auth.uid()) then raise exception 'Delen staat uit'; end if;
  if (select count(*) from scan_photos where user_id = auth.uid() and created_at > now() - interval '1 day') >= 40 then raise exception 'Vandaag zijn er genoeg gedeeld'; end if;
  insert into scan_photos (user_id, kind, store, photo, lines, read, truth) values (auth.uid(), p_kind, left(nullif(trim(p_store), ''), 60), p_photo, p_lines, p_read, p_truth) returning id into v_id;
  perform private.tidy_scans();
  return v_id;
end $$;

revoke all on function private.tidy_scans() from public, anon, authenticated;
revoke all on function public.set_scan_sharing(boolean), public.share_scan(text, text, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.set_scan_sharing(boolean), public.share_scan(text, text, text, jsonb, jsonb, jsonb) to authenticated;

-- Ook in 'Mijn gegevens downloaden'.
do $$
declare d text; v_old text := '''geexporteerd_op'', now(),';
begin
  select pg_get_functiondef('public.export_my_data()'::regprocedure) into d;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'export_my_data: niet precies één keer gevonden'; end if;
  execute replace(d, v_old, v_old || E'\n    ''gedeelde_scans'', (select coalesce(jsonb_agg(jsonb_build_object(''datum'', created_at, ''soort'', kind, ''winkel'', store, ''gelezen'', read, ''goed'', truth, ''foto_jpeg_base64'', photo) order by created_at), ''[]'') from scan_photos where user_id = auth.uid()),');
end $$;

-- Elke nacht opruimen, ook als niemand de app opent. Lokaal bij de tests bestaat pg_cron niet.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('scanfotos-opruimen', '17 2 * * *', 'select private.tidy_scans()');
  end if;
end $$;
