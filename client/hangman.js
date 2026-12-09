'use strict';

// Client JS pentru Spanzuratoarea 2-jucatori

let hangmanSocket = null;
let hangmanRoomCode = null;
let hangmanPlayerName = null;
let hangmanRole = null; // 'setter' sau 'guesser'
let hangmanLastState = null;
let _hgReconnectTimer = null;
let _hgReconnectDelay = 1000;
let _hgPingInterval = null;

// Helper: detalii utilizator logat (refolosim dacă există getLoggedInUser)
function hgGetLoggedInUser() {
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

function hgFormatPlayerName(name) {
  if (!name) return '';
  const lower = name.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function hangmanWsUrl() {
  const host = window.location.hostname;
  // Local (calculator sau telefon în aceeași rețea Wi-Fi): serverul pornit pe calculator
  const isLocal = host === 'localhost' || host === '127.0.0.1' ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

  // În producție folosim același server WebSocket de pe Render
  if (!isLocal) {
    return 'wss://two222-h9x4.onrender.com';
  }

  // Local: ne conectăm la serverul pornit manual pe 8080
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const localHost = host || 'localhost';
  const port = 8080;
  return `${protocol}://${localHost}:${port}`;
}

function _hgStartPing() {
  _hgStopPing();
  _hgPingInterval = setInterval(() => {
    if (hangmanSocket && hangmanSocket.readyState === WebSocket.OPEN) {
      hangmanSocket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 20000);
}
function _hgStopPing() {
  if (_hgPingInterval) { clearInterval(_hgPingInterval); _hgPingInterval = null; }
}
function _hgScheduleReconnect() {
  if (_hgReconnectTimer) return;
  _hgReconnectTimer = setTimeout(() => {
    _hgReconnectTimer = null;
    hangmanConnect().catch(() => {});
  }, _hgReconnectDelay);
  _hgReconnectDelay = Math.min(_hgReconnectDelay * 2, 15000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!hangmanSocket || hangmanSocket.readyState !== WebSocket.OPEN)) {
    _hgReconnectDelay = 1000;
    hangmanConnect().catch(() => {});
  }
});

function hangmanConnect() {
  return new Promise((resolve, reject) => {
    if (hangmanSocket && hangmanSocket.readyState === WebSocket.OPEN) {
      return resolve(hangmanSocket);
    }

    const url = hangmanWsUrl();
    hangmanSocket = new WebSocket(url);

    hangmanSocket.onopen = () => {
      _hgReconnectDelay = 1000;
      _hgStartPing();
      if (hangmanRoomCode && hangmanPlayerName) {
        hangmanSend({ type: 'hangman_join_room', roomCode: hangmanRoomCode, playerName: hangmanPlayerName });
      }
      resolve(hangmanSocket);
    };

    hangmanSocket.onerror = (err) => {
      console.error('WS error (hangman)', err);
      const statusEl =
        document.getElementById('hangman-status-text') ||
        document.getElementById('hangman-lobby-status');
      if (statusEl)
        statusEl.textContent = 'Se reconectează la server...';
      reject(err);
    };

    hangmanSocket.onclose = () => {
      _hgStopPing();
      const statusEl =
        document.getElementById('hangman-status-text') ||
        document.getElementById('hangman-lobby-status');
      if (statusEl) statusEl.textContent = 'Conexiune pierdută. Se reconectează...';
      _hgScheduleReconnect();
    };

    hangmanSocket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'pong') return;
        handleHangmanMessage(msg);
      } catch (e) {
        console.error('Mesaj JSON invalid (hangman)', e);
      }
    };
  });
}

function hangmanSend(msg) {
  if (!hangmanSocket || hangmanSocket.readyState !== WebSocket.OPEN) {
    const statusEl =
      document.getElementById('hangman-status-text') ||
      document.getElementById('hangman-lobby-status');
    if (statusEl) statusEl.textContent = 'Nu esti conectat la server.';
    return;
  }
  hangmanSocket.send(JSON.stringify(msg));
}

function handleHangmanMessage(msg) {
  const page = document.body.dataset.page;

  if (msg.type === 'hangman_room_created') {
    if (page === 'hangman-lobby') {
      const roomCode = msg.roomCode;
      window.location.href = `hangman-game.html?room=${roomCode}&player=${encodeURIComponent(
        hangmanPlayerName || 'Anonim'
      )}`;
    }
    return;
  }

  if (page === 'hangman-lobby') {
    if (msg.type === 'hangman_error') {
      const el = document.getElementById('hangman-lobby-status');
      if (el) el.textContent = msg.message;
      alert(msg.message);
    }
    return;
  }

  if (page === 'hangman-game') {
    switch (msg.type) {
      case 'hangman_state':
        applyHangmanState(msg.state);
        break;
      case 'hangman_error':
        alert(msg.message);
        const st = document.getElementById('hangman-status-text');
        if (st) st.textContent = msg.message;
        break;
      case 'hangman_game_over':
        handleHangmanGameOver(msg);
        break;
      default:
        console.warn('Mesaj hangman necunoscut:', msg.type);
    }
  }
}

// LOBBY

function initHangmanLobby() {
  const nameInput = document.getElementById('hangman-player-name');
  const createBtn = document.getElementById('hangman-create-room');

  // Completăm automat numele dacă utilizatorul este logat
  const user = hgGetLoggedInUser();
  if (user && nameInput) {
    nameInput.value = hgFormatPlayerName(user.name);
  }

  createBtn.addEventListener('click', async () => {
    const name = (nameInput.value || '').trim();
    if (!name) {
      alert('Te rog sa introduci un nume.');
      return;
    }
    hangmanPlayerName = name;
    try {
      await hangmanConnect();
      hangmanSend({ type: 'hangman_create_room' });
      const st = document.getElementById('hangman-lobby-status');
      if (st) st.textContent = 'Pornim jocul...';
    } catch (_) {}
  });
}

// GAME

function initHangmanGame() {
  const params = new URLSearchParams(window.location.search);
  hangmanRoomCode = (params.get('room') || '').toUpperCase();
  hangmanPlayerName = params.get('player') || 'Anonim';

  { const rd = document.getElementById('hangman-room-code-display'); if (rd) rd.textContent = hangmanRoomCode || '-'; }
  { const yn = document.getElementById('hangman-you-name'); if (yn) yn.textContent = hangmanPlayerName; }

  hangmanConnect()
    .then(() => {
      hangmanSend({
        type: 'hangman_join_room',
        roomCode: hangmanRoomCode,
        playerName: hangmanPlayerName,
      });
    })
    .catch(() => {});

  const setWordBtn = document.getElementById('hangman-set-word');
  const playAgainBtn = document.getElementById('hangman-play-again');
  const homeBtn = document.getElementById('hangman-home');

  if (setWordBtn) {
    setWordBtn.addEventListener('click', onHangmanSetWord);
  }
  const wordInput = document.getElementById('hangman-secret-word');
  if (wordInput) {
    wordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') onHangmanSetWord(); });
  }
  if (playAgainBtn) {
    playAgainBtn.addEventListener('click', () => {
      if (!hangmanRoomCode) return;
      hangmanSend({ type: 'hangman_play_again' });
    });
  }
  if (homeBtn) {
    homeBtn.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  }
}

function applyHangmanState(state) {
  if (!state) return;
  hangmanLastState = state;
  hangmanRole = state.role;

  const statusEl = document.getElementById('hangman-status-text');
  const roleInfo = document.getElementById('hangman-role-info');
  const opponentEl = document.getElementById('hangman-opponent-name');
  const wordSection = document.getElementById('hangman-word-section');
  const gameSection = document.getElementById('hangman-game-section');
  const overSection = document.getElementById('hangman-over-section');
  const turnInfo = document.getElementById('hangman-turn-info');
  const letterGrid = document.getElementById('hangman-letter-grid');
  const infoSection = document.getElementById('hangman-info-section');
  const prevState = hangmanLastScene;

  if (opponentEl) opponentEl.textContent = state.opponentName || '';

  // un singur mesaj scurt, diferit pentru cel care alege și cel care ghicește
  const isSetter = hangmanRole === 'setter';
  const other = state.opponentName || state.opponentLeftName || 'celălalt';
  let statusText = '';
  let askWord = false;
  switch (state.status) {
    case 'waiting':
      if (isSetter && !state.secretWordSet) { statusText = 'Alege cuvântul secret'; askWord = true; }
      else if (state.opponentLeftName) statusText = `I-am trimis o invitație lui ${state.opponentLeftName}. Așteptăm să intre 💌`;
      else statusText = 'Așteptăm să intre și celălalt 💌';
      break;
    case 'waiting_word':
      if (isSetter) { statusText = `Alege cuvântul pe care îl ghicește ${other}`; askWord = true; }
      else statusText = `${other} alege cuvântul`;
      break;
    case 'opponent_left':
      statusText = `${other} a ieșit din joc.`;
      break;
    default:
      statusText = '';
  }
  // propoziția începe mereu cu literă mare (ex: „Celălalt a ieșit din joc.”)
  if (statusText) statusText = statusText.charAt(0).toUpperCase() + statusText.slice(1);
  if (statusEl) statusEl.textContent = statusText;
  if (roleInfo) roleInfo.textContent = '';
  if (turnInfo) turnInfo.textContent = '';

  // în timpul jocului rămân doar scena, cuvântul și tastatura
  if (infoSection) {
    infoSection.style.display = statusText ? '' : 'none';
    infoSection.classList.toggle('hg-setup-wait', !askWord && state.status !== 'opponent_left');
  }
  if (wordSection) {
    const wasHidden = wordSection.style.display === 'none';
    wordSection.style.display = askWord ? '' : 'none';
    if (askWord && wasHidden) {
      const inp = document.getElementById('hangman-secret-word');
      if (inp) { inp.value = ''; setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (_) {} }, 50); }
    }
  }

  if (gameSection && overSection) {
    if (state.status === 'active') {
      gameSection.style.display = 'block';
      overSection.style.display = 'none';
    } else if (state.status === 'finished') {
      gameSection.style.display = 'block';
      overSection.style.display = 'block';
    } else if (state.status === 'opponent_left') {
      gameSection.style.display = 'none';
      overSection.style.display = 'block';
      // „Joacă din nou” îi trimite o invitație celui care a ieșit
      const overText = document.getElementById('hangman-over-text');
      if (overText) overText.textContent = 'Apasă „Joacă din nou” și îi trimitem o invitație.';
      const reveal = document.getElementById('hangman-reveal-word');
      if (reveal) reveal.textContent = '';
    } else {
      gameSection.style.display = 'none';
      overSection.style.display = 'none';
    }
  }

  // tastatura A-Z: cel care ghicește apasă; cel care a ales cuvântul doar privește
  // (vede ce litere a încercat celălalt, fără să poată apăsa)
  if (letterGrid) {
    letterGrid.style.display = state.status === 'active' ? 'flex' : 'none';
    letterGrid.classList.toggle('doar-privire', hangmanRole !== 'guesser');
  }

  // actualizam afisarea cuvantului si a literelor
  renderHangmanWord(state.maskedWord || '', state.secretWordVisible || false);
  renderHangmanLetters(state);
  hgSyncScene(state, prevState);
}

// ---------------------------------------------------------------- SCENA
// Cine e spânzurat și cine vine să-l salveze: cel care ghicește îl salvează
// pe celălalt (când ghicește Georgiana, e spânzurat Andrei, și invers).
let hangmanLastScene = null;
let hangmanPendingEnd = null; // 'win' | 'lose', primit înainte de starea finală

function hgPeople(state) {
  const me = state.youName || hangmanPlayerName || '';
  const other = state.opponentName || '';
  const guesserName = state.role === 'guesser' ? me : other;
  const setterName = state.role === 'guesser' ? other : me;
  const variant = typeof state.headVariant === 'number' ? state.headVariant : 0;
  const S = window.HangmanScene;
  return {
    hanged: { name: setterName, head: S.headFor(setterName, variant) },
    rescuer: { name: guesserName, head: S.headFor(guesserName, variant === 1 ? 0 : 1) },
  };
}

function hgSyncScene(state, prev) {
  const S = window.HangmanScene;
  const box = document.getElementById('hangman-scene');
  if (!S || !box) return;
  S.mount(box);
  const shown = (state.maskedWord || '').replace(/[_\s]/g, '').length;
  hangmanLastScene = { status: state.status, wrong: state.wrongGuesses || 0, role: state.role, shown };

  if (state.status === 'waiting' || state.status === 'opponent_left') return;
  const people = hgPeople(state);
  const wrong = state.wrongGuesses || 0;
  const newGame = !prev || prev.status === 'finished' && state.status !== 'finished' ||
    wrong < prev.wrong || prev.role !== state.role || !S.samePeople(S.people, people);

  if (newGame || !S.people) {
    hangmanPendingEnd = state.status === 'finished' ? hangmanPendingEnd : null;
    // la reîncărcare în mijlocul jocului, părțile deja tăiate stau direct pe jos
    S.reset(people, state.status === 'finished' && !hangmanPendingEnd ? wrong : (prev && !newGame ? prev.wrong : wrong));
    if (state.status === 'finished' && !hangmanPendingEnd) return;
  }
  // sunete pentru litera ghicită: corectă sau greșită (Moartea vine după)
  if (!newGame && prev && prev.status === 'active' && window.Sunet && (state.status === 'active' || state.status === 'finished')) {
    if (wrong > prev.wrong) Sunet.play('gresit');
    else if (shown > (prev.shown || 0)) Sunet.play('corect');
  }
  if (wrong > S.cuts) S.setCuts(wrong);
  if (state.status === 'finished' && hangmanPendingEnd) {
    if (hangmanPendingEnd === 'win') S.win();
    else S.lose();
    hangmanPendingEnd = null;
  }
}

function renderHangmanWord(maskedWord, showAll) {
  const container = document.getElementById('hangman-word-display');
  if (!container) return;
  container.innerHTML = '';

  // ajustam dimensiunea casetelor in functie de lungimea cuvantului
  container.classList.remove('word-long', 'word-very-long');
  const charsArr = maskedWord.split('');
  const visibleCount = charsArr.filter((ch) => ch !== ' ' && ch !== '_').length;
  if (visibleCount > 12 && visibleCount <= 16) {
    container.classList.add('word-long');
  } else if (visibleCount > 16) {
    container.classList.add('word-very-long');
  }
  charsArr.forEach((ch) => {
    const box = document.createElement('div');
    box.className = 'letter-box';
    if (ch === ' ') {
      box.textContent = '';
      box.classList.add('empty');
    } else if (ch === '_') {
      box.textContent = '';
      box.classList.add('empty');
    } else {
      box.textContent = ch;
    }
    container.appendChild(box);
  });
}

function buildLetterGrid() {
  const grid = document.getElementById('hangman-letter-grid');
  if (!grid) return;

  // aceeași ordine ca tastatura telefonului
  const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  grid.innerHTML = '';

  rows.forEach((row) => {
    const rowEl = document.createElement('div');
    rowEl.className = 'letter-row';
    row.split('').forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'letter-key';
      btn.textContent = ch;
      btn.dataset.letter = ch;
      btn.addEventListener('click', () => onHangmanGuessLetter(ch));
      rowEl.appendChild(btn);
    });
    grid.appendChild(rowEl);
  });
}

function renderHangmanLetters(state) {
  const grid = document.getElementById('hangman-letter-grid');
  if (!grid) return;
  if (!grid.querySelector('.letter-key')) {
    buildLetterGrid();
  }

  const guessed = new Set(state.guessedLetters || []);
  const word = (state.secretWordMaskedForEval || '').toUpperCase();
  // literele abia apăsate de celălalt clipesc, ca să le vadă cine privește
  const anterioare = renderHangmanLetters._ultime;
  renderHangmanLetters._ultime = guessed;
  const arataNoi = hangmanRole !== 'guesser' && state.status === 'active' && anterioare;

  grid.querySelectorAll('.letter-key').forEach((btn) => {
    const letter = btn.dataset.letter;
    btn.classList.remove('used', 'correct', 'wrong');

    const isUsed = guessed.has(letter);
    if (isUsed) {
      btn.classList.add('used');
      if (word.includes(letter)) {
        btn.classList.add('correct');
      } else {
        btn.classList.add('wrong');
      }
    }

    if (arataNoi && isUsed && !anterioare.has(letter)) {
      btn.classList.remove('apasata-acum');
      void btn.offsetWidth;
      btn.classList.add('apasata-acum');
    }

    const canClick = state.status === 'active' && hangmanRole === 'guesser';
    btn.disabled = !canClick || isUsed;
  });
}

function onHangmanSetWord() {
  const input = document.getElementById('hangman-secret-word');
  if (!input) return;
  let value = (input.value || '').trim().toUpperCase();
  value = value.replace(/[^A-Z ]/g, '');

  if (value.length < 3 || value.length > 16) {
    alert('Cuvântul trebuie să aibă între 3 și 16 litere.');
    return;
  }

  if (!/[A-Z]/.test(value)) {
    alert('Cuvântul trebuie să conțină doar litere.');
    return;
  }

  hangmanSend({ type: 'hangman_set_word', word: value });
}

function onHangmanGuessLetter(letter) {
  if (hangmanRole !== 'guesser') return;
  if (window.Sunet) Sunet.play('tasta');
  // litera se marchează imediat ca folosită; dacă e bună sau nu spune serverul
  const btn = document.querySelector(`[data-letter="${letter}"]`);
  if (btn) { btn.classList.add('used'); btn.disabled = true; }
  hangmanSend({ type: 'hangman_guess', letter });
}

function handleHangmanGameOver(msg) {
  const overText = document.getElementById('hangman-over-text');
  const reveal = document.getElementById('hangman-reveal-word');

  let text = '';
  let winnerDisplayName = '';

  const loggedUser = hgGetLoggedInUser();
  const youNameRaw = hangmanPlayerName || (loggedUser && loggedUser.name) || 'Tu';
  const oppNameRaw =
    (hangmanLastState && hangmanLastState.opponentName) ||
    (loggedUser && loggedUser.name === 'andrei' ? 'Georgiana' : 'Andrei');

  const youName = hgFormatPlayerName(youNameRaw);
  const oppName = hgFormatPlayerName(oppNameRaw);

  let youWon = false;

  // Serverul trimite winner: 'you' sau 'opponent' din perspectiva fiecarui jucator
  if (msg.winner === 'you') {
    youWon = true;
    winnerDisplayName = youName;

    if (hangmanRole === 'guesser') {
      text = `A castigat ${winnerDisplayName}! Cuvantul a fost ghicit la timp.`;
    } else if (hangmanRole === 'setter') {
      text = `A castigat ${winnerDisplayName}! Adversarul a ajuns in spanzuratoare.`;
    } else {
      text = `A castigat ${winnerDisplayName}!`;
    }
  } else if (msg.winner === 'opponent') {
    winnerDisplayName = oppName;

    if (hangmanRole === 'guesser') {
      text = `A castigat ${winnerDisplayName}. Ai ajuns in spanzuratoare.`;
    } else if (hangmanRole === 'setter') {
      text = `A castigat ${winnerDisplayName}. Adversarul a ghicit cuvantul tau.`;
    } else {
      text = `A castigat ${winnerDisplayName}.`;
    }
  } else {
    text = 'Joc terminat.';
  }

  // Inregistram victoria doar cand noi suntem castigatorii
  if (youWon && typeof recordWin === 'function') {
    recordWin('hangman');
  }

  if (overText) overText.textContent = text;

  if (reveal && msg.secretWord) {
    reveal.textContent = `Cuvantul era: ${msg.secretWord}`;
  }

  // finalul în scenă: dacă cel care ghicea a câștigat, vine să-l salveze;
  // altfel Moartea taie frânghia. Starea finală vine imediat după acest mesaj.
  const guesserWon = (hangmanRole === 'guesser') === (msg.winner === 'you');
  hangmanPendingEnd = guesserWon ? 'win' : 'lose';
}

// init global

window.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;

  document.querySelectorAll('.back-button').forEach((el) => {
    el.addEventListener('click', () => {
      window.location.href = '../2222.html';
    });
  });

  if (page === 'hangman-lobby') {
    initHangmanLobby();
  } else if (page === 'hangman-game') {
    buildLetterGrid();
    initHangmanGame();
  }
});

// Când pleci de pe pagină, browserul o poate păstra în memorie (pentru „Înapoi”)
// cu conexiunea încă deschisă; serverul ar crede că încă ești în joc și celălalt
// ar primi invitații vechi. Închidem conexiunea la plecare și o refacem la revenire.
window.addEventListener('pagehide', () => {
  const s = hangmanSocket;
  hangmanSocket = null;
  if (s) {
    s.onclose = null;
    s.onerror = null;
    try { s.close(); } catch (_) {}
  }
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const r = hangmanConnect();
  if (r && typeof r.catch === 'function') r.catch(() => {});
});
