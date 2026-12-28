export const DIAGNOSTIC_STUDIES = [
  { code: 'hemogram', category: 'laboratory', label: 'Hemograma completo' },
  { code: 'glucose', category: 'laboratory', label: 'Glucosa' },
  { code: 'urinalysis', category: 'laboratory', label: 'Examen completo de orina' },
  { code: 'urine-culture', category: 'laboratory', label: 'Urocultivo' },
  { code: 'chest-xray', category: 'imaging', label: 'Radiografía de tórax' },
  { code: 'extremity-xray', category: 'imaging', label: 'Radiografía de extremidad' },
];

export const DIAGNOSTIC_STATUS_LABELS = {
  ordered: 'Solicitado',
  collected: 'Muestra recibida',
  scheduled: 'Estudio agendado',
  in_progress: 'En proceso',
  resulted: 'Resultado listo',
  reviewed: 'Revisado por el médico',
};

export function createDemoState() {
  const patients = [
    {
      id: 'PAC-DEMO-104',
      name: 'Lucía Ramos',
      document: '00000017',
      birthDate: '1988-04-12',
      phone: '999 000 104',
      sex: 'Femenino',
    },
    {
      id: 'PAC-DEMO-205',
      name: 'Marco Huamán',
      document: '00000028',
      birthDate: '1976-09-03',
      phone: '999 000 205',
      sex: 'Masculino',
    },
    {
      id: 'PAC-DEMO-316',
      name: 'Elena Quispe',
      document: '00000039',
      birthDate: '1995-01-26',
      phone: '999 000 316',
      sex: 'Femenino',
    },
  ];

  const encounters = [
    {
      id: 'AT-DEMO-810',
      patientId: 'PAC-DEMO-104',
      status: 'closed',
      arrivedAt: '2026-11-18T09:10:00-05:00',
      triagedAt: '2026-11-18T09:22:00-05:00',
      closedAt: '2026-11-18T10:05:00-05:00',
      triage: {
        reason: 'Control ambulatorio de ejemplo',
        temperature: 36.6,
        systolic: 116,
        diastolic: 74,
        pulse: 72,
        oxygen: 98,
        weight: 64.2,
        height: 162,
      },
      notes: 'Nota ficticia de control general.',
      plan: 'Plan de ejemplo ingresado por personal de demostración.',
    },
    {
      id: 'AT-DEMO-722',
      patientId: 'PAC-DEMO-316',
      status: 'closed',
      arrivedAt: '2026-10-04T11:00:00-05:00',
      triagedAt: '2026-10-04T11:14:00-05:00',
      closedAt: '2026-10-04T11:48:00-05:00',
      triage: {
        reason: 'Consulta general de ejemplo',
        temperature: 36.8,
        systolic: 110,
        diastolic: 70,
        pulse: 76,
        oxygen: 99,
        weight: 58.4,
        height: 155,
      },
      notes: 'Registro ficticio para mostrar una atención anterior.',
      plan: 'Seguimiento de ejemplo. No constituye una indicación clínica.',
    },
    {
      id: 'AT-DEMO-691',
      patientId: 'PAC-DEMO-316',
      status: 'closed',
      arrivedAt: '2026-06-22T08:30:00-05:00',
      triagedAt: '2026-06-22T08:41:00-05:00',
      closedAt: '2026-06-22T09:12:00-05:00',
      triage: {
        reason: 'Atención de ejemplo',
        temperature: 36.5,
        systolic: 112,
        diastolic: 72,
        pulse: 74,
        oxygen: 98,
        weight: 58,
        height: 155,
      },
      notes: 'Nota clínica ficticia de una visita de demostración.',
      plan: 'Plan ficticio registrado para ilustrar el historial.',
    },
  ];

  return {
    patients,
    encounters,
    diagnosticOrders: [
      {
        id: 'EST-DEMO-923',
        encounterId: 'AT-DEMO-722',
        category: 'laboratory',
        studyCode: 'hemogram',
        studyName: 'Hemograma completo',
        indication: 'Solicitud ficticia para mostrar el flujo de laboratorio.',
        priority: 'routine',
        status: 'resulted',
        orderedAt: '2026-10-04T11:20:00-05:00',
        collectedAt: '2026-10-04T11:28:00-05:00',
        scheduledAt: null,
        startedAt: '2026-10-04T11:35:00-05:00',
        resultedAt: '2026-10-04T11:45:00-05:00',
        reviewedAt: null,
        resultSummary: 'Resultado simulado; sin validez clínica.',
        resultDetails: 'Muestra de demostración. No contiene valores ni interpretación médica.',
        resultImage: '',
      },
      {
        id: 'EST-DEMO-924',
        encounterId: 'AT-DEMO-691',
        category: 'imaging',
        studyCode: 'chest-xray',
        studyName: 'Radiografía de tórax',
        indication: 'Solicitud ficticia para mostrar el flujo de imágenes.',
        priority: 'routine',
        status: 'ordered',
        orderedAt: '2026-06-22T08:55:00-05:00',
        collectedAt: null,
        scheduledAt: null,
        startedAt: null,
        resultedAt: null,
        reviewedAt: null,
        resultSummary: '',
        resultDetails: '',
        resultImage: '',
      },
    ],
    prescriptions: [
      {
        id: 'MED-DEMO-001',
        encounterId: 'AT-DEMO-722',
        patientId: 'PAC-DEMO-316',
        medication: 'Paracetamol 500 mg',
        dose: '1 comprimido',
        frequency: 'cada 8 horas',
        duration: '5 días',
        notes: 'Indicación ficticia de demostración; no constituye un tratamiento real.',
        status: 'active',
        prescribedAt: '2026-10-04T11:40:00-05:00',
        cancelledAt: null,
      },
      {
        id: 'MED-DEMO-002',
        encounterId: 'AT-DEMO-691',
        patientId: 'PAC-DEMO-316',
        medication: 'Ibuprofeno 400 mg',
        dose: '1 comprimido',
        frequency: 'cada 12 horas',
        duration: '3 días',
        notes: 'Muestra de demostración anulada para mostrar el estado.',
        status: 'cancelled',
        prescribedAt: '2026-06-22T09:05:00-05:00',
        cancelledAt: '2026-06-23T10:00:00-05:00',
      },
    ],
    page: 'reception',
    selectedPatientId: null,
    showClinicalHistory: false,
    showStudyResults: false,
    nextPrescriptionSequence: 1,
    selectedEncounterId: null,
    selectedRecordId: encounters[0].id,
    search: '',
    showPatientForm: false,
    nextEncounterNumber: 1,
    nextDiagnosticOrderSequence: 1,
    selectedDiagnosticOrderId: 'EST-DEMO-923',
    diagnosticFilter: 'all',
    pendingResultImage: '',
    menuOpen: false,
    toast: '',
    dailyAssignments: [],
    nextDailyAssignmentSequence: 1,
  };
}

export const JOB_TITLES = [
  'Doctor / Médico',
  'Enfermera / Enfermero',
  'Digitador / Recepción',
  'Radiólogo / Radiología',
  'Ecografista / Ecografía',
  'Laboratorio clínico',
  'Farmacéutico/a',
  'Administración',
  'Otro',
];

export const DAILY_AREAS = [
  // Áreas administrativas y de soporte
  { id: 'reception', label: 'Recepción / Admisión' },
  { id: 'triage', label: 'Triaje / Enfermería de Ingreso' },
  { id: 'diagnostics', label: 'Estudios / Diagnóstico' },
  { id: 'medicinas', label: 'Farmacia' },
  { id: 'admin', label: 'Administración' },
  { id: 'archivo_medico', label: 'Archivo Médico / Registros' },
  { id: 'facturacion', label: 'Facturación / Caja' },
  { id: 'mantenimiento', label: 'Mantenimiento' },
  { id: 'seguridad', label: 'Seguridad' },
  { id: 'limpieza', label: 'Limpieza e Higiene' },
  { id: 'esterilizacion', label: 'Esterilización / CSSD' },

  // Especialidades médicas
  { id: 'medicina_general', label: 'Medicina General / Médico General' },
  { id: 'medicina_familiar', label: 'Medicina Familiar' },
  { id: 'medicina_interna', label: 'Medicina Interna' },
  { id: 'pediatria', label: 'Pediatría' },
  { id: 'geriatria', label: 'Geriatría' },
  { id: 'cardiologia', label: 'Cardiología' },
  { id: 'urologia', label: 'Urología' },
  { id: 'traumatologia', label: 'Traumatología y Ortopedia' },
  { id: 'ginecologia', label: 'Ginecología y Obstetricia' },
  { id: 'obstetricia', label: 'Obstetricia / Matrona' },
  { id: 'dermatologia', label: 'Dermatología' },
  { id: 'oftalmologia', label: 'Oftalmología' },
  { id: 'otorrinolaringologia', label: 'Otorrinolaringología (ORL)' },
  { id: 'neurologia', label: 'Neurología' },
  { id: 'psiquiatria', label: 'Psiquiatría' },
  { id: 'endocrinologia', label: 'Endocrinología' },
  { id: 'gastroenterologia', label: 'Gastroenterología' },
  { id: 'nefrologia', label: 'Nefrología' },
  { id: 'neumologia', label: 'Neumología' },
  { id: 'reumatologia', label: 'Reumatología' },
  { id: 'alergologia', label: 'Alergología e Inmunología' },
  { id: 'hematologia', label: 'Hematología' },
  { id: 'oncologia', label: 'Oncología' },
  { id: 'cirugia_general', label: 'Cirugía General' },
  { id: 'cirugia_plastica', label: 'Cirugía Plástica y Reconstructiva' },
  { id: 'anestesiologia', label: 'Anestesiología' },
  { id: 'medicina_intensiva', label: 'Medicina Intensiva (UCI)' },
  { id: 'medicina_nuclear', label: 'Medicina Nuclear' },
  { id: 'radiologia', label: 'Radiología e Imagenología' },
  { id: 'patologia', label: 'Patología Clínica' },
  { id: 'laboratorio_clinico', label: 'Laboratorio Clínico' },
  { id: 'bacteriologia', label: 'Bacteriología y Clínica' },
  { id: 'banco_sangre', label: 'Banco de Sangre / Hemoterapia' },
  { id: 'kinesiologia', label: 'Kinesiología / Fisioterapia' },
  { id: 'terapia_ocupacional', label: 'Terapia Ocupacional' },
  { id: 'fonoaudiologia', label: 'Fonoaudiología / Logopedia' },
  { id: 'nutricion', label: 'Nutrición y Dietética' },
  { id: 'psicologia', label: 'Psicología' },
  { id: 'trabajo_social', label: 'Trabajo Social' },
  { id: 'enfermeria_general', label: 'Enfermería General' },
  { id: 'enfermeria_emergencias', label: 'Enfermería de Emergencias' },
  { id: 'odontologia', label: 'Odontología General' },
  { id: 'ortodoncia', label: 'Ortodoncia' },
  { id: 'implantologia', label: 'Implantología Dental' },
  { id: 'periodoncia', label: 'Periodoncia' },
  { id: 'endodoncia', label: 'Endodoncia' },
  { id: 'cirugia_oral', label: 'Cirugía Oral y Maxilofacial' },
];

export function dailyAreaLabel(areaId) {
  const area = DAILY_AREAS.find((item) => item.id === areaId);
  return area ? area.label : areaId;
}

const ALL_APP_VIEWS = ['reception', 'triage', 'consultation', 'diagnostics', 'medicinas', 'records', 'admin'];

export function viewsForJobTitle(jobTitle) {
  const normalized = String(jobTitle ?? '').trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === 'doctor / médico' || normalized === 'doctor' || normalized === 'médico' || normalized === 'medico') {
    return ['consultation'];
  }
  if (normalized === 'enfermera / enfermero' || normalized === 'triaje') {
    return ['triage'];
  }
  if (normalized === 'digitador / recepción' || normalized === 'recepción' || normalized === 'digitador') {
    return ['reception'];
  }
  if (
    normalized === 'radiólogo / radiología'
    || normalized === 'ecografista / ecografía'
    || normalized === 'laboratorio clínico'
    || normalized === 'técnico/a de estudios'
  ) {
    return ['diagnostics'];
  }
  if (normalized === 'farmacéutico/a') {
    return ['medicinas'];
  }
  if (normalized === 'administración') {
    return ALL_APP_VIEWS;
  }
  return null;
}

export function normalizeDocument(value) {
  return String(value ?? '').replace(/\s+/g, '').toUpperCase();
}

export function isDoctorJobTitle(jobTitle) {
  const normalized = String(jobTitle ?? '').trim().toLowerCase();
  return ['doctor / médico', 'doctor', 'médico', 'medico'].includes(normalized);
}

export function validateProfileForm(fields) {
  const errors = {};
  const firstName = String(fields.firstName ?? '').trim();
  const lastName = String(fields.lastName ?? '').trim();
  const job = String(fields.job ?? '').trim();
  const jobOther = String(fields.jobOther ?? '').trim();
  const specialty = String(fields.specialty ?? '').trim();

  if (firstName.length < 2) errors.firstName = 'Ingresa tus nombres.';
  if (lastName.length < 2) errors.lastName = 'Ingresa tus apellidos.';
  if (!job) errors.job = 'Selecciona tu cargo.';
  else if (!JOB_TITLES.includes(job)) errors.job = 'Selecciona un cargo de la lista.';
  else if (job === 'Otro' && jobOther.length < 3) errors.jobOther = 'Escribe el nombre de tu cargo.';
  // La especialidad solo es obligatoria para médicos; otros cargos
  // (digitador de recepción/turnos, enfermería, etc.) pueden dejarla vacía.
  if (isDoctorJobTitle(job) && !specialty) errors.specialty = 'Selecciona tu especialidad médica.';
  else if (specialty && !MEDICAL_SPECIALTIES.has(specialty)) errors.specialty = 'Selecciona una especialidad válida.';

  return errors;
}

export function resolveJobTitle(fields) {
  const job = String(fields.job ?? '').trim();
  return job === 'Otro' ? String(fields.jobOther ?? '').trim() : job;
}

export function validatePatientForm(fields, patients) {
  const errors = {};
  const name = String(fields.name ?? '').trim();
  const document = normalizeDocument(fields.document);
  const birthDate = String(fields.birthDate ?? '');

  if (name.length < 3) errors.name = 'Ingresa nombres y apellidos.';
  if (!/^\d{8}$/.test(document)) errors.document = 'El DNI de demostración debe tener 8 dígitos.';
  else if (patients.some((patient) => normalizeDocument(patient.document) === document)) {
    errors.document = 'Ya existe una ficha con ese documento.';
  }
  if (!birthDate) errors.birthDate = 'Ingresa la fecha de nacimiento.';
  else if (birthDate > new Date().toISOString().slice(0, 10)) {
    errors.birthDate = 'La fecha de nacimiento no puede ser futura.';
  }
  return errors;
}

function isWithin(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

export function validateTriage(fields) {
  const errors = {};
  const reason = String(fields.reason ?? '').trim();
  const doctorId = String(fields.doctorId ?? '').trim();

  if (!doctorId) errors.doctorId = 'Debes seleccionar un doctor para asignar al paciente.';
  const temperature = Number(fields.temperature);
  const systolic = Number(fields.systolic);
  const diastolic = Number(fields.diastolic);
  const pulse = Number(fields.pulse);
  const oxygen = Number(fields.oxygen);
  const weight = Number(fields.weight);
  const height = Number(fields.height);

  if (reason.length < 3) errors.reason = 'Describe brevemente el motivo de consulta.';
  if (!isWithin(temperature, 30, 45)) errors.temperature = 'Ingresa una temperatura entre 30 y 45 °C.';
  if (!isWithin(systolic, 50, 260)) errors.systolic = 'Ingresa un valor entre 50 y 260 mmHg.';
  if (!isWithin(diastolic, 30, 160)) errors.diastolic = 'Ingresa un valor entre 30 y 160 mmHg.';
  if (Number.isFinite(systolic) && Number.isFinite(diastolic) && systolic <= diastolic) {
    errors.systolic = 'La presión sistólica debe ser mayor que la diastólica.';
    errors.diastolic = 'Revisa ambos valores de presión.';
  }
  if (!isWithin(pulse, 20, 250)) errors.pulse = 'Ingresa un pulso entre 20 y 250 lpm.';
  if (!isWithin(oxygen, 50, 100)) errors.oxygen = 'Ingresa una saturación entre 50 y 100 %.';
  if (!isWithin(weight, 1, 300)) errors.weight = 'Ingresa un peso entre 1 y 300 kg.';
  if (!isWithin(height, 30, 230)) errors.height = 'Ingresa una talla entre 30 y 230 cm.';
  return errors;
}

export function validateConsultation(fields) {
  const errors = {};
  if (String(fields.notes ?? '').trim().length < 3) {
    errors.notes = 'Registra una nota de consulta antes de cerrar.';
  }
  if (String(fields.plan ?? '').trim().length < 3) {
    errors.plan = 'Registra el plan indicado por el personal antes de cerrar.';
  }
  const diagnosisCode = String(fields.diagnosisCode ?? '').trim().toUpperCase();
  if (diagnosisCode && !/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/.test(diagnosisCode)) {
    errors.diagnosisCode = 'Código CIE-10 inválido (ej.: J06.9).';
  }
  return errors;
}

export function validateDiagnosticOrder(fields, encounter) {
  const errors = {};
  const study = DIAGNOSTIC_STUDIES.find((item) => item.code === fields.studyCode);
  const indication = String(fields.indication ?? '').trim();

  if (!encounter || encounter.status !== 'consultation') {
    errors.encounterId = 'Solo se pueden solicitar estudios durante una consulta activa.';
  }
  if (!study) errors.studyCode = 'Selecciona un estudio disponible.';
  if (indication.length < 3) errors.indication = 'Describe brevemente la indicación del estudio.';
  else if (indication.length > 1000) errors.indication = 'La indicación no puede superar 1000 caracteres.';
  if (!['routine', 'urgent'].includes(fields.priority)) {
    errors.priority = 'Selecciona una prioridad válida definida por el personal.';
  }
  return errors;
}

const RESULT_IMAGE_PATTERN = /^data:image\/[a-z.+-]+;base64,[a-z0-9+/=]+$/i;

export function validateDiagnosticResult(fields) {
  const errors = {};
  const image = String(fields.resultImage ?? '').trim();
  const summary = String(fields.resultSummary ?? '').trim();
  const details = String(fields.resultDetails ?? '').trim();

  if (image) {
    if (!RESULT_IMAGE_PATTERN.test(image)) {
      errors.resultImage = 'Adjunta una imagen válida del resultado (foto o escaneo).';
    }
    if (summary.length > 240) errors.resultSummary = 'El resumen no puede superar 240 caracteres.';
    if (details.length > 10000) errors.resultDetails = 'El resultado no puede superar 10 000 caracteres.';
    return errors;
  }

  if (summary.length < 3) errors.resultSummary = 'Escanea el resultado o ingresa un resumen del resultado.';
  else if (summary.length > 240) errors.resultSummary = 'El resumen no puede superar 240 caracteres.';
  if (details.length < 3) errors.resultDetails = 'Escanea el resultado o ingresa el resultado o informe del estudio.';
  else if (details.length > 10000) errors.resultDetails = 'El resultado no puede superar 10 000 caracteres.';
  return errors;
}

export function createDiagnosticOrder(encounter, fields, sequence, now = new Date()) {
  const errors = validateDiagnosticOrder(fields, encounter);
  if (Object.keys(errors).length) throw new Error('Revisa los datos de la solicitud de estudio.');
  const study = DIAGNOSTIC_STUDIES.find((item) => item.code === fields.studyCode);

  return {
    id: `EST-${now.getFullYear()}-${String(sequence).padStart(3, '0')}`,
    encounterId: encounter.id,
    category: study.category,
    studyCode: study.code,
    studyName: study.label,
    indication: String(fields.indication).trim(),
    priority: fields.priority,
    status: 'ordered',
    orderedAt: now.toISOString(),
    collectedAt: null,
    scheduledAt: null,
    startedAt: null,
    resultedAt: null,
    reviewedAt: null,
    resultSummary: '',
    resultDetails: '',
    resultImage: '',
  };
}

export function advanceDiagnosticOrder(order, nextStatus, now = new Date()) {
  const allowedNext = {
    ordered: order.category === 'laboratory' ? ['collected'] : ['scheduled'],
    collected: ['in_progress'],
    scheduled: ['in_progress'],
  };
  if (!allowedNext[order.status]?.includes(nextStatus)) {
    throw new Error('El estudio no puede avanzar a ese estado desde su estado actual.');
  }

  const timestamp = now.toISOString();
  return {
    ...order,
    status: nextStatus,
    collectedAt: nextStatus === 'collected' ? timestamp : order.collectedAt,
    scheduledAt: nextStatus === 'scheduled' ? timestamp : order.scheduledAt,
    startedAt: nextStatus === 'in_progress' ? timestamp : order.startedAt,
    updatedAt: timestamp,
  };
}

export function recordDiagnosticResult(order, fields, now = new Date()) {
  if (order.status !== 'in_progress') {
    throw new Error('El estudio debe estar en proceso antes de registrar un resultado.');
  }
  const errors = validateDiagnosticResult(fields);
  if (Object.keys(errors).length) throw new Error('No se puede registrar un resultado incompleto.');
  const image = String(fields.resultImage ?? '').trim();
  const summary = String(fields.resultSummary ?? '').trim()
    || (image ? 'Resultado escaneado' : '');
  const details = String(fields.resultDetails ?? '').trim()
    || (image ? 'Imagen adjunta del resultado; revisa el documento escaneado.' : '');
  return {
    ...order,
    status: 'resulted',
    resultSummary: summary,
    resultDetails: details,
    resultImage: image,
    resultedAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function reviewDiagnosticOrder(order, now = new Date()) {
  if (order.status !== 'resulted') {
    throw new Error('Solo se pueden revisar estudios con resultado registrado.');
  }
  return {
    ...order,
    status: 'reviewed',
    reviewedAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function validatePrescription(fields) {
  const errors = {};
  const medication = String(fields.medication ?? '').trim();
  const dose = String(fields.dose ?? '').trim();
  const frequency = String(fields.frequency ?? '').trim();
  const duration = String(fields.duration ?? '').trim();
  const notes = String(fields.notes ?? '').trim();

  if (medication.length < 2) errors.medication = 'Ingresa el nombre de la medicina.';
  else if (medication.length > 120) errors.medication = 'El nombre no puede superar 120 caracteres.';
  if (!dose) errors.dose = 'Ingresa la dosis (ej. 1 comprimido de 500 mg).';
  else if (dose.length > 80) errors.dose = 'La dosis no puede superar 80 caracteres.';
  if (frequency.length < 3) errors.frequency = 'Ingresa la frecuencia (ej. cada 8 horas).';
  else if (frequency.length > 80) errors.frequency = 'La frecuencia no puede superar 80 caracteres.';
  if (duration.length > 120) errors.duration = 'La duración no puede superar 120 caracteres.';
  if (notes.length > 500) errors.notes = 'Las indicaciones no pueden superar 500 caracteres.';
  return errors;
}

export function createPrescription(encounter, fields, sequence, now = new Date(), prescribedBy = null) {
  const errors = validatePrescription(fields);
  if (Object.keys(errors).length) throw new Error('Revisa los datos de la prescripción.');
  return {
    id: `MED-${now.getFullYear()}-${String(sequence).padStart(3, '0')}`,
    encounterId: encounter.id,
    patientId: encounter.patientId,
    medication: String(fields.medication).trim(),
    dose: String(fields.dose).trim(),
    frequency: String(fields.frequency).trim(),
    duration: String(fields.duration ?? '').trim(),
    notes: String(fields.notes ?? '').trim(),
    status: 'active',
    prescribedAt: now.toISOString(),
    prescribedBy,
    cancelledAt: null,
    dispensedBy: null,
    dispensedAt: null,
  };
}

export function cancelPrescription(prescription, cancelledBy = null, now = new Date()) {
  if (prescription.status !== 'active') {
    throw new Error('La prescripción ya está anulada.');
  }
  return {
    ...prescription,
    status: 'cancelled',
    cancelledAt: now.toISOString(),
    cancelledBy,
  };
}

export function createDailyAssignment(state, fields, sequence, now = new Date()) {
  const { userId, area } = fields;
  if (!userId) throw new Error('Se requiere el usuario a asignar.');
  if (!DAILY_AREAS.some((item) => item.id === area)) {
    throw new Error('Selecciona un área válida.');
  }
  const assignedDate = now.toISOString().slice(0, 10);
  const existing = state.dailyAssignments.find(
    (a) => a.userId === userId && a.assignedDate === assignedDate,
  );
  if (existing) {
    Object.assign(existing, { area, assignedBy: fields.assignedBy ?? null, assignedAt: now.toISOString() });
    return existing;
  }
  const assignment = {
    id: `ASA-${now.getFullYear()}-${String(sequence).padStart(3, '0')}`,
    userId,
    area,
    assignedDate,
    assignedBy: fields.assignedBy ?? null,
    assignedAt: now.toISOString(),
  };
  state.dailyAssignments.push(assignment);
  return assignment;
}

export function getDailyAssignmentForUser(state, userId) {
  const today = new Date().toISOString().slice(0, 10);
  return state.dailyAssignments.find(
    (a) => a.userId === userId && a.assignedDate === today,
  ) ?? null;
}

export function dispensePrescription(prescription, dispensedBy, now = new Date()) {
  if (prescription.status !== 'active') {
    throw new Error('Solo se pueden dispensar prescripciones activas.');
  }
  if (prescription.dispensedAt) {
    throw new Error('Esta prescripción ya fue dispensada.');
  }
  if (!dispensedBy) {
    throw new Error('Se requiere el personal de farmacia que dispensa.');
  }
  return {
    ...prescription,
    dispensedBy,
    dispensedAt: now.toISOString(),
  };
}

export function findOpenEncounter(patientId, encounters) {
  return encounters.find((encounter) =>
    encounter.patientId === patientId && ['triage', 'consultation'].includes(encounter.status),
  ) ?? null;
}

export function createEncounter(patientId, sequence, now = new Date()) {
  return {
    id: `AT-${now.getFullYear()}-${String(sequence).padStart(3, '0')}`,
    patientId,
    status: 'triage',
    arrivedAt: now.toISOString(),
    triagedAt: null,
    closedAt: null,
    triage: null,
    notes: '',
    plan: '',
  };
}

export function createConsultationEncounter(patientId, sequence, now = new Date()) {
  return {
    ...createEncounter(patientId, sequence, now),
    status: 'consultation',
  };
}

// El personal médico puede llevar una llegada a consulta sin registro de triaje
// (urgencias o pacientes que regresan de estudios).
export function skipTriage(encounter, now = new Date()) {
  if (encounter.status !== 'triage') {
    throw new Error('La atención no está pendiente de triaje.');
  }
  return {
    ...encounter,
    status: 'consultation',
    updatedAt: now.toISOString(),
  };
}

export function saveTriage(encounter, fields, now = new Date()) {
  if (encounter.status !== 'triage') throw new Error('La atención ya no está en la cola de triaje.');
  const errors = validateTriage(fields);
  if (Object.keys(errors).length) throw new Error('No se puede guardar un triaje con datos inválidos.');
  return {
    ...encounter,
    status: 'consultation',
    triagedAt: now.toISOString(),
    doctorId: fields.doctorId || null,
    patientType: fields.patientType || null,
    triage: {
      reason: String(fields.reason).trim(),
      temperature: Number(fields.temperature),
      systolic: Number(fields.systolic),
      diastolic: Number(fields.diastolic),
      pulse: Number(fields.pulse),
      oxygen: Number(fields.oxygen),
      weight: Number(fields.weight),
      height: Number(fields.height),
    },
  };
}

export function saveConsultation(encounter, fields) {
  if (encounter.status !== 'consultation') throw new Error('La atención ya no está en la cola de consulta.');
  return {
    ...encounter,
    notes: String(fields.notes ?? '').trim(),
    plan: String(fields.plan ?? '').trim(),
    diagnosisCode: String(fields.diagnosisCode ?? '').trim().toUpperCase(),
    diagnosisName: String(fields.diagnosisName ?? '').trim(),
  };
}

export function closeEncounter(encounter, fields, now = new Date()) {
  if (encounter.status !== 'consultation') throw new Error('La atención ya no está en consulta.');
  const errors = validateConsultation(fields);
  if (Object.keys(errors).length) throw new Error('Completa la nota y el plan antes de cerrar la atención.');
  return {
    ...saveConsultation(encounter, fields),
    status: 'closed',
    closedAt: now.toISOString(),
  };
}

// Especialidades médicas que mapean a la vista de Consulta
export const MEDICAL_SPECIALTIES = new Set([
  'medicina_general', 'medicina_familiar', 'medicina_interna',
  'pediatria', 'geriatria', 'cardiologia', 'urologia',
  'traumatologia', 'ginecologia', 'obstetricia', 'dermatologia',
  'oftalmologia', 'otorrinolaringologia', 'neurologia',
  'psiquiatria', 'endocrinologia', 'gastroenterologia',
  'nefrologia', 'neumologia', 'reumatologia', 'alergologia',
  'hematologia', 'oncologia', 'cirugia_general', 'cirugia_plastica',
  'anestesiologia', 'medicina_intensiva', 'medicina_nuclear',
  'radiologia', 'patologia', 'laboratorio_clinico', 'bacteriologia',
  'banco_sangre', 'kinesiologia', 'terapia_ocupacional',
  'fonoaudiologia', 'nutricion', 'psicologia', 'trabajo_social',
  'enfermeria_general', 'enfermeria_emergencias', 'odontologia',
  'ortodoncia', 'implantologia', 'periodoncia', 'endodoncia',
  'cirugia_oral',
]);

// Áreas de soporte administrativo que mapean a Administración
export const SUPPORT_AREAS = new Set([
  'admin', 'archivo_medico', 'facturacion', 'mantenimiento',
  'seguridad', 'limpieza', 'esterilizacion',
]);

export function viewForDailyArea(areaId) {
  if (!areaId) return 'reception';
  if (areaId === 'reception') return 'reception';
  if (areaId === 'triage') return 'triage';
  if (areaId === 'consultation') return 'consultation';
  if (areaId === 'diagnostics') return 'diagnostics';
  if (areaId === 'medicinas') return 'medicinas';
  if (MEDICAL_SPECIALTIES.has(areaId)) return 'consultation';
  if (SUPPORT_AREAS.has(areaId)) return 'admin';
  return 'reception';
}

// Límites de cupo por doctor por día
export const MAX_REGULAR_PATIENTS = 20;
export const MAX_SPORADIC_PATIENTS = 2;

export function validateDoctorQuota(doctor) {
  const remainingRegular = MAX_REGULAR_PATIENTS - (doctor.patientRegular ?? 0);
  const remainingSporadic = MAX_SPORADIC_PATIENTS - (doctor.patientSporadic ?? 0);
  const canAcceptRegular = remainingRegular > 0;
  const canAcceptSporadic = remainingSporadic > 0;
  const isFull = !canAcceptRegular && !canAcceptSporadic;

  return {
    remainingRegular: Math.max(0, remainingRegular),
    remainingSporadic: Math.max(0, remainingSporadic),
    canAcceptRegular,
    canAcceptSporadic,
    isFull,
    totalCapacity: MAX_REGULAR_PATIENTS + MAX_SPORADIC_PATIENTS,
  };
}

// Cronograma: turno de atención y horario habitual de cada franja.
export const SHIFT_DEFAULT_TIMES = {
  manana: { start: '08:00', end: '14:00', label: 'Mañana' },
  tarde: { start: '14:00', end: '20:00', label: 'Tarde' },
  noche: { start: '19:00', end: '23:00', label: 'Noche' },
};

export const WEEKDAY_LABELS = {
  1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves', 5: 'Viernes', 6: 'Sábado', 7: 'Domingo',
};

// Día de la semana ISO (1 = lunes … 7 = domingo) para una fecha YYYY-MM-DD.
export function isoWeekday(dateIso) {
  const day = new Date(`${dateIso}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDaysToIso(dateIso, days) {
  const date = new Date(`${dateIso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Primera fecha >= dateIso cuyo día ISO es `weekday` (1=lun … 7=dom).
export function weekdayOnOrAfter(dateIso, weekday) {
  const diff = (weekday - isoWeekday(dateIso) + 7) % 7;
  return addDaysToIso(dateIso, diff);
}

// `count` días de semana consecutivos desde `startWeekday` (con vuelta 7→1).
export function consecutiveWeekdays(startWeekday, count) {
  return Array.from({ length: count }, (_, index) => ((startWeekday - 1 + index) % 7) + 1);
}

// Ventana de la semana laboral: `days` fechas desde el próximo inicio elegido.
export function workWeekWindow(dateIso, weekStart, days = 7) {
  const start = weekdayOnOrAfter(dateIso, weekStart);
  return Array.from({ length: days }, (_, index) => addDaysToIso(start, index));
}

export function shiftLabel(shift) {
  return SHIFT_DEFAULT_TIMES[shift]?.label ?? shift ?? '';
}

// Turnos por día: capacidad total del doctor (regulares + esporádicos).
// Hoy cuentan además las atenciones ya registradas; en días futuros, solo turnos.
export function appointmentAvailability(doctor, appointments, date, today) {
  const capacity = MAX_REGULAR_PATIENTS + MAX_SPORADIC_PATIENTS;
  const bookedAppointments = (appointments ?? []).filter(
    (item) => item.doctorId === doctor.userId && item.date === date && item.status === 'scheduled',
  ).length;
  const todayEncounters = date === today ? (doctor.totalPatients ?? 0) : 0;
  const booked = bookedAppointments + todayEncounters;
  const available = Math.max(0, capacity - booked);
  return { capacity, booked, available, isFull: available <= 0 };
}

export function doctorQuotaLabel(doctor) {
  const quota = validateDoctorQuota(doctor);
  const used = doctor.totalPatients ?? 0;
  const remaining = quota.remainingRegular + quota.remainingSporadic;
  return {
    label: `${used} / ${quota.totalCapacity} pacientes`,
    remaining,
    isFull: quota.isFull,
    remainingRegular: quota.remainingRegular,
    remainingSporadic: quota.remainingSporadic,
  };
}
