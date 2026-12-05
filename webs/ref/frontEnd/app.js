// ==========================================
// ÁRBITRO - PANTALLA MÍNIMA PARA MÓVIL
// Solo: TIEMPO · RESULTADO · PAUSA · ANOTAR EVENTO
// ==========================================

const API_BASE = '';
const $ = id => document.getElementById(id);
const HALF_SECONDS = 25 * 60;
const FULL_SECONDS = HALF_SECONDS * 2;

const loginScreen = $('loginScreen');
const matchScreen = $('matchScreen');
const claveAccesoInput = $('claveAccesoInput');
const loginError = $('loginError');
const startBtn = $('startBtn');
const tools = $('tools');
const timerDisplay = $('timerDisplay');
const minuteDisplay = $('minuteDisplay');
const localScore = $('localScore');
const visitanteScore = $('visitanteScore');
const pauseBtn = $('pauseBtn');
const eventBtn = $('eventBtn');
const eventSheet = $('eventSheet');
const eventSheetTitle = $('eventSheetTitle');
const eventBackBtn = $('eventBackBtn');
const teamGrid = $('teamGrid');
const typeGrid = $('typeGrid');
const sheetSubtitle = $('sheetSubtitle');
const playerGrid = $('playerGrid');
const penaltySheet = $('penaltySheet');
const penaltyTitle = $('penaltyTitle');
const penaltyBackBtn = $('penaltyBackBtn');
const penaltyBody = $('penaltyBody');
const confirmSheet = $('confirmSheet');
const confirmTitle = $('confirmTitle');
const confirmBackBtn = $('confirmBackBtn');
const confirmBody = $('confirmBody');
const matchStatus = $('matchStatus');
const halfWarning = $('halfWarning');
const toast = $('toast');

const TIPOS_EVENTO = [
  { codigo: 'GOL', etiqueta: '⚽ GOL' },
  { codigo: 'PENALTI', etiqueta: '🎯 PENALTI' },
  { codigo: 'AMARILLA', etiqueta: '🟨 AMARILLA' },
  { codigo: 'ROJA', etiqueta: '🟥 ROJA' }
];

let currentMatch = null;
let timerSeconds = 0;
let timerInterval = null;
let isTimerRunning = false;
let currentHalf = 1;
let warnedHalf = { 1: false, 2: false };
let selectedEquipo = null;
let selectedEquipoNombre = '';
let selectedTipo = null;
let penaltiEquipo = null;
let penaltiEquipoNombre = '';
let penaltiInfractor = null;
let penaltiInfractorNombre = '';
let confirmCallback = null;

// Clave con la que se abrió el partido. El servidor la valida en cada llamada
// para que un árbitro sustituido no pueda seguir controlando la pestaña antigua.
function refKey() {
  return localStorage.getItem('ref_clave') || '';
}

function refHeaders(extra = {}) {
  return { 'Content-Type': 'application/json', 'X-Ref-Key': refKey(), ...extra };
}

function cerrarSesionArbitro(mensaje) {
  localStorage.removeItem('ref_match');
  localStorage.removeItem('ref_clave');
  currentMatch = null;
  if (isTimerRunning) pauseTimer(false);
  closeEventSheet();
  matchScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  claveAccesoInput.value = '';
  loginError.textContent = mensaje || 'La clave del partido ha cambiado. Inicia sesión de nuevo.';
  loginError.classList.remove('hidden');
  showToast(mensaje || 'La clave del partido ha cambiado. Inicia sesión de nuevo.', true);
}

// Navegación interna del menú superpuesto y control del botón "atrás" del móvil.
let eventStep = 'team';       // team | type | player | assistQuestion | assistList | penalty
let penaltyStep = 'infractor'; // infractor | resultado
let sheetHistoryActive = false;
let suppressHistoryPop = false;

document.addEventListener('DOMContentLoaded', () => {
  $('loginBtn').addEventListener('click', handleLogin);
  claveAccesoInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleLogin();
  });
  startBtn.addEventListener('click', startMatch);
  pauseBtn.addEventListener('click', togglePause);
  eventBtn.addEventListener('click', openEventSheet);
  eventBackBtn.addEventListener('click', handleEventBack);
  penaltyBackBtn.addEventListener('click', handlePenaltyBack);
  confirmBackBtn.addEventListener('click', closeConfirm);
  $('closeEventBtn').addEventListener('click', closeEventSheet);
  $('closePenaltyBtn').addEventListener('click', handleEventBack);
  $('closeConfirmBtn').addEventListener('click', closeConfirm);
  window.addEventListener('popstate', handleHistoryPop);

  // Enlace de vuelta al hub, usando el mismo host (funciona también en el móvil).
  const homeLink = $('homeLink');
  if (homeLink) {
    const host = window.location.hostname || 'localhost';
    homeLink.href = `${window.location.protocol}//${host}:3000/index.html`;
  }

  const saved = localStorage.getItem('ref_match');
  const savedKey = localStorage.getItem('ref_clave');
  if (saved && savedKey) {
    try {
      currentMatch = JSON.parse(saved);
      initTimerFromMinute(currentMatch.minuto_actual);
      showMatchScreen();
    } catch {
      localStorage.removeItem('ref_match');
      localStorage.removeItem('ref_clave');
    }
  } else {
    localStorage.removeItem('ref_match');
    localStorage.removeItem('ref_clave');
  }

  setInterval(syncPartido, 10000);
});

// ==========================================
// ACCESO Y ESTADO
// ==========================================
async function handleLogin() {
  const claveAcceso = claveAccesoInput.value.trim();
  if (!claveAcceso) return;
  loginError.classList.add('hidden');

  try {
    const res = await fetch(`${API_BASE}/api/arbitro/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claveAcceso })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Clave no válida.');

    currentMatch = data.partido;
    localStorage.setItem('ref_match', JSON.stringify(currentMatch));
    localStorage.setItem('ref_clave', claveAcceso);
    initTimerFromMinute(currentMatch.minuto_actual);
    showMatchScreen();
    syncPartido();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove('hidden');
  }
}

function showMatchScreen() {
  if (!currentMatch) return;
  loginScreen.classList.add('hidden');
  matchScreen.classList.remove('hidden');
  renderEstado();
  updateScore();
  updateTimerDisplay();
}

function renderEstado() {
  if (!currentMatch) return;

  const estado = currentMatch.estado;
  const pendiente = estado === 'PENDIENTE';
  const pausadoAdmin = estado === 'PAUSADO';
  const terminado = estado === 'FINALIZADO' || estado === 'CANCELADO';

  if (terminado) {
    if (isTimerRunning) pauseTimer(false);
    closeEventSheet();
    hideHalfWarning();
  }

  startBtn.classList.toggle('hidden', !pendiente);
  tools.classList.toggle('hidden', pendiente);
  eventBtn.disabled = terminado || pausadoAdmin;
  pauseBtn.disabled = terminado || pausadoAdmin;

  matchStatus.classList.add('hidden');
  matchStatus.classList.remove('pausado', 'finalizado', 'cancelado');

  if (pausadoAdmin) {
    matchStatus.textContent = '⏸ PARTIDO PAUSADO POR EL ADMINISTRADOR';
    matchStatus.classList.add('pausado');
    matchStatus.classList.remove('hidden');
  } else if (estado === 'FINALIZADO') {
    matchStatus.textContent = '✅ PARTIDO FINALIZADO · Estadísticas guardadas';
    matchStatus.classList.add('finalizado');
    matchStatus.classList.remove('hidden');
  } else if (estado === 'CANCELADO') {
    matchStatus.textContent = '🚫 PARTIDO CANCELADO · No cuenta para la clasificación';
    matchStatus.classList.add('cancelado');
    matchStatus.classList.remove('hidden');
  }

  updateTimerDisplay();
}

function updateScore() {
  localScore.textContent = currentMatch?.goles_local ?? 0;
  visitanteScore.textContent = currentMatch?.goles_visitante ?? 0;
}

async function syncPartido() {
  if (!currentMatch) return;
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/eventos`, {
      headers: refHeaders()
    });
    if (res.status === 401) {
      const d = await res.json().catch(() => ({}));
      cerrarSesionArbitro(d.error);
      return;
    }
    if (!res.ok) return;
    const data = await res.json();
    if (!data.partido) return;

    const estadoAnterior = currentMatch.estado;
    currentMatch = { ...currentMatch, ...data.partido };
    localStorage.setItem('ref_match', JSON.stringify(currentMatch));
    updateScore();

    const estadoNuevo = data.partido.estado;

    if (estadoNuevo === 'PAUSADO') {
      if (isTimerRunning) pauseTimer(false);
      closeEventSheet();
      hideHalfWarning();
      renderEstado();
      if (estadoAnterior !== 'PAUSADO') {
        showToast('⏸ Partido pausado por el administrador');
      }
      return;
    }

    if (estadoNuevo === 'FINALIZADO' || estadoNuevo === 'CANCELADO') {
      if (isTimerRunning) pauseTimer(false);
      closeEventSheet();
      hideHalfWarning();
      renderEstado();
      if (estadoAnterior !== estadoNuevo) {
        showToast(estadoNuevo === 'FINALIZADO'
          ? '✅ El administrador ha finalizado el partido'
          : '🚫 El administrador ha cancelado el partido');
      }
      return;
    }

    renderEstado();

    // Mantiene el minuto del admin actualizado aunque el árbitro no haya pulsado pausa.
    if (isTimerRunning) persistMinute();
  } catch (e) {}
}

async function startMatch() {
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/iniciar`, {
      method: 'POST',
      headers: refHeaders(),
      body: '{}'
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      cerrarSesionArbitro(data.error);
      return;
    }
    if (!res.ok) throw new Error(data.error || 'No se pudo iniciar.');

    currentMatch = { ...currentMatch, ...data.partido };
    localStorage.setItem('ref_match', JSON.stringify(currentMatch));
    renderEstado();
    updateScore();
    startTimer();
    showToast('Partido iniciado');
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==========================================
// TIEMPO
// ==========================================
function togglePause() {
  if (isTimerRunning) pauseTimer(true);
  else startTimer();
}

function initTimerFromMinute(minuto) {
  const m = Number(minuto);
  if (!Number.isFinite(m) || m < 1) {
    timerSeconds = 0;
    currentHalf = 1;
  } else if (m >= 26) {
    currentHalf = 2;
    timerSeconds = HALF_SECONDS + Math.min(HALF_SECONDS, (m - 26) * 60);
  } else {
    currentHalf = 1;
    timerSeconds = Math.min(HALF_SECONDS, (m - 1) * 60);
  }
  warnedHalf = {
    1: currentHalf === 1 && m > 23,
    2: currentHalf === 2 && m > 48
  };
  hideHalfWarning();
}

function startTimer() {
  if (isTimerRunning || !currentMatch) return;
  if (['FINALIZADO', 'CANCELADO', 'PAUSADO', 'PENDIENTE'].includes(currentMatch.estado)) return;
  if (timerSeconds >= FULL_SECONDS) {
    showToast('El partido ya ha llegado al final. El administrador debe finalizarlo o cancelarlo.', true);
    return;
  }

  // Al continuar tras el descanso se empieza la segunda parte.
  if (currentHalf === 1 && timerSeconds >= HALF_SECONDS) {
    currentHalf = 2;
    hideHalfWarning();
    updateTimerDisplay();
    showToast('▶ Segunda parte');
  }

  isTimerRunning = true;
  pauseBtn.textContent = 'PAUSAR';
  pauseBtn.classList.remove('is-paused');
  timerInterval = setInterval(() => {
    timerSeconds++;
    updateTimerDisplay();
    checkHalfState();
  }, 1000);
}

function pauseTimer(persistir) {
  if (!isTimerRunning) return;
  isTimerRunning = false;
  clearInterval(timerInterval);
  timerInterval = null;
  pauseBtn.textContent = 'CONTINUAR';
  pauseBtn.classList.add('is-paused');
  if (persistir) persistMinute();
}

async function persistMinute() {
  if (!currentMatch) return;
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/minuto`, {
      method: 'POST',
      headers: refHeaders(),
      body: JSON.stringify({ minuto: getCurrentMatchMinute() })
    });
    if (res.status === 401) {
      const d = await res.json().catch(() => ({}));
      cerrarSesionArbitro(d.error);
    }
  } catch (e) {}
}

function getHalfElapsedSeconds() {
  if (currentHalf === 1) return Math.min(timerSeconds, HALF_SECONDS);
  return Math.min(Math.max(0, timerSeconds - HALF_SECONDS), HALF_SECONDS);
}

function getHalfMinute() {
  return Math.min(25, Math.floor(getHalfElapsedSeconds() / 60) + 1);
}

function getCurrentMatchMinute() {
  if (currentHalf === 1) return getHalfMinute();
  return Math.min(50, 26 + getHalfMinute() - 1);
}

function checkHalfState() {
  if (currentHalf === 1 && getHalfElapsedSeconds() >= HALF_SECONDS) {
    hideHalfWarning();
    pauseTimer(true);
    showToast('⏹ Fin de la 1ª parte. Pulsa CONTINUAR para jugar la 2ª.');
    return;
  }

  if (currentHalf === 2 && getHalfElapsedSeconds() >= HALF_SECONDS) {
    hideHalfWarning();
    pauseTimer(true);
    showToast('⏹ Fin del partido. El administrador puede finalizarlo o cancelarlo.');
    return;
  }

  if (!warnedHalf[currentHalf] && getHalfMinute() >= 23) {
    warnedHalf[currentHalf] = true;
    const parte = currentHalf === 1 ? '1ª parte' : '2ª parte';
    showHalfWarning(`⏳ Minuto 23 de la ${parte} · quedan 2 minutos. El tiempo sigue corriendo.`);
  }
}

function showHalfWarning(texto) {
  halfWarning.textContent = texto;
  halfWarning.classList.remove('hidden');
}

function hideHalfWarning() {
  halfWarning.classList.add('hidden');
}

function updateTimerDisplay() {
  const elapsed = getHalfElapsedSeconds();
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  timerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  minuteDisplay.textContent = `${currentHalf}ª · ${getHalfMinute()}'`;
}

// ==========================================
// ANOTAR EVENTO: EQUIPO -> TIPO -> JUGADOR
// Menú superpuesto con navegación atrás.
// ==========================================
function anySheetOpen() {
  return !eventSheet.classList.contains('hidden') ||
         !penaltySheet.classList.contains('hidden') ||
         !confirmSheet.classList.contains('hidden');
}

function ensureSheetHistory() {
  if (sheetHistoryActive) return;
  try {
    history.pushState({ refSheet: true }, '');
    sheetHistoryActive = true;
  } catch (e) {}
}

function releaseSheetHistory() {
  if (!sheetHistoryActive) return;
  sheetHistoryActive = false;
  suppressHistoryPop = true;
  try {
    history.back();
  } catch (e) {
    suppressHistoryPop = false;
  }
}

function handleHistoryPop() {
  if (suppressHistoryPop) {
    suppressHistoryPop = false;
    return;
  }
  sheetHistoryActive = false;
  if (anySheetOpen()) forceCloseSheets();
}

function forceCloseSheets() {
  penaltySheet.classList.add('hidden');
  confirmSheet.classList.add('hidden');
  eventSheet.classList.add('hidden');
  confirmCallback = null;
  eventStep = 'team';
  penaltyStep = 'infractor';
}

function openEventSheet() {
  if (!currentMatch || ['FINALIZADO', 'CANCELADO', 'PAUSADO'].includes(currentMatch.estado)) return;

  // El tiempo se para al abrir el menú de eventos.
  pauseTimer(true);
  hideHalfWarning();

  closePenaltySheet();
  closeConfirm();
  showTeamStep();
  eventSheet.classList.remove('hidden');
  ensureSheetHistory();
}

function closeEventSheet() {
  closePenaltySheet();
  closeConfirm();
  eventSheet.classList.add('hidden');
  eventStep = 'team';
  releaseSheetHistory();
}

function closePenaltySheet() {
  penaltySheet.classList.add('hidden');
  penaltyStep = 'infractor';
}

function showTeamStep() {
  eventStep = 'team';
  selectedEquipo = null;
  selectedEquipoNombre = '';
  selectedTipo = null;
  eventSheetTitle.textContent = '¿QUÉ EQUIPO?';
  teamGrid.classList.remove('hidden');
  typeGrid.classList.add('hidden');
  typeGrid.innerHTML = '';
  sheetSubtitle.classList.add('hidden');
  playerGrid.innerHTML = '<div class="empty">Elige primero el equipo que anota el evento</div>';
  renderEquipos();
}

function showTypeStep() {
  eventStep = 'type';
  selectedTipo = null;
  eventSheetTitle.textContent = '¿QUÉ EVENTO?';
  sheetSubtitle.classList.add('hidden');
  playerGrid.innerHTML = '<div class="empty">Elige el tipo de evento</div>';
  renderTipos();
}

function showPlayerStep() {
  eventStep = 'player';
  eventSheetTitle.textContent = selectedTipo === 'GOL' ? 'GOL' : 'JUGADOR';
  sheetSubtitle.textContent = `JUGADOR DE ${selectedEquipoNombre}`;
  sheetSubtitle.classList.remove('hidden');
  loadJugadores();
}

function handleEventBack() {
  // Si hay un aviso encima, primero se cierra ese aviso.
  if (!confirmSheet.classList.contains('hidden')) {
    closeConfirm();
    return;
  }
  // Si el menú de penalti está encima, retrocede dentro de él.
  if (!penaltySheet.classList.contains('hidden')) {
    handlePenaltyBack();
    return;
  }

  switch (eventStep) {
    case 'assistList':
    case 'assistQuestion':
      showPlayerStep();
      return;
    case 'player':
      showTypeStep();
      return;
    case 'type':
      showTeamStep();
      return;
    case 'penalty':
      closePenaltySheet();
      showTypeStep();
      return;
    default:
      closeEventSheet();
  }
}

function renderEquipos() {
  if (!currentMatch) return;

  const equipos = [
    { id: currentMatch.id_local, nombre: currentMatch.local_nombre || 'LOCAL' },
    { id: currentMatch.id_visitante, nombre: currentMatch.visitante_nombre || 'VISITANTE' }
  ];

  teamGrid.innerHTML = equipos.map(e => `
    <button type="button" data-equipo="${e.id}">${escapeHtml(e.nombre)}</button>
  `).join('');

  teamGrid.querySelectorAll('[data-equipo]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedEquipo = Number(btn.dataset.equipo);
      selectedEquipoNombre = btn.textContent.trim();
      selectedTipo = null;

      teamGrid.querySelectorAll('button').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      showTypeStep();
    });
  });
}

function renderTipos() {
  typeGrid.classList.remove('hidden');
  typeGrid.innerHTML = TIPOS_EVENTO.map(t => `
    <button type="button" data-tipo="${t.codigo}">${t.etiqueta}</button>
  `).join('');

  typeGrid.querySelectorAll('[data-tipo]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!selectedEquipo) {
        showToast('Elige primero el equipo', true);
        return;
      }

      selectedTipo = btn.dataset.tipo;
      typeGrid.querySelectorAll('button').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      if (selectedTipo === 'PENALTI') {
        eventStep = 'penalty';
        eventSheetTitle.textContent = 'PENALTI · INFRACTOR';
        sheetSubtitle.textContent = 'JUGADOR DEL EQUIPO CONTRARIO QUE LO COMETIÓ';
        sheetSubtitle.classList.remove('hidden');
        playerGrid.innerHTML = '';
        openPenaltySheet();
      } else {
        showPlayerStep();
      }
    });
  });
}

async function loadJugadores() {
  const equipo = selectedEquipo;
  if (!equipo) {
    playerGrid.innerHTML = '<div class="empty">Elige primero el equipo.</div>';
    return;
  }

  playerGrid.innerHTML = '<div class="empty">Cargando jugadores...</div>';
  try {
    const alineaciones = await obtenerAlineaciones();
    const jugadores = alineaciones.filter(a => Number(a.id_equipo) === Number(equipo));

    if (jugadores.length === 0) {
      playerGrid.innerHTML = '<div class="empty">No hay jugadores de este equipo convocados.</div>';
      return;
    }

    playerGrid.innerHTML = jugadores.map(a => `
      <button type="button" data-id="${a.id_alineacion}" data-nombre="${escapeHtml(a.nombre_jugador || 'Jugador')}">
        ${escapeHtml(a.nombre_jugador || 'Jugador')}
      </button>
    `).join('');

    playerGrid.querySelectorAll('[data-id]').forEach(btn => {
      btn.addEventListener('click', () => seleccionarJugadorEvento({
        id: Number(btn.dataset.id),
        nombre: btn.dataset.nombre
      }));
    });
  } catch (err) {
    playerGrid.innerHTML = '<div class="empty">No se pudieron cargar los jugadores.</div>';
  }
}

function seleccionarJugadorEvento(jugador) {
  if (selectedTipo === 'GOL') {
    eventStep = 'assistQuestion';
    renderPreguntaAsistencia(jugador);
    return;
  }
  anotarEvento(jugador.id, jugador.nombre);
}

// ==========================================
// GOL: PREGUNTAR SI HAY ASISTENCIA
// ==========================================
function renderPreguntaAsistencia(jugador) {
  eventStep = 'assistQuestion';
  eventSheetTitle.textContent = 'GOL';
  sheetSubtitle.textContent = '¿HAY ASISTENCIA?';

  playerGrid.innerHTML = `
    <div class="summary" style="grid-column:1/-1;margin:0 0 4px;">
      Gol de <strong>${escapeHtml(jugador.nombre)}</strong><br>
      ¿Quieres anotar también quién dio la asistencia?
    </div>
    <button type="button" class="result-btn no-go" id="sinAsistenciaBtn">NO</button>
    <button type="button" class="result-btn go" id="conAsistenciaBtn">SÍ</button>
  `;

  $('sinAsistenciaBtn').addEventListener('click', () => anotarEvento(jugador.id, jugador.nombre));
  $('conAsistenciaBtn').addEventListener('click', () => loadAsistentes(jugador));
}

async function loadAsistentes(jugador) {
  const equipo = selectedEquipo;
  eventStep = 'assistList';
  eventSheetTitle.textContent = 'ASISTENCIA';
  sheetSubtitle.textContent = `¿QUIÉN DIO LA ASISTENCIA? · ${selectedEquipoNombre}`;
  playerGrid.innerHTML = '<div class="empty">Cargando jugadores...</div>';

  try {
    const alineaciones = await obtenerAlineaciones();
    const asistentes = alineaciones.filter(a =>
      Number(a.id_equipo) === Number(equipo) &&
      Number(a.id_alineacion) !== Number(jugador.id)
    );

    if (asistentes.length === 0) {
      playerGrid.innerHTML = `
        <div class="empty" style="grid-column:1/-1">No hay otro jugador de este equipo para asignar la asistencia.</div>
        <button type="button" class="result-btn no-go" style="grid-column:1/-1" id="sinAsistenciaBtn2">REGISTRAR GOL SIN ASISTENCIA</button>
      `;
      $('sinAsistenciaBtn2').addEventListener('click', () => anotarEvento(jugador.id, jugador.nombre));
      return;
    }

    playerGrid.innerHTML = asistentes.map(a => `
      <button type="button" data-asistencia="${a.id_alineacion}" data-nombre="${escapeHtml(a.nombre_jugador || 'Jugador')}">
        ${escapeHtml(a.nombre_jugador || 'Jugador')}
      </button>
    `).join('');

    playerGrid.querySelectorAll('[data-asistencia]').forEach(btn => {
      btn.addEventListener('click', () => {
        anotarEvento(jugador.id, jugador.nombre, false, Number(btn.dataset.asistencia), btn.dataset.nombre);
      });
    });
  } catch (err) {
    playerGrid.innerHTML = '<div class="empty">No se pudieron cargar los jugadores.</div>';
  }
}

// ==========================================
// PENALTI: EQUIPO A FAVOR -> INFRACTOR CONTRARIO -> GOL/NO GOL
// ==========================================
function openPenaltySheet() {
  if (!currentMatch || !selectedEquipo) return;

  penaltiEquipo = selectedEquipo;
  penaltiEquipoNombre = selectedEquipoNombre;
  penaltiInfractor = null;
  penaltiInfractorNombre = '';
  penaltyStep = 'infractor';
  penaltySheet.classList.remove('hidden');
  renderPenaltiInfractores();
}

function getEquipoRival(idEquipo) {
  if (Number(idEquipo) === Number(currentMatch.id_local)) {
    return {
      id: currentMatch.id_visitante,
      nombre: currentMatch.visitante_nombre || 'VISITANTE'
    };
  }
  return {
    id: currentMatch.id_local,
    nombre: currentMatch.local_nombre || 'LOCAL'
  };
}

async function renderPenaltiInfractores() {
  const rival = getEquipoRival(penaltiEquipo);
  penaltyStep = 'infractor';
  penaltyTitle.textContent = 'PENALTI · INFRACTOR';
  penaltyBody.innerHTML = `
    <div class="summary">Penalti a favor de <strong>${escapeHtml(penaltiEquipoNombre)}</strong></div>
    <div class="step-title">JUGADOR DE ${escapeHtml(rival.nombre)} QUE LO COMETIÓ</div>
    <div id="penaltyPlayers" class="player-grid"><div class="empty">Cargando jugadores...</div></div>
  `;
  const grid = $('penaltyPlayers');

  try {
    const alineaciones = await obtenerAlineaciones();
    const jugadores = alineaciones.filter(a => Number(a.id_equipo) === Number(rival.id));

    if (jugadores.length === 0) {
      grid.innerHTML = '<div class="empty">No hay jugadores del equipo contrario convocados.</div>';
      return;
    }

    grid.innerHTML = jugadores.map(a => `
      <button type="button" data-infractor="${a.id_alineacion}" data-nombre="${escapeHtml(a.nombre_jugador || 'Jugador')}">
        ${escapeHtml(a.nombre_jugador || 'Jugador')}
      </button>
    `).join('');

    grid.querySelectorAll('[data-infractor]').forEach(btn => {
      btn.addEventListener('click', () => {
        penaltiInfractor = Number(btn.dataset.infractor);
        penaltiInfractorNombre = btn.dataset.nombre;
        renderPenaltiResultado();
      });
    });
  } catch (err) {
    grid.innerHTML = '<div class="empty">No se pudieron cargar los jugadores.</div>';
  }
}

function renderPenaltiResultado() {
  const rival = getEquipoRival(penaltiEquipo);
  penaltyStep = 'resultado';
  penaltyTitle.textContent = 'PENALTI · RESULTADO';
  penaltyBody.innerHTML = `
    <div class="summary">
      Penalti a favor de <strong>${escapeHtml(penaltiEquipoNombre)}</strong><br>
      Cometido por <strong>${escapeHtml(penaltiInfractorNombre)}</strong> (${escapeHtml(rival.nombre)})
    </div>
    <div class="type-grid">
      <button type="button" class="result-btn go" data-resultado="PENALTI">⚽ GOL</button>
      <button type="button" class="result-btn no-go" data-resultado="PENALTI_NO_GOL">🚫 NO GOL</button>
    </div>
  `;

  penaltyBody.querySelectorAll('[data-resultado]').forEach(btn => {
    btn.addEventListener('click', () => anotarPenalti(btn.dataset.resultado));
  });
}

function handlePenaltyBack() {
  if (penaltyStep === 'resultado') {
    renderPenaltiInfractores();
    return;
  }
  // Desde el listado de infractores, atrás vuelve al tipo de evento.
  closePenaltySheet();
  showTypeStep();
}

async function anotarPenalti(tipoFinal) {
  const body = {
    idPartido: currentMatch.id_partido,
    idEquipo: penaltiEquipo,
    idAlineacion: penaltiInfractor,
    tipo: tipoFinal,
    minuto: getCurrentMatchMinute()
  };

  try {
    const res = await fetch(`${API_BASE}/api/arbitro/evento`, {
      method: 'POST',
      headers: refHeaders(),
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      cerrarSesionArbitro(data.error);
      return;
    }
    if (!res.ok) throw new Error(data.error || 'No se pudo anotar el penalti.');

    if (data.partido) {
      currentMatch = { ...currentMatch, ...data.partido };
      localStorage.setItem('ref_match', JSON.stringify(currentMatch));
      updateScore();
    }

    closeEventSheet();
    showToast(tipoFinal === 'PENALTI' ? 'Penalti anotado' : 'Penalti no anotado guardado');
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==========================================
// GUARDAR EVENTO
// ==========================================
async function anotarEvento(destino, nombreJugador, confirmarSegundaAmarilla = false, idAsistencia = null, nombreAsistencia = '') {
  const tipoEvento = selectedTipo;
  const equipoEvento = selectedEquipo;
  if (!tipoEvento || !equipoEvento) {
    showToast('Elige primero el equipo y el tipo de evento', true);
    return;
  }

  const minuto = getCurrentMatchMinute();
  const body = {
    idPartido: currentMatch.id_partido,
    idEquipo: equipoEvento,
    idAlineacion: destino,
    tipo: tipoEvento,
    minuto
  };
  if (confirmarSegundaAmarilla) body.confirmarSegundaAmarilla = true;
  if (idAsistencia) body.idAlineacionAsistencia = idAsistencia;

  try {
    const res = await fetch(`${API_BASE}/api/arbitro/evento`, {
      method: 'POST',
      headers: refHeaders(),
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      cerrarSesionArbitro(data.error);
      return;
    }
    if (!res.ok) {
      if (res.status === 409 && data.segundaAmarilla) {
        openConfirmSegundaAmarilla(nombreJugador, () => {
          anotarEvento(destino, nombreJugador, true, idAsistencia, nombreAsistencia);
        });
        return;
      }
      throw new Error(data.error || 'No se pudo anotar.');
    }

    if (data.partido) {
      currentMatch = { ...currentMatch, ...data.partido };
      localStorage.setItem('ref_match', JSON.stringify(currentMatch));
      updateScore();
    }

    closeEventSheet();

    if (tipoEvento === 'GOL' && idAsistencia) {
      showToast(`Gol de ${nombreJugador} y asistencia de ${nombreAsistencia}`);
    } else if (tipoEvento === 'GOL') {
      showToast(`Gol de ${nombreJugador} anotado`);
    } else if (confirmarSegundaAmarilla) {
      showToast('Segunda amarilla anotada');
    } else {
      showToast('Evento anotado');
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==========================================
// AVISO DE SEGUNDA AMARILLA
// ==========================================
function openConfirmSegundaAmarilla(nombreJugador, onConfirm) {
  confirmTitle.textContent = '⚠️ SEGUNDA AMARILLA';
  confirmBody.innerHTML = `
    <div class="summary">
      <strong>${escapeHtml(nombreJugador || 'Este jugador')}</strong> ya tiene una tarjeta amarilla en este partido.<br><br>
      Si continúas se registrará la <strong>segunda amarilla</strong>.
    </div>
    <div class="type-grid">
      <button type="button" class="result-btn no-go" id="cancelarSegundaAmarilla">CANCELAR</button>
      <button type="button" class="result-btn go" id="confirmarSegundaAmarilla">SÍ, SACAR AMARILLA</button>
    </div>
  `;
  confirmCallback = onConfirm;
  confirmSheet.classList.remove('hidden');

  $('cancelarSegundaAmarilla').addEventListener('click', () => {
    closeConfirm();
    showToast('Segunda amarilla cancelada');
  });

  $('confirmarSegundaAmarilla').addEventListener('click', () => {
    const callback = confirmCallback;
    closeConfirm();
    if (callback) callback();
  });
}

function closeConfirm() {
  confirmSheet.classList.add('hidden');
  confirmCallback = null;
}

// ==========================================
// ALINEACIONES
// ==========================================
async function obtenerAlineaciones() {
  let res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/alineaciones`, {
    headers: refHeaders()
  });
  if (res.status === 401) {
    const d = await res.json().catch(() => ({}));
    cerrarSesionArbitro(d.error);
    return [];
  }
  let alineaciones = res.ok ? await res.json() : [];

  if (alineaciones.length === 0) {
    const resDefault = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/alineacion/default`, {
      method: 'POST',
      headers: refHeaders(),
      body: '{}'
    });
    if (resDefault.status === 401) {
      const d = await resDefault.json().catch(() => ({}));
      cerrarSesionArbitro(d.error);
      return [];
    }
    res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/alineaciones`, {
      headers: refHeaders()
    });
    if (res.status === 401) {
      const d = await res.json().catch(() => ({}));
      cerrarSesionArbitro(d.error);
      return [];
    }
    alineaciones = res.ok ? await res.json() : [];
  }

  return alineaciones;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[c]);
}

function showToast(msg, esError = false) {
  toast.textContent = msg;
  toast.className = `toast${esError ? ' error' : ''}`;
  setTimeout(() => toast.classList.add('hidden'), 2500);
}
