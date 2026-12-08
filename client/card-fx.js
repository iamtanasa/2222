// client/card-fx.js
// Efecte comune pentru jocurile cu cărți (Macao, Război).
// Toate animațiile folosesc doar transform și opacity (Web Animations API),
// pe care le calculează placa video, deci rămân fluide și pe telefon.

(function () {
  const FX_LAYER_Z = 9999;

  function canAnimate() {
    return !document.hidden &&
      typeof Element !== 'undefined' &&
      typeof Element.prototype.animate === 'function';
  }

  function rectOk(r) {
    return !!(r && r.width > 0 && r.height > 0);
  }

  function center(r) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function toRect(target) {
    if (!target) return null;
    if (typeof target.getBoundingClientRect === 'function') return target.getBoundingClientRect();
    return target;
  }

  function finishOnce(anim, fn, fallbackMs) {
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      fn();
    };
    if (anim) {
      anim.onfinish = run;
      anim.oncancel = run;
    }
    // plasă de siguranță: nimic nu rămâne blocat pe ecran
    setTimeout(run, fallbackMs);
    return run;
  }

  // ------------------------------------------------------------------
  // Zborul unei cărți: arc + rotație + (opțional) întoarcere 3D
  // ------------------------------------------------------------------
  // opts:
  //   from, to      – dreptunghiuri (getBoundingClientRect) sau elemente
  //   front, back   – HTML pentru fața / spatele cărții
  //   flip          – 'toFront' (spate -> față), 'toBack' (față -> spate) sau null
  //   duration, delay, lift (cât urcă arcul), spin (grade de rotație în zbor)
  //   endRotate     – rotația finală (grade), ca o carte aruncată pe masă
  //   endScale      – scara finală (ex. 0.6 când cartea intră într-un pachet)
  //   onLand        – apelat când cartea aterizează
  function sunet(nume, dupaMs) {
    if (window.Sunet) window.Sunet.play(nume, (dupaMs || 0) / 1000);
  }

  function fly(opts) {
    const o = opts || {};
    const from = toRect(o.from);
    const to = toRect(o.to);
    if (!canAnimate() || !rectOk(from) || !rectOk(to)) {
      if (!o.mut) sunet('pune', o.delay);
      if (o.onLand) o.onLand();
      return;
    }

    const duration = o.duration || 480;
    const delay = o.delay || 0;
    // foșnetul cărții când pleacă și „pac” când ajunge pe masă
    if (!o.mut) {
      sunet('carte', delay);
      sunet('pune', delay + duration * 0.92);
    }
    const lift = o.lift != null ? o.lift : 46;
    const spin = o.spin != null ? o.spin : rand(-14, 14);
    const endRotate = o.endRotate || 0;
    const endScale = o.endScale || 1;

    const ghost = document.createElement('div');
    ghost.className = 'cfx-ghost';
    ghost.style.left = `${to.left}px`;
    ghost.style.top = `${to.top}px`;
    ghost.style.width = `${to.width}px`;
    ghost.style.height = `${to.height}px`;
    ghost.style.zIndex = String(FX_LAYER_Z);

    const inner = document.createElement('div');
    inner.className = 'cfx-inner';
    const front = document.createElement('div');
    front.className = 'cfx-face cfx-front';
    front.innerHTML = o.front || '';
    inner.appendChild(front);
    if (o.flip) {
      const back = document.createElement('div');
      back.className = 'cfx-face cfx-back';
      back.innerHTML = o.back || '';
      inner.appendChild(back);
    }
    ghost.appendChild(inner);
    document.body.appendChild(ghost);

    const a = center(from);
    const b = center(to);
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const s0 = from.width / to.width;
    const sMid = ((s0 + endScale) / 2) * 1.14;

    const move = ghost.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(0deg)`, offset: 0 },
        {
          transform: `translate(${dx * 0.5}px, ${dy * 0.5 - lift}px) scale(${sMid}) rotate(${spin}deg)`,
          offset: 0.5,
        },
        {
          transform: `translate(${dx * 0.06}px, ${dy * 0.06}px) scale(${endScale * 1.04}) rotate(${endRotate - spin * 0.1}deg)`,
          offset: 0.86,
        },
        { transform: `translate(0px, 0px) scale(${endScale}) rotate(${endRotate}deg)`, offset: 1 },
      ],
      { duration, delay, easing: 'cubic-bezier(0.3, 0.65, 0.35, 1)', fill: 'both' }
    );

    if (o.flip) {
      const startY = o.flip === 'toFront' ? 180 : 0;
      const endY = o.flip === 'toFront' ? 0 : 180;
      inner.animate(
        [
          { transform: `rotateY(${startY}deg)` },
          { transform: `rotateY(${startY}deg)`, offset: 0.15 },
          { transform: `rotateY(${endY}deg)`, offset: 0.75 },
          { transform: `rotateY(${endY}deg)` },
        ],
        { duration, delay, easing: 'ease-in-out', fill: 'both' }
      );
    }

    finishOnce(move, () => {
      ghost.remove();
      if (o.onLand) o.onLand();
    }, delay + duration + 500);
  }

  // ------------------------------------------------------------------
  // Impact la aterizare: cartea se turtește puțin și revine
  // ------------------------------------------------------------------
  function land(el, baseTransform) {
    if (!el || !canAnimate()) return;
    const base = baseTransform || '';
    el.animate(
      [
        { transform: `${base} scale(1, 1)` },
        { transform: `${base} scale(1.09, 0.9)`, offset: 0.3 },
        { transform: `${base} scale(0.97, 1.04)`, offset: 0.65 },
        { transform: `${base} scale(1, 1)` },
      ],
      { duration: 300, easing: 'ease-out' }
    );
  }

  // Pachetul „respiră” când se ia o carte din el / intră cărți în el
  function bump(el, amount) {
    if (!el || !canAnimate()) return;
    const k = amount || 0.92;
    el.animate(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${k})`, offset: 0.4 },
        { transform: 'scale(1.03)', offset: 0.75 },
        { transform: 'scale(1)' },
      ],
      { duration: 280, easing: 'ease-out' }
    );
  }

  // ------------------------------------------------------------------
  // Scântei / confetti
  // ------------------------------------------------------------------
  function burst(target, opts) {
    const r = toRect(target);
    if (!canAnimate() || !rectOk(r)) return;
    const o = opts || {};
    const count = Math.min(o.count || 12, 48);
    const colors = o.colors || ['#ffd166', '#ff6b81', '#ffffff', '#ffb703'];
    const emojis = o.emojis || null;
    const spread = o.spread || 90;
    const c = center(r);

    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = emojis ? 'cfx-particle cfx-emoji' : 'cfx-particle';
      if (emojis) {
        p.textContent = emojis[i % emojis.length];
      } else {
        p.style.background = colors[i % colors.length];
        const size = rand(5, 10);
        p.style.width = `${size}px`;
        p.style.height = `${o.confetti ? size * 0.5 : size}px`;
        if (!o.confetti) p.style.borderRadius = '50%';
      }
      p.style.left = `${c.x}px`;
      p.style.top = `${c.y}px`;
      document.body.appendChild(p);

      const angle = o.upward ? rand(-Math.PI * 0.95, -Math.PI * 0.05) : rand(0, Math.PI * 2);
      const dist = rand(spread * 0.45, spread);
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist;
      const fall = o.gravity != null ? o.gravity : 40;
      const rot = rand(-260, 260);
      const dur = rand(650, 1000);

      const anim = p.animate(
        [
          { transform: 'translate(-50%, -50%) translate(0px, 0px) scale(0.4) rotate(0deg)', opacity: 1 },
          {
            transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(1) rotate(${rot * 0.6}deg)`,
            opacity: 1,
            offset: 0.55,
          },
          {
            transform: `translate(-50%, -50%) translate(${tx * 1.12}px, ${ty * 1.12 + fall}px) scale(0.7) rotate(${rot}deg)`,
            opacity: 0,
          },
        ],
        { duration: dur, delay: rand(0, 80), easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)', fill: 'both' }
      );
      finishOnce(anim, () => p.remove(), dur + 400);
    }
  }

  // ------------------------------------------------------------------
  // Undă de șoc (cerc care se extinde)
  // ------------------------------------------------------------------
  function ring(target, color, size) {
    const r = toRect(target);
    if (!canAnimate() || !rectOk(r)) return;
    const c = center(r);
    const d = size || Math.max(r.width, r.height) * 1.1;
    const el = document.createElement('div');
    el.className = 'cfx-ring';
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    el.style.left = `${c.x - d / 2}px`;
    el.style.top = `${c.y - d / 2}px`;
    el.style.borderColor = color || 'rgba(255, 209, 102, 0.95)';
    el.style.boxShadow = `0 0 18px ${color || 'rgba(255, 209, 102, 0.7)'}`;
    document.body.appendChild(el);
    const anim = el.animate(
      [
        { transform: 'scale(0.35)', opacity: 0.95 },
        { transform: 'scale(1.9)', opacity: 0 },
      ],
      { duration: 620, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' }
    );
    finishOnce(anim, () => el.remove(), 1100);
  }

  // ------------------------------------------------------------------
  // Text mare care apare și urcă (+2, Război!, Macao! ...)
  // ------------------------------------------------------------------
  function floatText(target, text, opts) {
    const r = toRect(target);
    if (!rectOk(r) || !text) return;
    const o = opts || {};
    const c = center(r);
    const el = document.createElement('div');
    el.className = 'cfx-float-text';
    el.textContent = text;
    el.style.left = `${c.x}px`;
    el.style.top = `${c.y + (o.offsetY || 0)}px`;
    if (o.color) el.style.color = o.color;
    if (o.size) el.style.fontSize = o.size;
    document.body.appendChild(el);
    if (!canAnimate()) {
      setTimeout(() => el.remove(), 1200);
      return;
    }
    const dur = o.duration || 1250;
    const anim = el.animate(
      [
        { transform: 'translate(-50%, -50%) translateY(10px) scale(0.4)', opacity: 0 },
        { transform: 'translate(-50%, -50%) translateY(-6px) scale(1.18)', opacity: 1, offset: 0.18 },
        { transform: 'translate(-50%, -50%) translateY(-14px) scale(1)', opacity: 1, offset: 0.6 },
        { transform: `translate(-50%, -50%) translateY(${o.rise || -60}px) scale(0.95)`, opacity: 0 },
      ],
      { duration: dur, delay: o.delay || 0, easing: 'ease-out', fill: 'both' }
    );
    finishOnce(anim, () => el.remove(), (o.delay || 0) + dur + 400);
  }

  // ------------------------------------------------------------------
  // Cutremur scurt al unui element
  // ------------------------------------------------------------------
  function shake(el, strength) {
    if (!el || !canAnimate()) return;
    const s = strength || 6;
    el.animate(
      [
        { transform: 'translate(0, 0)' },
        { transform: `translate(${-s}px, ${s * 0.3}px) rotate(-0.6deg)` },
        { transform: `translate(${s}px, ${-s * 0.3}px) rotate(0.6deg)` },
        { transform: `translate(${-s * 0.7}px, 0) rotate(-0.4deg)` },
        { transform: `translate(${s * 0.7}px, 0) rotate(0.4deg)` },
        { transform: `translate(${-s * 0.3}px, 0)` },
        { transform: 'translate(0, 0)' },
      ],
      { duration: 460, easing: 'ease-out' }
    );
  }

  // ------------------------------------------------------------------
  // Fulger colorat pe tot ecranul (opacitate, deci ieftin)
  // ------------------------------------------------------------------
  function flash(color, strength) {
    if (!canAnimate()) return;
    const el = document.createElement('div');
    el.className = 'cfx-flash';
    el.style.background = color || 'rgba(255, 60, 60, 1)';
    document.body.appendChild(el);
    const anim = el.animate(
      [{ opacity: strength || 0.35 }, { opacity: 0 }],
      { duration: 420, easing: 'ease-out', fill: 'both' }
    );
    finishOnce(anim, () => el.remove(), 900);
  }

  // ------------------------------------------------------------------
  // Mesaj scurt jos pe ecran (în loc de alert(), care blochează jocul)
  // ------------------------------------------------------------------
  let toastTimer = null;
  function toast(text) {
    if (!text) return;
    let el = document.getElementById('cfx-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cfx-toast';
      el.className = 'cfx-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ------------------------------------------------------------------
  // Preîncărcarea imaginilor cărților (fără clipire la prima apariție)
  // ------------------------------------------------------------------
  const preloaded = [];
  function preload(urls) {
    let i = 0;
    (function nextBatch() {
      for (let k = 0; k < 8 && i < urls.length; k++, i++) {
        const img = new Image();
        img.decoding = 'async';
        img.src = urls[i];
        if (img.decode) img.decode().catch(() => {});
        preloaded.push(img);
      }
      if (i < urls.length) setTimeout(nextBatch, 40);
    })();
    return preloaded;
  }

  function allCardNames() {
    const names = ['back-red', 'joker_black', 'joker_red'];
    ['heart', 'diamond', 'club', 'spade'].forEach((suit) => {
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king'].forEach((r) => {
        names.push(`${suit}_${r}`);
      });
    });
    return names;
  }

  // ------------------------------------------------------------------
  // Sărbătoare la câștigarea jocului: confetti + text mare
  // ------------------------------------------------------------------
  function celebrate(text) {
    sunet('victorie');
    if (!canAnimate()) return;
    const r = { left: window.innerWidth / 2 - 10, top: window.innerHeight * 0.45, width: 20, height: 20 };
    flash('rgba(255, 215, 90, 1)', 0.28);
    floatText(r, text || 'Ai câștigat! 🏆', { color: '#fff1a8', size: '2.6rem', duration: 2000, rise: -90 });
    const colors = ['#ffd166', '#ff6b81', '#7bdff2', '#b388ff', '#ffffff', '#06d6a0'];
    [0, 350, 700].forEach((d) => {
      setTimeout(() => {
        burst(r, { confetti: true, colors, count: 40, spread: Math.min(window.innerWidth, 420) * 0.6, gravity: 140 });
      }, d);
    });
  }

  window.CardFX = {
    celebrate,
    canAnimate,
    rectOk,
    rand,
    fly,
    land,
    bump,
    burst,
    ring,
    floatText,
    shake,
    flash,
    toast,
    preload,
    allCardNames,
  };
})();
