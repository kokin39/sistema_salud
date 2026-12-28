import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDiagnosticOrder,
  closeEncounter,
  createDiagnosticOrder,
  createConsultationEncounter,
  createDemoState,
  createEncounter,
  skipTriage,
  findOpenEncounter,
  recordDiagnosticResult,
  reviewDiagnosticOrder,
  saveTriage,
  validateDiagnosticOrder,
  validateDiagnosticResult,
  validatePatientForm,
  validateTriage,
  validateProfileForm,
  resolveJobTitle,
  appointmentAvailability,
  SHIFT_DEFAULT_TIMES,
  shiftLabel,
  isoWeekday,
  weekdayOnOrAfter,
  consecutiveWeekdays,
  workWeekWindow,
} from '../domain.mjs';

test('patient registration rejects an existing DNI, including whitespace differences', () => {
  const { patients } = createDemoState();
  const errors = validatePatientForm({
    name: 'Persona Ficticia',
    document: '0000 0017',
    birthDate: '1990-01-01',
  }, patients);
  assert.match(errors.document, /Ya existe/);
});

test('triage requires complete measurements and systolic pressure greater than diastolic', () => {
  const invalid = validateTriage({
    reason: 'Consulta de ejemplo',
    temperature: '36.5',
    systolic: '70',
    diastolic: '80',
    pulse: '72',
    oxygen: '98',
    weight: '64',
    height: '',
  });
  assert.match(invalid.systolic, /mayor/);
  assert.ok(invalid.height);
});

test('a consultation can be opened directly, without triage, for returning or urgent patients', () => {
  const encounter = createConsultationEncounter('PAC-DEMO-104', 7, new Date('2026-12-22T12:00:00Z'));
  assert.equal(encounter.status, 'consultation');
  assert.equal(encounter.triage, null);
  assert.equal(encounter.triagedAt, null);
  assert.equal(encounter.patientId, 'PAC-DEMO-104');
});

test('an arrival waiting for triage can move straight to consultation', () => {
  const encounter = createEncounter('PAC-DEMO-205', 8, new Date('2026-12-22T12:00:00Z'));
  const moved = skipTriage(encounter, new Date('2026-12-22T12:05:00Z'));
  assert.equal(moved.status, 'consultation');
  assert.equal(moved.triage, null);
  assert.equal(moved.triagedAt, null);
  assert.equal(encounter.status, 'triage');
  assert.throws(() => skipTriage({ ...encounter, status: 'closed' }), /pendiente de triaje/);
});

test('an active encounter is reused instead of creating a second visit', () => {
  const state = createDemoState();
  const encounter = createEncounter('PAC-DEMO-104', 4, new Date('2026-12-22T12:00:00Z'));
  state.encounters.push(encounter);
  assert.equal(findOpenEncounter('PAC-DEMO-104', state.encounters).id, encounter.id);
});

test('triage enters the consultation queue and a completed consultation closes it', () => {
  const state = createDemoState();
  const encounter = createEncounter('PAC-DEMO-104', 4, new Date('2026-12-22T12:00:00Z'));
  const triaged = saveTriage(encounter, {
    doctorId: 'DOC-DEMO-1',
    reason: 'Control ficticio',
    temperature: '36.5',
    systolic: '118',
    diastolic: '76',
    pulse: '72',
    oxygen: '98',
    weight: '64',
    height: '162',
  }, new Date('2026-12-22T12:10:00Z'));
  assert.equal(triaged.status, 'consultation');
  assert.equal(triaged.triage.systolic, 118);
  const closed = closeEncounter(triaged, {
    notes: 'Nota de demostración.',
    plan: 'Plan ingresado por personal ficticio.',
  }, new Date('2026-12-22T12:30:00Z'));
  assert.equal(closed.status, 'closed');
  assert.match(closed.notes, /demostración/);
});

test('consultation cannot close without a staff-entered note and plan', () => {
  const encounter = {
    ...createEncounter('PAC-DEMO-104', 4),
    status: 'consultation',
  };
  assert.throws(() => closeEncounter(encounter, { notes: '', plan: '' }), /Completa la nota/);
});

test('laboratory orders move through collection, processing, result, and clinician review', () => {
  const encounter = {
    ...createEncounter('PAC-DEMO-104', 4, new Date('2026-12-22T12:00:00Z')),
    status: 'consultation',
  };
  const fields = {
    studyCode: 'hemogram',
    indication: 'Solicitud ficticia de prueba.',
    priority: 'routine',
  };
  assert.deepEqual(validateDiagnosticOrder(fields, encounter), {});

  let order = createDiagnosticOrder(encounter, fields, 1, new Date('2026-12-22T12:05:00Z'));
  assert.equal(order.status, 'ordered');
  order = advanceDiagnosticOrder(order, 'collected', new Date('2026-12-22T12:10:00Z'));
  order = advanceDiagnosticOrder(order, 'in_progress', new Date('2026-12-22T12:15:00Z'));
  assert.throws(() => recordDiagnosticResult(order, { resultSummary: '', resultDetails: '' }), /incompleto/);

  order = recordDiagnosticResult(order, {
    resultSummary: 'Resultado simulado; sin validez clínica.',
    resultDetails: 'Datos ficticios para probar la aplicación.',
  }, new Date('2026-12-22T12:30:00Z'));
  assert.equal(order.status, 'resulted');
  order = reviewDiagnosticOrder(order, new Date('2026-12-22T12:40:00Z'));
  assert.equal(order.status, 'reviewed');
  assert.equal(order.reviewedAt, '2026-12-22T12:40:00.000Z');
});

test('imaging orders require scheduling before processing and reject skipped states', () => {
  const encounter = {
    ...createEncounter('PAC-DEMO-104', 4),
    status: 'consultation',
  };
  const order = createDiagnosticOrder(encounter, {
    studyCode: 'chest-xray',
    indication: 'Solicitud ficticia para radiografía.',
    priority: 'urgent',
  }, 2);

  assert.throws(() => advanceDiagnosticOrder(order, 'in_progress'), /estado actual/);
  assert.equal(advanceDiagnosticOrder(order, 'scheduled').status, 'scheduled');
  assert.ok(validateDiagnosticOrder({
    studyCode: 'unknown-study',
    indication: 'Indicacion ficticia',
    priority: 'routine',
  }, encounter).studyCode);
  assert.ok(validateDiagnosticOrder({
    studyCode: 'glucose',
    indication: 'Indicación ficticia',
    priority: 'routine',
  }, { ...encounter, status: 'closed' }).encounterId);
  assert.ok(validateDiagnosticResult({ resultSummary: 'ok'.repeat(130), resultDetails: 'texto' }).resultSummary);
});

test('profile form requires names and a cargo', () => {
  const errors = validateProfileForm({ firstName: '', lastName: ' ', job: '', specialty: '' });
  assert.deepEqual(Object.keys(errors), ['firstName', 'lastName', 'job']);
  assert.equal(errors.firstName, 'Ingresa tus nombres.');
  assert.equal(errors.job, 'Selecciona tu cargo.');
});

test('specialty is required only for doctor cargos, optional for digitizers', () => {
  const base = { firstName: 'Ana', lastName: 'Pérez' };
  // Digitador de recepción/turnos sin especialidad: válido
  assert.deepEqual(validateProfileForm({ ...base, job: 'Digitador / Recepción', specialty: '' }), {});
  assert.deepEqual(validateProfileForm({ ...base, job: 'Enfermera / Enfermero', specialty: '' }), {});
  // Médico sin especialidad: error
  assert.equal(
    validateProfileForm({ ...base, job: 'Doctor / Médico', specialty: '' }).specialty,
    'Selecciona tu especialidad médica.',
  );
  // Cualquier cargo con especialidad inválida: error
  assert.equal(
    validateProfileForm({ ...base, job: 'Digitador / Recepción', specialty: 'no-existe' }).specialty,
    'Selecciona una especialidad válida.',
  );
});

test('profile form accepts listed cargos and trims free-text cargo', () => {
  assert.deepEqual(
    validateProfileForm({ firstName: '  Alexander ', lastName: 'Camilo Aguilar Sanchez', job: 'Doctor / Médico', specialty: 'medicina_general' }),
    {},
  );
  assert.deepEqual(
    validateProfileForm({ firstName: 'Ana', lastName: 'Pérez', job: 'Otro', jobOther: 'Investigación', specialty: 'medicina_general' }),
    {},
  );
  assert.deepEqual(
    validateProfileForm({ firstName: 'Ana', lastName: 'Pérez', job: 'Otro', jobOther: '  ', specialty: 'medicina_general' }),
    { jobOther: 'Escribe el nombre de tu cargo.' },
  );
  assert.equal(resolveJobTitle({ job: 'Otro', jobOther: '  Investigación  ' }), 'Investigación');
  assert.equal(resolveJobTitle({ job: 'Enfermera / Enfermero', jobOther: 'ignorado' }), 'Enfermera / Enfermero');
});

test('shift defaults define morning afternoon night schedules', () => {
  assert.deepEqual(SHIFT_DEFAULT_TIMES.manana, { start: '08:00', end: '14:00', label: 'Mañana' });
  assert.deepEqual(SHIFT_DEFAULT_TIMES.tarde, { start: '14:00', end: '20:00', label: 'Tarde' });
  assert.equal(shiftLabel('noche'), 'Noche');
  assert.equal(shiftLabel('manana'), 'Mañana');
});

test('iso weekday maps Monday to 1 and Sunday to 7', () => {
  assert.equal(isoWeekday('2024-01-01'), 1); // lunes
  assert.equal(isoWeekday('2023-01-01'), 7); // domingo
  assert.equal(isoWeekday('2026-12-28'), 1); // lunes
});

test('work week can start Thursday and end Wednesday', () => {
  assert.equal(isoWeekday('2026-12-31'), 4); // jueves
  assert.equal(weekdayOnOrAfter('2026-12-27', 4), '2026-12-31'); // domingo -> próximo jueves
  assert.equal(weekdayOnOrAfter('2026-12-31', 4), '2026-12-31'); // el mismo jueves
  assert.deepEqual(consecutiveWeekdays(4, 5), [4, 5, 6, 7, 1]); // jueves a lunes
  assert.deepEqual(workWeekWindow('2026-12-27', 4), [
    '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06',
  ]);
});

test('appointment availability counts encounters of today plus booked appointments', () => {
  const doctor = { userId: 'doc-1', totalPatients: 20 };
  const appointments = [
    { doctorId: 'doc-1', date: '2026-12-28', status: 'scheduled' },
    { doctorId: 'doc-1', date: '2026-12-28', status: 'cancelled' },
    { doctorId: 'doc-1', date: '2026-12-29', status: 'scheduled' },
    { doctorId: 'otro', date: '2026-12-28', status: 'scheduled' },
  ];

  const today = appointmentAvailability(doctor, appointments, '2026-12-28', '2026-12-28');
  assert.deepEqual(today, { capacity: 22, booked: 21, available: 1, isFull: false });

  const tomorrow = appointmentAvailability(doctor, appointments, '2026-12-29', '2026-12-28');
  assert.deepEqual(tomorrow, { capacity: 22, booked: 1, available: 21, isFull: false });

  const full = appointmentAvailability({ userId: 'doc-1', totalPatients: 22 }, [], '2026-12-28', '2026-12-28');
  assert.equal(full.isFull, true);
  assert.equal(full.available, 0);
});
