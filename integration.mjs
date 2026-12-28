// Integración HL7 v2 / FHIR R4 / DICOM (núcleo puro, sin dependencias).
// Lo usa la Edge Function hospital-integration y la app (DICOM en navegador
// y exportación HL7). Probado en tests/integration.test.mjs.

const segmentSplit = (text) => String(text ?? '').split(/\r\n|\r|\n/).filter(Boolean);

function hl7DateToIso(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

/**
 * Parsea un mensaje HL7 v2 mínimo: tipo (MSH-9), PID, OBR y todos los OBX.
 * Las fechas HL7 (AAAAMMDD) se convierten a ISO. No valida checksum.
 */
export function parseHL7(text) {
  const segments = segmentSplit(text).map((line) => line.split('|'));
  const byName = (name) => segments.find((segment) => segment[0] === name);
  const msh = byName('MSH');
  const pid = byName('PID');
  const obr = byName('OBR');

  const patientId = pid?.[3]?.split('^')[0]?.trim() || null;
  const family = pid?.[5]?.split('^')[0]?.trim() || '';
  const given = pid?.[5]?.split('^')[1]?.trim() || '';
  const sexCode = pid?.[8]?.trim() || '';

  return {
    type: msh?.[8]?.trim() || null,
    patient: patientId ? {
      id: patientId,
      documentNumber: patientId,
      fullName: [given, family].filter(Boolean).join(' ') || patientId,
      birthDate: hl7DateToIso(pid?.[7]),
      sex: sexCode === 'F' ? 'Femenino' : sexCode === 'M' ? 'Masculino' : (sexCode || null),
    } : null,
    order: obr ? {
      placerNumber: obr[3]?.trim() || null,
      studyCode: obr[4]?.split('^')[0]?.trim() || null,
      studyName: obr[4]?.split('^')[1]?.trim() || obr[4]?.trim() || null,
    } : null,
    results: segments.filter((segment) => segment[0] === 'OBX').map((segment) => ({
      code: segment[3]?.split('^')[0]?.trim() || null,
      name: segment[3]?.split('^')[1]?.trim() || segment[3]?.trim() || null,
      value: segment[5]?.trim() || '',
      units: segment[6]?.split('^')[0]?.trim() || '',
    })),
  };
}

// Mapea el código/nombre externo (HL7 OBR-4) al catálogo cerrado del sistema.
export function hl7StudyCatalog(code, name) {
  const text = `${code ?? ''} ${name ?? ''}`.toLowerCase();
  if (/torax|chest/.test(text)) return { category: 'imaging', studyCode: 'chest-xray' };
  if (/extremidad|extremity/.test(text)) return { category: 'imaging', studyCode: 'extremity-xray' };
  if (/urocultivo|urine-culture|culture/.test(text)) return { category: 'laboratory', studyCode: 'urine-culture' };
  if (/orina|urinalysis|urine/.test(text)) return { category: 'laboratory', studyCode: 'urinalysis' };
  if (/glucosa|glucose/.test(text)) return { category: 'laboratory', studyCode: 'glucose' };
  return { category: 'laboratory', studyCode: 'hemogram' };
}

export function buildHL7ResultMessage({ patient, order, sentAt = new Date() }) {
  const stamp = sentAt.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const datePart = stamp.slice(0, 8);
  const nameParts = String(patient?.name ?? '').trim().split(/\s+/).filter(Boolean);
  const family = nameParts.length > 1 ? nameParts[0] : (nameParts[0] ?? '');
  const given = nameParts.slice(1).join(' ');
  const birth = String(patient?.birthDate ?? '').replace(/-/g, '');
  const sex = patient?.sex === 'Femenino' ? 'F' : patient?.sex === 'Masculino' ? 'M' : '';
  const lines = [
    `MSH|^~\\&|SISTEMA_SALUD|HOSPITAL|LABORATORIO|HOSPITAL|${stamp}||ORU^R01|${Date.now()}|P|2.5`,
    `PID|1||${patient?.document ?? ''}^^^DNI||${family}^${given}||${birth}|${sex}`,
    `OBR|1|${order?.id ?? ''}||${order?.studyCode ?? ''}^${order?.studyName ?? ''}`,
    `OBX|1|ST|${order?.studyCode ?? ''}^${order?.studyName ?? ''}||${String(order?.resultSummary ?? '').replace(/\|/g, ' ')}`,
  ];
  void datePart;
  return lines.join('\r');
}

const fhirReference = (type, id) => (id ? { reference: `${type}/${id}` } : undefined);

export function buildFhirPatient(row) {
  const [family = '', ...givenParts] = String(row.full_name ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    resourceType: 'Patient',
    id: row.id,
    identifier: row.document_number
      ? [{ use: 'usual', type: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0203', code: 'NI' }] }, value: row.document_number }]
      : [],
    name: [{ family, given: givenParts }],
    gender: row.sex === 'Femenino' ? 'female' : row.sex === 'Masculino' ? 'male' : 'unknown',
    birthDate: row.birth_date ?? undefined,
  };
}

export function buildFhirAppointment(row) {
  return {
    resourceType: 'Appointment',
    id: row.id,
    status: row.status === 'cancelled' ? 'cancelled' : row.status === 'attended' ? 'fulfilled' : 'booked',
    serviceType: row.specialty ? { coding: [{ code: row.specialty }] } : undefined,
    participant: [
      { actor: fhirReference('Patient', row.patient_id), status: 'accepted' },
      { actor: fhirReference('Practitioner', row.doctor_id), status: 'accepted' },
    ],
    start: row.appointment_time ? `${row.appointment_date}T${String(row.appointment_time).slice(0, 8)}` : `${row.appointment_date}T08:00:00`,
  };
}

export function buildFhirDiagnosticReport(order, patient) {
  return {
    resourceType: 'DiagnosticReport',
    id: order.id,
    status: order.status === 'reviewed' ? 'final' : order.status === 'resulted' ? 'registered' : 'registered',
    category: [{ coding: [{ code: order.category ?? 'laboratory' }] }],
    code: order.studyCode ? { coding: [{ code: order.studyCode, display: order.studyName ?? undefined }] } : {},
    subject: fhirReference('Patient', patient?.id),
    encounter: fhirReference('Encounter', order.encounterId),
    effectiveDateTime: order.resultedAt ?? order.orderedAt ?? undefined,
    conclusion: order.resultSummary || undefined,
  };
}

const VITAL_DEFS = [
  ['temperature', '8310-5', 'Temperature', 'Cel'],
  ['systolic', '8480-6', 'Systolic blood pressure', 'mmHg'],
  ['diastolic', '8462-4', 'Diastolic blood pressure', 'mmHg'],
  ['pulse', '8867-4', 'Heart rate', '/min'],
  ['oxygen', '2708-6', 'Oxygen saturation', '%'],
  ['weight', '29463-7', 'Body weight', 'kg'],
  ['height', '8302-2', 'Body height', 'cm'],
];

export function buildFhirObservations(encounter) {
  if (!encounter?.triage) return [];
  return VITAL_DEFS
    .filter(([field]) => encounter.triage[field] !== null && encounter.triage[field] !== undefined && encounter.triage[field] !== '')
    .map(([field, code, display, unit], index) => ({
      resourceType: 'Observation',
      id: `${encounter.id}-obs-${index}`,
      status: 'final',
      category: [{ coding: [{ code: 'vital-signs' }] }],
      code: { coding: [{ system: 'http://loinc.org', code, display }] },
      subject: fhirReference('Patient', encounter.patientId),
      encounter: fhirReference('Encounter', encounter.id),
      effectiveDateTime: encounter.triagedAt ?? undefined,
      valueQuantity: { value: Number(encounter.triage[field]), unit, system: 'http://unitsofmeasure.org' },
    }));
}

/**
 * DICOM Part 10 mínimo: busca DICM, recorre el dataset (VR explícito o
 * implícito, little endian) y extrae metadatos clave. No decodifica píxeles.
 */
export function parseDicomHeader(buffer) {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');
  const readTag = (offset) => [bytes[offset] | (bytes[offset + 1] << 8), bytes[offset + 2] | (bytes[offset + 3] << 8)];
  const findDicom = () => {
    for (let i = 128; i < bytes.length - 4; i++) {
      if (bytes[i] === 0x44 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x43 && bytes[i + 3] === 0x4d) return i + 4;
    }
    return -1;
  };

  let offset = findDicom();
  if (offset < 0) throw new Error('El archivo no es un DICOM válido (falta la marca DICM).');

  const wanted = new Map([
    ['0008,0018', 'sopInstanceUid'],
    ['0008,0020', 'studyDate'],
    ['0008,0060', 'modality'],
    ['0010,0010', 'patientName'],
    ['0010,0020', 'patientId'],
    ['0010,0030', 'birthDate'],
    ['0010,0040', 'sex'],
    ['0028,0010', 'rows'],
    ['0028,0011', 'columns'],
  ]);
  const result = {};
  let explicitVr = true;
  const longVr = new Set(['OB', 'OW', 'OF', 'SQ', 'UC', 'UR', 'UT', 'UN']);
  const view = new DataView(buffer);

  // Primero el meta (grupo 0002, VR explícito) para saber la sintaxis del dataset.
  while (offset + 8 <= bytes.length) {
    const [group, element] = readTag(offset);
    const vr = decoder.decode(bytes.slice(offset + 4, offset + 6));
    let length;
    let headerSize;
    if (longVr.has(vr)) {
      length = view.getUint32(offset + 8, true);
      headerSize = 12;
    } else {
      length = view.getUint16(offset + 6, true);
      headerSize = 8;
    }
    const valueStart = offset + headerSize;
    const key = `${group.toString(16).padStart(4, '0')},${element.toString(16).padStart(4, '0')}`;
    if (key === '0002,0010') {
      const syntax = decoder.decode(bytes.slice(valueStart, valueStart + length)).replace(/\0/g, '').trim();
      explicitVr = syntax !== '1.2.840.10008.1.2'; // 1.2 = VR implícito LE
    }
    if (length === 0xffffffff) break;
    if (group !== 0x0002) break;
    offset = valueStart + length;
  }

  while (offset + 8 <= bytes.length) {
    const [group, element] = readTag(offset);
    let length;
    let headerSize;
    if (explicitVr) {
      const vr = decoder.decode(bytes.slice(offset + 4, offset + 6));
      if (longVr.has(vr)) {
        length = view.getUint32(offset + 8, true);
        headerSize = 12;
      } else {
        length = view.getUint16(offset + 6, true);
        headerSize = 8;
      }
    } else {
      length = view.getUint32(offset + 4, true);
      headerSize = 8;
    }
    if (length === 0xffffffff) break; // pixel data encapsulado: los tags ya pasaron
    const valueStart = offset + headerSize;
    const key = `${group.toString(16).padStart(4, '0')},${element.toString(16).padStart(4, '0')}`;
    const field = wanted.get(key);
    if (field && valueStart + length <= bytes.length) {
      if (field === 'rows' || field === 'columns') {
        result[field] = length >= 2 ? view.getUint16(valueStart, true) : null;
      } else {
        result[field] = decoder.decode(bytes.slice(valueStart, valueStart + length)).replace(/\0+$/, '').trim();
      }
    }
    offset = valueStart + length;
  }
  return result;
}
