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
