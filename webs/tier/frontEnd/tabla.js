// ==========================================
// TABLA DE CLASIFICACIÓN EN DIRECTO
// Refresca cada 5 s los resultados en curso
// ==========================================

const API = '/api/tabla';
const tablaBody = document.getElementById('tablaBody');
const liveMatches = document.getElementById('liveMatches');
const livePill = document.getElementById('livePill');
const liveText = document.getElementById('liveText');
const updated = document.getElementById('updated');

const COLORES = [
  'linear-gradient(135deg,#38bdf8,#2563eb)',
  'linear-gradient(135deg,#34d399,#059669)',
  'linear-gradient(135deg,#fbbf24,#d97706)',
  'linear-gradient(135deg,#f472b6,#db2777)',
  'linear-gradient(135deg,#a78bfa,#7c3aed)'
];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[c]);
}

function initials(nombre) {
  return String(nombre || '?')
    .trim()
    .split(/\s+/)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function colorEquipo(id) {
  return COLORES[(Number(id) - 1) % COLORES.length];
}

function renderForma(forma = []) {
  const items = [];
  for (let i = 0; i < 5; i++) {
    const r = forma[i];
    if (!r) {
      items.push('<span class="f empty">·</span>');
    } else {
      const cls = r === 'V' ? 'V' : r === 'E' ? 'E' : 'D';
      items.push(`<span class="f ${cls}">${cls}</span>`);
    }
  }
  return `<div class="forma">${items.join('')}</div>`;
}

function renderLive(enVivo = []) {
  if (!enVivo.length) {
    liveMatches.classList.add('hidden');
    liveMatches.innerHTML = '';
    livePill.classList.remove('activo');
    liveText.textContent = 'Sin partidos en curso';
    return;
  }

  livePill.classList.add('activo');
  liveText.textContent = `${enVivo.length} ${enVivo.length === 1 ? 'partido en directo' : 'partidos en directo'}`;

  liveMatches.classList.remove('hidden');
  liveMatches.innerHTML = enVivo.map(p => `
    <div class="live-card">
      <div>
        <div class="mini">● EN VIVO · J${p.jornada} · ${p.minuto}'</div>
        <div class="names">${escapeHtml(p.local)}<br>${escapeHtml(p.visitante)}</div>
      </div>
      <div class="score">${p.goles_local} : ${p.goles_visitante}</div>
    </div>
  `).join('');
}

function renderTabla(clasificacion = []) {
  if (!clasificacion.length) {
    tablaBody.innerHTML = '<tr><td colspan="11" style="color:var(--muted);padding:26px;">No hay equipos registrados.</td></tr>';
    return;
  }

  tablaBody.innerHTML = clasificacion.map(e => {
    const dgClass = e.dg > 0 ? 'positiva' : e.dg < 0 ? 'negativa' : '';
    const dgText = e.dg > 0 ? `+${e.dg}` : e.dg;
    const liveTag = e.en_vivo > 0 ? '<span class="live-tag">LIVE</span>' : '';
    return `
      <tr class="team-row" data-equipo="${e.id_equipo}" tabindex="0" role="button" aria-label="Ver estadísticas de ${escapeHtml(e.nombre)}">
        <td class="pos-col"><span class="pos pos-${e.posicion}">${e.posicion}</span></td>
        <td class="team-col">
          <div class="team">
            <span class="badge" style="background:${colorEquipo(e.id_equipo)}">${escapeHtml(initials(e.nombre))}</span>
            <span class="team-name">${escapeHtml(e.nombre)}${liveTag}</span>
          </div>
        </td>
        <td>${e.pj}</td>
        <td class="col-stats">${e.pg}</td>
        <td class="col-stats">${e.pe}</td>
        <td class="col-stats">${e.pp}</td>
        <td class="col-stats">${e.gf}</td>
        <td class="col-stats">${e.gc}</td>
        <td class="dg ${dgClass}">${dgText}</td>
        <td class="col-stats">${renderForma(e.forma)}</td>
        <td class="pts">${e.puntos}</td>
      </tr>
    `;
  }).join('');
}

const teamModal = document.getElementById('teamModal');
const teamModalBody = document.getElementById('teamModalBody');
const teamModalTitle = document.getElementById('teamModalTitle');

function cerrarEquipo() {
  teamModal.classList.add('hidden');
  teamModalBody.innerHTML = '';
}

function numero(valor) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function renderJugadoresEquipo(equipo, jugadores) {
  teamModalTitle.textContent = `${equipo.nombre} · estadísticas por jugador`;
  if (!jugadores.length) {
    teamModalBody.innerHTML = '<p style="color:var(--muted)">Este equipo todavía no tiene jugadores asignados.</p>';
    return;
  }

  teamModalBody.innerHTML = `<div class="player-list">${jugadores.map(j => `
    <div class="player-row">
      ${j.foto_url
        ? `<img src="${escapeHtml(j.foto_url)}" alt="${escapeHtml(j.nombre)}" onerror="this.style.display='none'">`
        : `<span class="ph">${escapeHtml(initials(j.nombre))}</span>`}
      <div class="info">
        <strong>${escapeHtml(j.nombre)}${j.rol === 'PORTERO' ? ' 🧤' : ''}</strong>
        <span>${j.rol === 'PORTERO' ? 'Portero' : 'Jugador de campo'}${j.tier ? ` · Tier ${escapeHtml(String(j.tier))}` : ''}</span>
      </div>
      <div class="player-stats">
        <div class="stat"><b>${numero(j.pj)}</b><span>PJ</span></div>
        <div class="stat"><b>${numero(j.goles)}</b><span>Goles</span></div>
        <div class="stat"><b>${numero(j.asistencias)}</b><span>Asist.</span></div>
        <div class="stat"><b>${numero(j.amarillas)}</b><span>🟨</span></div>
        <div class="stat"><b>${numero(j.rojas)}</b><span>🟥</span></div>
        <div class="stat"><b>${numero(j.mvp)}</b><span>MVP</span></div>
      </div>
    </div>
  `).join('')}</div>`;
}

async function abrirEquipo(idEquipo) {
  teamModalTitle.textContent = 'Cargando equipo...';
  teamModalBody.innerHTML = '<p style="color:var(--muted)">Cargando estadísticas...</p>';
  teamModal.classList.remove('hidden');
  try {
    const res = await fetch(`/api/tabla/equipo/${idEquipo}?t=${Date.now()}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    renderJugadoresEquipo(data.equipo, data.jugadores || []);
  } catch (err) {
    teamModalBody.innerHTML = `<p style="color:#fca5a5">No se pudieron cargar las estadísticas: ${escapeHtml(err.message)}</p>`;
  }
}

tablaBody.addEventListener('click', e => {
  const fila = e.target.closest('tr.team-row');
  if (fila) abrirEquipo(fila.dataset.equipo);
});
tablaBody.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const fila = e.target.closest('tr.team-row');
  if (fila) {
    e.preventDefault();
    abrirEquipo(fila.dataset.equipo);
  }
});
document.getElementById('teamModalClose').onclick = cerrarEquipo;
teamModal.addEventListener('click', e => {
  if (e.target === teamModal) cerrarEquipo();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !teamModal.classList.contains('hidden')) cerrarEquipo();
});

async function cargar() {
  try {
    const res = await fetch(`${API}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Error ${res.status}`);
    const data = await res.json();

    renderLive(data.en_vivo || []);
    renderTabla(data.clasificacion || []);

    const hora = new Date(data.actualizado || Date.now()).toLocaleTimeString('es-ES', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    updated.textContent = `Actualizado ${hora} · se refresca cada 5 s`;
  } catch (err) {
    updated.textContent = 'Error al actualizar';
    tablaBody.innerHTML = `<tr><td colspan="11" class="error">No se pudo cargar la clasificación: ${escapeHtml(err.message)}</td></tr>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  cargar();
  setInterval(cargar, 5000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) cargar();
  });
});
