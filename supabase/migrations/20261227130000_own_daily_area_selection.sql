-- Permitir que cualquier usuario autenticado gestione su propia área del día.
-- Ejecutar en el SQL Editor de Supabase después de la migración de daily_staff_assignments.

-- Política para que cualquier usuario pueda leer/insertar/actualizar SU PROPIA asignación diaria
drop policy if exists "staff manage own daily assignments" on public.daily_staff_assignments;
create policy "staff manage own daily assignments"
  on public.daily_staff_assignments for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Función para que cualquier usuario establezca su propia área del día (security definer)
create or replace function public.set_own_daily_area(p_area text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into public.daily_staff_assignments (user_id, area, assigned_by)
  values ((select auth.uid()), p_area, (select auth.uid()))
  on conflict (user_id, assigned_date) do update
    set area = excluded.area,
        assigned_by = excluded.assigned_by,
        created_at = now()
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.set_own_daily_area(text) from public, anon;
grant execute on function public.set_own_daily_area(text) to authenticated;
