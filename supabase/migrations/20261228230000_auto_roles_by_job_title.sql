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
