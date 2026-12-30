// Voter Auth Modal - Compartido
(function () {
  'use strict';
  const VoterAuth = {
    modal: null, form: null, input: null, error: null, submitBtn: null,
    welcomeBox: null, avatarHeader: null, nameHeader: null,
    onSuccess: null, voterData: null,

    init(options = {}) {
      this.modal = document.getElementById('voterAuthModal');
      this.form = document.getElementById('voterKeyForm');
      this.input = document.getElementById('voterKeyInput');
      this.error = document.getElementById('voterKeyError');
      this.submitBtn = document.getElementById('btnValidarClave');
      this.welcomeBox = document.getElementById('voterWelcomeBox');
      this.avatarHeader = document.getElementById('voterAvatarHeader');
      this.nameHeader = document.getElementById('voterNameHeader');
      this.onSuccess = options.onSuccess || (() => {});
      if (!this.modal || !this.form) return;
      this.bindEvents();
    },

    bindEvents() {
      this.form.addEventListener('submit', (e) => this.handleSubmit(e));
      this.input.addEventListener('input', () => this.clearError());
      this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.handleSubmit(e); });
    },

    async handleSubmit(e) {
      e.preventDefault();
      const clave = this.input.value.trim().toUpperCase();
      if (!clave) return this.showError('Introduce tu clave');
      this.setLoading(true); this.clearError();
      try {
        const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';
        const res = await fetch(`${API_BASE}/api/votante/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claveAcceso: clave }) });
        const data = await res.json();
        if (!res.ok) {
          if (data.cerrada) { this.showError(data.error); setTimeout(() => window.location.href = '/tierlist.html', 2000); return; }
          throw new Error(data.error || 'Clave inválida');
        }
        this.voterData = data.jugador;
        this.showWelcome(data.jugador);
        this.onSuccess(data.jugador);
      } catch (err) { this.showError(err.message); }
      finally { this.setLoading(false); }
    },

    showWelcome(j) {
      this.modal.classList.add('authenticated');
      this.form.classList.add('hidden');
      this.welcomeBox.classList.remove('hidden');
      if (this.avatarHeader) { this.avatarHeader.innerHTML = j.foto_url ? `<img src="${j.foto_url}" alt="${j.nombre}">` : this.getInitials(j.nombre); }
      if (this.nameHeader) this.nameHeader.textContent = j.nombre;
    },

    hide() { this.modal.classList.add('hidden'); },
    show() { this.modal.classList.remove('hidden', 'authenticated'); this.form.classList.remove('hidden'); this.welcomeBox.classList.add('hidden'); this.input.value = ''; this.clearError(); this.input.focus(); },
    logout() { this.voterData = null; this.show(); },

    setLoading(loading) { this.submitBtn.disabled = loading; this.submitBtn.textContent = loading ? 'Validando...' : 'VALIDAR CLAVE'; this.input.disabled = loading; },
    showError(msg) { this.error.textContent = msg; this.error.classList.remove('hidden'); this.input.style.borderColor = 'var(--danger)'; setTimeout(() => this.input.style.borderColor = '', 2000); },
    clearError() { this.error.textContent = ''; this.error.classList.add('hidden'); this.input.style.borderColor = ''; },

    getInitials(n) { return String(n||'?').trim().split(/\s+/).map(p=>p[0]).join('').toUpperCase().slice(0,2); }
  };
  window.VoterAuth = VoterAuth;
})();