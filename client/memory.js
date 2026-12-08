'use strict';

// Memory Game client – foloseste acelasi server WebSocket

let memorySocket = null;
let memoryRoomCode = null;
let memoryPlayerName = null;
let _memReconnectTimer = null;
let _memReconnectDelay = 1000;
let _memPingInterval = null;
let memoryMode = 'easy';
let memoryIsHost = false;
let memoryBoard = [];
let memoryPairs = 0;
let memoryYourScore = 0;
let memoryOpponentScore = 0;
let memoryCurrentTurn = null; // 'you' sau 'opponent'
let memoryFlippedIndexes = []; // indexii temporar intoarși
let memoryImageMap = null; // pairId -> url din galerie
let memoryLastBoardSignature = null; // pentru a amesteca imaginile la fiecare joc nou
let memoryImageBoardSignature = null;
let memoryImageUrlsCache = null;

function memoryHashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h || 1;
}

function mgGetLoggedInUser() {
  if (typeof getLoggedInUser === 'function') return getLoggedInUser();
  const idStr = localStorage.getItem('berea_user_id');
  const name = localStorage.getItem('berea_username');
  if (!idStr || !name) return null;
  const id = parseInt(idStr, 10);
  if (!id || Number.isNaN(id)) return null;
  return { id, name };
}

function mgFormatName(name) {
  if (!name) return '';
  const lower = name.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function memoryWsUrl() {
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

function _memStartPing() {
  _memStopPing();
  _memPingInterval = setInterval(() => {
    if (memorySocket && memorySocket.readyState === WebSocket.OPEN) {
      memorySocket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _memStopPing() {
  if (_memPingInterval) { clearInterval(_memPingInterval); _memPingInterval = null; }
}
function _memScheduleReconnect() {
  if (_memReconnectTimer) return;
  _memReconnectTimer = setTimeout(() => {
    _memReconnectTimer = null;
    memoryConnect().catch(() => {});
  }, _memReconnectDelay);
  _memReconnectDelay = Math.min(_memReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!memorySocket || memorySocket.readyState !== WebSocket.OPEN)) {
    _memReconnectDelay = 1000;
    memoryConnect().catch(() => {});
  }
});

function memoryConnect() {
  return new Promise((resolve, reject) => {
    if (memorySocket && memorySocket.readyState === WebSocket.OPEN) {
      return resolve(memorySocket);
    }

    const url = memoryWsUrl();
    memorySocket = new WebSocket(url);

    memorySocket.onopen = () => {
      _memReconnectDelay = 1000;
      _memStartPing();
      if (memoryRoomCode && memoryPlayerName) {
        memorySend({ type: 'memory_join_room', roomCode: memoryRoomCode, playerName: memoryPlayerName, mode: memoryMode });
      }
      resolve(memorySocket);
    };

    memorySocket.onerror = (err) => {
      console.error('WS error (memory)', err);
      const st =
        document.getElementById('memory-status-text') || document.getElementById('memory-lobby-status');
      if (st) st.textContent = 'Se reconectează la server...';
      reject(err);
    };

    memorySocket.onclose = () => {
      _memStopPing();
      const st =
        document.getElementById('memory-status-text') || document.getElementById('memory-lobby-status');
      if (st) st.textContent = 'Conexiune pierdută. Se reconectează...';
      _memScheduleReconnect();
    };

    memorySocket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'pong') return;
        handleMemoryMessage(msg);
      } catch (e) {
        console.error('Mesaj JSON invalid (memory)', e);
      }
    };
  });
}

function memorySend(msg) {
  if (!memorySocket || memorySocket.readyState !== WebSocket.OPEN) {
    const st =
      document.getElementById('memory-status-text') || document.getElementById('memory-lobby-status');
    if (st) st.textContent = 'Nu esti conectat la server.';
    return;
  }
  memorySocket.send(JSON.stringify(msg));
}

function handleMemoryMessage(msg) {
  const page = document.body.dataset.page;

  if (msg.type === 'memory_room_created') {
    if (page === 'memory-lobby') {
      const roomCode = msg.roomCode;
      window.location.href = `memory-game.html?room=${roomCode}&player=${encodeURIComponent(
        memoryPlayerName || 'Anonim'
      )}&mode=${encodeURIComponent(memoryMode)}`;
    }
    return;
  }

  if (page === 'memory-lobby') {
    if (msg.type === 'memory_error') {
      const el = document.getElementById('memory-lobby-status');
      if (el) el.textContent = msg.message;
      alert(msg.message);
    }
    return;
  }

  if (page === 'memory-game') {
    switch (msg.type) {
      case 'memory_state':
        applyMemoryState(msg.state);
        break;
      case 'memory_error': {
        // mesaj scurt care dispare singur, în loc de alert() care bloca jocul
        if (window.CardFX) CardFX.toast(msg.message);
        else alert(msg.message);
        const st = document.getElementById('memory-status-text');
        if (st) st.textContent = msg.message;
        memoryRevertPendingFlips();
        break;
      }
      case 'memory_game_over':
        handleMemoryGameOver(msg);
        break;
      default:
        break;
    }
  }
}

async function ensureMemoryImagesForBoard(state) {
  if (!state || !Array.isArray(state.board)) return;

  const pairIds = Array.from(
    new Set(
      state.board
        .map((c) => c.pairId)
        .filter((id) => typeof id === 'number' && Number.isFinite(id))
    )
  );

  if (!pairIds.length) return;

  const boardKey = (state.board || [])
    .map((c) => String(c.pairId))
    .join(',');
  const signature = `${state.roomCode || ''}|${boardKey}`;
  if (memoryImageBoardSignature === signature && memoryImageMap) {
    return;
  }

  // Avem nevoie de poze din galerie doar daca exista clientul Supabase global
  if (typeof _supabase === 'undefined') {
    memoryImageMap = {};
    memoryImageBoardSignature = signature;
    return;
  }

  try {
    if (!memoryImageUrlsCache) {
      const { data, error } = await _supabase
        .from('Poze')
        .select('id, url')
        .order('id', { ascending: true })
        .limit(60);

      if (error || !data || !data.length) {
        console.error('Nu am putut incarca poze pentru Memory Game:', error || 'fara date');
        memoryImageMap = {};
        memoryImageBoardSignature = signature;
        return;
      }

      memoryImageUrlsCache = data.map((p) => p.url);
    }

    const urls = memoryImageUrlsCache.slice();

    const seedObj = { value: memoryHashString(signature) };
    function seededRandom() {
      let x = seedObj.value;
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      seedObj.value = x >>> 0;
      return (seedObj.value % 1000000000) / 1000000000;
    }

    for (let i = urls.length - 1; i > 0; i--) {
      const j = Math.floor(seededRandom() * (i + 1));
      [urls[i], urls[j]] = [urls[j], urls[i]];
    }

    memoryImageMap = {};
    const uniquePairIds = Array.from(new Set(pairIds));
    uniquePairIds.forEach((pid, idx) => {
      const url = urls[idx % urls.length];
      memoryImageMap[pid] = url;
    });
    memoryImageBoardSignature = signature;
  } catch (e) {
    console.error('Eroare la incarcarea pozelor pentru Memory Game:', e);
  }
}

// LOBBY

function initMemoryLobby() {
  const nameInput = document.getElementById('memory-player-name');
  const createBtn = document.getElementById('memory-create-room');
  const modeCards = document.querySelectorAll('.memory-mode-card');

  const user = mgGetLoggedInUser();
  if (user && nameInput) {
    nameInput.value = mgFormatName(user.name);
  }

  modeCards.forEach((card) => {
    const mode = card.dataset.mode || 'easy';
    if (mode === memoryMode) {
      card.classList.add('btn-selected');
    }
    card.addEventListener('click', () => {
      modeCards.forEach((c) => c.classList.remove('btn-selected'));
      card.classList.add('btn-selected');
      memoryMode = mode;
    });
  });

  createBtn.addEventListener('click', async () => {
    const name = (nameInput.value || '').trim();
    if (!name) {
      alert('Te rog sa introduci un nume.');
      return;
    }
    memoryPlayerName = name;
    memoryIsHost = true;
    try {
      await memoryConnect();
      memorySend({ type: 'memory_create_room', playerName: name, mode: memoryMode });
      const st = document.getElementById('memory-lobby-status');
      if (st) st.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// GAME

function initMemoryGame() {
  const params = new URLSearchParams(window.location.search);
  memoryRoomCode = (params.get('room') || '').toUpperCase();
  memoryPlayerName = params.get('player') || 'Anonim';
  memoryMode = params.get('mode') || 'easy';

  { const rd = document.getElementById('memory-room-code-display'); if (rd) rd.textContent = memoryRoomCode || '-'; }
  document.getElementById('memory-you-name').textContent = memoryPlayerName;


  // Lista de poze o cerem din timp, în paralel cu conectarea la server
  if (typeof _supabase !== 'undefined' && !memoryImageUrlsCache) {
    _supabase
      .from('Poze')
      .select('id, url')
      .order('id', { ascending: true })
      .limit(60)
      .then(({ data }) => {
        if (data && data.length && !memoryImageUrlsCache) {
          memoryImageUrlsCache = data.map((p) => p.url);
        }
      }, () => {});
  }

  memoryConnect()
    .then(() => {
      memorySend({
        type: 'memory_join_room',
        roomCode: memoryRoomCode,
        playerName: memoryPlayerName,
        mode: memoryMode,
      });
    })
    .catch(() => {});

  const playAgainBtn = document.getElementById('memory-play-again');
  const homeBtn = document.getElementById('memory-home');

  if (playAgainBtn) {
    playAgainBtn.addEventListener('click', () => {
      if (!memoryRoomCode) return;
      memorySend({ type: 'memory_play_again' });
    });
  }
  if (homeBtn) {
    homeBtn.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }
}

// --------------------------------------------------
// Pozele: le micșorăm o singură dată (cardurile au ~70px, pozele ~1000px),
// ca să nu mai fie decodate la mărime completă de fiecare dată.
// --------------------------------------------------

const memoryThumbCache = new Map(); // url -> Promise<url mic>
let memoryThumbMap = {}; // pairId -> url mic (sau original, dacă nu s-a putut micșora)

function memoryThumbFor(url) {
  if (memoryThumbCache.has(url)) return memoryThumbCache.get(url);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const target = 260;
        const scale = Math.min(1, target / Math.min(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : url), 'image/jpeg', 0.85);
      } catch (_) {
        resolve(url);
      }
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
  memoryThumbCache.set(url, promise);
  return promise;
}

function memorySetCardImage(btn, url) {
  const back = btn.querySelector('.memory-card-back');
  if (!back || !url) return;
  let img = back.querySelector('img');
  if (img && img.getAttribute('src') === url) return;
  if (!img) {
    back.textContent = '';
    img = document.createElement('img');
    img.alt = 'Poza memorie';
    img.decoding = 'async';
    img.draggable = false;
    back.appendChild(img);
  }
  img.src = url;
}

// Pune pozele pe cărți imediat ce sunt gata; nu blochează niciodată jocul.
async function memoryPrepareImages(state, boardSig) {
  await ensureMemoryImagesForBoard(state);
  if (boardSig !== memoryBoardSig || !memoryImageMap) return;
  const boardEl = document.getElementById('memory-board');
  const pairs = Object.keys(memoryImageMap);
  await Promise.all(
    pairs.map(async (pid) => {
      const thumb = await memoryThumbFor(memoryImageMap[pid]);
      if (boardSig !== memoryBoardSig || !boardEl) return;
      memoryThumbMap[pid] = thumb;
      boardEl.querySelectorAll(`.memory-card[data-pair="${pid}"]`).forEach((btn) => memorySetCardImage(btn, thumb));
    })
  );
}

// --------------------------------------------------
// Tabla: se construiește o singură dată pe joc; apoi doar actualizăm cărțile,
// ca întoarcerea 3D să se vadă de fiecare dată (fără reconstruire și fără lag).
// --------------------------------------------------

let memoryLastState = null;
let memoryBoardSig = null;
const memoryPendingFlips = new Map(); // index -> timer (cărți întoarse local, înainte de server)

function memoryCanAnimate() {
  return !!window.CardFX && CardFX.canAnimate();
}

function memoryBuildBoard(boardEl, board) {
  boardEl.innerHTML = '';
  const frag = document.createDocumentFragment();
  board.forEach((card, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'memory-card';
    btn.dataset.index = String(idx);
    btn.dataset.pair = String(card.pairId);

    const inner = document.createElement('div');
    inner.className = 'memory-card-inner';
    const front = document.createElement('div');
    front.className = 'memory-card-front';
    const back = document.createElement('div');
    back.className = 'memory-card-back';
    back.textContent = '❤️';

    inner.appendChild(front);
    inner.appendChild(back);
    btn.appendChild(inner);

    const url = memoryThumbMap[card.pairId];
    if (url) memorySetCardImage(btn, url);
    frag.appendChild(btn);
  });
  boardEl.appendChild(frag);

  if (!boardEl.dataset.listener) {
    boardEl.dataset.listener = '1';
    boardEl.addEventListener('click', onMemoryCardClick);
  }
}

function memoryPop(btn, scale) {
  if (!memoryCanAnimate()) return;
  btn.animate(
    [
      { transform: 'scale(1)' },
      { transform: `scale(${scale || 1.12})`, offset: 0.45 },
      { transform: 'scale(1)' },
    ],
    { duration: 380, easing: 'ease-out' }
  );
}

function memoryClearFlipClasses(btn) {
  btn.classList.remove('revealed', 'by-you', 'by-opp', 'mismatch');
}

function memoryRevertPendingFlips() {
  const boardEl = document.getElementById('memory-board');
  memoryPendingFlips.forEach((timer, idx) => {
    clearTimeout(timer);
    const st = memoryLastState;
    const card = st && st.board ? st.board[idx] : null;
    const btn = boardEl ? boardEl.children[idx] : null;
    if (btn && !(card && (card.revealed || card.matched))) memoryClearFlipClasses(btn);
  });
  memoryPendingFlips.clear();
}

function applyMemoryState(state) {
  if (!state) return;

  const prev = memoryLastState;
  memoryLastState = state;

  const statusEl = document.getElementById('memory-status-text');
  const opponentEl = document.getElementById('memory-opponent-name');
  const gameSection = document.getElementById('memory-game-section');
  const overSection = document.getElementById('memory-over-section');
  const boardEl = document.getElementById('memory-board');
  const turnInfo = document.getElementById('memory-turn-info');
  const scoreYouEl = document.getElementById('memory-score-you');
  const scoreOppEl = document.getElementById('memory-score-opponent');

  if (opponentEl) opponentEl.textContent = state.opponentName || 'Asteptam adversarul';

  let statusText = '';
  switch (state.status) {
    case 'waiting':
      statusText = state.opponentLeftName
        ? `I-am trimis o invitație lui ${state.opponentLeftName}. Așteptăm să intre 💌`
        : 'Așteptăm să intre și celălalt în joc 💌';
      break;
    case 'active':
      statusText = 'Joc in desfasurare.';
      break;
    case 'finished':
      statusText = state.opponentLeftName ? `${state.opponentLeftName} a ieșit din joc.` : 'Joc terminat.';
      break;
    default:
      statusText = '';
  }
  if (statusEl) statusEl.textContent = statusText;

  if (state.status === 'active') {
    if (gameSection) gameSection.style.display = 'block';
    if (overSection) overSection.style.display = 'none';
  } else if (state.status === 'finished') {
    if (overSection) overSection.style.display = 'block';
    // celălalt a ieșit: „Joacă din nou” îi trimite o invitație
    if (state.opponentLeftName) {
      const overText = document.getElementById('memory-over-text');
      const detail = document.getElementById('memory-over-detail');
      if (overText) overText.textContent = `${state.opponentLeftName} a ieșit din joc.`;
      if (detail) detail.textContent = 'Apasă „Joacă din nou” și îi trimitem o invitație.';
    }
  } else if (overSection) {
    // așteptăm adversarul: fereastra de final dispare
    overSection.style.display = 'none';
  }

  // Textul despre jucători apare doar cât așteptăm adversarul.
  // În timpul jocului rămâne doar tabla.
  const infoSection = document.getElementById('memory-info-section');
  if (infoSection) infoSection.style.display = state.status === 'waiting' ? '' : 'none';

  memoryCurrentTurn = state.currentTurn;
  if (turnInfo) {
    let t = '';
    if (state.currentTurn === 'you') t = 'Este randul tau: intoarce doua carti.';
    else if (state.currentTurn === 'opponent') t = 'Este randul adversarului. Asteapta miscarile lui.';
    if (turnInfo.textContent !== t) {
      turnInfo.textContent = t;
      if (prev && t && memoryCanAnimate()) {
        turnInfo.animate(
          [{ transform: 'scale(0.9)', opacity: 0.3 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 380, easing: 'ease-out' }
        );
      }
    }
  }

  const prevYour = memoryYourScore;
  const prevOpp = memoryOpponentScore;
  memoryYourScore = state.yourScore || 0;
  memoryOpponentScore = state.opponentScore || 0;
  if (scoreYouEl) scoreYouEl.textContent = String(memoryYourScore);
  if (scoreOppEl) scoreOppEl.textContent = String(memoryOpponentScore);

  memoryPairs = state.totalPairs || 0;

  const board = state.board || [];
  memoryBoard = board.map((card) => ({
    pairId: card.pairId,
    revealed: !!card.revealed,
    matched: !!card.matched,
    imageUrl: memoryThumbMap[card.pairId] || null,
  }));

  if (!boardEl) return;

  // Joc nou (sau prima încărcare): construim tabla o singură dată
  const boardSig = `${state.roomCode || ''}|${board.map((c) => c.pairId).join(',')}`;
  let rebuilt = false;
  if (boardSig !== memoryBoardSig || boardEl.children.length !== board.length) {
    memoryBoardSig = boardSig;
    memoryThumbMap = {};
    memoryPendingFlips.forEach((t) => clearTimeout(t));
    memoryPendingFlips.clear();
    memoryBuildBoard(boardEl, board);
    rebuilt = true;
    memoryPrepareImages(state, boardSig);
  }

  const animate = !rebuilt && !!prev && memoryCanAnimate();
  // cărțile din acest pas au fost întoarse de cel care era la rând înainte
  const flipper = prev ? prev.currentTurn : null;
  const flipClass = flipper === 'you' ? 'by-you' : 'by-opp';
  let newMatches = [];

  board.forEach((card, idx) => {
    const btn = boardEl.children[idx];
    if (!btn) return;
    const was = !rebuilt && prev && prev.board ? prev.board[idx] : null;
    const isMatched = !!card.matched;
    const isRevealed = !!card.revealed || isMatched;

    if (memoryPendingFlips.has(idx) && isRevealed) {
      clearTimeout(memoryPendingFlips.get(idx));
      memoryPendingFlips.delete(idx);
    }

    if (rebuilt) {
      btn.classList.toggle('revealed', isRevealed);
      btn.classList.toggle('matched', isMatched);
    } else if (isMatched) {
      if (!(was && was.matched)) {
        btn.classList.add('revealed', 'matched', 'just-matched', flipper === 'you' ? 'found-you' : 'found-opp');
        btn.classList.remove('by-you', 'by-opp', 'mismatch');
        newMatches.push(btn);
        setTimeout(() => btn.classList.remove('just-matched'), 900);
      }
    } else if (isRevealed) {
      if (!btn.classList.contains('revealed') || !(was && was.revealed)) {
        if (!btn.classList.contains('revealed') && animate) {
          memoryPop(btn, 1.1);
          if (window.Sunet) Sunet.play('intoarce');
        }
        btn.classList.add('revealed', flipClass);
      }
    } else if (btn.classList.contains('revealed') && !memoryPendingFlips.has(idx)) {
      // nu a fost pereche: cutremur roșu, apoi cărțile se întorc la loc
      if (animate && was && was.revealed) {
        btn.classList.add('mismatch');
        if (window.Sunet) Sunet.play('nepereche');
        setTimeout(() => {
          const st = memoryLastState;
          const now = st && st.board ? st.board[idx] : null;
          if (!(now && (now.revealed || now.matched))) memoryClearFlipClasses(btn);
          else btn.classList.remove('mismatch');
        }, 450);
      } else {
        memoryClearFlipClasses(btn);
      }
      btn.classList.remove('matched', 'found-you', 'found-opp');
    }

    const canClick = state.status === 'active' && state.currentTurn === 'you' && !isMatched && !isRevealed;
    btn.classList.toggle('clickable', canClick);
    btn.setAttribute('aria-disabled', canClick ? 'false' : 'true');
  });

  boardEl.classList.toggle('memory-your-turn', state.status === 'active' && state.currentTurn === 'you');

  // Pereche găsită: inimioare, undă și +1 la scor
  if (animate && newMatches.length) {
    if (window.Sunet) Sunet.play('pereche');
    newMatches.forEach((btn) => {
      CardFX.ring(btn, flipper === 'you' ? 'rgba(255, 209, 102, 0.95)' : 'rgba(255, 126, 179, 0.95)');
      CardFX.burst(btn, { emojis: ['❤️', '💖', '✨'], count: 8, spread: 70 });
    });
    const scoreEl = flipper === 'you' ? scoreYouEl : scoreOppEl;
    if (scoreEl) {
      CardFX.floatText(scoreEl, '+1', { color: flipper === 'you' ? '#fff1a8' : '#ffd1e6', offsetY: -24 });
      CardFX.bump(scoreEl, 1.5);
    }
  } else if (!rebuilt && prev) {
    if (memoryYourScore !== prevYour && scoreYouEl && window.CardFX) CardFX.bump(scoreYouEl, 1.4);
    if (memoryOpponentScore !== prevOpp && scoreOppEl && window.CardFX) CardFX.bump(scoreOppEl, 1.4);
  }
}

function onMemoryCardClick(evt) {
  const btn = evt.target.closest('.memory-card');
  if (!btn) return;
  const idx = parseInt(btn.dataset.index, 10);
  if (Number.isNaN(idx)) return;

  const st = memoryLastState;
  if (!st || st.status !== 'active' || st.currentTurn !== 'you') return;
  const card = st.board && st.board[idx];
  if (!card || card.revealed || card.matched) return;
  if (btn.classList.contains('revealed')) return;

  // cel mult două cărți întoarse odată
  const boardEl = document.getElementById('memory-board');
  const open = boardEl ? boardEl.querySelectorAll('.memory-card.revealed:not(.matched)').length : 0;
  if (open >= 2) return;

  // Întoarcem cartea imediat, fără să așteptăm serverul
  btn.classList.add('revealed', 'by-you');
  memoryPop(btn, 1.1);
  memoryPendingFlips.set(
    idx,
    setTimeout(() => {
      // serverul nu a confirmat: o întoarcem la loc
      memoryPendingFlips.delete(idx);
      const now = memoryLastState && memoryLastState.board ? memoryLastState.board[idx] : null;
      if (!(now && (now.revealed || now.matched))) memoryClearFlipClasses(btn);
    }, 3000)
  );

  memorySend({ type: 'memory_flip', index: idx });
}

function handleMemoryGameOver(msg) {
  const overText = document.getElementById('memory-over-text');
  const detail = document.getElementById('memory-over-detail');

  const loggedUser = mgGetLoggedInUser();
  const youName = mgFormatName(memoryPlayerName || (loggedUser && loggedUser.name) || 'Tu');
  const oppName = mgFormatName(msg.opponentName || 'Adversarul');

  let text = '';
  let detailText = '';
  let youWon = false;

  if (msg.winner === 'you') {
    youWon = true;
    text = `A castigat ${youName}!`;
  } else if (msg.winner === 'opponent') {
    text = `A castigat ${oppName}.`;
  } else {
    text = 'Egalitate perfecta!';
  }

  detailText = `Perechile tale: ${msg.yourScore} • Perechile adversarului: ${msg.opponentScore}`;

  if (youWon && window.CardFX) setTimeout(() => CardFX.celebrate('Ai câștigat! 🏆'), 700);
  else if (msg.winner === 'opponent' && window.Sunet) setTimeout(() => Sunet.play('infrangere'), 700);

  if (youWon && typeof recordWin === 'function') {
    // Crestere in clasament doar daca nu e egalitate si tu ai mai multe perechi
    recordWin('memory');
  }

  if (overText) overText.textContent = text;
  if (detail) detail.textContent = detailText;
}

// ENTRY

document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'memory-lobby') {
    initMemoryLobby();
  } else if (page === 'memory-game') {
    initMemoryGame();
  }
});

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = memorySocket;
  memorySocket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = memoryConnect();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
