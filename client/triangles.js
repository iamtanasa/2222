// client/triangles.js
// Logica de UI + WebSocket pentru jocul "Triunghiuri din puncte" 2-jucatori

let trianglesSocket = null;
let trianglesRoomCode = null;
let trianglesPlayerName = null;
let trianglesPendingCreateName = null;
let trianglesLastState = null;
let trianglesPendingClicks = [];
let trianglesMode = 'easy';
let _triReconnectTimer = null;
let _triReconnectDelay = 1000;
let _triPingInterval = null;

function trianglesWsUrl() {
  const host = window.location.hostname;
  // Local (calculator sau telefon în aceeași rețea Wi-Fi): serverul pornit pe calculator
  const isLocal = host === 'localhost' || host === '127.0.0.1' ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (!isLocal) {
    return 'wss://two222-h9x4.onrender.com';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const localHost = host || 'localhost';
  const port = 8080;
  return `${protocol}://${localHost}:${port}`;
}

function _triStartPing() {
  _triStopPing();
  _triPingInterval = setInterval(() => {
    if (trianglesSocket && trianglesSocket.readyState === WebSocket.OPEN) {
      trianglesSocket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _triStopPing() {
  if (_triPingInterval) { clearInterval(_triPingInterval); _triPingInterval = null; }
}
function _triScheduleReconnect() {
  if (_triReconnectTimer) return;
  _triReconnectTimer = setTimeout(() => {
    _triReconnectTimer = null;
    trianglesConnectWebSocket().catch(() => {});
  }, _triReconnectDelay);
  _triReconnectDelay = Math.min(_triReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!trianglesSocket || trianglesSocket.readyState !== WebSocket.OPEN)) {
    _triReconnectDelay = 1000;
    trianglesConnectWebSocket().catch(() => {});
  }
});

function trianglesConnectWebSocket() {
  return new Promise((resolve, reject) => {
    if (trianglesSocket && trianglesSocket.readyState === WebSocket.OPEN) {
      return resolve(trianglesSocket);
    }

    const url = trianglesWsUrl();
    trianglesSocket = new WebSocket(url);

    trianglesSocket.onopen = () => {
      _triReconnectDelay = 1000;
      _triStartPing();
      if (trianglesRoomCode && trianglesPlayerName) {
        trianglesSend({ type: 'triangles_join_room', roomCode: trianglesRoomCode, playerName: trianglesPlayerName, mode: trianglesMode });
      }
      resolve(trianglesSocket);
    };

    trianglesSocket.onerror = (err) => {
      console.error('WS error (triangles)', err);
      const statusEl =
        document.getElementById('triangles-status-text') || document.getElementById('triangles-lobby-status');
      if (statusEl) statusEl.textContent = 'Se reconectează la server...';
      reject(err);
    };

    trianglesSocket.onclose = () => {
      _triStopPing();
      const statusEl =
        document.getElementById('triangles-status-text') || document.getElementById('triangles-lobby-status');
      if (statusEl) statusEl.textContent = 'Conexiune pierdută. Se reconectează...';
      _triScheduleReconnect();
    };

    trianglesSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'pong') return;
        handleTrianglesServerMessage(message);
      } catch (e) {
        console.error('Mesaj JSON invalid de la server (triangles)', e);
      }
    };
  });
}

function trianglesSend(msg) {
  if (!trianglesSocket || trianglesSocket.readyState !== WebSocket.OPEN) {
    const statusEl =
      document.getElementById('triangles-status-text') || document.getElementById('triangles-lobby-status');
    if (statusEl) statusEl.textContent = 'Nu esti conectat la server.';
    return;
  }
  trianglesSocket.send(JSON.stringify(msg));
}

function handleTrianglesServerMessage(message) {
  const page = document.body.dataset.page;

  if (message.type === 'triangles_room_created') {
    if (page === 'triangles-lobby' && trianglesPendingCreateName) {
      const roomCode = message.roomCode;
      window.location.href = `triangles-game.html?room=${roomCode}&player=${encodeURIComponent(
        trianglesPendingCreateName
      )}&mode=${encodeURIComponent(trianglesMode)}`;
    }
    return;
  }

  if (page === 'triangles-game') {
    switch (message.type) {
      case 'triangles_state':
        applyTrianglesState(message.state);
        break;
      case 'triangles_error': {
        // mesaj scurt care dispare singur, în loc de alert() care bloca jocul
        if (window.CardFX) CardFX.toast(message.message);
        else alert(message.message);
        const statusEl = document.getElementById('triangles-status-text');
        if (statusEl) statusEl.textContent = message.message || '';
        break;
      }
      case 'triangles_game_over':
        handleTrianglesGameOver(message);
        break;
      default:
        break;
    }
  } else if (page === 'triangles-lobby') {
    if (message.type === 'triangles_error') {
      alert(message.message);
      const lobbyStatus = document.getElementById('triangles-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = message.message || '';
    }
  }
}

// --------------------------------------------------
// LOBBY
// --------------------------------------------------

function initTrianglesLobby() {
  const nameInput = document.getElementById('triangles-player-name');
  const createBtn = document.getElementById('triangles-create-room');

  const user = typeof getLoggedInUser === 'function' ? getLoggedInUser() : null;
  if (user && nameInput) {
    const rawName = user.name || '';
    nameInput.value = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  }

  const modeCards = document.querySelectorAll('.triangles-mode-card');
  modeCards.forEach((card) => {
    const mode = card.dataset.mode || 'easy';
    if (mode === trianglesMode) {
      card.classList.add('btn-selected');
    }
    card.addEventListener('click', () => {
      modeCards.forEach((c) => c.classList.remove('btn-selected'));
      card.classList.add('btn-selected');
      trianglesMode = mode;
    });
  });

  createBtn.addEventListener('click', async () => {
    const name = (nameInput.value || '').trim();
    if (!name) {
      alert('Te rog sa introduci un nume.');
      return;
    }

    trianglesPendingCreateName = name;
    try {
      await trianglesConnectWebSocket();
      trianglesSend({ type: 'triangles_create_room', mode: trianglesMode });
      const lobbyStatus = document.getElementById('triangles-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// --------------------------------------------------
// GAME
// --------------------------------------------------

function initTrianglesGame() {
  const params = new URLSearchParams(window.location.search);
  trianglesRoomCode = (params.get('room') || '').toUpperCase();
  trianglesPlayerName = params.get('player') || 'Anonim';
  trianglesMode = params.get('mode') || 'easy';

  const roomDisplay = document.getElementById('triangles-room-code-display');
  const youNameEl = document.getElementById('triangles-you-name');
  if (roomDisplay) roomDisplay.textContent = trianglesRoomCode || '-';
  if (youNameEl) youNameEl.textContent = trianglesPlayerName;

  const modeLabel = document.getElementById('triangles-mode-label');
  if (modeLabel) {
    const modeNames = { easy: 'Ușor', medium: 'Mediu', hard: 'Greu' };
    modeLabel.textContent = modeNames[trianglesMode] || 'Ușor';
  }

  const backTop = document.getElementById('triangles-back-top');
  if (backTop) {
    backTop.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  const playAgainOverlay = document.getElementById('triangles-play-again-overlay');
  if (playAgainOverlay) {
    playAgainOverlay.addEventListener('click', () => {
      trianglesSend({ type: 'triangles_play_again' });
    });
  }

  const homeOverlay = document.getElementById('triangles-home-overlay');
  if (homeOverlay) {
    homeOverlay.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  const endGameButton = document.getElementById('triangles-end-game-button');
  if (endGameButton) {
    endGameButton.addEventListener('click', () => {
      if (!trianglesLastState || trianglesLastState.status !== 'active') return;
      const confirmEnd = window.confirm('Sigur vrei sa termini jocul acum?');
      if (!confirmEnd) return;
      trianglesSend({ type: 'triangles_force_end', roomCode: trianglesRoomCode });
    });
  }

  setupTrianglesCanvas();

  trianglesConnectWebSocket()
    .then(() => {
      trianglesSend({
        type: 'triangles_join_room',
        roomCode: trianglesRoomCode,
        playerName: trianglesPlayerName,
        mode: trianglesMode,
      });
    })
    .catch(() => {});
}

// Stele care sclipesc și stele căzătoare: un strat CSS peste tablă.
// Animează doar opacity/transform (placa video), fără să redeseneze tabla.
function triSetupSkyOverlay(canvas) {
  if (canvas.parentElement && canvas.parentElement.classList.contains('tri-sky')) return;
  const sky = document.createElement('div');
  sky.className = 'tri-sky';
  canvas.parentElement.insertBefore(sky, canvas);
  sky.appendChild(canvas);

  const overlay = document.createElement('div');
  overlay.className = 'tri-sky-overlay';
  for (let i = 0; i < 16; i++) {
    const tw = document.createElement('span');
    tw.className = 'tri-twinkle';
    tw.style.left = `${4 + Math.random() * 92}%`;
    tw.style.top = `${4 + Math.random() * 92}%`;
    tw.style.animationDuration = `${2.2 + Math.random() * 3.5}s`;
    tw.style.animationDelay = `${-Math.random() * 5}s`;
    const size = 1.5 + Math.random() * 2;
    tw.style.width = `${size}px`;
    tw.style.height = `${size}px`;
    overlay.appendChild(tw);
  }
  // Fiecare stea căzătoare primește, la fiecare trecere, alt unghi și alt loc
  // de pornire: spre stânga sau spre dreapta, mai abruptă sau mai lină.
  const aimShootingStar = (shoot) => {
    const angle = 20 + Math.random() * 140; // mereu în jos, dar în orice direcție
    const goesRight = angle < 90;
    shoot.style.setProperty('--tri-shoot-angle', `${angle}deg`);
    shoot.style.setProperty('--tri-shoot-len', `${180 + Math.random() * 140}px`);
    shoot.style.top = `${2 + Math.random() * 55}%`;
    // pornește din partea opusă direcției, ca să traverseze cerul
    shoot.style.left = goesRight ? `${Math.random() * 55}%` : `${45 + Math.random() * 55}%`;
    shoot.style.animationDuration = `${8 + Math.random() * 9}s`;
  };
  for (let i = 0; i < 2; i++) {
    const shoot = document.createElement('span');
    shoot.className = 'tri-shooting-star';
    aimShootingStar(shoot);
    shoot.style.animationDelay = `${2 + i * 5 + Math.random() * 4}s`;
    shoot.addEventListener('animationiteration', () => aimShootingStar(shoot));
    overlay.appendChild(shoot);
  }
  sky.appendChild(overlay);
}

function setupTrianglesCanvas() {
  const canvas = document.getElementById('triangles-canvas');
  if (!canvas) return;
  triSetupSkyOverlay(canvas);

  const ctx = canvas.getContext('2d');

  function resizeCanvas() {
    const sky = canvas.closest('.tri-sky');
    const wrapper = sky ? sky.parentElement : canvas.parentElement;
    if (!wrapper) return;
    // în modul „ecran mare” tabla crește cât permite ecranul (lasă loc pentru scor și butoane)
    const mare = document.documentElement.classList.contains('mod-ecran-mare');
    const limita = mare ? Math.max(260, Math.min(760, window.innerHeight - 200)) : 360;
    const size = Math.floor(Math.min(wrapper.clientWidth || 320, limita));
    // Desenăm la rezoluția reală a ecranului (pe telefon 2–3x), ca punctele și
    // liniile să fie clare, nu încețoșate. Coordonatele rămân în pixeli CSS.
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas._cssSize = size;
    canvas._dpr = dpr;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    drawTrianglesBoard(trianglesLastState, ctx, canvas);
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  canvas.addEventListener('click', (e) => {
    if (!trianglesLastState) return;
    if (!(trianglesLastState.status === 'active' && trianglesLastState.yourTurn)) return;

    const rect = canvas.getBoundingClientRect();
    const cssSize = canvas._cssSize || canvas.width;
    const x = ((e.clientX - rect.left) * cssSize) / rect.width;
    const y = ((e.clientY - rect.top) * cssSize) / rect.height;

    const idx = findNearestTrianglePoint(trianglesLastState, canvas, x, y, 16);
    if (idx === null) return;

    // daca punctul este deja selectat, il deselectam (toggle)
    if (trianglesPendingClicks.includes(idx)) {
      trianglesPendingClicks = trianglesPendingClicks.filter((i) => i !== idx);
      triRequestDraw();
      return;
    }

    trianglesPendingClicks.push(idx);
    if (window.Sunet) Sunet.play('tap');
    if (trianglesPendingClicks.length > 2) {
      trianglesPendingClicks = [idx];
    }

    // daca avem un cuplu de puncte selectat, trimitem imediat linia la server
    if (trianglesPendingClicks.length === 2) {
      const [a, b] = trianglesPendingClicks;
      trianglesSend({
        type: 'triangles_play',
        roomCode: trianglesRoomCode,
        lines: [{ a, b }],
      });
      trianglesPendingClicks = [];
    } else {
      // redesenam doar cu punctul selectat evidentiat (pulsează)
      triRequestDraw();
    }
  });
}

function findNearestTrianglePoint(state, canvas, x, y, radius) {
  if (!state || !state.points || !state.points.length) return null;
  const r2 = radius * radius;
  let bestIndex = null;
  let bestDist = Infinity;

  state.points.forEach((p, index) => {
    const px = p.x * (canvas._cssSize || canvas.width);
    const py = p.y * (canvas._cssSize || canvas.height);
    const dx = px - x;
    const dy = py - y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r2 && d2 < bestDist) {
      bestDist = d2;
      bestIndex = index;
    }
  });

  return bestIndex;
}

// --------------------------------------------------
// DESENAREA TABLEI („cer de noapte”) + ANIMAȚII
// --------------------------------------------------

// Culorile jucătorilor: aceleași pentru triunghiuri, linii și scor
function triPlayerColor(name, isYou) {
  const n = (name || '').toLowerCase().trim();
  if (n === 'georgiana') return '204, 153, 255'; // mov deschis
  if (n === 'andrei') return '64, 224, 208'; // turcoaz
  return isYou ? '255, 193, 7' : '90, 170, 255';
}

// culoarea unei linii: a celui care a tras-o (serverul ține minte cine a fost)
function triLineColor(l, state) {
  if (l.owner === 'you' || l.owner === 'opponent') {
    const eu = l.owner === 'you';
    return triPlayerColor(l.ownerName || (eu ? state.youName : state.opponentName), eu);
  }
  return triAnim.lineColors.get(triEdgeKey(l.a, l.b)) || '170, 200, 255';
}

function triEdgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function triTriKey(t) {
  return [t.a, t.b, t.c].sort((x, y) => x - y).join('-');
}

const triAnim = {
  lines: new Map(), // cheie linie -> { start } (linia se desenează treptat)
  tris: new Map(), // cheie triunghi -> { start } (se formează „cosmosul”)
  lineColors: new Map(), // cheie linie -> culoarea celui care a tras-o
  raf: 0,
};
const TRI_LINE_MS = 380;
const TRI_TRI_MS = 1500;

// ---------- utilitare ----------

function triEase(t) {
  return 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
}

// generator aleator cu sămânță: același cer pentru aceeași tablă
function triRng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

function triMakeCanvas(cssW, cssH, dpr) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cssW * dpr));
  c.height = Math.max(1, Math.round(cssH * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  return { c, g };
}

// ---------- cerul (desenat o singură dată) ----------
// gradient de spațiu adânc + nebuloase + Calea Lactee + mii de stele
let triSky = null;

function triBuildSky(size, dpr) {
  const d = Math.min(dpr, 2); // fundalul nu are nevoie de rezoluție maximă
  const { c, g } = triMakeCanvas(size, size, d);
  const rnd = triRng(1337 + Math.round(size));

  const base = g.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, '#060818');
  base.addColorStop(0.5, '#0b1033');
  base.addColorStop(1, '#170b2a');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // nebuloase difuze
  g.globalCompositeOperation = 'lighter';
  const clouds = [
    [0.18, 0.22, 0.55, '120, 60, 200', 0.16],
    [0.82, 0.78, 0.6, '200, 60, 140', 0.14],
    [0.75, 0.2, 0.4, '40, 120, 220', 0.12],
    [0.3, 0.85, 0.45, '60, 40, 160', 0.12],
  ];
  clouds.forEach(([x, y, r, col, a]) => {
    const gr = g.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size);
    gr.addColorStop(0, `rgba(${col}, ${a})`);
    gr.addColorStop(1, `rgba(${col}, 0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  });

  // Calea Lactee: o bandă diagonală de lumină și praf de stele
  g.save();
  g.translate(size / 2, size / 2);
  g.rotate(-0.62);
  g.scale(1, 0.22);
  const band = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.8);
  band.addColorStop(0, 'rgba(255, 236, 210, 0.22)');
  band.addColorStop(0.35, 'rgba(190, 170, 255, 0.12)');
  band.addColorStop(1, 'rgba(120, 100, 200, 0)');
  g.fillStyle = band;
  g.fillRect(-size, -size * 4, size * 2, size * 8);
  g.restore();

  g.globalCompositeOperation = 'source-over';
  const bandStars = Math.round(size * 4);
  for (let i = 0; i < bandStars; i++) {
    const t = rnd() * 2 - 1;
    const off = (rnd() + rnd() + rnd() - 1.5) * size * 0.11; // concentrate spre mijlocul benzii
    const ang = -0.62;
    const x = size / 2 + Math.cos(ang) * t * size * 0.8 - Math.sin(ang) * off;
    const y = size / 2 + Math.sin(ang) * t * size * 0.8 + Math.cos(ang) * off;
    g.fillStyle = `rgba(255, ${235 + rnd() * 20}, ${215 + rnd() * 40}, ${rnd() * 0.5 + 0.12})`;
    g.fillRect(x, y, rnd() < 0.85 ? 0.7 : 1.2, rnd() < 0.85 ? 0.7 : 1.2);
  }

  // praf întunecat în mijlocul benzii (ca la Calea Lactee reală)
  g.save();
  g.translate(size / 2, size / 2);
  g.rotate(-0.62);
  g.scale(1, 0.05);
  const dust = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.7);
  dust.addColorStop(0, 'rgba(10, 6, 25, 0.45)');
  dust.addColorStop(1, 'rgba(10, 6, 25, 0)');
  g.fillStyle = dust;
  g.fillRect(-size, -size * 12, size * 2, size * 24);
  g.restore();

  // stele de fundal, în nuanțe reale (albastru-alb, alb, gălbui)
  const tints = ['200, 215, 255', '255, 255, 255', '255, 240, 215', '255, 220, 190'];
  for (let i = 0; i < Math.round(size * 1.1); i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = rnd() < 0.92 ? rnd() * 0.6 + 0.3 : rnd() * 0.8 + 0.9;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = `rgba(${tints[Math.floor(rnd() * tints.length)]}, ${rnd() * 0.6 + 0.25})`;
    g.fill();
  }

  // câteva stele colorate, îndepărtate (mici, fără raze, ca să nu fie
  // confundate cu stelele pe care se joacă)
  const farTints = ['180, 200, 255', '255, 210, 170', '200, 180, 255'];
  for (let i = 0; i < 7; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 2 + rnd() * 2;
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 2);
    gr.addColorStop(0, `rgba(${farTints[i % farTints.length]}, 0.45)`);
    gr.addColorStop(1, `rgba(${farTints[i % farTints.length]}, 0)`);
    g.fillStyle = gr;
    g.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
  }

  // vignetă: marginile mai întunecate, ca într-o lunetă
  const vig = g.createRadialGradient(size / 2, size / 2, size * 0.35, size / 2, size / 2, size * 0.75);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  g.fillStyle = vig;
  g.fillRect(0, 0, size, size);

  c._size = size;
  c._dpr = dpr;
  return c;
}

// ---------- stelele (punctele jocului) ----------
// imagini pregătite o dată; desenarea unei stele e un simplu drawImage
const triStarSprites = new Map();

function triStarSprite(kind, dpr) {
  const key = `${kind}|${dpr}`;
  if (triStarSprites.has(key)) return triStarSprites.get(key);
  const S = 44;
  const { c, g } = triMakeCanvas(S, S, dpr);
  const m = S / 2;
  const core = kind === 'selected' ? '255, 214, 110' : kind === 'warm' ? '255, 236, 205' : '215, 230, 255';

  const halo = g.createRadialGradient(m, m, 0, m, m, m);
  halo.addColorStop(0, `rgba(${core}, 0.75)`);
  halo.addColorStop(0.18, `rgba(${core}, 0.35)`);
  halo.addColorStop(0.5, `rgba(${core}, 0.08)`);
  halo.addColorStop(1, `rgba(${core}, 0)`);
  g.fillStyle = halo;
  g.fillRect(0, 0, S, S);

  // razele de difracție (cruce subțire, ca la stelele din telescop)
  const spike = (dx, dy, len, width, alpha) => {
    const gr = g.createLinearGradient(m - dx * len, m - dy * len, m + dx * len, m + dy * len);
    gr.addColorStop(0, `rgba(${core}, 0)`);
    gr.addColorStop(0.5, `rgba(255, 255, 255, ${alpha})`);
    gr.addColorStop(1, `rgba(${core}, 0)`);
    g.strokeStyle = gr;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(m - dx * len, m - dy * len);
    g.lineTo(m + dx * len, m + dy * len);
    g.stroke();
  };
  spike(1, 0, m * 0.95, 1.1, 0.85);
  spike(0, 1, m * 0.95, 1.1, 0.85);
  spike(0.707, 0.707, m * 0.45, 0.7, 0.4);
  spike(0.707, -0.707, m * 0.45, 0.7, 0.4);

  g.beginPath();
  g.arc(m, m, kind === 'selected' ? 3.4 : 2.7, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();

  c._css = S;
  triStarSprites.set(key, c);
  return c;
}

// ---------- „cosmosul” din triunghiuri ----------
// pentru fiecare culoare de jucător: o textură cu nebuloasă, praf de stele și
// o mică Cale Lactee, din care fiecare triunghi „decupează” o bucată
const triNebulae = new Map();

function triNebula(color, size, dpr) {
  const key = `${color}|${size}|${dpr}`;
  if (triNebulae.has(key)) return triNebulae.get(key);
  const d = Math.min(dpr, 1.5);
  const { c, g } = triMakeCanvas(size, size, d);
  const rnd = triRng(color.split(',').reduce((a, v) => a * 31 + Number(v), 7) + size);

  // fondul în culoarea jucătorului: destul de plin cât să se vadă clar a cui e triunghiul
  g.fillStyle = `rgba(${color}, 0.34)`;
  g.fillRect(0, 0, size, size);

  g.globalCompositeOperation = 'lighter';
  const accents = [color, color, '255, 140, 200', '120, 170, 255', '255, 230, 200'];
  for (let i = 0; i < 26; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = size * (0.05 + rnd() * 0.16);
    const col = accents[Math.floor(rnd() * accents.length)];
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col}, ${0.3 + rnd() * 0.2})`);
    gr.addColorStop(1, `rgba(${col}, 0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // benzi de „cale lactee” în textură
  for (let k = 0; k < 3; k++) {
    g.save();
    g.translate(rnd() * size, rnd() * size);
    g.rotate(rnd() * Math.PI);
    g.scale(1, 0.18);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.3);
    gr.addColorStop(0, 'rgba(255, 245, 230, 0.28)');
    gr.addColorStop(1, 'rgba(255, 245, 230, 0)');
    g.fillStyle = gr;
    g.fillRect(-size * 0.3, -size * 1.7, size * 0.6, size * 3.4);
    g.restore();
  }

  g.globalCompositeOperation = 'source-over';
  // stelele: mai luminoase și puțin mai mari, ca să se vadă și peste culoarea plină
  for (let i = 0; i < size * 1.6; i++) {
    g.fillStyle = `rgba(255, 255, 255, ${rnd() * 0.5 + 0.5})`;
    const r = rnd() < 0.85 ? 1 : 1.8;
    g.fillRect(rnd() * size, rnd() * size, r, r);
  }
  // câteva stele mai mari, cu o strălucire mică în jur
  for (let i = 0; i < size * 0.06; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 3 + rnd() * 3;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gr.addColorStop(0.3, 'rgba(255, 255, 255, 0.5)');
    gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  triNebulae.set(key, c);
  return c;
}

// o galaxie spirală (se rotește în centrul triunghiului când se formează)
const triGalaxies = new Map();

function triGalaxy(color, dpr) {
  const key = `${color}|${dpr}`;
  if (triGalaxies.has(key)) return triGalaxies.get(key);
  const S = 120;
  const { c, g } = triMakeCanvas(S, S, Math.min(dpr, 2));
  const m = S / 2;
  const rnd = triRng(99 + color.length);

  const core = g.createRadialGradient(m, m, 0, m, m, m * 0.5);
  core.addColorStop(0, 'rgba(255, 250, 235, 0.95)');
  core.addColorStop(0.25, `rgba(${color}, 0.55)`);
  core.addColorStop(1, `rgba(${color}, 0)`);
  g.fillStyle = core;
  g.fillRect(0, 0, S, S);

  // brațe spirale: puncte pe o spirală logaritmică, cu împrăștiere
  for (let arm = 0; arm < 3; arm++) {
    for (let i = 0; i < 170; i++) {
      const t = i / 170;
      const ang = t * Math.PI * 3.2 + (arm * Math.PI * 2) / 3;
      const rad = 4 + t * m * 0.92;
      const jit = (rnd() - 0.5) * (3 + t * 10);
      const x = m + Math.cos(ang) * rad + Math.cos(ang + 1.57) * jit;
      const y = m + Math.sin(ang) * rad + Math.sin(ang + 1.57) * jit;
      const a = (1 - t) * 0.8 + 0.1;
      g.fillStyle = rnd() < 0.35 ? `rgba(255, 255, 255, ${a})` : `rgba(${color}, ${a})`;
      const r = rnd() < 0.85 ? 0.9 : 1.6;
      g.fillRect(x, y, r, r);
    }
  }

  c._css = S;
  triGalaxies.set(key, c);
  return c;
}

function triPath(ctx, pts, w, h) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x * w, pts[0].y * h);
  ctx.lineTo(pts[1].x * w, pts[1].y * h);
  ctx.lineTo(pts[2].x * w, pts[2].y * h);
  ctx.closePath();
}

// triunghi gata format: bucata lui de cosmos + contur luminos
function triDrawFinishedTriangle(ctx, t, pts, w, h, dpr) {
  const color = triPlayerColor(t.ownerName, t.owner === 'you');
  ctx.save();
  triPath(ctx, pts, w, h);
  ctx.clip();
  ctx.drawImage(triNebula(color, w, dpr), 0, 0, w, h);
  ctx.restore();

  ctx.save();
  triPath(ctx, pts, w, h);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(${color}, 0.45)`;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = `rgba(${color}, 0.95)`;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

// triunghi în formare: nebuloasa apare rotindu-se spre interior, iar în centru
// se naște o galaxie spirală care apoi se stinge
function triDrawFormingTriangle(ctx, t, pts, w, h, dpr, prog) {
  const color = triPlayerColor(t.ownerName, t.owner === 'you');
  const cx = ((pts[0].x + pts[1].x + pts[2].x) / 3) * w;
  const cy = ((pts[0].y + pts[1].y + pts[2].y) / 3) * h;
  const k = triEase(prog);

  ctx.save();
  triPath(ctx, pts, w, h);
  ctx.clip();
  ctx.globalAlpha = Math.min(1, prog * 1.6);
  ctx.translate(cx, cy);
  ctx.rotate((1 - k) * 1.4);
  const sc = 0.35 + 0.65 * k;
  ctx.scale(sc, sc);
  ctx.translate(-cx, -cy);
  ctx.drawImage(triNebula(color, w, dpr), 0, 0, w, h);
  ctx.restore();

  // galaxia din centru
  const gal = triGalaxy(color, dpr);
  const fade = prog < 0.25 ? prog / 0.25 : prog > 0.7 ? Math.max(0, 1 - (prog - 0.7) / 0.3) : 1;
  const span = Math.max(
    Math.hypot(pts[0].x * w - cx, pts[0].y * h - cy),
    Math.hypot(pts[1].x * w - cx, pts[1].y * h - cy),
    Math.hypot(pts[2].x * w - cx, pts[2].y * h - cy)
  );
  const gs = (span * 1.1 * (0.3 + 0.9 * k)) / (gal._css / 2);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(cx, cy);
  ctx.rotate(-prog * 2.6);
  ctx.scale(gs, gs);
  ctx.drawImage(gal, -gal._css / 2, -gal._css / 2, gal._css, gal._css);
  ctx.restore();

  // conturul se aprinde
  ctx.save();
  triPath(ctx, pts, w, h);
  ctx.lineJoin = 'round';
  const glow = Math.sin(Math.min(prog, 1) * Math.PI);
  ctx.strokeStyle = `rgba(${color}, ${0.35 + glow * 0.5})`;
  ctx.lineWidth = 4 + glow * 6;
  ctx.stroke();
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 + glow * 0.4})`;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

function triDrawLine(ctx, x1, y1, x2, y2, color, active) {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  // Liniile sunt albe la amândoi (a cui e se vede din culoarea triunghiului
  // format); doar mai groase și cu un halou, ca să se vadă bine pe cerul întunecat.
  // `color` rămâne doar pentru cometa liniei care se desenează acum.
  ctx.strokeStyle = `rgba(225, 235, 255, ${active ? 0.4 : 0.22})`;
  ctx.lineWidth = active ? 10 : 7.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = 'rgba(245, 248, 255, 0.97)';
  ctx.lineWidth = 2.8;
  ctx.stroke();
}

// ---------- stratul static ----------
// cerul + triunghiurile gata + liniile gata se desenează într-un strat separat,
// refăcut doar când se schimbă tabla. Fiecare cadru de animație doar îl copiază.
let triStatic = { canvas: null, key: '' };

function triRenderStatic(state, w, h, dpr) {
  const lines = (state.lines || []).filter((l) => !triAnim.lines.has(triEdgeKey(l.a, l.b)));
  const tris = (state.triangles || []).filter((t) => !triAnim.tris.has(triTriKey(t)));
  const key = [
    w, dpr,
    state.points.map((p) => `${p.x},${p.y}`).join(';'),
    lines.map((l) => triEdgeKey(l.a, l.b) + triLineColor(l, state)).join('|'),
    tris.map((t) => triTriKey(t) + t.ownerName).join('|'),
  ].join('#');
  if (triStatic.key === key && triStatic.canvas) return triStatic.canvas;

  if (!triSky || triSky._size !== w || triSky._dpr !== dpr) triSky = triBuildSky(w, dpr);
  const { c, g } = triMakeCanvas(w, h, dpr);
  g.drawImage(triSky, 0, 0, w, h);
  const P = (i) => state.points[i];
  tris.forEach((t) => {
    const pts = [P(t.a), P(t.b), P(t.c)];
    if (!pts.some((p) => !p)) triDrawFinishedTriangle(g, t, pts, w, h, dpr);
  });
  lines.forEach((l) => {
    const p1 = P(l.a);
    const p2 = P(l.b);
    if (!p1 || !p2) return;
    triDrawLine(g, p1.x * w, p1.y * h, p2.x * w, p2.y * h, triLineColor(l, state), false);
  });
  triStatic = { canvas: c, key };
  return c;
}

function triRequestDraw() {
  if (triAnim.raf) return;
  triAnim.raf = requestAnimationFrame((now) => {
    triAnim.raf = 0;
    const canvas = document.getElementById('triangles-canvas');
    if (!canvas) return;
    drawTrianglesBoard(trianglesLastState, canvas.getContext('2d'), canvas, now);
    const busy = triAnim.lines.size || triAnim.tris.size || trianglesPendingClicks.length;
    if (busy && !document.hidden) triRequestDraw();
  });
}

function drawTrianglesBoard(state, ctxParam, canvasParam, nowParam) {
  const canvas = canvasParam || document.getElementById('triangles-canvas');
  if (!canvas) return;
  const ctx = ctxParam || canvas.getContext('2d');
  if (!ctx) return;
  const now = nowParam || performance.now();

  const dpr = canvas._dpr || 1;
  const w = canvas._cssSize || canvas.width;
  const h = canvas._cssSize || canvas.height;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // după impactul asteroidului, liniile și triunghiurile s-au spart: rămân doar stelele
  if (state && state.points && triAnim.shattered) state = Object.assign({}, state, { lines: [], triangles: [] });

  if (!state || !state.points) {
    if (!triSky || triSky._size !== w || triSky._dpr !== dpr) triSky = triBuildSky(w, dpr);
    ctx.drawImage(triSky, 0, 0, w, h);
    return;
  }
  const P = (i) => state.points[i];

  // animațiile care s-au terminat trec în stratul static
  triAnim.lines.forEach((an, key) => { if (now - an.start >= TRI_LINE_MS) triAnim.lines.delete(key); });
  triAnim.tris.forEach((an, key) => { if (now - an.start >= TRI_TRI_MS) triAnim.tris.delete(key); });

  ctx.drawImage(triRenderStatic(state, w, h, dpr), 0, 0, w, h);

  // triunghiuri în formare
  (state.triangles || []).forEach((t) => {
    const an = triAnim.tris.get(triTriKey(t));
    if (!an) return;
    const pts = [P(t.a), P(t.b), P(t.c)];
    if (pts.some((p) => !p)) return;
    const prog = (now - an.start) / TRI_TRI_MS;
    if (prog < 0) {
      // încă nu a început (așteaptă să se termine linia): doar conturul
      return;
    }
    triDrawFormingTriangle(ctx, t, pts, w, h, dpr, prog);
  });

  // linii care se desenează acum, cu o cometă în vârf
  (state.lines || []).forEach((l) => {
    const key = triEdgeKey(l.a, l.b);
    const an = triAnim.lines.get(key);
    if (!an) return;
    const p1 = P(l.a);
    const p2 = P(l.b);
    if (!p1 || !p2) return;
    const color = triLineColor(l, state);
    const prog = triEase((now - an.start) / TRI_LINE_MS);
    const x1 = p1.x * w;
    const y1 = p1.y * h;
    const x2 = x1 + (p2.x * w - x1) * prog;
    const y2 = y1 + (p2.y * h - y1) * prog;
    triDrawLine(ctx, x1, y1, x2, y2, color, true);
    const comet = ctx.createRadialGradient(x2, y2, 0, x2, y2, 9);
    comet.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    comet.addColorStop(0.4, `rgba(${color}, 0.6)`);
    comet.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = comet;
    ctx.fillRect(x2 - 9, y2 - 9, 18, 18);
  });

  // stelele jocului (deasupra a tot)
  const pulse = (Math.sin(now / 170) + 1) / 2;
  state.points.forEach((p, index) => {
    const x = p.x * w;
    const y = p.y * h;
    const selected = trianglesPendingClicks.includes(index);
    const sprite = triStarSprite(selected ? 'selected' : index % 3 === 0 ? 'warm' : 'cool', dpr);
    const sz = sprite._css * (selected ? 1.25 + pulse * 0.2 : 0.82);
    ctx.drawImage(sprite, x - sz / 2, y - sz / 2, sz, sz);
    if (selected) {
      ctx.beginPath();
      ctx.arc(x, y, 12 + pulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 214, 110, ${0.8 - pulse * 0.5})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  });
}

// Compară starea nouă cu cea veche: ce linii și triunghiuri au apărut acum
function triDetectChanges(prev, state) {
  if (!prev || !state || !state.points || !prev.points) return;
  const samePoints =
    prev.points.length === state.points.length &&
    prev.points.every((p, i) => p.x === state.points[i].x && p.y === state.points[i].y);
  if (!samePoints) {
    // joc nou: uităm culorile liniilor vechi
    triAnim.lines.clear();
    triAnim.tris.clear();
    triAnim.lineColors.clear();
    return;
  }

  const now = performance.now();
  // linia nouă a fost trasă de cel care era la rând în starea anterioară
  const drawerIsYou = !!prev.yourTurn;
  const drawerName = drawerIsYou ? state.youName : state.opponentName;
  const color = triPlayerColor(drawerName, drawerIsYou);

  const oldLines = new Set((prev.lines || []).map((l) => triEdgeKey(l.a, l.b)));
  let liniiNoi = 0;
  (state.lines || []).forEach((l) => {
    const key = triEdgeKey(l.a, l.b);
    if (oldLines.has(key)) return;
    liniiNoi++;
    triAnim.lineColors.set(key, color);
    triAnim.lines.set(key, { start: now });
  });

  const oldTris = new Set((prev.triangles || []).map(triTriKey));
  const fresh = (state.triangles || []).filter((t) => !oldTris.has(triTriKey(t)));
  if (window.Sunet) {
    if (liniiNoi) Sunet.play('linie');
    if (fresh.length) Sunet.play('triunghi', (TRI_LINE_MS * 0.6) / 1000);
  }
  fresh.forEach((t) => triAnim.tris.set(triTriKey(t), { start: now + TRI_LINE_MS * 0.6 }));

  // efecte peste pagină: scântei și „+1” în mijlocul triunghiului nou
  if (fresh.length && window.CardFX && CardFX.canAnimate()) {
    const canvas = document.getElementById('triangles-canvas');
    const r = canvas ? canvas.getBoundingClientRect() : null;
    if (r) {
      setTimeout(() => {
        fresh.forEach((t, i) => {
          const pts = [state.points[t.a], state.points[t.b], state.points[t.c]];
          if (pts.some((p) => !p)) return;
          const cx = r.left + ((pts[0].x + pts[1].x + pts[2].x) / 3) * r.width;
          const cy = r.top + ((pts[0].y + pts[1].y + pts[2].y) / 3) * r.height;
          const spot = { left: cx - 5, top: cy - 5, width: 10, height: 10 };
          const c = triPlayerColor(t.ownerName, t.owner === 'you');
          CardFX.burst(spot, { emojis: ['✨', '⭐', '🌟', '💫'], count: 8, spread: 60, gravity: 10 });
          CardFX.burst(spot, { colors: [`rgb(${c})`, '#ffffff', '#cfe0ff'], count: 10, spread: 45, gravity: 0 });
          CardFX.floatText(spot, fresh.length > 1 ? `+${fresh.length}` : '+1', {
            color: `rgb(${c})`,
            size: '1.6rem',
            delay: i * 60,
          });
        });
      }, TRI_LINE_MS * 0.6);
    }
  }
}

let triBonusTurn = false;

function applyTrianglesState(state) {
  if (!state) return;

  const prevState = trianglesLastState;
  trianglesLastState = state;
  // joc nou (după „Joc nou”): tabla se reface
  if (state.status !== 'finished' && triAnim.shattered) {
    triAnim.shattered = false;
    triStatic = { canvas: null, key: '' };
  }
  triDetectChanges(prevState, state);

  const statusEl = document.getElementById('triangles-status-text');
  const turnIndicator = document.getElementById('triangles-turn-indicator');
  const oppNameEl = document.getElementById('triangles-opponent-name');
  const youNameEl = document.getElementById('triangles-you-name');
  const yourScoreEl = document.getElementById('triangles-your-score');
  const oppScoreEl = document.getElementById('triangles-opponent-score');
  const remainingMovesEl = document.getElementById('triangles-remaining-moves');
  const overSection = document.getElementById('triangles-over-section');
  const overRoom = document.getElementById('triangles-over-room');
  const endGameButton = document.getElementById('triangles-end-game-button');

  if (oppNameEl) oppNameEl.textContent = state.opponentName || 'Asteptam adversarul';
  if (youNameEl && state.youName) youNameEl.textContent = state.youName;

  if (statusEl) {
    if (state.status === 'waiting') {
      statusEl.textContent = state.opponentLeftName
        ? `I-am trimis o invitație lui ${state.opponentLeftName}. Așteptăm să intre 💌`
        : 'Așteptăm să intre și celălalt în joc 💌';
    } else if (state.status === 'active') statusEl.textContent = '';
    else if (state.status === 'finished') {
      statusEl.textContent = state.opponentLeftName ? `${state.opponentLeftName} a ieșit din joc.` : 'Joc terminat.';
    }
  }

  if (turnIndicator) turnIndicator.textContent = '';

  // câte linii mai are de tras jucătorul la rând: o bulină lângă numele lui.
  // Apare când și-a câștigat linii în plus făcând triunghiuri (rândul rămâne la el).
  if (state.status !== 'active' || !prevState || prevState.yourTurn !== state.yourTurn) triBonusTurn = false;
  if (
    state.status === 'active' && prevState && prevState.yourTurn === state.yourTurn &&
    (state.triangles || []).length > (prevState.triangles || []).length
  ) triBonusTurn = true;
  const hasBonus = state.status === 'active' && typeof state.linesRemaining === 'number' &&
    state.linesRemaining >= 1 && (triBonusTurn || state.linesRemaining > 1);
  [['triangles-you-bonus', !!state.yourTurn], ['triangles-opponent-bonus', !state.yourTurn]].forEach(([id, isTurn]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const show = hasBonus && isTurn;
    const text = show ? `×${state.linesRemaining}` : '';
    if (show && el.textContent !== text && window.CardFX) CardFX.bump(el, 1.35);
    el.textContent = text;
    el.title = show ? `Mai are ${state.linesRemaining} linii de tras` : '';
    el.hidden = !show;
    // bulina ia locul rombului colorat din fața numelui
    const label = el.closest('.player-label');
    if (label) label.classList.toggle('tri-has-bonus', show);
  });

  if (yourScoreEl) {
    const v = String(state.yourScore || 0);
    if (yourScoreEl.textContent !== v && prevState && window.CardFX) CardFX.bump(yourScoreEl, 1.5);
    yourScoreEl.textContent = v;
  }
  if (oppScoreEl) {
    const v = String(state.opponentScore || 0);
    if (oppScoreEl.textContent !== v && prevState && window.CardFX) CardFX.bump(oppScoreEl, 1.5);
    oppScoreEl.textContent = v;
  }

  // fiecare jucător are culoarea lui (aceeași ca triunghiurile)
  const youLabel = yourScoreEl ? yourScoreEl.closest('.player-label') : null;
  const oppLabel = oppScoreEl ? oppScoreEl.closest('.player-label') : null;
  if (youLabel) youLabel.style.setProperty('--tri-color', triPlayerColor(state.youName, true));
  if (oppLabel) oppLabel.style.setProperty('--tri-color', triPlayerColor(state.opponentName, false));
  if (youLabel) youLabel.classList.toggle('tri-active', state.status === 'active' && !!state.yourTurn);
  if (oppLabel) oppLabel.classList.toggle('tri-active', state.status === 'active' && !state.yourTurn);

  // Actualizăm modul din starea serverului (sursa de adevăr)
  if (state.mode) {
    trianglesMode = state.mode;
    const modeLabelEl = document.getElementById('triangles-mode-label');
    if (modeLabelEl) {
      const modeNames = { easy: 'Ușor', medium: 'Mediu', hard: 'Greu' };
      modeLabelEl.textContent = modeNames[state.mode] || 'Ușor';
    }
  }

  if (remainingMovesEl && typeof state.remainingMoves === 'number') {
    remainingMovesEl.textContent = String(state.remainingMoves);
  }

  if (overSection && state.status !== 'finished') {
    overSection.style.display = 'none';
  }

  // celălalt a ieșit: arătăm „Joacă din nou” (îi trimite o invitație) și „Acasă”
  if (overSection && state.status === 'finished' && state.opponentLeftName) {
    overSection.style.display = 'block';
    const overText = document.getElementById('triangles-over-text');
    if (overText) {
      overText.textContent = `${state.opponentLeftName} a ieșit din joc. Apasă „Joacă din nou” și îi trimitem o invitație.`;
    }
  }

  if (endGameButton) {
    endGameButton.disabled = state.status !== 'active';
  }

  if (overRoom && trianglesRoomCode) {
    overRoom.textContent = '';
  }

  // desenăm prin bucla de animație (liniile/triunghiurile noi apar animat)
  triRequestDraw();
}

// Spargerea tablei: fiecare triunghi crapă în cioburi (bucăți decupate din
// imaginea tablei), care sar din locul impactului și cad. Ciobul e un mic canvas
// desenat o singură dată; mișcarea e doar transform/opacity (GPU).
function triShatterBoard(impactX, impactY) {
  const canvas = document.getElementById('triangles-canvas');
  const state = trianglesLastState;
  if (!canvas || !state || !state.points || triAnim.shattered) return;
  const w = canvas._cssSize || canvas.clientWidth;
  const h = w;
  const dpr = canvas._dpr || 1;
  const P = (i) => state.points[i];
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const jit = () => 0.35 + Math.random() * 0.3;

  // poligoanele cioburilor, în pixeli CSS ai tablei
  const shards = [];
  const tris = state.triangles || [];
  const perTri = tris.length > 40 ? 3 : 4;
  const inTri = new Set();
  tris.forEach((t) => {
    const p = [P(t.a), P(t.b), P(t.c)];
    if (p.some((q) => !q)) return;
    [[t.a, t.b], [t.b, t.c], [t.a, t.c]].forEach(([a, b]) => inTri.add(triEdgeKey(a, b)));
    const [A, B, C] = p.map((q) => ({ x: q.x * w, y: q.y * h }));
    if (perTri === 4) {
      const ab = lerp(A, B, jit());
      const bc = lerp(B, C, jit());
      const ca = lerp(C, A, jit());
      shards.push([A, ab, ca], [ab, B, bc], [ca, bc, C], [ab, bc, ca]);
    } else {
      const g = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
      shards.push([A, B, g], [B, C, g], [C, A, g]);
    }
  });
  // liniile care nu fac parte din niciun triunghi se rup în două bucăți
  (state.lines || []).forEach((l) => {
    if (inTri.has(triEdgeKey(l.a, l.b)) || shards.length > 220) return;
    const p1 = P(l.a);
    const p2 = P(l.b);
    if (!p1 || !p2) return;
    const A = { x: p1.x * w, y: p1.y * h };
    const B = { x: p2.x * w, y: p2.y * h };
    const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const nx = (-(B.y - A.y) / len) * 5;
    const ny = ((B.x - A.x) / len) * 5;
    const M = lerp(A, B, jit());
    const quad = (a, b) => [
      { x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny },
    ];
    const q1 = quad(A, M);
    const q2 = quad(M, B);
    q1.isLine = q2.isLine = true;
    shards.push(q1, q2);
  });

  triAnim.shattered = true;
  if (!shards.length || !window.CardFX || !CardFX.canAnimate()) {
    triRequestDraw();
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const ox = rect.left + canvas.clientLeft;
  const oy = rect.top + canvas.clientTop;
  const scale = rect.width ? (rect.width - canvas.clientLeft * 2) / w : 1;
  // impactul vine în pixeli ecran ai stratului de deasupra; îl trecem în coordonatele tablei
  impactX /= scale;
  impactY /= scale;
  const layer = document.createElement('div');
  layer.className = 'tri-shards';
  let longest = 0;

  shards.forEach((poly) => {
    const xs = poly.map((q) => q.x);
    const ys = poly.map((q) => q.y);
    const x0 = Math.floor(Math.min(...xs)) - 1;
    const y0 = Math.floor(Math.min(...ys)) - 1;
    const bw = Math.ceil(Math.max(...xs)) + 1 - x0;
    const bh = Math.ceil(Math.max(...ys)) + 1 - y0;
    if (bw < 2 || bh < 2) return;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bw * dpr));
    c.height = Math.max(1, Math.round(bh * dpr));
    c.className = 'tri-shard';
    c.style.left = `${ox + x0 * scale}px`;
    c.style.top = `${oy + y0 * scale}px`;
    c.style.width = `${bw * scale}px`;
    c.style.height = `${bh * scale}px`;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
    g.beginPath();
    poly.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.closePath();
    g.save();
    g.clip();
    g.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, w, h);
    g.restore();
    // marginea crăpăturii, ca o muchie de sticlă (doar la cioburile de triunghi)
    if (!poly.isLine) {
      g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      g.lineWidth = 0.8;
      g.stroke();
    }
    layer.appendChild(c);

    // fizica: ciobul sare dinspre impact, apoi cade cu gravitație
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const cy = ys.reduce((a, b) => a + b, 0) / ys.length;
    const dx = cx - impactX;
    const dy = cy - impactY;
    const dist = Math.hypot(dx, dy) || 1;
    const push = (90 + Math.random() * 120) * Math.max(0.35, 1 - dist / (w * 1.1));
    const vx = (dx / dist) * push + (Math.random() - 0.5) * 40;
    const vy = (dy / dist) * push - 60 - Math.random() * 60;
    const grav = 700 + Math.random() * 300;
    const spin = (Math.random() - 0.5) * 540;
    const T = 1.5 + Math.random() * 0.6;
    const delay = 60 + dist * 1.1;
    const frames = [];
    for (let k = 0; k <= 8; k++) {
      const t = (k / 8) * T;
      const x = vx * t * scale;
      const y = (vy * t + 0.5 * grav * t * t) * scale;
      frames.push({
        transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(spin * (k / 8)).toFixed(1)}deg) scale(${(1 - 0.25 * (k / 8)).toFixed(3)})`,
        opacity: k < 5 ? 1 : Math.max(0, 1 - (k - 4) / 4),
      });
    }
    c.animate(frames, { duration: T * 1000, delay, easing: 'linear', fill: 'both' });
    longest = Math.max(longest, T * 1000 + delay);
  });

  document.body.appendChild(layer);
  // tabla rămâne doar cu stelele, sub cioburi
  triRequestDraw();
  setTimeout(() => layer.remove(), longest + 100);
}

// Finalul jocului: un asteroid cade pe cer.
// E un singur element DOM animat cu transform (GPU), urmat de impact.
function triLaunchAsteroid(onImpact) {
  const overlay = document.querySelector('.tri-sky-overlay');
  const sky = document.querySelector('.tri-sky');
  if (!overlay || !sky || !window.CardFX || !CardFX.canAnimate()) {
    if (onImpact) onImpact();
    return;
  }
  const w = overlay.clientWidth;
  const h = overlay.clientHeight;
  const fromLeft = Math.random() < 0.5;
  const sx = fromLeft ? -60 - Math.random() * 40 : w + 60 + Math.random() * 40;
  const sy = -50 - Math.random() * 40;
  const ex = w * (0.35 + Math.random() * 0.3);
  const ey = h * (0.5 + Math.random() * 0.2);
  const angle = (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI;

  const ast = document.createElement('div');
  ast.className = 'tri-asteroid';
  ast.innerHTML = '<span class="tri-asteroid-trail"></span><span class="tri-asteroid-glow"></span><span class="tri-asteroid-rock"></span>';
  overlay.appendChild(ast);
  // punctul de referință = centrul rocii (106px, 16px în element)
  const at = (x, y, s) => `translate(${x - 106}px, ${y - 16}px) rotate(${angle}deg) scale(${s})`;
  if (window.Sunet) Sunet.play('asteroid');
  const flight = ast.animate(
    [
      { transform: at(sx, sy, 0.35), opacity: 0 },
      { transform: at(sx + (ex - sx) * 0.15, sy + (ey - sy) * 0.15, 0.5), opacity: 1, offset: 0.15 },
      { transform: at(ex, ey, 1.15), opacity: 1 },
    ],
    { duration: 1500, easing: 'cubic-bezier(0.55, 0, 0.9, 0.6)', fill: 'forwards' }
  );
  const rock = ast.querySelector('.tri-asteroid-rock');
  if (rock) rock.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-540deg)' }], { duration: 1500, easing: 'linear' });

  flight.onfinish = () => {
    ast.remove();
    // strălucirea craterului, care se stinge încet
    const crater = document.createElement('div');
    crater.className = 'tri-impact';
    crater.style.left = `${ex}px`;
    crater.style.top = `${ey}px`;
    overlay.appendChild(crater);
    crater
      .animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 1 },
          { transform: 'translate(-50%, -50%) scale(1.4)', opacity: 0.9, offset: 0.25 },
          { transform: 'translate(-50%, -50%) scale(2.2)', opacity: 0 },
        ],
        { duration: 1800, easing: 'ease-out', fill: 'forwards' }
      )
      .onfinish = () => crater.remove();

    const or = overlay.getBoundingClientRect();
    const spot = { left: or.left + ex - 6, top: or.top + ey - 6, width: 12, height: 12 };
    if (window.Sunet) {
      Sunet.play('impact');
      Sunet.play('sticla', 0.08);
    }
    CardFX.flash('rgba(255, 140, 60, 1)', 0.4);
    CardFX.ring(spot, '#ffb36b', 170);
    setTimeout(() => CardFX.ring(spot, '#ffe2b0', 260), 120);
    CardFX.burst(spot, { colors: ['#ff7b29', '#ffb703', '#ffe08a', '#ffffff', '#c0562b'], count: 36, spread: 150, gravity: 120 });
    CardFX.burst(spot, { emojis: ['💥', '🔥', '🪨', '✨'], count: 12, spread: 120, gravity: 90 });
    CardFX.shake(sky, 9);
    triShatterBoard(ex, ey);
    if (onImpact) setTimeout(onImpact, 1100);
  };
}

function handleTrianglesGameOver(msg) {
  if (!msg) return;

  const celebrateWin = () => {
    if (msg.winner === 'you' && window.CardFX) CardFX.celebrate('Ai câștigat! 🏆');
    else if (msg.winner === 'opponent' && window.Sunet) Sunet.play('infrangere');
  };
  // Asteroidul cade la orice final: când nu mai sunt linii de tras sau când
  // cineva apasă „Joc terminat”. Dacă jocul s-a terminat cu o mutare, lăsăm
  // întâi ultima linie / ultimul triunghi să se deseneze.
  const delay = msg.reason === 'no_moves' ? TRI_LINE_MS + 700 : 250;
  setTimeout(() => triLaunchAsteroid(celebrateWin), delay);

  if (typeof recordWin === 'function') {
    if (msg.winner === 'you') {
      recordWin('triangles');
    }
  }

  const statusEl = document.getElementById('triangles-status-text');
  const overSection = document.getElementById('triangles-over-section');
  const overText = document.getElementById('triangles-over-text');
  const overRoom = document.getElementById('triangles-over-room');

  if (statusEl) {
    if (msg.winner === 'you') statusEl.textContent = `${trianglesPlayerName} a castigat jocul!`;
    else if (msg.winner === 'opponent') statusEl.textContent = `${msg.opponentName || 'Adversarul'} a castigat jocul. ${trianglesPlayerName}, ai pierdut.`;
    else statusEl.textContent = 'Joc terminat. Este remiza.';
  }

  if (overSection && overText) {
    overSection.style.display = 'block';
    if (msg.winner === 'you') overText.textContent = `${trianglesPlayerName} a castigat jocul!`;
    else if (msg.winner === 'opponent')
      overText.textContent = `${msg.opponentName || 'Adversarul'} a castigat jocul. ${trianglesPlayerName}, ai pierdut.`;
    else overText.textContent = 'Remiza! Ati format acelasi numar de triunghiuri.';
    if (overRoom && trianglesRoomCode) {
      overRoom.textContent = '';
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'triangles-lobby') {
    initTrianglesLobby();
  } else if (page === 'triangles-game') {
    initTrianglesGame();
  }
});

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = trianglesSocket;
  trianglesSocket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = trianglesConnectWebSocket();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
