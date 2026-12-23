// TierBoard - Componente reutilizable read-only
(function () {
  const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c-2.66-2.67-5.33-4-8-4z"/></svg>`;
  const TIERS = [
    { tier: '1', title: 'TIER 1', sub: 'Élite', css: 'tier-1' },
    { tier: '2', title: 'TIER 2', sub: 'Destacados', css: 'tier-2' },
    { tier: '3', title: 'TIER 3', sub: 'Sólidos', css: 'tier-3' },
    { tier: '4', title: 'TIER 4', sub: 'Promedio', css: 'tier-4' },
    { tier: '5', title: 'TIER 5', sub: 'Malo como un dolor', css: 'tier-5' },
    { tier: '6', title: 'PORTERO', sub: 'Bajo palos', css: 'tier-gk' }
  ];

  function normalizar(items) { return (Array.isArray(items) ? items : []).map(p => ({ id: p.id_jugador || p.id_sustituto || p.id, id_jugador: p.id_jugador || null, id_sustituto: p.id_sustituto || null, nombre: p.nombre, foto_url: p.foto_url, tier: String(p.tier||''), posicion_tier: Number(p.posicion_tier||0) })).filter(p => p.tier); }

  function renderTierBoard(container, jugadores, options = {}) {
    if (!container) return;
    const items = normalizar(jugadores);
    const porTier = {}; TIERS.forEach(t => porTier[t.tier] = []);
    items.forEach(p => { if (porTier[p.tier]) porTier[p.tier].push(p); });
    Object.values(porTier).forEach(arr => arr.sort((a,b) => a.posicion_tier - b.posicion_tier));
    container.innerHTML = ''; container.className = 'tier-board';
    TIERS.forEach(({ tier, title, sub, css }) => {
      const arr = porTier[tier];
      if (!options.showEmpty && arr.length === 0) return;
      const col = document.createElement('div');
      col.className = `tier-board-column ${css}`;
      col.innerHTML = `<div class="tier-board-header"><div><div class="tier-board-title">${title}</div><div class="tier-board-sub">${sub}</div></div><span class="tier-board-count">${arr.length}</span></div><div class="tier-board-players"></div>`;
      const playersContainer = col.querySelector('.tier-board-players');
      arr.forEach((player, idx) => {
        const el = document.createElement('div');
        el.className = 'tier-board-player';
        el.innerHTML = `<div class="tier-board-avatar">${player.id_jugador ? `<img src="/api/foto/jugador/${player.id_jugador}" alt="">` : player.id_sustituto ? `<img src="/api/foto/sustituto/${player.id_sustituto}" alt="">` : (idx+1)}</div><span class="tier-board-name">${escapeHtml(player.nombre)}</span><span class="tier-board-pos">#${player.posicion_tier}</span>`;
        playersContainer.appendChild(el);
      });
      container.appendChild(col);
    });
  }

  function escapeHtml(v) { return String(v??'').replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
  window.TierBoard = { render: renderTierBoard };
})();