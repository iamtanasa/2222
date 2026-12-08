// server/toci.js
// Toci, 2 jucători. Pachetul stă la mijloc; la rândul tău tragi o carte și o pui:
//  - în casă: fiecare culoare urcă de la As la Popă (K), aceeași culoare;
//  - pe teancul celuilalt: dacă e exact următoarea ca număr (orice culoare);
//  - pe teancul tău: dacă nu o poți pune în altă parte, și ți se termină rândul.
// Cât timp pui în casă sau la celălalt, tragi din nou. Cartea de sus de pe teancul
// tău o poți muta oricând, la rândul tău (înainte să tragi): în casă sau pe teancul
// celuilalt. Când se termină pachetul, fiecare își întoarce teancul și trage din el.
// Câștigă cine scapă primul de cărți.
// „Toci!”: dacă pui la tine o carte care mergea în altă parte, sau tragi din pachet
// deși cartea de sus de pe teancul tău mergea în casă sau la celălalt, el are câteva
// secunde să strige. Dacă te prinde, primești o carte de la el și pierzi dreptul să
// muți cartea scăpată (cât timp stă în teancul tău).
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

  // Modul „Cerc”: o singură casă, în centru, în care urcă orice culoare
  // A, 2, 3 … K, apoi iar de la A; cărțile stau întoarse într-un cerc în jurul ei
  // și fiecare alege ce carte vrea. Modul obișnuit: o casă pe culoare, A → K.
  const eCerc = (room) => room.mode === 'cerc';
  const mergeInCasa = (room, c) =>
    (eCerc(room) ? rang(c) === room.casaUna.length % RANKS.length : room.casa[c.suit].length === rang(c));
  const varfCasa = (room, c) => (eCerc(room) ? varf(room.casaUna) : varf(room.casa[c.suit]));
  function puneInCasa(room, c) {
    if (eCerc(room)) room.casaUna.push(c);
    else room.casa[c.suit].push(c);
  }
  const cateInCasa = (room) =>
    (eCerc(room) ? room.casaUna.length : SUITS.reduce((n, s) => n + room.casa[s].length, 0));

  // scoate o carte din pachet: în modul Cerc cea aleasă din cerc (sau una la
  // întâmplare, dacă locul ales e gol), altfel cea de deasupra
  function scoateDinPachet(room, loc) {
    if (!room.pachet.length) return null;
    if (!eCerc(room)) return { c: room.pachet.pop(), din: 'pachet' };
    let i = Number.isInteger(loc) && room.cerc[loc] ? loc : -1;
    if (i === -1) {
      const libere = [];
      room.cerc.forEach((x, k) => { if (x) libere.push(k); });
      i = libere[Math.floor(Math.random() * libere.length)];
    }
    const c = room.cerc[i];
    room.cerc[i] = null;
    room.pachet = room.pachet.filter((x) => x.id !== c.id);
    return { c, din: `cerc:${i}` };
  }
  function mergeLaEl(room, seat, c) {
    const sus = varf(room.teanc[altul(seat)]);
    return !!sus && rang(c) === rang(sus) + 1;
  }
  const cartiLui = (room, seat) =>
    room.teanc[seat].length + room.ascuns[seat].length + (room.trasa && room.randul === seat ? 1 : 0);

  // cartea de sus de pe teancul tău: o mai ai voie s-o muți? (după un „Toci!” în
  // care ai fost prins cu ea, nu)
  const blocata = (room, c) => !!(c && room.blocate.has(c.id));

  // cartea de sus de pe teancul lui `seat` putea merge undeva și a rămas acolo?
  function ratareTeanc(room, seat) {
    const sus = varf(room.teanc[seat]);
    if (!sus || blocata(room, sus)) return null;
    if (mergeInCasa(room, sus)) return { carte: sus, unde: 'casa' };
    if (mergeLaEl(room, seat, sus)) return { carte: sus, unde: 'el' };
    return null;
  }

  // ce mutare a scăpat jucătorul când a pus cartea trasă pe teancul lui
  function ratare(room, seat, c) {
    if (mergeInCasa(room, c)) return { carte: c, unde: 'casa' };
    if (mergeLaEl(room, seat, c)) return { carte: c, unde: 'el' };
    return ratareTeanc(room, seat);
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

  // o scăpare (aceeași carte, același loc, aceeași carte-țintă) dă „Toci!” o singură
  // dată, chiar dacă e văzută și la tragere, și la sfârșitul turei
  function deschideTociOData(room, seat, rat) {
    const tinta = rat.unde === 'casa' ? varfCasa(room, rat.carte) : varf(room.teanc[altul(seat)]);
    const semn = `${rat.carte.id}>${rat.unde}>${tinta ? tinta.id : '-'}`;
    if (room.tociVazute.has(semn)) return;
    room.tociVazute.add(semn);
    deschideToci(room, seat, rat);
  }

  function mutare(room, seat, tip, carte, din, unde, extra) {
    room.nrMutare += 1;
    room.ultimaMutare = Object.assign({ nr: room.nrMutare, seat, tip, carte, din, unde }, extra || {});
  }

  function startJoc(room) {
    room.pachet = pachetNou();
    room.casa = { heart: [], diamond: [], club: [], spade: [] };
    room.casaUna = [];
    // cercul: fiecare carte are locul ei; locul rămâne gol după ce e aleasă
    room.cerc = eCerc(room) ? room.pachet.slice() : null;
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
    room.blocate = new Set();
    room.tociVazute = new Set();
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
    room.casaUna = [];
    room.cerc = null;
    room.teanc = { p1: [], p2: [] };
    room.ascuns = { p1: [], p2: [] };
    room.trasa = null;
    room.randul = null;
    room.ultimaMutare = null;
    room.castigator = null;
    room.blocate = new Set();
    room.tociVazute = new Set();
  }

  // ---------------- starea trimisă fiecărui jucător ----------------

  const carte = (c) => (c ? { id: c.id, rank: c.rank, suit: c.suit } : null);

  function stare(room, seat) {
    const el = altul(seat);
    const you = room.players[seat];
    const opp = room.players[el];
    const cine = (s) => (s ? (s === seat ? 'eu' : 'el') : null);
    // locurile din mutare: „teanc:p1” devine „teanc:eu” / „teanc:el”
    // („cerc:7” e un loc din cerc, nu un jucător: rămâne așa)
    const loc = (x) => {
      if (!x || x.indexOf(':') === -1) return x;
      const [ce, cui] = x.split(':');
      return cui === 'p1' || cui === 'p2' ? `${ce}:${cine(cui)}` : x;
    };
    const um = room.ultimaMutare;
    const casa = {};
    SUITS.forEach((s) => { casa[s] = carte(varf(room.casa[s])); });
    const jucator = (s) => ({
      teanc: carte(varf(room.teanc[s])),
      sub: carte(room.teanc[s][room.teanc[s].length - 2]),
      n: room.teanc[s].length,
      ascuns: room.ascuns[s].length,
      total: cartiLui(room, s),
      blocat: blocata(room, varf(room.teanc[s])),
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
      casaN: cateInCasa(room),
      mod: eCerc(room) ? 'cerc' : 'clasic',
      casaSus: eCerc(room) ? carte(varf(room.casaUna)) : null,
      // doar care locuri mai au carte (nu și ce carte e: stau cu fața în jos)
      cerc: room.cerc ? room.cerc.map((x) => (x ? 1 : 0)) : null,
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

  function handleJoinRoom(ws, roomCode, playerName, mode) {
    if (!roomCode || typeof roomCode !== 'string') {
      eroare(ws, 'Jocul nu a fost găsit. Pornește un joc nou.');
      return;
    }
    roomCode = roomCode.toUpperCase();
    playerName = String(playerName || 'Anonim').slice(0, 20);

    let room = rooms.get(roomCode);
    if (!room) {
      room = { roomCode, players: { p1: null, p2: null }, nrMutare: 0, nrToci: 0, incepe: null, mode: mode === 'cerc' ? 'cerc' : null };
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

  function handleDraw(ws, loc) {
    const found = laRand(ws);
    if (!found) return;
    const { room, seat } = found;
    if (room.trasa) return eroare(ws, 'Pune întâi cartea trasă.');
    // trage deși cartea de sus de pe teancul lui mergea în casă sau la celălalt:
    // celălalt poate striga „Toci!” chiar acum (o singură dată pentru aceeași scăpare)
    const scapata = ratareTeanc(room, seat);
    if (scapata) deschideTociOData(room, seat, scapata);
    let din = 'pachet';
    let intors = false;
    if (room.pachet.length) {
      const scos = scoateDinPachet(room, loc);
      room.trasa = scos.c;
      din = scos.din;
    } else {
      // pachetul s-a terminat: tragi din teancul tău, întors cu fața în jos
      if (!room.ascuns[seat].length) {
        if (!room.teanc[seat].length) { verificaFinal(room); broadcast(room); return; }
        // cărțile întoarse pleacă din teanc: nu mai sunt „blocate” de un Toci vechi
        room.teanc[seat].forEach((x) => room.blocate.delete(x.id));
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
      if (room.trasa) return eroare(ws, 'Pune întâi cartea trasă.');
      if (blocata(room, sus)) {
        broadcast(room);
        return eroare(ws, 'Ai fost prins cu „Toci!”: nu mai ai voie să muți cartea asta.');
      }
      if (unde === 'casa') {
        if (!mergeInCasa(room, sus)) {
          broadcast(room);
          return eroare(ws, 'Cartea de pe teancul tău nu urcă în casă.');
        }
        room.teanc[seat].pop();
        puneInCasa(room, sus);
        mutare(room, seat, 'pune', sus, `teanc:${seat}`, 'casa');
      } else if (unde === 'el') {
        if (!mergeLaEl(room, seat, sus)) {
          broadcast(room);
          return eroare(ws, 'Cartea de pe teancul tău nu merge pe teancul lui.');
        }
        room.teanc[seat].pop();
        room.teanc[el].push(sus);
        mutare(room, seat, 'pune', sus, `teanc:${seat}`, `teanc:${el}`);
      } else {
        broadcast(room);
        return eroare(ws, 'Cartea de pe teancul tău merge doar în casă sau la celălalt.');
      }
      verificaFinal(room);
      broadcast(room);
      return;
    }

    const c = room.trasa;
    if (!c) return eroare(ws, 'Trage întâi o carte.');
    if (unde === 'casa') {
      if (!mergeInCasa(room, c)) { broadcast(room); return eroare(ws, 'Nu merge în casă.'); }
      puneInCasa(room, c);
    } else if (unde === 'el') {
      if (!mergeLaEl(room, seat, c)) { broadcast(room); return eroare(ws, 'Nu merge pe teancul lui.'); }
      room.teanc[el].push(c);
    } else if (unde === 'eu') {
      const rat = ratare(room, seat, c);
      room.teanc[seat].push(c);
      room.trasa = null;
      mutare(room, seat, 'pune', c, 'trasa', `teanc:${seat}`);
      room.randul = el;
      if (!verificaFinal(room) && rat) deschideTociOData(room, seat, rat);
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
    else if (room.pachet.length) { const scos = scoateDinPachet(room, null); c = scos.c; din = scos.din; }
    else if (room.ascuns[seat].length) { c = room.ascuns[seat].pop(); din = `ascuns:${seat}`; }
    if (c) {
      room.teanc[t.vinovat].push(c);
      mutare(room, seat, 'toci', c, din, `teanc:${t.vinovat}`);
    }
    // a fost prins: pierde dreptul să mute cartea scăpată (cât timp stă în teancul lui)
    if (t.motiv && t.motiv.carte && room.teanc[t.vinovat].some((x) => x.id === t.motiv.carte.id)) {
      room.blocate.add(t.motiv.carte.id);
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
