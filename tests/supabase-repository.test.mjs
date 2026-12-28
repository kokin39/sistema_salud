import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSupabaseRepository,
  mapAppointment,
  mapSchedule,
  mapWeeklySchedule,
  mapDiagnosticOrder,
  mapEncounter,
  mapPatient,
} from '../supabase-repository.mjs';

test('patient database rows map to the screen model', () => {
  const patient = mapPatient({
    id: 'patient-1',
    full_name: 'Persona Ficticia',
    document_number: '00000017',
    birth_date: '1990-01-01',
    sex: null,
    phone: null,
  });

  assert.deepEqual(patient, {
    id: 'patient-1',
    name: 'Persona Ficticia',
    document: '00000017',
    birthDate: '1990-01-01',
    sex: '',
    phone: '',
  });
});

test('encounter rows map embedded triage and consultation records', () => {
  const encounter = mapEncounter({
    id: 'encounter-1',
    patient_id: 'patient-1',
    status: 'closed',
    arrived_at: '2026-12-01T10:00:00Z',
    triaged_at: '2026-12-01T10:10:00Z',
    closed_at: '2026-12-01T10:30:00Z',
    triage: [{
      reason: 'Motivo ficticio',
      temperature_c: '36.7',
      systolic_mmhg: 118,
      diastolic_mmhg: 76,
      pulse_bpm: 72,
      oxygen_saturation_pct: 98,
      weight_kg: '64.2',
      height_cm: '162.0',
    }],
    consultation: { notes: 'Nota ficticia', plan: 'Plan ficticio' },
  });

  assert.equal(encounter.patientId, 'patient-1');
  assert.equal(encounter.triage.temperature, 36.7);
  assert.equal(encounter.triage.systolic, 118);
  assert.equal(encounter.notes, 'Nota ficticia');
  assert.equal(encounter.plan, 'Plan ficticio');
});

test('an encounter with RLS-hidden clinical relations does not invent data', () => {
  const encounter = mapEncounter({
    id: 'encounter-2',
    patient_id: 'patient-1',
    status: 'triage',
    arrived_at: '2026-12-01T10:00:00Z',
    triaged_at: null,
    closed_at: null,
    triage: null,
    consultation: null,
  });

  assert.equal(encounter.triage, null);
  assert.equal(encounter.notes, '');
  assert.equal(encounter.plan, '');
});

test('diagnostic order rows map result workflow fields without inventing missing results', () => {
  const order = mapDiagnosticOrder({
    id: 'order-1',
    encounter_id: 'encounter-1',
    category: 'laboratory',
    study_code: 'hemogram',
    study_name: 'Hemograma completo',
    indication: 'Indicación ficticia.',
    priority: 'routine',
    status: 'ordered',
    ordered_by: 'staff-1',
    ordered_at: '2026-12-01T10:00:00Z',
    collected_at: null,
    scheduled_at: null,
    started_at: null,
    result_summary: null,
    result_details: null,
    resulted_at: null,
    result_entered_by: null,
    reviewed_at: null,
    reviewed_by: null,
    updated_at: '2026-12-01T10:00:00Z',
  });

  assert.equal(order.encounterId, 'encounter-1');
  assert.equal(order.studyName, 'Hemograma completo');
  assert.equal(order.resultSummary, '');
  assert.equal(order.resultDetails, '');
  assert.equal(order.status, 'ordered');
});

test('appointment rows map date and attention time', () => {
  const appointment = mapAppointment({
    id: 'turno-1',
    patient_id: 'patient-1',
    doctor_id: 'doctor-1',
    specialty: 'pediatria',
    appointment_date: '2026-12-29',
    appointment_time: '09:30:00',
    status: 'scheduled',
    motive: null,
    created_by: 'recepcion-1',
  });
  assert.deepEqual(appointment, {
    id: 'turno-1',
    patientId: 'patient-1',
    doctorId: 'doctor-1',
    specialty: 'pediatria',
    date: '2026-12-29',
    time: '09:30:00',
    status: 'scheduled',
    motive: '',
    createdBy: 'recepcion-1',
  });
});

test('schedule rows map shift and attention hours', () => {
  assert.deepEqual(mapSchedule({
    id: 'schedule-1',
    doctor_id: 'doctor-1',
    schedule_date: '2026-12-28',
    shift: 'tarde',
    start_time: '14:00:00',
    end_time: '20:00:00',
  }), {
    id: 'schedule-1',
    doctorId: 'doctor-1',
    date: '2026-12-28',
    shift: 'tarde',
    startTime: '14:00',
    endTime: '20:00',
  });
});

test('weekly schedule rows map weekday shift and hours', () => {
  assert.deepEqual(mapWeeklySchedule({
    id: 'weekly-1',
    doctor_id: 'doctor-1',
    weekday: 1,
    shift: 'manana',
    start_time: '08:00:00',
    end_time: '14:00:00',
  }), {
    id: 'weekly-1',
    doctorId: 'doctor-1',
    weekday: 1,
    shift: 'manana',
    startTime: '08:00',
    endTime: '14:00',
  });
});

test('diagnostic repository uses the guarded lifecycle RPCs', async () => {
  const calls = [];
  const repository = createSupabaseRepository({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: name === 'create_diagnostic_order' ? 'order-1' : null, error: null };
    },
  });

  const orderId = await repository.createDiagnosticOrder('encounter-1', {
    studyCode: 'urinalysis',
    indication: 'Solicitud ficticia.',
    priority: 'routine',
  });
  await repository.advanceDiagnosticOrder(orderId, 'collected');
  await repository.submitDiagnosticResult(orderId, {
    resultSummary: 'Resultado simulado.',
    resultDetails: 'Datos ficticios para pruebas.',
  });
  await repository.reviewDiagnosticOrder(orderId);

  assert.deepEqual(calls.map((call) => call.name), [
    'create_diagnostic_order',
    'advance_diagnostic_order',
    'submit_diagnostic_result',
    'review_diagnostic_order',
  ]);
  assert.deepEqual(calls[0].args, {
    p_encounter_id: 'encounter-1',
    p_study_code: 'urinalysis',
    p_indication: 'Solicitud ficticia.',
    p_priority: 'routine',
  });
});

test('diagnostic result images upload to private storage and store the path', async () => {
  const uploads = [];
  const rpcCalls = [];
  const repository = createSupabaseRepository({
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return { data: null, error: null };
    },
    storage: {
      from: (bucket) => ({
        upload: async (path, blob) => {
          uploads.push({ bucket, path, type: blob.type });
          return { error: null };
        },
        createSignedUrl: async (path) => ({ data: { signedUrl: `https://signed.test/${path}` }, error: null }),
      }),
    },
  });

  await repository.submitDiagnosticResult('order-9', {
    resultSummary: 'Resultado simulado.',
    resultDetails: 'Datos ficticios.',
    resultImage: 'data:image/jpeg;base64,/9j/4AAQ',
  });

  assert.deepEqual(uploads, [{ bucket: 'diagnostic-results', path: 'order-9.jpg', type: 'image/jpeg' }]);
  assert.equal(rpcCalls[0].args.p_result_image, 'order-9.jpg');
});

test('stored profile photo paths are returned as signed urls', async () => {
  const repository = createSupabaseRepository({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { user_id: 'user-1', full_name: 'Test', app_role: 'doctor', photo_url: 'user-1/photo.jpg' },
            error: null,
          }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        createSignedUrl: async (path) => ({ data: { signedUrl: `https://signed.test/${path}` }, error: null }),
      }),
    },
  });

  const profile = await repository.getProfile('user-1');
  assert.equal(profile.photo_url, 'https://signed.test/user-1/photo.jpg');
});

test('direct consultation entry uses the guarded RPCs', async () => {
  const calls = [];
  const repository = createSupabaseRepository({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: name === 'open_consultation' ? 'encounter-9' : null, error: null };
    },
  });

  const encounterId = await repository.openConsultation('patient-1');
  await repository.skipTriage('encounter-9');

  assert.equal(encounterId, 'encounter-9');
  assert.deepEqual(calls, [
    { name: 'open_consultation', args: { p_patient_id: 'patient-1' } },
    { name: 'skip_triage', args: { p_encounter_id: 'encounter-9' } },
  ]);
});
