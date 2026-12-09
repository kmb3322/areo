// Classic iOS 4/5/6 Music Center — 3D Cover Flow + Glossy Album Grid View + YouTube Music Search & Playback
import { sfx } from './sfx.js';
import { createYouTubePlayer, extractYouTubeId, bindSeekbar, fmtTime, YT_STATE } from './youtube.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createMusicCenter({ root, toast, onPlayState }) {
  const tabs = [...root.querySelectorAll('.ios-tab')];
  const panels = [...root.querySelectorAll('.ios-panel')];
  const cfStage = root.querySelector('#iosCoverflow');
  const albumGrid = root.querySelector('#iosAlbumGrid');
  const ytForm = root.querySelector('#iosYtForm');
  const ytInput = root.querySelector('#iosYtQuery');
  const ytChips = root.querySelector('#iosYtChips');
  const ytResults = root.querySelector('#iosYtResults');
  const ytPlayer = root.querySelector('#iosYtPlayer');
  const npCover = root.querySelector('#iosNpCover');
  const npTitle = root.querySelector('#iosNpTitle');
  const npArtist = root.querySelector('#iosNpArtist');
  const npPrev = root.querySelector('#iosPrev');
  const npPlay = root.querySelector('#iosPlay');
  const npNext = root.querySelector('#iosNext');
  const npVideoToggle = root.querySelector('#iosVideoToggle');
  const npPlayerDrawer = root.querySelector('#iosPlayerDrawer');
  const npSeek = root.querySelector('#iosSeek');
  const npElapsed = root.querySelector('#iosElapsed');
  const npTotal = root.querySelector('#iosTotal');

  let library = [];
  let curIdx = -1;
  let playing = false;
  let showVideo = false;
  let opened = false, libraryRequest = 0, searchRequest = 0;
  const player = createYouTubePlayer(ytPlayer, state => {
    if (state === 'error') return toast('재생할 수 없는 곡');
    if (state === YT_STATE.PLAYING || state === YT_STATE.PAUSED || state === YT_STATE.ENDED) {
      setPlaying(state === YT_STATE.PLAYING);
      renderGrid();
    }
    if (state === YT_STATE.ENDED && opened && library.length > 1) playTrack(curIdx + 1);
  });
  if (npSeek) bindSeekbar(npSeek, player, {
    onTime(cur, dur) {
      if (npElapsed) npElapsed.textContent = fmtTime(cur);
      if (npTotal) npTotal.textContent = dur > 0 ? fmtTime(dur) : '0:00';
    },
  });

  function switchTab(name) {
    sfx.click();
    tabs.forEach(t => t.classList.toggle('on', t.dataset.tab === name));
    panels.forEach(p => { p.hidden = p.dataset.panel !== name; });
  }
  tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

  function setPlaying(on) {
    if (playing === on) return;
    playing = on;
    npPlay.classList.toggle('playing', on);
    npPlay.setAttribute('aria-label', on ? '일시정지' : '재생');
    onPlayState?.(on);
  }

  function renderNowPlaying() {
    const track = library[curIdx] || library[0];
    npCover.src = track?.thumb || 'img/photos/thumb/05-Tulips.jpg';
    npTitle.textContent = track?.title || '재생 대기';
    npArtist.textContent = track?.artist || '';
  }

  function renderCoverFlow() {
    if (!cfStage) return;
    if (!library.length) {
      cfStage.innerHTML = `<div class="ios-cf-empty">앨범 없음</div>`;
      return;
    }
    const focus = curIdx >= 0 ? curIdx : 0;
    const start = Math.max(0, Math.min(focus - 5, library.length - 12));
    cfStage.innerHTML = library.slice(start, start + 12).map((t, offset) => {
      const i = start + offset;
      const d = i - focus;
      const abs = Math.abs(d);
      const tx = d * 94 + Math.sign(d) * Math.min(abs, 1) * 34;
      const tz = abs === 0 ? 52 : -48 - abs * 22;
      const ry = d === 0 ? 0 : (d < 0 ? 52 : -52);
      const sc = abs === 0 ? 1.08 : Math.max(0.72, 0.88 - abs * 0.05);
      const op = Math.max(0, 1 - abs * 0.2);
      return `<button type="button" class="ios-cf-card${i === curIdx ? ' active' : ''}" data-i="${i}"
        style="transform:translate3d(${tx}px,0,${tz}px) rotateY(${ry}deg) scale(${sc});z-index:${40 - abs};opacity:${op}">
        <img src="${esc(t.thumb)}" alt="" loading="lazy">
        <span class="ios-cf-gloss"></span>
      </button>`;
    }).join('');
  }

  function renderGrid() {
    if (!albumGrid) return;
    if (!library.length) {
      albumGrid.innerHTML = `<div class="ios-empty">앨범 없음</div>`;
      return;
    }
    albumGrid.innerHTML = library.map((t, i) => `
      <div class="ios-album${i === curIdx ? ' on' : ''}" data-i="${i}">
        <div class="ios-art">
          <img src="${esc(t.thumb)}" alt="" loading="lazy">
          <span class="ios-art-gloss"></span>
          <span class="ios-dur">${esc(t.duration || '♫')}</span>
          ${i === curIdx && playing ? '<span class="ios-eq-badge"><i></i><i></i><i></i></span>' : ''}
          <button type="button" class="ios-del" data-del="${esc(t.id)}" title="앨범에서 제거" aria-label="제거">×</button>
        </div>
        <b title="${esc(t.title)}">${esc(t.title)}</b>
        <small>${esc(t.artist || 'YouTube Music')}</small>
      </div>`).join('');
  }

  function playTrack(idx) {
    if (!library.length) return;
    curIdx = (idx + library.length) % library.length;
    player.load(library[curIdx].videoId);
    setPlaying(true);
    renderNowPlaying();
    renderCoverFlow();
    renderGrid();
  }

  async function loadLibrary() {
    const request = ++libraryRequest;
    try {
      const r = await fetch('api/music');
      if (r.status === 401) return;
      if (!r.ok) throw new Error('Could not load library');
      const tracks = await r.json();
      if (request !== libraryRequest) return;
      const activeId = library[curIdx]?.videoId;
      library = tracks;
      curIdx = library.findIndex(track => track.videoId === activeId);
      if (curIdx < 0) {
        player.clear();
        setPlaying(false);
      }
    } catch { return toast('앨범 로드 실패'); }
    renderNowPlaying();
    renderCoverFlow();
    renderGrid();
  }

  cfStage?.addEventListener('click', e => {
    const c = e.target.closest('.ios-cf-card'); if (!c) return;
    sfx.click();
    playTrack(+c.dataset.i);
  });

  albumGrid?.addEventListener('click', async e => {
    const del = e.target.closest('.ios-del');
    if (del) {
      e.stopPropagation();
      sfx.close();
      const id = del.dataset.del;
      const r = await fetch('api/music/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => null);
      if (!r?.ok) return toast('앨범 제거 실패');
      await loadLibrary();
      return;
    }
    const card = e.target.closest('.ios-album');
    if (!card) return;
    sfx.click();
    playTrack(+card.dataset.i);
  });

  npPrev?.addEventListener('click', () => { sfx.click(); if (library.length) playTrack((curIdx < 0 ? 0 : curIdx) - 1); });
  npNext?.addEventListener('click', () => { sfx.click(); if (library.length) playTrack((curIdx < 0 ? -1 : curIdx) + 1); });
  npPlay?.addEventListener('click', () => {
    sfx.click();
    if (!library.length) return;
    if (!player.isLoaded()) return playTrack(Math.max(0, curIdx));
    if (playing) player.pause(); else player.play();
    setPlaying(!playing);
    renderGrid();
  });

  npVideoToggle?.addEventListener('click', () => {
    sfx.click();
    showVideo = !showVideo;
    npPlayerDrawer.classList.toggle('expanded', showVideo);
    npVideoToggle.classList.toggle('on', showVideo);
  });

  async function saveAndPlay(payload) {
    try {
      const r = await fetch('api/music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error('Could not save track');
      const saved = await r.json();
      await loadLibrary();
      if (!opened) return;
      let idx = library.findIndex(track => track.videoId === saved.videoId);
      if (idx < 0) {
        library.unshift(saved);
        idx = 0;
      }
      sfx.chime();
      playTrack(idx);
      switchTab('albums');
      toast('앨범에 추가됨');
    } catch { toast('음악 추가 실패'); }
  }

  async function searchYouTubeMusic(q) {
    q = String(q || '').trim();
    if (!q) return;
    const request = ++searchRequest;
    const direct = extractYouTubeId(q);
    if (direct) return saveAndPlay({ videoId: direct });
    ytInput.value = q;
    ytResults.innerHTML = `<div class="ios-empty">검색 중…</div>`;
    try {
      const r = await fetch('api/youtube/search?q=' + encodeURIComponent(q));
      if (!r.ok) throw new Error('YouTube search failed');
      const data = await r.json();
      if (request !== searchRequest) return;
      const items = data.items || [];
      if (!items.length) {
        ytResults.innerHTML = `<div class="ios-empty">검색 결과 없음</div>`;
        return;
      }
      ytResults.innerHTML = items.map(v => `
        <div class="ios-yt-row">
          <img src="${esc(v.thumb)}" alt="" loading="lazy">
          <div class="ios-yt-info">
            <b>${esc(v.title)}</b>
            <small>${esc(v.author)} · ${esc(v.duration)}</small>
          </div>
          <button type="button" class="ios-add-btn"
            data-id="${esc(v.id)}" data-title="${esc(v.title)}" data-artist="${esc(v.author)}"
            data-dur="${esc(v.duration)}" data-thumb="${esc(v.thumb)}">＋ 재생</button>
        </div>`).join('');
    } catch {
      if (request === searchRequest) ytResults.innerHTML = `<div class="ios-empty">검색 실패</div>`;
    }
  }

  ytForm?.addEventListener('submit', e => { e.preventDefault(); sfx.click(); searchYouTubeMusic(ytInput.value); });
  ytChips?.addEventListener('click', e => {
    const b = e.target.closest('button[data-q]'); if (!b) return;
    sfx.click(); searchYouTubeMusic(b.dataset.q);
  });
  ytResults?.addEventListener('click', async e => {
    const b = e.target.closest('.ios-add-btn'); if (!b) return;
    const payload = {
      videoId: b.dataset.id,
      title: b.dataset.title,
      artist: b.dataset.artist,
      duration: b.dataset.dur,
      thumb: b.dataset.thumb,
    };
    b.disabled = true;
    await saveAndPlay(payload);
    b.disabled = false;
  });

  loadLibrary();

  return {
    open() { opened = true; loadLibrary(); },
    close() { opened = false; player.clear(); setPlaying(false); renderGrid(); },
    pause() { if (playing) player.fadePause(); },
    get playing() { return playing; },
  };
}
