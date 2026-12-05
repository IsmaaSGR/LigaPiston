// ==========================================
// Equipos + calendario - animación de revelado
// ==========================================

const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';
const PARAMS = new URLSearchParams(window.location.search);
const MODO_EMBED = PARAMS.get('embed') === '1';
if (MODO_EMBED) document.body.classList.add('embed');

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

const DELAY_SKELETON_DEFAULT = 1240;
const DELAY_SKELETON_MIN = 0;
const DELAY_SKELETON_MAX = 2000;
const DELAY_SKELETON_KEY = 'equipos_delay_skeleton';
let delaySkeleton = cargarDelaySkeleton();
const DELAY_REVEAL_ALL = 45;

function cargarDelaySkeleton() {
  try {
    const guardado = localStorage.getItem(DELAY_SKELETON_KEY);
    if (guardado !== null) {
      const valor = Number(guardado);
      if (Number.isFinite(valor)) {
        return Math.min(DELAY_SKELETON_MAX, Math.max(DELAY_SKELETON_MIN, Math.round(valor)));
      }
    }
  } catch (err) {}
  return DELAY_SKELETON_DEFAULT;
}

function guardarDelaySkeleton(valor) {
  try {
    localStorage.setItem(DELAY_SKELETON_KEY, String(valor));
  } catch (err) {}
}

function actualizarDelayUI() {
  if (elements.delayInput) elements.delayInput.value = String(delaySkeleton);
  if (elements.delayOutput) elements.delayOutput.textContent = `${delaySkeleton} ms`;
}

const state = {
  equipos: [],
  slots: new Map(),
  queue: [],
  cursor: 0,
  session: 0,
  loadId: 0,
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
    btnNuevo: document.getElementById('btnNuevoSorteo'),
    btnOficial: document.getElementById('btnOficial'),
    modo: document.getElementById('modoSorteo'),
    hint: document.getElementById('revealHint'),
    delayInput: document.getElementById('delaySkeleton'),
    delayOutput: document.getElementById('delaySkeletonValue'),
    toast: document.getElementById('teamsToast')
  };

  bindControls();

  if (MODO_EMBED) {
    await cargarSorteoDemo(true);
  } else {
    await Promise.all([cargarVistaInicial(), cargarCalendario()]);
  }
}

// La web pública sigue mostrando los equipos oficiales al entrar. El sorteo
// de prueba se pide a propósito con «Nuevo sorteo» y nunca se guarda.
async function cargarVistaInicial() {
  const loadId = ++state.loadId;
  try {
    const equipos = await fetchJSON(`${API_BASE}/api/equipos`);
    if (loadId !== state.loadId) return;
    if (Array.isArray(equipos) && equipos.length) {
      state.equipos = normalizarEquipos(equipos);
      marcarModo('EQUIPOS OFICIALES', 'oficial');
      buildStage();
      resetShow();
      showToast('Pulsa «Siguiente jugador» para ver los equipos oficiales.');
      return;
    }
  } catch (err) {
    if (loadId !== state.loadId) return;
    // Si todavía no hay nada guardado (o falla la lectura), probamos el sorteo.
  }

  if (loadId !== state.loadId) return;
  await cargarSorteoDemo(true);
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

  if (elements.btnNuevo) {
    elements.btnNuevo.addEventListener('click', () => cargarSorteoDemo(false));
  }

  if (elements.btnOficial) {
    elements.btnOficial.addEventListener('click', cargarEquiposOficiales);
  }

  if (elements.delayInput) {
    elements.delayInput.value = String(delaySkeleton);
    actualizarDelayUI();
    elements.delayInput.addEventListener('input', () => {
      delaySkeleton = Math.min(
        DELAY_SKELETON_MAX,
        Math.max(DELAY_SKELETON_MIN, Math.round(Number(elements.delayInput.value) || 0))
      );
      guardarDelaySkeleton(delaySkeleton);
      actualizarDelayUI();
    });
  }

  window.addEventListener('storage', ev => {
    if (ev.key !== DELAY_SKELETON_KEY && ev.key !== null) return;
    delaySkeleton = cargarDelaySkeleton();
    actualizarDelayUI();
  });

  if (MODO_EMBED) {
    const observer = new ResizeObserver(() => notificarAltura());
    observer.observe(document.body);
    window.addEventListener('resize', notificarAltura);
  }
}

async function cargarSorteoDemo(primerArranque) {
  const loadId = ++state.loadId;
  // Cancela cualquier revelado en curso antes de sustituir el escenario.
  state.session++;
  state.busy = true;

  marcarModo('SORTEO DE PRUEBA', 'demo');
  setStatus('Generando sorteo…', 'Repartiendo jugadores por tiers');
  elements.stage.innerHTML = '<div class="stage-loading">Generando un sorteo nuevo…</div>';
  elements.calendar.classList.remove('is-unlocked');
  elements.btnNext.disabled = true;
  elements.btnRevealAll.disabled = true;
  if (elements.btnNuevo) elements.btnNuevo.disabled = true;
  if (elements.btnOficial) elements.btnOficial.disabled = true;

  try {
    const equipos = await generarSorteo();
    if (loadId !== state.loadId) return;
    state.equipos = normalizarEquipos(equipos);
    buildStage();
    resetShow();
    notificarEquipos();
    showToast(primerArranque
      ? 'Sorteo de prueba generado. Pulsa «Siguiente jugador».'
      : 'Nuevo sorteo generado. Nada se ha guardado.');
  } catch (err) {
    if (loadId !== state.loadId) return;
    state.equipos = [];
    state.queue = [];
    state.busy = false;
    elements.stage.innerHTML = `
      <div class="stage-loading">
        No se pudo generar el sorteo.<br>
        ${escapeHtml(err.message)}
      </div>`;
    setStatus('No se pudo generar el sorteo', 'Revisa que exista una tierlist definitiva');
    notificarError(err.message);
  } finally {
    if (loadId !== state.loadId) return;
    if (elements.btnNuevo) elements.btnNuevo.disabled = false;
    if (elements.btnOficial) elements.btnOficial.disabled = false;
    elements.btnRevealAll.disabled = state.equipos.length === 0;
    notificarAltura();
  }
}

async function cargarEquiposOficiales() {
  if (MODO_EMBED) return;

  const loadId = ++state.loadId;
  state.session++;
  state.busy = false;
  if (elements.btnOficial) elements.btnOficial.disabled = true;
  setStatus('Cargando equipos oficiales…', '');

  try {
    const equipos = await fetchJSON(`${API_BASE}/api/equipos`);
    if (loadId !== state.loadId) return;
    if (!Array.isArray(equipos) || !equipos.length) {
      showToast('Todavía no hay equipos oficiales guardados.');
      setStatus('Sin equipos oficiales', 'Genera un sorteo de prueba o guárdalos desde el admin');
      return;
    }

    state.equipos = normalizarEquipos(equipos);
    marcarModo('EQUIPOS OFICIALES', 'oficial');
    buildStage();
    resetShow();
    notificarEquipos();
    showToast('Mostrando los equipos oficiales guardados.');
  } catch (err) {
    if (loadId !== state.loadId) return;
    showToast(err.message);
  } finally {
    if (loadId !== state.loadId) return;
    if (elements.btnOficial) elements.btnOficial.disabled = false;
    if (elements.btnNuevo) elements.btnNuevo.disabled = false;
    notificarAltura();
  }
}

async function cargarCalendario() {
  try {
    const jornadas = await fetchJSON(`${API_BASE}/api/calendario`);
    renderCalendar(jornadas);
  } catch (err) {
    elements.calendarGrid.innerHTML = '<p class="calendar-empty">No se pudo cargar el calendario.</p>';
  }
}

async function generarSorteo() {
  const res = await fetch(`${API_BASE}/api/equipos/generar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(datos.error || `No se pudo generar el sorteo (${res.status})`);
  }
  if (!Array.isArray(datos.equipos) || !datos.equipos.length) {
    throw new Error('El servidor no devolvió ningún equipo.');
  }
  return datos.equipos;
}

function normalizarEquipos(equipos) {
  return (Array.isArray(equipos) ? equipos : []).map((equipo, indice) => ({
    ...equipo,
    id_equipo: equipo.id_equipo ?? `sorteo-${indice + 1}`,
    jugadores: Array.isArray(equipo.jugadores) ? equipo.jugadores : []
  }));
}

function marcarModo(texto, tipo) {
  if (!elements.modo) return;
  elements.modo.textContent = texto;
  elements.modo.classList.toggle('oficial', tipo === 'oficial');

  if (elements.hint) {
    elements.hint.innerHTML = tipo === 'oficial'
      ? 'Estos son los <strong>equipos oficiales</strong> guardados. Pulsa «Siguiente jugador» para revelarlos o «Nuevo sorteo» para probar un sorteo que <strong>no se guarda en la base de datos</strong>.'
      : 'Cada clic en <strong>Siguiente jugador</strong> revela un único jugador, en orden: Tier 1 → Tier 5 → Porteros. Este sorteo es solo para probar: <strong>no se guarda en la base de datos</strong>.';
  }
}

function notificarEquipos() {
  if (window.parent === window) return;
  window.parent.postMessage(
    { type: 'sorteo:equipos', equipos: state.equipos },
    window.location.origin
  );
}

function notificarError(mensaje) {
  if (window.parent === window) return;
  window.parent.postMessage(
    { type: 'sorteo:error', error: mensaje },
    window.location.origin
  );
}

function notificarAltura() {
  if (window.parent === window) return;
  const altura = Math.max(
    document.body.scrollHeight,
    document.documentElement.scrollHeight
  );
  window.parent.postMessage(
    { type: 'sorteo:height', height: altura },
    window.location.origin
  );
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

function tierDeJugador(jugador) {
  return String(jugador.rol === 'PORTERO' ? '6' : jugador.tier);
}

function buildRevealQueue() {
  const queue = [];

  for (const tierKey of TIER_KEYS) {
    for (const equipo of state.equipos) {
      const jugador = equipo.jugadores.find(j => tierDeJugador(j) === tierKey) || null;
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

  // Carga ficticia solo en la casilla del siguiente jugador.
  // La duración la elige el usuario con el slider y queda guardada.
  slotBody.innerHTML = '';
  if (delaySkeleton > 0) {
    slotBody.innerHTML = skeletonHTML();
    tierSlot.classList.add('is-loading');

    await sleep(delaySkeleton);
    if (session !== state.session) return;

    tierSlot.classList.remove('is-loading');
    slotBody.innerHTML = '';
  }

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
  showToast(MODO_EMBED
    ? '¡Sorteo completado! Guárdalo desde el panel si quieres conservarlo.'
    : '¡Sorteo completado! Aquí tienes el calendario de la liga.');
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
  const posicion = jugador.posicion_tier != null ? ` · #${jugador.posicion_tier}` : '';
  meta.innerHTML = `<strong>${TIER_INFO[tierKey].label}</strong>${posicion}`;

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
