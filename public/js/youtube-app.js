// Classic iOS 3–5 YouTube App — Brushed Metal & Glossy Crimson/Aqua Video Player
import { sfx } from './sfx.js';
import { createYouTubePlayer, extractYouTubeId, bindSeekbar, fmtTime, YT_STATE } from './youtube.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CATEGORIES = {
  featured: 'frutiger aero aesthetic 2000s',
  aero: 'frutiger aero playlist vista wii',
  y2k: '2000s classic music video kpop pop',
  game: 'nintendo wii dsi ps3 xmb ost',
};

export function createYouTubeApp({ root, toast, onPlayState }) {
  const form = root.querySelector('#ytSearchForm');
  const input = root.querySelector('#ytQuery');
  const tabs = [...root.querySelectorAll('.yt-cat-tab')];
  const stage = root.querySelector('#ytStage');
  const idle = root.querySelector('#ytIdle');
  const nowTitle = root.querySelector('#ytNowTitle');
  const nowAuthor = root.querySelector('#ytNowAuthor');
  const nowDur = root.querySelector('#ytNowDur');
  const listEl = root.querySelector('#ytList');
  const countEl = root.querySelector('#ytCount');
  const prevBtn = root.querySelector('#ytPrev');
  const playBtn = root.querySelector('#ytPlay');
  const nextBtn = root.querySelector('#ytNext');
  const seekInput = root.querySelector('#ytSeek');
  const elapsedEl = root.querySelector('#ytElapsed');
  const totalEl = root.querySelector('#ytTotal');
  const muteBtn = root.querySelector('#ytMute');
  const volInput = root.querySelector('#ytVol');

  let items = [];
  let curIdx = -1;
  let playing = false;
  let opened = false;
  let initialized = false;
  let searchReq = 0;

  const player = createYouTubePlayer(stage, state => {
    if (state === 'error') {
      toast?.('재생할 수 없는 영상입니다');
      return;
    }
    if (state === YT_STATE.PLAYING || state === YT_STATE.PAUSED || state === YT_STATE.ENDED) {
      setPlaying(state === YT_STATE.PLAYING);
    }
    if (state === YT_STATE.ENDED && opened && items.length > 1) {
      playIndex(curIdx + 1);
    }
  }, { controls: 1, exclusive: true, title: 'YouTube' });

  const seekbar = seekInput ? bindSeekbar(seekInput, player, {
    onTime(cur, dur) {
      if (elapsedEl) elapsedEl.textContent = fmtTime(cur);
      if (totalEl) totalEl.textContent = dur > 0 ? fmtTime(dur) : '0:00';
    },
  }) : null;

  function setPlaying(on) {
    if (playing === on) return;
    playing = on;
    playBtn?.classList.toggle('playing', on);
    playBtn?.setAttribute('aria-label', on ? '일시정지' : '재생');
    onPlayState?.(on);
  }

  function syncVolumeUI() {
    if (!volInput) return;
    const v = player.isMuted() ? 0 : player.getVolume();
    volInput.value = String(v);
    volInput.style.setProperty('--v', v + '%');
    muteBtn?.classList.toggle('muted', player.isMuted() || v === 0);
  }

  function renderMeta(video) {
    if (nowTitle) nowTitle.textContent = video?.title || 'YouTube';
    if (nowAuthor) nowAuthor.textContent = video?.author || '';
    if (nowDur) nowDur.textContent = video?.duration || '';
  }

  function renderList() {
    if (!listEl) return;
    if (countEl) countEl.textContent = items.length ? `${items.length}` : '';
    if (!items.length) {
      listEl.innerHTML = '<div class="yt-empty">검색 결과 없음</div>';
      return;
    }
    listEl.innerHTML = items.map((v, i) => `
      <button type="button" class="yt-item${i === curIdx ? ' active' : ''}" data-i="${i}">
        <span class="yt-thumb">
          <img src="${esc(v.thumb)}" alt="" loading="lazy">
          ${v.duration ? `<span class="yt-badge-dur">${esc(v.duration)}</span>` : ''}
        </span>
        <span class="yt-item-meta">
          <b title="${esc(v.title)}">${esc(v.title)}</b>
          <small>${esc(v.author || 'YouTube')}</small>
        </span>
      </button>`).join('');
  }

  function playIndex(idx) {
    if (!items.length) return;
    curIdx = ((idx % items.length) + items.length) % items.length;
    const v = items[curIdx];
    if (idle) idle.hidden = true;
    renderMeta(v);
    renderList();
    player.load(v.id);
    setPlaying(true);
    seekbar?.refresh();
  }

  function playDirectId(videoId) {
    const entry = {
      id: videoId,
      title: `YouTube (${videoId})`,
      author: 'YouTube',
      duration: '',
      thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
    items = [entry, ...items.filter(x => x.id !== videoId)];
    playIndex(0);
  }

  async function search(q, { fromTab = false } = {}) {
    q = String(q || '').trim();
    if (!q) return;
    const direct = extractYouTubeId(q);
    if (direct) {
      playDirectId(direct);
      return;
    }
    if (!fromTab) {
      tabs.forEach(t => t.classList.remove('on'));
    }
    const req = ++searchReq;
    if (listEl) listEl.innerHTML = '<div class="yt-empty">검색 중...</div>';
    try {
      const r = await fetch('api/youtube/search?q=' + encodeURIComponent(q));
      if (!r.ok) throw new Error('search failed');
      const data = await r.json();
      if (req !== searchReq) return;
      items = (data.items || []).filter(v => v && v.id);
      curIdx = items.findIndex(v => v.id === player.videoId);
      renderList();
    } catch {
      if (req === searchReq && listEl) {
        listEl.innerHTML = '<div class="yt-empty">검색 실패</div>';
      }
    }
  }

  form?.addEventListener('submit', e => {
    e.preventDefault();
    sfx.click();
    search(input?.value || '');
  });

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      sfx.click();
      tabs.forEach(t => t.classList.toggle('on', t === tab));
      const key = tab.dataset.cat;
      const q = CATEGORIES[key] || tab.dataset.q || '';
      if (q) search(q, { fromTab: true });
    });
  });

  listEl?.addEventListener('click', e => {
    const btn = e.target.closest('.yt-item');
    if (!btn) return;
    sfx.click();
    playIndex(+btn.dataset.i);
  });

  prevBtn?.addEventListener('click', () => {
    sfx.click();
    if (items.length) playIndex((curIdx < 0 ? 0 : curIdx) - 1);
  });

  nextBtn?.addEventListener('click', () => {
    sfx.click();
    if (items.length) playIndex((curIdx < 0 ? -1 : curIdx) + 1);
  });

  playBtn?.addEventListener('click', () => {
    sfx.click();
    if (!player.isLoaded()) {
      if (items.length) playIndex(Math.max(0, curIdx));
      return;
    }
    player.toggle();
    setPlaying(!playing);
  });

  muteBtn?.addEventListener('click', () => {
    sfx.click();
    if (player.isMuted() || player.getVolume() === 0) {
      player.unMute();
      if (player.getVolume() === 0) player.setVolume(80);
    } else {
      player.mute();
    }
    syncVolumeUI();
  });

  volInput?.addEventListener('input', () => {
    const v = +volInput.value;
    player.setVolume(v);
    if (v === 0) player.mute();
    else if (player.isMuted()) player.unMute();
    syncVolumeUI();
  });

  // Initial volume
  player.setVolume(85);
  syncVolumeUI();

  return {
    open() {
      opened = true;
      if (!initialized) {
        initialized = true;
        search(CATEGORIES.featured, { fromTab: true });
      }
      seekbar?.refresh();
    },
    close() {
      opened = false;
      player.clear();
      setPlaying(false);
      curIdx = -1;
      if (idle) idle.hidden = false;
      renderMeta(null);
      renderList();
      seekbar?.refresh();
    },
    pause() {
      if (playing) player.fadePause();
    },
    get playing() {
      return playing;
    },
  };
}
