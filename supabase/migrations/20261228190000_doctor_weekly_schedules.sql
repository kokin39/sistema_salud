-- Plantilla semanal de horarios: turno de cada doctor por día de la semana
-- (1 = lunes … 7 = domingo, según extract(isodow)). El horario de una fecha
-- concreta en doctor_schedules tiene prioridad sobre la plantilla.

create table if not exists public.doctor_weekly_schedules (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  weekday int not null check (weekday between 1 and 7),
  shift text not null check (shift in ('manana', 'tarde', 'noche')),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_id, weekday)
);

alter table public.doctor_weekly_schedules enable row level security;

grant select, insert, update, delete on public.doctor_weekly_schedules to authenticated;

drop policy if exists "staff read weekly schedules" on public.doctor_weekly_schedules;
create policy "staff read weekly schedules"
  on public.doctor_weekly_schedules for select to authenticated
  using (true);

drop policy if exists "admin manage weekly schedules" on public.doctor_weekly_schedules;
create policy "admin manage weekly schedules"
  on public.doctor_weekly_schedules for all to authenticated
  using ((select public.current_staff_role()) = 'admin')
  with check ((select public.current_staff_role()) = 'admin');
