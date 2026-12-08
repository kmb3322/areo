// Flip 3D — Win7-style stacked 3D switcher with inertia, elastic spread and "wind" sway.
//
//   horizontal drag / wheel / Tab / ←→ : flip through the stack (with momentum + snap)
//   vertical drag / pinch / ctrl+wheel / +- : spread out or squeeze the stack (elastic)
//   pointer movement                   : blows a gust through the cards; camera follows cursor
//
// Every card owns damped springs for its sway; springs get softer toward the back of
// the stack so motion ripples front-to-back like cloth in the wind.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;

const SPREAD_MIN = 0.35, SPREAD_MAX = 2.8;
const VISIBLE = 9;            // cards rendered behind the front one
const BASE_RY = 34;           // the stack's yaw (deg): right edges recede, like Win7 Flip 3D
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createFlip({ root, world, title, onOpen, onClose }) {
  let photos = [];
  let cards = [];
  let N = 0;

  // ---- physics state -------------------------------------------------------
  const s = {
    pos: 0, vel: 0, target: null,
    spread: 1, spreadVel: 0, spreadTarget: 1,
    camX: 0, camY: 0, camTX: 0, camTY: 0,
    windX: 0, windY: 0,
    t: 0,
  };
  let raf = 0, last = 0, open = false, shownIdx = -1;
  let W = 640, H = 420;            // card reference size (px)

  // ---- drag tracking -------------------------------------------------------
  const pointers = new Map();
  let drag = null;   // { x0, y0, pos0, spread0, samples:[], moved }
  let pinch = null;  // { d0, spread0 }
  let lastMove = null;
  let wheelSnapTimer = 0;

  function measure() {
    const vw = innerWidth, vh = innerHeight;
    W = clamp(Math.min(vw * (vw < 700 ? 0.68 : 0.44), vh * 0.75), 180, 760);
    H = W / 1.5;
  }

  function build(list) {
    world.textContent = '';
    photos = list; N = list.length;
    measure();
    cards = list.map((p, i) => {
      const el = document.createElement('div');
      el.className = 'fcard';
      el.dataset.i = i;
      el.innerHTML = `<div class="fcard-inner"><i class="ft"></i><img alt="" decoding="async"><i class="fhaze"></i></div>`;
      const img = el.querySelector('img');
      const c = { el, img, haze: el.querySelector('.fhaze'), inner: el.firstChild, ry: 0, ryV: 0, rx: 0, rxV: 0, rz: 0, rzV: 0, ar: p.ar || 1.5, seed: Math.random() * 100, full: false, p };
      sizeCard(c);
      img.onload = () => { c.ar = img.naturalWidth / img.naturalHeight || 1.5; p.ar = c.ar; sizeCard(c); };
      img.src = p.thumb || p.src;
      world.appendChild(el);
      return c;
    });
  }

  function upgrade(i) {             // swap in the full-resolution photo for cards near the front
    const c = cards[i]; if (!c || c.full || !c.p.thumb) return;
    c.full = true;
    const hi = new Image(); hi.decoding = 'async'; hi.src = c.p.src;
    hi.decode().then(() => { if (cards[i] === c) c.img.src = hi.src; }).catch(() => {});
  }

  function sizeCard(c) {
    let w = W, h = W / c.ar;
    const maxH = H * 1.15;
    if (h > maxH) { h = maxH; w = h * c.ar; }
    c.img.style.width = Math.round(w) + 'px';
    c.img.style.height = Math.round(h) + 'px';
  }

  // ---- render loop -----------------------------------------------------------
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.033, (now - (last || now)) / 1000) || 0.016;
    last = now; s.t += dt;
    step(dt);
    render();
  }

  function step(dt) {
    // --- position (flip) ---
    if (!drag) {
      if (s.target != null) {
        const K = 52, C = 2 * Math.sqrt(K) * 0.78;          // slightly under-damped → soft bounce
        const a = K * (s.target - s.pos) - C * s.vel;
        s.vel += a * dt; s.pos += s.vel * dt;
        if (Math.abs(s.target - s.pos) < 0.0005 && Math.abs(s.vel) < 0.005) { s.pos = s.target; s.vel = 0; }
      } else {
        s.vel *= Math.exp(-dt * 3.2); s.pos += s.vel * dt;
      }
    }
    // --- spread (stretch / squeeze) ---
    if (!drag && !pinch) {
      const K = 90, C = 2 * Math.sqrt(K) * 0.55;            // bouncy
      const a = K * (s.spreadTarget - s.spread) - C * s.spreadVel;
      s.spreadVel += a * dt; s.spread += s.spreadVel * dt;
    }
    // --- camera follows cursor lazily ---
    const kc = 1 - Math.exp(-dt * 1.2);
    s.camX += (s.camTX - s.camX) * kc; s.camY += (s.camTY - s.camY) * kc;
    // --- ambient gust decays ---
    const kw = Math.exp(-dt * 2.4);
    s.windX *= kw; s.windY *= kw;

    // --- per-card sway springs: the "wind" ---
    const g = reduced ? 0.15 : 1;
    const v = clamp(s.vel, -18, 18);
    const sv = clamp(s.spreadVel, -6, 6);
    const driveY = clamp(-v * 2 + s.windX * 10, -20, 20) * g;          // yaw sway
    const driveX = clamp(sv * 4 + s.windY * 8 + Math.abs(v) * 0.3, -16, 16) * g; // pitch lift
    const driveZ = clamp(v * 0.6 - s.windX * 2, -6, 6) * g;             // roll
    const energy = Math.min(1, (Math.abs(v) / 8) + Math.abs(sv) / 3 + Math.hypot(s.windX, s.windY) * 0.8);

    for (let i = 0; i < N; i++) {
      const c = cards[i];
      const d = c.d ?? 0;
      const depth = clamp(d, 0, VISIBLE);
      const k = 170 / (1 + depth * 0.5);                    // farther = softer = lags behind
      const cd = 2 * Math.sqrt(k) * 0.7;                    // well damped → smooth, no jitter
      const gain = 0.75 + depth * 0.06;
      const ph = s.t * (5.5 + (i % 3)) + c.seed;
      const flutter = energy * 2.5 * g;
      const tY = driveY * gain + Math.sin(ph) * flutter;
      const tX = driveX * gain + Math.sin(ph * 1.31 + 2) * flutter * 0.6;
      const tZ = driveZ * gain + Math.sin(ph * 0.77 + 4) * flutter * 0.35;
      c.ryV += (k * (tY - c.ry) - cd * c.ryV) * dt; c.ry += c.ryV * dt;
      c.rxV += (k * (tX - c.rx) - cd * c.rxV) * dt; c.rx += c.rxV * dt;
      c.rzV += (k * (tZ - c.rz) - cd * c.rzV) * dt; c.rz += c.rzV * dt;
    }
  }

  function render() {
    const sp = s.spread;
    const SX = W * 0.17, SY = H * 0.13, SZ = W * 0.42;
    const X0 = -W * (innerWidth < 700 ? 0.06 : 0.2), Y0 = H * 0.08;
    world.style.transform = `rotateX(${(-s.camY * 1.5).toFixed(3)}deg) rotateY(${(s.camX * 2.5).toFixed(3)}deg)`;
    let front = -1, frontD = 9;

    for (let i = 0; i < N; i++) {
      const c = cards[i];
      let d = N > 1 ? mod(i - s.pos, N) : i - s.pos;
      let fly = -1, fade = 1;
      if (N > 1 && d > N - 1) {
        // the front card is cycling to the back: first half flies out past the viewer,
        // second half fades in at the far end of the stack.
        const t = N - d;                                     // 0 → 1
        if (t < 0.5) { fly = t * 2; d = -fly; }
        else { d = N - 1 + (1 - t) * 0.8; fade = (t - 0.5) * 2; }
      } else if (d < 0) fly = clamp(-d, 0, 1);
      c.d = d;
      let x, y, z, ry = BASE_RY, op;
      if (fly < 0) {
        const e = d * sp;
        x = X0 + e * SX; y = Y0 - e * SY; z = -e * SZ;
        op = clamp(VISIBLE - d, 0, 1) * fade;
      } else {
        const t = fly, ease = t * t;                         // leaving toward the viewer
        x = X0 - t * W * 0.75; y = Y0 + ease * H * 0.9; z = t * W * 0.9;
        ry = BASE_RY - t * 30;
        op = 1 - t;
      }
      if (Math.abs(d) < Math.abs(frontD)) { frontD = d; front = i; }
      if (op <= 0.002) { if (c.vis !== false) { c.el.style.visibility = 'hidden'; c.vis = false; } continue; }
      if (c.vis !== true) { c.el.style.visibility = ''; c.vis = true; }
      c.el.style.opacity = op.toFixed(3);
      c.el.style.transform =
        `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${z.toFixed(2)}px)` +
        ` rotateY(${(ry + c.ry).toFixed(3)}deg) rotateX(${c.rx.toFixed(3)}deg) rotateZ(${c.rz.toFixed(3)}deg)`;
      // depth haze — farther cards get dimmer, like Win7's fog
      const haze = d > 0 ? Math.round(clamp(d * 0.07, 0, 0.55) * 50) / 50 : 0;
      if (c.hz !== haze) { c.haze.style.opacity = haze; c.hz = haze; }
    }
    // front highlight + HUD
    const idx = N ? mod(Math.round(s.pos), N) : -1;
    if (idx !== shownIdx) {
      shownIdx = idx;
      cards.forEach((c, i) => c.el.classList.toggle('front', i === idx));
      [0, 1, -1, 2].forEach(k => upgrade(mod(idx + k, N)));
      const p = photos[idx];
      if (p) {
        title.textContent = p.title || '';
        title.classList.remove('swap'); void title.offsetWidth; title.classList.add('swap');
      }
    }
  }

  // ---- input -----------------------------------------------------------------
  const softClamp = (v, lo, hi) => {                       // rubber-band past the limits
    if (v < lo) return lo - (lo - v) / (1 + (lo - v) * 3);
    if (v > hi) return hi + (v - hi) / (1 + (v - hi) * 1.5);
    return v;
  };

  function onDown(e) {
    if (e.target.closest('.flip-close')) return;
    root.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), spread0: s.spread };
      drag = null; return;
    }
    drag = { x0: e.clientX, y0: e.clientY, pos0: s.pos, spread0: s.spread, samples: [], moved: false, card: e.target.closest('.fcard') };
    s.target = null; s.vel = 0; s.spreadVel = 0;
    root.classList.add('dragging');
  }

  function onMove(e) {
    const now = performance.now();
    // ambient wind from hover movement + camera target
    s.camTX = (e.clientX / innerWidth - 0.5) * 2;
    s.camTY = (e.clientY / innerHeight - 0.5) * 2;
    if (lastMove) {
      const dtm = Math.max(8, now - lastMove.t) / 1000;
      const vx = (e.clientX - lastMove.x) / dtm, vy = (e.clientY - lastMove.y) / dtm;
      // hovering no longer blows the cards around; only dragging moves them
      s.windX = clamp(s.windX, -1.2, 1.2); s.windY = clamp(s.windY, -1, 1);
    }
    lastMove = { x: e.clientX, y: e.clientY, t: now };

    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const prev = s.spread;
      s.spread = softClamp(pinch.spread0 * (d / pinch.d0), SPREAD_MIN, SPREAD_MAX);
      s.spreadVel = (s.spread - prev) / 0.016;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    const unit = Math.max(110, W * 0.32);                   // px per card
    const prevPos = s.pos, prevSpread = s.spread;
    s.pos = drag.pos0 - dx / unit;
    s.spread = softClamp(drag.spread0 * Math.exp(-dy / 320), SPREAD_MIN, SPREAD_MAX);
    drag.samples.push({ t: now, pos: s.pos, spread: s.spread });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 90) drag.samples.shift();
    // live velocity for the sway springs while dragging
    const sm = drag.samples, a = sm[0], b = sm[sm.length - 1];
    const span = Math.max(0.016, (b.t - a.t) / 1000);
    s.vel = (b.pos - a.pos) / span;
    s.spreadVel = (b.spread - a.spread) / span;
    if (sm.length < 2) { s.vel = (s.pos - prevPos) / 0.016; s.spreadVel = (s.spread - prevSpread) / 0.016; }
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size < 2) { pinch = null; s.spreadTarget = clamp(s.spread, SPREAD_MIN, SPREAD_MAX); }
      return;
    }
    if (!drag) return;
    root.classList.remove('dragging');
    const d = drag; drag = null;
    if (!d.moved) {                                         // a click
      if (d.card) {
        const i = +d.card.dataset.i;
        const idx = mod(Math.round(s.pos), N);
        if (i === idx) { onOpen?.(i); }
        else { s.target = Math.round(s.pos) + nearestDelta(i); }
      } else {
        s.target = Math.round(s.pos);
      }
      return;
    }
    // velocity from the most recent samples
    const sm = d.samples;
    const now = performance.now();
    if (sm.length && now - sm[sm.length - 1].t > 80) { s.vel *= 0.2; s.spreadVel *= 0.2; }
    s.vel = clamp(s.vel, -30, 30);
    const projected = s.pos + s.vel * 0.32;                 // where momentum would carry us
    s.target = Math.round(projected);
    // keep the stretch where the user left it, plus a little momentum
    s.spreadTarget = clamp(s.spread + clamp(s.spreadVel, -8, 8) * 0.12, SPREAD_MIN, SPREAD_MAX);
  }

  function nearestDelta(i) {
    const cur = mod(Math.round(s.pos), N);
    let d = i - cur;
    if (d > N / 2) d -= N; if (d < -N / 2) d += N;
    return d;
  }

  function onWheel(e) {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dy = e.deltaY * scale, dx = e.deltaX * scale;
    if (e.ctrlKey) {                                        // trackpad pinch / ctrl+wheel → spread
      s.spreadTarget = clamp(s.spreadTarget * Math.exp(-dy * 0.012), SPREAD_MIN, SPREAD_MAX);
      return;
    }
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(delta) >= 50 && e.deltaMode !== 0 || Math.abs(delta) >= 90) {
      s.target = Math.round(s.target ?? s.pos) + Math.sign(delta);   // mouse wheel notch
    } else {
      s.target = (s.target ?? s.pos) + delta / 160;          // smooth trackpad
      clearTimeout(wheelSnapTimer);
      wheelSnapTimer = setTimeout(() => { s.target = Math.round(s.target); }, 140);
    }
  }

  function onKey(e) {
    if (!open) return;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); close(); return; }
    if (k === 'Tab') { e.preventDefault(); go(e.shiftKey ? -1 : 1); return; }
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); go(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); go(-1); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); onOpen?.(current()); }
    else if (k === '+' || k === '=') { s.spreadTarget = clamp(s.spreadTarget * 1.25, SPREAD_MIN, SPREAD_MAX); }
    else if (k === '-' || k === '_') { s.spreadTarget = clamp(s.spreadTarget / 1.25, SPREAD_MIN, SPREAD_MAX); }
    else if (k === 'Home') { s.target = Math.round(s.pos) + nearestDelta(0); }
  }

  function go(n) { s.target = Math.round(s.target ?? s.pos) + n; }
  function current() { return N ? mod(Math.round(s.pos), N) : 0; }

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('wheel', onWheel, { passive: false });
  addEventListener('keydown', onKey);
  addEventListener('resize', () => { if (open) { measure(); cards.forEach(sizeCard); } });

  // ---- public ----------------------------------------------------------------
  function show(list, startIndex = 0) {
    build(list);
    root.hidden = false; root.classList.remove('out');
    open = true; shownIdx = -1;
    // entrance: stack arrives squeezed and slightly behind, then springs open
    s.pos = startIndex - 2.5; s.vel = 0; s.target = startIndex;
    s.spread = 0.25; s.spreadVel = 0; s.spreadTarget = 1;
    s.windX = 0.3;
    cards.forEach(c => { c.ry = -20; c.rx = 10; });
    last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
    root.focus?.();
  }

  function close() {
    if (!open) return;
    open = false;
    root.classList.add('out');
    s.spreadTarget = 0.3;
    setTimeout(() => { root.hidden = true; cancelAnimationFrame(raf); world.textContent = ''; cards = []; }, 300);
    onClose?.(current());
  }

  function update(list) {           // refresh data while open (e.g. after delete)
    if (!open) return;
    const cur = current();
    build(list);
    s.pos = s.target = Math.min(cur, Math.max(0, list.length - 1));
    shownIdx = -1;
  }

  return { show, close, update, get isOpen() { return open; }, current };
}
