-- Een product kan zelf biologisch zijn, ook zonder gewone variant ernaast.
alter table public.products add column organic boolean not null default false;
comment on column public.products.organic is 'Dit product is zelf biologisch; los van bio_of, dat het koppelt aan een gewone variant';
do $$
declare d text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  if position('''biologische_variant'', p.bio_of is not null,' in d) = 0 then raise exception 'mcp_call niet gevonden'; end if;
  d := replace(d, '''biologische_variant'', p.bio_of is not null,', '''biologisch'', p.organic or p.bio_of is not null,');
  execute d;
end $$;
