// client/masa.js
// Felurile de masă pentru Macao și Război. Butonul de lângă sunet deschide lista;
// masa aleasă trece prin server, așa că se schimbă la amândoi deodată și rămâne
// a camerei (și la reconectare, și la „Joacă din nou”).
(function () {
  const MESE = [
    { id: 'ie', nume: 'Ie', mostra: 'linear-gradient(135deg, #fffaf0 0 50%, #c8203a 50% 62%, #fffaf0 62%)' },
    { id: 'postav', nume: 'Cazino', mostra: 'radial-gradient(circle at 40% 35%, #2fa461, #0c3d22)' },
    { id: 'noapte', nume: 'Noapte', mostra: 'radial-gradient(circle at 40% 35%, #3a5fb0, #0d1734)' },
    { id: 'vin', nume: 'Catifea', mostra: 'radial-gradient(circle at 40% 35%, #a83250, #3a0a16)' },
    { id: 'roz', nume: 'Noi doi', mostra: 'radial-gradient(circle at 40% 35%, #fff0f4, #ffb3c6)' },
  ];
  const CHEIE = 'masa-aleasa';
  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.5 17 3 12 3z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="7.5" cy="11" r="1.4" fill="currentColor"/><circle cx="10" cy="7" r="1.4" fill="currentColor"/><circle cx="14.5" cy="7" r="1.4" fill="currentColor"/><circle cx="17" cy="11" r="1.4" fill="currentColor"/></svg>';

  const valida = (id) => MESE.some((m) => m.id === id);
  let curenta = null;
  let trimite = null;
  let propusa = false;
  let buton = null;
  let panou = null;

  function salvata() {
    try {
      const v = localStorage.getItem(CHEIE);
      return valida(v) ? v : 'ie';
    } catch (_) {
      return 'ie';
    }
  }

  function aplica(id, cuSunet) {
    if (!valida(id)) id = 'ie';
    if (id === curenta) return;
    curenta = id;
    document.querySelectorAll('.masa-joc').forEach((el) => {
      MESE.forEach((m) => el.classList.toggle(`masa-${m.id}`, m.id === id));
    });
    if (panou) {
      panou.querySelectorAll('.masa-optiune').forEach((b) => {
        b.classList.toggle('aleasa', b.dataset.masa === id);
      });
    }
    if (cuSunet && window.Sunet) Sunet.play('foaie');
  }

  function alege(id) {
    try { localStorage.setItem(CHEIE, id); } catch (_) {}
    aplica(id, true);
    if (trimite) trimite({ type: 'masa_set', masa: id });
  }

  // starea camerei: dacă are deja o masă, o folosim; dacă nu, propunem masa noastră
  function dinStare(masa) {
    if (valida(masa)) {
      aplica(masa, false);
      return;
    }
    if (propusa) return;
    propusa = true;
    const a = salvata();
    aplica(a, false);
    if (a !== 'ie' && trimite) trimite({ type: 'masa_set', masa: a });
  }

  function inchidePanou() {
    if (!panou) return;
    panou.remove();
    panou = null;
    document.removeEventListener('pointerdown', laApasareAfara, true);
    document.removeEventListener('keydown', laEscape);
  }
  function laApasareAfara(e) {
    if (panou && !panou.contains(e.target) && !buton.contains(e.target)) inchidePanou();
  }
  function laEscape(e) { if (e.key === 'Escape') inchidePanou(); }

  function deschidePanou() {
    panou = document.createElement('div');
    panou.className = 'masa-panou';
    MESE.forEach((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'masa-optiune' + (m.id === curenta ? ' aleasa' : '');
      b.dataset.masa = m.id;
      b.dataset.sunet = '';
      b.innerHTML = `<span class="masa-mostra" style="background:${m.mostra}"></span><span class="masa-nume">${m.nume}</span>`;
      b.addEventListener('click', () => alege(m.id));
      panou.appendChild(b);
    });
    buton.parentNode.appendChild(panou);
    const p = buton.offsetParent;
    panou.style.top = `${buton.offsetTop + buton.offsetHeight + 8}px`;
    // aliniată la dreapta butonului, dar fără să iasă din ecran în stânga
    const latime = p ? p.clientWidth : window.innerWidth;
    const dorit = latime - (buton.offsetLeft + buton.offsetWidth);
    const maxim = Math.max(0, latime - panou.offsetWidth);
    panou.style.right = `${Math.min(Math.max(0, dorit), maxim)}px`;
    document.addEventListener('pointerdown', laApasareAfara, true);
    document.addEventListener('keydown', laEscape);
  }

  function adaugaButon() {
    const cont = document.querySelector('.bulls-container');
    if (!cont || cont.querySelector('.btn-masa')) return;
    buton = document.createElement('button');
    buton.type = 'button';
    buton.className = 'btn-masa';
    buton.dataset.sunet = 'deschide';
    buton.setAttribute('aria-label', 'Alege masa');
    buton.title = 'Masa';
    buton.innerHTML = ICON;
    buton.addEventListener('click', () => (panou ? inchidePanou() : deschidePanou()));
    cont.appendChild(buton);
  }

  function porneste() {
    adaugaButon();
    if (!curenta) aplica(salvata(), false);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', porneste);
  else porneste();

  window.Masa = {
    conecteaza(fn) { trimite = fn; },
    aplica: (id) => aplica(id, true),
    dinStare,
  };
})();
