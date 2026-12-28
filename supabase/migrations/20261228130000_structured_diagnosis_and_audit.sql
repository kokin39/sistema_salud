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
