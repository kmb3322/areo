// Windows Vista UI Sound Effects (general OS) + Nintendo Wii U SFX (Mii Plaza & PictoChat)
const KEY = 'aero.sfx';
let enabled = true;
try { const v = localStorage.getItem(KEY); if (v != null) enabled = JSON.parse(v); } catch {}

const SOUNDS = {
  // General OS / Desktop / Windows / IE — authentic Windows Vista sounds
  tick:    { url: 'sfx/vista-tick.mp3',  vol: 0.48 },
  click:   { url: 'sfx/vista-click.mp3', vol: 0.55 },
  close:   { url: 'sfx/vista-close.mp3', vol: 0.48 },
  flip:    { url: 'sfx/vista-flip.mp3',  vol: 0.42 },
  chime:   { url: 'sfx/vista-chime.mp3', vol: 0.48 },
  // Mii Plaza & PictoChat — authentic Nintendo Wii U sounds
  mii:     { url: 'sfx/wiiu-mii.mp3',    vol: 0.56 },
  pcTick:  { url: 'sfx/wiiu-tick.mp3',   vol: 0.55 },
  pcClick: { url: 'sfx/wiiu-click.mp3',  vol: 0.55 },
  pcClose: { url: 'sfx/wiiu-close.mp3',  vol: 0.60 },
  pcChime: { url: 'sfx/wiiu-chime.mp3',  vol: 0.52 },
};

let ctx = null;
const buffers = new Map();
const loading = new Map();

function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function loadBuffer(c, key) {
  if (buffers.has(key)) return Promise.resolve(buffers.get(key));
  if (loading.has(key)) return loading.get(key);
  const spec = SOUNDS[key];
  if (!spec) return Promise.resolve(null);
  const p = fetch(spec.url)
    .then(r => (r.ok ? r.arrayBuffer() : null))
    .then(arr => (arr ? c.decodeAudioData(arr) : null))
    .then(buf => {
      if (buf) buffers.set(key, buf);
      loading.delete(key);
      return buf;
    })
    .catch(() => {
      loading.delete(key);
      return null;
    });
  loading.set(key, p);
  return p;
}

function playFallback(spec) {
  try {
    const a = new Audio(spec.url);
    a.volume = spec.vol;
    a.play().catch(() => {});
  } catch {}
}

function play(key) {
  if (!enabled) return;
  const spec = SOUNDS[key];
  if (!spec) return;
  const c = ensureCtx();
  if (!c) return playFallback(spec);
  const cached = buffers.get(key);
  if (cached) {
    const src = c.createBufferSource();
    src.buffer = cached;
    const gain = c.createGain();
    gain.gain.value = spec.vol;
    src.connect(gain);
    gain.connect(c.destination);
    src.start(0);
    return;
  }
  playFallback(spec);
  loadBuffer(c, key);
}

function warmAll() {
  if (!enabled) return;
  const c = ensureCtx();
  if (!c) return;
  for (const key of Object.keys(SOUNDS)) loadBuffer(c, key);
}
window.addEventListener('pointerdown', warmAll, { once: true, passive: true });
window.addEventListener('keydown', warmAll, { once: true, passive: true });

const BGM_TRACKS = {
  plaza:    { url: 'sfx/wiiu-plaza-bgm.mp3',    vol: 0.28 },
  miimaker: { url: 'sfx/wiiu-miimaker-bgm.mp3', vol: 0.28 },
};
let bgmAudio = null;
let bgmKey = null;
let bgmMuted = false;
try { const v = localStorage.getItem('aero.bgmMuted'); if (v != null) bgmMuted = JSON.parse(v); } catch {}

function setBgm(key) {
  if (!key) {
    bgmKey = null;
    if (bgmAudio) { bgmAudio.pause(); bgmAudio.currentTime = 0; }
    return;
  }
  const spec = BGM_TRACKS[key];
  if (!spec) return;
  if (bgmKey === key && bgmAudio && !bgmAudio.paused) return;
  bgmKey = key;
  if (!bgmAudio) {
    bgmAudio = new Audio();
    bgmAudio.loop = true;
    bgmAudio.preload = 'none';
  }
  const fullSrc = new URL(spec.url, location.href).href;
  if (bgmAudio.src !== fullSrc) bgmAudio.src = fullSrc;
  bgmAudio.volume = (enabled && !bgmMuted) ? spec.vol : 0;
  if (enabled && !bgmMuted) {
    bgmAudio.play().catch(() => {});
  } else {
    bgmAudio.pause();
  }
}

function toggleBgmMute() {
  bgmMuted = !bgmMuted;
  try { localStorage.setItem('aero.bgmMuted', JSON.stringify(bgmMuted)); } catch {}
  if (bgmAudio && bgmKey) {
    const spec = BGM_TRACKS[bgmKey];
    if (bgmMuted || !enabled) bgmAudio.pause();
    else {
      bgmAudio.volume = spec ? spec.vol : 0.28;
      bgmAudio.play().catch(() => {});
    }
  }
  return !bgmMuted;
}

export const sfx = {
  get enabled() { return enabled; },
  get bgmOn() { return enabled && !bgmMuted; },
  setEnabled(v) {
    enabled = !!v;
    try { localStorage.setItem(KEY, JSON.stringify(enabled)); } catch {}
    if (!enabled && bgmAudio) bgmAudio.pause();
    else if (enabled && bgmKey && !bgmMuted) setBgm(bgmKey);
    if (enabled) this.chime();
  },
  toggle() { this.setEnabled(!enabled); return enabled; },
  bgm(key) { setBgm(key); },
  toggleBgm() { return toggleBgmMute(); },
  tick()    { play('tick'); },
  click()   { play('click'); },
  open()    {},
  close()   { play('close'); },
  flip()    { play('flip'); },
  chime()   { play('chime'); },
  mii()     { play('mii'); },
  pcTick()  { play('pcTick'); },
  pcClick() { play('pcClick'); },
  pcClose() { play('pcClose'); },
  pcChime() { play('pcChime'); },
};
