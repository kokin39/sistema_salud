-- Otorgar permisos de actualización sobre las columnas agregadas a staff_profiles
-- (job_title, specialty, photo_url). Sin estos grants, updateOwnProfile falla
-- silenciosamente con 42501 "permission denied for column".
-- Ejecutar en el SQL Editor de Supabase después de las migraciones previas.

grant update (job_title, specialty, photo_url)
  on public.staff_profiles
  to authenticated;
