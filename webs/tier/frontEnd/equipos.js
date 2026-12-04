// ==========================================
// Equipos + calendario - animación de revelado
// ==========================================

const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';

const TIER_KEYS = ['1', '2', '3', '4', '5', '6'];

const TIER_INFO = {
  '1': { label: 'TIER 1', name: 'ÉLITE' },
  '2': { label: 'TIER 2', name: 'DESTACADOS' },
  '3': { label: 'TIER 3', name: 'SÓLIDOS' },
  '4': { label: 'TIER 4', name: 'PROMEDIO' },
  '5': { label: 'TIER 5', name: 'DESARROLLO' },
  '6': { label: 'PORTEROS', name: 'BAJO PALOS' }
};

const TIER_COLOR_VAR = {
  '1': 'var(--tier-1)',
  '2': 'var(--tier-2)',
  '3': 'var(--tier-3)',
  '4': 'var(--tier-4)',
  '5': 'var(--tier-5)',
  '6': 'var(--tier-gk)'
};

const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c-2.66-2.67-5.33-4-8-4z"/></svg>`;

const DELAY_SKELETON = 620;
const DELAY_REVEAL_ALL = 45;

const state = {
  equipos: [],
  slots: new Map(),
  queue: [],
  cursor: 0,
  session: 0,
  busy: false
};

let elements = {};
let toastTimer = null;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  elements = {
    stage: document.getElementById('teamsStage'),
    calendar: document.getElementById('calendarSection'),
    calendarGrid: document.getElementById('calendarGrid'),
    label: document.getElementById('revealLabel'),
    detail: document.getElementById('revealDetail'),
    progressBar: document.querySelector('.reveal-progress'),
    progressFill: document.getElementById('revealProgressFill'),
    btnNext: document.getElementById('btnNextPlayer'),
    btnRevealAll: document.getElementById('btnRevealAll'),
    btnReplay: document.getElementById('btnReplay'),
    toast: document.getElementById('teamsToast')
  };

  bindControls();

  try {
    const [equipos, calendario] = await Promise.all([
      fetchJSON(`${API_BASE}/api/equipos`),
      fetchJSON(`${API_BASE}/api/calendario`)
    ]);

    state.equipos = Array.isArray(equipos) ? equipos : [];

    if (!state.equipos.length) {
      elements.stage.innerHTML = `
        <div class="stage-loading">
          Todavía no hay equipos generados.<br>
          Un administrador puede crearlos desde el panel (Equipos → Generador de equipos).
        </div>`;
      setStatus('Sin equipos', '0 / 24 jugadores revelados');
      renderCalendar(calendario);
      return;
    }

    buildStage();
    renderCalendar(calendario);
    resetShow();
    showToast('Pulsa «Siguiente jugador» para empezar el sorteo.');
  } catch (err) {
    elements.stage.innerHTML = `
      <div class="stage-loading">
        No se pudieron cargar los equipos.<br>
        ${escapeHtml(err.message)}
      </div>`;
    setStatus('Error al cargar', 'Comprueba que el servidor esté activo');
    elements.calendarGrid.innerHTML = '<p class="calendar-empty">No se pudo cargar el calendario.</p>';
  }
}

function bindControls() {
  elements.btnNext.addEventListener('click', () => {
    revealNext();
  });

  elements.btnRevealAll.addEventListener('click', () => {
    revealAll();
  });

  elements.btnReplay.addEventListener('click', () => {
    resetShow();
    showToast('Sorteo reiniciado. Pulsa «Siguiente jugador» cuando quieras.');
  });
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudieron cargar los datos (${res.status})`);
  }
  return res.json();
}

// ---------- Construcción del escenario ----------

function buildStage() {
  elements.stage.innerHTML = '';
  state.slots.clear();

  state.equipos.forEach((equipo, index) => {
    const card = document.createElement('article');
    card.className = `team-card team-${(index % 4) + 1}`;
    card.dataset.teamId = equipo.id_equipo;
    card.style.setProperty('--team-delay', `${index * 90}ms`);

    const header = document.createElement('header');
    header.className = 'team-card-header';
    header.innerHTML = `
      <div class="team-shield">E${index + 1}</div>
      <div>
        <h2>${escapeHtml(equipo.nombre)}</h2>
        <span class="team-count" data-count>0 jugadores</span>
      </div>
    `;

    const slotsContainer = document.createElement('div');
    slotsContainer.className = 'team-slots';

    const teamSlots = {};

    TIER_KEYS.forEach((tierKey) => {
      const info = TIER_INFO[tierKey];
      const slot = document.createElement('div');
      slot.className = 'tier-slot';
      slot.dataset.tier = tierKey;
      slot.style.setProperty('--tier-color', TIER_COLOR_VAR[tierKey]);
      slot.innerHTML = `
        <div class="tier-slot-label">
          <span>${info.label}</span>
          <span class="tier-dot"></span>
        </div>
        <div class="slot-body"></div>
      `;

      slotsContainer.appendChild(slot);
      teamSlots[tierKey] = slot.querySelector('.slot-body');
    });

    card.append(header, slotsContainer);
    state.slots.set(equipo.id_equipo, teamSlots);
    elements.stage.appendChild(card);
  });

  state.queue = buildRevealQueue();
}

function buildRevealQueue() {
  const queue = [];

  for (const tierKey of TIER_KEYS) {
    for (const equipo of state.equipos) {
      const jugador = equipo.jugadores.find(j => String(j.tier) === tierKey) || null;
      queue.push({ equipo, tierKey, jugador });
    }
  }

  return queue;
}

// ---------- Revelado manual, jugador a jugador ----------

function resetShow() {
  state.session++;
  state.busy = false;
  state.cursor = 0;

  clearStage();
  updateProgress(0);
  elements.calendar.classList.remove('is-unlocked');

  const total = state.queue.length;
  setStatus('Listo para el sorteo', `0 / ${total} jugadores revelados`);
  setNextState(true, '▶ Siguiente jugador');
}

async function revealNext() {
  if (state.busy || state.cursor >= state.queue.length) return;

  const session = state.session;
  const step = state.queue[state.cursor];
  const { equipo, tierKey, jugador } = step;
  const info = TIER_INFO[tierKey];
  const tierSlot = state.slots.get(equipo.id_equipo)[tierKey].closest('.tier-slot');
  const slotBody = tierSlot.querySelector('.slot-body');

  state.busy = true;
  setNextState(false, 'Revelando…');
  setStatus(
    `Revelando ${info.label} — ${equipo.nombre}`,
    `${state.cursor} / ${state.queue.length} jugadores revelados`
  );

  // Carga ficticia solo en la casilla del siguiente jugador
  slotBody.innerHTML = skeletonHTML();
  tierSlot.classList.add('is-loading');

  await sleep(DELAY_SKELETON);
  if (session !== state.session) return;

  tierSlot.classList.remove('is-loading');
  slotBody.innerHTML = '';

  if (jugador) {
    slotBody.appendChild(createPlayerCard(jugador, tierKey));
  } else {
    slotBody.appendChild(emptySlotText());
  }

  flashSlot(tierSlot);
  updateTeamCount(equipo.id_equipo);

  state.cursor++;
  updateProgress(state.cursor);
  state.busy = false;

  if (state.cursor >= state.queue.length) {
    finishShow();
    return;
  }

  setNextState(true, '▶ Siguiente jugador');
  setStatus(
    `${info.label} — ${info.name}`,
    `${state.cursor} / ${state.queue.length} jugadores revelados · pulsa Siguiente`
  );
}

// ---------- Revelado rápido ----------

async function revealAll() {
  if (!state.equipos.length) return;

  const session = ++state.session;
  state.busy = true;
  state.cursor = 0;

  clearStage();
  updateProgress(0);
  elements.calendar.classList.remove('is-unlocked');
  setNextState(false, 'Revelando…');
  setStatus('Revelando todos los jugadores…', `0 / ${state.queue.length} jugadores revelados`);

  await sleep(120);
  if (session !== state.session) return;

  for (const step of state.queue) {
    if (session !== state.session) return;

    const { equipo, tierKey, jugador } = step;
    const tierSlot = state.slots.get(equipo.id_equipo)[tierKey].closest('.tier-slot');
    const slotBody = tierSlot.querySelector('.slot-body');

    tierSlot.classList.remove('is-loading');
    slotBody.innerHTML = '';

    if (jugador) {
      slotBody.appendChild(createPlayerCard(jugador, tierKey));
    } else {
      slotBody.appendChild(emptySlotText());
    }

    flashSlot(tierSlot);
    updateTeamCount(equipo.id_equipo);

    state.cursor++;
    updateProgress(state.cursor);

    await sleep(DELAY_REVEAL_ALL);
  }

  if (session !== state.session) return;
  finishShow();
}

function finishShow() {
  state.busy = false;
  const total = state.queue.length;

  setStatus('¡Equipos completos!', `${total} / ${total} jugadores revelados`);
  updateProgress(total);
  setNextState(false, '✓ Todos revelados');
  elements.calendar.classList.add('is-unlocked');
  showToast('¡Sorteo completado! Aquí tienes el calendario de la liga.');
}

function clearStage() {
  state.equipos.forEach((equipo) => {
    const teamSlots = state.slots.get(equipo.id_equipo);

    Object.values(teamSlots).forEach((slotBody) => {
      slotBody.innerHTML = '';
      const tierSlot = slotBody.closest('.tier-slot');
      tierSlot.classList.remove('is-loading', 'just-revealed');
    });

    updateTeamCount(equipo.id_equipo);
  });
}

function flashSlot(tierSlot) {
  tierSlot.classList.add('just-revealed');
  setTimeout(() => tierSlot.classList.remove('just-revealed'), 800);
}

function setNextState(enabled, label) {
  if (!elements.btnNext) return;

  elements.btnNext.disabled = !enabled;
  elements.btnNext.textContent = label;
  elements.btnNext.classList.toggle('is-ready', enabled);
}

// ---------- Piezas de UI ----------

function createPlayerCard(jugador, tierKey) {
  const card = document.createElement('div');
  card.className = 'player-card';
  card.style.setProperty('--tier-color', TIER_COLOR_VAR[tierKey]);

  const img = document.createElement('img');
  img.className = 'player-photo';
  img.alt = jugador.nombre;
  img.loading = 'lazy';
  img.src = jugador.foto_url ? `${API_BASE}${jugador.foto_url}` : DEFAULT_AVATAR;
  img.addEventListener('error', () => {
    img.src = DEFAULT_AVATAR;
  }, { once: true });

  const info = document.createElement('div');
  info.className = 'player-info';

  const nombre = document.createElement('span');
  nombre.className = 'player-name';
  nombre.textContent = jugador.nombre;

  const meta = document.createElement('span');
  meta.className = 'player-meta';
  meta.innerHTML = `<strong>${TIER_INFO[tierKey].label}</strong> · #${jugador.posicion_tier}`;

  info.append(nombre, meta);
  card.append(img, info);

  return card;
}

function emptySlotText() {
  const span = document.createElement('span');
  span.className = 'tier-empty';
  span.textContent = 'Sin jugador';
  return span;
}

function skeletonHTML() {
  return `
    <div class="skeleton-card">
      <div class="skeleton-avatar"></div>
      <div class="skeleton-lines">
        <div class="skeleton-line"></div>
        <div class="skeleton-line short"></div>
      </div>
    </div>
  `;
}

function updateTeamCount(idEquipo) {
  const card = elements.stage.querySelector(`[data-team-id="${idEquipo}"]`);
  if (!card) return;

  const count = card.querySelectorAll('.player-card').length;
  const label = card.querySelector('[data-count]');
  if (label) {
    label.textContent = `${count} jugador${count === 1 ? '' : 'es'}`;
  }
}

function setStatus(label, detail) {
  if (elements.label) elements.label.textContent = label;
  if (elements.detail) elements.detail.textContent = detail;
}

function updateProgress(revelados) {
  const total = state.queue.length || 1;
  const porcentaje = Math.round((revelados / total) * 100);

  if (elements.progressFill) {
    elements.progressFill.style.width = `${porcentaje}%`;
  }

  if (elements.progressBar) {
    elements.progressBar.setAttribute('aria-valuemax', String(state.queue.length));
    elements.progressBar.setAttribute('aria-valuenow', String(revelados));
  }
}

function showToast(message) {
  if (!elements.toast) return;

  elements.toast.textContent = message;
  elements.toast.classList.remove('hidden');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elements.toast.classList.add('hidden');
  }, 3400);
}

// ---------- Calendario ----------

function renderCalendar(jornadas) {
  elements.calendarGrid.innerHTML = '';

  if (!Array.isArray(jornadas) || !jornadas.length) {
    const vacio = document.createElement('p');
    vacio.className = 'calendar-empty';
    vacio.textContent = 'Todavía no hay calendario generado. Un administrador puede crearlo desde el panel (Calendario & Asignar).';
    elements.calendarGrid.appendChild(vacio);
    return;
  }

  const totalJornadas = jornadas.length;
  const ultimaIda = Math.ceil(totalJornadas / 2);

  jornadas.forEach((jornada, index) => {
    const card = document.createElement('article');
    card.className = 'jornada-card';
    card.style.setProperty('--jornada-delay', `${index * 70}ms`);

    const header = document.createElement('div');
    header.className = 'jornada-header';

    const titulo = document.createElement('h3');
    const fase = document.createElement('span');
    fase.className = 'jornada-fase';
    fase.textContent = index < ultimaIda ? 'IDA' : 'VUELTA';
    titulo.append(fase, document.createTextNode(`Jornada ${jornada.numero_jornada}`));

    const fecha = document.createElement('time');
    fecha.textContent = formatearFecha(jornada.fecha);

    header.append(titulo, fecha);
    card.appendChild(header);

    jornada.partidos.forEach((partido) => {
      const match = document.createElement('div');
      match.className = 'match';

      const local = document.createElement('span');
      local.className = 'match-team local';
      local.textContent = partido.local;

      const marcador = document.createElement('span');
      marcador.className = 'match-vs';
      marcador.textContent = partido.estado === 'FINALIZADO'
        ? `${partido.goles_local} - ${partido.goles_visitante}`
        : partido.estado === 'CANCELADO' ? 'CANCELADO' : 'VS';

      const visitante = document.createElement('span');
      visitante.className = 'match-team visitante';
      visitante.textContent = partido.visitante;

      const hora = document.createElement('span');
      hora.className = 'match-hora';
      hora.textContent = formatearHora(partido.fecha);

      match.append(local, marcador, visitante, hora);
      card.appendChild(match);
    });

    elements.calendarGrid.appendChild(card);
  });
}

function formatearFecha(iso) {
  if (!iso) return '';
  const [fecha] = iso.split('T');
  const [anio, mes, dia] = fecha.split('-');
  return `${dia}/${mes}/${anio}`;
}

function formatearHora(iso) {
  if (!iso) return '';
  const hora = iso.split('T')[1] || '';
  return hora.slice(0, 5);
}

// ---------- Utilidades ----------

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (caracter) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[caracter]));
}
