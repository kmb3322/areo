import { sfx } from './sfx.js';

const HOME = 'about:home';
const HOME_TITLE = '시작 페이지';
const BROWSER = 'Microsoft Internet Explorer';
const MAX_TABS = 8;
const API = 'api/browser/tabs';
const LINKS = [
  ['Google', 'https://www.google.com/'],
  ['네이버', 'https://m.naver.com/'],
  ['YouTube', 'https://www.youtube.com/'],
  ['Frutiger Aero', 'https://en.wikipedia.org/wiki/Frutiger_Aero'],
  ['Frutiger Aero Archive', 'https://frutigeraeroarchive.org/'],
  ['GitHub', 'https://github.com/'],
];
const SPECIAL_KEYS = new Set([
  'Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown', 'Delete', 'Insert', 'Shift', 'Control', 'Alt', 'Meta',
]);
const mouseButtons = ['left', 'middle', 'right'];

async function request(path = '', method = 'GET', body) {
  const response = await fetch(API + path, {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function keyInput(event, type) {
  const { key, code, ctrlKey, shiftKey, altKey, metaKey } = event;
  return { type, key, code, ctrlKey, shiftKey, altKey, metaKey };
}

function resolveAddress(input) {
  const trimmed = String(input ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === HOME) return HOME;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch {}
  }
  if (!/\s/.test(trimmed) && !/^[a-z][a-z\d+.-]*:/i.test(trimmed)) {
    try {
      const u = new URL('https://' + trimmed);
      if (u.hostname.includes('.') || u.hostname.startsWith('[')) return u.href;
    } catch {}
  }
  return 'https://www.google.com/search?' + new URLSearchParams({ q: trimmed });
}

export function createIE6({ root }) {
  const $ = id => root.querySelector('#' + id);
  const title = $('ieTitle');
  const back = $('ieBack');
  const forward = $('ieFwd');
  const stop = $('ieStop');
  const reload = $('ieReload');
  const home = $('ieHome');
  const newTabButton = $('ieNewTabBtn');
  const throbber = $('ieThrobber');
  const form = $('ieUrlForm');
  const address = $('ieUrl');
  const go = $('ieGo');
  const external = $('ieExt');
  const links = $('ieLinks');
  const tabStrip = $('ieTabs');
  const newTab = $('ieNewTab');
  const view = $('ieView');
  const screen = $('ieScreen');
  const staticFrame = $('ieFrame');
  const ime = $('ieIme');
  const start = $('ieStart');
  const status = $('ieStatus');
  const progress = $('ieProg');
  const canvas = screen.getContext('2d');

  if (staticFrame) staticFrame.hidden = true;

  const tabs = new Map();
  const heldKeys = new Map();
  let nextLocalId = 1;
  let opened = false;
  let active;
  let source;
  let viewingHome = true;
  let editingAddress = false;
  let connecting = false;
  let resizeTimer;
  let reconnectTimer;
  let pendingFrame;
  let decodingFrame;
  let composing = false;
  let compositionCommit;
  let composeTimer;
  let pendingPaste;
  let lastMove = -Infinity;
  let pointer;
  let touch;
  let lastClick;
  let notice = '';
  const scrollbars = [bindScrollbar($('ieSbV'), true), bindScrollbar($('ieSbH'), false)];

  // True while a tab has no server-side page (still being created) to show.
  function hasNoScreen(tab = active) {
    return !tab || !tab.chromeId;
  }

  function render() {
    const meta = active?.meta;
    const pending = active?.pending;
    const showHome = pending?.home ?? (!meta || meta.url === HOME);
    const isProxy = hasNoScreen(active);
    const loading = !!(pending || meta?.loading);

    if ((showHome || isProxy) && !viewingHome) {
      releaseInput();
      releaseScroll();
      ime.blur();
      clearScreen();
    }
    viewingHome = showHome;
    start.hidden = !showHome;
    screen.hidden = showHome || isProxy;

    renderScrollbars();
    ime.tabIndex = -1;
    back.disabled = !meta?.canGoBack;
    forward.disabled = !meta?.canGoForward;
    stop.disabled = !loading;
    reload.disabled = !meta;
    home.disabled = !meta;
    go.disabled = !meta;
    newTab.disabled = newTabButton.disabled = tabs.size >= MAX_TABS;


    title.textContent = meta?.title ? `${meta.title} - ${BROWSER}` : BROWSER;
    if (!editingAddress && !pending?.address) address.value = meta?.url ?? HOME;
    if (external) external.href = /^https?:\/\//i.test(meta?.url) ? meta.url : 'about:blank';
    throbber.classList.toggle('loading', loading);
    progress.style.width = loading ? '82%' : '0%';
    status.textContent = notice || (loading ? pending?.address || meta?.url || '연결 중…' :
      connecting ? '연결 중…' : '완료');
  }

  function renderTab(tab) {
    const { meta, element, icon, label } = tab;
    const selected = tab === active;
    element.classList.toggle('on', selected);
    element.classList.toggle('loading', !!(meta.loading || tab.pending));
    element.setAttribute('aria-selected', String(selected));
    element.tabIndex = selected ? 0 : -1;
    element.title = meta.title;
    label.textContent = meta.title;
    if (meta.favicon && icon.getAttribute('src') !== meta.favicon) {
      icon.hidden = false;
      icon.src = meta.favicon;
    } else if (!meta.favicon) {
      icon.hidden = true;
      icon.removeAttribute('src');
    }
  }

  function createTabElement(tab) {
    const element = document.createElement('div');
    element.className = 'ie-tab';
    element.setAttribute('role', 'tab');
    element.innerHTML = '<span class="ie-tab-fav"><img alt="" hidden></span>' +
      '<span class="ie-tab-lbl"></span><button type="button" class="ie-tab-x" aria-label="탭 닫기" title="탭 닫기"></button>';
    const icon = element.querySelector('img');
    const label = element.querySelector('.ie-tab-lbl');
    const closeButton = element.querySelector('.ie-tab-x');
    closeButton.addEventListener('click', event => {
      event.stopPropagation();
      sfx.click();
      void deleteTab(tab);
    });
    element.addEventListener('click', () => { sfx.click(); select(tab); });
    element.addEventListener('keydown', event => {
      if (event.target !== element || !['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      const all = [...tabs.values()];
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const next = all[(all.indexOf(tab) + direction + all.length) % all.length];
      select(next);
      next.element.focus();
    });
    icon.addEventListener('error', () => { icon.hidden = true; });
    tab.element = element;
    tab.icon = icon;
    tab.label = label;
    tab.closeButton = closeButton;
    tabStrip.append(element);
  }

  // Every tab is a real Chromium page on the server; its screen streams over a WebSocket.
  function createChromeTab(initialUrl = HOME) {
    const id = 'n-' + nextLocalId++;
    const tab = {
      id,
      mode: 'chromium',
      chromeId: undefined,
      meta: {
        id,
        url: HOME,
        title: HOME_TITLE,
        favicon: '',
        loading: initialUrl !== HOME,
        canGoBack: false,
        canGoForward: false,
        scrollX: 0, scrollY: 0, scrollW: 0, scrollH: 0, clientW: 0, clientH: 0,
      },
      pending: initialUrl !== HOME ? { address: initialUrl, home: false } : undefined,
    };
    createTabElement(tab);
    tabs.set(id, tab);
    renderTab(tab);
    tab.ready = request('', 'POST', { ...(initialUrl !== HOME && { url: initialUrl }), ...viewportSize() })
      .then(meta => {
        if (!tabs.has(tab.id)) {
          void request('/' + meta.id, 'DELETE').catch(() => {});
          return;
        }
        tab.chromeId = meta.id;
        tab.meta = meta;
        tab.pending = undefined;
        renderTab(tab);
        if (tab === active && opened) {
          connect(tab);
          syncViewport();
          render();
        }
      })
      .catch(error => {
        tab.meta.loading = false;
        tab.pending = undefined;
        renderTab(tab);
        if (tab === active) report(error);
      });
    return tab;
  }

  function findTabByChromeId(chromeId) {
    for (const tab of tabs.values()) {
      if (tab.chromeId === chromeId) return tab;
    }
    return undefined;
  }

  function rememberChromeMeta(meta, existingTab) {
    let tab = existingTab || findTabByChromeId(meta.id);
    if (!tab) {
      const id = 'c-' + meta.id;
      tab = {
        id,
        mode: 'chromium',
        chromeId: meta.id,
        meta,
        pending: undefined,
      };
      createTabElement(tab);
      tabs.set(id, tab);
    } else {
      tab.chromeId = meta.id;
      tab.meta = { ...meta };
    }
    renderTab(tab);
    return tab;
  }

  function clearScreen() {
    pendingFrame = undefined;
    canvas.clearRect(0, 0, screen.width, screen.height);
  }

  function disconnect() {
    const ws = source;
    source = undefined;
    ws?.close();
    connecting = false;
    clearTimeout(resizeTimer);
    clearTimeout(reconnectTimer);
    releaseScroll();
    clearScreen();
  }

  function ackFrame(ws) {
    if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ack"}');
  }

  let ieAudioCtx = null;
  let ieAudioNextTime = 0;
  let ieAudioMuted = false;
  function unlockIEAudio() {
    if (!ieAudioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ieAudioCtx = new AC();
    }
    if (ieAudioCtx?.state === 'suspended') ieAudioCtx.resume().catch(() => {});
  }
  function onAudio(buffer) {
    if (ieAudioMuted || viewingHome || !opened || buffer.byteLength <= 3) return;
    unlockIEAudio();
    if (!ieAudioCtx || ieAudioCtx.state !== 'running') return;
    const view = new DataView(buffer);
    const sampleRate = view.getUint16(1, false) || 24000;
    const sampleCount = Math.floor((buffer.byteLength - 3) / 2);
    if (!sampleCount) return;
    const audioBuf = ieAudioCtx.createBuffer(1, sampleCount, sampleRate);
    const ch = audioBuf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      ch[i] = view.getInt16(3 + i * 2, true) / 32768;
    }
    const src = ieAudioCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ieAudioCtx.destination);
    const now = ieAudioCtx.currentTime;
    if (ieAudioNextTime < now || ieAudioNextTime > now + 0.5) ieAudioNextTime = now + 0.04;
    src.start(ieAudioNextTime);
    ieAudioNextTime += audioBuf.duration;
  }

  // Draw only the newest frame; every frame (drawn or skipped) is acknowledged so the
  // server can pace Chromium to what this connection can actually display.
  function onFrame(ws, buffer) {
    if (buffer.byteLength > 0 && new Uint8Array(buffer, 0, 1)[0] === 0x02) return onAudio(buffer);
    if (viewingHome) return ackFrame(ws);
    if (pendingFrame) ackFrame(pendingFrame.ws);
    pendingFrame = { ws, buffer };
    drawFrame();
  }

  function drawFrame() {
    if (decodingFrame || !pendingFrame) return;
    const frame = pendingFrame;
    pendingFrame = undefined;
    decodingFrame = true;
    createImageBitmap(new Blob([new Uint8Array(frame.buffer, 5)], { type: 'image/jpeg' }))
      .then(bmp => {
        if (frame.ws === source && !viewingHome && !hasNoScreen()) {
          canvas.drawImage(bmp, 0, 0, screen.width, screen.height);
        }
        bmp.close?.();
      })
      .catch(() => {})
      .finally(() => {
        decodingFrame = false;
        ackFrame(frame.ws);
        drawFrame();
      });
  }

  function connect(tab) {
    if (source || !tab || !tab.chromeId || !opened) return;
    const url = new URL(API + '/' + tab.chromeId + '/ws', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    source = ws;
    connecting = true;
    ws.onopen = () => {
      if (ws !== source) return;
      connecting = false;
      render();
    };
    ws.onclose = () => {
      if (ws !== source) return;
      source = undefined;
      connecting = true;
      render();
      // Reconnect (network hiccup / server restart) while the tab is still being viewed.
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (active === tab && opened && !source && tabs.has(tab.id)) connect(tab);
      }, 1200);
    };
    ws.onmessage = event => {
      if (ws !== source) return;
      if (typeof event.data !== 'string') return onFrame(ws, event.data);
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const { e, d } = msg;
      if (e === 'meta') {
        rememberChromeMeta(d, tab);
        render();
      } else if (e === 'scroll') {
        Object.assign(tab.meta, d);
        renderScrollbars();
      } else if (e === 'newtab') {
        if (tabs.size < MAX_TABS) select(rememberChromeMeta(d));
      } else if (e === 'closed') {
        source = undefined;
        ws.close();
        forget(tab);
      }
    };
  }

  function select(tab) {
    if (tab !== active) {
      releaseInput();
      ime.blur();
      disconnect();
      const previous = active;
      active = tab;
      editingAddress = false;
      notice = '';
      if (previous) renderTab(previous);
      if (tab) renderTab(tab);
    }
    if (tab?.mode === 'chromium') {
      connect(tab);
      render();
      syncViewport();
    } else {
      render();
    }
  }

  function forget(tab, replace = true) {
    if (!tabs.delete(tab.id)) return;
    const next = tab.element.nextElementSibling || tab.element.previousElementSibling;
    tab.element.remove();
    if (active === tab) {
      select([...tabs.values()].find(item => item.element === next));
    }
    if (replace && opened && !tabs.size) {
      addTab();
    }
    render();
  }

  async function deleteTab(tab) {
    if (tab.closeButton.disabled) return;
    tab.closeButton.disabled = true;
    try {
      if (tab.mode === 'chromium' && tab.chromeId) {
        await request('/' + tab.chromeId, 'DELETE').catch(err => {
          if (err.status !== 404) throw err;
        });
      }
      forget(tab);
    } catch (error) {
      report(error);
    } finally {
      tab.closeButton.disabled = false;
    }
  }

  function addTab(url = HOME) {
    if (tabs.size >= MAX_TABS) return active;
    notice = '';
    const tab = createChromeTab(url);
    if (opened) select(tab);
    return tab;
  }

  function report(error) {
    notice = error?.status ? error.message : (error?.message || '브라우저에 연결할 수 없습니다');
    render();
  }

  async function navigate(body) {
    if (!active && opened) addTab();
    const tab = active;
    if (!tab || !opened) return;
    notice = '';
    editingAddress = false;

    if (!tab.chromeId) {
      await tab.ready;
      if (!tab.chromeId || !tabs.has(tab.id)) return;
    }

    // Chromium compat mode navigation
    const target = body.url?.trim() ?? '';
    const pending = {
      address: body.url !== undefined ? target || HOME : '',
      home: body.url !== undefined ? !target || target.toLowerCase() === HOME : undefined,
    };
    if (pending.address) address.value = pending.address;
    tab.pending = body.action === 'stop' ? undefined : pending;
    renderTab(tab);
    render();
    try {
      const meta = await request('/' + tab.chromeId + '/nav', 'POST', body);
      if (!tabs.has(tab.id) || (tab.pending && tab.pending !== pending)) return;
      if (tab !== active || source?.readyState !== WebSocket.OPEN) rememberChromeMeta(meta, tab);
    } catch (error) {
      if (tab === active && tab.pending === pending) report(error);
    } finally {
      if (tab.pending === pending) tab.pending = undefined;
      renderTab(tab);
      render();
    }
  }

  function viewportSize() {
    return {
      width: Math.min(8192, screen.clientWidth || view.clientWidth || 960),
      height: Math.min(8192, screen.clientHeight || view.clientHeight || 600),
    };
  }

  function syncViewport() {
    if (!opened || !view.clientWidth || !view.clientHeight) return;
    const tab = active;
    if (!tab || tab.mode !== 'chromium' || !tab.chromeId) return;
    const size = viewportSize();
    const { width, height } = size;
    if (screen.width !== width || screen.height !== height) {
      screen.width = width;
      screen.height = height;
    }
    for (const bar of scrollbars) bar.paint();
    const key = width + 'x' + height;
    tab.requestedSize = { key, size };
    clearTimeout(resizeTimer);
    if (tab.size !== key && !tab.resizing) {
      resizeTimer = setTimeout(() => { if (tab.size !== tab.requestedSize?.key && !tab.resizing) void resizeTab(tab); }, 75);
    }
  }

  async function resizeTab(tab) {
    if (!tab.chromeId) return;
    tab.resizing = true;
    try {
      while (opened && active === tab && tab.mode === 'chromium' && tab.chromeId && tab.size !== tab.requestedSize?.key) {
        const { key, size } = tab.requestedSize;
        await request('/' + tab.chromeId + '/resize', 'POST', size);
        tab.size = key;
      }
    } catch (error) {
      tab.requestedSize = undefined;
      if (tab === active && opened) report(error);
    } finally {
      tab.resizing = false;
    }
  }

  // Inputs are fire-and-forget over the open WebSocket; the server applies them in order.
  function sendInput(body, tab = active) {
    if (!tab || !tab.chromeId || tab !== active || source?.readyState !== WebSocket.OPEN) return;
    source.send(JSON.stringify({ t: 'in', input: body }));
  }

  function queueScroll(body) {
    const tab = active;
    if (!tab || !tab.chromeId || viewingHome) return;
    if (body.type === 'wheel' && tab.pendingScroll?.type === 'wheel') {
      body.deltaX += tab.pendingScroll.deltaX;
      body.deltaY += tab.pendingScroll.deltaY;
    }
    tab.pendingScroll = body;
    if (tab.scrollFrame) return;
    tab.scrollFrame = requestAnimationFrame(() => {
      tab.scrollFrame = undefined;
      const next = tab.pendingScroll;
      tab.pendingScroll = undefined;
      if (next && tab === active && opened) sendInput(next, tab);
    });
  }

  function releaseScroll() {
    for (const bar of scrollbars) bar.cancel();
    if (!active) return;
    cancelAnimationFrame(active.scrollFrame);
    active.scrollFrame = undefined;
    active.pendingScroll = undefined;
  }

  function renderScrollbars() {
    for (const bar of scrollbars) bar.render();
  }

  function bindScrollbar(rail, vertical) {
    const track = rail.querySelector('.ie-sb-track');
    const thumb = rail.querySelector('.ie-sb-thumb');
    const [backward, forward] = rail.querySelectorAll('.ie-sb-btn');
    const position = vertical ? 'scrollY' : 'scrollX';
    const extent = vertical ? 'scrollH' : 'scrollW';
    const client = vertical ? 'clientH' : 'clientW';
    const length = vertical ? 'height' : 'width';
    const edge = vertical ? 'top' : 'left';
    const coordinate = vertical ? 'clientY' : 'clientX';
    let gesture;
    let repeat;

    function geometry() {
      const meta = active.meta;
      const trackSize = vertical ? track.clientHeight : track.clientWidth;
      const thumbSize = Math.min(trackSize, Math.max(18, Math.round(trackSize * meta[client] / meta[extent])));
      return { thumbSize, travel: trackSize - thumbSize, max: Math.max(0, meta[extent] - meta[client]) };
    }

    function paint() {
      if (rail.hidden) return;
      const { thumbSize, travel, max } = geometry();
      thumb.style[length] = thumbSize + 'px';
      const progress = max ? Math.min(1, Math.max(0, active.meta[position] / max)) : 0;
      thumb.style[edge] = travel * progress + 'px';
    }

    function render() {
      const meta = active?.meta;
      rail.hidden = viewingHome || hasNoScreen() || !meta || meta[extent] <= meta[client];
      if (rail.hidden) cancel();
      else paint();
    }

    function cancel() {
      clearTimeout(repeat);
      if (!gesture) return;
      const { element, id } = gesture;
      gesture = undefined;
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
    }

    function capture(element, event) {
      if (rail.hidden || gesture || !event.isPrimary || event.button !== 0) return false;
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      gesture = { element, id: event.pointerId };
      return true;
    }

    function setPosition(value) {
      const target = Math.min(geometry().max, Math.max(0, Math.round(value)));
      const meta = active.meta;
      queueScroll({ type: 'scrollTo', x: vertical ? meta.scrollX : target, y: vertical ? target : meta.scrollY });
      return target;
    }

    thumb.addEventListener('pointerdown', event => {
      if (!capture(thumb, event)) return;
      gesture.offset = event[coordinate] - thumb.getBoundingClientRect()[edge];
    });
    thumb.addEventListener('pointermove', event => {
      if (gesture?.element !== thumb || event.pointerId !== gesture.id) return;
      const rect = track.getBoundingClientRect();
      const { travel, max } = geometry();
      if (travel) setPosition((event[coordinate] - rect[edge] - gesture.offset) * max / travel);
    });
    track.addEventListener('pointerdown', event => {
      if (event.target !== track || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      const direction = event[coordinate] < thumb.getBoundingClientRect()[edge] ? -1 : 1;
      setPosition(active.meta[position] + direction * active.meta[client]);
    });

    for (const [button, step] of [[backward, -40], [forward, 40]]) {
      button.addEventListener('pointerdown', event => {
        if (!capture(button, event)) return;
        let target = setPosition(active.meta[position] + step);
        function advance() {
          target = setPosition(target + step);
          repeat = setTimeout(advance, 55);
        }
        repeat = setTimeout(advance, 350);
      });
      button.addEventListener('click', event => {
        if (event.detail === 0 && !rail.hidden) setPosition(active.meta[position] + step);
      });
    }
    rail.addEventListener('lostpointercapture', event => {
      if (gesture?.id === event.pointerId) cancel();
    });
    return { render, paint, cancel };
  }

  function webPoint(event) {
    if (!active || hasNoScreen() || viewingHome) return;
    const rect = screen.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const { width, height } = screen;
    return {
      x: Math.max(0, Math.min(width - 1, (event.clientX - rect.left) * width / rect.width)),
      y: Math.max(0, Math.min(height - 1, (event.clientY - rect.top) * height / rect.height)),
    };
  }

  function releaseInput() {
    if (touch) {
      const { id } = touch;
      touch = undefined;
      if (screen.hasPointerCapture(id)) screen.releasePointerCapture(id);
    }
    if (pointer) {
      const { point, button, count, id } = pointer;
      pointer = undefined;
      sendInput({ type: 'mouseup', ...point, button, clickCount: count });
      if (screen.hasPointerCapture(id)) screen.releasePointerCapture(id);
    }
    lastClick = undefined;
    if (pendingPaste) clearTimeout(pendingPaste.timer);
    pendingPaste = undefined;
    for (const key of heldKeys.values()) {
      sendInput({ ...key, type: 'keyup', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false });
    }
    heldKeys.clear();
    composing = false;
    compositionCommit = undefined;
    ime.value = '';
  }

  // Chromium canvas pointer/wheel/IME handlers
  screen.addEventListener('pointerdown', event => {
    const point = webPoint(event);
    const button = mouseButtons[event.button];
    if (!point || !button || pointer || touch || !event.isPrimary) return;
    if (event.pointerType === 'touch') {
      touch = { id: event.pointerId, point, x: event.clientX, y: event.clientY, scrolling: false };
      if (event.isTrusted) screen.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    ime.focus({ preventScroll: true });
    if (event.isTrusted) screen.setPointerCapture(event.pointerId);
    const count = button === 'left' && lastClick && event.timeStamp - lastClick.time < 500 &&
      Math.hypot(event.clientX - lastClick.x, event.clientY - lastClick.y) <= 5 ? 2 : 1;
    pointer = { point, button, count, id: event.pointerId };
    sendInput({ type: 'mousedown', ...point, button, clickCount: count });
    event.preventDefault();
  });
  screen.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') {
      if (touch?.id !== event.pointerId) return;
      const deltaX = touch.x - event.clientX, deltaY = touch.y - event.clientY;
      if (!touch.scrolling && Math.hypot(deltaX, deltaY) < 6) return;
      touch.x = event.clientX;
      touch.y = event.clientY;
      touch.scrolling = true;
      queueScroll({ type: 'wheel', ...touch.point, deltaX, deltaY });
      return;
    }
    const point = webPoint(event);
    if (!point) return;
    if (pointer?.id === event.pointerId) pointer.point = point;
    if (event.timeStamp - lastMove < 33) return;
    lastMove = event.timeStamp;
    sendInput({ type: 'mousemove', ...point });
  });
  screen.addEventListener('pointerup', event => {
    if (touch?.id === event.pointerId) {
      if (!touch.scrolling) {
        sendInput({ type: 'click', ...touch.point });
        ime.focus({ preventScroll: true });
      }
      touch = undefined;
      return;
    }
    if (pointer?.id !== event.pointerId) return;
    const { button, count, point } = pointer;
    sendInput({ type: 'mouseup', ...(webPoint(event) ?? point), button, clickCount: count });
    lastClick = button === 'left' ? { time: event.timeStamp, x: event.clientX, y: event.clientY, count } : undefined;
    pointer = undefined;
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    screen.addEventListener(type, event => {
      if (pointer?.id === event.pointerId || touch?.id === event.pointerId) releaseInput();
    });
  }
  screen.addEventListener('focus', () => { if (!viewingHome && !hasNoScreen()) ime.focus({ preventScroll: true }); });
  screen.addEventListener('click', () => { if (!viewingHome && !hasNoScreen()) ime.focus({ preventScroll: true }); });
  screen.addEventListener('dblclick', event => {
    event.preventDefault();
    const point = webPoint(event);
    if (point && lastClick?.count !== 2) sendInput({ type: 'dblclick', ...point, button: 'left' });
    lastClick = undefined;
  });
  view.addEventListener('wheel', event => {
    if (hasNoScreen()) return;
    const point = webPoint(event);
    if (!point) return;
    event.preventDefault();
    const { deltaMode, deltaX, deltaY } = event;
    queueScroll({
      type: 'wheel', ...point,
      deltaX: deltaX * (deltaMode === 1 ? 16 : deltaMode === 2 ? screen.width : 1),
      deltaY: deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? screen.height : 1),
    });
  }, { passive: false });
  screen.addEventListener('contextmenu', event => event.preventDefault());

  ime.addEventListener('blur', releaseInput);
  // Hangul input arrives in two shapes:
  //  • Chrome/Windows/Android: composition events. "한" is committed and "ㄱ" starts composing
  //    in the same keystroke, so the textarea must not be touched mid-composition (clearing it
  //    there cancels the new composition and the next jamo arrive one by one: ㄱㅡㄹ).
  //  • iPad/Mac Safari: no composition at all. Each key edits the previous syllable in place:
  //    insertText "ㅎ" → deleteContentBackward + insertText "하" (or insertReplacementText "하").
  //    Those edits are replayed on the page as Backspace + text, and the textarea keeps its text
  //    so Safari can keep editing the current syllable.
  // The buffer is emptied only on keys that end a syllable (Space, Enter, arrows, Backspace…).
  function sendKeyTap(key) {
    const base = { key, code: key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    sendInput({ ...base, type: 'keydown' });
    sendInput({ ...base, type: 'keyup' });
  }
  function resetIme() {
    if (!composing) ime.value = '';
  }
  ime.addEventListener('compositionstart', () => { composing = true; });
  ime.addEventListener('compositionend', event => {
    if (!composing) return;
    composing = false;
    const text = event.data || '';
    if (text && !viewingHome && !hasNoScreen()) sendInput({ type: 'text', text });
    compositionCommit = text;
    clearTimeout(composeTimer);
    composeTimer = setTimeout(() => { compositionCommit = undefined; }, 0);
  });
  ime.addEventListener('input', event => {
    if (composing || event.isComposing) return;
    const live = !viewingHome && !hasNoScreen();
    const kind = event.inputType || 'insertText';
    if (kind === 'insertLineBreak' || kind === 'insertParagraph') {
      if (live) sendKeyTap('Enter');           // Enter the IME turned into a line break
      resetIme();
    } else if (kind === 'deleteContentBackward') {
      if (live) sendKeyTap('Backspace');       // Safari re-composing the previous syllable
    } else if (kind === 'insertReplacementText') {
      const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
      if (live && text) {
        sendKeyTap('Backspace');
        sendInput({ type: 'text', text });
      }
    } else if (kind.startsWith('insert')) {
      // Only the newly inserted text: the buffer may still hold the previous syllables.
      const text = event.data ?? '';
      if (text && live && text !== compositionCommit) sendInput({ type: 'text', text });
    }
    compositionCommit = undefined;
    if (ime.value.length > 200) resetIme();
  });
  ime.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text || viewingHome || hasNoScreen()) return;
    event.preventDefault();
    if (pendingPaste) clearTimeout(pendingPaste.timer);
    pendingPaste = undefined;
    sendInput({ type: 'text', text });
  });
  ime.addEventListener('keydown', event => {
    event.stopPropagation();
    if (viewingHome || hasNoScreen() || composing || event.isComposing || event.keyCode === 229) return;
    const { key, code } = event;
    const shortcut = (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState('AltGraph');
    if (!SPECIAL_KEYS.has(key) && !(shortcut && /^[ -~]$/.test(key))) return;
    const down = keyInput(event, 'keydown');
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'v') {
      if (pendingPaste) clearTimeout(pendingPaste.timer);
      const paste = { code };
      pendingPaste = paste;
      paste.timer = setTimeout(() => {
        pendingPaste = undefined;
        sendInput(down);
        if (paste.up) sendInput(paste.up);
        else heldKeys.set(code, down);
      }, 0);
      return;
    }
    event.preventDefault();
    heldKeys.set(code || key, down);
    sendInput(down);
    // Enter/arrows/Backspace end the syllable; modifiers (Shift for ㅆ/ㅃ…) must not.
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(key)) resetIme();
  });
  ime.addEventListener('keyup', event => {
    event.stopPropagation();
    const code = event.code || event.key;
    if (pendingPaste?.code === code) {
      pendingPaste.up = keyInput(event, 'keyup');
      return;
    }
    if (!heldKeys.delete(code)) return;
    event.preventDefault();
    sendInput(keyInput(event, 'keyup'));
  });

  // Quick links, start page, toolbar, mode button
  for (const [label, url] of LINKS) {
    const link = document.createElement('a');
    link.className = 'ie-link';
    link.href = url;
    link.textContent = label;
    links.append(link);
  }
  for (const container of [start, links]) {
    container.addEventListener('click', event => {
      const link = event.target.closest('a[href]');
      if (!link) return;
      event.preventDefault();
      sfx.click();
      void navigate({ url: link.href });
    });
  }
  start.addEventListener('submit', event => {
    event.preventDefault();
    const query = new FormData(event.target).get('q')?.trim();
    if (query) {
      sfx.click();
      void navigate({ url: 'https://www.google.com/search?' + new URLSearchParams({ q: query }) });
    }
  });
  for (const [button, action] of [[back, 'back'], [forward, 'forward'], [stop, 'stop'], [reload, 'reload']]) {
    button.addEventListener('click', () => { sfx.click(); void navigate({ action }); });
  }
  home.addEventListener('click', () => { sfx.click(); void navigate({ url: HOME }); });
  for (const button of [newTab, newTabButton]) {
    button.addEventListener('click', () => { sfx.click(); addTab(); });
  }
  address.addEventListener('input', () => { editingAddress = true; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    sfx.click();
    void navigate({ url: address.value });
  });

  let lastAuthId = undefined;
  function resetForAuthChange(event) {
    const detail = event?.detail;
    const nextUser = detail && typeof detail === 'object' && 'user' in detail ? detail.user : detail;
    const nextId = nextUser && typeof nextUser === 'object' ? (nextUser.id ?? null) : (nextUser ?? null);
    if (lastAuthId !== undefined && nextId === lastAuthId) return;
    lastAuthId = nextId;
    disconnect();
    releaseInput();
    releaseScroll();
    for (const tab of [...tabs.values()]) {
      tab.element?.remove();
      if (tab.chromeId) void request('/' + tab.chromeId, 'DELETE').catch(() => {});
    }
    tabs.clear();
    active = undefined;
    notice = '';
    editingAddress = false;
    if (opened && nextId) addTab();
    render();
  }
  window.addEventListener('aero-auth-change', resetForAuthChange);

  /* ---------- Classic IE6 Menubar (파일 ~ 도움말) ---------- */
  const menubar = $('ieMenubar');
  const dropdown = $('ieDropdown');
  const FAVS_KEY = 'aero.ie.favs';
  let openMenuKey = '';

  function loadFavs() {
    try {
      const list = JSON.parse(localStorage.getItem(FAVS_KEY) || '[]');
      return Array.isArray(list) ? list.filter(x => x && x.title && x.url) : [];
    } catch { return []; }
  }
  function saveFavs(list) {
    try { localStorage.setItem(FAVS_KEY, JSON.stringify(list.slice(0, 24))); } catch {}
  }

  function closeMenu() {
    openMenuKey = '';
    if (dropdown) dropdown.hidden = true;
    menubar?.querySelectorAll('.ie-menu').forEach(b => b.setAttribute('aria-expanded', 'false'));
  }

  function sendPageShortcut(key) {
    if (!active?.chromeId || viewingHome) return;
    sendInput({ type: 'keydown', key: 'Control', code: 'ControlLeft' });
    sendInput({ type: 'keydown', key, code: 'Key' + key.toUpperCase() });
    sendInput({ type: 'keyup', key, code: 'Key' + key.toUpperCase() });
    sendInput({ type: 'keyup', key: 'Control', code: 'ControlLeft' });
  }

  function buildMenuItems(key) {
    const meta = active?.meta;
    const curUrl = meta?.url || HOME;
    const isWeb = /^https?:\/\//i.test(curUrl);
    const toolbarEl = root.querySelector('.ie-toolbar');
    const linksEl = root.querySelector('.ie-linksbar');
    const statusEl = root.querySelector('.ie-status');

    if (key === 'file') {
      return [
        { label: '새 탭(T)', shortcut: 'Ctrl+T', disabled: tabs.size >= MAX_TABS, run: () => addTab() },
        { label: '열기(O)...', shortcut: 'Ctrl+L', run: () => { address.focus(); address.select(); } },
        { label: '현재 탭 닫기(C)', disabled: !active, run: () => active && void deleteTab(active) },
        { sep: true },
        {
          label: '현재 화면 저장(S)...', disabled: !isWeb || screen.hidden,
          run: () => {
            try {
              const a = document.createElement('a');
              a.href = screen.toDataURL('image/png');
              a.download = (meta?.title || 'ie-page').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) + '.png';
              a.click();
              notice = '현재 화면을 PNG로 저장했습니다';
              render();
            } catch {}
          },
        },
        { sep: true },
        { label: '닫기(X)', run: () => root.querySelector('.cb-close')?.click() },
      ];
    }
    if (key === 'edit') {
      return [
        {
          label: '주소 복사(U)', disabled: !curUrl,
          run: () => {
            navigator.clipboard?.writeText(curUrl).catch(() => {});
            notice = '주소를 클립보드에 복사했습니다';
            render();
          },
        },
        { sep: true },
        { label: '잘라내기(T)', shortcut: 'Ctrl+X', disabled: !isWeb, run: () => sendPageShortcut('x') },
        { label: '복사(C)', shortcut: 'Ctrl+C', disabled: !isWeb, run: () => sendPageShortcut('c') },
        { label: '붙여넣기(P)', shortcut: 'Ctrl+V', disabled: !isWeb, run: () => sendPageShortcut('v') },
        { sep: true },
        { label: '모두 선택(A)', shortcut: 'Ctrl+A', disabled: !isWeb, run: () => sendPageShortcut('a') },
      ];
    }
    if (key === 'view') {
      return [
        { label: '표준 단추 도구 모음', checked: !toolbarEl?.hidden, run: () => { if (toolbarEl) toolbarEl.hidden = !toolbarEl.hidden; syncViewport(); } },
        { label: '연결 표시줄', checked: !linksEl?.hidden, run: () => { if (linksEl) linksEl.hidden = !linksEl.hidden; syncViewport(); } },
        { label: '상태 표시줄', checked: !statusEl?.hidden, run: () => { if (statusEl) statusEl.hidden = !statusEl.hidden; syncViewport(); } },
        { sep: true },
        { label: '중지(P)', shortcut: 'Esc', disabled: !meta?.loading, run: () => void navigate({ action: 'stop' }) },
        { label: '새로 고침(R)', shortcut: 'F5', disabled: !meta, run: () => void navigate({ action: 'reload' }) },
        { sep: true },
        { label: '창 최대화 / 복원', shortcut: 'F11', checked: root.classList.contains('maximized'), run: () => root.querySelector('.cb-max')?.click() },
      ];
    }
    if (key === 'fav') {
      const favs = loadFavs();
      const exists = isWeb && favs.some(f => f.url === curUrl);
      const items = [
        {
          label: exists ? '즐겨찾기에서 제거' : '즐겨찾기에 추가(A)...',
          disabled: !isWeb,
          run: () => {
            const next = exists
              ? favs.filter(f => f.url !== curUrl)
              : [{ title: (meta?.title || curUrl).slice(0, 32), url: curUrl }, ...favs];
            saveFavs(next);
            notice = exists ? '즐겨찾기에서 제거했습니다' : '즐겨찾기에 추가했습니다';
            render();
          },
        },
        { sep: true },
        ...favs.map(f => ({ label: `★ ${f.title}`, run: () => void navigate({ url: f.url }) })),
        ...(favs.length ? [{ sep: true }] : []),
        ...LINKS.map(([label, url]) => ({ label, run: () => void navigate({ url }) })),
      ];
      return items;
    }
    if (key === 'tools') {
      return [
        { label: '홈 페이지로 이동(H)', run: () => void navigate({ url: HOME }) },
        { label: '브라우저 소리 켜기', checked: !ieAudioMuted, run: () => { ieAudioMuted = !ieAudioMuted; notice = ieAudioMuted ? '브라우저 음소거됨' : '브라우저 소리 켜짐'; render(); } },
        { sep: true },
        {
          label: '다른 탭 모두 닫기', disabled: tabs.size <= 1,
          run: () => {
            for (const t of [...tabs.values()]) if (t !== active) void deleteTab(t);
          },
        },
        {
          label: '모든 탭 초기화',
          run: async () => {
            for (const t of [...tabs.values()]) await deleteTab(t);
            if (!tabs.size) addTab();
          },
        },
      ];
    }
    // help
    return [
      {
        label: '단축키 안내',
        run: () => {
          notice = 'Alt+←/→ 뒤로·앞으로 · F5 새로고침 · Ctrl+L 주소창 · Esc 중지';
          render();
        },
      },
      { sep: true },
      {
        label: 'Internet Explorer 정보(A)',
        run: () => {
          notice = 'Microsoft Internet Explorer 6 · Aero Chromium 원격 엔진 (최대 8탭)';
          render();
        },
      },
    ];
  }

  function openMenu(btn) {
    if (!dropdown || !btn) return;
    const key = btn.dataset.menu;
    openMenuKey = key;
    menubar.querySelectorAll('.ie-menu').forEach(b => b.setAttribute('aria-expanded', String(b === btn)));
    dropdown.replaceChildren();
    for (const item of buildMenuItems(key)) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'ie-dd-sep';
        dropdown.append(sep);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ie-dd-item';
      b.setAttribute('role', 'menuitem');
      if (item.disabled) b.disabled = true;
      const chk = document.createElement('span');
      chk.className = 'ie-dd-chk';
      chk.textContent = item.checked ? '✓' : '';
      const lbl = document.createElement('span');
      lbl.className = 'ie-dd-lbl';
      lbl.textContent = item.label;
      b.append(chk, lbl);
      if (item.shortcut) {
        const k = document.createElement('span');
        k.className = 'ie-dd-key';
        k.textContent = item.shortcut;
        b.append(k);
      }
      b.addEventListener('click', () => {
        sfx.click();
        closeMenu();
        item.run();
      });
      dropdown.append(b);
    }
    const rowRect = menubar.parentElement.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    dropdown.hidden = false;
    const maxLeft = Math.max(0, rowRect.width - dropdown.offsetWidth - 4);
    dropdown.style.left = Math.min(Math.max(0, btnRect.left - rowRect.left), maxLeft) + 'px';
  }

  if (menubar && dropdown) {
    menubar.addEventListener('click', e => {
      const btn = e.target.closest('.ie-menu[data-menu]');
      if (!btn) return;
      e.stopPropagation();
      sfx.tick();
      if (openMenuKey === btn.dataset.menu) closeMenu();
      else openMenu(btn);
    });
    menubar.addEventListener('pointerover', e => {
      if (!openMenuKey) return;
      const btn = e.target.closest('.ie-menu[data-menu]');
      if (btn && btn.dataset.menu !== openMenuKey) openMenu(btn);
    });
    document.addEventListener('pointerdown', e => {
      if (openMenuKey && !dropdown.contains(e.target) && !menubar.contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', e => {
      if (openMenuKey && e.key === 'Escape') closeMenu();
    });
  }

  root.addEventListener('pointerdown', unlockIEAudio, { passive: true });
  root.addEventListener('keydown', unlockIEAudio, { passive: true });

  const observer = new ResizeObserver(syncViewport);
  render();
  return {
    async open(url) {
      if (!opened) {
        opened = true;
        observer.observe(view);
        observer.observe(screen);
        if (!tabs.size) {
          const existing = await request('', 'GET').catch(() => []);
          if (opened && !tabs.size && Array.isArray(existing) && existing.length) {
            let lastTab;
            for (const meta of existing) lastTab = rememberChromeMeta(meta);
            if (lastTab) select(lastTab);
          } else if (opened && !tabs.size) {
            addTab();
          }
        } else {
          select(active ?? tabs.values().next().value);
        }
      }
      if (opened && typeof url === 'string') await navigate({ url });
    },
    close() {
      opened = false;
      observer.disconnect();
      releaseInput();
      ime.blur();
      disconnect();
    },
  };
}
