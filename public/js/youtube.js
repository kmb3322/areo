// YouTube IFrame Player API controller (postMessage wire protocol, no external script).
// Supports any number of independent players; only one plays audio at a time.
const youtubeOrigin = 'https://www.youtube.com';
const videoIdPattern = /^[\w-]{11}$/;
const players = new Set();
let uid = 0;

export const YT_STATE = Object.freeze({ UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 });

export function extractYouTubeId(input) {
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const host = url.hostname;
    const [, page, id] = url.pathname.split('/');
    const videoId = host === 'youtu.be' ? page :
      /(^|\.)youtube\.com$/.test(host) ? (page === 'watch' ? url.searchParams.get('v') :
        ['embed', 'shorts', 'live'].includes(page) ? id : null) : null;
    return videoIdPattern.test(videoId || '') ? videoId : null;
  } catch { return null; }
}

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * createYouTubePlayer(target, onState?, options?)
 * target: an <iframe>, or a container element (an iframe is created inside it).
 * options: { controls: 0|1, exclusive: true, title }
 */
export function createYouTubePlayer(target, onState, options = {}) {
  const { controls = 1, exclusive = true, title = 'YouTube' } = options;
  let frame = target;
  let ownsFrame = false;
  if (!(target instanceof HTMLIFrameElement)) {
    frame = document.createElement('iframe');
    frame.className = 'yt-api-frame';
    frame.title = title;
    frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    target.append(frame);
    ownsFrame = true;
  }
  if (!frame.id) frame.id = 'ytp-' + (++uid);
  frame.referrerPolicy = 'strict-origin-when-cross-origin';

  const channel = frame.id;
  const listeners = new Set();
  const s = {
    active: false, ready: false, heard: false, videoId: '',
    state: YT_STATE.UNSTARTED, time: 0, stamp: 0, duration: 0, loaded: 0,
    volume: 100, muted: false,
  };
  let handshake = 0, fadeTimer = 0, destroyed = false;

  function post(message) {
    if (!s.active) return;
    frame.contentWindow?.postMessage(JSON.stringify({ ...message, id: channel, channel: 'widget' }), youtubeOrigin);
  }
  const command = (func, ...args) => post({ event: 'command', func, args });

  function startHandshake() {
    clearInterval(handshake);
    s.heard = false;
    let tries = 0;
    post({ event: 'listening' });
    handshake = setInterval(() => {
      if (s.heard || ++tries > 40) return clearInterval(handshake);
      post({ event: 'listening' });
    }, 250);
  }

  function setState(next) {
    if (next === s.state) return;
    s.time = currentTime();
    s.stamp = performance.now();
    s.state = next;
    if (next === YT_STATE.PLAYING && exclusive) pauseOthers();
    if (next === YT_STATE.ENDED && s.duration) s.time = s.duration;
    for (const cb of listeners) { try { cb(next); } catch (err) { console.error(err); } }
  }

  function applyInfo(info) {
    if (!info || typeof info !== 'object') return;
    if (typeof info.duration === 'number' && info.duration > 0) s.duration = info.duration;
    if (typeof info.videoLoadedFraction === 'number') s.loaded = info.videoLoadedFraction;
    if (typeof info.currentTime === 'number') { s.time = info.currentTime; s.stamp = performance.now(); }
    if (typeof info.volume === 'number' && !fadeTimer) s.volume = info.volume;
    if (typeof info.muted === 'boolean') s.muted = info.muted;
    if (typeof info.playerState === 'number') setState(info.playerState);
  }

  function onMessage(e) {
    if (!s.active || e.origin !== youtubeOrigin || e.source !== frame.contentWindow) return;
    let msg;
    try { msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    s.heard = true;
    if (msg.event === 'onReady') {
      s.ready = true;
      command('setVolume', s.volume);
      command(s.muted ? 'mute' : 'unMute');
    } else if (msg.event === 'onStateChange' && typeof msg.info === 'number') {
      setState(msg.info);
    } else if (msg.event === 'onError') {
      for (const cb of listeners) { try { cb('error', msg.info); } catch {} }
    }
    applyInfo(msg.info);
  }

  function currentTime() {
    let t = s.time;
    if (s.state === YT_STATE.PLAYING && s.stamp) t += (performance.now() - s.stamp) / 1000;
    return s.duration ? Math.min(t, s.duration) : t;
  }

  function stopFade() {
    if (!fadeTimer) return;
    clearInterval(fadeTimer);
    fadeTimer = 0;
    command('setVolume', s.volume);
  }

  const onLoad = () => { if (s.active) startHandshake(); };
  frame.addEventListener('load', onLoad);
  window.addEventListener('message', onMessage);
  if (typeof onState === 'function') listeners.add(onState);

  const api = {
    frame,
    get videoId() { return s.videoId; },
    load(id, start = 0) {
      if (!videoIdPattern.test(id || '')) return;
      stopFade();
      if (exclusive) pauseOthers();
      s.videoId = id;
      s.time = start; s.stamp = performance.now(); s.duration = 0; s.loaded = 0;
      setState(YT_STATE.UNSTARTED);
      if (s.active && s.ready && frame.getAttribute('src')) {
        command('loadVideoById', { videoId: id, startSeconds: start });
        return;
      }
      s.active = true; s.ready = false;
      const params = new URLSearchParams({
        autoplay: '1', enablejsapi: '1', rel: '0', playsinline: '1', iv_load_policy: '3',
        controls: String(controls), origin: location.origin, widget_referrer: location.href,
      });
      if (start) params.set('start', String(Math.floor(start)));
      frame.src = `${youtubeOrigin}/embed/${encodeURIComponent(id)}?${params}`;
    },
    play() { stopFade(); if (exclusive) pauseOthers(); command('playVideo'); },
    pause() { stopFade(); command('pauseVideo'); },
    toggle() { (s.state === YT_STATE.PLAYING || s.state === YT_STATE.BUFFERING) ? api.pause() : api.play(); },
    // Short volume ramp before pausing so a hand-off between apps never clicks.
    fadePause(ms = 320) {
      if (!s.active || fadeTimer || !(s.state === YT_STATE.PLAYING || s.state === YT_STATE.BUFFERING)) return;
      const from = s.muted ? 0 : s.volume, steps = Math.max(1, Math.round(ms / 40));
      let i = 0;
      fadeTimer = setInterval(() => {
        i++;
        if (i >= steps) {
          clearInterval(fadeTimer); fadeTimer = 0;
          command('pauseVideo');
          command('setVolume', s.volume);
          return;
        }
        command('setVolume', Math.round(from * (1 - i / steps)));
      }, 40);
    },
    seekTo(seconds, allowSeekAhead = true) {
      if (!s.active) return;
      const t = Math.max(0, s.duration ? Math.min(seconds, s.duration - 0.25) : seconds);
      s.time = t; s.stamp = performance.now();
      command('seekTo', t, allowSeekAhead);
      if (s.state === YT_STATE.ENDED) api.play();
    },
    getCurrentTime: currentTime,
    getDuration: () => s.duration,
    getLoadedFraction: () => s.loaded,
    setVolume(v) {
      s.volume = Math.max(0, Math.min(100, Math.round(v)));
      if (fadeTimer) return;
      command('setVolume', s.volume);
      if (s.volume > 0 && s.muted) api.unMute();
    },
    getVolume: () => s.volume,
    mute() { s.muted = true; command('mute'); },
    unMute() { s.muted = false; command('unMute'); },
    isMuted: () => s.muted,
    getState: () => s.state,
    isPlaying: () => s.state === YT_STATE.PLAYING || s.state === YT_STATE.BUFFERING,
    isLoaded: () => s.active && !!frame.getAttribute('src'),
    onStateChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    // legacy helpers used by wmp.js
    command,
    clear() {
      stopFade();
      clearInterval(handshake);
      s.active = false; s.ready = false; s.videoId = '';
      s.time = 0; s.duration = 0; s.loaded = 0;
      frame.removeAttribute('src');
      setState(YT_STATE.UNSTARTED);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      api.clear();
      listeners.clear();
      frame.removeEventListener('load', onLoad);
      window.removeEventListener('message', onMessage);
      players.delete(api);
      if (ownsFrame) frame.remove();
    },
  };
  players.add(api);
  function pauseOthers() {
    for (const p of players) if (p !== api) p.fadePause();
  }
  return api;
}

/**
 * Wires an <input type="range"> as a live seekbar for a player.
 * Updates every 250ms, supports click/drag scrubbing and keyboard.
 */
export function bindSeekbar(input, player, { onTime } = {}) {
  let scrubbing = false, lastSeek = 0, timer = 0;
  input.min = '0';
  input.step = 'any';

  function paint(cur, dur) {
    const p = dur > 0 ? Math.min(1, cur / dur) : 0;
    input.style.setProperty('--p', (p * 100).toFixed(3) + '%');
    input.style.setProperty('--b', (Math.min(1, player.getLoadedFraction()) * 100).toFixed(2) + '%');
    onTime?.(cur, dur);
  }

  function tick() {
    if (scrubbing) return;
    const dur = player.getDuration();
    const cur = player.isLoaded() ? player.getCurrentTime() : 0;
    input.disabled = !(dur > 0);
    input.max = String(dur > 0 ? dur : 1);
    input.value = String(cur);
    input.setAttribute('aria-valuetext', `${fmtTime(cur)} / ${fmtTime(dur)}`);
    paint(cur, dur);
  }

  const begin = () => { if (!input.disabled) scrubbing = true; };
  const onInput = () => {
    scrubbing = true;
    const v = +input.value, now = performance.now();
    paint(v, player.getDuration());
    if (now - lastSeek > 140) { lastSeek = now; player.seekTo(v, false); }
  };
  const commit = () => {
    if (input.disabled) return;
    player.seekTo(+input.value, true);
    scrubbing = false;
    tick();
  };
  const release = () => { if (scrubbing) commit(); };

  input.addEventListener('pointerdown', begin);
  input.addEventListener('input', onInput);
  input.addEventListener('change', release);
  input.addEventListener('pointerup', release);
  input.addEventListener('pointercancel', release);
  input.addEventListener('blur', release);
  timer = setInterval(() => { if (!document.hidden && input.offsetParent) tick(); }, 250);
  const off = player.onStateChange(() => tick());
  tick();

  return {
    refresh: tick,
    destroy() {
      clearInterval(timer); off();
      input.removeEventListener('pointerdown', begin);
      input.removeEventListener('input', onInput);
      input.removeEventListener('change', release);
      input.removeEventListener('pointerup', release);
      input.removeEventListener('pointercancel', release);
      input.removeEventListener('blur', release);
    },
  };
}
