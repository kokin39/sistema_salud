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
