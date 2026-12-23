-- Prescripciones de medicinas: el médico registra las medicinas que indicará al paciente
-- desde la pantalla de Consulta. Ejecutar en el SQL Editor del proyecto de desarrollo,
-- después de 20261222190000_result_image.sql.

create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  encounter_id uuid not null references public.encounters (id) on delete restrict,
  medication text not null check (length(trim(medication)) between 2 and 120),
  dose text not null check (length(trim(dose)) between 1 and 80),
  frequency text not null check (length(trim(frequency)) between 3 and 80),
  duration text check (duration is null or length(trim(duration)) <= 120),
  notes text check (notes is null or length(trim(notes)) <= 500),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  prescribed_by uuid references public.staff_profiles (user_id) on delete set null default auth.uid(),
  prescribed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.staff_profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  check (status <> 'cancelled' or cancelled_at is not null)
);

create index if not exists prescriptions_encounter_prescribed
  on public.prescriptions (encounter_id, prescribed_at desc);
create index if not exists prescriptions_status_prescribed
  on public.prescriptions (status, prescribed_at desc);

drop trigger if exists prescriptions_set_updated_at on public.prescriptions;
create trigger prescriptions_set_updated_at
  before update on public.prescriptions
  for each row execute function public.set_updated_at();

alter table public.prescriptions enable row level security;
revoke all on public.prescriptions from anon, authenticated;
grant select on public.prescriptions to authenticated;

drop policy if exists "active staff read prescriptions" on public.prescriptions;
create policy "active staff read prescriptions"
  on public.prescriptions for select to authenticated
  using ((select public.current_staff_role()) in ('reception', 'triage', 'doctor', 'diagnostics', 'admin'));

create or replace function public.create_prescription(
  p_encounter_id uuid,
  p_medication text,
  p_dose text,
  p_frequency text,
  p_duration text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para prescribir medicinas.' using errcode = '42501';
  end if;

  if coalesce(length(trim(coalesce(p_medication, ''))), 0) not between 2 and 120 then
    raise exception 'Ingresa el nombre de la medicina.' using errcode = '23514';
  end if;
  if coalesce(length(trim(coalesce(p_dose, ''))), 0) not between 1 and 80 then
    raise exception 'Ingresa la dosis de la medicina.' using errcode = '23514';
  end if;
  if coalesce(length(trim(coalesce(p_frequency, ''))), 0) not between 3 and 80 then
    raise exception 'Ingresa la frecuencia de la medicina.' using errcode = '23514';
  end if;
  if coalesce(length(trim(coalesce(p_duration, ''))), 0) > 120 then
    raise exception 'La duración no puede superar 120 caracteres.' using errcode = '23514';
  end if;
  if coalesce(length(trim(coalesce(p_notes, ''))), 0) > 500 then
    raise exception 'Las indicaciones no pueden superar 500 caracteres.' using errcode = '23514';
  end if;

  if not exists (select 1 from public.encounters where id = p_encounter_id) then
    raise exception 'La atención indicada no existe.' using errcode = '23502';
  end if;

  insert into public.prescriptions (encounter_id, medication, dose, frequency, duration, notes)
  values (
    p_encounter_id,
    trim(p_medication),
    trim(p_dose),
    trim(p_frequency),
    nullif(trim(coalesce(p_duration, '')), ''),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_prescription(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.create_prescription(uuid, text, text, text, text, text) to authenticated;

create or replace function public.cancel_prescription(p_prescription_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para anular prescripciones.' using errcode = '42501';
  end if;

  update public.prescriptions
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = (select auth.uid())
    where id = p_prescription_id
      and status = 'active';

  if not found then
    raise exception 'La prescripción no existe o ya está anulada.' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.cancel_prescription(uuid) from public, anon;
grant execute on function public.cancel_prescription(uuid) to authenticated;
