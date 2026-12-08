import { createFlip } from './flip3d.js';
import { createAssistant } from './assistant.js';
import { createPlaza } from './plaza.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('aero.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('aero.' + k, JSON.stringify(v)); } catch {} },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMobile = () => matchMedia('(max-width: 760px), (max-height: 520px)').matches;
const shell = $('#shell');
let photos = [];
let booted = false;
let guests = [];

/* ============================================================ welcome */
const welcome = $('#welcome');
const dismissWelcome = () => { welcome.classList.add('out'); setTimeout(() => welcome.remove(), 1000); };
setTimeout(dismissWelcome, 1600);
welcome.addEventListener('click', dismissWelcome);

/* ============================================================ wallpapers (official) */
const WALLS = [
  '7beta-fish', '7rc-fish', '8cp-fish', '7', '7beta', 'vista', 'vista-green', 'lh-bliss', 'lh-grass', 'lh-4074', '8',
].map(id => ({ id, src: `img/wall/${id}.jpg`, thumb: `img/wall/t-${id}.jpg` }));
function setWallpaper(id) {
  const w = WALLS.find(x => x.id === id) || WALLS[0];
  const el = $('#wallpaper');
  const img = new Image();
  img.onload = () => {
    el.classList.add('fade');
    setTimeout(() => { el.style.backgroundImage = `url(${w.src})`; el.classList.remove('fade'); }, el.style.backgroundImage ? 380 : 0);
  };
  img.src = w.src;
  store.set('wall', w.id);
  if (booted) speakSoon('wall');
  $$('.wall-opt').forEach(b => b.classList.toggle('on', b.dataset.id === w.id));
  refreshTile('backgrounds');
}
$('#wallGrid').innerHTML = WALLS.map(w => `<button class="wall-opt" data-id="${w.id}" style="background-image:url(${w.thumb})" aria-label="${w.id}"></button>`).join('');
$('#wallGrid').addEventListener('click', e => { const b = e.target.closest('.wall-opt'); if (b) setWallpaper(b.dataset.id); });
const currentWall = () => WALLS.find(w => w.id === store.get('wall', WALLS[0].id)) || WALLS[0];

/* ============================================================ bubbles */
let bubblesOn = store.get('bubbles', true);
(() => {
  const cv = $('#bubbles'), ctx = cv.getContext('2d');
  let W = 0, H = 0, list = [], mouse = { x: -999, y: -999 };
  const resize = () => { const d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  const spawn = init => ({ x: Math.random() * W, y: init ? Math.random() * H : H + 40, r: 5 + Math.random() ** 2 * 30, vy: 12 + Math.random() * 22, ph: Math.random() * 6.28, vx: 0 });
  resize(); addEventListener('resize', resize);
  list = Array.from({ length: Math.round(clamp(W / 60, 8, 24)) }, () => spawn(true));
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  let last = 0;
  (function draw(t) {
    requestAnimationFrame(draw);
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    ctx.clearRect(0, 0, W, H);
    if (!bubblesOn || document.hidden || document.body.classList.contains('covered')) return;
    for (const b of list) {
      b.ph += dt; b.y -= b.vy * dt;
      const dx = b.x - mouse.x, dy = b.y - mouse.y, dist = Math.hypot(dx, dy);
      if (dist < 120) { b.vx += (dx / (dist || 1)) * 240 * dt; b.y += (dy / (dist || 1)) * 30 * dt; }
      b.vx *= Math.exp(-dt * 1.5); b.x += (Math.sin(b.ph * 0.9) * 10 + b.vx) * dt;
      if (b.y < -60) Object.assign(b, spawn(false));
      const g = ctx.createRadialGradient(b.x - b.r * .35, b.y - b.r * .4, b.r * .05, b.x, b.y, b.r);
      g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(.25, 'rgba(255,255,255,.1)');
      g.addColorStop(.8, 'rgba(170,230,255,.1)'); g.addColorStop(.96, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.ellipse(b.x - b.r * .38, b.y - b.r * .45, b.r * .22, b.r * .12, -0.6, 0, 6.283); ctx.fill();
    }
  })(0);
  const t = $('#bubbleToggle'); t.checked = bubblesOn;
  t.addEventListener('change', () => { bubblesOn = t.checked; store.set('bubbles', bubblesOn); });
})();

/* ============================================================ XMB-style wave */
let waveOn = store.get('wave', true);
(() => {
  const cv = $('#xmb'), ctx = cv.getContext('2d');
  let W = 0, H = 0;
  const resize = () => { const d = Math.min(1.5, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  resize(); addEventListener('resize', resize);
  const LINES = 26;
  (function draw(t) {
    requestAnimationFrame(draw);
    ctx.clearRect(0, 0, W, H);
    if (!waveOn || document.hidden || document.body.classList.contains('covered')) return;
    const time = t / 1000;
    const base = H * 0.72;
    for (let l = 0; l < LINES; l++) {
      const k = l / LINES;
      ctx.beginPath();
      for (let x = -20; x <= W + 20; x += 14) {
        const u = x / W;
        const y = base
          + Math.sin(u * 5.2 + time * 0.35 + k * 1.4) * H * 0.06
          + Math.sin(u * 2.1 - time * 0.22 + k * 2.6) * H * 0.05 * (1 - k * .4)
          + Math.sin(u * 9 + time * 0.6 + k * 5) * H * 0.008
          + (k - .5) * H * 0.05 * Math.sin(u * 3 + time * .15);
        x === -20 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      const a = 0.05 + Math.sin(k * Math.PI) * 0.16;
      ctx.strokeStyle = `rgba(${170 + k * 60 | 0}, ${225 + k * 25 | 0}, 255, ${a})`;
      ctx.lineWidth = 1 + Math.sin(k * Math.PI) * 0.8;
      ctx.stroke();
    }
  })(0);
  const t = $('#waveToggle'); t.checked = waveOn;
  t.addEventListener('change', () => { waveOn = t.checked; store.set('wave', waveOn); });
})();

/* ============================================================ clock */
(() => {
  const el = $('#mcClock');
  const tray = $('#trayClock'), H = $('#gcH'), M = $('#gcM'), S = $('#gcS');
  $('#gcTicks').innerHTML = Array.from({ length: 60 }, (_, i) => {
    const a = i * 6 * Math.PI / 180, big = i % 5 === 0, r1 = big ? 38 : 42, r2 = 45;
    return `<line x1="${60 + Math.sin(a) * r1}" y1="${60 - Math.cos(a) * r1}" x2="${60 + Math.sin(a) * r2}" y2="${60 - Math.cos(a) * r2}" stroke="${big ? '#2a3846' : '#8a96a3'}" stroke-width="${big ? 2.4 : 1}" stroke-linecap="round"/>`;
  }).join('');
  const tick = () => {
    const d = new Date();
    el.textContent = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase(); el.dateTime = d.toISOString();
    tray.textContent = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) + '\n' + d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\.$/, '');
    const s = d.getSeconds(), mi = d.getMinutes() + s / 60, h = (d.getHours() % 12) + mi / 60;
    H.setAttribute('transform', `rotate(${h * 30} 60 60)`); M.setAttribute('transform', `rotate(${mi * 6} 60 60)`); S.setAttribute('transform', `rotate(${s * 6} 60 60)`);
  };
  tick(); setInterval(tick, 1000);
})();

/* ============================================================ BGM (generative ambient) */
const bgm = (() => {
  let ctx, master, timer, playing = false, beat = 0;
  const notes = [72, 74, 76, 79, 81, 84, 86, 88], roots = [60, 57, 53, 55];
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  function setup() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0;
    const delay = ctx.createDelay(); delay.delayTime.value = 0.38;
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    delay.connect(fb); fb.connect(lp); lp.connect(delay);
    master.connect(ctx.destination); master.connect(delay); delay.connect(ctx.destination);
  }
  function bell(n, t, dur, vol) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o.type = 'sine'; o2.type = 'triangle'; o.frequency.value = hz(n); o2.frequency.value = hz(n) * 2.005; g2.gain.value = .25;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master); o.start(t); o2.start(t); o.stop(t + dur); o2.stop(t + dur);
  }
  function pad(root, t) {
    [0, 7, 16].forEach(iv => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = hz(root + iv - 12);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.035, t + 1.5); g.gain.linearRampToValueAtTime(0, t + 4.2);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 4.3);
    });
  }
  function schedule() {
    const t = ctx.currentTime + .05;
    if (beat % 8 === 0) pad(roots[(beat / 8) % 4], t);
    if (Math.random() < .72) bell(notes[Math.random() * notes.length | 0], t, 2 + Math.random() * 2, .06 + Math.random() * .07);
    beat++;
  }
  return {
    get playing() { return playing; },
    toggle() {
      if (!ctx) setup();
      playing = !playing;
      if (playing) { ctx.resume(); master.gain.cancelScheduledValues(ctx.currentTime); master.gain.linearRampToValueAtTime(.9, ctx.currentTime + 1); schedule(); timer = setInterval(schedule, 520); }
      else { clearInterval(timer); master.gain.linearRampToValueAtTime(0, ctx.currentTime + .6); }
      $$('.tile[data-id="music"]').forEach(t => t.classList.toggle('playing', playing));
      $('#trayMusic').classList.toggle('on', playing);
      buddy.react(playing ? 'music-on' : 'music-off');
    },
  };
})();

/* ============================================================ pivot (새로운 시작 / 바탕화면) */
const pages = [$('#pageStart'), $('#pageDesk')];
let page = -1;
function setPage(i, { instant = false } = {}) {
  i = i ? 1 : 0;
  if (i === page) return;
  const prev = page; page = i;
  pages.forEach((p, k) => {
    p.style.setProperty('--away', (k < i ? -40 : 40) + '%');
    if (instant) p.style.transition = 'none';
    p.classList.toggle('away', k !== i);
    p.setAttribute('aria-hidden', String(k !== i));
    if (instant) { void p.offsetWidth; p.style.transition = ''; }
  });
  // WP7 pivot: the active header always sits first, the rest wrap after it
  const heads = $('#pivotHeads'), hs = $$('.pivot-h', heads);
  hs.forEach(h => { const on = +h.dataset.page === i; h.classList.toggle('on', on); h.classList.toggle('glow', on); h.setAttribute('aria-selected', String(on)); h.style.order = on ? 0 : 1; });
  if (prev >= 0 && !instant) { heads.classList.remove('slide'); void heads.offsetWidth; heads.classList.add('slide'); }
  shell.classList.toggle('on-desk', i === 1);
  store.set('page', i);
  if (booted && !instant) speakSoon(i === 1 ? 'desk' : 'start');
  syncShell();
}
$('#pivotHeads').addEventListener('click', e => { const h = e.target.closest('.pivot-h'); if (h) setPage(+h.dataset.page); });
// swipe across the header bar to flip pages
{
  const top = $('.mc-top'); let sx = null;
  top.addEventListener('pointerdown', e => { if (!e.target.closest('button')) sx = e.clientX; });
  top.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) setPage(dx < 0 ? page + 1 : page - 1); });
}

/* ============================================================ windows (live on the desktop) */
let zTop = 40;
const wins = Object.fromEntries($$('.window').map(w => [w.dataset.app, w]));
const WIN_META = {
  photos: { label: '사진', ico: 'ico-album', hue: '90,170,255' },
  guest: { label: '방명록', ico: 'ico-guest', hue: '230,150,80' },
  profile: { label: '프로필', ico: 'ico-hompy', hue: '90,190,255' },
  backgrounds: { label: '배경화면', ico: 'ico-wall', hue: '220,170,90' },
};
const openStack = [];                      // open windows (including minimized), last = topmost
const minimized = new Set();
const topWin = () => [...openStack].reverse().find(id => !minimized.has(id));
function placeWin(w) {
  if (isMobile()) return;
  const r = w.getBoundingClientRect(), topH = $('.mc-top').offsetHeight, barH = $('#taskbar').offsetHeight;
  const n = openStack.filter(id => !minimized.has(id)).length;  // cascade like Windows
  const cascade = (n % 5) * 26;
  w.style.left = Math.max(8, Math.round((innerWidth - r.width) / 2) - 40 + cascade) + 'px';
  w.style.top = Math.max(topH + 6, Math.round(topH + (innerHeight - topH - barH - r.height) / 2) - 20 + cascade) + 'px';
}
function focusWin(id) {
  const w = wins[id]; if (!w) return;
  w.style.zIndex = ++zTop;
  const i = openStack.indexOf(id); if (i >= 0) openStack.splice(i, 1);
  openStack.push(id);
  syncShell();
}
function openWin(id) {
  const w = wins[id]; if (!w) return;
  if (page !== 1) setPage(1);
  if (minimized.has(id)) return restoreWin(id);
  if (w.hidden) {
    w.hidden = false; w.classList.remove('closing', 'opening', 'minimizing'); void w.offsetWidth; w.classList.add('opening');
    placeWin(w);
  }
  focusWin(id);
}
function closeWin(id) {
  const w = wins[id]; if (!w || (w.hidden && !minimized.has(id))) return;
  minimized.delete(id);
  w.classList.add('closing');
  setTimeout(() => { w.hidden = true; w.classList.remove('closing', 'maximized'); }, 220);
  const i = openStack.indexOf(id); if (i >= 0) openStack.splice(i, 1);
  syncShell();
}
function taskVector(id, w) {
  const b = $(`.tb-task[data-id="${id}"]`), r = w.getBoundingClientRect();
  if (!b) return;
  const t = b.getBoundingClientRect();
  w.style.setProperty('--mx', Math.round(t.left + t.width / 2 - (r.left + r.width / 2)) + 'px');
  w.style.setProperty('--my', Math.round(t.top - (r.top + r.height / 2)) + 'px');
}
function minimizeWin(id) {
  const w = wins[id]; if (!w || w.hidden || minimized.has(id)) return;
  taskVector(id, w);
  minimized.add(id); w.classList.remove('opening', 'restoring'); w.classList.add('minimizing');
  setTimeout(() => { if (minimized.has(id)) { w.hidden = true; w.classList.remove('minimizing'); } }, 300);
  syncShell();
}
function restoreWin(id) {
  const w = wins[id]; if (!w) return;
  minimized.delete(id);
  w.classList.remove('minimizing'); w.hidden = false; taskVector(id, w);
  w.classList.remove('restoring'); void w.offsetWidth; w.classList.add('restoring');
  focusWin(id);
}
function syncShell() {
  shell.classList.toggle('in-app', flip.isOpen);
  document.body.classList.toggle('covered', flip.isOpen || plaza.isOpen);
  $('#mcBack').hidden = !(page === 1 || flip.isOpen || plaza.isOpen);
  const top = topWin();
  for (const [id, w] of Object.entries(wins)) w.classList.toggle('active', id === top);
  renderTasks();
}
function back() {
  if (!$('#viewer').hidden) return viewer.close();
  if (flip.isOpen) return flip.close();
  if (plaza.isOpen) return plaza.cardOpen ? plaza.closeCard() : plaza.close();
  if (page === 1) return setPage(0);
}
$('#mcBack').addEventListener('click', back);
for (const w of Object.values(wins)) {
  const id = w.dataset.app, bar = $('.titlebar', w);
  w.addEventListener('pointerdown', () => { if (topWin() !== id) focusWin(id); }, true);
  $$('[data-act]', w).forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    const act = b.dataset.act;
    if (act === 'close') closeWin(id);
    else if (act === 'min') minimizeWin(id);
    else if (act === 'max') w.classList.toggle('maximized');
  }));
  bar.addEventListener('dblclick', e => { if (!e.target.closest('.cb') && $('.cb-max', w) && !isMobile()) w.classList.toggle('maximized'); });
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('.cb') || e.button !== 0 || isMobile()) return;
    const r = w.getBoundingClientRect(), topH = $('.mc-top').offsetHeight;
    let ox = e.clientX - r.left, oy = e.clientY - r.top;
    if (w.classList.contains('maximized')) { const fx = ox / r.width; w.classList.remove('maximized'); ox = w.getBoundingClientRect().width * fx; oy = 14; }
    bar.setPointerCapture(e.pointerId); w.style.transition = 'none';
    const move = ev => { w.style.left = Math.round(ev.clientX - ox) + 'px'; w.style.top = Math.round(clamp(ev.clientY - oy, topH, innerHeight - 80)) + 'px'; };
    const up = ev => {
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); w.style.transition = '';
      if (ev.clientY <= topH + 2 && $('.cb-max', w)) w.classList.add('maximized');      // Aero Snap
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up);
  });
}

/* ============================================================ taskbar */
function renderTasks() {
  const top = topWin();
  $('#tbTasks').innerHTML = Object.entries(WIN_META).map(([id, m]) => {
    const open = openStack.includes(id);
    return `<button class="tb-task${open ? ' open' : ''}${id === top ? ' active' : ''}" data-id="${id}" style="--hue:${m.hue}" title="${m.label}" aria-label="${m.label}"><span class="ti ${m.ico}"></span></button>`;
  }).join('');
}
$('#tbTasks').addEventListener('click', e => {
  const b = e.target.closest('.tb-task'); if (!b) return;
  const id = b.dataset.id;
  if (!openStack.includes(id)) { launch(id); return; }
  if (minimized.has(id)) restoreWin(id);
  else if (topWin() === id) minimizeWin(id);
  else focusWin(id);
});
$('#tbOrb').addEventListener('click', () => setPage(0));
$('#trayMusic').addEventListener('click', () => bgm.toggle());
$('#tbPeek').addEventListener('click', () => {
  const visible = openStack.filter(id => !minimized.has(id));
  if (visible.length) { visible.forEach(minimizeWin); $('#tbPeek').dataset.peek = visible.join(','); speakSoon('peek'); }
  else ($('#tbPeek').dataset.peek || '').split(',').filter(id => openStack.includes(id)).forEach(restoreWin);
});

/* ============================================================ apps (shared by start strip + desktop icons) */
const APPS = {
  photos: () => openWin('photos'),
  guest: () => { openWin('guest'); loadGuestbook(); },
  profile: () => openWin('profile'),
  backgrounds: () => openWin('backgrounds'),
  plaza: () => openPlaza(),
  flip: () => openFlip(0),
  music: () => bgm.toggle(),
};
const APP_LINE = { photos: 'photos', guest: 'guestbook', profile: 'profile', backgrounds: 'backgrounds', plaza: 'plaza', flip: 'flip' };
const launch = id => { APPS[id]?.(); if (APP_LINE[id]) speakSoon(APP_LINE[id]); };
// coalesce: when one action triggers several events, only the last line is spoken
let speakTimer = 0;
function speakSoon(kind, vars) { clearTimeout(speakTimer); speakTimer = setTimeout(() => buddy.react(kind, vars), 120); }

/* ============================================================ desktop icons */
const DESK = [
  { id: 'photos', label: '사진', ico: 'ico-album' },
  { id: 'guest', label: '방명록', ico: 'ico-guest' },
  { id: 'plaza', label: '추억 광장', ico: 'ico-plaza' },
  { id: 'profile', label: '프로필', ico: 'ico-hompy' },
  { id: 'music', label: '음악', ico: 'ico-music' },
  { id: 'backgrounds', label: '배경화면', ico: 'ico-wall' },
  { id: 'flip', label: 'Flip 3D', ico: 'ico-flip' },
];
$('#deskIcons').innerHTML = DESK.map(d => `<button class="dicon" data-id="${d.id}"><span class="di ${d.ico}"></span><span>${d.label}</span></button>`).join('');
{
  const icons = $('#deskIcons');
  const fire = b => { b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch'); launch(b.dataset.id); };
  icons.addEventListener('click', e => {
    const b = e.target.closest('.dicon'); if (!b) return;
    $$('.dicon', icons).forEach(x => x.classList.toggle('sel', x === b));
    if (isMobile() || matchMedia('(pointer: coarse)').matches) fire(b);       // touch: single tap opens
  });
  icons.addEventListener('dblclick', e => { const b = e.target.closest('.dicon'); if (b && !isMobile()) fire(b); });
  icons.addEventListener('keydown', e => { const b = e.target.closest('.dicon'); if (b && e.key === 'Enter') { e.stopPropagation(); fire(b); } });
  $('#pageDesk').addEventListener('pointerdown', e => { if (!e.target.closest('.dicon')) $$('.dicon', icons).forEach(x => x.classList.remove('sel')); });
}

/* ============================================================ gadgets */
{
  const A = $('#gSlideA'), B = $('#gSlideB'); let k = 0, front = A;
  const next = () => {
    if (!photos.length) return;
    const p = photos[k = (k + 1) % photos.length], back = front === A ? B : A;
    back.onload = () => { back.style.opacity = 1; front.style.opacity = 0; front = back; };
    back.src = p.thumb || p.src;
  };
  B.style.opacity = 0;
  setInterval(next, 4200); setTimeout(next, 900);
  $('#gSlides').addEventListener('click', () => openViewer(k, true));
}
function setMeters(v) {
  $('#gToday').textContent = v.today.toLocaleString(); $('#gTotal').textContent = v.total.toLocaleString();
  const ang = f => `rotate(${-135 + 270 * clamp(f, 0, 1)}deg)`;
  requestAnimationFrame(() => {
    $('#needleToday').style.transform = ang(Math.log10(1 + v.today) / 2);       // 0 … 100/day
    $('#needleTotal').style.transform = ang(Math.log10(1 + v.total) / 5);       // 0 … 100k
  });
}

/* ============================================================ Media Center strip */
const AREAS = [
  { id: 'photos', label: 'photos', act: () => launch('photos') },
  { id: 'plaza', label: 'memories', act: () => launch('plaza') },
  { id: 'flip', label: 'flip 3d', act: () => openFlip(0) },
  { id: 'slideshow', label: 'slide show', act: () => openViewer(0, true) },
  { id: 'upload', label: 'upload', act: () => $('#fileInput').click() },
  { id: 'guest', label: 'guestbook', act: () => launch('guest') },
  { id: 'profile', label: 'profile', act: () => launch('profile') },
  { id: 'music', label: 'music', act: () => launch('music') },
  { id: 'backgrounds', label: 'backgrounds', act: () => launch('backgrounds') },
];
const N = AREAS.length;
const track = $('#mcTrack'), strip = $('#mcStrip'), titleEl = $('#mcTitle');
const BRK = '<span class="brk"><i></i><i></i><i></i><i></i></span>';
track.innerHTML = AREAS.map((a, i) => `<button class="tile" data-id="${a.id}" data-i="${i}" aria-label="${a.label}"><span class="tile-face"></span>${BRK}</button>`).join('');
const tiles = $$('.tile', track);

function tileFace(id) {
  const p = k => photos[k % Math.max(1, photos.length)]?.thumb || photos[k % Math.max(1, photos.length)]?.src || '';
  switch (id) {
    case 'photos': return `<span class="tile-img" style="background-image:url(${p(4)})"></span><span class="tile-stack" style="position:absolute;inset:0"><img src="${p(0)}" alt=""><img src="${p(2)}" alt=""><img src="${p(13)}" alt=""></span>`;
    case 'flip': return `<span class="tile-flip" style="position:absolute;inset:0"><img src="${p(5)}" alt=""><img src="${p(3)}" alt=""><img src="${p(1)}" alt=""></span>`;
    case 'slideshow': return `<span class="tile-crossfade"><img src="${p(8)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"><img src="${p(9)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0"></span>`;
    case 'plaza': return `<span class="tile-img" style="background-image:url(${p(10)});filter:saturate(1.2) brightness(1.05)"></span><span class="tile-plaza"><img src="${p(6)}" alt=""><img src="${p(11)}" alt=""><span class="tile-ico ico-plaza"></span></span>`;
    case 'upload': return `<span class="tile-ico ico-up"></span>`;
    case 'guest': return `<span class="tile-ico ico-guest"></span>`;
    case 'profile': return `<img class="profile-src" src="${esc(profileSrc())}" alt="">`;
    case 'music': return `<span class="tile-eq">${'<i></i>'.repeat(7)}</span>`;
    case 'backgrounds': return `<img src="${currentWall().thumb}" alt="">`;
  }
  return '';
}
function refreshTile(id) {
  const t = tiles.find(x => x.dataset.id === id); if (!t) return;
  $('.tile-face', t).innerHTML = tileFace(id);
  const cell = $$('#dsiCells i')[AREAS.findIndex(a => a.id === id)];
  if (cell) cell.style.backgroundImage = tileThumb(id);
}
const tileThumb = id => {
  const img = $(`.tile[data-id="${id}"] img`);
  if (img?.getAttribute('src')) return `url(${img.getAttribute('src')})`;
  const ico = $(`.tile[data-id="${id}"] .tile-ico`);
  return ico ? getComputedStyle(ico).backgroundImage : '';
};
$('#dsiCells').innerHTML = AREAS.map(() => '<i></i>').join('');
const refreshAllTiles = () => AREAS.forEach(a => refreshTile(a.id));

// slideshow tile crossfade
setInterval(() => {
  const imgs = $$('.tile[data-id="slideshow"] img'); if (imgs.length < 2 || !photos.length) return;
  const [a, b] = imgs, show = a.style.opacity === '0' ? a : b, hide = show === a ? b : a;
  show.src = photos[Math.random() * photos.length | 0].thumb || show.src;
  show.onload = () => { show.style.opacity = 1; hide.style.opacity = 0; };
}, 3500);

// physics: drag with inertia + spring snap (same feel as Flip 3D)
const m = { pos: store.get('mcPos', 0), vel: 0, target: store.get('mcPos', 0), drag: null, shown: -1 };
function spacing() { return isMobile() ? Math.min(200, innerWidth * 0.46) : 270; }
function stripFrame(now) {
  requestAnimationFrame(stripFrame);
  const dt = Math.min(0.033, (now - (m.last || now)) / 1000) || 0.016; m.last = now;
  if (!m.drag) {
    const K = 70, C = 2 * Math.sqrt(K) * 0.8;
    m.vel += (K * (m.target - m.pos) - C * m.vel) * dt; m.pos += m.vel * dt;
    if (Math.abs(m.target - m.pos) < 0.0005 && Math.abs(m.vel) < 0.005) { m.pos = m.target; m.vel = 0; }
  }
  if (shell.classList.contains('in-app') && m.vel === 0 && m.rendered === m.pos) return;
  m.rendered = m.pos;
  const S = spacing();
  const tilt = clamp(-m.vel * 3, -18, 18);
  for (let i = 0; i < N; i++) {
    let d = i - m.pos;
    d = mod(d + N / 2, N) - N / 2;                       // endless loop
    const ad = Math.abs(d);
    const sc = ad < 1 ? 1.32 - 0.32 * ad : clamp(1 - (ad - 1) * 0.08, 0.6, 1);
    const x = d * S + Math.sign(d) * Math.min(ad, 1) * S * 0.18;
    const z = -ad * 60;
    const op = clamp(1.25 - ad * 0.22, 0, 1);
    const t = tiles[i];
    t.style.transform = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${(tilt + d * -4).toFixed(2)}deg) scale(${sc.toFixed(3)})`;
    t.style.opacity = op.toFixed(3);
    t.style.zIndex = 100 - Math.round(ad * 10);
  }
  const idx = mod(Math.round(m.pos), N);
  if (idx !== m.shown) {
    const dir = m.shown < 0 ? 0 : (mod(idx - m.shown, N) <= N / 2 ? 30 : -30);
    m.shown = idx;
    tiles.forEach((t, i) => t.classList.toggle('sel', i === idx));
    titleEl.textContent = AREAS[idx].label;
    titleEl.style.setProperty('--dir', dir + 'px');
    titleEl.classList.remove('swap'); void titleEl.offsetWidth; titleEl.classList.add('swap');
    store.set('mcPos', idx);
  }
  // DSi scrubber window
  const cells = $$('#dsiCells i'); if (cells.length) {
    const cw = cells[0].offsetWidth + 3;
    $('#dsiWindow').style.transform = `translateX(${(mod(m.pos, N) * cw - 3 - (36 - cw + 3) / 2 + 3).toFixed(1)}px)`;
  }
}
requestAnimationFrame(stripFrame);
const go = n => { m.target = Math.round(m.target) + n; };
const centerOn = i => { let d = mod(i - Math.round(m.pos), N); if (d > N / 2) d -= N; m.target = Math.round(m.pos) + d; };
const activate = () => AREAS[mod(Math.round(m.target), N)].act();

strip.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  m.drag = { x0: e.clientX, y0: e.clientY, pos0: m.pos, samples: [], moved: false, tile: e.target.closest('.tile') };
  m.vel = 0; m.drag.id = e.pointerId;               // capture lazily: capturing now would retarget the tap's click to the strip
});
strip.addEventListener('pointermove', e => {
  const d = m.drag; if (!d) return;
  const dx = e.clientX - d.x0;
  if (!d.moved && Math.abs(dx) > 6) { d.moved = true; strip.classList.add('drag'); try { strip.setPointerCapture(d.id); } catch {} }
  if (!d.moved) return;
  const now = performance.now();
  m.pos = d.pos0 - dx / spacing();
  d.samples.push({ t: now, p: m.pos });
  while (d.samples.length > 2 && now - d.samples[0].t > 90) d.samples.shift();
  const a = d.samples[0], b = d.samples[d.samples.length - 1];
  m.vel = b.t > a.t ? (b.p - a.p) / ((b.t - a.t) / 1000) : 0;
});
const stripUp = e => {
  const d = m.drag; if (!d) return;
  m.drag = null; strip.classList.remove('drag');
  if (!d.moved) return;                                  // taps are handled on 'click' (avoids ghost clicks)
  m.dragged = true; setTimeout(() => { m.dragged = false; }, 0);
  const s = d.samples, now = performance.now();
  if (s.length && now - s[s.length - 1].t > 80) m.vel *= 0.2;
  m.vel = clamp(m.vel, -25, 25);
  m.target = Math.round(m.pos + m.vel * 0.3);
};
strip.addEventListener('pointerup', stripUp);
strip.addEventListener('click', e => {
  if (m.dragged) return;
  const t = e.target.closest('.tile'); if (!t) return;
  const i = +t.dataset.i;
  if (i === mod(Math.round(m.target), N)) activate(); else centerOn(i);
});
strip.addEventListener('pointercancel', stripUp);
let wheelT = 0;
$('#mcHome').addEventListener('wheel', e => {
  e.preventDefault();
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) >= 50) { const now = Date.now(); if (now - wheelT < 90) return; wheelT = now; go(Math.sign(delta)); }
  else { m.target += delta / 220; clearTimeout(m.wt); m.wt = setTimeout(() => { m.target = Math.round(m.target); }, 140); }
}, { passive: false });

// DSi scrubber: tap / drag to jump
const scrub = $('#dsiScrub');
const scrubTo = e => {
  const r = $('#dsiCells').getBoundingClientRect();
  m.target = clamp(Math.floor((e.clientX - r.left) / (r.width / N)), 0, N - 1) + Math.round(m.pos) - mod(Math.round(m.pos), N);
};
scrub.addEventListener('pointerdown', e => { scrub.setPointerCapture(e.pointerId); scrubTo(e); scrub.onpointermove = scrubTo; });
scrub.addEventListener('pointerup', () => { scrub.onpointermove = null; });

/* ============================================================ keyboard */
addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if (e.key === 'Escape') {
    if (page === 1 && !flip.isOpen && !plaza.isOpen && topWin()) closeWin(topWin()); else if (!typing) back();
    return;
  }
  if (typing || !$('#viewer').hidden || flip.isOpen) return;
  if (e.key === 'Backspace') { e.preventDefault(); back(); return; }
  if (plaza.isOpen) return;
  if (e.key === 'PageDown' || (e.ctrlKey && e.key === 'ArrowRight')) { e.preventDefault(); setPage(1); return; }
  if (e.key === 'PageUp' || (e.ctrlKey && e.key === 'ArrowLeft')) { e.preventDefault(); setPage(0); return; }
  if (page !== 0) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
  else if (e.key === 'f' || e.key === 'F') openFlip(0);
});

/* ============================================================ photos */
async function loadPhotos() {
  try { photos = await (await fetch('api/photos')).json(); } catch { photos = []; }
  renderPhotos(); refreshAllTiles();
}
function renderPhotos() {
  $('#thumbGrid').innerHTML = photos.map((p, i) => `
    <div class="thumb" tabindex="0" data-i="${i}" style="animation-delay:${Math.min(i, 24) * 20}ms"><div class="tw"><img src="${esc(p.thumb || p.src)}" alt="" loading="lazy"></div></div>`).join('');
  $('#photoCount').textContent = photos.length;
}
const grid = $('#thumbGrid');
let lastTap = { i: -1, t: 0 };
grid.addEventListener('click', e => {
  const t = e.target.closest('.thumb'); if (!t || t.classList.contains('uploading')) return;
  const i = +t.dataset.i, now = Date.now();
  $$('.thumb', grid).forEach(x => x.classList.toggle('sel', x === t));
  if (isMobile() || (lastTap.i === i && now - lastTap.t < 400)) openFlip(i);
  lastTap = { i, t: now };
});
grid.addEventListener('keydown', e => { if (e.key === 'Enter') { const t = e.target.closest('.thumb'); if (t) openFlip(+t.dataset.i); } });
$('#btnFlip').addEventListener('click', () => openFlip(+($('.thumb.sel', grid)?.dataset.i || 0)));
$('#btnShow').addEventListener('click', () => openViewer(+($('.thumb.sel', grid)?.dataset.i || 0), true));
$('#btnUpload').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', e => { upload([...e.target.files]); e.target.value = ''; });

const dz = $('#dropzone');
let dragDepth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragDepth++; openWin('photos'); dz.classList.add('drag'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dz.classList.remove('drag'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; dz.classList.remove('drag');
  const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
  if (files.length) upload(files);
});

async function shrink(file) {
  if (file.type === 'image/gif' || !window.createImageBitmap) return file;
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 3e6) { bmp.close?.(); return file; }
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
    return await new Promise(r => cv.toBlob(b => r(b || file), 'image/jpeg', 0.9));
  } catch { return file; }
}
async function postPhoto(f) {
  const body = await shrink(f);
  const r = await fetch('api/photos', { method: 'POST', body, headers: { 'X-Title': encodeURIComponent(f.name.replace(/\.[^.]+$/, '')), 'Content-Type': 'application/octet-stream' } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}
async function upload(files) {
  if (!files.length) return;
  openWin('photos');
  const temps = files.map(f => {
    const el = document.createElement('div');
    el.className = 'thumb uploading';
    el.innerHTML = `<div class="tw"><img alt=""></div>`;
    el.querySelector('img').src = URL.createObjectURL(f);
    grid.prepend(el); return el;
  });
  let ok = 0, fail = '';
  for (const f of files) { try { await postPhoto(f); ok++; } catch (err) { fail = err.message; } }
  temps.forEach(t => URL.revokeObjectURL(t.querySelector('img').src));
  await loadPhotos();
  if (ok) toast(`+${ok}`); if (fail) toast(fail);
  buddy.react(fail && !ok ? 'upload-fail' : 'upload', { n: ok });
}

/* ============================================================ Flip 3D */
let flipList = [];
const flip = createFlip({
  root: $('#flip'), world: $('#flipWorld'), title: $('#flipTitle'),
  onOpen: i => openViewer(i, false, flipList),
  onClose: () => setTimeout(syncShell, 320),
});
function openFlip(i = 0, list = photos) {
  if (!list.length) return;
  flipList = list; flip.show(list, i); syncShell();
}
$('#flipClose').addEventListener('click', () => flip.close());

/* ============================================================ viewer */
const viewer = (() => {
  const root = $('#viewer'), A = $('#pvImgA'), B = $('#pvImgB');
  let list = [], i = 0, front = A, rot = 0, timer = 0;
  function show(n, instant) {
    if (!list.length) return;
    i = mod(n, list.length); rot = 0;
    const p = list[i], back = front === A ? B : A;
    back.style.transform = ''; back.style.opacity = 0;
    back.onload = () => { back.style.opacity = 1; front.style.opacity = 0; front = back; };
    back.src = p.src;
    if (instant) front.style.opacity = 0;
    $('#pvTitle').textContent = p.title;
    $('#pvDelete').hidden = !!p.builtin;
  }
  function play(on) { root.classList.toggle('playing', on); clearInterval(timer); if (on) timer = setInterval(() => show(i + 1), 3200); }
  function open(n, slideshow, l) { list = l; root.hidden = false; show(n, true); play(!!slideshow); }
  function close() { play(false); root.hidden = true; if (flip.isOpen) flip.update(flipList); }
  $('#pvPrev').onclick = () => show(i - 1);
  $('#pvNext').onclick = () => show(i + 1);
  $('#pvPlay').onclick = () => play(!root.classList.contains('playing'));
  $('#pvRotate').onclick = () => { rot += 90; front.style.transform = `rotate(${rot}deg)`; };
  $('#pvClose').onclick = close;
  $('#pvProfile').onclick = () => { setProfile(list[i].thumb || list[i].src); toast('✓'); };
  $('#pvDelete').onclick = async () => {
    const p = list[i]; if (p.builtin || !confirm('삭제할까요?')) return;
    await fetch('api/photos/' + p.id, { method: 'DELETE' }); speakSoon('delete');
    await loadPhotos();
    list = list.filter(x => x.id !== p.id); flipList = flipList.filter(x => x.id !== p.id);
    if (!list.length) return close();
    show(Math.min(i, list.length - 1), true);
  };
  // swipe
  const cv = $('#pvCanvas'); let sx = null;
  cv.addEventListener('pointerdown', e => { sx = e.clientX; });
  cv.addEventListener('pointerup', e => {
    if (sx == null) return; const dx = e.clientX - sx; sx = null;
    if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1));
    else if (root.classList.contains('playing')) play(false);
  });
  addEventListener('keydown', e => {
    if (root.hidden) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') show(i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') show(i - 1);
    else if (e.key === ' ') { e.preventDefault(); play(!root.classList.contains('playing')); }
  }, true);
  return { open, close };
})();
function openViewer(i, slideshow = false, list = photos) { if (list.length) viewer.open(i, slideshow, list); }

/* ============================================================ guestbook */
async function loadGuestbook() {
  let list = [];
  try { list = await (await fetch('api/guestbook')).json(); } catch {}
  guests = list;
  $('#gbList').innerHTML = list.map((g, k) => `
    <li class="gb-item" style="animation-delay:${k * 40}ms"><header><span>${esc(g.mood)}</span><b>${esc(g.name)}</b><small>${new Date(g.date).toLocaleDateString('ko-KR')}</small></header><p>${esc(g.text)}</p></li>`).join('');
}
$('#gbForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, data = Object.fromEntries(new FormData(f));
  const r = await fetch('api/guestbook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) return toast((await r.json().catch(() => ({}))).error || '!');
  f.text.value = ''; store.set('gbName', data.name);
  await loadGuestbook(); buddy.react('guest');
});
$('#gbForm').name.value = store.get('gbName', '');

/* ============================================================ profile */
function profileSrc() { const v = store.get('profile', ''); return v && !v.includes('Koala') ? v : 'img/photos/thumb/05-Tulips.jpg'; }
function setProfile(src) { store.set('profile', src); $$('.profile-src').forEach(i => { i.src = src; }); }
setProfile(profileSrc());
$('#profilePhoto').addEventListener('click', () => $('#profileInput').click());
$('#profileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const p = await postPhoto(f); setProfile(p.src); await loadPhotos(); } catch (err) { toast(err.message); }
});
const mood = $('#mood'); mood.value = store.get('mood', mood.value); mood.addEventListener('change', () => store.set('mood', mood.value));
{ const intro = $('#intro'), v = store.get('intro'); if (v) intro.textContent = v; intro.addEventListener('input', () => store.set('intro', intro.textContent)); }
(async () => {
  try {
    let v = JSON.parse(sessionStorage.getItem('aero.visit') || 'null');
    if (!v) { v = await (await fetch('api/visit', { method: 'POST' })).json(); sessionStorage.setItem('aero.visit', JSON.stringify(v)); }
    $('#today').textContent = v.today.toLocaleString(); $('#total').textContent = v.total.toLocaleString();
    setMeters(v);
  } catch {}
})();

/* ============================================================ buddy */
const buddy = createAssistant({
  root: $('#buddy'),
  button: $('#buddyCharacter'),
  canvas: $('#buddyCanvas'),
  options: $('#buddyOptions'),
  picker: $('#buddyPicker'),
  initial: store.get('assistant', 'rover'),
  onSelect: id => store.set('assistant', id),
});

/* ============================================================ 추억 광장 */
const plaza = createPlaza({
  root: $('#plaza'),
  getPhotos: () => photos,
  getFriends: () => guests,
  ownerName: () => (store.get('intro', '') || '').trim().split(/\s+/)[0]?.slice(0, 8) || '나',
  onPhoto: (i, list) => openViewer(i, false, list),
  onClose: () => setTimeout(syncShell, 0),
});
async function openPlaza() {
  if (!guests.length) await loadGuestbook();
  plaza.open(); syncShell();
}

/* ============================================================ toast */
let toastTimer = 0;
function toast(title) {
  const t = $('#toast');
  $('#toastTitle').textContent = title;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ============================================================ boot */
setWallpaper(currentWall().id);
setPage(store.get('page', 0), { instant: true });
loadPhotos();
loadGuestbook();
booted = true;
addEventListener('resize', () => { m.rendered = null; });
