const ENCOUNTER_SELECT = `
  id,
  patient_id,
  status,
  arrived_at,
  triaged_at,
  closed_at,
  triage:triage_records (
    reason,
    temperature_c,
    systolic_mmhg,
    diastolic_mmhg,
    pulse_bpm,
    oxygen_saturation_pct,
    weight_kg,
    height_cm
  ),
  consultation:consultation_records (
    notes,
    plan
  )
`;

function oneRelation(value) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export function mapPatient(row) {
  return {
    id: row.id,
    name: row.full_name,
    document: row.document_number,
    birthDate: row.birth_date,
    phone: row.phone ?? '',
    sex: row.sex ?? '',
  };
}

export function mapEncounter(row) {
  const triage = oneRelation(row.triage);
  const consultation = oneRelation(row.consultation);

  return {
    id: row.id,
    patientId: row.patient_id,
    status: row.status,
    arrivedAt: row.arrived_at,
    triagedAt: row.triaged_at,
    closedAt: row.closed_at,
    triage: triage ? {
      reason: triage.reason,
      temperature: Number(triage.temperature_c),
      systolic: triage.systolic_mmhg,
      diastolic: triage.diastolic_mmhg,
      pulse: triage.pulse_bpm,
      oxygen: triage.oxygen_saturation_pct,
      weight: Number(triage.weight_kg),
      height: Number(triage.height_cm),
    } : null,
    notes: consultation?.notes ?? '',
    plan: consultation?.plan ?? '',
  };
}

export function mapDiagnosticOrder(row) {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    category: row.category,
    studyCode: row.study_code,
    studyName: row.study_name,
    indication: row.indication,
    priority: row.priority,
    status: row.status,
    orderedBy: row.ordered_by,
    orderedAt: row.ordered_at,
    collectedAt: row.collected_at,
    scheduledAt: row.scheduled_at,
    startedAt: row.started_at,
    resultSummary: row.result_summary ?? '',
    resultDetails: row.result_details ?? '',
    resultImage: row.result_image ?? '',
    resultedAt: row.resulted_at,
    resultEnteredBy: row.result_entered_by,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
    updatedAt: row.updated_at,
  };
}

export function mapPrescription(row) {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    medication: row.medication,
    dose: row.dose ?? '',
    frequency: row.frequency ?? '',
    duration: row.duration ?? '',
    notes: row.notes ?? '',
    status: row.status,
    prescribedAt: row.prescribed_at,
    cancelledAt: row.cancelled_at ?? null,
  };
}

export function createSupabaseRepository(client) {
  return {
    async getProfile(userId) {
      const { data, error } = await client
        .from('staff_profiles')
        .select('user_id, full_name, app_role')
        .eq('user_id', userId)
        .single();
      if (error) throw error;
      return data;
    },

    async getWorkspace() {
      const [patientsResult, encountersResult, diagnosticOrdersResult, prescriptionsResult] = await Promise.all([
        client
          .from('patients')
          .select('id, document_number, full_name, birth_date, sex, phone')
          .order('full_name'),
        client
          .from('encounters')
          .select(ENCOUNTER_SELECT)
          .order('arrived_at'),
        client
          .from('diagnostic_orders')
          .select('id, encounter_id, category, study_code, study_name, indication, priority, status, ordered_by, ordered_at, collected_at, scheduled_at, started_at, result_summary, result_details, result_image, resulted_at, result_entered_by, reviewed_at, reviewed_by, updated_at')
          .order('ordered_at', { ascending: false }),
        client
          .from('prescriptions')
          .select('id, encounter_id, medication, dose, frequency, duration, notes, status, prescribed_by, prescribed_at, cancelled_at, cancelled_by, updated_at')
          .order('prescribed_at', { ascending: false }),
      ]);

      if (patientsResult.error) throw patientsResult.error;
      if (encountersResult.error) throw encountersResult.error;
      if (diagnosticOrdersResult.error) throw diagnosticOrdersResult.error;
      if (prescriptionsResult.error) throw prescriptionsResult.error;

      return {
        patients: patientsResult.data.map(mapPatient),
        encounters: encountersResult.data.map(mapEncounter),
        diagnosticOrders: diagnosticOrdersResult.data.map(mapDiagnosticOrder),
        prescriptions: prescriptionsResult.data.map(mapPrescription),
      };
    },

    async createPatient(fields) {
      const { data, error } = await client
        .from('patients')
        .insert({
          document_number: fields.document,
          full_name: fields.name,
          birth_date: fields.birthDate,
          sex: fields.sex || null,
          phone: fields.phone || null,
        })
        .select('id, document_number, full_name, birth_date, sex, phone')
        .single();
      if (error) throw error;
      return mapPatient(data);
    },

    async createEncounter(patientId) {
      const { data, error } = await client
        .from('encounters')
        .insert({ patient_id: patientId, status: 'triage' })
        .select('id')
        .single();
      if (error) throw error;
      return data.id;
    },

    async recordTriage(encounterId, triage) {
      const { error } = await client.rpc('record_triage', {
        p_encounter_id: encounterId,
        p_reason: triage.reason,
        p_temperature_c: Number(triage.temperature),
        p_systolic_mmhg: Number(triage.systolic),
        p_diastolic_mmhg: Number(triage.diastolic),
        p_pulse_bpm: Number(triage.pulse),
        p_oxygen_saturation_pct: Number(triage.oxygen),
        p_weight_kg: Number(triage.weight),
        p_height_cm: Number(triage.height),
      });
      if (error) throw error;
    },

    async saveConsultation(encounterId, fields) {
      const { error } = await client.rpc('save_consultation', {
        p_encounter_id: encounterId,
        p_notes: String(fields.notes ?? '').trim(),
        p_plan: String(fields.plan ?? '').trim(),
      });
      if (error) throw error;
    },

    async closeEncounter(encounterId) {
      const { error } = await client.rpc('close_encounter', {
        p_encounter_id: encounterId,
      });
      if (error) throw error;
    },

    async createDiagnosticOrder(encounterId, fields) {
      const { data, error } = await client.rpc('create_diagnostic_order', {
        p_encounter_id: encounterId,
        p_study_code: fields.studyCode,
        p_indication: String(fields.indication ?? '').trim(),
        p_priority: fields.priority,
      });
      if (error) throw error;
      return data;
    },

    async advanceDiagnosticOrder(orderId, nextStatus) {
      const { error } = await client.rpc('advance_diagnostic_order', {
        p_order_id: orderId,
        p_next_status: nextStatus,
      });
      if (error) throw error;
    },

    async submitDiagnosticResult(orderId, fields) {
      const image = String(fields.resultImage ?? '').trim();
      const { error } = await client.rpc('submit_diagnostic_result', {
        p_order_id: orderId,
        p_result_summary: String(fields.resultSummary ?? '').trim(),
        p_result_details: String(fields.resultDetails ?? '').trim(),
        p_result_image: image || null,
      });
      if (error) throw error;
    },

    async reviewDiagnosticOrder(orderId) {
      const { error } = await client.rpc('review_diagnostic_order', {
        p_order_id: orderId,
      });
      if (error) throw error;
    },

    async createPrescription(encounterId, fields) {
      const { data, error } = await client.rpc('create_prescription', {
        p_encounter_id: encounterId,
        p_medication: String(fields.medication ?? '').trim(),
        p_dose: String(fields.dose ?? '').trim(),
        p_frequency: String(fields.frequency ?? '').trim(),
        p_duration: String(fields.duration ?? '').trim() || null,
        p_notes: String(fields.notes ?? '').trim() || null,
      });
      if (error) throw error;
      return data;
    },

    async cancelPrescription(prescriptionId) {
      const { error } = await client.rpc('cancel_prescription', {
        p_prescription_id: prescriptionId,
      });
      if (error) throw error;
    },
  };
}
