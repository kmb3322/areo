// Media Player 9 × Frutiger Aero Wave — Session Media Player + YouTube Search & Embed
import { sfx } from './sfx.js';
import { createYouTubePlayer, extractYouTubeId, YT_STATE } from './youtube.js';

function playClick() {
  // A blocked audio context should never prevent the control from working.
  try { sfx.click(); } catch {}
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = sec => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

function syncRangeFill(input) {
  const min = Number(input.min || 0), max = Number(input.max || 100);
  const pct = max > min ? (Number(input.value) - min) * 100 / (max - min) : 0;
  input.style.setProperty('--pct', pct + '%');
}

const THEMES = [
  { id: 'aqua', label: 'Aqua' },
  { id: 'emerald', label: 'Vista Emerald' },
  { id: 'sapphire', label: 'Deep Sapphire' },
  { id: 'amethyst', label: 'Y2K Amethyst' },
  { id: 'pearl', label: 'Silver Pearl' },
];
const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [7, 4, 0, 1, 2],
  aqua: [-1, 3, 5, 4, 3],
  club: [4, 2, 4, 3, 1],
  acoustic: [3, 1, 2, 4, 3],
};
const PLAY_MODES = ['off', 'repeat-all', 'repeat-one', 'shuffle'];
const MODE_LABELS = { off: 'Off', 'repeat-all': 'Repeat All', 'repeat-one': 'Repeat One', shuffle: 'Shuffle' };
const PRESET_LABELS = { flat: 'Flat', bass: 'Bass Boost', aqua: 'Aqua Pop', club: 'Club', acoustic: 'Acoustic' };

export function createWMP({ root, toast }) {
  const navBtns = [...root.querySelectorAll('.wmp-nav-btn')];
  const panes = [...root.querySelectorAll('.wmp-pane')];
  const video = root.querySelector('#wmpVideo');
  const ytFrame = root.querySelector('#wmpYt');
  const stageOverlay = root.querySelector('#wmpIdle');
  const stageStatus = root.querySelector('#wmpStageStatus');
  const nowTitle = root.querySelector('#wmpNowTitle');
  const nowSub = root.querySelector('#wmpNowSub');
  const playBtn = root.querySelector('#wmpPlay');
  const stopBtn = root.querySelector('#wmpStop');
  const prevBtn = root.querySelector('#wmpPrev');
  const nextBtn = root.querySelector('#wmpNext');
  const seek = root.querySelector('#wmpSeek');
  const vol = root.querySelector('#wmpVol');
  const muteBtn = root.querySelector('#wmpMute');
  const timeEl = root.querySelector('#wmpTime');
  const themeSwatches = [...root.querySelectorAll('#wmpThemeBar .wmp-swatch[data-theme]')];
  const screenEl = root.querySelector('.wmp-screen');
  let playOverlay = screenEl.querySelector('.wmp-play-overlay');
  if (!playOverlay) {
    playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'wmp-play-overlay';
    playOverlay.setAttribute('aria-label', 'Play Video');
    playOverlay.hidden = true;
    screenEl.append(playOverlay);
  }
  const fullBtn = root.querySelector('#wmpFullBtn');
  const compactBtn = root.querySelector('#wmpCompactBtn');
  const eqBtn = root.querySelector('#wmpEqBtn');
  const enh = root.querySelector('#wmpEnh');
  const eqToggle = root.querySelector('#wmpEqToggle');
  const eqPreset = root.querySelector('#wmpEqPreset');
  const eqBands = [...root.querySelectorAll('.wmp-eq-band[data-band]')];
  const speedBtns = [...root.querySelectorAll('#wmpSpeedGroup button[data-rate], #wmpShelfSpeedGroup button[data-rate]')];
  const shelfEq = root.querySelector('#wmpShelfEq');
  const shelfPreset = root.querySelector('#wmpShelfPreset');
  const playModeBtn = root.querySelector('#wmpPlayModeBtn');
  const enhMode = root.querySelector('#wmpEnhMode');
  const localListEl = root.querySelector('#wmpLocalList');
  const uploadBtn = root.querySelector('#wmpUploadBtn');
  const uploadInput = root.querySelector('#wmpFileInput');
  const ytForm = root.querySelector('#wmpYtForm');
  const ytQuery = root.querySelector('#wmpYtQuery');
  const ytResultsEl = root.querySelector('#wmpYtResults');

  const body = root.querySelector('.wmp-body');
  const rail = root.querySelector('#wmpRailHandle');
  const playlist = root.querySelector('#wmpPlaylist');
  const playlistToggle = root.querySelector('#wmpPlaylistToggle');
  const playlistArt = root.querySelector('#wmpPlaylistArt');
  const playlistList = root.querySelector('#wmpPlaylistList');
  const totalTime = root.querySelector('#wmpTotalTime');
  const paneTitle = root.querySelector('#wmpActivePaneTitle');
  const led = root.querySelector('#wmpLedDot');

  const localFiles = [];
  let sessionSeq = 0, activeItem = null;
  let featuredItem = null;
  const allItems = () => featuredItem ? [featuredItem, ...localFiles] : localFiles;
  let mode = 'idle';
  let playMode = 'off', currentRate = 1;
  let searchRequest = 0;
  let youtubePlaying = false, curYtTitle = '';
  const player = createYouTubePlayer(ytFrame, state => {
    if (mode !== 'youtube') return;
    youtubePlaying = state === YT_STATE.PLAYING;
    syncPlayback();
  });

  function syncPlayback() {
    const playing = mode === 'local' ? !video.paused && !video.ended :
      mode === 'youtube' && youtubePlaying;
    playBtn.classList.toggle('playing', playing);
    led?.classList.toggle('on', playing);
    playOverlay.hidden = !(mode === 'local' && !video.hidden && video.paused);
  }

  let buffering = false;
  function syncStageStatus() {
    if (!stageStatus) return;
    if (buffering && mode === 'local') {
      stageStatus.textContent = 'Buffering...';
      return;
    }
    const parts = [];
    if (eqEnabled && currentPreset !== 'flat') {
      parts.push('EQ: ' + PRESET_LABELS[currentPreset]);
    } else if (!eqEnabled) {
      parts.push('EQ: Off');
    }
    if (currentRate !== 1) parts.push(`${currentRate}x`);
    if (playMode !== 'off') parts.push(MODE_LABELS[playMode]);
    stageStatus.textContent = parts.length ? parts.join(' · ') : 'Ready';
  }

  function setPressed(btn, pressed, className = 'on') {
    btn?.classList.toggle(className, pressed);
    btn?.setAttribute('aria-pressed', String(pressed));
  }

  function setButtonLabel(btn, label) {
    if (!btn) return;
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function applyTheme(id) {
    const theme = THEMES.find(theme => theme.id === id) || THEMES[0];
    root.dataset.theme = theme.id;
    themeSwatches.forEach(btn => setPressed(btn, btn.dataset.theme === theme.id));
    return theme;
  }
  themeSwatches.forEach(btn => btn.addEventListener('click', () => {
    playClick();
    const theme = applyTheme(btn.dataset.theme);
    try { localStorage.setItem('aero.wmpTheme', theme.id); } catch {}
    toast('Theme: ' + theme.label);
  }));

  function exitFullscreen() {
    if (screenEl && document.fullscreenElement === screenEl) {
      document.exitFullscreen().catch(() => {});
    }
  }
  fullBtn?.addEventListener('click', () => {
    playClick();
    if (document.fullscreenElement === screenEl) exitFullscreen();
    else if (screenEl?.requestFullscreen) {
      screenEl.requestFullscreen().catch(() => toast('Fullscreen unavailable'));
    } else toast('Fullscreen unavailable');
  });
  document.addEventListener('fullscreenchange', () => {
    setPressed(fullBtn, document.fullscreenElement === screenEl, 'is-full');
  });

  function setCompact(compact) {
    root.classList.toggle('wmp-compact', compact);
    setPressed(compactBtn, compact);
  }
  compactBtn?.addEventListener('click', () => {
    playClick();
    setCompact(!root.classList.contains('wmp-compact'));
  });
  root.querySelector('#wmpCompactExit')?.addEventListener('click', () => {
    playClick();
    setCompact(false);
  });

  function syncPanels() {
    const expanded = !body?.classList.contains('playlist-collapsed');
    rail?.setAttribute('aria-expanded', String(!body?.classList.contains('rail-collapsed')));
    playlistToggle?.setAttribute('aria-pressed', String(expanded));
    playlist?.setAttribute('aria-hidden', String(!expanded));
  }
  rail?.addEventListener('click', () => {
    playClick();
    body?.classList.toggle('rail-collapsed');
    syncPanels();
  });
  playlistToggle?.addEventListener('click', () => {
    playClick();
    if (root.classList.contains('wmp-compact')) return setCompact(false);
    body?.classList.toggle('playlist-collapsed');
    syncPanels();
  });

  const paneNames = { now: 'Now Playing', library: 'Media Library', youtube: 'Media Guide' };
  function switchPane(name) {
    playClick();
    navBtns.forEach(b => b.classList.toggle('on', b.dataset.pane === name));
    panes.forEach(p => { p.hidden = p.dataset.pane !== name; });
    if (paneTitle) paneTitle.textContent = paneNames[name];
    if (name === 'youtube') ensureChannelVideos();
  }
  navBtns.forEach(b => b.addEventListener('click', () => switchPane(b.dataset.pane)));

  function setEnhancements(open) {
    if (!enh) return;
    enh.hidden = !open;
    setPressed(eqBtn, open);
  }
  eqBtn?.addEventListener('click', () => {
    playClick();
    setEnhancements(enh?.hidden);
  });
  root.querySelector('#wmpEnhClose')?.addEventListener('click', () => {
    playClick();
    setEnhancements(false);
  });

  let audioCtx = null, filters = [], eqEnabled = true;
  let currentPreset = 'flat';
  const gains = [...EQ_PRESETS[currentPreset]];
  function applyGains() {
    filters.forEach((filter, i) => {
      filter.gain.value = eqEnabled ? gains[i] : 0;
    });
  }

  function ensureAudio() {
    try {
      if (!audioCtx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        audioCtx = new AudioContext();
        const bands = EQ_FREQUENCIES.map((hz, i) => {
          const filter = audioCtx.createBiquadFilter();
          filter.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking';
          filter.frequency.value = hz;
          if (filter.type === 'peaking') filter.Q.value = 1.1;
          return filter;
        });
        // Build the chain before redirecting the media element's native output.
        bands.forEach((filter, i) => filter.connect(bands[i + 1] || audioCtx.destination));
        audioCtx.createMediaElementSource(video).connect(bands[0]);
        filters = bands;
        applyGains();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch {
      // Local playback can still use native audio when Web Audio is unavailable.
    }
  }

  function syncEq() {
    if (eqToggle) eqToggle.textContent = eqEnabled ? 'EQ On' : 'EQ Off';
    setPressed(eqToggle, eqEnabled);
    setPressed(shelfEq, eqEnabled);
    if (shelfEq) shelfEq.title = eqEnabled ? 'Equalizer: On' : 'Equalizer: Off';
    if (eqPreset) eqPreset.value = currentPreset;
    if (shelfPreset) shelfPreset.value = currentPreset;
    eqBands.forEach(input => {
      input.value = gains[input.dataset.band];
      syncRangeFill(input);
    });
    applyGains();
    syncStageStatus();
  }
  function toggleEq() {
    playClick();
    ensureAudio();
    eqEnabled = !eqEnabled;
    syncEq();
  }
  eqToggle?.addEventListener('click', toggleEq);
  shelfEq?.addEventListener('click', toggleEq);

  function changePreset(event) {
    const value = event.currentTarget.value;
    const preset = EQ_PRESETS[value];
    if (!preset) return;
    ensureAudio();
    currentPreset = value;
    if (value !== 'flat') eqEnabled = true;
    preset.forEach((gain, i) => { gains[i] = gain; });
    syncEq();
  }
  eqPreset?.addEventListener('change', changePreset);
  shelfPreset?.addEventListener('change', changePreset);
  eqBands.forEach(input => input.addEventListener('input', () => {
    ensureAudio();
    gains[input.dataset.band] = Number(input.value);
    syncRangeFill(input);
    applyGains();
    syncStageStatus();
  }));

  function syncSpeed() {
    video.playbackRate = currentRate;
    speedBtns.forEach(btn => setPressed(btn, parseFloat(btn.dataset.rate) === currentRate));
    syncStageStatus();
  }
  speedBtns.forEach(btn => btn.addEventListener('click', () => {
    playClick();
    currentRate = parseFloat(btn.dataset.rate) || 1;
    syncSpeed();
  }));

  function syncPlayMode() {
    const label = MODE_LABELS[playMode];
    if (playModeBtn) playModeBtn.dataset.mode = playMode;
    setButtonLabel(playModeBtn, 'Playback Mode: ' + label);
    if (enhMode) enhMode.textContent = 'Mode: ' + label;
    setPressed(playModeBtn, playMode !== 'off');
    setPressed(enhMode, playMode !== 'off');
    syncStageStatus();
  }
  function cyclePlayMode() {
    playClick();
    playMode = PLAY_MODES[(PLAY_MODES.indexOf(playMode) + 1) % PLAY_MODES.length];
    syncPlayMode();
    toast('Playback Mode: ' + MODE_LABELS[playMode]);
  }
  playModeBtn?.addEventListener('click', cyclePlayMode);
  enhMode?.addEventListener('click', cyclePlayMode);

  function renderPlaylist(items) {
    const yt = mode === 'youtube';
    if (playlistList) {
      const youtubeRow = yt ? `<div class="wmp-pl-item on is-yt"><span class="wmp-pl-idx">▶</span><span class="wmp-pl-name">${esc(curYtTitle)}</span><span class="wmp-pl-dur">YT</span></div>` : '';
      const rows = items.map((v, i) => {
        const active = activeItem === v;
        return `<button type="button" class="wmp-pl-item${active ? ' on' : ''}" data-i="${i}"><span class="wmp-pl-idx">${i + 1}</span><span class="wmp-pl-name">${esc(v.title)}</span><span class="wmp-pl-dur">${esc(v.duration || '')}</span></button>`;
      });
      if (yt) rows.push(youtubeRow);
      playlistList.innerHTML = rows.length ? rows.join('') : '<div class="wmp-pl-empty">Drop files or click Open File</div>';
    }
    if (totalTime) {
      if (!items.length) {
        totalTime.textContent = 'Total Time: 0:00';
      } else {
        const known = items.every(v => /^\d+:[0-5]\d$/.test(v.duration));
        const seconds = known && items.reduce((sum, v) => {
          const [m, s] = v.duration.split(':').map(Number);
          return sum + m * 60 + s;
        }, 0);
        totalTime.textContent = known ? `Total Time: ${fmtTime(seconds)}` : `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
      }
    }
    const thumb = yt ? `https://i.ytimg.com/vi/${player.videoId}/hqdefault.jpg` :
      activeItem?.thumb;
    playlistArt?.classList.toggle('has-art', !!thumb);
    if (playlistArt) playlistArt.style.backgroundImage = thumb ? `url(${JSON.stringify(thumb)})` : '';
  }
  playlistList?.addEventListener('click', e => {
    const el = e.target.closest('.wmp-pl-item[data-i]');
    if (!el) return;
    playClick();
    playLocal(+el.dataset.i);
  });

  function startLocalPlayback() {
    if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
    video.play().catch(error => {
      if (error.name !== 'AbortError' && error.name !== 'NotAllowedError') toast('Playback failed');
      syncPlayback();
    });
  }

  function toggleLocalPlayback() {
    if (mode !== 'local') return;
    if (video.paused) startLocalPlayback();
    else video.pause();
  }
  video.addEventListener('click', toggleLocalPlayback);
  playOverlay.addEventListener('click', toggleLocalPlayback);

  function playLocal(idx, { autoplay = true } = {}) {
    const items = allItems();
    if (!items.length) return;
    const item = items[(idx + items.length) % items.length];
    activeItem = item;
    mode = 'local';
    player.clear();
    ytFrame.hidden = true;
    video.hidden = !!item.isAudio;
    stageOverlay.hidden = !video.hidden;
    if (item.featured) {
      video.poster = item.thumb || '';
      video.preload = 'auto';
    } else {
      video.removeAttribute('poster');
      video.removeAttribute('preload');
    }
    video.src = item.src;
    video.playbackRate = currentRate;
    seek.disabled = false;
    seek.value = 0;
    syncRangeFill(seek);
    timeEl.textContent = '0:00 / 0:00';
    if (autoplay) startLocalPlayback();
    else video.pause();
    syncPlayback();
    nowTitle.textContent = item.title;
    nowSub.textContent = item.artist || '';
    renderLocalList();
    switchPane('now');
  }

  function releaseMedia() {
    activeItem = null;
    video.pause();
    video.removeAttribute('poster');
    video.removeAttribute('preload');
    if (video.hasAttribute('src')) {
      video.removeAttribute('src');
      video.load();
    }
    video.hidden = true;
  }

  function playYouTube(id, title, author) {
    mode = 'youtube';
    releaseMedia();
    stageOverlay.hidden = true;
    ytFrame.hidden = false;
    player.load(id);
    youtubePlaying = false;
    syncPlayback();
    curYtTitle = title || 'YouTube Video';
    nowTitle.textContent = curYtTitle;
    nowSub.textContent = author || 'YouTube';
    renderLocalList();
    timeEl.textContent = 'YouTube';
    seek.value = 0;
    syncRangeFill(seek);
    seek.disabled = true;
    switchPane('now');
  }

  function stopAll() {
    mode = 'idle';
    buffering = false;
    seeking = false;
    releaseMedia();
    player.clear();
    ytFrame.hidden = true;
    stageOverlay.hidden = false;
    syncRangeFill(vol);
    syncStageStatus();
    syncPlayback();
    nowTitle.textContent = 'Media Player';
    nowSub.textContent = '';
    timeEl.textContent = '0:00 / 0:00';
    seek.value = 0;
    syncRangeFill(seek);
    seek.disabled = true;
    renderLocalList();
  }

  function renderLocalList() {
    const items = allItems();
    renderPlaylist(items);
    if (!items.length) {
      localListEl.innerHTML = `<div class="wmp-empty">Open or drop local audio/video files to play</div>`;
      return;
    }
    localListEl.innerHTML = items.map((v, i) => `
      <div class="wmp-card${activeItem === v ? ' on' : ''}" data-i="${i}">
        <div class="wmp-thumb" style="background-image:url(${esc(v.thumb || 'img/wall/t-vista.jpg')})">
          <span class="wmp-dur">${esc(v.duration || (v.isAudio ? 'AUDIO' : 'VIDEO'))}</span>
        </div>
        <div class="wmp-cmeta">
          <b>${esc(v.title)}</b>
          <small>${esc(v.artist)}</small>
        </div>
        ${v.featured ? '' : `<button type="button" class="wmp-del" data-del="${esc(v.id)}" title="Remove" aria-label="Remove">×</button>`}
      </div>`).join('');
  }

  localListEl.addEventListener('click', e => {
    const del = e.target.closest('.wmp-del');
    if (del) {
      e.stopPropagation();
      sfx.close();
      const index = localFiles.findIndex(item => item.id === del.dataset.del);
      if (index < 0) return;
      const [item] = localFiles.splice(index, 1);
      if (activeItem === item) stopAll();
      else renderLocalList();
      URL.revokeObjectURL(item.src);
      return;
    }
    const card = e.target.closest('.wmp-card');
    if (!card) return;
    playClick();
    playLocal(+card.dataset.i);
  });

  const extensions = '.mp4,.webm,.ogg,.mov,.m4v,.mp3,.wav,.m4a,.flac,.aac,.opus'.split(',');
  const mediaType = /^(audio|video)\//i;
  function addLocalFiles(files) {
    const added = [];
    for (const file of files) {
      if (!mediaType.test(file.type) &&
          !extensions.some(ext => file.name.toLowerCase().endsWith(ext))) continue;
      added.push({
        id: 'session-' + (++sessionSeq),
        title: file.name.replace(/\.[^.]+$/, '') || file.name,
        artist: 'Local File (Temp)',
        src: URL.createObjectURL(file),
        duration: '',
        builtin: false,
        isSession: true,
        isAudio: /^audio\//i.test(file.type) || /\.(mp3|wav|m4a|flac|aac|opus)$/i.test(file.name),
      });
    }
    if (!added.length) return;
    localFiles.unshift(...added);
    playLocal(featuredItem ? 1 : 0);
    toast('Playing local file (temporary)');
  }

  uploadBtn?.addEventListener('click', () => { playClick(); uploadInput.click(); });
  if (uploadInput) {
    uploadInput.multiple = true;
    uploadInput.accept = 'video/*,audio/*,' + extensions.join(',');
    uploadInput.addEventListener('change', () => {
      addLocalFiles(uploadInput.files);
      uploadInput.value = '';
    });
  }

  // The desktop opens Photos on file dragenter and uploads images on drop.
  // Keep Photos from covering WMP while a media drag crosses the desktop.
  document.addEventListener('dragenter', e => {
    if (!root.hidden && e.dataTransfer && [...e.dataTransfer.items].some(item => mediaType.test(item.type))) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
  for (const event of ['dragenter', 'dragover', 'drop']) {
    root.addEventListener(event, e => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      if (event === 'drop') addLocalFiles(e.dataTransfer.files);
      else e.dataTransfer.dropEffect = 'copy';
    });
  }
  window.addEventListener('pagehide', () => {
    const removed = localFiles.splice(0);
    stopAll();
    for (const item of removed) URL.revokeObjectURL(item.src);
  });

  function ensureChannelVideos() {
    if (!ytResultsEl.firstElementChild && !ytQuery.value.trim()) loadChannelVideos();
  }

  async function loadChannelVideos() {
    return loadYouTubeResults('api/youtube/channel', 'Loading videos...', 'Could not load channel videos');
  }

  function doYouTubeSearch(q) {
    q = String(q || '').trim();
    ytQuery.value = q;
    if (!q) return loadChannelVideos();
    const directId = extractYouTubeId(q);
    if (directId) {
      ++searchRequest;
      ytResultsEl.querySelector('.wmp-loading')?.remove();
      playYouTube(directId, 'YouTube Video', 'YouTube');
      return;
    }
    return loadYouTubeResults('api/youtube/search?q=' + encodeURIComponent(q), 'Searching...', 'Search failed');
  }

  async function loadYouTubeResults(url, loading, error) {
    const request = ++searchRequest;
    ytResultsEl.innerHTML = `<div class="wmp-loading">${esc(loading)}</div>`;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(error);
      const data = await r.json();
      if (request !== searchRequest) return;
      const list = data.items || [];
      if (!list.length) {
        ytResultsEl.innerHTML = `<div class="wmp-empty">No results found</div>`;
        return;
      }
      ytResultsEl.innerHTML = list.map(v => `
        <button type="button" class="wmp-yt-item" data-id="${esc(v.id)}" data-title="${esc(v.title)}" data-author="${esc(v.author)}">
          <div class="wmp-yt-thumb">
            <img src="${esc(v.thumb)}" alt="" loading="lazy">
            ${v.duration ? `<span>${esc(v.duration)}</span>` : ''}
          </div>
          <div class="wmp-yt-meta">
            <b>${esc(v.title)}</b>
            <small>${esc(v.author)}${v.views ? ' - ' + esc(v.views) : ''}</small>
          </div>
        </button>`).join('');
    } catch {
      if (request === searchRequest) ytResultsEl.innerHTML = `<div class="wmp-empty">${esc(error)}</div>`;
    }
  }

  ytForm?.addEventListener('submit', e => {
    e.preventDefault();
    playClick();
    doYouTubeSearch(ytQuery.value);
  });
  ytResultsEl?.addEventListener('click', e => {
    const b = e.target.closest('.wmp-yt-item'); if (!b) return;
    playClick();
    playYouTube(b.dataset.id, b.dataset.title, b.dataset.author);
  });

  // Transport controls
  playBtn.addEventListener('click', () => {
    playClick();
    if (mode === 'idle') {
      if (allItems().length) playLocal(0);
      else switchPane('youtube');
      return;
    }
    if (mode === 'local') {
      toggleLocalPlayback();
    } else {
      player.toggle();
    }
  });
  stopBtn.addEventListener('click', () => { playClick(); stopAll(); });
  prevBtn.addEventListener('click', () => { playClick(); playLocal(Math.max(0, allItems().indexOf(activeItem)) - 1); });
  function playNext(automatic) {
    const items = allItems();
    if (!items.length) return syncPlayback();
    const curIdx = items.indexOf(activeItem);
    if (playMode === 'shuffle' && items.length > 1) {
      // Sample uniformly from the other tracks without retrying.
      const skipCurrent = curIdx >= 0;
      let nextIdx = Math.floor(Math.random() * (items.length - (skipCurrent ? 1 : 0)));
      if (skipCurrent && nextIdx >= curIdx) nextIdx++;
      playLocal(nextIdx);
    } else if (automatic && playMode === 'off' && curIdx === items.length - 1) {
      syncPlayback();
    } else {
      playLocal((curIdx + 1) % items.length);
    }
  }
  nextBtn.addEventListener('click', () => { playClick(); playNext(false); });

  video.addEventListener('loadedmetadata', () => {
    video.playbackRate = currentRate;
    if (!activeItem || !video.readyState) return;
    video.hidden = video.videoWidth === 0;
    activeItem.isAudio = video.hidden;
    stageOverlay.hidden = !video.hidden;
    syncPlayback();
    captureDuration();
  });
  function captureDuration() {
    if (mode === 'local' && Number.isFinite(video.duration)) {
      timeEl.textContent = `${fmtTime(video.currentTime || 0)} / ${fmtTime(video.duration)}`;
    }
    if (activeItem && !activeItem.duration && Number.isFinite(video.duration)) {
      activeItem.duration = fmtTime(video.duration);
      renderLocalList();
    }
  }
  video.addEventListener('durationchange', captureDuration);
  video.addEventListener('waiting', () => {
    if (mode === 'local') { buffering = true; syncStageStatus(); }
  });
  video.addEventListener('playing', () => {
    buffering = false;
    syncStageStatus();
    syncPlayback();
  });
  video.addEventListener('canplay', () => {
    buffering = false;
    syncStageStatus();
  });
  video.addEventListener('play', () => {
    if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
    syncPlayback();
  });
  video.addEventListener('pause', () => {
    buffering = false;
    syncStageStatus();
    syncPlayback();
  });
  video.addEventListener('ended', () => {
    buffering = false;
    syncStageStatus();
    if (mode !== 'local') return;
    if (playMode === 'repeat-one') {
      video.currentTime = 0;
      video.play().catch(() => {});
    } else playNext(true);
  });
  let seeking = false;
  video.addEventListener('timeupdate', () => {
    if (mode !== 'local' || seeking) return;
    const d = Number.isFinite(video.duration) ? video.duration : 0;
    const c = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    seek.value = d ? Math.round((c / d) * seek.max) : 0;
    syncRangeFill(seek);
    timeEl.textContent = `${fmtTime(c)} / ${fmtTime(d)}`;
  });
  const startSeek = () => { if (!seek.disabled) seeking = true; };
  const commitSeek = () => {
    syncRangeFill(seek);
    if (mode === 'local' && Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = (Number(seek.value) / Number(seek.max)) * video.duration;
    }
    seeking = false;
  };
  seek.addEventListener('pointerdown', startSeek);
  seek.addEventListener('touchstart', startSeek, { passive: true });
  seek.addEventListener('input', () => {
    syncRangeFill(seek);
    if (mode === 'local' && Number.isFinite(video.duration) && video.duration > 0) {
      const target = (Number(seek.value) / Number(seek.max)) * video.duration;
      timeEl.textContent = `${fmtTime(target)} / ${fmtTime(video.duration)}`;
      if (!seeking) video.currentTime = target;
    }
  });
  seek.addEventListener('change', commitSeek);
  const endSeek = () => { seeking = false; };
  window.addEventListener('pointerup', endSeek);
  window.addEventListener('pointercancel', endSeek);
  window.addEventListener('touchend', endSeek);
  vol.addEventListener('input', () => {
    video.volume = vol.value / 100;
    video.muted = video.volume === 0;
    player.setVolume(Number(vol.value));
    if (video.muted) player.mute();
    else player.unMute();
    syncRangeFill(vol);
    muteBtn.classList.toggle('muted', video.muted);
  });
  muteBtn.addEventListener('click', () => {
    playClick();
    video.muted = !video.muted;
    if (video.muted) player.mute();
    else player.unMute();
    syncRangeFill(vol);
    muteBtn.classList.toggle('muted', video.muted);
  });

  let savedTheme;
  try { savedTheme = localStorage.getItem('aero.wmpTheme'); } catch {}
  applyTheme(savedTheme);
  setPressed(fullBtn, document.fullscreenElement === screenEl, 'is-full');
  setPressed(compactBtn, root.classList.contains('wmp-compact'));
  setPressed(eqBtn, !!enh && !enh.hidden);
  syncEq();
  syncSpeed();
  syncPlayMode();
  syncPanels();
  stageOverlay.hidden = false;
  if (paneTitle) paneTitle.textContent = paneNames[panes.find(p => !p.hidden)?.dataset.pane || 'now'];
  seek.value = 0;
  seek.disabled = true;
  syncRangeFill(seek);
  syncRangeFill(vol);
  video.volume = vol.value / 100;
  player.setVolume(Number(vol.value));
  syncPlayback();
  renderLocalList();

  return {
    open() {
      renderLocalList();
      ensureChannelVideos();
    },
    openFeatured(item, { autoplay = true } = {}) {
      featuredItem = {
        id: item.id || 'featured',
        title: item.title || 'Video',
        artist: item.artist || '',
        src: item.src,
        thumb: item.thumb || '',
        duration: item.duration || '',
        isAudio: false,
        featured: true,
      };
      setCompact(false);
      body?.classList.remove('playlist-collapsed');
      syncPanels();
      playLocal(0, { autoplay });
    },
    close() {
      featuredItem = null;
      exitFullscreen();
      stopAll();
      setCompact(false);
    },
  };
}
