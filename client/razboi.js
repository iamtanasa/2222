// client/razboi.js
// Logica de UI + WebSocket pentru jocul de carti Razboi (varianta cu numar)

let razboiSocket = null;
let razboiRoomCode = null;
let razboiPlayerName = null;
let razboiPendingCreateName = null;
let razboiLastState = null;
let razboiCanPlay = true;
let razboiCooldownTimer = null;
let razboiHideCardsTimer = null;
let _razReconnectTimer = null;
let _razReconnectDelay = 1000;
let _razPingInterval = null;

function razboiWsUrl() {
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

function _razStartPing() {
  _razStopPing();
  _razPingInterval = setInterval(() => {
    if (razboiSocket && razboiSocket.readyState === WebSocket.OPEN) {
      razboiSocket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _razStopPing() {
  if (_razPingInterval) { clearInterval(_razPingInterval); _razPingInterval = null; }
}
function _razScheduleReconnect() {
  if (_razReconnectTimer) return;
  _razReconnectTimer = setTimeout(() => {
    _razReconnectTimer = null;
    razboiConnectWebSocket().catch(() => {});
  }, _razReconnectDelay);
  _razReconnectDelay = Math.min(_razReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!razboiSocket || razboiSocket.readyState !== WebSocket.OPEN)) {
    _razReconnectDelay = 1000;
    razboiConnectWebSocket().catch(() => {});
  }
});

function razboiConnectWebSocket() {
  return new Promise((resolve, reject) => {
    if (razboiSocket && razboiSocket.readyState === WebSocket.OPEN) {
      return resolve(razboiSocket);
    }

    const url = razboiWsUrl();
    razboiSocket = new WebSocket(url);

    razboiSocket.onopen = () => {
      _razReconnectDelay = 1000;
      _razStartPing();
      if (razboiRoomCode && razboiPlayerName) {
        razboiSend({ type: 'razboi_join_room', roomCode: razboiRoomCode, playerName: razboiPlayerName });
      }
      resolve(razboiSocket);
    };

    razboiSocket.onerror = (err) => {
      console.error('WS error (razboi)', err);
      const statusEl =
        document.getElementById('razboi-status-text') || document.getElementById('razboi-lobby-status');
      if (statusEl) statusEl.textContent = 'Se reconectează la server...';
      reject(err);
    };

    razboiSocket.onclose = () => {
      _razStopPing();
      const statusEl =
        document.getElementById('razboi-status-text') || document.getElementById('razboi-lobby-status');
      if (statusEl) statusEl.textContent = 'Conexiune pierdută. Se reconectează...';
      _razScheduleReconnect();
    };

    razboiSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'pong') return;
        handleRazboiServerMessage(message);
      } catch (e) {
        console.error('Mesaj JSON invalid de la server (razboi)', e);
      }
    };
  });
}

function razboiSend(msg) {
  if (!razboiSocket || razboiSocket.readyState !== WebSocket.OPEN) {
    const statusEl =
      document.getElementById('razboi-status-text') || document.getElementById('razboi-lobby-status');
    if (statusEl) statusEl.textContent = 'Nu ești conectat la server.';
    return;
  }
  razboiSocket.send(JSON.stringify(msg));
}

function handleRazboiServerMessage(message) {
  const page = document.body.dataset.page;

  // celălalt a schimbat masa (sau confirmarea schimbării noastre)
  if (message.type === 'masa') {
    if (window.Masa) Masa.aplica(message.masa);
    return;
  }

  if (message.type === 'razboi_room_created') {
    if (page === 'razboi-lobby' && razboiPendingCreateName) {
      const roomCode = message.roomCode;
      window.location.href = `razboi-game.html?room=${roomCode}&player=${encodeURIComponent(
        razboiPendingCreateName
      )}`;
    }
    return;
  }

  if (page === 'razboi-game') {
    switch (message.type) {
      case 'razboi_state':
        applyRazboiState(message.state);
        break;
      case 'razboi_error': {
        // mesaj scurt care dispare singur, în loc de alert() care bloca jocul
        if (window.CardFX) CardFX.toast(message.message);
        else alert(message.message);
        const statusEl = document.getElementById('razboi-status-text');
        if (statusEl) statusEl.textContent = message.message || '';
        break;
      }
      case 'razboi_game_over':
        handleRazboiGameOver(message);
        break;
      default:
        break;
    }
  } else if (page === 'razboi-lobby') {
    if (message.type === 'razboi_error') {
      alert(message.message);
      const lobbyStatus = document.getElementById('razboi-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = message.message || '';
    }
  }
}

// --------------------------------------------------
// LOBBY
// --------------------------------------------------

function initRazboiLobby() {
  const nameInput = document.getElementById('razboi-player-name');
  const createBtn = document.getElementById('razboi-create-room');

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

    razboiPendingCreateName = name;
    try {
      await razboiConnectWebSocket();
      razboiSend({ type: 'razboi_create_room' });
      const lobbyStatus = document.getElementById('razboi-lobby-status');
      if (lobbyStatus) lobbyStatus.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// --------------------------------------------------
// GAME
// --------------------------------------------------

// Cărțile sunt în client/cards/*.webp (~10 KB fiecare, față de ~140 KB PNG).
const RAZBOI_CARD_DIR = 'cards/';
const RAZBOI_PNG_DIR = '../server/node_modules/svg-cards/png/2x/';

function razboiCardName(card) {
  if (!card) return '';
  const { suit, rank } = card;
  let rankId = '';
  if (rank === 'J') rankId = 'jack';
  else if (rank === 'Q') rankId = 'queen';
  else if (rank === 'K') rankId = 'king';
  else if (rank === 'A') rankId = '1';
  else rankId = String(rank);
  return `${suit}_${rankId}`;
}

function razboiPngPathForCard(card) {
  const name = razboiCardName(card);
  return name ? `${RAZBOI_CARD_DIR}${name}.webp` : '';
}

function razboiImgHtml(name, alt) {
  return `<img class="card-img" src="${RAZBOI_CARD_DIR}${name}.webp" ` +
    `onerror="this.onerror=null;this.src='${RAZBOI_PNG_DIR}${name}.png'" ` +
    `alt="${alt}" draggable="false" decoding="async" />`;
}

function razboiBackHtml() {
  return razboiImgHtml('back-red', 'back');
}

function renderRazboiCardFace(card) {
  const name = razboiCardName(card);
  if (!name) return '';
  return `<div class="razboi-card-reveal" data-card-id="${card.suit}_${card.rank}">${razboiImgHtml(name, 'card')}</div>`;
}

// Track displayed cards to avoid re-animating unchanged ones
let razboiLastYouCardId = null;
let razboiLastOppCardId = null;
let razboiPrevInWar = false;
let razboiPrevStatus = null;
let razboiPendingCollect = null; // cărțile rundei trecute, care trebuie strânse

function razboiCanAnimate() {
  return !!window.CardFX && CardFX.canAnimate();
}

// Pune o carte pe masă. În război cărțile se adună într-un teanc ușor decalat.
// Cu animație, cartea zboară din pachet și se întoarce cu fața în sus.
function razboiPlaceCard(slotEl, deckEl, card, stack, animate) {
  if (!stack) slotEl.innerHTML = '';
  const holder = document.createElement('div');
  holder.innerHTML = renderRazboiCardFace(card);
  const el = holder.firstElementChild;
  if (!el) return null;

  const n = Math.min(slotEl.children.length, 4);
  if (stack && n) {
    const dx = n * 5;
    const dy = -n * 4;
    el.style.left = `${dx}px`;
    el.style.right = `${-dx}px`;
    el.style.top = `${dy}px`;
    el.style.bottom = `${-dy}px`;
  }
  while (slotEl.children.length >= 6) slotEl.firstElementChild.remove();

  if (animate && deckEl) {
    el.classList.add('razboi-no-anim');
    el.style.visibility = 'hidden';
    slotEl.appendChild(el);
    CardFX.bump(deckEl, 0.9);
    CardFX.fly({
      from: deckEl,
      to: el,
      front: razboiImgHtml(razboiCardName(card), 'card'),
      back: razboiBackHtml(),
      flip: 'toFront',
      duration: 520,
      lift: 48,
      spin: CardFX.rand(-14, 14),
      onLand: () => {
        el.style.visibility = '';
        CardFX.land(el);
        CardFX.burst(el, { count: 6, spread: 50 });
      },
    });
  } else {
    slotEl.appendChild(el);
  }
  return el;
}

// Strânge cărțile de pe masă: zboară, întorcându-se cu spatele, în pachetul câștigătorului.
function razboiCollect(winner) {
  const youSlot = document.getElementById('razboi-you-last');
  const oppSlot = document.getElementById('razboi-opponent-last');
  const youDeck = document.getElementById('razboi-you-deck');
  const oppDeck = document.getElementById('razboi-opponent-deck');
  if (!youSlot || !oppSlot) return;

  const cards = [...Array.from(oppSlot.children), ...Array.from(youSlot.children)];
  const flights = razboiCanAnimate() && winner
    ? cards.map((c) => ({ rect: c.getBoundingClientRect(), html: c.innerHTML }))
    : [];
  oppSlot.innerHTML = '';
  youSlot.innerHTML = '';
  razboiLastYouCardId = null;
  razboiLastOppCardId = null;
  if (!flights.length) return;

  const target = winner === 'you' ? youDeck : oppDeck;
  const countEl = document.getElementById(winner === 'you' ? 'razboi-you-count' : 'razboi-opponent-count');
  flights.forEach((f, i) => {
    const last = i === flights.length - 1;
    CardFX.fly({
      from: f.rect,
      to: target,
      front: f.html,
      back: razboiBackHtml(),
      flip: 'toBack',
      delay: i * 70,
      duration: 460,
      lift: 34,
      spin: CardFX.rand(-20, 20),
      onLand: last
        ? () => {
            CardFX.bump(target, 0.86);
            if (countEl) CardFX.bump(countEl, 1.4);
          }
        : null,
    });
  });
}

function initRazboiGame() {
  if (window.Masa) Masa.conecteaza(razboiSend);
  const params = new URLSearchParams(window.location.search);
  razboiRoomCode = (params.get('room') || '').toUpperCase();
  razboiPlayerName = params.get('player') || 'Anonim';

  const roomDisplay = document.getElementById('razboi-room-code-display');
  const youNameEl = document.getElementById('razboi-you-name');
  if (roomDisplay) roomDisplay.textContent = razboiRoomCode || '-';
  if (youNameEl) youNameEl.textContent = razboiPlayerName;

  const backTop = document.getElementById('razboi-back-top');
  if (backTop) {
    backTop.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  const youDeck = document.getElementById('razboi-you-deck');
  if (youDeck) {
    youDeck.addEventListener('click', () => {
      if (!razboiLastState || razboiLastState.status !== 'active') return;
      if (!razboiCanPlay) return;
      razboiCanPlay = false;
      if (window.CardFX) CardFX.bump(youDeck, 0.9);
      razboiSend({ type: 'razboi_play_round' });
    });
  }

  const playAgainOverlay = document.getElementById('razboi-play-again-overlay');
  if (playAgainOverlay) {
    playAgainOverlay.addEventListener('click', () => {
      razboiSend({ type: 'razboi_play_again' });
    });
  }

  const homeOverlay = document.getElementById('razboi-home-overlay');
  if (homeOverlay) {
    homeOverlay.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }

  // Descărcăm toate cărțile din timp, ca să apară instant, fără clipire
  if (window.CardFX) {
    CardFX.preload(CardFX.allCardNames().map((n) => `${RAZBOI_CARD_DIR}${n}.webp`));
  }

  razboiConnectWebSocket()
    .then(() => {
      razboiSend({
        type: 'razboi_join_room',
        roomCode: razboiRoomCode,
        playerName: razboiPlayerName,
      });
    })
    .catch(() => {});
}

function applyRazboiState(state) {
  if (!state) return;
  if (window.Masa) Masa.dinStare(state.masa);

  razboiLastState = state;

  const statusEl = document.getElementById('razboi-status-text');
  const oppNameEl = document.getElementById('razboi-opponent-name');
  const youNameEl = document.getElementById('razboi-you-name');
  const oppLastEl = document.getElementById('razboi-opponent-last');
  const youLastEl = document.getElementById('razboi-you-last');
  const oppCountEl = document.getElementById('razboi-opponent-count');
  const youCountEl = document.getElementById('razboi-you-count');
  const overSection = document.getElementById('razboi-over-section');
  const overRoom = document.getElementById('razboi-over-room');

  if (oppNameEl) oppNameEl.textContent = state.opponentName || '…';
  if (youNameEl && state.youName) youNameEl.textContent = state.youName;

  if (statusEl) {
    if (state.status === 'waiting') {
      statusEl.textContent = state.opponentLeftName
        ? `I-am trimis o invitație lui ${state.opponentLeftName}. Așteptăm să intre 💌`
        : 'Așteptăm să intre și celălalt în joc 💌';
    } else {
      // în joc și la final, textul de sus rămâne gol (totul se vede pe masă)
      statusEl.textContent = '';
    }
  }

  const oppDeckEl = document.getElementById('razboi-opponent-deck');
  const youDeckEl = document.getElementById('razboi-you-deck');
  const layoutEl = document.querySelector('.razboi-layout');

  const prevInWar = razboiPrevInWar;
  razboiPrevInWar = !!state.inWar;
  const animate = razboiPrevStatus === 'active' && razboiCanAnimate();
  razboiPrevStatus = state.status;
  // în război (și la cartea care îl decide) cărțile se adună în teanc
  const stack = prevInWar || !!state.inWar;

  const newOppId = state.lastOpponentCard ? `${state.lastOpponentCard.suit}_${state.lastOpponentCard.rank}` : null;
  const newYouId = state.lastYouCard ? `${state.lastYouCard.suit}_${state.lastYouCard.rank}` : null;
  const cardsChanged = newOppId !== razboiLastOppCardId || newYouId !== razboiLastYouCardId;

  // Cărțile rundei trecute încă sunt pe masă: le strângem înainte de cele noi
  if (razboiPendingCollect && cardsChanged) {
    const w = razboiPendingCollect.winner;
    razboiPendingCollect = null;
    razboiCollect(animate ? w : null);
  }

  if (oppLastEl && newOppId !== razboiLastOppCardId) {
    if (!state.lastOpponentCard) oppLastEl.innerHTML = '';
    else razboiPlaceCard(oppLastEl, oppDeckEl, state.lastOpponentCard, stack, animate);
    razboiLastOppCardId = newOppId;
  }

  if (youLastEl && newYouId !== razboiLastYouCardId) {
    if (!state.lastYouCard) youLastEl.innerHTML = '';
    else razboiPlaceCard(youLastEl, youDeckEl, state.lastYouCard, stack, animate);
    razboiLastYouCardId = newYouId;
  }

  // Apply win/lose glow after both cards are visible
  if (cardsChanged && state.lastYouCard && state.lastOpponentCard && !state.inWar) {
    const result = state.roundWinner;
    const wonWar = prevInWar;
    setTimeout(() => {
      const youCards = youLastEl ? youLastEl.querySelectorAll('.razboi-card-reveal') : [];
      const oppCards = oppLastEl ? oppLastEl.querySelectorAll('.razboi-card-reveal') : [];
      const youCard = youCards[youCards.length - 1];
      const oppCard = oppCards[oppCards.length - 1];
      const total = youCards.length + oppCards.length;
      const winCard = result === 'you' ? youCard : result === 'opponent' ? oppCard : null;
      if (result === 'you') {
        if (youCard) youCard.classList.add('razboi-win');
        if (oppCard) oppCard.classList.add('razboi-lose');
      } else if (result === 'opponent') {
        if (oppCard) oppCard.classList.add('razboi-win');
        if (youCard) youCard.classList.add('razboi-lose');
      }
      if (winCard && window.Sunet) Sunet.play(result === 'you' ? 'castig' : 'pune');
      if (winCard && razboiCanAnimate()) {
        CardFX.ring(winCard, 'rgba(255, 209, 102, 0.95)');
        CardFX.burst(winCard, wonWar
          ? { emojis: ['🏆', '⭐', '✨'], count: 12, spread: 110 }
          : { colors: ['#ffd166', '#fff3c4', '#ffffff'], count: 10, spread: 70 });
        CardFX.floatText(winCard, `+${total}`, { color: result === 'you' ? '#c8ffb0' : '#ffd1dc', offsetY: -20 });
      }
    }, animate ? 620 : 500);
  }

  // Intrarea în război: fulger roșu, cutremur și text mare
  if (state.inWar && !prevInWar && animate) {
    setTimeout(() => {
      const centerInfo = document.querySelector('.razboi-center-info');
      if (window.Sunet) Sunet.play('razboi');
      CardFX.flash('rgba(255, 40, 40, 1)', 0.32);
      CardFX.shake(layoutEl, 10);
      CardFX.floatText(centerInfo || layoutEl, '⚔️ RĂZBOI!', { color: '#ff6b6b', size: '2.8rem', duration: 1600 });
      CardFX.burst(centerInfo || layoutEl, { emojis: ['⚔️', '💥', '🔥'], count: 12, spread: 130 });
    }, 560);
  }

  // War shake effect
  if (state.inWar) {
    const centerInfo = document.querySelector('.razboi-center-info');
    if (centerInfo) {
      centerInfo.classList.remove('razboi-war-shake');
      void centerInfo.offsetWidth; // force reflow
      centerInfo.classList.add('razboi-war-shake');
    }
  }

  if (oppCountEl) oppCountEl.textContent = String(state.opponentDeckCount || 0);
  if (youCountEl) youCountEl.textContent = String(state.yourDeckCount || 0);
  razboiPastila(state, false);

  // controlam cand mai putem apasa si cand se ascund ultimele carti
  if (razboiCooldownTimer) {
    clearTimeout(razboiCooldownTimer);
    razboiCooldownTimer = null;
  }
  if (razboiHideCardsTimer) {
    clearTimeout(razboiHideCardsTimer);
    razboiHideCardsTimer = null;
  }

  if (state.status === 'active') {
    if (state.inWar) {
      // in razboi: nu ascundem cartile automat si nu blocam apasarile
      razboiCanPlay = true;
    } else {
      const bothCardsVisible = !!(state.lastYouCard && state.lastOpponentCard);

      if (bothCardsVisible) {
        // runda normala: afisam ambele carti 2 secunde, apoi dispar
        razboiCanPlay = false;
        razboiCooldownTimer = setTimeout(() => {
          razboiCanPlay = true;
        }, 2000);

        // după 2 secunde cărțile zboară în pachetul câștigătorului; dacă între timp
        // adversarul trage deja, le strângem atunci (vezi razboiPendingCollect)
        razboiPendingCollect = { winner: state.roundWinner };
        razboiHideCardsTimer = setTimeout(() => {
          const pending = razboiPendingCollect;
          razboiPendingCollect = null;
          razboiCollect(pending ? pending.winner : null);
          razboiPastila(razboiLastState, true);
        }, 2000);
      } else {
        // doar o singura carte intoarsa in runda normala
        razboiCanPlay = true;
      }
    }
  } else {
    razboiCanPlay = false;
  }

  if (overSection && state.status !== 'finished') {
    overSection.style.display = 'none';
  }

  // celălalt a ieșit: arătăm „Joacă din nou” (îi trimite o invitație) și „Acasă”
  if (overSection && state.status === 'finished' && state.opponentLeftName) {
    overSection.style.display = 'block';
    const overText = document.getElementById('razboi-over-text');
    if (overText) {
      razboiTitluFinal(null);
      overText.textContent = `${state.opponentLeftName} a ieșit din joc`;
    }
  }

  if (overRoom && razboiRoomCode) {
    overRoom.textContent = '';
  }
}

function handleRazboiGameOver(msg) {
  if (!msg) return;

  if (typeof recordWin === 'function') {
    if (msg.winner === 'you') {
      recordWin('razboi');
    }
  }

  const statusEl = document.getElementById('razboi-status-text');
  const overSection = document.getElementById('razboi-over-section');
  const overText = document.getElementById('razboi-over-text');
  const overRoom = document.getElementById('razboi-over-room');

  const oppName = msg.opponentName || (razboiLastState && razboiLastState.opponentName) || 'Adversarul';

  if (statusEl) statusEl.textContent = '';

  razboiCanPlay = false;

  if (msg.winner === 'you' && window.CardFX) setTimeout(() => CardFX.celebrate('Ai câștigat! 🏆'), 700);
  else if (msg.winner === 'opponent' && window.Sunet) setTimeout(() => Sunet.play('infrangere'), 700);

  if (overSection && overText) {
    overSection.style.display = 'block';
    razboiTitluFinal(msg.winner);
    if (msg.winner === 'you') overText.textContent = 'Ai strâns toate cărțile 🃏';
    else if (msg.winner === 'opponent') overText.textContent = `${razboiNume(oppName)} a strâns toate cărțile`;
    else overText.textContent = '';
    if (overRoom && razboiRoomCode) {
      overRoom.textContent = '';
    }
  }
}

function razboiNume(n) {
  if (!n) return '';
  const l = String(n).toLowerCase();
  return l.charAt(0).toUpperCase() + l.slice(1);
}
// „Georgianei”, „lui Andrei”
function razboiGenitiv(n) {
  const nume = razboiNume(n);
  if (!nume) return 'celuilalt';
  return /a$/i.test(nume) ? nume.slice(0, -1) + 'ei' : 'lui ' + nume;
}

// Pastila din mijlocul mesei („Atinge pachetul”, „Runda ta”, „Război!”) și insignele
// de lângă ea (🃏 cărți în joc, „Mai trage 3”). Se calculează din starea jocului,
// nu din textul serverului. `stranse` = cărțile rundei tocmai au zburat la câștigător.
function razboiPastila(state, stranse) {
  const pill = document.getElementById('razboi-message');
  const insigne = document.getElementById('razboi-insigne');
  if (!pill || !state) return;
  let text = '';
  let tip = ''; // '' discret · 'eu' (e rândul meu, roșu) · 'razboi' (negru)
  const opp = razboiGenitiv(state.opponentName);
  const lista = [];

  if (state.status === 'waiting') {
    text = 'Așteptăm să intre 💌';
  } else if (state.status === 'active') {
    const eu = !!state.lastYouCard;
    const el = !!state.lastOpponentCard;
    if (state.inWar) {
      text = '⚔️ Război!';
      tip = 'razboi';
      if (state.requiredPresses > 0) lista.push(['macao-insigna-stai', `Mai trage ${state.requiredPresses}`]);
    } else if (eu && el && !stranse) {
      const razboi = /^Razboiul a fost/.test(state.message || '');
      if (state.roundWinner === 'you') { text = razboi ? 'Ai câștigat războiul 🏆' : 'Runda ta ✨'; tip = 'eu'; }
      else text = razboi ? `Războiul ${opp}` : `Runda ${opp}`;
    } else if (eu && !el) {
      text = `Așteptăm cartea ${opp}`;
    } else {
      text = 'Atinge pachetul';
      tip = 'eu';
    }
    if (state.battleSize > 0) {
      lista.unshift(['macao-insigna-atac', `🃏 ${state.battleSize}`]);
    }
  }

  pill.textContent = text;
  pill.hidden = !text;
  pill.classList.toggle('razboi-pill-eu', tip === 'eu');
  pill.classList.toggle('razboi-pill-razboi', tip === 'razboi');

  if (insigne) {
    const cheie = lista.map((i) => i[1]).join('|');
    if (insigne.dataset.cheie !== cheie) {
      insigne.dataset.cheie = cheie;
      insigne.innerHTML = '';
      lista.forEach(([cls, t]) => {
        const b = document.createElement('span');
        b.className = `macao-insigna ${cls}`;
        b.textContent = t;
        insigne.appendChild(b);
      });
    }
    insigne.hidden = !lista.length;
  }
}

function razboiTitluFinal(winner) {
  const sec = document.getElementById('razboi-over-section');
  if (!sec) return;
  const titlu = sec.querySelector('.section-title');
  const icon = sec.querySelector('.win-icon');
  if (icon) icon.style.display = 'none';
  if (!titlu) return;
  if (winner === 'you') titlu.textContent = 'Felicitări 🎉';
  else if (winner === 'opponent') titlu.textContent = 'Data viitoare 💪';
  titlu.style.display = winner === 'you' || winner === 'opponent' ? '' : 'none';
}

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'razboi-lobby') {
    initRazboiLobby();
  } else if (page === 'razboi-game') {
    initRazboiGame();
  }
});

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = razboiSocket;
  razboiSocket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = razboiConnectWebSocket();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
