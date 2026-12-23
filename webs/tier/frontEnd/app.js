// ==========================================
// Votación de Tierlist - Cliente Frontend
// ==========================================

const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';

let allPlayers = [];
let currentDraggedCard = null;
let currentVoter = null; // { id_jugador, nombre, foto_url, clave }

// Elementos DOM
const voterAuthModal = document.getElementById('voterAuthModal');
const voterKeyForm = document.getElementById('voterKeyForm');
const voterKeyInput = document.getElementById('voterKeyInput');
const voterKeyError = document.getElementById('voterKeyError');
const btnValidarClave = document.getElementById('btnValidarClave');

const voterWelcomeBox = document.getElementById('voterWelcomeBox');
const voterAvatarHeader = document.getElementById('voterAvatarHeader');
const voterNameHeader = document.getElementById('voterNameHeader');

const playerPool = document.getElementById('playerPool');
const poolCounter = document.getElementById('poolCounter');
const searchPlayer = document.getElementById('searchPlayer');
const slots = document.querySelectorAll('.slot');
const slotsCountText = document.getElementById('slotsCountText');
const progressBar = document.getElementById('progressBar');
const resetBtn = document.getElementById('resetBtn');
const submitTierlistBtn = document.getElementById('submitTierlistBtn');
const toast = document.getElementById('toast');

const captureShield = document.getElementById('captureShield');
const captureShieldMessage = document.getElementById('captureShieldMessage');
const captureShieldContinue = document.getElementById('captureShieldContinue');
const captureModeNote = document.getElementById('captureModeNote');

const captureGuard = {
  active: false,
  suspended: false,
  timer: null
};

const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;

// Inicialización
document.addEventListener('DOMContentLoaded', async () => {
  setupCaptureGuard();
  setupEventListeners();
  setupDragAndDrop();

  const estado = await obtenerEstadoTierlist();
  if (estado && estado.jugadores && estado.jugadores.abierta === false) {
    await mostrarTierlistDefinitiva(estado);
    return;
  }

  // Si no se pudo consultar el estado, se mantiene el acceso normal por clave.
  voterAuthModal.style.display = 'flex';
  setupKeyAuth();
  loadPlayers();
});

async function obtenerEstadoTierlist() {
  try {
    const res = await fetch(`${API_BASE}/api/tierlist/estado`);
    const data = await res.json();
    return res.ok ? data : null;
  } catch {
    return null;
  }
}

async function mostrarTierlistDefinitiva(estado) {
  voterAuthModal.style.display = 'none';
  if (voterWelcomeBox) voterWelcomeBox.classList.add('hidden');
  if (captureModeNote) captureModeNote.classList.add('hidden');

  const board = document.querySelector('.tierlist-board');
  const poolSection = document.querySelector('.pool-section');
  const actionBar = document.querySelector('.action-bar');
  if (poolSection) poolSection.style.display = 'none';
  if (actionBar) actionBar.style.display = 'none';

  const h1 = document.querySelector('.main-header h1');
  if (h1) h1.textContent = 'Tierlist definitiva';

  const banner = document.createElement('div');
  banner.className = 'definitiva-banner';
  banner.innerHTML = `
    <div>
      <span class="badge">Votación cerrada</span>
      <h2 style="margin-top:6px;">Tierlist definitiva de jugadores</h2>
      <p class="definitiva-info"></p>
    </div>
    <a href="index.html" class="btn btn-secondary" style="text-decoration:none;">🏠 Volver al inicio</a>`;
  const info = banner.querySelector('.definitiva-info');
  if (info) {
    const fecha = estado.jugadores.cerrada_en
      ? new Date(estado.jugadores.cerrada_en).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })
      : '';
    info.textContent = fecha
      ? `Cerrada el ${fecha}. No hace falta clave: esta es la tierlist oficial de la temporada.`
      : 'No hace falta clave: esta es la tierlist oficial de la temporada.';
  }
  if (board) board.parentNode.insertBefore(banner, board);

  try {
    const res = await fetch(`${API_BASE}/api/tierlist/definitiva`);
    const datos = await res.json();
    if (!res.ok) throw new Error(datos.error || 'No se pudo cargar la tierlist definitiva.');

    if (!Array.isArray(datos) || datos.length === 0) {
      if (board) {
        board.innerHTML = '<div class="definitiva-empty">La votación está cerrada, pero todavía no hay una tierlist definitiva publicada. Pide al administrador que la calcule y publique.</div>';
      }
      return;
    }

    window.TierBoard.render(board, datos, { readonly: true });
  } catch (err) {
    if (board) {
      board.innerHTML = `<div class="definitiva-empty">${String(err.message || 'Error al cargar la tierlist definitiva.').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</div>`;
    }
  }
}

// 1. Manejo del Login con Clave del Jugador
function setupKeyAuth() {
  const savedVoter = sessionStorage.getItem('current_voter');
  if (savedVoter) {
    try {
      currentVoter = JSON.parse(savedVoter);
      setVoterActive(currentVoter);
    } catch (e) {
      sessionStorage.removeItem('current_voter');
    }
  }

  voterKeyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const clave = voterKeyInput.value.trim();
    if (!clave) return;

    voterKeyError.classList.add('hidden');
    btnValidarClave.disabled = true;
    btnValidarClave.textContent = 'Verificando...';

    try {
      const res = await fetch(`${API_BASE}/api/votante/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claveAcceso: clave })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Clave no válida');

      currentVoter = {
        ...data.jugador,
        clave: clave
      };

      sessionStorage.setItem('current_voter', JSON.stringify(currentVoter));
      setVoterActive(currentVoter);
      showToast(`¡Bienvenido ${currentVoter.nombre}! Ya puedes confeccionar tu Tierlist.`, 'success');
    } catch (err) {
      voterKeyError.textContent = err.message;
      voterKeyError.classList.remove('hidden');
    } finally {
      btnValidarClave.disabled = false;
      btnValidarClave.textContent = 'Entrar a Votar';
    }
  });
}

function setVoterActive(jugador) {
  voterAuthModal.style.display = 'none';
  voterWelcomeBox.classList.remove('hidden');
  voterNameHeader.textContent = jugador.nombre;
  voterAvatarHeader.src = `/api/foto/jugador/${jugador.id_jugador}`;
  voterAvatarHeader.onerror = () => { voterAvatarHeader.src = DEFAULT_AVATAR; };
  activarProteccionCapturas();
}

// ==========================================
// Protección anti-capturas mientras se vota
// ==========================================

function setupCaptureGuard() {
  if (captureShieldContinue) {
    captureShieldContinue.addEventListener('click', ocultarEscudoCaptura);
  }

  document.addEventListener('keydown', bloquearAtajosCaptura, true);
  document.addEventListener('keyup', detectarPrintScreen, true);
  window.addEventListener('blur', alPerderFoco);
  window.addEventListener('focus', alRecuperarFoco);
  document.addEventListener('visibilitychange', alCambiarVisibilidad);
  window.addEventListener('beforeprint', alIntentarImprimir);
}

function activarProteccionCapturas() {
  if (captureGuard.active) return;

  captureGuard.active = true;
  document.body.classList.add('capture-lock');
  if (captureModeNote) captureModeNote.classList.remove('hidden');
}

function desactivarProteccionCapturas() {
  captureGuard.active = false;
  captureGuard.suspended = false;
  document.body.classList.remove('capture-lock', 'capture-veil');
  if (captureModeNote) captureModeNote.classList.add('hidden');
  ocultarEscudoCaptura();
}

function bloquearAtajosCaptura(event) {
  if (!captureGuard.active) return;

  const code = event.code || '';
  const key = event.key || '';
  const modificador = event.ctrlKey || event.metaKey;

  const esPrintScreen = code === 'PrintScreen' || key === 'PrintScreen';
  const esCapturaMac = event.metaKey && event.shiftKey && ['Digit3', 'Digit4', 'Digit5'].includes(code);
  const esCapturaConModificador = modificador && event.shiftKey
    && ['KeyS', 'Digit3', 'Digit4', 'Digit5'].includes(code);
  const esGuardarOImprimir = modificador && !event.shiftKey && ['KeyP', 'KeyS'].includes(code);

  if (!esPrintScreen && !esCapturaMac && !esCapturaConModificador && !esGuardarOImprimir) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  if (esPrintScreen || esCapturaMac || esCapturaConModificador) {
    limpiarPortapapeles();
    mostrarEscudoCaptura('Atajo de captura bloqueado. No puedes capturar la tierlist mientras votas.');
  } else {
    mostrarEscudoCaptura('Imprimir o guardar la página está bloqueado mientras votas.');
  }
}

function detectarPrintScreen(event) {
  if (!captureGuard.active) return;

  const code = event.code || '';
  const key = event.key || '';

  if (code === 'PrintScreen' || key === 'PrintScreen') {
    limpiarPortapapeles();
    mostrarEscudoCaptura('Captura de pantalla detectada y bloqueada.');
  }
}

function limpiarPortapapeles() {
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return;

  navigator.clipboard
    .writeText('Captura bloqueada: no está permitido capturar la tierlist durante la votación.')
    .catch(() => {});
}

function alPerderFoco() {
  if (!captureGuard.active || captureGuard.suspended) return;

  mostrarEscudoCaptura('Has salido de la ventana. Vuelve a la página para seguir con tu tierlist.');
}

function alRecuperarFoco() {
  if (!captureGuard.active || captureGuard.suspended) return;
  if (!captureShield || captureShield.classList.contains('hidden')) return;

  clearTimeout(captureGuard.timer);
  captureGuard.timer = setTimeout(ocultarEscudoCaptura, 900);
}

function alCambiarVisibilidad() {
  if (!captureGuard.active || captureGuard.suspended) return;

  if (document.hidden) {
    mostrarEscudoCaptura('La pestaña está oculta. Vuelve para continuar con tu tierlist.');
  } else {
    alRecuperarFoco();
  }
}

function alIntentarImprimir() {
  if (!captureGuard.active) return;

  mostrarEscudoCaptura('La impresión de esta página está bloqueada mientras votas.');
}

function mostrarEscudoCaptura(mensaje) {
  if (!captureShield) return;

  if (mensaje && captureShieldMessage) captureShieldMessage.textContent = mensaje;

  clearTimeout(captureGuard.timer);
  captureShield.classList.remove('hidden');
  captureShield.setAttribute('aria-hidden', 'false');
  document.body.classList.add('capture-veil');

  // Si la ventana sigue activa, el aviso se cierra solo a los pocos segundos.
  if (!document.hidden && document.hasFocus()) {
    captureGuard.timer = setTimeout(ocultarEscudoCaptura, 2600);
  }
}

function ocultarEscudoCaptura() {
  clearTimeout(captureGuard.timer);
  if (!captureShield) return;

  captureShield.classList.add('hidden');
  captureShield.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('capture-veil');
}

// 2. Cargar jugadores registrados del backend
async function loadPlayers() {
  try {
    const res = await fetch(`${API_BASE}/api/jugadores`);
    if (!res.ok) throw new Error('No se pudo conectar con el servidor.');
    allPlayers = await res.json();
    renderPlayerPool();
    updateProgress();
  } catch (err) {
    showToast('Error cargando jugadores: ' + err.message, 'error');
  }
}

// 3. Renderizar banquillo
function renderPlayerPool(filter = '') {
  playerPool.innerHTML = '';

  const slottedPlayerIds = new Set();
  slots.forEach(slot => {
    const card = slot.querySelector('.player-card');
    if (card) {
      slottedPlayerIds.add(Number(card.dataset.id));
    }
  });

  const available = allPlayers.filter(p => {
    const matchesFilter = p.nombre.toLowerCase().includes(filter.toLowerCase().trim());
    const isPlaced = slottedPlayerIds.has(p.id_jugador);
    return matchesFilter && !isPlaced;
  });

  poolCounter.textContent = `${available.length} disponibles`;

  if (available.length === 0) {
    playerPool.innerHTML = '<div class="pool-empty">No hay jugadores disponibles en el banquillo.</div>';
    return;
  }

  available.forEach(player => {
    const card = createPlayerCard(player);
    playerPool.appendChild(card);
  });
}

function createPlayerCard(player) {
  const card = document.createElement('div');
  card.className = 'player-card';
  card.draggable = true;
  card.dataset.id = player.id_jugador;
  card.dataset.nombre = player.nombre;
  card.dataset.foto = `/api/foto/jugador/${player.id_jugador}`;
  card.dataset.rol = esPortero(player) ? 'PORTERO' : 'CAMPO';

  const avatar = document.createElement('img');
  avatar.className = 'player-avatar';
  avatar.src = player.foto_url || DEFAULT_AVATAR;
  avatar.alt = player.nombre;
  avatar.onerror = () => { avatar.src = DEFAULT_AVATAR; };

  const name = document.createElement('span');
  name.className = 'player-name';
  name.textContent = player.nombre;
  name.title = player.nombre;

  card.appendChild(avatar);
  card.appendChild(name);

  if (card.dataset.rol === 'PORTERO') {
    const role = document.createElement('span');
    role.className = 'player-role';
    role.textContent = 'POR';
    card.appendChild(role);
  }

  // 1. Click rápido para colocar en el primer hueco libre o devolver
  card.addEventListener('click', () => {
    // Si acaba de terminar un drag táctil en móvil, ignorar click sintético
    if (card._justDragged) return;

    const parentSlot = card.closest('.slot');
    if (parentSlot) {
      parentSlot.removeChild(card);
      renderPlayerPool(searchPlayer.value);
      updateProgress();
    } else {
      const firstFreeSlot = primerHuecoCompatible(card);
      if (firstFreeSlot) {
        firstFreeSlot.appendChild(card);
        renderPlayerPool(searchPlayer.value);
        updateProgress();
      } else {
        showToast(card.dataset.rol === 'PORTERO'
          ? 'No quedan huecos libres en la tier PORTERO.'
          : 'No quedan huecos libres de campo.', 'error');
      }
    }
  });

  // 2. Soporte táctil móvil Touch Drag & Drop
  setupTouchDragForCard(card);

  return card;
}

function esPortero(player) {
  return String(player.rol || 'CAMPO').toUpperCase() === 'PORTERO';
}

function cardEsPortero(card) {
  return String(card.dataset.rol || 'CAMPO').toUpperCase() === 'PORTERO';
}

function slotAceptaJugador(card, slot) {
  const tier = String(slot.dataset.tier || '');
  return cardEsPortero(card) ? tier === '6' : tier !== '6';
}

function primerHuecoCompatible(card) {
  return Array.from(slots).find(s => !s.querySelector('.player-card') && slotAceptaJugador(card, s));
}

// Soporte táctil completo para móviles (Touch Events)
function setupTouchDragForCard(card) {
  let touchClone = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let isTouchMoving = false;

  card.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    isTouchMoving = false;
    currentDraggedCard = card;
  }, { passive: true });

  card.addEventListener('touchmove', (e) => {
    if (!currentDraggedCard) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartX);
    const dy = Math.abs(touch.clientY - touchStartY);

    if (dx > 8 || dy > 8) {
      isTouchMoving = true;
      card._justDragged = true;

      // Auto-scroll proporcional al borde durante el arrastre táctil
      handleAutoScroll(touch.clientY);

      // Crear clon flotante si no existe
      if (!touchClone) {
        touchClone = card.cloneNode(true);
        touchClone.style.position = 'fixed';
        touchClone.style.zIndex = '9999';
        touchClone.style.pointerEvents = 'none';
        touchClone.style.opacity = '0.85';
        touchClone.style.width = card.offsetWidth + 'px';
        touchClone.style.height = card.offsetHeight + 'px';
        touchClone.style.transform = 'scale(1.05)';
        touchClone.style.boxShadow = '0 10px 25px rgba(0,0,0,0.5)';
        document.body.appendChild(touchClone);
        card.classList.add('dragging');
      }

      touchClone.style.left = (touch.clientX - card.offsetWidth / 2) + 'px';
      touchClone.style.top = (touch.clientY - card.offsetHeight / 2) + 'px';

      // Detectar slot bajo el dedo
      const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
      const slotBelow = elemBelow ? elemBelow.closest('.slot') : null;

      document.querySelectorAll('.slot').forEach(s => s.classList.remove('drag-over'));
      if (slotBelow) {
        slotBelow.classList.add('drag-over');
      }
    }
  }, { passive: true });

  card.addEventListener('touchend', (e) => {
    stopAutoScroll();

    if (touchClone) {
      touchClone.remove();
      touchClone = null;
    }
    card.classList.remove('dragging');

    if (isTouchMoving) {
      const touch = e.changedTouches[0];
      const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
      const targetSlot = elemBelow ? elemBelow.closest('.slot') : null;
      const targetPool = elemBelow ? elemBelow.closest('.player-pool') : null;

      if (targetSlot) {
        const existingCard = targetSlot.querySelector('.player-card');
        const sourceSlot = card.closest('.slot');

        if (!slotAceptaJugador(card, targetSlot)) {
          showToast(cardEsPortero(card)
            ? 'Los porteros solo pueden colocarse en la tier PORTERO.'
            : 'Los jugadores de campo no pueden colocarse en la tier PORTERO.', 'error');
        } else if (existingCard && existingCard !== card && sourceSlot && !slotAceptaJugador(existingCard, sourceSlot)) {
          showToast('Ese hueco no es compatible con el jugador que ya está dentro.', 'error');
        } else {
          if (existingCard && existingCard !== card) {
            if (sourceSlot) {
              sourceSlot.appendChild(existingCard);
            } else {
              targetSlot.removeChild(existingCard);
            }
          }
          targetSlot.appendChild(card);
        }
      } else if (targetPool || (elemBelow && elemBelow.closest('.pool-section'))) {
        const sourceSlot = card.closest('.slot');
        if (sourceSlot) sourceSlot.removeChild(card);
      }

      document.querySelectorAll('.slot').forEach(s => s.classList.remove('drag-over'));
      renderPlayerPool(searchPlayer.value);
      updateProgress();

      setTimeout(() => { card._justDragged = false; }, 300);
    }
    currentDraggedCard = null;
  });
}

// Configuración de Drag & Drop y Auto-Scroll
let autoScrollInterval = null;
let lastClientY = 0;

function handleAutoScroll(clientY) {
  lastClientY = clientY;
  const EDGE_TOP = 120;       // px desde el borde superior donde activa scroll
  const EDGE_BOTTOM = 120;    // px desde el borde inferior donde activa scroll
  const MAX_SPEED = 22;       // px por frame máximo
  const MIN_SPEED = 4;        // px por frame mínimo

  clearInterval(autoScrollInterval);

  const viewH = window.innerHeight;

  if (clientY < EDGE_TOP) {
    // Cuanto más cerca del borde, más rápido (interpolación lineal)
    const ratio = 1 - (clientY / EDGE_TOP);
    const speed = MIN_SPEED + Math.round(ratio * (MAX_SPEED - MIN_SPEED));
    autoScrollInterval = setInterval(() => {
      window.scrollBy({ top: -speed, behavior: 'instant' });
    }, 16);
  } else if (clientY > viewH - EDGE_BOTTOM) {
    const ratio = 1 - ((viewH - clientY) / EDGE_BOTTOM);
    const speed = MIN_SPEED + Math.round(ratio * (MAX_SPEED - MIN_SPEED));
    autoScrollInterval = setInterval(() => {
      window.scrollBy({ top: speed, behavior: 'instant' });
    }, 16);
  }
}

function stopAutoScroll() {
  clearInterval(autoScrollInterval);
  autoScrollInterval = null;
}

function setupDragAndDrop() {
  // Auto-scroll continuo durante dragover en todo el documento
  document.addEventListener('dragover', (e) => {
    if (currentDraggedCard) {
      handleAutoScroll(e.clientY);
    }
  });

  document.addEventListener('dragstart', (e) => {
    if (e.target.classList.contains('player-card')) {
      currentDraggedCard = e.target;
      e.target.classList.add('dragging');
      e.dataTransfer.setData('text/plain', e.target.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
    }
  });

  document.addEventListener('dragend', (e) => {
    if (e.target.classList.contains('player-card')) {
      e.target.classList.remove('dragging');
      currentDraggedCard = null;
      stopAutoScroll();
      document.querySelectorAll('.slot').forEach(s => s.classList.remove('drag-over'));
      updateProgress();
    }
  });

  slots.forEach(slot => {
    slot.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      slot.classList.add('drag-over');
    });

    slot.addEventListener('dragleave', () => {
      slot.classList.remove('drag-over');
    });

    slot.addEventListener('drop', (e) => {
      e.preventDefault();
      slot.classList.remove('drag-over');

      if (!currentDraggedCard) return;

      const existingCard = slot.querySelector('.player-card');
      const sourceSlot = currentDraggedCard.closest('.slot');

      if (!slotAceptaJugador(currentDraggedCard, slot)) {
        showToast(cardEsPortero(currentDraggedCard)
          ? 'Los porteros solo pueden colocarse en la tier PORTERO.'
          : 'Los jugadores de campo no pueden colocarse en la tier PORTERO.', 'error');
        renderPlayerPool(searchPlayer.value);
        updateProgress();
        return;
      }

      if (existingCard && existingCard !== currentDraggedCard && sourceSlot && !slotAceptaJugador(existingCard, sourceSlot)) {
        showToast('Ese hueco no es compatible con el jugador que ya está dentro.', 'error');
        renderPlayerPool(searchPlayer.value);
        updateProgress();
        return;
      }

      if (existingCard && existingCard !== currentDraggedCard) {
        if (sourceSlot) {
          sourceSlot.appendChild(existingCard);
        } else {
          slot.removeChild(existingCard);
        }
      }

      slot.appendChild(currentDraggedCard);
      renderPlayerPool(searchPlayer.value);
      updateProgress();
    });
  });

  playerPool.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  });

  playerPool.addEventListener('drop', (e) => {
    e.preventDefault();
    if (currentDraggedCard) {
      const sourceSlot = currentDraggedCard.closest('.slot');
      if (sourceSlot) {
        sourceSlot.removeChild(currentDraggedCard);
      }
      renderPlayerPool(searchPlayer.value);
      updateProgress();
    }
  });
}

function updateProgress() {
  let filled = 0;
  slots.forEach(s => {
    if (s.querySelector('.player-card')) filled++;
  });

  slotsCountText.textContent = `${filled} / 24 casillas completadas`;
  const pct = Math.round((filled / 24) * 100);
  progressBar.style.width = `${pct}%`;
}

function setupEventListeners() {
  searchPlayer.addEventListener('input', (e) => {
    renderPlayerPool(e.target.value);
  });

  resetBtn.addEventListener('click', () => {
    if (confirm('¿Deseas vaciar todas las casillas del tablero?')) {
      slots.forEach(s => {
        const card = s.querySelector('.player-card');
        if (card) s.removeChild(card);
      });
      renderPlayerPool(searchPlayer.value);
      updateProgress();
    }
  });

  // Guardar y enviar voto definitivo (consume la clave)
  submitTierlistBtn.addEventListener('click', async () => {
    if (!currentVoter) {
      showToast('Debes identificarte con tu clave de acceso primero.', 'error');
      voterAuthModal.style.display = 'flex';
      return;
    }

    const votos = [];
    slots.forEach(slot => {
      const card = slot.querySelector('.player-card');
      if (card) {
        votos.push({
          idVotado: Number(card.dataset.id),
          tier: slot.dataset.tier,
          posicion: Number(slot.dataset.pos)
        });
      }
    });

    if (votos.length === 0) {
      showToast('Debes colocar al menos un jugador en el tablero.', 'error');
      return;
    }

    const confirmMsg = `¿Confirmas el envío definitivo de tu Tierlist como ${currentVoter.nombre}? Tu clave de acceso será consumida y no podrás volver a votar con ella.`;

    // El diálogo nativo hace perder el foco: no queremos que salte el escudo anti-capturas.
    captureGuard.suspended = true;
    const confirmado = confirm(confirmMsg);
    captureGuard.suspended = false;
    if (!confirmado) {
      ocultarEscudoCaptura();
      return;
    }

    try {
      submitTierlistBtn.disabled = true;
      submitTierlistBtn.textContent = 'Enviando...';

      const res = await fetch(`${API_BASE}/api/votos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idVotante: currentVoter.id_jugador,
          claveAcceso: currentVoter.clave,
          votos: votos
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar los votos.');

      sessionStorage.removeItem('current_voter');
      desactivarProteccionCapturas();
      alert(`¡Gracias ${currentVoter.nombre}! Tu Tierlist ha sido enviada al administrador y tu clave ha sido consumida.`);
      location.reload();
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
      submitTierlistBtn.disabled = false;
      submitTierlistBtn.textContent = 'Guardar y Enviar Mi Votación';
    }
  });
}

function showToast(msg, type = 'success') {
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  toast.classList.remove('hidden');

  setTimeout(() => {
    toast.classList.add('hidden');
  }, 4000);
}
