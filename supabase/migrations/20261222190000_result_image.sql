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
