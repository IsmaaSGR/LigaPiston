// ==========================================
// Webapp Árbitro - Cliente FrontEnd
// ==========================================

const API_BASE = ''; // Relativo al mismo servidor

let currentMatch = null;
let allLineups = [];
let activeTeamId = null;

// Variables de cronómetro
let timerSeconds = 0;
let timerInterval = null;
let isTimerRunning = false;

// Elementos DOM
const loginScreen = document.getElementById('loginScreen');
const matchScreen = document.getElementById('matchScreen');
const loginForm = document.getElementById('loginForm');
const claveAccesoInput = document.getElementById('claveAccesoInput');
const loginError = document.getElementById('loginError');
const logoutBtn = document.getElementById('logoutBtn');

const matchStatusBadge = document.getElementById('matchStatusBadge');
const localTeamName = document.getElementById('localTeamName');
const visitanteTeamName = document.getElementById('visitanteTeamName');
const localScore = document.getElementById('localScore');
const visitanteScore = document.getElementById('visitanteScore');

const timerDisplay = document.getElementById('timerDisplay');
const currentMinuteSpan = document.getElementById('currentMinute');
const startTimerBtn = document.getElementById('startTimerBtn');
const pauseTimerBtn = document.getElementById('pauseTimerBtn');
const resetTimerBtn = document.getElementById('resetTimerBtn');
const minutePlusBtn = document.getElementById('minutePlusBtn');
const minuteMinusBtn = document.getElementById('minuteMinusBtn');

const tabLocalBtn = document.getElementById('tabLocalBtn');
const tabVisitanteBtn = document.getElementById('tabVisitanteBtn');
const lineupList = document.getElementById('lineupList');

const eventsList = document.getElementById('eventsList');
const eventsCount = document.getElementById('eventsCount');
const finishMatchBtn = document.getElementById('finishMatchBtn');
const toast = document.getElementById('toast');

const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;

// ==========================================
// INICIALIZACIÓN
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();

  // Comprobar si hay sesión previa en localStorage
  const savedMatch = localStorage.getItem('ref_match');
  if (savedMatch) {
    try {
      currentMatch = JSON.parse(savedMatch);
      showMatchScreen();
    } catch (e) {
      localStorage.removeItem('ref_match');
    }
  }
});

function setupEventListeners() {
  // Login
  loginForm.addEventListener('submit', handleLogin);

  // Logout
  logoutBtn.addEventListener('click', handleLogout);

  // Cronómetro
  startTimerBtn.addEventListener('click', startTimer);
  pauseTimerBtn.addEventListener('click', pauseTimer);
  resetTimerBtn.addEventListener('click', resetTimer);
  minutePlusBtn.addEventListener('click', () => adjustMinutes(1));
  minuteMinusBtn.addEventListener('click', () => adjustMinutes(-1));

  // Pestañas
  tabLocalBtn.addEventListener('click', () => switchTeamTab('local'));
  tabVisitanteBtn.addEventListener('click', () => switchTeamTab('visitante'));

  // Finalizar Partido
  finishMatchBtn.addEventListener('click', handleFinishMatch);
}

// ==========================================
// LOGIN & AUTENTICACIÓN
// ==========================================
async function handleLogin(e) {
  e.preventDefault();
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
    if (!res.ok) throw new Error(data.error || 'Acceso denegado');

    currentMatch = data.partido;
    localStorage.setItem('ref_match', JSON.stringify(currentMatch));
    
    showMatchScreen();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove('hidden');
  }
}

function handleLogout() {
  if (confirm('¿Cerrar sesión como árbitro?')) {
    pauseTimer();
    localStorage.removeItem('ref_match');
    currentMatch = null;
    loginScreen.classList.remove('hidden');
    matchScreen.classList.add('hidden');
    claveAccesoInput.value = '';
  }
}

function showMatchScreen() {
  loginScreen.classList.add('hidden');
  matchScreen.classList.remove('hidden');

  // Rellenar datos
  localTeamName.textContent = currentMatch.local_nombre;
  visitanteTeamName.textContent = currentMatch.visitante_nombre;
  tabLocalBtn.textContent = currentMatch.local_nombre;
  tabVisitanteBtn.textContent = currentMatch.visitante_nombre;
  
  updateScoreboard(currentMatch.goles_local, currentMatch.goles_visitante, currentMatch.estado);

  // Reanudar el minuto exacto donde se quedó el partido
  if (currentMatch.minuto_actual && currentMatch.minuto_actual > 1) {
    timerSeconds = (currentMatch.minuto_actual - 1) * 60;
    updateTimerDisplay();
  }

  // Por defecto ver local
  switchTeamTab('local');

  // Cargar convocados y eventos
  loadLineups();
  loadEvents();

  // Polling cada 5s para sincronizar estado si el admin pausa o cambia algo
  if (!window.matchSyncInterval) {
    window.matchSyncInterval = setInterval(syncMatchStatus, 5000);
  }
}

async function syncMatchStatus() {
  if (!currentMatch) return;
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/eventos`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.partido) {
      currentMatch.estado = data.partido.estado;
      updateScoreboard(data.partido.goles_local, data.partido.goles_visitante, data.partido.estado);
      if (data.partido.estado === 'PAUSADO' && isTimerRunning) {
        pauseTimer();
        showToast('⏸ El arbitraje ha sido pausado por el administrador.', 'error');
      }
    }
  } catch (e) {}
}

function updateScoreboard(local, visitante, estado) {
  localScore.textContent = local ?? 0;
  visitanteScore.textContent = visitante ?? 0;
  
  matchStatusBadge.textContent = estado;
  matchStatusBadge.className = 'status-badge ' + (estado.toLowerCase());
}

// ==========================================
// CONVOCADOS / ALINEACIONES
// ==========================================
async function loadLineups() {
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/alineaciones`);
    if (!res.ok) throw new Error('No se pudieron obtener las alineaciones.');

    allLineups = await res.json();
    renderLineup();
  } catch (err) {
    lineupList.innerHTML = `<div class="empty-events">${err.message}</div>`;
  }
}

function switchTeamTab(team) {
  if (team === 'local') {
    activeTeamId = currentMatch.id_local;
    tabLocalBtn.classList.add('active');
    tabVisitanteBtn.classList.remove('active');
  } else {
    activeTeamId = currentMatch.id_visitante;
    tabVisitanteBtn.classList.add('active');
    tabLocalBtn.classList.remove('active');
  }
  renderLineup();
}

function renderLineup() {
  lineupList.innerHTML = '';
  const filtered = allLineups.filter(a => a.id_equipo === activeTeamId);

  if (filtered.length === 0) {
    lineupList.innerHTML = '<div class="empty-events">No hay jugadores convocados registrados para este equipo.</div>';
    return;
  }

  filtered.forEach(player => {
    const item = document.createElement('div');
    item.className = 'lineup-item';

    const infoRow = document.createElement('div');
    infoRow.className = 'player-info-row';

    const avatar = document.createElement('img');
    avatar.className = 'player-avatar-small';
    avatar.src = player.foto_url || DEFAULT_AVATAR;
    avatar.onerror = () => { avatar.src = DEFAULT_AVATAR; };

    const details = document.createElement('div');
    details.className = 'player-details';

    const name = document.createElement('div');
    name.className = 'player-name-ref';
    name.textContent = player.nombre_jugador;

    const tag = document.createElement('div');
    tag.className = 'player-tag';
    tag.textContent = player.tipo_convocado || 'JUGADOR';

    details.appendChild(name);
    details.appendChild(tag);

    infoRow.appendChild(avatar);
    infoRow.appendChild(details);

    // Botones de acción rápida: Gol, Asistencia, Amarilla, Roja
    const actionsRow = document.createElement('div');
    actionsRow.className = 'action-buttons-row';

    actionsRow.appendChild(createEventBtn('⚽ Gol', 'btn-gol', player.id_alineacion, 'GOL', player.nombre_jugador));
    actionsRow.appendChild(createEventBtn('👟 Asist.', 'btn-asist', player.id_alineacion, 'ASISTENCIA', player.nombre_jugador));
    actionsRow.appendChild(createEventBtn('🟨 Amar.', 'btn-amarilla', player.id_alineacion, 'AMARILLA', player.nombre_jugador));
    actionsRow.appendChild(createEventBtn('🟥 Roja', 'btn-roja', player.id_alineacion, 'ROJA', player.nombre_jugador));

    item.appendChild(infoRow);
    item.appendChild(actionsRow);

    lineupList.appendChild(item);
  });
}

function createEventBtn(label, btnClass, idAlineacion, tipo, nombreJugador) {
  const btn = document.createElement('button');
  btn.className = `action-btn ${btnClass}`;
  btn.textContent = label;

  btn.addEventListener('click', () => {
    const min = getCurrentMatchMinute();
    const conf = confirm(`¿Anotar ${tipo} para ${nombreJugador} en el minuto ${min}'?`);
    if (conf) {
      registerEvent(idAlineacion, tipo, min);
    }
  });

  return btn;
}

// ==========================================
// REGISTRO Y GESTIÓN DE EVENTOS
// ==========================================
async function registerEvent(idAlineacion, tipo, minuto) {
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/evento`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idPartido: currentMatch.id_partido,
        idAlineacion,
        tipo,
        minuto
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al registrar evento');

    showToast(`Evento (${tipo}) registrado al min ${minuto}'`, 'success');

    if (data.partido) {
      updateScoreboard(data.partido.goles_local, data.partido.goles_visitante, data.partido.estado);
    }

    await loadEvents();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadEvents() {
  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/eventos`);
    if (!res.ok) return;

    const data = await res.json();
    const eventos = data.eventos || [];

    eventsCount.textContent = `${eventos.length} eventos`;

    if (data.partido) {
      updateScoreboard(data.partido.goles_local, data.partido.goles_visitante, data.partido.estado);
    }

    renderEventsTimeline(eventos);
  } catch (err) {
    console.error('Error al cargar eventos:', err);
  }
}

function renderEventsTimeline(eventos) {
  eventsList.innerHTML = '';

  if (eventos.length === 0) {
    eventsList.innerHTML = '<div class="empty-events">Aún no se han registrado eventos en este partido.</div>';
    return;
  }

  const iconMap = {
    'GOL': '⚽ GOL',
    'ASISTENCIA': '👟 ASISTENCIA',
    'AMARILLA': '🟨 AMARILLA',
    'ROJA': '🟥 ROJA'
  };

  eventos.forEach(ev => {
    const row = document.createElement('div');
    row.className = 'event-row';

    const left = document.createElement('div');
    left.className = 'event-left';

    const min = document.createElement('span');
    min.className = 'event-min';
    min.textContent = `${ev.minuto}'`;

    const desc = document.createElement('div');
    desc.innerHTML = `
      <div class="event-desc"><strong>${iconMap[ev.tipo] || ev.tipo}</strong>: ${ev.nombre_jugador}</div>
      <div class="event-team">${ev.nombre_equipo}</div>
    `;

    left.appendChild(min);
    left.appendChild(desc);

    const undoBtn = document.createElement('button');
    undoBtn.className = 'btn-undo';
    undoBtn.textContent = 'Deshacer ✕';
    undoBtn.addEventListener('click', () => undoEvent(ev.id_evento));

    row.appendChild(left);
    row.appendChild(undoBtn);

    eventsList.appendChild(row);
  });
}

async function undoEvent(idEvento) {
  if (!confirm('¿Deseas anular este evento y revertir el marcador si era gol?')) return;

  try {
    const res = await fetch(`${API_BASE}/api/arbitro/evento/${idEvento}`, {
      method: 'DELETE'
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al revertir evento');

    showToast('Evento eliminado correctamente.', 'success');

    if (data.partido) {
      updateScoreboard(data.partido.goles_local, data.partido.goles_visitante, data.partido.estado);
    }

    await loadEvents();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Finalizar Partido
async function handleFinishMatch() {
  const conf = confirm('¿Confirmas que deseas FINALIZAR oficialmente este partido? Una vez finalizado, no se podrán añadir más eventos con esta clave.');
  if (!conf) return;

  try {
    const res = await fetch(`${API_BASE}/api/arbitro/partido/${currentMatch.id_partido}/estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estado: 'FINALIZADO' })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al finalizar el partido.');

    pauseTimer();
    showToast('¡Partido Oficial FINALIZADO!', 'success');
    updateScoreboard(localScore.textContent, visitanteScore.textContent, 'FINALIZADO');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// CONTROL DEL CRONÓMETRO
// ==========================================
function startTimer() {
  if (isTimerRunning) return;
  isTimerRunning = true;
  startTimerBtn.classList.add('hidden');
  pauseTimerBtn.classList.remove('hidden');

  timerInterval = setInterval(() => {
    timerSeconds++;
    updateTimerDisplay();
  }, 1000);
}

function pauseTimer() {
  if (!isTimerRunning) return;
  isTimerRunning = false;
  clearInterval(timerInterval);
  pauseTimerBtn.classList.add('hidden');
  startTimerBtn.classList.remove('hidden');
}

function resetTimer() {
  if (confirm('¿Reiniciar el cronómetro a 00:00?')) {
    pauseTimer();
    timerSeconds = 0;
    updateTimerDisplay();
  }
}

function adjustMinutes(delta) {
  const currentMin = getCurrentMatchMinute();
  const newMin = Math.max(1, currentMin + delta);
  timerSeconds = (newMin - 1) * 60;
  updateTimerDisplay();
}

function updateTimerDisplay() {
  const mins = Math.floor(timerSeconds / 60);
  const secs = timerSeconds % 60;
  
  const formattedMins = String(mins).padStart(2, '0');
  const formattedSecs = String(secs).padStart(2, '0');

  timerDisplay.textContent = `${formattedMins}:${formattedSecs}`;
  currentMinuteSpan.textContent = `${getCurrentMatchMinute()}'`;
}

function getCurrentMatchMinute() {
  return Math.max(1, Math.floor(timerSeconds / 60) + 1);
}

// Toast
function showToast(msg, type = 'success') {
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  toast.classList.remove('hidden');

  setTimeout(() => {
    toast.classList.add('hidden');
  }, 3500);
}
