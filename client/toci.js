// client/toci.js
// Toci 2 jucători: lobby + joc. Regulile se verifică pe server (server/toci.js).
// Pe ecran sunt doar câteva locuri fixe (pachetul, cartea trasă, casa, două teancuri),
// actualizate doar când li se schimbă cartea de sus: nimic nu se adună în memorie.

let tcSocket = null;
let tcRoom = null;
let tcName = null;
let tcPendingCreate = null;
let tcMod = 'clasic'; // 'clasic' (patru case) sau 'cerc'
let tcState = null;
let _tcReconnectTimer = null;
let _tcReconnectDelay = 1000;
let _tcPing = null;

// ---------------------------------------------------------------- conexiunea

function tcWsUrl() {
  const host = window.location.hostname;
  const local = host === 'localhost' || host === '127.0.0.1' ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (!local) return 'wss://two222-h9x4.onrender.com';
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${host || 'localhost'}:8080`;
}

function tcStatus(text) {
  const el = document.getElementById('tc-status') || document.getElementById('tc-lobby-status');
  if (el) el.textContent = text;
}

function tcScheduleReconnect() {
  if (_tcReconnectTimer) return;
  _tcReconnectTimer = setTimeout(() => {
    _tcReconnectTimer = null;
    tcConnect().catch(() => {});
  }, _tcReconnectDelay);
  _tcReconnectDelay = Math.min(_tcReconnectDelay * 2, 15000);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!tcSocket || tcSocket.readyState !== WebSocket.OPEN)) {
    _tcReconnectDelay = 1000;
    tcConnect().catch(() => {});
  }
});

function tcConnect() {
  return new Promise((resolve, reject) => {
    if (tcSocket && tcSocket.readyState === WebSocket.OPEN) return resolve(tcSocket);
    if (tcSocket && tcSocket.readyState === WebSocket.CONNECTING) {
      tcSocket.addEventListener('open', () => resolve(tcSocket), { once: true });
      return;
    }
    tcSocket = new WebSocket(tcWsUrl());
    tcSocket.onopen = () => {
      _tcReconnectDelay = 1000;
      clearInterval(_tcPing);
      _tcPing = setInterval(() => {
        if (tcSocket && tcSocket.readyState === WebSocket.OPEN) tcSocket.send('{"type":"ping"}');
      }, 20000);
      if (tcRoom && tcName) tcSend({ type: 'toci_join_room', roomCode: tcRoom, playerName: tcName, mode: tcMod });
      if (document.getElementById('tc-status')) tcStatus('');
      resolve(tcSocket);
    };
    tcSocket.onerror = (err) => {
      tcStatus('Se reconectează…');
      reject(err);
    };
    tcSocket.onclose = () => {
      clearInterval(_tcPing);
      tcStatus('Conexiune pierdută. Se reconectează…');
      tcScheduleReconnect();
    };
    tcSocket.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.type !== 'pong') tcOnMessage(m);
    };
  });
}

function tcSend(msg) {
  if (!tcSocket || tcSocket.readyState !== WebSocket.OPEN) {
    tcStatus('Nu ești conectat la server.');
    return;
  }
  // altă mutare trimisă cât prima încă așteaptă confirmarea
  if (tcPrezis && (msg.type === 'toci_draw' || msg.type === 'toci_put')) tcPrezis.urmeaza = true;
  tcSocket.send(JSON.stringify(msg));
}

window.addEventListener('pagehide', () => {
  const s = tcSocket;
  tcSocket = null;
  clearInterval(_tcPing);
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) tcConnect().catch(() => {});
});

function tcOnMessage(m) {
  const page = document.body.dataset.page;
  if (m.type === 'toci_room_created') {
    if (page === 'toci-lobby' && tcPendingCreate) {
      window.location.href = `toci-game.html?room=${m.roomCode}&player=${encodeURIComponent(tcPendingCreate)}&mode=${tcMod}`;
    }
    return;
  }
  if (m.type === 'masa') {
    if (window.Masa) Masa.aplica(m.masa);
    return;
  }
  if (m.type === 'toci_error' || m.type === 'error') {
    tcToast(m.message);
    tcAsteapta = false;
    tcRenuntaDrop();
    // mutarea arătată în avans n-a fost primită: punem cartea înapoi
    if (tcPrezis && tcStareServer) { tcPrezis = null; tcAplicaStarea(tcStareServer); }
    if (tcTragAvans) { tcOpresteTragAvans(); if (tcStareServer) tcDeseneazaCercDinNou(); }
    return;
  }
  if (m.type === 'toci_state' && page === 'toci-game') tcPrimesteStarea(m.state);
}

function tcToast(text) {
  if (!text) return;
  if (window.CardFX) CardFX.toast(text);
  else tcStatus(text);
}

// ---------------------------------------------------------------- cărțile

const TC_DIR = 'cards/';
const TC_RANG = { A: '1', J: 'jack', Q: 'queen', K: 'king' };
const TC_SIMBOL = { heart: '♥', diamond: '♦', club: '♣', spade: '♠' };
const TC_SUITS = ['heart', 'diamond', 'club', 'spade'];

const tcImg = (nume) => `<img class="card-img" src="${TC_DIR}${nume}.webp" alt="" draggable="false" decoding="async" />`;
const tcFata = (c) => tcImg(`${c.suit}_${TC_RANG[c.rank] || c.rank}`);
const tcSpate = () => tcImg('back-red');
const tcText = (c) => (c ? `${c.rank}${TC_SIMBOL[c.suit]}` : '');

// ---------------------------------------------------------------- regulile

const TC_REGULI = `
  <h2>Cum se joacă Toci</h2>
  <p class="tb-r-scop">Scapă primul de toate cărțile. Cine rămâne cu cărți e <b>„tocit”</b>.</p>
  <h3>Pachetul</h3>
  <p>Toate cele 52 de cărți stau la mijloc, cu fața în jos. Nu se împart cărți în mână: fiecare își face un <b>teanc</b> în fața lui.</p>
  <h3>Mutarea</h3>
  <p>La rândul tău tragi o carte din pachet și o <b>muți cu degetul</b> unde vrei s-o pui (sau atingi locul):</p>
  <ul>
    <li><b>🏠 În casă</b>: fiecare culoare urcă de la <b>As la Popă (K)</b>, aceeași culoare (după A♣ vine 2♣, apoi 3♣…).</li>
    <li><b>➡️ Pe teancul celuilalt</b>: dacă e exact următoarea ca număr, orice culoare (peste un 6 pui un 7).</li>
    <li><b>⬇️ Pe teancul tău</b>: dacă nu merge nicăieri. Aici ți se termină rândul.</li>
  </ul>
  <p>Cât timp pui în casă sau la celălalt, <b>tragi din nou</b>.</p>
  <p><b>Cartea de sus de pe teancul tău</b> o poți muta la rândul tău, înainte să tragi: <b>în casă</b> sau <b>pe teancul celuilalt</b>, dacă e exact următoarea (8 peste 7). Trage-o cu degetul acolo sau atinge locul. Dacă o lași unde nu merge, cartea tremură și se întoarce.</p>
  <h3>Ordinea</h3>
  <div class="tb-r-valori"><span>A</span><span>2</span><span>3</span><span>…</span><span>10</span><span>J</span><span>Q</span><span>K</span></div>
  <h3>Toci! 📣</h3>
  <p>Apare butonul <b>Toci!</b> când celălalt scapă o mutare:</p>
  <ul>
    <li>pune la el o carte trasă care mergea în casă sau la tine;</li>
    <li>trage din pachet deși cartea de sus de pe teancul lui mergea în casă sau la tine.</li>
  </ul>
  <p>Butonul apare de fiecare dată în alt loc pe ecran: fii atent! Ai <b>5 secunde</b> să-l apeși. Dacă îl prinzi, primește o carte de pe teancul tău și <b>pierde dreptul</b> să mai mute cartea scăpată (are un 🔒). Dacă nu apeși la timp, scapă.</p>
  <h3>Când se termină pachetul</h3>
  <p>Fiecare își întoarce teancul cu fața în jos și trage din el, la fel ca din pachet.</p>
  <h3>Finalul</h3>
  <p>Câștigă cine rămâne primul fără nicio carte, după ce s-a terminat pachetul.</p>
  <h3>Modul Cerc ⭕</h3>
  <p>Toate cărțile stau <b>întoarse, într-un cerc</b>, iar în mijloc e <b>o singură casă</b>. La rândul tău <b>alegi orice carte din cerc</b>: atinge-o sau plimbă degetul pe cerc (cartea de sub deget se ridică) și ridică degetul pe cea pe care o vrei.</p>
  <p>În casă urcă <b>orice culoare</b>, în ordine: A, 2, 3 … 10, J, Q, K, apoi <b>iar de la As</b>. Restul e la fel: teancurile, „Toci!”, iar când se golește cercul, fiecare își întoarce teancul.</p>`;

function tcDeschideReguli() {
  let fundal = document.getElementById('tc-reguli');
  if (!fundal) {
    fundal = document.createElement('div');
    fundal.id = 'tc-reguli';
    fundal.className = 'tb-foaie-fundal';
    fundal.innerHTML = `<div class="tb-foaie tb-reguli" role="dialog" aria-modal="true">
      <button type="button" class="tb-inchide" aria-label="Închide" data-sunet="inapoi">×</button>${TC_REGULI}</div>`;
    fundal.addEventListener('click', (e) => {
      if (e.target === fundal || e.target.closest('.tb-inchide')) fundal.hidden = true;
    });
    document.body.appendChild(fundal);
  }
  fundal.hidden = false;
  fundal.querySelector('.tb-foaie').scrollTop = 0;
}

// ---------------------------------------------------------------- lobby

function tcInitLobby() {
  const input = document.getElementById('tc-player-name');
  const btn = document.getElementById('tc-create');
  const user = typeof getLoggedInUser === 'function' ? getLoggedInUser() : null;
  if (user && input) input.value = (user.name || '').charAt(0).toUpperCase() + (user.name || '').slice(1);
  document.getElementById('tc-reguli-lobby').addEventListener('click', tcDeschideReguli);
  // modul de joc: ultimul ales rămâne bifat
  try { const v = localStorage.getItem('toci-mod'); if (v === 'cerc' || v === 'clasic') tcMod = v; } catch (_) {}
  const moduri = document.getElementById('tc-moduri');
  const marcheaza = () => moduri.querySelectorAll('.tb-mod').forEach((b) => {
    const da = b.dataset.mod === tcMod;
    b.classList.toggle('tb-mod-ales', da);
    b.setAttribute('aria-checked', da ? 'true' : 'false');
  });
  moduri.addEventListener('click', (e) => {
    const b = e.target.closest('.tb-mod');
    if (!b) return;
    tcMod = b.dataset.mod;
    try { localStorage.setItem('toci-mod', tcMod); } catch (_) {}
    marcheaza();
  });
  marcheaza();
  btn.addEventListener('click', async () => {
    const name = (input.value || '').trim();
    if (!name) {
      input.focus();
      return;
    }
    tcPendingCreate = name;
    btn.disabled = true;
    tcStatus('Pornim jocul…');
    try {
      await tcConnect();
      tcSend({ type: 'toci_create_room' });
    } catch (_) {
      btn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------- jocul

const $tc = (id) => document.getElementById(id);
let tcAsteapta = false; // am trimis o mutare și așteptăm răspunsul
let tcPrimaStare = true;
let tcUltimaAnimata = 0;
// Mutările „pune” se arată pe ecran imediat, fără să așteptăm drumul până la
// server și înapoi; serverul doar le confirmă (sau, dacă nu erau bune, revenim).
let tcStareServer = null; // ultima stare venită de la server
let tcPrezis = null;      // mutarea arătată deja, neconfirmată: { id, sursa, unde, tinta, baza }
let tcUltimulToci = 0;
let tcFereastraToci = null;
let tcFinalArătat = null;

function tcNume(n) {
  const s = String(n || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
}
function tcGenitiv(n) {
  const nume = tcNume(n);
  if (!nume) return 'celuilalt';
  return /a$/i.test(nume) ? nume.slice(0, -1) + 'ei' : 'lui ' + nume;
}
// „tocit” / „tocită” după nume (ca la genitiv: numele în -a sunt de fată)
const tcTocit = (n) => (/a$/i.test(String(n || '').trim()) ? 'tocită' : 'tocit');

function tcCarti(n) {
  if (n === 1) return 'o carte';
  if (n === 0) return 'nicio carte';
  return n % 100 === 0 || n % 100 >= 20 ? `${n} de cărți` : `${n} cărți`;
}

function tcInitGame() {
  const params = new URLSearchParams(window.location.search);
  tcRoom = (params.get('room') || '').toUpperCase();
  tcName = params.get('player') || 'Anonim';
  tcMod = params.get('mode') === 'cerc' ? 'cerc' : 'clasic';
  if (window.Masa) Masa.conecteaza(tcSend);
  if (window.CardFX) CardFX.preload(CardFX.allCardNames().filter((n) => n.indexOf('joker') === -1).map((n) => `${TC_DIR}${n}.webp`));

  // casa (patru locuri sau, în modul Cerc, unul singur în mijlocul cercului)
  const casa = $tc('tc-casa');
  tcAranjeazaModul(tcMod);
  tcInitCerc();

  $tc('tc-eu-nume').textContent = tcNume(tcName);
  $tc('tc-reguli-btn').addEventListener('click', tcDeschideReguli);
  $tc('tc-back-top').addEventListener('click', () => { window.location.href = '../2222.html'; });
  $tc('tc-play-again').addEventListener('click', () => tcSend({ type: 'toci_play_again' }));
  $tc('toci-home-overlay').addEventListener('click', () => { window.location.href = '../2222.html'; });
  $tc('tc-toci').addEventListener('click', () => {
    tcSend({ type: 'toci_call' });
    $tc('tc-toci').hidden = true;
  });

  // atingerile
  $tc('tc-pachet').addEventListener('click', tcTrage);
  $tc('tc-ascuns-eu').addEventListener('click', tcTrage);
  casa.addEventListener('click', () => {
    if (tcDupaTragere()) return;
    tcPune(tcState && tcState.trasa ? 'trasa' : 'teanc', 'casa');
  });
  $tc('tc-teanc-el').addEventListener('click', () => {
    if (tcDupaTragere() || !tcState) return;
    // cartea trasă sau, dacă n-ai tras încă, cartea de sus de pe teancul tău
    if (tcState.trasa) tcPune('trasa', 'el');
    else if (tcState.eu.teanc) tcPune('teanc', 'el');
  });
  $tc('tc-teanc-eu').addEventListener('click', () => {
    if (!tcState || tcDupaTragere()) return;
    if (tcState.trasa) tcPune('trasa', 'eu');
    else tcPune('teanc', 'casa');
  });
  // tragerea cu degetul: cartea trasă și cartea de sus de pe teancul tău
  [$tc('tc-trasa'), $tc('tc-teanc-eu')].forEach((el) => el.addEventListener('pointerdown', tcApasa));

  tcConnect()
    .then(() => tcSend({ type: 'toci_join_room', roomCode: tcRoom, playerName: tcName, mode: tcMod }))
    .catch(() => {});
}

// Am trimis o mutare și așteptăm serverul. Dacă răspunsul nu vine (conexiune
// căzută fără să știe telefonul), nu lăsăm jocul blocat: după 6 s deblocăm
// atingerile și refacem conexiunea, care aduce starea la zi.
let tcTimerAsteptare = null;
function tcIncepeAsteptarea() {
  tcAsteapta = true;
  clearTimeout(tcTimerAsteptare);
  tcTimerAsteptare = setTimeout(() => {
    if (!tcAsteapta && !tcPrezis) return;
    tcAsteapta = false;
    tcPrezis = null;
    tcOpresteTragAvans();
    tcRenuntaDrop();
    tcStatus('Se reconectează…');
    const s = tcSocket;
    if (s && s.readyState === WebSocket.OPEN) { try { s.close(); } catch (_) {} } // onclose reconectează
    else tcConnect().catch(() => {});
  }, 6000);
}

// ieși din aplicație cu o carte în mână: o lăsăm înapoi, ca să nu rămână „agățată”
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  const d = tcDrag;
  if (!d) return;
  tcDrag = null;
  tcOpresteAscultarea(d);
  if (d.tinta) d.tinta.el.classList.remove('tc-tinta');
  if (d.clona) d.clona.remove();
  d.el.classList.remove('tc-ridicat');
});

function tcPotMuta() {
  return !!(tcState && tcState.status === 'active' && tcState.yourTurn && !tcAsteapta);
}

// `loc`: în modul Cerc, locul din cerc al cărții alese
function tcTrage(loc) {
  if (!tcPotMuta() || tcState.trasa) return;
  if (!tcState.pachet && !tcState.eu.ascuns && !tcState.eu.n) return;
  tcIncepeAsteptarea();
  tcSend(Number.isInteger(loc) ? { type: 'toci_draw', loc } : { type: 'toci_draw' });
  tcTragereInAvans(loc);
}

// Ce carte iese din pachet știe doar serverul. Ca să nu stea nimic pe loc, cartea
// pleacă imediat cu spatele în sus spre locul ei; când vine răspunsul, se întoarce.
let tcTragAvans = null; // { ghost, inner, front, ajuns, carte, img, timer }

function tcTragereInAvans(loc) {
  tcOpresteTragAvans();
  if (!window.CardFX || !CardFX.canAnimate() || !tcState) return;
  const dinCerc = Number.isInteger(loc) && tcCercEl[loc];
  const din = dinCerc ? tcCercEl[loc] : $tc(tcState.pachet > 0 ? 'tc-pachet' : 'tc-ascuns-eu');
  const tinta = $tc('tc-trasa');
  const from = din.getBoundingClientRect();
  const to = tinta.getBoundingClientRect();
  if (!from.width || !to.width) return;
  if (dinCerc) din.classList.add('tc-cc-gol');

  const ghost = document.createElement('div');
  ghost.className = 'cfx-ghost';
  ghost.style.left = `${to.left}px`;
  ghost.style.top = `${to.top}px`;
  ghost.style.width = `${to.width}px`;
  ghost.style.height = `${to.height}px`;
  ghost.style.zIndex = '9999';
  const inner = document.createElement('div');
  inner.className = 'cfx-inner';
  inner.style.transform = 'rotateY(180deg)';
  const front = document.createElement('div');
  front.className = 'cfx-face cfx-front';
  const back = document.createElement('div');
  back.className = 'cfx-face cfx-back';
  back.innerHTML = tcSpate();
  inner.append(front, back);
  ghost.appendChild(inner);
  document.body.appendChild(ghost);

  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const s0 = from.width / to.width;
  const a = { ghost, inner, front, ajuns: false, carte: null, img: null };
  const mers = ghost.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${s0})` },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 30}px) scale(${(s0 + 1) / 2 * 1.1}) rotate(-5deg)`, offset: 0.55 },
    { transform: 'translate(0, 0) scale(1)' },
  ], { duration: 300, easing: 'cubic-bezier(0.3, 0.65, 0.35, 1)', fill: 'forwards' });
  const ajunge = () => { if (a.ajuns) return; a.ajuns = true; tcIntoarceAvans(a); };
  mers.onfinish = ajunge;
  mers.oncancel = ajunge;
  a.timer = setTimeout(() => { if (tcTragAvans === a) tcOpresteTragAvans(); }, 6500);
  tcTragAvans = a;
  if (window.Sunet) Sunet.play('carte');
}

// a sosit și cartea, și răspunsul serverului: o întoarcem cu fața în sus
function tcIntoarceAvans(a) {
  if (tcTragAvans !== a || !a.ajuns || !a.carte || a.intors) return;
  a.intors = true;
  let gata = false;
  const fin = () => {
    if (gata) return;
    gata = true;
    if (tcTragAvans === a) tcTragAvans = null;
    clearTimeout(a.timer);
    a.ghost.remove();
    if (a.img) a.img.style.visibility = '';
    CardFX.land($tc('tc-trasa'));
  };
  const intoarcere = a.inner.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }],
    { duration: 220, easing: 'ease-in-out', fill: 'forwards' });
  intoarcere.onfinish = fin;
  intoarcere.oncancel = fin;
  setTimeout(fin, 700);
}

function tcDeseneazaCercDinNou() {
  if (tcModAranjat === 'cerc' && tcState) tcDeseneazaCercul(tcState);
}

// tragerea n-a mers (eroare, conexiune pierdută): cartea în zbor dispare
function tcOpresteTragAvans() {
  const a = tcTragAvans;
  if (!a) return;
  tcTragAvans = null;
  clearTimeout(a.timer);
  a.ghost.remove();
  if (a.img) a.img.style.visibility = '';
}

function tcPune(sursa, unde) {
  if (!tcPotMuta()) return;
  if (sursa === 'trasa' && !tcState.trasa) return;
  if (sursa === 'teanc' && !tcState.eu.teanc) return;
  tcIncepeAsteptarea();
  tcSend({ type: 'toci_put', sursa, unde });
  tcArataInAvans(sursa, unde);
}

// starea de după mutarea mea, calculată pe telefon (aceleași reguli ca pe server)
function tcStarePrezisa(st, sursa, unde) {
  if (!st || st.status !== 'active' || !st.yourTurn) return null;
  const c = sursa === 'trasa' ? st.trasa : st.eu.teanc;
  if (!c || !tcMutareBuna(sursa, c, unde, st)) return null;
  const p = JSON.parse(JSON.stringify(st));
  if (sursa === 'trasa') p.trasa = null;
  else {
    p.eu.teanc = p.eu.sub;
    p.eu.sub = null;
    p.eu.n = Math.max(0, p.eu.n - 1);
    p.eu.blocat = false;
  }
  let tinta;
  if (unde === 'casa') {
    if (p.mod === 'cerc') p.casaSus = c; else p.casa[c.suit] = c;
    p.casaN += 1;
    p.eu.total -= 1;
    tinta = 'casa';
  } else if (unde === 'el') {
    p.el.sub = p.el.teanc;
    p.el.teanc = c;
    p.el.n += 1;
    p.el.blocat = false;
    p.eu.total -= 1;
    p.el.total += 1;
    tinta = 'teanc:el';
  } else {
    p.eu.sub = p.eu.teanc;
    p.eu.teanc = c;
    p.eu.n += 1;
    p.eu.blocat = false;
    p.yourTurn = false; // pusă la tine: ți s-a terminat rândul
    p.randul = 'el';
    tinta = 'teanc:eu';
  }
  const baza = st.ultimaMutare ? Math.floor(st.ultimaMutare.nr) : 0;
  p.ultimaMutare = { nr: baza + 0.5, cine: 'eu', tip: 'pune', carte: c, din: sursa === 'trasa' ? 'trasa' : 'teanc:eu', unde: tinta, intors: false };
  return { p, prezis: { id: c.id, sursa, unde, tinta, baza } };
}

// arată mutarea acum; mesajul a plecat deja spre server
function tcArataInAvans(sursa, unde) {
  if (tcPrezis) return; // una singură neconfirmată odată
  const r = tcStarePrezisa(tcState, sursa, unde);
  if (!r) return;
  tcPrezis = r.prezis;
  tcAplicaStarea(r.p, true);
}

function tcPrimesteStarea(st) {
  tcStareServer = st;
  const pr = tcPrezis;
  if (pr) {
    const um = st.ultimaMutare;
    const nr = um ? Math.floor(um.nr) : 0;
    if (um && um.cine === 'eu' && um.tip === 'pune' && um.carte && um.carte.id === pr.id && um.unde === pr.tinta && nr > pr.baza) {
      // confirmată: cartea e deja acolo, n-o mai animăm încă o dată
      tcPrezis = null;
      tcUltimaAnimata = Math.max(tcUltimaAnimata, um.nr);
      if (pr.urmeaza) {
        // mai e o mutare pe drum (ex. ai și tras deja): așteptăm și răspunsul ei
        tcAplicaStarea(st);
        tcIncepeAsteptarea();
        return;
      }
    } else if (nr <= pr.baza) {
      // o stare mai veche decât mutarea mea (ex. s-a închis fereastra de „Toci!”):
      // o arătăm, dar cu mutarea mea deja făcută
      const r = tcStarePrezisa(st, pr.sursa, pr.unde);
      if (r) { tcAplicaStarea(r.p, true); return; }
      tcPrezis = null;
    } else {
      tcPrezis = null; // serverul a hotărât altceva: are dreptate el
    }
  }
  tcAplicaStarea(st);
}

// --- un loc cu o carte (cu fața sau spatele); se redesenează doar dacă s-a schimbat
function tcLoc(el, c, spate) {
  const cheie = c ? c.id : spate ? 'spate' : '';
  if (el.dataset.c === cheie) return;
  el.dataset.c = cheie;
  el.classList.toggle('tc-gol', !cheie);
  el.innerHTML = c ? tcFata(c) : spate ? tcSpate() : '';
}

// elementul de pe ecran pentru un loc din mutare
function tcElLoc(loc, carte) {
  if (loc === 'pachet') return $tc('tc-pachet');
  if (loc === 'trasa') return $tc('tc-trasa');
  if (loc === 'casa') {
    return tcModAranjat === 'cerc'
      ? document.querySelector('#tc-casa .tc-loc')
      : document.querySelector(`#tc-casa .tc-loc[data-suit="${carte.suit}"]`);
  }
  const [ce, cine] = String(loc).split(':');
  if (ce === 'cerc') return tcCercEl[Number(cine)] || $tc('tc-cerc');
  return $tc(`tc-${ce}-${cine}`);
}

// ---------------------------------------------------------------- modul Cerc
// 52 de cărți întoarse, așezate într-un cerc în jurul casei. Le alegi după unghi:
// contează doar în ce direcție față de centru e degetul, deci nu trebuie să nimerești
// exact cartea mică. Cât ții degetul pe cerc, cartea de sub el se ridică și se mărește;
// o iei când ridici degetul (sau dintr-o simplă atingere).

const TC_CERC_N = 52;
let tcModAranjat = null;
const tcCercEl = []; // elementele cărților din cerc, pe loc
let tcCercGeom = null; // centrul, raza și mărimea cărților (în pixeli, față de cerc)
let tcCercAles = -1;
let tcCercDeget = null;

function tcAranjeazaModul(mod) {
  if (tcModAranjat === mod) return;
  tcModAranjat = mod;
  const cerc = mod === 'cerc';
  const casa = $tc('tc-casa');
  casa.textContent = '';
  (cerc ? ['una'] : TC_SUITS).forEach((s) => {
    const d = document.createElement('div');
    d.className = 'tc-loc tc-gol';
    d.dataset.suit = s;
    d.dataset.gol = cerc ? 'A' : TC_SIMBOL[s];
    casa.appendChild(d);
  });
  document.querySelector('.tc-layout').classList.toggle('tc-mod-cerc', cerc);
  $tc('tc-cerc').hidden = !cerc;
  $tc('tc-rand-pachet').classList.toggle('tc-ascunde', cerc);
  const centru = $tc('tc-cerc-centru');
  const trasa = $tc('tc-trasa-stiva');
  if (cerc) {
    // casa și cartea trasă se mută în mijlocul cercului
    const casaStiva = document.createElement('div');
    casaStiva.className = 'tc-stiva';
    casaStiva.id = 'tc-casa-stiva';
    casaStiva.appendChild(casa);
    const et = document.createElement('span');
    et.className = 'tc-eticheta';
    et.textContent = 'Casa';
    casaStiva.appendChild(et);
    centru.append(casaStiva, trasa);
    tcConstruiesteCerc();
  } else {
    const casaStiva = $tc('tc-casa-stiva');
    $tc('tc-cerc').before(casa);
    if (casaStiva) casaStiva.remove();
    $tc('tc-rand-pachet').appendChild(trasa);
  }
}

function tcConstruiesteCerc() {
  const cont = $tc('tc-cerc-carti');
  if (tcCercEl.length) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < TC_CERC_N; i++) {
    const d = document.createElement('div');
    d.className = 'tc-cc';
    frag.appendChild(d);
    tcCercEl.push(d);
  }
  cont.appendChild(frag);
  tcAsazaCercul();
}

// pozițiile cărților (doar la început și când se schimbă mărimea ecranului)
function tcAsazaCercul() {
  const el = $tc('tc-cerc');
  if (!el || el.hidden || !tcCercEl.length) return;
  const L = el.clientWidth;
  if (!L) return;
  const w = Math.max(20, Math.min(32, L * 0.082));
  const h = w * 1.45;
  const R = L / 2 - h / 2 - 14; // loc pentru cartea ridicată
  tcCercGeom = { L, R, w, h };
  el.style.setProperty('--cerc-r', `${R}px`); // raza inelului auriu care „respiră”
  tcCercEl.forEach((d, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / TC_CERC_N;
    d.style.width = `${w}px`;
    d.style.height = `${h}px`;
    d.style.left = `${L / 2 + R * Math.cos(a) - w / 2}px`;
    d.style.top = `${L / 2 + R * Math.sin(a) - h / 2}px`;
    d.style.setProperty('--rot', `${(a * 180) / Math.PI + 90}deg`);
  });
}

// Animația de început: cărțile pornesc din mijloc și se așază una câte una pe
// cerc, ca și cum le-ar împărți cineva în jurul casei. Rulează la începutul
// fiecărui joc (înainte de prima mutare).
let tcCercAnimat = false;
function tcAnimeazaCercul() {
  const g = tcCercGeom;
  if (!g || !window.CardFX || !CardFX.canAnimate()) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const PAS = 22; // ms între două cărți
  tcCercEl.forEach((d, i) => {
    const x = parseFloat(d.style.left) + g.w / 2;
    const y = parseFloat(d.style.top) + g.h / 2;
    const rot = d.style.getPropertyValue('--rot');
    d.animate(
      [
        { transform: `translate(${g.L / 2 - x}px, ${g.L / 2 - y}px) rotate(0deg) scale(0.6)`, opacity: 0 },
        { transform: `translate(${(g.L / 2 - x) * 0.15}px, ${(g.L / 2 - y) * 0.15}px) rotate(${rot}) scale(1.12)`, opacity: 1, offset: 0.75 },
        { transform: `translate(0, 0) rotate(${rot}) scale(1)`, opacity: 1 },
      ],
      { duration: 420, delay: i * PAS, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)', fill: 'backwards' }
    );
  });
  // foșnetul cărților împărțite (câteva, nu 52)
  if (window.Sunet) for (let k = 0; k < 8; k++) Sunet.play('carte', (k * PAS * 6.5) / 1000);
}

function tcDeseneazaCercul(st) {
  const flags = st.cerc || [];
  tcCercEl.forEach((d, i) => d.classList.toggle('tc-cc-gol', !flags[i]));
  // joc nou (nicio mutare încă): cercul se construiește cu animație, o singură dată
  if (st.status === 'active' && !st.ultimaMutare) {
    if (!tcCercAnimat) { tcCercAnimat = true; tcAnimeazaCercul(); }
  } else if (st.ultimaMutare) {
    tcCercAnimat = false; // la „Joacă din nou” se animă iar
  }
  const pot = tcPotAlegeDinCerc();
  $tc('tc-cerc').classList.toggle('tc-cerc-activ', pot);
  if (!pot) tcCercMarcheaza(-1);
}

function tcPotAlegeDinCerc() {
  const st = tcState;
  return !!(st && st.mod === 'cerc' && tcPotMuta() && !st.trasa && st.pachet > 0);
}

// cartea din cerc cea mai apropiată (ca unghi) de punctul x, y; -1 dacă e prea în mijloc
function tcCercLaPunct(x, y) {
  const g = tcCercGeom;
  const st = tcState;
  if (!g || !st || !st.cerc) return -1;
  const r = $tc('tc-cerc').getBoundingClientRect();
  const dx = x - (r.left + g.L / 2);
  const dy = y - (r.top + g.L / 2);
  if (Math.hypot(dx, dy) < g.R - g.h * 1.3) return -1; // în mijloc: acolo e casa
  let f = ((Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI)) * TC_CERC_N;
  f = ((f % TC_CERC_N) + TC_CERC_N) % TC_CERC_N;
  let best = -1;
  let bestD = Infinity;
  st.cerc.forEach((are, i) => {
    if (!are) return;
    let d = Math.abs(i - f);
    d = Math.min(d, TC_CERC_N - d);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function tcCercMarcheaza(i) {
  if (tcCercAles === i) return;
  if (tcCercAles >= 0 && tcCercEl[tcCercAles]) tcCercEl[tcCercAles].classList.remove('tc-cc-ales');
  tcCercAles = i;
  if (i >= 0 && tcCercEl[i]) {
    tcCercEl[i].classList.add('tc-cc-ales');
    if (window.Sunet) Sunet.play('tasta');
  }
}

function tcInitCerc() {
  const el = $tc('tc-cerc');
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tc-cerc-centru') || tcCercDeget !== null) return;
    if (!tcPotAlegeDinCerc()) return;
    const i = tcCercLaPunct(e.clientX, e.clientY);
    if (i < 0) return;
    e.preventDefault();
    tcCercDeget = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    tcCercMarcheaza(i);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== tcCercDeget) return;
    const i = tcCercLaPunct(e.clientX, e.clientY);
    if (i >= 0) tcCercMarcheaza(i);
  });
  const gata = (e) => {
    if (e.pointerId !== tcCercDeget) return;
    tcCercDeget = null;
    const i = tcCercAles;
    // ridici degetul pe cerc: iei cartea; dacă l-ai dus în mijloc sau s-a anulat, nu
    const peCerc = e.type === 'pointerup' && tcCercLaPunct(e.clientX, e.clientY) >= 0;
    if (i >= 0 && peCerc && tcPotAlegeDinCerc()) tcTrage(i);
    else tcCercMarcheaza(-1);
  };
  el.addEventListener('pointerup', gata);
  el.addEventListener('pointercancel', gata);
  el.addEventListener('lostpointercapture', gata);
  let t = null;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(tcAsazaCercul, 80); });
}

function tcAplicaStarea(st, prezis) {
  const prev = tcState;
  tcState = st;
  tcAsteapta = false;
  if (st.mod) tcAranjeazaModul(st.mod);
  // la o mutare arătată în avans, plasa de siguranță rămâne pornită până confirmă serverul
  if (!prezis) clearTimeout(tcTimerAsteptare);
  if (window.Masa) Masa.dinStare(st.masa);

  const um = st.ultimaMutare;
  let deAnimat = !tcPrimaStare && um && um.nr > tcUltimaAnimata && window.CardFX && CardFX.canAnimate();
  // cartea trasă de mine e deja în zbor (pornită la atingere): doar o întoarcem
  const tragAvans = !prezis && deAnimat && tcTragAvans && um.cine === 'eu' && um.tip === 'trage' ? tcTragAvans : null;
  if (tragAvans) deAnimat = false;
  // cartea lăsată cu degetul pornește spre locul ei exact de unde ai lăsat-o
  let rectDrop = null;
  if (tcDrop) {
    if (deAnimat && um.cine === 'eu' && um.tip === 'pune') rectDrop = tcDrop.rect;
    tcRenuntaDrop();
  }
  if (tcDrag) tcAnuleazaTragerea();
  const deUnde = deAnimat && !rectDrop ? tcElLoc(um.din, um.carte) : null;
  const rectDin = rectDrop || (deUnde ? deUnde.getBoundingClientRect() : null);

  // --- numele și numărătorile
  const opp = tcNume(st.opponentName || st.opponentLeftName) || '…';
  $tc('tc-el-nume').textContent = opp;
  $tc('tc-et-el').textContent = st.opponentName || st.opponentLeftName ? `Teancul ${tcGenitiv(st.opponentName || st.opponentLeftName)}` : 'Teancul lui';
  $tc('tc-scor-eu-nume').textContent = tcNume(st.youName || tcName);
  $tc('tc-scor-el-nume').textContent = opp;
  $tc('tc-scor-eu').textContent = st.eu.total;
  $tc('tc-scor-el').textContent = st.el.total;
  $tc('tc-casa-n').textContent = `Casa ${st.casaN}/52`;
  $tc('tc-eu-info').textContent = tcCarti(st.eu.total);
  $tc('tc-el-info').textContent = tcCarti(st.el.total);

  // --- locurile
  if (tcModAranjat === 'cerc') tcLoc(document.querySelector('#tc-casa .tc-loc'), st.casaSus);
  else TC_SUITS.forEach((s) => tcLoc(document.querySelector(`#tc-casa .tc-loc[data-suit="${s}"]`), st.casa[s]));
  tcLoc($tc('tc-pachet'), null, st.pachet > 0);
  $tc('tc-pachet-n').textContent = st.pachet ? `Pachet · ${st.pachet}` : 'Pachet gol';
  tcLoc($tc('tc-trasa'), st.trasa);
  tcLoc($tc('tc-teanc-eu'), st.eu.teanc);
  tcLoc($tc('tc-teanc-el'), st.el.teanc);
  tcLoc($tc('tc-ascuns-eu'), null, st.eu.ascuns > 0);
  tcLoc($tc('tc-ascuns-el'), null, st.el.ascuns > 0);
  $tc('tc-n-eu').textContent = st.eu.n || '';
  $tc('tc-n-el').textContent = st.el.n || '';
  $tc('tc-na-eu').textContent = st.eu.ascuns || '';
  $tc('tc-na-el').textContent = st.el.ascuns || '';
  if (tcModAranjat === 'cerc') {
    if (!tcCercGeom) tcAsazaCercul();
    tcDeseneazaCercul(st);
  }
  // după pachet, fiecare trage din teancul lui întors
  const faza2 = st.status === 'active' && !st.pachet;
  document.querySelector('.tc-layout').classList.toggle('tc-faza2', faza2);
  // locul „De tras” apare doar când e nevoie de el: după ce s-a terminat pachetul
  // (sau dacă are deja cărți întoarse); până atunci nu-l arătăm deloc
  $tc('tc-mic-eu').classList.toggle('tc-arata', faza2 || st.eu.ascuns > 0);
  $tc('tc-mic-el').classList.toggle('tc-arata', faza2 || st.el.ascuns > 0);

  // --- ce se poate atinge acum
  const randMeu = st.status === 'active' && st.yourTurn;
  $tc('tc-pachet').classList.toggle('tc-atinge', randMeu && !st.trasa && st.pachet > 0);
  $tc('tc-ascuns-eu').classList.toggle('tc-atinge', randMeu && !st.trasa && !st.pachet);
  $tc('tc-trasa').classList.toggle('tc-a-mea', randMeu && !!st.trasa);
  $tc('tc-teanc-eu').classList.toggle('tc-se-trage', randMeu && !st.trasa && !!st.eu.teanc && !st.eu.blocat);
  // cartea cu care ai fost prins la „Toci!” nu se mai poate muta: are un lacăt
  $tc('tc-teanc-eu').classList.toggle('tc-blocat', !!st.eu.blocat);
  $tc('tc-teanc-el').classList.toggle('tc-blocat', !!st.el.blocat);

  // --- pastila
  const pill = $tc('tc-pill');
  let text = '';
  if (st.status === 'waiting') text = st.opponentLeftName ? `Invitație trimisă lui ${tcNume(st.opponentLeftName)} 💌` : 'Așteptăm să intre 💌';
  else if (st.status === 'active') {
    if (!st.yourTurn) text = `Rândul ${tcGenitiv(st.opponentName)}`;
    else text = 'Rândul tău';
  }
  pill.textContent = text;
  pill.hidden = !text;
  pill.classList.toggle('tb-pill-eu', randMeu);
  if (randMeu && prev && prev.status === 'active' && !prev.yourTurn && window.Sunet) Sunet.play('tap', 0.4);

  // --- animația ultimei mutări
  if (deAnimat) tcAnimeaza(um, rectDin);
  if (tragAvans) {
    const img = $tc('tc-trasa').querySelector('.card-img');
    if (img) img.style.visibility = 'hidden';
    tragAvans.img = img;
    tragAvans.carte = um.carte;
    tragAvans.front.innerHTML = tcFata(um.carte);
    tcIntoarceAvans(tragAvans);
  }
  if (um) tcUltimaAnimata = um.nr;

  // --- Toci!
  tcArataToci(st);
  const tr = st.tociRezultat;
  if (tr && tr.nr > tcUltimulToci) {
    if (!tcPrimaStare) tcAnuntaToci(tr, opp);
    tcUltimulToci = tr.nr;
  }

  // --- finalul
  if (st.status === 'finished') {
    clearTimeout(tcAplicaStarea._t);
    tcAplicaStarea._t = setTimeout(() => tcArataFinal(tcState), deAnimat ? 900 : 0);
  } else {
    $tc('tc-final').hidden = true;
    tcFinalArătat = null;
  }
  tcPrimaStare = false;
}

function tcAnimeaza(um, rectDin) {
  const tinta = tcElLoc(um.unde, um.carte);
  if (!tinta || !rectDin) return;
  const fata = tcFata(um.carte);
  // ascundem cartea de pe loc până ajunge copia în zbor
  const img = tinta.querySelector('.card-img');
  if (img && tinta.dataset.c === um.carte.id) img.style.visibility = 'hidden';
  const deLaSpate = um.tip === 'trage';
  CardFX.fly({
    from: rectDin,
    to: tinta,
    front: fata,
    back: deLaSpate ? tcSpate() : undefined,
    flip: deLaSpate ? 'toFront' : false, // pornește cu spatele și ajunge cu fața în sus
    duration: deLaSpate ? 420 : 380,
    mut: um.tip === 'trage',
    onLand: () => {
      if (img) img.style.visibility = '';
      CardFX.land(tinta);
      if (um.tip === 'trage' && window.Sunet) Sunet.play('carte');
      if (um.unde === 'casa') {
        if (window.Sunet) Sunet.play(um.carte.rank === 'K' ? 'magie' : 'castig');
        if (um.carte.rank === 'K') CardFX.ring(tinta, 'rgba(255, 209, 102, 0.95)');
      }
      if (um.tip === 'pune' && um.unde === 'teanc:el' && um.cine === 'eu') CardFX.floatText(tinta, '+1', { color: '#ffd166' });
    },
  });
}

function tcArataToci(st) {
  const btn = $tc('tc-toci');
  const t = st.toci;
  if (!t || !t.pot || st.status !== 'active') {
    btn.hidden = true;
    clearTimeout(tcFereastraToci);
    return;
  }
  if (!btn.hidden) return; // deja afișat pentru fereastra asta
  // de fiecare dată în alt loc pe ecran (și puțin rotit), ca să nu-l aștepți mereu în același loc
  const marime = 68;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const margine = 14;
  btn.style.left = `${Math.round(margine + Math.random() * Math.max(0, vw - marime - 2 * margine))}px`;
  btn.style.top = `${Math.round(margine + 40 + Math.random() * Math.max(0, vh - marime - 2 * margine - 40))}px`;
  btn.style.setProperty('--tc-rot', `${Math.round(Math.random() * 30 - 15)}deg`);
  btn.hidden = false;
  const inel = btn.querySelector('.tc-toci-timp');
  inel.style.animation = 'none';
  void inel.offsetWidth;
  inel.style.animation = `tcTimp ${t.ms}ms linear forwards`;
  if (window.Sunet) Sunet.play('notificare');
  clearTimeout(tcFereastraToci);
  tcFereastraToci = setTimeout(() => { btn.hidden = true; }, t.ms);
}

function tcAnuntaToci(tr, opp) {
  const ce = tr.unde === 'casa' ? 'mergea în casă' : tr.vinovat === 'eu' ? `mergea la ${opp}` : 'mergea la tine';
  const carte = tcText(tr.carte);
  if (tr.prins) {
    if (window.Sunet) Sunet.play(tr.vinovat === 'eu' ? 'infrangere' : 'victorie');
    const zona = $tc(tr.vinovat === 'eu' ? 'tc-teanc-eu' : 'tc-teanc-el');
    if (window.CardFX) {
      CardFX.floatText(zona, 'Toci! 📣', { color: '#ff5d73', size: '2rem' });
      CardFX.shake(zona);
    }
    tcToast(tr.vinovat === 'eu'
      ? `Toci! ${opp} te-a prins: ${carte} ${ce}. Ai primit o carte și nu mai ai voie s-o muți.`
      : `Toci! 🎯 L-ai prins: ${carte} ${ce}. I-ai dat o carte și nu mai are voie s-o mute.`);
  } else {
    tcToast(tr.vinovat === 'eu'
      ? `Ai scăpat 😅 ${carte} ${ce}.`
      : `Prea târziu: ${carte} ${ce}.`);
  }
}

function tcArataFinal(st) {
  if (!st || st.status !== 'finished') return;
  const plecat = !st.castigator;
  const opp = tcNume(st.opponentName || st.opponentLeftName) || 'Celălalt';
  const titlu = $tc('tc-final-titlu');
  const text = $tc('tc-final-text');
  if (plecat) {
    titlu.textContent = `${opp} a ieșit din joc`;
    text.textContent = '';
  } else if (st.castigator === 'eu') {
    titlu.textContent = 'Felicitări 🎉';
    text.textContent = `Ai scăpat primul de cărți. ${opp} a rămas ${tcTocit(opp)}, cu ${tcCarti(st.el.total)}.`;
  } else {
    titlu.textContent = `Ai rămas ${tcTocit(st.youName || tcName)} 😅`;
    text.textContent = `${opp} a scăpat primul de cărți. ${st.eu.total === 1 ? 'Ți-a' : 'Ți-au'} rămas ${tcCarti(st.eu.total)}.`;
  }
  titlu.classList.toggle('tb-titlu-mare', !plecat);
  const cheie = `${st.castigator}:${tcUltimaAnimata}`;
  if (tcFinalArătat === cheie) return;
  tcFinalArătat = cheie;
  const fundal = $tc('tc-final');
  fundal.hidden = false;
  const foaie = fundal.querySelector('.tb-foaie');
  foaie.classList.remove('tb-intra-foaie');
  void foaie.offsetWidth;
  foaie.classList.add('tb-intra-foaie');
  if (!plecat) {
    // victoria intră în clasament (o singură dată pentru jocul ăsta)
    if (st.castigator === 'eu' && typeof recordWinOdata === 'function') {
      recordWinOdata('toci', `${st.roomCode}:${st.ultimaMutare ? st.ultimaMutare.nr : 0}`);
    }
    if (st.castigator === 'eu' && window.CardFX) CardFX.celebrate('Ai câștigat! 🏆');
    else if (window.Sunet) Sunet.play('infrangere');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'toci-lobby') tcInitLobby();
  else if (page === 'toci-game') tcInitGame();
});

// ---------------------------------------------------------------- tragerea cu degetul
// Cartea urmărește degetul (doar transform, deci fluid și pe telefoane slabe);
// locul peste care treci se luminează. Lumina NU spune dacă mutarea e bună: asta
// rămâne treaba jucătorului (altfel n-ar mai avea rost „Toci!”). Dacă o lași unde
// nu merge, tremură și se întoarce; dacă o lași în gol, se întoarce liniștită.

const TC_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const tcRi = (c) => TC_RANKS.indexOf(c.rank);
let tcDrag = null; // tragerea în curs
let tcDrop = null; // carte lăsată pe un loc bun, așteaptă răspunsul serverului
let tcClickOprit = 0;

// Pe telefon (mai ales iPhone), browserul ar derula pagina odată cu degetul.
// Cât timp ții o carte, oprim derularea; în rest pagina se derulează normal.
document.addEventListener('touchmove', (e) => {
  if (tcDrag && e.cancelable) e.preventDefault();
}, { passive: false });

function tcDupaTragere() {
  return Date.now() - tcClickOprit < 450;
}

function tcSursaTragerii(el) {
  if (!tcPotMuta() || tcDrop) return null;
  if (el.id === 'tc-trasa' && tcState.trasa) return { sursa: 'trasa', carte: tcState.trasa };
  if (el.id === 'tc-teanc-eu' && !tcState.trasa && tcState.eu.teanc) return { sursa: 'teanc', carte: tcState.eu.teanc };
  return null;
}

function tcApasa(e) {
  // o tragere rămasă „agățată” (telefonul n-a trimis ridicarea degetului) nu mai
  // blochează nimic: o anulăm și începem una nouă
  if (tcDrag && tcDrag.id !== e.pointerId) {
    const v = tcDrag;
    tcDrag = null;
    tcOpresteAscultarea(v);
    if (v.tinta) v.tinta.el.classList.remove('tc-tinta');
    if (v.clona) v.clona.remove();
    v.el.classList.remove('tc-ridicat');
  }
  if (tcDrag || (e.button !== undefined && e.button > 0)) return;
  const el = e.currentTarget;
  const s = tcSursaTragerii(el);
  if (!s) return;
  tcDrag = { el, sursa: s.sursa, carte: s.carte, id: e.pointerId, x0: e.clientX, y0: e.clientY, pornit: false, clona: null, tinta: null };
  try { el.setPointerCapture(e.pointerId); } catch (_) {}
  el.addEventListener('pointermove', tcMutaDeget);
  el.addEventListener('pointerup', tcRidicaDeget);
  el.addEventListener('pointercancel', tcRidicaDeget);
  // telefonul poate „pierde” degetul fără pointerup (notificare, gest de sistem)
  el.addEventListener('lostpointercapture', tcRidicaDeget);
}

function tcOpresteAscultarea(d) {
  d.el.removeEventListener('pointermove', tcMutaDeget);
  d.el.removeEventListener('pointerup', tcRidicaDeget);
  d.el.removeEventListener('pointercancel', tcRidicaDeget);
  d.el.removeEventListener('lostpointercapture', tcRidicaDeget);
  try { d.el.releasePointerCapture(d.id); } catch (_) {}
}

// locurile unde poți lăsa cartea (măsurate o dată, la începutul tragerii)
function tcTinte(d) {
  const t = [{ unde: 'casa', el: $tc('tc-casa') }, { unde: 'el', el: $tc('tc-teanc-el') }];
  if (d.sursa === 'trasa') t.push({ unde: 'eu', el: $tc('tc-teanc-eu') });
  const pad = 16;
  return t.map((x) => {
    const r = x.el.getBoundingClientRect();
    return { unde: x.unde, el: x.el, l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad };
  });
}

function tcMutaDeget(e) {
  const d = tcDrag;
  if (!d || e.pointerId !== d.id) return;
  const dx = e.clientX - d.x0;
  const dy = e.clientY - d.y0;
  if (!d.pornit) {
    if (dx * dx + dy * dy < 36) return; // sub 6px e doar o atingere
    d.pornit = true;
    const r = d.el.getBoundingClientRect();
    d.r0 = r;
    const c = document.createElement('div');
    c.className = 'tc-clona';
    c.innerHTML = tcFata(d.carte);
    c.style.left = `${r.left}px`;
    c.style.top = `${r.top}px`;
    c.style.width = `${r.width}px`;
    c.style.height = `${r.height}px`;
    document.body.appendChild(c);
    d.clona = c;
    d.tinte = tcTinte(d);
    d.el.classList.add('tc-ridicat');
    if (window.Sunet) Sunet.play('carte');
  }
  const rot = Math.max(-10, Math.min(10, dx / 18));
  d.clona.style.transform = `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(1.1)`;
  const x = e.clientX;
  const y = e.clientY;
  const t = d.tinte.find((q) => x >= q.l && x <= q.r && y >= q.t && y <= q.b) || null;
  if (t !== d.tinta) {
    if (d.tinta) d.tinta.el.classList.remove('tc-tinta');
    if (t) t.el.classList.add('tc-tinta');
    d.tinta = t;
  }
}

function tcRidicaDeget(e) {
  const d = tcDrag;
  if (!d || e.pointerId !== d.id) return;
  tcDrag = null;
  tcOpresteAscultarea(d);
  if (!d.pornit) return; // a fost o atingere: o tratează clickul obișnuit
  tcClickOprit = Date.now();
  if (d.tinta) d.tinta.el.classList.remove('tc-tinta');
  const unde = e.type === 'pointerup' && d.tinta ? d.tinta.unde : null;
  if (!unde) return tcIntoarce(d, false);
  if (!tcMutareBuna(d.sursa, d.carte, unde)) return tcIntoarce(d, true);
  if (!tcPotMuta()) return tcIntoarce(d, false);
  tcDrop = { clona: d.clona, el: d.el, rect: d.clona.getBoundingClientRect() };
  tcDrop.timer = setTimeout(tcRenuntaDrop, 5000); // plasă de siguranță dacă nu vine răspuns
  tcIncepeAsteptarea();
  tcSend({ type: 'toci_put', sursa: d.sursa, unde });
  // cartea zboară pe loc de unde ai lăsat-o, fără să aștepte serverul
  tcArataInAvans(d.sursa, unde);
}

// aceleași reguli ca pe server, doar ca să tremure cartea pe loc
function tcMutareBuna(sursa, c, unde, st = tcState) {
  if (unde === 'eu') return sursa === 'trasa';
  if (sursa === 'teanc' && st.eu.blocat) return false; // prins cu „Toci!”: nu mai are voie
  if (unde === 'el') return !!st.el.teanc && tcRi(c) === tcRi(st.el.teanc) + 1;
  if (unde === 'casa' && st.mod === 'cerc') return tcRi(c) === st.casaN % TC_RANKS.length;
  if (unde === 'casa') {
    const sus = st.casa[c.suit];
    return sus ? tcRi(c) === tcRi(sus) + 1 : c.rank === 'A';
  }
  return false;
}

function tcIntoarce(d, tremura) {
  const c = d.clona;
  let gata = false;
  const fin = () => {
    if (gata) return;
    gata = true;
    c.remove();
    d.el.classList.remove('tc-ridicat');
  };
  if (tremura && window.Sunet) Sunet.play('debifa');
  if (!c.animate || (window.CardFX && !CardFX.canAnimate())) return fin();
  const tr = c.style.transform || 'none';
  const cadre = [];
  if (tremura) {
    c.classList.add('tc-gresit');
    [[0, 0], [-10, 0.07], [10, 0.14], [-8, 0.21], [8, 0.28], [-4, 0.35], [0, 0.42]].forEach(([x, o]) => {
      cadre.push({ transform: `${tr} translateX(${x}px)`, offset: o });
    });
  } else {
    cadre.push({ transform: tr, offset: 0 });
  }
  cadre.push({ transform: 'translate(0px, 0px) rotate(0deg) scale(1)', offset: 1 });
  const a = c.animate(cadre, { duration: tremura ? 760 : 260, easing: 'ease-out', fill: 'forwards' });
  a.onfinish = fin;
  a.oncancel = fin;
  setTimeout(fin, 1300);
}

function tcRenuntaDrop() {
  const d = tcDrop;
  if (!d) return;
  tcDrop = null;
  clearTimeout(d.timer);
  d.clona.remove();
  d.el.classList.remove('tc-ridicat');
}

// starea s-a schimbat în timp ce trăgeai (de ex. ți-a expirat rândul): cartea se întoarce
function tcAnuleazaTragerea() {
  const d = tcDrag;
  if (!d) return;
  if (d.pornit && tcSursaTragerii(d.el) && tcSursaTragerii(d.el).carte.id === d.carte.id) return;
  tcDrag = null;
  tcOpresteAscultarea(d);
  if (d.tinta) d.tinta.el.classList.remove('tc-tinta');
  if (d.pornit) {
    tcClickOprit = Date.now();
    tcIntoarce(d, false);
  }
}
