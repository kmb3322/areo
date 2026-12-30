import { sfx } from './sfx.js';
import { createDsiCamera, compressSquareImage } from './dsi-camera.js';
import { DOTS, drawDot, dotSize } from './pictochat-presets.js';

// Nintendo DS firmware favorite colors. Keep the palette and hash in sync with server/auth.
const DS_COLORS = [
  '#63849c', '#bd4a00', '#ff0018', '#ff8cff', '#ff9400', '#f7e700', '#adff00', '#00ff00',
  '#00a539', '#4ade8c', '#31bdf7', '#005af7', '#000094', '#8c00d6', '#d600ef', '#ff0094',
];

function pictoColor(name) {
  const s = String(name || '');
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619);
  return DS_COLORS[(hash ^ (hash >>> 16)) & 15];
}

function userColor(obj) {
  if (Number.isInteger(obj?.colorIndex) && obj.colorIndex >= 0 && obj.colorIndex < DS_COLORS.length) {
    return DS_COLORS[obj.colorIndex];
  }
  if (DS_COLORS.includes(obj?.color)) return obj.color;
  return obj?.name ? pictoColor(obj.name) : DS_COLORS[0];
}

function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatShortTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function hasDrawing(message) {
  return typeof message?.drawing === 'string' && message.drawing.startsWith('data:image/png;base64,');
}

const TOKENS_KEY = 'aero.pc.tokens';
const NICK_KEY = 'aero.pc.nick';
const GUEST_KEY = 'aero.pc.guest';
const PAGE_SIZE = 40;

// Room tokens live for the browser session only (closing the browser re-locks secret rooms).
function loadTokens() {
  try { return JSON.parse(sessionStorage.getItem(TOKENS_KEY) || '{}') || {}; } catch { return {}; }
}
function saveTokens(tokens) {
  try { sessionStorage.setItem(TOKENS_KEY, JSON.stringify(tokens)); } catch {}
}
export function pictoRoomTokensHeader() {
  return Object.entries(loadTokens()).map(([id, token]) => id + ':' + token).join(',');
}
export function pictoGuestId() {
  let id = localStorage.getItem(GUEST_KEY);
  if (!id || !/^[a-z0-9]{8,24}$/i.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(GUEST_KEY, id);
  }
  return id;
}

function renderMessage(message) {
  const bubble = document.createElement('article');
  bubble.className = 'pc-msg';
  const col = userColor(message);
  bubble.style.setProperty('--pc-col', col);

  const avatar = document.createElement('span');
  avatar.className = 'pc-av';
  avatar.style.backgroundColor = 'color-mix(in srgb, var(--pc-col) 40%, #fff)';
  avatar.style.backgroundBlendMode = 'luminosity';
  avatar.setAttribute('aria-hidden', 'true');

  const meta = document.createElement('div');
  meta.className = 'pc-meta';
  const name = document.createElement('b');
  name.textContent = message.name || '';
  name.title = message.name || '';
  const time = document.createElement('time');
  time.dateTime = message.date || '';
  time.textContent = formatDate(message.date);
  // Visible only while an admin is signed in (see .pc-admin on the window).
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'pc-del';
  del.dataset.msgId = message.id;
  del.title = '삭제 (관리자)';
  del.setAttribute('aria-label', '메시지 삭제');
  del.textContent = '×';
  meta.append(name, time, del);
  bubble.append(avatar, meta);

  if (message.text) {
    const text = document.createElement('p');
    text.textContent = message.text;
    bubble.append(text);
  }
  if (hasDrawing(message)) {
    const drawing = document.createElement('img');
    drawing.className = 'pc-draw';
    drawing.src = message.drawing;
    drawing.alt = '그림';
    drawing.width = 320;
    drawing.height = 128;
    drawing.decoding = 'async';
    bubble.append(drawing);
  }
  if (/^data:image\/(webp|jpeg);base64,/.test(message.photo)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pc-photo-wrap pc-photo';
    const img = new Image();
    img.className = 'pc-photo-img';
    img.alt = '사진 크게 보기';
    img.src = message.photo;
    button.append(img);
    bubble.append(button);
  }
  return bubble;
}

export function createPictoChat({ root, toast, onIncoming, onMessageSent }) {
  const $ = id => root.querySelector('#' + id);
  const winTitle = $('pcWinTitle');
  const lobby = $('pcLobby');
  const lobbyList = $('pcLobbyList');
  const lobbyRefresh = $('pcLobbyRefresh');
  const lobbyMyDot = $('pcLobbyMyDot');
  const nickInput = $('pcNick');
  const newRoomBtn = $('pcNewRoomBtn');
  const pinPanel = $('pcPinPanel');
  const pinTitle = $('pcPinTitle');
  const pinRoomName = $('pcPinRoomName');
  const pinInput = $('pcPinInput');
  const pinErr = $('pcPinErr');
  const pinCancel = $('pcPinCancel');
  const keypad = $('pcKeypad');
  const roomView = $('pcRoomView');
  const backLobby = $('pcBackLobby');
  const peerDot = $('pcPeerDot');
  const peerNameEl = $('pcPeerName');
  const count = $('pcCount');
  const feed = $('pcFeed');
  const historyBar = document.createElement('div');
  historyBar.className = 'pc-history-bar';
  const loadMoreBtn = document.createElement('button');
  loadMoreBtn.type = 'button';
  loadMoreBtn.className = 'pc-load-more';
  const historyEnd = document.createElement('span');
  historyEnd.className = 'pc-history-end';
  historyEnd.textContent = '— 처음 메시지입니다 —';
  historyBar.append(loadMoreBtn, historyEnd);
  const colorDot = $('pcColorDot');
  const myNameEl = $('pcMyName');
  const canvas = $('pcCanvas');
  const text = $('pcText');
  const copy = $('pcCopyLast');
  const send = $('pcSend');
  const undoBtn = $('pcUndo');
  const clear = $('pcClear');
  const stamps = $('pcStamps');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;

  let account = null;
  let currentRoom = null;
  let pinMode = null; // { kind: 'unlock', room } | { kind: 'create' }
  let messages = [];
  let bubbles = new Map();
  const seenIds = new Set();
  let hasMore = false;
  let oldestId = null;
  let latestId = null;
  let roomRev = null;
  let loadingOlder = false;
  let olderRequest = null;
  let initialLoaded = false;
  let historyExhausted = false;
  let pollTimer = null;
  let feedRequest = null;
  let roomsRequest = null;
  let sending = false;
  let tool = 'pen';
  let size = 2;
  let penColor = '#000000';
  let hue = 0;
  let stroke = null;
  let canvasRevision = 0;
  let stampCursorX = 6;
  const UNDO_LIMIT = 30;
  let undoStack = [];

  let pendingPhoto = null, photoRevision = 0, processing = false;
  const lightbox = $('pcPhotoLightbox');
  function hidePhoto() {
    lightbox.hidden = true;
    $('pcLightboxImg').removeAttribute('src');
  }
  feed.addEventListener('click', e => {
    const img = e.target.closest('.pc-photo-wrap')?.querySelector('img');
    if (!img) return;
    $('pcLightboxImg').src = img.src;
    lightbox.hidden = false;
    $('pcLightboxClose').focus();
  });
  lightbox.addEventListener('click', hidePhoto);
  window.addEventListener('keydown', e => {
    if (!lightbox.hidden && e.key === 'Escape') { e.preventDefault(); hidePhoto(); }
  }, true);

  function attach(photo) {
    photoRevision++;
    processing = false;
    pendingPhoto = photo;
    $('pcPhotoPreviewBar').hidden = !photo;
    if (photo) {
      $('pcPhotoThumb').src = photo.dataUrl;
      $('pcPhotoMeta').textContent = '256 × 256 · ' + (photo.bytes / 1024).toFixed(2) + ' KB';
    } else {
      $('pcPhotoThumb').removeAttribute('src');
      $('pcPhotoMeta').textContent = '';
    }
    syncComposer();
  }
  const dsiCamera = createDsiCamera({
    mode: 'pictochat',
    root: root.querySelector('#dsiCameraModal') || document.getElementById('dsiCameraModal'), toast,
    onOpen() {
      roomView.hidden = lobby.hidden = true;
      if (winTitle) winTitle.textContent = '닌텐도 DSi 카메라';
    },
    onClose() {
      roomView.hidden = !currentRoom;
      lobby.hidden = !!currentRoom;
      syncRoomHeader();
    },
    onAttach: attach,
    onSendNow(photo) { attach(photo); sendMessage(); },
  });
  function resetPhotos() {
    hidePhoto();
    attach(null);
  }
  $('pcPhotoBtn').onclick = () => $('pcPhotoInput').click();
  $('pcPhotoInput').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !currentRoom) return;
    const revision = ++photoRevision;
    processing = true;
    syncComposer();
    try {
      const photo = await compressSquareImage(file);
      if (revision === photoRevision) attach(photo);
    } catch {
      if (revision !== photoRevision) return;
      processing = false;
      syncComposer();
      toast('사진을 열 수 없습니다');
    }
  };
  $('pcCameraBtn').onclick = () => dsiCamera.open();
  $('pcPhotoEditBtn').onclick = () => pendingPhoto && dsiCamera.openWithImage(pendingPhoto.dataUrl);
  $('pcPhotoClearBtn').onclick = () => attach(null);

  nickInput.value = localStorage.getItem(NICK_KEY) || '';

  // Identity: any nickname typed here (kept in this browser). Logged-in profiles fall back to
  // the profile name when the box is empty and keep their profile colour.
  function identity() {
    const nick = Array.from(nickInput.value.trim()).slice(0, 10).join("");
    if (account) return { id: account.id, name: nick || account.name, colorIndex: account.colorIndex };
    return { id: 'g_' + pictoGuestId(), name: nick };
  }

  function syncIdentity() {
    root.classList.toggle('pc-admin', !!account?.admin);
    const me = identity();
    const col = me.name ? userColor(me) : DS_COLORS[0];
    root.style.setProperty('--pc-col', col);
    if (colorDot) colorDot.title = col;
    if (myNameEl) myNameEl.textContent = me.name || '닉네임 없음';
    if (lobbyMyDot) lobbyMyDot.style.background = col;
    nickInput.placeholder = account ? account.name : '닉네임';
    nickInput.title = account ? '비워 두면 프로필 이름으로 보냅니다' : '대화에 표시될 닉네임';
    syncMine();
  }

  function syncRoomHeader() {
    if (dsiCamera.isOpen) return;
    if (peerDot) peerDot.classList.toggle('locked', !!currentRoom?.secret);
    if (peerNameEl) peerNameEl.textContent = currentRoom?.name || '';
    if (winTitle) winTitle.textContent = currentRoom?.name ? `PictoChat - ${currentRoom.name}` : 'PictoChat';
  }

  // "My" messages: matched by account id when logged in, otherwise by the name currently in use.
  function isMine(message) {
    if (account && message.fromId) return message.fromId === account.id;
    const name = identity().name;
    return !!name && message.name === name;
  }

  function syncMine() {
    for (const message of messages) {
      bubbles.get(message.id)?.classList.toggle('mine', isMine(message));
    }
  }

  function syncComposer() {
    copy.disabled = sending || !hasDrawing(messages.at(-1));
    send.disabled = sending || processing || !currentRoom;
    for (const id of ['pcCameraBtn', 'pcPhotoBtn', 'pcPhotoEditBtn', 'pcPhotoClearBtn']) {
      $(id).disabled = send.disabled;
    }
    if (undoBtn) undoBtn.disabled = sending || !currentRoom || undoStack.length === 0;
    clear.disabled = sending;
    text.readOnly = sending || !currentRoom;
  }

  function scrollToBottom() {
    feed.scrollTop = feed.scrollHeight;
  }

  function syncHistoryBar() {
    if (hasMore || historyExhausted) {
      if (feed.firstElementChild !== historyBar) feed.prepend(historyBar);
    } else {
      historyBar.remove();
    }
    loadMoreBtn.hidden = !hasMore;
    loadMoreBtn.disabled = loadingOlder;
    loadMoreBtn.textContent = loadingOlder ? '불러오는 중...' : '▲ 이전 메시지 더 보기';
    historyEnd.hidden = hasMore || !historyExhausted || !messages.length;
  }

  function finishFeedUpdate(follow, incoming) {
    oldestId = messages[0]?.id || null;
    latestId = messages.at(-1)?.id || null;
    count.textContent = '';
    syncMine();
    syncComposer();
    syncHistoryBar();
    if (follow) scrollToBottom();
    if (incoming) onIncoming?.({ ...incoming, roomId: currentRoom?.id, roomName: currentRoom?.name, secret: !!currentRoom?.secret });
  }

  function renderFeed(items, forceBottom) {
    const follow = forceBottom || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 24;
    const next = new Map();
    let incoming;
    // A reset can backfill history, even when every previously visible message was deleted.
    const lastKnown = items.findLastIndex(message => bubbles.has(message.id));
    const lastDate = messages.at(-1)?.date;
    for (const [index, message] of items.entries()) {
      const bubble = bubbles.get(message.id) || renderMessage(message);
      const isNew = lastKnown >= 0 ? index > lastKnown : !lastDate || message.date > lastDate;
      if (initialLoaded && isNew && !seenIds.has(message.id) && !isMine(message)) {
        incoming = message;
      }
      seenIds.add(message.id);
      next.set(message.id, bubble);
    }
    for (const [id, bubble] of bubbles) {
      if (!next.has(id)) bubble.remove();
    }
    let cursor = feed.firstElementChild;
    if (cursor === historyBar) cursor = historyBar.nextElementSibling;
    for (const bubble of next.values()) {
      if (bubble === cursor) cursor = cursor.nextElementSibling;
      else feed.insertBefore(bubble, cursor);
    }
    messages = items;
    bubbles = next;
    finishFeedUpdate(follow, incoming);
  }

  function appendMessages(newItems, forceBottom) {
    const follow = forceBottom || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 24;
    const frag = document.createDocumentFragment();
    let incoming;
    for (const message of newItems) {
      if (bubbles.has(message.id)) continue;
      const bubble = renderMessage(message);
      frag.append(bubble);
      bubbles.set(message.id, bubble);
      if (!seenIds.has(message.id) && !isMine(message)) incoming = message;
      seenIds.add(message.id);
      messages.push(message);
    }
    feed.append(frag);
    finishFeedUpdate(follow, incoming);
  }

  function roomHeaders(room, extra = {}) {
    const token = room?.secret ? loadTokens()[room.id] : '';
    return token ? { ...extra, 'X-Room-Token': token } : extra;
  }

  function forgetToken(roomId) {
    const tokens = loadTokens();
    delete tokens[roomId];
    saveTokens(tokens);
  }

  async function fetchMessages(room, query, controller) {
    const response = await fetch(`api/pictochat/rooms/${encodeURIComponent(room.id)}/messages?${query}`, {
      signal: controller.signal, headers: roomHeaders(room),
    });
    if (controller.signal.aborted || currentRoom !== room) return null;
    if (response.status === 403) {
      forgetToken(room.id);
      toast('비밀번호가 필요합니다');
      showLobby();
      return null;
    }
    if (!response.ok) throw new Error('Room unavailable');
    return response.json();
  }

  async function loadOlder() {
    if (!currentRoom?.id || !hasMore || !oldestId || loadingOlder) return;
    const room = currentRoom;
    const before = oldestId;
    const controller = new AbortController();
    olderRequest = controller;
    loadingOlder = true;
    syncHistoryBar();
    try {
      const data = await fetchMessages(room, `before=${encodeURIComponent(before)}&limit=${PAGE_SIZE}`, controller);
      if (!data || olderRequest !== controller || oldestId !== before) return;
      // A history page cannot tell us what changed in the live part of the feed.
      if (data.rev != null && data.rev !== roomRev) {
        await refresh({ force: true });
        if (olderRequest !== controller || oldestId !== before || roomRev !== data.rev) return;
      }
      const older = [];
      const frag = document.createDocumentFragment();
      for (const message of data.messages || []) {
        if (bubbles.has(message.id)) continue;
        const bubble = renderMessage(message);
        bubble.classList.add('pc-msg-old');
        bubble.classList.toggle('mine', isMine(message));
        frag.append(bubble);
        bubbles.set(message.id, bubble);
        seenIds.add(message.id);
        older.push(message);
      }
      const prevHeight = feed.scrollHeight;
      const prevTop = feed.scrollTop;
      historyBar.after(frag);
      messages = older.concat(messages);
      oldestId = messages[0]?.id || null;
      roomRev = data.rev ?? roomRev;
      hasMore = !!data.hasMore;
      if (!hasMore) historyExhausted = true;
      loadingOlder = false;
      syncHistoryBar();
      feed.scrollTop = prevTop + (feed.scrollHeight - prevHeight);
    } catch {
      if (olderRequest === controller) toast('이전 메시지를 불러올 수 없습니다');
    } finally {
      if (olderRequest === controller) {
        olderRequest = null;
        if (loadingOlder) {
          loadingOlder = false;
          syncHistoryBar();
        }
      }
    }
  }

  loadMoreBtn.addEventListener('click', () => { sfx.pcClick(); loadOlder(); });
  feed.addEventListener('scroll', () => {
    if (initialLoaded && hasMore && !loadingOlder && !feedRequest && feed.scrollTop <= 28) loadOlder();
  }, { passive: true });

  async function refresh({ force = false, bottom = false } = {}) {
    if (!pollTimer || !currentRoom?.id || (feedRequest && !force)) return;
    feedRequest?.abort();
    const controller = new AbortController();
    feedRequest = controller;
    const room = currentRoom;
    const initial = roomRev === null;
    const oldest = oldestId;
    const query = initial ? `limit=${PAGE_SIZE}`
      : `after=${encodeURIComponent(latestId || '')}&rev=${roomRev}&oldest=${encodeURIComponent(oldest || '')}&limit=${PAGE_SIZE}`;
    try {
      const data = await fetchMessages(room, query, controller);
      if (!data || feedRequest !== controller || currentRoom !== room) return;
      if (data.unchanged) {
        roomRev = data.rev;
        latestId = data.latestId;
        if (count.textContent) count.textContent = '';
        return;
      }
      // History may have expanded while this snapshot was in flight.
      if (data.sync && oldest !== oldestId) return refresh({ force: true, bottom });
      if (data.room) {
        Object.assign(currentRoom, data.room);
        syncRoomHeader();
      }
      roomRev = data.rev ?? null;
      const list = Array.isArray(data.messages) ? data.messages : [];
      if (data.incremental) {
        appendMessages(list, bottom);
      } else {
        hasMore = !!data.hasMore;
        if (initial) historyExhausted = false;
        renderFeed(list, initial || bottom);
        initialLoaded = true;
      }
    } catch {
      if (feedRequest === controller && !controller.signal.aborted) count.textContent = '연결 실패';
    } finally {
      if (feedRequest === controller) feedRequest = null;
    }
  }

  function makeRoomButton(room) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pc-target pc-room-item' + (room.secret ? ' secret' : ' public');
    btn.dataset.roomId = room.id;
    if (!room.secret) btn.style.setProperty('--pc-col', '#2f78dc');
    else btn.style.setProperty('--pc-col', room.unlocked ? '#d6408a' : '#5d6670');

    const bar = document.createElement('span');
    bar.className = 'pc-target-bar';
    const av = document.createElement('span');
    av.className = 'pc-target-av pc-room-ico ' + (room.secret ? (room.unlocked ? 'ico-unlocked' : 'ico-locked') : 'ico-public');
    av.setAttribute('aria-hidden', 'true');

    const info = document.createElement('span');
    info.className = 'pc-target-info';
    const top = document.createElement('span');
    top.className = 'pc-target-top';
    const b = document.createElement('b');
    b.textContent = room.name || '';
    top.append(b);
    if (room.lastDate) {
      const t = document.createElement('time');
      t.textContent = formatShortTime(room.lastDate);
      top.append(t);
    }
    const sub = document.createElement('small');
    if (room.secret) sub.textContent = room.unlocked ? '열림' : '비밀번호 4자리';
    else if (room.lastText) sub.textContent = `${room.lastName}: ${room.lastText}`;
    else sub.textContent = '누구나 들어올 수 있는 방';
    info.append(top, sub);

    btn.append(bar, av, info);
    btn.addEventListener('click', () => {
      sfx.pcClick();
      if (room.secret && !room.unlocked) openPin({ kind: 'unlock', room });
      else enterRoom(room);
    });
    if (!room.secret) return btn;

    const row = document.createElement('div');
    row.className = 'pc-room-row';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'pc-room-del';
    del.innerHTML = '<svg viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 1h1v1H1zM5 1h1v1H5zM2 2h1v1H2zM4 2h1v1H4zM3 3h1v1H3zM2 4h1v1H2zM4 4h1v1H4zM1 5h1v1H1zM5 5h1v1H5z" fill="currentColor"/></svg>';
    del.title = `${room.name || '비밀방'} 삭제`;
    del.setAttribute('aria-label', `${room.name || '비밀방'} 삭제`);
    del.addEventListener('click', event => {
      event.stopPropagation();
      sfx.pcClick();
      openPin({ kind: 'delete', room });
    });
    row.append(btn, del);
    return row;
  }

  function renderRooms(rooms) {
    lobbyList.replaceChildren();
    const pub = rooms.filter(r => !r.secret);
    const sec = rooms.filter(r => r.secret);
    for (const r of pub) lobbyList.append(makeRoomButton(r));
    const head = document.createElement('div');
    head.className = 'pc-lobby-sec';
    head.textContent = `비밀 방 (${sec.length})`;
    lobbyList.append(head);
    if (!sec.length) {
      const empty = document.createElement('div');
      empty.className = 'pc-lobby-empty';
      empty.textContent = '아래 [+ 비밀방]으로 만들 수 있습니다';
      lobbyList.append(empty);
    }
    for (const r of sec) lobbyList.append(makeRoomButton(r));
  }

  async function loadRooms() {
    roomsRequest?.abort();
    const controller = new AbortController();
    roomsRequest = controller;
    if (!lobbyList.childElementCount) lobbyList.innerHTML = '<div class="pc-lobby-empty">불러오는 중...</div>';
    try {
      const response = await fetch('api/pictochat/rooms', {
        signal: controller.signal, headers: { 'X-Room-Tokens': pictoRoomTokensHeader() },
      });
      if (!response.ok) throw new Error('Rooms unavailable');
      const data = await response.json();
      if (roomsRequest !== controller) return;
      account = data?.me || null;
      syncIdentity();
      const rooms = Array.isArray(data?.rooms) ? data.rooms : [];
      // Drop tokens the server no longer accepts.
      const tokens = loadTokens();
      let changed = false;
      for (const r of rooms) if (r.secret && !r.unlocked && tokens[r.id]) { delete tokens[r.id]; changed = true; }
      if (changed) saveTokens(tokens);
      renderRooms(rooms);
      return rooms;
    } catch {
      if (roomsRequest === controller && !controller.signal.aborted) {
        lobbyList.innerHTML = '<div class="pc-lobby-empty">방 목록을 불러올 수 없습니다</div>';
      }
      return null;
    } finally {
      if (roomsRequest === controller) roomsRequest = null;
    }
  }

  /* ---------- PIN panel (unlock / create / delete) ---------- */
  function openPin(mode) {
    pinMode = mode;
    pinPanel.hidden = false;
    pinPanel.classList.toggle('is-delete', mode.kind === 'delete');
    newRoomBtn.hidden = true;
    pinErr.textContent = '';
    pinInput.value = '';
    syncPinDots();
    const creating = mode.kind === 'create';
    const deleting = mode.kind === 'delete';
    pinRoomName.hidden = !creating;
    pinRoomName.value = '';
    pinTitle.textContent = creating
      ? '새 비밀방 비밀번호 4자리'
      : deleting
        ? `${mode.room.name} 삭제 (비밀번호 4자리 입력 후 OK)`
        : `${mode.room.name} 비밀번호 4자리`;
    setTimeout(() => (creating ? pinRoomName : pinInput).focus(), 30);
  }

  function closePin() {
    pinMode = null;
    pinPanel.hidden = true;
    pinPanel.classList.remove('is-delete');
    newRoomBtn.hidden = false;
    pinInput.value = '';
    syncPinDots();
  }

  function syncPinDots() {
    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 4);
    const dots = pinPanel.querySelectorAll('.pc-pin-dots i');
    dots.forEach((dot, i) => dot.classList.toggle('on', i < pinInput.value.length));
  }

  async function submitPin() {
    const pin = pinInput.value;
    if (!pinMode || !/^\d{4}$/.test(pin)) {
      pinErr.textContent = '숫자 4자리를 입력하세요';
      return;
    }
    const mode = pinMode;
    try {
      let response;
      if (mode.kind === 'delete') {
        response = await fetch(`api/pictochat/rooms/${encodeURIComponent(mode.room.id)}`, {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.ok) {
          sfx.pcTick();
          pinErr.textContent = data?.error || '삭제에 실패했습니다';
          pinInput.value = '';
          syncPinDots();
          pinInput.focus();
          return;
        }
        forgetToken(mode.room.id);
        sfx.pcChime();
        closePin();
        loadRooms();
        return;
      }
      if (mode.kind === 'create') {
        response = await fetch('api/pictochat/rooms', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: pinRoomName.value.trim(), pin }),
        });
      } else {
        response = await fetch(`api/pictochat/rooms/${encodeURIComponent(mode.room.id)}/unlock`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
        });
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.token) {
        sfx.pcTick();
        pinErr.textContent = data?.error || '실패했습니다';
        pinInput.value = '';
        syncPinDots();
        pinInput.focus();
        return;
      }
      const roomId = mode.kind === 'create' ? data.room.id : mode.room.id;
      saveTokens({ ...loadTokens(), [roomId]: data.token });
      sfx.pcChime();
      closePin();
      enterRoom(mode.kind === 'create' ? { ...data.room, unlocked: true } : { ...mode.room, unlocked: true });
    } catch {
      pinErr.textContent = '연결 실패';
    }
  }

  keypad.addEventListener('click', event => {
    const key = event.target.closest('[data-key]')?.dataset.key;
    if (!key) return;
    sfx.pcClick();
    if (key === 'del') pinInput.value = pinInput.value.slice(0, -1);
    else if (key === 'ok') return void submitPin();
    else if (pinInput.value.length < 4) pinInput.value += key;
    syncPinDots();
    if (pinInput.value.length === 4 && pinMode?.kind === 'unlock') submitPin();
  });
  pinInput.addEventListener('input', () => {
    syncPinDots();
    if (pinInput.value.length === 4 && pinMode?.kind === 'unlock') submitPin();
  });
  pinPanel.addEventListener('submit', event => {
    event.preventDefault();
    submitPin();
  });
  pinCancel.addEventListener('click', () => { sfx.pcClick(); closePin(); });
  newRoomBtn.addEventListener('click', () => { sfx.pcClick(); openPin({ kind: 'create' }); });
  nickInput.addEventListener('input', () => {
    localStorage.setItem(NICK_KEY, Array.from(nickInput.value.trim()).slice(0, 10).join(""));
    syncIdentity();
  });

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
    feedRequest?.abort();
    feedRequest = null;
    olderRequest?.abort();
    olderRequest = null;
    loadingOlder = false;
    syncHistoryBar();
  }

  function resetFeed() {
    messages = [];
    bubbles.clear();
    seenIds.clear();
    hasMore = false;
    oldestId = null;
    latestId = null;
    roomRev = null;
    initialLoaded = false;
    historyExhausted = false;
    feed.replaceChildren();
    count.textContent = '';
  }

  function showLobby() {
    dsiCamera.close();
    resetPhotos();
    stopPolling();
    currentRoom = null;
    resetFeed();
    lobby.hidden = false;
    roomView.hidden = true;
    closePin();
    syncIdentity();
    syncRoomHeader();
    syncComposer();
    return loadRooms();
  }

  function enterRoom(room) {
    if (!room?.id) return showLobby();
    stopPolling();
    currentRoom = { ...room };
    resetFeed();
    canvasRevision++;
    undoStack = [];
    lobby.hidden = true;
    roomView.hidden = false;
    syncIdentity();
    syncRoomHeader();
    syncComposer();
    pollTimer = setInterval(() => refresh(), 4000);
    refresh({ force: true, bottom: true });
  }

  backLobby.addEventListener('click', () => {
    sfx.pcClick();
    showLobby();
  });

  lobbyRefresh.addEventListener('click', () => {
    sfx.pcTick();
    loadRooms();
  });

  feed.addEventListener('click', async event => {
    const btn = event.target.closest('.pc-del');
    if (!btn || !account?.admin || !currentRoom) return;
    if (!confirm('이 메시지를 삭제할까요?')) return;
    const room = currentRoom;
    try {
      const r = await fetch(`api/pictochat/rooms/${encodeURIComponent(room.id)}/messages/${encodeURIComponent(btn.dataset.msgId)}`, {
        method: 'DELETE', headers: roomHeaders(room),
      });
      if (!r.ok) return toast((await r.json().catch(() => null))?.error || '삭제 실패');
      sfx.pcClose();
      if (currentRoom?.id === room.id) refresh({ force: true });
    } catch { toast('삭제 실패'); }
  });

  function scrollPage(direction) {
    feed.scrollBy({ top: direction * Math.max(48, feed.clientHeight - 24), behavior: 'smooth' });
  }
  $('pcScrollUp').addEventListener('click', () => scrollPage(-1));
  $('pcScrollDown').addEventListener('click', () => scrollPage(1));
  feed.setAttribute('role', 'log');
  feed.setAttribute('aria-label', '메시지');

  function bindChoices(choices, select) {
    for (const [button, value] of choices) {
      button.setAttribute('aria-pressed', String(button.classList.contains('on')));
      button.addEventListener('click', () => {
        sfx.pcClick();
        select(value);
        for (const [choice] of choices) {
          choice.classList.toggle('on', choice === button);
          choice.setAttribute('aria-pressed', String(choice === button));
        }
      });
    }
  }
  const toolChoices = [[$('pcToolPen'), 'pen'], [$('pcToolRainbow'), 'rainbow'], [$('pcToolEraser'), 'eraser']];
  function selectTool(value) {
    tool = value;
    for (const [choice, choiceVal] of toolChoices) {
      const on = choiceVal === value;
      choice.classList.toggle('on', on);
      choice.setAttribute('aria-pressed', String(on));
    }
  }
  bindChoices(toolChoices, value => { tool = value; });
  bindChoices([[$('pcSizeThin'), 2], [$('pcSizeThick'), 5]], value => { size = value; });

  function dot(x, y) {
    const half = Math.floor(size / 2);
    const left = x - half;
    const top = y - half;
    if (tool === 'eraser') {
      ctx.clearRect(left, top, size, size);
      return;
    }
    ctx.fillStyle = tool === 'rainbow' ? `hsl(${hue}, 100%, 50%)` : penColor;
    ctx.fillRect(left, top, size, size);
    if (tool === 'rainbow') hue = (hue + 4) % 360;
  }

  function line(from, to) {
    let { x, y } = from;
    const dx = Math.abs(to.x - x);
    const dy = -Math.abs(to.y - y);
    const sx = x < to.x ? 1 : -1;
    const sy = y < to.y ? 1 : -1;
    let error = dx + dy;
    while (x !== to.x || y !== to.y) {
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x += sx; }
      if (twice <= dx) { error += dx; y += sy; }
      dot(x, y);
    }
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * canvas.width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * canvas.height / rect.height);
    return {
      x: Math.max(0, Math.min(canvas.width - 1, x)),
      y: Math.max(0, Math.min(canvas.height - 1, y)),
    };
  }

  function canvasHasInk() {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i]) return true;
    return false;
  }

  function pushUndo() {
    undoStack.push({
      image: ctx.getImageData(0, 0, canvas.width, canvas.height),
      stampCursorX,
    });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    syncComposer();
  }

  function undoCanvas() {
    if (sending || !currentRoom || !undoStack.length) return;
    const prev = undoStack.pop();
    stroke = null;
    canvasRevision++;
    stampCursorX = prev.stampCursorX;
    ctx.putImageData(prev.image, 0, 0);
    syncComposer();
    sfx.pcClick();
  }

  canvas.addEventListener('pointerdown', event => {
    if (sending || stroke || event.button !== 0 || !currentRoom) return;
    event.preventDefault();
    pushUndo();
    canvasRevision++;
    const current = point(event);
    stroke = { id: event.pointerId, point: current };
    canvas.setPointerCapture(event.pointerId);
    dot(current.x, current.y);
  });
  canvas.addEventListener('pointermove', event => {
    if (stroke?.id !== event.pointerId) return;
    const current = point(event);
    line(stroke.point, current);
    stroke.point = current;
  });
  function endStroke(event) {
    if (stroke?.id === event.pointerId) stroke = null;
  }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  canvas.addEventListener('lostpointercapture', endStroke);

  function clearCanvas({ resetHistory = false } = {}) {
    canvasRevision++;
    stampCursorX = 6;
    stroke = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (resetHistory) undoStack = [];
    syncComposer();
  }

  if (undoBtn) undoBtn.addEventListener('click', undoCanvas);

  window.addEventListener('keydown', event => {
    if (root.hidden || roomView.hidden || !currentRoom || sending) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (event.key.toLowerCase() !== 'z') return;
    if (document.activeElement === text && text.value.length > 0) return;
    if (!undoStack.length) return;
    event.preventDefault();
    undoCanvas();
  });

  clear.addEventListener('click', () => {
    sfx.pcClick();
    if (canvasHasInk()) pushUndo();
    clearCanvas();
    text.value = '';
  });

  copy.addEventListener('click', async () => {
    const message = messages.at(-1);
    if (!hasDrawing(message)) return;
    sfx.pcClick();
    const revision = ++canvasRevision;
    const image = new Image();
    image.src = message.drawing;
    try { await image.decode(); } catch { return toast('그림을 열 수 없습니다'); }
    if (revision !== canvasRevision || sending) return;
    pushUndo();
    clearCanvas();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  });

  stamps.addEventListener('click', event => {
    const stamp = event.target.closest('[data-stamp]')?.dataset.stamp;
    if (!stamp || sending) return;
    const start = text.selectionStart;
    const end = text.selectionEnd;
    const limit = text.maxLength > 0 ? text.maxLength : 180;
    if (text.value.length - (end - start) + stamp.length > limit) return;
    sfx.pcClick();
    text.setRangeText(stamp, start, end, 'end');
    text.focus();
  });

  /* ---------- pen color picker ---------- */
  const colorBtn = $('pcColorBtn');
  const colorSwatch = $('pcColorSwatch');
  const colorPanel = $('pcColorPanel');
  const colorSwatches = $('pcColorSwatches');
  const penColorInput = $('pcPenColorInput');
  const penColorHex = $('pcPenColorHex');
  const PEN_COLORS = [
    '#000000', '#555555', '#9aa4b0', '#ffffff',
    '#ff1830', '#ff8c00', '#f7d800', '#38c040',
    '#008c3a', '#20b4f7', '#005af7', '#1a237e',
    '#8c00d6', '#ff58a8', '#ffa4b8', '#8b4513',
  ];

  function setColorOpen(open) {
    if (!colorPanel || !colorBtn) return;
    if (open) setPresetOpen(false);
    colorPanel.hidden = !open;
    colorBtn.setAttribute('aria-expanded', String(open));
  }

  function applyPenColor(hex, { close = false } = {}) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    penColor = hex.toLowerCase();
    if (colorSwatch) colorSwatch.style.backgroundColor = penColor;
    if (penColorInput) penColorInput.value = penColor;
    if (penColorHex) penColorHex.textContent = penColor;
    if (colorSwatches) {
      for (const b of colorSwatches.querySelectorAll('.pc-color-opt')) {
        b.classList.toggle('on', b.dataset.color === penColor);
      }
    }
    selectTool('pen');
    if (close) setColorOpen(false);
  }

  if (colorSwatches) {
    for (const hex of PEN_COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-color-opt' + (hex === penColor ? ' on' : '');
      b.dataset.color = hex;
      b.style.backgroundColor = hex;
      b.title = hex;
      b.setAttribute('aria-label', `펜 색상 ${hex}`);
      b.addEventListener('click', () => {
        sfx.pcClick();
        applyPenColor(hex, { close: true });
      });
      colorSwatches.append(b);
    }
  }
  if (penColorInput) {
    penColorInput.addEventListener('input', () => applyPenColor(penColorInput.value));
    penColorInput.addEventListener('change', () => applyPenColor(penColorInput.value, { close: true }));
  }
  if (colorBtn) {
    colorBtn.addEventListener('click', event => {
      event.stopPropagation();
      sfx.pcClick();
      setColorOpen(colorPanel.hidden);
    });
  }

  /* ---------- presets: pixel stamps onto the canvas ---------- */
  const presetBtn = $('pcPresetBtn');
  const presetPanel = $('pcPresetPanel');

  function insertText(value) {
    const start = text.selectionStart ?? text.value.length;
    const end = text.selectionEnd ?? text.value.length;
    const limit = text.maxLength > 0 ? text.maxLength : 180;
    if (text.value.length - (end - start) + value.length > limit) return false;
    text.setRangeText(value, start, end, 'end');
    return true;
  }

  function setPresetOpen(open) {
    if (open && colorPanel && !colorPanel.hidden) setColorOpen(false);
    presetPanel.hidden = !open;
    presetBtn.setAttribute('aria-expanded', String(open));
  }

  for (const dot of DOTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = dot.name;
    b.setAttribute('aria-label', dot.name);
    const previewScale = dot.previewScale ?? 2;
    const preview = document.createElement('canvas');
    const { w, h } = dotSize(dot, previewScale);
    preview.width = w;
    preview.height = h;
    const pctx = preview.getContext('2d');
    pctx.imageSmoothingEnabled = false;
    drawDot(pctx, dot, 0, 0, previewScale);
    const thumb = document.createElement('span');
    thumb.className = 'pc-preset-thumb';
    thumb.append(preview);
    const label = document.createElement('span');
    label.className = 'pc-preset-name';
    label.textContent = dot.name;
    b.append(thumb, label);
    b.addEventListener('click', () => {
      if (sending || !currentRoom) return;
      sfx.pcClick();
      pushUndo();
      // Large stamps at 2x, small ones at 3x; placed left to right, wrapping when the
      // next stamp would run past the right edge (so mixed widths never overlap).
      const scale = dot.scale ?? (dot.grid.length > 24 ? 2 : 3);
      const { w: dw, h: dh } = dotSize(dot, scale);
      if (stampCursorX + dw > canvas.width - 4) stampCursorX = 6;
      const x = stampCursorX;
      const y = Math.max(0, Math.round((canvas.height - dh) / 2));
      stampCursorX += dw + 6;
      canvasRevision++;
      drawDot(ctx, dot, x, y, scale);
      setPresetOpen(false);
    });
    $('pcPresetDots').append(b);
  }

  presetBtn.addEventListener('click', event => {
    event.stopPropagation();
    sfx.pcClick();
    setPresetOpen(presetPanel.hidden);
  });
  root.addEventListener('pointerdown', event => {
    if (!presetPanel.hidden && !presetPanel.contains(event.target) && !presetBtn.contains(event.target)) setPresetOpen(false);
    if (colorPanel && !colorPanel.hidden && !colorPanel.contains(event.target) && !colorBtn.contains(event.target)) setColorOpen(false);
  });

  async function sendMessage() {
    if (sending || processing || !currentRoom?.id) return;
    const me = identity();
    if (!me.name) {
      toast('목록 화면에서 닉네임을 먼저 정하세요');
      return;
    }
    const content = text.value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let drawing = '';
    for (let i = 3; i < pixels.length; i += 4) {
      if (!pixels[i]) continue;
      drawing = canvas.toDataURL('image/png');
      break;
    }
    const photo = pendingPhoto?.dataUrl || '';
    if (!content && !drawing && !photo) return;
    if (drawing.length > 150000) return toast('그림 용량 초과');

    sending = true;
    stroke = null;
    syncComposer();
    const room = currentRoom;
    try {
      const response = await fetch(`api/pictochat/rooms/${encodeURIComponent(room.id)}/messages`, {
        method: 'POST',
        headers: roomHeaders(room, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text: content, drawing, photo, name: me.name, clientId: pictoGuestId() }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        return toast(error?.error || '전송 실패');
      }
      const data = await response.json().catch(() => null);
      if (currentRoom === room) {
        clearCanvas({ resetHistory: true });
        text.value = '';
        attach(null);
      }
      sfx.pcChime();
      onMessageSent?.({ roomId: room.id, roomName: room.name, secret: !!room.secret, message: data?.message || null });
      if (currentRoom?.id === room.id) refresh({ force: true, bottom: true });
    } catch {
      toast('전송 실패');
    } finally {
      sending = false;
      syncComposer();
    }
  }

  send.addEventListener('click', sendMessage);
  text.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    sendMessage();
  });

  syncIdentity();
  syncComposer();

  return {
    setUser(user) {
      account = user || null;
      syncIdentity();
      syncComposer();
    },
    open() {
      showLobby();
    },
    close() {
      dsiCamera.close();
      resetPhotos();
      stopPolling();
      roomsRequest?.abort();
      roomsRequest = null;
      stroke = null;
      canvasRevision++;
    },
    myName() {
      return identity().name;
    },
    // Jump straight to a room (e.g. from an assistant notification). Secret rooms not yet
    // unlocked in this browser session open the PIN prompt instead.
    async openRoomById(roomId) {
      if (!roomId) return showLobby();
      if (currentRoom?.id === roomId) {
        dsiCamera.close();
        lobby.hidden = true;
        roomView.hidden = false;
        closePin();
        if (!pollTimer) pollTimer = setInterval(() => refresh(), 4000);
        return refresh({ force: true, bottom: true });
      }
      const rooms = await showLobby();
      const room = rooms?.find(r => r.id === roomId);
      // Bail if the window was closed or the user already picked a room meanwhile.
      if (!room || root.hidden || currentRoom) return;
      if (room.secret && !room.unlocked) openPin({ kind: 'unlock', room });
      else enterRoom(room);
    },
    currentRoomId() {
      return currentRoom?.id || null;
    },
  };
}
