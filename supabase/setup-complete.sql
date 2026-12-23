-- =============================================================================
-- INSTALACIÓN COMPLETA (script único generado para el SQL Editor de Supabase)
-- Concatena, en orden, las 4 migraciones + seed:
--   1. migrations/20261222133000_initial_clinic_schema.sql
--   2. migrations/20261222143000_diagnostic_orders.sql
--   3. migrations/20261222190000_result_image.sql
--   4. migrations/20261222210000_prescriptions.sql
--   5. seed.sql (datos ficticios de demostración)
-- Es re-ejecutable: si algo ya existe, se omite o se reemplaza sin error.
-- IMPORTANTE: pega el archivo COMPLETO (Ctrl+A en el archivo, Ctrl+C;
--             Ctrl+A en el editor, Ctrl+V) y dale Run una sola vez.
-- =============================================================================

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

alter table public.staff_profiles
  drop constraint if exists staff_profiles_app_role_check;

alter table public.staff_profiles
  add constraint staff_profiles_app_role_check
  check (app_role in ('pending', 'reception', 'triage', 'doctor', 'diagnostics', 'admin'));

create table if not exists public.diagnostic_orders (
  id uuid primary key default gen_random_uuid(),
  encounter_id uuid not null references public.encounters (id) on delete restrict,
  category text not null check (category in ('laboratory', 'imaging')),
  study_code text not null,
  study_name text not null check (length(trim(study_name)) between 3 and 120),
  indication text not null check (length(trim(indication)) between 3 and 1000),
  priority text not null default 'routine' check (priority in ('routine', 'urgent')),
  status text not null default 'ordered'
    check (status in ('ordered', 'collected', 'scheduled', 'in_progress', 'resulted', 'reviewed')),
  ordered_by uuid references public.staff_profiles (user_id) on delete set null default auth.uid(),
  ordered_at timestamptz not null default now(),
  collected_at timestamptz,
  scheduled_at timestamptz,
  started_at timestamptz,
  result_summary text,
  result_details text,
  resulted_at timestamptz,
  result_entered_by uuid references public.staff_profiles (user_id) on delete set null,
  reviewed_at timestamptz,
  reviewed_by uuid references public.staff_profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  check (
    (category = 'laboratory' and study_code in ('hemogram', 'glucose', 'urinalysis', 'urine-culture'))
    or (category = 'imaging' and study_code in ('chest-xray', 'extremity-xray'))
  ),
  check (
    status not in ('resulted', 'reviewed')
    or (
      length(trim(coalesce(result_summary, ''))) between 3 and 240
      and length(trim(coalesce(result_details, ''))) between 3 and 10000
      and resulted_at is not null
    )
  ),
  check (status <> 'reviewed' or reviewed_at is not null)
);

create index if not exists diagnostic_orders_encounter_ordered
  on public.diagnostic_orders (encounter_id, ordered_at desc);
create index if not exists diagnostic_orders_status_ordered
  on public.diagnostic_orders (status, ordered_at);

drop trigger if exists diagnostic_orders_set_updated_at on public.diagnostic_orders;
create trigger diagnostic_orders_set_updated_at
  before update on public.diagnostic_orders
  for each row execute function public.set_updated_at();

alter table public.diagnostic_orders enable row level security;
revoke all on public.diagnostic_orders from anon, authenticated;
grant select on public.diagnostic_orders to authenticated;

create or replace function public.diagnostics_can_access_patient(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_staff_role() = 'diagnostics'
    and exists (
      select 1
      from public.diagnostic_orders as orders
      join public.encounters as encounter on encounter.id = orders.encounter_id
      where encounter.patient_id = p_patient_id
    ),
    false
  )
$$;

create or replace function public.diagnostics_can_access_encounter(p_encounter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_staff_role() = 'diagnostics'
    and exists (
      select 1
      from public.diagnostic_orders as orders
      where orders.encounter_id = p_encounter_id
    ),
    false
  )
$$;

revoke all on function public.diagnostics_can_access_patient(uuid) from public, anon;
revoke all on function public.diagnostics_can_access_encounter(uuid) from public, anon;
grant execute on function public.diagnostics_can_access_patient(uuid) to authenticated;
grant execute on function public.diagnostics_can_access_encounter(uuid) to authenticated;

drop policy if exists "diagnostics read patients linked to study orders" on public.patients;
create policy "diagnostics read patients linked to study orders"
  on public.patients for select to authenticated
  using ((select public.diagnostics_can_access_patient(id)));

drop policy if exists "diagnostics read encounters linked to study orders" on public.encounters;
create policy "diagnostics read encounters linked to study orders"
  on public.encounters for select to authenticated
  using ((select public.diagnostics_can_access_encounter(id)));

drop policy if exists "clinical and diagnostics staff read study orders" on public.diagnostic_orders;
create policy "clinical and diagnostics staff read study orders"
  on public.diagnostic_orders for select to authenticated
  using ((select public.current_staff_role()) in ('doctor', 'diagnostics', 'admin'));

create or replace function public.create_diagnostic_order(
  p_encounter_id uuid,
  p_study_code text,
  p_indication text,
  p_priority text default 'routine'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  encounter_status text;
  study_category text;
  study_label text;
  created_order_id uuid;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para solicitar estudios.' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_indication, ''))) not between 3 and 1000 then
    raise exception 'La indicación debe tener entre 3 y 1000 caracteres.' using errcode = '23514';
  end if;
  if coalesce(p_priority, '') not in ('routine', 'urgent') then
    raise exception 'La prioridad indicada no es válida.' using errcode = '23514';
  end if;

  case p_study_code
    when 'hemogram' then study_category := 'laboratory'; study_label := 'Hemograma completo';
    when 'glucose' then study_category := 'laboratory'; study_label := 'Glucosa';
    when 'urinalysis' then study_category := 'laboratory'; study_label := 'Examen completo de orina';
    when 'urine-culture' then study_category := 'laboratory'; study_label := 'Urocultivo';
    when 'chest-xray' then study_category := 'imaging'; study_label := 'Radiografía de tórax';
    when 'extremity-xray' then study_category := 'imaging'; study_label := 'Radiografía de extremidad';
    else raise exception 'El estudio seleccionado no está disponible.' using errcode = '23514';
  end case;

  select encounter.status
    into encounter_status
    from public.encounters as encounter
    where encounter.id = p_encounter_id
    for update;

  if not found or encounter_status <> 'consultation' then
    raise exception 'Solo se pueden solicitar estudios durante una consulta activa.' using errcode = '23514';
  end if;

  insert into public.diagnostic_orders (
    encounter_id, category, study_code, study_name, indication, priority, ordered_by
  )
  values (
    p_encounter_id, study_category, p_study_code, study_label,
    trim(p_indication), p_priority, (select auth.uid())
  )
  returning id into created_order_id;

  return created_order_id;
end;
$$;

revoke all on function public.create_diagnostic_order(uuid, text, text, text) from public, anon;
grant execute on function public.create_diagnostic_order(uuid, text, text, text) to authenticated;

create or replace function public.advance_diagnostic_order(
  p_order_id uuid,
  p_next_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_order public.diagnostic_orders%rowtype;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('diagnostics', 'admin') then
    raise exception 'El usuario no tiene permiso para actualizar el flujo de estudios.' using errcode = '42501';
  end if;

  select * into current_order
    from public.diagnostic_orders
    where id = p_order_id
    for update;

  if not found then
    raise exception 'No se encontró la solicitud de estudio.' using errcode = '23514';
  end if;

  if current_order.status = 'ordered'
     and current_order.category = 'laboratory'
     and p_next_status = 'collected' then
    update public.diagnostic_orders
      set status = 'collected', collected_at = now()
      where id = p_order_id;
  elsif current_order.status = 'ordered'
     and current_order.category = 'imaging'
     and p_next_status = 'scheduled' then
    update public.diagnostic_orders
      set status = 'scheduled', scheduled_at = now()
      where id = p_order_id;
  elsif current_order.status in ('collected', 'scheduled')
     and p_next_status = 'in_progress' then
    update public.diagnostic_orders
      set status = 'in_progress', started_at = now()
      where id = p_order_id;
  else
    raise exception 'El estudio no puede avanzar a ese estado desde su estado actual.' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.advance_diagnostic_order(uuid, text) from public, anon;
grant execute on function public.advance_diagnostic_order(uuid, text) to authenticated;

create or replace function public.submit_diagnostic_result(
  p_order_id uuid,
  p_result_summary text,
  p_result_details text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('diagnostics', 'admin') then
    raise exception 'El usuario no tiene permiso para registrar resultados.' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_result_summary, ''))) not between 3 and 240
     or length(trim(coalesce(p_result_details, ''))) not between 3 and 10000 then
    raise exception 'Completa el resumen y el resultado del estudio.' using errcode = '23514';
  end if;

  select status into current_status
    from public.diagnostic_orders
    where id = p_order_id
    for update;

  if not found or current_status <> 'in_progress' then
    raise exception 'El estudio debe estar en proceso antes de registrar un resultado.' using errcode = '23514';
  end if;

  update public.diagnostic_orders
    set status = 'resulted',
        result_summary = trim(p_result_summary),
        result_details = trim(p_result_details),
        resulted_at = now(),
        result_entered_by = (select auth.uid())
    where id = p_order_id;
end;
$$;

revoke all on function public.submit_diagnostic_result(uuid, text, text) from public, anon;
grant execute on function public.submit_diagnostic_result(uuid, text, text) to authenticated;

create or replace function public.review_diagnostic_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('doctor', 'admin') then
    raise exception 'El usuario no tiene permiso para revisar resultados.' using errcode = '42501';
  end if;

  select status into current_status
    from public.diagnostic_orders
    where id = p_order_id
    for update;

  if not found or current_status <> 'resulted' then
    raise exception 'Solo se pueden revisar estudios con resultado registrado.' using errcode = '23514';
  end if;

  update public.diagnostic_orders
    set status = 'reviewed',
        reviewed_at = now(),
        reviewed_by = (select auth.uid())
    where id = p_order_id;
end;
$$;

revoke all on function public.review_diagnostic_order(uuid) from public, anon;
grant execute on function public.review_diagnostic_order(uuid) to authenticated;

-- Permite registrar el resultado de un estudio como imagen escaneada (foto o escaneo del documento),
-- además del resumen y el informe en texto. Ejecutar en el SQL Editor del proyecto de desarrollo.

alter table public.diagnostic_orders
  add column if not exists result_image text;

-- La firma cambia (se agrega p_result_image con valor por defecto), así que se reemplaza la función antigua.
drop function if exists public.submit_diagnostic_result(uuid, text, text);

create or replace function public.submit_diagnostic_result(
  p_order_id uuid,
  p_result_summary text,
  p_result_details text,
  p_result_image text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
  v_summary text;
  v_details text;
  v_image text;
begin
  if coalesce(public.current_staff_role(), 'pending') not in ('diagnostics', 'admin') then
    raise exception 'El usuario no tiene permiso para registrar resultados.' using errcode = '42501';
  end if;

  v_image := nullif(trim(coalesce(p_result_image, '')), '');
  if v_image is not null then
    if v_image !~ '^data:image/[a-z.+-]+;base64,' then
      raise exception 'La imagen adjunta no tiene un formato válido.' using errcode = '23514';
    end if;
    if length(v_image) > 8000000 then
      raise exception 'La imagen del resultado es demasiado grande; reduce su tamaño.' using errcode = '23514';
    end if;
  end if;

  v_summary := nullif(trim(coalesce(p_result_summary, '')), '');
  v_details := nullif(trim(coalesce(p_result_details, '')), '');

  if v_image is null then
    if coalesce(length(v_summary), 0) not between 3 and 240
       or coalesce(length(v_details), 0) not between 3 and 10000 then
      raise exception 'Completa el resumen y el resultado del estudio.' using errcode = '23514';
    end if;
  else
    if v_summary is null then
      v_summary := 'Resultado escaneado';
    elsif length(v_summary) > 240 then
      raise exception 'El resumen no puede superar 240 caracteres.' using errcode = '23514';
    end if;
    if v_details is null then
      v_details := 'Imagen adjunta del resultado; revisa el documento escaneado.';
    elsif length(v_details) > 10000 then
      raise exception 'El resultado no puede superar 10000 caracteres.' using errcode = '23514';
    end if;
  end if;

  select status into current_status
    from public.diagnostic_orders
    where id = p_order_id
    for update;

  if not found or current_status <> 'in_progress' then
    raise exception 'El estudio debe estar en proceso antes de registrar un resultado.' using errcode = '23514';
  end if;

  update public.diagnostic_orders
    set status = 'resulted',
        result_summary = v_summary,
        result_details = v_details,
        result_image = v_image,
        resulted_at = now(),
        result_entered_by = (select auth.uid())
    where id = p_order_id;
end;
$$;

revoke all on function public.submit_diagnostic_result(uuid, text, text, text) from public, anon;
grant execute on function public.submit_diagnostic_result(uuid, text, text, text) to authenticated;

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

-- Registros enteramente ficticios para pruebas locales; nunca usar pacientes reales.
insert into public.patients (id, document_number, full_name, birth_date, sex, phone)
values
  ('00000000-0000-4000-8000-000000000104', '00000017', 'Lucía Ramos', '1988-04-12', 'Femenino', '999 000 104'),
  ('00000000-0000-4000-8000-000000000205', '00000028', 'Marco Huamán', '1976-09-03', 'Masculino', '999 000 205'),
  ('00000000-0000-4000-8000-000000000316', '00000039', 'Elena Quispe', '1995-01-26', 'Femenino', '999 000 316')
on conflict (id) do nothing;

insert into public.encounters (id, patient_id, status, arrived_at, triaged_at, closed_at)
values
  (
    '00000000-0000-4000-8000-000000000810',
    '00000000-0000-4000-8000-000000000104',
    'closed',
    '2026-11-18 09:10:00-05',
    '2026-11-18 09:22:00-05',
    '2026-11-18 10:05:00-05'
  ),
  (
    '00000000-0000-4000-8000-000000000722',
    '00000000-0000-4000-8000-000000000316',
    'closed',
    '2026-10-04 11:00:00-05',
    '2026-10-04 11:14:00-05',
    '2026-10-04 11:48:00-05'
  ),
  (
    '00000000-0000-4000-8000-000000000691',
    '00000000-0000-4000-8000-000000000316',
    'closed',
    '2026-06-22 08:30:00-05',
    '2026-06-22 08:41:00-05',
    '2026-06-22 09:12:00-05'
  )
on conflict (id) do nothing;

insert into public.triage_records (
  encounter_id, reason, temperature_c, systolic_mmhg, diastolic_mmhg,
  pulse_bpm, oxygen_saturation_pct, weight_kg, height_cm, recorded_at
)
values
  ('00000000-0000-4000-8000-000000000810', 'Control ambulatorio de ejemplo', 36.6, 116, 74, 72, 98, 64.2, 162, '2026-11-18 09:22:00-05'),
  ('00000000-0000-4000-8000-000000000722', 'Consulta general de ejemplo', 36.8, 110, 70, 76, 99, 58.4, 155, '2026-10-04 11:14:00-05'),
  ('00000000-0000-4000-8000-000000000691', 'Atención de ejemplo', 36.5, 112, 72, 74, 98, 58, 155, '2026-06-22 08:41:00-05')
on conflict (encounter_id) do nothing;

insert into public.consultation_records (encounter_id, notes, plan, recorded_at)
values
  (
    '00000000-0000-4000-8000-000000000810',
    'Nota ficticia de control general.',
    'Plan de ejemplo ingresado por personal de demostración.',
    '2026-11-18 10:05:00-05'
  ),
  (
    '00000000-0000-4000-8000-000000000722',
    'Registro ficticio para mostrar una atención anterior.',
    'Seguimiento de ejemplo. No constituye una indicación clínica.',
    '2026-10-04 11:48:00-05'
  ),
  (
    '00000000-0000-4000-8000-000000000691',
    'Nota clínica ficticia de una visita de demostración.',
    'Plan ficticio registrado para ilustrar el historial.',
    '2026-06-22 09:12:00-05'
  )
on conflict (encounter_id) do nothing;

insert into public.diagnostic_orders (
  id, encounter_id, category, study_code, study_name, indication, priority, status,
  ordered_at, collected_at, started_at, result_summary, result_details, resulted_at
)
values
  (
    '00000000-0000-4000-8000-000000000923',
    '00000000-0000-4000-8000-000000000722',
    'laboratory',
    'hemogram',
    'Hemograma completo',
    'Solicitud ficticia para mostrar el flujo de laboratorio.',
    'routine',
    'resulted',
    '2026-10-04 11:20:00-05',
    '2026-10-04 11:28:00-05',
    '2026-10-04 11:35:00-05',
    'Resultado simulado; sin validez clínica.',
    'Muestra de demostración. No contiene valores ni interpretación médica.',
    '2026-10-04 11:45:00-05'
  ),
  (
    '00000000-0000-4000-8000-000000000924',
    '00000000-0000-4000-8000-000000000691',
    'imaging',
    'chest-xray',
    'Radiografía de tórax',
    'Solicitud ficticia para mostrar el flujo de imágenes.',
    'routine',
    'ordered',
    '2026-06-22 08:55:00-05',
    null,
    null,
    null,
    null,
    null
  )
on conflict (id) do nothing;
