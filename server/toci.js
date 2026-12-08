// server/toci.js
// Toci, 2 jucători. Pachetul stă la mijloc; la rândul tău tragi o carte și o pui:
//  - în casă: fiecare culoare urcă de la As la Popă (K), aceeași culoare;
//  - pe teancul celuilalt: dacă e exact următoarea ca număr (orice culoare);
//  - pe teancul tău: dacă nu o poți pune în altă parte, și ți se termină rândul.
// Cât timp pui în casă sau la celălalt, tragi din nou. Cartea de sus de pe teancul
// tău o poți urca oricând în casă, la rândul tău. Când se termină pachetul, fiecare
// își întoarce teancul și trage din el. Câștigă cine scapă primul de cărți.
// „Toci!”: dacă pui la tine o carte care mergea în altă parte (sau lași în teanc o
// carte care urca în casă), celălalt are câteva secunde să strige; dacă te prinde,
// primești o carte de la el.
//
// Camerele țin doar câteva liste mici; o cameră se șterge când pleacă amândoi,
// iar singurul cronometru (fereastra de „Toci!”) se oprește odată cu ea.
'use strict';

const SUITS = ['heart', 'diamond', 'club', 'spade'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const TOCI_MS = 5000;

const rang = (c) => RANKS.indexOf(c.rank);
const altul = (seat) => (seat === 'p1' ? 'p2' : 'p1');
const varf = (arr) => (arr.length ? arr[arr.length - 1] : null);

function pachetNou() {
  const p = [];
  let id = 0;
  SUITS.forEach((suit) => RANKS.forEach((rank) => p.push({ id: `c${id++}`, rank, suit })));
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  return p;
}

module.exports = function creeazaToci({ send, WebSocket, elibereazaLoculPlecat, numePlecat }) {
  const rooms = new Map();

  function findPlayer(ws) {
    for (const room of rooms.values()) {
      if (room.players.p1 && room.players.p1.ws === ws) return { room, seat: 'p1' };
      if (room.players.p2 && room.players.p2.ws === ws) return { room, seat: 'p2' };
    }
    return null;
  }

  function eroare(ws, message) {
    send(ws, { type: 'toci_error', message });
  }

  // ---------------- regulile ----------------

  const mergeInCasa = (room, c) => room.casa[c.suit].length === rang(c);
  function mergeLaEl(room, seat, c) {
    const sus = varf(room.teanc[altul(seat)]);
    return !!sus && rang(c) === rang(sus) + 1;
  }
  const cartiLui = (room, seat) =>
    room.teanc[seat].length + room.ascuns[seat].length + (room.trasa && room.randul === seat ? 1 : 0);

  // ce mutare a scăpat jucătorul când a pus cartea trasă pe teancul lui
  function ratare(room, seat, c) {
    if (mergeInCasa(room, c)) return { carte: c, unde: 'casa' };
    if (mergeLaEl(room, seat, c)) return { carte: c, unde: 'el' };
    const sus = varf(room.teanc[seat]);
    if (sus && mergeInCasa(room, sus)) return { carte: sus, unde: 'casa' };
    return null;
  }

  function verificaFinal(room) {
    if (room.pachet.length) return false;
    const gol = ['p1', 'p2'].find((s) => cartiLui(room, s) === 0);
    if (!gol) return false;
    inchideToci(room, false);
    room.status = 'finished';
    room.castigator = gol;
    room.randul = null;
    room.trasa = null;
    room.incepe = altul(room.incepe); // jocul următor îl începe celălalt
    return true;
  }

  function inchideToci(room, prins) {
    const t = room.toci;
    if (!t) return;
    clearTimeout(t.timer);
    room.toci = null;
    room.nrToci += 1;
    room.tociRezultat = { nr: room.nrToci, prins, vinovat: t.vinovat, carte: t.motiv.carte, unde: t.motiv.unde };
  }

  function deschideToci(room, vinovat, motiv) {
    inchideToci(room, false);
    const t = { vinovat, caller: altul(vinovat), motiv, pana: Date.now() + TOCI_MS, timer: null };
    t.timer = setTimeout(() => {
      if (room.toci !== t) return;
      inchideToci(room, false);
      broadcast(room);
    }, TOCI_MS + 150);
    room.toci = t;
  }

  function mutare(room, seat, tip, carte, din, unde, extra) {
    room.nrMutare += 1;
    room.ultimaMutare = Object.assign({ nr: room.nrMutare, seat, tip, carte, din, unde }, extra || {});
  }

  function startJoc(room) {
    room.pachet = pachetNou();
    room.casa = { heart: [], diamond: [], club: [], spade: [] };
    room.teanc = { p1: [], p2: [] };
    room.ascuns = { p1: [], p2: [] };
    room.trasa = null;
    room.incepe = room.incepe || (Math.random() < 0.5 ? 'p1' : 'p2');
    room.randul = room.incepe;
    room.castigator = null;
    room.leftName = null;
    room.ultimaMutare = null;
    inchideToci(room, false);
    room.tociRezultat = null;
    room.status = 'active';
  }

  function reseteaza(room) {
    if (room.toci) clearTimeout(room.toci.timer);
    room.toci = null;
    room.tociRezultat = null;
    room.nrToci = room.nrToci || 0;
    room.status = 'waiting';
    room.pachet = [];
    room.casa = { heart: [], diamond: [], club: [], spade: [] };
    room.teanc = { p1: [], p2: [] };
    room.ascuns = { p1: [], p2: [] };
    room.trasa = null;
    room.randul = null;
    room.ultimaMutare = null;
    room.castigator = null;
  }

  // ---------------- starea trimisă fiecărui jucător ----------------

  const carte = (c) => (c ? { id: c.id, rank: c.rank, suit: c.suit } : null);

  function stare(room, seat) {
    const el = altul(seat);
    const you = room.players[seat];
    const opp = room.players[el];
    const cine = (s) => (s ? (s === seat ? 'eu' : 'el') : null);
    // locurile din mutare: „teanc:p1” devine „teanc:eu” / „teanc:el”
    const loc = (x) => (x && x.indexOf(':') !== -1 ? `${x.split(':')[0]}:${cine(x.split(':')[1])}` : x);
    const um = room.ultimaMutare;
    const casa = {};
    SUITS.forEach((s) => { casa[s] = carte(varf(room.casa[s])); });
    const jucator = (s) => ({
      teanc: carte(varf(room.teanc[s])),
      sub: carte(room.teanc[s][room.teanc[s].length - 2]),
      n: room.teanc[s].length,
      ascuns: room.ascuns[s].length,
      total: cartiLui(room, s),
    });
    const tr = room.tociRezultat;
    return {
      roomCode: room.roomCode,
      status: room.status,
      youName: you ? you.name : null,
      opponentName: opp ? opp.name : null,
      opponentLeftName: numePlecat(room, opp),
      yourTurn: room.status === 'active' && room.randul === seat,
      randul: cine(room.randul),
      pachet: room.pachet.length,
      casa,
      casaN: SUITS.reduce((n, s) => n + room.casa[s].length, 0),
      trasa: carte(room.trasa),
      eu: jucator(seat),
      el: jucator(el),
      ultimaMutare: um ? {
        nr: um.nr, cine: cine(um.seat), tip: um.tip, carte: carte(um.carte),
        din: loc(um.din), unde: loc(um.unde), intors: !!um.intors,
      } : null,
      toci: room.toci ? {
        pot: room.toci.caller === seat,
        vinovat: cine(room.toci.vinovat),
        ms: Math.max(0, room.toci.pana - Date.now()),
      } : null,
      tociRezultat: tr ? { nr: tr.nr, prins: tr.prins, vinovat: cine(tr.vinovat), carte: carte(tr.carte), unde: tr.unde } : null,
      castigator: cine(room.castigator),
      masa: room.masa || null,
    };
  }

  function broadcast(room) {
    ['p1', 'p2'].forEach((s) => {
      const p = room.players[s];
      if (p && p.ws && p.ws.readyState === WebSocket.OPEN) send(p.ws, { type: 'toci_state', state: stare(room, s) });
    });
  }

  // ---------------- mesajele ----------------

  function handleCreateRoom(ws, generateRoomCode) {
    send(ws, { type: 'toci_room_created', roomCode: generateRoomCode() });
  }

  function handleJoinRoom(ws, roomCode, playerName) {
    if (!roomCode || typeof roomCode !== 'string') {
      eroare(ws, 'Jocul nu a fost găsit. Pornește un joc nou.');
      return;
    }
    roomCode = roomCode.toUpperCase();
    playerName = String(playerName || 'Anonim').slice(0, 20);

    let room = rooms.get(roomCode);
    if (!room) {
      room = { roomCode, players: { p1: null, p2: null }, nrMutare: 0, nrToci: 0, incepe: null };
      reseteaza(room);
      rooms.set(roomCode, room);
    }

    const existing = findPlayer(ws);
    if (existing && existing.room.roomCode !== roomCode) handleDisconnect(ws);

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

  function laRand(ws) {
    const found = findPlayer(ws);
    if (!found) { eroare(ws, 'Nu ești într-un joc.'); return null; }
    const { room, seat } = found;
    if (room.status !== 'active') { eroare(ws, 'Jocul nu e în desfășurare.'); return null; }
    if (room.randul !== seat) { eroare(ws, 'Nu e rândul tău.'); return null; }
    // ai făcut o mutare: e prea târziu să mai strigi „Toci!” pentru mutarea lui
    if (room.toci && room.toci.caller === seat) inchideToci(room, false);
    return found;
  }

  function handleDraw(ws) {
    const found = laRand(ws);
    if (!found) return;
    const { room, seat } = found;
    if (room.trasa) return eroare(ws, 'Pune întâi cartea trasă.');
    let din = 'pachet';
    let intors = false;
    if (room.pachet.length) {
      room.trasa = room.pachet.pop();
    } else {
      // pachetul s-a terminat: tragi din teancul tău, întors cu fața în jos
      if (!room.ascuns[seat].length) {
        if (!room.teanc[seat].length) { verificaFinal(room); broadcast(room); return; }
        room.ascuns[seat] = room.teanc[seat].reverse();
        room.teanc[seat] = [];
        intors = true;
      }
      room.trasa = room.ascuns[seat].pop();
      din = `ascuns:${seat}`;
    }
    mutare(room, seat, 'trage', room.trasa, din, 'trasa', { intors });
    verificaFinal(room);
    broadcast(room);
  }

  function handlePut(ws, sursa, unde) {
    const found = laRand(ws);
    if (!found) return;
    const { room, seat } = found;
    const el = altul(seat);

    if (sursa === 'teanc') {
      const sus = varf(room.teanc[seat]);
      if (!sus) return eroare(ws, 'Teancul tău e gol.');
      if (unde !== 'casa' || !mergeInCasa(room, sus)) {
        broadcast(room);
        return eroare(ws, 'Cartea de pe teancul tău nu urcă în casă.');
      }
      room.teanc[seat].pop();
      room.casa[sus.suit].push(sus);
      mutare(room, seat, 'pune', sus, `teanc:${seat}`, 'casa');
      verificaFinal(room);
      broadcast(room);
      return;
    }

    const c = room.trasa;
    if (!c) return eroare(ws, 'Trage întâi o carte.');
    if (unde === 'casa') {
      if (!mergeInCasa(room, c)) { broadcast(room); return eroare(ws, 'Nu merge în casă.'); }
      room.casa[c.suit].push(c);
    } else if (unde === 'el') {
      if (!mergeLaEl(room, seat, c)) { broadcast(room); return eroare(ws, 'Nu merge pe teancul lui.'); }
      room.teanc[el].push(c);
    } else if (unde === 'eu') {
      const rat = ratare(room, seat, c);
      room.teanc[seat].push(c);
      room.trasa = null;
      mutare(room, seat, 'pune', c, 'trasa', `teanc:${seat}`);
      room.randul = el;
      if (!verificaFinal(room) && rat) deschideToci(room, seat, rat);
      broadcast(room);
      return;
    } else {
      return eroare(ws, 'Mutare necunoscută.');
    }
    room.trasa = null;
    mutare(room, seat, 'pune', c, 'trasa', unde === 'el' ? `teanc:${el}` : 'casa');
    verificaFinal(room);
    broadcast(room);
  }

  // „Toci!”: l-ai prins pe celălalt că a scăpat o mutare → primește o carte de la tine
  function handleToci(ws) {
    const found = findPlayer(ws);
    if (!found) return;
    const { room, seat } = found;
    const t = room.toci;
    if (!t || t.caller !== seat || room.status !== 'active') return eroare(ws, 'Prea târziu pentru „Toci!”.');
    let c = null;
    let din = null;
    if (room.teanc[seat].length) { c = room.teanc[seat].pop(); din = `teanc:${seat}`; }
    else if (room.pachet.length) { c = room.pachet.pop(); din = 'pachet'; }
    else if (room.ascuns[seat].length) { c = room.ascuns[seat].pop(); din = `ascuns:${seat}`; }
    if (c) {
      room.teanc[t.vinovat].push(c);
      mutare(room, seat, 'toci', c, din, `teanc:${t.vinovat}`);
    }
    inchideToci(room, true);
    verificaFinal(room);
    broadcast(room);
  }

  function handlePlayAgain(ws) {
    const found = findPlayer(ws);
    if (!found) return eroare(ws, 'Nu ești într-un joc.');
    const { room, seat } = found;
    if (room.status === 'active' || room.status === 'waiting') {
      broadcast(room);
      return;
    }
    if (elibereazaLoculPlecat(room, altul(seat))) {
      reseteaza(room);
      broadcast(room);
      return;
    }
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
    if (room.toci) { clearTimeout(room.toci.timer); room.toci = null; }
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
    handleDraw,
    handlePut,
    handleToci,
    handlePlayAgain,
    handleDisconnect,
  };
};
