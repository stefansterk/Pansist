-- Overzicht van ingelogde apparaten. Het IP-adres blijft binnen Supabase; de app laat het niet zien.
create or replace function public.my_sessions() returns table(id uuid, created_at timestamptz, last_used_at timestamptz, user_agent text, current boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.created_at, greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc'), s.user_agent,
    s.id::text is not distinct from (nullif(current_setting('request.jwt.claims', true), '')::json->>'session_id')
  from auth.sessions s
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by 3 desc
$$;

/* Een apparaat uitloggen. Het kan daar nog tot een uur werken, tot de lopende toegang verloopt. */
create or replace function public.end_session(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.sessions where id = p_id and user_id = auth.uid();
  if not found then raise exception 'Dit apparaat is al uitgelogd.'; end if;
end $$;
revoke all on function public.my_sessions(), public.end_session(uuid) from public, anon;
grant execute on function public.my_sessions(), public.end_session(uuid) to authenticated;
