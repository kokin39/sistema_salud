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
