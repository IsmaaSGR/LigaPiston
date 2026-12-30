// Anti-captura client-side (solo disuasión)
(function () {
  'use strict';
  let captureAttempts = 0;
  const MAX_ATTEMPTS = 3;

  document.addEventListener('keydown', (e) => {
    if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
      e.preventDefault(); e.stopPropagation(); triggerCaptureAlert('PrintScreen bloqueado'); return false;
    }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && ['3','4','5'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation(); triggerCaptureAlert('Atajo macOS bloqueado'); return false;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); e.stopPropagation(); triggerCaptureAlert('Guardar bloqueado'); return false; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'p') { e.preventDefault(); e.stopPropagation(); triggerCaptureAlert('Imprimir bloqueado'); return false; }
    if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && ['i','j','c'].includes(e.key.toLowerCase())) || (e.ctrlKey && e.key === 'u')) {
      console.warn('[Anti-capture] DevTools/Ver fuente detectado');
    }
  }, true);

  window.addEventListener('beforeprint', () => { document.body.classList.add('printing'); triggerCaptureAlert('Intento de impresión'); });
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); });

  window.addEventListener('blur', () => { document.body.classList.add('blur-on-blur'); });
  window.addEventListener('focus', () => { document.body.classList.remove('blur-on-blur'); });

  let devtoolsOpen = false;
  const checkDevTools = () => {
    const w = window.outerWidth - window.innerWidth > 160;
    const h = window.outerHeight - window.innerHeight > 160;
    const open = w || h;
    if (open && !devtoolsOpen) { devtoolsOpen = true; document.body.classList.add('capture-detected'); console.warn('[Anti-capture] DevTools detectado'); setTimeout(() => document.body.classList.remove('capture-detected'), 300); }
    else if (!open) { devtoolsOpen = false; }
  };
  setInterval(checkDevTools, 1000);

  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.player-card, .pool-player, .tier-column, .tier-grid, .voter-auth-modal')) { e.preventDefault(); triggerCaptureAlert('Clic derecho deshabilitado'); }
  });

  document.addEventListener('dragstart', (e) => {
    if (e.target.tagName === 'IMG' && e.target.closest('.player-card, .pool-player, .tier-column')) { e.preventDefault(); }
  });

  const style = document.createElement('style');
  style.textContent = `.no-select, .no-select * { -webkit-user-select: none !important; -moz-user-select: none !important; -ms-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; -webkit-tap-highlight-color: transparent !important; }`;
  document.head.appendChild(style);

  function triggerCaptureAlert(msg) {
    captureAttempts++;
    console.warn(`[Anti-capture] ${msg} (${captureAttempts}/${MAX_ATTEMPTS})`);
    document.body.classList.add('capture-detected');
    setTimeout(() => document.body.classList.remove('capture-detected'), 300);
    if (captureAttempts >= MAX_ATTEMPTS) console.error('[Anti-capture] Límite alcanzado');
  }

  window.__antiCapture = { triggerCaptureAlert, checkDevTools };
})();