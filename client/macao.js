// client/macao.js
// Logica de UI + WebSocket pentru jocul Macao 2-jucatori

let macaoSocket = null;
let macaoRoomCode = null;
let macaoPlayerName = null;
let macaoPendingCreateName = null;
let macaoLastState = null; // ultimul state primit, folosit pentru tap pe pachet
let _macaoReconnectTimer = null;
let _macaoReconnectDelay = 1000;
let _macaoPingInterval = null;

function macaoWsUrl() {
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

function _macaoStartPing() {
  _macaoStopPing();
  _macaoPingInterval = setInterval(() => {
    if (macaoSocket && macaoSocket.readyState === WebSocket.OPEN) {
      macaoSocket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _macaoStopPing() {
  if (_macaoPingInterval) { clearInterval(_macaoPingInterval); _macaoPingInterval = null; }
}
function _macaoScheduleReconnect() {
  if (_macaoReconnectTimer) return;
  _macaoReconnectTimer = setTimeout(() => {
    _macaoReconnectTimer = null;
    macaoConnectWebSocket().catch(() => {});
  }, _macaoReconnectDelay);
  _macaoReconnectDelay = Math.min(_macaoReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!macaoSocket || macaoSocket.readyState !== WebSocket.OPEN)) {
    _macaoReconnectDelay = 1000;
    macaoConnectWebSocket().catch(() => {});
  }
});

function macaoConnectWebSocket() {
  return new Promise((resolve, reject) => {
    if (macaoSocket && macaoSocket.readyState === WebSocket.OPEN) {
      return resolve(macaoSocket);
    }

    const url = macaoWsUrl();
    macaoSocket = new WebSocket(url);

    macaoSocket.onopen = () => {
      _macaoReconnectDelay = 1000;
      _macaoStartPing();
      if (macaoRoomCode && macaoPlayerName) {
        macaoSend({ type: 'macao_join_room', roomCode: macaoRoomCode, playerName: macaoPlayerName });
      }
      resolve(macaoSocket);
    };

    macaoSocket.onerror = (err) => {
      console.error('WS error', err);
      const statusEl =
        document.getElementById('macao-status-text') || document.getElementById('macao-lobby-status');
      if (statusEl) statusEl.textContent = 'Se reconectează la server...';
      reject(err);
    };

    macaoSocket.onclose = () => {
      _macaoStopPing();
      const statusEl =
        document.getElementById('macao-status-text') || document.getElementById('macao-lobby-status');
      if (statusEl) statusEl.textContent = 'Conexiune pierdută. Se reconectează...';
      _macaoScheduleReconnect();
    };

    macaoSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'pong') return;
        handleMacaoServerMessage(message);
      } catch (e) {
        console.error('Mesaj JSON invalid de la server (macao)', e);
      }
    };
  });
}

function macaoSend(msg) {
  if (!macaoSocket || macaoSocket.readyState !== WebSocket.OPEN) {
    const statusEl =
      document.getElementById('macao-status-text') || document.getElementById('macao-lobby-status');
    if (statusEl) statusEl.textContent = 'Nu ești conectat la server.';
    return;
  }
  macaoSocket.send(JSON.stringify(msg));
}

function handleMacaoServerMessage(message) {
  const page = document.body.dataset.page;

  // celălalt a schimbat masa (sau confirmarea schimbării noastre)
  if (message.type === 'masa') {
    if (window.Masa) Masa.aplica(message.masa);
    return;
  }

  if (message.type === 'macao_room_created') {
    if (page === 'macao-lobby' && macaoPendingCreateName) {
      const roomCode = message.roomCode;
      window.location.href = `macao-game.html?room=${roomCode}&player=${encodeURIComponent(
        macaoPendingCreateName
      )}`;
    }
    return;
  }

  if (page === 'macao-game') {
    switch (message.type) {
      case 'macao_state':
        macaoPrimesteStarea(message.state);
        break;
      case 'macao_error': {
        macaoShowToast(message.message);
        macaoAnuleazaAvans();
        const statusEl = document.getElementById('macao-status-text');
        if (statusEl) statusEl.textContent = message.message || '';
        // mutarea a fost refuzată: cartea apăsată revine la normal
        document.querySelectorAll('#macao-player-hand .macao-card-pending')
          .forEach((el) => el.classList.remove('macao-card-pending'));
        if (!macaoPairMode) macaoUpdatePairSelectionUI();
        break;
      }
      case 'macao_game_over':
        handleMacaoGameOver(message);
        break;
      default:
        break;
    }
  } else if (page === 'macao-lobby') {
    if (message.type === 'macao_error') {
      alert(message.message);
      const lobbyStatus = document.getElementById('macao-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = message.message || '';
    }
  }
}

// --------------------------------------------------
// LOBBY
// --------------------------------------------------

function initMacaoLobby() {
  const nameInput = document.getElementById('macao-player-name');
  const createBtn = document.getElementById('macao-create-room');

  const user = typeof getLoggedInUser === 'function' ? getLoggedInUser() : null;
  if (user && nameInput) {
    const rawName = user.name || '';
    nameInput.value = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  }

  createBtn.addEventListener('click', async () => {
    const name = (nameInput.value || '').trim();
    if (!name) {
      alert('Te rog sa introduci un nume.');
      return;
    }

    macaoPendingCreateName = name;
    try {
      await macaoConnectWebSocket();
      macaoSend({ type: 'macao_create_room' });
      const lobbyStatus = document.getElementById('macao-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// --------------------------------------------------
// GAME
// --------------------------------------------------

function initMacaoGame() {
  if (window.Masa) Masa.conecteaza(macaoSend);
  const params = new URLSearchParams(window.location.search);
  macaoRoomCode = (params.get('room') || '').toUpperCase();
  macaoPlayerName = params.get('player') || 'Anonim';

  const roomDisplay = document.getElementById('macao-room-code-display');
  const youNameEl = document.getElementById('macao-you-name');
  if (roomDisplay) roomDisplay.textContent = macaoRoomCode || '-';
  if (youNameEl) youNameEl.textContent = macaoPlayerName;

  const backTop = document.getElementById('macao-back-top');
  if (backTop) {
    backTop.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  const drawBtn = document.getElementById('macao-draw-btn');
  if (drawBtn) {
    drawBtn.addEventListener('click', () => {
      macaoSend({ type: 'macao_draw' });
    });
  }

  const drawPile = document.getElementById('macao-draw-pile');
  if (drawPile) {
    drawPile.addEventListener('click', () => {
      if (!macaoLastState) return;
      if (!(macaoLastState.status === 'active' && macaoLastState.yourTurn)) return;
      // Tap animation
      drawPile.classList.add('macao-draw-tap');
      setTimeout(() => drawPile.classList.remove('macao-draw-tap'), 250);
      macaoSend({ type: 'macao_draw' });
    });
  }

  const playAgainOverlay = document.getElementById('macao-play-again-overlay');
  if (playAgainOverlay) {
    playAgainOverlay.addEventListener('click', () => {
      macaoSend({ type: 'macao_play_again' });
    });
  }

  const homeOverlay = document.getElementById('macao-home-overlay');
  if (homeOverlay) {
    homeOverlay.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  document.querySelectorAll('.macao-suit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const suit = btn.dataset.suit;
      if (suit) macaoSend({ type: 'macao_choose_suit', suit });
    });
  });

  const pairsBtn = document.getElementById('macao-pairs-btn');
  if (pairsBtn) {
    pairsBtn.addEventListener('click', () => {
      macaoPairMode = true;
      macaoSelectedForPairs = [];
      macaoUpdatePairSelectionUI();
      const wrap = document.getElementById('macao-pair-confirm-wrap');
      if (wrap) wrap.style.display = 'flex';
      if (pairsBtn) pairsBtn.style.display = 'none';
    });
  }

  const pairConfirm = document.getElementById('macao-pair-confirm');
  const pairCancel = document.getElementById('macao-pair-cancel');
  if (pairConfirm) {
    pairConfirm.addEventListener('click', () => {
      const state = macaoLastState;
      if (!state || macaoSelectedForPairs.length < 2) {
        alert('Selectează cel puțin 2 cărți de același fel.');
        return;
      }
      const hand = state.yourHand || [];
      const cards = macaoSelectedForPairs.map((id) => hand.find((c) => c.id === id)).filter(Boolean);
      if (cards.length !== macaoSelectedForPairs.length) return;
      // Verificam grupuri consecutive de acelasi rang
      let gi = 0;
      while (gi < cards.length) {
        const groupRank = cards[gi].rank;
        let ge = gi + 1;
        while (ge < cards.length && cards[ge].rank === groupRank) ge++;
        if (ge - gi < 2) {
          alert('Fiecare grup trebuie să aibă cel puțin 2 cărți de același fel.');
          return;
        }
        gi = ge;
      }
      const top = state.topDiscard;
      if (!macaoClientCanPlayOnTop(cards[0], top, state.attackActive, state.demandedSuit)) {
        alert('Prima carte din selecție trebuie să se potrivească cu talonul.');
        return;
      }
      macaoSend({ type: 'macao_play_pairs', cardIds: macaoSelectedForPairs });
      macaoPairMode = false;
      macaoSelectedForPairs = [];
      const wrap = document.getElementById('macao-pair-confirm-wrap');
      if (wrap) wrap.style.display = 'none';
    });
  }
  if (pairCancel) {
    pairCancel.addEventListener('click', () => {
      macaoPairMode = false;
      macaoSelectedForPairs = [];
      const wrap = document.getElementById('macao-pair-confirm-wrap');
      if (wrap) wrap.style.display = 'none';
      macaoUpdatePairSelectionUI();
      const pairBtnEl = document.getElementById('macao-pairs-btn');
      if (pairBtnEl && macaoLastState && macaoHasPairsAndPlayable(macaoLastState)) {
        pairBtnEl.style.display = 'inline-block';
      }
    });
  }

  macaoPreloadCards();

  macaoConnectWebSocket()
    .then(() => {
      macaoSend({
        type: 'macao_join_room',
        roomCode: macaoRoomCode,
        playerName: macaoPlayerName,
      });
    })
    .catch(() => {});
}

// Cărțile sunt în client/cards/*.webp: ~10 KB fiecare, față de ~140 KB cât aveau
// PNG-urile vechi. Dacă un WebP lipsește, cădem înapoi pe PNG-ul vechi.
const MACAO_CARD_DIR = 'cards/';
const MACAO_PNG_DIR = '../server/node_modules/svg-cards/png/2x/';

function macaoCardFileName(card) {
  if (!card) return '';
  const { suit, rank } = card;
  if (suit === 'joker') return rank === 'JOKER_BLACK' ? 'joker_black' : 'joker_red';
  let rankId = '';
  if (rank === 'J') rankId = 'jack';
  else if (rank === 'Q') rankId = 'queen';
  else if (rank === 'K') rankId = 'king';
  else if (rank === 'A') rankId = '1';
  else rankId = String(rank);
  return `${suit}_${rankId}`;
}

function macaoPngPathForCard(card) {
  const name = macaoCardFileName(card);
  return name ? `${MACAO_CARD_DIR}${name}.webp` : '';
}

function macaoCardImgHtml(name, alt) {
  return `<img class="card-img" src="${MACAO_CARD_DIR}${name}.webp" ` +
    `onerror="this.onerror=null;this.src='${MACAO_PNG_DIR}${name}.png'" ` +
    `alt="${alt}" draggable="false" decoding="async" />`;
}

function renderMacaoCardFace(card) {
  const name = macaoCardFileName(card);
  return name ? macaoCardImgHtml(name, 'card') : '';
}

function renderMacaoCardBack() {
  return macaoCardImgHtml('back-red', 'back');
}

// Descărcăm și decodăm toate cărțile din timp, ca o carte nouă să apară
// instant, fără clipire.
function macaoPreloadCards() {
  if (!window.CardFX) return;
  CardFX.preload(CardFX.allCardNames().map((n) => `${MACAO_CARD_DIR}${n}.webp`));
}

// --------------------------------------------------
// Animații (efectele comune sunt în card-fx.js)
// --------------------------------------------------

function macaoCanAnimate() {
  return !!window.CardFX && CardFX.canAnimate();
}

function macaoRectOk(r) {
  return !!(r && r.width > 0 && r.height > 0);
}

// Cărțile rămase în mână alunecă lin în noua poziție (în loc să sară).
function macaoSlideFrom(el, prevRect) {
  if (!macaoRectOk(prevRect)) return;
  const r = el.getBoundingClientRect();
  const dx = prevRect.left - r.left;
  const dy = prevRect.top - r.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  el.animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
    { duration: 280, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)' }
  );
}

function macaoCreateHandCard(card) {
  const div = document.createElement('div');
  div.className = 'macao-card macao-card-face';
  div.dataset.cardId = card.id;
  div.dataset.face = macaoCardFileName(card);
  div.innerHTML = renderMacaoCardFace(card);
  macaoAttachCardTap(div, card);
  return div;
}

// Actualizează mâna jucătorului fără să o reconstruiască: cărțile care rămân
// sunt aceleași elemente (imaginile nu se reîncarcă, deci nu clipesc).
// Întoarce cărțile scoase din mână (cu poziția lor), pentru zborul spre talon.
function macaoRenderPlayerHand(handEl, hand, anim) {
  const existing = new Map();
  Array.from(handEl.children).forEach((el) => {
    if (el.dataset && el.dataset.cardId) existing.set(el.dataset.cardId, el);
    else el.remove();
  });

  const prevRects = new Map();
  if (anim.enabled) existing.forEach((el, id) => prevRects.set(id, el.getBoundingClientRect()));

  const wanted = new Map(hand.map((c) => [c.id, c]));
  const removed = [];
  existing.forEach((el, id) => {
    const card = wanted.get(id);
    if (!card || el.dataset.face !== macaoCardFileName(card)) {
      removed.push({ id, html: el.innerHTML, rect: prevRects.get(id) });
      el.remove();
      existing.delete(id);
    }
  });

  const added = [];
  hand.forEach((card, idx) => {
    let el = existing.get(card.id);
    if (!el) {
      el = macaoCreateHandCard(card);
      added.push(el);
    }
    el.classList.remove('macao-card-pending');
    const at = handEl.children[idx];
    if (at !== el) handEl.insertBefore(el, at || null);
  });

  if (anim.enabled) {
    existing.forEach((el, id) => macaoSlideFrom(el, prevRects.get(id)));
    if (added.length) CardFX.bump(anim.deckEl, 0.9);
    if (added.length >= 2) {
      CardFX.floatText(handEl, `+${added.length} cărți`, { color: '#ffe3e3', size: '1.7rem', delay: 120 });
    }
    // Cartea trasă zboară din pachet în arc și se întoarce cu fața în sus
    added.forEach((el, i) => {
      el.style.visibility = 'hidden';
      CardFX.fly({
        from: anim.deckRect,
        to: el.getBoundingClientRect(),
        front: renderMacaoCardFace(wanted.get(el.dataset.cardId)),
        back: renderMacaoCardBack(),
        flip: 'toFront',
        delay: i * 110,
        duration: 540,
        lift: 64,
        spin: CardFX.rand(-16, 16),
        onLand: () => {
          el.style.visibility = '';
          CardFX.land(el);
        },
      });
    });
  }

  return removed;
}

// Mâna adversarului: adăugăm / scoatem doar diferența, nu refacem tot.
function macaoRenderOpponentHand(oppEl, count, anim) {
  const children = Array.from(oppEl.children);
  const prevRects = anim.enabled ? children.map((c) => c.getBoundingClientRect()) : [];
  const removedRects = [];

  for (let i = children.length - 1; i >= count; i--) {
    removedRects.unshift(prevRects[i]);
    children[i].remove();
  }

  const added = [];
  for (let i = children.length; i < count; i++) {
    const div = document.createElement('div');
    div.className = 'macao-card macao-card-back';
    div.innerHTML = renderMacaoCardBack();
    oppEl.appendChild(div);
    added.push(div);
  }

  if (anim.enabled) {
    Array.from(oppEl.children).forEach((el, i) => {
      if (i < prevRects.length && !added.includes(el)) macaoSlideFrom(el, prevRects[i]);
    });
    if (added.length) CardFX.bump(anim.deckEl, 0.9);
    if (added.length >= 2) {
      CardFX.floatText(oppEl, `+${added.length} cărți`, { color: '#ffe3e3', size: '1.7rem', delay: 120 });
    }
    added.forEach((el, i) => {
      el.style.visibility = 'hidden';
      CardFX.fly({
        from: anim.deckRect,
        to: el.getBoundingClientRect(),
        front: renderMacaoCardBack(),
        delay: i * 110,
        duration: 480,
        lift: 40,
        onLand: () => {
          el.style.visibility = '';
          CardFX.land(el);
        },
      });
    });
  }

  return removedRects;
}

// Talonul e un teanc: cartea nouă stă deasupra, câteva dedesubt, ușor rotite.
function macaoPushDiscard(discardEl, wrapper) {
  Array.from(discardEl.children).forEach((c) => c.classList.add('under'));
  wrapper.classList.remove('under');
  discardEl.appendChild(wrapper);
  while (discardEl.children.length > 4) discardEl.firstElementChild.remove();
}

function macaoMakeDiscardLayer(html, tilt) {
  const w = document.createElement('div');
  w.className = 'macao-discard-card';
  w.innerHTML = html;
  if (tilt) w.style.transform = `rotate(${tilt}deg)`;
  return w;
}

// Efectele speciale când o carte aterizează pe talon
function macaoDiscardEffects(state, prevState, discardEl, count) {
  const card = state.topDiscard;
  if (!card || !macaoCanAnimate()) return;
  const r = discardEl.getBoundingClientRect();
  const table = document.querySelector('.macao-table');
  const attack = { '2': 2, '3': 3, JOKER_BLACK: 5, JOKER_RED: 10 }[card.rank];

  if (attack) {
    const jokerRed = card.rank === 'JOKER_RED';
    const jokerBlack = card.rank === 'JOKER_BLACK';
    CardFX.ring(r, jokerRed ? 'rgba(255, 40, 40, 0.95)' : jokerBlack ? 'rgba(150, 60, 255, 0.95)' : 'rgba(255, 90, 90, 0.95)');
    CardFX.floatText(r, `+${state.pendingDraw || attack}`, {
      color: jokerBlack ? '#e2c6ff' : '#ff6b6b',
      size: jokerRed ? '3rem' : jokerBlack ? '2.6rem' : '2.3rem',
    });
    CardFX.shake(table, jokerRed ? 11 : jokerBlack ? 8 : 5);
    if (window.Sunet) Sunet.play(jokerRed || jokerBlack ? 'joker' : 'atac');
    if (jokerRed) {
      CardFX.flash('rgba(255, 40, 40, 1)', 0.33);
      CardFX.burst(r, { emojis: ['🔥', '💥', '🔥', '❤️‍🔥'], count: 14, spread: 140 });
    } else if (jokerBlack) {
      CardFX.flash('rgba(70, 0, 110, 1)', 0.3);
      CardFX.burst(r, { emojis: ['💀', '🖤', '⚡'], count: 12, spread: 120 });
    } else {
      CardFX.burst(r, { colors: ['#ff4d4d', '#ff9a9a', '#ffffff'], count: 12, spread: 80 });
    }
    return;
  }

  if (card.rank === '4' && prevState && prevState.attackActive && !state.attackActive) {
    CardFX.ring(r, 'rgba(90, 170, 255, 0.95)');
    CardFX.floatText(r, '🛡️ Stop!', { color: '#cfe7ff' });
    if (window.Sunet) Sunet.play('scut');
    CardFX.burst(r, { colors: ['#6ab8ff', '#cfe7ff', '#ffffff'], count: 14, spread: 90 });
    return;
  }

  if (card.rank === 'A') {
    CardFX.ring(r, 'rgba(255, 170, 60, 0.95)');
    CardFX.floatText(r, '⏭ Stai o tură', { color: '#ffe2ae', size: '1.6rem' });
    if (window.Sunet) Sunet.play('sari');
    CardFX.burst(r, { colors: ['#ffb347', '#ffd27f', '#ffffff'], count: 10, spread: 70 });
    return;
  }

  if (card.rank === '7') {
    CardFX.ring(r, 'rgba(255, 255, 255, 0.9)');
    CardFX.burst(r, { emojis: ['♥️', '♦️', '♣️', '♠️'], count: 8, spread: 90 });
    if (window.Sunet) Sunet.play('magie');
    return;
  }

  // carte obișnuită: câteva scântei; mai multe la perechi
  CardFX.burst(r, { count: count > 1 ? 18 : 8, spread: count > 1 ? 110 : 60 });
  if (count > 1) CardFX.floatText(r, `×${count}`, { color: '#fff3c4' });
}

// Mesaj scurt care dispare singur (în loc de alert(), care bloca tot jocul).
function macaoShowToast(text) {
  if (window.CardFX) CardFX.toast(text);
}

let macaoPrevTopDiscardId = null;
let macaoPrevStatus = null;
let macaoDiscardSeq = 0;

let macaoPairMode = false;
let macaoSelectedForPairs = [];

function macaoClientCanPlayOnTop(card, topCard, attackActive, demandedSuit) {
  if (!topCard) return true;
  const effectiveSuit = (topCard.rank === '7' && demandedSuit) ? demandedSuit : topCard.suit;
  if (card.rank === 'A' || card.rank === '7' || card.rank === 'JOKER_BLACK' || card.rank === 'JOKER_RED') return true;
  if (attackActive) {
    return ['2', '3', '4', 'JOKER_BLACK', 'JOKER_RED'].includes(card.rank);
  }
  if (card.suit === effectiveSuit || card.rank === topCard.rank) return true;
  return false;
}

function macaoHasPairsAndPlayable(state) {
  const hand = state.yourHand || [];
  if (hand.length < 2 || !state.yourTurn || state.status !== 'active' || state.pendingSuitChoice) return false;
  const byRank = {};
  hand.forEach((c) => {
    const r = c.rank;
    if (!byRank[r]) byRank[r] = [];
    byRank[r].push(c);
  });
  const hasPair = Object.values(byRank).some((arr) => arr.length >= 2);
  if (!hasPair) return false;
  const top = state.topDiscard;
  return hand.some((c) => macaoClientCanPlayOnTop(c, top, state.attackActive, state.demandedSuit));
}

function macaoOnCardClick(card) {
  const state = macaoLastState;
  if (!state || state.status !== 'active') return;

  if (macaoPairMode) {
    const idx = macaoSelectedForPairs.indexOf(card.id);
    if (idx === -1) macaoSelectedForPairs.push(card.id);
    else macaoSelectedForPairs.splice(idx, 1);
    macaoUpdatePairSelectionUI();
    return;
  }

  if (state.pendingSuitChoice) return;
  if (!state.yourTurn) return;
  if (macaoAvans) return; // o carte e deja pe drum spre talon
  const el = document.querySelector(`#macao-player-hand [data-card-id="${card.id}"]`);
  macaoSend({ type: 'macao_play', cardId: card.id });
  // cartea pleacă pe talon acum, nu după ce răspunde serverul
  if (!macaoJoacaInAvans(card, el) && el) el.classList.add('macao-card-pending');
}

// ---- cartea jucată se arată imediat; serverul doar o confirmă ----
let macaoAvans = null; // { id, prevTop, layer, aterizat, confirmat, efecte, amanata, timer }

function macaoJoacaInAvans(card, el) {
  const st = macaoLastState;
  const topEl = document.getElementById('macao-top-discard');
  const hand = document.getElementById('macao-player-hand');
  if (!st || !el || !topEl || !hand) return false;
  if (!macaoClientCanPlayOnTop(card, st.topDiscard, st.attackActive, st.demandedSuit)) return false;

  const from = el.getBoundingClientRect();
  const to = topEl.getBoundingClientRect();
  const a = { id: card.id, prevTop: macaoPrevTopDiscardId, layer: null, aterizat: false, confirmat: false, efecte: null, amanata: null };
  a.timer = setTimeout(() => { if (macaoAvans === a) macaoAnuleazaAvans(); }, 6000);
  macaoAvans = a;

  // cartea iese din mână, celelalte alunecă la loc
  const rects = new Map();
  Array.from(hand.children).forEach((c) => { if (c !== el) rects.set(c, c.getBoundingClientRect()); });
  el.remove();
  rects.forEach((r, c) => macaoSlideFrom(c, r));

  macaoPrevTopDiscardId = card.id;
  const seq = ++macaoDiscardSeq;
  const tilt = window.CardFX ? CardFX.rand(-10, 10) : 0;
  const aterizeaza = () => {
    if (macaoAvans !== a && !a.confirmat) return; // refuzată între timp
    const layer = macaoMakeDiscardLayer(renderMacaoCardFace(card), tilt);
    if (seq === macaoDiscardSeq) macaoPushDiscard(topEl, layer);
    else { layer.classList.add('under'); topEl.insertBefore(layer, topEl.lastElementChild); }
    a.layer = layer;
    a.aterizat = true;
    if (window.CardFX) CardFX.land(layer, `rotate(${tilt}deg)`);
    if (a.efecte) { a.efecte(); a.efecte = null; }
  };
  if (macaoCanAnimate() && macaoRectOk(from) && macaoRectOk(to)) {
    CardFX.fly({ from, to, front: renderMacaoCardFace(card), duration: 420, lift: 56, spin: CardFX.rand(-38, 38), endRotate: tilt, onLand: aterizeaza });
  } else {
    aterizeaza();
  }
  return true;
}

function macaoPrimesteStarea(state) {
  const a = macaoAvans;
  if (a && state) {
    if (state.topDiscard && state.topDiscard.id === a.id) {
      // confirmată: cartea e deja pe talon; efectele (atac, stop…) vin acum
      macaoAvans = null;
      clearTimeout(a.timer);
      a.confirmat = true;
      const prev = macaoLastState;
      const topEl = document.getElementById('macao-top-discard');
      const efecte = () => { if (topEl && macaoCanAnimate()) macaoDiscardEffects(state, prev, topEl, 1); };
      if (a.aterizat) efecte(); else a.efecte = efecte;
    } else {
      // o stare care nu știe încă de cartea mea: o păstrăm până vine răspunsul
      a.amanata = state;
      return;
    }
  }
  applyMacaoState(state);
}

// serverul n-a primit cartea: se întoarce în mână, talonul rămâne cum era
function macaoAnuleazaAvans() {
  const a = macaoAvans;
  if (!a) return;
  macaoAvans = null;
  clearTimeout(a.timer);
  const topEl = document.getElementById('macao-top-discard');
  if (a.layer) {
    a.layer.remove();
    if (topEl && topEl.lastElementChild) topEl.lastElementChild.classList.remove('under');
  }
  macaoPrevTopDiscardId = a.prevTop;
  const st = a.amanata || macaoLastState;
  if (!st) return;
  // fără animații: cartea reapare pur și simplu la locul ei
  const status = macaoPrevStatus;
  macaoPrevStatus = null;
  applyMacaoState(st);
  if (macaoPrevStatus === null) macaoPrevStatus = status;
}

function macaoAttachCardTap(el, card) {
  // Use pointerup for instant response on mobile (no 300ms click delay)
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let handledByPointer = false;
  el.addEventListener('pointerdown', (e) => {
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    handledByPointer = false;
  }, { passive: true });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pointerId) return;
    const dx = Math.abs(e.clientX - startX);
    const dy = Math.abs(e.clientY - startY);
    if (dx > 15 || dy > 15) return;
    handledByPointer = true;
    e.preventDefault();
    macaoOnCardClick(card);
  });
  // Fallback click — only fires if pointerup didn't handle it
  el.addEventListener('click', (e) => {
    if (handledByPointer) { handledByPointer = false; return; }
    e.preventDefault();
    macaoOnCardClick(card);
  });
}

function macaoUpdatePairSelectionUI() {
  const playerHandEl = document.getElementById('macao-player-hand');
  if (!playerHandEl) return;
  const cards = playerHandEl.querySelectorAll('.macao-card-face[data-card-id]');
  const len = macaoSelectedForPairs.length;
  cards.forEach((el) => {
    const id = el.dataset.cardId;
    const idx = macaoSelectedForPairs.indexOf(id);
    el.classList.remove('macao-card-selected', 'macao-card-sel-yellow', 'macao-card-sel-red');
    if (idx !== -1) {
      el.classList.add('macao-card-selected');
      if (len === 1) {
        el.classList.add('macao-card-sel-yellow');
      } else if (idx === len - 1) {
        el.classList.add('macao-card-sel-red');
      } else {
        el.classList.add('macao-card-sel-yellow');
      }
    }
  });
}

function applyMacaoState(state) {
  if (!state) return;
  if (window.Masa) Masa.dinStare(state.masa);

  const prevState = macaoLastState;
  macaoLastState = state;

  const statusEl = document.getElementById('macao-status-text');
  const turnIndicator = document.getElementById('macao-turn-indicator');
  const attackInfo = document.getElementById('macao-attack-info');
  const oppNameEl = document.getElementById('macao-opponent-name');
  const oppHandEl = document.getElementById('macao-opponent-hand');
  const playerHandEl = document.getElementById('macao-player-hand');
  const drawCountEl = document.getElementById('macao-draw-count');
  const topDiscardEl = document.getElementById('macao-top-discard');
  const drawBtn = document.getElementById('macao-draw-btn');
  const overSection = document.getElementById('macao-over-section');
  const overText = document.getElementById('macao-over-text');
  const overRoom = document.getElementById('macao-over-room');

  if (oppNameEl) oppNameEl.textContent = state.opponentName || '…';

  if (state.status === 'waiting') {
    if (statusEl) {
      statusEl.textContent = state.opponentLeftName
        ? `I-am trimis o invitație lui ${state.opponentLeftName}. Așteptăm să intre 💌`
        : 'Așteptăm să intre și celălalt în joc 💌';
    }
  } else {
    // în joc și la final, textul de sus rămâne gol (totul se vede pe masă)
    if (statusEl) statusEl.textContent = '';
  }

  // pastila de rând: „Rândul tău” / „Rândul Georgianei”
  if (turnIndicator) {
    let text = '';
    if (state.status === 'waiting') text = 'Așteptăm să intre 💌';
    else if (state.status === 'active') text = state.yourTurn ? 'Rândul tău' : `Rândul ${macaoGenitiv(state.opponentName)}`;
    turnIndicator.textContent = text;
    turnIndicator.hidden = !text;
    turnIndicator.classList.toggle('macao-your-turn', state.status === 'active' && !!state.yourTurn);
  }
  // a venit rândul meu: un sunet scurt
  if (state.status === 'active' && state.yourTurn && prevState && prevState.status === 'active' &&
      !prevState.yourTurn && window.Sunet) {
    Sunet.play('tap', 0.35);
  }

  // insignele: ⚔️ +4 (atac) și ⏭ 2 ture (stai)
  if (attackInfo) {
    const insigne = [];
    if (state.attackActive && state.pendingDraw > 0) {
      insigne.push(['macao-insigna-atac', `⚔️ +${state.pendingDraw}`]);
    }
    if (state.turnsToSkip && state.turnsToSkip > 0) {
      const t = state.turnsToSkip;
      insigne.push(['macao-insigna-stai', `⏭ ${t === 1 ? '1 tură' : `${t} ture`}`]);
    }
    const cheie = insigne.map((i) => i[1]).join('|');
    if (attackInfo.dataset.cheie !== cheie) {
      attackInfo.dataset.cheie = cheie;
      attackInfo.innerHTML = '';
      insigne.forEach(([cls, text]) => {
        const el = document.createElement('span');
        el.className = `macao-insigna ${cls}`;
        el.textContent = text;
        attackInfo.appendChild(el);
      });
    }
    attackInfo.hidden = !insigne.length;
  }

  // ascundem fereastra de game over cand jocul nu este terminat
  if (overSection && state.status !== 'finished') {
    overSection.style.display = 'none';
  }

  // Animăm doar în timpul unui joc deja pornit (nu la intrare / reconectare / joc nou)
  const anim = { enabled: macaoPrevStatus === 'active' && macaoCanAnimate() };
  if (anim.enabled) {
    const deckSlot = document.querySelector('#macao-draw-pile .card-slot');
    anim.deckEl = deckSlot;
    anim.deckRect = deckSlot ? deckSlot.getBoundingClientRect() : null;
    anim.enabled = macaoRectOk(anim.deckRect);
  }
  macaoPrevStatus = state.status;

  let oppRemovedRects = [];
  if (oppHandEl) {
    oppRemovedRects = macaoRenderOpponentHand(oppHandEl, state.opponentCardCount || 0, anim);
  }

  let myRemoved = [];
  if (playerHandEl) {
    myRemoved = macaoRenderPlayerHand(playerHandEl, state.yourHand || [], anim);
    // Refacem evidențierea perechilor (dacă suntem în modul perechi)
    if (macaoPairMode) macaoUpdatePairSelectionUI();
  }

  if (drawCountEl) {
    drawCountEl.textContent = String(state.drawPileCount || 0);
  }

  if (topDiscardEl) {
    const newDiscardId = state.topDiscard ? state.topDiscard.id : null;
    if (newDiscardId !== macaoPrevTopDiscardId) {
      const seq = ++macaoDiscardSeq;
      const discardRect = topDiscardEl.getBoundingClientRect();

      // Ce zboară spre talon: cărțile mele jucate sau cele ale adversarului
      let flights = [];
      if (anim.enabled && state.topDiscard) {
        if (myRemoved.length) {
          flights = myRemoved
            .slice()
            .sort((x, y) => (x.id === newDiscardId) - (y.id === newDiscardId))
            .map((r) => ({ rect: r.rect, front: r.html, known: true }));
        } else if (oppRemovedRects.length) {
          const last = oppRemovedRects.length - 1;
          flights = oppRemovedRects.map((rect, i) => ({
            rect,
            // doar cartea de sus o știm; cea a adversarului se întoarce în zbor
            front: i === last ? renderMacaoCardFace(state.topDiscard) : renderMacaoCardBack(),
            back: renderMacaoCardBack(),
            flip: i === last ? 'toFront' : null,
            known: i === last,
          }));
        }
      }

      if (!flights.length) {
        // fără zbor (intrare, reconectare, joc nou): talonul are doar cartea de sus
        topDiscardEl.innerHTML = '';
        if (state.topDiscard) {
          const w = macaoMakeDiscardLayer(renderMacaoCardFace(state.topDiscard), 0);
          w.classList.add('macao-discard-reveal');
          topDiscardEl.appendChild(w);
        }
      } else {
        const topHtml = renderMacaoCardFace(state.topDiscard);
        flights.forEach((f, i) => {
          const last = i === flights.length - 1;
          const tilt = CardFX.rand(-10, 10);
          CardFX.fly({
            from: f.rect,
            to: discardRect,
            front: f.front,
            back: f.back,
            flip: f.flip || null,
            delay: i * 150,
            duration: 500,
            lift: 56,
            spin: CardFX.rand(-38, 38),
            endRotate: tilt,
            onLand: () => {
              if (seq !== macaoDiscardSeq && !last) return;
              if (!f.known && !last) return; // cartea ascunsă a adversarului nu rămâne pe talon
              const layer = macaoMakeDiscardLayer(last ? topHtml : f.front, tilt);
              if (seq === macaoDiscardSeq) {
                macaoPushDiscard(topDiscardEl, layer);
              } else {
                // între timp s-a mai jucat ceva: o punem dedesubt
                layer.classList.add('under');
                topDiscardEl.insertBefore(layer, topDiscardEl.lastElementChild);
              }
              CardFX.land(layer, `rotate(${tilt}deg)`);
              if (last) macaoDiscardEffects(state, prevState, topDiscardEl, flights.length);
            },
          });
        });
      }
      macaoPrevTopDiscardId = newDiscardId;
    }
  }

  // „Macao!” când cuiva îi mai rămâne o singură carte
  if (prevState && prevState.status === 'active' && state.status === 'active' && macaoCanAnimate()) {
    const myBefore = (prevState.yourHand || []).length;
    const myNow = (state.yourHand || []).length;
    if (myBefore > 1 && myNow === 1 && playerHandEl) {
      setTimeout(() => {
        CardFX.floatText(playerHandEl, 'Macao! 🎉', { color: '#fff1a8', size: '2.4rem', rise: -80 });
        if (window.Sunet) Sunet.play('macao');
        CardFX.burst(playerHandEl, { emojis: ['✨', '🌟', '🎉'], count: 10, spread: 110 });
      }, 550);
    }
    const oppBefore = prevState.opponentCardCount || 0;
    const oppNow = state.opponentCardCount || 0;
    if (oppBefore > 1 && oppNow === 1 && oppHandEl) {
      setTimeout(() => {
        CardFX.floatText(oppHandEl, 'Macao! 😱', { color: '#ffd1dc', size: '2.2rem' });
        if (window.Sunet) Sunet.play('macao');
      }, 550);
    }
  }

  // Afiseaza culoarea ceruta dupa un 7
  const demandedEl = document.getElementById('macao-demanded-suit');
  if (demandedEl) {
    if (state.demandedSuit && state.topDiscard && state.topDiscard.rank === '7') {
      const suitSymbols = { heart: '\u2665', diamond: '\u2666', club: '\u2663', spade: '\u2660' };
      const suitNames = { heart: 'Inim\u0103', diamond: 'Romb', club: 'Trefl\u0103', spade: 'Pic\u0103' };
      const isRed = state.demandedSuit === 'heart' || state.demandedSuit === 'diamond';
      demandedEl.innerHTML = `<span class="demanded-symbol ${isRed ? 'demanded-red' : 'demanded-black'}">${suitSymbols[state.demandedSuit]}</span>`;
      demandedEl.title = suitNames[state.demandedSuit] || '';
      demandedEl.style.display = 'flex';
      // culoarea tocmai a fost aleasă: simbolul apare cu un mic „pop”
      if ((!prevState || prevState.demandedSuit !== state.demandedSuit) && macaoCanAnimate()) {
        demandedEl.animate(
          [
            { transform: 'scale(0.2) rotate(-90deg)', opacity: 0 },
            { transform: 'scale(1.35) rotate(10deg)', opacity: 1, offset: 0.6 },
            { transform: 'scale(1) rotate(0deg)', opacity: 1 },
          ],
          { duration: 480, easing: 'ease-out' }
        );
        CardFX.ring(demandedEl, isRed ? 'rgba(255, 80, 80, 0.95)' : 'rgba(255, 255, 255, 0.95)', 90);
      }
    } else {
      demandedEl.style.display = 'none';
    }
  }

  if (drawBtn) {
    drawBtn.disabled = !(state.status === 'active' && state.yourTurn);
  }

  if (!state.yourTurn || state.status !== 'active' || state.pendingSuitChoice) {
    macaoPairMode = false;
    macaoSelectedForPairs = [];
  }

  const suitPickerEl = document.getElementById('macao-suit-picker');
  if (suitPickerEl) {
    suitPickerEl.style.display = state.pendingSuitChoice ? 'flex' : 'none';
  }

  const pairBtnEl = document.getElementById('macao-pairs-btn');
  const pairConfirmWrap = document.getElementById('macao-pair-confirm-wrap');
  if (pairBtnEl) {
    const showPairBtn = state.yourTurn && state.status === 'active' && !state.pendingSuitChoice && macaoHasPairsAndPlayable(state);
    pairBtnEl.style.display = showPairBtn && !macaoPairMode ? 'inline-block' : 'none';
  }
  if (pairConfirmWrap) {
    pairConfirmWrap.style.display = macaoPairMode ? 'flex' : 'none';
  }

  // În afara modului perechi nu rămâne nicio carte colorată / ridicată
  macaoUpdatePairSelectionUI();

  // cand primim un state "finished", afisam si fereastra de game over cu info de baza
  if (overSection && overText && state.status === 'finished') {
    overSection.style.display = 'block';
    // textul final este setat in handleMacaoGameOver; aici il schimbam doar
    // cand celalalt a iesit din joc
    if (state.opponentLeftName) {
      macaoTitluFinal(null);
      overText.textContent = `${state.opponentLeftName} a ieșit din joc`;
    }
    if (overRoom && macaoRoomCode) {
      overRoom.textContent = '';
    }
  }
}

function macaoCelebrate() {
  if (window.CardFX) CardFX.celebrate('Ai câștigat! 🏆');
}

function handleMacaoGameOver(msg) {
  if (!msg) return;

  // lăsăm ultima carte să aterizeze, apoi sărbătorim
  if (msg.winner === 'you') setTimeout(macaoCelebrate, 650);
  else if (msg.winner === 'opponent' && window.Sunet) setTimeout(() => Sunet.play('infrangere'), 650);

  if (typeof recordWin === 'function') {
    if (msg.winner === 'you') {
      recordWin('macao');
    }
  }

  const drawBtn = document.getElementById('macao-draw-btn');
  if (drawBtn) drawBtn.disabled = true;

  const overSection2 = document.getElementById('macao-over-section');
  const overText2 = document.getElementById('macao-over-text');
  if (overSection2 && overText2) {
    overSection2.style.display = 'block';
    const st = macaoLastState || {};
    const oppName = macaoNume(st.opponentName) || 'Celălalt';
    macaoTitluFinal(msg.winner);
    if (msg.winner === 'you') {
      const n = st.opponentCardCount || 0;
      overText2.textContent = n ? `${macaoDativ(oppName)} ${macaoCartiRamase(n)}` : '';
    } else if (msg.winner === 'opponent') {
      const n = (st.yourHand || []).length;
      overText2.textContent = n ? `Ț${macaoCartiRamase(n)}` : '';
    } else {
      overText2.textContent = '';
    }
  }
}

function macaoNume(n) {
  if (!n) return '';
  const l = String(n).toLowerCase();
  return l.charAt(0).toUpperCase() + l.slice(1);
}
// „Rândul Georgianei”, „Rândul lui Andrei”
function macaoGenitiv(n) {
  const nume = macaoNume(n) || 'celuilalt';
  if (nume === 'celuilalt') return nume;
  return /a$/i.test(nume) ? nume.slice(0, -1) + 'ei' : 'lui ' + nume;
}
// „Georgianei i-au rămas…”, „Lui Andrei i-au rămas…”
function macaoDativ(nume) {
  return /a$/i.test(nume) ? nume.slice(0, -1) + 'ei' : 'Lui ' + nume;
}
// „i-a rămas o carte” / „i-au rămas 3 cărți” / „i-au rămas 20 de cărți”
function macaoCartiRamase(n) {
  if (n === 1) return 'i-a rămas o carte';
  const r = n % 100;
  return `i-au rămas ${n}${r === 0 || r >= 20 ? ' de' : ''} cărți`;
}
// titlul ferestrei de final
function macaoTitluFinal(winner) {
  const sec = document.getElementById('macao-over-section');
  if (!sec) return;
  const titlu = sec.querySelector('.section-title');
  const icon = sec.querySelector('.win-icon');
  if (icon) icon.style.display = 'none';
  if (!titlu) return;
  if (winner === 'you') titlu.textContent = 'Felicitări 🎉';
  else if (winner === 'opponent') titlu.textContent = 'Data viitoare 💪';
  titlu.style.display = winner === 'you' || winner === 'opponent' ? '' : 'none';
}

function goBackToUniverse() {
  window.location.href = '../2222.html';
}

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'macao-lobby') {
    initMacaoLobby();
  } else if (page === 'macao-game') {
    initMacaoGame();
  }
});

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = macaoSocket;
  macaoSocket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = macaoConnectWebSocket();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
