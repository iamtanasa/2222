// client/tabinet.js
// Tabinet 2 jucători: lobby + joc. Regulile se verifică pe server (server/tabinet.js);
// aici doar le arătăm frumos și propunem automat cea mai bună luare.
//
// Ca să nu consume memorie și să nu se blocheze:
//  - cărțile au câte un singur element pe ecran, refolosit (nu redesenăm tot la fiecare mutare);
//  - calculul celei mai bune luări se face o dată, la atingerea unei cărți, și e limitat;
//  - animațiile folosesc doar transform/opacity și își șterg singure elementele.

let tbSocket = null;
let tbRoom = null;
let tbName = null;
let tbMod = 'clasic';
let tbPendingCreate = null;
let tbState = null;
let _tbReconnectTimer = null;
let _tbReconnectDelay = 1000;
let _tbPing = null;

// ---------------------------------------------------------------- conexiunea

function tbWsUrl() {
  const host = window.location.hostname;
  const local = host === 'localhost' || host === '127.0.0.1' ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (!local) return 'wss://two222-h9x4.onrender.com';
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${host || 'localhost'}:8080`;
}

function tbStatus(text) {
  const el = document.getElementById('tb-status') || document.getElementById('tb-lobby-status');
  if (el) el.textContent = text;
}

function tbScheduleReconnect() {
  if (_tbReconnectTimer) return;
  _tbReconnectTimer = setTimeout(() => {
    _tbReconnectTimer = null;
    tbConnect().catch(() => {});
  }, _tbReconnectDelay);
  _tbReconnectDelay = Math.min(_tbReconnectDelay * 2, 15000);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!tbSocket || tbSocket.readyState !== WebSocket.OPEN)) {
    _tbReconnectDelay = 1000;
    tbConnect().catch(() => {});
  }
});

function tbConnect() {
  return new Promise((resolve, reject) => {
    if (tbSocket && tbSocket.readyState === WebSocket.OPEN) return resolve(tbSocket);
    if (tbSocket && tbSocket.readyState === WebSocket.CONNECTING) {
      tbSocket.addEventListener('open', () => resolve(tbSocket), { once: true });
      return;
    }
    tbSocket = new WebSocket(tbWsUrl());
    tbSocket.onopen = () => {
      _tbReconnectDelay = 1000;
      clearInterval(_tbPing);
      _tbPing = setInterval(() => {
        if (tbSocket && tbSocket.readyState === WebSocket.OPEN) tbSocket.send('{"type":"ping"}');
      }, 20000);
      if (tbRoom && tbName) tbSend({ type: 'tabinet_join_room', roomCode: tbRoom, playerName: tbName, mode: tbMod });
      if (document.getElementById('tb-status')) tbStatus('');
      resolve(tbSocket);
    };
    tbSocket.onerror = (err) => {
      tbStatus('Se reconectează…');
      reject(err);
    };
    tbSocket.onclose = () => {
      clearInterval(_tbPing);
      tbStatus('Conexiune pierdută. Se reconectează…');
      tbScheduleReconnect();
    };
    tbSocket.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.type !== 'pong') tbOnMessage(m);
    };
  });
}

function tbSend(msg) {
  if (!tbSocket || tbSocket.readyState !== WebSocket.OPEN) {
    tbStatus('Nu ești conectat la server.');
    return;
  }
  tbSocket.send(JSON.stringify(msg));
}

// Pagina e păstrată în memorie la „Înapoi”: închidem conexiunea la plecare.
window.addEventListener('pagehide', () => {
  const s = tbSocket;
  tbSocket = null;
  clearInterval(_tbPing);
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) tbConnect().catch(() => {});
});

function tbOnMessage(m) {
  const page = document.body.dataset.page;
  if (m.type === 'tabinet_room_created') {
    if (page === 'tabinet-lobby' && tbPendingCreate) {
      window.location.href = `tabinet-game.html?room=${m.roomCode}&player=${encodeURIComponent(tbPendingCreate)}&mode=${tbMod}`;
    }
    return;
  }
  if (m.type === 'masa') {
    if (window.Masa) Masa.aplica(m.masa);
    return;
  }
  if (m.type === 'tabinet_error' || m.type === 'error') {
    tbToast(m.message);
    if (page === 'tabinet-game') {
      tbAsteaptaRaspuns = false;
      // mutarea arătată în avans n-a fost primită: cartea se întoarce în mână
      if (tbPrezis && tbStareServer) { tbPrezis = null; tbAplicaStarea(tbStareServer); }
      tbDeseneazaActiunea();
    }
    return;
  }
  if (m.type === 'tabinet_state' && page === 'tabinet-game') tbPrimesteStarea(m.state);
}

function tbToast(text) {
  if (!text) return;
  if (window.CardFX) CardFX.toast(text);
  else tbStatus(text);
}

// ---------------------------------------------------------------- cărțile

const TB_DIR = 'cards/';
const TB_RANG = { A: '1', J: 'jack', Q: 'queen', K: 'king' };

function tbNumeFisier(c) {
  return `${c.suit}_${TB_RANG[c.rank] || c.rank}`;
}
function tbImg(nume) {
  return `<img class="card-img" src="${TB_DIR}${nume}.webp" alt="" draggable="false" decoding="async" />`;
}
const tbFata = (c) => tbImg(tbNumeFisier(c));
const tbSpate = () => tbImg('back-red');

function tbValori(rank) {
  if (rank === 'A') return [1, 11];
  if (rank === 'J') return [12];
  if (rank === 'Q') return [13];
  if (rank === 'K') return [14];
  return [Number(rank)];
}
function tbPuncte(c) {
  if (c.rank === '10') return c.suit === 'diamond' ? 2 : 1;
  if (c.rank === 'A' || c.rank === 'J' || c.rank === 'Q' || c.rank === 'K') return 1;
  return c.rank === '2' && c.suit === 'club' ? 1 : 0;
}

const TB_MAX = 12; // peste atâtea cărți nu mai căutăm automat (ar costa prea mult)

// sume pentru toate submulțimile (asii luați 1) + câți ași are fiecare
function tbSume(carti) {
  const n = carti.length;
  const total = 1 << n;
  const suma = new Int16Array(total);
  const asi = new Int8Array(total);
  for (let m = 1; m < total; m++) {
    const low = m & -m;
    const c = carti[31 - Math.clz32(low)];
    suma[m] = suma[m ^ low] + (c.rank === 'A' ? 1 : tbValori(c.rank)[0]);
    asi[m] = asi[m ^ low] + (c.rank === 'A' ? 1 : 0);
  }
  return { suma, asi, total };
}

// Se pot împărți `carti` în grupuri care dau fiecare valoarea cărții jucate?
function tbSeIa(carte, carti) {
  const n = carti.length;
  if (!n) return true;
  if (n > TB_MAX) return false;
  const { suma, asi, total } = tbSume(carti);
  return tbValori(carte.rank).some((V) => {
    const memo = new Int8Array(total);
    const grup = (m) => { const d = V - suma[m]; return d >= 0 && d % 10 === 0 && d / 10 <= asi[m]; };
    const ok = (mask) => {
      if (!mask) return true;
      if (memo[mask]) return memo[mask] === 1;
      const low = mask & -mask;
      let r = false;
      for (let s = mask; s; s = (s - 1) & mask) if ((s & low) && grup(s) && ok(mask ^ s)) { r = true; break; }
      memo[mask] = r ? 1 : 2;
      return r;
    };
    return ok(total - 1);
  });
}

// Cea mai bună luare cu `carte`: cât mai multe puncte, apoi cât mai multe cărți,
// iar o tablă (tot de pe masă) contează în plus.
function tbCeaMaiBunaLuare(carte, josTot) {
  // doar cărțile care pot intra într-un grup (cele mai mari decât cartea jucată nu pot),
  // ca să meargă și când sunt multe pe masă
  const maxV = Math.max(...tbValori(carte.rank));
  const jos = josTot.filter((c) => (c.rank === 'A' ? 1 : tbValori(c.rank)[0]) <= maxV).slice(0, TB_MAX);
  const n = jos.length;
  if (!n) return [];
  const { suma, asi, total } = tbSume(jos);
  const val = new Int16Array(total);
  for (let m = 1; m < total; m++) {
    const low = m & -m;
    const c = jos[31 - Math.clz32(low)];
    val[m] = val[m ^ low] + 2 + 3 * tbPuncte(c);
  }
  let best = 0;
  let bestMask = 0;
  tbValori(carte.rank).forEach((V) => {
    const grup = (m) => { const d = V - suma[m]; return d >= 0 && d % 10 === 0 && d / 10 <= asi[m]; };
    const scor = new Int16Array(total).fill(-1);
    const alegere = new Int32Array(total); // grupul ales pentru masca (0 = sărim cartea cea mai joasă)
    const f = (mask) => {
      if (!mask) return 0;
      if (scor[mask] >= 0) return scor[mask];
      const low = mask & -mask;
      let b = f(mask ^ low);
      let a = 0;
      for (let s = mask; s; s = (s - 1) & mask) {
        if ((s & low) && grup(s)) {
          const v = val[s] + f(mask ^ s);
          if (v > b) { b = v; a = s; }
        }
      }
      scor[mask] = b;
      alegere[mask] = a;
      return b;
    };
    let v = f(total - 1);
    // ce luăm efectiv: refacem alegerile
    let mask = total - 1;
    let luat = 0;
    while (mask) {
      const a = alegere[mask];
      if (a) { luat |= a; mask ^= a; } else mask ^= mask & -mask;
    }
    if (luat === total - 1) v += 12; // tablă
    if (v > best) { best = v; bestMask = luat; }
  });
  const ids = [];
  for (let i = 0; i < n; i++) if (bestMask & (1 << i)) ids.push(jos[i].id);
  return ids;
}

// modurile de joc (aceleași ca pe server)
const TB_MODURI = { rapid: 31, mediu: 61, clasic: 101 };
const TB_NUME_MOD = { rapid: 'Rapid', mediu: 'Mediu', clasic: 'Clasic' };

// ---------------------------------------------------------------- regulile

const TB_REGULI = `
  <h2>Cum se joacă Tabinet</h2>
  <p class="tb-r-scop">Strângi de pe masă cât mai multe cărți valoroase. Câștigă cine ajunge primul la ținta aleasă la început.</p>
  <h3>Modurile de joc</h3>
  <div class="tb-r-valori">
    <span><b>⚡ Rapid</b> 31 puncte · ~10 min</span><span><b>⏱️ Mediu</b> 61 puncte · ~20 min</span><span><b>🏆 Clasic</b> 101 puncte · ~40 min</span>
  </div>
  <h3>Împărțirea</h3>
  <p>Se pun <b>4 cărți</b> cu fața în sus pe masă și fiecare primește <b>6 cărți</b>. Când rămâneți fără, primiți încă 6, până se termină pachetul.</p>
  <h3>Mutarea</h3>
  <p>Pe rând, fiecare pune o carte din mână. Cu ea poți lua de pe masă:</p>
  <ul>
    <li>o carte de <b>aceeași valoare</b> (cu 9 iei un 9);</li>
    <li>mai multe cărți care <b>adunate</b> dau valoarea ei (cu 9 iei 4 + 5);</li>
    <li><b>mai multe grupuri deodată</b> (cu 9 iei 9, 4 + 5 și 6 + 3), dar o carte intră într-un singur grup.</li>
  </ul>
  <p>Dacă nu iei nimic, cartea rămâne pe masă.</p>
  <p class="tb-r-scop">Joci <b>o singură carte</b> pe tură: nu poți aduna două cărți din mână. Adunarea se face doar cu cărțile <b>de pe masă</b> (cu 7 din mână iei 6 + A de pe masă, invers nu).</p>
  <h3>Valorile</h3>
  <div class="tb-r-valori">
    <span><b>A</b> 1 sau 11</span><span><b>2–10</b> cât scrie</span><span><b>J</b> 12</span><span><b>Q</b> 13</span><span><b>K</b> 14</span>
  </div>
  <h3>Tabla ✨</h3>
  <p>Dacă strângi <b>tot</b> de pe masă, faci o tablă: <b>+1 punct</b>. Nu se pune cu ultima carte a rundei.</p>
  <h3>Sfârșitul rundei</h3>
  <p>Când se termină pachetul și mâinile, ce a rămas pe masă ia cine a strâns ultimul. Apoi se numără punctele.</p>
  <h3>Punctele</h3>
  <table class="tb-r-puncte">
    <tr><td>Cele mai multe cărți</td><td>3</td></tr>
    <tr><td>Fiecare As, J, Q, K</td><td>1</td></tr>
    <tr><td>Fiecare 10</td><td>1</td></tr>
    <tr><td>10 ♦ (de caro)</td><td>2</td></tr>
    <tr><td>2 ♣ (de treflă)</td><td>1</td></tr>
    <tr><td>Fiecare tablă</td><td>1</td></tr>
  </table>
  <p class="tb-r-mic">Într-o rundă sunt 25 de puncte, plus tablele. La 26–26 de cărți nu ia nimeni cele 3 puncte. Dacă trec amândoi de țintă în aceeași rundă, câștigă cine are mai mult; la egalitate se mai joacă o rundă.</p>
  <h3>Pe telefon</h3>
  <p>Atinge o carte din mână: jocul îți arată singur cea mai bună luare (cărțile ridicate, cu chenar auriu). Poți alege tu altele: atinge o carte de pe masă ca s-o scoți sau s-o adaugi. Apoi apasă butonul de jos. Dacă atingi din nou cartea din mână, renunți la ea.</p>
  <p class="tb-r-mic">Exemplu: cu un K (14) iei de pe masă și K-ul, și 9 + 5. Dacă vrei doar K-ul, atinge 9 și 5 ca să le lași pe masă.</p>`;

function tbDeschideReguli() {
  let fundal = document.getElementById('tb-reguli');
  if (!fundal) {
    fundal = document.createElement('div');
    fundal.id = 'tb-reguli';
    fundal.className = 'tb-foaie-fundal';
    fundal.innerHTML = `<div class="tb-foaie tb-reguli" role="dialog" aria-modal="true">
      <button type="button" class="tb-inchide" aria-label="Închide" data-sunet="inapoi">×</button>${TB_REGULI}</div>`;
    fundal.addEventListener('click', (e) => {
      if (e.target === fundal || e.target.closest('.tb-inchide')) fundal.hidden = true;
    });
    document.body.appendChild(fundal);
  }
  fundal.hidden = false;
  fundal.querySelector('.tb-foaie').scrollTop = 0;
}

// ---------------------------------------------------------------- lobby

function tbInitLobby() {
  const input = document.getElementById('tb-player-name');
  const btn = document.getElementById('tb-create');
  const user = typeof getLoggedInUser === 'function' ? getLoggedInUser() : null;
  if (user && input) input.value = (user.name || '').charAt(0).toUpperCase() + (user.name || '').slice(1);
  document.getElementById('tb-reguli-lobby').addEventListener('click', tbDeschideReguli);
  // modul de joc: ultimul ales rămâne bifat
  try { const v = localStorage.getItem('tabinet-mod'); if (TB_MODURI[v]) tbMod = v; } catch (_) {}
  const moduri = document.getElementById('tb-moduri');
  const marcheaza = () => moduri.querySelectorAll('.tb-mod').forEach((b) => {
    const da = b.dataset.mod === tbMod;
    b.classList.toggle('tb-mod-ales', da);
    b.setAttribute('aria-checked', da ? 'true' : 'false');
  });
  moduri.addEventListener('click', (e) => {
    const b = e.target.closest('.tb-mod');
    if (!b) return;
    tbMod = b.dataset.mod;
    try { localStorage.setItem('tabinet-mod', tbMod); } catch (_) {}
    marcheaza();
  });
  marcheaza();
  btn.addEventListener('click', async () => {
    const name = (input.value || '').trim();
    if (!name) {
      input.focus();
      return;
    }
    tbPendingCreate = name;
    btn.disabled = true;
    tbStatus('Pornim jocul…');
    try {
      await tbConnect();
      tbSend({ type: 'tabinet_create_room' });
    } catch (_) {
      btn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------- jocul

const $tb = (id) => document.getElementById(id);
const tbEl = { jos: new Map(), mana: new Map() }; // id -> elementul cărții (refolosit)
let tbAles = null; // cartea aleasă din mână
let tbLuate = new Set(); // cărțile de pe masă alese pentru luare
let tbManual = false; // jucătorul a schimbat el luarea propusă
let tbAsteaptaRaspuns = false;
let tbUltimaAnimata = 0;
let tbPrimaStare = true;
// Mutarea mea se arată pe ecran imediat, fără să așteptăm drumul până la server
// și înapoi; serverul doar o confirmă (sau, dacă n-a primit-o, revenim).
let tbStareServer = null; // ultima stare venită de la server
let tbPrezis = null;      // mutarea arătată deja, neconfirmată: { id, take, baza }
let tbFinalArătat = null;

function tbNume(n) {
  const s = String(n || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
}
function tbGenitiv(n) {
  const nume = tbNume(n);
  if (!nume) return 'celuilalt';
  return /a$/i.test(nume) ? nume.slice(0, -1) + 'ei' : 'lui ' + nume;
}
function tbCarti(n) {
  if (n === 1) return 'o carte';
  return n % 100 === 0 || n % 100 >= 20 ? `${n} de cărți` : `${n} cărți`;
}

function tbInitGame() {
  const params = new URLSearchParams(window.location.search);
  tbRoom = (params.get('room') || '').toUpperCase();
  tbName = params.get('player') || 'Anonim';
  tbMod = TB_MODURI[params.get('mode')] ? params.get('mode') : 'clasic';
  if (window.Masa) Masa.conecteaza(tbSend);
  if (window.CardFX) CardFX.preload(CardFX.allCardNames().filter((n) => n.indexOf('joker') === -1).map((n) => `${TB_DIR}${n}.webp`));

  $tb('tb-eu-nume').textContent = tbNume(tbName);
  $tb('tb-reguli-btn').addEventListener('click', tbDeschideReguli);
  $tb('tb-back-top').addEventListener('click', () => { window.location.href = '../2222.html'; });
  $tb('tb-joaca').addEventListener('click', tbJoaca);
  $tb('tb-continua').addEventListener('click', () => {
    tbSend({ type: 'tabinet_next' });
    $tb('tb-continua').disabled = true;
  });
  $tb('tb-play-again').addEventListener('click', () => tbSend({ type: 'tabinet_play_again' }));
  $tb('tabinet-home-overlay').addEventListener('click', () => { window.location.href = '../2222.html'; });

  // atingeri: un singur ascultător pentru toate cărțile (nu câte unul pe carte)
  $tb('tb-mana').addEventListener('click', (e) => {
    const el = e.target.closest('.tb-carte');
    if (el) tbAtingeMana(el.dataset.id);
  });
  $tb('tb-jos').addEventListener('click', (e) => {
    const el = e.target.closest('.tb-carte');
    if (el) tbAtingeJos(el.dataset.id);
  });
  // atingi masa în afara cărților și a butonului: renunți la cartea aleasă
  document.querySelector('.tb-masa').addEventListener('click', (e) => {
    if (!tbAles || e.target.closest('.tb-carte, #tb-joaca, button')) return;
    tbDeselecteaza();
    tbDeseneazaAlegerea();
    tbDeseneazaActiunea();
  });

  tbConnect()
    .then(() => tbSend({ type: 'tabinet_join_room', roomCode: tbRoom, playerName: tbName, mode: tbMod }))
    .catch(() => {});
}

// --- elementele cărților (create o dată, refolosite)
function tbCarteEl(map, c) {
  let el = map.get(c.id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'tb-carte';
    el.dataset.id = c.id;
    el.innerHTML = tbFata(c);
    map.set(c.id, el);
  }
  return el;
}

// pune în container exact cărțile date, în ordine, mutând doar ce s-a schimbat
function tbSincronizeaza(cont, map, carti) {
  const pastreaza = new Set(carti.map((c) => c.id));
  map.forEach((el, id) => {
    if (!pastreaza.has(id)) {
      el.remove();
      map.delete(id);
    }
  });
  const noi = [];
  carti.forEach((c, i) => {
    const nou = !map.has(c.id);
    const el = tbCarteEl(map, c);
    if (cont.children[i] !== el) cont.insertBefore(el, cont.children[i] || null);
    if (nou) noi.push(el);
  });
  return noi;
}

// starea de după mutarea mea, calculată pe telefon (ca pe server)
function tbStarePrezisa(st, cardId, take) {
  if (!st || st.status !== 'active' || !st.yourTurn) return null;
  const c = st.mana.find((x) => x.id === cardId);
  if (!c) return null;
  // ultima carte a rundei: urmează socoteala rundei, pe care o face serverul
  if (st.mana.length === 1 && !st.manaLui && !st.pachet) return null;
  const luate = st.jos.filter((x) => take.includes(x.id));
  if (luate.length !== take.length || (luate.length && !tbSeIa(c, luate))) return null;
  const p = JSON.parse(JSON.stringify(st));
  p.mana = p.mana.filter((x) => x.id !== cardId);
  let tabla = false;
  if (luate.length) {
    p.jos = p.jos.filter((x) => !take.includes(x.id));
    p.stranse.eu += luate.length + 1;
    if (!p.jos.length) { tabla = true; p.table.eu += 1; }
  } else {
    p.jos.push(c);
  }
  p.yourTurn = false;
  const baza = st.ultimaMutare ? Math.floor(st.ultimaMutare.nr) : 0;
  p.ultimaMutare = { nr: baza + 0.5, cine: 'eu', carte: c, luate, tabla, rest: null };
  return { p, prezis: { id: cardId, take: take.slice(), baza } };
}

function tbPrimesteStarea(st) {
  tbStareServer = st;
  const pr = tbPrezis;
  if (pr) {
    const um = st.ultimaMutare;
    const nr = um ? Math.floor(um.nr) : 0;
    if (um && um.cine === 'eu' && um.carte && um.carte.id === pr.id && nr > pr.baza) {
      // confirmată: cartea e deja unde trebuie, n-o mai animăm o dată
      tbPrezis = null;
      tbUltimaAnimata = Math.max(tbUltimaAnimata, um.nr);
    } else if (nr <= pr.baza) {
      // o stare mai veche decât mutarea mea: o arătăm cu mutarea mea deja făcută
      const r = tbStarePrezisa(st, pr.id, pr.take);
      if (r) { tbAplicaStarea(r.p); tbAsteaptaRaspuns = true; return; }
      tbPrezis = null;
    } else {
      tbPrezis = null; // serverul a hotărât altceva: are dreptate el
    }
  }
  tbAplicaStarea(st);
}

function tbAplicaStarea(st) {
  const prev = tbState;
  tbState = st;
  tbAsteaptaRaspuns = false;
  if (window.Masa) Masa.dinStare(st.masa);

  // pozițiile de dinainte, pentru animații
  const vechiJos = new Map();
  tbEl.jos.forEach((el, id) => vechiJos.set(id, el.getBoundingClientRect()));
  const vechiMana = new Map();
  tbEl.mana.forEach((el, id) => vechiMana.set(id, el.getBoundingClientRect()));
  const um = st.ultimaMutare;
  const deAnimat = !tbPrimaStare && um && um.nr > tbUltimaAnimata && window.CardFX && CardFX.canAnimate();
  // cărțile luate dispar din listă: le lăsăm „fantome” pe loc până zboară la cine le-a luat
  let fantome = [];
  if (deAnimat) {
    const ids = um.luate.map((c) => c.id).concat(um.rest ? um.rest.ids : []);
    fantome = ids.map((id) => {
      const el = tbEl.jos.get(id);
      return el ? tbFantoma(el.innerHTML, el.getBoundingClientRect(), id) : null;
    }).filter(Boolean);
  }

  // --- scorul și numele
  const opp = tbNume(st.opponentName || st.opponentLeftName) || '…';
  $tb('tb-el-nume').textContent = opp;
  $tb('tb-scor-eu-nume').textContent = tbNume(st.youName || tbName);
  $tb('tb-scor-el-nume').textContent = opp;
  $tb('tb-scor-eu').textContent = st.scor.eu;
  $tb('tb-scor-el').textContent = st.scor.el;
  $tb('tb-bara-eu').style.transform = `scaleX(${Math.min(1, st.scor.eu / st.tinta)})`;
  $tb('tb-bara-el').style.transform = `scaleX(${Math.min(1, st.scor.el / st.tinta)})`;
  const mod = TB_NUME_MOD[st.mod] ? `${TB_NUME_MOD[st.mod]} · ` : '';
  $tb('tb-runda').textContent = st.runda ? `Runda ${st.runda} · ${mod}${st.tinta}` : `${mod}până la ${st.tinta}`;
  $tb('tb-eu-info').textContent = tbInfo(st.stranse.eu, st.table.eu);
  $tb('tb-el-info').textContent = tbInfo(st.stranse.el, st.table.el);

  // --- mâna celuilalt (spatele cărților) și pachetul
  const manaEl = $tb('tb-mana-el');
  if (manaEl.childElementCount !== st.manaLui) {
    manaEl.textContent = '';
    for (let i = 0; i < st.manaLui; i++) {
      const d = document.createElement('div');
      d.className = 'tb-spate-mic';
      manaEl.appendChild(d);
    }
  }
  const pachet = $tb('tb-pachet');
  pachet.textContent = st.pachet ? `🂠 ${st.pachet}` : '';
  pachet.hidden = !st.pachet || st.status !== 'active';

  // --- masa și mâna mea
  const jos = $tb('tb-jos');
  jos.classList.toggle('tb-jos-multe', st.jos.length > 8);
  // după o tablă masa rămâne goală (așa e regula): spunem asta pe masă
  jos.classList.toggle('tb-jos-goala', st.status === 'active' && !st.jos.length);
  jos.dataset.gol = st.yourTurn ? 'Masa e goală · pune o carte' : 'Masa e goală';

  // serverul a fost repornit (ex. publicare nouă pe Render): jocul vechi s-a pierdut
  if (prev && (prev.status === 'active' || prev.status === 'round_over') && st.status === 'waiting' && !st.runda) {
    tbToast('Serverul a fost repornit, jocul începe din nou');
  }
  const noiJos = tbSincronizeaza(jos, tbEl.jos, st.jos);
  const noiMana = tbSincronizeaza($tb('tb-mana'), tbEl.mana, st.mana);

  // cărți noi primite în mână (împărțire): intră pe rând
  if (!tbPrimaStare && noiMana.length > 1) {
    noiMana.forEach((el, i) => {
      el.style.animationDelay = `${i * 70}ms`;
      el.classList.add('tb-intra');
      setTimeout(() => { el.classList.remove('tb-intra'); el.style.animationDelay = ''; }, 900 + i * 70);
    });
    if (window.Sunet) for (let i = 0; i < Math.min(noiMana.length, 6); i++) Sunet.play('carte', i * 0.07);
  }

  // --- alegerea mea rămâne valabilă?
  if (tbAles && !st.mana.some((c) => c.id === tbAles)) tbDeselecteaza();
  if (tbAles) {
    const ramase = new Set(st.jos.map((c) => c.id));
    if (tbManual) tbLuate = new Set([...tbLuate].filter((id) => ramase.has(id)));
    else tbLuate = new Set(tbCeaMaiBunaLuare(st.mana.find((c) => c.id === tbAles), st.jos));
  }
  if (st.status !== 'active') tbDeselecteaza();

  // --- pastila
  const pill = $tb('tb-pill');
  let text = '';
  if (st.status === 'waiting') text = st.opponentLeftName ? `Invitație trimisă lui ${tbNume(st.opponentLeftName)} 💌` : 'Așteptăm să intre 💌';
  else if (st.status === 'active') text = st.yourTurn ? 'Rândul tău' : `Rândul ${tbGenitiv(st.opponentName)}`;
  pill.textContent = text;
  pill.hidden = !text;
  pill.classList.toggle('tb-pill-eu', st.status === 'active' && st.yourTurn);
  if (st.status === 'active' && st.yourTurn && prev && prev.status === 'active' && !prev.yourTurn && window.Sunet) {
    Sunet.play('tap', 0.5);
  }

  tbDeseneazaAlegerea();
  tbDeseneazaActiunea();

  // --- animația ultimei mutări
  if (deAnimat) tbAnimeaza(um, vechiMana, fantome, noiJos);
  else fantome.forEach((f) => f.remove());
  if (um) tbUltimaAnimata = um.nr;

  // --- rezumatul rundei / finalul (după ce s-a terminat animația)
  const intarziere = deAnimat ? 1300 : 0;
  clearTimeout(tbAplicaStarea._t);
  if (st.status === 'round_over' || st.status === 'finished') {
    tbAplicaStarea._t = setTimeout(() => tbArataRezultat(tbState), intarziere);
  } else {
    $tb('tb-rezultat').hidden = true;
    tbFinalArătat = null;
  }
  tbPrimaStare = false;
}

function tbInfo(stranse, table) {
  const t = table ? ` · ✨ ${table}` : '';
  return stranse ? `${tbCarti(stranse)} strânse${t}` : t.replace(' · ', '');
}

// --- alegerea cărților
function tbAtingeMana(id) {
  const st = tbState;
  if (!st || st.status !== 'active') return;
  if (tbAles === id) {
    // a doua atingere pe aceeași carte o lasă înapoi (nu joacă din greșeală):
    // mutarea se face doar din butonul „Ia … / Pune jos”
    tbDeselecteaza();
    if (window.Sunet) Sunet.play('tasta');
    tbDeseneazaAlegerea();
    tbDeseneazaActiunea();
    return;
  }
  tbAles = id;
  tbManual = false;
  const c = st.mana.find((x) => x.id === id);
  tbLuate = new Set(c ? tbCeaMaiBunaLuare(c, st.jos) : []);
  // o dată pe joc: arătăm că propunerea se poate schimba
  if (tbLuate.size > 1 && !tbAtingeMana._sfat) {
    tbAtingeMana._sfat = true;
    tbToast('Atinge cărțile de pe masă ca să alegi tu ce iei');
  }
  if (window.Sunet) Sunet.play('tasta');
  tbDeseneazaAlegerea();
  tbDeseneazaActiunea();
}

function tbAtingeJos(id) {
  if (!tbAles || !tbState || tbState.status !== 'active') return;
  tbManual = true;
  if (tbLuate.has(id)) tbLuate.delete(id);
  else tbLuate.add(id);
  if (window.Sunet) Sunet.play('tasta');
  tbDeseneazaAlegerea();
  tbDeseneazaActiunea();
}

function tbDeselecteaza() {
  tbAles = null;
  tbLuate = new Set();
  tbManual = false;
}

function tbDeseneazaAlegerea() {
  tbEl.mana.forEach((el, id) => el.classList.toggle('tb-ales', id === tbAles));
  tbEl.jos.forEach((el, id) => el.classList.toggle('tb-luat', tbLuate.has(id)));
  $tb('tb-mana').classList.toggle('tb-alege', !!tbAles);
}

function tbLuareaEValida() {
  const st = tbState;
  if (!st || !tbAles) return false;
  const c = st.mana.find((x) => x.id === tbAles);
  if (!c) return false;
  const luate = st.jos.filter((x) => tbLuate.has(x.id));
  return tbSeIa(c, luate);
}

function tbDeseneazaActiunea() {
  const btn = $tb('tb-joaca');
  const st = tbState;
  const arata = !!(st && st.status === 'active' && st.yourTurn && tbAles);
  btn.classList.toggle('tb-arata', arata);
  if (!arata) {
    btn.disabled = true;
    return;
  }
  const n = tbLuate.size;
  const valid = tbLuareaEValida();
  btn.disabled = !valid || tbAsteaptaRaspuns;
  btn.classList.toggle('tb-invalid', !valid);
  btn.textContent = !valid ? 'Nu se potrivește' : n ? `Ia ${tbCarti(n)}` : 'Pune jos';
}

function tbJoaca() {
  const st = tbState;
  if (!st || !st.yourTurn || !tbAles || tbAsteaptaRaspuns || !tbLuareaEValida()) return;
  tbAsteaptaRaspuns = true;
  const cardId = tbAles;
  const take = [...tbLuate];
  tbSend({ type: 'tabinet_play', cardId, take });
  // cartea pleacă pe masă acum, nu după ce răspunde serverul
  const r = tbPrezis ? null : tbStarePrezisa(st, cardId, take);
  if (r) {
    tbPrezis = r.prezis;
    tbAplicaStarea(r.p);
    tbAsteaptaRaspuns = true;
  }
  tbDeseneazaActiunea();
  // dacă serverul nu răspunde (conexiune căzută), nu lăsăm butonul blocat
  clearTimeout(tbJoaca._t);
  tbJoaca._t = setTimeout(() => {
    if (!tbAsteaptaRaspuns) return;
    tbAsteaptaRaspuns = false;
    tbPrezis = null;
    tbDeseneazaActiunea();
    tbStatus('Se reconectează…');
    const s = tbSocket;
    if (s && s.readyState === WebSocket.OPEN) { try { s.close(); } catch (_) {} }
    else tbConnect().catch(() => {});
  }, 6000);
}

// --- animațiile
function tbFantoma(html, r, id) {
  const f = document.createElement('div');
  f.className = 'tb-fantoma';
  f.dataset.id = id;
  f.innerHTML = html;
  f.style.left = `${r.left}px`;
  f.style.top = `${r.top}px`;
  f.style.width = `${r.width}px`;
  f.style.height = `${r.height}px`;
  document.body.appendChild(f);
  return f;
}

// cărțile zboară la cel care le-a luat (în dreptul numelui lui) și dispar
function tbStrange(fantome, cine, intarziere) {
  const tinta = $tb(cine === 'eu' ? 'tb-eu-info' : 'tb-el-info').getBoundingClientRect();
  const tx = tinta.left + tinta.width / 2;
  const ty = tinta.top + tinta.height / 2;
  fantome.forEach((f, i) => {
    const r = f.getBoundingClientRect();
    const dx = tx - (r.left + r.width / 2);
    const dy = ty - (r.top + r.height / 2);
    const a = f.animate(
      [
        { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 30}px) scale(0.8) rotate(${i % 2 ? 8 : -8}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.35) rotate(0deg)`, opacity: 0 },
      ],
      { duration: 520, delay: intarziere + i * 60, easing: 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'both' }
    );
    const gata = () => f.remove();
    a.onfinish = gata;
    a.oncancel = gata;
    setTimeout(gata, intarziere + i * 60 + 1200); // plasă de siguranță
  });
}

function tbAnimeaza(um, vechiMana, fantome, noiJos) {
  const sursa = um.cine === 'eu'
    ? vechiMana.get(um.carte.id) || $tb('tb-mana').getBoundingClientRect()
    : $tb('tb-mana-el').getBoundingClientRect();
  const fata = tbFata(um.carte);
  const luate = new Set(um.luate.map((c) => c.id));
  const tintaLuare = fantome.find((f) => luate.has(f.dataset.id));

  if (!um.luate.length) {
    // a pus cartea jos: zboară pe locul ei de pe masă
    const el = tbEl.jos.get(um.carte.id);
    if (el) {
      el.style.visibility = 'hidden';
      CardFX.fly({
        from: sursa,
        to: el,
        front: fata,
        endRotate: CardFX.rand(-4, 4),
        onLand: () => { el.style.visibility = ''; CardFX.land(el); },
      });
    } else if (um.rest) {
      // ultima carte a rundei: ajunge pe masă și e strânsă imediat cu restul
      const ref = fantome[fantome.length - 1];
      let r;
      if (ref) {
        const r0 = ref.getBoundingClientRect();
        r = { left: r0.left + 12, top: r0.top + 6, width: r0.width, height: r0.height };
      } else {
        const z = $tb('tb-jos').getBoundingClientRect();
        r = { left: z.left + z.width / 2 - 26, top: z.top + z.height / 2 - 38, width: 52, height: 75 };
      }
      const ultima = tbFantoma(fata, r, um.carte.id);
      ultima.style.visibility = 'hidden';
      CardFX.fly({
        from: sursa,
        to: r,
        front: fata,
        onLand: () => {
          ultima.style.visibility = '';
          tbStrange([ultima], um.rest.cine, 500);
        },
      });
    }
  } else {
    // a luat: cartea zboară peste cele luate, apoi toate merg la el
    const r = tintaLuare ? tintaLuare.getBoundingClientRect() : $tb('tb-jos').getBoundingClientRect();
    const jucata = tbFantoma(fata, r, um.carte.id);
    jucata.style.visibility = 'hidden';
    CardFX.fly({
      from: sursa,
      to: r,
      front: fata,
      onLand: () => {
        jucata.style.visibility = '';
        if (window.Sunet) Sunet.play(um.tabla ? 'magie' : 'castig');
        const luateF = fantome.filter((f) => luate.has(f.dataset.id));
        tbStrange([jucata].concat(luateF), um.cine, 220);
        if (um.tabla) {
          const zona = $tb('tb-jos');
          CardFX.ring(zona, 'rgba(255, 209, 102, 0.95)');
          CardFX.floatText(zona, 'Tablă! ✨', { color: '#ffd166', size: '2.2rem' });
        }
      },
    });
  }
  // la sfârșitul rundei, ce a rămas pe masă merge la cine a strâns ultimul
  if (um.rest) {
    const rest = new Set(um.rest.ids);
    tbStrange(fantome.filter((f) => rest.has(f.dataset.id)), um.rest.cine, 800);
  } else {
    fantome.filter((f) => !luate.has(f.dataset.id)).forEach((f) => f.remove());
  }
  noiJos.forEach((el) => { if (el.dataset.id !== um.carte.id) CardFX.land(el); });
}

// --- rezumatul rundei și finalul
function tbArataRezultat(st) {
  if (!st) return;
  const fundal = $tb('tb-rezultat');
  const plecat = st.status === 'finished' && !st.castigator;
  const final = st.status === 'finished';
  const eu = st.rezultat && st.rezultat.eu;
  const el = st.rezultat && st.rezultat.el;
  const opp = tbNume(st.opponentName || st.opponentLeftName) || 'Celălalt';

  const titlu = $tb('tb-rez-titlu');
  if (plecat) titlu.textContent = `${opp} a ieșit din joc`;
  else if (final) titlu.textContent = st.castigator === 'eu' ? 'Felicitări 🎉' : 'Data viitoare 💪';
  else titlu.textContent = `Runda ${st.runda}`;
  titlu.classList.toggle('tb-titlu-mare', final && !plecat);

  const tabel = $tb('tb-rez-tabel');
  tabel.hidden = !eu || plecat;
  if (eu && !plecat) {
    $tb('tb-rez-eu').textContent = 'Tu';
    $tb('tb-rez-el').textContent = opp;
    const randuri = [
      [`Cărți (${eu.carti} – ${el.carti})`, eu.celeMaiMulte, el.celeMaiMulte],
      ['Ași', eu.asi, el.asi],
      ['Zeci (10♦ = 2)', eu.zeci, el.zeci],
      ['J · Q · K', eu.figuri, el.figuri],
      ['2 ♣', eu.doiTrefla, el.doiTrefla],
      ['Table ✨', eu.table, el.table],
    ];
    const corp = $tb('tb-rez-corp');
    corp.textContent = '';
    randuri.forEach(([nume, a, b]) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td class="${a > b ? 'tb-plus' : ''}">${a}</td><td class="${b > a ? 'tb-plus' : ''}">${b}</td>`;
      tr.firstChild.textContent = nume;
      corp.appendChild(tr);
    });
    $tb('tb-rez-runda-eu').textContent = `+${eu.total}`;
    $tb('tb-rez-runda-el').textContent = `+${el.total}`;
    $tb('tb-rez-total-eu').textContent = st.scor.eu;
    $tb('tb-rez-total-el').textContent = st.scor.el;
  }

  // butoanele
  const cont = $tb('tb-continua');
  cont.hidden = final;
  cont.disabled = st.gata.eu;
  $tb('tb-final-btns').hidden = !final;
  let stare = '';
  if (!final) {
    if (st.gata.eu && !st.gata.el) stare = `Așteptăm pe ${opp}…`;
    else if (!st.gata.eu && st.gata.el) stare = `${opp} e gata`;
  }
  $tb('tb-rez-stare').textContent = stare;

  const cheie = `${st.status}:${st.runda}`;
  if (tbFinalArătat !== cheie) {
    tbFinalArătat = cheie;
    fundal.hidden = false;
    fundal.querySelector('.tb-foaie').classList.remove('tb-intra-foaie');
    void fundal.offsetWidth;
    fundal.querySelector('.tb-foaie').classList.add('tb-intra-foaie');
    if (final && !plecat) {
      // victoria intră în clasament (o singură dată pentru jocul ăsta)
      if (st.castigator === 'eu' && typeof recordWinOdata === 'function') {
        recordWinOdata('tabinet', `${st.roomCode}:${st.runda}:${st.scor.eu}-${st.scor.el}`);
      }
      if (st.castigator === 'eu' && window.CardFX) CardFX.celebrate('Ai câștigat! 🏆');
      else if (window.Sunet) Sunet.play('infrangere');
    } else if (!plecat && window.Sunet) {
      Sunet.play('notificare');
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'tabinet-lobby') tbInitLobby();
  else if (page === 'tabinet-game') tbInitGame();
});
