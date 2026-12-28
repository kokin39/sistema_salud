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
