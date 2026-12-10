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

// Nintendo 3DS StreetPass Mii Plaza / Wii Mii Channel bright concentric stone plaza floor
function mosaicSVG() {
  const r = rng(142);
  const palettes = [
    ['#f8fbff', '#eef5fc', '#ffffff', '#e8f1fa', '#f3f8fe'],
    ['#fdf6e4', '#f7ecd2', '#fffbf0', '#f1e4c6', '#faf1dc'],
    ['#8fd0f8', '#7ac4f2', '#a2dafc', '#6fb9eb'],
  ];
  const point = (radius, angle) => [128 + Math.cos(angle) * radius, 128 + Math.sin(angle) * radius]
    .map(n => n.toFixed(2)).join(' ');
  const ring = (inner, outer, count, colors, offset = 0) => Array.from({ length: count }, (_, i) => {
    const step = Math.PI * 2 / count, a = step * (i + offset), b = a + step;
    const path = `M${point(inner, a)}L${point(outer, a)}A${outer} ${outer} 0 0 1 ${point(outer, b)}L${point(inner, b)}A${inner} ${inner} 0 0 0 ${point(inner, a)}Z`;
    const edge = `M${point(inner + .8, a + .005)}L${point(outer - .8, a + .005)}A${outer - .8} ${outer - .8} 0 0 1 ${point(outer - .8, b - .005)}`;
    return `<path d="${path}" fill="${colors[Math.floor(r() * colors.length)]}" stroke="#a8c2d8" stroke-opacity=".42" stroke-width=".62"/><path d="${edge}" fill="none" stroke="#ffffff" stroke-opacity=".8" stroke-width=".55"/>`;
  }).join('');
  const stones = Array.from({ length: 8 }, (_, i) => {
    const inner = 30 + i * 11;
    return ring(inner, inner + 11, 14 + i * 7, palettes[i % 2], i % 2 * .5);
  }).join('');
  const rays = Array.from({ length: 8 }, (_, i) => {
    const angle = i * Math.PI / 4;
    const tip = point(i % 2 ? 20 : 26, angle);
    return `<path d="M128 128L${point(8, angle - .42)}L${tip}Z" fill="#59b0ec"/><path d="M128 128L${point(8, angle + .42)}L${tip}Z" fill="#e6f7ff"/>`;
  }).join('');
  return `<svg viewBox="0 0 256 256" preserveAspectRatio="none">
    <defs><radialGradient id="pzFloorLight" cx=".38" cy=".24" r=".76">
      <stop stop-color="#ffffff" stop-opacity=".48"/><stop offset=".7" stop-color="#eaf6ff" stop-opacity="0"/><stop offset="1" stop-color="#4e7da8" stop-opacity=".22"/>
    </radialGradient></defs>
    <circle cx="128" cy="128" r="128" fill="#dcebf7"/>
    ${stones}
    ${ring(118, 125, 68, palettes[2])}
    <circle cx="128" cy="128" r="29.6" fill="#e8f6ff" stroke="#7cbce8" stroke-width="1.2"/>
    <circle cx="128" cy="128" r="25" fill="#d4eeff" stroke="#ffffff" stroke-width="1.6"/>
    ${rays}
    <circle cx="128" cy="128" r="124.5" fill="url(#pzFloorLight)"/>
    <circle cx="128" cy="128" r="125.5" fill="none" stroke="#ffffff" stroke-width="2"/>
  </svg>`;
}

export function createPlaza({ root, getPhotos, getFriends, getProfiles, getMeId, ownerName, onPhoto, onClose }) {
  const world = root.querySelector('#pzWorld'), clips = root.querySelector('#pzClips'), line = root.querySelector('#pzLine');
  const card = root.querySelector('#pzCard');
  const floorEl = root.querySelector('.pz-floor'), fountainEl = root.querySelector('.pz-fountain');
  const countEl = root.querySelector('#pzCount');
  const whistleBtn = root.querySelector('#pzWhistle');
  const scatterBtn = root.querySelector('#pzScatter');
  let avs = [], raf = 0, last = 0, isOpen = false, talkTimer = 0, selected = null;
  let linedUp = false;
  let floor, fountain;
  floorEl.innerHTML = '';

  function measure() {
    const r = root.getBoundingClientRect();
    const w = r.width || innerWidth;
    const h = r.height || innerHeight;
    floor = {
      cx: w * 0.5,
      cy: h * 0.68,
      rx: Math.min(w * 0.41, 560),
      ry: Math.min(h * 0.17, 155),
      top: h * 0.50,
      bottom: h * 0.87,
    };
    fountain = { x: -9999, y: -9999, rx: 1, ry: 1 };
  }

  function clearsFountain() {
    return true;
  }

  function randomSpot(r, from) {
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      const spot = { x: floor.cx + Math.cos(a) * d * floor.rx, y: floor.cy + Math.sin(a) * d * floor.ry };
      if (clearsFountain(from || spot, spot)) return spot;
    }
    return from || { x: floor.cx, y: floor.cy + floor.ry * .9 };
  }
  const depth = y => {
    const perspective = clamp(.55 + .75 * (y - floor.top) / (floor.bottom - floor.top || 1), .5, 1.35);
    return perspective * clamp(innerHeight / 500, .7, 1);
  };

  function syncHud() {
    if (countEl) countEl.textContent = `${avs.length}명`;
    if (whistleBtn) whistleBtn.classList.toggle('on', linedUp);
    if (scatterBtn) scatterBtn.classList.toggle('on', !linedUp);
  }

  // Wii Mii Channel / 3DS Mii Plaza signature "Whistle" — lines all Miis into neat front rows!
  function whistle() {
    if (!avs.length) return;
    linedUp = true;
    sfx.pcChime();
    const cols = Math.min(6, Math.max(3, Math.ceil(avs.length / 2)));
    const rows = Math.ceil(avs.length / cols);
    avs.forEach((a, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const rowCount = Math.min(cols, avs.length - row * cols);
      const nx = rowCount > 1 ? (col / (rowCount - 1) - 0.5) * 1.45 : 0;
      const ny = 0.25 + (row / Math.max(1, rows - 1 || 1)) * 0.62;
      a.tx = floor.cx + nx * floor.rx * 0.85;
      a.ty = floor.cy + ny * floor.ry * 0.88;
      a.wait = 9999;
      a.el.classList.remove('hop', 'wave');
      setTimeout(() => {
        if (!isOpen) return;
        a.el.classList.add('hop', 'wave');
        setTimeout(() => a.el.classList.remove('hop', 'wave'), 1200);
      }, 180 + idx * 35);
    });
    syncHud();
  }

  function scatter() {
    linedUp = false;
    sfx.pcClick();
    avs.forEach(a => {
      a.wait = a.r() * 1.4;
      const s = randomSpot(a.r, a);
      a.tx = s.x; a.ty = s.y;
    });
    syncHud();
  }

  function build() {
    const photos = getPhotos(), friends = getFriends();
    const profiles = typeof getProfiles === 'function' ? getProfiles() : [];
    const meId = typeof getMeId === 'function' ? getMeId() : '';
    clips.innerHTML = photos.map((p, i) => `<button type="button" class="pz-pol" data-i="${i}" aria-label="${esc(p.title || '사진 열기')}" style="--r0:${(-2 - (i * 7) % 4)}deg;--r1:${(2 + (i * 5) % 3)}deg;animation-delay:${-(i * 0.7) % 3.6}s"><img src="${esc(p.thumb || p.src)}" alt="" loading="lazy"><span>${esc(p.title || '')}</span></button>`).join('');

    // Build Mii crowd from registered profiles (each with their real profile name & saved Mii)
    let people = [];
    if (profiles.length) {
      const latestByName = new Map();
      for (const f of friends) {
        if (f.name && !latestByName.has(f.name)) latestByName.set(f.name, f);
      }
      people = profiles.map(prof => {
        const recent = latestByName.get(prof.name);
        return {
          id: prof.id,
          name: prof.name,
          me: !!meId && prof.id === meId,
          mii: prof.mii || null,
          text: recent?.text || prof.bio || '',
          mood: recent?.mood || prof.mood || '',
          date: recent?.date || '',
          color: recent?.color || '',
          photoId: recent?.photoId || '',
        };
      });
    } else {
      people = [{ name: ownerName() || '나', text: '', me: true },
        ...friends.map(f => ({ name: f.name, text: f.text, mood: f.mood, date: f.date, color: f.color, photoId: f.photoId }))];
    }
    const list = people.slice(0, 24);
    world.innerHTML = '';
    linedUp = false;
    avs = list.map((p, i) => {
      const r = rng(hash(p.name + i));
      const photo = (p.photoId && photos.find(x => x.id === p.photoId))
        || (photos.length ? photos[(hash(p.name) + i) % photos.length] : null);
      const el = document.createElement('div');
      el.className = 'av' + (p.me ? ' me' : '');
      const shirtHex = p.mii && Number.isInteger(p.mii.shirt) ? SHIRT[p.mii.shirt % SHIRT.length] : p.color;
      const tagStyle = shirtHex && !p.me ? ` style="background:${esc(shirtHex)};border-color:rgba(255,255,255,.85)"` : '';
      const avatarSeed = p.id || (p.name + (p.me ? '*' : ''));
      el.innerHTML = `<div class="av-shadow"></div>
        <div class="av-bubble">
          <span class="av-bname">${esc(p.name)}</span>
          <div class="av-bbody">${photo ? `<img src="${esc(photo.thumb || photo.src)}" alt="">` : ''}${p.text ? `<p>${esc(p.mood ? p.mood + ' ' : '')}${esc(p.text)}</p>` : `<p>${esc(p.mood || '광장 산책 중!')}</p>`}</div>
        </div>
        <button type="button" class="av-body" aria-label="${esc(p.name)}">${avatarSVG(avatarSeed, { favoriteColor: p.color, mii: p.mii })}</button>
        <span class="av-tag"${tagStyle}>${esc(p.name)}</span>`;
      hydrateMiiSVG(el, resolveMiiConfig(avatarSeed, p.mii));
      world.appendChild(el);
      const angle = (i + .35 + r() * .28) / list.length * Math.PI * 2;
      const radius = .65 + r() * .16;
      const spot = { x: floor.cx + Math.cos(angle) * floor.rx * radius, y: floor.cy + Math.sin(angle) * floor.ry * radius };
      const s = clearsFountain(spot, spot) ? spot : randomSpot(r);
      const a = { el, p, photo, r, x: s.x, y: s.y, tx: s.x, ty: s.y, wait: r() * 3, speed: 42 + r() * 32, left: r() < .5, walking: false };
      el.classList.toggle('left', a.left);
      el.querySelector('.av-body').addEventListener('click', () => select(a));
      el.querySelector('.av-bubble').addEventListener('click', () => select(a));
      return a;
    });
    syncHud();
  }

  function select(a) {
    sfx.mii();
    a.el.classList.remove('hop', 'wave'); void a.el.offsetWidth; a.el.classList.add('hop', 'wave');
    setTimeout(() => a.el.classList.remove('hop', 'wave'), 1500);
    if (!linedUp) { a.wait = 2.5; a.tx = a.x; a.ty = a.y; }
    selected = a;
    const img = root.querySelector('#pzImg');
    root.querySelector('#pzPhoto').hidden = !a.photo;
    if (a.photo) img.src = a.photo.src;
    root.querySelector('#pzName').textContent = a.p.name;
    root.querySelector('#pzDate').textContent = a.p.date ? new Date(a.p.date).toLocaleDateString('ko-KR') : (a.photo?.title || '');
    root.querySelector('#pzText').textContent = [a.p.mood, a.p.text].filter(Boolean).join(' ');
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
        if (a.walking) { a.walking = false; a.el.classList.remove('walk'); a.wait = linedUp ? 9999 : (1.5 + a.r() * 5); }
        if (!linedUp) {
          a.wait -= dt;
          if (a.wait <= 0) { const s = randomSpot(a.r, a); a.tx = s.x; a.ty = s.y; }
        }
      } else {
        if (!a.walking) { a.walking = true; a.el.classList.add('walk'); }
        const sp = (linedUp ? 130 : a.speed) * depth(a.y) * dt;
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
  addEventListener('pointercancel', () => { ld = null; });
  line.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { line.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  const bgmBtn = root.querySelector('#pzBgmBtn');
  function syncBgmBtn() {
    if (!bgmBtn) return;
    const on = sfx.bgmOn;
    bgmBtn.classList.toggle('on', on);
    bgmBtn.textContent = on ? '🔊 BGM' : '🔇 BGM';
  }
  if (bgmBtn) {
    syncBgmBtn();
    bgmBtn.addEventListener('click', () => {
      sfx.pcTick();
      sfx.toggleBgm();
      syncBgmBtn();
    });
  }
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
  root.querySelector('#pzClose').addEventListener('click', () => { sfx.pcClose(); close(); });
  if (whistleBtn) whistleBtn.addEventListener('click', whistle);
  if (scatterBtn) scatterBtn.addEventListener('click', scatter);
  root.addEventListener('pointerdown', e => { if (!card.hidden && !e.target.closest('.pz-card, .av-body, .av-bubble')) card.hidden = true; });
  addEventListener('resize', () => {
    if (!isOpen) return;
    const old = floor; measure();
    for (const a of avs) {
      const nx = v => floor.cx + (v - old.cx) / old.rx * floor.rx, ny = v => floor.cy + (v - old.cy) / old.ry * floor.ry;
      a.x = nx(a.x); a.y = ny(a.y); a.tx = nx(a.tx); a.ty = ny(a.ty);
      if (!linedUp && !clearsFountain(a, a)) {
        const spot = randomSpot(a.r);
        a.x = spot.x; a.y = spot.y;
      }
      if (!linedUp && !clearsFountain(a, { x: a.tx, y: a.ty })) {
        a.tx = a.x; a.ty = a.y;
      }
    }
  });

  function open() {
    if (isOpen) return;
    isOpen = true; root.hidden = false; root.classList.remove('out'); card.hidden = true;
    sfx.pcChime();
    sfx.bgm('plaza');
    syncBgmBtn();
    measure(); build(); rotateTalk();
    last = performance.now(); raf = requestAnimationFrame(frame);
    talkTimer = setInterval(rotateTalk, 5200);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; root.classList.add('out');
    sfx.bgm(null);
    selected = null;
    cancelAnimationFrame(raf); clearInterval(talkTimer);
    setTimeout(() => { if (!isOpen) { root.hidden = true; world.innerHTML = ''; avs = []; } }, 300);
    onClose?.();
  }
  return {
    open, close,
    refresh() { if (isOpen) { measure(); build(); rotateTalk(); } },
    get isOpen() { return isOpen; },
    get cardOpen() { return !card.hidden; },
    closeCard() { card.hidden = true; },
  };
}
