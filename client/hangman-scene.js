'use strict';

// Scena de la Spânzurătoarea: noapte de groază, casă bântuită, Moartea care taie
// câte o parte a corpului la fiecare greșeală și salvarea de la final.
// Totul e construit din elemente DOM + SVG desenate o singură dată; mișcarea e
// făcută doar cu transform/opacity (placa video), deci merge lin și pe telefoane slabe.
(function () {
  const W = 320; // scena e desenată în unități fixe și scalată pe lățimea ecranului
  const H = 260;
  const GROUND = 232; // linia pământului
  const PIVOT = { x: 245, y: 27 }; // unde e legată frânghia de grindă
  const NECK = { x: 245, y: 100 }; // gâtul celui spânzurat
  const ROPE_CUT_Y = 44; // unde se taie frânghia

  // Ordinea în care taie Moartea: 1..5 părți ale corpului, a 6-a greșeală = frânghia
  const sunet = (nume, dupa) => { if (window.Sunet) window.Sunet.play(nume, dupa); };
  const CUT_ORDER = ['arm-l', 'arm-r', 'leg-l', 'leg-r', 'torso'];

  const OUTFITS = {
    // cavaler medieval: tunică albastru regal cu auriu, centură, sabie, cizme
    andrei: { top: '#1d3f7a', topLight: '#3566b3', dark: '#0c1c3a', gold: '#e2bd62', goldDark: '#9c7a2c', hose: '#4a2a22', hoseLight: '#6e4034', boot: '#5a3a22', bootLight: '#8a5c36', bootDark: '#2e1c0f', leather: '#4a2e18', steel: '#c9d1dc', skin: '#c99480', skinDark: '#9e6a59', style: 'knight' },
    // rochie medievală: catifea vișinie, broderie aurie, panou crem în față
    georgiana: { top: '#7a1434', topLight: '#b8344f', dark: '#3a0718', gold: '#e2bd62', goldDark: '#9c7a2c', cream: '#f1e2c0', shoe: '#2a1610', shoeDark: '#120906', skin: '#c08c7d', skinDark: '#8a5f56', style: 'dress' },
    other: { top: '#3c4a5c', topLight: '#5c6f88', pants: '#2b2b33', pantsLight: '#474753', shoe: '#2a2a2a', shoeDark: '#111', skin: '#e9bb9b', skinDark: '#c79474', style: 'top' },
  };

  let uid = 0;
  const rand = (a, b) => a + Math.random() * (b - a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const canAnimate = () => typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    return e;
  }

  function anim(node, frames, opts) {
    if (!node || !canAnimate()) return Promise.resolve();
    const a = node.animate(frames, Object.assign({ fill: 'forwards' }, opts));
    return a.finished.catch(() => {});
  }

  // ---------------------------------------------------------------- DECOR

  function skySvg() {
    let stars = '';
    for (let i = 0; i < 70; i++) {
      const x = rand(0, W).toFixed(1);
      const y = rand(0, 150).toFixed(1);
      const r = (Math.random() < 0.85 ? rand(0.3, 0.7) : rand(0.8, 1.2)).toFixed(2);
      stars += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${rand(0.35, 0.9).toFixed(2)}"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
      <defs>
        <linearGradient id="hgSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#030209"/>
          <stop offset="0.45" stop-color="#120a24"/>
          <stop offset="0.8" stop-color="#2a1230"/>
          <stop offset="1" stop-color="#3a1426"/>
        </linearGradient>
        <radialGradient id="hgHaze" cx="0.5" cy="1" r="0.8">
          <stop offset="0" stop-color="#6b1f3a" stop-opacity="0.45"/>
          <stop offset="1" stop-color="#6b1f3a" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#hgSky)"/>
      <rect width="${W}" height="${H}" fill="url(#hgHaze)"/>
      ${stars}
    </svg>`;
  }

  function moonSvg() {
    return `<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
      <defs>
        <radialGradient id="hgMoon" cx="0.4" cy="0.38" r="0.65">
          <stop offset="0" stop-color="#fffbe8"/>
          <stop offset="0.7" stop-color="#e9dfb8"/>
          <stop offset="1" stop-color="#bfae7c"/>
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill="url(#hgMoon)"/>
      <circle cx="13" cy="14" r="4" fill="#cfc296" opacity="0.55"/>
      <circle cx="26" cy="24" r="5.5" fill="#cfc296" opacity="0.45"/>
      <circle cx="16" cy="28" r="2.6" fill="#cfc296" opacity="0.5"/>
      <circle cx="27" cy="11" r="2" fill="#cfc296" opacity="0.45"/>
    </svg>`;
  }

  function cloudSvg(w, op) {
    return `<svg viewBox="0 0 120 40" width="${w}" height="${(w / 3).toFixed(0)}" aria-hidden="true">
      <path d="M8 34 C0 34 0 22 12 22 C12 10 30 6 38 16 C44 4 66 4 70 18 C78 10 96 12 96 24 C112 22 118 34 106 36 Z"
        fill="#2b2040" opacity="${op}"/>
      <path d="M14 30 C26 27 40 31 52 28 C66 25 84 30 100 29" stroke="#4a3b63" stroke-width="1.2" fill="none" opacity="${op}"/>
    </svg>`;
  }

  function houseSvg() {
    // casa bântuită (siluetă) pe deal, în stânga
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
      <defs>
        <linearGradient id="hgHill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#140d1f"/>
          <stop offset="1" stop-color="#07050b"/>
        </linearGradient>
      </defs>
      <!-- dealul din spate -->
      <path d="M0 176 C40 160 90 158 150 172 C190 182 230 178 320 170 L320 260 L0 260 Z" fill="#0d0916"/>
      <!-- copac uscat -->
      <g fill="none" stroke="#0a0710" stroke-linecap="round">
        <path d="M176 232 C177 200 172 180 178 150" stroke-width="5"/>
        <path d="M177 178 C168 170 160 168 152 156" stroke-width="2.6"/>
        <path d="M158 162 C152 160 148 154 146 148" stroke-width="1.4"/>
        <path d="M177 165 C186 158 194 150 196 138" stroke-width="2.4"/>
        <path d="M193 145 C199 143 204 138 206 132" stroke-width="1.3"/>
        <path d="M178 152 C176 142 180 134 176 124" stroke-width="2"/>
        <path d="M176 132 C170 128 168 122 166 116" stroke-width="1.1"/>
        <path d="M152 156 C148 158 144 158 140 156" stroke-width="1"/>
      </g>
      <!-- casa -->
      <g fill="#0b0712" stroke="#2c2340" stroke-width="0.8" stroke-linejoin="round">
        <rect x="102" y="96" width="7" height="22"/>
        <path d="M18 132 L18 224 L118 224 L118 132 Z"/>
        <path d="M10 134 L68 92 L126 134 Z"/>
        <path d="M86 110 L86 224 L124 224 L124 110 Z"/>
        <path d="M82 112 L105 64 L128 112 Z"/>
        <path d="M105 64 L105 52" stroke-width="1.2"/>
        <path d="M30 224 L30 196 L56 196 L56 224 Z"/>
        <path d="M24 198 L43 184 L62 198 Z"/>
      </g>
      <!-- scânduri bătute, ușă -->
      <g stroke="#2c2340" stroke-width="1">
        <path d="M37 224 L37 204 L49 204 L49 224"/>
        <path d="M24 152 L40 160 M58 150 L72 158" />
      </g>
      <!-- gard strâmb -->
      <g stroke="#0a0710" stroke-width="2.2" stroke-linecap="round">
        <path d="M0 214 L132 218"/>
        <path d="M6 206 L6 228 M18 204 L19 228 M30 207 L29 228 M120 208 L121 228 M132 206 L131 230"/>
      </g>
      <!-- morminte -->
      <g fill="#120d1b" stroke="#3a3050" stroke-width="0.8">
        <path d="M140 232 L140 212 C140 204 154 204 154 212 L154 232 Z"/>
        <path d="M206 232 L207 216 C207 210 217 210 217 216 L218 232 Z"/>
        <path d="M160 232 L160 222 L170 222 L170 232 Z"/>
        <path d="M163 216 L163 226 M159 219 L167 219" stroke-width="1.6"/>
      </g>
      <!-- pământul din față -->
      <path d="M0 228 C40 224 90 230 140 227 C200 224 260 230 320 226 L320 260 L0 260 Z" fill="url(#hgHill)"/>
      <path d="M0 229 l3 -6 l2 6 l4 -8 l3 8 l5 -5 l2 5 M60 230 l3 -7 l3 7 l3 -5 l2 5 M118 228 l2 -6 l3 6 l4 -7 l2 7 M190 228 l3 -6 l2 6 l3 -8 l3 8 M262 229 l2 -6 l3 6 l4 -5 l2 5"
        stroke="#07050b" stroke-width="1.6" fill="none"/>
    </svg>`;
  }

  function gallowsSvg() {
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
      <defs>
        <linearGradient id="hgWood" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#2a1b12"/>
          <stop offset="0.5" stop-color="#4a3322"/>
          <stop offset="1" stop-color="#22160e"/>
        </linearGradient>
        <linearGradient id="hgWoodH" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5a3f2a"/>
          <stop offset="1" stop-color="#2a1b12"/>
        </linearGradient>
      </defs>
      <rect x="268" y="226" width="40" height="7" rx="1.5" fill="url(#hgWoodH)"/>
      <rect x="285" y="16" width="11" height="214" fill="url(#hgWood)"/>
      <path d="M287 40 L292 40 M288 90 L292 92 M287 150 L291 151 M289 200 L293 199" stroke="#1a100a" stroke-width="0.8"/>
      <rect x="228" y="16" width="72" height="10" fill="url(#hgWoodH)"/>
      <path d="M236 21 L262 21 M270 20 L284 20" stroke="#1a100a" stroke-width="0.7"/>
      <path d="M286 58 L262 26" stroke="#3a2818" stroke-width="7" stroke-linecap="square"/>
      <path d="M286 58 L262 26" stroke="#55402a" stroke-width="1.2" opacity="0.6"/>
      <!-- frânghia de sus (rămâne pe grindă) -->
      <rect x="240.5" y="15" width="9" height="12" rx="2" fill="#a57f50"/>
      <path d="M241 18 L249 20 M241 22 L249 24" stroke="#6e5232" stroke-width="1"/>
      <rect x="243.8" y="26" width="2.6" height="${ROPE_CUT_Y - 26}" fill="#b08b5a"/>
      <!-- corbul de pe stâlp -->
      <path d="M284 16 C284 9 289 6 293 7 C296 4 300 5 301 8 L305 8 L301 10 C302 14 298 17 294 16 L300 20 L292 17 Z" fill="#050307"/>
    </svg>`;
  }

  function ropeSvg(len) {
    let stripes = '';
    for (let y = 0; y < len; y += 4) stripes += `<path d="M0 ${y + 3} L2.6 ${y}" stroke="#7d6040" stroke-width="0.9"/>`;
    return `<svg viewBox="0 0 2.6 ${len}" width="2.6" height="${len}" aria-hidden="true">
      <rect width="2.6" height="${len}" fill="#b08b5a"/>${stripes}</svg>`;
  }

  function batSvg() {
    return `<svg viewBox="0 0 30 14" width="22" height="10" aria-hidden="true">
      <path d="M15 5 C13 2 10 1 7 2 C5 0 2 1 0 4 C3 4 4 6 4 8 C7 6 10 8 12 10 L15 7 L18 10 C20 8 23 6 26 8 C26 6 27 4 30 4 C28 1 25 0 23 2 C20 1 17 2 15 5 Z" fill="#06040a"/>
    </svg>`;
  }

  function ghostSvg() {
    return `<svg viewBox="0 0 24 30" width="24" height="30" aria-hidden="true">
      <defs><radialGradient id="hgGhost" cx="0.5" cy="0.35" r="0.7">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/>
        <stop offset="1" stop-color="#cfd8ff" stop-opacity="0.35"/>
      </radialGradient></defs>
      <path d="M12 1 C5 1 2 7 2 13 L2 28 L6 25 L9 29 L12 25 L15 29 L18 25 L22 28 L22 13 C22 7 19 1 12 1 Z" fill="url(#hgGhost)"/>
      <ellipse cx="8.5" cy="12" rx="1.8" ry="2.6" fill="#1b1030"/>
      <ellipse cx="15.5" cy="12" rx="1.8" ry="2.6" fill="#1b1030"/>
      <ellipse cx="12" cy="19" rx="2" ry="2.8" fill="#1b1030"/>
    </svg>`;
  }

  // ---------------------------------------------------------------- MOARTEA

  function reaperSvg() {
    return `<svg viewBox="0 0 70 96" width="70" height="96" aria-hidden="true">
      <defs>
        <linearGradient id="hgRobe" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#2a2238"/>
          <stop offset="0.35" stop-color="#0d0a14"/>
          <stop offset="1" stop-color="#050308"/>
        </linearGradient>
        <radialGradient id="hgEye" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="#ffe0e0"/>
          <stop offset="0.4" stop-color="#ff3030"/>
          <stop offset="1" stop-color="#ff0000" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <!-- roba zdrențuită -->
      <path d="M36 2 C24 2 15 12 15 26 C15 34 13 44 12 56 C11 68 9 80 6 92 L13 87 L18 94 L25 86 L31 95 L37 87 L44 94 L50 86 L57 92 C56 78 58 62 58 46 C58 34 56 24 54 16 C50 7 44 2 36 2 Z" fill="url(#hgRobe)"/>
      <path d="M24 40 C26 60 24 76 20 90 M40 42 C42 62 42 76 44 92" stroke="#1f1829" stroke-width="1.2" fill="none"/>
      <!-- gluga și fața (craniu) -->
      <path d="M17 26 C17 14 26 7 36 8 C30 12 27 20 28 30 C25 33 20 32 17 26 Z" fill="#000"/>
      <ellipse cx="23.5" cy="24" rx="6" ry="7.5" fill="#d8d0c0"/>
      <ellipse cx="21.5" cy="22" rx="2" ry="2.4" fill="#0b0608"/>
      <ellipse cx="26" cy="22.5" rx="1.8" ry="2.2" fill="#0b0608"/>
      <circle cx="21.5" cy="22" r="2.6" fill="url(#hgEye)"/>
      <circle cx="26" cy="22.5" r="2.4" fill="url(#hgEye)"/>
      <path d="M20 28.5 L27 28.5 M21.5 27.6 L21.5 29.6 M23.5 27.6 L23.5 29.8 M25.5 27.6 L25.5 29.6" stroke="#2b2420" stroke-width="0.6"/>
      <!-- mâneca și mâna osoasă care ține coasa -->
      <path d="M40 36 C34 40 26 44 18 49 L21 54 C29 51 37 47 44 44 Z" fill="#120d1a"/>
      <path d="M18 48 C15 48 13 50 13.5 52 C14 54 17 55 19 54 L21 52 Z" fill="#d8d0c0"/>
      <path d="M14 50 L11.5 49 M14 52 L11 52.5 M15 54 L13 56" stroke="#d8d0c0" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`;
  }

  function scytheSvg() {
    // mânerul trece prin (44,50) — acolo e prinsă în mână
    return `<svg viewBox="0 0 70 96" width="70" height="96" aria-hidden="true">
      <defs>
        <linearGradient id="hgBlade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#f4f7fb"/>
          <stop offset="0.5" stop-color="#9aa3b2"/>
          <stop offset="1" stop-color="#4a5260"/>
        </linearGradient>
      </defs>
      <path d="M48 94 L40 6" stroke="#4a3120" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M48 94 L40 6" stroke="#7a5638" stroke-width="1" stroke-linecap="round"/>
      <path d="M41 7 C29 -1 9 3 1 21 C13 12 26 11 40 15 Z" fill="url(#hgBlade)" stroke="#2c323c" stroke-width="0.6"/>
      <path d="M38 9 C27 5 14 8 6 17" stroke="#ffffff" stroke-width="0.8" fill="none" opacity="0.8"/>
    </svg>`;
  }

  // ---------------------------------------------------------------- CORPUL

  function grad(id, a, b, c) {
    return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${a}"/><stop offset="0.45" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
  }

  function torsoSvg(o, p) {
    const extra = o.style === 'hoodie'
      ? `<path d="M10 7.5 C14 13 22 13 26 7.5" stroke="${o.topLight}" stroke-width="2.2" fill="none"/>
         <path d="M15.5 11 L15 22 M20.5 11 L21 22" stroke="#dcdcdc" stroke-width="0.8"/>
         <circle cx="15" cy="22.5" r="0.9" fill="#dcdcdc"/><circle cx="21" cy="22.5" r="0.9" fill="#dcdcdc"/>
         <path d="M9 37 L27 37 L29 47 L7 47 Z" fill="rgba(0,0,0,0.22)"/>
         <path d="M18 13 L18 52" stroke="rgba(0,0,0,0.25)" stroke-width="0.6"/>`
      : `<path d="M12.5 7 L18 16 L23.5 7 Z" fill="${o.skin}"/>
         <path d="M12.5 7 L18 16 L23.5 7" stroke="${o.topLight}" stroke-width="0.9" fill="none"/>
         <path d="M8 20 C12 22 24 22 28 20" stroke="rgba(0,0,0,0.18)" stroke-width="0.8" fill="none"/>
         <rect x="3.5" y="47" width="29" height="3.2" rx="1" fill="#24151e"/>
         <rect x="16" y="46.8" width="4" height="3.6" rx="0.6" fill="#c9a96a"/>`;
    return `<svg viewBox="0 0 36 54" width="36" height="54" aria-hidden="true">
      <defs>${grad(p + 't', o.topLight, o.top, '#0d0d12')}</defs>
      <path d="M5 8 C10 4.5 26 4.5 31 8 L35 14 C35.5 28 33 42 31.5 53.5 L4.5 53.5 C3 42 0.5 28 1 14 Z" fill="url(#${p}t)"/>
      <path d="M5 8 C3 10 1.5 12 1 14" stroke="rgba(255,255,255,0.12)" stroke-width="1" fill="none"/>
      ${extra}
    </svg>`;
  }

  function armSvg(o, p) {
    return `<svg viewBox="0 0 12 52" width="12" height="52" aria-hidden="true">
      <defs>${grad(p + 'a', o.topLight, o.top, '#0d0d12')}</defs>
      <path d="M1 3.5 C1 0.5 11 0.5 11 3.5 L10 40 C10 41.8 2 41.8 2 40 Z" fill="url(#${p}a)"/>
      <path d="M3 22 Q6 24.5 9 22" stroke="rgba(0,0,0,0.3)" stroke-width="0.7" fill="none"/>
      <path d="M2 38.5 L10 38.5" stroke="rgba(0,0,0,0.35)" stroke-width="1.2"/>
      <path d="M2.6 40.5 C1.4 44 2 49 6 51 C10 49 10.6 44 9.4 40.5 Z" fill="${o.skin}"/>
      <path d="M9.2 42.5 C11 44 11.2 46.5 9.6 47.6" stroke="${o.skinDark}" stroke-width="0.9" fill="none"/>
      <path d="M4 48.5 L4.4 50.5 M6 49.5 L6 51.4 M8 48.5 L7.8 50.4" stroke="${o.skinDark}" stroke-width="0.5"/>
    </svg>`;
  }

  function legSvg(o, p) {
    return `<svg viewBox="0 0 14 62" width="14" height="62" aria-hidden="true">
      <defs>${grad(p + 'l', o.pantsLight, o.pants, '#0b0e16')}</defs>
      <path d="M0.8 0 L13.2 0 L12.2 51 L2.4 51 Z" fill="url(#${p}l)"/>
      <path d="M4 26 Q7 28 10.5 26" stroke="rgba(0,0,0,0.3)" stroke-width="0.7" fill="none"/>
      <path d="M11.3 2 L10.8 50" stroke="rgba(255,255,255,0.14)" stroke-width="0.6"/>
      <path d="M1.8 49.5 L12.8 49.5 L13 56 C13.2 60.5 9.5 62 7.2 62 C4.4 62 1.4 60.5 1.6 56 Z" fill="${o.shoe}"/>
      <path d="M1.8 57.5 C4 60.8 10.5 60.8 13 57.5" stroke="${o.shoeDark}" stroke-width="1" fill="none"/>
      <path d="M5 52 L9.5 52 M5 54 L9.5 54" stroke="${o.shoeDark}" stroke-width="0.6"/>
    </svg>`;
  }

  // ---- rochia (corset, mâneci evazate, fusta lungă în două jumătăți) ----
  function bodiceSvg(o, p) {
    // corset + fusta lungă, o singură piesă (viewBox 52x98, corsetul la mijloc)
    return `<svg viewBox="0 0 52 98" width="52" height="98" aria-hidden="true">
      <defs>
        ${grad(p + 't', o.topLight, o.top, o.dark)}
        <linearGradient id="${p}s" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="${o.dark}"/><stop offset="0.3" stop-color="${o.top}"/>
          <stop offset="0.55" stop-color="${o.topLight}"/><stop offset="0.8" stop-color="${o.top}"/><stop offset="1" stop-color="${o.dark}"/>
        </linearGradient>
      </defs>
      <!-- fusta: largă, cu falduri, până aproape de pământ -->
      <path d="M13 48 L39 48 C42 62 46 78 51 93 C40 97.5 12 97.5 1 93 C6 78 10 62 13 48 Z" fill="url(#${p}s)"/>
      <path d="M22 50 L30 50 L33.5 96 C29 96.6 23 96.6 18.5 96 Z" fill="${o.cream}"/>
      <path d="M22 50 L18.5 96 M30 50 L33.5 96" stroke="${o.gold}" stroke-width="1"/>
      <path d="M26 56 l1.3 2.2 l-1.3 2.2 l-1.3 -2.2 Z M26 70 l1.3 2.2 l-1.3 2.2 l-1.3 -2.2 Z M26 84 l1.3 2.2 l-1.3 2.2 l-1.3 -2.2 Z" fill="${o.gold}"/>
      <path d="M16 52 C13 66 9 80 6 94 M36 52 C39 66 43 80 46 94" stroke="rgba(0,0,0,0.3)" stroke-width="0.9" fill="none"/>
      <path d="M19 52 C17.5 66 15.5 80 13 95 M33 52 C34.5 66 36.5 80 39 95" stroke="rgba(255,255,255,0.1)" stroke-width="0.8" fill="none"/>
      <path d="M1 93 C12 97.5 40 97.5 51 93" stroke="${o.gold}" stroke-width="2" fill="none"/>
      <!-- gâtul și corsetul -->
      <path d="M13 8 C18 4.5 34 4.5 39 8 L42 14 C41 28 39.5 40 39 51 L13 51 C12.5 40 11 28 10 14 Z" fill="url(#${p}t)"/>
      <path d="M18 7.2 L18 15 L34 15 L34 7.2 C30 6 22 6 18 7.2 Z" fill="${o.skin}"/>
      <path d="M18 7.2 L18 15 L34 15 L34 7.2" stroke="${o.gold}" stroke-width="1.4" fill="none"/>
      <path d="M23 17 L29 21 M29 17 L23 21 M23 22 L29 26 M29 22 L23 26 M23 27 L29 31 M29 27 L23 31 M23 32 L29 36 M29 32 L23 36 M23 37 L29 41 M29 37 L23 41"
        stroke="${o.gold}" stroke-width="0.8"/>
      <path d="M22.4 16 L23.4 43 M29.6 16 L28.6 43" stroke="${o.goldDark}" stroke-width="0.7"/>
      <!-- cingătoare aurie -->
      <path d="M12.6 45 C21 48 31 48 39.4 45 L39.2 48.6 C31 51.6 21 51.6 12.8 48.6 Z" fill="${o.gold}"/>
      <circle cx="26" cy="48.4" r="2" fill="${o.goldDark}" stroke="${o.gold}" stroke-width="0.6"/>
      <path d="M26 50.5 L26 60" stroke="${o.gold}" stroke-width="0.8"/>
      <circle cx="26" cy="61" r="1.4" fill="${o.gold}"/>
    </svg>`;
  }

  function stockingLegSvg(o, p) {
    // picior subțire cu ciorap închis și pantof medieval ascuțit (se vede sub tiv)
    return `<svg viewBox="0 0 14 62" width="14" height="62" aria-hidden="true">
      <defs>${grad(p + 'l', '#5a4a52', '#3a2c34', '#1a1218')}</defs>
      <path d="M2.5 0 L11.5 0 L10.4 52 L4 52 Z" fill="url(#${p}l)"/>
      <path d="M3.6 51 L10.8 51 L11.2 56 C11.4 59 9.4 61 7 62 C4.8 61 2.8 59 3.2 56 Z" fill="${o.shoe}"/>
      <path d="M3.8 53 L10.6 53" stroke="${o.gold}" stroke-width="0.9"/>
      <path d="M5 58.5 C6.2 60 7.8 60 9 58.5" stroke="${o.shoeDark}" stroke-width="0.6" fill="none"/>
    </svg>`;
  }

  function sleeveSvg(o, p) {
    // mânecă lungă, strâmtă sus și foarte largă la încheietură, cu tiv auriu
    return `<svg viewBox="0 0 16 52" width="16" height="52" aria-hidden="true">
      <defs>${grad(p + 'a', o.topLight, o.top, o.dark)}</defs>
      <path d="M3 3.5 C3 0.5 13 0.5 13 3.5 L12.6 26 C14.5 32 16 38 15.8 44 C11 46 5 46 0.2 44 C0 38 1.5 32 3.4 26 Z" fill="url(#${p}a)"/>
      <path d="M0.2 44 C5 46 11 46 15.8 44" stroke="${o.gold}" stroke-width="1.6" fill="none"/>
      <path d="M3.4 26 C6 27.5 10 27.5 12.6 26" stroke="${o.gold}" stroke-width="0.9" fill="none"/>
      <path d="M5 30 C4.5 35 4 39 3.5 43 M11 30 C11.5 35 12 39 12.5 43" stroke="rgba(0,0,0,0.25)" stroke-width="0.6" fill="none"/>
      <path d="M5.2 43.5 C4.4 46.5 5 50 8 51.5 C11 50 11.6 46.5 10.8 43.5 Z" fill="${o.skin}"/>
      <path d="M10.6 45 C12 46.5 12 48.5 10.8 49.4" stroke="${o.skinDark}" stroke-width="0.8" fill="none"/>
    </svg>`;
  }

  // ---- costumul de cavaler ----
  function tunicSvg(o, p) {
    // tunica lungă până la jumătatea coapsei, cu centură și sabie (viewBox 48x74)
    return `<svg viewBox="0 0 48 74" width="48" height="74" aria-hidden="true">
      <defs>
        ${grad(p + 't', o.topLight, o.top, o.dark)}
        <linearGradient id="${p}sw" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#2a1a10"/><stop offset="0.5" stop-color="#5a3a22"/><stop offset="1" stop-color="#2a1a10"/>
        </linearGradient>
      </defs>
      <!-- tunica -->
      <path d="M11 8 C16 4.5 32 4.5 37 8 L41 14 C41 28 40 40 40.5 48 C41.5 58 43 66 44 72 C34 74.5 14 74.5 4 72 C5 66 6.5 58 7.5 48 C8 40 7 28 7 14 Z" fill="url(#${p}t)"/>
      <path d="M16 7 C20 11 28 11 32 7" stroke="${o.gold}" stroke-width="1.6" fill="none"/>
      <path d="M24 10 L24 44" stroke="${o.gold}" stroke-width="1"/>
      <path d="M22 12 L26 12 M22 18 L26 18 M22 24 L26 24 M22 30 L26 30 M22 36 L26 36" stroke="${o.goldDark}" stroke-width="1.2"/>
      <!-- floarea de crin pe piept -->
      <path d="M31 18 C31 15 32.5 14 33 13 C33.5 14 35 15 35 18 C35 19.5 34 20.5 33 21 C32 20.5 31 19.5 31 18 Z M29.5 19 C30.5 18.5 31.5 19.5 32 21 M36.5 19 C35.5 18.5 34.5 19.5 34 21 M31 22 L35 22" fill="${o.gold}" stroke="${o.gold}" stroke-width="0.6"/>
      <!-- tivul auriu jos -->
      <path d="M4 72 C14 74.5 34 74.5 44 72" stroke="${o.gold}" stroke-width="2" fill="none"/>
      <path d="M16 50 C15 58 14 64 13 72 M32 50 C33 58 34 64 35 72" stroke="rgba(0,0,0,0.25)" stroke-width="0.8" fill="none"/>
      <!-- centura de piele cu cataramă -->
      <path d="M7.4 45 C18 48 30 48 40.6 45 L40.7 49.2 C30 52 18 52 7.3 49.2 Z" fill="${o.leather}"/>
      <rect x="21" y="45.6" width="6" height="5.2" rx="1" fill="none" stroke="${o.gold}" stroke-width="1.2"/>
      <!-- sabia în teacă, la șoldul stâng -->
      <path d="M9 47 L2.5 72" stroke="url(#${p}sw)" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M2.8 71 L2 73.5" stroke="${o.gold}" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M6.5 45 L13 47.5" stroke="${o.gold}" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M9.8 44.6 L10.8 40.5" stroke="${o.leather}" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="11" cy="40" r="1.3" fill="${o.gold}"/>
      <path d="M11 8 C9 10 7.5 12 7 14" stroke="rgba(255,255,255,0.15)" stroke-width="1" fill="none"/>
    </svg>`;
  }

  function knightArmSvg(o, p) {
    // mânecă bufantă la umăr, strânsă pe antebraț, manșetă aurie
    return `<svg viewBox="0 0 14 52" width="14" height="52" aria-hidden="true">
      <defs>${grad(p + 'a', o.topLight, o.top, o.dark)}</defs>
      <path d="M1 6 C0 1 14 1 13 6 C14 12 12.5 17 11.5 19 L10.6 39 C10.6 40.8 3.4 40.8 3.4 39 L2.5 19 C1.5 17 0 12 1 6 Z" fill="url(#${p}a)"/>
      <path d="M2.5 19 C5.5 20.5 8.5 20.5 11.5 19" stroke="${o.gold}" stroke-width="1" fill="none"/>
      <path d="M4 6 C4 10 5 14 5.5 18 M10 6 C10 10 9 14 8.5 18" stroke="rgba(0,0,0,0.25)" stroke-width="0.7" fill="none"/>
      <path d="M3 37 L11 37 L11.2 41 L2.8 41 Z" fill="${o.gold}"/>
      <path d="M3.6 41 C2.6 44 3 49 7 50.8 C11 49 11.4 44 10.4 41 Z" fill="${o.skin}"/>
      <path d="M10.2 42.6 C11.8 44 12 46.4 10.6 47.4" stroke="${o.skinDark}" stroke-width="0.9" fill="none"/>
    </svg>`;
  }

  function knightLegSvg(o, p) {
    // ciorapi și cizme înalte de piele, cu manșetă răsfrântă
    return `<svg viewBox="0 0 14 62" width="14" height="62" aria-hidden="true">
      <defs>
        ${grad(p + 'l', o.hoseLight, o.hose, '#1e100c')}
        ${grad(p + 'b', o.bootLight, o.boot, o.bootDark)}
      </defs>
      <path d="M1.4 0 L12.6 0 L12 32 L2.2 32 Z" fill="url(#${p}l)"/>
      <path d="M1.6 30 L12.6 30 L12.2 52 C12.4 58 11 61.5 7 62 C3 61.5 1.6 58 1.8 52 Z" fill="url(#${p}b)"/>
      <path d="M1 29 L13 29 L12.6 34.5 L1.4 34.5 Z" fill="${o.bootLight}"/>
      <path d="M1.4 34.5 L12.6 34.5" stroke="${o.bootDark}" stroke-width="0.8"/>
      <path d="M3 44 Q7 45.5 11 44" stroke="${o.bootDark}" stroke-width="0.6" fill="none"/>
      <path d="M2 57.5 C4.5 60.5 9.5 60.5 12 57.5" stroke="${o.bootDark}" stroke-width="1" fill="none"/>
    </svg>`;
  }

  function outfitFor(name) {
    const n = String(name || '').trim().toLowerCase();
    if (n.startsWith('andrei')) return OUTFITS.andrei;
    if (n.startsWith('georgiana')) return OUTFITS.georgiana;
    return OUTFITS.other;
  }

  function headSize(src) {
    // capul lui Andrei e mai lat, al Georgianei mai înalt (după poze)
    // pozele sunt decupate pe conturul capului; chin = unde e bărbia (fracție din înălțime)
    // cx = unde e bărbia pe orizontală (la Andrei căciula iese în dreapta)
    return /andrei|head2/.test(src) ? { w: 43, h: 50, chin: 0.99, cx: 0.461 } : { w: 52, h: 54, chin: 0.875, cx: 0.495 };
  }

  // Un corp: un element de mărime 0 poziționat la gât; părțile sunt copii lui.
  function buildBody(person) {
    const o = outfitFor(person.name);
    const p = 'hgb' + (++uid);
    const body = el('div', 'hg-body');
    const part = (name, left, top, w, h, svg) => {
      const wrap = el('div', `hg-part hg-${name}`);
      wrap.dataset.part = name;
      wrap.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
      wrap.innerHTML = svg;
      const limb = wrap.firstElementChild;
      limb.classList.add('hg-limb');
      wrap._home = { left, top };
      body.appendChild(wrap);
      return wrap;
    };
    if (o.style === 'knight') {
      part('leg-l', -13, 46, 14, 62, knightLegSvg(o, p + 'L'));
      part('leg-r', -1, 46, 14, 62, knightLegSvg(o, p + 'R'));
      part('torso', -24, -3, 48, 74, tunicSvg(o, p));
      part('arm-l', -23, 3, 14, 52, knightArmSvg(o, p + 'A'));
      part('arm-r', 9, 3, 14, 52, knightArmSvg(o, p + 'B'));
    } else if (o.style === 'dress') {
      body.classList.add('hg-dress');
      part('leg-l', -11, 46, 14, 62, stockingLegSvg(o, p + 'L'));
      part('leg-r', -3, 46, 14, 62, stockingLegSvg(o, p + 'R'));
      part('torso', -26, -3, 52, 98, bodiceSvg(o, p));
      part('arm-l', -24, 3, 16, 52, sleeveSvg(o, p + 'A'));
      part('arm-r', 8, 3, 16, 52, sleeveSvg(o, p + 'B'));
    } else {
      part('leg-l', -13.5, 46, 14, 62, legSvg(o, p + 'L'));
      part('leg-r', -0.5, 46, 14, 62, legSvg(o, p + 'R'));
      part('torso', -18, -3, 36, 54, torsoSvg(o, p));
      part('arm-l', -22, 3, 12, 52, armSvg(o, p + 'A'));
      part('arm-r', 10, 3, 12, 52, armSvg(o, p + 'B'));
    }
    const hs = headSize(person.head);
    // gâtul: pornește de sub bărbie și intră sub guler (stă în spatele torsului)
    const CHIN_Y = o.style === 'knight' ? -1 : -5; // gulerul tunicii e mai jos decât al rochiei
    const neck = el('div', 'hg-neck', `<svg viewBox="0 0 12 17" width="14" height="13" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${p}n" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${o.skinDark}"/><stop offset="0.45" stop-color="${o.skin}"/><stop offset="1" stop-color="${o.skin}"/>
      </linearGradient></defs>
      <path d="M1.5 0 L10.5 0 C10 5 10.2 9 11.5 17 L0.5 17 C1.8 9 2 5 1.5 0 Z" fill="url(#${p}n)"/>
      <path d="M2.2 1 C2.6 6 2.4 10 1.6 16 M9.8 1 C9.4 6 9.6 10 10.4 16" stroke="rgba(60,25,15,0.25)" stroke-width="0.8" fill="none"/>
    </svg>`);
    neck.style.cssText = `left:-7px;top:${CHIN_Y - 4}px`;
    body.insertBefore(neck, body.querySelector('.hg-torso'));
    const head = el('div', 'hg-head');
    head.style.cssText = `left:${-hs.w * hs.cx}px;top:${CHIN_Y - hs.h * hs.chin}px;width:${hs.w}px;height:${hs.h}px`;
    const img = new Image();
    img.src = person.head;
    img.alt = '';
    img.decoding = 'async';
    head.appendChild(img);
    body.appendChild(head);
    body._parts = {};
    body.querySelectorAll('.hg-part').forEach((x) => { body._parts[x.dataset.part] = x; });
    body._head = head;
    return body;
  }

  // ---------------------------------------------------------------- SCENA

  const Scene = {
    root: null,
    stage: null,
    queue: Promise.resolve(),
    cuts: 0,
    people: null,
    ended: false,
    gen: 0, // crește la fiecare reset: animațiile vechi se opresc singure

    mount(container) {
      if (!container || this.root) return;
      this.root = container;
      container.classList.add('hg-scene');
      container.innerHTML = '';
      const stage = el('div', 'hg-stage');
      this.stage = stage;
      container.appendChild(stage);

      stage.appendChild(el('div', 'hg-layer hg-sky', skySvg()));
      for (let i = 0; i < 12; i++) {
        const t = el('span', 'hg-twinkle');
        t.style.left = `${rand(4, 316)}px`;
        t.style.top = `${rand(4, 130)}px`;
        t.style.animationDuration = `${rand(2, 5).toFixed(2)}s`;
        t.style.animationDelay = `${(-rand(0, 5)).toFixed(2)}s`;
        stage.appendChild(t);
      }
      for (let i = 0; i < 2; i++) {
        const s = el('span', 'hg-shooting');
        this.aimShooting(s);
        s.style.animationDelay = `${(2 + i * 6 + rand(0, 3)).toFixed(1)}s`;
        s.addEventListener('animationiteration', () => this.aimShooting(s));
        stage.appendChild(s);
      }
      const moon = el('div', 'hg-moon', moonSvg());
      stage.appendChild(moon);
      const c1 = el('div', 'hg-cloud hg-cloud-1', cloudSvg(130, 0.8));
      const c2 = el('div', 'hg-cloud hg-cloud-2', cloudSvg(90, 0.6));
      stage.appendChild(c1);
      stage.appendChild(c2);
      for (let i = 0; i < 3; i++) {
        const b = el('div', `hg-bat hg-bat-${i + 1}`, batSvg());
        stage.appendChild(b);
      }
      stage.appendChild(el('div', 'hg-layer hg-house', houseSvg()));
      // ferestrele care pâlpâie și fantoma din fereastră
      [[36, 150, 12, 15], [74, 150, 12, 15], [99, 124, 9, 12], [62, 108, 9, 9]].forEach(([x, y, w, h], i) => {
        const win = el('span', 'hg-window');
        win.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;animation-delay:${(-i * 1.3).toFixed(1)}s;animation-duration:${(3 + i * 0.7).toFixed(1)}s`;
        stage.appendChild(win);
      });
      const ghost = el('div', 'hg-window-ghost', ghostSvg());
      stage.appendChild(ghost);
      stage.appendChild(el('div', 'hg-layer hg-gallows', gallowsSvg()));
      const eye = el('span', 'hg-crow-eye');
      stage.appendChild(eye);

      this.hang = el('div', 'hg-hang');
      stage.appendChild(this.hang);
      this.fallen = el('div', 'hg-fallen');
      stage.appendChild(this.fallen);
      this.actors = el('div', 'hg-actors');
      stage.appendChild(this.actors);

      this.reaper = el('div', 'hg-reaper', reaperSvg());
      this.scythe = el('div', 'hg-scythe', scytheSvg());
      this.reaper.appendChild(this.scythe);
      stage.appendChild(this.reaper);

      stage.appendChild(el('div', 'hg-fog hg-fog-1'));
      stage.appendChild(el('div', 'hg-fog hg-fog-2'));
      this.fx = el('div', 'hg-fx');
      stage.appendChild(this.fx);
      this.flash = el('div', 'hg-flash');
      stage.appendChild(this.flash);

      const fit = () => {
        const w = container.clientWidth || W;
        container.style.setProperty('--hg-s', (w / W).toFixed(4));
      };
      fit();
      if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(container);
      else window.addEventListener('resize', fit);
    },

    aimShooting(s) {
      const angle = rand(20, 160);
      s.style.setProperty('--hg-angle', `${angle.toFixed(0)}deg`);
      s.style.top = `${rand(5, 70).toFixed(0)}px`;
      s.style.left = `${(angle < 90 ? rand(0, 150) : rand(170, 320)).toFixed(0)}px`;
      s.style.animationDuration = `${rand(7, 14).toFixed(1)}s`;
    },

    samePeople(a, b) {
      return a && b && a.hanged.head === b.hanged.head && a.rescuer.head === b.rescuer.head &&
        a.hanged.name === b.hanged.name && a.rescuer.name === b.rescuer.name;
    },

    // Un joc nou: corpul întreg, frânghia, nimic pe jos
    reset(people, cuts) {
      if (!this.stage) return;
      this.gen++;
      this.people = people;
      this.ended = false;
      this.queue = Promise.resolve();
      this.hang.getAnimations && this.hang.getAnimations().forEach((a) => a.cancel());
      this.hang.innerHTML = '';
      this.hang.style.transform = '';
      this.fallen.innerHTML = '';
      this.actors.innerHTML = '';
      this.fx.innerHTML = '';
      [this.reaper, this.scythe, this.stage].forEach((n) => n.getAnimations && n.getAnimations().forEach((a) => a.cancel()));
      if (this.float) { this.float.cancel(); this.float = null; }
      this.reaper.style.opacity = '0';

      this.ropeLow = el('div', 'hg-rope-low', ropeSvg(NECK.y - ROPE_CUT_Y + 4));
      this.ropeLow.style.cssText = `left:${PIVOT.x - 1.3}px;top:${ROPE_CUT_Y}px`;
      this.hang.appendChild(this.ropeLow);
      this.body = buildBody(people.hanged);
      this.body.style.left = `${NECK.x}px`;
      this.body.style.top = `${NECK.y}px`;
      this.body.classList.add('hg-hanging');
      this.hang.appendChild(this.body);
      this.noose = el('div', 'hg-noose');
      this.noose.style.cssText = `left:${NECK.x - 8}px;top:${NECK.y + 1}px`;
      this.hang.appendChild(this.noose);
      this.cuts = 0;
      this.startSway();
      this.setCutsInstant(cuts || 0);
    },

    startSway() {
      if (!canAnimate() || !this.hang) return;
      if (this.sway) this.sway.cancel();
      this.sway = this.hang.animate(
        [{ transform: 'rotate(-2.6deg)' }, { transform: 'rotate(2.6deg)' }],
        { duration: 2600, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' }
      );
    },

    async stopSway() {
      if (!this.sway) return;
      const m = getComputedStyle(this.hang).transform;
      let deg = 0;
      if (m && m !== 'none') {
        const v = m.match(/matrix\(([^)]+)\)/);
        if (v) {
          const [a, b] = v[1].split(',').map(Number);
          deg = (Math.atan2(b, a) * 180) / Math.PI;
        }
      }
      this.sway.cancel();
      this.sway = null;
      await anim(this.hang, [{ transform: `rotate(${deg}deg)` }, { transform: 'rotate(0deg)' }], { duration: 320, easing: 'ease-out', fill: 'none' });
    },

    // Poziția unei părți în coordonatele scenei (cu legănatul oprit)
    partBox(part) {
      const bodyLeft = parseFloat(this.body.style.left);
      const bodyTop = parseFloat(this.body.style.top);
      const w = parseFloat(part.style.width);
      const h = parseFloat(part.style.height);
      const x = bodyLeft + part._home.left;
      const y = bodyTop + part._home.top;
      return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
    },

    // Mută o parte tăiată pe pământ (instant sau cu animație de cădere)
    dropPart(name, animate) {
      const part = this.body && this.body._parts[name];
      if (!part || part._fallen) return Promise.resolve();
      const box = this.partBox(part);
      part._fallen = true;
      this.fallen.appendChild(part);
      part.style.left = `${box.x}px`;
      part.style.top = `${box.y}px`;
      const lying = name === 'torso' ? rand(70, 100) : rand(75, 105) * (Math.random() < 0.5 ? -1 : 1);
      const dx = rand(-34, 34) + (name.endsWith('-l') ? -10 : name.endsWith('-r') ? 10 : 0);
      // după rotire, partea stă culcată: îi aducem mijlocul la nivelul pământului
      const thick = Math.min(box.w, box.h);
      const dy = GROUND - thick / 2 - 2 - box.cy;
      part._rest = { dx, dy, rot: lying };
      const end = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${lying.toFixed(1)}deg)`;
      // poziția finală e pusă direct pe element; animația doar o parcurge și apoi dispare
      part.style.transform = end;
      if (!animate || !canAnimate()) return Promise.resolve();
      return anim(part, [
        { transform: 'translate(0,0) rotate(0deg)', offset: 0 },
        { transform: `translate(${(dx * 0.25).toFixed(1)}px, -10px) rotate(${(lying * 0.15).toFixed(1)}deg)`, offset: 0.18, easing: 'ease-in' },
        { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${lying.toFixed(1)}deg)`, offset: 0.78, easing: 'ease-out' },
        { transform: `translate(${(dx + 3).toFixed(1)}px, ${(dy - 6).toFixed(1)}px) rotate(${(lying * 1.04).toFixed(1)}deg)`, offset: 0.88, easing: 'ease-in' },
        { transform: end, offset: 1 },
      ], { duration: 900, fill: 'none' });
    },

    setCutsInstant(n) {
      const k = Math.min(n, CUT_ORDER.length);
      for (let i = 0; i < k; i++) this.dropPart(CUT_ORDER[i], false);
      this.cuts = n;
      if (n > CUT_ORDER.length) this.dropHeadInstant();
    },

    dropHeadInstant() {
      if (this.sway) { this.sway.cancel(); this.sway = null; }
      this.hang.style.transformOrigin = `${NECK.x}px ${NECK.y - 20}px`;
      this.hang.style.transform = `translate(6px, ${GROUND - NECK.y - 8}px) rotate(28deg)`;
      this.ropeLow.style.opacity = '0';
      this.noose.style.opacity = '0';
      this.ended = true;
    },

    enqueue(fn) {
      const g = this.gen;
      this.queue = this.queue.then(() => (g === this.gen ? fn() : null)).catch(() => {});
      return this.queue;
    },

    // Greșelile au crescut la n: Moartea vine și taie câte o parte, pe rând
    setCuts(n) {
      if (!this.stage) return;
      while (this.cuts < n) {
        const which = this.cuts;
        this.cuts++;
        this.enqueue(() => (which < CUT_ORDER.length ? this.reaperCut(CUT_ORDER[which]) : this.reaperCutRope()));
      }
    },

    async reaperArrive(tx, ty) {
      sunet('moartea');
      const r = this.reaper;
      // mâna cu coasa ajunge în dreapta țintei
      r.style.left = `${tx + 18}px`;
      r.style.top = `${ty - 55}px`;
      r.style.opacity = '1';
      this.scythe.getAnimations && this.scythe.getAnimations().forEach((a) => a.cancel());
      await anim(r, [
        { transform: 'translate(110px, -30px) scale(0.85)', opacity: 0 },
        { transform: 'translate(20px, -6px) scale(1)', opacity: 1, offset: 0.7 },
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      ], { duration: 650, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
      this.float = r.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(0,-4px)' }], { duration: 700, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
    },

    async reaperSwing(tx, ty) {
      sunet('coasa', 0.16);
      await anim(this.scythe, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(28deg)' }], { duration: 260, easing: 'ease-out' });
      await anim(this.scythe, [{ transform: 'rotate(28deg)' }, { transform: 'rotate(-78deg)' }], { duration: 170, easing: 'cubic-bezier(0.6, 0, 1, 1)' });
      this.slash(tx, ty);
    },

    async reaperLeave() {
      if (this.float) { this.float.cancel(); this.float = null; }
      anim(this.scythe, [{ transform: 'rotate(-78deg)' }, { transform: 'rotate(0deg)' }], { duration: 400, easing: 'ease-in-out' });
      await anim(this.reaper, [
        { transform: 'translate(0,0)', opacity: 1 },
        { transform: 'translate(90px, -40px) scale(0.85)', opacity: 0 },
      ], { duration: 700, delay: 250, easing: 'ease-in' });
      this.reaper.style.opacity = '0';
    },

    slash(x, y) {
      sunet('taietura');
      const s = el('div', 'hg-slash');
      s.style.left = `${x - 26}px`;
      s.style.top = `${y - 26}px`;
      s.innerHTML = `<svg viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
        <path d="M46 6 C30 14 18 28 6 46" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/>
        <path d="M46 6 C30 14 18 28 6 46" stroke="#b28cff" stroke-width="8" stroke-linecap="round" fill="none" opacity="0.35"/></svg>`;
      this.fx.appendChild(s);
      anim(s, [
        { transform: 'scale(0.4) rotate(-10deg)', opacity: 0 },
        { transform: 'scale(1.1) rotate(0deg)', opacity: 1, offset: 0.25 },
        { transform: 'scale(1.25) rotate(4deg)', opacity: 0 },
      ], { duration: 420, easing: 'ease-out' }).then(() => s.remove());
      // fum mov unde a tăiat
      for (let i = 0; i < 7; i++) {
        const p = el('span', 'hg-smoke');
        p.style.left = `${x - 4}px`;
        p.style.top = `${y - 4}px`;
        this.fx.appendChild(p);
        const a = rand(0, Math.PI * 2);
        const d = rand(8, 20);
        anim(p, [
          { transform: 'translate(0,0) scale(0.5)', opacity: 0.85 },
          { transform: `translate(${(Math.cos(a) * d).toFixed(1)}px, ${(Math.sin(a) * d - 10).toFixed(1)}px) scale(1.6)`, opacity: 0 },
        ], { duration: rand(500, 800), easing: 'ease-out' }).then(() => p.remove());
      }
      anim(this.flash, [{ opacity: 0.55 }, { opacity: 0 }], { duration: 350, easing: 'ease-out', fill: 'none' });
      anim(this.stage, [
        { transform: 'translate(0,0)' }, { transform: 'translate(-3px,1px)' }, { transform: 'translate(3px,-1px)' },
        { transform: 'translate(-2px,0)' }, { transform: 'translate(0,0)' },
      ], { duration: 260, fill: 'none' });
    },

    async reaperCut(name) {
      const part = this.body && this.body._parts[name];
      if (!part || part._fallen) return;
      await this.stopSway();
      const box = this.partBox(part);
      await this.reaperArrive(box.cx, box.cy);
      await this.reaperSwing(box.cx, box.cy);
      const fall = this.dropPart(name, true);
      await sleep(200);
      this.reaperLeave();
      await fall;
      if (!this.ended) this.startSway();
    },

    // A 6-a greșeală: Moartea taie frânghia, iar capul cade
    async reaperCutRope() {
      if (this.ended) return;
      this.ended = true;
      await this.stopSway();
      await this.reaperArrive(PIVOT.x, ROPE_CUT_Y);
      await this.reaperSwing(PIVOT.x, ROPE_CUT_Y);
      this.hang.style.transformOrigin = `${NECK.x}px ${NECK.y - 20}px`;
      const dy = GROUND - NECK.y - 8;
      const fall = anim(this.hang, [
        { transform: 'translate(0,0) rotate(0deg)' },
        { transform: `translate(4px, ${dy}px) rotate(20deg)`, offset: 0.7, easing: 'ease-out' },
        { transform: `translate(5px, ${dy - 8}px) rotate(25deg)`, offset: 0.84, easing: 'ease-in' },
        { transform: `translate(6px, ${dy}px) rotate(28deg)` },
      ], { duration: 900, easing: 'ease-in' });
      anim(this.ropeLow, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: 500 });
      anim(this.noose, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: 500 });
      await sleep(250);
      this.reaperLeave();
      await fall;
      sunet('clopot');
      sunet('suflet', 0.3);
      // sufletul se ridică spre cer
      const soul = el('div', 'hg-soul', ghostSvg());
      soul.style.left = `${NECK.x - 6}px`;
      soul.style.top = `${GROUND - 40}px`;
      this.fx.appendChild(soul);
      await anim(soul, [
        { transform: 'translate(0,0) scale(0.6)', opacity: 0 },
        { transform: 'translate(-6px,-30px) scale(1)', opacity: 0.9, offset: 0.25 },
        { transform: 'translate(8px,-80px) scale(1)', opacity: 0.8, offset: 0.6 },
        { transform: 'translate(-4px,-140px) scale(1.1)', opacity: 0 },
      ], { duration: 3000, easing: 'ease-out' });
      soul.remove();
    },

    // Cuvântul a fost ghicit: vine salvatorul, îl vindecă, taie frânghia și pleacă împreună
    win() {
      this.enqueue(() => this.playRescue());
    },

    lose() {
      // dacă jocul s-a terminat fără animația ultimei tăieturi (ex: reîncărcare), arătăm starea finală
      this.enqueue(async () => {
        if (!this.ended) await this.reaperCutRope();
      });
    },

    sparkle(x, y, n) {
      for (let i = 0; i < (n || 8); i++) {
        const s = el('span', 'hg-spark');
        s.style.left = `${x - 3}px`;
        s.style.top = `${y - 3}px`;
        this.fx.appendChild(s);
        const a = rand(0, Math.PI * 2);
        const d = rand(10, 26);
        anim(s, [
          { transform: 'translate(0,0) scale(1)', opacity: 1 },
          { transform: `translate(${(Math.cos(a) * d).toFixed(1)}px, ${(Math.sin(a) * d).toFixed(1)}px) scale(0.2)`, opacity: 0 },
        ], { duration: rand(450, 750), easing: 'ease-out' }).then(() => s.remove());
      }
    },

    async playRescue() {
      if (this.ended) return;
      this.ended = true;
      const people = this.people;
      await this.stopSway();

      // salvatorul intră mergând din stânga
      const res = buildBody(people.rescuer);
      const standY = GROUND - 46 - 62 + 2;
      res.style.left = `${-40}px`;
      res.style.top = `${standY}px`;
      res.classList.add('hg-walking');
      this.actors.appendChild(res);
      const startX = -40;
      const stopX = 186; // destul loc între ei ca să se țină de mână
      await anim(res, [{ transform: 'translateX(0)' }, { transform: `translateX(${stopX - startX}px)` }], { duration: 2600, easing: 'cubic-bezier(0.25, 0.1, 0.35, 1)' });
      res.classList.remove('hg-walking');
      res.classList.add('hg-idle');

      // părțile tăiate zboară înapoi la locul lor
      const fallenParts = Array.from(this.fallen.querySelectorAll('.hg-part'));
      for (const part of fallenParts) {
        const rest = part._rest || { dx: 0, dy: 0, rot: 0 };
        const fromX = parseFloat(part.style.left) + rest.dx;
        const fromY = parseFloat(part.style.top) + rest.dy;
        part._fallen = false;
        if (part.getAnimations) part.getAnimations().forEach((a) => a.cancel());
        // picioarele stau în spatele corpului (sub rochie), brațele în față
        const ref = part.dataset.part.startsWith('leg') ? this.body.firstChild : this.body._head;
        this.body.insertBefore(part, ref);
        part.style.left = `${part._home.left}px`;
        part.style.top = `${part._home.top}px`;
        part.style.transform = '';
        const box = this.partBox(part);
        const dx = fromX - box.x;
        const dy = fromY - box.y;
        this.sparkle(fromX + box.w / 2, fromY + box.h / 2, 6);
        sunet('magie');
        await anim(part, [
          { transform: `translate(${dx}px, ${dy}px) rotate(${rest.rot}deg)` },
          { transform: `translate(${dx * 0.4}px, ${dy * 0.5 - 14}px) rotate(${rest.rot * 0.3}deg)`, offset: 0.55 },
          { transform: 'translate(0,0) rotate(0deg)' },
        ], { duration: 650, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', fill: 'none' });
        this.sparkle(box.cx, box.cy, 8);
      }

      // ridică brațul și taie frânghia
      const arm = res._parts['arm-r'];
      const armLimb = arm && arm.querySelector('.hg-limb');
      res.classList.remove('hg-idle');
      // se ridică pe vârfuri și întinde brațul spre frânghie
      anim(res, [
        { translate: '0 0' }, { translate: '0 -7px', offset: 0.5 }, { translate: '0 0' },
      ], { duration: 650, easing: 'ease-in-out', fill: 'none' });
      if (armLimb) await anim(armLimb, [{ transform: 'rotate(-7deg) scaleX(-1)' }, { transform: 'rotate(-160deg) scaleX(-1)' }], { duration: 350, easing: 'ease-out' });
      this.sparkle(PIVOT.x, ROPE_CUT_Y, 10);
      sunet('taietura');
      const drop = GROUND - (NECK.y + 46 + 62) + 2;
      await anim(this.hang, [
        { transform: 'translate(0,0)' },
        { transform: `translate(0, ${drop}px)`, offset: 0.75, easing: 'ease-in' },
        { transform: `translate(0, ${drop - 3}px)`, offset: 0.88 },
        { transform: `translate(0, ${drop}px)` },
      ], { duration: 420 });
      this.ropeLow.style.opacity = '0';
      anim(this.noose, [{ opacity: 1 }, { opacity: 0 }], { duration: 400 });
      if (armLimb) anim(armLimb, [{ transform: 'rotate(-160deg) scaleX(-1)' }, { transform: 'rotate(-7deg) scaleX(-1)' }], { duration: 350, easing: 'ease-in-out' }).then(() => armLimb.getAnimations().forEach((a) => a.cancel()));
      this.body.classList.remove('hg-hanging');
      this.body.classList.add('hg-idle');
      res.classList.add('hg-idle');

      // inimioare
      sunet('inima');
      sunet('victorie', 0.5);
      for (let i = 0; i < 5; i++) {
        const h = el('span', 'hg-heart');
        h.textContent = '❤';
        h.style.left = `${(stopX + NECK.x) / 2 - 6 + rand(-14, 14)}px`;
        h.style.top = `${standY - 50}px`;
        this.fx.appendChild(h);
        anim(h, [
          { transform: 'translate(0,0) scale(0.4)', opacity: 0 },
          { transform: `translate(${rand(-10, 10)}px, -20px) scale(1)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${rand(-16, 16)}px, -60px) scale(0.9)`, opacity: 0 },
        ], { duration: 1600, delay: i * 180, easing: 'ease-out' }).then(() => h.remove());
      }
      await sleep(1300);

      // se iau de mână: brațul drept al salvatorului și stângul celui salvat
      const handR = res._parts['arm-r'];
      const handL = this.body._parts['arm-l'];
      const reach = [];
      if (handR) {
        handR.classList.add('hg-holding');
        const limb = handR.querySelector('.hg-limb');
        limb.style.transform = 'rotate(-21deg) scaleX(-1)';
        reach.push(anim(limb, [{ transform: 'rotate(-6deg) scaleX(-1)' }, { transform: 'rotate(-21deg) scaleX(-1)' }], { duration: 450, easing: 'ease-in-out', fill: 'none' }));
      }
      if (handL) {
        handL.classList.add('hg-holding');
        const limb = handL.querySelector('.hg-limb');
        limb.style.transform = 'rotate(21deg)';
        reach.push(anim(limb, [{ transform: 'rotate(6deg)' }, { transform: 'rotate(21deg)' }], { duration: 450, easing: 'ease-in-out', fill: 'none' }));
      }
      await Promise.all(reach);
      if (handR && handL) {
        // o inimioară mică acolo unde se țin de mână
        const h = el('span', 'hg-heart');
        h.textContent = '❤';
        h.style.left = `${(stopX + NECK.x) / 2 - 6}px`;
        h.style.top = `${standY + 36}px`;
        this.fx.appendChild(h);
        anim(h, [
          { transform: 'translate(0,0) scale(0.3)', opacity: 0 },
          { transform: 'translate(0,-10px) scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'translate(0,-34px) scale(0.8)', opacity: 0 },
        ], { duration: 1200, easing: 'ease-out' }).then(() => h.remove());
      }
      await sleep(350);

      // pleacă amândoi împreună, de mână, spre stânga
      res.classList.remove('hg-idle');
      this.body.classList.remove('hg-idle');
      res.classList.add('hg-walking');
      this.body.classList.add('hg-walking');
      const away = -(NECK.x + 80);
      anim(this.hang, [{ transform: `translate(0, ${drop}px)` }, { transform: `translate(${away}px, ${drop}px)` }], { duration: 3600, easing: 'linear' });
      await anim(res, [
        { transform: `translateX(${stopX - startX}px)` },
        { transform: `translateX(${stopX - startX + away}px)` },
      ], { duration: 3600, easing: 'linear' });
    },
  };

  Scene.headFor = function (name, fallbackVariant) {
    const n = String(name || '').trim().toLowerCase();
    if (n.startsWith('andrei')) return 'hg-cap-andrei.png?v=6';
    if (n.startsWith('georgiana')) return 'hg-cap-georgiana.png?v=6';
    return fallbackVariant === 1 ? 'hg-cap-andrei.png?v=6' : 'hg-cap-georgiana.png?v=6';
  };

  window.HangmanScene = Scene;
})();
