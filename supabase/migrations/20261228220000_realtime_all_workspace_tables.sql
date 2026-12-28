-- Realtime para todas las tablas del workspace: cualquier cambio (altas de
-- fichas, colas, estudios, prescripciones, horarios, perfiles) se refleja
-- en las pantallas abiertas sin recargar. Idempotente.
--
-- Nota: postgres_changes respeta RLS, así que cada usuario solo recibe
-- eventos de las filas que su rol puede leer (ej.: recepción no recibe
-- el contenido de notas/planes, que no puede leer).

do $$
declare
  t text;
begin
  foreach t in array array[
    'public.staff_profiles',
    'public.patients',
    'public.encounters',
    'public.triage_records',
    'public.consultation_records',
    'public.diagnostic_orders',
    'public.prescriptions',
    'public.daily_staff_assignments',
    'public.doctor_schedules',
    'public.doctor_weekly_schedules',
    'public.appointments'
  ]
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
