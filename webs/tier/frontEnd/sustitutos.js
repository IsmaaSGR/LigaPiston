// ==========================================
// Votación de Tierlist de SUSTITUTOS - Cliente Frontend
// ==========================================

const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';

let allPlayers = [];
let currentDraggedCard = null;
let currentVoter = null; // { id_jugador, nombre, foto_url, clave } — el votante es un jugador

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

const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;

// Inicialización
document.addEventListener('DOMContentLoaded', async () => {
  setupEventListeners();
  setupDragAndDrop();

  const estado = await obtenerEstadoTierlist();
  if (estado && estado.sustitutos && estado.sustitutos.abierta === false) {
    await mostrarTierlistDefinitiva(estado);
    return;
  }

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

  const board = document.querySelector('.tierlist-board');
  const poolSection = document.querySelector('.pool-section');
  const actionBar = document.querySelector('.action-bar');
  if (poolSection) poolSection.style.display = 'none';
  if (actionBar) actionBar.style.display = 'none';

  const h1 = document.querySelector('.main-header h1');
  if (h1) h1.textContent = 'Tierlist definitiva · Sustitutos';

  const banner = document.createElement('div');
  banner.className = 'definitiva-banner';
  banner.innerHTML = `
    <div>
      <span class="badge">Votación cerrada</span>
      <h2 style="margin-top:6px;">Tierlist definitiva de sustitutos</h2>
      <p class="definitiva-info"></p>
    </div>
    <a href="index.html" class="btn btn-secondary" style="text-decoration:none;">🏠 Volver al inicio</a>`;
  const info = banner.querySelector('.definitiva-info');
  if (info) {
    const fecha = estado.sustitutos.cerrada_en
      ? new Date(estado.sustitutos.cerrada_en).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })
      : '';
    info.textContent = fecha
      ? `Cerrada el ${fecha}. No hace falta clave: esta es la tierlist oficial de la temporada.`
      : 'No hace falta clave: esta es la tierlist oficial de la temporada.';
  }
  if (board) board.parentNode.insertBefore(banner, board);

  try {
    const res = await fetch(`${API_BASE}/api/tierlist-sustitutos/definitiva`);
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

// 1. Manejo del Login con la clave del jugador (la misma que usa para la tierlist normal)
function setupKeyAuth() {
  const savedVoter = sessionStorage.getItem('current_tierlist_sustitutos_voter');
  if (savedVoter) {
    try {
      currentVoter = JSON.parse(savedVoter);
      setVoterActive(currentVoter);
    } catch (e) {
      sessionStorage.removeItem('current_tierlist_sustitutos_voter');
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
      const res = await fetch(`${API_BASE}/api/tierlist-sustitutos/login`, {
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

      sessionStorage.setItem('current_tierlist_sustitutos_voter', JSON.stringify(currentVoter));
      setVoterActive(currentVoter);
      showToast(`¡Bienvenido ${currentVoter.nombre}! Ya puedes confeccionar tu Tierlist de sustitutos.`, 'success');
    } catch (err) {
      voterKeyError.textContent = err.message;
      voterKeyError.classList.remove('hidden');
    } finally {
      btnValidarClave.disabled = false;
      btnValidarClave.textContent = 'Entrar a Votar';
    }
  });
}

function setVoterActive(sustituto) {
  voterAuthModal.style.display = 'none';
  voterWelcomeBox.classList.remove('hidden');
  voterNameHeader.textContent = sustituto.nombre;
  voterAvatarHeader.src = `/api/foto/sustituto/${sustituto.id_sustituto}`;
  voterAvatarHeader.onerror = () => { voterAvatarHeader.src = DEFAULT_AVATAR; };
}

// 2. Cargar sustitutos registrados del backend
async function loadPlayers() {
  try {
    const res = await fetch(`${API_BASE}/api/sustitutos`);
    if (!res.ok) throw new Error('No se pudo conectar con el servidor.');
    allPlayers = await res.json();
    renderPlayerPool();
    updateProgress();
  } catch (err) {
    showToast('Error cargando sustitutos: ' + err.message, 'error');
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
    const isPlaced = slottedPlayerIds.has(p.id_sustituto);
    return matchesFilter && !isPlaced;
  });

  poolCounter.textContent = `${available.length} disponibles`;

  if (available.length === 0) {
    playerPool.innerHTML = '<div class="pool-empty">No hay sustitutos disponibles en el banquillo.</div>';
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
  card.dataset.id = player.id_sustituto;
  card.dataset.nombre = player.nombre;
  card.dataset.foto = `/api/foto/sustituto/${player.id_sustituto}`;

  const avatar = document.createElement('img');
  avatar.className = 'player-avatar';
  avatar.src = `/api/foto/sustituto/${player.id_sustituto}`;
  avatar.alt = player.nombre;
  avatar.onerror = () => { avatar.src = DEFAULT_AVATAR; };

  const name = document.createElement('span');
  name.className = 'player-name';
  name.textContent = player.nombre;
  name.title = player.nombre;

  card.appendChild(avatar);
  card.appendChild(name);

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
      const firstFreeSlot = Array.from(slots).find(s => !s.querySelector('.player-card'));
      if (firstFreeSlot) {
        firstFreeSlot.appendChild(card);
        renderPlayerPool(searchPlayer.value);
        updateProgress();
      }
    }
  });

  // 2. Soporte táctil móvil Touch Drag & Drop
  setupTouchDragForCard(card);

  return card;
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

        if (existingCard && existingCard !== card) {
          if (sourceSlot) {
            sourceSlot.appendChild(existingCard);
          } else {
            targetSlot.removeChild(existingCard);
          }
        }
        targetSlot.appendChild(card);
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

      if (existingCard && existingCard !== currentDraggedCard) {
        const sourceSlot = currentDraggedCard.closest('.slot');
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

  // Guardar y enviar voto definitivo (un voto de sustitutos por jugador)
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
      showToast('Debes colocar al menos un sustituto en el tablero.', 'error');
      return;
    }

    const confirmMsg = `¿Confirmas el envío definitivo de tu Tierlist de sustitutos como ${currentVoter.nombre}? Solo puedes votar esta tierlist una vez.`;
    if (!confirm(confirmMsg)) return;

    try {
      submitTierlistBtn.disabled = true;
      submitTierlistBtn.textContent = 'Enviando...';

      const res = await fetch(`${API_BASE}/api/sustitutos/votos`, {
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

      sessionStorage.removeItem('current_tierlist_sustitutos_voter');
      alert(`¡Gracias ${currentVoter.nombre}! Tu Tierlist de sustitutos ha sido enviada al administrador.`);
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
