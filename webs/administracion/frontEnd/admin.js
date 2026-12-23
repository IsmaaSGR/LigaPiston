// ==========================================
// Panel de Administración - Cliente Frontend
// ==========================================
const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3002' : '';
let adminToken = null;

const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const loginScreen = $('loginScreen');
const adminPanel = $('adminPanel');
const adminLoginForm = $('adminLoginForm');
const adminLoginError = $('adminLoginError');
const adminTabs = $$('.admin-tab');
const panelSections = $$('.panel-section');

const toast = (msg, type = 'success') => {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
};

async function fetchJson(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
  const res = await fetch(`${API_BASE}${url}`, { headers, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// LOGIN
adminLoginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const user = $('adminUser').value.trim();
  const pass = $('adminPass').value;
  try {
    const data = await fetchJson('/api/admin/login', { method: 'POST', body: JSON.stringify({ username: user, password: pass }) });
    adminToken = data.token;
    loginScreen.classList.add('hidden');
    adminPanel.classList.remove('hidden');
    toast('Bienvenido, ' + data.user);
    cargarTodo();
  } catch (err) {
    adminLoginError.textContent = err.message;
    adminLoginError.classList.remove('hidden');
  }
});

// TABS
adminTabs.forEach(tab => tab.addEventListener('click', () => {
  adminTabs.forEach(t => t.classList.remove('active'));
  panelSections.forEach(s => s.classList.remove('active'));
  tab.classList.add('active');
  $(`section-${tab.dataset.tab}`).classList.add('active');
}));

// CARGA INICIAL
async function cargarTodo() {
  await Promise.all([
    cargarTemporadas(),
    cargarCalendario(),
    cargarEquipos(),
    cargarJugadores(),
    cargarSustitutos(),
    cargarParticipantes(),
    cargarPartidosCorreccion(),
    cargarEstadoTierlistJugadores(),
    cargarPendientesJugadores(),
    cargarDefinitivaJugadores(),
    cargarEstadoTierlistSustitutos(),
    cargarPendientesSustitutos(),
    cargarDefinitivaSustitutos()
  ]);
}

// ==========================================
// TEMPORADAS
// ==========================================
async function cargarTemporadas() {
  try {
    const data = await fetchJson('/api/admin/temporadas');
    const active = data.activeDatabase;
    const list = $('temporadasList');
    list.innerHTML = data.seasons.map(s => `
      <div class="pending-card" style="display:flex;justify-content:space-between;align-items:center;">
        <div>
          <strong>${s.label} (${s.name})</strong>
          ${s.isActive ? ' <span style="color:var(--accent-green);font-weight:700;">● ACTIVA</span>' : ''}
        </div>
        <div style="display:flex;gap:8px;">
          ${!s.isActive ? `<button class="btn btn-small btn-primary" onclick="activarTemporada('${s.name}')">Activar</button>` : ''}
          <button class="btn btn-small btn-danger" onclick="resetTemporada('${s.name}')" ${s.isActive ? 'disabled' : ''}>Reset</button>
        </div>
      </div>
    `).join('');
    $('copiarDeTemporada').innerHTML = '<option value="">-- No copiar --</option>' + data.seasons.filter(s => s.name !== active).map(s => `<option value="${s.name}">${s.label} (${s.name})</option>`).join('');
  } catch (err) { toast(err.message, 'error'); }
}

window.activarTemporada = async nombre => {
  if (!confirm(`Activar temporada "${nombre}"?`)) return;
  try { await fetchJson('/api/admin/temporadas/activar', { method: 'POST', body: JSON.stringify({ nombre }) }); toast('Temporada activada'); cargarTemporadas(); }
  catch (err) { toast(err.message, 'error'); }
};

window.resetTemporada = async nombre => {
  if (!confirm(`RESETear temporada "${nombre}"? Se borrarán partidos, jornadas, eventos y clasificación.`)) return;
  const conservar = confirm('¿Conservar roster (jugadores/equipos)?');
  try { await fetchJson('/api/admin/temporadas/reset', { method: 'POST', body: JSON.stringify({ nombre, conservarRoster: conservar }) }); toast('Temporada reseteada'); cargarTemporadas(); }
  catch (err) { toast(err.message, 'error'); }
};

$('btnCrearTemporada').addEventListener('click', async () => {
  const nombre = $('nuevaTemporadaNombre').value.trim();
  const label = $('nuevaTemporadaLabel').value.trim() || nombre;
  const copiarDe = $('copiarDeTemporada').value || null;
  if (!nombre) return toast('Nombre requerido', 'error');
  try { await fetchJson('/api/admin/temporadas/crear', { method: 'POST', body: JSON.stringify({ nombre, label, copiarDe }) }); toast('Temporada creada'); $('nuevaTemporadaNombre').value=''; $('nuevaTemporadaLabel').value=''; cargarTemporadas(); }
  catch (err) { toast(err.message, 'error'); }
});

// ==========================================
// CALENDARIO
// ==========================================
async function cargarCalendario() {
  try {
    const jornadas = await fetchJson('/api/calendario');
    const cont = $('calendarioAdmin');
    if (!jornadas.length) { cont.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">No hay calendario generado.</p>'; return; }
    cont.innerHTML = jornadas.map(j => `
      <div class="jornada-block">
        <div class="jornada-header"><span class="jornada-title">Jornada ${j.numero_jornada}</span><span style="color:var(--text-muted);font-size:12px;">${j.fecha ? new Date(j.fecha).toLocaleDateString('es-ES') : ''}</span></div>
        ${j.partidos.map(p => `
          <div class="match-row">
            <div class="match-info"><div class="match-teams">${p.local} <span class="match-score">${p.goles_local !== null ? `${p.goles_local} - ${p.goles_visitante}` : 'vs'}</span> ${p.visitante}</div></div>
            <span class="match-status status-${p.estado}">${p.estado}</span>
            <div class="match-actions">
              <button class="btn btn-icon-small btn-secondary" onclick="editarPartido(${p.id_partido})">✏️</button>
              <button class="btn btn-icon-small btn-danger" onclick="eliminarPartido(${p.id_partido})">🗑</button>
            </div>
          </div>
        `).join('')}
      </div>
    `).join('');
  } catch (err) { toast(err.message, 'error'); }
}

$('btnGenerarCalendario').addEventListener('click', async () => {
  const num = prompt('Número de jornadas (12, 15 o 18):', '12');
  if (!num) return;
  const fecha = prompt('Fecha inicio (YYYY-MM-DD):', new Date().toISOString().split('T')[0]);
  try { await fetchJson('/api/admin/calendario/generar', { method: 'POST', body: JSON.stringify({ numJornadas: Number(num), fechaInicio: fecha }) }); toast('Calendario generado'); cargarCalendario(); cargarPartidosCorreccion(); }
  catch (err) { toast(err.message, 'error'); }
});

window.editarPartido = id => { /* TODO: modal editar */ toast('Pendiente', 'warning'); };
window.eliminarPartido = async id => { if (!confirm('Eliminar partido?')) return; try { await fetchJson(`/api/admin/partido/${id}`, { method: 'DELETE' }); toast('Eliminado'); cargarCalendario(); } catch(e){ toast(e.message,'error'); } };

// ==========================================
// EQUIPOS
// ==========================================
async function cargarEquipos() {
  try {
    const equipos = await fetchJson('/api/equipos');
    const cont = $('equiposAdmin');
    cont.innerHTML = equipos.map(eq => `
      <div class="equipo-card">
        <div class="equipo-header"><h3 class="equipo-title">${eq.nombre}</h3><span style="color:var(--text-muted);font-size:12px;">${eq.jugadores.length}/6 jugadores</span></div>
        <div class="equipo-grid">
          ${eq.jugadores.map(j => `
            <div class="equipo-player" data-id="${j.id_jugador}">
              <div class="player-avatar" style="margin:0 auto 8px;">${j.id_jugador ? `<img src="/api/foto/jugador/${j.id_jugador}" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">` : SharedUtils.getInitials(j.nombre)}</div>
              <div class="player-name" style="font-size:12px;text-align:center;">${j.nombre}</div>
              <span style="font-size:10px;color:var(--text-muted);">${j.tier ? `T${j.tier}-P${j.posicion_tier}` : 'Sin tier'}</span>
            </div>
          `).join('')}
          ${Array(6 - eq.jugadores.length).fill(0).map((_,i) => `<div class="equipo-player hidden" data-placeholder="${i}"><div class="player-avatar" style="margin:0 auto 8px;">+</div><div style="font-size:12px;color:var(--text-muted);">Vacante</div></div>`).join('')}
        </div>
      </div>
    `).join('');

    // Drag & drop simple para asignar jugadores
    // (Versión completa requeriría más lógica, aquí solo estructura)
  } catch (err) { toast(err.message, 'error'); }
}

$('btnGuardarEquipos').addEventListener('click', async () => {
  // En versión completa: recopilar equipos del DOM y enviar
  toast('Guardar equipos - implementar drag&drop completo', 'warning');
});

// ==========================================
// JUGADORES
// ==========================================
async function cargarJugadores() {
  try {
    const data = await fetchJson('/api/admin/jugadores');
    $('jugadoresList').innerHTML = `
      <table class="admin-table">
        <thead><tr><th>Foto</th><th>Nombre</th><th>Rol</th><th>Tier</th><th>Clave voto</th><th>Votado</th><th>Acciones</th></tr></thead>
        <tbody>${data.map(j => `
          <tr>
            <td>${j.id_jugador ? `<img src="/api/foto/jugador/${j.id_jugador}" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">` : '<span style="color:var(--text-muted);">—</span>'}</td>
            <td>${j.nombre}</td>
            <td><span style="background:var(--panel);padding:2px 8px;border-radius:4px;font-size:11px;">${j.rol}</span></td>
            <td>${j.tier ? `T${j.tier} #${j.posicion_tier}` : '<span style="color:var(--text-muted);">—</span>'}</td>
            <td><code style="font-size:11px;">${j.clave_votacion || '—'}</code></td>
            <td>${j.voto_completado ? '✅' : '❌'}</td>
            <td>
              <div class="admin-actions">
                <button class="btn btn-icon-small btn-secondary" onclick="generarClaveJugador(${j.id_jugador})" title="Generar clave">🔑</button>
                <button class="btn btn-icon-small btn-secondary" onclick="cambiarRolJugador(${j.id_jugador}, '${j.rol}')" title="Cambiar rol">🔄</button>
                <button class="btn btn-icon-small btn-danger" onclick="borrarJugador(${j.id_jugador})" title="Borrar">🗑</button>
              </div>
            </td>
          </tr>
        `).join('')}</tbody>
      </table>
    `;
  } catch (err) { toast(err.message, 'error'); }
}

$('formCrearJugador').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nombre = $('jugadorNombre').value.trim();
  const rol = $('jugadorRol').value;
  const foto = $('jugadorFoto').files[0];
  if (!nombre) return toast('Nombre requerido', 'error');
  try {
    const formData = new FormData();
    formData.append('nombre', nombre);
    formData.append('rol', rol);
    if (foto) formData.append('foto', foto);
    const res = await fetch(`${API_BASE}/api/admin/jugador`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al crear');
    toast('Jugador creado: ' + data.nombre);
    $('formCrearJugador').reset();
    cargarJugadores();
  } catch (err) { toast(err.message, 'error'); }
});

window.generarClaveJugador = async (id) => {
  try {
    const data = await fetchJson(`/api/admin/jugador/${id}/generar-clave`, { method: 'POST' });
    toast('Clave generada: ' + data.clave_votacion);
    cargarJugadores();
  } catch (err) { toast(err.message, 'error'); }
};

window.cambiarRolJugador = async (id, rolActual) => {
  const nuevoRol = rolActual === 'PORTERO' ? 'CAMPO' : 'PORTERO';
  if (!confirm(`Cambiar rol a ${nuevoRol}? (reseteará su tier)`)) return;
  try {
    await fetchJson(`/api/admin/jugador/${id}/rol`, { method: 'PUT', body: JSON.stringify({ rol: nuevoRol }) });
    toast('Rol cambiado a ' + nuevoRol);
    cargarJugadores();
  } catch (err) { toast(err.message, 'error'); }
};

window.borrarJugador = async (id) => {
  if (!confirm('Borrar jugador?')) return;
  try {
    await fetchJson(`/api/admin/jugador/${id}`, { method: 'DELETE' });
    toast('Borrado');
    cargarJugadores();
  } catch (err) { toast(err.message, 'error'); }
};

// ==========================================
// SUSTITUTOS
// ==========================================
async function cargarSustitutos() {
  try {
    const data = await fetchJson('/api/admin/sustitutos');
    $('sustitutosList').innerHTML = `
      <table class="admin-table">
        <thead><tr><th>Foto</th><th>Nombre</th><th>Rol</th><th>Árbitro</th><th>Tier</th><th>Clave voto</th><th>Votado</th><th>Acciones</th></tr></thead>
        <tbody>${data.map(s => `
          <tr>
            <td>${s.id_sustituto ? `<img src="/api/foto/sustituto/${s.id_sustituto}" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">` : '<span style="color:var(--text-muted);">—</span>'}</td>
            <td>${s.nombre}</td>
            <td><span style="background:var(--panel);padding:2px 8px;border-radius:4px;font-size:11px;">${s.rol}</span></td>
            <td>${s.arbitro ? '✅ Sí' : '❌ No'}</td>
            <td>${s.tier ? `T${s.tier} #${s.posicion_tier}` : '<span style="color:var(--text-muted);">—</span>'}</td>
            <td><code style="font-size:11px;">${s.clave_votacion || '—'}</code></td>
            <td>${s.voto_completado ? '✅' : '❌'}</td>
            <td>
              <div class="admin-actions">
                <button class="btn btn-icon-small btn-secondary" onclick="generarClaveSustituto(${s.id_sustituto})" title="Generar clave">🔑</button>
                <button class="btn btn-icon-small btn-secondary" onclick="cambiarRolSustituto(${s.id_sustituto}, '${s.rol}')" title="Cambiar rol">🔄</button>
                <button class="btn btn-icon-small btn-secondary" onclick="toggleArbitroSustituto(${s.id_sustituto}, ${s.arbitro})" title="Toggle árbitro">${s.arbitro ? '🎯' : '🚫'}</button>
                <button class="btn btn-icon-small btn-danger" onclick="borrarSustituto(${s.id_sustituto})" title="Borrar">🗑</button>
              </div>
            </td>
          </tr>
        `).join('')}</tbody>
      </table>
    `;
  } catch (err) { toast(err.message, 'error'); }
}

$('formCrearSustituto').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nombre = $('sustitutoNombre').value.trim();
  const rol = $('sustitutoRol').value;
  const arbitro = $('sustitutoArbitro').checked ? 1 : 0;
  const foto = $('sustitutoFoto').files[0];
  if (!nombre) return toast('Nombre requerido', 'error');
  try {
    const formData = new FormData();
    formData.append('nombre', nombre);
    formData.append('rol', rol);
    formData.append('arbitro', arbitro);
    if (foto) formData.append('foto', foto);
    const res = await fetch(`${API_BASE}/api/admin/sustituto`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al crear');
    toast('Sustituto creado: ' + data.nombre);
    $('formCrearSustituto').reset();
    cargarSustitutos();
  } catch (err) { toast(err.message, 'error'); }
});

window.generarClaveSustituto = async (id) => {
  try {
    const data = await fetchJson(`/api/admin/sustituto/${id}/generar-clave`, { method: 'POST' });
    toast('Clave generada: ' + data.clave_votacion);
    cargarSustitutos();
  } catch (err) { toast(err.message, 'error'); }
};

window.cambiarRolSustituto = async (id, rolActual) => {
  const nuevoRol = rolActual === 'PORTERO' ? 'CAMPO' : 'PORTERO';
  if (!confirm(`Cambiar rol a ${nuevoRol}? (reseteará su tier)`)) return;
  try {
    await fetchJson(`/api/admin/sustituto/${id}/rol`, { method: 'PUT', body: JSON.stringify({ rol: nuevoRol }) });
    toast('Rol cambiado a ' + nuevoRol);
    cargarSustitutos();
  } catch (err) { toast(err.message, 'error'); }
};

window.toggleArbitroSustituto = async (id, actual) => {
  const nuevo = actual ? 0 : 1;
  try {
    await fetchJson(`/api/admin/sustituto/${id}/arbitro`, { method: 'PUT', body: JSON.stringify({ arbitro: nuevo }) });
    toast(nuevo ? 'Ahora puede ser árbitro' : 'Ya no es árbitro');
    cargarSustitutos();
  } catch (err) { toast(err.message, 'error'); }
};

window.borrarSustituto = async (id) => {
  if (!confirm('Borrar sustituto?')) return;
  try {
    await fetchJson(`/api/admin/sustituto/${id}`, { method: 'DELETE' });
    toast('Borrado');
    cargarSustitutos();
  } catch (err) { toast(err.message, 'error'); }
};

// ==========================================
// PARTICIPANTES
// ==========================================
async function cargarParticipantes() {
  try {
    const data = await fetchJson('/api/admin/participantes');
    $('participantesList').innerHTML = `
      <table class="admin-table">
        <thead><tr><th>Nombre</th><th>Árbitro</th><th>Acciones</th></tr></thead>
        <tbody>${data.map(p => `<tr><td>${p.nombre}</td><td>${p.arbitro ? '✅ Sí' : '❌ No'}</td><td><div class="admin-actions"><button class="btn btn-icon-small btn-secondary" onclick="editarParticipante(${p.id_participante}, '${p.nombre}', ${p.arbitro})">✏️</button><button class="btn btn-icon-small btn-danger" onclick="borrarParticipante(${p.id_participante})">🗑</button></div></td></tr>`).join('')}</tbody>
      </table>
    `;
  } catch (err) { toast(err.message, 'error'); }
}

$('btnCrearParticipante').addEventListener('click', async () => {
  const nombre = $('nuevoParticipanteNombre').value.trim();
  const arbitro = $('nuevoParticipanteArbitro').checked;
  if (!nombre) return toast('Nombre requerido', 'error');
  try { await fetchJson('/api/admin/participantes', { method: 'POST', body: JSON.stringify({ nombre, arbitro }) }); toast('Creado'); $('nuevoParticipanteNombre').value=''; $('nuevoParticipanteArbitro').checked=false; cargarParticipantes(); }
  catch (err) { toast(err.message, 'error'); }
});

window.editarParticipante = async (id, nombre, arbitro) => {
  const nuevo = prompt('Nuevo nombre:', nombre);
  if (nuevo === null || nuevo.trim() === '') return;
  const nuevoArbitro = confirm('¿Puede ser árbitro?') ? 1 : 0;
  try { await fetchJson(`/api/admin/participantes/${id}`, { method: 'PUT', body: JSON.stringify({ nombre: nuevo.trim(), arbitro: nuevoArbitro }) }); toast('Actualizado'); cargarParticipantes(); }
  catch (err) { toast(err.message, 'error'); }
};

window.borrarParticipante = async id => { if (!confirm('Borrar?')) return; try { await fetchJson(`/api/admin/participantes/${id}`, { method: 'DELETE' }); toast('Borrado'); cargarParticipantes(); } catch(e){ toast(e.message,'error'); } };

// ==========================================
// CORRECCIONES
// ==========================================
async function cargarPartidosCorreccion() {
  try {
    const data = await fetchJson('/api/admin/partidos');
    $('correccionPartidoSelect').innerHTML = '<option value="">-- Seleccionar partido --</option>' + data.map(p => `<option value="${p.id_partido}">${p.local_nombre} vs ${p.visitante_nombre} (J${p.id_jornada}) - ${p.estado}</option>`).join('');
  } catch (err) { toast(err.message, 'error'); }
}

$('correccionPartidoSelect').addEventListener('change', async () => {
  const id = $('correccionPartidoSelect').value;
  if (!id) return $('correccionEventos').classList.add('hidden');
  try {
    const [eventos, alineaciones] = await Promise.all([
      fetchJson(`/api/admin/partido/${id}/eventos`),
      fetchJson(`/api/arbitro/partido/${id}/alineaciones`)
    ]);
    $('correccionEventos').classList.remove('hidden');
    $('correccionEventosList').innerHTML = eventos.map(e => `
      <div class="pending-card" style="display:flex;justify-content:space-between;align-items:center;">
        <div><strong>${e.nombre_jugador}</strong> (${e.nombre_equipo}) - ${e.tipo} min ${e.minuto}</div>
        <button class="btn btn-icon-small btn-danger" onclick="borrarEventoCorreccion(${e.id_evento})">🗑</button>
      </div>
    `).join('');
    // Rellenar selects
    const alinOpts = alineaciones.map(a => `<option value="${a.id_alineacion}">${a.nombre_jugador} (${a.tipo_convocado})</option>`).join('');
    $('corrEventoAlineacion').innerHTML = '<option value="">-- Jugador --</option>' + alinOpts;
    $('corrEventoAsistencia').innerHTML = '<option value="">-- Sin asistencia --</option>' + alinOpts;
    const [partido] = await fetchJson(`/api/admin/partidos`).then(r => r.filter(p => p.id_partido == id));
    if (partido) {
      $('corrEventoEquipo').innerHTML = `<option value="${partido.id_local}">${partido.local_nombre}</option><option value="${partido.id_visitante}">${partido.visitante_nombre}</option>`;
    }
  } catch (err) { toast(err.message, 'error'); }
});

window.borrarEventoCorreccion = async id => {
  if (!confirm('Borrar evento?')) return;
  try { await fetchJson(`/api/admin/evento/${id}`, { method: 'DELETE' }); toast('Borrado'); $('correccionPartidoSelect').dispatchEvent(new Event('change')); }
  catch (err) { toast(err.message, 'error'); }
};

$('btnAñadirEventoCorreccion').addEventListener('click', async () => {
  const idPartido = $('correccionPartidoSelect').value;
  const body = { idAlineacion: Number($('corrEventoAlineacion').value), idEquipo: Number($('corrEventoEquipo').value), tipo: $('corrEventoTipo').value, minuto: Number($('corrEventoMinuto').value) };
  const asist = $('corrEventoAsistencia').value; if (asist) body.idAlineacionAsistencia = Number(asist);
  if (!body.idAlineacion || !body.idEquipo || !body.tipo || !body.minuto) return toast('Completa todos los campos', 'error');
  try { await fetchJson(`/api/admin/partido/${idPartido}/evento`, { method: 'POST', body: JSON.stringify(body) }); toast('Evento añadido'); $('correccionPartidoSelect').dispatchEvent(new Event('change')); }
  catch (err) { toast(err.message, 'error'); }
});

// ==========================================
// TIERLIST JUGADORES
// ==========================================
async function cargarEstadoTierlistJugadores() {
  try {
    const data = await fetchJson('/api/tierlist/estado');
    $('tierlistJugadoresEstado').innerHTML = `<strong>Jugadores:</strong> ${data.jugadores.abierta ? '🟢 ABIERTA' : '🔴 CERRADA'} ${data.jugadores.cerrada_en ? ` (cerrada: ${new Date(data.jugadores.cerrada_en).toLocaleString()})` : ''} | Definitiva: ${data.jugadores.definitiva_disponible ? '✅ Disponible' : '❌ No calculada'}`;
  } catch (err) { console.error(err); }
}

$('btnAbrirTierlistJugadores').addEventListener('click', async () => {
  try { await fetchJson('/api/admin/tierlist/estado', { method: 'POST', body: JSON.stringify({ tipo: 'jugadores', abierta: true }) }); toast('Abierta'); cargarEstadoTierlistJugadores(); cargarPendientesJugadores(); }
  catch (err) { toast(err.message, 'error'); }
});

$('btnCerrarTierlistJugadores').addEventListener('click', async () => {
  if (!confirm('Cerrar votación y calcular definitiva?')) return;
  try { await fetchJson('/api/admin/tierlist/estado', { method: 'POST', body: JSON.stringify({ tipo: 'jugadores', abierta: false }) }); toast('Cerrada y calculada'); cargarEstadoTierlistJugadores(); cargarPendientesJugadores(); cargarDefinitivaJugadores(); }
  catch (err) { toast(err.message, 'error'); }
});

$('btnCalcularTierlistJugadores').addEventListener('click', async () => {
  try { await fetchJson('/api/admin/calcular-tierlist', { method: 'POST' }); toast('Calculada'); cargarEstadoTierlistJugadores(); cargarDefinitivaJugadores(); }
  catch (err) { toast(err.message, 'error'); }
});

async function cargarPendientesJugadores() {
  try {
    const data = await fetchJson('/api/admin/tierlists/pendientes');
    // Primero renderizamos la estructura básica
    $('pendientesJugadores').innerHTML = data.map(p => `
      <div class="pending-card" data-id="${p.id_envio}">
        <div class="pending-header">
          <div class="pending-voter"><div class="pending-avatar">${p.foto_votante ? `<img src="${p.foto_votante}">` : SharedUtils.getInitials(p.nombre_votante)}</div><div><strong>${p.nombre_votante}</strong><br><small>${new Date(p.fecha_envio).toLocaleString()}</small></div></div>
          <span style="background:var(--warning);color:#422006;padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;">${p.total_votos} votos</span>
        </div>
        <div class="pending-details" id="details-${p.id_envio}">Cargando...</div>
        <div class="pending-actions">
          <button class="btn btn-small btn-primary" onclick="aprobarTierlist(${p.id_envio})">✅ Aprobar</button>
          <button class="btn btn-small btn-danger" onclick="rechazarTierlist(${p.id_envio})">❌ Rechazar</button>
        </div>
      </div>
    `).join('');
    // Luego cargamos los detalles de cada uno en paralelo
    await Promise.all(data.map(async p => {
      try {
        const detalle = await fetchJson(`/api/admin/tierlists/${p.id_envio}`);
        $(`#details-${p.id_envio}`).innerHTML = detalle.map(v => `<div class="pending-vote"><span class="vote-tier tier-${v.tier}">T${v.tier}</span><span class="vote-player">${v.nombre_jugador}</span></div>`).join('');
      } catch (e) {
        $(`#details-${p.id_envio}`).innerHTML = '<span style="color:var(--red);">Error al cargar detalle</span>';
      }
    }));
  } catch (err) { console.error(err); }
}

window.aprobarTierlist = async id => { try { await fetchJson(`/api/admin/tierlists/${id}/aprobar`, { method: 'POST' }); toast('Aprobada'); cargarPendientesJugadores(); cargarDefinitivaJugadores(); } catch(e){ toast(e.message,'error'); } };
window.rechazarTierlist = async id => { if(!confirm('Rechazar?')) return; try{ await fetchJson(`/api/admin/tierlists/${id}/rechazar`, { method: 'POST' }); toast('Rechazada'); cargarPendientesJugadores(); } catch(e){ toast(e.message,'error'); } };

async function cargarDefinitivaJugadores() {
  try {
    const data = await fetchJson('/api/tierlist/definitiva');
    TierBoard.render($('definitivaJugadores'), data);
  } catch (err) { console.error(err); }
}

// ==========================================
// TIERLIST SUSTITUTOS
// ==========================================
async function cargarEstadoTierlistSustitutos() {
  try {
    const data = await fetchJson('/api/tierlist/estado');
    $('tierlistSustitutosEstado').innerHTML = `<strong>Sustitutos:</strong> ${data.sustitutos.abierta ? '🟢 ABIERTA' : '🔴 CERRADA'} ${data.sustitutos.cerrada_en ? ` (cerrada: ${new Date(data.sustitutos.cerrada_en).toLocaleString()})` : ''} | Definitiva: ${data.sustitutos.definitiva_disponible ? '✅ Disponible' : '❌ No calculada'}`;
  } catch (err) { console.error(err); }
}

$('btnAbrirTierlistSustitutos').addEventListener('click', async () => {
  try { await fetchJson('/api/admin/tierlist/estado', { method: 'POST', body: JSON.stringify({ tipo: 'sustitutos', abierta: true }) }); toast('Abierta'); cargarEstadoTierlistSustitutos(); cargarPendientesSustitutos(); }
  catch (err) { toast(err.message, 'error'); }
});

$('btnCerrarTierlistSustitutos').addEventListener('click', async () => {
  if (!confirm('Cerrar votación y calcular definitiva?')) return;
  try { await fetchJson('/api/admin/tierlist/estado', { method: 'POST', body: JSON.stringify({ tipo: 'sustitutos', abierta: false }) }); toast('Cerrada y calculada'); cargarEstadoTierlistSustitutos(); cargarPendientesSustitutos(); cargarDefinitivaSustitutos(); }
  catch (err) { toast(err.message, 'error'); }
});

$('btnCalcularTierlistSustitutos').addEventListener('click', async () => {
  try { await fetchJson('/api/admin/calcular-tierlist-sustitutos', { method: 'POST' }); toast('Calculada'); cargarEstadoTierlistSustitutos(); cargarDefinitivaSustitutos(); }
  catch (err) { toast(err.message, 'error'); }
});

async function cargarPendientesSustitutos() {
  try {
    const data = await fetchJson('/api/admin/tierlists-sustitutos/pendientes');
    $('pendientesSustitutos').innerHTML = data.map(p => `
      <div class="pending-card" data-id="${p.id_envio}">
        <div class="pending-header">
          <div class="pending-voter"><div class="pending-avatar">${p.foto_votante ? `<img src="${p.foto_votante}">` : SharedUtils.getInitials(p.nombre_votante)}</div><div><strong>${p.nombre_votante}</strong><br><small>${new Date(p.fecha_envio).toLocaleString()}</small></div></div>
          <span style="background:var(--warning);color:#422006;padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;">${p.total_votos} votos</span>
        </div>
        <div class="pending-details" id="details-sust-${p.id_envio}">Cargando...</div>
        <div class="pending-actions">
          <button class="btn btn-small btn-primary" onclick="aprobarTierlistSust(${p.id_envio})">✅ Aprobar</button>
          <button class="btn btn-small btn-danger" onclick="rechazarTierlistSust(${p.id_envio})">❌ Rechazar</button>
        </div>
      </div>
    `).join('');
    await Promise.all(data.map(async p => {
      try {
        const detalle = await fetchJson(`/api/admin/tierlists-sustitutos/${p.id_envio}`);
        $(`#details-sust-${p.id_envio}`).innerHTML = detalle.map(v => `<div class="pending-vote"><span class="vote-tier tier-${v.tier}">T${v.tier}</span><span class="vote-player">${v.nombre_sustituto}</span></div>`).join('');
      } catch (e) {
        $(`#details-sust-${p.id_envio}`).innerHTML = '<span style="color:var(--red);">Error al cargar detalle</span>';
      }
    }));
  } catch (err) { console.error(err); }
}

window.aprobarTierlistSust = async id => { try { await fetchJson(`/api/admin/tierlists-sustitutos/${id}/aprobar`, { method: 'POST' }); toast('Aprobada'); cargarPendientesSustitutos(); cargarDefinitivaSustitutos(); } catch(e){ toast(e.message,'error'); } };
window.rechazarTierlistSust = async id => { if(!confirm('Rechazar?')) return; try{ await fetchJson(`/api/admin/tierlists-sustitutos/${id}/rechazar`, { method: 'POST' }); toast('Rechazada'); cargarPendientesSustitutos(); } catch(e){ toast(e.message,'error'); } };

async function cargarDefinitivaSustitutos() {
  try {
    const data = await fetchJson('/api/tierlist/definitiva-sustitutos');
    TierBoard.render($('definitivaSustitutos'), data.map(s => ({ ...s, id_jugador: s.id_sustituto })));
  } catch (err) { console.error(err); }
}