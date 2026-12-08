// server/tabinet.js
// Tabinet, 2 jucători. Regulile obișnuite: 4 cărți pe masă, câte 6 în mână (încă 6
// când se termină), iei cartea de aceeași valoare sau grupuri care adunate dau
// valoarea ei. Punctaj: 3 pentru cele mai multe cărți, 1 pentru fiecare A/J/Q/K/10
// (10♦ = 2), 1 pentru 2♣, 1 pentru fiecare tablă. Se joacă până la 101.
//
// Camerele țin doar câteva liste mici de cărți; o cameră se șterge când pleacă
// amândoi, deci serverul nu adună memorie.
'use strict';

const TINTA = 101;
// modurile de joc: până la câte puncte se joacă
const MODURI = { rapid: 31, mediu: 61, clasic: 101 };
const IN_MANA = 6;
const PE_MASA = 4;
const MAX_LUATE = 12; // peste atât nu e o luare reală, iar verificarea ar costa prea mult
const SUITS = ['heart', 'diamond', 'club', 'spade'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

// valorile unei cărți: Asul poate fi 1 sau 11
function valori(rank) {
  if (rank === 'A') return [1, 11];
  if (rank === 'J') return [12];
  if (rank === 'Q') return [13];
  if (rank === 'K') return [14];
  return [Number(rank)];
}

function puncteCarte(c) {
  if (c.rank === '10') return c.suit === 'diamond' ? 2 : 1;
  if (c.rank === 'A' || c.rank === 'J' || c.rank === 'Q' || c.rank === 'K') return 1;
  if (c.rank === '2' && c.suit === 'club') return 1;
  return 0;
}

// Se pot împărți cărțile în grupuri (fiecare carte într-un singur grup) care
// adunate dau fiecare `V`? Asii pot fi 1 sau 11 în fiecare grup.
function seImparte(carti, V) {
  const n = carti.length;
  if (!n || n > MAX_LUATE) return false;
  const total = 1 << n;
  const suma = new Int16Array(total); // suma cu asii luați 1
  const asi = new Int8Array(total);
  for (let m = 1; m < total; m++) {
    const low = m & -m;
    const i = 31 - Math.clz32(low);
    const c = carti[i];
    suma[m] = suma[m ^ low] + (c.rank === 'A' ? 1 : valori(c.rank)[0]);
    asi[m] = asi[m ^ low] + (c.rank === 'A' ? 1 : 0);
  }
  const grup = (m) => {
    const d = V - suma[m];
    return d >= 0 && d % 10 === 0 && d / 10 <= asi[m];
  };
  const memo = new Int8Array(total); // 0 = necunoscut, 1 = da, 2 = nu
  const ok = (mask) => {
    if (mask === 0) return true;
    if (memo[mask]) return memo[mask] === 1;
    const low = mask & -mask;
    let rez = false;
    for (let sub = mask; sub; sub = (sub - 1) & mask) {
      if ((sub & low) && grup(sub) && ok(mask ^ sub)) { rez = true; break; }
    }
    memo[mask] = rez ? 1 : 2;
    return rez;
  };
  return ok(total - 1);
}

function capturaValida(carte, luate) {
  return valori(carte.rank).some((V) => seImparte(luate, V));
}

function pachetNou() {
  const p = [];
  let id = 0;
  SUITS.forEach((suit) => RANKS.forEach((rank) => p.push({ id: `t${id++}`, rank, suit })));
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  return p;
}

const altul = (seat) => (seat === 'p1' ? 'p2' : 'p1');

module.exports = function creeazaTabinet({ send, WebSocket, elibereazaLoculPlecat, numePlecat }) {
  const rooms = new Map();

  function findPlayer(ws) {
    for (const room of rooms.values()) {
      if (room.players.p1 && room.players.p1.ws === ws) return { room, seat: 'p1' };
      if (room.players.p2 && room.players.p2.ws === ws) return { room, seat: 'p2' };
    }
    return null;
  }

  function eroare(ws, message) {
    send(ws, { type: 'tabinet_error', message });
  }

  // ---------------- desfășurarea jocului ----------------

  function imparte(room) {
    for (let k = 0; k < IN_MANA; k++) {
      [altul(room.impartitor), room.impartitor].forEach((s) => {
        const c = room.pachet.pop();
        if (c) room.maini[s].push(c);
      });
    }
  }

  function startRunda(room) {
    room.runda += 1;
    room.impartitor = room.impartitor ? altul(room.impartitor) : (Math.random() < 0.5 ? 'p1' : 'p2');
    room.pachet = pachetNou();
    room.jos = room.pachet.splice(-PE_MASA, PE_MASA);
    room.maini = { p1: [], p2: [] };
    room.stranse = { p1: [], p2: [] };
    room.table = { p1: 0, p2: 0 };
    room.ultimulCareALuat = null;
    room.ultimaMutare = null;
    room.rezultat = null;
    room.gata = { p1: false, p2: false };
    imparte(room);
    room.randul = altul(room.impartitor);
    room.status = 'active';
  }

  function startJoc(room) {
    room.scor = { p1: 0, p2: 0 };
    room.runda = 0;
    room.impartitor = null;
    room.castigator = null;
    room.leftName = null;
    startRunda(room);
  }

  function reseteaza(room) {
    room.status = 'waiting';
    room.pachet = [];
    room.jos = [];
    room.maini = { p1: [], p2: [] };
    room.stranse = { p1: [], p2: [] };
    room.table = { p1: 0, p2: 0 };
    room.scor = { p1: 0, p2: 0 };
    room.runda = 0;
    room.randul = null;
    room.ultimaMutare = null;
    room.rezultat = null;
    room.castigator = null;
    room.gata = { p1: false, p2: false };
  }

  function puncteRunda(room) {
    const r = {};
    ['p1', 'p2'].forEach((s) => {
      const st = room.stranse[s];
      const x = { carti: st.length, celeMaiMulte: 0, asi: 0, zeci: 0, figuri: 0, doiTrefla: 0, table: room.table[s] };
      st.forEach((c) => {
        if (c.rank === 'A') x.asi += 1;
        else if (c.rank === '10') x.zeci += c.suit === 'diamond' ? 2 : 1;
        else if (c.rank === 'J' || c.rank === 'Q' || c.rank === 'K') x.figuri += 1;
        else if (c.rank === '2' && c.suit === 'club') x.doiTrefla = 1;
      });
      r[s] = x;
    });
    if (r.p1.carti > r.p2.carti) r.p1.celeMaiMulte = 3;
    else if (r.p2.carti > r.p1.carti) r.p2.celeMaiMulte = 3;
    ['p1', 'p2'].forEach((s) => {
      const x = r[s];
      x.total = x.celeMaiMulte + x.asi + x.zeci + x.figuri + x.doiTrefla + x.table;
    });
    return r;
  }

  function terminaRunda(room) {
    // ce a rămas pe masă ia cine a strâns ultimul (sau cel care a împărțit)
    const cine = room.ultimulCareALuat || room.impartitor;
    if (room.jos.length) {
      room.ultimaMutare.rest = { seat: cine, ids: room.jos.map((c) => c.id) };
      room.stranse[cine].push(...room.jos);
      room.jos = [];
    }
    room.rezultat = puncteRunda(room);
    room.scor.p1 += room.rezultat.p1.total;
    room.scor.p2 += room.rezultat.p2.total;
    const max = Math.max(room.scor.p1, room.scor.p2);
    if (max >= (room.tinta || TINTA) && room.scor.p1 !== room.scor.p2) {
      room.status = 'finished';
      room.castigator = room.scor.p1 > room.scor.p2 ? 'p1' : 'p2';
    } else {
      room.status = 'round_over';
    }
    room.randul = null;
  }

  // ---------------- starea trimisă fiecărui jucător ----------------

  const carte = (c) => ({ id: c.id, rank: c.rank, suit: c.suit });

  function stare(room, seat) {
    const el = altul(seat);
    const you = room.players[seat];
    const opp = room.players[el];
    const cine = (s) => (s ? (s === seat ? 'eu' : 'el') : null);
    const um = room.ultimaMutare;
    return {
      roomCode: room.roomCode,
      status: room.status,
      youName: you ? you.name : null,
      opponentName: opp ? opp.name : null,
      opponentLeftName: numePlecat(room, opp),
      yourTurn: room.status === 'active' && room.randul === seat,
      jos: room.jos.map(carte),
      mana: room.maini[seat].map(carte),
      manaLui: room.maini[el].length,
      pachet: room.pachet.length,
      stranse: { eu: room.stranse[seat].length, el: room.stranse[el].length },
      table: { eu: room.table[seat], el: room.table[el] },
      scor: { eu: room.scor[seat], el: room.scor[el] },
      tinta: room.tinta || TINTA,
      mod: room.mode || 'clasic',
      runda: room.runda,
      ultimaMutare: um ? {
        nr: um.nr,
        cine: cine(um.seat),
        carte: carte(um.carte),
        luate: um.luate.map(carte),
        tabla: um.tabla,
        rest: um.rest ? { cine: cine(um.rest.seat), ids: um.rest.ids } : null,
      } : null,
      rezultat: room.rezultat ? { eu: room.rezultat[seat], el: room.rezultat[el] } : null,
      gata: { eu: !!room.gata[seat], el: !!room.gata[el] },
      castigator: cine(room.castigator),
      masa: room.masa || null,
    };
  }

  function broadcast(room) {
    ['p1', 'p2'].forEach((s) => {
      const p = room.players[s];
      if (p && p.ws && p.ws.readyState === WebSocket.OPEN) send(p.ws, { type: 'tabinet_state', state: stare(room, s) });
    });
  }

  // ---------------- mesajele ----------------

  function handleCreateRoom(ws, generateRoomCode) {
    send(ws, { type: 'tabinet_room_created', roomCode: generateRoomCode() });
  }

  function handleJoinRoom(ws, roomCode, playerName, mode) {
    if (!roomCode || typeof roomCode !== 'string') {
      eroare(ws, 'Jocul nu a fost găsit. Pornește un joc nou.');
      return;
    }
    roomCode = roomCode.toUpperCase();
    playerName = String(playerName || 'Anonim').slice(0, 20);

    let room = rooms.get(roomCode);
    if (!room) {
      const mod = MODURI[mode] ? mode : 'clasic';
      room = { roomCode, players: { p1: null, p2: null }, nrMutare: 0, mode: mod, tinta: MODURI[mod] };
      reseteaza(room);
      rooms.set(roomCode, room);
    }

    const existing = findPlayer(ws);
    if (existing && existing.room.roomCode !== roomCode) handleDisconnect(ws);

    // reconectare: același nume își reia locul
    if (room.players.p1 && room.players.p1.name === playerName) room.players.p1.ws = ws;
    else if (room.players.p2 && room.players.p2.name === playerName) room.players.p2.ws = ws;
    else if (!room.players.p1) room.players.p1 = { name: playerName, ws };
    else if (!room.players.p2) room.players.p2 = { name: playerName, ws };
    else {
      eroare(ws, 'Camera este deja plină.');
      return;
    }

    if (room.players.p1 && room.players.p2) {
      room.leftName = null;
      if (room.status === 'waiting') startJoc(room);
    }
    broadcast(room);
  }

  function handlePlay(ws, cardId, take) {
    const found = findPlayer(ws);
    if (!found) return eroare(ws, 'Nu ești într-un joc.');
    const { room, seat } = found;
    if (room.status !== 'active') return eroare(ws, 'Runda nu e în desfășurare.');
    if (room.randul !== seat) return eroare(ws, 'Nu e rândul tău.');

    const mana = room.maini[seat];
    const iCarte = mana.findIndex((c) => c.id === cardId);
    if (iCarte === -1) return eroare(ws, 'Cartea nu e în mâna ta.');

    const ids = Array.isArray(take) ? take.filter((x) => typeof x === 'string') : [];
    if (new Set(ids).size !== ids.length) return eroare(ws, 'Ai ales o carte de două ori.');
    const luate = ids.map((id) => room.jos.find((c) => c.id === id));
    if (luate.some((c) => !c)) return eroare(ws, 'Cărțile alese nu mai sunt pe masă.');
    if (luate.length && !capturaValida(mana[iCarte], luate)) {
      return eroare(ws, 'Cărțile alese nu se potrivesc cu cartea jucată.');
    }

    const c = mana.splice(iCarte, 1)[0];
    const ultimaCarte = !room.pachet.length && !room.maini.p1.length && !room.maini.p2.length;
    let tabla = false;
    if (luate.length) {
      const scoase = new Set(ids);
      room.jos = room.jos.filter((x) => !scoase.has(x.id));
      room.stranse[seat].push(c, ...luate);
      room.ultimulCareALuat = seat;
      // tabla: ai strâns tot de pe masă (nu și cu ultima carte a rundei)
      if (!room.jos.length && !ultimaCarte) {
        tabla = true;
        room.table[seat] += 1;
      }
    } else {
      room.jos.push(c);
    }
    room.nrMutare += 1;
    room.ultimaMutare = { nr: room.nrMutare, seat, carte: c, luate, tabla, rest: null };

    if (!room.maini.p1.length && !room.maini.p2.length) {
      if (room.pachet.length) imparte(room);
      else {
        terminaRunda(room);
        broadcast(room);
        return;
      }
    }
    room.randul = altul(seat);
    broadcast(room);
  }

  // după rezumatul rundei: când ați apăsat amândoi „Continuă”, începe runda următoare
  function handleNext(ws) {
    const found = findPlayer(ws);
    if (!found) return;
    const { room, seat } = found;
    if (room.status !== 'round_over') return broadcast(room);
    room.gata[seat] = true;
    if (room.gata.p1 && room.gata.p2) startRunda(room);
    broadcast(room);
  }

  function handlePlayAgain(ws) {
    const found = findPlayer(ws);
    if (!found) return eroare(ws, 'Nu ești într-un joc.');
    const { room, seat } = found;
    if (room.status === 'active' || room.status === 'waiting' || room.status === 'round_over') {
      broadcast(room);
      return;
    }
    // celălalt a plecat: camera așteaptă și el primește o invitație
    if (elibereazaLoculPlecat(room, altul(seat))) {
      reseteaza(room);
      broadcast(room);
      return;
    }
    room.leftName = null;
    startJoc(room);
    broadcast(room);
  }

  function handleDisconnect(ws) {
    const found = findPlayer(ws);
    if (!found) return;
    const { room, seat } = found;
    const plecat = room.players[seat];
    room.leftName = plecat ? plecat.name : null;
    room.players[seat] = null;
    const opp = room.players[altul(seat)];
    if (!opp) {
      rooms.delete(room.roomCode);
      return;
    }
    room.status = 'finished';
    room.castigator = null;
    room.randul = null;
    eroare(opp.ws, `${room.leftName || 'Celălalt'} a ieșit din joc.`);
    broadcast(room);
  }

  return {
    rooms,
    findPlayer,
    broadcast,
    handleCreateRoom,
    handleJoinRoom,
    handlePlay,
    handleNext,
    handlePlayAgain,
    handleDisconnect,
    // pentru teste
    _capturaValida: capturaValida,
    _puncteCarte: puncteCarte,
  };
};
