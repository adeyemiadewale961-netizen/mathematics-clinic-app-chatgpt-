do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'mc_feature_audience_settings'
     ) then
    alter publication supabase_realtime add table public.mc_feature_audience_settings;
  end if;
end $$;
