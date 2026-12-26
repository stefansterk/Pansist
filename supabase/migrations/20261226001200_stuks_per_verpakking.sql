-- Aantal stuks in een verpakking die in g of ml staat (bijv. 8 wraps in 375 g). De AI ziet het via voorraad_bekijken.
alter table public.products add column pieces int check (pieces between 2 and 500);
comment on column public.products.pieces is 'Aantal stuks in een verpakking die in g of ml staat (bijv. 8 wraps in 375 g); leeg = niet van toepassing';
do $$
declare d text;
begin
  select pg_get_functiondef('public.mcp_call(text,text,jsonb)'::regprocedure) into d;
  d := replace(d, '''verpakking'', p.pack,', '''verpakking'', p.pack, ''stuks_per_verpakking'', p.pieces,');
  if position('stuks_per_verpakking' in d) = 0 then raise exception 'mcp_call niet aangepast'; end if;
  execute d;
end $$;
