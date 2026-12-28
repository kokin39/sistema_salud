const ENCOUNTER_SELECT = `
  id,
  patient_id,
  status,
  arrived_at,
  triaged_at,
  closed_at,
  created_by,
  triage:triage_records (
    reason,
    temperature_c,
    systolic_mmhg,
    diastolic_mmhg,
    pulse_bpm,
    oxygen_saturation_pct,
    weight_kg,
    height_cm,
    recorded_by
  ),
  consultation:consultation_records (
    notes,
    plan,
    diagnosis_code,
    diagnosis_name,
    doctor_id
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
    createdBy: row.created_by ?? null,
    doctorId: row.doctor_id ?? consultation?.doctor_id ?? null,
    patientType: row.patient_type ?? null,
    triage: triage ? {
      reason: triage.reason,
      temperature: Number(triage.temperature_c),
      systolic: triage.systolic_mmhg,
      diastolic: triage.diastolic_mmhg,
      pulse: triage.pulse_bpm,
      oxygen: triage.oxygen_saturation_pct,
      weight: Number(triage.weight_kg),
      height: Number(triage.height_cm),
      recordedBy: triage.recorded_by ?? null,
    } : null,
    notes: consultation?.notes ?? '',
    plan: consultation?.plan ?? '',
    diagnosisCode: consultation?.diagnosis_code ?? '',
    diagnosisName: consultation?.diagnosis_name ?? '',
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
    prescribedBy: row.prescribed_by ?? null,
    cancelledAt: row.cancelled_at ?? null,
    cancelledBy: row.cancelled_by ?? null,
    dispensedBy: row.dispensed_by ?? null,
    dispensedAt: row.dispensed_at ?? null,
  };
}

export function mapAppointment(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    specialty: row.specialty,
    date: row.appointment_date,
    time: row.appointment_time ?? '08:00',
    status: row.status,
    motive: row.motive ?? '',
    createdBy: row.created_by ?? null,
  };
}

export function mapSchedule(row) {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    date: row.schedule_date,
    shift: row.shift,
    startTime: String(row.start_time ?? '').slice(0, 5),
    endTime: String(row.end_time ?? '').slice(0, 5),
  };
}

export function mapWeeklySchedule(row) {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    weekday: Number(row.weekday),
    shift: row.shift,
    startTime: String(row.start_time ?? '').slice(0, 5),
    endTime: String(row.end_time ?? '').slice(0, 5),
  };
}

// Trae todas las filas paginando de a 1000 (PostgREST corta respuestas grandes).
async function fetchAllPages(buildQuery) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

// Imágenes nuevas a Storage privado; los data URL antiguos se siguen leyendo.
function isStoragePath(value) {
  return Boolean(value) && !value.startsWith('data:') && !value.startsWith('http');
}

async function uploadDataImage(client, bucket, path, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const { error } = await client.storage
    .from(bucket)
    .upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true });
  if (error) throw error;
  return path;
}

async function signedImageUrl(client, bucket, value) {
  if (!isStoragePath(value)) return value;
  try {
    const { data, error } = await client.storage.from(bucket).createSignedUrl(value, 3600);
    return error ? value : data.signedUrl;
  } catch {
    return value;
  }
}

async function signedDiagnosticImages(client, rows) {
  const paths = [...new Set(rows.map((row) => row.result_image).filter(isStoragePath))];
  if (!paths.length || !client.storage) return rows;
  try {
    const { data, error } = await client.storage
      .from('diagnostic-results')
      .createSignedUrls(paths, 3600);
    if (error || !Array.isArray(data)) return rows;
    const urlByPath = new Map(data.map((item) => [item.path, item.signedUrl]));
    return rows.map((row) => (
      urlByPath.has(row.result_image)
        ? { ...row, result_image: urlByPath.get(row.result_image) }
        : row
    ));
  } catch {
    return rows;
  }
}

export function createSupabaseRepository(client) {
  return {
    async getProfile(userId) {
      const { data, error } = await client
        .from('staff_profiles')
        .select('user_id, full_name, app_role, job_title, specialty, photo_url')
        .eq('user_id', userId)
        .single();
      if (error) throw error;
      return { ...data, photo_url: await signedImageUrl(client, 'profile-photos', data.photo_url) };
    },

    async getStaffDirectory() {
      const { data, error } = await client
        .from('staff_profiles')
        .select('user_id, full_name');
      if (error || !Array.isArray(data)) return {};
      const directory = {};
      for (const row of data) {
        if (row?.user_id && row?.full_name) directory[row.user_id] = row.full_name;
      }
      return directory;
    },

    async getStaffWithDailyAssignments() {
      const today = new Date().toISOString().slice(0, 10);
      const [staffResult, assignmentsResult] = await Promise.all([
        client.from('staff_profiles').select('user_id, full_name, app_role, specialty').order('full_name'),
        client.from('daily_staff_assignments').select('user_id, area').eq('assigned_date', today),
      ]);
      if (staffResult.error) throw staffResult.error;
      if (assignmentsResult.error) throw assignmentsResult.error;

      const assignmentMap = {};
      for (const a of (assignmentsResult.data ?? [])) {
        assignmentMap[a.user_id] = a.area;
      }

      return (staffResult.data ?? []).map((row) => ({
        userId: row.user_id,
        fullName: row.full_name,
        appRole: row.app_role,
        specialty: row.specialty ?? null,
        dailyArea: assignmentMap[row.user_id] ?? null,
      }));
    },

    async updateStaffName(userId, fullName) {
      const trimmed = String(fullName ?? '').trim();
      if (!userId || !trimmed) return;
      const { error } = await client.rpc('update_own_staff_name', {
        p_full_name: trimmed,
      });
      if (error) throw error;
    },

    async updateOwnProfile(userId, fields) {
      if (!userId) return;
      let storedPhotoUrl = fields.photoUrl ?? undefined;
      if (typeof storedPhotoUrl === 'string' && storedPhotoUrl.startsWith('data:')) {
        storedPhotoUrl = await uploadDataImage(
          client, 'profile-photos', `${userId}/photo.jpg`, storedPhotoUrl,
        );
      }
      const { error } = await client
        .from('staff_profiles')
        .update({
          full_name: fields.fullName ?? undefined,
          job_title: fields.jobTitle ?? undefined,
          specialty: fields.specialty ?? undefined,
          photo_url: storedPhotoUrl,
        })
        .eq('user_id', userId);
      if (error) throw error;
      return storedPhotoUrl ? signedImageUrl(client, 'profile-photos', storedPhotoUrl) : undefined;
    },

    async getWorkspace() {
      const [patientRows, encounterRows, diagnosticOrderRows, prescriptionRows] = await Promise.all([
        fetchAllPages(() => client
          .from('patients')
          .select('id, document_number, full_name, birth_date, sex, phone')
          .order('full_name')),
        fetchAllPages(() => client
          .from('encounters')
          .select(ENCOUNTER_SELECT)
          .order('arrived_at')),
        fetchAllPages(() => client
          .from('diagnostic_orders')
          .select('id, encounter_id, category, study_code, study_name, indication, priority, status, ordered_by, ordered_at, collected_at, scheduled_at, started_at, result_summary, result_details, result_image, resulted_at, result_entered_by, reviewed_at, reviewed_by, updated_at')
          .order('ordered_at', { ascending: false })),
        fetchAllPages(() => client
          .from('prescriptions')
          .select('id, encounter_id, medication, dose, frequency, duration, notes, status, prescribed_by, prescribed_at, cancelled_at, cancelled_by, dispensed_by, dispensed_at, updated_at')
          .order('prescribed_at', { ascending: false })),
      ]);

      const resolvedOrderRows = await signedDiagnosticImages(client, diagnosticOrderRows);
      return {
        patients: patientRows.map(mapPatient),
        encounters: encounterRows.map(mapEncounter),
        diagnosticOrders: resolvedOrderRows.map(mapDiagnosticOrder),
        prescriptions: prescriptionRows.map(mapPrescription),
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

    // Abre una consulta directamente, sin pasar por recepción ni triaje
    // (pacientes que regresan de estudios o ingresos de urgencia).
    async openConsultation(patientId) {
      const { data, error } = await client.rpc('open_consultation', {
        p_patient_id: patientId,
      });
      if (error) throw error;
      return data;
    },

    async skipTriage(encounterId) {
      const { error } = await client.rpc('skip_triage', {
        p_encounter_id: encounterId,
      });
      if (error) throw error;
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

      // Asignar doctor y tipo de paciente al encuentro
      if (triage.doctorId || triage.patientType) {
        const { error: updateError } = await client
          .from('encounters')
          .update({
            doctor_id: triage.doctorId || null,
            patient_type: triage.patientType || null,
          })
          .eq('id', encounterId);
        if (updateError) throw updateError;
      }
    },

    async saveConsultation(encounterId, fields) {
      const { error } = await client.rpc('save_consultation', {
        p_encounter_id: encounterId,
        p_notes: String(fields.notes ?? '').trim(),
        p_plan: String(fields.plan ?? '').trim(),
        p_diagnosis_code: String(fields.diagnosisCode ?? '').trim().toUpperCase() || null,
        p_diagnosis_name: String(fields.diagnosisName ?? '').trim() || null,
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
      let storedImage = image.startsWith('data:')
        ? await uploadDataImage(client, 'diagnostic-results', `${orderId}.jpg`, image)
        : (image || null);
      if (fields.resultFile) {
        const { error: uploadError } = await client.storage
          .from('diagnostic-results')
          .upload(`${orderId}.dcm`, fields.resultFile, { contentType: 'application/dicom', upsert: true });
        if (uploadError) throw uploadError;
        storedImage = `${orderId}.dcm`;
      }
      const { error } = await client.rpc('submit_diagnostic_result', {
        p_order_id: orderId,
        p_result_summary: String(fields.resultSummary ?? '').trim(),
        p_result_details: String(fields.resultDetails ?? '').trim(),
        p_result_image: storedImage,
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

    async getDailyAssignment(userId) {
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await client
        .from('daily_staff_assignments')
        .select('id, user_id, area, assigned_date, assigned_by, created_at')
        .eq('user_id', userId)
        .eq('assigned_date', today)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },

    async assignDailyArea(userId, area) {
      const { data, error } = await client.rpc('assign_daily_area', {
        p_user_id: userId,
        p_area: area,
      });
      if (error) throw error;
      return data;
    },

    async dispensePrescription(prescriptionId) {
      const { error } = await client.rpc('dispense_prescription', {
        p_prescription_id: prescriptionId,
      });
      if (error) throw error;
    },

    async setOwnDailyArea(area) {
      const { data, error } = await client.rpc('set_own_daily_area', {
        p_area: area,
      });
      if (error) throw error;
      return data;
    },

    async getDoctorsWithQuota() {
      const today = new Date().toISOString().slice(0, 10);
      const [staffResult, assignmentsResult, encountersResult] = await Promise.all([
        client.from('staff_profiles').select('user_id, full_name, app_role, specialty').order('full_name'),
        client.from('daily_staff_assignments').select('user_id, area').eq('assigned_date', today),
        client.from('encounters').select('id, doctor_id, patient_type, status, arrived_at').gte('arrived_at', today + 'T00:00:00-05:00'),
      ]);
      if (staffResult.error) throw staffResult.error;
      if (assignmentsResult.error) throw assignmentsResult.error;
      if (encountersResult.error) throw encountersResult.error;

      const assignmentMap = {};
      for (const a of (assignmentsResult.data ?? [])) {
        assignmentMap[a.user_id] = a.area;
      }

      const quotaMap = {};
      for (const e of (encountersResult.data ?? [])) {
        if (!e.doctor_id) continue;
        const pt = e.patient_type ?? 'regular';
        if (!quotaMap[e.doctor_id]) quotaMap[e.doctor_id] = { regular: 0, sporadic: 0 };
        if (pt === 'sporadic') quotaMap[e.doctor_id].sporadic += 1;
        else quotaMap[e.doctor_id].regular += 1;
      }

      const doctors = [];
      for (const row of (staffResult.data ?? [])) {
        if (row.app_role !== 'doctor' && row.app_role !== 'admin') continue;
        const quota = quotaMap[row.user_id] ?? { regular: 0, sporadic: 0 };
        doctors.push({
          userId: row.user_id,
          fullName: row.full_name,
          appRole: row.app_role,
          dailyArea: assignmentMap[row.user_id] ?? null,
          specialty: row.specialty ?? null,
          patientRegular: quota.regular,
          patientSporadic: quota.sporadic,
          totalPatients: quota.regular + quota.sporadic,
        });
      }
      return doctors;
    },

    async getAppointments() {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await fetchAllPages(() => client
        .from('appointments')
        .select('id, patient_id, doctor_id, specialty, appointment_date, appointment_time, status, motive, created_by')
        .gte('appointment_date', today)
        .order('appointment_date'));
      return rows.map(mapAppointment);
    },

    async createAppointment(fields) {
      const { data, error } = await client
        .from('appointments')
        .insert({
          patient_id: fields.patientId,
          doctor_id: fields.doctorId,
          specialty: fields.specialty,
          appointment_date: fields.date,
          appointment_time: fields.time || '08:00',
          motive: fields.motive || null,
        })
        .select('id, patient_id, doctor_id, specialty, appointment_date, appointment_time, status, motive, created_by')
        .single();
      if (error) throw error;
      return mapAppointment(data);
    },

    async cancelAppointment(appointmentId) {
      const { error } = await client
        .from('appointments')
        .update({ status: 'cancelled' })
        .eq('id', appointmentId);
      if (error) throw error;
    },

    async getSchedules() {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await fetchAllPages(() => client
        .from('doctor_schedules')
        .select('id, doctor_id, schedule_date, shift, start_time, end_time')
        .gte('schedule_date', today)
        .order('schedule_date'));
      return rows.map(mapSchedule);
    },

    async upsertSchedule(fields) {
      const { data, error } = await client
        .from('doctor_schedules')
        .upsert({
          doctor_id: fields.doctorId,
          schedule_date: fields.date,
          shift: fields.shift,
          start_time: fields.startTime,
          end_time: fields.endTime,
        }, { onConflict: 'doctor_id,schedule_date' })
        .select('id, doctor_id, schedule_date, shift, start_time, end_time')
        .single();
      if (error) throw error;
      return mapSchedule(data);
    },

    async deleteSchedule(doctorId, date) {
      const { error } = await client
        .from('doctor_schedules')
        .delete()
        .eq('doctor_id', doctorId)
        .eq('schedule_date', date);
      if (error) throw error;
    },

    async getWeeklySchedules() {
      const rows = await fetchAllPages(() => client
        .from('doctor_weekly_schedules')
        .select('id, doctor_id, weekday, shift, start_time, end_time')
        .order('weekday'));
      return rows.map(mapWeeklySchedule);
    },

    async upsertWeeklySchedule(fields) {
      const { data, error } = await client
        .from('doctor_weekly_schedules')
        .upsert({
          doctor_id: fields.doctorId,
          weekday: fields.weekday,
          shift: fields.shift,
          start_time: fields.startTime,
          end_time: fields.endTime,
        }, { onConflict: 'doctor_id,weekday' })
        .select('id, doctor_id, weekday, shift, start_time, end_time')
        .single();
      if (error) throw error;
      return mapWeeklySchedule(data);
    },

    async deleteWeeklySchedule(scheduleId) {
      const { error } = await client
        .from('doctor_weekly_schedules')
        .delete()
        .eq('id', scheduleId);
      if (error) throw error;
    },

    async countDoctorPatientsToday(doctorId) {
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await client.rpc('count_doctor_patients_today', {
        p_doctor_id: doctorId,
      });
      if (error) throw error;
      const result = { regular: 0, sporadic: 0 };
      for (const row of (data ?? [])) {
        if (row.patient_type === 'sporadic') result.sporadic = Number(row.patient_count);
        else result.regular = Number(row.patient_count);
      }
      return result;
    },
  };
}
