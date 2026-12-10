'use strict';

// Calendarul nostru: fiecare își are calendarele lui (Facultate, Asociație…),
// le vedem pe ale amândurora, iar fiecare zi are lista ei de lucruri de făcut.
// Datele stau în Supabase (tabelele calendare + calendar_sarcini, vezi
// calendar-setup.sql) și se actualizează în timp real la celălalt.

(function () {
  const PERSOANE = ['andrei', 'georgiana'];
  const CULORI = ['#ff006e', '#3a86ff', '#8338ec', '#06d6a0', '#fb5607', '#118ab2', '#e63946'];
  const LUNI = ['Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie', 'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie'];
  const LUNI_MICI = LUNI.map((l) => l.toLowerCase());
  const ZILE = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
  const CAMPURI_SARCINA = 'id, calendar_id, zi, ora, titlu, gata';
  const CAMPURI_CALENDAR = 'id, owner, nume, culoare, ordine';

  const user = typeof getLoggedInUser === 'function' ? getLoggedInUser() : null;
  const eu = user && user.name ? String(user.name).toLowerCase() : null;

  const stare = {
    cine: citeste('cal-cine', 'toti'),          // 'toti' | 'andrei' | 'georgiana'
    ascunse: new Set(citeste('cal-ascunse', [])),
    calendarAles: citeste('cal-ultimul', null),  // calendarul folosit ultima dată la adăugare
    luna: null,                                  // Date: prima zi a lunii afișate
    zi: null,                                    // 'YYYY-MM-DD'
    calendare: [],
    sarcini: new Map(),                          // id -> sarcină
    luniIncarcate: new Set(),
    deAnimat: new Set(),                         // sarcini abia adăugate (intră animat)
  };

  const $ = (id) => document.getElementById(id);

  // ---------- utilitare ----------
  function citeste(cheie, implicit) {
    try { const v = localStorage.getItem(cheie); return v === null ? implicit : JSON.parse(v); } catch (_) { return implicit; }
  }
  function salveaza(cheie, valoare) {
    try { localStorage.setItem(cheie, JSON.stringify(valoare)); } catch (_) {}
  }
  const pad = (n) => String(n).padStart(2, '0');
  const cheieZi = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function dinCheie(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  const azi = () => cheieZi(new Date());
  const numeFrumos = (n) => (n ? n.charAt(0).toUpperCase() + n.slice(1) : '');
  const oraScurta = (o) => (o ? String(o).slice(0, 5) : '');
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let toastTimer = null;
  function toast(text) {
    const el = $('cal-toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }
  function eroare(err, ce) {
    console.error('[calendar]', ce, err);
    toast(lipsesteTabelul(err) ? 'Calendarul nu e încă activat în Supabase.' : 'Nu s-a putut salva. Verifică internetul.');
  }
  function lipsesteTabelul(err) {
    const m = err && (err.message || '') + ' ' + (err.code || '');
    return /PGRST205|42P01|Could not find the table|does not exist/i.test(m || '');
  }

  // ---------- ce vedem ----------
  const calendarDupaId = (id) => stare.calendare.find((c) => c.id === id);
  const caleleMele = () => stare.calendare.filter((c) => c.owner === eu);
  function calendarVizibil(c) {
    if (!c || stare.ascunse.has(c.id)) return false;
    return stare.cine === 'toti' || c.owner === stare.cine;
  }
  function sarciniZi(k) {
    const lista = [];
    stare.sarcini.forEach((s) => { if (s.zi === k && calendarVizibil(calendarDupaId(s.calendar_id))) lista.push(s); });
    // întâi cele fără oră (oricând în ziua aceea), apoi după oră
    return lista.sort((a, b) => (a.ora || '').localeCompare(b.ora || '') || a.id - b.id);
  }

  // ---------- încărcare ----------
  async function incarcaCalendare() {
    const { data, error } = await _supabase.from('calendare').select(CAMPURI_CALENDAR).order('ordine').order('id');
    if (error) throw error;
    stare.calendare = data || [];
  }

  // sarcinile pentru tot ce se vede în grila lunii (6 săptămâni)
  async function incarcaLuna(luna) {
    const cheie = `${luna.getFullYear()}-${luna.getMonth()}`;
    if (stare.luniIncarcate.has(cheie)) return;
    stare.luniIncarcate.add(cheie);
    const start = inceputGrila(luna);
    // grila are 42 de zile; mai luăm 7, pentru „Următoarele 7 zile” de la sfârșitul lunii
    const sfarsit = new Date(start); sfarsit.setDate(start.getDate() + 41 + 7);
    const { data, error } = await _supabase.from('calendar_sarcini').select(CAMPURI_SARCINA)
      .gte('zi', cheieZi(start)).lte('zi', cheieZi(sfarsit));
    if (error) { stare.luniIncarcate.delete(cheie); throw error; }
    (data || []).forEach((s) => stare.sarcini.set(s.id, s));
  }

  function inceputGrila(luna) {
    const d = new Date(luna.getFullYear(), luna.getMonth(), 1);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // luni = prima zi
    return d;
  }

  // ---------- desenare ----------
  let desenProgramat = false;
  function deseneaza() {
    if (desenProgramat) return;
    desenProgramat = true;
    // mai multe schimbări la rând (ex. din timp real) => o singură redesenare
    Promise.resolve().then(() => {
      desenProgramat = false;
      deseneazaCine();
      deseneazaChips();
      deseneazaGrila();
      deseneazaZiua();
      deseneazaUrmatoarele();
      document.dispatchEvent(new CustomEvent('cal:schimbat'));
    });
  }

  // Rescriem un element doar dacă s-a schimbat ceva (fără muncă și fără clipiri degeaba).
  function pune(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }

  // Lista de sarcini: elementele existente sunt refolosite și doar actualizate, așa
  // că la bifare nu se redesenează nimic altceva (nu clipește). Animația de intrare
  // rulează doar pentru o sarcină abia adăugată.
  const tmpl = document.createElement('template');
  function actualizeazaLista(ul, elemente, animeaza) {
    const vechi = new Map();
    ul.querySelectorAll(':scope > [data-key]').forEach((el) => vechi.set(el.dataset.key, el));
    ul.querySelectorAll(':scope > :not([data-key])').forEach((el) => el.remove());
    let anterior = null;
    elemente.forEach(({ key, cls, style, inner, nou }) => {
      let el = vechi.get(key);
      if (el) {
        vechi.delete(key);
        if (el.className.replace(/\s*cal-nou\b/, '') !== cls) el.className = cls + (el.classList.contains('cal-nou') ? ' cal-nou' : '');
        if (el.getAttribute('style') !== style) el.setAttribute('style', style);
        if (el._inner !== inner) { el._inner = inner; el.innerHTML = inner; }
      } else {
        tmpl.innerHTML = `<li data-key="${key}"></li>`;
        el = tmpl.content.firstChild;
        el.className = cls + (animeaza && nou ? ' cal-nou' : '');
        if (animeaza && nou) el.addEventListener('animationend', () => el.classList.remove('cal-nou'), { once: true });
        el.setAttribute('style', style);
        el._inner = inner;
        el.innerHTML = inner;
      }
      const urmator = anterior ? anterior.nextSibling : ul.firstChild;
      if (urmator !== el) ul.insertBefore(el, urmator);
      anterior = el;
    });
    vechi.forEach((el) => el.remove());
  }

  function deseneazaCine() {
    // întâi eu, apoi celălalt, apoi amândoi
    const ordine = PERSOANE.includes(eu) ? [eu, ...PERSOANE.filter((p) => p !== eu)] : PERSOANE;
    const optiuni = [...ordine.map((p) => [p, numeFrumos(p)]), ['toti', 'Amândoi']];
    pune($('cal-who'), optiuni.map(([v, t]) =>
      `<button type="button" role="tab" data-cine="${v}" class="${stare.cine === v ? 'activ' : ''}" aria-selected="${stare.cine === v}">${t}</button>`).join(''));
  }

  function deseneazaChips() {
    const lista = stare.calendare.filter((c) => stare.cine === 'toti' || c.owner === stare.cine);
    const html = lista.map((c) => {
      const off = stare.ascunse.has(c.id);
      const al = stare.cine === 'toti' ? `<small>${escapeHtml(numeFrumos(c.owner).charAt(0))}</small>` : '';
      return `<button type="button" class="cal-chip${off ? ' off' : ''}" data-cal="${c.id}" style="--c:${c.culoare}" aria-pressed="${!off}">
        <i></i>${escapeHtml(c.nume)}${al}</button>`;
    });
    if (eu) html.push('<button type="button" class="cal-chip cal-chip-plus" id="cal-manage" aria-label="Calendarele mele">+</button>');
    pune($('cal-chips'), html.join(''));
  }

  function deseneazaGrila() {
    const luna = stare.luna;
    $('cal-month-title').textContent = `${LUNI[luna.getMonth()]} ${luna.getFullYear()}`;
    const start = inceputGrila(luna);
    const kAzi = azi();
    const celule = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const k = cheieZi(d);
      const sarc = sarciniZi(k);
      // câte lucruri are fiecare calendar în ziua asta (o bulină pe calendar)
      const culori = [];
      const numar = {};
      sarc.forEach((s) => {
        const c = calendarDupaId(s.calendar_id);
        if (!c) return;
        if (!culori.includes(c.culoare)) culori.push(c.culoare);
        numar[c.culoare] = (numar[c.culoare] || 0) + 1;
      });
      const toateGata = sarc.length > 0 && sarc.every((s) => s.gata);
      const cls = ['cal-cell'];
      if (d.getMonth() !== luna.getMonth()) cls.push('alta');
      if (k === kAzi) cls.push('azi');
      if (k === stare.zi) cls.push('ales');
      if (toateGata) cls.push('gata');
      // mai multe în aceeași zi → bulina devine o pastilă cu numărul în ea
      const puncte = culori.slice(0, 4).map((c) => (numar[c] > 1
        ? `<i class="nr" style="background:${c}">${numar[c] > 9 ? '9+' : numar[c]}</i>`
        : `<i style="background:${c}"></i>`)).join('');
      celule.push(`<button type="button" class="${cls.join(' ')}" data-zi="${k}"><span>${d.getDate()}</span><b>${puncte}</b></button>`);
    }
    pune($('cal-grid'), celule.join(''));
  }

  function deseneazaZiua() {
    const d = dinCheie(stare.zi);
    const k = stare.zi;
    const titlu = k === azi() ? 'Azi' : ZILE[d.getDay()];
    pune($('cal-day-title'), `${titlu}<span>, ${d.getDate()} ${LUNI_MICI[d.getMonth()]}</span>`);

    const sarc = sarciniZi(k);
    const gata = sarc.filter((s) => s.gata).length;
    $('cal-day-count').textContent = sarc.length ? `${gata}/${sarc.length}` : '';

    const ul = $('cal-tasks');
    const elemente = sarc.map((s) => {
      const c = calendarDupaId(s.calendar_id);
      const almeu = c && c.owner === eu;
      const eticheta = c ? escapeHtml(c.nume) + (stare.cine === 'toti' && !almeu ? ` · ${escapeHtml(numeFrumos(c.owner))}` : '') : '';
      return {
        key: String(s.id),
        nou: stare.deAnimat.delete(s.id),
        cls: `cal-task${s.gata ? ' gata' : ''}${almeu ? '' : ' strain'}`,
        style: `--c:${c ? c.culoare : '#fff'}`,
        inner: `<button type="button" class="cal-check" aria-label="Bifează" ${almeu ? '' : 'disabled'}></button>
        <div class="cal-task-body">
          <div class="cal-task-title">${s.ora ? `<time>${oraScurta(s.ora)}</time>` : ''}<span>${escapeHtml(s.titlu)}</span></div>
          <div class="cal-task-cal">${eticheta}</div>
        </div>`,
      };
    });
    if (!elemente.length) elemente.push({ key: 'gol', cls: 'cal-empty', style: '', inner: 'Liber 🌿' });
    actualizeazaLista(ul, elemente, true);

    // adăugarea: doar în calendarele mele, deci nu și când vedem doar calendarul celuilalt
    const potAdauga = eu && (stare.cine === 'toti' || stare.cine === eu);
    $('cal-add').hidden = !potAdauga;
    if (potAdauga) deseneazaAlegereCalendar();
  }

  function deseneazaAlegereCalendar() {
    const mele = caleleMele();
    if (!mele.some((c) => c.id === stare.calendarAles)) stare.calendarAles = mele.length ? mele[0].id : null;
    pune($('cal-add-cals'), mele.length > 1 ? mele.map((c) =>
      `<button type="button" data-cal="${c.id}" class="${c.id === stare.calendarAles ? 'activ' : ''}" style="--c:${c.culoare}"><i></i>${escapeHtml(c.nume)}</button>`).join('') : '');
  }

  // ---------- următoarele 7 zile (după ziua aleasă) ----------
  function eticheteZi(k) {
    const d = dinCheie(k);
    const maine = new Date(); maine.setDate(maine.getDate() + 1);
    const data = `${d.getDate()} ${LUNI_MICI[d.getMonth()].slice(0, 3)}`;
    if (k === azi()) return `Azi <span>${data}</span>`;
    if (k === cheieZi(maine)) return `Mâine <span>${data}</span>`;
    return `${ZILE[d.getDay()]} <span>${data}</span>`;
  }

  function deseneazaUrmatoarele() {
    const start = dinCheie(stare.zi);
    const grupuri = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const k = cheieZi(d);
      const sarc = sarciniZi(k);
      if (!sarc.length) continue;
      const randuri = sarc.map((s) => {
        const c = calendarDupaId(s.calendar_id);
        return `<li class="${s.gata ? 'gata' : ''}" style="--c:${c ? c.culoare : '#fff'}"><i></i>${s.ora ? `<time>${oraScurta(s.ora)}</time>` : ''}<span>${escapeHtml(s.titlu)}</span></li>`;
      }).join('');
      grupuri.push(`<button type="button" class="cal-up-day" data-zi="${k}"><h3>${eticheteZi(k)}</h3><ul>${randuri}</ul></button>`);
    }
    pune($('cal-up-list'), grupuri.length ? grupuri.join('') : '<p class="cal-empty">Liber 🌿</p>');
  }

  // ---------- acțiuni: sarcini ----------
  async function asiguraCalendar() {
    if (caleleMele().length) return stare.calendarAles || caleleMele()[0].id;
    // primul lucru adăugat: îți facem calendarul „Personal”
    const c = await creeazaCalendar('Personal', eu === 'andrei' ? '#3a86ff' : '#ff006e');
    return c ? c.id : null;
  }

  async function adaugaSarcina(ev) {
    ev.preventDefault();
    const input = $('cal-add-title');
    const titlu = input.value.trim();
    if (!titlu) { input.focus(); return; }
    const ora = $('cal-add-time').value || null;
    const calendarId = await asiguraCalendar();
    if (!calendarId) return;
    input.value = '';
    $('cal-add-time').value = '';
    const { data, error } = await _supabase.from('calendar_sarcini')
      .insert({ calendar_id: calendarId, zi: stare.zi, ora, titlu }).select(CAMPURI_SARCINA).single();
    if (error) { input.value = titlu; eroare(error, 'adăugare'); return; }
    stare.sarcini.set(data.id, data);
    stare.deAnimat.add(data.id);
    if (typeof sunetSite === 'function') sunetSite('adauga');
    stare.ascunse.delete(calendarId);
    salveaza('cal-ascunse', [...stare.ascunse]);
    deseneaza();
    input.focus();
  }

  async function bifeaza(id) {
    const s = stare.sarcini.get(id);
    if (!s) return;
    s.gata = !s.gata;               // se vede imediat
    deseneaza();
    if (window.Sunet) {
      // dacă era ultimul lucru al meu din ziua aceea: clinchetul de „zi terminată”
      const aleMele = [];
      stare.sarcini.forEach((x) => { const c = calendarDupaId(x.calendar_id); if (x.zi === s.zi && c && c.owner === eu) aleMele.push(x); });
      Sunet.play(!s.gata ? 'debifa' : aleMele.length > 1 && aleMele.every((x) => x.gata) ? 'ziGata' : 'bifa');
    }
    if (s.gata) {
      if (navigator.vibrate) navigator.vibrate(12);
      Promise.resolve().then(() => Promise.resolve()).then(() => {
        const li = document.querySelector(`#cal-tasks [data-key="${id}"]`);
        if (!li) return;
        li.classList.remove('cal-pop');
        void li.offsetWidth;
        li.classList.add('cal-pop');
      });
    }
    const { error } = await _supabase.from('calendar_sarcini').update({ gata: s.gata }).eq('id', id);
    if (error) { s.gata = !s.gata; deseneaza(); eroare(error, 'bifare'); }
  }

  // ---------- foaia de jos ----------
  function deschideFoaia(html, laDeschidere, tacut) {
    const eraDeschisa = !$('cal-sheet-backdrop').hidden;
    if (!tacut && !eraDeschisa && typeof sunetSite === 'function') sunetSite('galerie');
    $('cal-sheet').innerHTML = html;
    $('cal-sheet-backdrop').hidden = false;
    requestAnimationFrame(() => $('cal-sheet-backdrop').classList.add('deschis'));
    if (laDeschidere) laDeschidere($('cal-sheet'));
  }
  function inchideFoaia(tacut) {
    if (tacut !== true && typeof sunetSite === 'function') sunetSite('inchide');
    const b = $('cal-sheet-backdrop');
    b.classList.remove('deschis');
    setTimeout(() => { b.hidden = true; $('cal-sheet').innerHTML = ''; }, 220);
  }

  function editeazaSarcina(id) {
    const s = stare.sarcini.get(id);
    if (!s) return;
    const optiuni = caleleMele().map((c) =>
      `<button type="button" data-cal="${c.id}" class="${c.id === s.calendar_id ? 'activ' : ''}" style="--c:${c.culoare}"><i></i>${escapeHtml(c.nume)}</button>`).join('');
    deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <input id="ed-titlu" type="text" maxlength="120" value="${escapeHtml(s.titlu)}" />
      <div class="cal-sheet-row">
        <input id="ed-zi" type="date" value="${s.zi}" />
        <input id="ed-ora" type="time" value="${oraScurta(s.ora)}" />
      </div>
      <div class="cal-add-cals cal-sheet-cals">${optiuni}</div>
      <div class="cal-sheet-actions">
        <button type="button" class="cal-btn-sterge" id="ed-sterge">Șterge</button>
        <button type="button" class="cal-btn-ok" id="ed-salveaza">Salvează</button>
      </div>`, (foaie) => {
      let calId = s.calendar_id;
      foaie.querySelector('.cal-sheet-cals').addEventListener('click', (e) => {
        const b = e.target.closest('[data-cal]');
        if (!b) return;
        calId = Number(b.dataset.cal);
        foaie.querySelectorAll('.cal-sheet-cals button').forEach((x) => x.classList.toggle('activ', x === b));
      });
      $('ed-salveaza').addEventListener('click', async () => {
        const titlu = $('ed-titlu').value.trim();
        if (!titlu) { $('ed-titlu').focus(); return; }
        const modif = { titlu, zi: $('ed-zi').value || s.zi, ora: $('ed-ora').value || null, calendar_id: calId };
        const { data, error } = await _supabase.from('calendar_sarcini').update(modif).eq('id', id).select(CAMPURI_SARCINA).single();
        if (error) { eroare(error, 'modificare'); return; }
        stare.sarcini.set(id, data);
        if (typeof sunetSite === 'function') sunetSite('bifa');
        inchideFoaia(true);
        deseneaza();
      });
      $('ed-sterge').addEventListener('click', async () => {
        const { error } = await _supabase.from('calendar_sarcini').delete().eq('id', id);
        if (error) { eroare(error, 'ștergere'); return; }
        if (typeof sunetSite === 'function') sunetSite('sterge');
        stare.sarcini.delete(id);
        inchideFoaia(true);
        deseneaza();
      });
    });
  }

  // ---------- calendarele mele ----------
  async function creeazaCalendar(nume, culoare) {
    const ordine = caleleMele().length;
    const { data, error } = await _supabase.from('calendare')
      .insert({ owner: eu, nume, culoare, ordine }).select(CAMPURI_CALENDAR).single();
    if (error) { eroare(error, 'calendar nou'); return null; }
    if (!stare.calendare.some((c) => c.id === data.id)) stare.calendare.push(data);
    stare.calendarAles = data.id;
    salveaza('cal-ultimul', data.id);
    return data;
  }

  function culoareLibera() {
    const folosite = caleleMele().map((c) => c.culoare);
    return CULORI.find((c) => !folosite.includes(c)) || CULORI[caleleMele().length % CULORI.length];
  }

  function gestioneazaCalendare() {
    const randuri = caleleMele().map((c) => `
      <li data-cal="${c.id}">
        <button type="button" class="cal-color" style="--c:${c.culoare}" aria-label="Culoare"></button>
        <input type="text" maxlength="30" value="${escapeHtml(c.nume)}" />
        <button type="button" class="cal-del" aria-label="Șterge calendarul">✕</button>
      </li>`).join('');
    deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>Calendarele mele</h3>
      <ul class="cal-mine">${randuri}</ul>
      <form class="cal-new" id="cal-new">
        <button type="button" class="cal-color" id="cal-new-color" style="--c:${culoareLibera()}" aria-label="Culoare"></button>
        <input id="cal-new-name" type="text" maxlength="30" placeholder="Calendar nou (ex. Facultate)" />
        <button type="submit" class="cal-add-btn" aria-label="Creează">+</button>
      </form>`, (foaie) => {
      // culoarea: fiecare atingere trece la următoarea
      const urmatoarea = (c) => CULORI[(CULORI.indexOf(c) + 1) % CULORI.length];

      foaie.querySelector('.cal-mine').addEventListener('click', async (e) => {
        const li = e.target.closest('li[data-cal]');
        if (!li) return;
        const c = calendarDupaId(Number(li.dataset.cal));
        if (!c) return;
        if (e.target.closest('.cal-color')) {
          c.culoare = urmatoarea(c.culoare);
          e.target.closest('.cal-color').style.setProperty('--c', c.culoare);
          deseneaza();
          const { error } = await _supabase.from('calendare').update({ culoare: c.culoare }).eq('id', c.id);
          if (error) eroare(error, 'culoare');
        } else if (e.target.closest('.cal-del')) {
          const btn = e.target.closest('.cal-del');
          // a doua atingere confirmă (se șterg și lucrurile din el)
          if (!btn.classList.contains('sigur')) {
            btn.classList.add('sigur');
            btn.textContent = 'Șterg?';
            setTimeout(() => { btn.classList.remove('sigur'); btn.textContent = '✕'; }, 3000);
            return;
          }
          const { error } = await _supabase.from('calendare').delete().eq('id', c.id);
          if (error) { eroare(error, 'ștergere calendar'); return; }
          if (typeof sunetSite === 'function') sunetSite('sterge');
          stare.calendare = stare.calendare.filter((x) => x.id !== c.id);
          stare.sarcini.forEach((s, id) => { if (s.calendar_id === c.id) stare.sarcini.delete(id); });
          li.remove();
          deseneaza();
        }
      });

      foaie.querySelector('.cal-mine').addEventListener('change', async (e) => {
        const li = e.target.closest('li[data-cal]');
        const c = li && calendarDupaId(Number(li.dataset.cal));
        const nume = e.target.value.trim();
        if (!c || !nume || nume === c.nume) { if (c) e.target.value = c.nume; return; }
        c.nume = nume;
        deseneaza();
        const { error } = await _supabase.from('calendare').update({ nume }).eq('id', c.id);
        if (error) eroare(error, 'redenumire');
      });

      const btnCuloare = $('cal-new-color');
      btnCuloare.addEventListener('click', () => {
        btnCuloare.style.setProperty('--c', urmatoarea(btnCuloare.style.getPropertyValue('--c').trim()));
      });
      $('cal-new').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nume = $('cal-new-name').value.trim();
        if (!nume) { $('cal-new-name').focus(); return; }
        const c = await creeazaCalendar(nume, btnCuloare.style.getPropertyValue('--c').trim());
        if (!c) return;
        if (typeof sunetSite === 'function') sunetSite('adauga');
        deseneaza();
        gestioneazaCalendare(); // redesenăm foaia cu calendarul nou
      });
    });
  }

  // ---------- navigare ----------
  async function mergiLaLuna(luna, ziAleasa) {
    stare.luna = new Date(luna.getFullYear(), luna.getMonth(), 1);
    if (ziAleasa) stare.zi = ziAleasa;
    deseneaza();
    try {
      await incarcaLuna(stare.luna);
      deseneaza();
    } catch (err) { eroare(err, 'încărcare lună'); }
  }
  function schimbaLuna(pas) {
    if (typeof sunetSite === 'function') sunetSite('foaie');
    const l = new Date(stare.luna.getFullYear(), stare.luna.getMonth() + pas, 1);
    // ziua aleasă rămâne aceeași dată în luna nouă (sau ultima zi a ei)
    const z = dinCheie(stare.zi).getDate();
    const ultima = new Date(l.getFullYear(), l.getMonth() + 1, 0).getDate();
    mergiLaLuna(l, cheieZi(new Date(l.getFullYear(), l.getMonth(), Math.min(z, ultima))));
  }

  function legaturi() {
    $('cal-who').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cine]');
      if (!b) return;
      stare.cine = b.dataset.cine;
      salveaza('cal-cine', stare.cine);
      deseneaza();
    });

    $('cal-chips').addEventListener('click', (e) => {
      if (e.target.closest('#cal-manage')) { gestioneazaCalendare(); return; }
      const b = e.target.closest('[data-cal]');
      if (!b) return;
      const id = Number(b.dataset.cal);
      if (stare.ascunse.has(id)) stare.ascunse.delete(id); else stare.ascunse.add(id);
      salveaza('cal-ascunse', [...stare.ascunse]);
      deseneaza();
    });

    $('cal-prev').addEventListener('click', () => schimbaLuna(-1));
    $('cal-next').addEventListener('click', () => schimbaLuna(1));
    $('cal-month-title').addEventListener('click', () => mergiLaLuna(new Date(), azi()));

    $('cal-grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-zi]');
      if (!b) return;
      const d = dinCheie(b.dataset.zi);
      if (d.getMonth() !== stare.luna.getMonth()) mergiLaLuna(d, b.dataset.zi);
      else { stare.zi = b.dataset.zi; deseneaza(); }
    });

    // glisare stânga/dreapta pe lună
    let x0 = null, y0 = null;
    const grila = document.querySelector('.cal-month');
    grila.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    grila.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) schimbaLuna(dx < 0 ? 1 : -1);
    }, { passive: true });

    $('cal-tasks').addEventListener('click', (e) => {
      const li = e.target.closest('.cal-task');
      if (!li || li.classList.contains('strain')) return;
      const id = Number(li.dataset.key);
      if (e.target.closest('.cal-check')) bifeaza(id);
      else editeazaSarcina(id);
    });

    $('cal-up-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-zi]');
      if (!b) return;
      const d = dinCheie(b.dataset.zi);
      if (d.getMonth() !== stare.luna.getMonth()) mergiLaLuna(d, b.dataset.zi);
      else { stare.zi = b.dataset.zi; deseneaza(); }
      document.querySelector('.cal-day').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('cal-add').addEventListener('submit', adaugaSarcina);
    $('cal-add-cals').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cal]');
      if (!b) return;
      stare.calendarAles = Number(b.dataset.cal);
      salveaza('cal-ultimul', stare.calendarAles);
      deseneazaAlegereCalendar();
    });

    $('cal-sheet-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cal-sheet-backdrop') inchideFoaia(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cal-sheet-backdrop').hidden) inchideFoaia(); });
  }

  // ---------- timp real ----------
  let canal = null;
  function ascultaSchimbari() {
    if (canal || typeof _supabase.channel !== 'function') return;
    canal = _supabase.channel('calendar-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_sarcini' }, (p) => {
        if (p.eventType === 'DELETE') stare.sarcini.delete(p.old && p.old.id);
        else if (p.new && p.new.id) {
          if (p.eventType === 'INSERT' && !stare.sarcini.has(p.new.id)) stare.deAnimat.add(p.new.id);
          stare.sarcini.set(p.new.id, { ...p.new });
        }
        deseneaza();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendare' }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = p.old && p.old.id;
          stare.calendare = stare.calendare.filter((c) => c.id !== id);
          stare.sarcini.forEach((s, sid) => { if (s.calendar_id === id) stare.sarcini.delete(sid); });
        } else if (p.new && p.new.id) {
          const i = stare.calendare.findIndex((c) => c.id === p.new.id);
          if (i === -1) stare.calendare.push(p.new); else stare.calendare[i] = p.new;
        }
        deseneaza();
      })
      .subscribe();
  }

  // la revenirea în aplicație reîmprospătăm (dacă timpul real a pierdut ceva)
  async function reimprospateaza() {
    try {
      stare.luniIncarcate.clear();
      const vechi = stare.sarcini;
      stare.sarcini = new Map();
      await incarcaCalendare();
      try { await incarcaLuna(stare.luna); } catch (err) { stare.sarcini = vechi; throw err; }
      deseneaza();
    } catch (err) { console.error('[calendar] reîmprospătare', err); }
  }

  // ---------- puntea spre notițe (notite.js) ----------
  window.CalApp = {
    eu,
    persoane: PERSOANE,
    culori: CULORI,
    calendare: () => stare.calendare,
    cine: () => stare.cine,
    calendarDupaId,
    numeFrumos,
    escapeHtml,
    toast,
    eroare,
    deschideFoaia,
    inchideFoaia,
    foaieDeschisa: () => !$('cal-sheet-backdrop').hidden,
    gestioneazaCalendare,
  };

  // ---------- pornire ----------
  async function porneste() {
    if (!localStorage.getItem('berea_auth_ok')) { window.location.href = 'index.html'; return; }
    if (!['toti', ...PERSOANE].includes(stare.cine)) stare.cine = 'toti';
    stare.luna = new Date(); stare.luna.setDate(1);
    stare.zi = azi();
    legaturi();
    deseneaza();
    try {
      await Promise.all([incarcaCalendare(), incarcaLuna(stare.luna)]);
      deseneaza();
      ascultaSchimbari();
    } catch (err) {
      eroare(err, 'pornire');
    }
    let ascunsLa = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ascunsLa = Date.now();
      else if (ascunsLa && Date.now() - ascunsLa > 30000) reimprospateaza();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', porneste);
  else porneste();
})();
