// 추억 광장 — a sunny plaza where little avatars (one per guestbook friend) wander around
// carrying memories: each one holds a photo and a message in a speech bubble.
// Original characters, drawn procedurally as SVG.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

const SKIN = ['#ffe3c8', '#f8d0a8', '#eab98c', '#d49a6a', '#b77a4e', '#8d5a36'];
const HAIR = ['#2a1a10', '#4a2a14', '#7a4520', '#b5702e', '#e0b25a', '#1f1f28', '#8a8a8a', '#c0392b'];
const SHIRT = ['#e8483a', '#f08a1c', '#f2c43a', '#7ccf3a', '#2fb05a', '#2b8ce0', '#1d5fc4', '#8b5ad8', '#e85a9a', '#ffffff', '#3a3f48', '#36c2c2'];
const PANTS = ['#2a3a5c', '#3d3d45', '#6b4a2a', '#1f4f7a', '#5a5f68'];

export function avatarSVG(seed) {
  const r = rng(hash(seed));
  const pick = a => a[Math.floor(r() * a.length)];
  const skin = pick(SKIN), hair = pick(HAIR), shirt = pick(SHIRT), pants = pick(PANTS);
  const style = Math.floor(r() * 5), eye = Math.floor(r() * 3), brow = r() < .5, blush = r() < .65, glasses = r() < .18;
  const shade = 'rgba(0,0,0,.14)';
  const hairBack = [
    '', // short
    `<path d="M10 30c0 16 4 28 8 32h28c4-4 8-16 8-32z" fill="${hair}"/>`, // long
    '', // spiky
    `<path d="M12 30c-2 12 2 22 6 26h4c-2-8-2-18 0-26zM52 30c2 12-2 22-6 26h-4c2-8 2-18 0-26z" fill="${hair}"/>`, // bob
    '', // cap
  ][style];
  const hairFront = [
    `<path d="M11 28c0-14 9-22 21-22s21 8 21 22c-5-6-11-9-21-9-8 0-15 3-21 9z" fill="${hair}"/>`,
    `<path d="M11 30c0-15 9-24 21-24s21 9 21 24c-4-8-10-12-16-12l-5 6-3-6c-8 0-14 5-18 12z" fill="${hair}"/>`,
    `<path d="M11 28l3-12 5 5 4-12 5 9 5-11 4 10 6-8 2 11 5-3-1 11c-6-5-13-7-21-7s-15 2-21 7z" fill="${hair}"/>`,
    `<path d="M10 30c0-16 10-24 22-24s22 8 22 24c-6-5-10-10-12-14-6 6-18 9-32 14z" fill="${hair}"/>`,
    `<path d="M9 26c1-13 10-20 23-20s22 7 23 20z" fill="${shirt}" stroke="rgba(0,0,0,.2)"/><path d="M9 26h46c4 0 8 1 10 3H9z" fill="${shirt}" stroke="rgba(0,0,0,.2)"/><circle cx="32" cy="7" r="3" fill="#fff"/>`,
  ][style];
  const eyes = [
    `<ellipse cx="25" cy="34" rx="2.2" ry="3.2" fill="#222"/><ellipse cx="39" cy="34" rx="2.2" ry="3.2" fill="#222"/><circle cx="25.8" cy="32.8" r=".9" fill="#fff"/><circle cx="39.8" cy="32.8" r=".9" fill="#fff"/>`,
    `<path d="M22 34q3-3 6 0M36 34q3-3 6 0" stroke="#222" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
    `<circle cx="25" cy="34" r="2.4" fill="#222"/><circle cx="39" cy="34" r="2.4" fill="#222"/><circle cx="25.8" cy="33.2" r=".9" fill="#fff"/><circle cx="39.8" cy="33.2" r=".9" fill="#fff"/>`,
  ][eye];
  return `<svg viewBox="0 0 64 104" aria-hidden="true">
  <g class="lg lg-l"><rect x="21" y="78" width="9" height="20" rx="4" fill="${pants}"/><ellipse cx="25" cy="99" rx="6" ry="3.4" fill="#3a2a20"/></g>
  <g class="lg lg-r"><rect x="34" y="78" width="9" height="20" rx="4" fill="${pants}"/><ellipse cx="39" cy="99" rx="6" ry="3.4" fill="#3a2a20"/></g>
  <path d="M18 84c0-18 5-26 14-26s14 8 14 26z" fill="${shirt}" stroke="rgba(0,0,0,.25)"/>
  <path d="M20 66c3-5 7-8 12-8s9 3 12 8" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/>
  <g class="arm-l"><path d="M19 64c-5 4-7 10-7 16" stroke="${shirt}" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="12" cy="81" r="3.6" fill="${skin}"/></g>
  <g class="arm-r"><path d="M45 64c5 4 7 10 7 16" stroke="${shirt}" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="52" cy="81" r="3.6" fill="${skin}"/></g>
  ${hairBack}
  <rect x="28" y="50" width="8" height="8" fill="${skin}"/>
  <ellipse cx="32" cy="32" rx="21" ry="22" fill="${skin}"/>
  <ellipse cx="11.5" cy="35" rx="3" ry="4.5" fill="${skin}"/><ellipse cx="52.5" cy="35" rx="3" ry="4.5" fill="${skin}"/>
  <path d="M14 42c4 9 10 12 18 12s14-3 18-12c-4 5-10 7-18 7s-14-2-18-7z" fill="${shade}"/>
  ${eyes}
  ${brow ? `<path d="M21 27.5q4-2 7 0M36 27.5q4-2 7 0" stroke="${hair}" stroke-width="1.8" fill="none" stroke-linecap="round"/>` : ''}
  ${glasses ? `<g fill="rgba(200,230,255,.35)" stroke="#333" stroke-width="1.4"><circle cx="25" cy="34" r="5.4"/><circle cx="39" cy="34" r="5.4"/><path d="M30.4 34h3.2" fill="none"/></g>` : ''}
  <path d="M30 39q2 2 4 0" stroke="rgba(120,60,30,.6)" stroke-width="1.4" fill="none" stroke-linecap="round"/>
  <path d="M27 44q5 4 10 0" stroke="#a0442a" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  ${blush ? `<ellipse cx="19" cy="41" rx="3.4" ry="2" fill="#ff7a7a" opacity=".35"/><ellipse cx="45" cy="41" rx="3.4" ry="2" fill="#ff7a7a" opacity=".35"/>` : ''}
  ${hairFront}
  <ellipse cx="25" cy="18" rx="9" ry="4" fill="#fff" opacity=".18"/>
</svg>`;
}

export function createPlaza({ root, getPhotos, getFriends, ownerName, onPhoto, onClose }) {
  const world = root.querySelector('#pzWorld'), clips = root.querySelector('#pzClips'), line = root.querySelector('#pzLine');
  const card = root.querySelector('#pzCard');
  let avs = [], raf = 0, last = 0, isOpen = false, talkTimer = 0, cardList = [], cardIdx = 0;
  let floor = { cx: 0, cy: 0, rx: 1, ry: 1, top: 0, bottom: 1 };

  function measure() {
    const f = root.querySelector('.pz-floor').getBoundingClientRect();
    floor = { cx: f.left + f.width / 2, cy: f.top + f.height / 2, rx: f.width / 2 * .9, ry: f.height / 2 * .86, top: f.top, bottom: f.bottom };
  }
  const fountain = () => ({ x: floor.cx, y: floor.cy, r: Math.min(floor.rx, floor.ry) * .32 });
  function randomSpot(r) {
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      const x = floor.cx + Math.cos(a) * d * floor.rx, y = floor.cy + Math.sin(a) * d * floor.ry;
      const fo = fountain();
      if (Math.hypot((x - fo.x) / 1.8, y - fo.y) > fo.r) return { x, y };
    }
    return { x: floor.cx - floor.rx * .6, y: floor.cy + floor.ry * .3 };
  }
  const depth = y => clamp(0.55 + 0.75 * (y - floor.top) / (floor.bottom - floor.top || 1), .5, 1.35);

  function build() {
    const photos = getPhotos(), friends = getFriends();
    // clothesline of every memory
    clips.innerHTML = photos.map((p, i) => `<button class="pz-pol" data-i="${i}" style="--r0:${(-2 - (i * 7) % 4)}deg;--r1:${(2 + (i * 5) % 3)}deg;animation-delay:${-(i * 0.7) % 3.6}s"><img src="${esc(p.thumb || p.src)}" alt="" loading="lazy"><span>${esc(p.title || '')}</span></button>`).join('');
    line.querySelector('.pz-rope').style.setProperty('--rope-w', clips.scrollWidth + 'px');

    // avatars: me + guestbook friends (+ a few neighbours so the plaza never feels empty)
    const people = [{ name: ownerName() || '나', text: '내 추억 광장에 온 걸 환영해!', me: true },
      ...friends.map(f => ({ name: f.name, text: f.text, mood: f.mood, date: f.date }))];
    const fillers = ['하늘', '구름', '바람', '이슬', '노을', '별빛', '새벽', '단비'];
    for (let k = 0; people.length < 9 && k < fillers.length; k++) people.push({ name: fillers[k], text: '' });
    const list = people.slice(0, 16);
    world.innerHTML = '';
    avs = list.map((p, i) => {
      const r = rng(hash(p.name + i));
      const photo = photos.length ? photos[(hash(p.name) + i) % photos.length] : null;
      const el = document.createElement('div');
      el.className = 'av' + (p.me ? ' me' : '');
      el.innerHTML = `<div class="av-shadow"></div>
        <div class="av-bubble">${photo ? `<img src="${esc(photo.thumb || photo.src)}" alt="">` : ''}${p.text ? `<p>${esc(p.mood ? p.mood + ' ' : '')}${esc(p.text)}</p>` : ''}</div>
        <div class="av-body" role="button" tabindex="0" aria-label="${esc(p.name)}">${avatarSVG(p.name + (p.me ? '*' : ''))}</div>
        <span class="av-tag">${esc(p.name)}</span>`;
      world.appendChild(el);
      const s = randomSpot(r);
      const a = { el, p, photo, r, x: s.x, y: s.y, tx: s.x, ty: s.y, wait: r() * 3, speed: 38 + r() * 34, left: r() < .5, walking: false };
      el.querySelector('.av-body').addEventListener('click', () => select(a));
      el.querySelector('.av-body').addEventListener('keydown', e => { if (e.key === 'Enter') select(a); });
      el.querySelector('.av-bubble').addEventListener('click', () => select(a));
      return a;
    });
    cardList = avs;
  }

  function select(a) {
    a.el.classList.remove('hop', 'wave'); void a.el.offsetWidth; a.el.classList.add('hop', 'wave');
    setTimeout(() => a.el.classList.remove('hop', 'wave'), 1500);
    a.wait = 2.5; a.tx = a.x; a.ty = a.y;
    cardIdx = avs.indexOf(a);
    const img = root.querySelector('#pzImg');
    root.querySelector('#pzPhoto').hidden = !a.photo;
    if (a.photo) img.src = a.photo.src;
    root.querySelector('#pzName').textContent = a.p.name;
    root.querySelector('#pzDate').textContent = a.p.date ? new Date(a.p.date).toLocaleDateString('ko-KR') : (a.photo?.title || '');
    root.querySelector('#pzText').textContent = (a.p.mood ? a.p.mood + ' ' : '') + (a.p.text || (a.photo ? `"${a.photo.title}" 사진을 들고 있어요.` : ''));
    card.hidden = false; card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  }

  function rotateTalk() {
    if (!avs.length) return;
    avs.forEach(a => a.el.classList.remove('talk'));
    const pool = avs.filter(a => a.photo || a.p.text).sort(() => Math.random() - .5);
    pool.slice(0, Math.max(2, Math.round(avs.length / 3))).forEach(a => a.el.classList.add('talk'));
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    for (const a of avs) {
      const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
      if (d < 2) {
        if (a.walking) { a.walking = false; a.el.classList.remove('walk'); a.wait = 1.5 + a.r() * 5; }
        a.wait -= dt;
        if (a.wait <= 0) { const s = randomSpot(a.r); a.tx = s.x; a.ty = s.y; }
      } else {
        if (!a.walking) { a.walking = true; a.el.classList.add('walk'); }
        const sp = a.speed * depth(a.y) * dt;
        a.x += dx / d * Math.min(sp, d); a.y += dy / d * Math.min(sp, d);
        const left = dx < 0; if (left !== a.left) { a.left = left; a.el.classList.toggle('left', left); }
      }
      const sc = depth(a.y);
      a.el.style.transform = `translate3d(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
      a.el.style.zIndex = Math.round(a.y);
    }
  }

  // clothesline: drag to scroll (mouse), click a polaroid to view
  let ld = null;
  line.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') ld = { x: e.clientX, s: line.scrollLeft, moved: false }; });
  addEventListener('pointermove', e => { if (!ld) return; const dx = e.clientX - ld.x; if (Math.abs(dx) > 5) ld.moved = true; line.scrollLeft = ld.s - dx; });
  addEventListener('pointerup', () => { setTimeout(() => { ld = null; }, 0); });
  line.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { line.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  clips.addEventListener('click', e => {
    if (ld?.moved) return;
    const b = e.target.closest('.pz-pol'); if (b) onPhoto(+b.dataset.i, getPhotos());
  });
  root.querySelector('#pzPhoto').addEventListener('click', () => {
    const a = cardList[cardIdx]; if (!a?.photo) return;
    const photos = getPhotos(); onPhoto(Math.max(0, photos.findIndex(p => p.id === a.photo.id)), photos);
  });
  root.querySelector('#pzCardClose').addEventListener('click', () => { card.hidden = true; });
  root.querySelector('#pzClose').addEventListener('click', () => close());
  root.addEventListener('pointerdown', e => { if (!card.hidden && !e.target.closest('.pz-card, .av-body, .av-bubble')) card.hidden = true; });
  addEventListener('resize', () => {
    if (!isOpen) return;
    const old = floor; measure();
    for (const a of avs) { // keep everyone on the floor after a resize
      const nx = v => floor.cx + (v - old.cx) / old.rx * floor.rx, ny = v => floor.cy + (v - old.cy) / old.ry * floor.ry;
      a.x = nx(a.x); a.y = ny(a.y); a.tx = nx(a.tx); a.ty = ny(a.ty);
    }
  });

  function open() {
    if (isOpen) return;
    isOpen = true; root.hidden = false; root.classList.remove('out'); card.hidden = true;
    measure(); build(); rotateTalk();
    last = performance.now(); raf = requestAnimationFrame(frame);
    talkTimer = setInterval(rotateTalk, 5200);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; root.classList.add('out');
    cancelAnimationFrame(raf); clearInterval(talkTimer);
    setTimeout(() => { if (!isOpen) { root.hidden = true; world.innerHTML = ''; avs = []; } }, 300);
    onClose?.();
  }
  return {
    open, close,
    get isOpen() { return isOpen; },
    get cardOpen() { return !card.hidden; },
    closeCard() { card.hidden = true; },
  };
}
