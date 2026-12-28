-- Turnos (pedir turno): un paciente con ficha pide un turno con un doctor de
-- una especialidad para un día. El cupo diario por doctor es 20 + 2 = 22
-- (mismo tope que las atenciones del día); la BD lo hace cumplir con un trigger.

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete restrict,
  doctor_id uuid not null references public.staff_profiles (user_id) on delete restrict,
  specialty text not null,
  appointment_date date not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'cancelled', 'attended')),
  motive text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists appointments_doctor_date_idx
  on public.appointments (doctor_id, appointment_date);
create index if not exists appointments_date_specialty_idx
  on public.appointments (appointment_date, specialty);

create or replace function public.check_appointment_capacity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count int;
begin
  if new.status <> 'scheduled' then
    return new;
  end if;

  select count(*) into v_count
  from public.appointments
  where doctor_id = new.doctor_id
    and appointment_date = new.appointment_date
    and status = 'scheduled'
    and id is distinct from new.id;

  -- Cupo diario por doctor: 20 regulares + 2 esporádicos (ver quota migration)
  if v_count >= 22 then
    raise exception 'El doctor ya no tiene turnos disponibles para ese día.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.check_appointment_capacity() from public, anon, authenticated;

drop trigger if exists appointments_capacity_check on public.appointments;
create trigger appointments_capacity_check
  before insert or update on public.appointments
  for each row execute function public.check_appointment_capacity();

alter table public.appointments enable row level security;

grant select, insert, update on public.appointments to authenticated;

drop policy if exists "appointments read by role" on public.appointments;
create policy "appointments read by role"
  on public.appointments for select to authenticated
  using (
    (select public.current_staff_role()) in ('admin', 'reception', 'triage')
    or (
      (select public.current_staff_role()) = 'doctor'
      and doctor_id = (select auth.uid())
    )
    or (
      (select public.current_staff_role()) = 'diagnostics'
      and created_by = (select auth.uid())
    )
  );

drop policy if exists "reception creates appointments" on public.appointments;
create policy "reception creates appointments"
  on public.appointments for insert to authenticated
  with check (
    (select public.current_staff_role()) in ('reception', 'admin')
    and created_by = (select auth.uid())
  );

drop policy if exists "reception updates appointments" on public.appointments;
create policy "reception updates appointments"
  on public.appointments for update to authenticated
  using (
    (select public.current_staff_role()) in ('reception', 'admin')
  )
  with check (
    (select public.current_staff_role()) in ('reception', 'admin')
  );
