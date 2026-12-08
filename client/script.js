// client/script.js
// Logica de UI + WebSocket pentru Bulls & Cows (lobby + joc)

// Folosim același helper ca în pagina principală, dacă există
function bcGetLoggedInUser() {
  if (typeof getLoggedInUser === 'function') {
    return getLoggedInUser();
  }
  const idStr = localStorage.getItem('berea_user_id');
  const name = localStorage.getItem('berea_username');
  if (!idStr || !name) return null;
  const id = parseInt(idStr, 10);
  if (!id || Number.isNaN(id)) return null;
  return { id, name };
}

function formatPlayerName(name) {
  if (!name) return '';
  const lower = name.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

let socket = null;
let currentRoomCode = null;
let currentPlayerName = null;
let pendingCreateName = null; // folosit în lobby când așteptăm room_created
let mySecretValue = null; // salvează local numărul secret trimis de tine
let lastGameState = null; // ultimul state primit, folosit la ecranul de final
let guessActive = false; // controlează dacă keypad-ul pentru ghicit este activ
let _bcReconnectTimer = null;
let _bcReconnectDelay = 1000;
let _bcPingInterval = null;

function wsUrl() {
  const host = window.location.hostname;
  // Local (calculator sau telefon în aceeași rețea Wi-Fi): serverul pornit pe calculator
  const isLocal = host === 'localhost' || host === '127.0.0.1' ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

  // În producție folosim serverul de pe Render
  if (!isLocal) {
    return 'wss://two222-h9x4.onrender.com';
  }

  // Local: ne conectăm la serverul pornit manual pe 8080
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const localHost = host || 'localhost';
  const port = 8080; // trebuie să corespundă cu server/server.js
  return `${protocol}://${localHost}:${port}`;
}

function _bcStartPing() {
  _bcStopPing();
  _bcPingInterval = setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _bcStopPing() {
  if (_bcPingInterval) { clearInterval(_bcPingInterval); _bcPingInterval = null; }
}
function _bcScheduleReconnect() {
  if (_bcReconnectTimer) return;
  _bcReconnectTimer = setTimeout(() => {
    _bcReconnectTimer = null;
    connectWebSocket().catch(() => {});
  }, _bcReconnectDelay);
  _bcReconnectDelay = Math.min(_bcReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!socket || socket.readyState !== WebSocket.OPEN)) {
    _bcReconnectDelay = 1000;
    connectWebSocket().catch(() => {});
  }
});

function connectWebSocket() {
  return new Promise((resolve, reject) => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      return resolve(socket);
    }

    const url = wsUrl();
    socket = new WebSocket(url);

    socket.onopen = () => {
      _bcReconnectDelay = 1000;
      _bcStartPing();
      // Re-join room daca eram intr-una
      if (currentRoomCode && currentPlayerName) {
        sendMessage({ type: 'join_room', roomCode: currentRoomCode, playerName: currentPlayerName });
      }
      resolve(socket);
    };

    socket.onerror = (err) => {
      console.error('WS error', err);
      const statusEl = document.getElementById('status-text') || document.getElementById('lobby-status');
      if (statusEl) statusEl.textContent = 'Se reconectează la server...';
      reject(err);
    };

    socket.onclose = () => {
      _bcStopPing();
      const statusEl = document.getElementById('status-text') || document.getElementById('lobby-status');
      if (statusEl) statusEl.textContent = 'Conexiune pierdută. Se reconectează...';
      _bcScheduleReconnect();
    };

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'pong') return;
        handleServerMessage(message);
      } catch (e) {
        console.error('Mesaj JSON invalid de la server', e);
      }
    };
  });
}

function sendMessage(msg) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    const statusEl = document.getElementById('status-text') || document.getElementById('lobby-status');
    if (statusEl) statusEl.textContent = 'Nu ești conectat la server.';
    return;
  }
  socket.send(JSON.stringify(msg));
}

// --------------------------------------------------
// Handlers mesaje server
// --------------------------------------------------

function handleServerMessage(message) {
  const page = document.body.dataset.page;

  if (message.type === 'room_created') {
    if (page === 'lobby' && pendingCreateName) {
      const roomCode = message.roomCode;
      window.location.href = `game.html?room=${roomCode}&player=${encodeURIComponent(pendingCreateName)}`;
    }
    return;
  }

  if (page === 'game') {
    switch (message.type) {
      case 'state_update':
        applyGameState(message.state);
        break;
      case 'error':
        arataToast(message.message);
        if (message.message && message.message.indexOf('Adversarul a ieșit din joc') !== -1) {
          setTimeout(() => {
            goBack();
          }, 1600);
        }
        break;
      case 'game_over':
        handleGameOver(message);
        break;
      default:
        console.warn('Mesaj necunoscut:', message.type);
    }
  } else if (page === 'lobby') {
    if (message.type === 'error') {
      alert(message.message);
      const lobbyStatus = document.getElementById('lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = message.message;
    }
  }
}

// --------------------------------------------------
// LOBBY
// --------------------------------------------------

function initLobby() {
  const nameInput = document.getElementById('player-name');
  const createBtn = document.getElementById('create-room-btn-lobby');

   // Dacă suntem logați, completăm automat numele
  const user = bcGetLoggedInUser();
  if (user && nameInput) {
    nameInput.value = formatPlayerName(user.name);
  }

  createBtn.addEventListener('click', async () => {
    const name = (nameInput.value || '').trim();
    if (!name) {
      alert('Te rog să introduci un nume.');
      return;
    }

    pendingCreateName = name;
    try {
      await connectWebSocket();
      sendMessage({ type: 'create_room' });
      const lobbyStatus = document.getElementById('lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// --------------------------------------------------
// GAME
// --------------------------------------------------

// starea locală a ecranului de joc
const bc = {
  entry: [],            // cifrele tastate acum (număr secret sau încercare)
  faza: 'nimic',        // 'secret' | 'ghicit' | 'nimic'
  randate: -1,          // câte încercări proprii sunt deja în listă (-1 = nimic încă)
  note: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // carnețel: 0 normal, 1 tăiată, 2 sigură
  ascuns: localStorage.getItem('bc-secret-ascuns') === '1',
  animPanaLa: 0,        // până când rulează animația ultimului rezultat
  finalCheie: null,     // pentru ce final am desenat deja ecranul
  finalTimer: null,
  mesajFinal: null,     // mesajul game_over (câștigător + numărul celuilalt)
  eraRandulMeu: false,
  oppIncercari: -1,
};

const SECRET_KEY = () => `bc-secret-${currentRoomCode}`;
const NOTE_KEY = () => `bc-note-${currentRoomCode}`;
const bcEl = (id) => document.getElementById(id);

function sunet(nume, dupa) {
  if (typeof sunetSite === 'function') sunetSite(nume, dupa);
}

function numeOpp(state) {
  const s = state || lastGameState || {};
  return formatPlayerName(s.opponentName || s.opponentLeftName || '') || 'Celălalt';
}

// „Rândul Georgianei”, „Rândul lui Andrei”
function genitiv(nume) {
  if (/a$/i.test(nume)) return nume.slice(0, -1) + 'ei';
  return 'lui ' + nume;
}

function incercari(n) {
  if (n === 1) return '1 încercare';
  const r = n % 100;
  return n !== 0 && (r === 0 || r >= 20) ? `${n} de încercări` : `${n} încercări`;
}

let _bcToastTimer = null;
function arataToast(text) {
  const t = bcEl('bc-toast');
  if (!t) return;
  t.textContent = text;
  t.hidden = false;
  t.classList.remove('bc-toast-in');
  void t.offsetWidth;
  t.classList.add('bc-toast-in');
  clearTimeout(_bcToastTimer);
  _bcToastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

function initGame() {
  const params = new URLSearchParams(window.location.search);
  currentRoomCode = (params.get('room') || '').toUpperCase();
  currentPlayerName = params.get('player') || 'Anonim';

  bcEl('you-name').textContent = formatPlayerName(currentPlayerName);
  mySecretValue = sessionStorage.getItem(SECRET_KEY()) || null;
  try {
    const n = JSON.parse(localStorage.getItem(NOTE_KEY()) || 'null');
    if (Array.isArray(n) && n.length === 10) bc.note = n.map((v) => (v === 1 || v === 2 ? v : 0));
  } catch (_) {}

  connectWebSocket()
    .then(() => {
      sendMessage({ type: 'join_room', roomCode: currentRoomCode, playerName: currentPlayerName });
    })
    .catch(() => {});

  // tastatura de pe ecran
  document.querySelectorAll('.bc-key').forEach((k) => {
    k.addEventListener('click', () => adaugaCifra(k.dataset.key));
  });
  bcEl('bc-del').addEventListener('click', stergeCifra);
  bcEl('bc-go').addEventListener('click', trimite);
  // atingi o căsuță plină: cifra aceea dispare
  document.querySelectorAll('.bc-slot').forEach((s) => {
    s.addEventListener('click', () => {
      const i = Number(s.dataset.index);
      if (bc.entry[i] === undefined || bc.faza === 'nimic') return;
      bc.entry.splice(i, 1);
      sunet('tasta');
      deseneazaTastare();
    });
  });
  // tastatura fizică (calculator)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) adaugaCifra(e.key);
    else if (e.key === 'Backspace') stergeCifra();
    else if (e.key === 'Enter' && !bcEl('bc-go').disabled) trimite();
  });

  // numărul meu: atingi și se ascunde / apare
  bcEl('secret-display').addEventListener('click', () => {
    bc.ascuns = !bc.ascuns;
    localStorage.setItem('bc-secret-ascuns', bc.ascuns ? '1' : '0');
    deseneazaSecretulMeu(lastGameState);
  });

  // regulile
  const help = bcEl('bc-help');
  bcEl('bc-help-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    help.hidden = !help.hidden;
  });
  document.addEventListener('click', (e) => {
    if (!help.hidden && !e.target.closest('#bc-help')) help.hidden = true;
  });

  // carnețelul 0–9
  const notes = bcEl('bc-notes');
  for (let d = 0; d <= 9; d++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bc-note';
    b.dataset.d = String(d);
    b.dataset.sunet = '';
    b.textContent = String(d);
    b.addEventListener('click', () => {
      bc.note[d] = (bc.note[d] + 1) % 3;
      sunet(bc.note[d] === 1 ? 'debifa' : bc.note[d] === 2 ? 'bifa' : 'tasta');
      salveazaNote();
      deseneazaNote();
      deseneazaTastare();
    });
    notes.appendChild(b);
  }
  deseneazaNote();

  bcEl('rematch-btn').addEventListener('click', () => {
    sendMessage({ type: 'rematch' });
    bcEl('rematch-btn').disabled = true;
    bcEl('rematch-status').textContent = `Așteptăm pe ${numeOpp()}…`;
  });
  bcEl('home-btn').addEventListener('click', goBack);

  deseneazaTastare();
}

function salveazaNote() {
  try { localStorage.setItem(NOTE_KEY(), JSON.stringify(bc.note)); } catch (_) {}
}

function deseneazaNote() {
  document.querySelectorAll('.bc-note').forEach((b) => {
    const v = bc.note[Number(b.dataset.d)];
    b.classList.toggle('bc-ex', v === 1);
    b.classList.toggle('bc-ok', v === 2);
  });
}

// ---------------- tastare ----------------

function adaugaCifra(d) {
  if (bc.faza === 'nimic' || bc.entry.length >= 4 || bc.entry.includes(d)) return;
  bc.entry.push(d);
  sunet('tasta');
  deseneazaTastare(bc.entry.length - 1);
}

function stergeCifra() {
  if (bc.faza === 'nimic' || !bc.entry.length) return;
  bc.entry.pop();
  sunet('tasta');
  deseneazaTastare();
}

function deseneazaTastare(nou) {
  const s = lastGameState || {};
  const poateTrimite = bc.entry.length === 4 &&
    (bc.faza === 'secret' || (bc.faza === 'ghicit' && s.isYourTurn));

  document.querySelectorAll('.bc-slot').forEach((slot, i) => {
    const d = bc.entry[i];
    slot.textContent = d === undefined ? '' : d;
    slot.classList.toggle('bc-plin', d !== undefined);
    if (i === nou) {
      slot.classList.remove('bc-pop');
      void slot.offsetWidth;
      slot.classList.add('bc-pop');
    }
  });

  document.querySelectorAll('.bc-key').forEach((k) => {
    const d = k.dataset.key;
    k.disabled = bc.faza === 'nimic' || bc.entry.includes(d) || bc.entry.length >= 4;
    const nota = bc.faza === 'ghicit' ? bc.note[Number(d)] : 0;
    k.classList.toggle('bc-ex', nota === 1);
    k.classList.toggle('bc-ok', nota === 2);
  });

  const del = bcEl('bc-del');
  del.classList.toggle('bc-arata', bc.entry.length > 0);
  del.disabled = bc.entry.length === 0;

  const go = bcEl('bc-go');
  go.textContent = bc.faza === 'secret' ? 'Confirmă' : 'Ghicește';
  go.classList.toggle('bc-arata', poateTrimite);
  go.disabled = !poateTrimite;
}

function trimite() {
  const value = bc.entry.join('');
  if (!/^\d{4}$/.test(value) || new Set(value).size !== 4) return;
  if (bc.faza === 'secret') {
    mySecretValue = value;
    try { sessionStorage.setItem(SECRET_KEY(), value); } catch (_) {}
    sendMessage({ type: 'set_secret', value });
    sunet('bifa');
  } else if (bc.faza === 'ghicit') {
    if (!lastGameState || !lastGameState.isYourTurn) return;
    sendMessage({ type: 'guess', value });
    sunet('tap');
  } else {
    return;
  }
  bc.entry = [];
  deseneazaTastare();
}

// ---------------- starea de la server ----------------

function applyGameState(state) {
  if (!state) return;
  const anterior = lastGameState;
  lastGameState = state;

  const myMoves = state.myMoves || [];
  const oppMoves = state.opponentMoves || [];
  const opp = numeOpp(state);

  // joc nou (început sau revanșă): curățăm tot ce ținea de jocul trecut
  const jocNou = !state.yourSecretSet && myMoves.length === 0 &&
    (state.status === 'waiting' || state.status === 'waiting_secrets');
  if (jocNou) {
    mySecretValue = null;
    try { sessionStorage.removeItem(SECRET_KEY()); } catch (_) {}
    if (bc.note.some((v) => v)) {
      bc.note = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      salveazaNote();
      deseneazaNote();
    }
    bc.finalCheie = null;
    bc.mesajFinal = null;
    clearTimeout(bc.finalTimer);
  }

  // banda cu numele: se aprinde cine are de făcut ceva
  const you = bcEl('you-name');
  const oppEl = bcEl('opponent-name');
  oppEl.textContent = state.opponentName || state.opponentLeftName ? opp : '…';
  let euActiv = false;
  let elActiv = false;
  if (state.status === 'active') {
    euActiv = !!state.isYourTurn;
    elActiv = !state.isYourTurn;
  } else if (state.status === 'waiting_secrets') {
    euActiv = !state.yourSecretSet;
    elActiv = !state.opponentSecretSet;
  }
  you.classList.toggle('bc-activ', euActiv);
  oppEl.classList.toggle('bc-activ', elActiv);
  oppEl.classList.toggle('bc-lipsa', !state.opponentName);

  // pastila de stare
  const pill = bcEl('status-text');
  let text = '';
  switch (state.status) {
    case 'waiting':
      text = state.opponentLeftName ? `Invitație trimisă lui ${opp} 💌` : 'Așteptăm să intre 💌';
      break;
    case 'waiting_secrets':
      text = !state.yourSecretSet ? 'Alege-ți numărul' : `${opp} își alege numărul…`;
      break;
    case 'active':
      text = state.isYourTurn ? 'Rândul tău' : `Rândul ${genitiv(opp)}`;
      break;
    default: // finalul își are textul lui
      text = '';
  }
  pill.textContent = text;
  pill.hidden = !text;
  pill.classList.toggle('bc-pill-eu', state.status === 'active' && !!state.isYourTurn);

  // a venit rândul meu: un sunet mic
  const randulMeu = state.status === 'active' && !!state.isYourTurn;
  if (randulMeu && !bc.eraRandulMeu && anterior && anterior.status === 'active') {
    sunet('tap', Math.max(0, (bc.animPanaLa - Date.now()) / 1000));
  }
  bc.eraRandulMeu = randulMeu;

  // faza tastaturii
  const fazaVeche = bc.faza;
  if ((state.status === 'waiting' || state.status === 'waiting_secrets') && !state.yourSecretSet) bc.faza = 'secret';
  else if (state.status === 'active') bc.faza = 'ghicit';
  else bc.faza = 'nimic';
  if (bc.faza !== fazaVeche) bc.entry = [];

  const play = bcEl('bc-play');
  const tastatura = bc.faza !== 'nimic';
  bcEl('bc-slots').hidden = !tastatura;
  bcEl('bc-keypad').hidden = !tastatura;
  document.querySelector('.bc-actions').hidden = !tastatura;
  bcEl('bc-notes').hidden = state.status !== 'active';
  play.classList.toggle('bc-faza-secret', bc.faza === 'secret');
  play.classList.toggle('bc-nu-e-randul', bc.faza === 'ghicit' && !state.isYourTurn);
  deseneazaTastare();

  deseneazaSecretulMeu(state);
  deseneazaAdversarul(state, oppMoves);
  renderMoves(myMoves);

  // finalul
  const terminat = state.status === 'finished' || state.status === 'opponent_left';
  if (terminat) {
    programeazaFinalul(state);
  } else {
    clearTimeout(bc.finalTimer);
    bcEl('game-over-section').hidden = true;
    play.hidden = false;
  }
  deseneazaRevansa(state);
}

function deseneazaSecretulMeu(state) {
  const btn = bcEl('secret-display');
  const boxes = bcEl('secret-boxes');
  if (!state || !state.yourSecretSet || !mySecretValue || mySecretValue.length !== 4) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  btn.classList.toggle('bc-ascuns', bc.ascuns);
  const cifre = bc.ascuns ? '••••' : mySecretValue;
  if (boxes.textContent !== cifre) {
    boxes.innerHTML = '';
    cifre.split('').forEach((d) => {
      const s = document.createElement('span');
      s.textContent = d;
      boxes.appendChild(s);
    });
  }
}

// scorul unei încercări: 🐂 = cifre pe locul bun, 🐄 = cifre bune pe alt loc
function puncte(bulls, cows, mici) {
  const wrap = document.createElement('span');
  wrap.className = 'bc-scor' + (mici ? ' bc-scor-mic' : '');
  [['🐂', bulls, 'bc-s-bull'], ['🐄', cows, 'bc-s-cow']].forEach(([icon, n, cls]) => {
    const chip = document.createElement('span');
    chip.className = `bc-s ${cls}` + (n ? '' : ' bc-s-zero');
    chip.innerHTML = `<span class="bc-s-icon">${icon}</span><b>${n}</b>`;
    wrap.appendChild(chip);
  });
  wrap.setAttribute('aria-label', `${bulls} bulls, ${cows} cows`);
  return wrap;
}

function deseneazaAdversarul(state, oppMoves) {
  const el = bcEl('bc-opp');
  const n = oppMoves.length;
  if (!n || state.status === 'waiting' || state.status === 'waiting_secrets') {
    el.hidden = true;
    bc.oppIncercari = n;
    return;
  }
  let best = oppMoves[0];
  oppMoves.forEach((m) => {
    if (m.bulls > best.bulls || (m.bulls === best.bulls && m.cows > best.cows)) best = m;
  });
  el.hidden = false;
  el.innerHTML = '';
  const t = document.createElement('span');
  t.textContent = `${numeOpp(state)} · ${incercari(n)} · record`;
  el.appendChild(t);
  el.appendChild(puncte(best.bulls, best.cows, true));
  if (bc.oppIncercari >= 0 && n > bc.oppIncercari) {
    el.classList.remove('bc-puls');
    void el.offsetWidth;
    el.classList.add('bc-puls');
  }
  bc.oppIncercari = n;
}

function randMutare(move, anim) {
  const li = document.createElement('li');
  li.className = 'bc-move' + (move.bulls === 4 ? ' bc-move-win' : '');
  const nr = document.createElement('span');
  nr.className = 'bc-nr';
  nr.textContent = move.turn || '';
  li.appendChild(nr);

  const cifre = document.createElement('span');
  cifre.className = 'bc-digits';
  (move.guess || '').split('').forEach((d, i) => {
    const s = document.createElement('span');
    s.className = 'bc-d';
    s.textContent = d;
    if (anim) {
      s.classList.add('bc-flip');
      s.style.animationDelay = `${i * 0.12}s`;
    }
    cifre.appendChild(s);
  });
  li.appendChild(cifre);

  const dots = puncte(move.bulls, move.cows, false);
  if (anim) {
    dots.querySelectorAll('.bc-s').forEach((chip, j) => {
      chip.classList.add('bc-aprinde');
      chip.style.animationDelay = `${0.6 + j * 0.3}s`;
    });
  }
  li.appendChild(dots);
  return li;
}

function renderMoves(moves) {
  const list = bcEl('my-moves');
  if (moves.length < bc.randate || bc.randate < 0) {
    // prima desenare sau joc nou: lista întreagă, fără animație
    list.innerHTML = '';
    for (let i = moves.length - 1; i >= 0; i--) list.appendChild(randMutare(moves[i], false));
    bc.randate = moves.length;
    return;
  }
  for (let i = bc.randate; i < moves.length; i++) {
    const ultima = i === moves.length - 1;
    list.insertBefore(randMutare(moves[i], ultima), list.firstChild);
    if (ultima) anuntaRezultatul(moves[i]);
  }
  bc.randate = moves.length;
}

// sunetele rezultatului: cifrele se întorc una câte una, apoi se aprind punctele
function anuntaRezultatul(move) {
  for (let i = 0; i < 4; i++) sunet('cifra', i * 0.12);
  for (let j = 0; j < move.bulls; j++) sunet('bull', 0.6 + j * 0.12);
  for (let j = 0; j < move.cows; j++) sunet('cow', 0.9 + j * 0.12);
  if (!move.bulls && !move.cows) sunet('debifa', 0.65);
  bc.animPanaLa = Date.now() + 1500;
}

// ---------------- finalul ----------------

function programeazaFinalul(state) {
  const cheie = `${state.status}:${(state.myMoves || []).length}:${(state.opponentMoves || []).length}`;
  if (bc.finalCheie === cheie) return;
  bc.finalCheie = cheie;
  clearTimeout(bc.finalTimer);
  const asteapta = Math.max(0, bc.animPanaLa - Date.now());
  bc.finalTimer = setTimeout(() => arataFinalul(lastGameState), asteapta);
}

function arataFinalul(state) {
  if (!state) return;
  const over = bcEl('game-over-section');
  const plecat = state.status === 'opponent_left';
  const myMoves = state.myMoves || [];
  const oppMoves = state.opponentMoves || [];
  const myLast = myMoves[myMoves.length - 1];
  const oppLast = oppMoves[oppMoves.length - 1];

  let castigator = null;
  if (bc.mesajFinal) castigator = bc.mesajFinal.winner;
  else if (myLast && myLast.bulls === 4) castigator = 'you';
  else if (oppLast && oppLast.bulls === 4) castigator = 'opponent';

  const titlu = bcEl('bc-over-title');
  const text = bcEl('game-over-text');
  const reveal = bcEl('bc-reveal');
  over.classList.toggle('bc-over-win', castigator === 'you' && !plecat);

  if (plecat && !castigator) {
    titlu.hidden = true;
    text.textContent = `${numeOpp(state)} a ieșit din joc`;
    text.hidden = false;
    reveal.hidden = true;
  } else {
    titlu.hidden = false;
    titlu.textContent = castigator === 'you' ? 'Felicitări 🎉' : 'Data viitoare 💪';
    text.hidden = true;
    reveal.hidden = false;

    const eu = mySecretValue || (castigator === 'opponent' && oppLast ? oppLast.guess : null);
    const el = (bc.mesajFinal && bc.mesajFinal.opponentSecret) ||
      (castigator === 'you' && myLast ? myLast.guess : null);
    bcEl('bc-reveal-me-name').textContent = 'Tu';
    bcEl('bc-reveal-opp-name').textContent = numeOpp(state);
    bcEl('bc-reveal-me-tries').textContent = incercari(myMoves.length);
    bcEl('bc-reveal-opp-tries').textContent = incercari(oppMoves.length);
    document.querySelectorAll('.bc-reveal-col').forEach((c, i) => {
      c.classList.toggle('bc-castigator', (i === 0) === (castigator === 'you'));
    });
    cifreFinal(bcEl('bc-reveal-me'), eu, 0);
    cifreFinal(bcEl('opponent-secret-boxes'), el, 1);
    for (let i = 0; i < 8; i++) sunet('cifra', 0.25 + i * 0.16);
  }

  bcEl('bc-play').hidden = true;
  over.hidden = false;
  over.classList.remove('bc-intra');
  void over.offsetWidth;
  over.classList.add('bc-intra');

  if (bc.mesajFinal && !bc.mesajFinal.efecte) {
    bc.mesajFinal.efecte = true;
    if (bc.mesajFinal.winner === 'you') {
      sunet('victorie');
      triggerConfetti();
    } else {
      sunet('infrangere');
    }
  }
  deseneazaRevansa(state);
}

// cifrele celor două numere se întorc pe rând, alternând între coloane
function cifreFinal(cont, numar, coloana) {
  cont.innerHTML = '';
  (numar || '????').split('').forEach((d, i) => {
    const s = document.createElement('span');
    s.className = 'bc-d bc-flip';
    s.textContent = d;
    s.style.animationDelay = `${0.25 + (i * 2 + coloana) * 0.16}s`;
    cont.appendChild(s);
  });
}

function deseneazaRevansa(state) {
  const st = bcEl('rematch-status');
  const btn = bcEl('rematch-btn');
  const opp = numeOpp(state);
  btn.disabled = state.status === 'finished' && !!state.yourRematch;
  if (state.status === 'finished') {
    if (state.yourRematch && !state.opponentRematch) st.textContent = `Așteptăm pe ${opp}…`;
    else if (!state.yourRematch && state.opponentRematch) st.textContent = `${opp} vrea revanșa 🔥`;
    else st.textContent = '';
  } else if (state.status === 'opponent_left') {
    st.textContent = 'Îi trimitem o invitație să revină';
  } else {
    st.textContent = '';
  }
}

function handleGameOver(message) {
  bc.mesajFinal = { winner: message.winner, opponentSecret: message.opponentSecret || null, efecte: false };
  if (message.winner === 'you' && typeof recordWin === 'function') recordWin('bulls');
  bc.finalCheie = null; // redesenăm finalul cu numărul celuilalt
  if (lastGameState) programeazaFinalul(Object.assign({}, lastGameState, { status: 'finished' }));
}

function goBack() {
  window.location.href = '../2222.html';
}

// --------------------------------------------------
// init global
// --------------------------------------------------

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  document.querySelectorAll('.back-button').forEach((el) => {
    el.addEventListener('click', goBack);
  });

  if (page === 'lobby') {
    initLobby();
  } else if (page === 'game') {
    initGame();
  }
});

// confetti în fereastra de final
function triggerConfetti() {
  const container = bcEl('confetti-container');
  if (!container) return;
  container.innerHTML = '';
  const colors = ['#ff4d6d', '#ffd166', '#06d6a0', '#118ab2', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    piece.style.animationDuration = `${2 + Math.random() * 2}s`;
    piece.style.animationDelay = `${Math.random()}s`;
    container.appendChild(piece);
  }
}

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = socket;
  socket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = connectWebSocket();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
