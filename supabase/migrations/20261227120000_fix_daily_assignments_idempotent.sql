-- Migración idempotente: actualiza daily_staff_assignments para aceptar todas las áreas médicas.
-- Ejecutar si la migración anterior ya se aplicó y falló por políticas duplicadas.

-- 1. Actualizar el CHECK constraint de la tabla existente para incluir todas las áreas médicas
alter table public.daily_staff_assignments
  drop constraint if exists daily_staff_assignments_area_check;

alter table public.daily_staff_assignments
  add constraint daily_staff_assignments_area_check
  check (
    area in (
      -- Áreas administrativas y de soporte
      'reception', 'triage', 'diagnostics', 'medicinas', 'admin',
      'archivo_medico', 'facturacion', 'mantenimiento', 'seguridad',
      'limpieza', 'esterilizacion',
      -- Especialidades médicas
      'medicina_general', 'medicina_familiar', 'medicina_interna',
      'pediatria', 'geriatria', 'cardiologia', 'urologia',
      'traumatologia', 'ginecologia', 'obstetricia', 'dermatologia',
      'oftalmologia', 'otorrinolaringologia', 'neurologia',
      'psiquiatria', 'endocrinologia', 'gastroenterologia',
      'nefrologia', 'neumologia', 'reumatologia', 'alergologia',
      'hematologia', 'oncologia', 'cirugia_general', 'cirugia_plastica',
      'anestesiologia', 'medicina_intensiva', 'medicina_nuclear',
      'radiologia', 'patologia', 'laboratorio_clinico', 'bacteriologia',
      'banco_sangre', 'kinesiologia', 'terapia_ocupacional',
      'fonoaudiologia', 'nutricion', 'psicologia', 'trabajo_social',
      'enfermeria_general', 'enfermeria_emergencias', 'odontologia',
      'ortodoncia', 'implantologia', 'periodoncia', 'endodoncia',
      'cirugia_oral'
    )
  );

-- 2. Recrear políticas RLS de forma idempotente (drop + create)
drop policy if exists "staff read own daily assignments" on public.daily_staff_assignments;
create policy "staff read own daily assignments"
  on public.daily_staff_assignments for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.current_staff_role()) = 'admin'
  );

drop policy if exists "admin manage daily assignments" on public.daily_staff_assignments;
create policy "admin manage daily assignments"
  on public.daily_staff_assignments for all to authenticated
  using ((select public.current_staff_role()) = 'admin')
  with check ((select public.current_staff_role()) = 'admin');

-- 3. Asegurar que la función assign_daily_area exista (create or replace)
create or replace function public.assign_daily_area(
  p_user_id uuid,
  p_area text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if coalesce(public.current_staff_role(), 'pending') <> 'admin' then
    raise exception 'Solo el administrador puede asignar áreas del día.' using errcode = '42501';
  end if;

  insert into public.daily_staff_assignments (user_id, area, assigned_by)
  values (p_user_id, p_area, (select auth.uid()))
  on conflict (user_id, assigned_date) do update
    set area = excluded.area,
        assigned_by = excluded.assigned_by,
        created_at = now()
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.assign_daily_area(uuid, text) from public, anon;
grant execute on function public.assign_daily_area(uuid, text) to authenticated;

-- 4. Asegurar columnas de dispensa en prescripciones (idempotente)
alter table public.prescriptions
  add column if not exists dispensed_by uuid references public.staff_profiles (user_id) on delete set null,
  add column if not exists dispensed_at timestamptz;

create or replace function public.dispense_prescription(p_prescription_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('diagnostics', 'admin') then
    raise exception 'Solo el personal de farmacia puede dispensar medicinas.' using errcode = '42501';
  end if;

  update public.prescriptions
    set dispensed_by = (select auth.uid()),
        dispensed_at = now()
  where id = p_prescription_id
    and status = 'active'
    and dispensed_at is null;

  if not found then
    raise exception 'La prescripción no existe, ya está anulada o ya fue dispensada.' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.dispense_prescription(uuid) from public, anon;
grant execute on function public.dispense_prescription(uuid) to authenticated;

-- 5. Política de lectura de prescripciones (idempotente)
drop policy if exists "active staff read prescriptions" on public.prescriptions;
create policy "active staff read prescriptions"
  on public.prescriptions for select to authenticated
  using ((select public.current_staff_role()) in ('reception', 'triage', 'doctor', 'diagnostics', 'admin'));
