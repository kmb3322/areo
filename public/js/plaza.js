// 광장 — Authentic Nintendo Wii U WaraWara Plaza.
import { sfx } from './sfx.js';
import { hydrateMiiSVG } from './ffl-mii.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

// Official Wii / 3DS Mii palettes (skin, hair, 12 favorite shirt colors, neutral pants)
const SKIN = ['#ffe2c6', '#f7cca4', '#e8b688', '#d29564', '#b47649', '#8a5734'];
const HAIR = ['#1e1b18', '#442614', '#6f3e1d', '#a86428', '#d8aa4f', '#52565e', '#9a9fa6', '#b83227'];
const SHIRT = ['#d82820', '#f07818', '#f5d020', '#84cc18', '#1c9640', '#1850c8', '#38a8f0', '#f068a4', '#7c38c8', '#6e4424', '#f2f4f8', '#2a2e36'];
const PANTS = ['#3b4252', '#4c5260', '#334866', '#564c44', '#2e3440'];

export const MII_PALETTES = { SKIN, HAIR, SHIRT, PANTS };
export const MII_LIMITS = { head: 4, hair: 8, eye: 5, brow: 3, nose: 3, mouth: 5, skin: SKIN.length, hairColor: HAIR.length, shirt: SHIRT.length, pants: PANTS.length };

export function defaultMii(seed) {
  const r = rng(hash(seed));
  const idx = n => Math.floor(r() * n);
  return {
    skin: idx(SKIN.length),
    hairColor: idx(HAIR.length),
    shirt: idx(SHIRT.length),
    pants: idx(PANTS.length),
    head: idx(4),
    hair: idx(8),
    eye: idx(5),
    brow: idx(3),
    nose: idx(3),
    mouth: idx(5),
    glasses: r() < .22,
    blush: r() < .35,
  };
}

const mix = (color, tint, amount) => {
  const source = parseInt(color.slice(1), 16);
  const target = parseInt(tint.slice(1), 16);
  const channels = [16, 8, 0].map(shift => {
    const from = (source >> shift) & 255, to = (target >> shift) & 255;
    return Math.round(from + (to - from) * amount);
  });
  return `rgb(${channels.join(',')})`;
};

export function resolveMiiConfig(seed, mii) {
  const base = defaultMii(seed);
  return mii ? { ...base, ...mii } : base;
}

let avatarId = 0;
export function avatarSVG(seed, { favoriteColor, mii } = {}) {
  const cfg = resolveMiiConfig(seed, mii);
  const skin = SKIN[cfg.skin % SKIN.length] || SKIN[0];
  const hair = HAIR[cfg.hairColor % HAIR.length] || HAIR[0];
  const shirt = mii && Number.isInteger(mii.shirt)
    ? (SHIRT[cfg.shirt % SHIRT.length] || SHIRT[5])
    : ((favoriteColor && /^#[0-9a-f]{6}$/i.test(favoriteColor)) ? favoriteColor : (SHIRT[cfg.shirt % SHIRT.length] || SHIRT[5]));
  const pants = PANTS[cfg.pants % PANTS.length] || PANTS[0];
  const headShape = cfg.head % 4;
  const hairStyle = cfg.hair % 8;
  const eyeStyle = cfg.eye % 5;
  const browStyle = cfg.brow % 3;
  const noseStyle = cfg.nose % 3;
  const mouthStyle = cfg.mouth % 5;
  const glasses = !!cfg.glasses;
  const blush = !!cfg.blush;
  const id = `pz-mii-${++avatarId}`;
  const fill = name => `url(#${id}-${name})`;
  // Clean bright Nintendo Wii/3DS Mii Studio matte-plastic shading
  const material = (name, color, shade, glow, hi = .36) => `
    <radialGradient id="${id}-${name}" cx=".36" cy=".22" r=".78">
      <stop stop-color="${mix(color, glow, hi)}"/>
      <stop offset=".55" stop-color="${color}"/>
      <stop offset=".9" stop-color="${mix(color, shade, .26)}"/>
      <stop offset="1" stop-color="${mix(color, shade, .44)}"/>
    </radialGradient>`;

  // 4 authentic Mii Maker head shapes (big iconic Mii proportions, centered at 32,33)
  const headPath = [
    // 0: Classic round Mii head
    'M32 9C47.5 9 55 18.5 55 32.5C55 46.5 46.5 55.5 32 55.5C17.5 55.5 9 46.5 9 32.5C9 18.5 16.5 9 32 9Z',
    // 1: Classic oval Mii head (slightly tapered chin)
    'M32 8C47 8 54 18 54 31.5C54 44.5 44.5 56 32 56C19.5 56 10 44.5 10 31.5C10 18 17 8 32 8Z',
    // 2: Soft-square Mii jaw
    'M32 9C47 9 54 17 54 32C54 44 48 53.5 39 55.2Q32 56.5 25 55.2C16 53.5 10 44 10 32C10 17 17 9 32 9Z',
    // 3: Chubby-cheek Mii head
    'M32 10C46 10 53.5 18 54.5 31C56 44 48 55 32 55.5C16 55 8 44 9.5 31C10.5 18 18 10 32 10Z',
  ][headShape];

  // 8 authentic Wii / 3DS Mii Maker hairstyles (back + front)
  const hairBack = [
    '', // 0: Classic default male short Mii hair
    '<path d="M9 28C6.5 43 9.5 54 17 58.5H47C54.5 54 57.5 43 55 28Z"/>', // 1: Classic Mii bob
    '<path d="M8 27C5 44 7 60 14 66H50C57 60 59 44 56 27Z"/>', // 2: Long straight Mii hair
    '', // 3: Spiky Mii hair
    '<circle cx="9" cy="22" r="8.5"/><circle cx="55" cy="22" r="8.5"/>', // 4: Twin buns
    '<circle cx="14" cy="20" r="11"/><circle cx="50" cy="20" r="11"/><circle cx="32" cy="11" r="13"/><circle cx="10" cy="31" r="8"/><circle cx="54" cy="31" r="8"/>', // 5: Curly afro Mii
    '', // 6: Side-part Mii
    '', // 7: Classic Mii cap
  ][hairStyle];

  const hairFront = [
    // 0: Classic Wii Mii default short crop with clean M-part & sideburns
    'M9 32L9 23C9 10 19 4 32 4C45 4 55 10 55 23L55 32L52 29L51 22Q44 17 37 18L34 22L31 17Q20 17 13 22L12 29Z',
    // 1: Classic Mii smooth bob with straight bangs
    'M8 31C7 12 17 4 32 4C47 4 57 12 56 31Q52 22 47 21H17Q12 22 8 31Z',
    // 2: Long Mii hair with parted bangs
    'M8 32C7 12 18 4 32 4C46 4 57 12 56 32Q50 22 40 18L32 23L24 18Q14 22 8 32Z',
    // 3: Classic Mii spiky hair
    'M9 28Q7 19 12 13L17 16L22 5L27 12L32 2L37 12L42 5L47 15L53 12Q57 19 55 28Q44 19 32 19Q20 19 9 28Z',
    // 4: Twin-bun bangs
    'M9 29C9 12 18 5 32 5C46 5 55 12 55 29Q46 21 37 20L32 23L27 20Q18 21 9 29Z',
    // 5: Curly puff hairline
    'M10 26Q14 18 21 20Q26 14 32 18Q38 14 43 20Q50 18 54 26Q54 11 32 8Q10 11 10 26Z',
    // 6: Side-swept Mii fringe
    'M9 30C8 12 18 4 32 4C46 4 56 12 55 30Q49 20 42 18Q29 22 14 25L12 29Z',
    // 7: Nintendo cap dome
    'M9 24C10 10 19 4 32 4C45 4 54 10 55 24Z',
  ][hairStyle];

  // 5 authentic Wii / 3DS Mii Creator eye styles (clean dark graphic Mii eyes, no anime clutter)
  const eyes = [22.5, 41.5].map((x, idx) => {
    const dir = idx === 0 ? -1 : 1;
    if (eyeStyle === 0) {
      // Classic iconic Wii Mii solid dark vertical oval eyes
      return `<ellipse cx="${x}" cy="33" rx="2.7" ry="4.1" fill="#1b1918"/>
        <circle cx="${x - .7}" cy="31.5" r=".85" fill="#fff" opacity=".85"/>`;
    }
    if (eyeStyle === 1) {
      // Classic Mii happy smiling crescent eyes
      return `<path d="M${x - 4.2} 34.2Q${x} 29.2 ${x + 4.2} 34.2" fill="none" stroke="#1b1918" stroke-width="2.2" stroke-linecap="round"/>`;
    }
    if (eyeStyle === 2) {
      // Classic Mii friendly almond eyes with white sclera & bold upper lash
      return `<ellipse cx="${x}" cy="33.2" rx="4.2" ry="3.1" fill="#ffffff"/>
        <circle cx="${x}" cy="33.3" r="2.3" fill="#1b1918"/>
        <path d="M${x - 4.4} 32.6Q${x} 29.2 ${x + 4.4} 32.6" fill="none" stroke="#1b1918" stroke-width="1.8" stroke-linecap="round"/>`;
    }
    if (eyeStyle === 3) {
      // Classic Mii cool half-lidded eyes
      return `<path d="M${x - 4.2} 32.2H${x + 4.2}Q${x + 3.6} 36 ${x} 36Q${x - 3.6} 36 ${x - 4.2} 32.2Z" fill="#ffffff"/>
        <circle cx="${x}" cy="33.8" r="2.1" fill="#1b1918"/>
        <line x1="${x - 4.6}" y1="32.1" x2="${x + 4.6}" y2="32.1" stroke="#1b1918" stroke-width="2" stroke-linecap="round"/>`;
    }
    // Classic Mii cute tilted round eyes with tiny outer lash
    return `<ellipse cx="${x}" cy="33.2" rx="3.2" ry="3.4" fill="#1b1918"/>
      <circle cx="${x - .8}" cy="32" r=".95" fill="#fff"/>
      <path d="M${x + dir * 2.8} 31.4l${dir * 1.8}-1" stroke="#1b1918" stroke-width="1.4" stroke-linecap="round"/>`;
  }).join('');

  // Authentic Mii eyebrows (distinct floating graphic brows)
  const brows = [
    `<path d="M17.5 26.8Q22.5 24 27.5 26.5M36.5 26.5Q41.5 24 46.5 26.8" fill="none" stroke="${hair}" stroke-width="2.1" stroke-linecap="round"/>`,
    `<path d="M18 26.2L27.2 26.2M36.8 26.2L46 26.2" fill="none" stroke="${hair}" stroke-width="2.2" stroke-linecap="round"/>`,
    `<path d="M17.8 25.4Q22.8 26.8 27.2 27.4M46.2 25.4Q41.2 26.8 36.8 27.4" fill="none" stroke="${hair}" stroke-width="2" stroke-linecap="round"/>`,
  ][browStyle];

  // Iconic Mii noses (THE unmistakable Mii signature!)
  const nose = [
    // 0: Classic Wii Mii triangular wedge nose
    `<path d="M32 34.5L28.8 40.4H35.2Z" fill="${mix(skin, '#6e3a28', .16)}" stroke="#2e211b" stroke-opacity=".55" stroke-width="1.05" stroke-linejoin="round"/>`,
    // 1: Classic Mii small curved button nose
    `<path d="M29.6 39.2Q32 41.2 34.4 39.2" fill="none" stroke="#2e211b" stroke-opacity=".62" stroke-width="1.45" stroke-linecap="round"/>`,
    // 2: Classic Mii soft-triangle outline nose
    `<path d="M31.6 35L29.5 39.8Q32 40.8 34.5 39.8" fill="none" stroke="#2e211b" stroke-opacity=".58" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`,
  ][noseStyle];

  // Authentic Mii mouths
  const mouth = [
    // 0: Classic wide Mii smile
    '<path d="M24.8 45.2Q32 50.2 39.2 45.2" fill="none" stroke="#2b1b18" stroke-width="1.9" stroke-linecap="round"/>',
    // 1: Classic cheerful open Mii D-grin with white teeth
    '<path d="M24.5 44.4Q32 46.2 39.5 44.4Q38 51.2 32 51.2Q26 51.2 24.5 44.4Z" fill="#c94942" stroke="#2b1b18" stroke-width="1.1"/><path d="M26.2 45.2Q32 46.8 37.8 45.2L37 47.1Q32 48.2 27 47.1Z" fill="#ffffff"/>',
    // 2: Friendly subtle Mii line smile
    '<path d="M27.2 46.4Q32 48.4 36.8 46.4" fill="none" stroke="#2b1b18" stroke-width="1.8" stroke-linecap="round"/>',
    // 3: Cute rosy Mii lips smile
    '<path d="M25.8 45.6Q32 49.6 38.2 45.6Q35 44.4 32 45.4Q29 44.4 25.8 45.6Z" fill="#e26a74" stroke="#6c2a30" stroke-width=".75"/>',
    // 4: Cute cat/cheeky Mii smile
    '<path d="M26.2 45.6Q29.1 48.2 32 45.8Q34.9 48.2 37.8 45.6" fill="none" stroke="#2b1b18" stroke-width="1.8" stroke-linecap="round"/>',
  ][mouthStyle];

  return `<svg viewBox="0 0 64 106" aria-hidden="true">
  <defs>
    ${material('skin', skin, '#6e3c2c', '#fff6e6', .42)}
    ${material('hair', hair, '#0c0b10', '#d8c2a4', .26)}
    ${material('shirt', shirt, '#10182e', '#ffffff', .38)}
    ${material('pants', pants, '#12151e', '#cdd4e2', .28)}
    ${material('shoe', '#2d2b30', '#0e0e14', '#b8b2be', .35)}
    <radialGradient id="${id}-cheek"><stop stop-color="#ff7a84" stop-opacity=".42"/><stop offset="1" stop-color="#ff8a92" stop-opacity="0"/></radialGradient>
    <clipPath id="${id}-hairline"><path d="${hairFront}"/></clipPath>
  </defs>
  <!-- Authentic Wii U Mii straight trousers & rounded shoes -->
  ${[27, 37].map((x, i) => `<g class="lg lg-${i ? 'r' : 'l'}">
    <rect x="${x - 3.6}" y="79" width="7.2" height="19.5" rx="3.2" fill="${fill('pants')}"/>
    <ellipse cx="${x}" cy="99.5" rx="5.2" ry="3.1" fill="${fill('shoe')}"/>
  </g>`).join('')}
  <!-- Authentic Wii U Mii connected long-sleeve arms + spherical hands -->
  <g class="arm-l">
    <path d="M26.5 62.5C21.5 63.5 17.6 70.5 15.2 79.2L20.4 80.6C22.2 74 24.4 68.8 27.5 66.2Z" fill="${fill('shirt')}"/>
    <circle cx="17.4" cy="80.8" r="3.4" fill="${fill('skin')}"/>
  </g>
  <g class="arm-r">
    <path d="M37.5 62.5C42.5 63.5 46.4 70.5 48.8 79.2L43.6 80.6C41.8 74 39.6 68.8 36.5 66.2Z" fill="${fill('shirt')}"/>
    <circle cx="46.6" cy="80.8" r="3.4" fill="${fill('skin')}"/>
  </g>
  <!-- Authentic Wii U Mii slim tapered torso -->
  <path d="M22.5 81.5C22.8 66.5 25.4 59.8 32 59.8C38.6 59.8 41.2 66.5 41.5 81.5C39 83.8 25 83.8 22.5 81.5Z" fill="${fill('shirt')}"/>
  <!-- Subtle neck tucked cleanly under chin -->
  <rect x="29.2" y="55" width="5.6" height="6.5" rx="2.4" fill="${fill('skin')}"/>
  <!-- Head group (hydrated asynchronously with authentic Wii U FFL.js 3D Mii head) -->
  <g class="mii-head-layer">
  <!-- Hair back -->
  <g fill="${fill('hair')}">${hairBack}</g>
  <!-- Big iconic Mii head & round ears -->
  <g fill="${fill('skin')}">
    <ellipse cx="8.8" cy="34.5" rx="3.4" ry="4.5"/><ellipse cx="55.2" cy="34.5" rx="3.4" ry="4.5"/>
    <path d="${headPath}"/>
  </g>
  <!-- Subtle Mii Studio cheek blush -->
  ${blush ? `<g fill="${fill('cheek')}"><ellipse cx="16.5" cy="40.5" rx="5.2" ry="3.2"/><ellipse cx="47.5" cy="40.5" rx="5.2" ry="3.2"/></g>` : ''}
  <!-- Authentic Mii Maker facial features -->
  ${eyes}
  ${brows}
  ${nose}
  ${mouth}
  ${glasses ? `<g fill="#e4f8ff" fill-opacity=".2" stroke="#22242a" stroke-width="1.7">
    <rect x="15.2" y="28.2" width="13.8" height="10.2" rx="3.2"/><rect x="35" y="28.2" width="13.8" height="10.2" rx="3.2"/>
    <path d="M29 32.8h6M15.2 32.4l-6.4-1.4m40 1.4 6.4-1.4" fill="none"/>
  </g>` : ''}
  <!-- Hair front -->
  <path d="${hairFront}" fill="${fill(hairStyle === 7 ? 'shirt' : 'hair')}"/>
  <g clip-path="url(#${id}-hairline)" fill="none" stroke="#ffffff" stroke-linecap="round">
    <path d="M14 17Q25 8 42 12" stroke-opacity=".18" stroke-width="3.8"/>
  </g>
  ${hairStyle === 7 ? `<path d="M8 23.5Q34 21 55 23.5Q61 25 61.5 27.8Q35 25.8 9 28.8Z" fill="${fill('shirt')}" stroke="#18243a" stroke-opacity=".28"/>` : ''}
  </g>
</svg>`;
}

export function createPlaza({ root, getPhotos, getFriends, getProfiles, getMeId, getMeUser, getPictoFeed, ownerName, onPhoto, onClose }) {
  const $ = id => root.querySelector('#pz' + id);
  const world = $('World'), clips = $('Clips'), line = $('Line'), card = $('Card');
  const whistleBtn = $('Whistle'), scatterBtn = $('Scatter');
  const bgmBtn = $('BgmBtn'), track = $('BgmTrack');
  let avs = [], speakers = [], raf, last, talkTimer, clockTimer, selected;
  let isOpen = false, linedUp = false, bgmTrack = 'warawara';
  try {
    if (localStorage.getItem('aero.plazaTrack') === 'plaza') bgmTrack = 'plaza';
  } catch {}
  function syncAudio() {
    const on = sfx.bgmOn;
    track.textContent = sfx.bgmLabel(bgmTrack);
    clockEl.title = track.textContent + ' · 광장 음악 바꾸기';
    bgmBtn.classList.toggle('on', on);
    bgmBtn.setAttribute('aria-pressed', String(on));
    bgmBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M2 9h4l6-5v16l-6-5H2z"/>
      <path d="${on ? 'M15 8q4 4 0 8M18 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> BGM`;
  }
  track.style.cursor = 'pointer';
  track.tabIndex = 0;
  track.setAttribute('role', 'button');
  track.title = '광장 음악 바꾸기';
  // Compact layouts hide the title, so the clock also switches tracks there.
  const clockEl = $('Clock');
  for (const control of [track, clockEl]) {
    control.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); control.click(); }
    });
  }
  clockEl.addEventListener('click', () => { if (!track.offsetWidth) track.click(); });
  track.addEventListener('click', () => {
    bgmTrack = bgmTrack === 'plaza' ? 'warawara' : 'plaza';
    try { localStorage.setItem('aero.plazaTrack', bgmTrack); } catch {}
    if (isOpen && root.querySelector('#miiMaker').hidden) sfx.bgm(bgmTrack);
    syncAudio();
  });
  bgmBtn.addEventListener('click', () => { sfx.pcTick(); sfx.toggleBgm(); syncAudio(); });
  const clock = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  function tick() { $('Clock').textContent = clock.format(new Date()); }
  function syncMe() {
    const user = getMeUser?.(), seed = user?.id || 'guest';
    $('MeName').textContent = user?.name || '와글와글 광장';
    const avatar = $('MeAvatar');
    avatar.innerHTML = avatarSVG(seed, { mii: user?.mii });
    avatar.firstElementChild.setAttribute('viewBox', '0 0 64 66');
    hydrateMiiSVG(avatar, resolveMiiConfig(seed, user?.mii));
  }
  $('MeBtn').addEventListener('click', () => $('EditMii').click());

  // Reuse the profile editor's inline artwork, including its Korean labels.
  const moods = new Map();
  for (const pill of document.querySelectorAll('.mpill[data-val]')) {
    const svg = pill.querySelector('svg')?.cloneNode(true);
    if (!svg) continue;
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-label', pill.title);
    moods.set(pill.dataset.val, svg.outerHTML);
  }

  let width, height, top, bottom, maxScale;
  const depth = y => maxScale * (.61 + .39 * clamp((y-top)/(bottom-top || 1), 0, 1));
  function measure() {
    width = root.clientWidth;
    height = root.clientHeight;
    const short = height <= 520;
    if (!track.offsetWidth) {
      clockEl.tabIndex = 0;
      clockEl.setAttribute('role', 'button');
      clockEl.style.cursor = 'pointer';
    } else {
      clockEl.removeAttribute('tabindex');
      clockEl.removeAttribute('role');
      clockEl.style.cursor = '';
    }
    const rowsY = short ? [13, 26, 15, 28] : [9, 28, 11.5, 30.5];
    const tiles = Array.from(clips.children);
    tiles.forEach((tile, i) => tile.style.setProperty('--y', rowsY[i%4] + 'vh'));
    bottom = root.querySelector('.pz-hud').offsetTop - 26;
    const cubeBottom = Math.max(0, ...tiles.slice(0, 4).map(tile => tile.offsetTop + tile.offsetHeight));
    top = Math.min(bottom - height*.18, Math.max(height*.48, cubeBottom + Math.min(65, height*.09)));
    const cols = Math.max(1, Math.min(avs.length, Math.ceil(Math.sqrt(avs.length * width / Math.max(100, bottom-top) * 1.3))));
    const rows = Math.ceil(avs.length / cols);
    const dx = (width-24)/cols, dy = (bottom-top)/Math.max(1, rows-1);
    maxScale = Math.min(1.23, height/530, dx/60, rows > 1 ? dy/54 : 1.23);
    // Separate walking ranges keep neighbors apart even while changing formation.
    avs.forEach((a, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const count = Math.min(cols, avs.length-row*cols);
      a.cx = width/2 + (col-(count-1)/2)*dx;
      a.cy = rows === 1 ? (top+bottom)/2 : top + row*dy;
      a.rx = (dx-52*maxScale)/2;
      a.ry = rows === 1 ? dy/2 : (dy-47*maxScale)/2;
      move(a);
      a.x = a.tx; a.y = a.ty;
    });
  }
  function move(a) {
    a.tx = a.cx + (linedUp ? 0 : (a.r()*2-1)*a.rx);
    a.ty = a.cy + (linedUp ? 0 : clamp((a.r()*2-1)*a.ry, top-a.cy, bottom-a.cy));
    a.wait = 1.5 + a.r()*4;
  }
  function formation(lineUp) {
    linedUp = lineUp;
    whistleBtn.classList.toggle('on', linedUp);
    scatterBtn.classList.toggle('on', !linedUp);
    for (const a of avs) move(a);
  }
  whistleBtn.addEventListener('click', () => { sfx.pcChime(); formation(true); });
  scatterBtn.addEventListener('click', () => { sfx.pcClick(); formation(false); });

  function measureBubble(a) {
    const style = getComputedStyle(a.bubble);
    a.w = parseFloat(style.width) || a.bubble.offsetWidth;
    a.h = a.bubble.offsetHeight;
    a.base = -a.bubble.offsetTop - a.h;
  }
  const bubbleSizes = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const a = avs.find(item => item.bubble === target);
      if (a) measureBubble(a);
    }
  });

  function build() {
    bubbleSizes.disconnect();
    const photos = getPhotos(), friends = getFriends(), profiles = getProfiles?.() || [];
    clips.innerHTML = photos.map((p, i) => {
      const near = i % 2;
      return `<button type="button" class="pz-pol" data-i="${i}" aria-label="${esc(p.title || '사진 열기')}"
        style="--depth:${near};--scale:${near ? 1 : .8};animation-delay:${-i*.73 % 4}s">
        <img src="${esc(p.thumb || p.src)}" alt="" loading="lazy"><span>${esc(p.title || '')}</span></button>`;
    }).join('');

    const latest = new Map(), media = new Map();
    for (const f of friends) if (f.name && !latest.has(f.name)) latest.set(f.name, f);
    for (const post of getPictoFeed?.() || []) {
      if (!post.name || !(post.drawing || post.photo)) continue;
      if (!media.has(post.name) || Date.parse(post.date) >= Date.parse(media.get(post.name).date)) media.set(post.name, post);
    }
    const people = profiles.slice();
    const names = new Set(people.map(p => p.name));
    for (const name of media.keys()) if (!names.has(name)) people.push({ name });
    if (!profiles.length) {
      for (const name of latest.keys()) if (!media.has(name)) people.push({ name });
      if (!people.length) people.push({ name: ownerName() || '나' });
    }
    const meId = getMeId?.();
    people.sort((a,b) => Number(b.id === meId && !!meId) - Number(a.id === meId && !!meId)
      || Number(media.has(b.name)) - Number(media.has(a.name)));
    world.replaceChildren();
    card.hidden = true;
    selected = null;
    avs = people.slice(0, 24).map((p, i) => {
      const recent = latest.get(p.name), post = media.get(p.name) || recent;
      const seed = p.id || p.name, me = !!meId && p.id === meId;
      const r = rng(hash(seed + i));
      const text = post?.text || (media.has(p.name) ? '' : p.bio || '');
      const mood = moods.get(recent?.mood || p.mood) || moods.values().next().value || '';
      const photo = !media.has(p.name) && (photos.find(x => x.id === post?.photoId) || photos[hash(seed) % photos.length]);
      const images = (post?.drawing ? `<img class="av-bdraw" src="${esc(post.drawing)}" alt="손그림">` : '')
        + (post?.photo ? `<img class="av-bphoto" src="${esc(post.photo)}" alt="사진">` : '');
      const el = document.createElement('div');
      el.className = 'av' + (me ? ' me' : '');
      el.innerHTML = `<div class="av-shadow"></div>
        <div class="av-bubble">
          <span class="av-bname"><span class="av-bmood">${mood}</span> ${esc(p.name)}</span>
          <div class="av-bbody">${images || (photo ? `<img src="${esc(photo.thumb || photo.src)}" alt="">` : '')}
            ${text || !images ? `<p>${esc(text || '광장 산책 중!')}</p>` : ''}</div>
        </div>
        <button type="button" class="av-body" aria-label="${esc(p.name)}">${avatarSVG(seed, { favoriteColor: recent?.color, mii: p.mii })}</button>
        <span class="av-tag">${esc(p.name)}</span>`;
      world.appendChild(el);
      hydrateMiiSVG(el, resolveMiiConfig(seed, p.mii));
      const bubble = el.querySelector('.av-bubble');
      // Anchor the tail independently of entrance animation and inherited scaling.
      bubble.style.transform = 'translateX(calc(-50% + var(--bx, 0px)))';
      bubble.style.left = '0';
      bubble.style.transitionProperty = 'opacity';
      bubbleSizes.observe(bubble);
      const a = { el, bubble, p, photo, post, text, mood, r, speed: 16+r()*22 };
      el.querySelector('.av-body').onclick = bubble.onclick = () => select(a);
      return a;
    });
    $('Count').textContent = `${avs.length}명`;
    linedUp = false;
    measure();
    formation(false);
    rotateTalk();
    render(0);
  }

  function select(a) {
    sfx.mii();
    a.el.classList.remove('hop', 'wave'); void a.el.offsetWidth; a.el.classList.add('hop', 'wave');
    setTimeout(() => a.el.classList.remove('hop', 'wave'), 1500);
    if (!linedUp) { a.wait = 2.5; a.tx = a.x; a.ty = a.y; }
    selected = a;
    $('Photo').hidden = !a.photo;
    if (a.photo) $('Img').src = a.photo.src;
    $('Name').textContent = a.p.name;
    $('Date').textContent = a.post?.date ? new Date(a.post.date).toLocaleDateString('ko-KR') : a.photo?.title || '';
    $('CardMood').innerHTML = a.mood;
    $('Text').textContent = a.text;
    const src = a.post?.drawing || a.post?.photo;
    $('CardDraw').hidden = !src;
    const img = $('CardDrawImg');
    img.className = a.post?.drawing ? 'av-bdraw' : 'av-bphoto';
    img.alt = a.post?.drawing ? '손그림' : '사진';
    $('CardDraw').querySelector('.extra-photo')?.remove();
    if (a.post?.drawing && a.post.photo) {
      const extra = new Image();
      extra.className = 'av-bphoto extra-photo';
      extra.alt = '사진';
      extra.src = a.post.photo;
      $('CardDraw').append(extra);
    }
    if (src) img.src = src;
    else img.removeAttribute('src');
    card.hidden = false;
  }

  function rotateTalk() {
    speakers = avs.slice();
    for (let i = speakers.length-1; i > 0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [speakers[i], speakers[j]] = [speakers[j], speakers[i]];
    }
    speakers.sort((a,b) => Number(!!(b.post?.drawing || b.post?.photo)) - Number(!!(a.post?.drawing || a.post?.photo)));
    speakers.forEach(measureBubble);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (now-last)/1000); last = now;
    render(dt);
  }

  function render(dt) {
    const boxes = [];
    for (const a of avs) {
      const dx = a.tx-a.x, dy = a.ty-a.y, d = Math.hypot(dx,dy);
      if (d < 1) {
        a.el.classList.remove('walk');
        if (!linedUp && (a.wait -= dt) <= 0) move(a);
      } else {
        a.el.classList.add('walk');
        const step = Math.min(1, (linedUp ? 130 : a.speed)*depth(a.y)*dt/d);
        a.x += dx*step; a.y += dy*step;
        a.el.classList.toggle('left', dx < 0);
      }
      const sc = depth(a.y);
      a.headY = a.y-74*sc;
      a.el.style.transform = `translate3d(${a.x}px,${a.y}px,0) scale(${sc})`;
    }
    for (const a of speakers) {
      const sc = depth(a.y);
      // Work in viewport pixels and convert the offset back to local Mii units.
      const w = a.w*sc, h = a.h*sc;
      const x = clamp(a.x-w/2, 12, width-12-w), y = a.y-a.base*sc-h;
      const show = boxes.length < Math.max(2, Math.ceil(avs.length/3)) && y >= 12 && w <= width-24 &&
        !boxes.some(b => x < b.right+12 && x+w+12 > b.x && y < b.bottom+26 && y+h+26 > b.y) &&
        !avs.some(b => b !== a && b.x > x-8 && b.x < x+w+8 && b.headY > y-12 && b.headY < y+h+8);
      if (show) {
        boxes.push({ x, y, right: x+w, bottom: y+h });
        a.bubble.style.setProperty('--bx', `${(x+w/2-a.x)/sc}px`);
      }
      a.el.style.zIndex = Math.round(a.y) + (show ? 10000 : 0);
      a.el.classList.toggle('talk', show);
      a.bubble.style.visibility = show ? 'visible' : 'hidden';
    }
  }

  // clothesline: drag to scroll (mouse), click a polaroid to view
  let ld = null;
  line.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') ld = { x: e.clientX, s: line.scrollLeft, moved: false }; });
  addEventListener('pointermove', e => { if (!ld) return; const dx = e.clientX - ld.x; if (Math.abs(dx) > 5) ld.moved = true; line.scrollLeft = ld.s - dx; });
  addEventListener('pointerup', () => { setTimeout(() => { ld = null; }, 0); });
  addEventListener('pointercancel', () => { ld = null; });
  line.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { line.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  clips.addEventListener('click', e => {
    if (ld?.moved) return;
    const b = e.target.closest('.pz-pol');
    if (b) { sfx.pcClick(); onPhoto(+b.dataset.i, getPhotos()); }
  });
  root.querySelector('#pzPhoto').addEventListener('click', () => {
    if (!selected?.photo) return;
    const photos = getPhotos(); onPhoto(Math.max(0, photos.findIndex(p => p.id === selected.photo.id)), photos);
  });
  root.querySelector('#pzCardClose').addEventListener('click', () => { sfx.pcClose(); card.hidden = true; });
  for (const btn of [$('Close'), $('BackBtn')]) {
    btn.addEventListener('click', () => { sfx.pcClose(); close(); });
  }
  root.addEventListener('pointerdown', e => {
    if (!card.hidden && !e.target.closest('.pz-card, .av-body, .av-bubble')) card.hidden = true;
  });
  addEventListener('resize', () => {
    if (isOpen) { measure(); rotateTalk(); render(0); }
  });

  function open() {
    if (isOpen) return;
    isOpen = true;
    root.hidden = false;
    root.classList.remove('out');
    sfx.pcChime();
    sfx.bgm(bgmTrack);
    syncAudio();
    syncMe();
    tick();
    build();
    last = performance.now();
    raf = requestAnimationFrame(frame);
    talkTimer = setInterval(rotateTalk, 5200);
    clockTimer = setInterval(tick, 1000);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.add('out');
    sfx.bgm(null);
    selected = null;
    cancelAnimationFrame(raf);
    clearInterval(talkTimer);
    clearInterval(clockTimer);
    bubbleSizes.disconnect();
    setTimeout(() => {
      if (isOpen) return;
      root.hidden = true;
      world.replaceChildren();
      avs = [];
      speakers = [];
    }, 300);
    onClose?.();
  }
  return {
    open, close, syncMe,
    refresh() { if (isOpen) build(); },
    get bgmTrack() { return bgmTrack; },
    get isOpen() { return isOpen; },
    get cardOpen() { return !card.hidden; },
    closeCard() { card.hidden = true; },
  };
}
