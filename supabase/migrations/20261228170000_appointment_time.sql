-- Hora de atención del turno + un turno por doctor/día/hora (no duplicar horario).

alter table public.appointments
  add column if not exists appointment_time time not null default time '08:00';

create unique index if not exists appointments_doctor_date_time_unique
  on public.appointments (doctor_id, appointment_date, appointment_time)
  where status = 'scheduled';
