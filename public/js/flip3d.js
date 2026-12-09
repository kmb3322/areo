// Flip 3D — Vista-style stacked 3D switcher with inertia, elastic spread and "wind" sway.
// Inspect Mode: the stack moves into the left ~58% of the viewport (scaled to fit, aurora glow behind
// the selected card) while a full-height typographic info/comments column occupies the right ~40%.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;

const SPREAD_MIN = 0.35, SPREAD_MAX = 2.8;
const VISIBLE = 9;            // cards rendered behind the front one
const BASE_RY = 34;           // the stack's yaw (deg): right edges recede, like Win7 Flip 3D
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createFlip({ root, world, title, panel, onFocusChange, onInspectChange, onClose, onStep }) {
  let photos = [];
  let cards = [];
  let N = 0;

  // ---- physics state -------------------------------------------------------
  const s = {
    pos: 0, vel: 0, target: null,
    spread: 1, spreadVel: 0, spreadTarget: 1,
    inspect: 0, inspectTarget: 0,  // 0 = normal Flip 3D, 1 = inspecting with right panel
    camX: 0, camY: 0, camTX: 0, camTY: 0,
    windX: 0, windY: 0,
    t: 0,
  };
  let raf = 0, last = 0, open = false, inspecting = false, shownIdx = -1;
  let W = 640, H = 420;            // card reference size (px)
  const stage = world.parentElement;
  const metaIdx = panel?.querySelector('[data-fp-idx]');
  const metaDate = panel?.querySelector('[data-fp-date]');

  // ---- drag tracking -------------------------------------------------------
  const pointers = new Map();
  let drag = null;
  let pinch = null;
  let lastMove = null;
  let wheelResetTimer = 0, wheelDelta = 0, closeTimer = 0;

  function measure() {
    const vw = innerWidth, vh = innerHeight;
    W = clamp(Math.min(vw * (vw < 700 ? 0.7 : 0.47), (vh - 120) * 0.95), 180, 780);
    H = W / 1.5;
  }

  // Inspect layout (desktop): fit the front card inside the left 58% column, vertically centred
  // between the command strip (36px) and the bottom edge (28px).
  function inspectFit() {
    const vw = innerWidth, vh = innerHeight;
    const lw = vw * 0.58, lh = vh - 64;
    const wi = Math.min(lw * 0.62, lh * 0.62 * 1.5);
    return { k: clamp(wi / W, 0.5, 1.6), cx: lw * 0.48, cy: 36 + lh * 0.54 };
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function syncMeta(idx) {
    const p = photos[idx];
    if (metaIdx) metaIdx.textContent = N && p ? `${idx + 1} / ${N}` : '';
    if (metaDate) metaDate.textContent = fmtDate(p?.date);
  }

  function build(list) {
    world.textContent = '';
    photos = list; N = list.length;
    measure();
    cards = list.map((p, i) => {
      const el = document.createElement('div');
      el.className = 'fcard';
      el.dataset.i = i;
      el.innerHTML = `<div class="fcard-inner"><i class="ft"></i><span class="fc-cap">${escapeHtml(p.title || '')}</span><img alt="" decoding="async"><i class="fhaze"></i></div>`;
      const img = el.querySelector('img');
      const c = { el, img, haze: el.querySelector('.fhaze'), inner: el.firstChild, ry: 0, ryV: 0, rx: 0, rxV: 0, rz: 0, rzV: 0, ar: p.ar || 1.5, seed: Math.random() * 100, full: false, p };
      sizeCard(c);
      img.onload = () => { c.ar = img.naturalWidth / img.naturalHeight || 1.5; p.ar = c.ar; sizeCard(c); };
      img.src = p.thumb || p.src;
      world.appendChild(el);
      return c;
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function upgrade(i) {
    const c = cards[i]; if (!c || c.full || !c.p.thumb) return;
    c.full = true;
    const hi = new Image(); hi.decoding = 'async'; hi.src = c.p.src;
    hi.decode().then(() => { if (cards[i] === c) c.img.src = hi.src; }).catch(() => {});
  }

  function sizeCard(c) {
    let w = W, h = W / c.ar;
    const maxH = H * 1.12;
    if (h > maxH) { h = maxH; w = h * c.ar; }
    c.img.style.width = Math.round(w) + 'px';
    c.img.style.height = Math.round(h) + 'px';
  }

  function setInspect(on) {
    on = !!on;
    if (inspecting === on) return;
    inspecting = on;
    s.inspectTarget = on ? 1 : 0;
    root.classList.toggle('inspecting', on);
    if (panel) panel.hidden = !on;
    syncMeta(current());
    onInspectChange?.(on, photos[current()], current());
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
    if (!drag) {
      if (s.target != null) {
        const K = 52, C = 2 * Math.sqrt(K) * 0.78;
        const a = K * (s.target - s.pos) - C * s.vel;
        s.vel += a * dt; s.pos += s.vel * dt;
        if (Math.abs(s.target - s.pos) < 0.0005 && Math.abs(s.vel) < 0.005) { s.pos = s.target; s.vel = 0; }
      } else {
        s.vel *= Math.exp(-dt * 3.2); s.pos += s.vel * dt;
      }
    }
    if (!drag && !pinch) {
      const K = 90, C = 2 * Math.sqrt(K) * 0.55;
      const a = K * (s.spreadTarget - s.spread) - C * s.spreadVel;
      s.spreadVel += a * dt; s.spread += s.spreadVel * dt;
    }
    // smooth inspect interpolation
    s.inspect += (s.inspectTarget - s.inspect) * (1 - Math.exp(-dt * 9));
    if (Math.abs(s.inspectTarget - s.inspect) < 0.001) s.inspect = s.inspectTarget;

    const kc = 1 - Math.exp(-dt * 1.2);
    s.camX += (s.camTX - s.camX) * kc; s.camY += (s.camTY - s.camY) * kc;
    const kw = Math.exp(-dt * 2.4);
    s.windX *= kw; s.windY *= kw;

    const g = reduced ? 0.15 : 1;
    const v = clamp(s.vel, -18, 18);
    const sv = clamp(s.spreadVel, -6, 6);
    const driveY = clamp(-v * 2 + s.windX * 10, -20, 20) * g;
    const driveX = clamp(sv * 4 + s.windY * 8 + Math.abs(v) * 0.3, -16, 16) * g;
    const driveZ = clamp(v * 0.6 - s.windX * 2, -6, 6) * g;
    const energy = Math.min(1, (Math.abs(v) / 8) + Math.abs(sv) / 3 + Math.hypot(s.windX, s.windY) * 0.8);

    for (let i = 0; i < N; i++) {
      const c = cards[i];
      const d = c.d ?? 0;
      const depth = clamp(d, 0, VISIBLE);
      const k = 170 / (1 + depth * 0.5);
      const cd = 2 * Math.sqrt(k) * 0.7;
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
    const ins = s.inspect;
    const vw = innerWidth, vh = innerHeight;
    const mobile = vw < 820;
    const SX = W * (0.17 - ins * 0.05), SY = H * (0.13 - ins * 0.03), SZ = W * (0.42 + ins * 0.1);
    const baseX = W * (vw < 700 ? 0.04 : 0.17);
    const baseY = H * 0.04;
    let X0, Y0, k = 1, originX = 50;
    if (mobile) {
      // Phones: the info column becomes a bottom sheet, so lift the photo instead
      X0 = baseX;
      Y0 = baseY - Math.min(vh * 0.16, 110) * ins;
    } else {
      // Desktop: move into the left column; the world is scaled so the card fits that column
      const fit = inspectFit();
      k = 1 + (fit.k - 1) * ins;
      X0 = baseX + ((fit.cx - vw / 2) / fit.k - baseX) * ins;
      Y0 = baseY + ((fit.cy - vh * 0.46) / fit.k - baseY) * ins;
      originX = 50 - 12 * ins;
    }
    const camScale = 1 - ins * 0.6;

    world.style.transform = `rotateX(${(-s.camY * 1.5 * camScale).toFixed(3)}deg) rotateY(${(s.camX * 2.5 * camScale).toFixed(3)}deg) scale3d(${k.toFixed(4)},${k.toFixed(4)},${k.toFixed(4)})`;
    if (stage) stage.style.perspectiveOrigin = `${originX.toFixed(2)}% 42%`;

    for (let i = 0; i < N; i++) {
      const c = cards[i];
      let d = N > 1 ? mod(i - s.pos, N) : i - s.pos;
      let fly = -1, fade = 1;
      if (N > 1 && d > N - 1) {
        const t = N - d;
        if (t < 0.5) { fly = t * 2; d = -fly; }
        else { d = N - 1 + (1 - t) * 0.8; fade = (t - 0.5) * 2; }
      } else if (d < 0) fly = clamp(-d, 0, 1);
      c.d = d;
      let x, y, z, ry, op;
      // Authentic Windows Vista Flip 3D: front card on bottom-right, back cards receding up-left, left edge closer (+Z via +rotateY)
      const frontFactor = clamp(1 - Math.abs(d), 0, 1);
      const baseYaw = BASE_RY - ins * (28 * frontFactor + 6 * (1 - frontFactor));
      ry = baseYaw;
      if (fly < 0) {
        const e = d * sp;
        x = X0 - e * SX; y = Y0 - e * SY; z = -e * SZ + ins * frontFactor * 48;
        const backDim = ins > 0.01 ? (1 - ins * 0.3 * (1 - frontFactor)) * clamp(1 - ins * Math.max(0, d - 2.2) * 0.5, 0, 1) : 1;
        op = clamp(VISIBLE - d, 0, 1) * fade * backDim;
      } else {
        const t = fly, ease = t * t;
        x = X0 + t * W * 0.75; y = Y0 + ease * H * 0.9; z = t * W * 0.9;
        ry = baseYaw - t * 30;
        op = 1 - t;
      }
      if (op <= 0.002) { if (c.vis !== false) { c.el.style.visibility = 'hidden'; c.vis = false; } continue; }
      if (c.vis !== true) { c.el.style.visibility = ''; c.vis = true; }
      c.el.style.opacity = op.toFixed(3);
      c.el.style.transform =
        `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${z.toFixed(2)}px)` +
        ` rotateY(${(ry + c.ry).toFixed(3)}deg) rotateX(${c.rx.toFixed(3)}deg) rotateZ(${c.rz.toFixed(3)}deg)`;
      const haze = d > 0 ? Math.round(clamp(d * (0.07 + ins * 0.05), 0, 0.72) * 50) / 50 : 0;
      if (c.hz !== haze) { c.haze.style.opacity = haze; c.hz = haze; }
    }

    // Title/counter follow the card that is visually in front (see current())
    const idx = N ? current() : -1;
    if (idx !== shownIdx) {
      const prevIdx = shownIdx;
      shownIdx = idx;
      cards.forEach((c, i) => c.el.classList.toggle('front', i === idx));
      [0, 1, -1, 2].forEach(k => upgrade(mod(idx + k, N)));
      const p = photos[idx];
      if (p) {
        title.textContent = p.title || '';
        title.classList.remove('swap'); void title.offsetWidth; title.classList.add('swap');
        syncMeta(idx);
        if (prevIdx >= 0) onStep?.();
        onFocusChange?.(p, idx, inspecting);
      }
    }
  }

  // ---- input -----------------------------------------------------------------
  const softClamp = (v, lo, hi) => {
    if (v < lo) return lo - (lo - v) / (1 + (lo - v) * 3);
    if (v > hi) return hi + (v - hi) / (1 + (v - hi) * 1.5);
    return v;
  };

  const isUI = target => !!target.closest('.flip-close, .flip-toolbar, .flip-panel, button, input, textarea, select');

  function onDown(e) {
    if (!open || e.button !== 0 || isUI(e.target)) return;
    root.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), spread0: s.spread };
      drag = null; return;
    }
    if (pinch) return;
    drag = { x0: e.clientX, y0: e.clientY, pos0: s.pos, spread0: s.spread, samples: [], moved: false, card: e.target.closest('.fcard') };
    s.target = null; s.vel = 0; s.spreadVel = 0;
    root.classList.add('dragging');
  }

  function onMove(e) {
    const now = performance.now();
    s.camTX = (e.clientX / innerWidth - 0.5) * 2;
    s.camTY = (e.clientY / innerHeight - 0.5) * 2;
    if (lastMove) {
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
    // The stack runs along a diagonal: back cards up-left, the front card leaves to the bottom-right.
    // Project the drag onto that axis so the cards follow the pointer: dragging toward the
    // bottom-right (or right/down) throws the front card away, up-left (or left/up) pulls it back.
    const axX = W * 0.17, axY = H * 0.13, axLen = Math.hypot(axX, axY) || 1;
    const along = (dx * axX + dy * axY) / axLen;
    const unit = Math.max(140, W * 0.42);
    const prevPos = s.pos, prevSpread = s.spread;
    s.pos = drag.pos0 + along / unit;
    s.spreadVel = 0;
    drag.samples.push({ t: now, pos: s.pos, spread: s.spread });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 90) drag.samples.shift();
    const sm = drag.samples, a = sm[0], b = sm[sm.length - 1];
    const span = Math.max(0.016, (b.t - a.t) / 1000);
    s.vel = (b.pos - a.pos) / span;
    s.spreadVel = (b.spread - a.spread) / span;
    if (sm.length < 2) { s.vel = (s.pos - prevPos) / 0.016; s.spreadVel = (s.spread - prevSpread) / 0.016; }
  }

  function onUp(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) {
      if (!pointers.size) {
        pinch = null;
        root.classList.remove('dragging');
        s.target = Math.round(s.pos);
        s.spreadTarget = clamp(s.spread, SPREAD_MIN, SPREAD_MAX);
      }
      return;
    }
    if (!drag) return;
    root.classList.remove('dragging');
    const d = drag; drag = null;
    if (e.type === 'pointercancel' || e.type === 'lostpointercapture') {
      s.target = Math.round(s.pos);
      return;
    }
    if (!d.moved) {
      s.target = Math.round(s.pos);
      if (d.card) {
        const i = +d.card.dataset.i;
        const idx = current();
        if (i === idx) {
          setInspect(!inspecting);
        } else {
          s.target = Math.round(s.pos) + nearestDelta(i);
          if (!inspecting) setInspect(true);
        }
      } else {
        if (inspecting) setInspect(false);
      }
      return;
    }
    const sm = d.samples;
    const now = performance.now();
    if (sm.length && now - sm[sm.length - 1].t > 80) { s.vel *= 0.2; s.spreadVel *= 0.2; }
    s.vel = clamp(s.vel, -30, 30);
    const projected = s.pos + s.vel * 0.32;
    s.target = Math.round(projected);
    s.spreadTarget = clamp(s.spread + clamp(s.spreadVel, -8, 8) * 0.12, SPREAD_MIN, SPREAD_MAX);
  }

  function nearestDelta(i) {
    const cur = mod(Math.round(s.pos), N);   // relative to the rounded rest position used by go()/target
    let d = i - cur;
    if (d > N / 2) d -= N; if (d < -N / 2) d += N;
    return d;
  }

  function onWheel(e) {
    if (!open || !N || drag || pinch) return;
    for (let el = e.target; el && el !== root; el = el.parentElement) {
      if (el.matches('.fp-scroll, textarea') && el.scrollHeight > el.clientHeight + 1) return;   // native scroll
    }
    e.preventDefault();
    const mode = e.deltaMode;
    const scale = mode === 1 ? 33 : mode === 2 ? 400 : 1;
    const dy = e.deltaY * scale, dx = e.deltaX * scale;
    if (e.ctrlKey) {
      s.spreadTarget = clamp(s.spreadTarget * Math.exp(-dy * 0.012), SPREAD_MIN, SPREAD_MAX);
      return;
    }
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.sign(delta) !== Math.sign(wheelDelta)) wheelDelta = 0;
    wheelDelta += delta;
    clearTimeout(wheelResetTimer);
    wheelResetTimer = setTimeout(() => { wheelDelta = 0; }, 140);
    if (Math.abs(wheelDelta) >= 48) {
      go(-Math.sign(wheelDelta));
      wheelDelta = 0;
    }
  }

  function onKey(e) {
    const ae = document.activeElement;
    if (!open || e.defaultPrevented || (ae && ae !== document.body && !root.contains(ae))) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    const k = e.key;
    if (k === 'Escape') {
      e.preventDefault();
      if (inspecting) setInspect(false);
      else close();
      return;
    }
    if (typing) return;
    if (k === 'Tab' && !inspecting) { e.preventDefault(); go(e.shiftKey ? -1 : 1); return; }
    if ((k === 'Enter' || k === ' ') && document.activeElement?.closest('button')) return;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); go(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); go(-1); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); setInspect(!inspecting); }
    else if (k === '+' || k === '=') { s.spreadTarget = clamp(s.spreadTarget * 1.25, SPREAD_MIN, SPREAD_MAX); }
    else if (k === '-' || k === '_') { s.spreadTarget = clamp(s.spreadTarget / 1.25, SPREAD_MIN, SPREAD_MAX); }
    else if (k === 'Home') { s.target = Math.round(s.pos) + nearestDelta(0); }
  }

  function go(n) { s.target = Math.round(s.target ?? s.pos) + n; }
  // The leaving card fades out over the first half step (fly = 2·offset), so it is less than half
  // visible once it is a quarter step past the front. Switch there, not at round(pos) — otherwise the
  // title lags one card behind whenever the stack is between positions (open animation, wheel, drag).
  function current() { return N ? mod(Math.floor(s.pos + 0.75), N) : 0; }

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('lostpointercapture', onUp);
  root.addEventListener('wheel', onWheel, { passive: false });
  addEventListener('keydown', onKey);
  addEventListener('resize', () => { if (open) { measure(); cards.forEach(sizeCard); } });

  // ---- public ----------------------------------------------------------------
  function show(list, startIndex = 0, startInspect = false) {
    clearTimeout(closeTimer);
    build(list);
    root.hidden = false; root.classList.remove('out');
    open = true; shownIdx = -1;
    s.pos = startInspect ? startIndex : startIndex - 2.2; s.vel = 0; s.target = startIndex;
    s.spread = 0.25; s.spreadVel = 0; s.spreadTarget = 1;
    s.inspect = startInspect ? 1 : 0; s.inspectTarget = startInspect ? 1 : 0;
    inspecting = !!startInspect;
    root.classList.toggle('inspecting', inspecting);
    if (panel) panel.hidden = !inspecting;
    s.windX = 0.3;
    cards.forEach(c => { c.ry = -20; c.rx = 10; });
    last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
    root.focus?.();
  }

  function close() {
    if (!open) return;
    open = false;
    pointers.clear();
    drag = pinch = null;
    wheelDelta = 0;
    clearTimeout(wheelResetTimer);
    inspecting = false;
    root.classList.remove('inspecting', 'dragging');
    if (panel) panel.hidden = true;
    root.classList.add('out');
    s.spreadTarget = 0.3;
    closeTimer = setTimeout(() => { root.hidden = true; cancelAnimationFrame(raf); world.textContent = ''; cards = []; }, 300);
    onClose?.(current());
  }

  function update(list) {
    if (!open) return;
    const cur = current();
    build(list);
    s.pos = s.target = Math.min(cur, Math.max(0, list.length - 1));
    shownIdx = -1;
  }

  return {
    show, close, update, go, setInspect,
    get isOpen() { return open; },
    get isInspecting() { return inspecting; },
    current,
  };
}
