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
} from './domain.mjs';
import { aiAssist, aiEnabled } from './ai-client.mjs';
import {
  isSupabaseConfigured,
  supabase,
  supabaseConfigurationError,
} from './supabase-client.mjs';
import { createSupabaseRepository } from './supabase-repository.mjs';

const root = document.querySelector('#app');
const repository = supabase ? createSupabaseRepository(supabase) : null;
const state = {
  ...createDemoState(),
  mode: isSupabaseConfigured ? 'supabase' : 'demo',
  session: null,
  profile: null,
  authLoading: isSupabaseConfigured,
  dataLoading: false,
  connectionError: '',
  loginError: '',
  ai: {},
  assistantQuery: '',
  showStudyOrder: false,
  showPrescriptionForm: false,
};
if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED' && session) state.session = session;
    if (event === 'USER_UPDATED' && session) state.session = session;
    if (event === 'SIGNED_OUT') {
      state.session = null;
      state.profile = null;
      state.patients = [];
      state.encounters = [];
      state.selectedPatientId = null;
      state.search = '';
      state.showPatientForm = false;
      state.showClinicalHistory = false;
      state.showStudyResults = false;
      state.showStudyOrder = false;
      state.showPrescriptionForm = false;
      state.authLoading = false;
      state.dataLoading = false;
      state.connectionError = '';
      renderShell();
    }
  });
}
const navItems = [
  { id: 'reception', label: 'Recepción' },
  { id: 'triage', label: 'Triaje' },
  { id: 'consultation', label: 'Consulta' },
  { id: 'diagnostics', label: 'Estudios' },
  { id: 'medicinas', label: 'Medicinas' },
  { id: 'records', label: 'Atenciones cerradas' },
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

function compressImageFile(file) {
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
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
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
    diagnostics: ['Estudios', 'Sigue las solicitudes de laboratorio e imágenes hasta su revisión.'],
    medicinas: ['Medicinas', 'Consulta las medicinas prescritas por el personal médico.'],
    records: ['Atenciones cerradas', state.mode === 'supabase' ? 'Consulta los encuentros completados.' : 'Consulta los encuentros completados en esta sesión de demostración.'],
    profile: ['Tu perfil', 'Actualiza tus nombres, apellidos y cargo. Se muestran en la barra lateral.'],
  }[state.page];
}

function viewsForRole() {
  const views = state.mode !== 'supabase'
    ? navItems.map((item) => item.id)
    : {
      reception: ['reception'],
      triage: ['triage'],
      doctor: ['consultation', 'diagnostics', 'medicinas', 'records'],
      diagnostics: ['diagnostics'],
      admin: navItems.map((item) => item.id),
    }[state.profile?.app_role] ?? [];
  // El perfil es accesible para cualquier rol autenticado.
  return views.includes('profile') ? views : [...views, 'profile'];
}

function defaultViewForRole() {
  if (state.mode !== 'supabase') return 'reception';
  return {
    reception: 'reception',
    triage: 'triage',
    doctor: 'consultation',
    diagnostics: 'diagnostics',
    admin: 'reception',
  }[state.profile?.app_role] ?? 'reception';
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
  const activePrescriptionCount = state.prescriptions.filter((item) => item.status === 'active').length;
  const allowedViews = viewsForRole();
  const visibleNavItems = navItems.filter((item) => allowedViews.includes(item.id));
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
            // Determinar clase activa/completada basándose en el step
            let stepClass = '';
            let disabled = '';
            let ariaCurrent = '';
            if (item.id === 'reception') stepClass = flowStep <= 1 ? 'is-current' : '';
            if (item.id === 'triage') stepClass = flowStep <= 2 ? 'is-current' : '';
            if (item.id === 'consultation') stepClass = flowStep <= 3 ? 'is-current' : '';
            if (hasClosedEncounter && item.id === 'diagnostics') stepClass = 'is-complete';
            if (item.id === 'records') stepClass = hasClosedEncounter ? 'is-complete' : '';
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
            return `<button class="nav-item ${stepClass}" type="button" data-action="navigate" data-view="${item.id}"${ariaCurrent}${disabled}>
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
              <li class="${flowStep <= 1 ? 'is-current' : ''} ${flowStep <= 1 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Recepción</span>
              </li>
              <li class="${flowStep <= 2 ? 'is-current' : ''} ${flowStep <= 2 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Triaje</span>
              </li>
              <li class="${flowStep <= 3 ? 'is-current' : ''} ${flowStep <= 3 ? 'is-complete' : ''}">
                <span class="path-dot" aria-hidden="true"></span><span>Consulta</span>
              </li>
              ${hasClosedEncounter ? `<li class="is-complete"><span class="path-dot" aria-hidden="true"></span><span>Estudios</span></li>` : ''}
              ${hasClosedEncounter ? `<li class="is-complete"><span class="path-dot" aria-hidden="true"></span><span>Atenciones cerradas</span></li>` : ''}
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
    medicinas: '<path d="M6.5 4.5a3.5 3.5 0 0 1 5 0l4 4a3.5 3.5 0 0 1-5 5l-4-4a3.5 3.5 0 0 1 0-5z"/><path d="M8.5 6.5l5 5"/>',
  };
  return `<svg viewBox="0 0 20 20" aria-hidden="true">${shapes[id]}</svg>`;
}

function renderPage() {
  if (state.page === 'reception') return renderReception();
  if (state.page === 'triage') return renderTriage();
  if (state.page === 'profile') return renderProfile();
  if (state.page === 'consultation') {
    if (state.showClinicalHistory) return renderClinicalHistoryScreen();
    if (state.showStudyResults) return renderStudyResultsScreen();
    if (state.showStudyOrder) return renderStudyOrderScreen();
    if (state.showPrescriptionForm) return renderPrescriptionFormScreen();
    return renderConsultation();
  }
  if (state.page === 'diagnostics') return renderDiagnostics();
  if (state.page === 'medicinas') return renderMedications();
  return renderRecords();
}

function renderProfile() {
  const meta = userMeta();
  const firstName = String(meta.first_name ?? '');
  const lastName = String(meta.last_name ?? '');
  const jobTitle = String(meta.job_title ?? '').trim();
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
        <div class="detail-heading">
          <div><p class="eyebrow-text">Cuenta personal</p><h2 id="profile-form-title">Mis datos</h2></div>
          <span class="profile-avatar profile-avatar-lg" aria-hidden="true">${escapeHtml(profileInitials())}</span>
        </div>
        <dl class="patient-facts">
          <div><dt>Correo</dt><dd>${escapeHtml(state.session?.user?.email ?? '—')}</dd></div>
          <div><dt>Rol en el sistema</dt><dd>${escapeHtml(roleLabel)}</dd></div>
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
            <span class="profile-chip-meta">${escapeHtml(jobTitle || roleLabel)}</span>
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
            <span class="history-copy"><strong>${escapeHtml(encounter.triage?.reason ?? 'Atención previa')}</strong><small>${escapeHtml(encounter.notes)}</small></span>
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
  return `
    <div class="queue-layout">
      <section class="panel queue-panel" aria-labelledby="triage-queue-title">
        <header class="panel-heading"><div><h2 id="triage-queue-title">Esperando triaje</h2><p class="panel-subtitle">Llegadas pendientes de valoración</p></div><span class="small-count">${queue.length}</span></header>
        ${renderEncounterList(queue, selected?.id, 'triage')}
        <button class="text-button queue-add" type="button" data-action="navigate" data-view="reception">Registrar llegada</button>
      </section>
      <section class="panel work-panel" aria-labelledby="triage-form-title">
        ${selected ? renderTriageForm(selected) : `
          <div class="empty-state detail-empty">
            <h2 id="triage-form-title">La cola de triaje está vacía</h2>
            <p>Busca una ficha en recepción y registra una llegada para comenzar.</p>
            <button class="button button-secondary" type="button" data-action="navigate" data-view="reception">Ir a recepción</button>
          </div>`}
      </section>
    </div>`;
}

function renderEncounterList(queue, selectedId, type) {
  if (!queue.length) return '<div class="empty-state queue-empty"><p>No hay personas esperando en esta cola.</p></div>';
  return `<ul class="queue-list">${queue.map((encounter) => {
    const patient = patientFor(encounter);
    const selected = encounter.id === selectedId;
    const pendingResults = type === 'consultation' ? consultationPendingResults(patient?.id).length : 0;
    const detail = type === 'triage'
      ? 'Llegó'
      : `Motivo: ${escapeHtml(encounter.triage?.reason ?? 'Ingreso directo sin triaje')}${pendingResults ? ` · ${pendingResults} resultado${pendingResults === 1 ? '' : 's'} listo${pendingResults === 1 ? '' : 's'}` : ''}`;
    return `<li><button class="queue-row ${selected ? 'selected' : ''}" type="button" data-action="select-encounter" data-encounter-id="${encounter.id}" data-queue="${type}" aria-pressed="${selected}">
      <span class="patient-initial patient-initial-large" aria-hidden="true">${escapeHtml(patient?.name.charAt(0) ?? '?')}</span>
      <span class="queue-row-copy"><strong>${escapeHtml(patient?.name ?? 'Ficha no disponible')}</strong><small>${detail}</small></span>
      <time datetime="${encounter.arrivedAt}">${formatDate(encounter.arrivedAt, { hour: '2-digit', minute: '2-digit' })}</time>
    </button></li>`;
  }).join('')}</ul>`;
}

function renderTriageForm(encounter) {
  const patient = patientFor(encounter);
  const values = encounter.triage ?? {};
  return `
    <div class="work-heading">
      <div><p class="eyebrow-text">Paciente en triaje</p><h2 id="triage-form-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2><p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)}</p></div>
      <span class="status-pill status-warning">Pendiente</span>
    </div>
    <div class="safety-note" role="note"><strong>Guía para el personal</strong><p>Confirma la identidad y las mediciones. Esta demo no detecta urgencias ni interpreta signos vitales; ante una alarma, aplica el protocolo local.</p></div>
    <form class="stack-form triage-form" id="triage-form" data-encounter-id="${encounter.id}" novalidate>
      <div class="field">
        <label for="triage-reason">Motivo de consulta</label>
        <textarea class="text-input" id="triage-reason" name="reason" rows="2" required aria-describedby="triage-reason-error">${escapeHtml(values.reason ?? '')}</textarea>
        <span class="field-error" id="triage-reason-error" data-error-for="reason"></span>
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
  const entries = state.patients
    .map((patient) => consultationEntryFor(patient))
    .sort((a, b) => a.patient.name.localeCompare(b.patient.name, 'es'));
  const returning = entries.filter((entry) => entry.mode === 'new' && entry.pending.length);

  let selected = encounterById(state.selectedEncounterId);
  if (!selected || selected.status !== 'consultation') {
    selected = null;
    state.selectedEncounterId = null;
  }

  const totalCount = consultationQueue.length + triageQueue.length + returning.length;

  return `
    <div class="queue-layout consultation-layout">
      <section class="panel queue-panel" aria-labelledby="consultation-queue-title">
        <header class="panel-heading">
          <div><h2 id="consultation-queue-title">En espera de consulta</h2><p class="panel-subtitle">Triaje y estudios</p></div>
          <span class="small-count">${totalCount}</span>
        </header>
        ${consultationQueue.length ? `
          <p class="list-caption">Triaje completado</p>
          ${renderEncounterList(consultationQueue, selected?.id, 'consultation')}` : ''}
        ${triageQueue.length ? `
          <p class="list-caption">Vienen de triaje (pendientes)</p>
          <ul class="consult-results">${triageQueue.map((encounter) => {
            const patient = patientFor(encounter);
            const entry = consultationEntryFor(patient);
            return renderConsultationResultRow(entry);
          }).join('')}</ul>` : ''}
        ${returning.length ? `
          <p class="list-caption">Vienen de estudios</p>
          <ul class="consult-results">${returning.map((entry) => renderConsultationResultRow(entry)).join('')}</ul>` : ''}
        ${!consultationQueue.length && !triageQueue.length && !returning.length ? '<div class="empty-state queue-empty"><p>No hay personas en espera.</p></div>' : ''}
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
        <span>Prescrita ${formatDate(item.prescribedAt, { hour: '2-digit', minute: '2-digit' })}</span>
        ${item.cancelledAt ? `<span>Anulada ${formatDate(item.cancelledAt, { hour: '2-digit', minute: '2-digit' })}</span>` : ''}
        ${item.status === 'active' && canPrescribeMedicines()
      ? `<button class="text-button" type="button" data-action="cancel-prescription" data-prescription-id="${escapeHtml(item.id)}">Anular</button>`
      : ''}
      </div>
    </li>`;
}

function renderMedications() {
  const groups = [];
  const groupIndex = new Map();
  [...state.prescriptions]
    .sort((a, b) => new Date(b.prescribedAt) - new Date(a.prescribedAt))
    .forEach((item) => {
      const patient = patientFor(encounterById(item.encounterId));
      const key = patient?.id ?? 'unknown';
      if (!groupIndex.has(key)) {
        const group = { patient, items: [] };
        groupIndex.set(key, group);
        groups.push(group);
      }
      groupIndex.get(key).items.push(item);
    });
  const activeCount = state.prescriptions.filter((item) => item.status === 'active').length;
  return `
    <section class="panel medications-panel" aria-labelledby="medications-title">
      <header class="panel-heading">
        <div>
          <h2 id="medications-title">Medicinas prescritas</h2>
          <p class="panel-subtitle" id="patient-count">\${groups.length} pacientes</p><p class="panel-guidance">Estudios por realizar - Estados: Solicitado | Muestra recibida | Agendado | En proceso</p>} · ${activeCount} ${activeCount === 1 ? 'prescripción activa' : 'prescripciones activas'} de ${state.prescriptions.length} en total</p>
        </div>
      </header>
      <p class="history-guidance">Lista de medicinas indicadas por el personal médico. La aplicación no sugiere dosis ni tratamientos.</p>
      ${groups.length ? groups.map((group) => `
        <section class="diagnostic-patient-group" aria-label="Medicinas de ${escapeHtml(group.patient?.name ?? 'ficha no disponible')}">
          <div class="diagnostic-patient-head">
            <span class="patient-initial patient-initial-large" aria-hidden="true">${escapeHtml(group.patient?.name.charAt(0) ?? '?')}</span>
            <span class="diagnostic-patient-copy">
              <strong>${escapeHtml(group.patient?.name ?? 'Ficha no disponible')}</strong>
              <small>${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(group.patient?.document ?? '—')} · ${patientAge(group.patient?.birthDate)} · ${group.items.length} ${group.items.length === 1 ? 'prescripción' : 'prescripciones'}</small>
            </span>
          </div>
          <ul class="prescription-list">${group.items.map((item) => renderPrescriptionItem(item)).join('')}</ul>
        </section>`).join('')
      : `<div class="empty-state queue-empty"><p>${state.mode === 'supabase' ? 'Aún no hay medicinas prescritas.' : 'Aún no hay medicinas prescritas en esta sesión de demostración.'}</p></div>`}
      <p class="diagnostic-safety-note" role="note">Entorno de desarrollo con información ficticia. La aplicación no interpreta prescripciones ni genera tratamientos.</p>
    </section>`;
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
  return `
    <section class="panel results-screen" aria-labelledby="study-results-title">
      <div class="work-heading">
        <div>
          <p class="eyebrow-text">Resultados de estudios</p>
          <h2 id="study-results-title">${escapeHtml(patient.name)}</h2>
          <p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient.document)} · ${patientAge(patient.birthDate)}</p>
        </div>
        <button class="button button-secondary" type="button" data-action="close-study-results">Volver a la consulta</button>
      </div>
      <section class="consult-history" aria-labelledby="study-results-list-title">
        <div class="subsection-heading">
          <h3 id="study-results-list-title">Estudios con resultado</h3>
          <span>${results.length} ${results.length === 1 ? 'estudio' : 'estudios'}</span>
        </div>
        <p class="history-guidance">Resultados e informes registrados por el personal de laboratorio e imágenes.</p>
        ${results.length
      ? results.map((order) => renderStudyResultCard(order)).join('')
      : `<p class="empty-inline">${state.mode === 'supabase' ? 'Este paciente aún no tiene estudios con resultado.' : 'Este paciente aún no tiene estudios con resultado en esta sesión.'}</p>`}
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

function renderResultImage(order) {
  if (!order.resultImage) return '';
  const key = `ocr:${order.id}`;
  return `
    <a class="diagnostic-result-image-link" href="${escapeHtml(order.resultImage)}" target="_blank" rel="noreferrer">
      <img class="diagnostic-result-image" src="${escapeHtml(order.resultImage)}" alt="Resultado escaneado de ${escapeHtml(order.studyName)}">
    </a>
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
  return `
    <article class="study-result-card">
      <header class="study-result-head">
        <h4 class="study-result-title">${escapeHtml(order.studyName)}</h4>
        ${renderDiagnosticStatus(order)}
      </header>
      <dl class="diagnostic-facts">
        <div><dt>Categoría</dt><dd>${diagnosticCategoryLabel(order.category)}</dd></div>
        <div><dt>Prioridad</dt><dd>${order.priority === 'urgent' ? 'Prioritaria' : 'Habitual'}</dd></div>
        <div><dt>Solicitado</dt><dd>${formatDate(order.orderedAt)}</dd></div>
        <div><dt>Resultado emitido</dt><dd>${formatDate(order.resultedAt)}</dd></div>
        <div><dt>Revisión médica</dt><dd>${order.reviewedAt ? formatDate(order.reviewedAt) : 'Pendiente'}</dd></div>
        <div><dt>Atención asociada</dt><dd>${formatDate(encounter?.arrivedAt)}</dd></div>
      </dl>
      <section class="diagnostic-section">
        <h3>Indicación</h3>
        <p class="record-copy-text">${escapeHtml(order.indication)}</p>
      </section>
      <section class="diagnostic-section">
        <div class="subsection-heading"><h3>Resultado / informe</h3><span>${formatDate(order.resultedAt)}</span></div>
        ${renderResultImage(order)}
        ${order.resultSummary ? `<p class="diagnostic-result-summary">${escapeHtml(order.resultSummary)}</p>` : ''}
        ${order.resultDetails ? `<p class="diagnostic-result-details">${escapeHtml(order.resultDetails)}</p>` : ''}
      </section>
      ${canReviewDiagnosticStudies() && order.status === 'resulted' ? `
        <div class="study-result-actions">
          <button class="button button-secondary" type="button" data-action="review-diagnostic-order" data-order-id="${escapeHtml(order.id)}">Marcar revisado por el médico</button>
          <span class="field-hint">Registra que revisaste el informe; no modifica el resultado.</span>
        </div>` : ''}
    </article>`;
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
            <label for="diagnostic-result-image">Resultado escaneado (imagen)</label>
            <input class="file-input" type="file" id="diagnostic-result-image" accept="image/*" capture="environment" aria-describedby="diagnostic-result-image-hint diagnostic-result-image-error">
            <input type="hidden" id="diagnostic-result-image-data" name="resultImage" value="${escapeHtml(state.pendingResultImage)}">
            <span class="field-hint" id="diagnostic-result-image-hint">Escanea o fotografía el documento del resultado: se guarda como imagen. En el celular abre la cámara; en la computadora, selecciona el archivo escaneado.</span>
            <img id="diagnostic-result-image-preview" class="diagnostic-result-image-preview" alt="Vista previa del resultado escaneado"${state.pendingResultImage ? ` src="${escapeHtml(state.pendingResultImage)}"` : ' hidden'}>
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
  return `<article class="panel record-detail" aria-labelledby="record-detail-title">
    <div class="work-heading">
      <div><p class="eyebrow-text">Atención cerrada · ${formatDate(encounter.closedAt)}</p><h2 id="record-detail-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2><p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)}</p></div>
      <span class="status-pill status-neutral">Cerrada</span>
    </div>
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
  return 'No se pudo completar la operación. Revisa la conexión y tus permisos e inténtalo de nuevo.';
}

async function refreshRemoteWorkspace() {
  const workspace = await repository.getWorkspace();
  state.patients = workspace.patients;
  state.encounters = workspace.encounters;
  state.diagnosticOrders = workspace.diagnosticOrders;
  state.prescriptions = workspace.prescriptions ?? [];
  if (state.selectedPatientId && !state.patients.some((patient) => patient.id === state.selectedPatientId)) {
    state.selectedPatientId = state.patients[0]?.id ?? null;
  }
  if (!state.diagnosticOrders.some((order) => order.id === state.selectedDiagnosticOrderId)) {
    state.selectedDiagnosticOrderId = state.diagnosticOrders[0]?.id ?? null;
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
    state.page = defaultViewForRole();
    if (state.profile.app_role !== 'pending') {
      await refreshRemoteWorkspace();
    } else {
      state.patients = [];
      state.encounters = [];
      state.prescriptions = [];
    }
  } catch {
    state.connectionError = 'No se pudo leer el perfil o los datos. Verifica que aplicaste la migración SQL y que las políticas RLS están activas.';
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
  if (!viewsForRole().includes(view)) {
    state.toast = 'Tu perfil no tiene acceso a esa sección.';
    renderShell();
    return;
  }
  state.page = view;
  state.showClinicalHistory = false;
  state.showStudyResults = false;
  state.showStudyOrder = false;
  state.showPrescriptionForm = false;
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
    state.toast = 'Atención pasada a consulta sin triaje.';
    renderShell();
    return;
  }

  if (open?.status === 'consultation') {
    state.selectedEncounterId = open.id;
    state.showClinicalHistory = false;
    state.showStudyResults = hasResults;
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
        await refreshRemoteWorkspace();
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
    state.toast = '';
    renderShell();
    document.querySelector('h1')?.focus({ preventScroll: true });
  }
  if (action === 'close-study-results') {
    state.showStudyResults = false;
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
    } catch {
      state.loginError = 'No se pudo iniciar sesión. Revisa el correo, la contraseña y la invitación.';
      message.textContent = state.loginError;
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
      const { data, error } = await supabase.auth.updateUser({
        data: {
          first_name: String(fields.firstName).trim(),
          last_name: String(fields.lastName).trim(),
          job_title: resolveJobTitle(fields),
        },
      });
      if (error) throw error;
      if (data?.user && state.session) state.session.user.user_metadata = data.user.user_metadata;
      state.toast = 'Perfil actualizado.';
      renderShell();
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

  if (form.id === 'triage-form') {
    const fields = Object.fromEntries(new FormData(form));
    const errors = validateTriage(fields);
    if (!showFormErrors(form, errors, 'triage-form-message')) return;
    const encounter = encounterById(form.dataset.encounterId);
    if (!encounter) return;
    if (state.mode === 'supabase') {
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      try {
        await repository.recordTriage(encounter.id, fields);
        await refreshRemoteWorkspace();
        state.selectedEncounterId = encounter.id;
        state.toast = 'Triaje guardado en Supabase y enviado a consulta.';
        if (state.profile?.app_role === 'admin') {
          navigate('consultation', { preserveToast: true });
        } else {
          renderShell();
        }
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
        state.toast = 'Atención cerrada y guardada en Supabase.';
        alert('Nota y plan guardados correctamente.');
        navigate('records', { preserveToast: true });
      } catch (error) {
        showActionError(form, error);
      } finally {
        if (submitButton.isConnected) submitButton.disabled = false;
      }
      return;
    }
    Object.assign(encounter, closeEncounter(encounter, fields));
    state.selectedRecordId = encounter.id;
    state.toast = 'Atención cerrada y añadida al historial de esta sesión.';
    alert('Nota y plan guardados correctamente.');
    navigate('records', { preserveToast: true });
  }
});

root.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.menuOpen) {
    state.menuOpen = false;
    renderShell();
    document.querySelector('.menu-toggle')?.focus();
  }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('li[data-action="select-patient"]')) {
    event.preventDefault();
    event.target.click();
  }
});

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

});

root.addEventListener('change', async (event) => {
  if (event.target.matches('[data-profile-job]')) {
    const otherField = document.querySelector('#profile-job-other-field');
    if (otherField) otherField.hidden = event.target.value !== 'Otro';
    return;
  }
  if (event.target.id !== 'diagnostic-result-image') return;
  const file = event.target.files?.[0];
  const message = document.querySelector('#diagnostic-result-image-message');
  if (message) message.textContent = '';
  if (!file) return;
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
