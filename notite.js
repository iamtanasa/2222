'use strict';

// Notițele din Calendar 📝
// Fiecare calendar (Facultate, Asociație…) e automat un folder de notițe, iar pe
// lângă ele ne putem face foldere de mână. Editorul are tot ce are o aplicație de
// notițe: titlu, formatare (B/I/U/S, titluri, culori, marcaj, aliniere), liste cu
// buline, numerotate și de bifat, poze, data, fixare sus, favorite, culoarea
// notiței, mutare între foldere, „doar pentru mine”, duplicare, trimitere, căutare,
// sortare, grilă/listă și coș de gunoi (30 de zile). Salvarea e automată.
// Datele: tabelele notite + notite_foldere din Supabase (vezi notite-setup.sql).

(function () {
  const App = window.CalApp;
  if (!App) return;
  const eu = App.eu;
  const esc = App.escapeHtml;
  const $ = (id) => document.getElementById(id);

  const CAMPURI_NOTA = 'id, owner, calendar_id, folder_id, titlu, continut, culoare, fixata, favorita, privata, sters_la, created_at, updated_at';
  const CAMPURI_FOLDER = 'id, owner, nume, culoare, ordine';
  const ZILE_COS = 30;
  const LUNI_SCURT = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sept.', 'oct.', 'nov.', 'dec.'];
  const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

  // culoarea de fundal a unei notițe (null = sticla obișnuită)
  const CULORI_NOTA = [null, '#e9c46a', '#2a9d8f', '#3a86ff', '#8338ec', '#ff006e', '#fb5607', '#264653'];
  const CULORI_TEXT = ['#ffffff', '#ffe066', '#7af0c8', '#9bd1ff', '#e0c3ff', '#ffb4c2', '#2b2d42'];
  const CULORI_MARCAJ = ['transparent', 'rgba(255, 224, 102, 0.6)', 'rgba(122, 240, 200, 0.5)', 'rgba(155, 209, 255, 0.55)', 'rgba(224, 195, 255, 0.55)', 'rgba(255, 77, 109, 0.55)'];

  const st = {
    mod: 'calendar',
    folder: citeste('nt-folder', 'toate'),
    cauta: '',
    sort: citeste('nt-sort', 'modif'),         // modif | creat | titlu
    vedere: citeste('nt-vedere', 'grila'),     // grila | lista
    note: new Map(),
    foldere: [],
    incarcat: false,
    seIncarca: false,
  };
  let ed = null; // notița deschisă: { n, modificat, readOnly, gol }

  function citeste(cheie, implicit) {
    try { const v = localStorage.getItem(cheie); return v === null ? implicit : JSON.parse(v); } catch (_) { return implicit; }
  }
  function salveazaLocal(cheie, v) {
    try { localStorage.setItem(cheie, JSON.stringify(v)); } catch (_) {}
  }
  const sunet = (n) => { if (typeof sunetSite === 'function') sunetSite(n); };

  function eroare(err, ce) {
    console.error('[notite]', ce, err);
    const m = err && ((err.message || '') + ' ' + (err.code || ''));
    App.toast(/PGRST205|42P01|Could not find the table|does not exist|column/i.test(m || '')
      ? 'Notițele nu sunt încă activate în Supabase.'
      : 'Nu s-a putut salva. Verifică internetul.');
  }

  function rgba(hex, a) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return '';
    return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${a})`;
  }

  function cand(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const acum = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    const ora = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.toDateString() === acum.toDateString()) return ora;
    const ieri = new Date(acum); ieri.setDate(acum.getDate() - 1);
    if (d.toDateString() === ieri.toDateString()) return 'ieri';
    return `${d.getDate()} ${LUNI_SCURT[d.getMonth()]}${d.getFullYear() !== acum.getFullYear() ? ' ' + d.getFullYear() : ''}`;
  }
  function candLung(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getDate()} ${LUNI[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- HTML sigur (ce se salvează și ce se afișează) ----------
  const TAGURI = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'H1', 'H2', 'H3', 'P', 'DIV', 'BR', 'UL', 'OL', 'LI', 'SPAN', 'FONT', 'IMG', 'BLOCKQUOTE', 'HR', 'SUB', 'SUP']);
  const ARUNCA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'SVG', 'MATH', 'TEMPLATE', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'VIDEO', 'AUDIO', 'CANVAS', 'NOSCRIPT']);
  const STILURI = ['color', 'background-color', 'text-align', 'margin-left', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line'];

  function curata(html, faraCulori) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '');
    (function parcurge(nod) {
      Array.from(nod.childNodes).forEach((c) => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1) { c.remove(); return; }
        const tag = c.tagName.toUpperCase();
        if (ARUNCA.has(tag)) { c.remove(); return; }
        if (!TAGURI.has(tag)) { parcurge(c); c.replaceWith(...Array.from(c.childNodes)); return; }
        const stil = [];
        STILURI.forEach((p) => {
          if (faraCulori && (p === 'color' || p === 'background-color')) return;
          const v = c.style ? c.style.getPropertyValue(p) : '';
          if (v && !/url\(|expression|javascript/i.test(v)) stil.push(`${p}: ${v}`);
        });
        const src = tag === 'IMG' ? c.getAttribute('src') || '' : '';
        const culoareFont = tag === 'FONT' && !faraCulori ? c.getAttribute('color') : '';
        const bifat = tag === 'LI' && c.getAttribute('data-gata') === '1';
        const check = tag === 'UL' && c.classList.contains('nt-check');
        Array.from(c.attributes).forEach((a) => c.removeAttribute(a.name));
        if (stil.length) c.setAttribute('style', stil.join('; '));
        if (tag === 'IMG') {
          if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src) || /^https:\/\//i.test(src)) { c.setAttribute('src', src); c.setAttribute('alt', ''); } else { c.remove(); return; }
        }
        if (culoareFont && /^#?[\w(),.\s%]+$/.test(culoareFont)) c.setAttribute('color', culoareFont);
        if (bifat) c.setAttribute('data-gata', '1');
        if (check) c.className = 'nt-check';
        parcurge(c);
      });
    })(t.content);
    return t.innerHTML;
  }

  function esteGol(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    return !t.content.querySelector('img, hr') && !t.content.textContent.trim();
  }

  // titlu, fragment de text, prima poză și progresul listei de bifat (păstrat cât nu se schimbă notița)
  function analiza(n) {
    const cheie = n.updated_at + '|' + (n.continut || '').length;
    if (n._a && n._a.cheie === cheie) return n._a;
    const t = document.createElement('template');
    t.innerHTML = String(n.continut || '').replace(/<(br|hr)[^>]*>|<\/(p|div|li|h1|h2|h3|blockquote)>/gi, '$&\n');
    const text = t.content.textContent.replace(/[ \t ]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    const img = t.content.querySelector('img');
    const bife = t.content.querySelectorAll('ul.nt-check > li');
    const bifate = t.content.querySelectorAll('ul.nt-check > li[data-gata="1"]');
    n._a = {
      cheie,
      text,
      poza: img ? img.getAttribute('src') : '',
      bife: bife.length,
      bifate: bifate.length,
      cuvinte: text ? text.split(/\s+/).length : 0,
    };
    return n._a;
  }

  // ---------- foldere ----------
  const folderDupaId = (id) => st.foldere.find((f) => f.id === id);
  const pentruCine = (owner) => App.cine() === 'toti' || owner === App.cine();

  function notaVizibila(n) {
    if (n.owner !== eu && n.privata) return false;
    return pentruCine(n.owner);
  }

  // folderul unei notițe: { key, nume, culoare, owner, tip }
  function folderNota(n) {
    const c = n.calendar_id && App.calendarDupaId(n.calendar_id);
    if (c) return { key: 'c' + c.id, nume: c.nume, culoare: c.culoare, owner: c.owner, tip: 'calendar' };
    const f = n.folder_id && folderDupaId(n.folder_id);
    if (f) return { key: 'f' + f.id, nume: f.nume, culoare: f.culoare, owner: f.owner, tip: 'manual' };
    return null;
  }

  function inFolder(n, key) {
    if (key === 'cos') return !!n.sters_la && n.owner === eu;
    if (n.sters_la || !notaVizibila(n)) return false;
    if (key === 'toate') return true;
    if (key === 'fav') return !!n.favorita;
    if (key === 'fara') return !folderNota(n);
    const f = folderNota(n);
    return !!f && f.key === key;
  }

  function folderePosibile() {
    const lista = [{ key: 'toate', nume: 'Toate', emoji: '📒' }];
    App.calendare().filter((c) => pentruCine(c.owner)).forEach((c) =>
      lista.push({ key: 'c' + c.id, nume: c.nume, culoare: c.culoare, owner: c.owner, tip: 'calendar', id: c.id }));
    st.foldere.filter((f) => pentruCine(f.owner)).forEach((f) =>
      lista.push({ key: 'f' + f.id, nume: f.nume, culoare: f.culoare, owner: f.owner, tip: 'manual', id: f.id }));
    const numar = (key) => { let k = 0; st.note.forEach((n) => { if (inFolder(n, key)) k++; }); return k; };
    if (numar('fara')) lista.push({ key: 'fara', nume: 'Fără folder', emoji: '📄' });
    if (numar('fav')) lista.push({ key: 'fav', nume: 'Favorite', emoji: '⭐' });
    // coșul e al fiecăruia: îl vezi doar pe al tău, nu și în pagina celuilalt
    if (eu && (App.cine() === 'toti' || App.cine() === eu)) lista.push({ key: 'cos', nume: 'Coș', emoji: '🗑️' });
    lista.forEach((f) => { f.numar = numar(f.key); });
    return lista;
  }

  // ---------- încărcare ----------
  async function incarca() {
    if (st.seIncarca) return;
    st.seIncarca = true;
    try {
      let q = _supabase.from('notite').select(CAMPURI_NOTA);
      q = eu ? q.or(`owner.eq.${eu},privata.eq.false`) : q.eq('privata', false);
      const [rn, rf] = await Promise.all([
        q,
        _supabase.from('notite_foldere').select(CAMPURI_FOLDER).order('ordine').order('id'),
      ]);
      if (rn.error) throw rn.error;
      if (rf.error) throw rf.error;
      const noi = new Map();
      (rn.data || []).forEach((n) => noi.set(n.id, n));
      // păstrăm notița deschisă așa cum e în editor
      if (ed && ed.n.id && st.note.has(ed.n.id)) noi.set(ed.n.id, st.note.get(ed.n.id));
      st.note = noi;
      st.foldere = rf.data || [];
      st.incarcat = true;
      golesteCosulVechi();
      ascultaSchimbari();
    } catch (err) {
      eroare(err, 'încărcare');
    } finally {
      st.seIncarca = false;
      deseneaza();
    }
  }

  async function golesteCosulVechi() {
    const limita = Date.now() - ZILE_COS * 86400000;
    const vechi = [];
    st.note.forEach((n) => { if (n.owner === eu && n.sters_la && new Date(n.sters_la).getTime() < limita) vechi.push(n.id); });
    if (!vechi.length) return;
    const { error } = await _supabase.from('notite').delete().in('id', vechi);
    if (!error) { vechi.forEach((id) => st.note.delete(id)); deseneaza(); }
  }

  // ---------- desenare ----------
  function pune(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }

  let programat = false;
  function deseneaza() {
    if (programat) return;
    programat = true;
    Promise.resolve().then(() => {
      programat = false;
      if (st.mod !== 'notite') return;
      deseneazaFoldere();
      deseneazaCap();
      deseneazaLista();
      deseneazaFab();
    });
  }

  function folderCurent() {
    const lista = folderePosibile();
    let f = lista.find((x) => x.key === st.folder);
    if (!f) { f = lista[0]; st.folder = f.key; }
    return { f, lista };
  }

  function deseneazaFoldere() {
    const { lista } = folderCurent();
    const toti = App.cine() === 'toti';
    const html = lista.map((f) => {
      const pct = f.culoare ? '<i></i>' : `<em>${f.emoji}</em>`;
      const al = toti && f.owner ? `<small>${esc(App.numeFrumos(f.owner).charAt(0))}</small>` : '';
      const nr = f.numar ? `<b>${f.numar}</b>` : '';
      return `<button type="button" class="cal-chip${f.key === st.folder ? ' activ' : ''}" data-f="${f.key}" ${f.culoare ? `style="--c:${f.culoare}"` : ''}>${pct}${esc(f.nume)}${al}${nr}</button>`;
    });
    if (eu) html.unshift('<button type="button" class="cal-chip cal-chip-plus" id="nt-foldere-noi" aria-label="Foldere">+</button>');
    pune($('nt-foldere'), html.join(''));
    const activ = $('nt-foldere').querySelector('.activ');
    if (activ && !$('nt-foldere')._derulat) { $('nt-foldere')._derulat = true; activ.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  }

  function deseneazaCap() {
    const { f } = folderCurent();
    let actiune = '';
    if (f.tip === 'manual' && f.owner === eu) actiune = '<button type="button" class="nt-cap-btn" id="nt-cap-edit" aria-label="Editează folderul">✎</button>';
    if (f.key === 'cos' && f.numar) actiune = '<button type="button" class="nt-cap-btn" id="nt-cap-golire">Golește</button>';
    pune($('nt-folder-head'), `
      <div class="nt-cap-text" ${f.culoare ? `style="--c:${f.culoare}"` : ''}>
        <h2>${f.culoare ? '<i></i>' : ''}${esc(f.nume)} <span>${f.numar}</span></h2>
      </div>${actiune}`);
  }

  function noteleAfisate() {
    const cauta = st.cauta.trim().toLowerCase();
    const lista = [];
    st.note.forEach((n) => {
      if (!inFolder(n, st.folder)) return;
      if (cauta) {
        const a = analiza(n);
        if (!(n.titlu || '').toLowerCase().includes(cauta) && !a.text.toLowerCase().includes(cauta)) return;
      }
      lista.push(n);
    });
    const comp = {
      modif: (a, b) => String(b.updated_at).localeCompare(String(a.updated_at)),
      creat: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
      titlu: (a, b) => titluAfisat(a).localeCompare(titluAfisat(b), 'ro', { sensitivity: 'base' }),
    }[st.sort] || (() => 0);
    if (st.folder === 'cos') return lista.sort((a, b) => String(b.sters_la).localeCompare(String(a.sters_la)));
    return lista.sort((a, b) => (b.fixata ? 1 : 0) - (a.fixata ? 1 : 0) || comp(a, b));
  }

  function titluAfisat(n) {
    if (n.titlu && n.titlu.trim()) return n.titlu.trim();
    const t = analiza(n).text.split('\n')[0];
    return t ? t.slice(0, 60) : 'Fără titlu';
  }

  function evidentiaza(text) {
    const s = esc(text);
    const c = st.cauta.trim();
    if (!c) return s;
    const re = new RegExp('(' + esc(c).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return s.replace(re, '<mark>$1</mark>');
  }

  function card(n) {
    const a = analiza(n);
    const titlu = titluAfisat(n);
    const areTitlu = !!(n.titlu && n.titlu.trim());
    let text = a.text;
    if (!areTitlu) text = text.split('\n').slice(1).join('\n');
    text = text.slice(0, st.vedere === 'grila' ? 180 : 120);
    const f = folderNota(n);
    const arataFolder = st.folder === 'toate' || st.folder === 'fav' || st.folder === 'cos';
    const strain = n.owner !== eu;
    const semne = [n.fixata && st.folder !== 'cos' ? '📌' : '', n.favorita ? '⭐' : '', n.privata ? '🔒' : ''].join('');
    const cls = ['nt-card'];
    if (n.culoare) cls.push('colorat');
    if (strain) cls.push('strain');
    const stil = n.culoare ? `style="--n:${rgba(n.culoare, 0.55)};--nb:${n.culoare}"` : '';
    let jos = `<time>${st.folder === 'cos' ? 'șters ' + cand(n.sters_la) : cand(n.updated_at)}</time>`;
    if (arataFolder && f) jos += `<span class="nt-card-folder" style="--c:${f.culoare}"><i></i>${esc(f.nume)}</span>`;
    if (strain && App.cine() === 'toti') jos += `<span class="nt-card-al">${esc(App.numeFrumos(n.owner))}</span>`;
    return `<div class="${cls.join(' ')}" data-id="${n.id}" role="button" tabindex="0" ${stil}>
      <div class="nt-card-sus"><h3>${evidentiaza(titlu)}</h3>${semne ? `<span class="nt-card-semne">${semne}</span>` : ''}</div>
      ${a.poza && st.vedere === 'grila' ? `<img class="nt-card-img" src="${esc(a.poza)}" alt="" loading="lazy" />` : ''}
      ${text ? `<p>${evidentiaza(text)}</p>` : ''}
      ${a.bife ? `<span class="nt-card-bife${a.bifate === a.bife ? ' toate' : ''}">☑ ${a.bifate}/${a.bife}</span>` : ''}
      <footer>${jos}</footer>
    </div>`;
  }

  function deseneazaLista() {
    const lista = noteleAfisate();
    const el = $('nt-lista');
    el.classList.toggle('lista', st.vedere === 'lista');
    if (!st.incarcat) { pune(el, '<p class="cal-empty">Se încarcă…</p>'); return; }
    if (!lista.length) {
      const gol = st.cauta.trim() ? 'Nimic găsit 🔍' : st.folder === 'cos' ? 'Gol ✨' : 'Liber 🌿';
      pune(el, `<p class="cal-empty nt-gol">${gol}</p>`);
      return;
    }
    const fixate = st.folder !== 'cos' ? lista.filter((n) => n.fixata) : [];
    const restul = st.folder !== 'cos' ? lista.filter((n) => !n.fixata) : lista;
    let html = '';
    if (fixate.length && restul.length) {
      html += `<h4 class="nt-sectiune">📌 Fixate</h4><div class="nt-grup">${fixate.map(card).join('')}</div>`;
      html += `<h4 class="nt-sectiune">Altele</h4><div class="nt-grup">${restul.map(card).join('')}</div>`;
    } else {
      html += `<div class="nt-grup">${lista.map(card).join('')}</div>`;
    }
    pune(el, html);
  }

  // în ce folder ajunge o notiță nouă scrisă din folderul ales
  function tintaNoua() {
    const { f } = folderCurent();
    if (!eu || f.key === 'cos') return null;
    // notițele mele se văd doar la „Amândoi” sau la numele meu
    if (App.cine() !== 'toti' && App.cine() !== eu) return null;
    return {
      calendar_id: f.tip === 'calendar' ? f.id : null,
      folder_id: f.tip === 'manual' ? f.id : null,
      favorita: f.key === 'fav',
    };
  }
  const poateAdauga = () => !!tintaNoua();

  function deseneazaFab() {
    $('nt-fab').hidden = st.mod !== 'notite' || !poateAdauga() || !!ed;
  }

  // ---------- modurile paginii: Calendar / Notițe ----------
  function seteazaMod(mod, tacut) {
    st.mod = mod === 'notite' ? 'notite' : 'calendar';
    salveazaLocal('cal-mod', st.mod);
    const n = st.mod === 'notite';
    $('vedere-calendar').hidden = n;
    $('vedere-notite').hidden = !n;
    document.querySelectorAll('#cal-mod [data-mod]').forEach((b) => {
      b.classList.toggle('activ', b.dataset.mod === st.mod);
      b.setAttribute('aria-selected', b.dataset.mod === st.mod);
    });
    document.querySelector('.cal-page h1').textContent = n ? 'Notițe' : 'Calendar';
    document.querySelector('.cal-page .main-icon').textContent = n ? '📝' : '🗓️';
    document.title = n ? 'Notițe' : 'Calendar';
    try { history.replaceState(history.state, '', n ? '#notite' : location.pathname + location.search); } catch (_) {}
    if (!tacut) sunet('foaie');
    if (n && !st.incarcat) incarca();
    deseneazaFab();
    deseneaza();
  }

  // ---------- editorul ----------
  const corp = () => $('nt-ed-corp');
  let salvareTimer = null;
  let lant = Promise.resolve();
  let intervalSalvat = null;

  function arataStare(text) {
    $('nt-ed-stare').textContent = text;
  }

  function deschideEditor(n, dinIstoricNou) {
    if (ed) inchideEditor(false, true);
    const readOnly = !eu || n.owner !== eu || !!n.sters_la;
    ed = { n: { ...n }, modificat: false, readOnly, gol: esteGol(n.continut) && !n.titlu };
    delete ed.n._a;
    const el = $('nt-editor');
    $('nt-ed-titlu').value = n.titlu || '';
    $('nt-ed-titlu').readOnly = readOnly;
    corp().innerHTML = curata(n.continut || '');
    corp().contentEditable = readOnly ? 'false' : 'true';
    corp().classList.toggle('gol', esteGol(corp().innerHTML));
    el.classList.toggle('citire', readOnly);
    $('nt-ed-unelte').hidden = readOnly;
    $('nt-ed-pop').hidden = true;
    arataStare(readOnly ? (n.sters_la ? 'În coș' : `Notița lui ${App.numeFrumos(n.owner)}`) : n.id ? '' : 'Notiță nouă');
    deseneazaCapEditor();
    deseneazaInfo();
    el.hidden = false;
    document.documentElement.classList.add('nt-blocat');
    potrivesteEcran();
    requestAnimationFrame(() => el.classList.add('deschis'));
    $('nt-ed-scroll').scrollTop = 0;
    deseneazaFab();
    if (!readOnly && !n.id) setTimeout(() => corp().focus(), 260);
    sunet('deschide');
  }

  function deseneazaCapEditor() {
    if (!ed) return;
    const n = ed.n;
    const el = $('nt-editor');
    el.style.setProperty('--nt-tenta', n.culoare ? rgba(n.culoare, 0.5) : 'transparent');
    $('nt-ed-fix').classList.toggle('activ', !!n.fixata);
    $('nt-ed-fav').classList.toggle('activ', !!n.favorita);
    $('nt-ed-fav').textContent = n.favorita ? '★' : '☆';
    $('nt-ed-fix').hidden = $('nt-ed-fav').hidden = ed.readOnly;
    $('nt-ed-mai').hidden = !eu || (ed.readOnly && n.owner !== eu);
    const f = folderNota(n);
    const b = $('nt-ed-folder');
    b.innerHTML = f ? `<i style="background:${f.culoare}"></i>${esc(f.nume)}${n.privata ? ' · 🔒 doar pentru mine' : ''} <span>›</span>`
      : `📄 Fără folder${n.privata ? ' · 🔒 doar pentru mine' : ''} <span>›</span>`;
    b.disabled = ed.readOnly;
  }

  function deseneazaInfo() {
    if (!ed) return;
    const n = ed.n;
    const text = corp().innerText || '';
    const cuvinte = text.trim() ? text.trim().split(/\s+/).length : 0;
    const parti = [];
    if (n.updated_at) parti.push(`Modificată ${cand(n.updated_at)}`);
    parti.push(cuvinte === 1 ? '1 cuvânt' : `${cuvinte} cuvinte`);
    parti.push(`${text.replace(/\n/g, '').length} caractere`);
    $('nt-ed-info').textContent = parti.join(' · ');
  }

  function modificat() {
    if (!ed || ed.readOnly) return;
    ed.modificat = true;
    arataStare('Se salvează…');
    clearTimeout(salvareTimer);
    salvareTimer = setTimeout(salveaza, 800);
  }

  // instantaneul se ia acum (editorul se poate închide între timp), trimiterea vine la rând
  function salveaza() {
    clearTimeout(salvareTimer);
    if (!ed || !ed.modificat || ed.readOnly) return lant;
    const e = ed;
    e.modificat = false;
    const titlu = $('nt-ed-titlu').value.trim();
    const continut = curata(corp().innerHTML);
    e.gol = !titlu && esteGol(continut);
    const camp = {
      titlu,
      continut: e.gol ? '' : continut,
      culoare: e.n.culoare || null,
      fixata: !!e.n.fixata,
      favorita: !!e.n.favorita,
      privata: !!e.n.privata,
      calendar_id: e.n.calendar_id || null,
      folder_id: e.n.folder_id || null,
      updated_at: new Date().toISOString(),
    };
    lant = lant.then(() => trimite(e, camp)).catch((err) => console.error('[notite] salvare', err));
    return lant;
  }

  async function trimite(e, camp) {
    if (!e.n.id) {
      if (e.gol) { if (ed === e) arataStare('Notiță nouă'); return; }
      const { data, error } = await _supabase.from('notite').insert({ ...camp, owner: eu })
        .select('id, created_at, updated_at').single();
      if (error) { e.modificat = true; if (ed === e) arataStare('Nesalvată ⚠️'); eroare(error, 'notiță nouă'); return; }
      Object.assign(e.n, camp, data, { owner: eu });
      st.note.set(data.id, { ...e.n });
    } else {
      const { error } = await _supabase.from('notite').update(camp).eq('id', e.n.id);
      if (error) { e.modificat = true; if (ed === e) arataStare('Nesalvată ⚠️'); eroare(error, 'salvare'); return; }
      Object.assign(e.n, camp);
      st.note.set(e.n.id, { ...e.n });
    }
    if (ed === e && !e.modificat) {
      arataStare('Salvată ✓');
      clearTimeout(intervalSalvat);
      intervalSalvat = setTimeout(() => { if (ed === e && !e.modificat) arataStare(''); }, 1800);
      deseneazaInfo();
    }
    deseneaza();
  }

  async function inchideEditor(dinIstoric, fara) {
    if (!ed) return;
    const e = ed;
    salveaza();
    ed = null;
    const el = $('nt-editor');
    el.classList.remove('deschis');
    $('nt-ed-pop').hidden = true;
    if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    setTimeout(() => { if (!ed) { el.hidden = true; corp().innerHTML = ''; } }, 230);
    document.documentElement.classList.remove('nt-blocat');
    deseneazaFab();
    deseneaza();
    await lant;
    // o notiță golită de tot nu are rost păstrată
    if (e.n.id && !e.readOnly && e.gol) {
      const { error } = await _supabase.from('notite').delete().eq('id', e.n.id);
      if (!error) { st.note.delete(e.n.id); deseneaza(); }
    }
  }

  // tastatura de pe telefon micșorează ecranul: editorul (cu bara de unelte) rămâne deasupra ei
  function potrivesteEcran() {
    const el = $('nt-editor');
    const vv = window.visualViewport;
    if (!vv || el.hidden) { el.style.height = ''; el.style.transform = ''; return; }
    el.style.height = vv.height + 'px';
    el.style.transform = vv.offsetTop ? `translateY(${vv.offsetTop}px)` : '';
  }

  // ---------- formatare ----------
  let intervalSelectie = null;
  function salveazaSelectia() {
    const s = window.getSelection();
    if (s && s.rangeCount && corp().contains(s.anchorNode)) intervalSelectie = s.getRangeAt(0).cloneRange();
  }
  function focusCorp() {
    const c = corp();
    if (document.activeElement !== c) {
      c.focus();
      const s = window.getSelection();
      s.removeAllRanges();
      if (intervalSelectie && c.contains(intervalSelectie.startContainer)) s.addRange(intervalSelectie);
      else { const r = document.createRange(); r.selectNodeContents(c); r.collapse(false); s.addRange(r); }
    }
  }
  function exec(cmd, val) {
    focusCorp();
    try { document.execCommand('styleWithCSS', false, true); } catch (_) {}
    document.execCommand(cmd, false, val === undefined ? null : val);
    dupaFormatare();
  }
  function dupaFormatare() {
    corp().classList.toggle('gol', esteGol(corp().innerHTML));
    salveazaSelectia();
    actualizeazaUnelte();
    modificat();
  }

  function elementSelectie() {
    const s = window.getSelection();
    if (!s || !s.rangeCount) return null;
    let n = s.anchorNode;
    if (n && n.nodeType === 3) n = n.parentNode;
    return n && corp().contains(n) ? n : null;
  }
  function listaCurenta() {
    const el = elementSelectie();
    const li = el && el.closest('li');
    return li && corp().contains(li) ? li.parentElement : null;
  }

  function listaDeBifat() {
    const l = listaCurenta();
    if (l && l.tagName === 'UL' && l.classList.contains('nt-check')) { exec('insertUnorderedList'); return; } // scoate lista
    if (l && l.tagName === 'UL') { l.classList.add('nt-check'); dupaFormatare(); return; }
    if (l && l.tagName === 'OL') exec('insertOrderedList');
    exec('insertUnorderedList');
    const noua = listaCurenta();
    if (noua && noua.tagName === 'UL') { noua.classList.add('nt-check'); dupaFormatare(); }
  }

  function listaSimpla(cmd) {
    const l = listaCurenta();
    if (cmd === 'insertUnorderedList' && l && l.tagName === 'UL' && l.classList.contains('nt-check')) {
      l.classList.remove('nt-check');
      l.querySelectorAll(':scope > li[data-gata]').forEach((li) => li.removeAttribute('data-gata'));
      dupaFormatare();
      return;
    }
    exec(cmd);
  }

  function actualizeazaUnelte() {
    if (!ed || ed.readOnly) return;
    const l = listaCurenta();
    const check = !!(l && l.classList.contains('nt-check'));
    const stare = (cmd) => { try { return document.queryCommandState(cmd); } catch (_) { return false; } };
    $('nt-ed-unelte').querySelectorAll('[data-cmd]').forEach((b) => {
      const c = b.dataset.cmd;
      let activ = false;
      if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) activ = stare(c);
      else if (c === 'insertUnorderedList') activ = !!(l && l.tagName === 'UL' && !check);
      else if (c === 'insertOrderedList') activ = !!(l && l.tagName === 'OL');
      else if (c === 'check') activ = check;
      b.classList.toggle('activ', activ);
    });
  }

  function arataPop(tip, buton) {
    const pop = $('nt-ed-pop');
    if (!pop.hidden && pop.dataset.tip === tip) { pop.hidden = true; return; }
    let html = '';
    if (tip === 'stil') {
      html = [['h2', 'Titlu', 'nt-p-h2'], ['h3', 'Subtitlu', 'nt-p-h3'], ['div', 'Normal', ''], ['blockquote', 'Citat', 'nt-p-cit']]
        .map(([v, t, c]) => `<button type="button" data-sunet="" data-bloc="${v}" class="nt-pop-txt ${c}">${t}</button>`).join('');
    } else if (tip === 'culoare') {
      html = CULORI_TEXT.map((c) => `<button type="button" data-sunet="" data-culoare="${c}" class="nt-pop-cul" style="--c:${c}" aria-label="Culoare"></button>`).join('');
    } else if (tip === 'marcaj') {
      html = CULORI_MARCAJ.map((c) => `<button type="button" data-sunet="" data-marcaj="${c}" class="nt-pop-cul${c === 'transparent' ? ' fara' : ''}" style="--c:${c}" aria-label="Marcaj"></button>`).join('');
    } else if (tip === 'aliniere') {
      html = [['justifyLeft', '⯇ Stânga'], ['justifyCenter', '≡ Centru'], ['justifyRight', 'Dreapta ⯈']]
        .map(([v, t]) => `<button type="button" data-sunet="" data-aliniere="${v}" class="nt-pop-txt">${t}</button>`).join('');
    }
    pop.innerHTML = html;
    pop.dataset.tip = tip;
    pop.hidden = false;
    // poziționat deasupra butonului care l-a deschis
    const r = buton.getBoundingClientRect();
    const re = $('nt-editor').getBoundingClientRect();
    const lat = Math.min(pop.offsetWidth, re.width - 16);
    pop.style.left = Math.max(8, Math.min(r.left - re.left + r.width / 2 - lat / 2, re.width - lat - 8)) + 'px';
  }

  function comanda(cmd, buton) {
    if (!ed || ed.readOnly) return;
    if (cmd !== 'stil' && cmd !== 'culoare' && cmd !== 'marcaj' && cmd !== 'aliniere') $('nt-ed-pop').hidden = true;
    switch (cmd) {
      case 'check': listaDeBifat(); break;
      case 'insertUnorderedList':
      case 'insertOrderedList': listaSimpla(cmd); break;
      case 'stil': case 'culoare': case 'marcaj': case 'aliniere': focusCorp(); arataPop(cmd, buton); break;
      case 'poza': $('nt-ed-fisier').click(); break;
      case 'data': {
        const d = new Date();
        const pad = (x) => String(x).padStart(2, '0');
        exec('insertText', `${d.getDate()} ${LUNI[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())} `);
        break;
      }
      case 'removeFormat': exec('removeFormat'); exec('formatBlock', '<div>'); break;
      default: exec(cmd);
    }
  }

  // ---------- poze ----------
  function comprimaPoza(fisier) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fisier);
      const img = new Image();
      img.onload = () => {
        const max = 1280;
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('poza nu se poate citi')); };
      img.src = url;
    });
  }

  async function inserarePoza(fisier) {
    if (!fisier || !ed || ed.readOnly) return;
    arataStare('Se pune poza…');
    try {
      const data = await comprimaPoza(fisier);
      exec('insertHTML', `<img src="${data}" alt=""><div><br></div>`);
      sunet('poza');
    } catch (err) {
      console.error('[notite] poză', err);
      App.toast('Poza nu a putut fi adăugată.');
      arataStare('');
    }
  }

  function optiuniPoza(img) {
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <img class="nt-sheet-img" src="${esc(img.getAttribute('src'))}" alt="" />
      <div class="cal-sheet-actions">
        <button type="button" class="cal-btn-sterge" id="nt-poza-sterge">Șterge poza</button>
        <button type="button" class="cal-btn-ok" id="nt-poza-ok">Gata</button>
      </div>`, () => {
      $('nt-poza-ok').addEventListener('click', () => App.inchideFoaia());
      $('nt-poza-sterge').addEventListener('click', () => {
        img.remove();
        sunet('sterge');
        App.inchideFoaia(true);
        dupaFormatare();
      });
    });
  }

  // ---------- acțiuni pe notițe ----------
  // n poate fi notița din editor (ed.n) sau una din listă
  async function schimbaNota(n, modif) {
    if (ed && (ed.n === n || (n.id && ed.n.id === n.id))) {
      Object.assign(ed.n, modif);
      deseneazaCapEditor();
      ed.modificat = true;
      // o notiță nouă și goală nu se salvează doar pentru că i s-a ales o culoare
      salveaza();
      return;
    }
    const vechi = {};
    Object.keys(modif).forEach((k) => { vechi[k] = n[k]; });
    const local = st.note.get(n.id);
    if (local) Object.assign(local, modif);
    deseneaza();
    const { error } = await _supabase.from('notite').update(modif).eq('id', n.id);
    if (error) { if (local) Object.assign(local, vechi); deseneaza(); eroare(error, 'modificare'); }
  }

  async function laCos(n) {
    const acum = new Date().toISOString();
    if (ed && (ed.n === n || ed.n.id === n.id)) {
      const e = ed;
      e.n.sters_la = acum;
      e.modificat = true;
      salveaza();
      await inchideEditor();
      if (!e.n.id) return;
      await _supabase.from('notite').update({ sters_la: acum }).eq('id', e.n.id);
      const l = st.note.get(e.n.id);
      if (l) l.sters_la = acum;
    } else {
      await schimbaNota(n, { sters_la: acum });
    }
    sunet('sterge');
    App.toast('Mutată în coș 🗑️');
    deseneaza();
  }

  async function stergeDefinitiv(ids) {
    const { error } = await _supabase.from('notite').delete().in('id', ids);
    if (error) { eroare(error, 'ștergere'); return; }
    ids.forEach((id) => st.note.delete(id));
    sunet('sterge');
    deseneaza();
  }

  async function duplica(n) {
    const sursa = ed && ed.n.id === n.id ? { ...ed.n, titlu: $('nt-ed-titlu').value, continut: curata(corp().innerHTML) } : n;
    const copie = {
      owner: eu,
      titlu: (sursa.titlu || titluAfisat(sursa)) + ' (copie)',
      continut: sursa.continut || '',
      culoare: sursa.culoare || null,
      calendar_id: sursa.calendar_id || null,
      folder_id: sursa.folder_id || null,
      privata: !!sursa.privata,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await _supabase.from('notite').insert(copie).select(CAMPURI_NOTA).single();
    if (error) { eroare(error, 'duplicare'); return; }
    st.note.set(data.id, data);
    sunet('adauga');
    App.toast('Copia e gata 📄');
    deseneaza();
  }

  async function trimiteNota(n) {
    let titlu = n.titlu || '', text;
    if (ed && (ed.n === n || ed.n.id === n.id)) { titlu = $('nt-ed-titlu').value; text = corp().innerText; } else text = analiza(n).text;
    const tot = [titlu.trim(), text.trim()].filter(Boolean).join('\n\n');
    if (!tot) { App.toast('Notița e goală.'); return; }
    try {
      if (navigator.share) { await navigator.share({ title: titlu || 'Notiță', text: tot }); return; }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(tot); App.toast('Textul a fost copiat 📋'); } catch (_) { App.toast('Nu s-a putut copia.'); }
  }

  // foaia cu opțiunile unei notițe (ținut apăsat pe ea sau ⋯ din editor)
  function meniuNota(n) {
    if (!eu || n.owner !== eu) return;
    if (n.sters_la) { meniuCos(n); return; }
    const dinEditor = !!(ed && (ed.n === n || (n.id && ed.n.id === n.id)));
    const nota = dinEditor ? ed.n : n;
    const culori = CULORI_NOTA.map((c) => `<button type="button" class="nt-sw${(nota.culoare || null) === c ? ' activ' : ''}${c ? '' : ' fara'}" data-culoare="${c || ''}" style="--c:${c || 'rgba(255,255,255,0.25)'}" aria-label="Culoare"></button>`).join('');
    const info = nota.created_at ? `<p class="nt-sheet-info">Creată ${candLung(nota.created_at)}${nota.updated_at ? `<br>Modificată ${candLung(nota.updated_at)}` : ''}</p>` : '';
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>${esc(dinEditor ? ($('nt-ed-titlu').value.trim() || 'Notiță') : titluAfisat(nota))}</h3>
      <div class="nt-sw-rand">${culori}</div>
      <div class="nt-meniu">
        ${dinEditor ? '' : `<button type="button" data-a="fix">📌 ${nota.fixata ? 'Desprinde de sus' : 'Fixează sus'}</button>
        <button type="button" data-a="fav">${nota.favorita ? '☆ Scoate de la favorite' : '⭐ Adaugă la favorite'}</button>`}
        <button type="button" data-a="muta">📁 Mută în alt folder</button>
        <button type="button" data-a="privata">${nota.privata ? '👀 Arată-i-o și celuilalt' : '🔒 Doar pentru mine'}</button>
        <button type="button" data-a="dup">📄 Duplică</button>
        <button type="button" data-a="trimite">📤 Trimite / copiază textul</button>
        <button type="button" data-a="cos" class="rosu">🗑️ Mută în coș</button>
      </div>
      ${info}`, (foaie) => {
      foaie.querySelector('.nt-sw-rand').addEventListener('click', (e) => {
        const b = e.target.closest('[data-culoare]');
        if (!b) return;
        foaie.querySelectorAll('.nt-sw').forEach((x) => x.classList.toggle('activ', x === b));
        schimbaNota(nota, { culoare: b.dataset.culoare || null });
      });
      foaie.querySelector('.nt-meniu').addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const a = b.dataset.a;
        if (a === 'muta') { alegeFolder(nota); return; }
        App.inchideFoaia(true);
        if (a === 'fix') { schimbaNota(nota, { fixata: !nota.fixata }); sunet('bifa'); }
        else if (a === 'fav') { schimbaNota(nota, { favorita: !nota.favorita }); sunet('bifa'); }
        else if (a === 'privata') {
          schimbaNota(nota, { privata: !nota.privata });
          App.toast(nota.privata ? 'Acum o vezi doar tu 🔒' : 'Acum o vedeți amândoi 👀');
        } else if (a === 'dup') duplica(nota);
        else if (a === 'trimite') trimiteNota(nota);
        else if (a === 'cos') laCos(nota);
      });
    });
  }

  function meniuCos(n) {
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>${esc(titluAfisat(n))}</h3>
      <div class="nt-meniu">
        <button type="button" data-a="vezi">👁️ Deschide</button>
        <button type="button" data-a="rest">♻️ Restaurează</button>
        <button type="button" data-a="sterge" class="rosu">❌ Șterge definitiv</button>
      </div>`, (foaie) => {
      foaie.querySelector('.nt-meniu').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        if (b.dataset.a === 'sterge' && !b.classList.contains('sigur')) {
          b.classList.add('sigur');
          b.textContent = 'Sigur?';
          return;
        }
        App.inchideFoaia(true);
        if (b.dataset.a === 'vezi') deschideEditor(n);
        else if (b.dataset.a === 'rest') {
          await schimbaNota(n, { sters_la: null });
          sunet('adauga');
          App.toast('Notița s-a întors ♻️');
        } else stergeDefinitiv([n.id]);
      });
    });
  }

  function alegeFolder(n) {
    const actual = folderNota(n);
    const optiuni = [];
    const al = (o) => (o !== eu ? ` · ${App.numeFrumos(o)}` : '');
    App.calendare().forEach((c) => optiuni.push({ key: 'c' + c.id, nume: c.nume + al(c.owner), culoare: c.culoare, modif: { calendar_id: c.id, folder_id: null }, grup: 'Calendare' }));
    st.foldere.forEach((f) => optiuni.push({ key: 'f' + f.id, nume: f.nume + al(f.owner), culoare: f.culoare, modif: { calendar_id: null, folder_id: f.id }, grup: 'Foldere' }));
    optiuni.push({ key: 'fara', nume: 'Fără folder', modif: { calendar_id: null, folder_id: null }, grup: '' });
    let grup = null;
    const html = optiuni.map((o) => {
      let h = '';
      if (o.grup !== grup) { grup = o.grup; if (grup) h += `<h4 class="nt-sheet-grup">${grup}</h4>`; }
      const activ = (actual ? actual.key : 'fara') === o.key;
      return h + `<button type="button" class="nt-folder-opt${activ ? ' activ' : ''}" data-k="${o.key}">${o.culoare ? `<i style="background:${o.culoare}"></i>` : '📄 '}${esc(o.nume)}${activ ? ' <span>✓</span>' : ''}</button>`;
    }).join('');
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>Mută în…</h3>
      <div class="nt-folder-opts">${html}</div>
      <button type="button" class="nt-folder-opt nt-folder-nou" id="nt-muta-nou">＋ Folder nou</button>`, (foaie) => {
      foaie.querySelector('.nt-folder-opts').addEventListener('click', (e) => {
        const b = e.target.closest('[data-k]');
        if (!b) return;
        const o = optiuni.find((x) => x.key === b.dataset.k);
        schimbaNota(n, o.modif);
        sunet('bifa');
        App.inchideFoaia(true);
        App.toast(`Mutată în „${o.nume}” 📁`);
      });
      $('nt-muta-nou').addEventListener('click', () => folderNou((f) => {
        schimbaNota(n, { calendar_id: null, folder_id: f.id });
        App.toast(`Mutată în „${f.nume}” 📁`);
      }));
    }, true);
  }

  // ---------- folderele făcute de mână ----------
  function culoareLibera() {
    const folosite = st.foldere.filter((f) => f.owner === eu).map((f) => f.culoare).concat(App.calendare().filter((c) => c.owner === eu).map((c) => c.culoare));
    return App.culori.find((c) => !folosite.includes(c)) || App.culori[st.foldere.length % App.culori.length];
  }
  const urmatoareaCuloare = (c) => App.culori[(App.culori.indexOf(c) + 1) % App.culori.length];

  async function creeazaFolder(nume, culoare) {
    const ordine = st.foldere.filter((f) => f.owner === eu).length;
    const { data, error } = await _supabase.from('notite_foldere').insert({ owner: eu, nume, culoare, ordine }).select(CAMPURI_FOLDER).single();
    if (error) { eroare(error, 'folder nou'); return null; }
    if (!st.foldere.some((f) => f.id === data.id)) st.foldere.push(data);
    sunet('adauga');
    return data;
  }

  // o foaie mică doar pentru numele unui folder nou
  function folderNou(dupa) {
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>Folder nou</h3>
      <form class="cal-new" id="nt-fn">
        <button type="button" class="cal-color" id="nt-fn-cul" style="--c:${culoareLibera()}" aria-label="Culoare"></button>
        <input id="nt-fn-nume" type="text" maxlength="30" placeholder="Numele folderului" enterkeyhint="done" />
        <button type="submit" class="cal-add-btn" aria-label="Creează">+</button>
      </form>`, () => {
      const cul = $('nt-fn-cul');
      cul.addEventListener('click', () => cul.style.setProperty('--c', urmatoareaCuloare(cul.style.getPropertyValue('--c').trim())));
      setTimeout(() => $('nt-fn-nume').focus(), 250);
      $('nt-fn').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nume = $('nt-fn-nume').value.trim();
        if (!nume) { $('nt-fn-nume').focus(); return; }
        const f = await creeazaFolder(nume, cul.style.getPropertyValue('--c').trim());
        if (!f) return;
        App.inchideFoaia(true);
        deseneaza();
        if (dupa) dupa(f);
      });
    }, true);
  }

  function gestioneazaFoldere(focusId) {
    const mele = st.foldere.filter((f) => f.owner === eu);
    const randuri = mele.map((f) => `
      <li data-f="${f.id}">
        <button type="button" class="cal-color" style="--c:${f.culoare}" aria-label="Culoare"></button>
        <input type="text" maxlength="30" value="${esc(f.nume)}" />
        <button type="button" class="cal-del" aria-label="Șterge folderul">✕</button>
      </li>`).join('');
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>Folderele mele</h3>
      <ul class="cal-mine">${randuri || ''}</ul>
      <form class="cal-new" id="nt-gf-nou">
        <button type="button" class="cal-color" id="nt-gf-cul" style="--c:${culoareLibera()}" aria-label="Culoare"></button>
        <input id="nt-gf-nume" type="text" maxlength="30" placeholder="Folder nou" />
        <button type="submit" class="cal-add-btn" aria-label="Creează">+</button>
      </form>
      <button type="button" class="nt-folder-opt nt-folder-nou" id="nt-gf-cal">🗓️ Calendarele mele</button>`, (foaie) => {
      if (focusId) {
        const inp = foaie.querySelector(`li[data-f="${focusId}"] input`);
        if (inp) setTimeout(() => inp.focus(), 250);
      }
      foaie.querySelector('.cal-mine').addEventListener('click', async (e) => {
        const li = e.target.closest('li[data-f]');
        const f = li && folderDupaId(Number(li.dataset.f));
        if (!f) return;
        if (e.target.closest('.cal-color')) {
          f.culoare = urmatoareaCuloare(f.culoare);
          e.target.closest('.cal-color').style.setProperty('--c', f.culoare);
          deseneaza();
          const { error } = await _supabase.from('notite_foldere').update({ culoare: f.culoare }).eq('id', f.id);
          if (error) eroare(error, 'culoare folder');
        } else if (e.target.closest('.cal-del')) {
          const btn = e.target.closest('.cal-del');
          if (!btn.classList.contains('sigur')) {
            btn.classList.add('sigur');
            btn.textContent = 'Șterg?';
            setTimeout(() => { btn.classList.remove('sigur'); btn.textContent = '✕'; }, 3000);
            return;
          }
          const { error } = await _supabase.from('notite_foldere').delete().eq('id', f.id);
          if (error) { eroare(error, 'ștergere folder'); return; }
          sunet('sterge');
          st.foldere = st.foldere.filter((x) => x.id !== f.id);
          st.note.forEach((n) => { if (n.folder_id === f.id) n.folder_id = null; });
          li.remove();
          deseneaza();
        }
      });
      foaie.querySelector('.cal-mine').addEventListener('change', async (e) => {
        const li = e.target.closest('li[data-f]');
        const f = li && folderDupaId(Number(li.dataset.f));
        const nume = e.target.value.trim();
        if (!f || !nume || nume === f.nume) { if (f) e.target.value = f.nume; return; }
        f.nume = nume;
        deseneaza();
        const { error } = await _supabase.from('notite_foldere').update({ nume }).eq('id', f.id);
        if (error) eroare(error, 'redenumire folder');
      });
      const cul = $('nt-gf-cul');
      cul.addEventListener('click', () => cul.style.setProperty('--c', urmatoareaCuloare(cul.style.getPropertyValue('--c').trim())));
      $('nt-gf-nou').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nume = $('nt-gf-nume').value.trim();
        if (!nume) { $('nt-gf-nume').focus(); return; }
        const f = await creeazaFolder(nume, cul.style.getPropertyValue('--c').trim());
        if (!f) return;
        st.folder = 'f' + f.id;
        salveazaLocal('nt-folder', st.folder);
        $('nt-foldere')._derulat = false;
        deseneaza();
        gestioneazaFoldere();
      });
      $('nt-gf-cal').addEventListener('click', () => App.gestioneazaCalendare());
    }, true);
  }

  function optiuniAfisare() {
    const sort = [['modif', 'Modificate recent'], ['creat', 'Create recent'], ['titlu', 'Titlu (A–Z)']];
    App.deschideFoaia(`
      <div class="cal-sheet-grip"></div>
      <h3>Ordonează</h3>
      <div class="nt-folder-opts" id="nt-o-sort">${sort.map(([v, t]) => `<button type="button" class="nt-folder-opt${st.sort === v ? ' activ' : ''}" data-v="${v}">${t}${st.sort === v ? ' <span>✓</span>' : ''}</button>`).join('')}</div>
      <h3>Afișare</h3>
      <div class="cal-who nt-o-vedere" id="nt-o-vedere">
        <button type="button" data-v="grila" class="${st.vedere === 'grila' ? 'activ' : ''}">▦ Grilă</button>
        <button type="button" data-v="lista" class="${st.vedere === 'lista' ? 'activ' : ''}">☰ Listă</button>
      </div>`, () => {
      $('nt-o-sort').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        st.sort = b.dataset.v;
        salveazaLocal('nt-sort', st.sort);
        App.inchideFoaia(true);
        deseneaza();
      });
      $('nt-o-vedere').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        st.vedere = b.dataset.v;
        salveazaLocal('nt-vedere', st.vedere);
        App.inchideFoaia(true);
        deseneaza();
      });
    });
  }

  function notaNoua() {
    const t = tintaNoua();
    if (!t) return;
    deschideEditor({ id: null, owner: eu, titlu: '', continut: '', culoare: null, fixata: false, privata: false, sters_la: null, ...t });
  }

  // ---------- legături ----------
  function legaturi() {
    $('cal-mod').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mod]');
      if (b && b.dataset.mod !== st.mod) seteazaMod(b.dataset.mod);
    });
    document.addEventListener('cal:schimbat', deseneaza);

    $('nt-foldere').addEventListener('click', (e) => {
      if (e.target.closest('#nt-foldere-noi')) { gestioneazaFoldere(); return; }
      const b = e.target.closest('[data-f]');
      if (!b || b.dataset.f === st.folder) return;
      st.folder = b.dataset.f;
      salveazaLocal('nt-folder', st.folder);
      deseneaza();
    });

    $('nt-cauta').addEventListener('input', (e) => { st.cauta = e.target.value; deseneaza(); });
    $('nt-optiuni').addEventListener('click', optiuniAfisare);
    $('nt-folder-head').addEventListener('click', (e) => {
      if (e.target.closest('#nt-cap-edit')) gestioneazaFoldere(Number(st.folder.slice(1)));
      else if (e.target.closest('#nt-cap-golire')) {
        const b = e.target.closest('#nt-cap-golire');
        if (!b.classList.contains('sigur')) {
          b.classList.add('sigur');
          b.textContent = 'Sigur?';
          setTimeout(() => { b.classList.remove('sigur'); b.textContent = 'Golește'; }, 3000);
          return;
        }
        const ids = [];
        st.note.forEach((n) => { if (inFolder(n, 'cos')) ids.push(n.id); });
        if (ids.length) stergeDefinitiv(ids);
      }
    });
    $('nt-fab').addEventListener('click', notaNoua);

    // lista: atingere = deschide, ținut apăsat / click dreapta = opțiuni
    const lista = $('nt-lista');
    let apasare = null;
    const anuleaza = () => { if (apasare) clearTimeout(apasare.t); };
    lista.addEventListener('pointerdown', (e) => {
      const c = e.target.closest('.nt-card');
      if (!c) return;
      anuleaza();
      apasare = { id: Number(c.dataset.id), x: e.clientX, y: e.clientY, lung: false };
      apasare.t = setTimeout(() => {
        apasare.lung = true;
        const n = st.note.get(apasare.id);
        if (n && n.owner === eu) {
          if (navigator.vibrate) navigator.vibrate(15);
          c.classList.add('apasat');
          setTimeout(() => c.classList.remove('apasat'), 300);
          meniuNota(n);
        }
      }, 480);
    });
    lista.addEventListener('pointermove', (e) => {
      if (apasare && Math.hypot(e.clientX - apasare.x, e.clientY - apasare.y) > 10) anuleaza();
    });
    lista.addEventListener('pointerup', anuleaza);
    lista.addEventListener('pointercancel', anuleaza);
    lista.addEventListener('contextmenu', (e) => {
      const c = e.target.closest('.nt-card');
      if (!c) return;
      e.preventDefault();
      if (apasare && apasare.lung) return; // deja deschis de apăsarea lungă
      anuleaza();
      const n = st.note.get(Number(c.dataset.id));
      if (n && n.owner === eu && !App.foaieDeschisa()) meniuNota(n);
    });
    lista.addEventListener('click', (e) => {
      const c = e.target.closest('.nt-card');
      if (!c) return;
      if (apasare && apasare.lung) { apasare = null; return; }
      const n = st.note.get(Number(c.dataset.id));
      if (!n) return;
      if (n.sters_la) meniuCos(n); else deschideEditor(n);
    });
    lista.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const c = e.target.closest('.nt-card');
      if (c) c.click();
    });

    // editorul
    $('nt-ed-inapoi').addEventListener('click', () => inchideEditor());
    $('nt-ed-fix').addEventListener('click', () => { if (ed) { schimbaNota(ed.n, { fixata: !ed.n.fixata }); App.toast(ed.n.fixata ? 'Fixată sus 📌' : 'Nu mai e fixată'); } });
    $('nt-ed-fav').addEventListener('click', () => { if (ed) { schimbaNota(ed.n, { favorita: !ed.n.favorita }); sunet(ed.n.favorita ? 'bifa' : 'debifa'); } });
    $('nt-ed-mai').addEventListener('click', () => { if (ed) meniuNota(ed.n); });
    $('nt-ed-folder').addEventListener('click', () => { if (ed && !ed.readOnly) alegeFolder(ed.n); });

    $('nt-ed-titlu').addEventListener('input', modificat);
    $('nt-ed-titlu').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const c = corp();
        c.focus();
        const r = document.createRange(); r.selectNodeContents(c); r.collapse(true);
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      }
    });

    const c = corp();
    c.addEventListener('input', () => {
      c.classList.toggle('gol', esteGol(c.innerHTML));
      actualizeazaUnelte();
      modificat();
    });
    c.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        // rândul nou dintr-o listă de bifat pornește nebifat
        setTimeout(() => {
          const el = elementSelectie();
          const li = el && el.closest('ul.nt-check > li');
          if (li && !li.textContent.trim()) li.removeAttribute('data-gata');
        }, 0);
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); exec({ b: 'bold', i: 'italic', u: 'underline' }[k]); }
      }
    });
    c.addEventListener('click', (e) => {
      if (!ed) return;
      const li = e.target.closest('ul.nt-check > li');
      if (li && c.contains(li)) {
        const r = li.getBoundingClientRect();
        if (e.clientX - r.left <= 30 && !ed.readOnly) {
          e.preventDefault();
          const gata = li.getAttribute('data-gata') === '1';
          if (gata) li.removeAttribute('data-gata'); else li.setAttribute('data-gata', '1');
          if (window.Sunet) Sunet.play(gata ? 'debifa' : 'bifa');
          if (!gata && navigator.vibrate) navigator.vibrate(10);
          modificat();
          return;
        }
      }
      const img = e.target.closest('img');
      if (img && !ed.readOnly) optiuniPoza(img);
    });
    c.addEventListener('paste', (e) => {
      if (!ed || ed.readOnly) return;
      const cd = e.clipboardData;
      if (!cd) return;
      const poza = Array.from(cd.items || []).find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      e.preventDefault();
      if (poza) { inserarePoza(poza.getAsFile()); return; }
      const html = cd.getData('text/html');
      if (html) exec('insertHTML', curata(html, true));
      else exec('insertText', cd.getData('text/plain'));
    });
    document.addEventListener('selectionchange', () => {
      if (!ed || ed.readOnly) return;
      if (document.activeElement === c) { salveazaSelectia(); actualizeazaUnelte(); }
    });

    // bara de unelte nu fură focusul (altfel s-ar închide tastatura și s-ar pierde selecția)
    const unelte = $('nt-ed-unelte');
    const pop = $('nt-ed-pop');
    [unelte, pop].forEach((el) => el.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }));
    unelte.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cmd]');
      if (b) comanda(b.dataset.cmd, b);
    });
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.bloc) exec('formatBlock', `<${b.dataset.bloc}>`);
      else if (b.dataset.culoare) exec('foreColor', b.dataset.culoare);
      else if (b.dataset.marcaj) exec('hiliteColor', b.dataset.marcaj);
      else if (b.dataset.aliniere) exec(b.dataset.aliniere);
      pop.hidden = true;
    });
    $('nt-ed-fisier').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) inserarePoza(f);
    });

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', potrivesteEcran);
      window.visualViewport.addEventListener('scroll', potrivesteEcran);
    }
    // butonul „înapoi” al telefonului închide întâi meniul / notița, nu pagina (vezi script.js)
    window.inapoiPePagina = () => {
      if (App.foaieDeschisa()) { App.inchideFoaia(); return true; }
      if (ed) { inchideEditor(); return true; }
      return false;
    };
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ed && !App.foaieDeschisa()) {
        if (!$('nt-ed-pop').hidden) { $('nt-ed-pop').hidden = true; return; }
        inchideEditor();
      }
    });
    // salvăm imediat când aplicația trece în fundal
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) salveaza();
      else if (st.incarcat && !ed) incarca();
    });
    window.addEventListener('pagehide', () => salveaza());
  }

  // ---------- timp real ----------
  let canal = null;
  function ascultaSchimbari() {
    if (canal || typeof _supabase.channel !== 'function') return;
    canal = _supabase.channel('notite-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notite' }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = p.old && p.old.id;
          if (ed && ed.n.id === id && ed.readOnly) { inchideEditor(); App.toast('Notița a fost ștearsă.'); }
          st.note.delete(id);
        } else if (p.new && p.new.id) {
          const n = p.new;
          // ce scriu eu acum în editor are prioritate față de ecoul salvării
          if (ed && ed.n.id === n.id && !ed.readOnly) return;
          if (n.owner !== eu && n.privata) st.note.delete(n.id);
          else st.note.set(n.id, { ...n });
          if (ed && ed.n.id === n.id && ed.readOnly) {
            if (n.owner !== eu && n.privata) { inchideEditor(); return; }
            ed.n = { ...n };
            $('nt-ed-titlu').value = n.titlu || '';
            corp().innerHTML = curata(n.continut || '');
            deseneazaCapEditor();
            deseneazaInfo();
          }
        }
        deseneaza();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notite_foldere' }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = p.old && p.old.id;
          st.foldere = st.foldere.filter((f) => f.id !== id);
          st.note.forEach((n) => { if (n.folder_id === id) n.folder_id = null; });
        } else if (p.new && p.new.id) {
          const i = st.foldere.findIndex((f) => f.id === p.new.id);
          if (i === -1) st.foldere.push(p.new); else st.foldere[i] = p.new;
        }
        deseneaza();
      })
      .subscribe();
  }

  // ---------- pornire ----------
  function porneste() {
    if (!$('vedere-notite')) return;
    legaturi();
    const dorit = location.hash === '#notite' ? 'notite' : citeste('cal-mod', 'calendar');
    seteazaMod(dorit, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', porneste);
  else porneste();
})();
