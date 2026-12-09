// ==========================================
// 0. CONFIGURARE SUPABASE
// ==========================================
// Datele tale din dashboard-ul Supabase
const SUPABASE_URL = 'https://nzkihyaifxkfccwgiilp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5oxupUfCOgvdMAe0guBQWQ_XKfwq6dL';

// Inițializare client Supabase (folosim _supabase pentru a evita conflicte)
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Variabilă globală pentru a stoca pozele descărcate pentru navigarea în galerie
let allPhotosData = [];
let currentPhotoIndex = 0;

// Forțează reîncărcarea paginii atunci când este readusă din istoricul browserului
// (de exemplu, când faci swipe înapoi sau folosești butonul „Back” pe telefon).
window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        window.location.reload();
    }
});

// ==========================================
// 0.1 SERVICE WORKER – ACTUALIZARE AUTOMATĂ
// ==========================================
// Fiecare pagină încarcă script.js, deci fiecare pagină verifică dacă
// pe Netlify a apărut o versiune nouă. Când apare, service worker-ul nou
// preia controlul imediat și pagina se reîncarcă o singură dată.
// Nu mai e nevoie să ștergi datele site-ului.

(function () {
    if (!('serviceWorker' in navigator)) return;

    // Dacă exista deja un service worker la încărcarea paginii, ce vezi acum
    // poate veni din cache. Când versiunea nouă preia controlul, reîncărcăm.
    const aveaControler = !!navigator.serviceWorker.controller;
    let seReincarca = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!aveaControler || seReincarca) return;
        seReincarca = true;
        window.location.reload();
    });

    // Amprenta paginii de pe server. Se schimbă la fiecare publicare.
    // Verificăm pagina în sine, nu service worker-ul: dacă schimbi doar CSS-ul
    // sau HTML-ul, fișierul service worker-ului rămâne identic și browserul
    // nu ar observa nimic.
    let amprentaCurenta = null;

    function citesteAmprenta() {
        return fetch(window.location.pathname, { method: 'HEAD', cache: 'no-store' })
            .then((r) => r.headers.get('etag') || r.headers.get('last-modified'))
            .catch(() => null);
    }

    function verificaVersiuneNoua() {
        if (seReincarca || !amprentaCurenta) return;
        citesteAmprenta().then((amprenta) => {
            if (!amprenta || amprenta === amprentaCurenta || seReincarca) return;
            seReincarca = true;
            window.location.reload();
        });
    }

    window.addEventListener('load', () => {
        citesteAmprenta().then((amprenta) => { amprentaCurenta = amprenta; });

        navigator.serviceWorker
            // updateViaCache: 'none' => scriptul service worker-ului nu e luat
            // niciodată din cache-ul HTTP, deci versiunea nouă e văzută imediat.
            .register('/service-worker.js', { scope: '/', updateViaCache: 'none' })
            .then((reg) => {
                reg.update();
            })
            .catch((err) => console.warn('Service worker:', err));
    });

    // Când revii în aplicație după ce a stat în fundal, verificăm dacă între timp
    // ai publicat ceva. Dacă da, pagina se reîncarcă singură.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        navigator.serviceWorker.getRegistration().then((reg) => { if (reg) reg.update(); }).catch(() => {});
        verificaVersiuneNoua();
    });
})();

// ==========================================
// 0.2 TREZIREA SERVERULUI DE JOCURI (RENDER)
// ==========================================
// Serverul gratuit de pe Render poate dormi; trezirea durează până la un minut.
// Îl „strigăm” imediat ce se deschide orice pagină, ca până ajungi la jocuri
// să fie deja treaz. Cel mult o dată la 5 minute, ca să nu facem cereri inutile.
(function () {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return;
    const CHEIE = 'render-trezit-la';
    let ultima = 0;
    try { ultima = Number(sessionStorage.getItem(CHEIE)) || 0; } catch (_) {}
    if (Date.now() - ultima < 5 * 60 * 1000) return;
    try { sessionStorage.setItem(CHEIE, String(Date.now())); } catch (_) {}
    fetch('https://two222-h9x4.onrender.com/health', { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
})();

// ==========================================
// 1. LOGICA PENTRU LOGIN & LOGOUT
// ==========================================

async function valideazaLogin() {
    const user = document.getElementById('username').value.trim();
    const pass = document.getElementById('password').value;
    const error = document.getElementById('error-message');
    const container = document.querySelector('.login-container');

    if (!user || !pass) {
        if (error) {
            error.textContent = "Completează numele și codul secret.";
            error.style.display = 'block';
        }
        container.classList.add('shake-effect');
        setTimeout(() => { container.classList.remove('shake-effect'); }, 400);
        return;
    }

    try {
        // Verificăm în Supabase dacă există un utilizator cu acest nume și cod
        const { data, error: dbError } = await _supabase
            .from('LoginUsers')
            .select('id, name')
            .eq('name', user.toLowerCase())
            .eq('passcode', pass)
            .maybeSingle();

        if (dbError) {
            console.error('Eroare la verificarea login-ului:', dbError.message);
            if (error) {
                error.textContent = "Nu mă pot conecta la server acum. Încearcă mai târziu.";
                error.style.display = 'block';
            }
            return;
        }

        if (!data) {
            if (error) {
                error.textContent = "Ceva nu e bine... mai încearcă.";
                error.style.display = 'block';
            }
            container.classList.add('shake-effect');
            setTimeout(() => { container.classList.remove('shake-effect'); }, 400);
            sunetSite('gresit');
            return;
        }

        // Login valid -> marcăm sesiunea local (id + nume) și intrăm în univers
        localStorage.setItem('berea_auth_ok', '1');
        if (data.id) {
            localStorage.setItem('berea_user_id', String(data.id));
        }
        if (data.name) {
            localStorage.setItem('berea_username', data.name);
        }

        if (error) error.style.display = 'none';
        sunetSite('magie');
        container.classList.add('container-exit');
        
        setTimeout(() => {
            document.body.classList.add('page-fade-out');
        }, 200);

        setTimeout(() => {
            window.location.href = "2222.html";
        }, 1000);
    } catch (err) {
        console.error('Eroare neașteptată la login:', err);
        if (error) {
            error.textContent = "A apărut o eroare neașteptată. Mai încearcă o dată.";
            error.style.display = 'block';
        }
    }
}

function logout() {
    localStorage.removeItem('berea_auth_ok');
    localStorage.removeItem('berea_user_id');
    localStorage.removeItem('berea_username');
    document.body.classList.add('page-fade-out');
    setTimeout(() => { window.location.href = "index.html"; }, 800);
}

function navigateTo(page) {
    document.body.classList.add('page-fade-out');
    setTimeout(() => { window.location.href = page; }, 600);
}

// Helper: detalii utilizator logat (dacă există)
function getLoggedInUser() {
    const idStr = localStorage.getItem('berea_user_id');
    const name = localStorage.getItem('berea_username');
    if (!idStr || !name) return null;
    const id = parseInt(idStr, 10);
    if (!id || Number.isNaN(id)) return null;
    return { id, name };
}

// ==========================================
// 1.1 ANIVERSAREA – „Un an împreună"
// ==========================================

// Momentul exact de la care numărăm: 11 iulie 2025, 00:44, ora locală.
// Atenție: new Date("2025-07-11") ar însemna miezul nopții UTC, adică 03:00 la noi.
// Forma cu argumente separate e singura care spune ce vrem.
const DATA_RELATIEI = new Date(2025, 6, 11, 0, 44, 0);

// Câți ani împliniți avem la momentul dat
function aniImpreuna(acum) {
    acum = acum || new Date();
    let ani = acum.getFullYear() - DATA_RELATIEI.getFullYear();
    const aniversareaAnului = new Date(
        acum.getFullYear(), DATA_RELATIEI.getMonth(), DATA_RELATIEI.getDate(),
        DATA_RELATIEI.getHours(), DATA_RELATIEI.getMinutes(), 0
    );
    if (acum < aniversareaAnului) ani--;
    return Math.max(0, ani);
}

// „Un an împreună”, „Doi ani împreună”, ..., „20 de ani împreună”
function numeAniversare(acum) {
    const ani = Math.max(1, aniImpreuna(acum));

    const cuvinte = ['', 'Un', 'Doi', 'Trei', 'Patru', 'Cinci', 'Șase', 'Șapte', 'Opt', 'Nouă', 'Zece',
                     'Unsprezece', 'Doisprezece', 'Treisprezece', 'Paisprezece', 'Cincisprezece',
                     'Șaisprezece', 'Șaptesprezece', 'Optsprezece', 'Nouăsprezece'];

    if (ani < cuvinte.length) {
        return cuvinte[ani] + (ani === 1 ? ' an' : ' ani') + ' împreună';
    }
    // De la 20 în sus, româna cere „de”: 20 de ani, 21 de ani...
    return ani + ' de ani împreună';
}

// Georgiana vede drumul abia de la prima aniversare, la prânz. După aceea, permanent.
const DEZVALUIRE_DRUM = new Date(
    DATA_RELATIEI.getFullYear() + 1,
    DATA_RELATIEI.getMonth(),
    DATA_RELATIEI.getDate(),
    12, 0, 0
);

function poateVedeaDrumul() {
    const user = getLoggedInUser();
    if (user && user.name === 'andrei') return true;
    return new Date() >= DEZVALUIRE_DRUM;
}

// ==========================================
// 1.2 MESAJ ANIVERSAR SPECIAL – „Un an împreună" (11 iulie 2026)
// ==========================================
// Reguli (toate calculate după ORA ROMÂNIEI – Europe/Bucharest):
//  • Georgiana: mesajul apare pe ecranul principal DOAR pe 11 iulie 2026,
//    începând cu ora 00:44, la FIECARE logare din acea zi.
//  • Andrei: apare la fiecare logare pe 10 iulie (test) și 11 iulie, la orice oră.
//  • După 11 iulie, mesajul nu mai apare automat, ci se mută în arhiva de
//    mesaje (📜), de unde poate fi accesat oricând.

// Citește data/ora curentă în fusul orar al României, indiferent de setarea telefonului.
function getRomaniaParts(date) {
    date = date || new Date();
    try {
        const fmt = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/Bucharest',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
        });
        const o = {};
        fmt.formatToParts(date).forEach((p) => { if (p.type !== 'literal') o[p.type] = p.value; });
        let h = parseInt(o.hour, 10);
        if (h === 24) h = 0; // unele motoare dau „24" la miezul nopții
        return {
            year: parseInt(o.year, 10), month: parseInt(o.month, 10), day: parseInt(o.day, 10),
            hour: h, minute: parseInt(o.minute, 10), second: parseInt(o.second, 10)
        };
    } catch (e) {
        // Dacă Intl/timezone nu e disponibil, cădem pe ora locală (telefonul e pe ora României).
        return {
            year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(),
            hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds()
        };
    }
}

const ANIV_YMD_TEST = 20260710; // 10 iulie 2026 – test (doar Andrei)
const ANIV_YMD_ZI   = 20260711; // 11 iulie 2026 – ziua cea mare
const ANIV_MIN_START = 44;      // 00:44, ora României

function _anivChei() {
    const p = getRomaniaParts();
    return { ymd: p.year * 10000 + p.month * 100 + p.day, minute: p.hour * 60 + p.minute };
}

// Trebuie afișat popup-ul acum, pentru utilizatorul logat?
function trebuieMesajAniversarPopup() {
    const user = getLoggedInUser();
    if (!user) return false;
    const { ymd, minute } = _anivChei();

    if (user.name === 'andrei') {
        // Andrei îl vede la fiecare logare pe 10 (test) și pe 11 iulie, la orice oră.
        return ymd === ANIV_YMD_TEST || ymd === ANIV_YMD_ZI;
    }
    if (user.name === 'georgiana') {
        // Georgiana îl vede doar pe 11 iulie, de la 00:44, la fiecare logare din acea zi.
        return ymd === ANIV_YMD_ZI && minute >= ANIV_MIN_START;
    }
    return false;
}

// După 11 iulie mesajul e accesibil permanent din arhiva de mesaje.
function mesajAniversarDisponibilInArhiva() {
    return _anivChei().ymd > ANIV_YMD_ZI;
}

// Construiește „zidul de te iubesc" cu mesajul ascuns: EȘTI CEA MAI FRUMOASĂ.
function _anivZidIubire() {
    const runs = [19, 34, 28, 20, 16];
    const markeri = ['EȘTI', 'CEA', 'MAI', 'FRUMOASĂ'];
    const bucati = [];
    let primul = true;
    for (let r = 0; r < runs.length; r++) {
        for (let i = 0; i < runs[r]; i++) {
            bucati.push('<span class="aniversar-love-word">' + (primul ? 'Te iubesc' : 'te iubesc') + '</span>');
            primul = false;
        }
        if (r < markeri.length) {
            bucati.push('<span class="aniversar-highlight">' + markeri[r] + '</span>');
        }
    }
    return bucati.join(', ') + '.';
}

// Conținutul complet al mesajului (din „mesaj special.docx").
function construitMesajAniversarInner() {
    return `
        <div class="aniversar-emoji">🍺🍓</div>
        <span class="aniversar-badge">Un an împreună · 11 iulie</span>
        <h1 class="aniversar-title">La mulți ani nouă</h1>
        <p class="aniversar-sub">💖 pentru Georgiana, de la Andrei 💖</p>
        <div class="aniversar-divider"></div>

        <p class="aniversar-p aniversar-lead">Uite, iubirea mea, că am ajuns la data mult așteptată de noi: 11 iulie. Astăzi, la această oră minunată (00:44, dacă o împărțim la 2, rezultatul este 00:22, ora perfectă), am făcut un an de când suntem împreună.</p>

        <p class="aniversar-p">Un an de când nu știai dacă suntem împreună sau nu, un an de când am mâncat cele mai bune paste posibile, un an de când cimitirul era locul care ne aducea mai aproape, un an de când am creat cele mai frumoase amintiri împreună, un an de când îți văd ochii albaștri mereu și mă pierd de fiecare dată în ei, un an de când diminețile și serile mele au un alt sens, un an de când fiecare îmbrățișare mă face să mă simt alt om, un an de când îți țin mâna și nu vreau să-i mai dau drumul, un an de când fiecare sărut mă face să mă îndrăgostesc din nou, un an de când mă faci să mă simt iubit, un an de când fiecare clipă petrecută cu tine este neprețuită, un an de când mă simt cel mai norocos om din lume. Un an de când mă faci să mă simt iubit în fiecare zi.</p>

        <p class="aniversar-p">Lista asta ar putea să continue, dar o să ne apuce celălalt 11 iulie și nici nu mă deranjează asta, pentru că aș putea să vorbesc despre noi ore întregi și tot aș simți că nu le-am spus pe toate. Fiecare moment petrecut alături de tine a devenit o amintire pe care o prețuiesc enorm.</p>

        <p class="aniversar-p">Îți mulțumesc că ai fost alături de mine mereu. Îți mulțumesc pentru fiecare amintire creată împreună, îți mulțumesc pentru fiecare plimbare, îți mulțumesc pentru fiecare ținut de mână, îți mulțumesc pentru fiecare îmbrățișare, îți mulțumesc pentru fiecare sărut și îți mulțumesc pentru fiecare „te iubesc". 😊 Îți mulțumesc și pentru fiecare întrebare-capcană. 😊</p>

        <p class="aniversar-nick">La mulți ani nouă, iubirea mea, dragostea mea, frumoasa mea, puișorul meu, gălușca mea, iubirica mea, mâncătoarea, anihilatoarea și distrugătoarea mea de sushi.</p>

        <p class="aniversar-p">Să continuăm amândoi acest drum până la adânci bătrâneți și copiii noștri să fie fericiți și la fel ca noi: mâncători de ovăz și anihilatori de sushi. Acest an este abia începutul acestei vieți lungi pe care o vom avea împreună (lungă fiindcă o să mâncăm foarte mult ovăz și, bineînțeles, pentru că ne iubim foarte mult).</p>

        <div class="aniversar-divider"></div>
        <div class="aniversar-love-wall">${_anivZidIubire()}</div>

        <button type="button" class="aniversar-close">Închide💛</button>
    `;
}

let _anivParticleTimer = null;

function _anivPornesteParticule() {
    const strat = document.getElementById('aniversar-particles');
    if (!strat) return;
    const simboluri = ['❤️', '💖', '💗', '✨', '🍓', '💛', '🌸', '⭐'];
    function creeaza(n) {
        for (let i = 0; i < n; i++) {
            const el = document.createElement('span');
            el.className = 'aniversar-particle';
            el.textContent = simboluri[Math.floor(Math.random() * simboluri.length)];
            el.style.left = (Math.random() * 100) + 'vw';
            el.style.fontSize = (16 + Math.random() * 20) + 'px';
            const dur = 5 + Math.random() * 5;
            el.style.animationDuration = dur + 's';
            strat.appendChild(el);
            setTimeout(() => { if (el.parentNode) el.remove(); }, dur * 1000 + 300);
        }
    }
    creeaza(14); // salvă inițială de inimioare
    _anivParticleTimer = setInterval(() => creeaza(2), 650);
}

function afiseazaMesajAniversar() {
    if (document.getElementById('aniversar-overlay')) return; // deja deschis

    const overlay = document.createElement('div');
    overlay.id = 'aniversar-overlay';
    overlay.className = 'aniversar-overlay';
    overlay.innerHTML =
        '<div class="aniversar-particles" id="aniversar-particles"></div>' +
        construitPlicHTML();

    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    _anivPornesteParticule();
    _anivConfigPlic(overlay);
}

// Marea scrisoare care apare întâi. Se deschide după 3 apăsări.
function construitPlicHTML() {
    return `
        <div class="letter-stage" id="letter-stage">
            <div class="letter-envelope" id="letter-envelope" role="button" tabindex="0" aria-label="Deschide scrisoarea">
                <div class="env-glow"></div>
                <div class="env-letter">
                    <span class="env-letter-heart">💌</span>
                    <span class="env-letter-date">11 iulie</span>
                </div>
                <div class="env-front"></div>
                <div class="env-flap"></div>
                <div class="env-seal">🍺🍓</div>
            </div>
            <div class="letter-dots"><span></span><span></span><span></span></div>
        </div>
    `;
}

function _anivConfigPlic(overlay) {
    const env = overlay.querySelector('#letter-envelope');
    const dots = overlay.querySelectorAll('.letter-dots span');
    if (!env) return;

    let taps = 0;
    let deschis = false;

    function laApasare() {
        if (deschis) return;
        taps++;

        // feedback vizual: tremur + inimioare care sar din plic
        env.classList.remove('env-wiggle');
        void env.offsetWidth; // reporneste animatia
        env.classList.add('env-wiggle');
        _anivBurstInimi(7);

        if (dots[taps - 1]) dots[taps - 1].classList.add('on');

        if (taps >= 3) {
            deschis = true;
            deschidePlic(overlay);
        }
    }

    env.addEventListener('click', laApasare);
    env.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); laApasare(); }
    });
}

function deschidePlic(overlay) {
    const stage = overlay.querySelector('#letter-stage');
    const env = overlay.querySelector('#letter-envelope');

    // Deschiderea propriu-zisă (sigiliul se rupe, clapa se ridică, scrisoarea iese)
    env.classList.add('env-open');
    sunetSite('magie');
    sunetSite('inima', 0.35);
    _anivBurstInimi(30);
    setTimeout(() => _anivBurstInimi(24), 450);

    // Scrisoarea a ieșit -> topim plicul și construim mesajul (element nou = animație sigură)
    setTimeout(() => { if (stage) stage.classList.add('letter-stage-out'); }, 1350);
    setTimeout(() => {
        if (stage) stage.style.display = 'none';
        const card = document.createElement('div');
        card.className = 'aniversar-card';
        card.innerHTML = '<div class="aniversar-inner">' + construitMesajAniversarInner() + '</div>';
        overlay.appendChild(card);
        const btn = card.querySelector('.aniversar-close');
        if (btn) btn.addEventListener('click', inchideMesajAniversar);
        _anivBurstInimi(18);
    }, 1800);
}

// Explozie de inimioare/confetti din centrul ecranului (spectaculos).
function _anivBurstInimi(n) {
    const overlay = document.getElementById('aniversar-overlay');
    if (!overlay) return;
    const simboluri = ['❤️', '💖', '💗', '✨', '🎉', '💛', '🌸', '⭐', '🍓', '💞'];
    for (let i = 0; i < n; i++) {
        const el = document.createElement('span');
        el.className = 'aniv-burst';
        el.textContent = simboluri[Math.floor(Math.random() * simboluri.length)];
        const unghi = Math.random() * Math.PI * 2;
        const dist = 70 + Math.random() * 200;
        el.style.setProperty('--dx', (Math.cos(unghi) * dist) + 'px');
        el.style.setProperty('--dy', (Math.sin(unghi) * dist) + 'px');
        el.style.fontSize = (16 + Math.random() * 20) + 'px';
        el.style.animationDuration = (0.8 + Math.random() * 0.7) + 's';
        overlay.appendChild(el);
        setTimeout(() => { if (el.parentNode) el.remove(); }, 1600);
    }
}

function inchideMesajAniversar() {
    const overlay = document.getElementById('aniversar-overlay');
    if (!overlay) return;
    if (_anivParticleTimer) { clearInterval(_anivParticleTimer); _anivParticleTimer = null; }
    document.body.style.overflow = '';
    overlay.classList.add('aniversar-closing');
    setTimeout(() => { if (overlay.parentNode) overlay.remove(); }, 500);
}

// Helper: înregistrează o victorie în LoginUsers (bulls / hangman / memory / macao / razboi / triangles / tabinet / toci / balloon / puzzle)
async function recordWin(game) {
    const user = getLoggedInUser();
    if (!user) return; // dacă nu e login real, nu facem nimic

    let column = null;
    if (game === 'bulls') column = 'wins_bulls_cows';
    else if (game === 'hangman') column = 'wins_hangman';
    else if (game === 'memory') column = 'wins_memory';
    else if (game === 'macao') column = 'wins_macao';
    else if (game === 'razboi') column = 'wins_razboi';
    else if (game === 'triangles') column = 'wins_triangles';
    else if (game === 'tabinet') column = 'wins_tabinet';
    else if (game === 'toci') column = 'wins_toci';
    else if (game === 'balloon') column = 'wins_balloon';
    else if (game === 'puzzle') column = 'wins_puzzle';
    if (!column) return;

    try {
        const { data, error } = await _supabase
            .from('LoginUsers')
            .select(column)
            .eq('id', user.id)
            .maybeSingle();

        if (error) {
            console.error('Eroare la citirea victoriilor:', error.message || error);
            return;
        }

        if (!data) return;

        const current = Number.isFinite(data[column]) ? data[column] : 0;
        const nextValue = current + 1;

        const { error: updateError } = await _supabase
            .from('LoginUsers')
            .update({ [column]: nextValue })
            .eq('id', user.id);

        if (updateError) {
            console.error('Eroare la actualizarea victoriilor:', updateError.message || updateError);
        }
    } catch (e) {
        console.error('Nu am putut actualiza victoriile:', e);
    }
}

// O victorie numărată o singură dată, chiar dacă finalul se arată de mai multe ori
// (reconectare, reîncărcarea paginii, revenire în meci). `cheie` deosebește jocurile
// între ele (camera + ceva ce se schimbă de la un joc la altul).
function recordWinOdata(game, cheie) {
    const K = 'victorii-numarate';
    let lista = [];
    try { lista = JSON.parse(localStorage.getItem(K) || '[]'); } catch (_) {}
    const id = `${game}:${cheie}`;
    if (lista.indexOf(id) !== -1) return;
    lista.push(id);
    try { localStorage.setItem(K, JSON.stringify(lista.slice(-60))); } catch (_) {}
    recordWin(game);
}

// Helper: adăugaă un număr variabil de puncte la o coloană (ex: puzzle cu dificultati diferite)
async function recordPoints(game, points) {
    const user = getLoggedInUser();
    if (!user || !points || points <= 0) return;

    let column = null;
    if (game === 'balloon') column = 'wins_balloon';
    else if (game === 'puzzle') column = 'wins_puzzle';
    else if (game === 'bulls') column = 'wins_bulls_cows';
    else if (game === 'hangman') column = 'wins_hangman';
    else if (game === 'memory') column = 'wins_memory';
    else if (game === 'macao') column = 'wins_macao';
    else if (game === 'razboi') column = 'wins_razboi';
    else if (game === 'triangles') column = 'wins_triangles';
    if (!column) return;

    try {
        const { data, error } = await _supabase
            .from('LoginUsers')
            .select(column)
            .eq('id', user.id)
            .maybeSingle();

        if (error || !data) return;

        const current = Number.isFinite(data[column]) ? data[column] : 0;

        const { error: updateError } = await _supabase
            .from('LoginUsers')
            .update({ [column]: current + points })
            .eq('id', user.id);

        if (updateError) {
            console.error('Eroare la actualizarea punctelor:', updateError.message || updateError);
        }
    } catch (e) {
        console.error('Nu am putut actualiza punctele:', e);
    }
}

// Protejăm pagina principală (2222.html) astfel încât să fie accesibilă doar după login reușit
document.addEventListener('DOMContentLoaded', () => {
    const body = document.body;
    if (!body) return;

    // Dacă ne întoarcem pe pagină din istoric (back/swipe), ne asigurăm că nu rămâne blocat fade-out-ul.
    body.classList.remove('page-fade-out');

    const page = body.dataset.page;

    // Protecție pentru univers (2222.html) – nu intri fără login
    if (page === 'universe') {
        const isLoggedIn = localStorage.getItem('berea_auth_ok') === '1';
        if (!isLoggedIn) {
            window.location.href = 'index.html';
            return;
        }
        // Countdown-ul pentru următoarea întâlnire se inițiază din next-meeting.js

        // Mesajul aniversar special (11 iulie) – apare peste ecranul principal
        // după login, conform regulilor din secțiunea 1.2. Un mic delay ca
        // animația de intrare a paginii să se așeze întâi.
        if (trebuieMesajAniversarPopup()) {
            setTimeout(afiseazaMesajAniversar, 600);
        }
    }

    // "Soft back" pentru paginile secundare (puzzle, timeline, jocuri, etc.)
    // Ideea: adăugăm un entry dummy în history; când utilizatorul apasă înapoi
    // (sau face swipe pe iPhone), prindem evenimentul și îl trimitem înapoi la univers.
    const isLoginPage = !page && document.querySelector('.login-container');
    const isUniversePage = page === 'universe';

    if (!isLoginPage && !isUniversePage && window.history && typeof window.history.pushState === 'function') {
        const path = window.location.pathname || '';
        const backTarget = path.includes('/client/') ? '../2222.html' : '2222.html';

        try {
            const state = { softBack: true, target: backTarget };
            // înlocuim state-ul curent și mai adăugăm unul dummy, astfel încât primul "back"
            // (sau swipe înapoi pe telefon) să declanșeze popstate pe această pagină,
            // iar noi să redirecționăm direct către pagina principală.
            window.history.replaceState(state, '');
            window.history.pushState({ ...state, dummy: true }, '');

            const handlePop = () => {
                // pagina poate închide întâi ce are deschis (ex. o notiță, un meniu)
                if (typeof window.inapoiPePagina === 'function' && window.inapoiPePagina()) {
                    window.history.pushState({ ...state, dummy: true }, '');
                    return;
                }
                window.removeEventListener('popstate', handlePop);
                window.location.href = backTarget;
            };

            window.addEventListener('popstate', handlePop);
        } catch (err) {
            console.warn('Nu am putut configura soft-back:', err);
        }
    }
});

// Funcția veche a fost înlocuită cu versiunea nouă din next-meeting.js
// care include countdown live cu zile, ore, minute, secunde

// ==========================================
// 2. ANIMAȚIA CU ELEMENTE CARE CAD
// ==========================================

// Paginile de joc nu au emoji care cad: jocul primește tot procesorul.
const PAGINI_FARA_ANIMATIE = [
    'game', 'hangman-game', 'macao-game', 'memory-game', 'razboi-game',
    'triangles-game', 'tabinet-game', 'toci-game', 'slots', 'wheel-game', 'pop-balloon'
];
// Mod economic: puține deodată și mai rar (fiecare emoji care trece pe sub panourile
// de sticlă obligă placa video să le refacă blurul, deci încălzește telefonul).
const MAX_ELEMENTE_CAZATOARE = 5;
let elementeCazatoareActive = 0;

function createFallingElement() {
    // Fila ascunsă: nu adunăm elemente care ar porni toate odată la revenire.
    if (document.hidden) return;
    if (elementeCazatoareActive >= MAX_ELEMENTE_CAZATOARE) return;
    elementeCazatoareActive++;
    const element = document.createElement('div');
    element.className = 'falling-element';
    const items = ['❤️', '💖', '🍺', '🍓', '✨'];
    element.innerHTML = items[Math.floor(Math.random() * items.length)];
    element.style.left = Math.random() * 100 + 'vw';
    const size = Math.random() * 20 + 20;
    element.style.fontSize = size + 'px';
    const duration = Math.random() * 3 + 4;
    element.style.animationDuration = duration + 's';
    document.body.appendChild(element);
    setTimeout(() => { element.remove(); elementeCazatoareActive--; }, duration * 1000);
}

const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
(function () {
    const pagina = document.body && document.body.dataset.page;
    const estePuzzle = !!document.getElementById('puzzle-pieces');
    // Nu ținem cont de setarea „mișcare redusă” a sistemului: pe Windows cu
    // „Efecte de animație” oprite (sau pe telefoane cu animațiile reduse) ar
    // ascunde emoji-urile peste tot, iar ele fac parte din site.
    if (PAGINI_FARA_ANIMATIE.includes(pagina) || estePuzzle) return;
    setInterval(createFallingElement, 1600);
})();

// ==========================================
// 3. COUNTER RELAȚIE (PAGINA 2222)
// ==========================================

if (document.getElementById('counter')) {
    function updateCounter() {
        const acum = new Date();
        const diff = acum - DATA_RELATIEI;
        const zile = Math.floor(diff / (1000 * 60 * 60 * 24));
        const ore = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const min = Math.floor((diff / 1000 / 60) % 60);
        document.getElementById('counter').innerHTML = `${zile} zile, ${ore} ore, ${min} min`;
    }
    updateCounter();
    setInterval(updateCounter, 60000);
}

// ==========================================
// 4. GESTIONARE POZE SUPABASE (UPLOAD & DISPLAY)
// ==========================================

const photoInput = document.getElementById('photo-input');

// ---------- Data reală a pozei (din telefon) ----------
// Pozele făcute cu telefonul au în ele data la care au fost făcute (EXIF).
// O citim din fișierul original, înainte de comprimare (comprimarea o șterge).
async function citesteDataPozei(file) {
    try {
        const buf = await file.slice(0, 256 * 1024).arrayBuffer();
        const v = new DataView(buf);
        if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null; // nu e JPEG
        let off = 2;
        while (off + 4 <= v.byteLength) {
            const marker = v.getUint16(off);
            const len = v.getUint16(off + 2);
            if (marker === 0xFFE1 && off + 10 <= v.byteLength &&
                v.getUint32(off + 4) === 0x45786966) { // "Exif"
                return dataDinExif(v, off + 10);
            }
            if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;
            off += 2 + len;
        }
    } catch (_) {}
    return null;
}

function dataDinExif(v, tiff) {
    const le = v.getUint16(tiff) === 0x4949;
    const u16 = (o) => v.getUint16(o, le);
    const u32 = (o) => v.getUint32(o, le);
    const text = (o, n) => {
        let t = '';
        for (let i = 0; i < n && o + i < v.byteLength; i++) {
            const c = v.getUint8(o + i);
            if (!c) break;
            t += String.fromCharCode(c);
        }
        return t;
    };
    const citesteIFD = (start) => {
        const tags = {};
        if (start + 2 > v.byteLength) return tags;
        const n = u16(start);
        for (let i = 0; i < n; i++) {
            const e = start + 2 + i * 12;
            if (e + 12 > v.byteLength) break;
            const tag = u16(e);
            const count = u32(e + 4);
            const valOff = e + 8;
            if (tag === 0x8769) tags.exif = tiff + u32(valOff);
            else if (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) tags[tag] = text(tiff + u32(valOff), Math.min(count, 20));
        }
        return tags;
    };
    const ifd0 = citesteIFD(tiff + u32(tiff + 4));
    const exif = ifd0.exif ? citesteIFD(ifd0.exif) : {};
    const brut = exif[0x9003] || exif[0x9004] || ifd0[0x0132];
    const m = brut && /^(\d{4}):(\d{2}):(\d{2})/.exec(brut);
    if (!m) return null;
    const an = +m[1], luna = +m[2], zi = +m[3];
    if (an < 1990 || an > 2100 || luna < 1 || luna > 12 || zi < 1 || zi > 31) return null;
    return `${m[1]}-${m[2]}-${m[3]}`;
}

function dataLocala(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Data pozei: din EXIF; altfel data fișierului din telefon (pe Android e data pozei),
// dar numai dacă nu e chiar „acum” (pe iPhone data fișierului e momentul alegerii).
async function dataPozei(file) {
    const exif = await citesteDataPozei(file);
    if (exif) return exif;
    if (file.lastModified && Date.now() - file.lastModified > 5 * 60 * 1000) {
        return dataLocala(new Date(file.lastModified));
    }
    return null;
}

// ---------- Miniaturi pentru galerie ----------
// În grilă arătăm o miniatură mică (~20 KB) în loc de poza întreagă, ca galeria
// să se deschidă repede și să nu sacadeze pe telefoane mai slabe.
const POZE_PREFIX = '/object/public/amintiri/';

function caleDinUrl(url) {
    const i = (url || '').indexOf(POZE_PREFIX);
    return i === -1 ? null : url.slice(i + POZE_PREFIX.length);
}

// Miniaturile stau în folderul „mini/”. (În „thumbs/” au rămas câteva făcute
// greșit, turtite și neclare; nu le mai folosim și le ștergem când le refacem.)
const MINI = 'mini/';
const MINI_VECHI = 'thumbs/';

function miniaturaUrl(url) {
    const i = (url || '').indexOf(POZE_PREFIX);
    if (i === -1) return url;
    return url.slice(0, i + POZE_PREFIX.length) + MINI + url.slice(i + POZE_PREFIX.length);
}

async function incarcaImagine(sursa) {
    // createImageBitmap decodează fără să blocheze pagina și ține cont de rotirea pozei
    if (typeof createImageBitmap === 'function' && sursa instanceof Blob) {
        try { return await createImageBitmap(sursa, { imageOrientation: 'from-image' }); } catch (_) {}
    }
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = sursa instanceof Blob ? URL.createObjectURL(sursa) : sursa;
        img.onload = () => { if (sursa instanceof Blob) URL.revokeObjectURL(url); resolve(img); };
        img.onerror = (e) => { if (sursa instanceof Blob) URL.revokeObjectURL(url); reject(e); };
        img.src = url;
    });
}

// Redimensionează: `latura` e latura cea mai mare (poza) sau cea mai mică (miniatura)
function redimensioneaza(img, latura, dupaLaturaMica, calitate) {
    // dimensiunea REALĂ a pozei (la <img> din pagină, .width e mărimea de pe ecran)
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const ref = dupaLaturaMica ? Math.min(w, h) : Math.max(w, h);
    const k = ref > latura ? latura / ref : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', calitate));
}

const CACHE_POZE = { cacheControl: '31536000', contentType: 'image/jpeg' };

async function incarcaOPoza(file) {
    const data = await dataPozei(file);

    let poza = file;
    let miniatura = null;
    try {
        const img = await incarcaImagine(file);
        poza = (await redimensioneaza(img, 1280, false, 0.72)) || file;
        miniatura = await redimensioneaza(img, 400, true, 0.78);
        if (img.close) img.close();
    } catch (err) {
        console.error('Nu am reușit să comprim poza, încarc originalul.', err);
    }

    const nume = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error: storageError } = await _supabase.storage.from('amintiri').upload(nume, poza, CACHE_POZE);
    if (storageError) throw new Error('Eroare la încărcare fișier: ' + storageError.message);
    if (miniatura) {
        // dacă miniatura nu merge, galeria folosește poza mare
        await _supabase.storage.from('amintiri').upload(MINI + nume, miniatura, CACHE_POZE).catch(() => {});
    }

    const { data: urlData } = _supabase.storage.from('amintiri').getPublicUrl(nume);
    const rand = { url: urlData.publicUrl };
    if (data) rand.photo_date = data;
    const { error: dbError } = await _supabase.from('Poze').insert([rand]);
    if (dbError) throw new Error('Eroare bază de date: ' + dbError.message);
    return urlData.publicUrl;
}

if (photoInput) {
    photoInput.multiple = true; // poți alege mai multe poze deodată
    const eticheta = document.querySelector('label[for="photo-input"]');
    const textInitial = eticheta ? eticheta.textContent : '';

    photoInput.onchange = async function (e) {
        const fisiere = Array.from(e.target.files || []);
        if (!fisiere.length) return;
        photoInput.disabled = true;
        let ultima = null;
        const erori = [];
        for (let i = 0; i < fisiere.length; i++) {
            if (eticheta) {
                eticheta.textContent = fisiere.length > 1
                    ? `⏳ Se încarcă ${i + 1} din ${fisiere.length}...`
                    : '⏳ Se încarcă...';
            }
            try {
                ultima = await incarcaOPoza(fisiere[i]);
            } catch (err) {
                erori.push(err.message || String(err));
            }
        }
        photoInput.value = '';
        photoInput.disabled = false;
        if (eticheta) eticheta.textContent = textInitial;
        if (ultima) {
            sunetSite('adauga');
            listaPozeChenar = null; // pozele noi intră și ele în chenar
            showPhoto(ultima);
        }
        if (erori.length) { sunetSite('gresit'); alert(erori.join('\n')); }
    };
}

// Folosită și în alte pagini: comprimă o poză (null dacă e deja mică)
async function compressImage(file, maxSize, quality) {
    const img = await incarcaImagine(file);
    if (Math.max(img.width, img.height) <= maxSize) {
        if (img.close) img.close();
        return null;
    }
    const blob = await redimensioneaza(img, maxSize, false, quality);
    if (img.close) img.close();
    return blob;
}

// Pozele vechi n-au miniatură: o facem o singură dată, pe rând, în fundal,
// după ce poza mare s-a afișat. Data viitoare galeria folosește miniatura.
const miniaturiDeFacut = [];
let facemMiniatura = false;
let miniaturiOprite = false;

function cereMiniatura(img, url) {
    if (miniaturiOprite || miniaturiDeFacut.some((x) => x.url === url)) return;
    miniaturiDeFacut.push({ img, url });
    if (!facemMiniatura) urmatoareaMiniatura();
}

async function urmatoareaMiniatura() {
    const job = miniaturiDeFacut.shift();
    if (!job || miniaturiOprite) { facemMiniatura = false; return; }
    facemMiniatura = true;
    try {
        const cale = caleDinUrl(job.url);
        // doar din poza mare, încărcată complet (altfel miniatura ar ieși greșită)
        const ok = job.img.complete && job.img.naturalWidth > 0 && !job.img.src.includes('/' + MINI);
        const blob = cale && ok ? await redimensioneaza(job.img, 400, true, 0.78) : null;
        if (blob) {
            const caleReala = decodeURIComponent(cale);
            const { error } = await _supabase.storage
                .from('amintiri')
                .upload(MINI + caleReala, blob, CACHE_POZE);
            if (error && !/exist|duplicate/i.test(error.message || '')) miniaturiOprite = true;
            // miniatura veche, greșită (dacă există)
            _supabase.storage.from('amintiri').remove([MINI_VECHI + caleReala]).catch(() => {});
        }
    } catch (_) {
        miniaturiOprite = true;
    }
    // o pauză mică între ele, ca telefonul să rămână fluid
    setTimeout(urmatoareaMiniatura, 400);
}

// Afișează o poză random din Cloud (la intrarea pe site și la apăsarea pe poză).
// Lista de poze se cere o singură dată; la fiecare apăsare alegem alta decât cea de acum.
let listaPozeChenar = null;
async function loadRandomPhoto(faraSunet) {
    if (faraSunet !== true) sunetSite('poza');
    if (!listaPozeChenar) {
        const { data } = await _supabase.from('Poze').select('url');
        if (!data || !data.length) return;
        listaPozeChenar = data.map((r) => r.url);
    }
    const img = document.getElementById('random-photo');
    const acum = img ? img.getAttribute('src') : '';
    const alte = listaPozeChenar.length > 1 ? listaPozeChenar.filter((u) => u !== acum) : listaPozeChenar;
    showPhoto(alte[Math.floor(Math.random() * alte.length)]);
}

function showPhoto(src) {
    const displayImg = document.getElementById('random-photo');
    const noPhotoMsg = document.getElementById('no-photo-msg');
    const frame = document.getElementById('frame-container');

    if (displayImg) {
        // Un mic efect de fade-out înainte de schimbare
        displayImg.style.opacity = '0';
        
        setTimeout(() => {
            displayImg.src = src;
            displayImg.style.display = 'block';
            displayImg.style.opacity = '1'; // Revine la opacitate maximă
            
            if (noPhotoMsg) noPhotoMsg.style.display = 'none';

            frame.classList.add('glow');
            setTimeout(() => {
                frame.classList.remove('glow');
            }, 1500);
        }, 200); // 200 milisecunde de pauză pentru finețe
    }
}

// Apelăm poza random la încărcare dacă suntem pe pagina 2222
if (document.getElementById('random-photo')) {
    loadRandomPhoto(true);
}

// ==========================================
// 5. GALERIE & FULLSCREEN (SUPABASE VERSION)
// ==========================================

// Cât e deschisă galeria sau o poză mare, pagina din spate nu se mai derulează
function actualizeazaBlocareScroll() {
    const deschis = ['gallery-modal', 'fullscreen-modal'].some((id) => {
        const el = document.getElementById(id);
        return el && el.style.display && el.style.display !== 'none';
    });
    document.documentElement.classList.toggle('modal-deschis', deschis);
}

async function openGallery() {
    sunetSite('galerie');
    const modal = document.getElementById('gallery-modal');
    // fereastra apare imediat; pozele vin în ea pe măsură ce se încarcă
    modal.style.display = 'block';
    modal.scrollTop = 0;
    actualizeazaBlocareScroll();
    await renderGallery();
}

function closeGallery() {
    sunetSite('inchide');
    document.getElementById('gallery-modal').style.display = 'none';
    actualizeazaBlocareScroll();
}

async function renderGallery() {
    const grid = document.getElementById('gallery-grid');
    grid.innerHTML = '<p style="color:white; grid-column: 1/-1;">Se încarcă amintirile...</p>';

    // Preluăm pozele din tabelul 'Poze' (atenție la P mare)
    const { data, error } = await _supabase
        .from('Poze') 
        .select('id, url, created_at, photo_date')
        .order('created_at', { ascending: false });

    if (error) {
        console.error('Eroare la încărcarea galeriei:', error.message);
        grid.innerHTML = '<p style="color:white; grid-column: 1/-1;">Nu am putut încărca amintirile. 😔</p>';
        return;
    }

    if (!data || data.length === 0) {
        grid.innerHTML = '<p style="color:white; grid-column: 1/-1;">Nicio amintire încă. ❤️</p>';
        allPhotosData = [];
        return;
    }

    // Sortăm pozele cronologic descendent în funcție de data reală (photo_date sau created_at)
    const itemsWithDate = data
        .map((item) => {
            const rawDate = item.photo_date || item.created_at;
            const d = rawDate ? new Date(rawDate) : null;
            const time = d && !isNaN(d.getTime()) ? d.getTime() : 0; // 0 => cele fără dată ajung la final
            return { item, time };
        })
        .sort((a, b) => b.time - a.time);

    // Salvăm toate pozele pentru fullscreen, în aceeași ordine cronologică
    allPhotosData = itemsWithDate.map((wrap) => wrap.item);
    grid.innerHTML = '';

    const monthNames = [
        'Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie',
        'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie'
    ];

    // Grupăm pozele pe lună/an (folosind photo_date dacă există, altfel created_at)
    const groupsMap = new Map(); // cheie: "YYYY-MM", valoare: { label, items: [] }

    itemsWithDate.forEach((wrap, index) => {
        const item = wrap.item;
        const rawDate = item.photo_date || item.created_at;
        let key = 'unknown';
        let label = 'Fără dată';

        if (rawDate) {
            const d = new Date(rawDate);
            if (!isNaN(d.getTime())) {
                const year = d.getFullYear();
                const month = d.getMonth(); // 0-11
                key = `${year}-${String(month + 1).padStart(2, '0')}`;
                label = `${monthNames[month]} ${year}`;
            }
        }

        if (!groupsMap.has(key)) {
            groupsMap.set(key, { label, items: [] });
        }

        const group = groupsMap.get(key);

        const div = document.createElement('div');
        div.className = 'gallery-item';
        const img = document.createElement('img');
        img.crossOrigin = 'anonymous';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.src = miniaturaUrl(item.url);
        img.addEventListener('click', () => openFullscreen(index));
        // poză veche fără miniatură: arătăm poza mare și facem miniatura pentru data viitoare
        img.addEventListener('error', () => {
            if (img.dataset.mare) return;
            img.dataset.mare = '1';
            img.addEventListener('load', () => cereMiniatura(img, item.url), { once: true });
            img.src = item.url;
        });
        const del = document.createElement('button');
        del.className = 'btn-delete';
        del.textContent = '🗑️';
        del.addEventListener('click', () => deletePhoto(item.id, item.url));
        div.appendChild(img);
        div.appendChild(del);

        group.items.push(div);
    });

    // Redăm grupurile în ordinea în care apar (deja sortate descendent după data efectivă)
    groupsMap.forEach((group) => {
        const section = document.createElement('div');
        section.className = 'gallery-month-block';

        const header = document.createElement('div');
        header.className = 'gallery-month-header';
        header.textContent = group.label;

        const monthGrid = document.createElement('div');
        monthGrid.className = 'gallery-month-grid';
        group.items.forEach((elem) => monthGrid.appendChild(elem));

        section.appendChild(header);
        section.appendChild(monthGrid);
        grid.appendChild(section);
    });
}

async function deletePhoto(id, url) {
    if(confirm("Sigur vrei să ștergi această amintire de peste tot? 🗑️")) {
        try {
            // Calea relativă exactă
            const filePath = url.split('/object/public/amintiri/')[1];
            if(!filePath) {
                alert("Nu s-a putut determina calea fișierului!");
                return;
            }

            // Ștergere fișier din Storage (și miniatura, dacă există)
            const { error: storageError } = await _supabase.storage
                .from('amintiri')
                .remove([filePath, MINI + filePath, MINI_VECHI + filePath]);
            if ('caches' in window) {
                caches.open(CACHE_POZE_SW).then((c) => { c.delete(url); c.delete(miniaturaUrl(url)); }).catch(() => {});
            }

            if (storageError) {
                console.error("Eroare stergere fisier:", storageError.message);
                alert("Nu s-a putut șterge fișierul din Storage: " + storageError.message);
                return;
            }

            // Ștergere din baza de date
            const { error: dbError } = await _supabase
                .from('Poze')
                .delete()
                .eq('id', id);

            if (!dbError) {
                sunetSite('sterge');
                listaPozeChenar = null;
                renderGallery();
                loadRandomPhoto(true);
            } else {
                alert("Eroare la ștergerea din baza de date: " + dbError.message);
            }

        } catch (err) {
            console.error("Eroare neprevăzută:", err);
        }
    }
}



const CACHE_POZE_SW = 'poze-amintiri-v1';
const pozePreincarcate = new Map();

// Pozele de lângă cea deschisă se încarcă din timp, ca trecerea să fie instantă
function preincarcaVecinii() {
    const n = allPhotosData.length;
    if (!n) return;
    [1, -1, 2].forEach((pas) => {
        const item = allPhotosData[(currentPhotoIndex + pas + n) % n];
        if (!item || pozePreincarcate.has(item.url)) return;
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.decoding = 'async';
        im.src = item.url;
        pozePreincarcate.set(item.url, im);
        if (pozePreincarcate.size > 12) pozePreincarcate.delete(pozePreincarcate.keys().next().value);
    });
}

function arataInViewer(url) {
    const viewer = document.getElementById('img-viewer');
    if (!viewer) return;
    viewer.crossOrigin = 'anonymous';
    viewer.decoding = 'async';
    // cât se încarcă poza mare, arătăm miniatura (e deja în cache din grilă)
    const mare = new Image();
    mare.crossOrigin = 'anonymous';
    mare.src = url;
    if (mare.complete && mare.naturalWidth) {
        viewer.src = url;
    } else {
        viewer.src = miniaturaUrl(url);
        viewer.onerror = () => { viewer.onerror = null; viewer.src = url; };
        mare.onload = () => { if (allPhotosData[currentPhotoIndex] && allPhotosData[currentPhotoIndex].url === url) viewer.src = url; };
    }
    preincarcaVecinii();
}

function openFullscreen(index) {
    sunetSite('foaie');
    currentPhotoIndex = index;
    if (allPhotosData.length > 0) {
        arataInViewer(allPhotosData[index].url);
        updateFullscreenMeta();
        document.getElementById('fullscreen-modal').style.display = 'flex';
        actualizeazaBlocareScroll();
    }
}

function closeFullscreen() {
    sunetSite('inchide');
    document.getElementById('fullscreen-modal').style.display = 'none';
    actualizeazaBlocareScroll();
    const meta = document.querySelector('.fullscreen-meta');
    if (meta) meta.classList.remove('visible');
}

function changeFullscreenPhoto(direction) {
    if (allPhotosData.length === 0) return;
    sunetSite('foaie');
    currentPhotoIndex += direction;

    if (currentPhotoIndex >= allPhotosData.length) currentPhotoIndex = 0;
    if (currentPhotoIndex < 0) currentPhotoIndex = allPhotosData.length - 1;

    arataInViewer(allPhotosData[currentPhotoIndex].url);
    updateFullscreenMeta();
}

function togglePhotoMeta() {
    const meta = document.querySelector('.fullscreen-meta');
    if (!meta) return;
    meta.classList.toggle('visible');
}

function updateFullscreenMeta() {
    const label = document.getElementById('photo-date-label');
    const daySelect = document.getElementById('photo-day-select');
    const monthSelect = document.getElementById('photo-month-select');
    const yearSelect = document.getElementById('photo-year-select');
    if (!label || !daySelect || !monthSelect || !yearSelect) return;

    const item = allPhotosData[currentPhotoIndex];
    if (!item) {
        label.textContent = '';
        return;
    }

    const monthNames = [
        'Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie',
        'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie'
    ];

    const rawDate = item.photo_date || item.created_at;
    let d = rawDate ? new Date(rawDate) : null;
    if (!d || isNaN(d.getTime())) {
        d = new Date();
    }

    const year = d.getFullYear();
    const month = d.getMonth();
    const day = d.getDate();

    label.textContent = `${day} ${monthNames[month]} ${year}`;

    // Populăm opțiunile pentru zi (1-31)
    if (!daySelect.dataset.initialized) {
        daySelect.innerHTML = '';
        for (let dDay = 1; dDay <= 31; dDay++) {
            const opt = document.createElement('option');
            opt.value = String(dDay).padStart(2, '0');
            opt.textContent = String(dDay);
            daySelect.appendChild(opt);
        }
        daySelect.dataset.initialized = 'true';
    }

    // Populăm opțiunile pentru lună (1-12)
    if (!monthSelect.dataset.initialized) {
        monthSelect.innerHTML = '';
        monthNames.forEach((name, idx) => {
            const opt = document.createElement('option');
            opt.value = String(idx + 1).padStart(2, '0');
            opt.textContent = name;
            monthSelect.appendChild(opt);
        });
        monthSelect.dataset.initialized = 'true';
    }

    // Populăm opțiunile pentru ani (de ex. 2015 - anul curent+1)
    if (!yearSelect.dataset.initialized) {
        yearSelect.innerHTML = '';
        const currentYear = new Date().getFullYear();
        for (let y = currentYear + 1; y >= 2015; y--) {
            const opt = document.createElement('option');
            opt.value = String(y);
            opt.textContent = String(y);
            yearSelect.appendChild(opt);
        }
        yearSelect.dataset.initialized = 'true';
    }

    daySelect.value = String(day).padStart(2, '0');
    monthSelect.value = String(month + 1).padStart(2, '0');
    yearSelect.value = String(year);
}

async function savePhotoDate() {
    if (!allPhotosData || allPhotosData.length === 0) return;

    const item = allPhotosData[currentPhotoIndex];
    if (!item || !item.id) return;

    const daySelect = document.getElementById('photo-day-select');
    const monthSelect = document.getElementById('photo-month-select');
    const yearSelect = document.getElementById('photo-year-select');
    if (!daySelect || !monthSelect || !yearSelect) return;

    const day = parseInt(daySelect.value, 10);
    const month = parseInt(monthSelect.value, 10);
    const year = parseInt(yearSelect.value, 10);
    if (!day || !month || !year) return;

    // Validăm data folosind obiectul Date (evită date invalide, ex: 31 februarie),
    // dar construim stringul manual ca să nu mai pierdem o zi din cauza fusului orar.
    const tmpDate = new Date(year, month - 1, day);
    if (
        tmpDate.getFullYear() !== year ||
        tmpDate.getMonth() !== month - 1 ||
        tmpDate.getDate() !== day
    ) {
        alert('Data aleasă nu este validă.');
        return;
    }

    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`; // YYYY-MM-DD

    const { data, error } = await _supabase
        .from('Poze')
        .update({ photo_date: dateStr })
        .eq('id', item.id)
        .select('id, url, created_at, photo_date')
        .single();

    if (error) {
        console.error('Eroare la salvarea datei pozei:', error.message);
        alert('Nu am putut salva data pentru această poză.\nDetalii: ' + error.message);
        return;
    }

    // Reîncarcăm galeria pentru a regenera gruparea pe luni
    await renderGallery();

    // Găsim noul index al pozei în allPhotosData (după reîncărcare)
    const newIndex = allPhotosData.findIndex((p) => p.id === data.id);
    if (newIndex !== -1) {
        currentPhotoIndex = newIndex;
        arataInViewer(data.url);
        updateFullscreenMeta();
    }

    sunetSite('bifa');
    alert('Data pozei a fost salvată. 💾');
}
// ==========================================
// REVENIREA ÎNTR-UN JOC PĂRĂSIT
// ==========================================
// Dacă pagina unui joc se deschide din nou după ce ai ieșit din el (butonul
// „înapoi” al telefonului, refresh, pagină restaurată), îi spunem serverului că e
// o revenire. Dacă jocul nu mai există (ați ieșit amândoi), serverul nu face unul
// nou (care ar trimite o invitație falsă celuilalt), iar noi mergem în lobby.
//
// Meciul lăsat la mijloc: pagina jocului își notează adresa, iar cardul jocului de
// pe pagina principală te duce înapoi în același meci (nu în lobby). Serverul îți
// ține locul cât timp celălalt e încă în joc; dacă meciul s-a terminat între timp,
// ajungi în lobby, ca de obicei.
const JOCURI_LOBBY = {
    'game.html': 'index.html',
    'hangman-game.html': 'hangman-index.html',
    'memory-game.html': 'memory-index.html',
    'macao-game.html': 'macao-lobby.html',
    'razboi-game.html': 'razboi-lobby.html',
    'triangles-game.html': 'triangles-lobby.html',
    'tabinet-game.html': 'tabinet-lobby.html',
    'toci-game.html': 'toci-lobby.html',
};
const MECI_CHEIE = 'meciuri-in-curs';
const MECI_VALABIL_MS = 35 * 60 * 1000; // serverul ține locul cel mult 30 de minute
function meciuriSalvate() {
    try {
        const m = JSON.parse(localStorage.getItem(MECI_CHEIE) || '{}');
        return m && typeof m === 'object' ? m : {};
    } catch (_) {
        return {};
    }
}
function salveazaMeci(pagina, adresa) {
    try {
        const m = meciuriSalvate();
        if (adresa) m[pagina] = { adresa, t: Date.now() };
        else delete m[pagina];
        localStorage.setItem(MECI_CHEIE, JSON.stringify(m));
    } catch (_) {}
}
// meciul în curs pentru lobby-ul dat (ex. 'toci-lobby.html'), dacă există
function meciPentruLobby(lobby) {
    const m = meciuriSalvate();
    const pagina = Object.keys(JOCURI_LOBBY).find((p) => JOCURI_LOBBY[p] === lobby);
    const x = pagina && m[pagina];
    if (!x || !x.adresa || Date.now() - x.t > MECI_VALABIL_MS) return null;
    return x.adresa;
}

(function () {
    const LOBBY = JOCURI_LOBBY;
    const pagina = window.location.pathname.split('/').pop();
    const params = new URLSearchParams(window.location.search);
    const joc = (params.get('room') || '').toUpperCase();
    if (!joc || !LOBBY[pagina] || typeof WebSocket === 'undefined') return;
    const CHEIE = 'jocuri-parasite';
    const citeste = () => { try { return JSON.parse(sessionStorage.getItem(CHEIE) || '[]'); } catch (_) { return []; } };
    const trimite = WebSocket.prototype.send;

    // venit din cardul jocului: prima intrare e o revenire în meciul lăsat
    let dinCard = params.get('revenire') === '1';
    if (dinCard) {
        params.delete('revenire');
        try { history.replaceState(null, '', `${pagina}?${params.toString()}`); } catch (_) {}
    }
    // adresa meciului (fără „revenire”), ca să-l găsească cardul de pe pagina principală
    const adresaMeci = `${pagina}?${params.toString()}`;
    salveazaMeci(pagina, adresaMeci);
    const reimprospateaza = () => salveazaMeci(pagina, adresaMeci);

    // Ieșirea din joc. Butoanele „Acasă” / „Înapoi” îl scot pe jucător pe loc, ca
    // celălalt să afle imediat. Dacă doar se pierde internetul, se blochează
    // ecranul sau ieși puțin din aplicație, NU anunțăm nimic: serverul te așteaptă
    // să revii și jocul continuă de unde a rămas.
    let socketJoc = null;
    function anuntaIesirea(soft) {
        const s = socketJoc;
        if (!s || s.readyState !== WebSocket.OPEN) return;
        try { trimite.call(s, JSON.stringify({ type: 'leave_game', soft: !!soft })); } catch (_) {}
    }
    const BUTOANE_IESIRE = '.back-button, #home-btn, #hangman-home, #memory-home, #macao-home-overlay, #razboi-home-overlay, #triangles-home-overlay, #tabinet-home-overlay, #toci-home-overlay';
    // butoanele „Acasă” de la finalul jocului: meciul s-a terminat, cardul nu mai duce aici
    const BUTOANE_FINAL = '#home-btn, #hangman-home, #memory-home, #macao-home-overlay, #razboi-home-overlay, #triangles-home-overlay, #tabinet-home-overlay, #toci-home-overlay';
    document.addEventListener('click', (e) => {
        const t = e.target && e.target.closest ? e.target.closest(BUTOANE_IESIRE) : null;
        if (!t) return;
        if (t.matches(BUTOANE_FINAL)) salveazaMeci(pagina, null);
        else reimprospateaza();
        anuntaIesirea(false);
    }, true);

    window.addEventListener('pagehide', () => {
        reimprospateaza();
        // Pagina jocului se închide (refresh sau „înapoi” al telefonului): serverul
        // așteaptă mai puțin (un refresh revine în câteva secunde). Când doar ieși
        // din aplicație sau se blochează ecranul, pagina nu se închide, deci rămâne
        // așteptarea lungă de la server.
        anuntaIesirea(true);
        try {
            const lista = citeste().filter((c) => c !== joc);
            lista.push(joc);
            sessionStorage.setItem(CHEIE, JSON.stringify(lista.slice(-30)));
        } catch (_) {}
    });
    WebSocket.prototype.send = function (data) {
        if (typeof data === 'string' && /"type":"[a-z_]*join_room"/.test(data)) socketJoc = this;
        if (typeof data === 'string' && data.indexOf('join_room') !== -1 && (dinCard || citeste().indexOf(joc) !== -1)) {
            try {
                const m = JSON.parse(data);
                if (/join_room$/.test(m.type) && String(m.roomCode || '').toUpperCase() === joc) {
                    m.rejoin = true;
                    if (dinCard) m.dinCard = true;
                    dinCard = false; // doar prima intrare; reconectările sunt obișnuite
                    data = JSON.stringify(m);
                }
            } catch (_) {}
        }
        if (!this._revenireAscultata) {
            this._revenireAscultata = true;
            this._ultimulMesaj = Date.now();
            this.addEventListener('message', (ev) => {
                this._ultimulMesaj = Date.now();
                if (typeof ev.data !== 'string') return;
                if (ev.data.indexOf('"room_gone"') !== -1) {
                    salveazaMeci(pagina, null);
                    window.location.replace(LOBBY[pagina]);
                } else if (ev.data.indexOf('"adversar_absent"') !== -1) {
                    try { aratAbsenta(JSON.parse(ev.data)); } catch (_) {}
                }
            });
        }
        return trimite.call(this, data);
    };

    // --- celălalt a ieșit puțin din joc: o bandă sus, ca să nu pară blocat jocul
    let banda = null;
    let bandaTimer = null;
    function aratAbsenta(m) {
        clearTimeout(bandaTimer);
        if (!m.absent) {
            if (banda && !banda.hidden) {
                banda.textContent = `${numeFrumos(m.nume)} a revenit 👋`;
                bandaTimer = setTimeout(() => { banda.hidden = true; }, 2500);
            }
            return;
        }
        // câteva secunde de răbdare: o reconectare scurtă nu merită anunțată
        bandaTimer = setTimeout(() => {
            if (!banda) {
                banda = document.createElement('div');
                banda.className = 'banda-absent';
                banda.setAttribute('role', 'status');
                document.body.appendChild(banda);
            }
            banda.textContent = `${numeFrumos(m.nume)} a ieșit puțin din joc. Îl așteptăm să revină…`;
            banda.hidden = false;
        }, 4000);
    }
    function numeFrumos(n) {
        const s = String(n || '').trim();
        return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Celălalt';
    }

    // --- conexiune „moartă”: pe telefon, după ce ieși din aplicație sau schimbi
    // rețeaua, conexiunea poate părea deschisă dar nu mai ajunge nimic, iar jocul
    // nu mai răspunde la atingeri. Jocurile trimit ping la 20 s și serverul răspunde;
    // dacă nu mai vine nimic de 50 s, închidem conexiunea și jocul se reconectează.
    const MORTA_MS = 50000;
    function verificaConexiunea() {
        const s = socketJoc;
        if (!s || s.readyState !== WebSocket.OPEN || document.hidden) return;
        if (Date.now() - (s._ultimulMesaj || 0) > MORTA_MS) {
            s._ultimulMesaj = Date.now();
            try { s.close(); } catch (_) {}
        }
    }
    setInterval(verificaConexiunea, 10000);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        reimprospateaza();
        // înapoi în aplicație: un ping, iar dacă nu răspunde în 6 s, reconectăm
        const s = socketJoc;
        if (!s || s.readyState !== WebSocket.OPEN) return;
        const inainte = s._ultimulMesaj || 0;
        try { trimite.call(s, '{"type":"ping"}'); } catch (_) {}
        setTimeout(() => {
            if (socketJoc === s && s.readyState === WebSocket.OPEN && (s._ultimulMesaj || 0) === inainte) {
                try { s.close(); } catch (_) {}
            }
        }, 6000);
    });
})();

// Pe pagina principală: cardul unui joc cu un meci lăsat la mijloc te duce înapoi
// în meci și are o etichetă „Continuă meciul”.
(function () {
    function adresaPentru(page) {
        const m = /^client\/([a-z-]+\.html)$/.exec(String(page || ''));
        const adresa = m && meciPentruLobby(m[1]);
        return adresa ? `client/${adresa}${adresa.indexOf('?') === -1 ? '?' : '&'}revenire=1` : null;
    }
    if (typeof navigateTo === 'function') {
        const vechi = navigateTo;
        navigateTo = function (page) { return vechi(adresaPentru(page) || page); };
    }
    function eticheteaza() {
        document.querySelectorAll('.portal-card[onclick*="client/"]').forEach((card) => {
            const m = /navigateTo\('([^']+)'\)/.exec(card.getAttribute('onclick') || '');
            const are = !!(m && adresaPentru(m[1]));
            let et = card.querySelector('.meci-in-curs');
            if (are && !et) {
                et = document.createElement('span');
                et.className = 'meci-in-curs';
                et.textContent = '▶ Continuă meciul';
                card.appendChild(et);
            } else if (!are && et) {
                et.remove();
            }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', eticheteaza);
    else eticheteaza();
    window.addEventListener('pageshow', eticheteaza);
})();

// ==========================================
// ECRAN MARE ÎN JOCURI
// ==========================================
// Un buton în colțul din dreapta-sus al fiecărui joc: trece pe ecran complet (unde
// browserul permite) și ascunde titlul/iconița, ca jocul să ocupe tot ecranul.
// Pe iPhone, unde Safari nu dă ecran complet paginilor, rămâne doar modul „ecran mare”.
(function () {
    const JOCURI = ['game.html', 'hangman-game.html', 'memory-game.html', 'macao-game.html', 'razboi-game.html', 'triangles-game.html', 'tabinet-game.html', 'toci-game.html'];
    const pagina = window.location.pathname.split('/').pop();
    if (JOCURI.indexOf(pagina) === -1) return;
    const root = document.documentElement;
    const ICON_MARE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const ICON_MIC = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const elementFS = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    let buton = null;

    function anuntaRedimensionare() {
        // jocurile care își calculează mărimea la „resize” (ex: tabla de la Triunghiuri)
        requestAnimationFrame(() => requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))));
        setTimeout(() => window.dispatchEvent(new Event('resize')), 350);
    }
    function seteazaMod(activ) {
        root.classList.toggle('mod-ecran-mare', activ);
        if (buton) {
            buton.innerHTML = activ ? ICON_MIC : ICON_MARE;
            buton.setAttribute('aria-label', activ ? 'Ieși din ecran mare' : 'Ecran mare');
            buton.title = activ ? 'Ieși din ecran mare' : 'Ecran mare';
        }
        anuntaRedimensionare();
    }
    function comuta() {
        const activ = !root.classList.contains('mod-ecran-mare');
        seteazaMod(activ);
        try {
            if (activ && !elementFS()) {
                const cere = root.requestFullscreen || root.webkitRequestFullscreen;
                if (cere) {
                    const r = cere.call(root, { navigationUI: 'hide' });
                    if (r && r.catch) r.catch(() => {});
                }
            } else if (!activ && elementFS()) {
                const iesi = document.exitFullscreen || document.webkitExitFullscreen;
                if (iesi) {
                    const r = iesi.call(document);
                    if (r && r.catch) r.catch(() => {});
                }
            }
        } catch (_) {}
    }
    // dacă ieși din ecran complet cu gestul/butonul telefonului, ieșim și din modul mare
    const laSchimbare = () => { if (!elementFS() && root.classList.contains('mod-ecran-mare')) seteazaMod(false); };
    document.addEventListener('fullscreenchange', laSchimbare);
    document.addEventListener('webkitfullscreenchange', laSchimbare);

    function adaugaButon() {
        const cont = document.querySelector('.bulls-container');
        if (!cont || cont.querySelector('.btn-ecran-mare')) return;
        buton = document.createElement('button');
        buton.type = 'button';
        buton.className = 'btn-ecran-mare';
        buton.addEventListener('click', comuta);
        cont.appendChild(buton);
        seteazaMod(root.classList.contains('mod-ecran-mare'));
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', adaugaButon);
    else adaugaButon();
})();

// ==========================================
// INVITAȚII LA JOCURI (fără coduri de cameră)
// ==========================================
// Fiecare pagină se conectează la serverul de jocuri și spune cine e. Când celălalt
// pornește un joc și te așteaptă, apare un pop-up: „Andrei te așteaptă la Macao”.
// Apeși „Intră” și ajungi direct în joc, lângă el.
(function () {
    const JOCURI = {
        bulls: { nume: 'Bulls & Cows', emoji: '🐂', pagina: 'game.html', lobby: 'index.html' },
        hangman: { nume: 'Spânzurătoarea', emoji: '🪢', pagina: 'hangman-game.html', lobby: 'hangman-index.html' },
        memory: { nume: 'Memory', emoji: '🧠', pagina: 'memory-game.html', lobby: 'memory-index.html' },
        macao: { nume: 'Macao', emoji: '🃏', pagina: 'macao-game.html', lobby: 'macao-lobby.html' },
        razboi: { nume: 'Război', emoji: '⚔️', pagina: 'razboi-game.html', lobby: 'razboi-lobby.html' },
        triangles: { nume: 'Triunghiuri', emoji: '🔺', pagina: 'triangles-game.html', lobby: 'triangles-lobby.html' },
        tabinet: { nume: 'Tabinet', emoji: '🎴', pagina: 'tabinet-game.html', lobby: 'tabinet-lobby.html' },
        toci: { nume: 'Toci', emoji: '🪜', pagina: 'toci-game.html', lobby: 'toci-lobby.html' },
    };
    const MODURI = { easy: 'Ușor', medium: 'Mediu', hard: 'Greu', rapid: 'Rapid · 31', mediu: 'Mediu · 61', clasic: 'Clasic · 101', cerc: 'Cerc' };
    const CHEIE_REFUZATE = 'invitatii-refuzate';

    if (typeof WebSocket === 'undefined') return;
    if (localStorage.getItem('berea_auth_ok') !== '1') return;
    const numeBrut = localStorage.getItem('berea_username');
    if (!numeBrut) return;
    const numeleMeu = numeBrut.charAt(0).toUpperCase() + numeBrut.slice(1);

    const caleaPaginii = window.location.pathname;
    const inClient = caleaPaginii.includes('/client/');
    const fisier = caleaPaginii.split('/').pop() || 'index.html';
    const cameraCurenta = (new URLSearchParams(window.location.search).get('room') || '').toUpperCase();

    function adresaServer() {
        const host = window.location.hostname;
        const local = host === 'localhost' || host === '127.0.0.1' ||
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
        if (!local) return 'wss://two222-h9x4.onrender.com';
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        return `${protocol}://${host || 'localhost'}:8080`;
    }

    function refuzate() {
        try { return JSON.parse(sessionStorage.getItem(CHEIE_REFUZATE) || '[]'); } catch (_) { return []; }
    }
    function refuza(cod) {
        const lista = refuzate().filter((c) => c !== cod).concat(cod).slice(-20);
        try { sessionStorage.setItem(CHEIE_REFUZATE, JSON.stringify(lista)); } catch (_) {}
    }

    function linkJoc(inv) {
        const joc = JOCURI[inv.game];
        const params = new URLSearchParams({ room: inv.roomCode, player: numeleMeu });
        if (inv.mode) params.set('mode', inv.mode);
        return `${inClient ? '' : 'client/'}${joc.pagina}?${params.toString()}`;
    }

    let popup = null;
    let invitatiaAfisata = null;

    function inchidePopup() {
        if (!popup) return;
        const el = popup;
        popup = null;
        invitatiaAfisata = null;
        el.classList.remove('invite-visible');
        setTimeout(() => el.remove(), 300);
    }

    function aratePopup(inv) {
        const joc = JOCURI[inv.game];
        if (invitatiaAfisata && invitatiaAfisata.roomCode === inv.roomCode) return;
        if (popup) { popup.remove(); popup = null; }
        invitatiaAfisata = inv;

        const de = String(inv.from || 'Cineva');
        const cine = de.charAt(0).toUpperCase() + de.slice(1);
        const mod = inv.mode && MODURI[inv.mode] ? ` · ${MODURI[inv.mode]}` : '';

        popup = document.createElement('div');
        popup.className = 'invite-overlay';
        sunetSite('notificare');
        popup.innerHTML = `
            <div class="invite-card" role="dialog" aria-live="assertive">
                <div class="invite-emoji">${joc.emoji}</div>
                <p class="invite-title"></p>
                <p class="invite-game"></p>
                <div class="invite-buttons">
                    <button type="button" class="invite-later">Nu acum</button>
                    <button type="button" class="invite-join">Intră în joc</button>
                </div>
            </div>`;
        popup.querySelector('.invite-title').textContent = `${cine} te așteaptă să jucați! 💌`;
        popup.querySelector('.invite-game').textContent = `${joc.nume}${mod}`;
        popup.querySelector('.invite-join').addEventListener('click', () => {
            const link = linkJoc(inv);
            inchidePopup();
            if (typeof navigateTo === 'function') navigateTo(link);
            else window.location.href = link;
        });
        popup.querySelector('.invite-later').addEventListener('click', () => {
            refuza(inv.roomCode);
            inchidePopup();
        });
        document.body.appendChild(popup);
        requestAnimationFrame(() => popup && popup.classList.add('invite-visible'));
        if (navigator.vibrate) { try { navigator.vibrate([60, 40, 60]); } catch (_) {} }
    }

    function primesteInvitatii(lista) {
        const refuz = refuzate();
        const potrivite = (lista || []).filter((inv) => {
            const joc = JOCURI[inv.game];
            if (!joc || !inv.roomCode) return false;
            // ești deja în camera asta
            if (cameraCurenta && cameraCurenta === inv.roomCode) return false;
            // pe pagina jocului respectiv invitația apare mereu, chiar dacă ai zis „Nu acum”
            const peLobby = inClient && fisier === joc.lobby;
            return peLobby || !refuz.includes(inv.roomCode);
        });
        if (!potrivite.length) { inchidePopup(); return; }
        // cea mai nouă invitație
        aratePopup(potrivite[potrivite.length - 1]);
    }

    let socket = null;
    let pauza = 2000;
    let reconectare = null;

    function conecteaza() {
        if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
        try { socket = new WebSocket(adresaServer()); } catch (_) { return programeaza(); }
        socket.onopen = () => {
            pauza = 2000;
            socket.send(JSON.stringify({ type: 'presence_hello', name: numeleMeu }));
        };
        socket.onmessage = (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch (_) { return; }
            if (msg && msg.type === 'invites') primesteInvitatii(msg.invites);
        };
        socket.onclose = () => { socket = null; programeaza(); };
        socket.onerror = () => {};
    }
    function programeaza() {
        if (reconectare || document.hidden) return;
        reconectare = setTimeout(() => { reconectare = null; conecteaza(); }, pauza);
        pauza = Math.min(pauza * 2, 30000);
    }
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) { pauza = 2000; conecteaza(); }
    });
    // la plecarea de pe pagină închidem conexiunea; la revenirea cu „Înapoi” o refacem
    window.addEventListener('pagehide', () => {
        const s = socket;
        socket = null;
        if (reconectare) { clearTimeout(reconectare); reconectare = null; }
        if (s) { s.onclose = null; try { s.close(); } catch (_) {} }
    });
    window.addEventListener('pageshow', (e) => {
        if (e.persisted) { pauza = 2000; conecteaza(); }
    });
    // ping ușor, ca serverul și rețeaua să nu închidă conexiunea
    setInterval(() => {
        if (socket && socket.readyState === WebSocket.OPEN && !document.hidden) {
            socket.send(JSON.stringify({ type: 'ping' }));
        }
    }, 25000);

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', conecteaza);
    else conecteaza();
})();

// Lobby-urile jocurilor: numele se completează din login, deci „Cine joacă?”
// rămâne ascuns. Doar dacă numele lipsește, secțiunea apare ca să-l scrii.
window.addEventListener('load', () => {
    document.querySelectorAll('.lobby-name-section').forEach((sec) => {
        const input = sec.querySelector('input');
        if (input && !input.value.trim()) sec.classList.add('lobby-name-needed');
    });
});

// ==========================================
// SUNETE PE TOT SITE-UL
// ==========================================
// Sunetele sunt generate pe loc (client/sunete.js, aceleași ca în jocuri), deci nu
// se descarcă fișiere audio. Orice buton, card sau „Înapoi” are un sunet discret;
// acțiunile importante (poza schimbată, balon spart, monede…) își cer sunetul lor
// prin sunetSite('nume'), iar atunci sunetul general de buton nu se mai aude peste.
// Butonul 🔊/🔇 din colț le oprește pe toate (alegerea se ține minte).
function sunetSite(nume, dupa) {
    if (window.Sunet) window.Sunet.play(nume, dupa);
}

(function () {
    const inClient = window.location.pathname.indexOf('/client/') !== -1;
    if (!document.querySelector('script[src*="sunete.js"]')) {
        const sc = document.createElement('script');
        sc.src = (inClient ? '' : 'client/') + 'sunete.js?v=7';
        document.head.appendChild(sc);
    }
    // jocurile cu sunete proprii își aleg singure sunetele
    if (/(hangman|memory|macao|razboi|triangles|tabinet|toci)-game\.html$/.test(window.location.pathname)) return;

    const CE_SUNA = '[data-sunet], button, .portal-card, .back-button, a[href], label[for], [onclick], select, input[type="checkbox"], input[type="radio"]';

    // Ascultăm după ce pagina și-a tratat apăsarea: dacă acțiunea și-a cerut deja
    // sunetul ei (ex. „monede”), nu mai adăugăm și sunetul general.
    document.addEventListener('click', (e) => {
        if (!window.Sunet || !e.target || !e.target.closest) return;
        const el = e.target.closest(CE_SUNA);
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
        if (Date.now() - window.Sunet.ultim() < 120) return;
        let nume = el.dataset && el.dataset.sunet !== undefined ? el.dataset.sunet : null;
        if (nume === null) {
            if (el.classList.contains('portal-card')) nume = el.hasAttribute('onclick') ? 'deschide' : 'apasa';
            else if (el.classList.contains('back-button')) nume = 'inapoi';
            else nume = 'apasa';
        }
        if (nume) window.Sunet.play(nume);
    });
})();
