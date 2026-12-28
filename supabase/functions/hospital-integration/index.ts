// Integración HL7 v2 / FHIR R4 — se despliega como Edge Function
// `hospital-integration`. Rutas (relativas a la URL de la función):
//   GET  /fhir/Patient?identifier=<DNI>
//   GET  /fhir/Patient/<id>
//   GET  /fhir/Appointment?date=YYYY-MM-DD
//   POST /fhir/Appointment
//   GET  /fhir/DiagnosticReport
//   GET  /fhir/Observation?patient=<id>
//   POST /hl7            (ADT^A04 crea/actualiza paciente, ORM^O01 crea
//                         estudio, ORU^R01 registra resultado de laboratorio)
// Seguridad: usa la clave de servicio SOLO en el servidor. Si se define el
// secreto FHIR_API_KEY, exige la cabecera x-api-key en todas las rutas.
// En producción: definir FHIR_API_KEY y no exponer la función sin ella.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  parseHL7,
  buildFhirPatient,
  buildFhirAppointment,
  buildFhirDiagnosticReport,
  buildFhirObservations,
  hl7StudyCatalog,
} from '../../../integration.mjs';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const sharedKey = Deno.env.get('FHIR_API_KEY') ?? '';
const db = createClient(url, serviceKey);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, x-api-key, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/fhir+json',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const bundle = (resourceType: string, resources: unknown[]) => ({
  resourceType: 'Bundle',
  type: 'searchset',
  total: resources.length,
  entry: resources.map((resource) => ({ resource })),
});

async function searchPatients(searchParams: URLSearchParams) {
  let query = db.from('patients').select('*').order('full_name').limit(100);
  const identifier = searchParams.get('identifier');
  const id = searchParams.get('_id');
  if (identifier) query = query.eq('document_number', identifier);
  if (id) query = query.eq('id', id);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).map(buildFhirPatient);
}

async function handleFhir(req: Request, parts: string[]) {
  const urlObj = new URL(req.url);
  const [resource, resourceId] = parts;

  if (resource === 'Patient' && req.method === 'GET') {
    if (resourceId) {
      const patients = await searchPatients(new URLSearchParams({ _id: resourceId }));
      return patients[0] ? json(patients[0]) : json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found' }] }, 404);
    }
    return json(bundle('Patient', await searchPatients(urlObj.searchParams)));
  }

  if (resource === 'Appointment' && req.method === 'GET') {
    let query = db.from('appointments').select('*').order('appointment_date').limit(200);
    const date = urlObj.searchParams.get('date');
    if (date) query = query.eq('appointment_date', date);
    const { data, error } = await query;
    if (error) throw error;
    return json(bundle('Appointment', (data ?? []).map(buildFhirAppointment)));
  }

  if (resource === 'Appointment' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const patientRef = (body.participant ?? []).find((p: any) => String(p.actor?.reference ?? '').startsWith('Patient/'));
    const doctorRef = (body.participant ?? []).find((p: any) => String(p.actor?.reference ?? '').startsWith('Practitioner/'));
    const start = String(body.start ?? '');
    const payload = {
      patient_id: String(patientRef?.actor?.reference ?? '').split('/')[1],
      doctor_id: String(doctorRef?.actor?.reference ?? '').split('/')[1],
      specialty: body.serviceType?.coding?.[0]?.code ?? 'medicina_general',
      appointment_date: start.slice(0, 10),
      appointment_time: start.slice(11, 19) || '08:00:00',
      status: 'scheduled',
    };
    if (!payload.patient_id || !payload.doctor_id || !payload.appointment_date) {
      return json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'invalid', diagnostics: 'Falta Patient/Practitioner en participant o start válido.' }] }, 422);
    }
    const { data, error } = await db.from('appointments').insert(payload).select('*').single();
    if (error) return json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'exception', diagnostics: error.message }] }, 422);
    return json(buildFhirAppointment(data), 201);
  }

  if (resource === 'DiagnosticReport' && req.method === 'GET') {
    const { data, error } = await db.from('diagnostic_orders')
      .select('*').in('status', ['resulted', 'reviewed']).order('ordered_at', { ascending: false }).limit(100);
    if (error) throw error;
    const reports = [];
    for (const order of data ?? []) {
      const { data: encounter } = await db.from('encounters').select('patient_id').eq('id', order.encounter_id).maybeSingle();
      const mapped = {
        ...order,
        encounterId: order.encounter_id,
        studyCode: order.study_code,
        studyName: order.study_name,
        resultedAt: order.resulted_at,
        orderedAt: order.ordered_at,
        resultSummary: order.result_summary,
      };
      reports.push(buildFhirDiagnosticReport(mapped, encounter ? { id: encounter.patient_id } : null));
    }
    return json(bundle('DiagnosticReport', reports));
  }

  if (resource === 'Observation' && req.method === 'GET') {
    const patientId = urlObj.searchParams.get('patient');
    let query = db.from('encounters')
      .select('id, patient_id, status, triaged_at, triage:triage_records(reason, temperature_c, systolic_mmhg, diastolic_mmhg, pulse_bpm, oxygen_saturation_pct, weight_kg, height_cm)')
      .not('triaged_at', 'is', null).order('triaged_at', { ascending: false }).limit(50);
    if (patientId) query = query.eq('patient_id', patientId);
    const { data, error } = await query;
    if (error) throw error;
    const observations = (data ?? []).flatMap((row: any) => buildFhirObservations({
      id: row.id,
      patientId: row.patient_id,
      triagedAt: row.triaged_at,
      triage: row.triage ? {
        temperature: row.triage.temperature_c, systolic: row.triage.systolic_mmhg,
        diastolic: row.triage.diastolic_mmhg, pulse: row.triage.pulse_bpm,
        oxygen: row.triage.oxygen_saturation_pct, weight: row.triage.weight_kg, height: row.triage.height_cm,
      } : null,
    }));
    return json(bundle('Observation', observations));
  }

  return json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found', diagnostics: `Ruta no soportada: ${parts.join('/')}` }] }, 404);
}

async function findPatientByDocument(documentNumber: string) {
  const { data } = await db.from('patients').select('*').eq('document_number', documentNumber).maybeSingle();
  return data;
}

async function handleHl7(req: Request) {
  const text = await req.text();
  const message = parseHL7(text);
  if (!message.patient?.documentNumber && !message.type) {
    return json({ ok: false, error: 'Mensaje HL7 no reconocible (faltan MSH/PID).' }, 400);
  }

  if (message.type?.startsWith('ADT')) {
    const existing = await findPatientByDocument(message.patient.documentNumber);
    const payload = {
      document_number: message.patient.documentNumber,
      full_name: message.patient.fullName,
      birth_date: message.patient.birthDate,
      sex: message.patient.sex === 'Masculino' || message.patient.sex === 'Femenino' ? message.patient.sex : null,
    };
    if (existing) {
      const { data, error } = await db.from('patients').update(payload).eq('id', existing.id).select('id').single();
      if (error) throw error;
      return json({ ok: true, patientId: data.id, action: 'updated' }, 200);
    }
    const { data, error } = await db.from('patients').insert(payload).select('id').single();
    if (error) throw error;
    return json({ ok: true, patientId: data.id, action: 'created' }, 201);
  }

  if (message.type?.startsWith('ORM')) {
    const patient = await findPatientByDocument(message.patient?.documentNumber ?? '');
    if (!patient) return json({ ok: false, error: 'Paciente no encontrado para el ORM.' }, 404);
    let { data: encounter } = await db.from('encounters')
      .select('id').eq('patient_id', patient.id).neq('status', 'closed')
      .order('arrived_at', { ascending: false }).limit(1).maybeSingle();
    if (!encounter) {
      const { data: created, error } = await db.from('encounters')
        .insert({ patient_id: patient.id, status: 'triage' }).select('id').single();
      if (error) throw error;
      encounter = created;
    }
    const catalog = hl7StudyCatalog(message.order?.studyCode, message.order?.studyName);
    const { data: order, error } = await db.from('diagnostic_orders').insert({
      encounter_id: encounter.id,
      category: catalog.category,
      study_code: catalog.studyCode,
      study_name: message.order?.studyName || message.order?.studyCode || 'Estudio',
      indication: 'Solicitud recibida por HL7 ORM',
      priority: 'routine',
      status: 'ordered',
    }).select('id').single();
    if (error) throw error;
    return json({ ok: true, orderId: order.id }, 201);
  }

  if (message.type?.startsWith('ORU')) {
    let order: any = null;
    const placer = message.order?.placerNumber ?? '';
    if (/^[0-9a-f-]{36}$/i.test(placer)) {
      const { data } = await db.from('diagnostic_orders').select('*').eq('id', placer).maybeSingle();
      order = data;
    }
    if (!order) {
      const patient = await findPatientByDocument(message.patient?.documentNumber ?? '');
      if (!patient) return json({ ok: false, error: 'Paciente no encontrado para el ORU.' }, 404);
      const { data: encounters } = await db.from('encounters').select('id').eq('patient_id', patient.id);
      const ids = (encounters ?? []).map((row: any) => row.id);
      const { data } = await db.from('diagnostic_orders').select('*')
        .in('encounter_id', ids).in('status', ['ordered', 'collected', 'scheduled', 'in_progress'])
        .order('ordered_at', { ascending: false }).limit(1).maybeSingle();
      order = data;
    }
    if (!order) return json({ ok: false, error: 'No se encontró un estudio pendiente para ese paciente.' }, 404);
    const summary = message.results.map((r) => `${r.name ?? r.code ?? 'Resultado'}: ${r.value} ${r.units}`.trim()).join('\n');
    const { error } = await db.from('diagnostic_orders').update({
      status: 'resulted',
      result_summary: summary,
      result_details: summary,
      resulted_at: new Date().toISOString(),
    }).eq('id', order.id);
    if (error) throw error;
    return json({ ok: true, orderId: order.id, status: 'resulted' });
  }

  return json({ ok: false, error: `Tipo HL7 no soportado: ${message.type}` }, 400);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (sharedKey && req.headers.get('x-api-key') !== sharedKey) {
    return json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'security', diagnostics: 'x-api-key inválida.' }] }, 401);
  }
  const path = new URL(req.url).pathname.split('/').filter(Boolean);
  const root = path[path.length - 1] === 'hospital-integration' ? [] : path.slice(path.indexOf('hospital-integration') + 1);
  try {
    if (root[0] === 'hl7') return await handleHl7(req);
    return await handleFhir(req, root[0] === 'fhir' ? root.slice(1) : root);
  } catch (error) {
    return json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'exception', diagnostics: String((error as Error)?.message ?? error) }] }, 500);
  }
});
