-- admin_overview gaf een fout: relname bestaat in zowel pg_stat_user_tables als pg_class.
do $$
declare d text;
begin
  select pg_get_functiondef('public.admin_overview()'::regprocedure) into d;
  d := replace(d, 'jsonb_build_object(''name'', relname,', 'jsonb_build_object(''name'', c.relname,');
  d := replace(d, '''rows'', n_live_tup)', '''rows'', s.n_live_tup)');
  if position('c.relname' in d) = 0 then raise exception 'niet aangepast'; end if;
  execute d;
end $$;
