-- Zet de eigen AI een ander gerecht op een dag, dan vervalt ook de bio-keuze van het oude gerecht.
do $$
declare d text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  if position('servings = null, leftover_id = null,' in d) = 0 then raise exception 'mcp_call niet gevonden'; end if;
  d := replace(d, 'servings = null, leftover_id = null,', 'servings = null, leftover_id = null, bio = null, used = null,');
  execute d;
end $$;
