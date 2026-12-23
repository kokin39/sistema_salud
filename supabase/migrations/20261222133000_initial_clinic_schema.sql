create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  app_role text not null default 'pending'
    check (app_role in ('pending', 'reception', 'triage', 'doctor', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  document_number text not null unique check (length(trim(document_number)) > 0),
  full_name text not null check (length(trim(full_name)) >= 3),
  birth_date date not null check (birth_date <= current_date),
  sex text check (sex is null or sex in ('Femenino', 'Masculino', 'Otro')),
  phone text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.encounters (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete restrict,
  status text not null default 'triage'
    check (status in ('triage', 'consultation', 'closed')),
  arrived_at timestamptz not null default now(),
  triaged_at timestamptz,
  closed_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists encounters_one_open_per_patient
  on public.encounters (patient_id)
  where status <> 'closed';

create table if not exists public.triage_records (
  encounter_id uuid primary key references public.encounters (id) on delete restrict,
  reason text not null check (length(trim(reason)) >= 3),
  temperature_c numeric(4, 1) not null check (temperature_c between 30 and 45),
  systolic_mmhg integer not null check (systolic_mmhg between 50 and 260),
  diastolic_mmhg integer not null check (diastolic_mmhg between 30 and 160),
  pulse_bpm integer not null check (pulse_bpm between 20 and 250),
  oxygen_saturation_pct integer not null check (oxygen_saturation_pct between 50 and 100),
  weight_kg numeric(5, 1) not null check (weight_kg between 1 and 300),
  height_cm numeric(5, 1) not null check (height_cm between 30 and 230),
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  check (systolic_mmhg > diastolic_mmhg)
);

create table if not exists public.consultation_records (
  encounter_id uuid primary key references public.encounters (id) on delete restrict,
  notes text not null check (length(trim(notes)) >= 3),
  plan text not null check (length(trim(plan)) >= 3),
  doctor_id uuid default auth.uid() references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now()
);

create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select profile.app_role
  from public.staff_profiles as profile
  where profile.user_id = (select auth.uid())
$$;

revoke all on function public.current_staff_role() from public, anon;
grant execute on function public.current_staff_role() to authenticated;

create or replace function public.record_triage(
  p_encounter_id uuid,
  p_reason text,
  p_temperature_c numeric,
  p_systolic_mmhg integer,
  p_diastolic_mmhg integer,
  p_pulse_bpm integer,
  p_oxygen_saturation_pct integer,
  p_weight_kg numeric,
  p_height_cm numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  encounter_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('triage', 'admin') then
    raise exception 'El usuario no tiene permiso para registrar triajes.' using errcode = '42501';
  end if;

  select encounter.status
    into encounter_status
    from public.encounters as encounter
    where encounter.id = p_encounter_id
    for update;

  if not found or encounter_status <> 'triage' then
    raise exception 'La atención ya no está pendiente de triaje.' using errcode = '23514';
  end if;

  insert into public.triage_records (
    encounter_id, reason, temperature_c, systolic_mmhg, diastolic_mmhg,
    pulse_bpm, oxygen_saturation_pct, weight_kg, height_cm, recorded_by
  )
  values (
    p_encounter_id, p_reason, p_temperature_c, p_systolic_mmhg, p_diastolic_mmhg,
    p_pulse_bpm, p_oxygen_saturation_pct, p_weight_kg, p_height_cm, (select auth.uid())
  );

  update public.encounters
    set status = 'consultation', triaged_at = now()
    where id = p_encounter_id;
end;
$$;

revoke all on function public.record_triage(uuid, text, numeric, integer, integer, integer, integer, numeric, numeric)
  from public, anon;
grant execute on function public.record_triage(uuid, text, numeric, integer, integer, integer, integer, numeric, numeric)
  to authenticated;

create or replace function public.save_consultation(
  p_encounter_id uuid,
  p_notes text,
  p_plan text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  encounter_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para registrar consultas.' using errcode = '42501';
  end if;

  select encounter.status
    into encounter_status
    from public.encounters as encounter
    where encounter.id = p_encounter_id
    for update;

  if not found or encounter_status <> 'consultation' then
    raise exception 'La atención no está en la cola de consulta.' using errcode = '23514';
  end if;

  if coalesce(public.current_staff_role(), 'pending') <> 'admin'
     and exists (
       select 1
         from public.consultation_records as consultation
         where consultation.encounter_id = p_encounter_id
           and consultation.doctor_id is distinct from (select auth.uid())
     ) then
    raise exception 'Solo el profesional que registró la consulta puede modificarla.' using errcode = '42501';
  end if;

  insert into public.consultation_records (encounter_id, notes, plan, doctor_id)
  values (p_encounter_id, p_notes, p_plan, (select auth.uid()))
  on conflict (encounter_id) do update
    set notes = excluded.notes,
        plan = excluded.plan,
        recorded_at = now();
end;
$$;

revoke all on function public.save_consultation(uuid, text, text) from public, anon;
grant execute on function public.save_consultation(uuid, text, text) to authenticated;

create or replace function public.close_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  encounter_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para cerrar atenciones.' using errcode = '42501';
  end if;

  select encounter.status
    into encounter_status
    from public.encounters as encounter
    where encounter.id = p_encounter_id
    for update;

  if not found or encounter_status <> 'consultation' then
    raise exception 'La atención no está en consulta.' using errcode = '23514';
  end if;

  if not exists (
    select 1
      from public.consultation_records as consultation
      where consultation.encounter_id = p_encounter_id
  ) then
    raise exception 'Guarda las notas y el plan antes de cerrar.' using errcode = '23514';
  end if;

  update public.encounters
    set status = 'closed', closed_at = now()
    where id = p_encounter_id;
end;
$$;

revoke all on function public.close_encounter(uuid) from public, anon;
grant execute on function public.close_encounter(uuid) to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.staff_profiles (user_id, full_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Personal pendiente'
    )
  );
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

do $$
begin
  create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_auth_user();
exception
  when duplicate_object then null;
end $$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists patients_set_updated_at on public.patients;
create trigger patients_set_updated_at
  before update on public.patients
  for each row execute function public.set_updated_at();

drop trigger if exists encounters_set_updated_at on public.encounters;
create trigger encounters_set_updated_at
  before update on public.encounters
  for each row execute function public.set_updated_at();

alter table public.staff_profiles enable row level security;
alter table public.patients enable row level security;
alter table public.encounters enable row level security;
alter table public.triage_records enable row level security;
alter table public.consultation_records enable row level security;

revoke all on public.staff_profiles, public.patients, public.encounters,
  public.triage_records, public.consultation_records from anon, authenticated;

grant select on public.staff_profiles, public.patients, public.encounters,
  public.triage_records, public.consultation_records to authenticated;
grant update (full_name, app_role) on public.staff_profiles to authenticated;
grant insert (document_number, full_name, birth_date, sex, phone) on public.patients to authenticated;
grant update (document_number, full_name, birth_date, sex, phone) on public.patients to authenticated;
grant insert (patient_id, status, arrived_at) on public.encounters to authenticated;

drop policy if exists "staff read own profile or admin reads all" on public.staff_profiles;
create policy "staff read own profile or admin reads all"
  on public.staff_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.current_staff_role()) = 'admin');

drop policy if exists "admins manage staff profiles" on public.staff_profiles;
create policy "admins manage staff profiles"
  on public.staff_profiles for update to authenticated
  using ((select public.current_staff_role()) = 'admin')
  with check ((select public.current_staff_role()) = 'admin');

drop policy if exists "active staff read patients" on public.patients;
create policy "active staff read patients"
  on public.patients for select to authenticated
  using ((select public.current_staff_role()) in ('reception', 'triage', 'doctor', 'admin'));

drop policy if exists "reception or admins create patients" on public.patients;
create policy "reception or admins create patients"
  on public.patients for insert to authenticated
  with check ((select public.current_staff_role()) in ('reception', 'admin'));

drop policy if exists "reception or admins update patients" on public.patients;
create policy "reception or admins update patients"
  on public.patients for update to authenticated
  using ((select public.current_staff_role()) in ('reception', 'admin'))
  with check ((select public.current_staff_role()) in ('reception', 'admin'));

drop policy if exists "active staff read encounter queue" on public.encounters;
create policy "active staff read encounter queue"
  on public.encounters for select to authenticated
  using ((select public.current_staff_role()) in ('reception', 'triage', 'doctor', 'admin'));

drop policy if exists "reception or admins create encounters" on public.encounters;
create policy "reception or admins create encounters"
  on public.encounters for insert to authenticated
  with check (
    (select public.current_staff_role()) in ('reception', 'admin')
    and status = 'triage'
  );

drop policy if exists "clinical staff update encounter workflow" on public.encounters;
create policy "clinical staff update encounter workflow"
  on public.encounters for update to authenticated
  using ((select public.current_staff_role()) in ('triage', 'doctor', 'admin'))
  with check ((select public.current_staff_role()) in ('triage', 'doctor', 'admin'));

drop policy if exists "triage and doctors read triage history" on public.triage_records;
create policy "triage and doctors read triage history"
  on public.triage_records for select to authenticated
  using ((select public.current_staff_role()) in ('triage', 'doctor', 'admin'));

drop policy if exists "triage staff create triage records" on public.triage_records;
create policy "triage staff create triage records"
  on public.triage_records for insert to authenticated
  with check (
    (select public.current_staff_role()) in ('triage', 'admin')
    and recorded_by = (select auth.uid())
  );

drop policy if exists "triage staff update triage records" on public.triage_records;
create policy "triage staff update triage records"
  on public.triage_records for update to authenticated
  using ((select public.current_staff_role()) in ('triage', 'admin'))
  with check (
    (
      (select public.current_staff_role()) = 'admin'
      or (
        (select public.current_staff_role()) = 'triage'
        and recorded_by = (select auth.uid())
      )
    )
  );

drop policy if exists "doctors read consultation history" on public.consultation_records;
create policy "doctors read consultation history"
  on public.consultation_records for select to authenticated
  using ((select public.current_staff_role()) in ('doctor', 'admin'));

drop policy if exists "doctors create consultation records" on public.consultation_records;
create policy "doctors create consultation records"
  on public.consultation_records for insert to authenticated
  with check (
    (select public.current_staff_role()) in ('doctor', 'admin')
    and doctor_id = (select auth.uid())
  );

drop policy if exists "doctors update consultation records" on public.consultation_records;
create policy "doctors update consultation records"
  on public.consultation_records for update to authenticated
  using ((select public.current_staff_role()) in ('doctor', 'admin'))
  with check (
    (select public.current_staff_role()) in ('doctor', 'admin')
    and doctor_id = (select auth.uid())
  );
