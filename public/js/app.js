import { createFlip } from './flip3d.js';
import { createAssistant } from './assistant.js';
import { createPlaza, avatarSVG, defaultMii, resolveMiiConfig, MII_PALETTES, MII_LIMITS } from './plaza.js';
import { hydrateMiiSVG, renderMiiHead } from './ffl-mii.js';
import { createMusicCenter } from './music.js';
import { createWMP } from './wmp.js';
import { createIE6 } from './ie6.js';
import { createPictoChat } from './pictochat.js';
import { createDsiCamera } from './dsi-camera.js';
import { sfx } from './sfx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const basePrefix = (() => {
  const m = location.pathname.match(/^(\/(?:abs)?proxy\/\d+)/);
  return m ? m[1] : '';
})();
const isHappyNewYearPath = () => /^\/happynewyear\/?$/.test(location.pathname.slice(basePrefix.length));
const happyNewYearUrl = () => (basePrefix || '') + '/happynewyear';
const homeUrl = () => (basePrefix || '') + '/';
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('aero.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('aero.' + k, JSON.stringify(v)); } catch {} },
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PICTO_NAME_KEY = 'aero.pcName';
// Nintendo DS firmware favorite colors and the same name hash as PictoChat.
const DS_COLORS = [
  '#63849c', '#bd4a00', '#ff0018', '#ff8cff', '#ff9400', '#f7e700', '#adff00', '#00ff00',
  '#00a539', '#4ade8c', '#31bdf7', '#005af7', '#000094', '#8c00d6', '#d600ef', '#ff0094',
];
function pictoColor(name) {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return DS_COLORS[(hash ^ (hash >>> 16)) & 15];
}
const chatColor = ({ name, color }) => DS_COLORS.includes(color) ? color : pictoColor(name);
function readPictoName() {
  try { return localStorage.getItem(PICTO_NAME_KEY) || ''; } catch { return ''; }
}
const isMobile = () => matchMedia('(max-width: 760px), (max-height: 520px)').matches;
const shell = $('#shell');
let photos = [];
let booted = false;
let currentUser = null;
window.__aeroUser = null;
const userColorHex = u => (Number.isInteger(u?.colorIndex) && u.colorIndex >= 0 && u.colorIndex < DS_COLORS.length)
  ? DS_COLORS[u.colorIndex]
  : (u?.name ? pictoColor(u.name) : DS_COLORS[0]);

/* ============================================================ welcome */
const welcome = $('#welcome');
const dismissWelcome = () => { welcome.classList.add('out'); setTimeout(() => welcome.remove(), 1000); };
setTimeout(dismissWelcome, 1400);
welcome.addEventListener('click', () => { sfx.open(); dismissWelcome(); });

/* ============================================================ Nintendo mood pills helper */
function initMoodPills(container, onChange) {
  if (!container) return;
  const hiddenInput = container.querySelector('input[type="hidden"]');
  container.addEventListener('click', e => {
    const b = e.target.closest('.mpill'); if (!b) return;
    sfx.tick();
    $$('.mpill', container).forEach(x => x.classList.toggle('on', x === b));
    if (hiddenInput) hiddenInput.value = b.dataset.val;
    onChange?.(b.dataset.val);
  });
}
initMoodPills($('#gbForm .mood-pills'));
$$('#fpCommentForm .mood-pills').forEach(pills => { pills.style.display = 'none'; });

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
  if (booted) buddy.react();
  $$('.wall-opt').forEach(b => b.classList.toggle('on', b.dataset.id === w.id));
  refreshTile('backgrounds');
}
$('#wallGrid').innerHTML = WALLS.map(w => `<button class="wall-opt" data-id="${w.id}" style="background-image:url(${w.thumb})" aria-label="${w.id}"><span class="w-brk"><i></i><i></i><i></i><i></i></span></button>`).join('');
$('#wallGrid').addEventListener('click', e => { const b = e.target.closest('.wall-opt'); if (b) { sfx.click(); setWallpaper(b.dataset.id); } });
const currentWall = () => WALLS.find(w => w.id === store.get('wall', WALLS[0].id)) || WALLS[0];

/* ============================================================ bubbles */
let bubblesOn = store.get('bubbles', true);
(() => {
  const cv = $('#bubbles'), ctx = cv.getContext('2d');
  const tau = 2 * Math.PI, random = Math.random;
  const tiers = [[6, 14, .43], [15, 28, .76], [30, 48, .96]];
  const mouse = { x: -999, y: -999 }, drops = [];
  let W, H, list, last = 0, cleared = false;

  // Bake the film and the fixed light source separately. Only the film turns.
  function texture(paint) {
    const layer = document.createElement('canvas');
    layer.width = layer.height = 256;
    const c = layer.getContext('2d');
    c.translate(128, 128);
    paint(c);
    return layer;
  }
  const film = texture(c => {
    const pixels = c.createImageData(256, 256);
    const colors = [[110,245,255], [90,225,255], [235,130,255], [195,255,175]];
    for (let i = 0; i < pixels.data.length; i += 4) {
      const x = (i / 4 % 256 - 127.5) / 112, y = ((i >> 10) - 127.5) / 112;
      const r = Math.hypot(x, y);
      if (r < .68 || r > 1.14) continue;
      const a = Math.atan2(y, x);
      const incidence = Math.sqrt(Math.max(0, 1 - r * r));
      const phase = 2 * a + .8 * Math.sin(3 * a) + incidence * (11 + 2 * Math.sin(a));
      const hue = mod(phase * 4 / tau, 4), k = Math.floor(hue);
      for (let j = 0; j < 3; j++) {
        const v = colors[k][j];
        pixels.data[i+j] = v + (colors[(k+1)%4][j] - v) * (hue-k);
      }
      const fresnel = ((r - .68) / .32) ** 2;
      pixels.data[i+3] = 255 * (r > 1 ? .16 * Math.exp((1-r)*32)
        : fresnel * (.47 + .19 * Math.cos(phase * 2) + .12 * Math.sin(3*a)));
    }
    c.putImageData(pixels, 0, 0);
  });
  const light = texture(c => {
    function crescent(angle, color, alpha, width) {
      c.save();
      c.rotate(angle);
      const g = c.createLinearGradient(-72, 0, 72, 0);
      for (const [f, intensity] of [[0,0],[.3,.55],[.49,1],[.7,.35],[1,0]]) {
        g.addColorStop(f, `rgba(${color},${alpha * intensity})`);
      }
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, 104, -Math.PI/2 - .76, -Math.PI/2 + .76);
      c.bezierCurveTo(36, -114 + width, -36, -114 + width, -72, -75);
      c.fill();
      c.restore();
    }
    crescent(-.72, '222,251,255', .32, 23);
    crescent(-.72, '255,255,255', .98, 9);
    crescent(2.39, '80,240,255', .38, 25);
    crescent(2.39, '182,255,255', .76, 11);
    c.translate(-51, -81);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 16);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = glow;
    c.fillRect(-16, -16, 32, 32);
    c.fillStyle = '#fff';
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 3 : 12;
      c.lineTo(Math.cos(i*tau/8)*r, Math.sin(i*tau/8)*r);
    }
    c.fill();
  });

  // Pre-filter smaller copies so a subpixel highlight doesn't flicker as it moves.
  function mipmaps(layer) {
    const levels = [layer];
    for (let size = 128; size >= 16; size /= 2) {
      const copy = document.createElement('canvas');
      copy.width = copy.height = size;
      copy.getContext('2d').drawImage(levels[0], 0, 0, size, size);
      levels.unshift(copy);
    }
    return levels;
  }
  const films = mipmaps(film), lights = mipmaps(light);
  function spawn(tier, initial) {
    const [min, max, opacity] = tiers[tier], r = min + random() * (max - min);
    return { tier, r, opacity, x: random()*W, y: initial ? random()*H : H + r*1.2,
      phase: random()*tau, age: 0, rise: 9 + tier*6 + random()*9, vx: 0, vy: 0 };
  }
  function resize() {
    const d = Math.min(2, devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (W && H) for (const b of list) { b.x *= w/W; b.y *= h/H; }
    W = w; H = h;
    cv.width = W*d; cv.height = H*d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const n = Math.round(clamp(W/60, 8, 24));
    if (list?.length !== n) list = Array.from({ length: n }, (_, i) =>
      spawn(i >= n - Math.round(n/11) ? 2 : i < n*.52 ? 0 : 1, true));
  }
  resize();
  addEventListener('resize', resize);
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  const forgetPointer = () => { mouse.x = mouse.y = -999; };
  document.addEventListener('pointerleave', forgetPointer);
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') forgetPointer(); });
  const paused = () => !bubblesOn || document.hidden || document.body.classList.contains('covered');
  addEventListener('pointerdown', e => {
    if (paused() || e.button || !e.target.matches('#shell,#pages,.page,.desk-scroll,#deskIcons,#mcHome,#wallpaper,#bubbles')) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (Math.hypot(e.clientX-b.x, e.clientY-b.y) > b.r+3) continue;
      for (let j = 0; j < 6; j++) {
        const a = (j+random()*.5)*tau/6, dx = Math.cos(a), dy = Math.sin(a);
        drops.push({ x: b.x+dx*b.r, y: b.y+dy*b.r, vx: dx*45, vy: dy*45, life: 1 });
      }
      list[i] = spawn(b.tier, false);
      break;
    }
  });

  function draw(t) {
    requestAnimationFrame(draw);
    const dt = Math.min(.05, (t-last)/1000); last = t;
    if (paused()) {
      if (!cleared) ctx.clearRect(0, 0, W, H);
      cleared = true;
      return;
    }
    cleared = false;
    ctx.clearRect(0, 0, W, H);
    for (const b of list) {
      b.age += dt;
      const p = b.phase + b.age, r = b.r;
      const dx = b.x-mouse.x, dy = b.y-mouse.y, dist = Math.hypot(dx, dy);
      const push = 340 * Math.max(0, 1-dist/(115+r)) ** 2 * dt / Math.max(1, dist);
      const drag = Math.exp(-2.4*dt);
      b.vx = (b.vx + dx*push)*drag;
      b.vy = (b.vy + dy*push)*drag;
      b.x += (b.vx + 9*Math.sin(p*.71) + 4*Math.sin(1.37*p+b.phase))*dt;
      b.y += (b.vy-b.rise)*dt;
      if (b.y < -1.2*r || b.x < -1.2*r || b.x > W+1.2*r) {
        Object.assign(b, spawn(b.tier, false));
        continue;
      }
      const wobble = .025*Math.sin(p*1.6), size = r*128/112;
      const level = clamp(Math.ceil(Math.log2(size * cv.width / W / 8)), 0, 4);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(1+wobble, 1-wobble);
      ctx.globalAlpha = b.opacity;
      ctx.save();
      ctx.rotate(b.phase + .19*b.age + .18*Math.sin(.6*p));
      ctx.drawImage(films[level], -size, -size, size*2, size*2);
      ctx.restore();
      ctx.lineWidth = .8;
      ctx.strokeStyle = 'rgba(224,255,255,.48)';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, tau); ctx.stroke();
      ctx.drawImage(lights[level], -size, -size, size*2, size*2);
      ctx.restore();
    }
    for (let i = drops.length-1; i >= 0; i--) {
      const d = drops[i];
      d.life -= dt*2;
      if (d.life <= 0) { drops.splice(i, 1); continue; }
      d.x += d.vx*dt; d.y += d.vy*dt; d.vy += 115*dt;
      ctx.fillStyle = `rgba(210,255,255,${d.life})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, 1.8*d.life, 0, tau); ctx.fill();
    }
  }
  requestAnimationFrame(draw);
  const t = $('#bubbleToggle'); t.checked = bubblesOn;
  t.addEventListener('change', () => { sfx.tick(); bubblesOn = t.checked; store.set('bubbles', bubblesOn); });
})();

/* ============================================================ XMB-style wave */
let waveOn = store.get('wave', true);
(() => {
  const cv = $('#xmb'), ctx = cv.getContext('2d');
  let W = 0, H = 0;
  const resize = () => { const d = Math.min(1.5, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  resize(); addEventListener('resize', resize);
  const LINES = 28;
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
      const a = 0.055 + Math.sin(k * Math.PI) * 0.17;
      ctx.strokeStyle = `rgba(${165 + k * 65 | 0}, ${225 + k * 28 | 0}, 255, ${a})`;
      ctx.lineWidth = 1 + Math.sin(k * Math.PI) * 0.85;
      ctx.stroke();
    }
  })(0);
  const t = $('#waveToggle'); t.checked = waveOn;
  t.addEventListener('change', () => { sfx.tick(); waveOn = t.checked; store.set('wave', waveOn); });
})();

/* ============================================================ clock */
(() => {
  const el = $('#mcClock');
  const elTime = $('#mcClockTime');
  const elDate = $('#mcClockDate');
  const tray = $('#trayClock'), H = $('#gcH'), M = $('#gcM'), S = $('#gcS');
  $('#gcTicks').innerHTML = Array.from({ length: 60 }, (_, i) => {
    const a = i * 6 * Math.PI / 180, big = i % 5 === 0, r1 = big ? 38 : 42, r2 = 45;
    return `<line x1="${60 + Math.sin(a) * r1}" y1="${60 - Math.cos(a) * r1}" x2="${60 + Math.sin(a) * r2}" y2="${60 - Math.cos(a) * r2}" stroke="${big ? '#2a3846' : '#8a96a3'}" stroke-width="${big ? 2.4 : 1}" stroke-linecap="round"/>`;
  }).join('');
  const tick = () => {
    const d = new Date();
    const timeStr = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
    const dateStr = d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
    if (elTime) elTime.textContent = timeStr;
    if (elDate) elDate.textContent = dateStr;
    el.dateTime = d.toISOString();
    tray.textContent = timeStr + '\n' + d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\.$/, '');
    const s = d.getSeconds(), mi = d.getMinutes() + s / 60, h = (d.getHours() % 12) + mi / 60;
    H.setAttribute('transform', `rotate(${h * 30} 60 60)`); M.setAttribute('transform', `rotate(${mi * 6} 60 60)`); S.setAttribute('transform', `rotate(${s * 6} 60 60)`);
  };
  tick(); setInterval(tick, 1000);
})();

/* ============================================================ pivot (새로운 시작 / 바탕화면) */
const pages = [$('#pageStart'), $('#pageDesk')];
let page = -1;
function setPage(i, { instant = false } = {}) {
  i = i ? 1 : 0;
  if (i === page) return;
  const prev = page; page = i;
  if (prev >= 0 && !instant) sfx.flip();
  pages.forEach((p, k) => {
    p.style.setProperty('--away', (k < i ? -40 : 40) + '%');
    if (instant) p.style.transition = 'none';
    p.classList.toggle('away', k !== i);
    p.setAttribute('aria-hidden', String(k !== i));
    if (instant) { void p.offsetWidth; p.style.transition = ''; }
  });
  const heads = $('#pivotHeads'), hs = $$('.pivot-h', heads);
  hs.forEach(h => { const on = +h.dataset.page === i; h.classList.toggle('on', on); h.classList.toggle('glow', on); h.setAttribute('aria-selected', String(on)); h.style.order = on ? 0 : 1; });
  if (prev >= 0 && !instant) { heads.classList.remove('slide'); void heads.offsetWidth; heads.classList.add('slide'); }
  shell.classList.toggle('on-desk', i === 1);
  const assistant = $('#buddy');
  (i === 1 ? pages[1] : shell).append(assistant);
  assistant.style.zIndex = i === 1 ? '35' : '';
  store.set('page', i);
  if (booted && !instant) buddy.react();
  syncShell();
}
$('#pivotHeads').addEventListener('click', e => { const h = e.target.closest('.pivot-h'); if (h) setPage(+h.dataset.page); });
{
  const top = $('.mc-top'); let sx = null;
  top.addEventListener('pointerdown', e => { if (!e.target.closest('button')) sx = e.clientX; });
  top.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) setPage(dx < 0 ? page + 1 : page - 1); });
}

/* ============================================================ windows (live on the desktop) */
let zTop = 40;
const wins = Object.fromEntries($$('.window[data-app]').map(w => [w.dataset.app, w]));
const WIN_META = {
  music: { label: '음악', ico: 'ico-music', hue: '90,185,255' },
  wmp: { label: 'Media Player', ico: 'ico-wmp', hue: '255,150,45' },
  ie6: { label: 'Internet Explorer', ico: 'ico-ie6', hue: '75,185,255' },
  pictochat: { label: 'PictoChat', ico: 'ico-pictochat', hue: '120,160,210' },
  camera: { label: '카메라', ico: 'ico-dsicam', hue: '0,155,155' },
  photos: { label: '사진 폴더', ico: 'ico-album', hue: '90,170,255' },
  guest: { label: '방명록', ico: 'ico-guest', hue: '230,150,80' },
  profile: { label: '프로필', ico: 'ico-hompy', hue: '90,190,255' },
  backgrounds: { label: '배경화면', ico: 'ico-wall', hue: '220,170,90' },
};
const openStack = [];
const minimized = new Set();
const topWin = () => [...openStack].reverse().find(id => !minimized.has(id));
function placeWin(w) {
  if (isMobile()) return;
  const r = w.getBoundingClientRect(), topH = $('.mc-top').offsetHeight, barH = $('#taskbar').offsetHeight;
  const n = openStack.filter(id => !minimized.has(id)).length;
  const cascade = (n % 5) * 24;
  w.style.left = Math.max(8, Math.round((innerWidth - r.width) / 2) - 36 + cascade) + 'px';
  w.style.top = Math.max(topH + 6, Math.round(topH + (innerHeight - topH - barH - r.height) / 2) - 18 + cascade) + 'px';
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
  try { visitTrack.app(id); } catch {} // 방문 세션에 '열어 본 창' 기록 (초기화 전 호출이면 건너뜀)
  if (page !== 1) setPage(1);
  if (minimized.has(id)) return restoreWin(id);
  if (w.hidden || w.classList.contains('closing')) {
    clearTimeout(closeTimers.get(id));
    sfx.open();
    w.hidden = false; w.classList.remove('closing', 'opening', 'minimizing'); void w.offsetWidth; w.classList.add('opening');
    placeWin(w);
  }
  focusWin(id);
}
const closeTimers = new Map();
let inHappyNewYear = false;
function exitHappyNewYearFullscreen() {
  if (!inHappyNewYear && !isHappyNewYearPath() && !$('#shell')?.classList.contains('hny-fullscreen')) return false;
  inHappyNewYear = false;
  $('#shell')?.classList.remove('hny-fullscreen');
  if (isHappyNewYearPath()) history.pushState({}, '', homeUrl());
  return true;
}
function closeWin(id) {
  const w = wins[id]; if (!w || (w.hidden && !minimized.has(id))) return;
  sfx.close();
  let returnToStart = false;
  if (id === 'wmp') {
    wmp.close();
    if (exitHappyNewYearFullscreen()) returnToStart = true;
  }
  if (id === 'music') musicCenter.close();
  if (id === 'ie6') ie6.close();
  if (id === 'pictochat') pictoChat.close();
  minimized.delete(id);
  w.classList.add('closing');
  if (id === 'camera') dsiCameraApp.close();
  clearTimeout(closeTimers.get(id));
  closeTimers.set(id, setTimeout(() => {
    w.hidden = true;
    w.classList.remove('closing', 'maximized');
    closeTimers.delete(id);
  }, 220));
  const i = openStack.indexOf(id); if (i >= 0) openStack.splice(i, 1);
  syncShell();
  if (returnToStart) setPage(0);
}
function taskVector(id, w) {
  const b = $(`.tb-task[data-id="${id}"]`), r = w.getBoundingClientRect();
  if (!b) return;
  const t = b.getBoundingClientRect();
  w.style.setProperty('--mx', Math.round(t.left + t.width / 2 - (r.left + r.width / 2)) + 'px');
  w.style.setProperty('--my', Math.round(t.top - (r.top + r.height / 2)) + 'px');
}
function minimizeWin(id) {
  if (id === 'wmp') exitHappyNewYearFullscreen();
  const w = wins[id]; if (!w || w.hidden || minimized.has(id)) return;
  sfx.tick();
  if (id === 'pictochat') pictoChat.close();
  taskVector(id, w);
  minimized.add(id); w.classList.remove('opening', 'restoring'); w.classList.add('minimizing');
  if (id === 'camera') dsiCameraApp.close();
  setTimeout(() => { if (minimized.has(id)) { w.hidden = true; w.classList.remove('minimizing'); } }, 300);
  syncShell();
}
function restoreWin(id) {
  const w = wins[id]; if (!w) return;
  sfx.open();
  minimized.delete(id);
  w.classList.remove('minimizing'); w.hidden = false; taskVector(id, w);
  w.classList.remove('restoring'); void w.offsetWidth; w.classList.add('restoring');
  focusWin(id);
  if (id === 'pictochat') openPictoChat();
  if (id === 'camera') dsiCameraApp.open();
}
function syncShell() {
  shell.classList.toggle('in-app', flip.isOpen);
  document.body.classList.toggle('covered', flip.isOpen || plaza.isOpen);
  $('#mcBack').hidden = !(flip.isOpen || plaza.isOpen);
  const top = topWin();
  for (const [id, w] of Object.entries(wins)) w.classList.toggle('active', id === top);
  renderTasks();
}
function back() {
  if (!$('#viewer').hidden) return viewer.close();
  if (flip.isOpen) return flip.isInspecting ? flip.setInspect(false) : flip.close();
  if (plaza.isOpen && $('#miiMaker')?.hidden === false) return $('#miiCloseBtn').click();
  if (plaza.isOpen) return plaza.cardOpen ? plaza.closeCard() : plaza.close();
  if (page === 1) return setPage(0);
}
$('#mcBack').addEventListener('click', () => { sfx.click(); back(); });

function attachResizeHandles(w) {
  function startResize(event) {
    if (event.button !== 0 || !event.isPrimary || isMobile() || w.classList.contains('resizing')) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const { dir } = handle.dataset;
    const { pointerId, clientX, clientY } = event;
    w.classList.remove('maximized');
    const bottom = innerHeight - $('#taskbar').offsetHeight;
    const width = clamp(w.offsetWidth, 420, innerWidth);
    const height = clamp(w.offsetHeight, 320, bottom);
    const left = clamp(w.offsetLeft, 0, innerWidth - width);
    const top = clamp(w.offsetTop, 0, bottom - height);
    const right = left + width;
    const base = top + height;

    handle.setPointerCapture(pointerId);
    w.classList.add('resizing');
    function move(e) {
      if (e.pointerId !== pointerId) return;
      const dx = Math.round(e.clientX - clientX), dy = Math.round(e.clientY - clientY);
      const x = dir.includes('w') ? clamp(left + dx, 0, right - 420) : left;
      const y = dir.includes('n') ? clamp(top + dy, 0, base - 320) : top;
      const endX = dir.includes('e') ? clamp(right + dx, left + 420, innerWidth) : right;
      const endY = dir.includes('s') ? clamp(base + dy, top + 320, bottom) : base;
      w.style.left = x + 'px';
      w.style.top = y + 'px';
      w.style.width = endX - x + 'px';
      w.style.height = endY - y + 'px';
    }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => {
      handle.removeEventListener('pointermove', move);
      w.classList.remove('resizing');
    }, { once: true });
  }

  for (const dir of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const handle = document.createElement('div');
    handle.className = 'win-resizer';
    handle.dataset.dir = dir;
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', startResize);
    w.append(handle);
  }
  const grip = $('#ieResizeGrip', w);
  if (grip) {
    grip.dataset.dir = 'se';
    grip.addEventListener('pointerdown', startResize);
  }
}

for (const w of Object.values(wins)) {
  const id = w.dataset.app, bar = $('.titlebar', w);
  if ($('.cb-max', w)) attachResizeHandles(w);
  w.addEventListener('pointerdown', () => { if (topWin() !== id) focusWin(id); }, true);
  $$('[data-act]', w).forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    const act = b.dataset.act;
    if (act === 'close') closeWin(id);
    else if (act === 'min') minimizeWin(id);
    else if (act === 'max') {
      if (id === 'wmp') exitHappyNewYearFullscreen();
      sfx.click();
      w.classList.toggle('maximized');
    }
  }));
  bar.addEventListener('dblclick', e => {
    if (!e.target.closest('.cb, .aq-dot, button') && ($('.cb-max', w) || $('.aq-grn', w)) && !isMobile()) {
      if (id === 'wmp') exitHappyNewYearFullscreen();
      sfx.click();
      w.classList.toggle('maximized');
    }
  });
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('.cb, .aq-dot, button') || e.button !== 0 || isMobile()) return;
    const r = w.getBoundingClientRect(), topH = $('.mc-top').offsetHeight;
    const startX = e.clientX, startY = e.clientY;
    let ox = e.clientX - r.left, oy = e.clientY - r.top;
    let dragged = false;
    const wasMax = w.classList.contains('maximized');
    bar.setPointerCapture(e.pointerId);
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!dragged) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        dragged = true;
        w.style.transition = 'none';
        if (wasMax) {
          if (id === 'wmp') exitHappyNewYearFullscreen();
          const fx = ox / Math.max(1, r.width);
          w.classList.remove('maximized');
          ox = Math.round(w.getBoundingClientRect().width * fx);
          oy = 14;
        }
      }
      w.style.left = Math.round(ev.clientX - ox) + 'px';
      w.style.top = Math.round(clamp(ev.clientY - oy, 0, innerHeight - 80)) + 'px';
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', end);
      bar.removeEventListener('pointercancel', end);
      w.style.transition = '';
      // Aero Snap ONLY when actually dragged all the way to the very top edge of the screen
      if (dragged && ev.type === 'pointerup' && ev.clientY <= 12 && ($('.cb-max', w) || $('.aq-grn', w))) {
        sfx.click();
        w.classList.add('maximized');
      }
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  });
}

/* ============================================================ taskbar */
const PINNED_TASKS = new Set(['pictochat', 'photos']);
function renderTasks() {
  const top = topWin();
  $('#tbTasks').innerHTML = Object.entries(WIN_META)
    .filter(([id]) => PINNED_TASKS.has(id) || openStack.includes(id))
    .map(([id, m]) => {
      const open = openStack.includes(id);
      return `<button class="tb-task${open ? ' open' : ''}${id === top ? ' active' : ''}" data-id="${id}" style="--hue:${m.hue}" title="${m.label}" aria-label="${m.label}"><span class="ti ${m.ico}"></span>${open ? `<span class="tl">${m.label}</span>` : ''}</button>`;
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
$('#tbOrb').addEventListener('click', () => { sfx.click(); setPage(0); });
const traySfx = $('#traySfx');
const syncSfxTray = () => {
  traySfx.classList.toggle('on', sfx.enabled);
  traySfx.textContent = sfx.enabled ? '🔊' : '🔇';
};
syncSfxTray();
traySfx.addEventListener('click', () => { sfx.toggle(); syncSfxTray(); });
$('#tbPeek').addEventListener('click', () => {
  const visible = openStack.filter(id => !minimized.has(id));
  if (visible.length) { visible.forEach(minimizeWin); $('#tbPeek').dataset.peek = visible.join(','); buddy.react(); }
  else ($('#tbPeek').dataset.peek || '').split(',').filter(id => openStack.includes(id)).forEach(restoreWin);
});

/* ============================================================ media, browser and chat */
const musicCenter = createMusicCenter({
  root: $('#win-music'),
  toast,
  onPlayState: playing => {
    $$('.tile[data-id="music"]').forEach(t => t.classList.toggle('playing', playing));
    $('#trayMusic').classList.toggle('on', playing);
  },
});
const wmp = createWMP({ root: $('#win-wmp'), toast });
const ie6 = createIE6({ root: $('#win-ie6') });
// PictoChat alerts: a logged-in user watches ONE room — the one they last entered and chatted in.
// The assistant announces new messages there from other people; clicking the balloon opens the room.
const PICTO_REMIND_MS = 2 * 60 * 1000;
let watchedPictoRoomId = null;
let lastNotifiedPcId = '';
let lastNotifiedPcAt = 0;
let inboxTimer = 0;
function notifyPictoMessage(msg, { force = false } = {}) {
  if (!currentUser || !msg || !msg.id) return;
  if (!force && msg.id === lastNotifiedPcId) return;
  if (!wins.pictochat?.hidden && !minimized.has('pictochat') && msg.roomId && pictoChat.currentRoomId() === msg.roomId) {
    lastNotifiedPcId = msg.id;
    lastNotifiedPcAt = Date.now();
    return;
  }
  lastNotifiedPcId = msg.id;
  lastNotifiedPcAt = Date.now();
  const where = msg.roomName ? `픽토챗 [${msg.roomName}]에` : '픽토챗에';
  let text;
  if (msg.secret) {
    text = `${where} 상대방이 새 채팅을 남겼습니다.`;
  } else {
    const who = msg.name || '상대방';
    if (msg.text) {
      const preview = msg.text.slice(0, 28) + (msg.text.length > 28 ? '…' : '');
      text = `${where} ${who}님이 새 채팅을 남겼습니다: ${preview}`;
    } else {
      text = `${where} ${who}님이 새 그림을 남겼습니다.`;
    }
  }
  buddy.react();
  buddy.say(text, {
    duration: 7000 + text.length * 60,
    actionHint: '클릭하여 픽토챗 열기',
    onClick: () => openPictoChatRoom(msg.roomId),
  });
}
const pictoChat = createPictoChat({
  root: $('#win-pictochat'),
  toast,
  onIncoming: msg => {
    if (currentUser && watchedPictoRoomId && msg?.roomId === watchedPictoRoomId) notifyPictoMessage(msg);
  },
  onMessageSent: info => {
    if (currentUser && info?.roomId) {
      watchedPictoRoomId = info.roomId;
      if (info.message?.id) {
        lastNotifiedPcId = info.message.id;
        lastNotifiedPcAt = Date.now();
      }
    }
  },
});
function openPictoChat() {
  pictoChat.open();
}
function openPictoChatRoom(roomId) {
  openWin('pictochat');
  if (roomId) pictoChat.openRoomById(roomId);
  else openPictoChat();
}
// Polls the server for new messages in the logged-in user's watched room.
async function checkPictoInbox() {
  if (!currentUser || document.hidden) return;
  try {
    const r = await fetch('api/pictochat/last-room-alert', { cache: 'no-store' });
    if (!r.ok || !currentUser) return;
    const data = await r.json().catch(() => null);
    if (!currentUser || data?.loggedIn === false) return;
    watchedPictoRoomId = data?.room?.id || null;
    if (data?.alert) {
      const isNew = data.alert.id !== lastNotifiedPcId;
      const dueRemind = !isNew && Date.now() - lastNotifiedPcAt >= PICTO_REMIND_MS;
      if (isNew || dueRemind) notifyPictoMessage(data.alert, { force: dueRemind });
    }
  } catch {}
}
function startInboxWatch() {
  clearInterval(inboxTimer);
  inboxTimer = 0;
  watchedPictoRoomId = null; // new session/account — the server tells us which room is watched
  lastNotifiedPcId = '';
  lastNotifiedPcAt = 0;
  if (!currentUser) return;
  checkPictoInbox();
  inboxTimer = setInterval(checkPictoInbox, 6000);
}
function stopInboxWatch() {
  clearInterval(inboxTimer);
  inboxTimer = 0;
  watchedPictoRoomId = null;
  lastNotifiedPcId = '';
  lastNotifiedPcAt = 0;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && currentUser) checkPictoInbox(); });

/* ============================================================ apps (shared by start strip + desktop icons) */
const dsiCameraApp = createDsiCamera({
  root: $('#dsiCameraStandalone'),
  mode: 'standalone',
  toast,
  onClose() {
    const w = wins.camera;
    if (w && !w.hidden && !minimized.has('camera') && !w.classList.contains('closing')) closeWin('camera');
  },
});

function openHappyNewYear({ pushUrl = true, fromGesture = false } = {}) {
  inHappyNewYear = true;
  if (pushUrl && !isHappyNewYearPath()) history.pushState({ happynewyear: true }, '', happyNewYearUrl());
  welcome.remove();
  $('#shell')?.classList.add('hny-fullscreen');
  openWin('wmp');
  wins.wmp.classList.remove('wmp-compact');
  wins.wmp.classList.add('maximized');
  wmp.openFeatured({
    id: 'happynewyear',
    title: 'Happy New Year',
    artist: 'Special Video',
    src: 'img/happynewyear-stream.mp4',
    thumb: 'img/happynewyear-thumb.jpg',
    duration: '2:35',
  }, { autoplay: true });
}

window.addEventListener('popstate', () => {
  if (isHappyNewYearPath()) openHappyNewYear({ pushUrl: false });
  else if (wins.wmp && !wins.wmp.hidden) closeWin('wmp');
});
$('#wmpCompactBtn')?.addEventListener('click', () => exitHappyNewYearFullscreen());

const APPS = {
  photos: () => openFlip(0),
  happynewyear: () => openHappyNewYear({ pushUrl: true, fromGesture: true }),
  photosFolder: () => openWin('photos'),
  wmp: () => { openWin('wmp'); wmp.open(); },
  ie6: () => { if (!requireLogin('Internet Explorer는 승인된 프로필로 로그인해야 쓸 수 있습니다')) return; openWin('ie6'); ie6.open(); },
  pictochat: () => { openWin('pictochat'); openPictoChat(); },
  camera: () => { openWin('camera'); dsiCameraApp.open(); },
  music: () => { openWin('music'); musicCenter.open(); },
  guest: () => { openWin('guest'); loadGuestbook(); },
  profile: () => { openWin('profile'); loadAdminList(); loadAdminVisits(); },
  backgrounds: () => openWin('backgrounds'),
  plaza: () => { if (!requireLogin('광장은 승인된 프로필로 로그인해야 들어갈 수 있습니다')) return; openPlaza(); },
  flip: () => openFlip(0),
  upload: () => { if (!requireLogin('사진은 프로필 로그인 후 올릴 수 있습니다')) return; $('#fileInput').click(); },
};
const launch = id => {
  if (!APPS[id]) return;
  // 방문 세션 기록: 창이 아닌 것(사진 뷰어·광장)도 남기도록 여기서도 기록. 'photos' 아이콘은 사진 뷰어를 엶
  try { visitTrack.app(({ photos: 'flip', photosFolder: 'photos' })[id] || id); } catch {}
  return APPS[id]();
};

/* ============================================================ desktop icons */
const DESK = [
  { id: 'photos', label: '사진', ico: 'ico-album' },
  { id: 'wmp', label: 'Media Player', ico: 'ico-wmp' },
  { id: 'ie6', label: 'Internet Explorer', ico: 'ico-ie6' },
  { id: 'pictochat', label: 'PictoChat', ico: 'ico-pictochat' },
  { id: 'camera', label: '카메라', ico: 'ico-dsicam' },
  { id: 'music', label: '음악', ico: 'ico-music' },
  { id: 'plaza', label: '광장', ico: 'ico-plaza' },
  { id: 'guest', label: '방명록', ico: 'ico-guest' },
  { id: 'profile', label: '프로필', ico: 'ico-hompy' },
  { id: 'backgrounds', label: '배경화면', ico: 'ico-wall' },
];
$('#deskIcons').innerHTML = DESK.map(d => `<button class="dicon" data-id="${d.id}"><span class="di ${d.ico}"></span><span>${d.label}</span></button>`).join('');
{
  const icons = $('#deskIcons');
  const fire = b => { sfx.click(); b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch'); launch(b.dataset.id); };
  icons.addEventListener('click', e => {
    const b = e.target.closest('.dicon'); if (!b) return;
    sfx.tick();
    $$('.dicon', icons).forEach(x => x.classList.toggle('sel', x === b));
    if (isMobile() || matchMedia('(pointer: coarse)').matches) fire(b);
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
  $('#gSlides').addEventListener('click', () => { sfx.click(); openFlip(k, photos, true); });
}
function setMeters(v) {
  $('#gToday').textContent = v.today.toLocaleString(); $('#gTotal').textContent = v.total.toLocaleString();
  const ang = f => `rotate(${-135 + 270 * clamp(f, 0, 1)}deg)`;
  requestAnimationFrame(() => {
    $('#needleToday').style.transform = ang(Math.log10(1 + v.today) / 2);
    $('#needleTotal').style.transform = ang(Math.log10(1 + v.total) / 5);
  });
}

/* ============================================================ Media Center strip */
const AREAS = [
  { id: 'photos', label: 'photos' },
  { id: 'happynewyear', label: 'happy new year' },
  { id: 'wmp', label: 'media player' },
  { id: 'ie6', label: 'internet explorer' },
  { id: 'pictochat', label: 'pictochat' },
  { id: 'camera', label: 'camera' },
  { id: 'music', label: 'music' },
  { id: 'plaza', label: 'memories' },
  { id: 'guest', label: 'guestbook' },
  { id: 'profile', label: 'profile' },
  { id: 'backgrounds', label: 'backgrounds' },
  { id: 'upload', label: 'upload' },
];
const N = AREAS.length;
const track = $('#mcTrack'), strip = $('#mcStrip'), titleEl = $('#mcTitle');
const BRK = '<span class="brk"><i></i><i></i><i></i><i></i></span>';
track.innerHTML = AREAS.map((a, i) => `<button class="tile" data-id="${a.id}" data-i="${i}" aria-label="${a.label}"><span class="tile-face"></span>${BRK}</button>`).join('');
const tiles = $$('.tile', track);

function tileFace(id) {
  const p = k => photos[k % Math.max(1, photos.length)]?.thumb || photos[k % Math.max(1, photos.length)]?.src || '';
  switch (id) {
    case 'photos': return `<span class="tile-img" style="background-image:url(${p(4)})"></span><span class="tile-flip" style="position:absolute;inset:0"><img src="${p(5)}" alt=""><img src="${p(3)}" alt=""><img src="${p(1)}" alt=""></span>`;
    case 'happynewyear': return '<span class="tile-hny-bg"></span><span class="tile-hny-frame"><img src="img/happynewyear-thumb.jpg" alt=""></span>';
    case 'wmp': return `<span class="tile-wmp-bg"></span><span class="tile-ico ico-wmp"></span>`;
    case 'ie6': return `<span class="tile-ico ico-ie6"></span>`;
    case 'pictochat': return `<span class="tile-ico ico-pictochat"></span>`;
    case 'camera': return '<span class="tile-ico ico-dsicam"></span>';
    case 'plaza': return `<span class="tile-img" style="background-image:url(${p(10)});filter:saturate(1.2) brightness(1.05)"></span><span class="tile-plaza"><img src="${p(6)}" alt=""><img src="${p(11)}" alt=""><span class="tile-ico ico-plaza"></span></span>`;
    case 'upload': return `<span class="tile-ico ico-up"></span>`;
    case 'guest': return `<span class="tile-ico ico-guest"></span>`;
    case 'profile': return `<img class="profile-src" src="${esc(profileSrc())}" alt="">`;
    case 'music': return `<span class="tile-ico ico-music" style="top:38%;width:58px;height:58px"></span><span class="tile-eq" style="bottom:12%;height:42px">${'<i></i>'.repeat(7)}</span>`;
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
  const ico = $(`.tile[data-id="${id}"] .tile-ico`);
  if (ico) return getComputedStyle(ico).backgroundImage;
  const img = $(`.tile[data-id="${id}"] img`);
  return img?.getAttribute('src') ? `url(${img.getAttribute('src')})` : '';
};
$('#dsiCells').innerHTML = AREAS.map(() => '<i></i>').join('');
const refreshAllTiles = () => AREAS.forEach(a => refreshTile(a.id));

// physics: drag with inertia + spring snap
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
    d = mod(d + N / 2, N) - N / 2;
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
    if (m.shown >= 0) sfx.tick();
    m.shown = idx;
    tiles.forEach((t, i) => t.classList.toggle('sel', i === idx));
    titleEl.textContent = AREAS[idx].label;
    titleEl.style.setProperty('--dir', dir + 'px');
    titleEl.classList.remove('swap'); void titleEl.offsetWidth; titleEl.classList.add('swap');
    store.set('mcPos', idx);
  }
  const cells = $$('#dsiCells i'); if (cells.length) {
    const cw = cells[0].offsetWidth + 3;
    $('#dsiWindow').style.transform = `translateX(${(mod(m.pos, N) * cw - 3 - (36 - cw + 3) / 2 + 3).toFixed(1)}px)`;
  }
}
requestAnimationFrame(stripFrame);
const go = n => { m.target = Math.round(m.target) + n; };
const centerOn = i => { let d = mod(i - Math.round(m.pos), N); if (d > N / 2) d -= N; m.target = Math.round(m.pos) + d; };
const activate = () => { sfx.click(); launch(AREAS[mod(Math.round(m.target), N)].id); };

strip.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  m.drag = { x0: e.clientX, y0: e.clientY, pos0: m.pos, samples: [], moved: false, tile: e.target.closest('.tile') };
  m.vel = 0; m.drag.id = e.pointerId;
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
const stripUp = () => {
  const d = m.drag; if (!d) return;
  m.drag = null; strip.classList.remove('drag');
  if (!d.moved) return;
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

const scrub = $('#dsiScrub');
const scrubTo = e => {
  const r = $('#dsiCells').getBoundingClientRect();
  m.target = clamp(Math.floor((e.clientX - r.left) / (r.width / N)), 0, N - 1) + Math.round(m.pos) - mod(Math.round(m.pos), N);
};
scrub.addEventListener('pointerdown', e => { scrub.setPointerCapture(e.pointerId); scrubTo(e); scrub.onpointermove = scrubTo; });
scrub.addEventListener('pointerup', () => { scrub.onpointermove = null; });

/* ============================================================ keyboard */
addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if (e.key === 'Escape') {
    if (!$('#viewer').hidden || flip.isOpen || plaza.isOpen) back();
    else if (page === 1 && topWin()) closeWin(topWin());
    else if (!typing) back();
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
let photoReqSeq = 0;
async function loadPhotos() {
  const seq = ++photoReqSeq;
  const result = await fetch('api/photos').then(r => r.ok ? r.json() : []).catch(() => []);
  if (seq !== photoReqSeq) return;
  const previous = photos;
  photos = currentUser ? result : result.filter(photo => !photo.private);
  renderPhotos(); refreshAllTiles();
  return previous;
}
function renderPhotos() {
  $('#thumbGrid').innerHTML = photos.map((p, i) => `
    <div class="thumb" tabindex="0" data-i="${i}" style="animation-delay:${Math.min(i, 24) * 20}ms">
      <div class="tw"><img src="${esc(p.thumb || p.src)}" alt="" loading="lazy">${p.private ? '<span class="thumb-priv" title="비공개 (로그인 필요)">🔒 비공개</span>' : ''}</div>
      <div class="t-lbl">${esc(p.title || '')}</div>
    </div>`).join('');
  $('#photoCount').textContent = `${photos.length}장`;
}
const grid = $('#thumbGrid');
let lastTap = { i: -1, t: 0 };
grid.addEventListener('click', e => {
  const t = e.target.closest('.thumb'); if (!t || t.classList.contains('uploading')) return;
  sfx.tick();
  const i = +t.dataset.i, now = Date.now();
  $$('.thumb', grid).forEach(x => x.classList.toggle('sel', x === t));
  if (isMobile() || (lastTap.i === i && now - lastTap.t < 400)) openFlip(i, photos, true);
  lastTap = { i, t: now };
});
grid.addEventListener('keydown', e => { if (e.key === 'Enter') { const t = e.target.closest('.thumb'); if (t) openFlip(+t.dataset.i, photos, true); } });
$('#btnFlip').addEventListener('click', () => { sfx.click(); openFlip(+($('.thumb.sel', grid)?.dataset.i || 0)); });
$('#btnShow').addEventListener('click', () => { sfx.click(); openViewer(+($('.thumb.sel', grid)?.dataset.i || 0), true); });
$('#btnUpload').addEventListener('click', () => { if (!requireLogin('사진은 프로필 로그인 후 올릴 수 있습니다')) return; sfx.click(); $('#fileInput').click(); });
$('#fileInput').addEventListener('change', e => { uploadWithPrompt([...e.target.files]); e.target.value = ''; });

const dz = $('#dropzone');
let dragDepth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragDepth++; openWin('photos'); dz.classList.add('drag'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dz.classList.remove('drag'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; dz.classList.remove('drag');
  const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
  uploadWithPrompt(files);
});

const uploadModal = $('#uploadVisModal');
let finishUploadPrompt = null;
function promptUploadVisibility(files) {
  finishUploadPrompt?.(null);
  const previousFocus = document.activeElement;
  $('#upvisSummary').textContent = files.length === 1 ? '선택한 사진 1장의 공개 범위를 정하세요' : `선택한 사진 ${files.length}장의 공개 범위를 정하세요`;
  $('#upvisPrivate').checked = true;
  uploadModal.hidden = false;
  $('#upvisPrivate').focus();
  return new Promise(resolve => {
    finishUploadPrompt = result => {
      finishUploadPrompt = null;
      uploadModal.hidden = true;
      previousFocus?.focus();
      resolve(result);
    };
  });
}
$('#upvisForm').addEventListener('submit', e => {
  e.preventDefault();
  finishUploadPrompt?.({ isPrivate: !$('#upvisPublic').checked });
});
$('#upvisCancel').addEventListener('click', () => finishUploadPrompt?.(null));
$('#upvisClose').addEventListener('click', () => finishUploadPrompt?.(null));
uploadModal.addEventListener('click', e => { if (e.target === uploadModal) finishUploadPrompt?.(null); });
addEventListener('keydown', e => {
  if (uploadModal.hidden) return;
  e.stopImmediatePropagation();
  if (e.key === 'Escape') { e.preventDefault(); finishUploadPrompt?.(null); }
}, true);

async function uploadWithPrompt(files) {
  if (!files.length || !requireLogin('사진은 프로필 로그인 후 올릴 수 있습니다')) return;
  const choice = await promptUploadVisibility(files);
  if (choice) await upload(files, choice);
}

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
async function postPhoto(f, { isPrivate = true } = {}) {
  const body = await shrink(f);
  const r = await fetch('api/photos', { method: 'POST', body, headers: {
    'X-Title': encodeURIComponent(f.name.replace(/\.[^.]+$/, '')),
    'X-Private': isPrivate ? '1' : '0',
    'Content-Type': 'application/octet-stream',
  } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}
async function upload(files, { isPrivate }) {
  let ok = 0, fail = '';
  for (const f of files) { try { await postPhoto(f, { isPrivate }); ok++; } catch (err) { fail = err.message; } }
  const wasFullAlbum = flipList === photos;
  await loadPhotos();
  if (flip.isOpen && wasFullAlbum) {
    flipList = photos;
    flip.update(flipList);
  }
  if (ok) { sfx.chime(); toast(`사진 ${ok}장 추가`); }
  if (fail) toast(fail);
  buddy.react();
}

/* ============================================================ Flip 3D + Inspect Info & Comments Panel */
let flipList = [];
let currentPhoto = null;
let currentPhotoIdx = 0;
let commentReqSeq = 0;

function formatPhotoTime(iso) {
  if (!iso) return '날짜 정보 없음';
  try {
    const d = new Date(iso);
    return d.toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' });
  } catch { return iso; }
}

async function renderFlipPanel(photo, idx) {
  if (!photo) return;
  currentPhoto = photo;
  currentPhotoIdx = idx;
  $('#flipCounter').textContent = `${idx + 1} / ${flipList.length}`;
  $('#fpTitle').textContent = photo.title || '제목 없음';
  $('#fpTime').textContent = `🕒 ${formatPhotoTime(photo.date)}`;
  $('#fpCaption').textContent = photo.caption || '';
  $('#fpTitleInput').value = photo.title || '';
  $('#fpCaptionInput').value = photo.caption || '';
  $('#fpPrivateInput').checked = !!photo.private;
  const badge = $('#fpVisBadge');
  badge.hidden = !currentUser;
  badge.textContent = photo.private ? '🔒 비공개' : '🌐 공개';
  badge.classList.toggle('is-private', !!photo.private);
  $('#fpVisBtn').hidden = !canEditPhoto(photo);
  $('#fpVisBtn').textContent = photo.private ? '공개로 전환' : '비공개로 전환';
  $('#fpEditForm').hidden = true;
  $('#fpCaption').hidden = false;
  $('#fpDeleteBtn').hidden = !canDeletePhoto(photo);
  $('#fpEditBtn').hidden = !canEditPhoto(photo);

  const seq = ++commentReqSeq;
  $('#fpComments').innerHTML = `<li class="fp-c-empty">불러오는 중…</li>`;
  try {
    const r = await fetch(`api/photos/${encodeURIComponent(photo.id)}/comments`);
    if (!r.ok) throw new Error('Could not load comments');
    const list = await r.json();
    if (seq !== commentReqSeq) return;
    if (!list.length) {
      $('#fpComments').innerHTML = `<li class="fp-c-empty">댓글 없음</li>`;
    } else {
      $('#fpComments').innerHTML = list.map(c => `
        <li class="fp-c-item" style="--pc-col: ${chatColor(c)}">
          <div class="fp-c-head"><span class="fp-c-av pc-av" style="background-color: color-mix(in srgb, var(--pc-col) 40%, #fff); background-blend-mode: luminosity" aria-hidden="true"></span><b>${esc(c.name)}</b><time datetime="${esc(c.date)}">${esc(formatPhotoTime(c.date))}</time>${adminDeleteButton('comment', photo.id, c.id)}</div>
          <p>${esc(c.text)}</p>
        </li>`).join('');
    }
  } catch {
    if (seq === commentReqSeq) {
      $('#fpComments').innerHTML = `<li class="fp-c-empty">댓글 로드 실패</li>`;
    }
  }
}

const flip = createFlip({
  root: $('#flip'),
  world: $('#flipWorld'),
  title: $('#flipTitle'),
  panel: $('#flipPanel'),
  onStep: () => sfx.tick(),
  onFocusChange: (photo, idx) => {
    $('#flipCounter').textContent = `${idx + 1} / ${flipList.length}`;
    if (flip.isInspecting) renderFlipPanel(photo, idx);
  },
  onInspectChange: (on, photo, idx) => {
    sfx.click();
    if (on && photo) renderFlipPanel(photo, idx);
  },
  onClose: () => setTimeout(syncShell, 320),
});

function openFlip(i = 0, list = photos, startInspect = false) {
  if (!list.length) return;
  loadFlipCommentName();
  sfx.open();
  flipList = list;
  flip.show(list, i, startInspect);
  syncShell();
}

$('#flipClose').addEventListener('click', () => { sfx.close(); flip.close(); });
$('#fpClose').addEventListener('click', () => flip.setInspect(false));
$('#flipUpload').addEventListener('click', () => {
  if (!currentUser) {
    flip.close();
    requireLogin('사진은 프로필 로그인 후 올릴 수 있습니다');
    return;
  }
  sfx.click();
  $('#fileInput').click();
});
$('#flipShow').addEventListener('click', () => { sfx.click(); openViewer(flip.current(), true, flipList); });
$('#flipFolder').addEventListener('click', () => { sfx.click(); flip.close(); setTimeout(() => openWin('photos'), 260); });

async function savePhotoMeta(photo, changes) {
  const r = await fetch(`api/photos/${encodeURIComponent(photo.id)}/meta`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
  const saved = await r.json();
  if (!r.ok) throw new Error(saved.error || '저장 실패');
  photo.private = !!saved.private;
  return saved;
}

$('#fpVisBtn').addEventListener('click', async () => {
  const photo = currentPhoto;
  if (!canEditPhoto(photo)) return;
  try {
    const saved = await savePhotoMeta(photo, { private: !photo.private });
    renderPhotos();
    if (photo === currentPhoto && flip.isInspecting) renderFlipPanel(photo, currentPhotoIdx);
    sfx.chime();
    toast(saved.private ? '비공개로 변경했습니다' : '공개로 변경했습니다');
  } catch (err) { toast(err.message || '저장 실패'); }
});

// Edit photo details inside Flip 3D right panel
$('#fpEditBtn').addEventListener('click', () => {
  if (!canEditPhoto(currentPhoto)) return toast('내가 올린 사진만 편집할 수 있습니다');
  sfx.click();
  const open = $('#fpEditForm').hidden;
  $('#fpEditForm').hidden = !open;
  $('#fpCaption').hidden = open;
  if (open) {
    $('#fpPrivateInput').checked = !!currentPhoto.private;
    $('#fpCaptionInput').focus();
  }
});
$('#fpEditCancel').addEventListener('click', () => {
  sfx.tick();
  $('#fpEditForm').hidden = true;
  $('#fpCaption').hidden = false;
});
$('#fpEditForm').addEventListener('submit', async e => {
  e.preventDefault();
  const photo = currentPhoto;
  if (!photo || !canEditPhoto(photo)) return;
  const title = $('#fpTitleInput').value.trim();
  const caption = $('#fpCaptionInput').value.trim();
  try {
    const saved = await savePhotoMeta(photo, { title, caption, private: $('#fpPrivateInput').checked });
    Object.assign(photo, { title: saved.title, caption: saved.caption });
    if (photo === currentPhoto && flip.isInspecting) {
      $('#flipTitle').textContent = photo.title;
      const frontCaption = $('.fcard.front .fc-cap', $('#flipWorld'));
      if (frontCaption) frontCaption.textContent = photo.title;
      renderFlipPanel(photo, currentPhotoIdx);
    }
    sfx.chime();
    renderPhotos();
    toast('저장 완료');
  } catch (err) { toast(err.message || '저장 실패'); }
});

// Comment submit inside Flip 3D right panel
const flipCommentName = $('#fpCName');
function tintFlipCommentName() {
  const name = flipCommentName.value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 20);
  flipCommentName.style.setProperty('--pc-col', name ? pictoColor(name) : DS_COLORS[0]);
  return name;
}
function loadFlipCommentName() {
  flipCommentName.value = readPictoName() || store.get('gbName', '');
  tintFlipCommentName();
}
function saveFlipCommentName() {
  const name = tintFlipCommentName();
  try { localStorage.setItem(PICTO_NAME_KEY, name); } catch {}
  return name;
}
flipCommentName.style.borderColor = 'var(--pc-col)';
loadFlipCommentName();
flipCommentName.addEventListener('input', tintFlipCommentName);
flipCommentName.addEventListener('change', saveFlipCommentName);
$('#fpCommentForm').addEventListener('submit', async e => {
  e.preventDefault();
  const photo = currentPhoto;
  if (!photo) return;
  const f = e.target;
  const data = { name: saveFlipCommentName(), text: f.text.value.trim() };
  if (!data.name || !data.text) return;
  const r = await fetch(`api/photos/${encodeURIComponent(photo.id)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).catch(() => null);
  if (!r?.ok) return toast('댓글 등록 실패');
  sfx.chime();
  store.set('gbName', data.name);
  $('#gbForm').name.value = data.name;
  if (photo === currentPhoto && flip.isInspecting) {
    if (f.text.value.trim() === data.text) f.text.value = '';
    await renderFlipPanel(photo, currentPhotoIdx);
  }
});

$('#fpProfileBtn').addEventListener('click', () => {
  if (!currentPhoto) return;
  sfx.chime();
  setProfile(currentPhoto.thumb || currentPhoto.src, true);
  toast('프로필 사진 설정');
});
$('#fpSlideBtn').addEventListener('click', () => {
  sfx.click();
  openViewer(flip.current(), true, flipList);
});
// Owners and admins can edit and delete uploads.
// Built-in and older owner-less photos can be edited and deleted by any logged-in profile.
function canEditPhoto(photo) {
  return !!photo && !!currentUser && (currentUser.admin || !photo.ownerId || photo.ownerId === currentUser.id);
}
function canDeletePhoto(photo) {
  return !!photo && !!currentUser && (currentUser.admin || !photo.ownerId || photo.ownerId === currentUser.id);
}
async function deletePhoto(photo) {
  if (!canDeletePhoto(photo)) { toast('내가 올린 사진만 삭제할 수 있습니다'); return false; }
  const r = await fetch('api/photos/' + encodeURIComponent(photo.id), { method: 'DELETE' }).catch(() => null);
  if (!r?.ok) {
    const data = await r?.json().catch(() => null);
    toast(data?.error || '삭제 실패');
    return false;
  }
  return true;
}
$('#fpDeleteBtn').addEventListener('click', async () => {
  const p = currentPhoto;
  if (!canDeletePhoto(p) || !confirm('이 사진을 삭제할까요?')) return;
  if (!await deletePhoto(p)) return;
  sfx.close();
  buddy.react();
  await loadPhotos();
  flipList = flipList.filter(x => x.id !== p.id);
  if (!flipList.length) return flip.close();
  flip.update(flipList);
  renderFlipPanel(flipList[flip.current()], flip.current());
});

/* ============================================================ viewer (Slideshow) */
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
    $('#pvDelete').hidden = !canDeletePhoto(p);
  }
  function play(on) { root.classList.toggle('playing', on); clearInterval(timer); if (on) timer = setInterval(() => show(i + 1), 3200); }
  function open(n, slideshow, l) { list = l; root.hidden = false; show(n, true); play(!!slideshow); $('#pvClose').focus(); }
  function close() { play(false); root.hidden = true; if (flip.isOpen) { flip.update(flipList); $('#flip').focus(); } }
  function sync(syncList) {
    const id = list[i]?.id;
    list = syncList(list);
    const index = list.findIndex(photo => photo.id === id);
    for (const img of [A, B]) {
      img.onload = null;
      img.removeAttribute('src');
    }
    if (index < 0) return close();
    show(index, true);
  }
  $('#pvPrev').onclick = () => { sfx.tick(); show(i - 1); };
  $('#pvNext').onclick = () => { sfx.tick(); show(i + 1); };
  $('#pvPlay').onclick = () => { sfx.click(); play(!root.classList.contains('playing')); };
  $('#pvRotate').onclick = () => { sfx.tick(); rot += 90; front.style.transform = `rotate(${rot}deg)`; };
  $('#pvClose').onclick = () => { sfx.close(); close(); };
  $('#pvProfile').onclick = () => { sfx.chime(); setProfile(list[i].thumb || list[i].src, true); toast('프로필 사진 설정'); };
  $('#pvDelete').onclick = async () => {
    const p = list[i]; if (!canDeletePhoto(p) || !confirm('삭제할까요?')) return;
    if (!await deletePhoto(p)) return;
    buddy.react();
    await loadPhotos();
    list = list.filter(x => x.id !== p.id); flipList = flipList.filter(x => x.id !== p.id);
    if (!list.length) return close();
    show(Math.min(i, list.length - 1), true);
  };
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
  return { open, close, sync };
})();
function openViewer(i, slideshow = false, list = photos) { if (list.length) viewer.open(i, slideshow, list); }

function syncPhotoViews(previous) {
  if (!previous) return; // A newer fetch superseded this one.
  const byId = new Map(photos.map(photo => [photo.id, photo]));
  const syncList = list => list === previous ? photos : list.map(photo => byId.get(photo.id)).filter(Boolean);
  if (flip.isOpen) {
    const index = flip.current();
    const id = flipList[index]?.id;
    flipList = syncList(flipList);
    const next = flipList.findIndex(photo => photo.id === id);
    if (next < 0) {
      flip.close();
      $('#flip').hidden = true;
    } else if (next !== index) {
      flip.show(flipList, next, flip.isInspecting);
    } else {
      flip.update(flipList);
    }
  }
  if (!flip.isInspecting) {
    currentPhoto = null;
    commentReqSeq++;
    $('#fpComments').replaceChildren();
  }
  if (!$('#viewer').hidden) viewer.sync(syncList);
  if (plaza.isOpen) plaza.refresh();
}

/* ============================================================ guestbook */
async function loadGuestbook() {
  let list = [];
  try { list = await (await fetch('api/guestbook')).json(); } catch {}
  $('#gbList').innerHTML = list.map((g, k) => `
    <li class="gb-item" style="animation-delay:${k * 40}ms"><header><span>${esc(g.mood)}</span><b>${esc(g.name)}</b><small>${new Date(g.date).toLocaleDateString('ko-KR')}</small>${adminDeleteButton('guestbook', g.id)}</header><p>${esc(g.text)}</p></li>`).join('');
}
$('#gbForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, data = Object.fromEntries(new FormData(f));
  const r = await fetch('api/guestbook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) return toast((await r.json().catch(() => ({}))).error || '방명록 등록 실패');
  sfx.chime();
  f.text.value = ''; store.set('gbName', data.name);
  loadFlipCommentName();
  await loadGuestbook(); buddy.react();
});
$('#gbForm').name.value = store.get('gbName', '');

/* ============================================================ profile & auth */
const DEFAULT_AVATAR = 'img/photos/thumb/05-Tulips.jpg';
function profileSrc() {
  if (currentUser?.avatar) return currentUser.avatar;
  const v = store.get('profile', '');
  return v && !v.includes('Koala') ? v : DEFAULT_AVATAR;
}
function setProfile(src, persistServer = false) {
  const next = src || DEFAULT_AVATAR;
  store.set('profile', next);
  $$('.profile-src').forEach(i => { i.src = next; });
  refreshTile('profile');
  if (persistServer && currentUser) {
    fetch('api/auth/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar: next }),
    }).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.user && data.user.id === currentUser?.id) {
        currentUser = data.user;
        window.__aeroUser = currentUser;
        window.dispatchEvent(new CustomEvent('aero-auth-change', { detail: { user: currentUser } }));
      }
    }).catch(() => {});
  }
}
setProfile(profileSrc());

let editMoodVal = '☀';
function syncMoodPillsUI(val) {
  editMoodVal = val || '☀';
  const pills = $('#profileMoodPills');
  let activeSvg = '';
  $$('.mpill', pills).forEach(x => {
    const on = x.dataset.val === editMoodVal;
    x.classList.toggle('on', on);
    if (on) activeSvg = x.innerHTML;
  });
  const badge = $('#profileUserMood');
  if (badge) badge.innerHTML = activeSvg;
}
initMoodPills($('#profileMoodPills'), val => syncMoodPillsUI(val));

function showAuthError(msg) {
  const err = $('#authErr');
  if (!err) return;
  if (!msg) {
    err.hidden = true;
    err.textContent = '';
  } else {
    err.textContent = msg;
    err.hidden = false;
  }
}

function showLoginForm(focus = false) {
  $('#authLoginForm').hidden = false;
  $('#authRegForm').hidden = true;
  showAuthError('');
  if (focus) setTimeout(() => $('#authLoginPw')?.focus(), 50);
}

function showRegForm(focus = false) {
  $('#authRegForm').hidden = false;
  $('#authLoginForm').hidden = true;
  showAuthError('');
  if (focus) setTimeout(() => $('#authRegName')?.focus(), 50);
}

function requireLogin(message = '프로필 로그인이 필요합니다') {
  if (currentUser) return true;
  toast(message);
  openWin('profile');
  showLoginForm(true);
  return false;
}

/* ---------- admin: approve sign-ups, grant/revoke admin, delete posts ---------- */
const isAdminUser = () => !!currentUser?.admin;

async function loadAdminList() {
  if (!isAdminUser()) return;
  try {
    const r = await fetch('api/admin/accounts');
    if (!r.ok) return;
    renderAdminList((await r.json())?.accounts || []);
  } catch {}
}

function adminRow(a, actions) {
  return `<li class="admin-row">
    <span class="auth-color-dot" style="background:${userColorHex(a)}"></span>
    <b>${esc(a.name)}</b>
    ${a.admin && a.approved ? '<span class="admin-role">관리자</span>' : ''}
    ${actions}
  </li>`;
}

function renderAdminList(accounts) {
  const pending = accounts.filter(a => !a.approved);
  const members = accounts.filter(a => a.approved);
  $('#adminPendingSec').hidden = !pending.length;
  $('#adminPending').innerHTML = pending.map(a => adminRow(a, `
      <button type="button" class="w7-btn" data-admin-act="approve" data-admin-id="${esc(a.id)}">승인</button>
      <button type="button" class="w7-btn" data-admin-act="reject" data-admin-id="${esc(a.id)}">거절</button>`)).join('');
  $('#adminList').innerHTML = members.map(a => adminRow(a, a.id === currentUser?.id
    ? '<span class="admin-me">(나)</span>'
    : `<button type="button" class="w7-btn" data-admin-act="${a.admin ? 'revoke' : 'grant'}" data-admin-id="${esc(a.id)}">${a.admin ? '관리자 해제' : '관리자 지정'}</button>`)).join('');
}

$('#profileAdminPanel').addEventListener('click', async e => {
  const btn = e.target.closest('[data-admin-act]');
  if (!btn) return;
  const act = btn.dataset.adminAct;
  const name = btn.closest('.admin-row')?.querySelector('b')?.textContent || '';
  const ask = {
    approve: `${name} 프로필의 가입을 승인할까요?`,
    reject: `${name} 프로필의 가입 신청을 거절(삭제)할까요?`,
    grant: `${name} 프로필을 관리자로 지정할까요?`,
    revoke: `${name} 프로필의 관리자 권한을 해제할까요?`,
  }[act];
  if (!ask || !confirm(ask)) return;
  sfx.click();
  btn.disabled = true;
  try {
    const url = 'api/admin/accounts/' + encodeURIComponent(btn.dataset.adminId);
    const r = act === 'reject'
      ? await fetch(url, { method: 'DELETE' })
      : await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(act === 'approve' ? { approved: true } : { admin: act === 'grant' }),
      });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return toast(data.error || '변경 실패');
    renderAdminList(data.accounts || []);
    toast({ approve: '가입을 승인했습니다', reject: '가입 신청을 거절했습니다', grant: '관리자로 지정했습니다', revoke: '관리자 권한을 해제했습니다' }[act]);
  } catch { toast('변경 실패'); }
  finally { btn.disabled = false; }
});

/* ---------- admin: visitor analytics (GET api/admin/visits?days=7) ---------- */
const adminVisits = { data: null, filter: 'all', ipFilter: 'human', ipQuery: '', open: new Set(), seq: 0 };
const KST = 'Asia/Seoul';
const avxNum = n => (Number(n) || 0).toLocaleString('ko-KR');
const kstParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
  timeZone: KST, hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).formatToParts(d).map(p => [p.type, p.value]));
const kstHM = ts => {
  const d = new Date(typeof ts === 'string' && /^\d+$/.test(ts) ? Number(ts) : ts);
  if (isNaN(d)) return '--:--';
  const p = kstParts(d);
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
};
const kstDayStr = ts => {
  const d = new Date(typeof ts === 'string' && /^\d+$/.test(ts) ? Number(ts) : ts);
  if (isNaN(d)) return '';
  const p = kstParts(d);
  return `${p.month}/${p.day}`;
};
const AVX_BOT_REASONS = {
  'bot-ua': '봇 UA', 'no-ua': 'UA 없음', 'empty-ua': 'UA 없음', 'headless': '헤드리스 브라우저',
  'scanner': '취약점 스캐너', 'probe': '취약점 탐색', 'blocked-ip': '차단 IP', 'blocked-path': '차단 경로',
  'rate': '과다 요청', 'rate-limit': '과다 요청', 'datacenter': '데이터센터 IP', 'prefetch': '프리페치',
};
const avxReason = r => AVX_BOT_REASONS[r] || r || '봇';
const avxHost = ref => {
  if (!ref) return '';
  try { return new URL(ref).hostname.replace(/^www\./, ''); } catch { return String(ref); }
};

function setVisitsState(kind, msg) {
  const st = $('#avxState');
  st.hidden = kind === 'ready';
  st.dataset.kind = kind;
  st.innerHTML = kind === 'loading'
    ? `<span class="avx-prog" aria-hidden="true"><i></i></span><span class="avx-state-msg">${esc(msg || '방문 기록을 불러오는 중…')}</span>`
    : kind === 'error'
      ? `<span class="avx-state-ico err" aria-hidden="true">!</span><span class="avx-state-msg">${esc(msg || '방문 기록을 불러오지 못했습니다')}</span><button type="button" class="w7-btn avx-retry" data-avx-retry>다시 시도</button>`
      : `<span class="avx-state-ico info" aria-hidden="true">i</span><span class="avx-state-msg">${esc(msg || '아직 수집된 방문 기록이 없습니다')}</span>`;
}

async function loadAdminVisits() {
  if (!isAdminUser()) return;
  const seq = ++adminVisits.seq;
  const btn = $('#btnRefreshVisits');
  btn.disabled = true;
  $('#adminVisitsSec').classList.add('is-loading');
  // keep showing stale data during a refresh; only show the loader on first load / after errors
  if (!adminVisits.data) { $('#avxBody').hidden = true; setVisitsState('loading'); }
  try {
    const r = await fetch(`api/admin/visits?days=${encodeURIComponent($('#avxDays').value || 7)}`, { cache: 'no-store' });
    if (seq !== adminVisits.seq) return;
    if (!r.ok) {
      const err = (await r.json().catch(() => null))?.error;
      throw new Error(err || (r.status === 403 ? '관리자 권한이 필요합니다' : `불러오기 실패 (${r.status})`));
    }
    const data = await r.json();
    if (seq !== adminVisits.seq) return;
    adminVisits.data = data || {};
    renderAdminVisits();
  } catch (e) {
    if (seq !== adminVisits.seq) return;
    adminVisits.data = null;
    $('#avxBody').hidden = true;
    setVisitsState('error', e?.message && !/fetch|network|JSON/i.test(e.message) ? e.message : '');
  } finally {
    if (seq === adminVisits.seq) {
      btn.disabled = false;
      $('#adminVisitsSec').classList.remove('is-loading');
    }
  }
}

function clearAdminVisits() {
  adminVisits.seq++;
  adminVisits.data = null;
  $('#avxBody').hidden = true;
  $('#avxRecent').innerHTML = '';
  $('#avxIps').innerHTML = '';
  adminVisits.open.clear();
  $('#btnRefreshVisits').disabled = false;
  $('#adminVisitsSec').classList.remove('is-loading');
  setVisitsState('loading');
}

function renderAdminVisits() {
  const d = adminVisits.data || {};
  const t = d.today || {};
  const daily = Array.isArray(d.daily) ? d.daily : [];
  const hourly = Array.isArray(d.hourly) ? d.hourly : [];
  const recent = Array.isArray(d.recent) ? d.recent : [];
  const dev = d.devices || {};

  const hasAny = recent.length || daily.some(x => x.human || x.bot || x.blocked) ||
    hourly.some(x => x.human || x.bot) || t.humanVisits || t.botHits || t.blockedHits || t.counterTotal;
  if (!hasAny) { $('#avxBody').hidden = true; setVisitsState('empty'); return; }
  setVisitsState('ready');
  $('#avxBody').hidden = false;

  const days = Number(d.period?.days) || 7;
  if (t.day) $('#avxSub').textContent = `KST ${String(t.day).slice(5).replace('-', '/')} 기준, ${days === 1 ? '오늘' : `최근 ${days}일`}`;

  // KPI tiles
  $('#avxHuman').textContent = avxNum(t.humanVisits);
  $('#avxHumanSub').textContent = `고유 IP ${avxNum(t.uniqueHumanIps)}`;
  $('#avxBot').textContent = avxNum(t.botHits);
  $('#avxBotSub').textContent = `403 차단 ${avxNum(t.blockedHits)}`;
  $('#avxCounter').textContent = avxNum(t.counterToday);
  $('#avxCounterSub').textContent = `TOTAL ${avxNum(t.counterTotal)}`;
  const desk = Number(dev.desktop) || 0, mob = Number(dev.mobile) || 0, people = desk + mob;
  const deskPct = people ? Math.round(desk / people * 100) : 0;
  const bar = $('#avxDevBar');
  bar.classList.toggle('empty', !people);
  bar.querySelector('.d').style.width = people ? `${deskPct}%` : '0';
  bar.querySelector('.m').style.width = people ? `${100 - deskPct}%` : '0';
  bar.parentElement.title = people ? `데스크톱 ${deskPct}% / 모바일 ${100 - deskPct}%${dev.bot ? ` / 봇 ${avxNum(dev.bot)}` : ''}` : '';
  $('#avxDevSub').textContent = `데스크톱 ${avxNum(desk)} / 모바일 ${avxNum(mob)}`;
  $('#avxDwell').textContent = t.sessions ? avxDur(t.avgActive) : '-';
  $('#avxDwellSub').textContent = t.sessions ? `세션 ${avxNum(t.sessions)} · 최장 ${avxDur(t.maxActive)}` : '체류 기록 없음';
  $('#avxDwell').parentElement.title = d.period?.sessions ? `기간 전체 세션 ${avxNum(d.period.sessions)}개, 평균 체류 ${avxDur(d.period.avgActive)}` : '';

  // 24h chart (stacked: human on the baseline, bot above)
  const hours = Array.from({ length: 24 }, (_, h) => {
    const x = hourly.find(v => Number(v.hour) === h) || {};
    return { h, human: Number(x.human) || 0, bot: Number(x.bot) || 0 };
  });
  const peak = Math.max(1, ...hours.map(x => x.human + x.bot));
  const nowH = Number(kstParts(new Date()).hour) % 24;
  const isToday = !t.day || t.day === new Intl.DateTimeFormat('en-CA', { timeZone: KST }).format(new Date());
  $('#avxChart').innerHTML = hours.map(x => {
    const tot = x.human + x.bot;
    const hp = x.human / peak * 100, bp = x.bot / peak * 100;
    const tip = `${String(x.h).padStart(2, '0')}:00–${String(x.h).padStart(2, '0')}:59 (사람 ${x.human}, 봇 ${x.bot})`;
    return `<div class="avx-col${isToday && x.h === nowH ? ' now' : ''}${isToday && x.h > nowH ? ' future' : ''}" title="${esc(tip)}">
      <div class="avx-stack" style="height:${tot ? Math.max(hp + bp, 4) : 0}%">
        ${x.bot ? `<i class="b" style="flex:${x.bot}"></i>` : ''}${x.human ? `<i class="h" style="flex:${x.human}"></i>` : ''}
      </div></div>`;
  }).join('');
  const peakHour = hours.reduce((a, b) => (b.human + b.bot > a.human + a.bot ? b : a));
  $('#avxPeak').textContent = peakHour.human + peakHour.bot ? `최대 ${peak} (${peakHour.h}시)` : '';
  $('#avxChart').setAttribute('aria-label', `오늘 시간대별 방문 수, 최대 ${peak}회 (${peakHour.h}시)`);

  // 7-day strip
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const weekMax = Math.max(1, ...daily.map(x => Number(x.human) || 0));
  let wkHuman = 0, wkBot = 0;
  $('#avxWeek').innerHTML = daily.slice(-7).map((x, i, arr) => {
    const [y, m, dd] = String(x.day || '').split('-').map(Number);
    const wd = y ? WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()] : '';
    const human = Number(x.human) || 0, bot = Number(x.bot) || 0;
    wkHuman += human; wkBot += bot;
    const last = i === arr.length - 1;
    return `<div class="avx-day${last ? ' today' : ''}${wd === '일' ? ' sun' : wd === '토' ? ' sat' : ''}" title="${esc(`${x.day} (사람 ${human}, 봇/차단 ${bot}, 403 차단 ${Number(x.blocked) || 0})`)}">
      <span class="avx-day-lbl">${last ? '오늘' : esc(wd)}<small>${m ? `${m}/${dd}` : ''}</small></span>
      <b>${avxNum(human)}</b>
      <span class="avx-day-meter"><i style="width:${human / weekMax * 100}%"></i></span>
      <small class="avx-day-bot">봇 ${avxNum(bot)}</small>
    </div>`;
  }).join('') || '<p class="avx-none">7일 데이터 없음</p>';
  $('#avxWeekTotal').textContent = daily.length ? `사람 ${avxNum(wkHuman)} / 봇/차단 ${avxNum(wkBot)}` : '';

  // referer chips
  const refs = Array.isArray(d.topReferers) ? d.topReferers.slice(0, 8) : [];
  $('#avxRefs').innerHTML = refs.length
    ? refs.map(r => `<span class="avx-chip" title="${esc(r.name)} ${avxNum(r.count)}회"><span class="avx-chip-name">${esc(r.name)}</span><b>${avxNum(r.count)}</b></span>`).join('')
    : '<span class="avx-none">기록 없음</span>';
  const chips = (id, list, label = x => x.name) => {
    const rows = Array.isArray(list) ? list.slice(0, 8) : [];
    $(id).innerHTML = rows.length
      ? rows.map(r => `<span class="avx-chip" title="${esc(label(r))} ${avxNum(r.count)}"><span class="avx-chip-name">${esc(label(r))}</span><b>${avxNum(r.count)}</b></span>`).join('')
      : '<span class="avx-none">기록 없음</span>';
  };
  chips('#avxCountries', d.topCountries);
  chips('#avxCities', d.topCities);
  chips('#avxNetworks', d.topNetworks);
  chips('#avxApps', d.topApps, r => AVX_APPS[r.name] || r.name);

  renderAdminIps();
  renderAdminVisitsRecent();
}

const AVX_APPS = {
  photos: '사진 폴더', music: '음악', youtube: 'YouTube', wmp: 'Media Player', ie6: 'Internet Explorer',
  pictochat: 'PictoChat', guest: '방명록', profile: '프로필', backgrounds: '배경화면',
  flip: '사진 보기', plaza: '광장', upload: '사진 올리기',
};
const AVX_NET_KIND = { mobile: '모바일망', wired: '유선', mixed: '', research: '연구망', cloud: '클라우드·서버' };
function avxDur(ms) {
  const sec = Math.round((Number(ms) || 0) / 1000);
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  if (h) return `${h}시간 ${m % 60}분`;
  return sec % 60 && m < 10 ? `${m}분 ${sec % 60}초` : `${m}분`;
}
const avxFlag = cc => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map(c => 0x1f1a5 + c.charCodeAt(0))) : '');
function avxPlace(geo, network) {
  if (!geo) return '';
  const where = geo.cc === 'KR' ? [geo.region, geo.city?.replace(/\s*\(.*\)$/, '')] : [geo.country, geo.city];
  return [avxFlag(geo.cc), where.filter(Boolean).join(' '), network?.name].filter(Boolean).join(' ');
}
const kstFull = ts => {
  const d = new Date(ts);
  if (isNaN(d)) return '';
  const p = kstParts(d);
  return `${p.month}/${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
};
const avxAgo = ts => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 90) return '방금';
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
};

function avxIpDetail(g) {
  const geo = g.geo || {}, c = g.client || {}, u = g.uaDetail || {};
  const row = (k, v) => (v ? `<dt>${esc(k)}</dt><dd>${v}</dd>` : '');
  const join = (...xs) => xs.filter(Boolean).join(' · ');
  const mapLink = Number.isFinite(geo.lat)
    ? ` <a href="https://www.openstreetmap.org/?mlat=${geo.lat}&mlon=${geo.lon}#map=12/${geo.lat}/${geo.lon}" target="_blank" rel="noopener">지도</a>` : '';
  const kindLabel = AVX_NET_KIND[g.network?.kind] || '';
  const sessions = (g.sessions || []).map(s => `<tr>
      <td>${esc(kstFull(s.start))}${s.isNew ? ' <span class="avx-new">첫 방문</span>' : ''}</td>
      <td><b>${esc(avxDur(s.active))}</b></td><td>${esc(avxDur(s.busy))}</td><td>${esc(avxDur(s.open))}</td>
      <td>${avxNum(s.acts)}</td><td>${avxNum(s.loads)}</td>
      <td class="avx-sess-apps">${esc((s.apps || []).map(a => AVX_APPS[a] || a).join(', ') || '-')}${s.user ? ` <span class="avx-sess-user">${esc(s.user)}</span>` : ''}${s.ips ? ` <span class="avx-sess-ips" title="${esc(s.ips.join(' → '))}">IP ${s.ips.length}개</span>` : ''}</td>
    </tr>`).join('');
  return `<dl class="avx-dl">
    ${row('위치', geo.cc ? esc(join(`${avxFlag(geo.cc)} ${geo.country || geo.cc}`, geo.region, geo.city)) + mapLink : '')}
    ${row('통신사', geo.org || g.network ? esc(join(g.network?.name !== geo.org ? g.network?.name : '', geo.org && `${geo.org}${geo.asn ? ` (AS${geo.asn})` : ''}`, kindLabel)) : '')}
    ${row('기간', esc(join(g.first && `${kstFull(g.first)} ~ ${kstFull(g.last)}`, g.days > 1 && `${g.days}일에 걸쳐 방문`)))}
    ${row('방문', esc(join(`페이지 로드 ${avxNum(g.visits)}회`, `카운터 반영 ${avxNum(g.counted)}`, `세션(탭) ${avxNum(g.sessionCount)}개`, g.browsers && `브라우저 ${g.browsers}개`, g.botHits && `봇 판정 ${avxNum(g.botHits)}`)))}
    ${row('체류', g.sessionCount ? esc(join(`화면 ${avxDur(g.active)}`, `활동 ${avxDur(g.busy)}`, `탭 열림 ${avxDur(g.open)}`, `세션 평균 ${avxDur(g.active / g.sessionCount)}`, `클릭·입력 ${avxNum(g.acts)}회`)) : '<span class="avx-muted">기록 없음 (이번 업데이트 전 방문)</span>')}
    ${row('로그인', g.users?.length ? g.users.map(n => `<span class="avx-user">${esc(n)}</span>`).join(' ') : '')}
    ${row('기기', esc(join(c.model || (u.model !== 'iPhone' && u.model !== 'iPad' ? u.model : '') || u.model, c.osVer && `OS ${c.osVer}`, c.gpu && `GPU ${c.gpu}`)))}
    ${row('브라우저', g.clients?.length ? g.clients.map(x => `${esc(x.name)}${g.clients.length > 1 ? ` <small>×${x.count}</small>` : ''}`).join('<br>') : '')}
    ${row('화면', esc(join(c.screen && `화면 ${c.screen}`, c.vp && `창 ${c.vp}`, c.dpr && `배율 ${c.dpr}`, c.touch ? `터치 ${c.touch}점` : '', c.dark !== undefined && (c.dark ? '다크 모드' : '라이트 모드'), c.pwa && '홈 화면 앱')))}
    ${row('사양', esc(join(c.platform, c.cores && `CPU ${c.cores}코어`, c.mem && `메모리 ${c.mem}GB+`)))}
    ${row('언어·시간대', esc(join(c.langs || c.lang || g.langs?.join(', '), c.tz && (c.tz === 'Asia/Seoul' ? c.tz : `${c.tz} (한국 외)`))))}
    ${row('연결', esc(join(c.net && c.net.toUpperCase(), c.downlink && `${c.downlink}Mbps`, c.rtt && `RTT ${c.rtt}ms`, c.saveData && '데이터 절약')))}
    ${row('유입', g.referers?.length ? g.referers.map(r => `${esc(r.name === '직접 접속' ? r.name : avxHost(r.name))}${r.count > 1 ? ` <small>×${r.count}</small>` : ''}`).join(', ') + (c.landing ? ` <small>(${esc(c.landing)})</small>` : '') : '')}
    ${row('열어 본 창', g.apps?.length ? g.apps.map(a => `${esc(AVX_APPS[a.name] || a.name)}${a.count > 1 ? ` <small>×${a.count}</small>` : ''}`).join(', ') : '')}
    ${row('시간대', g.hours?.length ? esc(g.hours.map(h => `${h.hour}시${h.count > 1 ? `(${h.count})` : ''}`).join(' ')) : '')}
    ${row('봇 사유', g.botReasons?.length ? esc(g.botReasons.map(r => `${avxReason(r.name)} ${r.count}`).join(', ')) : '')}
    ${row('접속 주소', g.hosts?.length ? esc(g.hosts.join(', ')) : '')}
    ${row('UA', g.ua ? `<code class="avx-ua">${esc(g.ua)}</code>` : '')}
  </dl>
  ${sessions ? `<div class="avx-sess-wrap"><table class="avx-sess"><thead><tr><th>시작</th><th>체류</th><th>활동</th><th>탭</th><th>입력</th><th>로드</th><th>열어 본 창</th></tr></thead><tbody>${sessions}</tbody></table></div>` : ''}`;
}

function renderAdminIps() {
  const all = Array.isArray(adminVisits.data?.visitors) ? adminVisits.data.visitors : [];
  const f = adminVisits.ipFilter, q = adminVisits.ipQuery.trim().toLowerCase();
  const rows = all.filter(g => (f === 'all' || (f === 'human' ? g.kind === 'human' : g.kind !== 'human'))
    && (!q || [g.ip, g.geo?.country, g.geo?.region, g.geo?.city, g.geo?.org, g.network?.name, ...(g.users || [])]
      .some(x => String(x || '').toLowerCase().includes(q))));
  $('#avxIpCount').textContent = all.length ? `(${rows.length}/${all.length})` : '';
  const list = $('#avxIps');
  if (!rows.length) {
    list.innerHTML = `<li class="avx-row-empty">${all.length ? '조건에 맞는 IP가 없습니다' : '기록 없음'}</li>`;
    return;
  }
  list.innerHTML = rows.map(g => {
    const u = g.uaDetail || {};
    const dev = g.kind !== 'human' ? 'bot' : g.device === 'mobile' ? 'mob' : 'desk';
    const net = AVX_NET_KIND[g.network?.kind];
    const summary = g.kind === 'human'
      ? [g.sessionCount ? `체류 ${avxDur(g.active)}` : '', `방문 ${avxNum(g.visits || g.sessionCount)}`, g.sessionCount > 1 ? `세션 ${g.sessionCount}` : '']
      : [`봇 ${avxNum(g.botHits)}`, g.blocked ? `차단 ${avxNum(g.blocked)}` : '', avxReason(g.botReasons?.[0]?.name)];
    const client = g.client?.model || [u.model, g.clients?.[0]?.name?.split(' · ').slice(u.model ? 1 : 0, 3).join(' · ')].filter(Boolean).join(' · ');
    return `<li class="avx-iprow k-${g.kind}"><details data-ip="${esc(g.ip)}"${adminVisits.open.has(g.ip) ? ' open' : ''}>
      <summary>
        <span class="avx-main">
          <span class="avx-line1"><code class="avx-ip">${esc(g.ip)}</code><span class="avx-dev ${dev}" aria-hidden="true"></span><span class="avx-client">${esc(client || '')}</span>
            ${(g.users || []).slice(0, 2).map(n => `<span class="avx-user">${esc(n)}</span>`).join('')}</span>
          <span class="avx-line2">${esc([avxPlace(g.geo, g.network), net].filter(Boolean).join(' · ') || '위치 정보 없음')}</span>
        </span>
        <span class="avx-ipstat"><b>${esc(summary.filter(Boolean).join(' · '))}</b><small>${esc(avxAgo(g.last))}</small></span>
      </summary>
      <div class="avx-ipbody">${adminVisits.open.has(g.ip) ? avxIpDetail(g) : ''}</div>
    </details></li>`;
  }).join('');
}

function renderAdminVisitsRecent() {
  const list = $('#avxRecent');
  const recent = Array.isArray(adminVisits.data?.recent) ? adminVisits.data.recent : [];
  const f = adminVisits.filter;
  const tsOf = v => new Date(typeof v.ts === 'string' && /^\d+$/.test(v.ts) ? Number(v.ts) : v.ts).getTime() || 0;
  const rows = recent.filter(v => f === 'all' || (f === 'human' ? !v.bot && !v.blocked : v.bot || v.blocked))
    .sort((a, b) => tsOf(b) - tsOf(a));
  const today = kstDayStr(Date.now());
  if (!rows.length) {
    list.innerHTML = `<li class="avx-row-empty">${recent.length ? '조건에 맞는 방문 기록이 없습니다' : '아직 수집된 방문 기록이 없습니다'}</li>`;
    return;
  }
  list.innerHTML = rows.map(v => {
    const kind = v.blocked ? 'blocked' : v.bot ? 'bot' : 'human';
    const badge = { blocked: '차단', bot: '봇', human: '사람' }[kind];
    const day = kstDayStr(v.ts);
    const client = [v.browser, v.os].filter(Boolean).join(' / ') || (v.device === 'bot' ? '알 수 없는 봇' : '알 수 없음');
    const uname = v.user && typeof v.user === 'object' ? v.user.name : v.user;
    const devIco = v.device === 'mobile' ? 'mob' : v.device === 'bot' || kind !== 'human' ? 'bot' : 'desk';
    const place = avxPlace(v.geo, v.network);
    const detail = [kind === 'human'
      ? (v.referer ? `↳ ${avxHost(v.referer)}` : '직접 접속')
      : avxReason(v.botReason), place].filter(Boolean).join(' · ');
    const tip = [
      v.ua ? `UA: ${v.ua}` : 'UA: (없음)',
      v.referer ? `Referer: ${v.referer}` : '',
      v.host ? `Host: ${v.host}` : '',
      v.geo ? `위치: ${[v.geo.country, v.geo.region, v.geo.city].filter(Boolean).join(' ')}` : '',
      v.geo?.org ? `통신사: ${v.geo.org} (AS${v.geo.asn})` : '',
      v.lang ? `언어: ${v.lang}` : '',
      v.botReason ? `사유: ${v.botReason}` : '',
      v.counted ? '카운터 반영됨' : '카운터 미반영',
    ].filter(Boolean).join('\n');
    return `<li class="avx-row k-${kind}" title="${esc(tip)}">
      <time class="avx-time">${day && day !== today ? `<small>${esc(day)}</small>` : ''}${esc(kstHM(v.ts))}</time>
      <span class="avx-badge k-${kind}">${badge}</span>
      <span class="avx-main">
        <span class="avx-line1"><code class="avx-ip">${esc(v.ip || '-')}</code><span class="avx-dev ${devIco}" aria-hidden="true"></span><span class="avx-client">${esc(client)}</span></span>
        <span class="avx-line2">${esc(detail)}${v.host ? ` <span class="avx-host">(${esc(v.host)})</span>` : ''}</span>
      </span>
      ${uname ? `<span class="avx-user" title="로그인: ${esc(uname)}">${esc(uname)}</span>` : ''}
      ${v.counted ? '<span class="avx-counted" title="카운터 반영">✓</span>' : ''}
    </li>`;
  }).join('');
}

$('#btnRefreshVisits').addEventListener('click', () => { sfx.click(); loadAdminVisits(); });
$('#avxState').addEventListener('click', e => {
  if (!e.target.closest('[data-avx-retry]')) return;
  sfx.click();
  loadAdminVisits();
});
$('#avxFilter').addEventListener('click', e => {
  const pill = e.target.closest('[data-avx-filter]');
  if (!pill || pill.classList.contains('on')) return;
  sfx.click();
  adminVisits.filter = pill.dataset.avxFilter;
  $('#avxFilter').querySelectorAll('[data-avx-filter]').forEach(p => {
    const on = p === pill;
    p.classList.toggle('on', on);
    p.setAttribute('aria-selected', String(on));
  });
  renderAdminVisitsRecent();
  $('#avxRecent').scrollTop = 0;
});
// IP별 방문자: 펼칠 때만 상세를 그림('toggle'은 버블링되지 않아 capture로 받음). 새로고침해도 펼친 상태 유지.
$('#avxIps').addEventListener('toggle', e => {
  const det = e.target.closest?.('details[data-ip]');
  if (!det) return;
  const ip = det.dataset.ip;
  if (det.open) {
    adminVisits.open.add(ip);
    const g = adminVisits.data?.visitors?.find(x => x.ip === ip);
    const body = det.querySelector('.avx-ipbody');
    if (g && !body.childElementCount) body.innerHTML = avxIpDetail(g);
  } else adminVisits.open.delete(ip);
}, true);
$('#avxIpFilter').addEventListener('click', e => {
  const pill = e.target.closest('[data-avx-ipf]');
  if (!pill || pill.classList.contains('on')) return;
  sfx.click();
  adminVisits.ipFilter = pill.dataset.avxIpf;
  $('#avxIpFilter').querySelectorAll('[data-avx-ipf]').forEach(p => {
    const on = p === pill;
    p.classList.toggle('on', on);
    p.setAttribute('aria-selected', String(on));
  });
  renderAdminIps();
});
$('#avxIpSearch').addEventListener('input', e => { adminVisits.ipQuery = e.target.value; renderAdminIps(); });
$('#avxDays').addEventListener('change', () => { sfx.click(); loadAdminVisits(); });

// Small × button shown to admins on posts (guestbook, photo comments; PictoChat has its own).
function adminDeleteButton(kind, ...ids) {
  if (!isAdminUser()) return '';
  return `<button type="button" class="admin-del" title="삭제 (관리자)" aria-label="삭제" data-del-kind="${kind}" ${ids.map((id, i) => `data-del${i}="${esc(id)}"`).join(' ')}>×</button>`;
}

async function adminDelete(url, label) {
  if (!confirm(`이 ${label}을(를) 삭제할까요?`)) return false;
  const r = await fetch(url, { method: 'DELETE' }).catch(() => null);
  if (!r?.ok) {
    toast((await r?.json().catch(() => null))?.error || '삭제 실패');
    return false;
  }
  sfx.close();
  return true;
}

document.addEventListener('click', async e => {
  const btn = e.target.closest('.admin-del[data-del-kind]');
  if (!btn) return;
  e.stopPropagation();
  const { delKind, del0, del1 } = btn.dataset;
  if (delKind === 'guestbook') {
    if (await adminDelete('api/guestbook/' + encodeURIComponent(del0), '방명록 글')) loadGuestbook();
  } else if (delKind === 'comment') {
    if (await adminDelete(`api/photos/${encodeURIComponent(del0)}/comments/${encodeURIComponent(del1)}`, '댓글') && currentPhoto) {
      renderFlipPanel(currentPhoto, currentPhotoIdx);
    }
  }
});

function setCurrentUser(user) {
  const prev = currentUser;
  currentUser = user || null;
  const authChanged = (prev?.id || null) !== (currentUser?.id || null);
  window.__aeroUser = currentUser;

  const titleEl = $('#profileWinTitle');
  if (titleEl) titleEl.textContent = currentUser ? `프로필 - ${currentUser.name}` : '프로필 - 게스트';

  $('#profileGuestView').hidden = !!currentUser;
  $('#profileUserView').hidden = !currentUser;
  const ddayEl = $('#gDday');
  if (ddayEl) ddayEl.hidden = !currentUser;
  pictoChat.setUser(currentUser);
  if (currentUser) { if (prev?.id !== currentUser.id) startInboxWatch(); }
  else stopInboxWatch();

  if (currentUser) {
    const col = userColorHex(currentUser);
    $('#profileUserName').textContent = currentUser.name || '';
    $('#profileAdminPanel').hidden = !currentUser.admin;
    syncMiiMaker(currentUser);
    if (currentUser.admin) {
      loadAdminList();
      // fetch analytics on admin login / account switch; profile edits reuse the cached data
      if (!prev?.admin || prev.id !== currentUser.id || !adminVisits.data) loadAdminVisits();
    } else clearAdminVisits();
    $('#profileColorDot').style.background = col;
    $('#profileUserBio').textContent = currentUser.bio || '상태 메시지가 없습니다';
    $('#editName').value = currentUser.name || '';
    $('#editBio').value = currentUser.bio || '';
    $('#editPw').value = '';
    syncMoodPillsUI(currentUser.mood || '☀');
    setProfile(currentUser.avatar || DEFAULT_AVATAR);
    $('#gbForm').name.value = currentUser.name || '';
    flipCommentName.value = currentUser.name || '';
    tintFlipCommentName();
    $('#authLoginForm').hidden = true;
    $('#authRegForm').hidden = true;
    $('#authLoginPw').value = '';
    $('#authRegName').value = '';
    $('#authRegPw').value = '';
    showAuthError('');
  } else {
    setProfile(DEFAULT_AVATAR);
    $('#profileAdminPanel').hidden = true;
    $('#adminList').innerHTML = '';
    $('#adminPending').innerHTML = '';
    clearAdminVisits();
  }

  if (authChanged) finishUploadPrompt?.(null);
  if (authChanged && !currentUser) {
    // Remove private content immediately, even while the guest request is in flight.
    const previous = photos;
    photos = photos.filter(photo => !photo.private);
    for (const img of $$('#gSlides img')) {
      img.onload = null;
      img.removeAttribute('src');
    }
    plazaFeed = plazaFeed.filter(entry => !entry.photoId);
    renderPhotos();
    refreshAllTiles();
    syncPhotoViews(previous);
  }
  if (authChanged || booted) loadPhotos().then(syncPhotoViews);
  // Internet Explorer and Plaza need a profile: close them on logout. Admin-only delete buttons follow the role.
  if (!currentUser && (!wins.ie6?.hidden || minimized.has('ie6'))) closeWin('ie6');
  if (!currentUser) {
    plazaProfiles = [];
    pictoFeed = [];
    plazaFeed = [];
    if (plaza.isOpen) plaza.close();
  }
  if (booted) loadGuestbook();
  window.dispatchEvent(new CustomEvent('aero-auth-change', { detail: { user: currentUser } }));
}

$('#btnShowLogin').addEventListener('click', () => { sfx.click(); showLoginForm(true); });
$('#btnShowReg').addEventListener('click', () => { sfx.click(); showRegForm(true); });

$('#authLoginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const password = $('#authLoginPw').value;
  if (!password) return;
  showAuthError('');
  try {
    const r = await fetch('api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.user) {
      showAuthError(data.error || '비밀번호가 일치하지 않습니다');
      $('#authLoginPw').select();
      return;
    }
    sfx.chime();
    setCurrentUser(data.user);
    toast(`${data.user.name}님 환영합니다`);
  } catch {
    showAuthError('로그인 요청에 실패했습니다');
  }
});

$('#authRegForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#authRegName').value.trim();
  const password = $('#authRegPw').value;
  if (!name || !password) return;
  showAuthError('');
  try {
    const r = await fetch('api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, password }),
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 202 && data.pending) {
      sfx.chime();
      $('#authRegName').value = '';
      $('#authRegPw').value = '';
      showLoginForm();
      showAuthError(data.message || '가입 신청이 완료되었습니다. 관리자 승인 후 로그인할 수 있습니다.');
      return;
    }
    if (!r.ok || !data.user) {
      showAuthError(data.error || '계정을 만들 수 없습니다');
      return;
    }
    sfx.chime();
    setCurrentUser(data.user);
    toast('계정이 생성되었습니다');
  } catch {
    showAuthError('계정 생성 요청에 실패했습니다');
  }
});

$('#btnLogout').addEventListener('click', async () => {
  sfx.close();
  await fetch('api/presence', { method: 'DELETE' }).catch(() => {});
  try { await fetch('api/auth/logout', { method: 'POST' }); } catch {}
  setCurrentUser(null);
  toast('로그아웃되었습니다');
});

$('#authEditForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!currentUser) return;
  const payload = {
    name: $('#editName').value.trim(),
    bio: $('#editBio').value.trim(),
    mood: editMoodVal,
  };
  const pw = $('#editPw').value;
  if (pw) payload.password = pw;
  if (!payload.name) return toast('이름을 입력하세요');
  try {
    const r = await fetch('api/auth/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.user) return toast(data.error || '저장 실패');
    sfx.chime();
    setCurrentUser(data.user);
    toast('저장 완료');
  } catch {
    toast('저장 실패');
  }
});

$('#profilePhoto').addEventListener('click', () => {
  if (!requireLogin()) return;
  sfx.click();
  $('#profileInput').click();
});
$('#profileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !requireLogin()) return;
  try {
    const p = await postPhoto(f);
    setProfile(p.thumb || p.src, true);
    await loadPhotos();
    toast('프로필 사진 변경');
  } catch (err) { toast(err.message); }
});

async function initAuth() {
  try {
    const r = await fetch('api/auth/me');
    if (!r.ok) return setCurrentUser(null);
    const data = await r.json();
    setCurrentUser(data?.user || null);
  } catch {
    setCurrentUser(null);
  }
}

/* ---------- 방문 세션: 체류 시간·활동·열어 본 창 (관리자 방문자 분석용) ----------
   탭 하나가 세션 하나(sessionStorage). 새로고침해도 이어서 누적하고, 30초마다·탭을 숨길 때 서버에 보냅니다.
   active = 화면에 보인 시간, busy = 그중 최근 60초 안에 입력이 있던 시간, open = 탭이 열려 있던 시간. */
const visitTrack = (() => {
  const KEY = 'aero.sess';
  let st;
  try { st = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch {}
  if (!st || !/^[a-z0-9]{16,40}$/.test(st.sid || '')) {
    const rnd = crypto.getRandomValues(new Uint8Array(12));
    st = { sid: Array.from(rnd, b => b.toString(36).padStart(2, '0')).join('').slice(0, 24).padEnd(16, '0'), active: 0, open: 0, busy: 0, acts: 0, loads: 0, apps: [] };
  }
  st.loads++;
  let lastTick = performance.now(), lastInput = -Infinity, sentAt = 0, sentSig = '', clientSent = false;
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  // 지난 tick 이후 구간이 보였는지는 구간 시작 때 상태로 판단 (숨겨진 직후 tick에서도 그 앞 시간을 셈)
  let shown = document.visibilityState === 'visible';
  const tick = () => {
    const now = performance.now(), dt = Math.min(now - lastTick, 60_000); // 잠든 기기에서 깨어난 큰 간격은 버림
    lastTick = now;
    st.open += dt;
    const wasShown = shown;
    shown = document.visibilityState === 'visible';
    if (wasShown) {
      st.active += dt;
      if (now - lastInput < 60_000) st.busy += dt;
    }
  };
  // 기기 정보는 페이지마다 첫 핑에 한 번 (방문 POST를 건너뛴 새로고침 탭도 세션에 기기 정보가 남도록)
  const payload = end => {
    const client = clientSent ? undefined : clientInfo();
    clientSent = true;
    return JSON.stringify({ sid: st.sid, active: Math.round(st.active), open: Math.round(st.open), busy: Math.round(st.busy), acts: st.acts, loads: st.loads, apps: st.apps, end, client });
  };
  const ping = (end = false) => {
    tick(); save();
    const sig = `${Math.round(st.active / 5000)}|${st.acts}|${st.apps.length}|${end}`;
    if (sig === sentSig && !end) return;
    sentSig = sig; sentAt = Date.now();
    const body = payload(end);
    if (end && navigator.sendBeacon?.('api/visit/ping', new Blob([body], { type: 'text/plain' }))) return;
    fetch('api/visit/ping', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
  };
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    addEventListener(type, () => { tick(); lastInput = performance.now(); st.acts++; }, { passive: true, capture: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') ping(true);
    else tick(); // 숨겨져 있던 구간은 버리고 지금부터 다시 셈
  });
  addEventListener('pagehide', () => ping(true));
  setInterval(() => { if (document.visibilityState === 'visible' || Date.now() - sentAt > 120_000) ping(); }, 30_000);
  return {
    sid: st.sid,
    app(id) { if (id && !st.apps.includes(id) && st.apps.length < 24) { st.apps.push(id); save(); } },
  };
})();

let clientInfoCache;
function clientInfo() {
  if (clientInfoCache) return clientInfoCache;
  const nav = navigator, c = nav.connection || {};
  let gpu = null;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {}
  clientInfoCache = {
    lang: nav.language, langs: (nav.languages || []).join(','), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${screen.width}x${screen.height}`, vp: `${innerWidth}x${innerHeight}`, dpr: devicePixelRatio,
    cores: nav.hardwareConcurrency, mem: nav.deviceMemory, touch: nav.maxTouchPoints,
    platform: nav.userAgentData?.platform || nav.platform, gpu,
    net: c.effectiveType, downlink: c.downlink, rtt: c.rtt, saveData: c.saveData,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    pwa: matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
    ref: document.referrer, landing: (location.search + location.hash).slice(0, 200),
  };
  return clientInfoCache;
}
async function clientInfoFull() {
  const info = clientInfo();
  try { // 안드로이드 Chrome은 축소된 UA 대신 이걸로 기종·OS 버전을 알려 줌
    const hi = await navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']);
    if (hi?.model) info.model = hi.model;
    if (hi?.platformVersion) {
      // Windows는 UA로 10/11 구분이 안 됨: platformVersion 13 이상이 11
      info.osVer = info.platform === 'Windows' ? (parseInt(hi.platformVersion, 10) >= 13 ? '11' : '10') : hi.platformVersion;
    }
  } catch {}
  return info;
}

(async () => {
  try {
    let v = JSON.parse(sessionStorage.getItem('aero.visit2') || 'null');
    if (!v) {
      const body = JSON.stringify({ sid: visitTrack.sid, ...await clientInfoFull() });
      v = await (await fetch('api/visit', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })).json();
      sessionStorage.setItem('aero.visit2', JSON.stringify(v));
    }
    $('#today').textContent = v.today.toLocaleString(); $('#total').textContent = v.total.toLocaleString();
    setMeters(v);
  } catch {}
})();

/* ============================================================ 접속 중 gadget */
// Logged-in tabs ping every 30 s (that is what keeps a profile "online"); guests only look.
const ONLINE_FOLD = 4;          // from 4 profiles on, show 3 and a 펼치기/접기 button
let onlineExpanded = false;
let onlineList = [];
let presenceTimer;
async function syncPresence(method = currentUser ? 'POST' : 'GET') {
  try {
    const r = await fetch('api/presence', { method });
    if (r.ok) renderOnline((await r.json()).online || []);
  } catch {}
}
function renderOnline(list = onlineList) {
  onlineList = list;
  $('#gOnline').classList.toggle('empty', !list.length);
  const folded = list.length >= ONLINE_FOLD && !onlineExpanded;
  const shown = folded ? list.slice(0, ONLINE_FOLD - 1) : list;
  $('#onList').innerHTML = shown.map(u => `<li class="${u.id === currentUser?.id ? 'me' : ''}" title="${esc(u.name)}"><i style="background:${userColorHex(u)}"></i>${esc(u.name)}</li>`).join('');
  const more = $('#onMore');
  more.hidden = list.length < ONLINE_FOLD;
  more.textContent = folded ? `펼치기 ▾ (+${list.length - shown.length})` : '접기 ▴';
  more.setAttribute('aria-expanded', String(!folded));
}
$('#onMore').addEventListener('click', () => {
  sfx.click();
  onlineExpanded = !onlineExpanded;
  renderOnline();
});
function startPresence() {
  clearInterval(presenceTimer);
  syncPresence();
  presenceTimer = setInterval(() => syncPresence(), 30_000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPresence(); });
addEventListener('aero-auth-change', () => startPresence());
startPresence();

/* ============================================================ D-day gadget */
// Counts in Korea time with the start day as day 1 (2024-05-26 = D+1), like couple D-day apps.
const DDAY_START = Date.UTC(2024, 4, 26);
function updateDday() {
  const kst = new Date(Date.now() + 9 * 3600_000);
  const todayUtc = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  const days = Math.floor((todayUtc - DDAY_START) / 86_400_000) + 1;
  $('#ddCount').textContent = days.toLocaleString();
  const next = (Math.floor(days / 100) + 1) * 100;
  const yearsNext = Math.floor((days - 1) / 365.2425) + 1;
  const anniv = new Date(DDAY_START); anniv.setUTCFullYear(2024 + yearsNext);
  const annivDays = Math.floor((anniv - DDAY_START) / 86_400_000) + 1;
  const [label, target] = annivDays < next ? [`${yearsNext}주년`, annivDays] : [`${next.toLocaleString()}일`, next];
  const dateOf = n => { const d = new Date(DDAY_START + (n - 1) * 86_400_000); return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`; };
  $('#ddNext').textContent = `${label}까지 ${target - days}일`;
  $('#gDday').title = `2024년 5월 26일부터 ${days.toLocaleString()}일째\n${label}: ${dateOf(target)}`;
}
updateDday();
setInterval(updateDday, 60_000);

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

/* ============================================================ Wii U Mii Maker (inside Mii Plaza) */
const WIIU_MII_CATS = [
  { id: 'face', label: '얼굴', ico: '<svg viewBox="0 0 28 28"><path d="M14 4C8.8 4 5.5 7.8 5.5 13c0 5.5 4.2 10.5 8.5 11 4.3-.5 8.5-5.5 8.5-11C22.5 7.8 19.2 4 14 4z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="11" cy="12.5" r="1.4" fill="currentColor"/><circle cx="17" cy="12.5" r="1.4" fill="currentColor"/><path d="M11 17c1.6 1.6 4.4 1.6 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>', part: 'head', names: ['둥근형', '계란형', '각진형', '통통형'], color: 'skin', colorLbl: '피부색', extra: 'blush' },
  { id: 'hair', label: '헤어', ico: '<svg viewBox="0 0 28 28"><path d="M6 15c0-6 3.5-10 8-10s8 4 8 10c0 5.2-3.5 9-8 9s-8-3.8-8-9z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M6 14c1-5 4-8.5 8-8.5s7 3.5 8 8.5c-2.5-2.5-5-4-8-1.5-3-2.5-5.5-1-8 1.5z" fill="currentColor"/></svg>', part: 'hair', names: ['숏컷', '단발', '긴머리', '스파이키', '만두머리', '아프로', '가르마', '모자'], color: 'hairColor', colorLbl: '머리색' },
  { id: 'brow', label: '눈썹', ico: '<svg viewBox="0 0 28 28"><path d="M3 12l9 4-1 2.2-8-3.4zM25 12l-9 4 1 2.2 8-3.4z" fill="currentColor"/></svg>', part: 'brow', names: ['아치형', '일자형', '각진형'] },
  { id: 'eye', label: '눈', ico: '<svg viewBox="0 0 28 28"><ellipse cx="9" cy="14" rx="4.5" ry="3.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="14" r="1.6" fill="currentColor"/><ellipse cx="19" cy="14" rx="4.5" ry="3.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="19" cy="14" r="1.6" fill="currentColor"/></svg>', part: 'eye', names: ['기본', '웃는눈', '아몬드', '시크', '동글'] },
  { id: 'nose', label: '코', ico: '<svg viewBox="0 0 28 28"><path d="M15.5 6l-4.5 11.5c-.6 1.5.5 3.2 2.2 3.2h3.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>', part: 'nose', names: ['삼각코', '단추코', '부드러운코'] },
  { id: 'mouth', label: '입', ico: '<svg viewBox="0 0 28 28"><path d="M6 14c2.5-3 5.2-3.2 8-1.2 2.8-2 5.5-1.8 8 1.2-2.8 4-5.4 5.5-8 5.5S8.8 18 6 14z" fill="currentColor"/><line x1="6.5" y1="14" x2="21.5" y2="14" stroke="#4eb310" stroke-width="1.4"/></svg>', part: 'mouth', names: ['활짝미소', '싱긋', '부드러운입', '기본입', '장난기'] },
  { id: 'glasses', label: '안경', ico: '<svg viewBox="0 0 28 28"><circle cx="9" cy="13" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="19" cy="13" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="13.2" y1="13" x2="14.8" y2="13" stroke="currentColor" stroke-width="2"/><path d="M9.5 21c1.8-1.4 3.2-1.4 4.5-.5 1.3-.9 2.7-.9 4.5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>', boolPart: 'glasses', names: ['안경 없음', '안경 착용'] },
  { id: 'outfit', label: '의상', ico: '<svg viewBox="0 0 28 28"><circle cx="14" cy="8.5" r="3.6" fill="currentColor"/><path d="M10.5 14h7l-.8 9.5h-5.4z" fill="currentColor"/></svg>', color: 'shirt', colorLbl: '셔츠 색' },
];
let miiDraft = defaultMii('guest');
let miiActiveCat = 'face';
let miiYaw = 0;

function renderMiiStage() {
  const preview = $('#miiPreview');
  if (!preview) return;
  const seed = currentUser?.id || 'me';
  preview.innerHTML = avatarSVG(seed, { mii: miiDraft });
  hydrateMiiSVG(preview, resolveMiiConfig(seed, miiDraft), { yaw: miiYaw });
}

function renderMiiMaker() {
  renderMiiStage();
  const cat = WIIU_MII_CATS.find(c => c.id === miiActiveCat) || WIIU_MII_CATS[0];
  const titleEl = $('#miiCatTitle');
  if (titleEl) titleEl.textContent = cat.label;

  const tabsEl = $('#miiCatTabs');
  if (tabsEl) {
    tabsEl.querySelectorAll('.wiiu-tab').forEach(btn => {
      const on = btn.dataset.cat === cat.id;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  const grid = $('#miiPartGrid');
  if (grid) {
    if (cat.part) {
      const limit = MII_LIMITS[cat.part] || cat.names.length;
      const cur = miiDraft[cat.part] ?? 0;
      grid.hidden = false;
      grid.innerHTML = Array.from({ length: limit }, (_, i) => `
        <button type="button" class="wiiu-tile${i === cur ? ' on' : ''}" data-part="${cat.part}" data-val="${i}">
          <img class="wiiu-tile-thumb" alt="">
          <span class="wiiu-tile-lbl">${cat.names[i] || `${cat.label} ${i + 1}`}</span>
        </button>`).join('');
      const seed = currentUser?.id || 'me';
      grid.querySelectorAll('.wiiu-tile').forEach((btn, i) => {
        const img = btn.querySelector('.wiiu-tile-thumb');
        const sampleCfg = resolveMiiConfig(seed, { ...miiDraft, [cat.part]: i });
        void renderMiiHead(sampleCfg).then(url => { if (img && url) img.src = url; }).catch(() => {});
      });
    } else if (cat.boolPart) {
      const cur = miiDraft[cat.boolPart] ? 1 : 0;
      grid.hidden = false;
      grid.innerHTML = [0, 1].map(i => `
        <button type="button" class="wiiu-tile${i === cur ? ' on' : ''}" data-bool="${cat.boolPart}" data-val="${i}">
          <img class="wiiu-tile-thumb" alt="">
          <span class="wiiu-tile-lbl">${cat.names[i]}</span>
        </button>`).join('');
      const seed = currentUser?.id || 'me';
      grid.querySelectorAll('.wiiu-tile').forEach((btn, i) => {
        const img = btn.querySelector('.wiiu-tile-thumb');
        const sampleCfg = resolveMiiConfig(seed, { ...miiDraft, [cat.boolPart]: !!i });
        void renderMiiHead(sampleCfg).then(url => { if (img && url) img.src = url; }).catch(() => {});
      });
    } else {
      grid.hidden = true;
      grid.innerHTML = '';
    }
  }

  const colorBar = $('#miiColorBar');
  const colorLbl = $('#miiColorLbl');
  const swatches = $('#miiColorSwatches');
  if (colorBar && swatches) {
    if (cat.color) {
      const paletteMap = { skin: MII_PALETTES.SKIN, hairColor: MII_PALETTES.HAIR, shirt: MII_PALETTES.SHIRT };
      const colors = paletteMap[cat.color] || [];
      colorBar.hidden = false;
      if (colorLbl) colorLbl.textContent = cat.colorLbl || '색상';
      swatches.dataset.miiSwatch = cat.color;
      swatches.innerHTML = colors.map((hex, i) =>
        `<button type="button" class="mii-sw${i === (miiDraft[cat.color] ?? 0) ? ' on' : ''}" data-idx="${i}" style="background:${hex}" aria-label="${cat.color} ${i + 1}"></button>`
      ).join('');
    } else {
      colorBar.hidden = true;
      swatches.innerHTML = '';
    }
  }

  const extraBar = $('#miiExtraBar');
  if (extraBar) {
    if (cat.extra === 'blush') {
      extraBar.hidden = false;
      extraBar.innerHTML = `<button type="button" class="wiiu-pill-toggle${miiDraft.blush ? ' on' : ''}" id="miiBlushToggle">${miiDraft.blush ? '🌸 볼터치 켜짐' : '볼터치 끄기'}</button>`;
    } else {
      extraBar.hidden = true;
      extraBar.innerHTML = '';
    }
  }
}

function syncMiiMaker(user) {
  miiDraft = resolveMiiConfig(user?.id || 'guest', user?.mii);
  miiYaw = 0;
  renderMiiMaker();
}

(() => {
  const tabsEl = $('#miiCatTabs');
  if (tabsEl) {
    tabsEl.innerHTML = WIIU_MII_CATS.map(c =>
      `<button type="button" class="wiiu-tab" role="tab" data-cat="${c.id}" title="${c.label}" aria-label="${c.label}">${c.ico}</button>`
    ).join('');
    tabsEl.addEventListener('click', e => {
      const btn = e.target.closest('.wiiu-tab'); if (!btn) return;
      sfx.pcTick();
      miiActiveCat = btn.dataset.cat;
      renderMiiMaker();
    });
  }

  $('#miiPartGrid')?.addEventListener('click', e => {
    const btn = e.target.closest('.wiiu-tile'); if (!btn) return;
    sfx.pcClick();
    if (btn.dataset.part) miiDraft[btn.dataset.part] = +btn.dataset.val;
    else if (btn.dataset.bool) miiDraft[btn.dataset.bool] = btn.dataset.val === '1';
    renderMiiMaker();
  });

  $('#miiColorSwatches')?.addEventListener('click', e => {
    const btn = e.target.closest('.mii-sw'); if (!btn) return;
    const key = e.currentTarget.dataset.miiSwatch;
    if (!key) return;
    sfx.pcTick();
    miiDraft[key] = +btn.dataset.idx;
    renderMiiMaker();
  });

  $('#miiExtraBar')?.addEventListener('click', e => {
    if (!e.target.closest('#miiBlushToggle')) return;
    sfx.pcTick();
    miiDraft.blush = !miiDraft.blush;
    renderMiiMaker();
  });

  $('#miiTurnLeft')?.addEventListener('click', () => {
    sfx.pcTick();
    miiYaw = Math.max(-70, miiYaw - 35);
    renderMiiStage();
  });
  $('#miiTurnRight')?.addEventListener('click', () => {
    sfx.pcTick();
    miiYaw = Math.min(70, miiYaw + 35);
    renderMiiStage();
  });
  $('#miiTurnReset')?.addEventListener('click', () => {
    sfx.pcTick();
    miiYaw = 0;
    renderMiiStage();
  });

  $('#miiRandomBtn')?.addEventListener('click', () => {
    sfx.mii();
    miiDraft = defaultMii(String(Date.now()) + Math.random());
    renderMiiMaker();
  });

  const closeMaker = () => {
    sfx.pcClose();
    const modal = $('#miiMaker');
    if (modal) modal.hidden = true;
    if (plaza?.isOpen) sfx.bgm(plaza.bgmTrack);
  };
  $('#miiCloseBtn')?.addEventListener('click', closeMaker);
  $('#miiCancelBtn')?.addEventListener('click', closeMaker);

  $('#pzEditMii')?.addEventListener('click', () => {
    sfx.pcClick();
    syncMiiMaker(currentUser);
    const modal = $('#miiMaker');
    if (modal) {
      modal.hidden = !modal.hidden;
      sfx.bgm(modal.hidden ? plaza.bgmTrack : 'miimaker');
    }
  });

  $('#miiSaveBtn')?.addEventListener('click', async () => {
    if (!currentUser) {
      plaza.close();
      requireLogin('Mii를 저장하려면 프로필 로그인을 해주세요');
      return;
    }
    try {
      const r = await fetch('api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mii: miiDraft }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.user) return toast(data.error || 'Mii 저장 실패');
      sfx.pcChime();
      setCurrentUser(data.user);
      const modal = $('#miiMaker');
      if (modal) modal.hidden = true;
      if (plaza?.isOpen) sfx.bgm(plaza.bgmTrack);
      plaza.syncMe();
      await loadPlazaFeed();
      plaza.refresh();
      toast('Mii가 저장되었습니다');
    } catch {
      toast('Mii 저장 실패');
    }
  });
})();

/* ============================================================ 추억 광장 */
let plazaFeed = [];
let pictoFeed = [];
let plazaProfiles = [];
async function loadPlazaFeed() {
  if (!currentUser) {
    plazaProfiles = [];
    pictoFeed = [];
    plazaFeed = [];
    return;
  }
  const userId = currentUser.id;
  const [comments, pcFeed, gb, profData] = await Promise.all([
    fetch('api/photo-comments').then(r => r.ok ? r.json() : []).catch(() => []),
    fetch('api/pictochat-feed').then(r => r.ok ? r.json() : []).catch(() => []),
    fetch('api/guestbook').then(r => r.ok ? r.json() : []).catch(() => []),
    fetch('api/profiles/mii').then(r => r.ok ? r.json() : { profiles: [] }).catch(() => ({ profiles: [] })),
  ]);
  if (userId !== currentUser?.id) return;
  plazaProfiles = Array.isArray(profData?.profiles) ? profData.profiles : [];
  pictoFeed = Array.isArray(pcFeed) ? pcFeed : [];
  plazaFeed = [comments, pictoFeed, gb].flatMap(x => Array.isArray(x) ? x : []).map(entry => ({
    name: entry.name,
    text: entry.text || (entry.drawing ? '그림' : ''),
    date: entry.date,
    color: chatColor(entry),
    photoId: entry.photoId,
    mood: entry.mood,
  })).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

const plaza = createPlaza({
  root: $('#plaza'),
  getPhotos: () => photos,
  getFriends: () => plazaFeed,
  getPictoFeed: () => pictoFeed,
  getMeUser: () => currentUser,
  getProfiles: () => plazaProfiles,
  getMeId: () => currentUser?.id || '',
  ownerName: () => currentUser?.name || (store.get('intro', '') || '').trim().split(/\s+/)[0]?.slice(0, 8) || '나',
  onPhoto: (i, list) => openFlip(i, list, true),
  onClose: () => { const m = $('#miiMaker'); if (m) m.hidden = true; setTimeout(syncShell, 0); },
});
async function openPlaza() {
  if (!requireLogin('광장은 승인된 프로필로 로그인해야 들어갈 수 있습니다')) return;
  sfx.open();
  await loadPlazaFeed();
  if (!currentUser) return;
  plaza.open(); syncShell();
}

/* ============================================================ toast (routed through Kyle/Rover assistant) */
function toast(title) {
  if (!title) return;
  buddy.react();
  buddy.say(String(title));
}

/* ============================================================ boot */
setWallpaper(currentWall().id);
setPage(store.get('page', 0), { instant: true });
initAuth();
loadGuestbook();
booted = true;
addEventListener('resize', () => { m.rendered = null; });
if (isHappyNewYearPath()) openHappyNewYear({ pushUrl: false });
