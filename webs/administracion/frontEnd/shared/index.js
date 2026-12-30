// Shared JS utilities
window.SharedUtils = {
  escapeHtml(v) { return String(v??'').replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); },
  getInitials(n) { return String(n||'?').trim().split(/\s+/).map(p=>p[0]).join('').toUpperCase().slice(0,2); },
  formatDate(iso) { if (!iso) return ''; const d = new Date(iso); return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); },
  showToast(msg, type='success') { const ex = document.querySelector('.toast'); if (ex) ex.remove(); const t = document.createElement('div'); t.className = `toast ${type}`; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 4000); },
  async fetchJson(url, opts={}) { const res = await fetch(url, { headers: { 'Content-Type': 'application/json', ...opts.headers }, ...opts }); const data = await res.json().catch(()=>({})); if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`); return data; }
};