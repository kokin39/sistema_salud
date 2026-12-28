import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHL7,
  buildHL7ResultMessage,
  buildFhirPatient,
  buildFhirAppointment,
  buildFhirDiagnosticReport,
  buildFhirObservations,
  parseDicomHeader,
  hl7StudyCatalog,
} from '../integration.mjs';

const ADT = [
  'MSH|^~\\&|ADM|HOSPITAL|LAB|HOSPITAL|20261228090000||ADT^A04|1|P|2.5',
  'PID|1||12345678^^^DNI||PEREZ^JUAN||19900517|M',
].join('\r');

const ORU = [
  'MSH|^~\\&|LAB|HOSPITAL|SISTEMA|HOSPITAL|20261228100000||ORU^R01|2|P|2.5',
  'PID|1||12345678^^^DNI||PEREZ^JUAN||19900517|M',
  'OBR|1|abc123||LAB-HEM^Hemograma completo',
  'OBX|1|NM|718-7^Hemoglobina||13.5|g/dL',
  'OBX|2|NM|6690-2^Leucocitos||7.2|10^3/uL',
].join('\r');

test('HL7 ADT parses patient identity and ISO birth date', () => {
  const parsed = parseHL7(ADT);
  assert.equal(parsed.type, 'ADT^A04');
  assert.deepEqual(parsed.patient, {
    id: '12345678',
    documentNumber: '12345678',
    fullName: 'JUAN PEREZ',
    birthDate: '1990-05-17',
    sex: 'Masculino',
  });
});

test('external study codes map to the closed catalog', () => {
  assert.deepEqual(hl7StudyCatalog('LAB-HEM', 'Hemograma completo'), { category: 'laboratory', studyCode: 'hemogram' });
  assert.deepEqual(hl7StudyCatalog('GLU', 'Glucosa en sangre'), { category: 'laboratory', studyCode: 'glucose' });
  assert.deepEqual(hl7StudyCatalog('RX-TORAX', 'Radiografía de tórax'), { category: 'imaging', studyCode: 'chest-xray' });
});

test('HL7 ORU parses order and observation results', () => {
  const parsed = parseHL7(ORU);
  assert.equal(parsed.order.studyCode, 'LAB-HEM');
  assert.equal(parsed.results.length, 2);
  assert.equal(parsed.results[0].value, '13.5');
  assert.equal(parsed.results[0].units, 'g/dL');
});

test('FHIR builders produce Patient Appointment DiagnosticReport and Observations', () => {
  const patient = buildFhirPatient({ id: 'p1', document_number: '12345678', full_name: 'JUAN PEREZ', birth_date: '1990-05-17', sex: 'Masculino' });
  assert.equal(patient.resourceType, 'Patient');
  assert.equal(patient.name[0].family, 'JUAN');

  const appointment = buildFhirAppointment({ id: 'a1', patient_id: 'p1', doctor_id: 'd1', specialty: 'pediatria', appointment_date: '2026-12-29', appointment_time: '09:30:00', status: 'scheduled' });
  assert.equal(appointment.status, 'booked');
  assert.equal(appointment.start, '2026-12-29T09:30:00');

  const report = buildFhirDiagnosticReport(
    { id: 'o1', category: 'laboratory', studyCode: 'LAB-HEM', studyName: 'Hemograma', encounterId: 'e1', resultedAt: '2026-12-28T10:00:00Z', status: 'resulted', resultSummary: 'Ok' },
    { id: 'p1' },
  );
  assert.equal(report.resourceType, 'DiagnosticReport');
  assert.equal(report.subject.reference, 'Patient/p1');

  const observations = buildFhirObservations({
    id: 'e1', patientId: 'p1', triagedAt: '2026-12-28T08:00:00Z',
    triage: { temperature: 36.6, systolic: 118, oxygen: 98 },
  });
  assert.equal(observations.length, 3);
  assert.equal(observations[0].valueQuantity.value, 36.6);
});

test('outbound HL7 ORU message carries patient and result', () => {
  const message = buildHL7ResultMessage({
    patient: { name: 'Juan Perez', document: '12345678', birthDate: '1990-05-17', sex: 'Masculino' },
    order: { id: 'o1', studyCode: 'LAB-HEM', studyName: 'Hemograma completo', resultSummary: 'Hemoglobina 13.5' },
  });
  assert.match(message, /ORU\^R01/);
  assert.match(message, /12345678/);
  assert.match(message, /Hemoglobina 13\.5/);
});

function dicomElement(group, element, vr, valueBytes) {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  view.setUint16(0, group, true);
  view.setUint16(2, element, true);
  header[4] = vr.charCodeAt(0);
  header[5] = vr.charCodeAt(1);
  view.setUint16(6, valueBytes.length, true);
  const out = new Uint8Array(8 + valueBytes.length);
  out.set(header, 0);
  out.set(valueBytes, 8);
  return out;
}

function buildTestDicom() {
  const encoder = new TextEncoder();
  const chunks = [new Uint8Array(128), encoder.encode('DICM')];
  const push = (bytes) => chunks.push(bytes);
  // Meta: (0002,0000) UL longitud y (0002,0010) UI sintaxis VR explícito
  const metaBody = dicomElement(0x0002, 0x0010, 'UI', encoder.encode('1.2.840.10008.1.2.1\0'));
  const metaLength = dicomElement(0x0002, 0x0000, 'UL', new Uint8Array(4));
  new DataView(metaLength.buffer).setUint32(8, metaBody.length, true);
  push(metaLength); push(metaBody);
  push(dicomElement(0x0010, 0x0010, 'PN', encoder.encode('Doe^John ')));
  push(dicomElement(0x0010, 0x0020, 'LO', encoder.encode('12345 ')));
  push(dicomElement(0x0008, 0x0060, 'CS', encoder.encode('CT')));
  push(dicomElement(0x0008, 0x0018, 'UI', encoder.encode('1.2.3.4\0')));
  const rows = new Uint8Array(2);
  new DataView(rows.buffer).setUint16(0, 512, true);
  push(dicomElement(0x0028, 0x0010, 'US', rows));
  const pixelHeader = new Uint8Array(12);
  const pixelView = new DataView(pixelHeader.buffer);
  pixelView.setUint16(0, 0x7fe0, true);
  pixelView.setUint16(2, 0x0010, true);
  pixelHeader[4] = 0x4f; pixelHeader[5] = 0x42; // OB
  pixelView.setUint32(8, 0xffffffff, true);
  push(pixelHeader);

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new ArrayBuffer(total);
  const all = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return buffer;
}

test('DICOM header parser extracts patient modality and image size', () => {
  const meta = parseDicomHeader(buildTestDicom());
  assert.equal(meta.patientName, 'Doe^John');
  assert.equal(meta.patientId, '12345');
  assert.equal(meta.modality, 'CT');
  assert.equal(meta.sopInstanceUid, '1.2.3.4');
  assert.equal(meta.rows, 512);
});
