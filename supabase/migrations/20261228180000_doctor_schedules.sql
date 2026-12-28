-- Cronograma médico: turno y horario de atención de cada doctor por día.
-- Ej.: pediatra de mañana 08:00-14:00, otro de tarde 14:00-20:00.

create table if not exists public.doctor_schedules (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  schedule_date date not null,
  shift text not null check (shift in ('manana', 'tarde', 'noche')),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_id, schedule_date)
);

create index if not exists doctor_schedules_date_idx
  on public.doctor_schedules (schedule_date);

alter table public.doctor_schedules enable row level security;

grant select, insert, update, delete on public.doctor_schedules to authenticated;

-- Todo el personal puede ver el cronograma (lo necesita para dar turnos)
drop policy if exists "staff read doctor schedules" on public.doctor_schedules;
create policy "staff read doctor schedules"
  on public.doctor_schedules for select to authenticated
  using (true);

-- Solo admin carga/modifica el cronograma
drop policy if exists "admin manage doctor schedules" on public.doctor_schedules;
create policy "admin manage doctor schedules"
  on public.doctor_schedules for all to authenticated
  using ((select public.current_staff_role()) = 'admin')
  with check ((select public.current_staff_role()) = 'admin');
