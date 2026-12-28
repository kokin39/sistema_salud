-- Ingreso directo a consulta: el personal médico puede abrir una atención sin
-- pasar por recepción ni triaje. Cubre dos casos:
--   1. Pacientes que regresan con resultados de estudios y no necesitan triaje.
--   2. Urgencias que el médico decide atender de inmediato, saltando la cola.
-- Ejecutar en el SQL Editor del proyecto de desarrollo, después de
-- 20261222210000_prescriptions.sql.

create or replace function public.open_consultation(p_patient_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_encounter_id uuid;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para abrir consultas.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.patients as patient where patient.id = p_patient_id) then
    raise exception 'La ficha del paciente no existe.' using errcode = '23503';
  end if;

  if exists (
    select 1
      from public.encounters as encounter
      where encounter.patient_id = p_patient_id
        and encounter.status <> 'closed'
  ) then
    raise exception 'El paciente ya tiene una atención abierta.' using errcode = '23505';
  end if;

  insert into public.encounters (patient_id, status)
  values (p_patient_id, 'consultation')
  returning id into new_encounter_id;

  return new_encounter_id;
end;
$$;

revoke all on function public.open_consultation(uuid) from public, anon;
grant execute on function public.open_consultation(uuid) to authenticated;

create or replace function public.skip_triage(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  encounter_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para atender sin triaje.' using errcode = '42501';
  end if;

  select encounter.status
    into encounter_status
    from public.encounters as encounter
    where encounter.id = p_encounter_id
    for update;

  if not found or encounter_status <> 'triage' then
    raise exception 'La atención ya no está pendiente de triaje.' using errcode = '23514';
  end if;

  -- triaged_at queda nulo: la atención se registró sin mediciones de triaje.
  update public.encounters
    set status = 'consultation'
    where id = p_encounter_id;
end;
$$;

revoke all on function public.skip_triage(uuid) from public, anon;
grant execute on function public.skip_triage(uuid) to authenticated;
