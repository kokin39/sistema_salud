-- Recepción también gestiona el cronograma (horarios por día y plantilla
-- semanal), además de Recepción y Pedir turno en el menú.

drop policy if exists "admin manage doctor schedules" on public.doctor_schedules;
create policy "admin manage doctor schedules"
  on public.doctor_schedules for all to authenticated
  using ((select public.current_staff_role()) in ('admin', 'reception'))
  with check ((select public.current_staff_role()) in ('admin', 'reception'));

drop policy if exists "admin manage weekly schedules" on public.doctor_weekly_schedules;
create policy "admin manage weekly schedules"
  on public.doctor_weekly_schedules for all to authenticated
  using ((select public.current_staff_role()) in ('admin', 'reception'))
  with check ((select public.current_staff_role()) in ('admin', 'reception'));
