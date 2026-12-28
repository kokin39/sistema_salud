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
-- Permite al personal autenticado leer el directorio de nombres (user_id, full_name)
-- para mostrar quién registró recepción, triaje, consulta, solicitud o informe de estudios.
drop policy if exists "staff_profiles_select_own_or_admin" on public.staff_profiles;
drop policy if exists "staff_profiles_select_authenticated" on public.staff_profiles;

create policy "staff_profiles_select_authenticated"
  on public.staff_profiles
  for select
  to authenticated
  using (true);

-- Permite que cada usuario actualice únicamente su propio nombre completo en staff_profiles,
-- sin poder modificar su app_role.
create or replace function public.update_own_staff_name(p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleaned text := trim(coalesce(p_full_name, ''));
begin
  if (select auth.uid()) is null then
    raise exception 'Debes iniciar sesión para actualizar tu nombre.' using errcode = '42501';
  end if;
  if length(cleaned) < 3 or length(cleaned) > 120 then
    raise exception 'El nombre debe tener entre 3 y 120 caracteres.' using errcode = '23514';
  end if;

  update public.staff_profiles
    set full_name = cleaned
    where user_id = (select auth.uid());
end;
$$;

revoke all on function public.update_own_staff_name(text) from public, anon;
grant execute on function public.update_own_staff_name(text) to authenticated;
-- Asignación de área del día para cada miembro del personal.
-- Un administrador designa a qué área le toca a cada persona cada día:
-- recepción, triaje, consulta por especialidad, estudios, farmacia, etc.
create table if not exists public.daily_staff_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.staff_profiles (user_id) on delete cascade,
  area text not null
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
    ),
  assigned_date date not null default current_date,
  assigned_by uuid references public.staff_profiles (user_id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, assigned_date)
);

alter table public.daily_staff_assignments enable row level security;
revoke all on public.daily_staff_assignments from anon, authenticated;
grant select on public.daily_staff_assignments to authenticated;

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

-- Campos de dispensa en prescripciones: quién dispensó (farmacéutico) y cuándo.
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

-- Asegurar que las prescripciones sigan siendo legibles por todo el personal activo.
drop policy if exists "active staff read prescriptions" on public.prescriptions;
create policy "active staff read prescriptions"
  on public.prescriptions for select to authenticated
  using ((select public.current_staff_role()) in ('reception', 'triage', 'doctor', 'diagnostics', 'admin'));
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
-- Permitir que cualquier usuario autenticado gestione su propia área del día.
-- Ejecutar en el SQL Editor de Supabase después de la migración de daily_staff_assignments.

-- Política para que cualquier usuario pueda leer/insertar/actualizar SU PROPIA asignación diaria
drop policy if exists "staff manage own daily assignments" on public.daily_staff_assignments;
create policy "staff manage own daily assignments"
  on public.daily_staff_assignments for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Función para que cualquier usuario establezca su propia área del día (security definer)
create or replace function public.set_own_daily_area(p_area text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into public.daily_staff_assignments (user_id, area, assigned_by)
  values ((select auth.uid()), p_area, (select auth.uid()))
  on conflict (user_id, assigned_date) do update
    set area = excluded.area,
        assigned_by = excluded.assigned_by,
        created_at = now()
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.set_own_daily_area(text) from public, anon;
grant execute on function public.set_own_daily_area(text) to authenticated;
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
-- Agregar campos de especialidad y foto de perfil a staff_profiles.
-- Ejecutar en el SQL Editor de Supabase después de las migraciones previas.

alter table public.staff_profiles
  add column if not exists job_title text,
  add column if not exists specialty text,
  add column if not exists photo_url text;

-- Permitir que los usuarios autenticados actualicen su propia fila
-- (nombre, cargo, especialidad y foto de perfil)
drop policy if exists "staff update own" on public.staff_profiles;
create policy "staff update own"
  on public.staff_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Permitir que cualquier usuario autenticado lea la especialidad y foto de otros
-- (para mostrar en triaje, consulta, etc.)
drop policy if exists "staff read specialty and photo" on public.staff_profiles;
create policy "staff read specialty and photo"
  on public.staff_profiles for select to authenticated
  using (true);
-- Sincronizar staff_profiles con los metadatos de auth.users al crear una cuenta.
-- El trigger handle_new_auth_user ahora toma en cuenta first_name/last_name,
-- job_title, specialty y photo_url enviados en signUp.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
  v_app_role text;
  v_job_title text;
  v_specialty text;
  v_photo_url text;
begin
  v_job_title := nullif(trim(coalesce(new.raw_user_meta_data ->> 'job_title', '')), '');
  v_specialty := nullif(trim(coalesce(new.raw_user_meta_data ->> 'specialty', '')), '');
  v_photo_url := nullif(trim(coalesce(new.raw_user_meta_data ->> 'photo_url', '')), '');

  v_full_name := nullif(trim(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce((new.raw_user_meta_data ->> 'first_name') || ' ' || (new.raw_user_meta_data ->> 'last_name'))), '')
  )), '');

  if v_full_name is null then
    v_full_name := nullif(trim(coalesce(new.email, '')), '');
  end if;
  if v_full_name is null or v_full_name = '' then
    v_full_name := 'Personal pendiente';
  end if;

  v_app_role := case
    when v_job_title = 'Doctor / Médico' then 'doctor'
    when v_job_title = 'Digitador / Recepción' then 'reception'
    when v_job_title = 'Administración' then 'admin'
    else 'pending'
  end;

  insert into public.staff_profiles (user_id, full_name, app_role, job_title, specialty, photo_url)
  values (new.id, v_full_name, v_app_role, v_job_title, v_specialty, v_photo_url);

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
-- Otorgar permisos de actualización sobre las columnas agregadas a staff_profiles
-- (job_title, specialty, photo_url). Sin estos grants, updateOwnProfile falla
-- silenciosamente con 42501 "permission denied for column".
-- Ejecutar en el SQL Editor de Supabase después de las migraciones previas.

grant update (job_title, specialty, photo_url)
  on public.staff_profiles
  to authenticated;
-- Diagnóstico estructurado (CIE-10) en la consulta y auditoría automática.
-- Ejecutar en el SQL Editor de Supabase (o vía migraciones) una sola vez.

alter table public.consultation_records
  add column if not exists diagnosis_code text
    check (diagnosis_code is null or diagnosis_code ~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$'),
  add column if not exists diagnosis_name text;

-- Nueva firma de save_consultation con diagnóstico (reemplaza la de 3 parámetros)
drop function if exists public.save_consultation(uuid, text, text);

create or replace function public.save_consultation(
  p_encounter_id uuid,
  p_notes text,
  p_plan text,
  p_diagnosis_code text default null,
  p_diagnosis_name text default null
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

  insert into public.consultation_records (encounter_id, notes, plan, diagnosis_code, diagnosis_name, doctor_id)
  values (p_encounter_id, p_notes, p_plan, p_diagnosis_code, p_diagnosis_name, (select auth.uid()))
  on conflict (encounter_id) do update
    set notes = excluded.notes,
        plan = excluded.plan,
        diagnosis_code = excluded.diagnosis_code,
        diagnosis_name = excluded.diagnosis_name,
        recorded_at = now();
end;
$$;

revoke all on function public.save_consultation(uuid, text, text, text, text) from public, anon;
grant execute on function public.save_consultation(uuid, text, text, text, text) to authenticated;

-- Auditoría automática de cambios clínicos (solo lectura para admin)
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users (id) on delete set null,
  actor_role text,
  action text not null,
  entity text not null,
  entity_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.audit_events enable row level security;

drop policy if exists "admins read audit events" on public.audit_events;
create policy "admins read audit events"
  on public.audit_events for select to authenticated
  using ((select public.current_staff_role()) = 'admin');

create or replace function public.audit_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity_id uuid;
  v_detail jsonb;
begin
  if TG_TABLE_NAME = 'consultation_records' then
    -- Su PK es encounter_id, no id
    if TG_OP = 'INSERT' then
      v_entity_id := new.encounter_id;
    elsif TG_OP = 'DELETE' then
      v_entity_id := old.encounter_id;
    else
      v_entity_id := new.encounter_id;
    end if;
  elsif TG_OP = 'INSERT' then
    v_entity_id := new.id;
  elsif TG_OP = 'DELETE' then
    v_entity_id := old.id;
  else
    v_entity_id := new.id;
  end if;

  if TG_OP = 'INSERT' then
    v_detail := jsonb_build_object('status', to_jsonb(new) ->> 'status');
  elsif TG_OP = 'DELETE' then
    v_detail := jsonb_build_object('status', to_jsonb(old) ->> 'status');
  else
    v_detail := jsonb_build_object(
      'old_status', to_jsonb(old) ->> 'status',
      'new_status', to_jsonb(new) ->> 'status'
    );
  end if;

  insert into public.audit_events (actor_id, actor_role, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    (select public.current_staff_role()),
    TG_OP,
    TG_TABLE_NAME,
    v_entity_id,
    v_detail
  );
  return coalesce(new, old);
end;
$$;

revoke all on function public.audit_write() from public, anon, authenticated;

drop trigger if exists audit_encounters on public.encounters;
create trigger audit_encounters
  after insert or update or delete on public.encounters
  for each row execute function public.audit_write();

drop trigger if exists audit_consultation_records on public.consultation_records;
create trigger audit_consultation_records
  after insert or update or delete on public.consultation_records
  for each row execute function public.audit_write();

drop trigger if exists audit_diagnostic_orders on public.diagnostic_orders;
create trigger audit_diagnostic_orders
  after insert or update or delete on public.diagnostic_orders
  for each row execute function public.audit_write();

drop trigger if exists audit_prescriptions on public.prescriptions;
create trigger audit_prescriptions
  after insert or update or delete on public.prescriptions
  for each row execute function public.audit_write();
-- RLS por especialidad en encounters: reemplaza la lectura amplia a todo el
-- personal activo. Cada rol solo lee las atenciones que le corresponden:
-- admin todo; doctor las suyas y las de colegas de su misma especialidad
-- (continuidad entre turnos / estudios); triaje solo la cola en triaje;
-- recepción solo las que creó.
-- Probada el 2026-12-28 con usuarios simulados por rol (admin, doctor
-- pediatria/traumatologia, triaje, recepción y relevo de misma especialidad):
-- cada rol vio exactamente sus atenciones. Aplicada en el proyecto.

drop policy if exists "active staff read encounter queue" on public.encounters;
drop policy if exists "doctors read own patients today" on public.encounters;
drop policy if exists "encounters read by role and specialty" on public.encounters;

create policy "encounters read by role and specialty"
  on public.encounters for select to authenticated
  using (
    (select public.current_staff_role()) = 'admin'
    or (
      (select public.current_staff_role()) = 'doctor'
      and (
        doctor_id = (select auth.uid())
        or exists (
          select 1
          from public.staff_profiles as mine
          join public.staff_profiles as theirs
            on theirs.specialty = mine.specialty
          where mine.user_id = (select auth.uid())
            and mine.specialty is not null
            and theirs.user_id = encounters.doctor_id
        )
      )
    )
    or (
      (select public.current_staff_role()) = 'triage'
      and status = 'triage'
    )
    or (
      (select public.current_staff_role()) = 'reception'
      and created_by = (select auth.uid())
    )
  );
-- Buckets privados: fotos de perfil del personal y escaneos de resultados.
-- Las imágenes nuevas se suben a Storage (ya no como data URL en la fila);
-- los valores antiguos en formato data: se siguen leyendo tal cual.

insert into storage.buckets (id, name, public, created_at, updated_at)
values
  ('profile-photos', 'profile-photos', false, now(), now()),
  ('diagnostic-results', 'diagnostic-results', false, now(), now())
on conflict (id) do nothing;

-- Fotos de perfil: lee cualquier personal autenticado (se ven en menús y
-- colas); cada quien solo sube/edita/borra las de su propia carpeta.
drop policy if exists "staff read profile photos" on storage.objects;
create policy "staff read profile photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos');

drop policy if exists "staff upload own profile photo" on storage.objects;
create policy "staff upload own profile photo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "staff update own profile photo" on storage.objects;
create policy "staff update own profile photo"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "staff delete own profile photo" on storage.objects;
create policy "staff delete own profile photo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Resultados de estudios: lee el personal clínico (doctor/admin/diagnostics);
-- sube y corrige solo diagnostics/admin.
drop policy if exists "clinical staff read diagnostic results" on storage.objects;
create policy "clinical staff read diagnostic results"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and (select public.current_staff_role()) in ('doctor', 'admin', 'diagnostics')
  );

drop policy if exists "diagnostics upload diagnostic results" on storage.objects;
create policy "diagnostics upload diagnostic results"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'diagnostic-results'
    and (select public.current_staff_role()) in ('diagnostics', 'admin')
  );

drop policy if exists "diagnostics update diagnostic results" on storage.objects;
create policy "diagnostics update diagnostic results"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and (select public.current_staff_role()) in ('diagnostics', 'admin')
  )
  with check (
    bucket_id = 'diagnostic-results'
    and (select public.current_staff_role()) in ('diagnostics', 'admin')
  );

drop policy if exists "diagnostics delete diagnostic results" on storage.objects;
create policy "diagnostics delete diagnostic results"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and (select public.current_staff_role()) in ('diagnostics', 'admin')
  );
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
-- Hora de atención del turno + un turno por doctor/día/hora (no duplicar horario).

alter table public.appointments
  add column if not exists appointment_time time not null default time '08:00';

create unique index if not exists appointments_doctor_date_time_unique
  on public.appointments (doctor_id, appointment_date, appointment_time)
  where status = 'scheduled';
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
-- Recepción también gestiona el cronograma (horarios por día y plantilla
-- semanal), además de Recepción y Pedir turno en el menú.

drop policy if exists "admin manage doctor schedules" on public.doctor_schedules;
create policy "admin manage doctor schedules"
  on public.doctor_schedules for all to authenticated
  using ((select public.current_staff_role()) in ('admin', 'reception'))
  with check ((select public.current_staff_role()) in ('admin', 'reception'));

drop policy if exists "admin manage weekly schedules" on public.doctor_weekly_schedules;
create policy "admin manage weekly schedules"
  on public.doctor_weekly_schedules for all to authenticated
  using ((select public.current_staff_role()) in ('admin', 'reception'))
  with check ((select public.current_staff_role()) in ('admin', 'reception'));
-- Realtime: la app se suscribe a cambios de cronograma y turnos para
-- reflejarlos al instante en las pantallas abiertas (sin esperar el polling).

do $$
declare
  t text;
begin
  foreach t in array array['public.doctor_schedules', 'public.doctor_weekly_schedules', 'public.appointments']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = split_part(t, '.', 2)
    ) then
      execute format('alter publication supabase_realtime add table %s', t);
    end if;
  end loop;
end $$;
-- Realtime para todas las tablas del workspace: cualquier cambio (altas de
-- fichas, colas, estudios, prescripciones, horarios, perfiles) se refleja
-- en las pantallas abiertas sin recargar. Idempotente.
--
-- Nota: postgres_changes respeta RLS, así que cada usuario solo recibe
-- eventos de las filas que su rol puede leer (ej.: recepción no recibe
-- el contenido de notas/planes, que no puede leer).

do $$
declare
  t text;
begin
  foreach t in array array[
    'public.staff_profiles',
    'public.patients',
    'public.encounters',
    'public.triage_records',
    'public.consultation_records',
    'public.diagnostic_orders',
    'public.prescriptions',
    'public.daily_staff_assignments',
    'public.doctor_schedules',
    'public.doctor_weekly_schedules',
    'public.appointments'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = split_part(t, '.', 2)
    ) then
      execute format('alter publication supabase_realtime add table %s', t);
    end if;
  end loop;
end $$;
-- Alta automática de roles por cargo: además de Doctor/Digitador/Admin,
-- Enfermería entra como triage y Radiólogo/Ecografista/Laboratorio como
-- diagnostics. Sin esto, esas cuentas nacían 'pending' y la app les mostraba
-- "Cuenta pendiente de autorización" aunque tuvieran cargo válido.
-- Incluye backfill: las cuentas ya creadas en pending con esos cargos
-- reciben su rol sin intervención manual.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
  v_app_role text;
  v_job_title text;
  v_specialty text;
  v_photo_url text;
begin
  v_job_title := nullif(trim(coalesce(new.raw_user_meta_data ->> 'job_title', '')), '');
  v_specialty := nullif(trim(coalesce(new.raw_user_meta_data ->> 'specialty', '')), '');
  v_photo_url := nullif(trim(coalesce(new.raw_user_meta_data ->> 'photo_url', '')), '');

  v_full_name := nullif(trim(coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce((new.raw_user_meta_data ->> 'first_name') || ' ' || (new.raw_user_meta_data ->> 'last_name'))), '')
  )), '');

  if v_full_name is null then
    v_full_name := nullif(trim(coalesce(new.email, '')), '');
  end if;
  if v_full_name is null or v_full_name = '' then
    v_full_name := 'Personal pendiente';
  end if;

  v_app_role := case
    when v_job_title = 'Doctor / Médico' then 'doctor'
    when v_job_title = 'Enfermera / Enfermero' then 'triage'
    when v_job_title = 'Digitador / Recepción' then 'reception'
    when v_job_title in ('Radiólogo / Radiología', 'Ecografista / Ecografía', 'Laboratorio clínico') then 'diagnostics'
    when v_job_title = 'Administración' then 'admin'
    else 'pending'
  end;

  insert into public.staff_profiles (user_id, full_name, app_role, job_title, specialty, photo_url)
  values (new.id, v_full_name, v_app_role, v_job_title, v_specialty, v_photo_url);

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- Backfill de cuentas ya creadas que quedaron pendientes con cargo asignable
update public.staff_profiles
set app_role = 'triage'
where app_role = 'pending' and job_title = 'Enfermera / Enfermero';

update public.staff_profiles
set app_role = 'diagnostics'
where app_role = 'pending'
  and job_title in ('Radiólogo / Radiología', 'Ecografista / Ecografía', 'Laboratorio clínico');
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
