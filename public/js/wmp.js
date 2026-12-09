// Windows Media Player 11 (Windows Vista era) — Project Video Player + YouTube Search & Embed + Visualizer
import { sfx } from './sfx.js';
import { createYouTubePlayer, extractYouTubeId } from './youtube.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = sec => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

export function createWMP({ root, toast }) {
  const navBtns = [...root.querySelectorAll('.wmp-nav-btn')];
  const panes = [...root.querySelectorAll('.wmp-pane')];
  const video = root.querySelector('#wmpVideo');
  const ytFrame = root.querySelector('#wmpYt');
  const vizCanvas = root.querySelector('#wmpViz');
  const stageOverlay = root.querySelector('#wmpIdle');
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
  const vizBtn = root.querySelector('#wmpVizBtn');
  const localListEl = root.querySelector('#wmpLocalList');
  const uploadBtn = root.querySelector('#wmpUploadBtn');
  const uploadInput = root.querySelector('#wmpFileInput');
  const ytForm = root.querySelector('#wmpYtForm');
  const ytQuery = root.querySelector('#wmpYtQuery');
  const ytResultsEl = root.querySelector('#wmpYtResults');
  const ytChips = root.querySelector('#wmpYtChips');

  let localVideos = [];
  let curLocalIdx = -1;
  let mode = 'idle'; // 'local' | 'youtube' | 'idle'
  let vizOn = false;
  let vizRaf = 0;
  let searchRequest = 0, libraryRequest = 0;
  let youtubePlaying = false;
  const player = createYouTubePlayer(ytFrame, state => {
    if (mode === 'youtube' && (state === 0 || state === 1 || state === 2)) {
      youtubePlaying = state === 1;
      playBtn.classList.toggle('playing', youtubePlaying);
    }
  });

  function switchPane(name) {
    sfx.click();
    navBtns.forEach(b => b.classList.toggle('on', b.dataset.pane === name));
    panes.forEach(p => { p.hidden = p.dataset.pane !== name; });
  }
  navBtns.forEach(b => b.addEventListener('click', () => switchPane(b.dataset.pane)));

  // Vista WMP 11 "Alchemy / Aqua Energy" Visualizer
  const vctx = vizCanvas?.getContext('2d');
  function drawViz(t) {
    if (!vizOn || !vctx) return;
    vizRaf = requestAnimationFrame(drawViz);
    const w = vizCanvas.width = vizCanvas.clientWidth || 640;
    const h = vizCanvas.height = vizCanvas.clientHeight || 360;
    vctx.fillStyle = 'rgba(3, 12, 26, 0.24)';
    vctx.fillRect(0, 0, w, h);
    const time = t * 0.0014;
    // WMP Alchemy glowing ribbons
    for (let k = 0; k < 5; k++) {
      vctx.beginPath();
      for (let x = 0; x <= w; x += 10) {
        const u = x / w;
        const y = h * 0.5
          + Math.sin(u * 7 + time * (1.2 + k * 0.25) + k) * (h * 0.16)
          + Math.cos(u * 13 - time * 1.8 + k * 2) * (h * 0.08);
        x === 0 ? vctx.moveTo(x, y) : vctx.lineTo(x, y);
      }
      vctx.strokeStyle = `hsla(${192 + k * 14}, 95%, ${58 + k * 6}%, 0.65)`;
      vctx.lineWidth = 2.4;
      vctx.stroke();
    }
    // Classic WMP Bars along bottom
    const bars = 28, bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const amp = (Math.sin(time * 4.2 + i * 0.65) * 0.5 + 0.5) * (Math.cos(time * 2.1 - i * 0.3) * 0.4 + 0.6);
      const bh = 12 + amp * h * 0.26;
      const g = vctx.createLinearGradient(0, h - bh, 0, h);
      g.addColorStop(0, '#c2f4ff');
      g.addColorStop(0.45, '#34a8ff');
      g.addColorStop(1, '#0c4fa8');
      vctx.fillStyle = g;
      vctx.fillRect(i * bw + 3, h - bh, Math.max(4, bw - 6), bh);
    }
  }
  function setViz(on) {
    vizOn = !!on;
    vizCanvas.hidden = !vizOn;
    vizBtn?.classList.toggle('on', vizOn);
    cancelAnimationFrame(vizRaf);
    if (vizOn) vizRaf = requestAnimationFrame(drawViz);
  }
  vizBtn?.addEventListener('click', () => { sfx.click(); setViz(!vizOn); });

  function playLocal(idx) {
    if (!localVideos.length) return;
    curLocalIdx = (idx + localVideos.length) % localVideos.length;
    const item = localVideos[curLocalIdx];
    mode = 'local';
    player.clear();
    ytFrame.hidden = true;
    stageOverlay.hidden = true;
    video.hidden = false;
    video.src = item.src;
    seek.disabled = false;
    seek.value = 0;
    timeEl.textContent = '0:00 / 0:00';
    video.play().catch(error => {
      if (error.name !== 'AbortError') toast('재생 실패');
    });
    nowTitle.textContent = item.title;
    nowSub.textContent = item.artist || '';
    renderLocalList();
    switchPane('now');
  }

  function playYouTube(id, title, author) {
    mode = 'youtube';
    video.pause();
    video.hidden = true;
    stageOverlay.hidden = true;
    setViz(false);
    ytFrame.hidden = false;
    player.load(id);
    youtubePlaying = true;
    nowTitle.textContent = title || 'YouTube Video';
    nowSub.textContent = author || 'YouTube';
    playBtn.classList.add('playing');
    timeEl.textContent = 'YouTube';
    seek.value = 0;
    seek.disabled = true;
    switchPane('now');
  }

  function stopAll() {
    mode = 'idle';
    video.pause();
    video.currentTime = 0;
    player.clear();
    ytFrame.hidden = true;
    video.hidden = true;
    stageOverlay.hidden = false;
    playBtn.classList.remove('playing');
    nowTitle.textContent = 'Windows Media Player';
    nowSub.textContent = '';
    timeEl.textContent = '0:00 / 0:00';
    seek.value = 0;
    seek.disabled = true;
    renderLocalList();
  }

  async function loadLocalVideos() {
    const request = ++libraryRequest;
    try {
      const r = await fetch('api/videos');
      if (!r.ok) throw new Error('Could not load videos');
      const items = await r.json();
      if (request !== libraryRequest) return;
      const activeId = localVideos[curLocalIdx]?.id;
      localVideos = items;
      curLocalIdx = localVideos.findIndex(item => item.id === activeId);
      if (mode === 'local' && curLocalIdx < 0) stopAll();
    } catch { return toast('라이브러리 로드 실패'); }
    renderLocalList();
  }

  function renderLocalList() {
    if (!localVideos.length) {
      localListEl.innerHTML = `<div class="wmp-empty">동영상 없음</div>`;
      return;
    }
    localListEl.innerHTML = localVideos.map((v, i) => `
      <div class="wmp-card${mode === 'local' && curLocalIdx === i ? ' on' : ''}" data-i="${i}">
        <div class="wmp-thumb" style="background-image:url(${esc(v.thumb || 'img/wall/t-vista.jpg')})">
          <span class="wmp-dur">${esc(v.duration || 'VIDEO')}</span>
        </div>
        <div class="wmp-cmeta">
          <b>${esc(v.title)}</b>
          <small>${v.artist ? esc(v.artist) + ' · ' : ''}${v.builtin ? '내장' : '업로드'}</small>
        </div>
        ${v.builtin ? '' : `<button type="button" class="wmp-del" data-del="${esc(v.id)}" title="삭제">×</button>`}
      </div>`).join('');
  }

  localListEl.addEventListener('click', async e => {
    const del = e.target.closest('.wmp-del');
    if (del) {
      e.stopPropagation();
      sfx.close();
      const r = await fetch('api/videos/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' }).catch(() => null);
      if (!r?.ok) return toast('삭제 실패');
      await loadLocalVideos();
      return;
    }
    const card = e.target.closest('.wmp-card');
    if (!card) return;
    sfx.click();
    playLocal(+card.dataset.i);
  });

  uploadBtn?.addEventListener('click', () => { sfx.click(); uploadInput.click(); });
  uploadInput?.addEventListener('change', async e => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    toast('업로드 중…');
    try {
      const r = await fetch('api/videos', {
        method: 'POST',
        headers: { 'X-Title': encodeURIComponent(f.name.replace(/\.[^.]+$/, '')), 'Content-Type': 'application/octet-stream' },
        body: f,
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        return toast(err.error || '업로드 실패');
      }
      sfx.chime();
      const added = await r.json();
      await loadLocalVideos();
      const idx = localVideos.findIndex(item => item.id === added.id);
      if (idx >= 0 && !root.hidden && !root.classList.contains('closing')) playLocal(idx);
      toast('업로드 완료');
    } catch { toast('업로드 실패'); }
  });

  async function doYouTubeSearch(q) {
    q = String(q || '').trim();
    if (!q) return;
    const request = ++searchRequest;
    const directId = extractYouTubeId(q);
    if (directId) {
      playYouTube(directId, 'YouTube 동영상', 'YouTube');
      return;
    }
    ytQuery.value = q;
    ytResultsEl.innerHTML = `<div class="wmp-loading">검색 중…</div>`;
    try {
      const r = await fetch('api/youtube/search?q=' + encodeURIComponent(q));
      if (!r.ok) throw new Error('YouTube search failed');
      const data = await r.json();
      if (request !== searchRequest) return;
      const list = data.items || [];
      if (!list.length) {
        ytResultsEl.innerHTML = `<div class="wmp-empty">검색 결과 없음</div>`;
        return;
      }
      ytResultsEl.innerHTML = list.map(v => `
        <button type="button" class="wmp-yt-item" data-id="${esc(v.id)}" data-title="${esc(v.title)}" data-author="${esc(v.author)}">
          <div class="wmp-yt-thumb">
            <img src="${esc(v.thumb)}" alt="" loading="lazy">
            <span>${esc(v.duration)}</span>
          </div>
          <div class="wmp-yt-meta">
            <b>${esc(v.title)}</b>
            <small>${esc(v.author)}${v.views ? ' · ' + esc(v.views) : ''}</small>
          </div>
        </button>`).join('');
    } catch {
      if (request === searchRequest) ytResultsEl.innerHTML = `<div class="wmp-empty">검색 실패</div>`;
    }
  }

  ytForm?.addEventListener('submit', e => {
    e.preventDefault();
    sfx.click();
    doYouTubeSearch(ytQuery.value);
  });
  ytChips?.addEventListener('click', e => {
    const b = e.target.closest('button[data-q]'); if (!b) return;
    sfx.click();
    doYouTubeSearch(b.dataset.q);
  });
  ytResultsEl?.addEventListener('click', e => {
    const b = e.target.closest('.wmp-yt-item'); if (!b) return;
    sfx.click();
    playYouTube(b.dataset.id, b.dataset.title, b.dataset.author);
  });

  // Transport controls
  playBtn.addEventListener('click', () => {
    sfx.click();
    if (mode === 'idle') {
      if (localVideos.length) playLocal(0);
      else switchPane('youtube');
      return;
    }
    if (mode === 'local') {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    } else {
      player.command(youtubePlaying ? 'pauseVideo' : 'playVideo');
      youtubePlaying = !youtubePlaying;
      playBtn.classList.toggle('playing', youtubePlaying);
    }
  });
  stopBtn.addEventListener('click', () => { sfx.click(); stopAll(); });
  prevBtn.addEventListener('click', () => { sfx.click(); if (localVideos.length) playLocal(Math.max(0, curLocalIdx) - 1); });
  nextBtn.addEventListener('click', () => { sfx.click(); if (localVideos.length) playLocal(curLocalIdx + 1); });

  video.addEventListener('play', () => { if (mode === 'local') playBtn.classList.add('playing'); });
  video.addEventListener('pause', () => { if (mode === 'local') playBtn.classList.remove('playing'); });
  video.addEventListener('ended', () => {
    if (mode !== 'local') return;
    if (localVideos.length > 1) playLocal(curLocalIdx + 1);
    else playBtn.classList.remove('playing');
  });
  video.addEventListener('timeupdate', () => {
    if (mode !== 'local') return;
    const d = video.duration || 0, c = video.currentTime || 0;
    seek.value = d ? Math.round((c / d) * 1000) : 0;
    timeEl.textContent = `${fmtTime(c)} / ${fmtTime(d)}`;
  });
  seek.addEventListener('input', () => {
    if (mode === 'local' && video.duration) video.currentTime = (seek.value / 1000) * video.duration;
  });
  vol.addEventListener('input', () => {
    video.volume = vol.value / 100;
    video.muted = video.volume === 0;
    player.command('setVolume', Number(vol.value));
    player.command(video.muted ? 'mute' : 'unMute');
    muteBtn.classList.toggle('muted', video.muted);
  });
  muteBtn.addEventListener('click', () => {
    sfx.click();
    video.muted = !video.muted;
    player.command(video.muted ? 'mute' : 'unMute');
    muteBtn.classList.toggle('muted', video.muted);
  });

  loadLocalVideos();

  return {
    open() { loadLocalVideos(); },
    close() { stopAll(); setViz(false); },
  };
}
