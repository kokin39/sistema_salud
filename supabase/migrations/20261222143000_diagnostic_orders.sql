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
