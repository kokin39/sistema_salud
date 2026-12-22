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
      },
    ],
    page: 'reception',
    selectedPatientId: patients[0].id,
    selectedEncounterId: null,
    selectedRecordId: encounters[0].id,
    search: '',
    showPatientForm: false,
    nextEncounterNumber: 1,
    nextDiagnosticOrderSequence: 1,
    selectedDiagnosticOrderId: 'EST-DEMO-923',
    diagnosticFilter: 'all',
    menuOpen: false,
    toast: '',
  };
}

export function normalizeDocument(value) {
  return String(value ?? '').replace(/\s+/g, '').toUpperCase();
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

export function validateDiagnosticResult(fields) {
  const errors = {};
  const summary = String(fields.resultSummary ?? '').trim();
  const details = String(fields.resultDetails ?? '').trim();

  if (summary.length < 3) errors.resultSummary = 'Ingresa un resumen del resultado.';
  else if (summary.length > 240) errors.resultSummary = 'El resumen no puede superar 240 caracteres.';
  if (details.length < 3) errors.resultDetails = 'Ingresa el resultado o informe del estudio.';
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
  return {
    ...order,
    status: 'resulted',
    resultSummary: String(fields.resultSummary).trim(),
    resultDetails: String(fields.resultDetails).trim(),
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

export function saveTriage(encounter, fields, now = new Date()) {
  if (encounter.status !== 'triage') throw new Error('La atención ya no está en la cola de triaje.');
  const errors = validateTriage(fields);
  if (Object.keys(errors).length) throw new Error('No se puede guardar un triaje con datos inválidos.');
  return {
    ...encounter,
    status: 'consultation',
    triagedAt: now.toISOString(),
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
