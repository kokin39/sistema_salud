import {
  advanceDiagnosticOrder,
  cancelPrescription,
  createDiagnosticOrder,
  createPrescription,
  closeEncounter,
  createConsultationEncounter,
  createDemoState,
  createEncounter,
  DIAGNOSTIC_STUDIES,
  DIAGNOSTIC_STATUS_LABELS,
  findOpenEncounter,
  normalizeDocument,
  recordDiagnosticResult,
  reviewDiagnosticOrder,
  saveConsultation,
  saveTriage,
  skipTriage,
  validateConsultation,
  validateDiagnosticOrder,
  validateDiagnosticResult,
  validatePatientForm,
  validatePrescription,
  validateProfileForm,
  validateTriage,
  JOB_TITLES,
  resolveJobTitle,
  isDoctorJobTitle,
  viewsForJobTitle,
  dailyAreaLabel,
  dispensePrescription,
  DAILY_AREAS,
  createDailyAssignment,
  viewForDailyArea,
  MAX_REGULAR_PATIENTS,
  MAX_SPORADIC_PATIENTS,
  validateDoctorQuota,
  doctorQuotaLabel,
  appointmentAvailability,
  SHIFT_DEFAULT_TIMES,
  shiftLabel,
  WEEKDAY_LABELS,
  isoWeekday,
  weekdayOnOrAfter,
  consecutiveWeekdays,
  MEDICAL_SPECIALTIES,
  SUPPORT_AREAS,
} from './domain.mjs';
import { aiAssist, aiEnabled } from './ai-client.mjs';
import {
  isSupabaseConfigured,
  supabase,
  supabaseConfigurationError,
} from './supabase-client.mjs';
import { createSupabaseRepository } from './supabase-repository.mjs';
import { parseDicomHeader, buildHL7ResultMessage } from './integration.mjs';

const root = document.querySelector('#app');
const repository = supabase ? createSupabaseRepository(supabase) : null;
const state = {
  ...createDemoState(),
  mode: isSupabaseConfigured ? 'supabase' : 'demo',
  session: null,
  profile: null,
  staffProfiles: {},
  staffDirectory: [],
  authLoading: isSupabaseConfigured,
  dataLoading: false,
  connectionError: '',
  loginError: '',
  ai: {},
  assistantQuery: '',
  showStudyOrder: false,
  showPrescriptionForm: false,
  showStudyImage: false,
  studyResultsDate: null,
  studyImageOrderId: null,
  studyImageOrigin: null,
  studyImageMaximized: false,
  studyImageZoomLevel: 1,
  studyImagePanX: 0,
  studyImagePanY: 0,
  dailyAssignment: null,
  consultSearch: '',
  doctors: [],
  appointments: [],
  schedules: [],
  weeklySchedules: [],
  scheduleDate: new Date().toISOString().slice(0, 10),
  scheduleWeekStart: Number(localStorage.getItem('schedules.weekStart')) || 4,
  appointmentSpecialty: 'pediatria',
  appointmentDate: new Date().toISOString().slice(0, 10),
  calendarMonth: new Date().toISOString().slice(0, 7),
  appointmentPatientId: null,
  appointmentDoctorId: null,
  appointmentSearch: '',
  appointmentMotive: '',
  appointmentTime: '08:00',
  pendingDicomFile: null,
  pendingDicomMeta: null,
  medicationSearch: '',
  medicationPatientId: null,
  justDeliveredId: null,
  showAreaSelection: false,
  signupMode: false,
  signupError: '',
};
if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED' && session) state.session = session;
    if (event === 'USER_UPDATED' && session) state.session = session;
    if (event === 'SIGNED_OUT') {
      state.session = null;
      state.profile = null;
      state.staffProfiles = {};
      state.patients = [];
      state.encounters = [];
      state.selectedPatientId = null;
      state.search = '';
      state.consultSearch = '';
      state.doctors = [];
      state.appointments = [];
      state.medicationSearch = '';
      state.medicationPatientId = null;
      state.justDeliveredId = null;
      state.schedules = [];
      state.weeklySchedules = [];
      state.appointmentPatientId = null;
      state.appointmentDoctorId = null;
      state.appointmentSearch = '';
      state.showPatientForm = false;
      state.showClinicalHistory = false;
      state.showStudyResults = false;
      state.showStudyOrder = false;
      state.showPrescriptionForm = false;
      state.showStudyImage = false;
      state.studyResultsDate = null;
      state.studyImageOrderId = null;
      state.studyImageOrigin = null;
      state.studyImageMaximized = false;
      state.studyImageZoomLevel = 1;
      state.studyImagePanX = 0;
      state.studyImagePanY = 0;
      state.authLoading = false;
      state.dataLoading = false;
      state.connectionError = '';
      renderShell();
    }
  });
}
const navItems = [
  { id: 'reception', label: 'Recepción' },
  { id: 'turnos', label: 'Pedir turno' },
  { id: 'triage', label: 'Triaje' },
  { id: 'consultation', label: 'Consulta' },
  { id: 'diagnostics', label: 'Estudios' },
  { id: 'medicinas', label: 'Medicinas' },
  { id: 'records', label: 'Atenciones cerradas' },
  { id: 'admin', label: 'Administración' },
];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function patientAge(birthDate) {
  if (!birthDate) return '—';
  const birth = new Date(`${birthDate}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return '—';
  const years = Math.floor((Date.now() - birth.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
  return `${years} años`;
}

function formatDisplayName(name) {
  if (!name) return '—';
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  // Si todas las palabras están en minúscula, asumir formato "apellidos nombres"
  // y reordenar para que quede "nombres apellidos"
  const allLower = words.every((w) => w === w.toLowerCase());
  let ordered = words;
  if (allLower && words.length >= 4) {
    const half = Math.ceil(words.length / 2);
    ordered = [...words.slice(half), ...words.slice(0, half)];
  }
  return ordered.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

function compressImageFile(file, options = { maxSide: 512, quality: 0.7 }) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type).startsWith('image/')) {
      reject(new Error('Selecciona un archivo de imagen (foto o escaneo).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('La imagen seleccionada no se pudo procesar.'));
      image.onload = () => {
        const { maxSide, quality } = options;
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function formatDate(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-PE', options).format(new Date(value));
}

function patientFor(encounter) {
  return state.patients.find((patient) => patient.id === encounter?.patientId) ?? null;
}

function encounterById(id) {
  return state.encounters.find((encounter) => encounter.id === id) ?? null;
}

function openByStatus(status) {
  return state.encounters
    .filter((encounter) => encounter.status === status)
    .sort((a, b) => new Date(a.arrivedAt) - new Date(b.arrivedAt));
}

function closedForPatient(patientId) {
  return state.encounters
    .filter((encounter) => encounter.patientId === patientId && encounter.status === 'closed')
    .sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt));
}

function userMeta() {
  return state.session?.user?.user_metadata ?? {};
}

function profileDisplayName() {
  const meta = userMeta();
  const composed = [meta.first_name, meta.last_name]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return composed || state.profile?.full_name || 'Personal autorizado';
}

function profileInitials() {
  const words = profileDisplayName().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'U';
}

function staffName(userId) {
  if (!userId) return '';
  if (userId === state.session?.user?.id) return profileDisplayName();
  return String(state.staffProfiles?.[userId] ?? '').trim();
}

function pageTitle() {
  if (state.page === 'consultation' && state.showClinicalHistory) {
    return ['Historia clínica', 'Revisa las mediciones, notas, planes y estudios registrados en visitas anteriores.'];
  }
  if (state.page === 'consultation' && state.showStudyResults) {
    return ['Resultados de estudios', 'Consulta los resultados e informes de laboratorio e imágenes del paciente.'];
  }
  return {
    reception: ['Recepción', state.mode === 'supabase' ? 'Busca una ficha y registra una llegada.' : 'Busca una ficha, revisa antecedentes y registra una llegada.'],
    triage: ['Triaje', 'Registra el motivo de consulta y las mediciones de ingreso.'],
    consultation: ['Consulta', 'Revisa la ficha, el triaje y documenta la atención.'],
    turnos: ['Pedir turno', 'Asigna un turno según la especialidad, el día y los cupos de cada doctor.'],
    diagnostics: ['Estudios', 'Sigue las solicitudes de laboratorio e imágenes hasta su revisión.'],
    medicinas: ['Medicinas', 'Consulta las medicinas prescritas por el personal médico.'],
    records: ['Atenciones cerradas', state.mode === 'supabase' ? 'Consulta los encuentros completados.' : 'Consulta los encuentros completados en esta sesión de demostración.'],
    profile: ['Tu perfil', 'Actualiza tus nombres, apellidos y cargo. Se muestran en la barra lateral.'],
    admin: ['Administración', 'Carga la plantilla semanal repetible de turnos y horarios de los doctores.'],
  }[state.page] ?? ['Sistema Salud', ''];
}

function viewsForRole() {
  const views = state.mode !== 'supabase'
    ? navItems.map((item) => item.id)
    : viewsForJobTitle(userMeta().job_title) ?? {
      reception: ['reception'],
      triage: ['triage'],
      doctor: ['consultation'],
      diagnostics: ['diagnostics'],
      admin: navItems.map((item) => item.id),
    }[state.profile?.app_role] ?? [];
  // "Pedir turno" también aplica a recepción, doctores y admin.
  let withExtras = ['doctor', 'reception', 'admin'].includes(state.profile?.app_role) && !views.includes('turnos')
    ? [...views, 'turnos']
    : views;
  // Recepción maneja tres ventanas: Recepción, Pedir turno y Administración
  // (solo la sección de cronograma; las áreas del día siguen siendo de admin).
  if (state.profile?.app_role === 'reception' && !withExtras.includes('admin')) {
    withExtras = [...withExtras, 'admin'];
  }
  // El perfil es accesible para cualquier rol autenticado.
  return withExtras.includes('profile') ? withExtras : [...withExtras, 'profile'];
}

function defaultViewForRole() {
  if (state.mode !== 'supabase') return 'reception';
  // El área del día tiene prioridad sobre el rol
  if (state.dailyAssignment?.area) {
    return viewForDailyArea(state.dailyAssignment.area);
  }
  const jobViews = viewsForJobTitle(userMeta().job_title);
  if (jobViews?.length) return jobViews[0];
  return {
    reception: 'reception',
    triage: 'triage',
    doctor: 'consultation',
    diagnostics: 'diagnostics',
    admin: 'reception',
  }[state.profile?.app_role] ?? 'reception';
}

// Vista permitida basada en el área del día (tiene prioridad sobre el rol)
export function viewsForDailyAreaUser(areaId) {
  if (!areaId) return null;
  if (areaId === 'reception') return ['reception', 'turnos', 'admin', 'profile'];
  if (areaId === 'triage') return ['triage', 'profile'];
  if (areaId === 'consultation' || MEDICAL_SPECIALTIES.has(areaId)) return ['consultation', 'turnos', 'profile'];
  if (areaId === 'diagnostics') return ['diagnostics', 'profile'];
  if (areaId === 'medicinas') return ['medicinas', 'profile'];
  if (SUPPORT_AREAS.has(areaId)) return navItems.map((item) => item.id).concat('profile');
  return null;
}

// Vistas permitidas: prioriza el área del día, luego el rol
function viewsForUser() {
  if (state.mode !== 'supabase') return navItems.map((item) => item.id).concat('profile');
  if (state.dailyAssignment?.area) {
    const areaViews = viewsForDailyAreaUser(state.dailyAssignment.area);
    if (areaViews) return areaViews;
  }
  return viewsForRole();
}

function renderStartupPage(title, message, action = '') {
  root.innerHTML = `
    <main class="auth-page">
      <section class="panel auth-panel" aria-labelledby="startup-title">
        <a class="brand" href="./" aria-label="Sistema Salud">
          <strong>Sistema Salud</strong>
        </a>
        <h1 id="startup-title">${escapeHtml(title)}</h1>
        <p>${escapeHtml(message)}</p>
        ${action}
      </section>
    </main>`;
}

function renderLogin() {
  root.innerHTML = `
    <main class="auth-page">
      <div class="auth-shell">
        <span class="brand auth-brand">
          <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 16h7l3-8 5 16 3-8h4" />
            <path d="M16 3.5a12.5 12.5 0 1 0 12.5 12.5" />
          </svg>
          <span><strong id="auth-product-name">Sistema Salud</strong><small>Atención ambulatoria</small></span>
        </span>
        <section class="panel auth-panel" aria-labelledby="login-title">
          <h1 id="login-title">Ingresar al sistema</h1>
          <p class="page-description">Usa la cuenta de personal que te haya invitado el administrador.</p>
          <form class="stack-form auth-form" id="login-form">
            <div class="field">
              <label for="login-email">Correo</label>
              <input class="text-input" id="login-email" name="email" type="email" autocomplete="username" required>
            </div>
            <div class="field">
              <label for="login-password">Contraseña</label>
              <input class="text-input" id="login-password" name="password" type="password" autocomplete="current-password" required>
            </div>
            <p class="form-message" role="alert">${escapeHtml(state.loginError)}</p>
            <button class="button button-primary" type="submit">Iniciar sesión</button>
          </form>
          <p class="auth-divider">¿No tienes cuenta?</p>
          <button class="button button-secondary" type="button" data-action="show-signup">Crear cuenta nueva</button>
        </section>
      </div>
    </main>`;
}

function renderSignup() {
  root.innerHTML = `
    <main class="auth-page">
      <div class="auth-shell">
        <span class="brand auth-brand">
          <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 16h7l3-8 5 16 3-8h4" />
            <path d="M16 3.5a12.5 12.5 0 1 0 12.5 12.5" />
          </svg>
          <span><strong id="auth-product-name">Sistema Salud</strong><small>Atención ambulatoria</small></span>
        </span>
        <section class="panel auth-panel" aria-labelledby="signup-title">
          <h1 id="signup-title">Crear cuenta nueva</h1>
          <p class="page-description">Regístrate como personal del sistema de salud.</p>
          <form class="stack-form auth-form" id="signup-form">
            <div class="field">
              <label for="signup-email">Correo electrónico</label>
              <input class="text-input" id="signup-email" name="email" type="email" autocomplete="username" required>
            </div>
            <div class="field">
              <label for="signup-password">Contraseña</label>
              <input class="text-input" id="signup-password" name="password" type="password" autocomplete="new-password" required minlength="6">
            </div>
            <div class="field">
              <label for="signup-password-confirm">Confirmar contraseña</label>
              <input class="text-input" id="signup-password-confirm" name="passwordConfirm" type="password" autocomplete="new-password" required minlength="6">
            </div>
            <div class="field-grid">
              <div class="field">
                <label for="signup-first-name">Nombres</label>
                <input class="text-input" id="signup-first-name" name="firstName" autocomplete="given-name" required>
              </div>
              <div class="field">
                <label for="signup-last-name">Apellidos</label>
                <input class="text-input" id="signup-last-name" name="lastName" autocomplete="family-name" required>
              </div>
            </div>
            <div class="field">
              <label for="signup-job">Cargo</label>
              <select class="text-input" id="signup-job" name="job" required>
                <option value="">Selecciona un cargo</option>
                ${JOB_TITLES.map((title) => `<option value="${escapeHtml(title)}">${escapeHtml(title)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="signup-specialty">Especialidad médica</label>
              <select class="text-input" id="signup-specialty" name="specialty">
                <option value="">Selecciona una especialidad</option>
                ${DAILY_AREAS.filter((area) => MEDICAL_SPECIALTIES.has(area.id)).map((area) => `<option value="${escapeHtml(area.id)}">${escapeHtml(area.label)}</option>`).join('')}
              <span class="field-hint">Obligatoria solo si tu cargo es médico. Digitadores y demás personal pueden dejarla vacía.</span>
              </select>
            </div>
            <p class="form-message" role="alert">${escapeHtml(state.signupError)}</p>
            <div class="form-actions">
              <button class="button button-secondary" type="button" data-action="show-login">Ya tengo cuenta, iniciar sesión</button>
              <button class="button button-primary" type="submit">Crear cuenta</button>
            </div>
          </form>
        </section>
      </div>
    </main>`;
}

function aiJob(key) {
  return state.ai[key] ?? { status: 'idle', text: '', error: '' };
}

function aiBusy(key) {
  return aiJob(key).status === 'loading';
}

async function runAiTask(key, task, payload) {
  state.ai[key] = { status: 'loading', text: '', error: '' };
  renderShell();
  try {
    const text = await aiAssist(task, payload);
    state.ai[key] = { status: 'done', text, error: '' };
  } catch (error) {
    state.ai[key] = { status: 'error', text: '', error: error?.message ?? 'No se pudo contactar con la IA.' };
  }
  renderShell();
}

function aiInline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>');
}

function formatAiText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  let html = '';
  let inList = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) { html += '</ul>'; inList = false; }
      continue;
    }
    const bullet = line.match(/^[-•*]\s+(.*)$/);
    if (bullet) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${aiInline(bullet[1])}</li>`;
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    if (/^#{1,4}\s+/.test(line)) html += `<h4>${aiInline(line.replace(/^#{1,4}\s+/, ''))}</h4>`;
    else html += `<p>${aiInline(line)}</p>`;
  }
  if (inList) html += '</ul>';
  return html;
}

function aiResultBlock(key, label) {
  const job = aiJob(key);
  if (job.status === 'loading') {
    return '<div class="ai-result ai-loading" role="status"><span class="ai-spinner" aria-hidden="true"></span>Generando con IA… puede tardar unos segundos.</div>';
  }
  if (job.status === 'error') {
    return `<div class="ai-result ai-failure" role="alert"><strong>No se pudo generar.</strong>${escapeHtml(job.error)}</div>`;
  }
  if (job.status !== 'done' || !job.text) return '';
  return `<div class="ai-result">
    <div class="subsection-heading"><h4>${escapeHtml(label)}</h4><span>Sugerido por IA · revísalo antes de usar</span></div>
    <div class="ai-result-text">${formatAiText(job.text)}</div>
  </div>`;
}

function historySummaryPayload(patient) {
  const visits = closedForPatient(patient.id).map((encounter) => ({
    fecha: formatDate(encounter.closedAt ?? encounter.arrivedAt),
    motivo: encounter.triage?.reason ?? '',
    signos_vitales: encounter.triage
      ? {
        temperatura_c: encounter.triage.temperature,
        presion_mmhg: `${encounter.triage.systolic}/${encounter.triage.diastolic}`,
        pulso_lpm: encounter.triage.pulse,
        saturacion_pct: encounter.triage.oxygen,
        peso_kg: encounter.triage.weight,
        talla_cm: encounter.triage.height,
      }
      : null,
    notas: encounter.notes ?? '',
    plan: encounter.plan ?? '',
    estudios: state.diagnosticOrders
      .filter((order) => order.encounterId === encounter.id)
      .map((order) => ({ estudio: order.studyName, estado: order.status })),
    prescripciones: state.prescriptions
      .filter((item) => item.encounterId === encounter.id)
      .map((item) => `${item.medication} — ${item.dose}, ${item.frequency}`),
  }));
  return {
    paciente: {
      nombre: patient.name,
      edad: patientAge(patient.birthDate),
      documento: patient.document,
    },
    visitas_previas: visits,
  };
}

function medicineWarningsPayload(patientId) {
  const patient = state.patients.find((item) => item.id === patientId);
  const encounterIds = new Set(
    state.encounters.filter((encounter) => encounter.patientId === patientId).map((encounter) => encounter.id),
  );
  const active = state.prescriptions.filter(
    (item) => encounterIds.has(item.encounterId) && item.status === 'active',
  );
  return {
    paciente: patient
      ? { nombre: patient.name, edad: patientAge(patient.birthDate), sexo: patient.sex || 'no indicado' }
      : { nombre: 'ficha no disponible' },
    medicinas_activas: active.map((item) => ({
      medicina: item.medication,
      dosis: item.dose,
      frecuencia: item.frequency,
      duracion: item.duration || 'no indicada',
      indicaciones: item.notes || '',
    })),
  };
}

async function askReceptionAssistant() {
  const question = String(state.assistantQuery ?? '').trim();
  if (question.length < 3) {
    state.toast = 'Escribe una pregunta para el asistente de recepción.';
    renderShell();
    return;
  }
  const query = state.search.trim().toLocaleLowerCase('es');
  const matches = (query
    ? state.patients.filter((patient) =>
      `${patient.name} ${patient.document}`.toLocaleLowerCase('es').includes(query),
    )
    : []
  ).slice(0, 8).map((patient) => {
    const open = findOpenEncounter(patient.id, state.encounters);
    return {
      nombre: patient.name,
      documento: patient.document,
      edad: patientAge(patient.birthDate),
      estado: open ? (open.status === 'triage' ? 'En triaje' : 'En consulta') : 'Sin atención abierta',
    };
  });
  await runAiTask('reception', 'reception-assist', {
    pregunta: question,
    busqueda_activa: state.search || '(sin búsqueda activa)',
    coincidencias: matches,
  });
}

function renderShell() {
  if (supabaseConfigurationError) {
    renderStartupPage('Falta configurar Supabase', supabaseConfigurationError);
    return;
  }
  if (isSupabaseConfigured && state.authLoading) {
    renderStartupPage('Conectando con Supabase', 'Verificando la sesión de personal…');
    return;
  }
  if (isSupabaseConfigured && !state.session) {
    if (state.signupMode) {
      renderSignup();
      return;
    }
    renderLogin();
    return;
  }
  if (isSupabaseConfigured && state.dataLoading) {
    renderStartupPage('Cargando el sistema', 'Verificando permisos y cargando los registros disponibles…');
    return;
  }
  if (isSupabaseConfigured && state.connectionError) {
    renderStartupPage(
      'No se pudieron cargar los datos',
      state.connectionError,
      '<div class="form-actions"><button class="button button-primary" type="button" data-action="retry-load">Reintentar</button><button class="button button-secondary" type="button" data-action="sign-out">Cerrar sesión</button></div>',
    );
    return;
  }
  if (isSupabaseConfigured && state.profile?.app_role === 'pending') {
    renderStartupPage(
      'Cuenta pendiente de autorización',
      'El administrador debe asignarte un rol en staff_profiles antes de que puedas ver pacientes.',
      '<div class="form-actions"><button class="button button-secondary" type="button" data-action="sign-out">Cerrar sesión</button></div>',
    );
    return;
  }

  // Pantalla de selección de área del día: se muestra SIN el frame de la app
  if (state.showAreaSelection) {
    renderStartupPage(
      'Selecciona tu área de trabajo hoy',
      'Elige el área en la que atenderás hoy. Esta selección se guardará y se mostrará al iniciar sesión.',
      renderAreaSelectionForm(),
    );
    return;
  }

  const [title] = pageTitle();
  const triageCount = openByStatus('triage').length;
  const consultCount = openByStatus('consultation').length;
  const diagnosticActionStatuses = state.profile?.app_role === 'diagnostics'
    ? ['ordered', 'collected', 'scheduled', 'in_progress']
    : state.profile?.app_role === 'doctor'
      ? ['resulted']
      : ['ordered', 'collected', 'scheduled', 'in_progress', 'resulted'];
  const diagnosticCount = state.diagnosticOrders
    .filter((order) => diagnosticActionStatuses.includes(order.status)).length;
  const activePrescriptionCount = state.prescriptions.filter((item) => item.status === 'active' && !item.dispensedAt).length;
  const allowedViews = viewsForUser();
  // Mostrar todas las opciones de navegación, pero marcar las no permitidas como deshabilitadas
  const visibleNavItems = navItems.map((item) => ({
    ...item,
    allowed: allowedViews.includes(item.id),
  }));
  // Determinar estado actual del flujo
  const isReceptionPage = state.page === 'reception';
  const isTriagePage = state.page === 'triage';
  const isConsultationPage = state.page === 'consultation';
  // Un paciente tiene flujo completado si hay una atención cerrada
  const hasClosedEncounter = openByStatus('closed').length > 0;
  // Lógica de paso actual: reception -> triage -> consultation -> diagnostics -> records
  const flowStep = isReceptionPage ? 1 : isTriagePage ? 2 : isConsultationPage ? 3 : hasClosedEncounter ? 4 : 1;
  const canMoveToNext = (flowStep < 5) ? true : false;

  root.innerHTML = `
    <div class="app-frame">
      <aside class="sidebar ${state.menuOpen ? 'open' : ''}" id="app-sidebar" aria-label="Navegación principal">
        <a class="brand" href="#${defaultViewForRole()}" data-action="navigate" data-view="${defaultViewForRole()}" aria-label="Sistema Salud, ir a la pantalla principal">
          <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 16h7l3-8 5 16 3-8h4" />
            <path d="M16 3.5a12.5 12.5 0 1 0 12.5 12.5" />
          </svg>
          <span><strong>Sistema Salud</strong><small>Atención ambulatoria</small></span>
        </a>
        <nav class="primary-nav" aria-label="Secciones">
          <p class="nav-group-label">Flujo de atención</p>
          ${visibleNavItems.map((item) => {
            // Determinar clase activa/completada basándose en el step exacto
            let stepClass = '';
            let disabled = '';
            let ariaCurrent = '';
            if (item.id === 'reception') stepClass = flowStep === 1 ? 'is-current' : (flowStep > 1 ? 'is-complete' : '');
            if (item.id === 'triage') stepClass = flowStep === 2 ? 'is-current' : (flowStep > 2 ? 'is-complete' : '');
            if (item.id === 'consultation') stepClass = flowStep === 3 ? 'is-current' : (flowStep > 3 ? 'is-complete' : '');
            if (item.id === 'diagnostics') stepClass = hasClosedEncounter ? 'is-complete' : (flowStep === 4 ? 'is-current' : '');
            if (item.id === 'records') stepClass = hasClosedEncounter ? 'is-complete' : (flowStep === 5 ? 'is-current' : '');
            // Deshabilitar si se intenta ir atrás
            // Navegación siempre enable - el flow step solo es para display visual
// Comentar temporalmente el disabled para permitir navegación libre en demo
// if (flowStep > navItems.findIndex((ni) => ni.id === item.id) + 1) disabled = 'disabled aria-disabled="true"';
disabled = '';
            if (state.page === item.id) ariaCurrent = ' aria-current="page"';
            const count = item.id === 'triage' ? triageCount
              : item.id === 'consultation' ? consultCount
                : item.id === 'diagnostics' ? diagnosticCount
                  : item.id === 'medicinas' ? activePrescriptionCount : null;
            const countLabel = item.id === 'diagnostics' ? 'estudios que requieren atención'
              : item.id === 'medicinas' ? 'prescripciones activas' : 'en espera';
            const navDisabled = !item.allowed ? ' nav-item--disabled' : '';
            const navDisabledAttr = !item.allowed ? ' disabled aria-disabled="true"' : '';
            return `<button class="nav-item ${stepClass}${navDisabled}" type="button" data-action="navigate" data-view="${item.id}"${ariaCurrent}${disabled}${navDisabledAttr}>
              <span class="nav-mark" aria-hidden="true">${navSymbol(item.id)}</span>
              <span>${item.label}</span>
              ${count === null ? '' : `<span class="nav-count" aria-label="${count} ${countLabel}">${count}</span>`}
            </button>`;
          }).join('')}
        </nav>
        <div class="sidebar-bottom">
          ${state.mode === 'supabase'
    ? `<button class="profile-chip" type="button" data-action="navigate" data-view="profile"${state.page === 'profile' ? ' aria-current="page"' : ''}>
              <span class="profile-avatar" aria-hidden="true">${escapeHtml(profileInitials())}</span>
              <span class="profile-chip-text">
                <span class="profile-chip-name">${escapeHtml(profileDisplayName())}</span>
                <span class="profile-chip-meta">${escapeHtml(String(userMeta().job_title ?? '').trim() || state.profile?.app_role || '')}</span>
              </span>
              <svg class="profile-chip-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
            </button>`
    : '<p class="local-label">Solo esta pestaña</p>'}
        </div>
      </aside>
      ${state.menuOpen ? '<button class="sidebar-backdrop" type="button" data-action="close-menu" aria-label="Cerrar navegación"></button>' : ''}
      <div class="workspace">
        <header class="topbar">
          <button class="menu-toggle" type="button" data-action="toggle-menu" aria-controls="app-sidebar" aria-expanded="${state.menuOpen}" aria-label="${state.menuOpen ? 'Cerrar menú' : 'Abrir menú'}">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14"/></svg>
          </button>
          <span class="topbar-context">${state.mode === 'supabase' ? 'Sesión de desarrollo · ' + escapeHtml(state.profile?.app_role) : 'Centro de atención ambulatoria'}</span>
          ${state.mode === 'supabase'
    ? `<span class="topbar-area">Área hoy: ${state.dailyAssignment ? escapeHtml(dailyAreaLabel(state.dailyAssignment.area)) : '<span style="opacity:.6">Sin asignar</span>'}</span>`
    : ''}
          ${state.mode === 'supabase'
    ? '<button class="reset-button" type="button" data-action="sign-out">Cerrar sesión</button>'
    : '<button class="reset-button" type="button" data-action="reset">Restablecer demo</button>'}
        </header>
        <div class="sheet">
          <main class="canvas" id="main-content">
            <div class="title-row">
              <div>
                <h1 tabindex="-1">${title}</h1>
                <p class="page-description">${escapeHtml(pageTitle()[1])}</p>
              </div>
              ${state.page === 'reception' ? '<button class="button button-primary" type="button" data-action="new-patient">Crear ficha</button>' : ''}
            </div>
            <ol class="care-path" aria-label="Flujo de atención">
              <li class="${flowStep === 1 ? 'is-current' : ''} ${flowStep > 1 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Recepción</span>
              </li>
              <li class="${flowStep === 2 ? 'is-current' : ''} ${flowStep > 2 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Triaje</span>
              </li>
              <li class="${flowStep === 3 ? 'is-current' : ''} ${flowStep > 3 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Consulta</span>
              </li>
              ${hasClosedEncounter ? `<li class="is-complete"><span class="path-dot" aria-hidden="true"></span><span>Estudios</span></li>` : (flowStep === 4 ? '<li class="is-current"><span class="path-dot" aria-hidden="true"></span><span>Estudios</span></li>' : '')}
              ${hasClosedEncounter ? `<li class="is-complete"><span class="path-dot" aria-hidden="true"></span><span>Atenciones cerradas</span></li>` : (flowStep === 5 ? '<li class="is-current"><span class="path-dot" aria-hidden="true"></span><span>Atenciones cerradas</span></li>' : '')}
            </ol>
            <div class="view-content">${renderPage()}</div>
            ${state.toast ? `<p class="toast-message" role="status">${escapeHtml(state.toast)}</p>` : ''}
            <footer class="app-footer">
              <p>Sistema de atención ambulatoria</p>
            </footer>
          </main>
        </div>
      </div>
    </div>`;
  const sidebar = document.querySelector('#app-sidebar');
  const mobile = window.matchMedia('(max-width: 860px)').matches;
  sidebar.inert = mobile && !state.menuOpen;
  if (state.menuOpen && mobile) sidebar.inert = false;
}

function navSymbol(id) {
  const shapes = {
    reception: '<path d="M4 5.5h12M4 10h12M4 14.5h8"/><circle cx="16" cy="15" r="3"/>',
    triage: '<path d="M10 3v14M3 10h14"/><circle cx="10" cy="10" r="7"/>',
    consultation: '<path d="M4 4.5h12v9H9l-4 3v-3H4z"/><path d="M7 8h6M7 10.5h4"/>',
    records: '<path d="M5 3.5h10v13H5zM8 7h4M8 10h4M8 13h3"/>',
    diagnostics: '<path d="M6 3.5v4l3 3v5.5a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2v-5.5l-3-3v-4"/><path d="M6 3.5h7M9 13h6"/>',
    turnos: '<rect x="3" y="5" width="14" height="12" rx="2"/><path d="M3 9.5h14M7 3v4M13 3v4"/>',
    medicinas: '<path d="M6.5 4.5a3.5 3.5 0 0 1 5 0l4 4a3.5 3.5 0 0 1-5 5l-4-4a3.5 3.5 0 0 1 0-5z"/><path d="M8.5 6.5l5 5"/>',
  };
  return `<svg viewBox="0 0 20 20" aria-hidden="true">${shapes[id]}</svg>`;
}

function renderPage() {
  if (state.showAreaSelection) return renderAreaSelectionScreen();
  if (state.page === 'reception') return renderReception();
  if (state.page === 'triage') return renderTriage();
  if (state.page === 'turnos') return renderTurnos();
  if (state.page === 'profile') return renderProfile();
  if (state.page === 'consultation') {
    if (state.showClinicalHistory) return renderClinicalHistoryScreen();
    if (state.showStudyResults) return renderStudyResultsScreen();
    if (state.showStudyOrder) return renderStudyOrderScreen();
    if (state.showPrescriptionForm) return renderPrescriptionFormScreen();
    if (state.showStudyImage) return renderStudyImageScreen();
    return renderConsultation();
  }
  if (state.page === 'diagnostics') {
    if (state.showStudyImage) return renderStudyImageScreen();
    return renderDiagnostics();
  }
  if (state.page === 'medicinas') return renderMedications();
  if (state.page === 'admin') return renderAdminPanel();
  return renderRecords();
}

function renderProfile() {
  const profile = state.profile ?? {};
  const firstName = String(profile.full_name ?? '').split(' ')[0] ?? '';
  const lastName = String(profile.full_name ?? '').split(' ')[1] ?? '';
  const jobTitle = String(profile.job_title ?? '').trim();
  const specialty = String(profile.specialty ?? '').trim();
  const photoUrl = String(profile.photo_url ?? userMeta().photo_url ?? '').trim();
  const knownJob = JOB_TITLES.includes(jobTitle);
  const roleLabel = {
    pending: 'Pendiente de autorización',
    reception: 'Recepción',
    triage: 'Triaje',
    doctor: 'Consulta',
    diagnostics: 'Estudios',
    admin: 'Administración',
  }[state.profile?.app_role] ?? state.profile?.app_role ?? '—';

  return `
    <div class="profile-layout">
      <section class="panel" aria-labelledby="profile-form-title">
        <div class="profile-hero">
          ${photoUrl
      ? `<img class="profile-avatar profile-avatar-hero" id="profile-photo-current" src="${escapeHtml(photoUrl)}" alt="Foto de perfil">`
      : `<span class="profile-avatar profile-avatar-hero">${escapeHtml(profileInitials())}</span>`}
          <div class="field photo-upload-field">
            <label for="profile-photo">Foto de perfil</label>
            <input type="file" id="profile-photo" name="photo" accept="image/*" class="file-input">
            <span class="field-hint">Sube una foto JPG o PNG (máx. 2 MB).</span>
            <span class="field-error" id="profile-photo-message" role="alert"></span>
          </div>
        </div>
        <div class="detail-heading">
          <div><p class="eyebrow-text">Cuenta personal</p><h2 id="profile-form-title">Mis datos</h2></div>
        </div>
        <dl class="patient-facts">
          <div><dt>Correo</dt><dd>${escapeHtml(state.session?.user?.email ?? '—')}</dd></div>
          <div><dt>Rol en el sistema</dt><dd>${escapeHtml(roleLabel)}</dd></div>
          ${specialty ? `<div><dt>Especialidad</dt><dd>${escapeHtml(dailyAreaLabel(specialty))}</dd></div>` : ''}
        </dl>
        <form class="stack-form" id="profile-form" novalidate>
          <div class="field-grid">
            <div class="field">
              <label for="profile-first-name">Nombres</label>
              <input class="text-input" id="profile-first-name" name="firstName" autocomplete="given-name" value="${escapeHtml(firstName)}" required aria-describedby="profile-first-name-error">
              <span class="field-error" id="profile-first-name-error" data-error-for="firstName"></span>
            </div>
            <div class="field">
              <label for="profile-last-name">Apellidos</label>
              <input class="text-input" id="profile-last-name" name="lastName" autocomplete="family-name" value="${escapeHtml(lastName)}" required aria-describedby="profile-last-name-error">
              <span class="field-error" id="profile-last-name-error" data-error-for="lastName"></span>
            </div>
          </div>
          <div class="field">
            <label for="profile-job">Cargo</label>
            <select class="text-input" id="profile-job" name="job" data-profile-job required aria-describedby="profile-job-hint profile-job-error">
              <option value="">Selecciona un cargo</option>
              ${JOB_TITLES.map((title) => `<option value="${escapeHtml(title)}"${title === jobTitle || (jobTitle && !knownJob && title === 'Otro') ? ' selected' : ''}>${escapeHtml(title)}</option>`).join('')}
            </select>
            <span class="field-hint" id="profile-job-hint">Describe tu función asistencial; tus permisos los define el rol que asignó el administrador.</span>
            <span class="field-error" id="profile-job-error" data-error-for="job"></span>
          </div>
          <div class="field" id="profile-job-other-field"${knownJob || !jobTitle ? ' hidden' : ''}>
            <label for="profile-job-other">Especifica tu cargo</label>
            <input class="text-input" id="profile-job-other" name="jobOther" value="${escapeHtml(knownJob ? '' : jobTitle)}" aria-describedby="profile-job-other-error">
            <span class="field-error" id="profile-job-other-error" data-error-for="jobOther"></span>
          </div>
          <div class="field">
            <label for="profile-specialty">Especialidad médica</label>
            <select class="text-input" id="profile-specialty" name="specialty" aria-describedby="profile-specialty-hint profile-specialty-error">
              <option value="">Selecciona una especialidad</option>
              ${DAILY_AREAS.filter((area) => MEDICAL_SPECIALTIES.has(area.id)).map((area) => `<option value="${escapeHtml(area.id)}"${specialty === area.id ? ' selected' : ''}>${escapeHtml(area.label)}</option>`).join('')}
            </select>
            <span class="field-hint" id="profile-specialty-hint">Obligatoria solo si tu cargo es médico. Los demás cargos pueden dejarla vacía.</span>
            <span class="field-error" id="profile-specialty-error" data-error-for="specialty"></span>
          </div>
          <p class="form-message" id="profile-form-message" role="alert"></p>
          <div class="form-actions"><button class="button button-primary" type="submit">Guardar cambios</button></div>
        </form>
      </section>
      <aside class="panel profile-preview" aria-label="Vista previa en la barra lateral">
        <p class="eyebrow-text">Así te ven en el menú</p>
        <div class="profile-chip profile-chip-preview" aria-hidden="true">
          <span class="profile-avatar">${escapeHtml(profileInitials())}</span>
          <span class="profile-chip-text">
            <span class="profile-chip-name">${escapeHtml(profileDisplayName())}</span>
            <span class="profile-chip-meta">${escapeHtml(jobTitle || specialty || roleLabel)}</span>
          </span>
        </div>
      </aside>
    </div>`;
}

function renderReception() {
  const query = state.search.trim().toLocaleLowerCase('es');
  const patients = query
    ? state.patients.filter((patient) =>
      `${patient.name} ${patient.document}`.toLocaleLowerCase('es').includes(query),
    )
    : [];
  const selected = state.patients.find((patient) => patient.id === state.selectedPatientId);
  const openEncounter = selected && findOpenEncounter(selected.id, state.encounters);
  return `
    <div class="work-grid reception-grid">
      <section class="panel patient-search" aria-labelledby="patient-search-title">
        <header class="panel-heading">
          <div><h2 id="patient-search-title">Buscar paciente</h2><p class="panel-subtitle">Por nombre o DNI</p></div>
          ${query ? `<span class="small-count">${patients.length} ${patients.length === 1 ? 'ficha' : 'fichas'}</span>` : ''}
        </header>
        <form class="search-form reception-search" id="search-form">
          <input class="text-input" id="patient-query" name="query" type="search" value="${escapeHtml(state.search)}" placeholder="Escribe un nombre o DNI" autocomplete="off" aria-label="Buscar por nombre o documento">
        </form>
        <p class="list-caption search-caption">${query ? `${patients.length} ${patients.length === 1 ? 'ficha encontrada' : 'fichas encontradas'}` : 'Escribe un nombre o DNI para buscar entre las fichas registradas.'}</p>
        <ul class="patient-list" style="list-style: none; padding: 0; margin: 0; max-height: 500px; overflow-y: auto; font-size: 0.9rem;">
          ${query ? patients.map((patient) => {
    const active = patient.id === selected?.id;
    const existing = findOpenEncounter(patient.id, state.encounters);
    const birthDate = patient.birthDate ? new Date(patient.birthDate) : null;
    const age = patientAge(patient.birthDate);
    return `<li class="${active ? 'selected' : ''}" style="padding: 0.6rem 0.8rem; border-bottom: 1px solid #f0f0f0; display: flex; align-items: center; justify-content: space-between; font-size: 0.9rem; cursor: pointer;" data-action="select-patient" data-patient-id="${patient.id}" tabindex="0">
              <span style="display: flex; align-items: center; gap: 0.5rem;">
                <span style="width: 28px; height: 28px; background: #e9ecef; color: #495057; font-size: 0.9rem; font-weight: bold; border-radius: 50%; display: flex; align-items: center; justify-content: center;">${escapeHtml(formatDisplayName(patient.name).charAt(0))}</span>
                <span>
                  <strong>${escapeHtml(formatDisplayName(patient.name))}</strong>
                  <br>
                  <small style="font-size: 0.7rem; color: #6c757d;">${age}</small>
                </span>
              </span>
              ${existing ? `<span style="font-size: 0.75rem; color: #6c757d;">${existing.status === 'triage' ? 'En triaje' : 'En consulta'}</span>` : ''}
            </li>`;
  }).join('') || `<li style="padding: 0.6rem 0; text-align: center; color: #666; font-style: italic; font-size: 0.9rem;">No hay coincidencias para “${escapeHtml(state.search)}”.</li>` : ''}
        </ul>
        <div style="text-align: center;">
          <button class="button button-primary" style="width: 100%;" data-action="new-patient">Crear una ficha nueva</button>
        </div>
        ${renderReceptionAssistant((query ? patients.slice(0, 8) : []).map((patient) => {
    const open = findOpenEncounter(patient.id, state.encounters);
    return {
      id: patient.id,
      name: patient.name,
      document: patient.document,
      age: patientAge(patient.birthDate),
      open: open ? (open.status === 'triage' ? 'En triaje' : 'En consulta') : '',
    };
  }))}
      </section>
      ${state.showPatientForm
    ? `<section class="panel patient-detail patient-form-panel" aria-labelledby="patient-detail-title">${renderPatientForm()}</section>`
    : selected
      ? `<section class="panel patient-detail" aria-labelledby="patient-detail-title">${renderPatientProfile(selected, openEncounter)}</section>
         <section class="panel history-panel" aria-labelledby="history-title">${renderPatientHistory(selected)}</section>`
      : ''}
    </div>`;
}

function renderReceptionAssistant(matches) {
  const job = aiJob('reception');
  const busy = job.status === 'loading';
  const disabled = !aiEnabled() || busy;
  return `
    <div class="ai-assist" aria-labelledby="assistant-title">
      <div class="subsection-heading">
        <h3 id="assistant-title">Asistente de recepción</h3>
        <span>IA · sugerencias, no diagnósticos</span>
      </div>
      ${aiEnabled() ? `
        <form id="assistant-form" class="assistant-form">
          <input class="text-input" name="question" type="text" autocomplete="off" maxlength="300"
            value="${escapeHtml(state.assistantQuery)}"
            placeholder="Ej.: ¿cómo registro la llegada de un paciente?"
            aria-label="Pregunta para el asistente de recepción">
          <button class="button button-secondary" type="submit" ${disabled ? 'disabled' : ''}>
            ${busy ? 'Consultando…' : 'Preguntar'}
          </button>
        </form>
      ` : `
        <p class="list-caption">La IA está disponible solo en modo Supabase con la función <code>ai-assist</code> desplegada.</p>
      `}
      ${job.status === 'done' && matches.length ? `
        <div class="ai-matches">
          <p class="list-caption">Coincidencias de la búsqueda activa:</p>
          ${matches.map((patient) => `
            <button type="button" class="ai-match" data-action="select-patient" data-patient-id="${patient.id}">
              <strong>${escapeHtml(patient.name)}</strong>
              <small>${escapeHtml(patient.document)} · ${patient.age} años${patient.open ? ` · ${escapeHtml(patient.open)}` : ''}</small>
            </button>
          `).join('')}
        </div>
      ` : ''}
      ${aiResultBlock('reception', 'Respuesta del asistente')}
    </div>`;
}

function renderPatientForm() {
  return `
    <div class="detail-heading">
      <div><p class="eyebrow-text">Nueva ficha</p><h2 id="patient-detail-title">Datos básicos</h2></div>
      <button class="text-button" type="button" data-action="cancel-new-patient">Cancelar</button>
    </div>
    <p class="form-intro">${state.mode === 'supabase' ? 'Registra solo datos ficticios en este entorno de desarrollo.' : 'Completa los datos de demostración. No ingreses información real.'}</p>
    <form class="stack-form" id="patient-form" novalidate>
      <div class="field">
        <label for="patient-name">Nombres y apellidos</label>
        <input class="text-input" id="patient-name" name="name" autocomplete="name" required minlength="3" aria-describedby="patient-name-error">
        <span class="field-error" id="patient-name-error" data-error-for="name"></span>
      </div>
      <div class="field-grid">
        <div class="field">
          <label for="patient-document">DNI ficticio</label>
          <input class="text-input" id="patient-document" name="document" inputmode="numeric" autocomplete="off" required maxlength="8" aria-describedby="document-hint patient-document-error">
          <span class="field-hint" id="document-hint">${state.mode === 'supabase' ? '8 dígitos; se guarda en la base de desarrollo.' : '8 dígitos; la ficha no se guarda al recargar.'}</span>
          <span class="field-error" id="patient-document-error" data-error-for="document"></span>
        </div>
        <div class="field">
          <label for="patient-birth-date">Fecha de nacimiento</label>
          <input class="text-input" id="patient-birth-date" name="birthDate" type="date" required aria-describedby="patient-birth-date-error">
          <span class="field-error" id="patient-birth-date-error" data-error-for="birthDate"></span>
        </div>
      </div>
      <div class="field-grid">
        <div class="field">
          <label for="patient-sex">Sexo registrado</label>
          <select class="text-input" id="patient-sex" name="sex"><option value="">Sin especificar</option><option>Femenino</option><option>Masculino</option><option>Otro</option></select>
        </div>
        <div class="field">
          <label for="patient-phone">Teléfono <span class="optional">(opcional)</span></label>
          <input class="text-input" id="patient-phone" name="phone" type="tel" autocomplete="tel">
        </div>
      </div>
      <p class="form-message" id="patient-form-message" role="alert"></p>
      <div class="form-actions"><button class="button button-primary" type="submit">Crear ficha e iniciar triaje</button></div>
    </form>`;
}

function renderPatientProfile(patient, openEncounter) {
  return `
    <div class="detail-heading">
      <div><p class="eyebrow-text">Ficha del paciente</p><h2 id="patient-detail-title">${escapeHtml(patient.name)}</h2></div>
      <span class="status-pill status-neutral">Registrado</span>
    </div>
    <dl class="patient-facts">
      <div><dt>Documento</dt><dd class="id-value">${state.mode === 'supabase' ? '' : 'DNI demo · '}${escapeHtml(patient.document)}</dd></div>
      <div><dt>Fecha de nacimiento</dt><dd>${formatDate(`${patient.birthDate}T12:00:00`)}</dd></div>
      <div><dt>Edad</dt><dd>${patientAge(patient.birthDate)}</dd></div>
      <div><dt>Sexo registrado</dt><dd>${escapeHtml(patient.sex || '—')}</dd></div>
      <div><dt>Teléfono</dt><dd>${escapeHtml(patient.phone || '—')}</dd></div>
    </dl>
    ${openEncounter ? `
      <div class="active-encounter">
        <div><strong>Atención en curso</strong><span>${openEncounter.status === 'triage' ? 'Pendiente de triaje' : 'En cola de consulta'}</span></div>
        ${state.mode !== 'supabase' || state.profile?.app_role === 'admin'
    ? `<button class="button button-secondary" type="button" data-action="continue-encounter" data-encounter-id="${openEncounter.id}">Continuar</button>`
    : ''}
      </div>` : `
      <div class="profile-actions">
        <p>El siguiente paso es confirmar la llegada y tomar el triaje.</p>
        <button class="button button-primary" type="button" data-action="start-encounter" data-patient-id="${patient.id}">Iniciar atención</button>
      </div>`}`;
}

function renderPatientHistory(patient) {
  const canReadHistory = state.mode !== 'supabase' || state.profile?.app_role !== 'reception';
  const history = canReadHistory ? closedForPatient(patient.id) : [];
  return `
    <header class="panel-heading">
      <div><h2 id="history-title">Historial de atención</h2><p class="panel-subtitle">Atenciones previas cerradas</p></div>
      ${canReadHistory ? `<span class="small-count">${history.length} ${history.length === 1 ? 'visita' : 'visitas'}</span>` : ''}
    </header>
    ${canReadHistory
      ? history.length
        ? `<ul class="history-list">${history.map((encounter) => `
          <li class="history-row">
            <span class="history-date">${formatDate(encounter.closedAt)}</span>
            <span class="history-copy"><strong>${escapeHtml(encounter.triage?.reason ?? 'Atención previa')}</strong><small>${encounter.diagnosisName || encounter.diagnosisCode ? `${escapeHtml([encounter.diagnosisCode, encounter.diagnosisName].filter(Boolean).join(' · '))} — ` : ''}${escapeHtml(encounter.notes)}</small></span>
            <button class="text-button history-open" type="button" data-action="open-record" data-encounter-id="${encounter.id}">Ver</button>
          </li>`).join('')}</ul>`
        : `<p class="empty-inline">${state.mode === 'supabase' ? 'Sin atenciones previas registradas.' : 'Sin atenciones previas en esta demo.'}</p>`
      : '<p class="empty-inline restricted-history">La historia clínica solo está disponible para personal clínico autorizado.</p>'}`;
}

function renderTriage() {
  const queue = openByStatus('triage');
  let selected = encounterById(state.selectedEncounterId);
  if (!selected || selected.status !== 'triage') {
    selected = queue[0] ?? null;
    state.selectedEncounterId = selected?.id ?? null;
  }

  const doctors = state.staffDirectory ?? [];
  const availableDoctors = doctors.filter((d) => !d.isFull);

  return `
    <div class="queue-layout triage-layout">
      <section class="panel queue-panel" aria-labelledby="triage-queue-title">
        <header class="panel-heading"><div><h2 id="triage-queue-title">Esperando triaje</h2><p class="panel-subtitle">Llegadas pendientes de valoración</p></div><span class="small-count">${queue.length}</span></header>
        ${renderEncounterList(queue, selected?.id, 'triage')}
        <button class="text-button queue-add" type="button" data-action="navigate" data-view="reception">Registrar llegada</button>
      </section>

      <section class="panel doctors-panel" aria-labelledby="doctors-title">
        <header class="panel-heading"><div><h2 id="doctors-title">Doctores disponibles</h2><p class="panel-subtitle">Selecciona el doctor que atenderá al paciente</p></div></header>
        ${doctors.length
        ? `<ul class="doctors-list">${doctors.map((doctor) => {
            const quota = doctorQuotaLabel(doctor);
            return `<li class="doctor-row${quota.isFull ? ' is-full' : ''}">
              <div class="doctor-copy">
                <strong>Dr(a). ${escapeHtml(doctor.fullName)}</strong>
                <span class="doctor-area">${escapeHtml(doctor.specialty ? dailyAreaLabel(doctor.specialty) : dailyAreaLabel(doctor.dailyArea ?? 'consultation'))}</span>
                <span class="doctor-count">${escapeHtml(quota.label)}</span>
                ${quota.isFull ? '<span class="doctor-full">Cupo completo</span>' : ''}
              </div>
              ${!quota.isFull
            ? `<button class="button button-secondary doctor-select" type="button" data-action="select-doctor-for-triage" data-doctor-id="${escapeHtml(doctor.userId)}">Asignar doctor</button>`
            : `<span class="status-pill status-negative">Lleno</span>`}
            </li>`;
          }).join('')}</ul>`
        : `<div class="empty-state"><p>No hay doctores registrados con área asignada hoy.</p></div>`}
      </section>

      ${selected
    ? `<section class="panel work-panel" aria-labelledby="triage-form-title">${renderTriageForm(selected, availableDoctors)}</section>`
    : `<section class="panel work-panel patient-not-selected" aria-labelledby="triage-form-title">
        <div class="empty-state detail-empty">
          <h2 id="triage-form-title">Selecciona un paciente</h2>
          <p>Haz clic en un paciente de la lista de la izquierda para registrar su triaje.</p>
          ${queue.length ? `<p class="list-caption">${queue.length} ${queue.length === 1 ? 'paciente' : 'pacientes'} esperando valoración</p>` : ''}
        </div>
      </section>`}
    </div>`;
}

function renderEncounterList(queue, selectedId, type) {
  if (!queue.length) return '<div class="empty-state queue-empty"><p>No hay personas esperando en esta cola.</p></div>';
  return `<ul class="queue-list">${queue.map((encounter) => {
    const patient = patientFor(encounter);
    const selected = encounter.id === selectedId;
    const pendingResults = type === 'consultation' ? consultationPendingResults(patient?.id).length : 0;
    const receptionistName = staffName(encounter.createdBy);
    const waitMinutes = Math.max(0, Math.floor((Date.now() - new Date(encounter.arrivedAt).getTime()) / 60000));
    const waitText = Number.isFinite(waitMinutes) ? ` · espera ${waitMinutes} min` : '';
    const detail = type === 'triage'
      ? receptionistName
        ? `Recepción: ${escapeHtml(receptionistName)}${waitText}`
        : `Llegó${waitText}`
      : `Motivo: ${escapeHtml(encounter.triage?.reason ?? 'Ingreso directo sin triaje')}${pendingResults ? ` · ${pendingResults} resultado${pendingResults === 1 ? '' : 's'} listo${pendingResults === 1 ? '' : 's'}` : ''}${waitText}`;
    return `<li><button class="queue-row ${selected ? 'selected' : ''}" type="button" data-action="select-encounter" data-encounter-id="${encounter.id}" data-queue="${type}" aria-pressed="${selected}">
      <span class="patient-initial patient-initial-large" aria-hidden="true">${escapeHtml(patient?.name.charAt(0) ?? '?')}</span>
      <span class="queue-row-copy"><strong>${escapeHtml(patient?.name ?? 'Ficha no disponible')}</strong><small>${detail}</small></span>
      <time datetime="${encounter.arrivedAt}">${formatDate(encounter.arrivedAt, { hour: '2-digit', minute: '2-digit' })}</time>
    </button></li>`;
  }).join('')}</ul>`;
}

function renderTriageForm(encounter, availableDoctors = []) {
  const patient = patientFor(encounter);
  const values = encounter.triage ?? {};
  const currentDoctor = values.doctorId || encounter.doctorId || null;
  const currentPatientType = values.patientType || encounter.patientType || 'regular';
  const receptionistName = staffName(encounter.createdBy);

  return `
    <div class="work-heading">
      <div><p class="eyebrow-text">Paciente en triaje</p><h2 id="triage-form-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2><p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)}</p></div>
      ${receptionistName ? `<span class="status-pill status-neutral">Recepción: ${escapeHtml(receptionistName)}</span>` : ''}
      <span class="status-pill status-warning">Pendiente</span>
      ${encounter.triage?.recordedBy ? `<span class="status-pill status-neutral">Registrado por ${escapeHtml(staffName(encounter.triage.recordedBy))}</span>` : ''}
    </div>
    <div class="safety-note" role="note"><strong>Guía para el personal</strong><p>Confirma la identidad y las mediciones. Esta demo no detecta urgencias ni interpreta signos vitales; ante una alarma, aplica el protocolo local.</p></div>
    <form class="stack-form triage-form" id="triage-form" data-encounter-id="${encounter.id}" novalidate>
      <div class="field">
        <label for="triage-reason">Motivo de consulta</label>
        <textarea class="text-input" id="triage-reason" name="reason" rows="2" required aria-describedby="triage-reason-error">${escapeHtml(values.reason ?? '')}</textarea>
        <span class="field-error" id="triage-reason-error" data-error-for="reason"></span>
      </div>
      <div class="field">
        <label for="triage-doctor">Doctor asignado</label>
        <select class="text-input" id="triage-doctor" name="doctorId" required aria-describedby="triage-doctor-error">
          <option value="">Selecciona un doctor</option>
          ${availableDoctors.map((doctor) => {
            const quota = doctorQuotaLabel(doctor);
            return `<option value="${escapeHtml(doctor.userId)}"${currentDoctor === doctor.userId ? ' selected' : ''}${quota.isFull ? ' disabled' : ''}>
              Dr(a). ${escapeHtml(doctor.fullName)} · ${escapeHtml(doctor.specialty ? dailyAreaLabel(doctor.specialty) : dailyAreaLabel(doctor.dailyArea ?? 'consultation'))} · ${escapeHtml(quota.label)}${quota.isFull ? ' (cupo completo)' : ''}
            </option>`;
          }).join('')}
        </select>
        <span class="field-error" id="triage-doctor-error" data-error-for="doctorId"></span>
        <span class="field-hint">Solo doctores con cupo disponible pueden recibir pacientes.</span>
      </div>
      <div class="field">
        <label for="triage-patient-type">Tipo de paciente</label>
        <select class="text-input" id="triage-patient-type" name="patientType" required aria-describedby="triage-patient-type-error">
          <option value="regular"${currentPatientType === 'regular' ? ' selected' : ''}>Regular (hasta 20 por doctor al día)</option>
          <option value="sporadic"${currentPatientType === 'sporadic' ? ' selected' : ''}>Esporádico (hasta 2 por doctor al día)</option>
        </select>
        <span class="field-error" id="triage-patient-type-error" data-error-for="patientType"></span>
      </div>
      <fieldset class="measurement-group">
        <legend>Signos y medidas</legend>
        <div class="measurement-grid">
          ${measurementField('temperature', 'Temperatura', '°C', '30', '45', '0.1', values.temperature, 'triage-temperature')}
          ${measurementField('pulse', 'Pulso', 'lpm', '20', '250', '1', values.pulse, 'triage-pulse')}
          ${measurementField('systolic', 'Presión sistólica', 'mmHg', '50', '260', '1', values.systolic, 'triage-systolic')}
          ${measurementField('diastolic', 'Presión diastólica', 'mmHg', '30', '160', '1', values.diastolic, 'triage-diastolic')}
          ${measurementField('oxygen', 'Saturación', '%', '50', '100', '1', values.oxygen, 'triage-oxygen')}
          ${measurementField('weight', 'Peso', 'kg', '1', '300', '0.1', values.weight, 'triage-weight')}
          ${measurementField('height', 'Talla', 'cm', '30', '230', '0.1', values.height, 'triage-height')}
        </div>
      </fieldset>
      <p class="form-message" id="triage-form-message" role="alert"></p>
      <div class="form-actions"><button class="button button-primary" type="submit">Guardar triaje y enviar a consulta</button></div>
    </form>`;
}

function measurementField(name, label, unit, min, max, step, value, id) {
  return `<div class="field measurement-field">
    <label for="${id}">${label} <span class="unit">(${unit})</span></label>
    <input class="text-input" id="${id}" name="${name}" type="number" min="${min}" max="${max}" step="${step}" value="${value ?? ''}" inputmode="decimal" required aria-describedby="${id}-error">
    <span class="field-error" id="${id}-error" data-error-for="${name}"></span>
  </div>`;
}

function renderConsultation() {
  const consultationQueue = openByStatus('consultation');
  const triageQueue = openByStatus('triage');

  // Consultorio por especialidad: cada médico solo ve a los pacientes asignados
  // a él, que en triaje se asignaron según la especialidad con la que se registró.
  const currentDoctorId = state.session?.user?.id ?? null;
  const doctor = state.staffDirectory?.find((d) => d.userId === currentDoctorId);
  const isDoctor = state.profile?.app_role === 'doctor';
  const dailySpecialty = MEDICAL_SPECIALTIES.has(state.dailyAssignment?.area)
    ? state.dailyAssignment.area
    : '';
  const currentSpecialty = String(
    state.profile?.specialty || doctor?.specialty || dailySpecialty || userMeta().specialty || '',
  ).trim();
  const specialtyOfDoctor = (userId) => String(
    state.staffDirectory?.find((d) => d.userId === userId)?.specialty ?? '',
  ).trim();
  // Sin especialidad registrada (cuentas antiguas) no se bloquea por especialidad;
  // si ambos médicos tienen especialidad, deben coincidir.
  const matchesMySpecialty = (encounter) => {
    if (!currentSpecialty) return true;
    const assignedSpecialty = specialtyOfDoctor(encounter.doctorId);
    return !assignedSpecialty || assignedSpecialty === currentSpecialty;
  };
  const isMyPatient = (encounter) => encounter.doctorId === currentDoctorId && matchesMySpecialty(encounter);
  // Continuidad al regresar de estudios: basta compartir especialidad con el
  // médico que ordenó el estudio, aunque el doctor de turno ya haya cambiado.
  const sameSpecialtyAsMe = (encounter) => {
    if (!encounter?.doctorId) return false;
    if (encounter.doctorId === currentDoctorId) return true;
    if (!currentSpecialty) return false;
    const assignedSpecialty = specialtyOfDoctor(encounter.doctorId);
    return Boolean(assignedSpecialty) && assignedSpecialty === currentSpecialty;
  };

  const doctorPatients = isDoctor
    ? consultationQueue.filter(isMyPatient)
    : consultationQueue.filter((e) => e.doctorId === currentDoctorId);

  const entries = state.patients
    .map((patient) => consultationEntryFor(patient))
    .sort((a, b) => a.patient.name.localeCompare(b.patient.name, 'es'));
  const allReturning = entries.filter((entry) => entry.mode === 'new' && entry.pending.length);
  const returning = isDoctor
    ? allReturning.filter((entry) => entry.pending.some(
      (order) => sameSpecialtyAsMe(encounterById(order.encounterId)),
    ) || closedForPatient(entry.patient.id).some(sameSpecialtyAsMe))
    : allReturning;
  // Los pendientes de triaje aún no tienen especialidad asignada: no entran al consultorio.
  const visibleTriageQueue = isDoctor ? [] : triageQueue;

  // Buscador del consultorio: filtra solo la cola ya visible (su especialidad),
  // por nombre o DNI, sin importar mayúsculas ni tildes.
  const consultQuery = String(state.consultSearch ?? '').trim().toLocaleLowerCase('es')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matchesConsultQuery = (patient) => {
    if (!consultQuery) return true;
    const text = `${patient?.name ?? ''} ${patient?.document ?? ''}`.toLocaleLowerCase('es')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return text.includes(consultQuery);
  };
  const visibleDoctorPatients = doctorPatients.filter((e) => matchesConsultQuery(patientFor(e)));
  const visibleReturning = returning.filter((entry) => matchesConsultQuery(entry.patient));
  // Con estudios por revisar: resultados ya listos de la misma especialidad que
  // aún no están en la cola principal ni en "Vienen de estudios" (p. ej. el
  // paciente está en triaje o con otro médico de la misma especialidad).
  // El buscador también los encuentra por nombre o DNI.
  const studyReviewEntries = isDoctor
    ? entries.filter((entry) => entry.pending.length
      && !doctorPatients.some((e) => e.patientId === entry.patient.id)
      && !returning.some((r) => r.patient.id === entry.patient.id)
      && entry.pending.some((order) => sameSpecialtyAsMe(encounterById(order.encounterId))))
    : [];
  const visibleStudyReview = studyReviewEntries.filter((entry) => matchesConsultQuery(entry.patient));

  let selected = encounterById(state.selectedEncounterId);
  if (!selected || selected.status !== 'consultation' || (isDoctor && !isMyPatient(selected) && !sameSpecialtyAsMe(selected) && selected.doctorId)) {
    selected = null;
    state.selectedEncounterId = null;
  }

  const quota = doctor ? validateDoctorQuota(doctor) : null;

  const totalCount = doctorPatients.length + visibleTriageQueue.length + returning.length;

  return `
    <div class="queue-layout consultation-layout">
      <section class="panel queue-panel" aria-labelledby="consultation-queue-title">
        <header class="panel-heading">
          <div><h2 id="consultation-queue-title">En espera de consulta</h2><p class="panel-subtitle">${currentSpecialty ? `Tus pacientes de ${escapeHtml(dailyAreaLabel(currentSpecialty))}` : 'Tus pacientes asignados'}</p></div>
          ${doctor && quota
          ? `<span class="small-count">${doctorPatients.length} / ${quota.totalCapacity} cupos</span>`
          : `<span class="small-count">${doctorPatients.length}</span>`}
        </header>
        <form class="search-form consultation-queue-search" id="consultation-search-form" role="search">
          <input class="text-input" id="consultation-query" name="query" type="search" value="${escapeHtml(state.consultSearch ?? '')}" placeholder="Buscar por nombre o DNI" autocomplete="off" aria-label="Buscar paciente por nombre o DNI">
        </form>
        ${doctor && quota && quota.isFull
          ? `<div class="safety-note" role="note"><strong>Cupo completo</strong><p>Has alcanzado tu límite de ${quota.totalCapacity} pacientes hoy (20 regulares + 2 esporádicos).</p></div>`
          : ''}
        ${visibleDoctorPatients.length ? `
          <p class="list-caption">Triaje completado (tus pacientes)</p>
          ${renderEncounterList(visibleDoctorPatients, selected?.id, 'consultation')}` : ''}
        ${visibleTriageQueue.length ? `
          <p class="list-caption">Vienen de triaje (pendientes - no asignados a ti)</p>
          <ul class="consult-results">${visibleTriageQueue.map((encounter) => {
            const patient = patientFor(encounter);
            const entry = consultationEntryFor(patient);
            return renderConsultationResultRow(entry);
          }).join('')}</ul>` : ''}
        ${visibleReturning.length ? `
          <p class="list-caption">Vienen de estudios</p>
          <ul class="consult-results">${visibleReturning.map((entry) => renderConsultationResultRow(entry)).join('')}</ul>` : ''}
        ${visibleStudyReview.length ? `
          <p class="list-caption">Con estudios por revisar</p>
          <ul class="consult-results">${visibleStudyReview.map((entry) => renderConsultationResultRow({
            ...entry,
            label: `${entry.pending.length} ${entry.pending.length === 1 ? 'resultado listo' : 'resultados listos'}`,
            action: 'Revisar estudios',
          })).join('')}</ul>` : ''}
        ${visibleDoctorPatients.length === 0 && visibleTriageQueue.length === 0 && visibleReturning.length === 0 && visibleStudyReview.length === 0
    ? (consultQuery
      ? `<div class="empty-state queue-empty"><p>No hay coincidencias para &ldquo;${escapeHtml(state.consultSearch.trim())}&rdquo;.</p></div>`
      : '<div class="empty-state queue-empty"><p>No hay pacientes asignados a ti hoy.</p></div>')
    : ''}
      </section>
      <section class="panel work-panel" aria-labelledby="consultation-title">
        ${selected ? renderConsultationForm(selected) : `
          <div class="empty-state detail-empty">
            <h2 id="consultation-title">Selecciona un paciente</h2>
            <p>Haz clic en un paciente de la lista de la izquierda para ver su atención en consulta.</p>
          </div>`}
      </section>
    </div>`;
}

function renderConsultationForm(encounter) {
  const patient = patientFor(encounter);
  const triage = encounter.triage ?? {};
  return `
    <div class="work-heading">
      <div>
        <p class="eyebrow-text">Atención en consulta</p>
        <h2 id="consultation-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2>
        <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)} · ${patientAge(patient?.birthDate)} · Llegó ${formatDate(encounter.arrivedAt, { hour: '2-digit', minute: '2-digit' })}</p>
        ${encounter.doctorId ? `<p class="work-subtitle">Médico a cargo: ${escapeHtml(staffName(encounter.doctorId))}</p>` : ''}
        <div class="consultation-quick-actions">
          <button class="button button-secondary" type="button" data-action="open-clinical-history">Historia clínica</button>
          <button class="button button-secondary" type="button" data-action="open-study-results">Resultados de estudios</button>
          ${canOrderDiagnosticStudies() ? `<button class="button button-secondary" type="button" data-action="open-study-order">Solicitar estudio</button>` : ''}
          ${canPrescribeMedicines() ? `<button class="button button-secondary" type="button" data-action="open-prescription-form">Prescribir medicina</button>` : ''}
        </div>
      </div>
      ${encounter.triage
    ? '<span class="status-pill status-positive">Triaje completo</span>'
    : '<span class="status-pill status-warning">Ingreso directo · sin triaje</span>'}
    </div>
    ${renderPendingResultsNotice(encounter)}
    ${encounter.triage ? `
    <section class="triage-summary" aria-labelledby="triage-summary-title">
      <div class="subsection-heading"><h3 id="triage-summary-title">Resumen de triaje</h3><span>${formatDate(encounter.triagedAt, { hour: '2-digit', minute: '2-digit' })}</span></div>
      <p class="reason-line"><strong>Motivo</strong><span>${escapeHtml(triage.reason ?? 'Sin triaje registrado')}</span></p>
      <dl class="vitals-list">
        <div><dt>Temperatura</dt><dd>${triage.temperature ?? '—'} <small>°C</small></dd></div>
        <div><dt>Presión</dt><dd>${triage.systolic ?? '—'}/${triage.diastolic ?? '—'} <small>mmHg</small></dd></div>
        <div><dt>Pulso</dt><dd>${triage.pulse ?? '—'} <small>lpm</small></dd></div>
        <div><dt>Saturación</dt><dd>${triage.oxygen ?? '—'} <small>%</small></dd></div>
        <div><dt>Peso</dt><dd>${triage.weight ?? '—'} <small>kg</small></dd></div>
        <div><dt>Talla</dt><dd>${triage.height ?? '—'} <small>cm</small></dd></div>
      </dl>
    </section>` : `
    <section class="triage-summary triage-summary-empty" aria-labelledby="triage-summary-title">
      <div class="subsection-heading"><h3 id="triage-summary-title">Resumen de triaje</h3><span>Sin registro</span></div>
      <p class="empty-inline">El paciente ingresó directamente a consulta sin mediciones de triaje. Confirma la identidad y evalúa según el protocolo local.</p>
    </section>`}
    <div class="safety-note safety-note-quiet" role="note"><strong>Registro profesional</strong><p>Documenta únicamente la evaluación y el plan que determine el personal. No se generan diagnósticos ni tratamientos automáticos.</p></div>
    ${renderEncounterDiagnosticSection(encounter)}
    ${canPrescribeMedicines() ? renderPrescriptionSection(encounter) : ''}
    <form class="stack-form consultation-form" id="consultation-form" data-encounter-id="${escapeHtml(encounter.id)}" novalidate>
      <div class="field-grid">
        <div class="field">
          <label for="consult-diagnosis-code">Diagnóstico CIE-10 (código)</label>
          <input class="text-input" id="consult-diagnosis-code" name="diagnosisCode" value="${escapeHtml(encounter.diagnosisCode ?? '')}" placeholder="Ej.: J06.9" autocomplete="off" aria-describedby="consult-diagnosis-code-error">
          <span class="field-error" id="consult-diagnosis-code-error" data-error-for="diagnosisCode"></span>
        </div>
        <div class="field">
          <label for="consult-diagnosis-name">Diagnóstico (descripción)</label>
          <input class="text-input" id="consult-diagnosis-name" name="diagnosisName" value="${escapeHtml(encounter.diagnosisName ?? '')}" placeholder="Descripción del diagnóstico" autocomplete="off">
        </div>
      </div>
      <div class="field">
        <label for="consult-notes">Notas de consulta</label>
        <textarea class="text-input" id="consult-notes" name="notes" rows="3" required aria-describedby="consult-notes-error">${escapeHtml(encounter.notes)}</textarea>
        <span class="field-error" id="consult-notes-error" data-error-for="notes"></span>
      </div>
      <div class="field">
        <label for="consult-plan">Plan indicado por el personal</label>
        <textarea class="text-input" id="consult-plan" name="plan" rows="3" required aria-describedby="consult-plan-hint consult-plan-error">${escapeHtml(encounter.plan)}</textarea>
        <span class="field-hint" id="consult-plan-hint">Sin sugerencias automáticas; registra lo definido durante la consulta.</span>
        <span class="field-error" id="consult-plan-error" data-error-for="plan"></span>
      </div>
      <p class="form-message" id="consult-form-message" role="alert"></p>
      <div class="form-actions">
        <button class="button button-secondary" type="button" data-action="save-consultation" data-encounter-id="${encounter.id}">Guardar nota y plan</button>
        <button class="button button-primary" type="submit">Cerrar atención</button>
      </div>
    </form>`;
}

function canPrescribeMedicines() {
  if (state.mode !== 'supabase') return true;
  return ['doctor', 'admin'].includes(state.profile?.app_role);
}

// Estudios con resultado emitido (aún sin revisión médica) del paciente.
function consultationPendingResults(patientId) {
  if (!patientId) return [];
  const encounterIds = new Set(
    state.encounters.filter((item) => item.patientId === patientId).map((item) => item.id),
  );
  return state.diagnosticOrders
    .filter((order) => encounterIds.has(order.encounterId) && order.status === 'resulted')
    .sort((a, b) => new Date(b.resultedAt ?? b.orderedAt) - new Date(a.resultedAt ?? a.orderedAt));
}

function consultationEntryFor(patient) {
  const open = findOpenEncounter(patient.id, state.encounters);
  const pending = consultationPendingResults(patient.id);
  if (open?.status === 'consultation') {
    return { patient, open, pending, mode: 'open', label: 'En espera de consulta', statusClass: 'status-positive', action: 'Abrir consulta' };
  }
  if (open?.status === 'triage') {
    return { patient, open, pending, mode: 'skip', label: 'Pendiente de triaje', statusClass: 'status-neutral', action: 'Atender sin triaje' };
  }
  if (pending.length) {
    return {
      patient,
      open,
      pending,
      mode: 'new',
      label: `${pending.length} ${pending.length === 1 ? 'resultado listo' : 'resultados listos'}`,
      statusClass: 'status-warning',
      action: 'Ingresar a consulta',
    };
  }
  return { patient, open, pending, mode: 'new', label: 'Sin atención activa', statusClass: 'status-neutral', action: 'Ingresar a consulta' };
}

function renderConsultationResultRow(entry) {
  const { patient, pending, label, statusClass, action } = entry;
  return `<li class="consult-row">
    <span class="patient-initial" aria-hidden="true">${escapeHtml(formatDisplayName(patient.name).charAt(0))}</span>
    <span class="consult-row-copy">
      <strong>${escapeHtml(formatDisplayName(patient.name))}</strong>
      <small>${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}${pending.length ? ` · ${pending.map((order) => escapeHtml(order.studyName)).join(', ')}` : ''}</small>
    </span>
    <span class="consult-row-actions">
      <span class="status-pill ${statusClass}">${escapeHtml(label)}</span>
      <button class="button button-secondary consult-row-action" type="button" data-action="consult-patient" data-patient-id="${escapeHtml(patient.id)}">${escapeHtml(action)}</button>
    </span>
  </li>`;
}



function renderPendingResultsNotice(encounter) {
  const patient = patientFor(encounter);
  const pending = consultationPendingResults(patient?.id);
  if (!pending.length) return '';
  return `
    <section class="results-ready-notice" aria-labelledby="results-ready-title">
      <div class="results-ready-copy">
        <strong id="results-ready-title">${pending.length} ${pending.length === 1 ? 'resultado listo' : 'resultados listos'} para revisar</strong>
        <small>${pending.map((order) => escapeHtml(order.studyName)).join(' · ')}</small>
      </div>
      <button class="button button-secondary" type="button" data-action="open-study-results">Ver resultados</button>
    </section>`;
}

function prescriptionsForEncounter(encounterId) {
  return state.prescriptions
    .filter((item) => item.encounterId === encounterId)
    .sort((a, b) => new Date(b.prescribedAt) - new Date(a.prescribedAt));
}

function renderPrescriptionSection(encounter) {
  const list = prescriptionsForEncounter(encounter.id);
  return `
    <section class="prescription-section" aria-labelledby="prescription-title">
      <div class="subsection-heading">
        <h3 id="prescription-title">Prescripción de medicinas</h3>
        <span>${list.length} ${list.length === 1 ? 'medicina' : 'medicinas'}</span>
      </div>
      <p class="history-guidance">Medicinas prescritas en esta atención. Para agregar nuevas medicinas, haz clic en el botón superior "Prescribir medicina".</p>
      ${aiEnabled() && list.some((item) => item.status === 'active') ? `
        <div class="ai-actions">
          <button class="button button-secondary" type="button" data-action="ai-medicine-warnings" data-patient-id="${escapeHtml(patientFor(encounter)?.id ?? '')}" ${aiBusy('warnings') ? 'disabled' : ''}>
            ${aiBusy('warnings') ? 'Revisando…' : 'Avisos preventivos con IA'}
          </button>
          <span class="field-hint">Solo alertas de apoyo; nunca reemplazan al profesional.</span>
        </div>
        ${aiResultBlock('warnings', 'Avisos preventivos')}
      ` : ''}
      ${list.length
      ? `<ul class="prescription-list">${list.map((item) => renderPrescriptionItem(item)).join('')}</ul>`
      : '<p class="empty-inline">Todavía no hay medicinas prescritas en esta atención.</p>'}
    </section>`;
}

function renderPrescriptionItem(item) {
  return `
    <li class="prescription-item">
      <div class="prescription-item-head">
        <strong>${escapeHtml(item.medication)}</strong>
        <span class="status-pill ${item.status === 'active' ? 'status-positive' : 'status-neutral'}">${item.status === 'active' ? 'Activa' : 'Anulada'}</span>
      </div>
      <p class="prescription-copy">${escapeHtml(item.dose)} · ${escapeHtml(item.frequency)}${item.duration ? ` · ${escapeHtml(item.duration)}` : ''}</p>
      ${item.notes ? `<p class="prescription-notes">${escapeHtml(item.notes)}</p>` : ''}
      <div class="prescription-meta">
        <span>Prescrita ${formatDate(item.prescribedAt, { hour: '2-digit', minute: '2-digit' })} por ${escapeHtml(staffName(item.prescribedBy) ?? '—')}</span>
        ${item.cancelledAt ? `<span>Anulada ${formatDate(item.cancelledAt, { hour: '2-digit', minute: '2-digit' })}</span>` : ''}
        ${item.dispensedAt ? `<span>Entregada ${formatDate(item.dispensedAt, { hour: '2-digit', minute: '2-digit' })} por ${escapeHtml(staffName(item.dispensedBy) ?? '—')}</span>` : ''}
        ${item.status === 'active' && !item.dispensedAt && canProcessDiagnosticStudies()
      ? `<button class="text-button text-button-success" type="button" data-action="dispense-prescription" data-prescription-id="${escapeHtml(item.id)}">Dispensar en farmacia</button>`
      : ''}
        ${item.status === 'active' && !item.dispensedAt && canPrescribeMedicines()
      ? `<button class="text-button" type="button" data-action="cancel-prescription" data-prescription-id="${escapeHtml(item.id)}">Anular</button>`
      : ''}
      </div>
    </li>`;
}

function renderMedications() {
  const pendingItems = (state.prescriptions ?? []).filter(
    (item) => item.status === 'active' && !item.dispensedAt,
  );
  const byPatient = new Map();
  pendingItems.forEach((item) => {
    const patient = patientFor(encounterById(item.encounterId));
    const key = patient?.id ?? 'unknown';
    if (!byPatient.has(key)) byPatient.set(key, { patient, items: [] });
    byPatient.get(key).items.push(item);
  });
  const allGroups = [...byPatient.values()].sort(
    (a, b) => String(a.patient?.name ?? '').localeCompare(String(b.patient?.name ?? ''), 'es'),
  );
  const query = String(state.medicationSearch ?? '').trim().toLocaleLowerCase('es')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matchesQuery = (patient) => {
    if (!query) return true;
    const text = `${patient?.name ?? ''} ${patient?.document ?? ''}`.toLocaleLowerCase('es')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return text.includes(query);
  };
  const visibleGroups = allGroups.filter((group) => matchesQuery(group.patient));
  const selectedGroup = byPatient.get(state.medicationPatientId) ?? null;
  const selectedItems = selectedGroup
    ? [...selectedGroup.items].sort((a, b) => new Date(b.prescribedAt) - new Date(a.prescribedAt))
    : [];
  const canDeliver = canProcessDiagnosticStudies();

  return `
    <div class="queue-layout consultation-layout">
      <section class="panel queue-panel" aria-labelledby="medications-title">
        <header class="panel-heading">
          <div><h2 id="medications-title">Pacientes con medicinas</h2></div>
        </header>
        <div class="field">
          <label for="medication-search">Buscar por nombre o DNI</label>
          <input class="text-input" id="medication-search" name="query" type="search" value="${escapeHtml(state.medicationSearch ?? '')}" placeholder="Escribe nombre o DNI" autocomplete="off" aria-label="Buscar paciente por nombre o DNI">
        </div>
        ${visibleGroups.length ? `<ul class="queue-list">${visibleGroups.map((group) => {
          const isSelected = Boolean(selectedGroup && group.patient && selectedGroup.patient?.id === group.patient.id);
          return `<li><button class="queue-row${isSelected ? ' selected' : ''}" type="button" data-action="select-medication-patient" data-patient-id="${escapeHtml(group.patient?.id ?? '')}" aria-pressed="${isSelected}">
            <span class="patient-initial patient-initial-large" aria-hidden="true">${escapeHtml(group.patient?.name.charAt(0) ?? '?')}</span>
            <span class="queue-row-copy"><strong>${escapeHtml(group.patient?.name ?? 'Ficha no disponible')}</strong><small>${escapeHtml(group.patient?.document ?? '—')} · ${group.items.length} por entregar</small></span>
          </button></li>`;
        }).join('')}</ul>`
          : `<div class="empty-state queue-empty"><p>${query ? 'Sin coincidencias para esa búsqueda.' : 'No hay medicinas pendientes de entrega.'}</p></div>`}
      </section>
      <section class="panel work-panel" aria-labelledby="medication-detail-title">
        ${selectedGroup ? `
          <div class="work-heading">
            <div>
              <p class="eyebrow-text">Medicinas del paciente</p>
              <h2 id="medication-detail-title">${escapeHtml(selectedGroup.patient?.name ?? 'Ficha no disponible')}</h2>
              <p class="work-subtitle">${escapeHtml(selectedGroup.patient?.document ?? '—')} · ${escapeHtml(patientAge(selectedGroup.patient?.birthDate))}</p>
            </div>
          </div>
          <ul class="prescription-list">${selectedItems.map((item) => {
            const justDelivered = state.justDeliveredId === item.id;
            return `<li class="prescription-item${justDelivered ? ' delivered-flash' : ''}">
              <div class="prescription-item-head">
                <strong>${escapeHtml(item.medication)}</strong>
                <span class="status-pill ${justDelivered ? 'status-positive' : 'status-warning'}">${justDelivered ? 'Entregada' : 'Pendiente'}</span>
              </div>
              <p class="prescription-copy">${escapeHtml(item.dose)} · ${escapeHtml(item.frequency)}${item.duration ? ` · ${escapeHtml(item.duration)}` : ''}</p>
              ${item.notes ? `<p class="prescription-notes">${escapeHtml(item.notes)}</p>` : ''}
              <div class="prescription-meta">
                <span>Prescrita ${formatDate(item.prescribedAt, { hour: '2-digit', minute: '2-digit' })} por ${escapeHtml(staffName(item.prescribedBy) ?? '—')}</span>
                ${justDelivered
                  ? '<span class="status-pill status-positive">Entregada</span>'
                  : canDeliver
                    ? `<button class="button button-primary" type="button" data-action="dispense-prescription" data-prescription-id="${escapeHtml(item.id)}">Entregar</button>`
                    : ''}
              </div>
            </li>`;
          }).join('')}</ul>` : `
          <div class="empty-state detail-empty">
            <h2 id="medication-detail-title">Selecciona un paciente</h2>
            <p>Haz clic en un paciente de la lista para ver sus medicinas pendientes de entrega.</p>
          </div>`}
      </section>
    </div>`;
}

function renderClinicalHistoryScreen() {
  const encounter = encounterById(state.selectedEncounterId);
  const patient = encounter ? patientFor(encounter) : null;
  if (!patient) {
    return `
      <section class="panel" aria-labelledby="clinical-history-title">
        <div class="work-heading">
          <div><p class="eyebrow-text">Historia clínica</p><h2 id="clinical-history-title">Sin paciente en consulta</h2></div>
          <button class="button button-secondary" type="button" data-action="close-clinical-history">Volver a la consulta</button>
        </div>
        <div class="empty-state"><p>Selecciona una atención en la cola de consulta para ver su historia clínica.</p></div>
      </section>`;
  }
  const history = closedForPatient(patient.id);
  return `
    <section class="panel history-screen" aria-labelledby="clinical-history-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Historia clínica</p>
          <h2 id="clinical-history-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="close-clinical-history">Volver a la consulta</button>
      </div>
      <section class="consult-history" aria-labelledby="consult-visits-title">
        <div class="subsection-heading">
          <h3 id="consult-visits-title">Atenciones previas</h3>
          <span>${history.length} ${history.length === 1 ? 'visita' : 'visitas'}</span>
        </div>
        <p class="history-guidance">Revisa las mediciones, notas, planes y estudios registrados en visitas anteriores.</p>
        ${aiEnabled() && history.length ? `
          <div class="ai-actions">
            <button class="button button-secondary" type="button" data-action="ai-history-summary" data-patient-id="${escapeHtml(patient.id)}" ${aiBusy('history') ? 'disabled' : ''}>
              ${aiBusy('history') ? 'Resumiendo…' : 'Resumir historia con IA'}
            </button>
            <span class="field-hint">La IA solo resume lo ya registrado; no genera diagnósticos.</span>
          </div>
          ${aiResultBlock('history', 'Resumen de la historia clínica')}
        ` : ''}
        ${renderClinicalHistory(history)}
      </section>
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. Estos datos no tienen validez clínica.</p>
    </section>`;
}

function renderStudyResultsScreen() {
  const encounter = encounterById(state.selectedEncounterId);
  const patient = encounter ? patientFor(encounter) : null;
  if (!patient) {
    return `
      <section class="panel" aria-labelledby="study-results-title">
        <div class="work-heading">
          <div><p class="eyebrow-text">Resultados de estudios</p><h2 id="study-results-title">Sin paciente en consulta</h2></div>
          <button class="button button-secondary" type="button" data-action="close-study-results">Volver a la consulta</button>
        </div>
        <div class="empty-state"><p>Selecciona una atención en la cola de consulta para ver los resultados de sus estudios.</p></div>
      </section>`;
  }
  const patientEncounterIds = new Set(
    state.encounters.filter((item) => item.patientId === patient.id).map((item) => item.id),
  );
  const results = state.diagnosticOrders
    .filter((order) => patientEncounterIds.has(order.encounterId) && ['resulted', 'reviewed'].includes(order.status))
    .sort((a, b) => new Date(b.resultedAt ?? b.orderedAt) - new Date(a.resultedAt ?? a.orderedAt));
  const groups = groupResultsByDate(results);
  const activeGroup = groups.find((group) => group.date === state.studyResultsDate) ?? null;
  const guidance = aiEnabled() ? 'El OCR es de apoyo: verifica el texto contra el documento original.' : '';
  return activeGroup
    ? renderStudyResultsDateScreen(patient, activeGroup, guidance)
    : renderStudyResultsDatesScreen(patient, groups, guidance);
}

function studyResultDateKey(order) {
  const value = order.resultedAt ?? order.orderedAt;
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function studyResultDateLabel(key) {
  return formatDate(`${key}T12:00:00`);
}

function groupResultsByDate(results) {
  const byDate = new Map();
  for (const order of results) {
    const key = studyResultDateKey(order);
    if (!byDate.has(key)) byDate.set(key, { date: key, orders: [], pending: 0 });
    const group = byDate.get(key);
    group.orders.push(order);
    if (order.status === 'resulted') group.pending += 1;
  }
  return [...byDate.values()].sort((a, b) => {
    const pendingFirst = Number(b.pending > 0) - Number(a.pending > 0);
    return pendingFirst || b.date.localeCompare(a.date);
  });
}

function renderResultDateRow(group) {
  const total = group.orders.length;
  const summary = `${total} ${total === 1 ? 'estudio' : 'estudios'}${group.pending ? ` · ${group.pending} ${group.pending === 1 ? 'pendiente' : 'pendientes'} de revisión` : ''}`;
  return `
    <button class="result-date-row${group.pending ? ' is-pending' : ''}" type="button" data-action="open-study-results-date" data-date="${escapeHtml(group.date)}">
      <span class="result-date-row-copy">
        <strong>${group.pending ? '<span class="await-dot" aria-hidden="true"></span>' : ''}${escapeHtml(studyResultDateLabel(group.date))}</strong>
        <small>${summary}</small>
      </span>
      <span class="result-date-row-state">
        ${group.pending
      ? '<span class="status-pill status-negative is-awaiting">Esperando revisión</span>'
      : '<span class="status-pill status-positive">Estudio ya revisado</span>'}
        <span class="result-date-row-chevron" aria-hidden="true">›</span>
      </span>
    </button>`;
}

function renderStudyResultsDatesScreen(patient, groups, guidance) {
  const pendingDates = groups.filter((group) => group.pending > 0).length;
  const countLabel = !groups.length
    ? ''
    : pendingDates
      ? `${pendingDates} de ${groups.length} ${groups.length === 1 ? 'fecha' : 'fechas'} con pendientes`
      : `${groups.length} ${groups.length === 1 ? 'fecha revisada' : 'fechas revisadas'}`;
  return `
    <section class="panel results-screen" aria-labelledby="study-results-title">
      <div class="work-heading">
        <div>
          <h2 id="study-results-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="close-study-results">← Volver a la consulta</button>
      </div>
      <section class="consult-history" aria-labelledby="study-results-dates-title">
        <div class="subsection-heading">
          <h3 id="study-results-dates-title">Fechas con resultados</h3>
          <span class="small-count${pendingDates ? ' is-alert' : ''}">${countLabel}</span>
        </div>
        ${guidance ? `<p class="history-guidance">${guidance}</p>` : ''}
        ${groups.length
      ? `<div class="result-date-list">${groups.map(renderResultDateRow).join('')}</div>`
      : `<p class="empty-inline">${state.mode === 'supabase' ? 'Este paciente aún no tiene estudios con resultado.' : 'Este paciente aún no tiene estudios con resultado en esta sesión.'}</p>`}
      </section>
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. La aplicación no interpreta resultados ni genera diagnósticos.</p>
    </section>`;
}

function renderStudyResultsDateScreen(patient, group, guidance) {
  const orders = [...group.orders].sort((a, b) => Number(b.status === 'resulted') - Number(a.status === 'resulted')
    || new Date(b.orderedAt) - new Date(a.orderedAt));
  const dateLabel = studyResultDateLabel(group.date);
  const countLabel = group.pending
    ? `${group.pending} de ${orders.length} pendientes de revisión`
    : `${orders.length} ${orders.length === 1 ? 'estudio revisado' : 'estudios revisados'}`;
  return `
    <section class="panel results-screen" aria-labelledby="study-results-title">
      <div class="work-heading">
        <div>
          <h2 id="study-results-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">Resultados del ${escapeHtml(dateLabel)} · ${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="back-study-results-dates">← Volver a fechas</button>
      </div>
      <section class="consult-history" aria-labelledby="study-results-list-title">
        <div class="subsection-heading">
          <h3 id="study-results-list-title">Estudios con resultado</h3>
          <span class="small-count${group.pending ? ' is-alert' : ''}">${countLabel}</span>
        </div>
        ${guidance ? `<p class="history-guidance">${guidance}</p>` : ''}
        ${orders.map((order) => renderStudyResultCard(order)).join('')}
      </section>
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. La aplicación no interpreta resultados ni genera diagnósticos.</p>
    </section>`;
}

function renderStudyOrderScreen() {
  const encounter = encounterById(state.selectedEncounterId);
  const patient = encounter ? patientFor(encounter) : null;
  if (!patient || !encounter) {
    return `
      <section class="panel" aria-labelledby="study-order-title">
        <div class="work-heading">
          <div><p class="eyebrow-text">Solicitar estudio</p><h2 id="study-order-title">Sin paciente en consulta</h2></div>
          <button class="button button-secondary" type="button" data-action="close-study-order">Volver a la consulta</button>
        </div>
        <div class="empty-state"><p>Selecciona una atención en la cola de consulta para solicitar estudios.</p></div>
      </section>`;
  }
  return `
    <section class="panel study-order-screen" aria-labelledby="study-order-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Solicitud de estudios</p>
          <h2 id="study-order-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="close-study-order">Volver a la consulta</button>
      </div>
      <section class="consult-history" aria-labelledby="study-order-form-title">
        <div class="subsection-heading">
          <h3 id="study-order-form-title">Nuevo estudio de laboratorio o imágenes</h3>
        </div>
        <p class="history-guidance">Selecciona el estudio y registra la indicación y prioridad clínica.</p>
        <form class="stack-form study-order-form" id="diagnostic-order-form" data-encounter-id="${escapeHtml(encounter.id)}" novalidate>
          <div class="field">
            <label for="diagnostic-study-code">Estudio</label>
            <select class="text-input" id="diagnostic-study-code" name="studyCode" required aria-describedby="diagnostic-study-code-error">
              <optgroup label="Laboratorio">
                ${DIAGNOSTIC_STUDIES.filter((study) => study.category === 'laboratory').map((study) => `<option value="${study.code}">${study.label}</option>`).join('')}
              </optgroup>
              <optgroup label="Imágenes">
                ${DIAGNOSTIC_STUDIES.filter((study) => study.category === 'imaging').map((study) => `<option value="${study.code}">${study.label}</option>`).join('')}
              </optgroup>
            </select>
            <span class="field-error" id="diagnostic-study-code-error" data-error-for="studyCode"></span>
          </div>
          <div class="field">
            <label for="diagnostic-indication">Indicación registrada por el médico</label>
            <textarea class="text-input" id="diagnostic-indication" name="indication" rows="3" maxlength="1000" required aria-describedby="diagnostic-indication-hint diagnostic-indication-error"></textarea>
            <span class="field-hint" id="diagnostic-indication-hint">La app no recomienda estudios ni interpreta resultados.</span>
            <span class="field-error" id="diagnostic-indication-error" data-error-for="indication"></span>
          </div>
          <div class="field">
            <label for="diagnostic-priority">Prioridad definida por el médico</label>
            <select class="text-input" id="diagnostic-priority" name="priority" required aria-describedby="diagnostic-priority-error">
              <option value="routine">Habitual</option>
              <option value="urgent">Prioritaria</option>
            </select>
            <span class="field-error" id="diagnostic-priority-error" data-error-for="priority"></span>
          </div>
          <p class="form-message" id="diagnostic-order-message" role="alert"></p>
          <div class="form-actions"><button class="button button-primary" type="submit">Guardar solicitud y volver</button></div>
        </form>
      </section>
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. La aplicación no recomienda estudios ni interpreta resultados.</p>
    </section>`;
}

function renderPrescriptionFormScreen() {
  const encounter = encounterById(state.selectedEncounterId);
  const patient = encounter ? patientFor(encounter) : null;
  if (!patient || !encounter) {
    return `
      <section class="panel" aria-labelledby="prescription-form-title">
        <div class="work-heading">
          <div><p class="eyebrow-text">Prescripción de medicinas</p><h2 id="prescription-form-title">Sin paciente en consulta</h2></div>
          <button class="button button-secondary" type="button" data-action="close-prescription-form">Volver a la consulta</button>
        </div>
        <div class="empty-state"><p>Selecciona una atención en la cola de consulta para prescribir medicinas.</p></div>
      </section>`;
  }
  const list = prescriptionsForEncounter(encounter.id);
  return `
    <section class="panel prescription-screen" aria-labelledby="prescription-form-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Prescripción de medicinas</p>
          <h2 id="prescription-form-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="close-prescription-form">Volver a la consulta</button>
      </div>
      <section class="consult-history" aria-labelledby="prescription-list-title">
        <div class="subsection-heading">
          <h3 id="prescription-list-title">Medicinas prescritas en esta atención</h3>
          <span>${list.length} ${list.length === 1 ? 'medicina' : 'medicinas'}</span>
        </div>
        <p class="history-guidance">Registra las medicinas que el personal médico indicará al paciente. La aplicación no sugiere dosis ni tratamientos.</p>
        ${list.length
      ? `<ul class="prescription-list">${list.map((item) => renderPrescriptionItem(item)).join('')}</ul>`
      : '<p class="empty-inline">Todavía no hay medicinas prescritas en esta atención.</p>'}
        <form class="stack-form prescription-form" id="prescription-form" data-encounter-id="${escapeHtml(encounter.id)}" novalidate>
          <div class="field-grid">
            <div class="field">
              <label for="prescription-medication">Medicina</label>
              <input class="text-input" id="prescription-medication" name="medication" maxlength="120" placeholder="Ej. Paracetamol 500 mg" required aria-describedby="prescription-medication-error">
              <span class="field-error" id="prescription-medication-error" data-error-for="medication"></span>
            </div>
            <div class="field">
              <label for="prescription-dose">Dosis</label>
              <input class="text-input" id="prescription-dose" name="dose" maxlength="80" placeholder="Ej. 1 comprimido" required aria-describedby="prescription-dose-error">
              <span class="field-error" id="prescription-dose-error" data-error-for="dose"></span>
            </div>
          </div>
          <div class="field-grid">
            <div class="field">
              <label for="prescription-frequency">Frecuencia</label>
              <input class="text-input" id="prescription-frequency" name="frequency" maxlength="80" placeholder="Ej. cada 8 horas" required aria-describedby="prescription-frequency-error">
              <span class="field-error" id="prescription-frequency-error" data-error-for="frequency"></span>
            </div>
            <div class="field">
              <label for="prescription-duration">Duración</label>
              <input class="text-input" id="prescription-duration" name="duration" maxlength="120" placeholder="Ej. 5 días" aria-describedby="prescription-duration-error">
              <span class="field-error" id="prescription-duration-error" data-error-for="duration"></span>
            </div>
          </div>
          <div class="field">
            <label for="prescription-notes">Indicaciones adicionales</label>
            <input class="text-input" id="prescription-notes" name="notes" maxlength="500" placeholder="Ej. Tomar con alimentos" aria-describedby="prescription-notes-error">
            <span class="field-error" id="prescription-notes-error" data-error-for="notes"></span>
          </div>
          <p class="form-message" id="prescription-form-message" role="alert"></p>
          <div class="form-actions"><button class="button button-primary" type="submit">Guardar prescripción y volver</button></div>
        </form>
      </section>
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. La aplicación no sugiere dosis ni tratamientos.</p>
    </section>`;
}

function isDicomPath(value) {
  return String(value ?? '').includes('.dcm');
}

function dicomMetaText(meta) {
  if (!meta) return '';
  return `DICOM · Modalidad ${meta.modality || '—'} · Paciente ${meta.patientName || '—'} (${meta.patientId || '—'})${meta.rows ? ` · ${meta.rows}×${meta.columns}` : ''} · SOP ${meta.sopInstanceUid || '—'}`;
}

function renderResultImage(order) {
  if (!order.resultImage) return '';
  if (isDicomPath(order.resultImage)) {
    return `
    <div class="diagnostic-result-image">
      <p><strong>Archivo DICOM</strong> · ${escapeHtml(order.studyName)}</p>
      <p class="field-hint">El archivo se conserva original en el bucket privado; ábrelo con tu visor/PACS.</p>
      <a class="button button-secondary" href="${escapeHtml(order.resultImage)}" download="${escapeHtml(order.id)}.dcm">Descargar .dcm</a>
    </div>`;
  }
  const key = `ocr:${order.id}`;
  return `
    <button class="diagnostic-result-image-link" type="button" data-action="open-study-image" data-order-id="${escapeHtml(order.id)}" aria-label="Ver resultado de ${escapeHtml(order.studyName)} en pantalla completa">
      <img class="diagnostic-result-image" src="${escapeHtml(order.resultImage)}" alt="Resultado escaneado de ${escapeHtml(order.studyName)}">
    </button>
    ${aiEnabled() ? `
      <div class="ai-actions">
        <button class="button button-secondary" type="button" data-action="ai-ocr-result" data-order-id="${escapeHtml(order.id)}" ${aiBusy(key) ? 'disabled' : ''}>
          ${aiBusy(key) ? 'Extrayendo texto…' : 'Extraer texto con IA'}
        </button>
        <span class="field-hint">OCR de apoyo: verifica el texto contra el documento original.</span>
      </div>
      ${aiResultBlock(key, 'Texto extraído del resultado')}
    ` : ''}`;
}

function renderStudyResultCard(order) {
  const encounter = encounterById(order.encounterId);
  const ocrKey = `ocr:${order.id}`;
  const hasImage = Boolean(order.resultImage);
  const isDicom = isDicomPath(order.resultImage);
  const hasReport = Boolean(order.resultSummary || order.resultDetails);
  const orderedByName = staffName(order.orderedBy);
  const resultedByName = staffName(order.resultEnteredBy);
  const reviewedByName = staffName(order.reviewedBy);
  const meta = [
    diagnosticCategoryLabel(order.category),
    order.priority === 'urgent' ? 'Prioridad prioritaria' : 'Prioridad habitual',
    `Solicitado ${formatDate(order.orderedAt)}${orderedByName ? ` por ${orderedByName}` : ''}`,
    `Emitido ${formatDate(order.resultedAt)}${resultedByName ? ` por ${resultedByName}` : ''}`,
    reviewedByName ? `Revisado por ${reviewedByName}` : '',
    `Atención ${formatDate(encounter?.arrivedAt)}`,
  ].filter(Boolean).join(' · ');
  const ocrAction = aiEnabled() ? `
        <button class="button button-quiet" type="button" data-action="ai-ocr-result" data-order-id="${escapeHtml(order.id)}" ${aiBusy(ocrKey) ? 'disabled' : ''}>
          ${aiBusy(ocrKey) ? 'Extrayendo texto…' : 'Extraer texto con IA'}
        </button>` : '';
  const reviewAction = canReviewDiagnosticStudies() && order.status === 'resulted' ? `
        <button class="button button-secondary" type="button" data-action="review-diagnostic-order" data-order-id="${escapeHtml(order.id)}">Marcar revisado por el médico</button>` : '';
  return `
    <article class="study-result-card">
      <header class="study-result-head">
        <h4 class="study-result-title">${escapeHtml(order.studyName)}</h4>
        ${order.status === 'reviewed'
    ? '<span class="status-pill status-positive">Estudio ya revisado</span>'
    : '<span class="status-pill status-negative is-awaiting">Esperando revisión</span>'}
      </header>
      <p class="study-result-meta">${escapeHtml(meta)}</p>
      <p class="study-result-indication"><span>Indicación</span>${escapeHtml(order.indication)}</p>
      ${(hasImage || hasReport) ? `
      <div class="study-result-body${hasImage && hasReport ? ' is-split' : ''}">
        ${hasImage ? `
        <button class="result-preview" type="button" data-action="open-study-image" data-order-id="${escapeHtml(order.id)}" aria-label="Ver resultado de ${escapeHtml(order.studyName)} en pantalla completa">
          ${isDicom
            ? '<span class="result-preview-caption">Archivo DICOM · tocar para descargar/ver datos</span>'
            : `<img class="result-preview-image" src="${escapeHtml(order.resultImage)}" alt="Resultado escaneado de ${escapeHtml(order.studyName)}">
          <span class="result-preview-caption">Resultado escaneado</span>`}
        </button>` : ''}
        ${hasReport ? `
        <div class="study-result-report">
          <p class="study-result-label">Resultado / informe</p>
          ${order.resultSummary ? `<p class="diagnostic-result-summary">${escapeHtml(order.resultSummary)}</p>` : ''}
          ${order.resultDetails ? `<p class="diagnostic-result-details">${escapeHtml(order.resultDetails)}</p>` : ''}
        </div>` : ''}
      </div>` : ''}
      ${aiEnabled() ? aiResultBlock(ocrKey, 'Texto extraído del resultado') : ''}
      <div class="study-result-actions">${ocrAction}${reviewAction}
        <button class="button button-secondary" type="button" data-action="export-hl7-result" data-order-id="${escapeHtml(order.id)}">Exportar HL7</button>
      </div>
    </article>`;
}

function renderStudyImageScreen() {
  const order = state.studyImageOrderId ? state.diagnosticOrders.find((item) => item.id === state.studyImageOrderId) : null;
  if (!order || !order.resultImage) return '';
  const isMaximized = state.studyImageMaximized;
  const zoom = state.studyImageZoomLevel;
  const backLabel = state.studyImageOrigin === 'results' ? 'Volver a resultados' : state.studyImageOrigin === 'diagnostics' ? 'Volver a estudios' : 'Volver a la consulta';
  return `
    <section class="panel study-image-screen" aria-labelledby="study-image-title" data-maximized="${isMaximized}">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Resultado de estudio</p>
          <h2 id="study-image-title">${escapeHtml(order.studyName)}</h2>
          <p class="work-subtitle">${diagnosticCategoryLabel(order.category)} · Resultado ${formatDate(order.resultedAt)}</p>
        </div>
        <div class="study-image-controls">
          <div class="zoom-control" role="group" aria-label="Zoom de la imagen">
            <button class="zoom-btn" type="button" data-action="zoom-out-study-image" aria-label="Alejar">−</button>
            <button class="zoom-btn zoom-value" type="button" data-action="reset-zoom-study-image" title="Zoom normal">x${zoom.toFixed(1)}</button>
            <button class="zoom-btn" type="button" data-action="zoom-in-study-image" aria-label="Acercar">+</button>
          </div>
          <button class="button button-secondary" type="button" data-action="${isMaximized ? 'minimize-study-image' : 'maximize-study-image'}">
            ${isMaximized ? 'Restaurar' : 'Pantalla completa'}
          </button>
          <button class="button button-secondary" type="button" data-action="close-study-image">← ${backLabel}</button>
        </div>
      </div>
      <div class="study-image-viewport" data-maximized="${isMaximized}">
        ${isDicomPath(order.resultImage)
          ? `<div style="text-align:center;color:#fff;max-width:420px;"><p><strong>Archivo DICOM</strong></p><p>${escapeHtml(order.studyName)}</p><p class="field-hint" style="color:#ccc;">Los DICOM no se muestran como foto: descárgalos y ábrelos con tu visor/PACS.</p><a class="button button-primary" href="${escapeHtml(order.resultImage)}" download="${escapeHtml(order.id)}.dcm">Descargar .dcm</a></div>`
          : `<img class="study-image-full" src="${escapeHtml(order.resultImage)}" alt="Resultado de ${escapeHtml(order.studyName)}" style="transform: translate(${state.studyImagePanX}px, ${state.studyImagePanY}px) scale(${zoom}); transform-origin: center center;">`}
      </div>
      ${order.resultSummary ? `<p class="diagnostic-result-summary">${escapeHtml(order.resultSummary)}</p>` : ''}
      ${order.resultDetails ? `<p class="diagnostic-result-details">${escapeHtml(order.resultDetails)}</p>` : ''}
    </section>`;
}

function closeStudyImageScreen() {
  const origin = state.studyImageOrigin;
  state.showStudyImage = false;
  state.studyImageOrderId = null;
  state.studyImageOrigin = null;
  state.studyImageMaximized = false;
  state.studyImageZoomLevel = 1;
  state.studyImagePanX = 0;
  state.studyImagePanY = 0;
  state.showStudyResults = origin === 'results';
  state.toast = '';
  renderShell();
  document.querySelector('h1')?.focus({ preventScroll: true });
}

function applyStudyImageTransform() {
  const image = document.querySelector('.study-image-full');
  if (image) {
    image.style.transform = `translate(${state.studyImagePanX}px, ${state.studyImagePanY}px) scale(${state.studyImageZoomLevel})`;
  }
  const label = document.querySelector('.zoom-value');
  if (label) label.textContent = `x${state.studyImageZoomLevel.toFixed(1)}`;
}

function canOrderDiagnosticStudies() {
  return state.mode !== 'supabase' || ['doctor', 'admin'].includes(state.profile?.app_role);
}

function canProcessDiagnosticStudies() {
  return state.mode !== 'supabase' || ['diagnostics', 'admin'].includes(state.profile?.app_role);
}

function canReviewDiagnosticStudies() {
  return state.mode !== 'supabase' || ['doctor', 'admin'].includes(state.profile?.app_role);
}

function diagnosticStatusClass(status) {
  return ['resulted', 'reviewed'].includes(status) ? 'status-positive' : 'status-warning';
}

function diagnosticCategoryLabel(category) {
  return category === 'imaging' ? 'Imágenes' : 'Laboratorio';
}

function renderDiagnosticStatus(order) {
  return `<span class="status-pill ${diagnosticStatusClass(order.status)}">${escapeHtml(DIAGNOSTIC_STATUS_LABELS[order.status] ?? 'Estado desconocido')}</span>`;
}

function renderStudyHistory(encounterId) {
  const orders = state.diagnosticOrders
    .filter((order) => order.encounterId === encounterId)
    .sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
  if (!orders.length) return '<p class="empty-inline">No hay estudios asociados a esta atención.</p>';

  return `<ul class="study-history-list">${orders.map((order) => `
    <li class="study-history-row">
      <div class="study-history-copy">
        <strong>${escapeHtml(order.studyName)}</strong>
        <small>${diagnosticCategoryLabel(order.category)} · ${formatDate(order.orderedAt)}</small>
        ${order.resultSummary ? `<small>${escapeHtml(order.resultSummary)}</small>` : ''}
      </div>
      ${renderDiagnosticStatus(order)}
      <div class="study-row-actions">
        ${order.status === 'ordered'
    ? `<button class="text-button text-button-danger" type="button" data-action="delete-diagnostic-order" data-order-id="${escapeHtml(order.id)}">Eliminar</button>`
    : ''}
        ${order.status === 'resulted'
    ? `<button class="text-button" type="button" data-action="review-diagnostic-study" data-order-id="${escapeHtml(order.id)}">Ya revisado por el médico</button>`
    : `<button class="text-button" type="button" data-action="view-study" data-order-id="${escapeHtml(order.id)}">Ver</button>`}
      </div>
    </li>`).join('')}</ul>`;
}

function renderEncounterDiagnosticSection(encounter) {
  const orders = state.diagnosticOrders
    .filter((order) => order.encounterId === encounter.id)
    .sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
  return `
    <section class="encounter-studies" aria-labelledby="encounter-studies-title">
      <header class="subsection-heading">
        <h3 id="encounter-studies-title">Estudios solicitados</h3>
        <span>${orders.length} ${orders.length === 1 ? 'estudio' : 'estudios'}</span>
      </header>
      ${renderStudyHistory(encounter.id)}
    </section>`;
}

function renderDiagnostics() {
  // Filtrar: solo mostrar estudios pendientes (por realizarse)
  // Estados: ordered, collected, scheduled, in_progress
  // Ocultar: resulted, reviewed (ya realizados)
  const filter = state.diagnosticFilter === 'resulted' || state.diagnosticFilter === 'reviewed'
    ? state.diagnosticFilter
    : 'open';
  const matches = (order) => ['ordered', 'collected', 'scheduled', 'in_progress'].includes(order.status);
  const allOrders = [...state.diagnosticOrders].sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
  const query = state.search.trim().toLocaleLowerCase('es');
  const orders = allOrders.filter((order) => {
    if (!matches(order)) return false;
    if (!query) return true;
    const patient = patientFor(encounterById(order.encounterId));
    const text = `${patient?.name ?? ''} ${patient?.document ?? ''}`.toLocaleLowerCase('es');
    return text.includes(query);
  });
  let selected = orders.find((order) => order.id === state.selectedDiagnosticOrderId) ?? orders[0] ?? null;
  state.selectedDiagnosticOrderId = selected?.id ?? null;

  const groups = [];
  const groupIndex = new Map();
  orders.forEach((order) => {
    const patient = patientFor(encounterById(order.encounterId));
    const key = patient?.id ?? 'unknown';
    if (!groupIndex.has(key)) {
      const group = { patient, orders: [] };
      groupIndex.set(key, group);
      groups.push(group);
    }
    groupIndex.get(key).orders.push(order);
  });

  // Contador de estudios pendientes
  const pendingCount = allOrders.filter(matches).length;
  return `
    <div class="diagnostics-view">
      <header class="diagnostics-header">
        <h2 id="diagnostics-list-title">Estudios Pendientes</h2>
        <p class="diagnostics-count">${pendingCount} ${pendingCount === 1 ? 'estudio pendiente' : 'estudios pendientes'}</p>
      </header>
      <div class="diagnostic-search">
        <div class="search-wrap" dir="ltr">
          <form class="search-form diagnostic-search-form">
            <input class="text-input text-input-lg" id="diagnostic-query" name="query" type="search" placeholder="Buscar paciente o DNI" autocomplete="off" aria-label="Buscar paciente" value="${escapeHtml(state.search)}" dir="ltr" style="direction: ltr; text-align: left;">
          </form>
        </div>
      </div>
      <div class="diagnostics-container">
        <section class="panel diagnostics-list-panel" aria-labelledby="diagnostics-list-title">
          <div class="panel-heading">
            <div class="heading-info"><h3>Pacientes con estudios pendientes</h3><p class="panel-subtitle">Selecciona un paciente para ver sus estudios</p></div>
          </div>
          ${groups.length ? groups.map((group) => `
            <section class="diagnostic-patient-group" aria-label="Estudios de ${escapeHtml(group.patient?.name ?? 'ficha no disponible')}">
              <button class="diagnostic-patient-row" type="button" data-action="select-diagnostic-patient" data-patient-id="${escapeHtml(group.patient?.id ?? '')}" ${selected?.patientId === group.patient?.id ? 'aria-selected="true"' : ''}>
                <span class="patient-initial patient-initial-large" aria-hidden="true">${escapeHtml(group.patient?.name.charAt(0) ?? '?')}</span>
                <span class="diagnostic-patient-copy">
                  <strong>${escapeHtml(group.patient?.name ?? 'Ficha no disponible')}</strong>
                  <small>${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(group.patient?.document ?? '—')} · ${patientAge(group.patient?.birthDate)}</small>
                </span>
                <span class="diagnostic-patient-count">${group.orders.length} ${group.orders.length === 1 ? 'estudio' : 'estudios'}</span>
              </button>
              <ul class="diagnostics-list">${group.orders.map((order) => {
    const active = selected?.id === order.id;
    return `<li><button class="diagnostic-row ${active ? 'selected' : ''}" type="button" data-action="select-diagnostic-order" data-order-id="${escapeHtml(order.id)}" aria-pressed="${active}">
                <span class="diagnostic-row-copy">
                  <strong>${escapeHtml(order.studyName)}</strong>
                  <small>${diagnosticCategoryLabel(order.category)} · ${formatDate(order.orderedAt)} · ${order.priority === 'urgent' ? 'Prioritaria' : 'Habitual'}</small>
                </span>
                ${renderDiagnosticStatus(order)}
              </button></li>`;
  }).join('')}</ul>
            </section>`).join('') : `<div class="empty-state"><p>No hay estudios pendientes para mostrar. Solicite un estudio desde una consulta activa.</p></div>`}
        </section>
        <div class="diagnostic-detail-side">
          ${selected ? renderDiagnosticDetail(selected) : `
            <section class="panel empty-state detail-empty" aria-labelledby="diagnostic-detail-empty-title">
              <h2 id="diagnostic-detail-empty-title">Sin estudio seleccionado</h2>
              <p>Selecciona un estudio de la lista para revisar su tipo y cargar el resultado.</p>
            </section>`}
        </div>
      </div>
    </div>`;
}

function renderDiagnosticDetail(order) {
  const encounter = encounterById(order.encounterId);
  const patient = patientFor(encounter);
  const nextStatus = order.status === 'ordered'
    ? (order.category === 'laboratory' ? 'collected' : 'scheduled')
    : ['collected', 'scheduled'].includes(order.status) ? 'in_progress' : null;
  const nextActionLabel = nextStatus === 'collected'
    ? 'Confirmar recepción de muestra'
    : nextStatus === 'scheduled' ? 'Confirmar estudio agendado' : 'Iniciar procesamiento';
  return `
    <article class="panel diagnostic-detail" aria-labelledby="diagnostic-detail-title">
      <header class="work-heading">
        <div>
          <p class="eyebrow-text">${diagnosticCategoryLabel(order.category)} · ${formatDate(order.orderedAt)}</p>
          <h2 id="diagnostic-detail-title">${escapeHtml(order.studyName)}</h2>
          <p class="work-subtitle">${escapeHtml(patient?.name ?? 'Ficha vinculada')} · ${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document ?? '—')}</p>
        </div>
        ${renderDiagnosticStatus(order)}
      </header>
      <dl class="diagnostic-facts">
        <div><dt>Prioridad registrada</dt><dd>${order.priority === 'urgent' ? 'Prioritaria' : 'Habitual'}</dd></div>
        <div><dt>Atención asociada</dt><dd>${formatDate(encounter?.arrivedAt)}</dd></div>
        ${staffName(order.orderedBy) ? `<div><dt>Solicitado por</dt><dd>${escapeHtml(staffName(order.orderedBy))}</dd></div>` : ''}
        ${staffName(order.resultEnteredBy) ? `<div><dt>Informado por</dt><dd>${escapeHtml(staffName(order.resultEnteredBy))}</dd></div>` : ''}
        ${staffName(order.reviewedBy) ? `<div><dt>Revisado por</dt><dd>${escapeHtml(staffName(order.reviewedBy))}</dd></div>` : ''}
      </dl>
      <section class="diagnostic-section">
        <h3>Indicación</h3>
        <p class="record-copy-text">${escapeHtml(order.indication)}</p>
      </section>
      ${['resulted', 'reviewed'].includes(order.status) ? `
        <section class="diagnostic-section" aria-labelledby="diagnostic-result-title">
          <div class="subsection-heading"><h3 id="diagnostic-result-title">Resultado / informe</h3><span>${formatDate(order.resultedAt)}</span></div>
          ${renderResultImage(order)}
          ${order.resultSummary ? `<p class="diagnostic-result-summary">${escapeHtml(order.resultSummary)}</p>` : ''}
          ${order.resultDetails ? `<p class="diagnostic-result-details">${escapeHtml(order.resultDetails)}</p>` : ''}
        </section>` : ''}
      ${canProcessDiagnosticStudies() && nextStatus ? `
        <div class="diagnostic-actions">
          <button class="button button-secondary" type="button" data-action="advance-diagnostic-order" data-order-id="${escapeHtml(order.id)}" data-next-status="${nextStatus}">${nextActionLabel}</button>
        </div>` : ''}
      ${canProcessDiagnosticStudies() && order.status === 'in_progress' ? `
        <form class="stack-form diagnostic-result-form" id="diagnostic-result-form" data-order-id="${escapeHtml(order.id)}" novalidate>
          <div class="field">
            <label for="diagnostic-result-image">Resultado escaneado (imagen o DICOM)</label>
            <input class="file-input" type="file" id="diagnostic-result-image" accept="image/*,.dcm,application/dicom" capture="environment" aria-describedby="diagnostic-result-image-hint diagnostic-result-image-error">
            <input type="hidden" id="diagnostic-result-image-data" name="resultImage" value="${escapeHtml(state.pendingResultImage)}">
            <span class="field-hint" id="diagnostic-result-image-hint">Escanea o fotografía el documento del resultado: se guarda como imagen. También acepta archivos DICOM (.dcm) de imágenes médicas, que se conservan originales.</span>
            <img id="diagnostic-result-image-preview" class="diagnostic-result-image-preview" alt="Vista previa del resultado escaneado"${state.pendingResultImage && !state.pendingDicomFile ? ` src="${escapeHtml(state.pendingResultImage)}"` : ' hidden'}>
            <p class="field-hint" id="diagnostic-dicom-info"${state.pendingDicomMeta ? '' : ' hidden'}>${state.pendingDicomMeta ? escapeHtml(dicomMetaText(state.pendingDicomMeta)) : ''}</p>
            <button class="text-button scan-clear" type="button" data-action="clear-result-image" id="diagnostic-result-image-clear"${state.pendingResultImage ? '' : ' hidden'}>Quitar imagen</button>
            <p class="form-message" id="diagnostic-result-image-message" role="alert"></p>
            <span class="field-error" id="diagnostic-result-image-error" data-error-for="resultImage"></span>
          </div>
          <details class="study-order-disclosure">
            <summary>Alternativa: escribe el resultado</summary>
            <div class="field">
              <label for="diagnostic-result-summary">Resumen del resultado</label>
              <input class="text-input" id="diagnostic-result-summary" name="resultSummary" maxlength="240" aria-describedby="diagnostic-result-summary-error">
              <span class="field-error" id="diagnostic-result-summary-error" data-error-for="resultSummary"></span>
            </div>
            <div class="field">
              <label for="diagnostic-result-details">${order.category === 'imaging' ? 'Informe radiológico' : 'Resultado del laboratorio'}</label>
              <textarea class="text-input" id="diagnostic-result-details" name="resultDetails" rows="4" maxlength="10000" aria-describedby="diagnostic-result-details-hint diagnostic-result-details-error"></textarea>
              <span class="field-hint" id="diagnostic-result-details-hint">${order.category === 'imaging' ? 'Transcribe el informe validado por el profesional responsable.' : 'Registra parámetro, valor, unidad y rango de referencia indicado por el laboratorio.'} La aplicación no interpreta estos datos.</span>
              <span class="field-error" id="diagnostic-result-details-error" data-error-for="resultDetails"></span>
            </div>
          </details>
          <p class="form-message" id="diagnostic-result-message" role="alert"></p>
          <div class="form-actions"><button class="button button-primary" type="submit">Registrar resultado</button></div>
        </form>` : ''}

      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. Confirma los resultados con su fuente original; no se generan diagnósticos ni tratamientos.</p>
    </article>`;
}

function renderClinicalHistory(history) {
  if (!history.length) return `<p class="empty-inline">${state.mode === 'supabase' ? 'No hay atenciones previas registradas.' : 'No hay atenciones previas registradas en esta sesión.'}</p>`;
  return `<ul class="clinical-history">${history.map((visit, index) => {
    const triage = visit.triage ?? {};
    return `<li>
      <details class="clinical-visit" ${index === 0 ? 'open' : ''}>
        <summary>
          <time class="clinical-date" datetime="${visit.closedAt}">${formatDate(visit.closedAt)}</time>
          <strong>${escapeHtml(triage.reason ?? 'Atención previa')}</strong>
          <span class="clinical-toggle" aria-hidden="true"></span>
        </summary>
        <div class="clinical-detail">
          <dl class="vitals-list clinical-vitals">
            <div><dt>Temperatura</dt><dd>${triage.temperature ?? '—'} <small>°C</small></dd></div>
            <div><dt>Presión</dt><dd>${triage.systolic ?? '—'}/${triage.diastolic ?? '—'} <small>mmHg</small></dd></div>
            <div><dt>Pulso</dt><dd>${triage.pulse ?? '—'} <small>lpm</small></dd></div>
            <div><dt>Saturación</dt><dd>${triage.oxygen ?? '—'} <small>%</small></dd></div>
            <div><dt>Peso</dt><dd>${triage.weight ?? '—'} <small>kg</small></dd></div>
            <div><dt>Talla</dt><dd>${triage.height ?? '—'} <small>cm</small></dd></div>
          </dl>
          <div class="clinical-notes">
            <section><h4>Notas previas</h4><p>${escapeHtml(visit.notes || 'Sin nota registrada.')}</p></section>
            <section><h4>Plan registrado</h4><p>${escapeHtml(visit.plan || 'Sin plan registrado.')}</p></section>
          </div>
          <section class="clinical-study-history"><h4>Estudios</h4>${renderStudyHistory(visit.id)}</section>
        </div>
      </details>
    </li>`;
  }).join('')}</ul>`;
}

function renderAdminPanel() {
  const scheduleDoctors = appointmentDoctorsList();
  const weekStartDate = weekdayOnOrAfter(appointmentToday(), state.scheduleWeekStart || 4);
  const weekEndDate = addDaysIso(weekStartDate, 6);
  return `
    <section class="panel admin-panel" aria-labelledby="admin-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Cronograma médico</p>
          <h2 id="admin-title">Plantilla semanal repetible</h2>
        </div>
        <button class="button button-secondary" type="button" data-action="navigate" data-view="${defaultViewForRole()}">Volver a mi área</button>
      </div>
      <p class="history-guidance">Horario habitual de cada doctor por día de la semana: turno (mañana, tarde o noche) y desde/hasta qué hora atiende. En <strong>Pedir turno</strong> se muestra automáticamente según el día elegido. Recepción y Administración pueden cargarla.</p>
      <div class="field" style="max-width: 320px;">
        <label for="schedule-week-start">Mi semana laboral empieza el</label>
        <select class="text-input" id="schedule-week-start">
          ${Object.entries(WEEKDAY_LABELS).map(([value, label]) => `<option value="${value}"${Number(value) === (state.scheduleWeekStart || 4) ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('')}
        </select>
        <span class="field-hint">Se usa para repetir horarios y para generar el cronograma (ej.: jueves → miércoles).</span>
      </div>
      <form class="schedule-form" id="weekly-schedule-form" novalidate>
        <div class="field-grid">
          <div class="field">
            <label>Doctor</label>
            <select class="text-input" name="doctorId" required>
              ${scheduleDoctors.map((doctor) => `<option value="${escapeHtml(doctor.userId)}">Dr(a). ${escapeHtml(doctor.fullName)}${doctorSpecialtyId(doctor) ? ` · ${escapeHtml(dailyAreaLabel(doctorSpecialtyId(doctor)))}` : ''}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Días de la semana en que atiende</label>
            <div class="weekday-days">
              ${Object.entries(WEEKDAY_LABELS).map(([value, label]) => `<label class="weekday-chip"><input type="checkbox" name="weekdayDays" value="${value}"${Number(value) === (state.scheduleWeekStart || 4) ? ' checked' : ''}> ${escapeHtml(label.slice(0, 3))}</label>`).join('')}
            </div>
            <span class="field-hint">Tilda los días que quieras; no hay días obligatorios ni un único inicio de semana.</span>
          </div>
          <div class="field">
            <label>Turno</label>
            <select class="text-input" name="shift">
              ${Object.entries(SHIFT_DEFAULT_TIMES).map(([value, times]) => `<option value="${value}">${escapeHtml(times.label)} (${times.start}–${times.end})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Desde</label>
            <input class="text-input" name="startTime" type="time" value="${SHIFT_DEFAULT_TIMES.manana.start}" required>
          </div>
          <div class="field">
            <label>Hasta</label>
            <input class="text-input" name="endTime" type="time" value="${SHIFT_DEFAULT_TIMES.manana.end}" required>
          </div>
        </div>
        <div class="form-actions"><button class="button button-secondary" type="submit">Guardar en plantilla</button></div>
      </form>
      ${(state.weeklySchedules ?? []).length ? `
        <ul class="consult-results">${[...state.weeklySchedules].sort((a, b) => a.weekday - b.weekday).map((entry) => {
          const doctor = scheduleDoctors.find((item) => item.userId === entry.doctorId);
          return `<li class="consult-row">
            <span class="consult-row-copy"><strong>Dr(a). ${escapeHtml(doctor?.fullName ?? staffName(entry.doctorId))}</strong><small>${escapeHtml(WEEKDAY_LABELS[entry.weekday] ?? entry.weekday)} · ${escapeHtml(shiftLabel(entry.shift))} · ${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}</small></span>
            <span class="consult-row-actions"><button class="button button-secondary consult-row-action" type="button" data-action="delete-weekly-schedule" data-schedule-id="${escapeHtml(entry.id)}">Quitar</button></span>
          </li>`;
        }).join('')}</ul>` : '<p class="empty-inline">Sin plantilla semanal cargada.</p>'}
      <div class="form-actions">
        <button class="button button-primary" type="button" data-action="apply-weekly-templates">Generar cronograma: ${escapeHtml(formatAppointmentDay(weekStartDate))} → ${escapeHtml(formatAppointmentDay(weekEndDate))}</button>
      </div>
    </section>`;
}

function renderAreaSelectionForm() {
  return `
    <form class="stack-form area-selection-form" id="area-selection-form" novalidate>
      <div class="field-grid area-grid">
        ${DAILY_AREAS.map((area) => `
          <div class="field area-option">
            <label class="area-label">
              <input type="radio" name="area" value="${escapeHtml(area.id)}"${state.dailyAssignment?.area === area.id ? ' checked' : ''}>
              <span class="area-checkmark"></span>
              ${escapeHtml(area.label)}
            </label>
          </div>
        `).join('')}
      </div>
      <p class="form-message" id="area-selection-message" role="alert"></p>
      <div class="form-actions">
        <button class="button button-secondary" type="button" data-action="skip-area-selection">Omitir por ahora</button>
        <button class="button button-primary" type="submit">Guardar área y continuar</button>
      </div>
      <p class="diagnostic-safety-note" role="note">Puedes cambiar tu área del día en cualquier momento desde la sección Administración (si eres administrador) o desde Mis datos.</p>
    </form>`;
}

function renderAreaSelectionScreen() {
  return `
    <section class="panel area-selection-panel" aria-labelledby="area-selection-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Selecciona tu área de trabajo hoy</p>
          <h2 id="area-selection-title">Área del día</h2>
        </div>
      </div>
      <p class="history-guidance">Elige el área en la que atenderás hoy. Esta selección se guardará y se mostrará al iniciar sesión.</p>
      ${renderAreaSelectionForm()}
    </section>`;
}

const DEMO_APPOINTMENT_DOCTORS = [
  { userId: 'DEM-PED-1', fullName: 'Dra. Demo Pediatría', specialty: 'pediatria', totalPatients: 3, patientRegular: 3, patientSporadic: 0 },
  { userId: 'DEM-TRA-1', fullName: 'Dr. Demo Traumatología', specialty: 'traumatologia', totalPatients: 18, patientRegular: 18, patientSporadic: 0 },
  { userId: 'DEM-GEN-1', fullName: 'Dr. Demo Medicina General', specialty: 'medicina_general', totalPatients: 20, patientRegular: 20, patientSporadic: 0 },
];

function demoScheduleFor(doctorId, date) {
  const presets = {
    'DEM-PED-1': { shift: 'manana', startTime: '08:00', endTime: '14:00' },
    'DEM-TRA-1': { shift: 'tarde', startTime: '14:00', endTime: '20:00' },
    'DEM-GEN-1': { shift: 'manana', startTime: '07:00', endTime: '13:00' },
  };
  const preset = presets[doctorId];
  return preset ? { id: `demo-schedule-${doctorId}-${date}`, doctorId, date, ...preset } : null;
}

function scheduleForDoctor(doctorId, date) {
  // Prioridad: plantilla semanal > horario de la fecha concreta > demo.
  // La plantilla es lo que recepción edita hoy; una fila concreta vieja
  // (generada antes de cambiar la plantilla) no debe pisarla.
  const weekly = (state.weeklySchedules ?? []).find(
    (item) => item.doctorId === doctorId && item.weekday === isoWeekday(date),
  );
  if (weekly) return { ...weekly, date };
  const found = (state.schedules ?? []).find((item) => item.doctorId === doctorId && item.date === date);
  if (found) return found.shift ? found : null;
  return state.mode === 'supabase' ? null : demoScheduleFor(doctorId, date);
}

function slotsBetween(startTime, endTime) {
  const toMinutes = (value) => {
    const [hours, minutes] = String(value).split(':').map(Number);
    return (hours || 0) * 60 + (minutes || 0);
  };
  const slots = [];
  for (let minutes = toMinutes(startTime); minutes < toMinutes(endTime); minutes += 30) {
    slots.push(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  }
  return slots;
}

function appointmentToday() {
  return new Date().toISOString().slice(0, 10);
}

function appointmentDoctorsList() {
  return state.mode === 'supabase' ? (state.doctors ?? []) : DEMO_APPOINTMENT_DOCTORS;
}

function doctorSpecialtyId(doctor) {
  return String(doctor?.specialty || (MEDICAL_SPECIALTIES.has(doctor?.dailyArea) ? doctor.dailyArea : '')).trim();
}

function addMonthsToYearMonth(yearMonth, delta) {
  const [year, month] = String(yearMonth).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function addDaysIso(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatAppointmentDay(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
}

function renderTurnos() {
  const today = appointmentToday();
  const specialtyOptions = DAILY_AREAS.filter((area) => MEDICAL_SPECIALTIES.has(area.id));
  if (!MEDICAL_SPECIALTIES.has(state.appointmentSpecialty)) {
    state.appointmentSpecialty = specialtyOptions.some((area) => area.id === 'pediatria') ? 'pediatria' : specialtyOptions[0]?.id;
  }
  const days = Array.from({ length: 7 }, (_, index) => addDaysIso(today, index));
  if (!state.appointmentDate || state.appointmentDate < today) state.appointmentDate = today;
  const selectedDate = state.appointmentDate;
  const canBook = state.mode !== 'supabase' || ['reception', 'admin'].includes(state.profile?.app_role);

  const specialtyDoctors = appointmentDoctorsList().filter(
    (doctor) => doctorSpecialtyId(doctor) === state.appointmentSpecialty,
  );
  const availabilityOf = (doctor, date) => appointmentAvailability(doctor, state.appointments ?? [], date, today);
  const totalAvailable = (date) => specialtyDoctors.reduce(
    (sum, doctor) => sum + (scheduleForDoctor(doctor.userId, date) ? availabilityOf(doctor, date).available : 0),
    0,
  );
  const calendarMonth = /^\d{4}-\d{2}$/.test(state.calendarMonth ?? '') ? state.calendarMonth : today.slice(0, 7);
  state.calendarMonth = calendarMonth;
  const [calYear, calMonthNum] = calendarMonth.split('-').map(Number);
  const calLeading = isoWeekday(`${calendarMonth}-01`) - 1;
  const calDates = Array.from(
    { length: new Date(Date.UTC(calYear, calMonthNum, 0)).getUTCDate() },
    (_, index) => `${calendarMonth}-${String(index + 1).padStart(2, '0')}`,
  );
  const calLabel = new Date(`${calendarMonth}-15T12:00:00`)
    .toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
  const canPrevMonth = calendarMonth > today.slice(0, 7);
  const canNextMonth = calendarMonth < addMonthsToYearMonth(today.slice(0, 7), 2);

  const selectedDoctor = specialtyDoctors.find((doctor) => doctor.userId === state.appointmentDoctorId) ?? null;
  const selectedDoctorAvailability = selectedDoctor ? availabilityOf(selectedDoctor, selectedDate) : null;
  const selectedSchedule = selectedDoctor ? scheduleForDoctor(selectedDoctor.userId, selectedDate) : null;
  const timeSlots = selectedSchedule
    ? slotsBetween(selectedSchedule.startTime, selectedSchedule.endTime)
    : Array.from({ length: 20 }, (_, index) => {
      const hour = 8 + Math.floor(index / 2);
      return `${String(hour).padStart(2, '0')}:${index % 2 ? '30' : '00'}`;
    });
  if (!timeSlots.includes(state.appointmentTime)) state.appointmentTime = '08:00';
  const takenTimes = new Set(selectedDoctor
    ? (state.appointments ?? [])
      .filter((item) => item.doctorId === selectedDoctor.userId && item.date === selectedDate && item.status === 'scheduled')
      .map((item) => String(item.time ?? '08:00').slice(0, 5))
    : []);
  const slotTaken = Boolean(selectedDoctor && takenTimes.has(state.appointmentTime));
  const selectedPatient = (state.patients ?? []).find((patient) => patient.id === state.appointmentPatientId) ?? null;

  const searchQuery = String(state.appointmentSearch ?? '').trim().toLocaleLowerCase('es');
  const patientMatches = searchQuery && !selectedPatient
    ? state.patients.filter((patient) => `${patient.name} ${patient.document}`.toLocaleLowerCase('es').includes(searchQuery)).slice(0, 6)
    : [];

  const dayAppointments = (state.appointments ?? [])
    .filter((item) => item.date === selectedDate && item.specialty === state.appointmentSpecialty
      && (canBook || item.doctorId === state.session?.user?.id));

  const assignDisabled = !canBook || !selectedPatient || !selectedDoctor || selectedDoctorAvailability?.available <= 0 || slotTaken;
  const assignLabel = !canBook
    ? 'Solo recepción puede asignar turnos'
    : !selectedPatient
      ? 'Selecciona un paciente'
      : !selectedDoctor
        ? 'Selecciona un doctor disponible'
        : selectedDoctorAvailability.available <= 0
          ? 'Sin cupos para este día'
          : slotTaken
            ? 'Ese horario ya está ocupado'
            : 'Asignar turno';

  return `
    <div class="queue-layout consultation-layout">
      <section class="panel queue-panel" aria-labelledby="turnos-title">
        <header class="panel-heading">
          <div><h2 id="turnos-title">Pedir turno</h2><p class="panel-subtitle">${escapeHtml(dailyAreaLabel(state.appointmentSpecialty))} · ${escapeHtml(formatAppointmentDay(selectedDate))}</p></div>
          <span class="small-count">${totalAvailable(selectedDate)} cupos</span>
        </header>
        <div class="field">
          <label for="appointment-specialty">Especialidad</label>
          <select class="text-input" id="appointment-specialty">
            ${specialtyOptions.map((area) => `<option value="${escapeHtml(area.id)}"${area.id === state.appointmentSpecialty ? ' selected' : ''}>${escapeHtml(area.label)}</option>`).join('')}
          </select>
        </div>
        <p class="list-caption">Día del turno (cupos de la especialidad)</p>
        <div class="appointment-days">
          ${days.map((date) => {
            const available = totalAvailable(date);
            return `<button class="button ${date === selectedDate ? 'button-primary' : 'button-secondary'} appointment-day" type="button" data-action="select-appointment-date" data-date="${date}" aria-pressed="${date === selectedDate}">
              <span>${escapeHtml(formatAppointmentDay(date))}</span><small>${available > 0 ? `${available} cupos` : 'Sin cupos'}</small>
            </button>`;
          }).join('')}
        </div>
        <div class="appointment-calendar">
          <div class="calendar-head">
            <button class="button button-secondary" type="button" data-action="calendar-prev-month" aria-label="Mes anterior"${canPrevMonth ? '' : ' disabled'}>‹</button>
            <span class="calendar-title">${escapeHtml(calLabel)}</span>
            <button class="button button-secondary" type="button" data-action="calendar-next-month" aria-label="Mes siguiente"${canNextMonth ? '' : ' disabled'}>›</button>
          </div>
          <div class="calendar-grid" role="group" aria-label="Calendario de disponibilidad de turnos">
            ${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => `<span class="calendar-weekday">${day}</span>`).join('')}
            ${Array.from({ length: calLeading }, () => '<span class="calendar-empty"></span>').join('')}
            ${calDates.map((date) => {
              const available = totalAvailable(date);
              const isPast = date < today;
              const isSelected = date === selectedDate;
              return `<button type="button" class="calendar-day${isSelected ? ' is-selected' : ''}${available > 0 && !isPast ? ' has-availability' : ''}" data-action="select-appointment-date" data-date="${date}" aria-pressed="${isSelected}"${isPast ? ' disabled' : ''} aria-label="${escapeHtml(formatAppointmentDay(date))}: ${available > 0 ? `${available} cupos libres` : 'sin cupos'}"><span>${Number(date.slice(8))}</span><small>${isPast ? '—' : available > 0 ? available : '—'}</small></button>`;
            }).join('')}
          </div>
          <p class="field-hint">El número bajo el día son los cupos libres de la especialidad. Puedes reservar hasta con 2 meses de anticipación.</p>
        </div>
        ${selectedDate === today && specialtyDoctors.length && totalAvailable(today) === 0
          ? '<div class="safety-note" role="note"><strong>Hoy no quedan cupos</strong><p>Elige un día siguiente con disponibilidad en la lista de días.</p></div>' : ''}
        <p class="list-caption">Doctores de ${escapeHtml(dailyAreaLabel(state.appointmentSpecialty))} en el hospital</p>
        ${specialtyDoctors.length ? `
          <ul class="doctors-list">${specialtyDoctors.map((doctor) => {
            const availability = availabilityOf(doctor, selectedDate);
            const schedule = scheduleForDoctor(doctor.userId, selectedDate);
            const available = schedule ? availability.available : 0;
            const isFull = !schedule || availability.isFull;
            const isSelected = selectedDoctor?.userId === doctor.userId;
            return `<li class="doctor-row${isFull ? ' is-full' : ''}${isSelected ? ' selected' : ''}">
              <div class="doctor-copy">
                <strong>Dr(a). ${escapeHtml(doctor.fullName)}</strong>
                <span class="doctor-area">${escapeHtml(dailyAreaLabel(state.appointmentSpecialty))} · ${escapeHtml(formatAppointmentDay(selectedDate))}</span>
                <span class="doctor-count">${schedule
                  ? `<span class="status-pill schedule-pill">${escapeHtml(shiftLabel(schedule.shift))} · ${escapeHtml(schedule.startTime)}–${escapeHtml(schedule.endTime)}</span> ${availability.booked}/${availability.capacity} pacientes · ${available} cupos libres`
                  : 'Sin horario registrado este día · no atiende'}</span>
                ${!schedule ? '<span class="doctor-full">Sin horario</span>' : availability.isFull ? '<span class="doctor-full">Cupo completo</span>' : ''}
              </div>
              ${canBook
                ? `<button class="button button-secondary doctor-select" type="button" data-action="select-appointment-doctor" data-doctor-id="${escapeHtml(doctor.userId)}"${isFull ? ' disabled' : ''}>${isSelected ? 'Seleccionado' : 'Asignar aquí'}</button>`
                : `<span class="status-pill ${isFull ? 'status-negative' : 'status-positive'}">${isFull ? 'No disponible' : 'Disponible'}</span>`}
            </li>`;
          }).join('')}</ul>` : `
          <div class="empty-state queue-empty"><p>No hay doctores de esta especialidad registrados en el hospital.</p></div>`}
      </section>
      <section class="panel work-panel" aria-labelledby="turno-paciente-title">
        <div class="work-heading">
          <div><p class="eyebrow-text">Datos del turno</p><h2 id="turno-paciente-title">${selectedPatient ? escapeHtml(selectedPatient.name) : 'Busca al paciente'}</h2><p class="work-subtitle">${selectedPatient ? `DNI ${escapeHtml(selectedPatient.document)} · ${escapeHtml(patientAge(selectedPatient.birthDate))}` : 'Por nombre o DNI'}</p></div>
          ${selectedPatient ? '<span class="status-pill status-positive">Paciente listo</span>' : ''}
        </div>
        <div class="field">
          <label for="appointment-query">Buscar paciente por nombre o DNI</label>
          <input class="text-input" id="appointment-query" name="query" type="search" value="${escapeHtml(state.appointmentSearch ?? '')}" placeholder="Escribe nombre o DNI" autocomplete="off" aria-label="Buscar paciente por nombre o DNI">
        </div>
        ${patientMatches.length ? `
          <p class="list-caption">Coincidencias</p>
          <ul class="consult-results">${patientMatches.map((patient) => `
            <li class="consult-row">
              <span class="patient-initial" aria-hidden="true">${escapeHtml(patient.name.charAt(0))}</span>
              <span class="consult-row-copy"><strong>${escapeHtml(patient.name)}</strong><small>${escapeHtml(patient.document)} · ${escapeHtml(patientAge(patient.birthDate))}</small></span>
              <span class="consult-row-actions"><button class="button button-secondary consult-row-action" type="button" data-action="select-appointment-patient" data-patient-id="${escapeHtml(patient.id)}">Elegir</button></span>
            </li>`).join('')}</ul>` : ''}
        ${searchQuery && !selectedPatient && !patientMatches.length ? '<p class="empty-inline">Sin coincidencias para esa búsqueda. La ficha se crea primero en Recepción.</p>' : ''}
        <div class="field">
          <label for="appointment-time">Hora de atención</label>
          <select class="text-input" id="appointment-time" name="time">
            ${timeSlots.map((slot) => `<option value="${slot}"${slot === state.appointmentTime ? ' selected' : ''}${takenTimes.has(slot) ? ' disabled' : ''}>${slot}${takenTimes.has(slot) ? ' (ocupado)' : ''}</option>`).join('')}
          </select>
          <span class="field-hint">Los horarios ya ocupados por el doctor elegido aparecen deshabilitados.</span>
        </div>
        <div class="field">
          <label for="appointment-motive">Motivo (opcional)</label>
          <input class="text-input" id="appointment-motive" name="motive" type="text" value="${escapeHtml(state.appointmentMotive ?? '')}" placeholder="Motivo de la consulta" autocomplete="off">
        </div>
        <p class="form-message" role="alert">${selectedDoctor ? `Turno con Dr(a). ${escapeHtml(selectedDoctor.fullName)} · ${escapeHtml(formatAppointmentDay(selectedDate))}${selectedSchedule ? ` · ${escapeHtml(shiftLabel(selectedSchedule.shift))} ${escapeHtml(selectedSchedule.startTime)}–${escapeHtml(selectedSchedule.endTime)}` : ' · Sin horario este día'}` : ''}</p>
        <div class="form-actions">
          <button class="button button-primary" type="button" data-action="assign-appointment"${assignDisabled ? ' disabled' : ''}>${assignLabel}</button>
        </div>
        <p class="list-caption">Turnos de ${escapeHtml(dailyAreaLabel(state.appointmentSpecialty))} · ${escapeHtml(formatAppointmentDay(selectedDate))}</p>
        ${dayAppointments.length ? `
          <ul class="consult-results">${dayAppointments.map((appointment) => {
            const patient = (state.patients ?? []).find((item) => item.id === appointment.patientId);
            return `<li class="consult-row">
              <span class="patient-initial" aria-hidden="true">${escapeHtml(patient?.name?.charAt(0) ?? '?')}</span>
              <span class="consult-row-copy"><strong>${escapeHtml(patient?.name ?? 'Ficha no disponible')}</strong><small>${escapeHtml(patient?.document ?? '')} · Dr(a). ${escapeHtml(staffName(appointment.doctorId))} · ${escapeHtml(String(appointment.time ?? '08:00').slice(0, 5))}${appointment.motive ? ` · ${escapeHtml(appointment.motive)}` : ''}</small></span>
              <span class="consult-row-actions">
                <span class="status-pill ${appointment.status === 'scheduled' ? 'status-positive' : 'status-neutral'}">${appointment.status === 'scheduled' ? 'Programado' : 'Cancelado'}</span>
                ${canBook && appointment.status === 'scheduled' ? `<button class="button button-secondary consult-row-action" type="button" data-action="cancel-appointment" data-appointment-id="${escapeHtml(appointment.id)}">Cancelar</button>` : ''}
              </span>
            </li>`;
          }).join('')}</ul>` : '<p class="empty-inline">No hay turnos programados para este día y especialidad.</p>'}
      </section>
    </div>`;
}

function renderRecords() {
  const records = state.encounters
    .filter((encounter) => encounter.status === 'closed')
    .sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt));
  let selected = encounterById(state.selectedRecordId);
  if (!selected || selected.status !== 'closed') selected = records[0] ?? null;
  state.selectedRecordId = selected?.id ?? null;
  return `
    <div class="records-layout">
      <section class="panel records-panel" aria-labelledby="records-list-title">
        <header class="panel-heading"><div><h2 id="records-list-title">Historial de atenciones</h2><p class="panel-subtitle">${records.length} ${records.length === 1 ? 'registro' : 'registros'} ${state.mode === 'supabase' ? 'en la base de desarrollo' : 'en esta sesión'}</p></div></header>
        ${records.length ? `<ul class="records-list">${records.map((record) => {
          const patient = patientFor(record);
          const active = record.id === selected?.id;
          return `<li><button class="record-row ${active ? 'selected' : ''}" type="button" data-action="select-record" data-encounter-id="${record.id}" aria-pressed="${active}">
            <span class="record-copy"><strong>${escapeHtml(patient?.name ?? 'Ficha no disponible')}</strong><small>${escapeHtml(record.triage?.reason ?? 'Atención cerrada')}</small></span>
            <time datetime="${record.closedAt}">${formatDate(record.closedAt)}</time>
          </button></li>`;
        }).join('')}</ul>` : `<div class="empty-state"><p>${state.mode === 'supabase' ? 'Aún no se han cerrado atenciones.' : 'Aún no se han cerrado atenciones en esta pestaña.'}</p></div>`}
      </section>
      ${selected ? renderRecordDetail(selected) : '<section class="panel empty-state"><h2>Sin atención seleccionada</h2><p>Cierra una consulta para verla aquí.</p></section>'}
    </div>`;
}

function renderRecordDetail(encounter) {
  const patient = patientFor(encounter);
  const triage = encounter.triage;
  const createdByName = staffName(encounter.createdBy);
  const triagedByName = staffName(triage?.recordedBy);
  const doctorByName = staffName(encounter.doctorId);
  return `<article class="panel record-detail" aria-labelledby="record-detail-title">
    <div class="work-heading">
      <div><p class="eyebrow-text">Atención cerrada · ${formatDate(encounter.closedAt)}</p><h2 id="record-detail-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2><p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)}${doctorByName ? ` · Cerrada por ${escapeHtml(doctorByName)}` : ''}</p></div>
      <span class="status-pill status-neutral">Cerrada</span>
    </div>
    ${(createdByName || triagedByName || doctorByName) ? `
    <p class="study-result-meta">${[
      createdByName ? `Recepción: ${createdByName}` : '',
      triagedByName ? `Triaje: ${triagedByName}` : '',
      doctorByName ? `Consulta: ${doctorByName}` : '',
    ].filter(Boolean).map(escapeHtml).join(' · ')}</p>` : ''}
    <section class="record-section"><h3>Triaje</h3><p class="reason-line"><strong>Motivo</strong><span>${escapeHtml(triage?.reason)}</span></p>
      <dl class="vitals-list">
        <div><dt>Temperatura</dt><dd>${triage?.temperature ?? '—'} <small>°C</small></dd></div>
        <div><dt>Presión</dt><dd>${triage?.systolic ?? '—'}/${triage?.diastolic ?? '—'} <small>mmHg</small></dd></div>
        <div><dt>Pulso</dt><dd>${triage?.pulse ?? '—'} <small>lpm</small></dd></div>
        <div><dt>Saturación</dt><dd>${triage?.oxygen ?? '—'} <small>%</small></dd></div>
        <div><dt>Peso</dt><dd>${triage?.weight ?? '—'} <small>kg</small></dd></div>
        <div><dt>Talla</dt><dd>${triage?.height ?? '—'} <small>cm</small></dd></div>
      </dl>
    </section>
    <section class="record-section"><h3>Notas de consulta</h3><p class="record-copy-text">${escapeHtml(encounter.notes || '—')}</p></section>
    <section class="record-section"><h3>Plan registrado</h3><p class="record-copy-text">${escapeHtml(encounter.plan || '—')}</p></section>
    <section class="record-section"><h3>Estudios</h3>${renderStudyHistory(encounter.id)}</section>
    ${state.mode !== 'supabase' || state.profile?.app_role === 'admin'
    ? `<button class="button button-secondary" type="button" data-action="view-patient" data-patient-id="${patient?.id}">Ver ficha e historial</button>`
    : ''}
  </article>`;
}

function showFormErrors(form, errors, messageId) {
  const errorsContainer = form.querySelector(`#${messageId}`);
  const firstError = Object.keys(errors)[0];
  form.querySelectorAll('[data-error-for]').forEach((node) => {
    node.textContent = errors[node.dataset.errorFor] ?? '';
  });
  form.querySelectorAll('[name]').forEach((control) => {
    control.setAttribute('aria-invalid', errors[control.name] ? 'true' : 'false');
  });
  if (errorsContainer) errorsContainer.textContent = firstError ? 'Revisa los campos marcados antes de continuar.' : '';
  if (firstError) form.querySelector(`[name="${firstError}"]`)?.focus();
  return Object.keys(errors).length === 0;
}

function friendlySupabaseError(error) {
  if (error?.code === '23505') return 'Ya existe una ficha o atención activa con esos datos.';
  if (error?.code === '42501' || error?.status === 403) return 'Tu cuenta no tiene permiso para realizar esta acción.';
  if (error?.code === '23514') return error.message;
  if (error?.message === 'TypeError: Failed to fetch') return 'Error de conexión. Si has subido una foto muy pesada, cierra sesión e intenta entrar de nuevo.';
  return 'No se pudo completar la operación. Revisa la conexión y tus permisos e inténtalo de nuevo.';
}

async function refreshRemoteWorkspace() {
  const [workspace, staffDirectory, staffWithAssignments, doctors, appointments, schedules, weeklySchedules] = await Promise.all([
    repository.getWorkspace(),
    repository.getStaffDirectory().catch(() => ({})),
    repository.getStaffWithDailyAssignments().catch(() => []),
    repository.getDoctorsWithQuota().catch(() => []),
    repository.getAppointments().catch(() => []),
    repository.getSchedules().catch(() => []),
    repository.getWeeklySchedules().catch(() => []),
  ]);
  state.patients = workspace.patients;
  state.encounters = workspace.encounters;
  state.diagnosticOrders = workspace.diagnosticOrders;
  state.prescriptions = workspace.prescriptions ?? [];
  state.doctors = Array.isArray(doctors) ? doctors : [];
  state.appointments = Array.isArray(appointments) ? appointments : [];
  state.schedules = Array.isArray(schedules) ? schedules : [];
  state.weeklySchedules = Array.isArray(weeklySchedules) ? weeklySchedules : [];
  state.staffProfiles = { ...staffDirectory };
  state.staffDirectory = Array.isArray(staffWithAssignments) ? staffWithAssignments : [];
  if (state.session?.user?.id) {
    state.staffProfiles[state.session.user.id] = profileDisplayName();
  }
  if (state.selectedPatientId && !state.patients.some((patient) => patient.id === state.selectedPatientId)) {
    state.selectedPatientId = state.patients[0]?.id ?? null;
  }
  if (!state.diagnosticOrders.some((order) => order.id === state.selectedDiagnosticOrderId)) {
    state.selectedDiagnosticOrderId = state.diagnosticOrders[0]?.id ?? null;
  }
}

// Refresco en vivo: varios especialistas conectados a la vez ven llegar
// pacientes sin cerrar sesión. No pisa lo que se esté escribiendo en un formulario.
let workspaceAutoRefreshTimer = null;
let workspaceAutoRefreshBound = false;

async function refreshWorkspaceQuietly() {
  if (state.mode !== 'supabase' || !state.session || state.dataLoading || state.authLoading) return;
  try {
    await refreshRemoteWorkspace();
  } catch {
    return;
  }
  const tag = document.activeElement?.tagName ?? '';
  const editing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
  const subScreen = state.showClinicalHistory || state.showStudyResults
    || state.showStudyOrder || state.showPrescriptionForm || state.showStudyImage;
  if (!editing && !subScreen && !state.connectionError) renderShell();
}

function startWorkspaceAutoRefresh() {
  if (workspaceAutoRefreshTimer) return;
  workspaceAutoRefreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void refreshWorkspaceQuietly();
  }, 20000);
  if (!workspaceAutoRefreshBound) {
    workspaceAutoRefreshBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void refreshWorkspaceQuietly();
    });
    window.addEventListener('focus', () => void refreshWorkspaceQuietly());
  }
}

// Realtime verdadero: cambios de cronograma/turnos en otras sesiones se
// reflejan en <1s (el polling de 20s queda como respaldo).
let workspaceChannel = null;
let workspaceRefreshDebounce = null;

function scheduleWorkspaceRefresh() {
  if (workspaceRefreshDebounce) return;
  workspaceRefreshDebounce = setTimeout(() => {
    workspaceRefreshDebounce = null;
    void refreshWorkspaceQuietly();
  }, 400);
}

function startWorkspaceRealtime() {
  if (!supabase || workspaceChannel) return;
  try {
    workspaceChannel = supabase.channel('workspace-realtime');
    const realtimeTables = [
      'staff_profiles', 'patients', 'encounters', 'triage_records', 'consultation_records',
      'diagnostic_orders', 'prescriptions', 'daily_staff_assignments',
      'doctor_schedules', 'doctor_weekly_schedules', 'appointments',
    ];
    for (const table of realtimeTables) {
      workspaceChannel = workspaceChannel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        scheduleWorkspaceRefresh,
      );
    }
    workspaceChannel.subscribe();
  } catch {
    workspaceChannel = null;
  }
}

function stopWorkspaceRealtime() {
  if (workspaceRefreshDebounce) {
    clearTimeout(workspaceRefreshDebounce);
    workspaceRefreshDebounce = null;
  }
  if (workspaceChannel && supabase) {
    void supabase.removeChannel(workspaceChannel);
    workspaceChannel = null;
  }
}

function stopWorkspaceAutoRefresh() {
  if (workspaceAutoRefreshTimer) {
    clearInterval(workspaceAutoRefreshTimer);
    workspaceAutoRefreshTimer = null;
  }
}

async function activateSession(session) {
  state.session = session;
  state.profile = null;
  state.connectionError = '';
  state.loginError = '';
  state.authLoading = false;
  state.dataLoading = true;
  renderShell();

  try {
    state.profile = await repository.getProfile(session.user.id);
    state.dailyAssignment = await repository.getDailyAssignment(session.user.id).catch(() => null);
    // Siempre mostrar pantalla de selección de área al iniciar sesión
    state.showAreaSelection = true;
    state.page = defaultViewForRole();
    if (state.profile.app_role !== 'pending') {
      await refreshRemoteWorkspace();
      startWorkspaceAutoRefresh();
      startWorkspaceRealtime();
    } else {
      state.patients = [];
      state.encounters = [];
      state.prescriptions = [];
    }
  } catch (error) {
    console.error('activateSession error:', error);
    state.connectionError = `No se pudo leer el perfil o los datos: ${error?.message ?? error}. Verifica migración SQL y políticas RLS.`;
  } finally {
    state.dataLoading = false;
    renderShell();
  }
}

async function initializeSupabase() {
  renderShell();
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session) {
      await activateSession(data.session);
    } else {
      state.authLoading = false;
      renderShell();
    }
  } catch {
    state.authLoading = false;
    state.loginError = 'No se pudo comprobar la sesión. Verifica la URL y la clave pública de Supabase.';
    renderShell();
  }
}

async function signOut() {
  stopWorkspaceAutoRefresh();
  stopWorkspaceRealtime();
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    state.session = null;
    state.profile = null;
    state.patients = [];
    state.encounters = [];
    state.connectionError = '';
    state.loginError = '';
    state.page = 'reception';
    renderShell();
  } catch {
    state.toast = 'No se pudo cerrar la sesión. Comprueba la conexión e inténtalo de nuevo.';
    renderShell();
  }
}

function showActionError(form, error) {
  const message = friendlySupabaseError(error);
  const alert = form?.querySelector('.form-message[role="alert"]');
  if (alert) {
    alert.textContent = message;
    return;
  }

  state.toast = message;
  const existing = document.querySelector('.toast-message');
  if (existing) {
    existing.textContent = message;
  } else {
    const main = document.querySelector('.canvas');
    const footer = main?.querySelector('.app-footer');
    if (main) {
      const toast = document.createElement('p');
      toast.className = 'toast-message';
      toast.setAttribute('role', 'alert');
      toast.textContent = message;
      main.insertBefore(toast, footer ?? null);
    }
  }
}

function navigate(view, { preserveToast = false } = {}) {
  if (!viewsForUser().includes(view)) {
    state.toast = 'Tu área del día no tiene acceso a esa sección.';
    renderShell();
    return;
  }
  state.page = view;
  state.showClinicalHistory = false;
  state.showStudyResults = false;
  state.showStudyOrder = false;
  state.showPrescriptionForm = false;
  state.showStudyImage = false;
  state.studyResultsDate = null;
  state.studyImageOrderId = null;
  state.studyImageOrigin = null;
  state.studyImageMaximized = false;
  state.studyImageZoomLevel = 1;
  state.studyImagePanX = 0;
  state.studyImagePanY = 0;
  state.pendingResultImage = '';
  state.menuOpen = false;
  if (!preserveToast) state.toast = '';
  if (view === 'triage') {
    const first = openByStatus('triage')[0];
    if (!encounterById(state.selectedEncounterId) || encounterById(state.selectedEncounterId)?.status !== 'triage') {
      state.selectedEncounterId = first?.id ?? null;
    }
  } else if (view === 'consultation') {
    if (!encounterById(state.selectedEncounterId) || encounterById(state.selectedEncounterId)?.status !== 'consultation') {
      state.selectedEncounterId = null;
    }
  } else if (view === 'records') {
    if (encounterById(state.selectedRecordId)?.status !== 'closed') {
      state.selectedRecordId = state.encounters.find((encounter) => encounter.status === 'closed')?.id ?? null;
    }
  }
  renderShell();
  // Datos frescos al cambiar de sección (sin bloquear la navegación).
  void refreshWorkspaceQuietly();
  const canvas = document.querySelector('.canvas');
  if (canvas) {
    canvas.classList.remove('view-enter');
    void canvas.offsetWidth;
    canvas.classList.add('view-enter');
  }
  // Ensure the page header reflects the new view
  const titleElement = document.querySelector('h1');
  if (titleElement) titleElement.focus({ preventScroll: true });
}

// Ingreso directo a consulta desde el buscador: reutiliza la atención abierta,
// la pasa a consulta sin triaje o abre una consulta nueva.
async function enterConsultationForPatient(patientId) {
  const patient = state.patients.find((item) => item.id === patientId);
  if (!patient) return;
  const open = findOpenEncounter(patientId, state.encounters);
  const hasResults = consultationPendingResults(patientId).length > 0;

  if (open?.status === 'triage') {
    const confirmed = window.confirm('Este paciente aún está pendiente de triaje. ¿Ingresarlo directamente a consulta sin triaje?');
    if (!confirmed) return;
    try {
      if (state.mode === 'supabase') {
        await repository.skipTriage(open.id);
        await refreshRemoteWorkspace();
      } else {
        Object.assign(open, skipTriage(open));
      }
    } catch (error) {
      showActionError(null, error);
      return;
    }
    state.selectedEncounterId = open.id;
    state.showClinicalHistory = false;
    state.showStudyResults = hasResults;
    state.studyResultsDate = null;
    state.toast = 'Atención pasada a consulta sin triaje.';
    renderShell();
    return;
  }

  if (open?.status === 'consultation') {
    state.selectedEncounterId = open.id;
    state.showClinicalHistory = false;
    state.showStudyResults = hasResults;
    state.studyResultsDate = null;
    state.toast = '';
    renderShell();
    return;
  }

  try {
    if (state.mode === 'supabase') {
      const encounterId = await repository.openConsultation(patientId);
      await refreshRemoteWorkspace();
      state.selectedEncounterId = encounterId;
    } else {
      const encounter = createConsultationEncounter(patientId, state.nextEncounterNumber++);
      state.encounters.push(encounter);
      state.selectedEncounterId = encounter.id;
    }
  } catch (error) {
    showActionError(null, error);
    return;
  }
  state.showClinicalHistory = false;
  state.showStudyResults = hasResults;
  state.studyResultsDate = null;
  state.toast = hasResults
    ? 'Paciente ingresado para revisar sus resultados.'
    : 'Paciente ingresado directamente a consulta.';
  renderShell();
}

async function startEncounter(patientId) {
  const existing = findOpenEncounter(patientId, state.encounters);
  if (existing) {
    state.selectedEncounterId = existing.id;
    if (state.mode === 'supabase' && state.profile?.app_role === 'reception') {
      state.toast = 'La llegada ya está registrada y espera al personal clínico.';
      renderShell();
    } else {
      navigate(existing.status === 'triage' ? 'triage' : 'consultation');
    }
    return;
  }

  if (state.mode === 'supabase') {
    const trigger = document.activeElement?.closest('button');
    if (trigger) trigger.disabled = true;
    try {
      const encounterId = await repository.createEncounter(patientId);
      await refreshRemoteWorkspace();
      state.selectedPatientId = patientId;
      state.selectedEncounterId = encounterId;
      state.toast = 'Llegada registrada y enviada a la cola de triaje.';
      if (state.profile?.app_role === 'admin') {
        navigate('triage', { preserveToast: true });
      } else {
        renderShell();
      }
    } catch (error) {
      showActionError(null, error);
    } finally {
      if (trigger?.isConnected) trigger.disabled = false;
    }
    return;
  }

  const encounter = createEncounter(patientId, state.nextEncounterNumber++);
  state.encounters.push(encounter);
  state.selectedPatientId = patientId;
  state.selectedEncounterId = encounter.id;
  navigate('triage');
}

function resetDemo() {
  if (!window.confirm('¿Restablecer la demo? Se perderán los cambios hechos en esta pestaña.')) return;
  const fresh = createDemoState();
  Object.keys(state).forEach((key) => delete state[key]);
  Object.assign(state, fresh);
  renderShell();
}

root.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action } = button.dataset;

  if (action === 'navigate') {
    const view = button.dataset.view;
    if (!view) {
      state.toast = 'No se pudo determinar la sección destino.';
      renderShell();
      return;
    }
    // Probar navegación y mostrar retroalimentación
    try {
      navigate(view);
      // Confirmar navegación con mensaje toast
      if (state.page === view && !state.toast) {
        state.toast = `Navegando a ${view}...`;
        renderShell();
      }
    } catch (error) {
      state.toast = 'Error al navegar a la sección.';
      renderShell();
      console.error('Navigation error:', error);
    }
  }
  if (action === 'sign-out') await signOut();
  if (action === 'retry-load' && state.session) await activateSession(state.session);
  if (action === 'show-signup') {
    state.signupMode = true;
    state.signupError = '';
    renderShell();
    return;
  }
  if (action === 'show-login') {
    state.signupMode = false;
    state.signupError = '';
    renderShell();
    return;
  }
  if (action === 'toggle-menu') {
    state.menuOpen = !state.menuOpen;
    renderShell();
    if (state.menuOpen) document.querySelector('.sidebar .nav-item[aria-current="page"]')?.focus();
  }
  if (action === 'close-menu') {
    state.menuOpen = false;
    renderShell();
    document.querySelector('.menu-toggle')?.focus();
  }
  if (action === 'reset') resetDemo();
  if (action === 'new-patient') {
    state.showPatientForm = true;
    state.toast = '';
    renderShell();
    document.querySelector('#patient-name')?.focus();
  }
  if (action === 'cancel-new-patient') {
    state.showPatientForm = false;
    renderShell();
  }
  if (action === 'delete-weekly-schedule') {
    try {
      if (state.mode === 'supabase') {
        await repository.deleteWeeklySchedule(button.dataset.scheduleId);
        await refreshRemoteWorkspace();
      } else {
        state.weeklySchedules = (state.weeklySchedules ?? []).filter((item) => item.id !== button.dataset.scheduleId);
      }
      state.toast = 'Horario de la plantilla eliminado.';
    } catch (error) {
      showActionError(null, error);
    }
    renderShell();
    return;
  }
  if (action === 'apply-weekly-templates') {
    // Los días tildados en el formulario mandan: se guardan como plantilla y
    // el cronograma se genera solo para esos días del doctor elegido.
    let templates = state.weeklySchedules ?? [];
    const weeklyForm = document.querySelector('#weekly-schedule-form');
    if (weeklyForm) {
      const formFields = Object.fromEntries(new FormData(weeklyForm));
      const formDoctorId = String(formFields.doctorId ?? '');
      const formShift = String(formFields.shift ?? '');
      const formStart = String(formFields.startTime ?? '').slice(0, 5);
      const formEnd = String(formFields.endTime ?? '').slice(0, 5);
      const formDays = [...weeklyForm.querySelectorAll('input[name="weekdayDays"]:checked')]
        .map((input) => Number(input.value)).filter(Boolean).sort((a, b) => a - b);
      if (formDoctorId && formShift && formStart && formEnd && formEnd > formStart && formDays.length) {
        templates = formDays.map((weekday) => ({
          doctorId: formDoctorId, weekday, shift: formShift, startTime: formStart, endTime: formEnd,
        }));
        if (state.mode === 'supabase') {
          for (const template of templates) await repository.upsertWeeklySchedule(template);
        } else {
          state.weeklySchedules = [
            ...(state.weeklySchedules ?? []).filter(
              (item) => !(item.doctorId === formDoctorId && formDays.includes(item.weekday)),
            ),
            ...templates.map((template) => ({
              id: `demo-weekly-${template.doctorId}-${template.weekday}`, ...template,
            })),
          ];
        }
      }
    }
    if (!templates.length) {
      state.toast = 'Elige al menos un día en la plantilla semanal.';
      renderShell();
      return;
    }
    try {
      let created = 0;
      const windowStart = weekdayOnOrAfter(appointmentToday(), state.scheduleWeekStart || 4);
      for (let offset = 0; offset < 7; offset++) {
        const date = addDaysIso(windowStart, offset);
        const weekday = isoWeekday(date);
        for (const template of templates.filter((item) => item.weekday === weekday)) {
          // La plantilla manda: regenerar sobreescribe el horario concreto de esos 7 días.
          if (state.mode === 'supabase') {
            await repository.upsertSchedule({
              doctorId: template.doctorId, date, shift: template.shift,
              startTime: template.startTime, endTime: template.endTime,
            });
          } else {
            state.schedules = [
              ...(state.schedules ?? []).filter((item) => !(item.doctorId === template.doctorId && item.date === date)),
              {
                id: `demo-schedule-${template.doctorId}-${date}`, doctorId: template.doctorId,
                date, shift: template.shift, startTime: template.startTime, endTime: template.endTime,
              },
            ];
          }
          created++;
        }
      }
      if (state.mode === 'supabase') await refreshRemoteWorkspace();
      state.toast = `Cronograma generado: ${created} día(s) asignados en la ventana laboral.`;
    } catch (error) {
      showActionError(null, error);
    }
    renderShell();
    return;
  }
  if (action === 'calendar-prev-month') {
    state.calendarMonth = addMonthsToYearMonth(state.calendarMonth || appointmentToday().slice(0, 7), -1);
    renderShell();
    return;
  }
  if (action === 'calendar-next-month') {
    state.calendarMonth = addMonthsToYearMonth(state.calendarMonth || appointmentToday().slice(0, 7), 1);
    renderShell();
    return;
  }
  if (action === 'select-appointment-date') {
    state.appointmentDate = button.dataset.date;
    state.calendarMonth = button.dataset.date.slice(0, 7);
    state.appointmentDoctorId = null;
    renderShell();
    return;
  }
  if (action === 'select-appointment-doctor') {
    state.appointmentDoctorId = button.dataset.doctorId;
    renderShell();
    return;
  }
  if (action === 'select-appointment-patient') {
    state.appointmentPatientId = button.dataset.patientId;
    state.appointmentSearch = '';
    renderShell();
    return;
  }
  if (action === 'assign-appointment') {
    const patient = (state.patients ?? []).find((item) => item.id === state.appointmentPatientId);
    const doctor = appointmentDoctorsList().find(
      (item) => item.userId === state.appointmentDoctorId
        && doctorSpecialtyId(item) === state.appointmentSpecialty,
    );
    if (!patient || !doctor) {
      state.toast = 'Selecciona un paciente y un doctor con cupo para asignar el turno.';
      renderShell();
      return;
    }
    if (!scheduleForDoctor(doctor.userId, state.appointmentDate)) {
      state.toast = 'El doctor no tiene horario registrado para este día.';
      renderShell();
      return;
    }
    const availability = appointmentAvailability(doctor, state.appointments ?? [], state.appointmentDate, appointmentToday());
    if (availability.available <= 0) {
      state.toast = 'Ese doctor ya no tiene cupos para el día elegido.';
      renderShell();
      return;
    }
    const slotTaken = (state.appointments ?? []).some(
      (item) => item.doctorId === doctor.userId && item.date === state.appointmentDate
        && item.status === 'scheduled' && String(item.time ?? '08:00').slice(0, 5) === state.appointmentTime,
    );
    if (slotTaken) {
      state.toast = 'Ese horario ya está ocupado para el doctor elegido.';
      renderShell();
      return;
    }
    try {
      if (state.mode === 'supabase') {
        await repository.createAppointment({
          patientId: patient.id,
          doctorId: doctor.userId,
          specialty: state.appointmentSpecialty,
          date: state.appointmentDate,
          time: state.appointmentTime,
          motive: String(state.appointmentMotive ?? '').trim(),
        });
        await refreshRemoteWorkspace();
      } else {
        state.appointments = [...(state.appointments ?? []), {
          id: `TUR-DEMO-${Date.now()}`,
          patientId: patient.id,
          doctorId: doctor.userId,
          specialty: state.appointmentSpecialty,
          date: state.appointmentDate,
          time: state.appointmentTime,
          status: 'scheduled',
          motive: String(state.appointmentMotive ?? '').trim(),
        }];
      }
      state.toast = `Turno asignado: ${patient.name} con Dr(a). ${doctor.fullName} el ${formatAppointmentDay(state.appointmentDate)} a las ${state.appointmentTime}.`;
      state.appointmentPatientId = null;
      state.appointmentSearch = '';
      state.appointmentMotive = '';
    } catch (error) {
      showActionError(null, error);
    }
    renderShell();
    return;
  }
  if (action === 'cancel-appointment') {
    try {
      if (state.mode === 'supabase') {
        await repository.cancelAppointment(button.dataset.appointmentId);
        await refreshRemoteWorkspace();
      } else {
        state.appointments = (state.appointments ?? []).map(
          (item) => item.id === button.dataset.appointmentId ? { ...item, status: 'cancelled' } : item,
        );
      }
      state.toast = 'Turno cancelado.';
    } catch (error) {
      showActionError(null, error);
    }
    renderShell();
    return;
  }
  if (action === 'clear-search') {
    state.search = '';
    renderShell();
    document.querySelector('#patient-query')?.focus();
  }
  if (action === 'select-patient') {
    state.selectedPatientId = button.dataset.patientId;
    state.showPatientForm = false;
    state.toast = '';
    renderShell();
  }
  if (action === 'start-encounter') startEncounter(button.dataset.patientId);
  if (action === 'consult-patient') await enterConsultationForPatient(button.dataset.patientId);
  if (action === 'continue-encounter') {
    const encounter = encounterById(button.dataset.encounterId);
    if (encounter) {
      state.selectedEncounterId = encounter.id;
      navigate(encounter.status === 'triage' ? 'triage' : 'consultation');
    }
  }
  if (action === 'select-encounter') {
    state.selectedEncounterId = button.dataset.encounterId;
    state.page = button.dataset.queue;
    state.toast = '';
    renderShell();
  }
  if (action === 'select-doctor-for-triage') {
    const doctorId = button.dataset.doctorId;
    state.toast = '';
    renderShell();
    // Marcar el doctor seleccionado en el formulario si ya está abierto
    const select = document.querySelector('#triage-doctor');
    if (select) {
      select.value = doctorId;
      select.dispatchEvent(new Event('change'));
    }
    state.toast = 'Doctor seleccionado. Completa el triaje para asignar al paciente.';
    renderShell();
  }
  if (action === 'select-record') {
    state.selectedRecordId = button.dataset.encounterId;
    renderShell();
  }
  if (action === 'filter-diagnostics') {
    state.diagnosticFilter = button.dataset.filter;
    renderShell();
  }
  if (action === 'clear-result-image') {
    state.pendingResultImage = '';
    state.pendingDicomFile = null;
    state.pendingDicomMeta = null;
    const dicomInfo = document.querySelector('#diagnostic-dicom-info');
    if (dicomInfo) {
      dicomInfo.hidden = true;
      dicomInfo.textContent = '';
    }
    const data = document.querySelector('#diagnostic-result-image-data');
    const preview = document.querySelector('#diagnostic-result-image-preview');
    const picker = document.querySelector('#diagnostic-result-image');
    const message = document.querySelector('#diagnostic-result-image-message');
    const clear = document.querySelector('#diagnostic-result-image-clear');
    if (data) data.value = '';
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute('src');
    }
    if (picker) picker.value = '';
    if (message) message.textContent = '';
    if (clear) clear.hidden = true;
  }
  if (action === 'select-diagnostic-order') {
    state.selectedDiagnosticOrderId = button.dataset.orderId;
    state.pendingResultImage = '';
    renderShell();
  }
  if (action === 'select-diagnostic-patient') {
    const patientId = button.dataset.patientId;
    const order = state.diagnosticOrders.find((o) => {
      const enc = encounterById(o.encounterId);
      const p = patientFor(enc);
      return p?.id === patientId && ['ordered', 'collected', 'scheduled', 'in_progress'].includes(o.status);
    });
    if (order) {
      state.selectedDiagnosticOrderId = order.id;
      state.pendingResultImage = '';
      renderShell();
    }
  }
  if (action === 'view-study') {
    state.selectedDiagnosticOrderId = button.dataset.orderId;
    state.diagnosticFilter = 'all';
    navigate('diagnostics');
  }
  if (action === 'advance-diagnostic-order') {
    const order = state.diagnosticOrders.find((item) => item.id === button.dataset.orderId);
    if (!order) return;
    button.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.advanceDiagnosticOrder(order.id, button.dataset.nextStatus);
        await refreshRemoteWorkspace();
      } else {
        Object.assign(order, advanceDiagnosticOrder(order, button.dataset.nextStatus));
      }
      state.selectedDiagnosticOrderId = order.id;
      state.pendingResultImage = '';
      state.toast = 'El estado del estudio fue actualizado.';
      renderShell();
    } catch (error) {
      showActionError(null, error);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }
  if (action === 'review-diagnostic-order') {
    const order = state.diagnosticOrders.find((item) => item.id === button.dataset.orderId);
    if (!order) return;
    button.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.reviewDiagnosticOrder(order.id);
        Object.assign(order, reviewDiagnosticOrder(order));
        try {
          await refreshRemoteWorkspace();
        } catch {
          // La revisión ya quedó registrada en el servidor; el estado local también.
        }
      } else {
        Object.assign(order, reviewDiagnosticOrder(order));
      }
      state.selectedDiagnosticOrderId = order.id;
      state.toast = 'La revisión del resultado quedó registrada.';
      renderShell();
    } catch (error) {
      showActionError(null, error);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }
  if (action === 'open-record') {
    state.selectedRecordId = button.dataset.encounterId;
    navigate('records');
  }
  if (action === 'save-consultation') {
    const form = document.querySelector('#consultation-form');
    const encounter = encounterById(button.dataset.encounterId);
    if (!form || !encounter) return;
    const fields = Object.fromEntries(new FormData(form));
    const errors = validateConsultation(fields);
    if (!showFormErrors(form, errors, 'consult-form-message')) return;
    if (state.mode === 'supabase') {
      button.disabled = true;
      try {
        await repository.saveConsultation(encounter.id, fields);
        await refreshRemoteWorkspace();
        state.toast = 'Nota y plan guardados en Supabase.';
        renderShell();
        alert('Nota y plan guardados correctamente.');
      } catch (error) {
        showActionError(form, error);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
      return;
    }
    const updated = saveConsultation(encounter, fields);
    Object.assign(encounter, updated);
    state.toast = 'Nota y plan guardados en memoria para esta sesión.';
    renderShell();
    alert('Nota y plan guardados correctamente.');
  }
  if (action === 'cancel-prescription') {
    const prescription = state.prescriptions.find((item) => item.id === button.dataset.prescriptionId);
    if (!prescription) return;
    if (state.mode === 'supabase') {
      button.disabled = true;
      try {
        await repository.cancelPrescription(prescription.id);
        await refreshRemoteWorkspace();
        state.toast = 'Prescripción anulada.';
        renderShell();
      } catch (error) {
        showActionError(null, error);
        if (button.isConnected) button.disabled = false;
      }
      return;
    }
    try {
      Object.assign(prescription, cancelPrescription(prescription));
      state.toast = 'Prescripción anulada.';
    } catch (error) {
      state.toast = error?.message ?? 'No se pudo anular la prescripción.';
    }
    renderShell();
  }
  if (action === 'skip-area-selection') {
    state.showAreaSelection = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'select-medication-patient') {
    state.medicationPatientId = button.dataset.patientId || null;
    renderShell();
    return;
  }
  if (action === 'dispense-prescription') {
    const prescription = state.prescriptions.find((item) => item.id === button.dataset.prescriptionId);
    if (!prescription) return;
    button.disabled = true;
    // Confirmación visual: se marca en verde y sale de la lista de pendientes.
    state.justDeliveredId = prescription.id;
    renderShell();
    await new Promise((resolve) => { setTimeout(resolve, 900); });
    try {
      if (state.mode === 'supabase') {
        await repository.dispensePrescription(prescription.id);
        await refreshRemoteWorkspace();
      } else {
        const currentUserId = state.session?.user?.id ?? state.profile?.user_id ?? 'personal-demo';
        Object.assign(prescription, dispensePrescription(prescription, currentUserId));
      }
      state.justDeliveredId = null;
      state.toast = 'Medicina entregada.';
      renderShell();
    } catch (error) {
      state.justDeliveredId = null;
      showActionError(null, error);
      if (button.isConnected) button.disabled = false;
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }
  if (action === 'assign-daily-area') {
    const userId = button.dataset.userId;
    if (!userId) return;
    const row = button.closest('tr');
    const select = row ? row.querySelector('select') : null;
    const area = select?.value?.trim();
    if (!area) {
      state.toast = 'Selecciona un área antes de guardar.';
      renderShell();
      return;
    }
    button.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.assignDailyArea(userId, area);
        await refreshRemoteWorkspace();
      } else {
        createDailyAssignment(state, { userId, area, assignedBy: state.session?.user?.id }, state.nextDailyAssignmentSequence++);
      }
      state.toast = 'Área del día asignada correctamente.';
      renderShell();
    } catch (error) {
      showActionError(null, error);
      if (button.isConnected) button.disabled = false;
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }
  if (action === 'delete-diagnostic-order') {
    const orderId = button.dataset.orderId;
    const confirmed = window.confirm('¿Estás seguro de eliminar esta solicitud de estudio?');
    if (!confirmed) return;
    state.diagnosticOrders = state.diagnosticOrders.filter((item) => item.id !== orderId);
    state.toast = 'Estudio eliminado de la solicitud.';
    renderShell();
  }
  if (action === 'open-clinical-history') {
    state.showClinicalHistory = true;
    state.showStudyResults = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-clinical-history') {
    state.showClinicalHistory = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'open-study-results') {
    state.showStudyResults = true;
    state.showClinicalHistory = false;
    state.studyResultsDate = null;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-study-results') {
    state.showStudyResults = false;
    state.studyResultsDate = null;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'open-study-results-date') {
    state.studyResultsDate = button.dataset.date || null;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'back-study-results-dates') {
    state.studyResultsDate = null;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'open-study-order') {
    state.showStudyOrder = true;
    state.showClinicalHistory = false;
    state.showStudyResults = false;
    state.showPrescriptionForm = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-study-order') {
    state.showStudyOrder = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'open-study-image') {
    state.studyImageOrigin = state.page === 'diagnostics'
      ? 'diagnostics'
      : state.showStudyResults ? 'results' : 'consultation';
    state.studyImageOrderId = button.dataset.orderId;
    state.studyImageMaximized = false;
    state.studyImageZoomLevel = 1;
    state.studyImagePanX = 0;
    state.studyImagePanY = 0;
    state.showStudyImage = true;
    state.showStudyResults = false;
    state.showStudyOrder = false;
    state.showClinicalHistory = false;
    state.showPrescriptionForm = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-study-image') {
    closeStudyImageScreen();
  }
  if (action === 'maximize-study-image') {
    state.studyImageMaximized = true;
    state.studyImagePanX = 0;
    state.studyImagePanY = 0;
    state.toast = '';
    renderShell();
  }
  if (action === 'minimize-study-image') {
    state.studyImageMaximized = false;
    state.toast = '';
    renderShell();
  }
  if (action === 'zoom-in-study-image') {
    state.studyImageZoomLevel = Math.min(state.studyImageZoomLevel + 0.5, 4);
    state.toast = '';
    renderShell();
  }
  if (action === 'zoom-out-study-image') {
    state.studyImageZoomLevel = Math.max(state.studyImageZoomLevel - 0.5, 0.5);
    if (state.studyImageZoomLevel === 1) {
      state.studyImagePanX = 0;
      state.studyImagePanY = 0;
    }
    state.toast = '';
    renderShell();
  }
  if (action === 'reset-zoom-study-image') {
    state.studyImageZoomLevel = 1;
    state.studyImagePanX = 0;
    state.studyImagePanY = 0;
    state.toast = '';
    renderShell();
  }
  if (action === 'open-prescription-form') {
    state.showPrescriptionForm = true;
    state.showClinicalHistory = false;
    state.showStudyResults = false;
    state.showStudyOrder = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-prescription-form') {
    state.showPrescriptionForm = false;
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'view-patient') {
    state.selectedPatientId = button.dataset.patientId;
    state.showPatientForm = false;
    navigate('reception');
  }
  if (action === 'ai-history-summary') {
    const patient = state.patients.find((item) => item.id === button.dataset.patientId);
    if (!patient) return;
    await runAiTask('history', 'history-summary', historySummaryPayload(patient));
  }
  if (action === 'ai-medicine-warnings') {
    const patientId = button.dataset.patientId;
    if (!patientId) return;
    await runAiTask('warnings', 'medicine-warnings', medicineWarningsPayload(patientId));
  }
  if (action === 'export-hl7-result') {
    const order = state.diagnosticOrders.find((item) => item.id === button.dataset.orderId);
    if (!order) return;
    const patient = patientFor(encounterById(order.encounterId));
    const text = buildHL7ResultMessage({ patient, order });
    const blob = new Blob([text], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `estudio-${order.id}.hl7`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return;
  }
  if (action === 'ai-ocr-result') {
    const order = state.diagnosticOrders.find((item) => item.id === button.dataset.orderId);
    if (!order?.resultImage) return;
    await runAiTask(`ocr:${order.id}`, 'ocr-result', {
      studyName: order.studyName,
      patientName: patientFor(encounterById(order.encounterId))?.name ?? '',
      imageDataUrl: order.resultImage,
    });
  }
});

root.addEventListener('submit', async (event) => {
  const form = event.target;
  event.preventDefault();

  if (form.id === 'login-form') {
    const fields = Object.fromEntries(new FormData(form));
    const submitButton = form.querySelector('[type="submit"]');
    const message = form.querySelector('[role="alert"]');
    submitButton.disabled = true;
    state.loginError = '';
    message.textContent = '';
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: String(fields.email).trim(),
        password: String(fields.password),
      });
      if (error) throw error;
      if (!data.session) throw new Error('Authentication did not return a session');
      await activateSession(data.session);
    } catch (error) {
      console.error('login error:', error);
      state.loginError = `No se pudo iniciar sesión: ${error?.message ?? error}. Revisa correo/contraseña.`;
      message.textContent = state.loginError;
      submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'signup-form') {
    const fields = Object.fromEntries(new FormData(form));
    const submitButton = form.querySelector('[type="submit"]');
    const message = form.querySelector('[role="alert"]');
    const email = String(fields.email ?? '').trim();
    const password = String(fields.password ?? '');
    const passwordConfirm = String(fields.passwordConfirm ?? '');
    const firstName = String(fields.firstName ?? '').trim();
    const lastName = String(fields.lastName ?? '').trim();
    const job = String(fields.job ?? '').trim();
    const specialty = String(fields.specialty ?? '').trim();

    submitButton.disabled = true;
    state.signupError = '';
    message.textContent = '';

    if (!email || !password) {
      state.signupError = 'Completa el correo y la contraseña.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }
    if (password !== passwordConfirm) {
      state.signupError = 'Las contraseñas no coinciden.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }
    if (password.length < 6) {
      state.signupError = 'La contraseña debe tener al menos 6 caracteres.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }
    if (!firstName || !lastName) {
      state.signupError = 'Ingresa tus nombres y apellidos.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }
    if (!job) {
      state.signupError = 'Selecciona tu cargo.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }
    if (isDoctorJobTitle(job) && !specialty) {
      state.signupError = 'Selecciona tu especialidad médica.';
      message.textContent = state.signupError;
      submitButton.disabled = false;
      return;
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            first_name: firstName,
            last_name: lastName,
            job_title: job,
            specialty: specialty || null,
          },
        },
      });
      if (error) throw error;
      if (!data.user) throw new Error('No se pudo crear la cuenta.');
      if (data.session) {
        state.signupMode = false;
        state.signupError = '';
        await activateSession(data.session);
      } else {
        state.toast = 'Cuenta creada correctamente. Ahora inicia sesión con tu correo y contraseña.';
        state.signupMode = false;
        state.signupError = '';
        renderShell();
      }
    } catch (error) {
      state.signupError = error?.message ?? 'No se pudo crear la cuenta. Inténtalo de nuevo.';
      message.textContent = state.signupError;
    } finally {
      submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'assistant-form') {
    state.assistantQuery = String(new FormData(form).get('question') ?? '').trim();
    await askReceptionAssistant();
    return;
  }

  if (form.id === 'search-form') {
    state.search = String(new FormData(form).get('query') ?? '').trim();
    renderShell();    document.querySelector('#patient-query')?.focus();
    return;
  }

  if (form.id === 'consultation-search-form') {
    state.consultSearch = String(new FormData(form).get('query') ?? '');
    renderShell();
    document.querySelector('#consultation-query')?.focus();
    return;
  }

  if (form.id === 'diagnostic-order-form') {
    const fields = Object.fromEntries(new FormData(form));
    const encounter = encounterById(form.dataset.encounterId);
    const errors = validateDiagnosticOrder(fields, encounter);
    if (!showFormErrors(form, errors, 'diagnostic-order-message')) return;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      if (state.mode === 'supabase') {
        const orderId = await repository.createDiagnosticOrder(encounter.id, fields);
        await refreshRemoteWorkspace();
        state.selectedDiagnosticOrderId = orderId;
      } else {
        const order = createDiagnosticOrder(
          encounter,
          fields,
          state.nextDiagnosticOrderSequence++,
        );
        state.diagnosticOrders.unshift(order);
        state.selectedDiagnosticOrderId = order.id;
      }
      state.diagnosticFilter = 'all';
      state.showStudyOrder = false;
      state.toast = state.mode === 'supabase'
        ? 'Solicitud de estudio guardada en Supabase.'
        : 'Solicitud de estudio guardada en la demo de esta sesión.';
      renderShell();
    } catch (error) {
      showActionError(form, error);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'diagnostic-result-form') {
    const fields = Object.fromEntries(new FormData(form));
    const image = String(fields.resultImage ?? '').trim();
    if (state.pendingDicomFile) {
      fields.resultFile = state.pendingDicomFile;
      const metaLine = dicomMetaText(state.pendingDicomMeta);
      if (metaLine) {
        fields.resultDetails = [metaLine, String(fields.resultDetails ?? '').trim()].filter(Boolean).join('\n\n');
      }
    }
    if (image) {
      fields.resultSummary = String(fields.resultSummary ?? '').trim() || 'Resultado escaneado';
      fields.resultDetails = String(fields.resultDetails ?? '').trim()
        || 'Imagen adjunta del resultado; revisa el documento escaneado.';
    }
    const errors = validateDiagnosticResult(fields);
    if (!showFormErrors(form, errors, 'diagnostic-result-message')) return;
    const order = state.diagnosticOrders.find((item) => item.id === form.dataset.orderId);
    if (!order) return;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.submitDiagnosticResult(order.id, fields);
        await refreshRemoteWorkspace();
      } else {
        Object.assign(order, recordDiagnosticResult(order, fields));
      }
      state.pendingResultImage = '';
      state.pendingDicomFile = null;
      state.pendingDicomMeta = null;
      state.selectedDiagnosticOrderId = order.id;
      state.toast = state.mode === 'supabase'
        ? 'Resultado guardado en Supabase para revisión médica.'
        : 'Resultado guardado en la demo para revisión médica.';
      renderShell();
    } catch (error) {
      showActionError(form, error);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'profile-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validateProfileForm(fields);
    if (!showFormErrors(form, errors, 'profile-form-message')) return;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const firstName = String(fields.firstName).trim();
      const lastName = String(fields.lastName).trim();
      const fullName = `${firstName} ${lastName}`.trim();
      const job = resolveJobTitle(fields);
      const specialty = String(fields.specialty ?? '').trim();

      // Procesar foto si se seleccionó una nueva
      let photoUrl = '';
      const photoFile = document.querySelector('#profile-photo')?.files?.[0];
      if (photoFile) {
        photoUrl = await compressImageFile(photoFile, { maxSide: 512, quality: 0.6 });
      }

      const metaUpdate = {
        first_name: firstName,
        last_name: lastName,
        job_title: job,
        specialty: specialty,
      };

      const { data, error } = await supabase.auth.updateUser({
        data: metaUpdate,
      });
      if (error) throw error;
      if (data?.user && state.session) state.session.user.user_metadata = data.user.user_metadata;
      if (state.session?.user?.id && fullName) {
        state.staffProfiles[state.session.user.id] = fullName;
        if (state.profile) state.profile.full_name = fullName;
        repository.updateStaffName(state.session.user.id, fullName).catch(() => {});
      }
      if (repository && state.session?.user?.id) {
        try {
          const uploadedPhotoUrl = await repository.updateOwnProfile(state.session.user.id, {
            fullName: fullName || undefined,
            jobTitle: job || undefined,
            specialty: specialty || undefined,
            photoUrl: photoUrl || undefined,
          });
          if (uploadedPhotoUrl && state.profile) state.profile.photo_url = uploadedPhotoUrl;
        } catch {
          // La actualización del perfil de auth.users es lo principal; se ignora el error de staff_profiles.
        }
      }
      state.toast = 'Perfil actualizado.';
      if (!viewsForUser().includes(state.page)) {
        navigate(defaultViewForRole(), { preserveToast: true });
      } else {
        renderShell();
      }
    } catch (error) {
      showActionError(form, error);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'patient-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validatePatientForm(fields, state.patients);
    if (!showFormErrors(form, errors, 'patient-form-message')) return;
    if (state.mode === 'supabase') {
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      try {
        const patient = await repository.createPatient({
          name: String(fields.name).trim(),
          document: normalizeDocument(fields.document),
          birthDate: fields.birthDate,
          sex: fields.sex,
          phone: String(fields.phone ?? '').trim(),
        });
        state.selectedPatientId = patient.id;
        state.showPatientForm = false;
        await refreshRemoteWorkspace();
        renderShell();
        await startEncounter(patient.id);
      } catch (error) {
        showActionError(form, error);
        if (submitButton.isConnected) submitButton.disabled = false;
      }
      return;
    }
    const patient = {
      id: `PAC-SESION-${Date.now()}`,
      name: String(fields.name).trim(),
      document: normalizeDocument(fields.document),
      birthDate: fields.birthDate,
      sex: fields.sex,
      phone: String(fields.phone ?? '').trim(),
    };
    state.patients.push(patient);
    state.selectedPatientId = patient.id;
    state.showPatientForm = false;
    await startEncounter(patient.id);
    return;
  }

  if (form.id === 'area-selection-form') {
    const fields = Object.fromEntries(new FormData(form));
    const area = String(fields.area ?? '').trim();
    if (!area || !DAILY_AREAS.some((a) => a.id === area)) {
      const msg = document.querySelector('#area-selection-message');
      if (msg) msg.textContent = 'Selecciona un área válida.';
      renderShell();
      return;
    }
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.setOwnDailyArea(area);
        const updated = await repository.getDailyAssignment(state.session?.user?.id ?? '').catch(() => null);
        state.dailyAssignment = updated;
        await refreshRemoteWorkspace();
      } else {
        createDailyAssignment(state, { userId: state.session?.user?.id, area, assignedBy: state.session?.user?.id }, state.nextDailyAssignmentSequence++);
        state.dailyAssignment = state.dailyAssignments[state.dailyAssignments.length - 1] ?? null;
      }
      // Navegar directamente al área seleccionada (sin validar rol de Supabase)
      state.page = viewForDailyArea(area);
      state.showAreaSelection = false;
      state.toast = 'Área del día guardada correctamente.';
      renderShell();
      document.querySelector('h1')?.focus({ preventScroll: true });
    } catch (error) {
      showActionError(form, error);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'weekly-schedule-form') {
    const fields = Object.fromEntries(new FormData(form));
    const doctorId = String(fields.doctorId ?? '');
    const shift = String(fields.shift ?? '');
    const startTime = String(fields.startTime ?? '').slice(0, 5);
    const endTime = String(fields.endTime ?? '').slice(0, 5);
    const targetWeekdays = [...form.querySelectorAll('input[name="weekdayDays"]:checked')]
      .map((input) => Number(input.value)).filter(Boolean).sort((a, b) => a - b);
    if (!doctorId || !shift || !startTime || !endTime || endTime <= startTime) {
      state.toast = 'Revisa la plantilla: la hora de fin debe ser mayor que la de inicio.';
      renderShell();
      return;
    }
    if (!targetWeekdays.length) {
      state.toast = 'Selecciona al menos un día de la semana.';
      renderShell();
      return;
    }
    try {
      if (state.mode === 'supabase') {
        for (const targetWeekday of targetWeekdays) {
          await repository.upsertWeeklySchedule({ doctorId, weekday: targetWeekday, shift, startTime, endTime });
        }
        await refreshRemoteWorkspace();
      } else {
        state.weeklySchedules = [
          ...(state.weeklySchedules ?? []).filter(
            (item) => !(item.doctorId === doctorId && targetWeekdays.includes(item.weekday)),
          ),
          ...targetWeekdays.map((targetWeekday) => ({
            id: `demo-weekly-${doctorId}-${targetWeekday}`, doctorId, weekday: targetWeekday, shift, startTime, endTime,
          })),
        ];
      }
      state.toast = targetWeekdays.length > 1
        ? `Plantilla guardada en ${targetWeekdays.length} días (${targetWeekdays.map((day) => WEEKDAY_LABELS[day]).join(', ')}): ${shiftLabel(shift)} ${startTime}–${endTime}.`
        : `Plantilla guardada: ${WEEKDAY_LABELS[targetWeekdays[0]]} ${shiftLabel(shift)} ${startTime}–${endTime}.`;
    } catch (error) {
      showActionError(form, error);
    }
    renderShell();
    return;
  }

  if (form.id.startsWith('schedule-form-')) {
    const doctorId = form.dataset.doctorId;
    const fields = Object.fromEntries(new FormData(form));
    const shift = String(fields.shift ?? '');
    const date = state.scheduleDate || appointmentToday();
    const startTime = String(fields.startTime ?? '').slice(0, 5);
    const endTime = String(fields.endTime ?? '').slice(0, 5);
    try {
      if (!shift) {
        if (state.mode === 'supabase') {
          await repository.deleteSchedule(doctorId, date);
          await refreshRemoteWorkspace();
        } else {
          state.schedules = [
            ...(state.schedules ?? []).filter((item) => !(item.doctorId === doctorId && item.date === date)),
            { id: `demo-schedule-off-${doctorId}-${date}`, doctorId, date, shift: '', startTime: '', endTime: '' },
          ];
        }
        state.toast = 'Horario eliminado para ese día.';
      } else if (!startTime || !endTime || endTime <= startTime) {
        state.toast = 'Revisa el horario: la hora de fin debe ser mayor que la de inicio.';
      } else if (state.mode === 'supabase') {
        await repository.upsertSchedule({ doctorId, date, shift, startTime, endTime });
        await refreshRemoteWorkspace();
        state.toast = `Cronograma guardado: ${shiftLabel(shift)} ${startTime}–${endTime}.`;
      } else {
        state.schedules = [
          ...(state.schedules ?? []).filter((item) => !(item.doctorId === doctorId && item.date === date)),
          { id: `demo-schedule-${doctorId}-${date}`, doctorId, date, shift, startTime, endTime },
        ];
        state.toast = `Cronograma guardado: ${shiftLabel(shift)} ${startTime}–${endTime}.`;
      }
    } catch (error) {
      showActionError(form, error);
    }
    renderShell();
    return;
  }

  if (form.id === 'triage-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validateTriage(fields);
    if (!showFormErrors(form, errors, 'triage-form-message')) return;

    // Validar cupo del doctor seleccionado
    const doctorId = String(fields.doctorId ?? '').trim();
    const patientType = String(fields.patientType ?? 'regular').trim();
    const doctor = state.staffDirectory?.find((d) => d.userId === doctorId);
    if (doctor) {
      const quota = validateDoctorQuota(doctor);
      if (patientType === 'regular' && !quota.canAcceptRegular) {
        const msg = document.querySelector('#triage-form-message');
        if (msg) msg.textContent = 'El doctor ya alcanzó su cupo de pacientes regulares (20).';
        form.querySelectorAll('[name]').forEach((c) => c.setAttribute('aria-invalid', 'false'));
        form.querySelector('[name="doctorId"]')?.setAttribute('aria-invalid', 'true');
        form.querySelector('[name="doctorId"]')?.focus();
        return;
      }
      if (patientType === 'sporadic' && !quota.canAcceptSporadic) {
        const msg = document.querySelector('#triage-form-message');
        if (msg) msg.textContent = 'El doctor ya alcanzó su cupo de pacientes esporádicos (2).';
        form.querySelectorAll('[name]').forEach((c) => c.setAttribute('aria-invalid', 'false'));
        form.querySelector('[name="doctorId"]')?.setAttribute('aria-invalid', 'true');
        form.querySelector('[name="doctorId"]')?.focus();
        return;
      }
    }

    const encounter = encounterById(form.dataset.encounterId);
    if (!encounter) return;
    if (state.mode === 'supabase') {
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      try {
        await repository.recordTriage(encounter.id, fields);
        await refreshRemoteWorkspace();
        state.selectedEncounterId = encounter.id;
        state.toast = 'Triaje guardado y paciente asignado a consulta.';
        renderShell();
      } catch (error) {
        showActionError(form, error);
      } finally {
        if (submitButton.isConnected) submitButton.disabled = false;
      }
      return;
    }
    Object.assign(encounter, saveTriage(encounter, fields));
    state.selectedEncounterId = encounter.id;
    state.toast = 'Triaje guardado. La atención pasó a la cola de consulta.';
    navigate('consultation', { preserveToast: true });
    return;
  }

  if (form.id === 'prescription-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validatePrescription(fields);
    if (!showFormErrors(form, errors, 'prescription-message')) return;
    const encounter = encounterById(form.dataset.encounterId);
    if (!encounter) return;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      if (state.mode === 'supabase') {
        await repository.createPrescription(encounter.id, fields);
        await refreshRemoteWorkspace();
      } else {
        state.prescriptions.unshift(createPrescription(encounter, fields, state.nextPrescriptionSequence));
        state.nextPrescriptionSequence += 1;
      }
      state.showPrescriptionForm = false;
      state.toast = 'Medicina prescrita y registrada en la atención.';
      renderShell();
    } catch (error) {
      showActionError(form, error);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
    return;
  }

  if (form.id === 'consultation-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validateConsultation(fields);
    if (!showFormErrors(form, errors, 'consult-form-message')) return;
    const encounter = encounterById(form.dataset.encounterId);
    if (!encounter) return;
    if (state.mode === 'supabase') {
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      try {
        await repository.saveConsultation(encounter.id, fields);
        try {
          await repository.closeEncounter(encounter.id);
        } catch (error) {
          await refreshRemoteWorkspace();
          state.selectedEncounterId = encounter.id;
          state.toast = `Nota y plan guardados; no se pudo cerrar la atención. ${friendlySupabaseError(error)}`;
          renderShell();
          return;
        }
        await refreshRemoteWorkspace();
        state.selectedRecordId = encounter.id;
        const closedByName = profileDisplayName();
        state.toast = `Atención cerrada por ${closedByName}.`;
        alert(`Nota y plan guardados correctamente.\nAtención cerrada por: ${closedByName}`);
        navigate(viewsForRole().includes('records') ? 'records' : defaultViewForRole(), { preserveToast: true });
      } catch (error) {
        showActionError(form, error);
      } finally {
        if (submitButton.isConnected) submitButton.disabled = false;
      }
      return;
    }
    Object.assign(encounter, closeEncounter(encounter, fields));
    state.selectedRecordId = encounter.id;
    const closedByName = profileDisplayName();
    state.toast = `Atención cerrada por ${closedByName}.`;
    alert(`Nota y plan guardados correctamente.\nAtención cerrada por: ${closedByName}`);
    navigate(viewsForRole().includes('records') ? 'records' : defaultViewForRole(), { preserveToast: true });
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.showStudyImage) {
    event.preventDefault();
    if (state.studyImageMaximized) {
      state.studyImageMaximized = false;
      renderShell();
    } else {
      closeStudyImageScreen();
    }
    return;
  }
  if (event.key === 'Escape' && state.menuOpen) {
    state.menuOpen = false;
    renderShell();
    document.querySelector('.menu-toggle')?.focus();
  }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('li[data-action="select-patient"]')) {
    event.preventDefault();
    event.target.click();
  }
});

root.addEventListener('wheel', (event) => {
  if (!state.showStudyImage) return;
  if (!event.target.closest?.('.study-image-viewport')) return;
  event.preventDefault();
  const step = event.deltaY < 0 ? 0.25 : -0.25;
  state.studyImageZoomLevel = Math.min(4, Math.max(0.5, state.studyImageZoomLevel + step));
  if (state.studyImageZoomLevel === 1) {
    state.studyImagePanX = 0;
    state.studyImagePanY = 0;
  }
  applyStudyImageTransform();
}, { passive: false });

let studyImageDrag = null;
root.addEventListener('pointerdown', (event) => {
  if (!state.showStudyImage || event.button !== 0) return;
  if (!event.target.closest?.('.study-image-full')) return;
  const viewport = event.target.closest('.study-image-viewport');
  studyImageDrag = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    panX: state.studyImagePanX,
    panY: state.studyImagePanY,
  };
  viewport?.classList.add('is-dragging');
  try {
    event.target.setPointerCapture?.(event.pointerId);
  } catch {
    // puntero sintético o ya liberado: el arrastre sigue funcionando por eventos
  }
  event.preventDefault();
});
root.addEventListener('pointermove', (event) => {
  if (!studyImageDrag || event.pointerId !== studyImageDrag.pointerId) return;
  state.studyImagePanX = studyImageDrag.panX + (event.clientX - studyImageDrag.x);
  state.studyImagePanY = studyImageDrag.panY + (event.clientY - studyImageDrag.y);
  applyStudyImageTransform();
});
const endStudyImageDrag = (event) => {
  if (!studyImageDrag || (event && event.pointerId !== studyImageDrag.pointerId)) return;
  studyImageDrag = null;
  document.querySelector('.study-image-viewport')?.classList.remove('is-dragging');
};
root.addEventListener('pointerup', endStudyImageDrag);
root.addEventListener('pointercancel', endStudyImageDrag);

root.addEventListener('input', (event) => {
  if (event.target.matches('#patient-document')) {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
  }
  if (event.target.name === 'question') {
    state.assistantQuery = event.target.value;
  }
  if (event.target.id === 'patient-query') {
    const caret = event.target.selectionStart ?? event.target.value.length;
    state.search = event.target.value;
    renderShell();
    const input = document.querySelector('#patient-query');
    if (input) {
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  }
  if (event.target.id === 'diagnostic-query') {
    state.search = event.target.value;
    renderShell();
    const input = document.querySelector('#diagnostic-query');
    if (input) {
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }
  }
  if (event.target.id === 'appointment-specialty') {
    state.appointmentSpecialty = event.target.value;
    state.appointmentDoctorId = null;
    renderShell();
    const caret = document.querySelector('#appointment-specialty');
    caret?.focus();
    return;
  }
  if (event.target.id === 'medication-search') {
    const caret = event.target.selectionStart ?? event.target.value.length;
    state.medicationSearch = event.target.value;
    renderShell();
    const input = document.querySelector('#medication-search');
    if (input) {
      input.focus();
      input.setSelectionRange(caret, caret);
    }
    return;
  }
  if (event.target.id === 'appointment-query') {
    const caret = event.target.selectionStart ?? event.target.value.length;
    state.appointmentSearch = event.target.value;
    state.appointmentPatientId = null;
    renderShell();
    const input = document.querySelector('#appointment-query');
    if (input) {
      input.focus();
      input.setSelectionRange(caret, caret);
    }
    return;
  }
  if (event.target.id === 'appointment-motive') {
    state.appointmentMotive = event.target.value;
    return;
  }
  if (event.target.id === 'appointment-time') {
    state.appointmentTime = event.target.value;
    renderShell();
    document.querySelector('#appointment-time')?.focus();
    return;
  }
  if (event.target.id === 'consultation-query') {
    const caret = event.target.selectionStart ?? event.target.value.length;
    state.consultSearch = event.target.value;
    renderShell();
    const input = document.querySelector('#consultation-query');
    if (input) {
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  }

});

root.addEventListener('change', async (event) => {
  if (event.target.id === 'schedule-week-start') {
    state.scheduleWeekStart = Number(event.target.value) || 4;
    try { localStorage.setItem('schedules.weekStart', String(state.scheduleWeekStart)); } catch { /* sin persistencia */ }
    renderShell();
    document.querySelector('#schedule-week-start')?.focus();
    return;
  }
  if (event.target.id === 'schedule-date') {
    state.scheduleDate = event.target.value || appointmentToday();
    renderShell();
    document.querySelector('#schedule-date')?.focus();
    return;
  }
  if (event.target.name === 'shift' && event.target.form?.id?.includes('schedule-form')) {
    const defaults = SHIFT_DEFAULT_TIMES[event.target.value];
    if (defaults) {
      event.target.form.querySelector('[name="startTime"]').value = defaults.start;
      event.target.form.querySelector('[name="endTime"]').value = defaults.end;
    }
    return;
  }
  if (event.target.id === 'appointment-specialty') {
    state.appointmentSpecialty = event.target.value;
    state.appointmentDoctorId = null;
    renderShell();
    document.querySelector('#appointment-specialty')?.focus();
    return;
  }
  if (event.target.matches('[data-profile-job]')) {
    const otherField = document.querySelector('#profile-job-other-field');
    if (otherField) otherField.hidden = event.target.value !== 'Otro';
    return;
  }
  if (event.target.id === 'profile-photo') {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      const preview = document.querySelector('#profile-photo-preview');
      if (preview) {
        preview.src = dataUrl;
        preview.hidden = false;
      }
      const current = document.querySelector('#profile-photo-current');
      if (current) current.src = dataUrl;
    } catch (error) {
      event.target.value = '';
      const msg = document.querySelector('#profile-photo-message');
      if (msg) msg.textContent = error?.message ?? 'No se pudo leer la imagen.';
    }
    return;
  }
  if (event.target.id !== 'diagnostic-result-image') return;
  const file = event.target.files?.[0];
  const message = document.querySelector('#diagnostic-result-image-message');
  if (message) message.textContent = '';
  if (!file) return;
  if (file.name.toLowerCase().endsWith('.dcm') || file.type.includes('dicom')) {
    try {
      const meta = parseDicomHeader(await file.arrayBuffer());
      state.pendingDicomFile = file;
      state.pendingDicomMeta = meta;
      state.pendingResultImage = `dicom:${meta.sopInstanceUid || file.name}`;
      const data = document.querySelector('#diagnostic-result-image-data');
      const preview = document.querySelector('#diagnostic-result-image-preview');
      const dicomInfo = document.querySelector('#diagnostic-dicom-info');
      const clear = document.querySelector('#diagnostic-result-image-clear');
      if (data) data.value = state.pendingResultImage;
      if (preview) preview.hidden = true;
      if (dicomInfo) {
        dicomInfo.textContent = dicomMetaText(meta);
        dicomInfo.hidden = false;
      }
      if (clear) clear.hidden = false;
    } catch (error) {
      state.pendingDicomFile = null;
      state.pendingDicomMeta = null;
      event.target.value = '';
      if (message) message.textContent = error?.message ?? 'El archivo no es un DICOM válido.';
    }
    return;
  }
  state.pendingDicomFile = null;
  state.pendingDicomMeta = null;
  try {
    const dataUrl = await compressImageFile(file);
    state.pendingResultImage = dataUrl;
    const data = document.querySelector('#diagnostic-result-image-data');
    const preview = document.querySelector('#diagnostic-result-image-preview');
    const clear = document.querySelector('#diagnostic-result-image-clear');
    if (data) data.value = dataUrl;
    if (preview) {
      preview.src = dataUrl;
      preview.hidden = false;
    }
    if (clear) clear.hidden = false;
  } catch (error) {
    state.pendingResultImage = '';
    event.target.value = '';
    if (message) message.textContent = error?.message ?? 'No se pudo leer la imagen.';
  }
});

window.addEventListener('resize', () => {
  if (!window.matchMedia('(max-width: 860px)').matches && state.menuOpen) {
    state.menuOpen = false;
    renderShell();
  }
}, { passive: true });

if (isSupabaseConfigured && supabase) {
  void initializeSupabase();
} else {
  renderShell();
}
