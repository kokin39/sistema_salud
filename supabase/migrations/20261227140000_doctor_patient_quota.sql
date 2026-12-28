-- Control de cupos de pacientes por doctor por día.
-- Cada doctor puede atender máximo 20 pacientes regulares + 2 esporádicos por día.

-- Campos en encounters para rastrear doctor asignado y tipo de paciente
alter table public.encounters
  add column if not exists doctor_id uuid references public.staff_profiles (user_id) on delete set null,
  add column if not exists patient_type text
    check (patient_type in ('regular', 'sporadic'));

-- Índice para consultas rápidas por doctor y fecha
create index if not exists encounters_doctor_date_idx
  on public.encounters (doctor_id, arrived_at);

-- Función para contar pacientes de un doctor hoy (regulares y esporádicos por separado)
create or replace function public.count_doctor_patients_today(p_doctor_id uuid)
returns table (
  patient_type text,
  patient_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  select
    coalesce(e.patient_type, 'regular') as patient_type,
    count(*) as patient_count
  from public.encounters as e
  where e.doctor_id = p_doctor_id
    and e.status in ('consultation', 'closed')
    and e.arrived_at >= current_date
    and e.arrived_at < current_date + interval '1 day'
  group by coalesce(e.patient_type, 'regular');
end;
$$;

revoke all on function public.count_doctor_patients_today(uuid) from public, anon;
grant execute on function public.count_doctor_patients_today(uuid) to authenticated;

-- Política para que doctores lean sus propios pacientes de hoy
drop policy if exists "doctors read own patients today" on public.encounters;
create policy "doctors read own patients today"
  on public.encounters for select to authenticated
  using (
    (select public.current_staff_role()) in ('doctor', 'admin')
    and doctor_id = (select auth.uid())
    and arrived_at >= current_date
    and arrived_at < current_date + interval '1 day'
  );

-- Política para que doctores actualicen sus propios pacientes (asignar doctor_id, patient_type)
drop policy if exists "doctors update own encounters" on public.encounters;
create policy "doctors update own encounters"
  on public.encounters for update to authenticated
  using (
    (select public.current_staff_role()) in ('doctor', 'admin')
    and doctor_id = (select auth.uid())
  )
  with check (
    (select public.current_staff_role()) in ('doctor', 'admin')
    and doctor_id = (select auth.uid())
  );
