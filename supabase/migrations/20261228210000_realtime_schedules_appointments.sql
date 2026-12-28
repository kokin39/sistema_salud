-- Realtime: la app se suscribe a cambios de cronograma y turnos para
-- reflejarlos al instante en las pantallas abiertas (sin esperar el polling).

do $$
declare
  t text;
begin
  foreach t in array array['public.doctor_schedules', 'public.doctor_weekly_schedules', 'public.appointments']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = split_part(t, '.', 2)
    ) then
      execute format('alter publication supabase_realtime add table %s', t);
    end if;
  end loop;
end $$;
