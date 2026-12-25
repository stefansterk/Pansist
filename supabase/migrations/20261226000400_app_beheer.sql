-- App-beheer: alleen voor de maker van de app (bevestigd e-mailadres stefansterk@outlook.com).
create or replace function private.is_app_admin()
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users where id = auth.uid() and lower(email) = 'stefansterk@outlook.com' and email_confirmed_at is not null)
$$;
revoke all on function private.is_app_admin() from public, anon;
grant execute on function private.is_app_admin() to authenticated;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public, auth, storage as $$
declare r jsonb;
begin
  if not private.is_app_admin() then raise exception 'not_app_admin'; end if;
  select jsonb_build_object(
    'generated_at', now(),
    'database_bytes', pg_database_size(current_database()),
    'storage_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0),
    'users', (select count(*) from auth.users),
    'users_confirmed', (select count(*) from auth.users where email_confirmed_at is not null),
    'signups_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'signups_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'households', (select count(*) from households),
    'members', (select count(*) from members),
    'products', (select count(*) from products),
    'batches', (select count(*) from pantry_batches),
    'recipes', (select count(*) from recipes),
    'plans', (select count(*) from meal_plans),
    'plans_30d', (select count(*) from meal_plans where date > current_date - 30),
    'cooked_30d', (select count(*) from meal_plans where cooked_at > now() - interval '30 days'),
    'shopping_items', (select count(*) from shopping_items),
    'checked_30d', (select count(*) from shopping_items where checked_at > now() - interval '30 days'),
    'prices', (select count(*) from product_prices),
    'calendar_links', (select count(*) from calendar_tokens),
    'calendar_used_7d', (select count(*) from calendar_tokens where last_used_at > now() - interval '7 days'),
    'off', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from off_contributions group by status) x),
    'tables', (select jsonb_agg(jsonb_build_object('name', relname, 'bytes', pg_total_relation_size(c.oid), 'rows', n_live_tup) order by pg_total_relation_size(c.oid) desc)
               from pg_stat_user_tables s join pg_class c on c.oid = s.relid where s.schemaname = 'public'),
    'households_list', (select coalesce(jsonb_agg(jsonb_build_object(
        'name', h.name, 'created_at', h.created_at,
        'members', (select count(*) from members m where m.household_id = h.id),
        'products', (select count(*) from products p where p.household_id = h.id),
        'recipes', (select count(*) from recipes rr where rr.household_id = h.id),
        'last_plan', (select max(date) from meal_plans mp where mp.household_id = h.id)
      ) order by h.created_at desc), '[]') from households h),
    'links', (select coalesce(jsonb_agg(jsonb_build_object(
        'code', l.code, 'note', l.note, 'created_at', l.created_at, 'expires_at', l.expires_at, 'used_at', l.used_at,
        'used_by', (select email from auth.users u where u.id = l.used_by)
      ) order by l.created_at desc), '[]') from household_create_links l)
  ) into r;
  return r;
end $$;

create or replace function public.admin_create_link(p_note text, p_days int default 14)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not private.is_app_admin() then raise exception 'not_app_admin'; end if;
  insert into household_create_links(note, expires_at) values (nullif(trim(p_note), ''), now() + make_interval(days => greatest(1, least(p_days, 90))))
  returning code into v_code;
  return v_code;
end $$;

create or replace function public.admin_revoke_link(p_code text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.is_app_admin() then raise exception 'not_app_admin'; end if;
  delete from household_create_links where code = p_code and used_at is null;
end $$;

revoke all on function public.admin_overview(), public.admin_create_link(text, int), public.admin_revoke_link(text) from public, anon;
grant execute on function public.admin_overview(), public.admin_create_link(text, int), public.admin_revoke_link(text) to authenticated;
