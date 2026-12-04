// ==========================================
// Tablero de tierlist reutilizable
// Lo usan la web pública y el panel de admin para que la vista
// de una tierlist terminada sea exactamente la misma en ambos sitios.
// ==========================================
(function () {
  const DEFAULT_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2394a3b8"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c-2.66-2.67-5.33-4-8-4z"/></svg>`;

  const TIERS = [
    { tier: '1', title: 'TIER 1', sub: 'Élite', css: 'tier-1' },
    { tier: '2', title: 'TIER 2', sub: 'Destacados', css: 'tier-2' },
    { tier: '3', title: 'TIER 3', sub: 'Sólidos', css: 'tier-3' },
    { tier: '4', title: 'TIER 4', sub: 'Promedio', css: 'tier-4' },
    { tier: '5', title: 'TIER 5', sub: 'Malo como un dolor', css: 'tier-5' },
    { tier: '6', title: 'PORTERO', sub: 'Bajo palos', css: 'tier-portero' }
  ];

  function normalizar(items) {
    return (Array.isArray(items) ? items : []).map(item => ({
      tier: String(item.tier ?? item.tier_jugador ?? ''),
      posicion: Number(item.posicion_tier ?? item.posicion ?? item.pos ?? 0),
      nombre: item.nombre || item.nombre_jugador || '',
      foto_url: item.foto_url || item.foto_jugador || ''
    }));
  }

  function crearTarjeta(item) {
    const card = document.createElement('div');
    card.className = 'player-card tier-card-readonly';

    const avatar = document.createElement('img');
    avatar.className = 'player-avatar';
    avatar.src = item.foto_url || DEFAULT_AVATAR;
    avatar.alt = item.nombre || 'Jugador';
    avatar.loading = 'lazy';
    avatar.onerror = () => { avatar.src = DEFAULT_AVATAR; };

    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = item.nombre || '';
    name.title = item.nombre || '';

    card.appendChild(avatar);
    card.appendChild(name);
    return card;
  }

  function render(container, items, opciones = {}) {
    if (!container) return;
    const lista = normalizar(items);
    container.innerHTML = '';
    container.classList.add('tierlist-board');
    container.classList.toggle('tierlist-board-readonly', opciones.readonly !== false);

    TIERS.forEach(meta => {
      const row = document.createElement('div');
      row.className = 'tier-row';
      row.dataset.tier = meta.tier;

      const label = document.createElement('div');
      label.className = `tier-label ${meta.css}`;
      label.innerHTML = `<span class="tier-title">${meta.title}</span><span class="tier-sub">${meta.sub}</span>`;

      const slots = document.createElement('div');
      slots.className = 'tier-slots';

      for (let pos = 1; pos <= 4; pos++) {
        const slot = document.createElement('div');
        slot.className = 'slot';
        slot.dataset.tier = meta.tier;
        slot.dataset.pos = String(pos);

        const numero = document.createElement('span');
        numero.className = 'slot-number';
        numero.textContent = `#${pos}`;
        slot.appendChild(numero);

        const item = lista.find(x => x.tier === meta.tier && x.posicion === pos);
        if (item) {
          slot.appendChild(crearTarjeta(item));
          slot.classList.add('slot-filled');
        } else {
          slot.classList.add('slot-empty');
        }

        slots.appendChild(slot);
      }

      row.appendChild(label);
      row.appendChild(slots);
      container.appendChild(row);
    });
  }

  window.TierBoard = { render, crearTarjeta, DEFAULT_AVATAR, TIERS };
})();
