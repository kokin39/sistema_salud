import {
  advanceDiagnosticOrder,
  createDiagnosticOrder,
  closeEncounter,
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
  validateConsultation,
  validateDiagnosticOrder,
  validateDiagnosticResult,
  validatePatientForm,
  validateTriage,
} from './domain.mjs';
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
};
if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED' && session) state.session = session;
    if (event === 'SIGNED_OUT') {
      state.session = null;
      state.profile = null;
      state.patients = [];
      state.encounters = [];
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
  { id: 'records', label: 'Atenciones cerradas' },
];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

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

function pageTitle() {
  return {
    reception: ['Recepción', state.mode === 'supabase' ? 'Busca una ficha y registra una llegada.' : 'Busca una ficha, revisa antecedentes y registra una llegada.'],
    triage: ['Triaje', 'Registra el motivo de consulta y las mediciones de ingreso.'],
    consultation: ['Consulta', 'Revisa la ficha, el triaje y documenta la atención.'],
    diagnostics: ['Estudios', 'Sigue las solicitudes de laboratorio e imágenes hasta su revisión.'],
    records: ['Atenciones cerradas', state.mode === 'supabase' ? 'Consulta los encuentros completados.' : 'Consulta los encuentros completados en esta sesión de demostración.'],
  }[state.page];
}

function viewsForRole() {
  if (state.mode !== 'supabase') return navItems.map((item) => item.id);
  return {
    reception: ['reception'],
    triage: ['triage'],
    doctor: ['consultation', 'diagnostics', 'records'],
    diagnostics: ['diagnostics'],
    admin: navItems.map((item) => item.id),
  }[state.profile?.app_role] ?? [];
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
        <p class="auth-safety-note">Entorno de desarrollo con información ficticia. No apto para atención clínica real.</p>
      </section>
    </main>`;
}

function renderLogin() {
  root.innerHTML = `
    <main class="auth-page">
      <section class="panel auth-panel" aria-labelledby="login-title">
        <div class="demo-notice" role="note"><span class="notice-dot" aria-hidden="true"></span><p><strong>Supabase configurado.</strong> Inicia sesión con una cuenta invitada; no hay registro público.</p></div>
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
        <p class="auth-safety-note">No ingreses datos reales de pacientes en esta versión de desarrollo.</p>
      </section>
    </main>`;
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
        <div class="workspace-label">${state.mode === 'supabase' ? 'Supabase · Desarrollo' : 'Centro de demostración'}</div>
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
            if (flowStep > navItems.findIndex((ni) => ni.id === item.id) + 1) disabled = 'disabled aria-disabled="true"';
            if (state.page === item.id) ariaCurrent = ' aria-current="page"';
            const count = item.id === 'triage' ? triageCount
              : item.id === 'consultation' ? consultCount
                : item.id === 'diagnostics' ? diagnosticCount : null;
            const countLabel = item.id === 'diagnostics' ? 'estudios que requieren atención' : 'en espera';
            return `<button class="nav-item ${stepClass}" type="button" data-action="navigate" data-view="${item.id}"${ariaCurrent}${disabled}>
              <span class="nav-mark" aria-hidden="true">${navSymbol(item.id)}</span>
              <span>${item.label}</span>
              ${count === null ? '' : `<span class="nav-count" aria-label="${count} ${countLabel}">${count}</span>`}
            </button>`;
          }).join('')}
        </nav>
        <div class="sidebar-bottom">
          <p class="local-label">${state.mode === 'supabase' ? escapeHtml(state.profile?.full_name || 'Personal autorizado') : 'Solo esta pestaña'}</p>
          <p class="local-copy">${state.mode === 'supabase' ? 'Entorno de desarrollo con acceso por rol.' : 'La demo no guarda cambios al recargar.'}</p>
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
            <div class="demo-notice" role="note">
              <span class="notice-dot" aria-hidden="true"></span>
              <p><strong>${state.mode === 'supabase' ? 'Supabase de desarrollo.' : 'Demostración local.'}</strong> Usa únicamente datos ficticios; no ingreses información real de pacientes.</p>
            </div>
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
              <p>${state.mode === 'supabase' ? 'Entorno de desarrollo; no usar para atención clínica real.' : 'Demo educativa. Sin autenticación, permisos, auditoría ni almacenamiento seguro.'}</p>
              <a href="./README.md" target="_blank" rel="noreferrer">Alcance y preparación para producción</a>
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
  };
  return `<svg viewBox="0 0 20 20" aria-hidden="true">${shapes[id]}</svg>`;
}

function renderPage() {
  if (state.page === 'reception') return renderReception();
  if (state.page === 'triage') return renderTriage();
  if (state.page === 'consultation') return renderConsultation();
  if (state.page === 'diagnostics') return renderDiagnostics();
  return renderRecords();
}

function renderReception() {
  const query = state.search.trim().toLocaleLowerCase('es');
  const patients = state.patients.filter((patient) =>
    `${patient.name} ${patient.document}`.toLocaleLowerCase('es').includes(query),
  );
  const selected = state.patients.find((patient) => patient.id === state.selectedPatientId);
  const openEncounter = selected && findOpenEncounter(selected.id, state.encounters);
  return `
    <div class="work-grid reception-grid">
      <section class="panel patient-search" aria-labelledby="patient-search-title">
        <header class="panel-heading">
          <div><h2 id="patient-search-title">Buscar paciente</h2><p class="panel-subtitle">Por nombre o DNI</p></div>
          <span class="small-count">${patients.length} ${patients.length === 1 ? 'ficha' : 'fichas'}</span>
        </header>
        <form class="search-form" id="search-form" style="width: 100%; background: #f8f9fa; padding: 0.75rem; border-radius: 4px; margin-bottom: 1rem;">
          <input class="text-input" id="patient-query" name="query" type="search" value="${escapeHtml(state.search)}" placeholder="Nombre o documento" autocomplete="off" style="width: 100%; padding: 0.6rem; font-size: 1rem; border: 1px solid #ddd; border-radius: 4px;">
          <button class="button button-secondary" style="margin-left: 0.5rem; padding: 0 1rem; font-size: 0.9rem;">Buscar</button>
        </form>
        <p class="list-caption" style="font-size: 0.75rem; color: #666; text-align: center; margin: 0.5rem 0 1rem 0;">${patients.length} ${patients.length === 1 ? 'ficha' : 'fichas'} encontradas</p>
        <ul class="patient-list" style="list-style: none; padding: 0; margin: 0; max-height: 500px; overflow-y: auto; font-size: 0.9rem;">
          ${patients.map((patient) => {
            const active = patient.id === selected?.id;
            const existing = findOpenEncounter(patient.id, state.encounters);
            const birthDate = patient.birthDate ? new Date(patient.birthDate) : null;
            const age = birthDate ? Math.floor((Date.now() - birthDate) / (365.25 * 24 * 60 * 60)) : '–';
            return `<li style="padding: 0.6rem 0.8rem; border-bottom: 1px solid #f0f0f0; display: flex; align-items: center; justify-content: space-between; font-size: 0.9rem; cursor: pointer;" data-patient-id="${patient.id}" tabindex="0">
              <span style="display: flex; align-items: center; gap: 0.5rem;">
                <span style="width: 28px; height: 28px; background: #e9ecef; color: #495057; font-size: 0.9rem; font-weight: bold; border-radius: 50%; display: flex; align-items: center; justify-content: center;">${escapeHtml(patient.name.charAt(0))}</span>
                <span>
                  <strong>${escapeHtml(patient.name)}</strong>
                  <br>
                  <small style="font-size: 0.7rem; color: #6c757d;">${age} años</small>
                </span>
              </span>
              ${existing ? `<span style="font-size: 0.75rem; color: #6c757d;">${existing.status === 'triage' ? 'En triaje' : 'En consulta'}</span>` : ''}
            </li>`;
          }).join('') || `<li style="padding: 0.6rem 0; text-align: center; color: #666; font-style: italic; font-size: 0.9rem;">No hay coincidencias para “${escapeHtml(state.search)}”.</li>`}
        </ul>
        <div style="text-align: center;">
          <button class="button button-primary" style="width: 100%;" data-action="new-patient">Crear una ficha nueva</button>
        </div>
      </section>
    </div>
        ${state.showPatientForm ? renderPatientForm() : selected ? renderPatientProfile(selected, openEncounter) : `
          <div class="empty-state detail-empty"><h2 id="patient-detail-title">Selecciona una ficha</h2><p>El resumen y las visitas previas aparecerán aquí.</p></div>`}
      </section>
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
  const canReadHistory = state.mode !== 'supabase' || state.profile?.app_role !== 'reception';
  const history = canReadHistory ? closedForPatient(patient.id) : [];
  return `
    <div class="detail-heading">
      <div><p class="eyebrow-text">${state.mode === 'supabase' ? 'Ficha de desarrollo' : 'Ficha de demostración'}</p><h2 id="patient-detail-title">${escapeHtml(patient.name)}</h2></div>
      <span class="status-pill status-neutral">Registrado</span>
    </div>
    <dl class="patient-facts">
      <div><dt>Documento</dt><dd class="id-value">${state.mode === 'supabase' ? '' : 'DNI demo · '}${escapeHtml(patient.document)}</dd></div>
      <div><dt>Fecha de nacimiento</dt><dd>${formatDate(`${patient.birthDate}T12:00:00`)}</dd></div>
      <div><dt>Sexo registrado</dt><dd>${escapeHtml(patient.sex || '—')}</dd></div>
      <div><dt>Teléfono</dt><dd>${escapeHtml(patient.phone || '—')}</dd></div>
    </dl>
    ${canReadHistory ? `<section class="history-section" aria-labelledby="history-title">
      <header class="subsection-heading"><h3 id="history-title">Historial de atención</h3><span>${history.length} ${history.length === 1 ? 'visita' : 'visitas'}</span></header>
      ${history.length ? `<ul class="history-list">${history.map((encounter) => `
        <li class="history-row">
          <span class="history-date">${formatDate(encounter.closedAt)}</span>
          <span class="history-copy"><strong>${escapeHtml(encounter.triage?.reason ?? 'Atención previa')}</strong><small>${escapeHtml(encounter.notes)}</small></span>
          <button class="text-button history-open" type="button" data-action="open-record" data-encounter-id="${encounter.id}">Ver</button>
        </li>`).join('')}</ul>` : `<p class="empty-inline">${state.mode === 'supabase' ? 'Sin atenciones previas registradas.' : 'Sin atenciones previas en esta demo.'}</p>`}
    </section>` : '<p class="empty-inline restricted-history">La historia clínica solo está disponible para personal clínico autorizado.</p>'}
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
    return `<li><button class="queue-row ${selected ? 'selected' : ''}" type="button" data-action="select-encounter" data-encounter-id="${encounter.id}" data-queue="${type}" aria-pressed="${selected}">
      <span class="patient-initial" aria-hidden="true">${escapeHtml(patient?.name.charAt(0) ?? '?')}</span>
      <span class="queue-row-copy"><strong>${escapeHtml(patient?.name ?? 'Ficha no disponible')}</strong><small>${type === 'triage' ? 'Llegó' : `Motivo: ${escapeHtml(encounter.triage?.reason)}`}</small></span>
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
  const queue = openByStatus('consultation');
  let selected = encounterById(state.selectedEncounterId);
  if (!selected || selected.status !== 'consultation') {
    selected = queue[0] ?? null;
    state.selectedEncounterId = selected?.id ?? null;
  }
  return `
    <div class="queue-layout consultation-layout">
      <section class="panel queue-panel" aria-labelledby="consultation-queue-title">
        <header class="panel-heading"><div><h2 id="consultation-queue-title">En espera de consulta</h2><p class="panel-subtitle">Triaje completado</p></div><span class="small-count">${queue.length}</span></header>
        ${renderEncounterList(queue, selected?.id, 'consultation')}
        ${state.mode !== 'supabase' || state.profile?.app_role === 'admin'
    ? '<button class="text-button queue-add" type="button" data-action="navigate" data-view="triage">Ver cola de triaje</button>'
    : ''}
      </section>
      <section class="panel work-panel" aria-labelledby="consultation-title">
        ${selected ? renderConsultationForm(selected) : `
          <div class="empty-state detail-empty">
            <h2 id="consultation-title">La cola de consulta está vacía</h2>
            <p>Al guardar un triaje, la atención aparecerá en esta cola.</p>
            ${state.mode !== 'supabase' || state.profile?.app_role === 'admin'
    ? '<button class="button button-secondary" type="button" data-action="navigate" data-view="triage">Ir a triaje</button>'
    : ''}
          </div>`}
      </section>
    </div>`;
}

function renderConsultationForm(encounter) {
  const patient = patientFor(encounter);
  const triage = encounter.triage ?? {};
  const history = closedForPatient(patient.id);
  return `
    <div class="work-heading">
      <div><p class="eyebrow-text">Atención en consulta</p><h2 id="consultation-title">${escapeHtml(patient?.name ?? 'Ficha')}</h2><p class="work-subtitle">${state.mode === 'supabase' ? 'Documento' : 'DNI demo'} · ${escapeHtml(patient?.document)} · Llegó ${formatDate(encounter.arrivedAt, { hour: '2-digit', minute: '2-digit' })}</p></div>
      <span class="status-pill status-positive">Triaje completo</span>
    </div>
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
    </section>
    <section class="consult-history" aria-labelledby="consult-history-title">
      <div class="subsection-heading">
        <h3 id="consult-history-title">Historia clínica previa</h3>
        <span>${history.length} ${history.length === 1 ? 'visita' : 'visitas'}</span>
      </div>
      <p class="history-guidance">Revisa las mediciones, notas y planes registrados en visitas anteriores.</p>
      ${renderClinicalHistory(history)}
      ${state.mode !== 'supabase' || state.profile?.app_role === 'admin'
    ? `<button class="text-button history-profile-link" type="button" data-action="view-patient" data-patient-id="${patient.id}">Abrir ficha e historial completo</button>`
    : ''}
    </section>
    <div class="safety-note safety-note-quiet" role="note"><strong>Registro profesional</strong><p>Documenta únicamente la evaluación y el plan que determine el personal. No se generan diagnósticos ni tratamientos automáticos.</p></div>
    ${renderEncounterDiagnosticSection(encounter)}
    <form class="stack-form consultation-form" id="consultation-form" data-encounter-id="${encounter.id}" novalidate>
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
      <button class="text-button" type="button" data-action="view-study" data-order-id="${escapeHtml(order.id)}">Ver</button>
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
      ${canOrderDiagnosticStudies() ? `
        <details class="study-order-disclosure">
          <summary>Solicitar estudio</summary>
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
              <textarea class="text-input" id="diagnostic-indication" name="indication" rows="2" maxlength="1000" required aria-describedby="diagnostic-indication-hint diagnostic-indication-error"></textarea>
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
            <div class="form-actions"><button class="button button-secondary" type="submit">Guardar solicitud</button></div>
          </form>
        </details>` : ''}
    </section>`;
}

function renderDiagnostics() {
  const filters = [
    { id: 'all', label: 'Todos', matches: () => true },
    { id: 'open', label: 'Pendientes', matches: (order) => ['ordered', 'collected', 'scheduled', 'in_progress'].includes(order.status) },
    { id: 'resulted', label: 'Resultados', matches: (order) => order.status === 'resulted' },
    { id: 'reviewed', label: 'Revisados', matches: (order) => order.status === 'reviewed' },
  ];
  const filter = filters.find((item) => item.id === state.diagnosticFilter) ?? filters[0];
  const allOrders = [...state.diagnosticOrders].sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
  const orders = allOrders.filter(filter.matches);
  let selected = orders.find((order) => order.id === state.selectedDiagnosticOrderId) ?? orders[0] ?? null;
  state.selectedDiagnosticOrderId = selected?.id ?? null;

  return `
    <div class="diagnostics-toolbar" role="group" aria-label="Filtrar estudios">
      ${filters.map((item) => {
        const count = allOrders.filter(item.matches).length;
        return `<button class="diagnostic-filter" type="button" data-action="filter-diagnostics" data-filter="${item.id}" aria-pressed="${state.diagnosticFilter === item.id}">
          <span>${item.label}</span><span class="diagnostic-filter-count">${count}</span>
        </button>`;
      }).join('')}
    </div>
    <div class="diagnostics-layout">
      <section class="panel diagnostics-list-panel" aria-labelledby="diagnostics-list-title">
        <header class="panel-heading">
          <div><h2 id="diagnostics-list-title">${filter.id === 'all' ? 'Solicitudes de estudio' : filter.label}</h2><p class="panel-subtitle">${orders.length} ${orders.length === 1 ? 'estudio' : 'estudios'} en esta vista</p></div>
        </header>
        ${orders.length ? `<ul class="diagnostics-list">${orders.map((order) => {
          const encounter = encounterById(order.encounterId);
          const patient = patientFor(encounter);
          const active = selected?.id === order.id;
          return `<li><button class="diagnostic-row ${active ? 'selected' : ''}" type="button" data-action="select-diagnostic-order" data-order-id="${escapeHtml(order.id)}" aria-pressed="${active}">
            <span class="diagnostic-row-copy">
              <strong>${escapeHtml(order.studyName)}</strong>
              <small>${escapeHtml(patient?.name ?? 'Ficha vinculada')} · ${diagnosticCategoryLabel(order.category)}</small>
              <small>${formatDate(order.orderedAt)} · ${order.priority === 'urgent' ? 'Prioritaria' : 'Habitual'}</small>
            </span>
            ${renderDiagnosticStatus(order)}
          </button></li>`;
        }).join('')}</ul>` : `<div class="empty-state queue-empty"><p>${state.diagnosticFilter === 'all' ? 'Aún no hay solicitudes. Los estudios se solicitan desde una consulta activa.' : 'No hay estudios en este estado.'}</p></div>`}
      </section>
      ${selected ? renderDiagnosticDetail(selected) : `
        <section class="panel empty-state detail-empty" aria-labelledby="diagnostic-detail-empty-title">
          <h2 id="diagnostic-detail-empty-title">Sin estudio seleccionado</h2>
          <p>Selecciona una solicitud para revisar su flujo y resultado.</p>
        </section>`}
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
          <p class="diagnostic-result-summary">${escapeHtml(order.resultSummary)}</p>
          <p class="diagnostic-result-details">${escapeHtml(order.resultDetails)}</p>
        </section>` : ''}
      ${canProcessDiagnosticStudies() && nextStatus ? `
        <div class="diagnostic-actions">
          <button class="button button-secondary" type="button" data-action="advance-diagnostic-order" data-order-id="${escapeHtml(order.id)}" data-next-status="${nextStatus}">${nextActionLabel}</button>
        </div>` : ''}
      ${canProcessDiagnosticStudies() && order.status === 'in_progress' ? `
        <form class="stack-form diagnostic-result-form" id="diagnostic-result-form" data-order-id="${escapeHtml(order.id)}" novalidate>
          <div class="field">
            <label for="diagnostic-result-summary">Resumen del resultado</label>
            <input class="text-input" id="diagnostic-result-summary" name="resultSummary" maxlength="240" required aria-describedby="diagnostic-result-summary-error">
            <span class="field-error" id="diagnostic-result-summary-error" data-error-for="resultSummary"></span>
          </div>
          <div class="field">
            <label for="diagnostic-result-details">${order.category === 'imaging' ? 'Informe radiológico' : 'Resultado del laboratorio'}</label>
            <textarea class="text-input" id="diagnostic-result-details" name="resultDetails" rows="4" maxlength="10000" required aria-describedby="diagnostic-result-details-hint diagnostic-result-details-error"></textarea>
            <span class="field-hint" id="diagnostic-result-details-hint">${order.category === 'imaging' ? 'Transcribe el informe validado por el profesional responsable.' : 'Registra parámetro, valor, unidad y rango de referencia indicado por el laboratorio.'} La aplicación no interpreta estos datos.</span>
            <span class="field-error" id="diagnostic-result-details-error" data-error-for="resultDetails"></span>
          </div>
          <p class="form-message" id="diagnostic-result-message" role="alert"></p>
          <div class="form-actions"><button class="button button-primary" type="submit">Registrar resultado</button></div>
        </form>` : ''}
      ${canReviewDiagnosticStudies() && order.status === 'resulted' ? `
        <div class="diagnostic-actions">
          <p>La revisión queda registrada como una acción del personal; no implica una interpretación automática.</p>
          <button class="button button-primary" type="button" data-action="review-diagnostic-order" data-order-id="${escapeHtml(order.id)}">Marcar como revisado</button>
        </div>` : ''}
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
  if (!state.patients.some((patient) => patient.id === state.selectedPatientId)) {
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
  state.menuOpen = false;
  if (!preserveToast) state.toast = '';
  if (view === 'triage') {
    const first = openByStatus('triage')[0];
    if (!encounterById(state.selectedEncounterId) || encounterById(state.selectedEncounterId)?.status !== 'triage') {
      state.selectedEncounterId = first?.id ?? null;
    }
  } else if (view === 'consultation') {
    const first = openByStatus('consultation')[0];
    if (!encounterById(state.selectedEncounterId) || encounterById(state.selectedEncounterId)?.status !== 'consultation') {
      state.selectedEncounterId = first?.id ?? null;
    }
  } else if (view === 'records') {
    if (encounterById(state.selectedRecordId)?.status !== 'closed') {
      state.selectedRecordId = state.encounters.find((encounter) => encounter.status === 'closed')?.id ?? null;
    }
  }
  renderShell();
  document.querySelector('h1')?.focus({ preventScroll: true });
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

  if (action === 'navigate') navigate(button.dataset.view);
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
  if (action === 'select-diagnostic-order') {
    state.selectedDiagnosticOrderId = button.dataset.orderId;
    renderShell();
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
    if (state.mode === 'supabase') {
      button.disabled = true;
      try {
        await repository.saveConsultation(encounter.id, fields);
        await refreshRemoteWorkspace();
        state.toast = 'Nota y plan guardados en Supabase.';
        renderShell();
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
  }
  if (action === 'view-patient') {
    state.selectedPatientId = button.dataset.patientId;
    state.showPatientForm = false;
    navigate('reception');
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

  if (form.id === 'search-form') {
    state.search = String(new FormData(form).get('query') ?? '').trim();
    renderShell();
    document.querySelector('#patient-query')?.focus();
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
    navigate('records', { preserveToast: true });
  }
});

root.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.menuOpen) {
    state.menuOpen = false;
    renderShell();
    document.querySelector('.menu-toggle')?.focus();
  }
});

root.addEventListener('input', (event) => {
  if (event.target.matches('#patient-document')) {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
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
