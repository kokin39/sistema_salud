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
