-- Run once if nominations/votes fail with "permission denied for table …"
-- (Edge Functions use the service_role key.)

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on public.cypher_settings to service_role;
grant all on public.cypher_artists to service_role;
grant all on public.cypher_votes to service_role;
grant usage, select on all sequences in schema public to service_role;

grant execute on function public.get_cypher_leaderboard() to service_role;
grant execute on function public.cypher_setting_bool(text) to service_role;