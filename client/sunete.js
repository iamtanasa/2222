// Sunete pentru jocuri, generate pe loc cu Web Audio (fără fișiere audio de descărcat,
// deci pornesc instant și merg și pe telefoanele slabe).
//
//   Sunet.play('linie')      – redă un sunet
//   Sunet.play('carte', 0.2) – redă un sunet peste 0.2 secunde
//
// Pe telefon, browserul permite sunetul doar după prima atingere a ecranului;
// îl „deblocăm” automat la prima atingere. Butonul 🔊/🔇 din colț (lângă ecran mare)
// pornește/oprește sunetele, iar alegerea se ține minte.
(function () {
  const CHEIE = 'sunete-oprite';
  let oprite = false;
  try { oprite = localStorage.getItem(CHEIE) === '1'; } catch (_) {}

  let ctx = null;
  let master = null; // unde se conectează sunetul curent (nivelul lui)
  let magistrala = null; // ieșirea comună (compresor -> difuzoare)
  let zgomot = null;

  // Nivelul fiecărui sunet, măsurat, ca toate să se audă echilibrat:
  // cele de interfață (taste, cărți) discrete, exploziile și clopotul puternice.
  const NIVEL = {
    tap: 7.5, victorie: 3, infrangere: 5, linie: 13, triunghi: 4, asteroid: 5.2, impact: 3.6, sticla: 6.8,
    tasta: 16, corect: 4.6, gresit: 12.5, moartea: 6.2, coasa: 7.4, taietura: 6.8, clopot: 3.4, suflet: 9,
    magie: 7, inima: 6.2, carte: 17, pune: 14, intoarce: 26, pereche: 5.3, nepereche: 7.6, atac: 23,
    joker: 5.4, scut: 8.2, sari: 6, macao: 5.2, razboi: 5.5, castig: 7.5,
  };
  // conectează sunetul `nume` printr-un nivel propriu la ieșirea `iesire`
  function cuNivel(c, iesire, nume) {
    const g = c.createGain();
    g.gain.value = NIVEL[nume] || 5;
    g.connect(iesire);
    return g;
  }

  function context() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.ratio.value = 3;
    magistrala = ctx.createGain();
    magistrala.gain.value = 0.7;
    magistrala.connect(comp);
    comp.connect(ctx.destination);
    // zgomot alb refolosit de toate sunetele „de aer” (foșnet, explozii, sticlă)
    const len = Math.floor(ctx.sampleRate * 2);
    zgomot = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = zgomot.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function deblocheaza() {
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    // un sunet mut, ca iOS să considere sunetul pornit de utilizator
    try {
      const b = c.createBuffer(1, 1, 22050);
      const s = c.createBufferSource();
      s.buffer = b;
      s.connect(c.destination);
      s.start(0);
    } catch (_) {}
  }
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) =>
    window.addEventListener(ev, deblocheaza, { passive: true, capture: true })
  );

  // ---------------------------------------------------------------- blocuri

  // un ton cu atac scurt și stingere exponențială (opțional alunecă spre `pana`)
  function ton(t, frecv, durata, o) {
    o = o || {};
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.tip || 'sine';
    osc.frequency.setValueAtTime(frecv, t);
    if (o.pana) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.pana), t + (o.alunecare || durata));
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = o.vibrato;
      lg.gain.value = o.adancime || 12;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + durata + 0.05);
    }
    const vol = o.vol != null ? o.vol : 0.2;
    const atac = o.atac || 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + atac);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
    let ultim = g;
    if (o.filtru) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.filtru;
      g.connect(f);
      ultim = f;
    }
    osc.connect(g);
    ultim.connect(master);
    osc.start(t);
    osc.stop(t + durata + 0.05);
  }

  // zgomot filtrat (foșnet de carte, vânt, explozie, sticlă)
  function aer(t, durata, o) {
    o = o || {};
    const src = ctx.createBufferSource();
    src.buffer = zgomot;
    const f = ctx.createBiquadFilter();
    f.type = o.filtru || 'bandpass';
    f.frequency.setValueAtTime(o.frecv || 1000, t);
    if (o.pana) f.frequency.exponentialRampToValueAtTime(o.pana, t + durata);
    f.Q.value = o.q != null ? o.q : 1;
    const g = ctx.createGain();
    const vol = o.vol != null ? o.vol : 0.2;
    const atac = o.atac || 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + atac);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + durata + 0.05);
  }

  // clopoțel: câteva armonice care se sting (sună „de cristal”)
  function clopotel(t, frecv, durata, vol) {
    ton(t, frecv, durata, { vol: vol, atac: 0.003 });
    ton(t, frecv * 2.01, durata * 0.6, { vol: vol * 0.35, atac: 0.003 });
    ton(t, frecv * 3.02, durata * 0.35, { vol: vol * 0.15, atac: 0.003 });
  }

  const NOTA = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI -> Hz
  const r = (a, b) => a + Math.random() * (b - a);

  // ---------------------------------------------------------------- sunetele

  const SUNETE = {
    // ---- general
    tap(t) {
      ton(t, 1100, 0.07, { vol: 0.12 });
      ton(t, 1650, 0.05, { vol: 0.05 });
    },
    victorie(t) {
      [72, 76, 79, 84].forEach((n, i) => {
        ton(t + i * 0.12, NOTA(n), 0.35, { tip: 'triangle', vol: 0.16 });
        ton(t + i * 0.12, NOTA(n) * 2, 0.2, { vol: 0.04 });
      });
      [72, 76, 79, 84].forEach((n) => ton(t + 0.55, NOTA(n), 1.1, { tip: 'triangle', vol: 0.09, atac: 0.02 }));
      for (let i = 0; i < 8; i++) clopotel(t + 0.55 + i * 0.07, r(1800, 3200), 0.4, 0.03);
    },
    infrangere(t) {
      [67, 64, 60, 55].forEach((n, i) => ton(t + i * 0.26, NOTA(n), 0.5, { tip: 'triangle', vol: 0.12, filtru: 1800 }));
    },

    // ---- Triunghiuri
    linie(t) {
      ton(t, 320, 0.24, { pana: 960, alunecare: 0.2, vol: 0.09, tip: 'triangle' });
      ton(t + 0.02, 1400, 0.2, { pana: 2600, vol: 0.03 });
      aer(t, 0.18, { frecv: 3000, pana: 7000, q: 0.7, vol: 0.025 });
    },
    triunghi(t) {
      [84, 88, 91, 96].forEach((n, i) => clopotel(t + i * 0.075, NOTA(n), 0.9, 0.08));
      aer(t + 0.1, 0.5, { filtru: 'highpass', frecv: 6000, vol: 0.03 });
    },
    asteroid(t) {
      aer(t, 1.5, { frecv: 500, pana: 120, q: 0.8, vol: 0.22, atac: 1.1 });
      ton(t, 140, 1.5, { pana: 55, vol: 0.12, atac: 1.0, tip: 'sawtooth', filtru: 400 });
    },
    impact(t) {
      ton(t, 110, 0.9, { pana: 28, alunecare: 0.7, vol: 0.55 });
      aer(t, 1.1, { filtru: 'lowpass', frecv: 1400, pana: 90, q: 0.5, vol: 0.5 });
      aer(t, 0.25, { filtru: 'highpass', frecv: 1500, vol: 0.12 });
    },
    sticla(t) {
      aer(t, 0.5, { filtru: 'highpass', frecv: 3500, vol: 0.09 });
      for (let i = 0; i < 18; i++) {
        ton(t + r(0, 0.7), r(2400, 6200), r(0.06, 0.22), { vol: r(0.02, 0.05) });
      }
    },

    // ---- Spânzurătoarea
    tasta(t) {
      aer(t, 0.04, { frecv: 2200, q: 1.2, vol: 0.14 });
      ton(t, 520, 0.04, { vol: 0.05 });
    },
    corect(t) {
      clopotel(t, NOTA(88), 0.5, 0.1);
      clopotel(t + 0.09, NOTA(93), 0.7, 0.1);
    },
    gresit(t) {
      ton(t, 170, 0.32, { pana: 85, tip: 'triangle', vol: 0.16 });
      aer(t, 0.2, { filtru: 'lowpass', frecv: 380, vol: 0.18 });
    },
    moartea(t) {
      // vine Moartea: un vânt rece și un murmur jos
      aer(t, 1.0, { frecv: 700, pana: 350, q: 2, vol: 0.09, atac: 0.4 });
      ton(t, 62, 1.0, { tip: 'sawtooth', vol: 0.07, atac: 0.3, filtru: 260 });
      ton(t, 93, 1.0, { tip: 'sawtooth', vol: 0.04, atac: 0.3, filtru: 260 });
    },
    coasa(t) {
      aer(t, 0.32, { frecv: 500, pana: 3800, q: 1.4, vol: 0.28, atac: 0.12 });
    },
    taietura(t) {
      aer(t, 0.14, { filtru: 'highpass', frecv: 2600, vol: 0.22 });
      ton(t, 2200, 0.09, { pana: 700, tip: 'sawtooth', vol: 0.035, filtru: 5000 });
      ton(t + 0.03, 120, 0.15, { pana: 60, vol: 0.18 });
    },
    clopot(t) {
      // clopotul de înmormântare: de două ori, adânc
      [0, 1.4].forEach((d) => {
        const f = 196;
        ton(t + d, f, 2.4, { vol: 0.16 });
        ton(t + d, f * 2.0, 1.6, { vol: 0.06 });
        ton(t + d, f * 2.76, 1.0, { vol: 0.04 });
        ton(t + d, f * 5.4, 0.5, { vol: 0.02 });
      });
    },
    suflet(t) {
      ton(t, 420, 1.8, { pana: 880, alunecare: 1.7, vol: 0.05, vibrato: 5.5, adancime: 18, atac: 0.4 });
      ton(t + 0.2, 630, 1.5, { pana: 1250, alunecare: 1.4, vol: 0.025, vibrato: 6, adancime: 22, atac: 0.4 });
    },
    magie(t) {
      for (let i = 0; i < 5; i++) clopotel(t + i * 0.05, r(1500, 2800), 0.35, 0.035);
    },
    inima(t) {
      clopotel(t, NOTA(79), 0.6, 0.07);
      clopotel(t + 0.16, NOTA(84), 0.9, 0.07);
    },

    // ---- cărți (Macao, Război, Memory)
    carte(t) {
      aer(t, 0.13, { frecv: 2200, pana: 900, q: 0.8, vol: 0.13, atac: 0.02 });
    },
    pune(t) {
      aer(t, 0.06, { filtru: 'lowpass', frecv: 1500, vol: 0.22 });
      ton(t, 190, 0.05, { vol: 0.06 });
    },
    intoarce(t) {
      aer(t, 0.07, { frecv: 2800, pana: 1600, q: 1, vol: 0.12 });
    },
    pereche(t) {
      clopotel(t, NOTA(84), 0.5, 0.08);
      clopotel(t + 0.08, NOTA(88), 0.5, 0.08);
      clopotel(t + 0.16, NOTA(91), 0.8, 0.08);
    },
    nepereche(t) {
      ton(t, NOTA(64), 0.18, { tip: 'triangle', vol: 0.07 });
      ton(t + 0.12, NOTA(60), 0.26, { tip: 'triangle', vol: 0.07 });
    },
    atac(t) {
      ton(t, 230, 0.22, { pana: 110, tip: 'square', vol: 0.05, filtru: 1200 });
      aer(t, 0.18, { filtru: 'lowpass', frecv: 600, vol: 0.2 });
    },
    joker(t) {
      ton(t, 95, 0.7, { pana: 35, vol: 0.4 });
      aer(t, 0.7, { filtru: 'lowpass', frecv: 1200, pana: 120, vol: 0.35 });
      ton(t, 330, 0.45, { pana: 160, tip: 'sawtooth', vol: 0.05, filtru: 1400 });
    },
    scut(t) {
      clopotel(t, 1180, 0.6, 0.08);
      clopotel(t + 0.04, 1770, 0.5, 0.05);
    },
    sari(t) {
      ton(t, 300, 0.16, { pana: 760, vol: 0.12, tip: 'triangle' });
      ton(t + 0.13, 380, 0.16, { pana: 900, vol: 0.1, tip: 'triangle' });
    },
    macao(t) {
      [79, 84, 88].forEach((n, i) => clopotel(t + i * 0.09, NOTA(n), 0.6, 0.08));
    },
    razboi(t) {
      // săbii care se lovesc + tobă
      aer(t, 0.45, { frecv: 3200, q: 3, vol: 0.2 });
      [523, 1187, 1659, 2311].forEach((f) => ton(t, f * r(0.98, 1.02), r(0.35, 0.6), { vol: 0.05 }));
      ton(t, 120, 0.5, { pana: 45, vol: 0.4 });
      aer(t + 0.18, 0.3, { frecv: 2600, q: 3, vol: 0.12 });
      [700, 1500, 2100].forEach((f) => ton(t + 0.18, f, 0.35, { vol: 0.03 }));
    },
    castig(t) {
      clopotel(t, NOTA(76), 0.4, 0.07);
      clopotel(t + 0.08, NOTA(83), 0.6, 0.07);
    },
  };

  const ultimaData = {};
  function play(nume, dupa) {
    if (oprite || document.hidden) return;
    const fn = SUNETE[nume];
    if (!fn) return;
    // același sunet cerut de două ori deodată (ex: două cărți întoarse) sună o dată
    const acum = Date.now() + (dupa || 0) * 1000;
    if (ultimaData[nume] && Math.abs(acum - ultimaData[nume]) < 60) return;
    ultimaData[nume] = acum;
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    try {
      master = cuNivel(c, magistrala, nume);
      fn(c.currentTime + 0.01 + (dupa || 0));
    } catch (_) {}
  }

  // ---------------------------------------------------------------- butonul 🔊/🔇
  const ICON_PORNIT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_OPRIT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  let buton = null;
  function actualizeazaButon() {
    if (!buton) return;
    buton.innerHTML = oprite ? ICON_OPRIT : ICON_PORNIT;
    buton.setAttribute('aria-label', oprite ? 'Pornește sunetele' : 'Oprește sunetele');
    buton.title = oprite ? 'Pornește sunetele' : 'Oprește sunetele';
    buton.classList.toggle('oprit', oprite);
  }
  function adaugaButon() {
    const cont = document.querySelector('.bulls-container');
    if (!cont || cont.querySelector('.btn-sunet')) return;
    buton = document.createElement('button');
    buton.type = 'button';
    buton.className = 'btn-sunet';
    buton.addEventListener('click', () => {
      oprite = !oprite;
      try { localStorage.setItem(CHEIE, oprite ? '1' : '0'); } catch (_) {}
      actualizeazaButon();
      if (!oprite) play('tap');
    });
    cont.appendChild(buton);
    actualizeazaButon();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', adaugaButon);
  else adaugaButon();

  // randare fără difuzoare (pentru verificarea nivelului sunetelor)
  function randare(nume, secunde) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC || !SUNETE[nume]) return Promise.resolve(null);
    context();
    const vechi = { ctx, master };
    const off = new OAC(1, Math.floor(44100 * (secunde || 3.5)), 44100);
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.ratio.value = 3;
    const m = off.createGain();
    m.gain.value = 0.7;
    m.connect(comp);
    comp.connect(off.destination);
    ctx = off;
    master = cuNivel(off, m, nume);
    try { SUNETE[nume](0.01); } finally { ctx = vechi.ctx; master = vechi.master; }
    return off.startRendering().then((buf) => buf.getChannelData(0));
  }

  window.Sunet = { play, oprite: () => oprite, lista: () => Object.keys(SUNETE), randare };
})();
