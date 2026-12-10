const path = require('path');
const fs = require('fs');
const HOME = 'about:home';
// A committed document keeps Home in Chromium's history after the first navigation.
const HOME_DOCUMENT = 'data:text/html,%3Ctitle%3EIE6%20Home%3C%2Ftitle%3E';
const HOME_TITLE = '시작 페이지';
const MAX_TABS = 8;
const API = '/api/browser/tabs';
const MOUSE_BUTTONS = ['left', 'middle', 'right'];
const MODIFIERS = { Alt: 'altKey', Control: 'ctrlKey', Meta: 'metaKey', Shift: 'shiftKey' };
const tabs = new Map();
const pages = new WeakMap();
const browserPromises = new Map();
const closingByAccount = new Map();
let nextId = 1;
let shutdownPromise;
// Chromium is memory-hungry:
//  • Put unviewed tabs (0 WebSocket listeners) to sleep after TAB_SLEEP_MS (default 10m),
//    closing the underlying Chromium page while preserving tab metadata & last screenshot.
//  • Close an account's Chromium completely after IDLE_CLOSE_MS (default 30m) with 0 listeners,
//    keeping sleeping tabs intact so they wake seamlessly when the user returns.
const TAB_SLEEP_MS = Math.max(60_000, Number(process.env.AERO_TAB_SLEEP_MS) || 10 * 60_000);
const IDLE_CLOSE_MS = Math.max(60_000, Number(process.env.AERO_BROWSER_IDLE_MS) || 30 * 60_000);
const idleTimers = new Map();
const intentionalCloses = new WeakSet();

function cancelIdleClose(acct) {
  clearTimeout(idleTimers.get(acct));
  idleTimers.delete(acct);
}

function accountListenerCount(acct) {
  let count = 0;
  for (const tab of tabs.values()) {
    if (!tab.closed && tab.accountId === acct) count += tab.listeners.size;
  }
  return count;
}

function scheduleIdleClose(acct) {
  if (shutdownPromise || accountListenerCount(acct) > 0) return;
  cancelIdleClose(acct);
  const timer = setTimeout(async () => {
    idleTimers.delete(acct);
    if (accountListenerCount(acct) > 0 || shutdownPromise) return;
    // Sleep all awake tabs for this account first so their metadata & URLs survive Chromium shutdown.
    const acctTabs = [...tabs.values()].filter(t => !t.closed && t.accountId === acct && !t.sleeping);
    await Promise.allSettled(acctTabs.map(t => sleepTab(t)));
    if (accountListenerCount(acct) > 0 || shutdownPromise) return;
    const promise = browserPromises.get(acct);
    if (!promise) return;
    browserPromises.delete(acct);
    const instance = await promise.catch(() => null);
    if (instance?.context) intentionalCloses.add(instance.context);
    // Closing the persistent context flushes cookies to disk and ends that profile's Chromium.
    await closeContext(acct, instance?.context);
  }, IDLE_CLOSE_MS);
  timer.unref?.();
  idleTimers.set(acct, timer);
}

function cancelTabSleep(tab) {
  clearTimeout(tab.sleepTimer);
  tab.sleepTimer = undefined;
}

function scheduleTabSleep(tab) {
  if (tab.closed || tab.sleeping || tab.listeners.size > 0 || shutdownPromise) return;
  cancelTabSleep(tab);
  tab.sleepTimer = setTimeout(() => {
    tab.sleepTimer = undefined;
    void sleepTab(tab);
  }, TAB_SLEEP_MS);
  tab.sleepTimer.unref?.();
}

async function sleepTab(tab) {
  if (tab.closed || tab.sleeping || tab.listeners.size > 0 || !tab.page) return;
  cancelTabSleep(tab);
  if (tab.sleepTask) return tab.sleepTask;
  tab.sleepTask = (async () => {
    if (tab.closed || tab.sleeping || tab.listeners.size > 0 || !tab.page) return;
    const page = tab.page;
    const session = tab.session;
    tab.sleepUrl = tab.meta.url || HOME;
    tab.sleepViewport = page.viewportSize?.() || {
      width: tab.meta.clientW || 960,
      height: tab.meta.clientH || 600,
    };
    tab.sleeping = true;
    tab.page = null;
    tab.session = null;
    tab.casting = false;
    tab.pendingAck = undefined;
    clearTimeout(tab.metaTimer);
    tab.metaTimer = undefined;
    try {
      await tab.castTask;
    } catch {}
    await session?.detach().catch(() => {});
    await page.close().catch(() => {});
    if (!shutdownPromise && accountListenerCount(tab.accountId) === 0) {
      scheduleIdleClose(tab.accountId);
    }
  })().finally(() => {
    tab.sleepTask = undefined;
  });
  return tab.sleepTask;
}

async function wakeTab(tab) {
  if (tab.closed) throw httpError(404, '탭을 찾을 수 없습니다');
  cancelTabSleep(tab);
  cancelIdleClose(tab.accountId);
  if (tab.sleepTask) await tab.sleepTask;
  if (!tab.sleeping && tab.page) return;
  if (tab.wakeTask) return tab.wakeTask;
  tab.wakeTask = (async () => {
    if (tab.closed || (!tab.sleeping && tab.page)) return;
    const targetUrl = tab.sleepUrl || tab.meta.url || HOME;
    const size = tab.sleepViewport || {
      width: tab.meta.clientW || 960,
      height: tab.meta.clientH || 600,
    };
    const { context } = await getBrowser(tab.accountId);
    if (tab.closed) return;
    const page = await context.newPage();
    if (tab.closed) {
      await page.close().catch(() => {});
      return;
    }
    tab.sleeping = false;
    await attachPage(tab, page);
    await page.setViewportSize(size);
    const dest = targetUrl === HOME ? HOME_DOCUMENT : targetUrl;
    await page.goto(dest, { waitUntil: 'commit', timeout: 20000 }).catch(() => {});
    await refreshMeta(tab).catch(() => {});
    if (tab.listeners.size > 0) syncScreencast(tab);
  })().finally(() => {
    tab.wakeTask = undefined;
  });
  return tab.wakeTask;
}

function safeAccountId(id) {
  return String(id || 'guest').replace(/[^a-z0-9_-]/gi, '_').slice(0, 48) || 'guest';
}

function accountTabCount(acct) {
  let count = closingByAccount.get(acct) || 0;
  for (const tab of tabs.values()) {
    if (tab.accountId === acct) count++;
  }
  return count;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function isWebUrl(url) {
  return url.protocol === 'https:' || url.protocol === 'http:';
}

function destination(input, allowSearch) {
  if (input === undefined) return HOME;
  if (typeof input !== 'string') throw httpError(400, '잘못된 주소');
  const address = input.trim();
  if (!address || address.toLowerCase() === HOME) return HOME;
  if (/^https?:/i.test(address)) {
    const url = URL.parse(address);
    if (url && isWebUrl(url) && !url.username && !url.password) return url.href;
    throw httpError(400, '잘못된 주소');
  }
  if (!allowSearch) return HOME;
  if (!/\s/.test(address)) {
    const url = URL.parse('https://' + address);
    if (url && !url.username && !url.password &&
        (url.hostname.includes('.') || url.hostname.startsWith('[') || url.hostname === 'localhost')) {
      return url.href;
    }
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(address)) throw httpError(400, '잘못된 주소');
  return 'https://www.google.com/search?' + new URLSearchParams({ q: address });
}

function viewport({ width, height }) {
  const clamp = (value, min, max, fallback) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
  return {
    width: clamp(width, 1, 8192, 960),
    height: clamp(height, 1, 8192, 600),
  };
}

function emptyScroll({ width = 0, height = 0 } = {}) {
  return { scrollX: 0, scrollY: 0, scrollW: width, scrollH: height, clientW: width, clientH: height };
}

const BLOCKED_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'google-analytics.com', 'googletagmanager.com',
  'googleadservices.com', 'adservice.google.com', 'adnxs.com', 'criteo.com', 'taboola.com',
  'outbrain.com', 'veta.naver.com', 'wcs.naver.net', 'adcr.naver.com', 't1.daumcdn.net',
];
// Playwright request routing disables Chromium's HTTP cache, so ads are blocked at DNS level.
const HOST_RESOLVER_RULES = BLOCKED_HOSTS.flatMap(host => [
  `MAP ${host} ~NOTFOUND`, `MAP *.${host} ~NOTFOUND`,
]).join(',');

// Each profile gets its own Chromium with a persistent profile folder (data/ie-chromium/<id>):
// cookies, sign-ins, IndexedDB and the HTTP cache survive idle shutdowns and server restarts.
// Profiles never share a folder, so one profile cannot see another's logins.
const USER_DATA_DIR = path.join(__dirname, 'data', 'ie-chromium');
const LAUNCH_ARGS = [
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-sync',
  '--metrics-recording-only',
  '--disable-default-apps',
  '--no-first-run',
  '--disable-component-update',
  '--disable-features=Translate,BackForwardCache,OptimizationHints,MediaRouter,SitePerProcess,IsolateOrigins',
  // Collapse cross-origin iframes and cap renderer count so 4 tabs don't spawn 16+ renderers.
  '--disable-site-isolation-trials',
  '--process-per-site',
  '--renderer-process-limit=4',
  // Bound V8 heap & caches per renderer to keep memory predictable on 2-core / 11GB hosts.
  '--js-flags=--max-old-space-size=256',
  '--disk-cache-size=67108864',
  '--media-cache-size=16777216',
  '--disable-gpu-shader-disk-cache',
  // Headless pages count as hidden; keep the viewed tab painting and running timers at full speed.
  // (Unviewed tabs are explicitly put to sleep by TAB_SLEEP_MS.)
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-dev-shm-usage',
  `--host-resolver-rules=${HOST_RESOLVER_RULES}`,
];

// Chromium drops cookies without an expiry ("session cookies") when it closes, and some sites
// keep their sign-in in one. With "continue where you left off" (restore_on_startup = 1)
// Chromium keeps them itself; the restored tabs are closed right after launch (see below).
function keepSessionCookies(userDataDir) {
  const file = path.join(userDataDir, 'Default', 'Preferences');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    let prefs = {};
    try { prefs = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    if (prefs.session?.restore_on_startup === 1) return;
    prefs.session = { ...(prefs.session || {}), restore_on_startup: 1 };
    fs.writeFileSync(file, JSON.stringify(prefs));
  } catch {}
}
// Keep only login state (Cookies, Local Storage, IndexedDB, Preferences, Login Data)
// and prune bulky HTTP/Code/GPU/ServiceWorker/Crashpad caches on launch and shutdown.
const PRUNABLE_PROFILE_PATHS = [
  'Default/Cache',
  'Default/Code Cache',
  'Default/GPUCache',
  'Default/DawnGraphiteCache',
  'Default/DawnWebGPUCache',
  'Default/blob_storage',
  'Default/Service Worker/CacheStorage',
  'Default/Service Worker/ScriptCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'ShaderCache',
  'Crashpad',
  'BrowserMetrics',
  'component_crx_cache',
  'Safe Browsing',
];

async function pruneProfileCaches(userDataDir) {
  if (!userDataDir) return;
  await Promise.allSettled(
    PRUNABLE_PROFILE_PATHS.map(rel =>
      fs.promises.rm(path.join(userDataDir, rel), { recursive: true, force: true }).catch(() => {})
    )
  );
}

async function closeContext(acct, context) {
  await context?.close().catch(() => {});
  const userDataDir = path.join(USER_DATA_DIR, safeAccountId(acct));
  await pruneProfileCaches(userDataDir);
}

// Look like an ordinary desktop Chromium instead of an automation tool, so sites such as
// Instagram/Google stop answering every sign-in with a CAPTCHA:
//  • channel 'chromium' = the full browser in new headless mode (the default headless shell
//    reports "HeadlessChrome", navigator.webdriver = true and no plugins),
//  • no AutomationControlled flag, and a User-Agent without "Headless" (set at launch so
//    popups and new tabs get it before their first request).
function chromiumUserAgent() {
  try {
    const file = path.join(__dirname, 'node_modules', 'playwright-core', 'browsers.json');
    const version = JSON.parse(fs.readFileSync(file, 'utf8')).browsers.find(b => b.name === 'chromium')?.browserVersion;
    const major = String(version || '').split('.')[0];
    if (major) return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  } catch {}
  return '';
}
const USER_AGENT = chromiumUserAgent();
const ACCEPT_LANGUAGE = 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7';

async function openBrowser(accountId = 'guest') {
  const safeAcct = safeAccountId(accountId);
  const userDataDir = path.join(USER_DATA_DIR, safeAcct);
  fs.mkdirSync(userDataDir, { recursive: true, mode: 0o700 });
  await pruneProfileCaches(userDataDir);
  keepSessionCookies(userDataDir);
  const playwright = require('playwright');
  const context = await playwright.chromium.launchPersistentContext(userDataDir, {
    headless: true, channel: 'chromium', handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
    ignoreDefaultArgs: ['--mute-audio'],
    locale: 'ko-KR', deviceScaleFactor: 1, extraHTTPHeaders: { 'Accept-Language': ACCEPT_LANGUAGE },
    args: [
      ...LAUNCH_ARGS,
      '--autoplay-policy=no-user-gesture-required',
      '--disable-blink-features=AutomationControlled',
      ...(USER_AGENT ? [`--user-agent=${USER_AGENT}`] : []),
    ],
  });
  const browser = context.browser();
  try {
    // Finish closing the startup tab before Playwright installs bindings in open pages.
    await Promise.all(context.pages().map(page => page.close()));
    await context.exposeBinding('__aeroIERefreshMetadata', ({ page, frame }) => {
      const tab = pages.get(page);
      if (tab && frame === page.mainFrame()) scheduleMeta(tab);
    });
    await context.exposeBinding('__aeroIERefreshScroll', ({ page, frame }, metrics) => {
      const tab = pages.get(page);
      if (!tab || frame !== page.mainFrame()) return;
      if (metrics && typeof metrics.scrollY === 'number') publishScroll(tab, metrics);
      else return refreshScroll(tab);
    });
    await context.exposeBinding('__aeroIEAudio', ({ page }, b64, sampleRate) => {
      const tab = pages.get(page);
      if (!tab || tab.closed || !tab.listeners.size || typeof b64 !== 'string') return;
      const pcm = Buffer.from(b64, 'base64');
      if (!pcm.length || pcm.length > 65536) return;
      const sr = Math.max(8000, Math.min(48000, Math.round(Number(sampleRate) || 24000)));
      const packet = Buffer.allocUnsafe(3 + pcm.length);
      packet[0] = 0x02;
      packet.writeUInt16BE(sr, 1);
      pcm.copy(packet, 3);
      for (const ws of tab.listeners) {
        if (ws.readyState === 1 && ws.bufferedAmount < 256 * 1024) ws.send(packet);
      }
    });
    await context.addInitScript(() => {
      function hideScrollbars() {
        const style = document.createElement('style');
        style.textContent = '* { scrollbar-width: none !important; } *::-webkit-scrollbar { display: none !important; }';
        document.documentElement.append(style);
      }
      if (document.documentElement) hideScrollbars();
      else {
        const observer = new MutationObserver(() => {
          if (!document.documentElement) return;
          observer.disconnect();
          hideScrollbars();
        });
        observer.observe(document, { childList: true });
      }
      // Stream HTML5 <audio>/<video> sound to the client IE window over WebSocket.
      try {
        const tapped = new WeakSet();
        let tapCtx = null, tapProc = null, tapGain = null;
        function ensureTap() {
          if (tapCtx) {
            if (tapCtx.state === 'suspended') tapCtx.resume().catch(() => {});
            return tapCtx;
          }
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          tapCtx = new AC({ sampleRate: 24000 });
          tapProc = tapCtx.createScriptProcessor(4096, 1, 1);
          tapGain = tapCtx.createGain();
          tapGain.gain.value = 0;
          tapProc.onaudioprocess = ev => {
            const input = ev.inputBuffer.getChannelData(0);
            let peak = 0;
            for (let i = 0; i < input.length; i++) {
              const a = Math.abs(input[i]);
              if (a > peak) peak = a;
            }
            if (peak < 0.0008) return;
            const out = new Int16Array(input.length);
            for (let i = 0; i < input.length; i++) {
              const s = Math.max(-1, Math.min(1, input[i]));
              out[i] = s < 0 ? (s * 32768) | 0 : (s * 32767) | 0;
            }
            const bytes = new Uint8Array(out.buffer);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            window.__aeroIEAudio?.(btoa(bin), tapCtx.sampleRate).catch(() => {});
          };
          tapProc.connect(tapGain);
          tapGain.connect(tapCtx.destination);
          return tapCtx;
        }
        function tapElement(el) {
          if (!el || tapped.has(el)) return;
          const c = ensureTap();
          if (!c) return;
          try {
            const src = c.createMediaElementSource(el);
            src.connect(tapProc);
            tapped.add(el);
          } catch {}
        }
        const origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (...args) {
          tapElement(this);
          return origPlay.apply(this, args);
        };
        document.addEventListener('play', e => {
          if (e.target instanceof HTMLMediaElement) tapElement(e.target);
        }, true);
      } catch {}
      if (window !== window.top) return;

      let scheduled = false;
      function readMetrics() {
        const doc = document.scrollingElement || document.documentElement;
        return {
          scrollX: window.scrollX, scrollY: window.scrollY,
          scrollW: doc?.scrollWidth ?? innerWidth, scrollH: doc?.scrollHeight ?? innerHeight,
          clientW: doc?.clientWidth || innerWidth, clientH: doc?.clientHeight || innerHeight,
        };
      }
      function scheduleScroll() {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
          scheduled = false;
          window.__aeroIERefreshScroll(readMetrics()).catch(() => {});
        });
      }
      window.addEventListener('scroll', scheduleScroll, { passive: true });
      window.addEventListener('resize', scheduleScroll);
      window.addEventListener('load', scheduleScroll, true);
      document.addEventListener('DOMContentLoaded', () => {
        const layout = new ResizeObserver(scheduleScroll);
        layout.observe(document.documentElement);
        if (document.body) layout.observe(document.body);
        if (!document.head) return;
        const observer = new MutationObserver(() => window.__aeroIERefreshMetadata().catch(() => {}));
        observer.observe(document.head, {
          childList: true, subtree: true, characterData: true,
          attributes: true, attributeFilter: ['href', 'rel'],
        });
      }, { once: true });
    });
    context.once('close', () => {
      browserPromises.delete(safeAcct);
      if (intentionalCloses.has(context)) return;
      for (const tab of tabs.values()) {
        if (tab.accountId === safeAcct && !tab.sleeping) forgetTab(tab);
      }
    });
    return { browser, context };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

function getBrowser(accountId = 'guest') {
  if (shutdownPromise) throw httpError(503, '브라우저가 종료 중입니다');
  const safeAcct = safeAccountId(accountId);
  cancelIdleClose(safeAcct);
  let promise = browserPromises.get(safeAcct);
  if (!promise) {
    promise = openBrowser(safeAcct).catch(error => {
      browserPromises.delete(safeAcct);
      throw error;
    });
    browserPromises.set(safeAcct, promise);
  }
  return promise;
}

function closeBrowser() {
  shutdownPromise ??= (async () => {
    const entries = [...browserPromises.entries()];
    browserPromises.clear();
    const instances = await Promise.all(entries.map(([acct, p]) => p.then(i => ({ acct, ...i }), () => null)));
    await Promise.allSettled([...tabs.values()].map(closeTab));
    await Promise.allSettled(instances.map(i => i?.context?.close().catch(() => {})));
  })();
  return shutdownPromise;
}

function packet(event, data) {
  return JSON.stringify({ e: event, d: data });
}

function broadcast(tab, event, data) {
  if (!tab.listeners.size) return;
  const message = packet(event, data);
  for (const ws of tab.listeners) {
    if (ws.readyState === 1) ws.send(message);
  }
}

// Screen frames travel as binary WebSocket messages: [1][width u16][height u16][JPEG bytes].
// Flow control: Chromium only gets its ack (and so only produces the next frame) once every
// viewer has fewer than FRAME_WINDOW frames in flight. The frame rate adapts to the link
// instead of queueing stale frames in proxies, so the picture never lags behind.
const FRAME_WINDOW = 2;

function canAckFrame(tab) {
  for (const ws of tab.listeners) if (ws.inflight >= FRAME_WINDOW) return false;
  return true;
}

function ackFrame(tab) {
  const sessionId = tab.pendingAck;
  if (sessionId === undefined || tab.closed) return;
  tab.pendingAck = undefined;
  void tab.session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
}

function sendFrame(ws, frame) {
  if (ws.readyState !== 1) return;
  ws.inflight++;
  ws.send(frame, { binary: true });
}

function onClientAck(tab, ws) {
  ws.inflight = Math.max(0, ws.inflight - 1);
  if (canAckFrame(tab)) ackFrame(tab);
}

function updateMeta(tab, changes) {
  if (tab.closed || !Object.keys(changes).some(key => tab.meta[key] !== changes[key])) return;
  Object.assign(tab.meta, changes);
  broadcast(tab, 'meta', tab.meta);
}

function publishScroll(tab, metrics) {
  if (tab.closed || !Object.keys(metrics).some(key => tab.meta[key] !== metrics[key])) return;
  Object.assign(tab.meta, metrics);
  broadcast(tab, 'scroll', metrics);
}

async function refreshScroll(tab) {
  if (tab.closed || tab.sleeping || !tab.page) return;
  const revision = ++tab.scrollRevision;
  const url = tab.page.url();
  const metrics = await tab.page.evaluate(() => {
    const doc = document.scrollingElement || document.documentElement;
    return {
      scrollX: window.scrollX, scrollY: window.scrollY,
      scrollW: doc?.scrollWidth ?? innerWidth, scrollH: doc?.scrollHeight ?? innerHeight,
      clientW: doc?.clientWidth || innerWidth, clientH: doc?.clientHeight || innerHeight,
    };
  }).catch(() => null);
  if (!metrics || revision < tab.appliedScrollRevision || url !== tab.page.url()) return;
  tab.appliedScrollRevision = revision;
  publishScroll(tab, metrics);
}

function pageIdentity(url) {
  if (url === HOME_DOCUMENT) return { url: HOME, title: HOME_TITLE, favicon: '' };
  const host = URL.parse(url)?.hostname;
  return {
    url,
    title: host || url || '새 탭',
    favicon: host ? 'https://www.google.com/s2/favicons?sz=32&domain=' + encodeURIComponent(host) : '',
  };
}

function scheduleMeta(tab) {
  if (tab.closed || tab.metaTimer) return;
  tab.metaTimer = setTimeout(() => {
    tab.metaTimer = undefined;
    void refreshMeta(tab);
  }, 30);
}

async function refreshMeta(tab) {
  if (!tab.session || tab.closed || tab.sleeping || !tab.page) return;
  const revision = ++tab.metaRevision;
  const observedUrl = tab.page.url();
  const [history, details] = await Promise.all([
    tab.session.send('Page.getNavigationHistory').catch(() => null),
    observedUrl === HOME_DOCUMENT ? null : tab.page.evaluate(() => ({
      title: document.title,
      favicon: document.querySelector('link[rel~="icon"], link[rel="apple-touch-icon"]')?.href,
    })).catch(() => null),
    refreshScroll(tab),
  ]);
  if (tab.closed || revision < tab.appliedMetaRevision || observedUrl !== tab.page.url()) return;
  tab.appliedMetaRevision = revision;
  const changes = pageIdentity(observedUrl);
  if (details?.title?.trim()) changes.title = details.title.trim();
  const icon = details?.favicon && URL.parse(details.favicon);
  if (icon && (isWebUrl(icon) || icon.protocol === 'data:')) changes.favicon = icon.href;
  if (history) {
    const { currentIndex, entries } = history;
    changes.canGoBack = currentIndex > 0;
    changes.canGoForward = currentIndex < entries.length - 1;
  }
  updateMeta(tab, changes);
}

function syncScreencast(tab) {
  tab.castTask = tab.castTask.then(async () => {
    if (tab.closed || tab.sleeping || !tab.session) return;
    const enabled = tab.listeners.size > 0;
    if (enabled === tab.casting) return;
    if (enabled) {
      const vp = tab.page?.viewportSize?.();
      const params = { format: 'jpeg', quality: 55, everyNthFrame: 1 };
      if (vp?.width && vp?.height) {
        params.maxWidth = Math.min(1920, Math.max(320, vp.width));
        params.maxHeight = Math.min(1200, Math.max(240, vp.height));
      }
      await tab.session.send('Page.startScreencast', params);
    } else {
      await tab.session.send('Page.stopScreencast');
    }
    tab.casting = enabled;
  }).catch(() => {
    if (!tab.closed && !tab.sleeping) for (const ws of tab.listeners) ws.terminate();
  });
}

// One WebSocket per viewed tab: JSON events and binary frames down, input and frame acks up.
function attachSocket(tab, ws) {
  ws.inflight = 0;
  tab.listeners.add(ws);
  cancelTabSleep(tab);
  cancelIdleClose(tab.accountId);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const heartbeat = setInterval(() => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  }, 25_000);
  heartbeat.unref?.();
  ws.on('message', (raw, isBinary) => {
    if (isBinary || tab.closed) return;
    let msg;
    try { msg = JSON.parse(raw.toString('utf8')); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'ack') return onClientAck(tab, ws);
    if (msg.t === 'in' && msg.input && typeof msg.input === 'object') queueInput(tab, msg.input);
  });
  ws.once('close', () => {
    clearInterval(heartbeat);
    tab.listeners.delete(ws);
    if (canAckFrame(tab)) ackFrame(tab);
    syncScreencast(tab);
    if (tab.listeners.size === 0 && !tab.closed) {
      scheduleTabSleep(tab);
      if (accountListenerCount(tab.accountId) === 0) scheduleIdleClose(tab.accountId);
    }
  });
  ws.send(packet('meta', tab.meta));
  if (tab.frame) sendFrame(ws, tab.frame);
  for (const id of tab.pendingPopups) {
    const popup = tabs.get(id);
    if (popup?.ready) ws.send(packet('newtab', popup.meta));
  }
  tab.pendingPopups.clear();
  if (tab.sleeping || tab.sleepTask || tab.wakeTask) {
    void wakeTab(tab).catch(() => {});
  } else if (tab.listeners.size === 1) {
    syncScreencast(tab);
  }
}

// Inputs are applied strictly in order, without a round trip per event. Scrolls and
// mouse moves that arrive while earlier work is still queued are merged into one step,
// so a fast wheel or mouse never builds a backlog behind the screen.
function queueInput(tab, input) {
  const kind = input.type === 'wheel' || input.type === 'scrollTo' ? 'scroll' : input.type === 'mousemove' ? 'move' : '';
  if (kind) {
    const slot = kind === 'scroll' ? 'queuedScroll' : 'queuedMove';
    const queued = tab[slot];
    if (queued) {
      if (queued.type === 'wheel' && input.type === 'wheel') {
        queued.deltaX = (Number(queued.deltaX) || 0) + (Number(input.deltaX) || 0);
        queued.deltaY = (Number(queued.deltaY) || 0) + (Number(input.deltaY) || 0);
        queued.x = input.x;
        queued.y = input.y;
      } else tab[slot] = { ...input };
      return;
    }
    tab[slot] = { ...input };
    tab.inputTask = tab.inputTask.then(() => {
      const next = tab[slot];
      tab[slot] = undefined;
      return tab.closed || !next ? undefined : sendInput(tab, next);
    }).catch(() => {});
    return;
  }
  tab.inputTask = tab.inputTask.then(() => tab.closed ? undefined : sendInput(tab, input)).catch(() => {});
}

function findSocketTab(id, accountId) {
  const tab = tabs.get(String(id));
  return tab?.ready && !tab.closed && tab.accountId === safeAccountId(accountId) ? tab : null;
}

function reserveTab(accountId = 'guest') {
  if (shutdownPromise) throw httpError(503, '브라우저가 종료 중입니다');
  const safeAcct = safeAccountId(accountId);
  if (accountTabCount(safeAcct) >= MAX_TABS) throw httpError(409, '탭은 8개까지 열 수 있습니다');
  const id = String(nextId++);
  const tab = {
    accountId: safeAcct,
    meta: { id, ...pageIdentity(HOME_DOCUMENT), ...emptyScroll(), loading: false, canGoBack: false, canGoForward: false },
    listeners: new Set(),
    pendingPopups: new Set(),
    modifiers: new Set(),
    castTask: Promise.resolve(),
    inputTask: Promise.resolve(),
    metaRevision: 0,
    appliedMetaRevision: 0,
    scrollRevision: 0,
    appliedScrollRevision: 0,
    navigationRevision: 0,
  };
  tabs.set(id, tab);
  return tab;
}

function forgetTab(tab) {
  if (tab.closed) return;
  tab.closed = true;
  tabs.delete(tab.meta.id);
  cancelTabSleep(tab);
  clearTimeout(tab.metaTimer);
  broadcast(tab, 'closed', tab.meta);
  for (const ws of tab.listeners) ws.close(1000, 'tab closed');
  tab.listeners.clear();
}

async function closeTab(tab) {
  if (tab.closed) return;
  const acct = tab.accountId || 'guest';
  closingByAccount.set(acct, (closingByAccount.get(acct) || 0) + 1);
  forgetTab(tab);
  try {
    if (tab.sleepTask) await tab.sleepTask;
    await tab.castTask;
    await tab.session?.detach().catch(() => {});
    await tab.page?.close().catch(() => {});
  } finally {
    const rem = (closingByAccount.get(acct) || 1) - 1;
    if (rem <= 0) closingByAccount.delete(acct);
    else closingByAccount.set(acct, rem);
    if (!shutdownPromise && (accountTabCount(acct) === 0 || accountListenerCount(acct) === 0)) {
      scheduleIdleClose(acct);
    }
  }
}

async function adoptPopup(opener, page) {
  let tab;
  try {
    tab = reserveTab(opener.accountId);
    await attachPage(tab, page);
    tab.ready = true;
    if (opener.listeners.size) broadcast(opener, 'newtab', tab.meta);
    else if (!opener.closed) opener.pendingPopups.add(tab.meta.id);
    if (tab.listeners.size === 0) scheduleTabSleep(tab);
  } catch {
    if (tab) await closeTab(tab);
    else await page.close().catch(() => {});
  }
}

async function attachPage(tab, page) {
  tab.page = page;
  pages.set(page, tab);
  updateMeta(tab, pageIdentity(page.url()));
  page.once('close', () => {
    if (!tab.sleeping && tab.page === page) forgetTab(tab);
  });
  page.on('popup', popup => void adoptPopup(tab, popup));
  page.on('request', request => {
    if (!request.isNavigationRequest()) return;
    // A popup's initial request can arrive before its frame is attached.
    let frame;
    try { frame = request.frame(); } catch { return; }
    if (frame === page.mainFrame()) updateMeta(tab, { loading: true });
  });
  page.on('framenavigated', frame => {
    if (frame !== page.mainFrame()) return;
    if (pageIdentity(frame.url()).url !== tab.meta.url) {
      tab.frame = undefined;
      updateMeta(tab, pageIdentity(frame.url()));
      tab.appliedScrollRevision = ++tab.scrollRevision;
      publishScroll(tab, emptyScroll(page.viewportSize() ?? undefined));
    }
    void refreshScroll(tab);
    scheduleMeta(tab);
  });
  page.on('domcontentloaded', () => scheduleMeta(tab));
  page.on('load', () => {
    updateMeta(tab, { loading: false });
    scheduleMeta(tab);
  });

  tab.session = await page.context().newCDPSession(page);
  // Also hide native rails on pages where CSP blocks the injected stylesheet.
  await tab.session.send('Emulation.setScrollbarsHidden', { hidden: true });
  tab.session.on('Page.screencastFrame', ({ sessionId, data, metadata }) => {
    if (tab.pendingAck !== undefined) ackFrame(tab);
    tab.pendingAck = sessionId;
    if (tab.closed || !tab.listeners.size) return ackFrame(tab);
    const jpeg = Buffer.from(data, 'base64');
    const frame = Buffer.allocUnsafe(5 + jpeg.length);
    frame[0] = 1;
    frame.writeUInt16BE(Math.min(65535, Math.round(metadata.deviceWidth)), 1);
    frame.writeUInt16BE(Math.min(65535, Math.round(metadata.deviceHeight)), 3);
    jpeg.copy(frame, 5);
    tab.frame = frame;
    for (const ws of tab.listeners) if (ws.inflight < FRAME_WINDOW) sendFrame(ws, frame);
    if (canAckFrame(tab)) ackFrame(tab);
  });
  const { frameTree } = await tab.session.send('Page.getFrameTree');
  const mainFrameId = frameTree.frame.id;
  tab.session.on('Page.frameStartedLoading', ({ frameId }) => {
    if (frameId === mainFrameId) updateMeta(tab, { loading: true });
  });
  tab.session.on('Page.frameStoppedLoading', ({ frameId }) => {
    if (frameId !== mainFrameId) return;
    updateMeta(tab, { loading: false });
    scheduleMeta(tab);
  });
  await tab.session.send('Page.enable');
  updateMeta(tab, { loading: true });
  // Popups may already have fired load before Playwright exposes their Page.
  void page.waitForLoadState('load', { timeout: 20000 }).catch(() => {}).then(() => {
    updateMeta(tab, { loading: false });
    scheduleMeta(tab);
  });
  await refreshMeta(tab);
}

async function createTab(body, accountId = 'guest') {
  const safeAcct = safeAccountId(accountId);
  if (accountTabCount(safeAcct) >= MAX_TABS) {
    const stale = [...tabs.values()].find(t => t.ready && !t.closed && t.accountId === safeAcct && t.listeners.size === 0);
    if (stale) await closeTab(stale);
  }
  const url = destination(body.url, false);
  const tab = reserveTab(safeAcct);
  try {
    const { context } = await getBrowser(safeAcct);
    const page = await context.newPage();
    await attachPage(tab, page);
    await page.setViewportSize(viewport(body));
    await page.goto(HOME_DOCUMENT, { waitUntil: 'load' });
    await tab.session.send('Page.resetNavigationHistory');
    await refreshMeta(tab);
    tab.ready = true;
    if (url !== HOME) await navigate(tab, { url }).catch(error => {
      if (error.status !== 502) throw error;
    });
    if (tab.listeners.size === 0) scheduleTabSleep(tab);
    return tab.meta;
  } catch (error) {
    await closeTab(tab);
    throw error;
  }
}

async function navigate(tab, body) {
  if (tab.sleeping || !tab.page) await wakeTab(tab);
  const { page, session } = tab;
  if (body.action === 'stop') {
    ++tab.navigationRevision;
    await session.send('Page.stopLoading');
    updateMeta(tab, { loading: false });
    return tab.meta;
  }

  const action = body.action;
  const options = { waitUntil: 'commit', timeout: 20000 };
  let go;
  if (Object.hasOwn(body, 'url')) {
    const target = destination(body.url, true);
    go = () => page.goto(target === HOME ? HOME_DOCUMENT : target, options);
  } else if (action === 'back') go = () => page.goBack(options);
  else if (action === 'forward') go = () => page.goForward(options);
  else if (action === 'reload') go = () => page.reload(options);
  else throw httpError(400, '잘못된 탐색 명령');

  const revision = ++tab.navigationRevision;
  updateMeta(tab, { loading: true });
  try {
    await go();
  } catch {
    if (revision === tab.navigationRevision && !tab.closed) {
      await session.send('Page.stopLoading').catch(() => {});
      updateMeta(tab, { loading: false });
      throw httpError(502, '페이지를 표시할 수 없습니다');
    }
  } finally {
    if (revision === tab.navigationRevision && !tab.closed) {
      if (await page.evaluate(() => document.readyState === 'complete').catch(() => false)) {
        if (revision === tab.navigationRevision) updateMeta(tab, { loading: false });
      }
      await refreshMeta(tab);
    }
  }
  return tab.meta;
}

async function readSelectionText(page) {
  return page.evaluate(() => {
    function fromDoc(doc) {
      if (!doc) return '';
      const active = doc.activeElement;
      if (active && active.tagName === 'IFRAME') {
        try {
          const inner = fromDoc(active.contentDocument);
          if (inner) return inner;
        } catch {}
      }
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        const start = active.selectionStart;
        const end = active.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number' && end > start) {
          return String(active.value || '').slice(start, end);
        }
      }
      const win = doc.defaultView || window;
      return String(win.getSelection?.()?.toString() || '');
    }
    return fromDoc(document);
  }).catch(() => '');
}

async function sendInput(tab, body) {
  if (tab.sleeping || !tab.page) await wakeTab(tab);
  const { type, x, y } = body;
  const { page } = tab;
  const { keyboard, mouse } = page;
  if (type === 'scrollTo') {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw httpError(400, '잘못된 스크롤 입력');
    const metrics = await page.evaluate(({ x, y }) => {
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
      const doc = document.scrollingElement || document.documentElement;
      return {
        scrollX: window.scrollX, scrollY: window.scrollY,
        scrollW: doc?.scrollWidth ?? innerWidth, scrollH: doc?.scrollHeight ?? innerHeight,
        clientW: doc?.clientWidth || innerWidth, clientH: doc?.clientHeight || innerHeight,
      };
    }, { x, y }).catch(() => null);
    if (metrics) publishScroll(tab, metrics);
    return;
  }
  if (type === 'text') {
    if (typeof body.text !== 'string') throw httpError(400, '잘못된 입력');
    await keyboard.insertText(body.text);
    return;
  }
  if (type === 'keydown' || type === 'keyup') {
    const { key } = body;
    if (typeof key !== 'string' || !key || key.includes('+') && key !== '+') {
      throw httpError(400, '잘못된 키');
    }
    for (const [modifier, property] of Object.entries(MODIFIERS)) {
      if (modifier === key || typeof body[property] !== 'boolean') continue;
      const down = tab.modifiers.has(modifier);
      if (down === body[property]) continue;
      if (down) {
        await keyboard.up(modifier);
        tab.modifiers.delete(modifier);
      } else {
        await keyboard.down(modifier);
        tab.modifiers.add(modifier);
      }
    }
    const lowerKey = key.toLowerCase();
    const copyCut = type === 'keydown' && !body.altKey && (lowerKey === 'c' || lowerKey === 'x')
      && (body.ctrlKey || body.metaKey || tab.modifiers.has('Control') || tab.modifiers.has('Meta'));
    if (copyCut) {
      const selected = await readSelectionText(page);
      if (selected) broadcast(tab, 'clipboard', { text: selected });
    }
    const numpad = typeof body.code === 'string' && /^Numpad(?:\d|Add|Subtract|Multiply|Divide|Decimal|Enter)$/.test(body.code);
    const resolvedKey = numpad ? body.code : key;
    try {
      if (type === 'keydown') {
        await keyboard.down(resolvedKey);
        if (Object.hasOwn(MODIFIERS, key)) tab.modifiers.add(key);
      } else {
        await keyboard.up(resolvedKey);
        tab.modifiers.delete(key);
      }
    } catch {
      throw httpError(400, '지원하지 않는 키');
    }
    return;
  }

  const rawButton = body.button ?? 0;
  const button = typeof rawButton === 'number' ? MOUSE_BUTTONS[rawButton] :
    MOUSE_BUTTONS.includes(rawButton) ? rawButton : undefined;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !button) throw httpError(400, '잘못된 포인터 입력');
  const clickCount = body.clickCount === 2 ? 2 : 1;
  if (type === 'click') return mouse.click(x, y, { button });
  if (type === 'dblclick') return mouse.dblclick(x, y, { button });
  if (!['mousedown', 'mouseup', 'mousemove', 'wheel'].includes(type)) throw httpError(400, '잘못된 입력');
  if (type === 'mousemove') {
    return tab.session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => {});
  }
  if (type === 'wheel') {
    if (!Number.isFinite(body.deltaX) || !Number.isFinite(body.deltaY)) throw httpError(400, '잘못된 스크롤 입력');
    const { clientW, clientH } = tab.meta;
    const scaleX = body.deltaMode === 1 ? 24 : body.deltaMode === 2 ? clientW : 1;
    const scaleY = body.deltaMode === 1 ? 24 : body.deltaMode === 2 ? clientH : 1;
    const dx = Math.round(body.deltaX * scaleX);
    const dy = Math.round(body.deltaY * scaleY);
    // Scroll the actual scrollable container under (x, y) deterministically, falling back to window.scrollBy!
    const metrics = await page.evaluate(({ x, y, dx, dy }) => {
      let el = document.elementFromPoint(x, y);
      let scrolled = false;
      while (el && el !== document.documentElement && el !== document.body) {
        const cs = getComputedStyle(el);
        const canY = dy !== 0 && /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
        const canX = dx !== 0 && /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2;
        if (canY || canX) {
          const prevY = el.scrollTop, prevX = el.scrollLeft;
          el.scrollBy({ left: dx, top: dy, behavior: 'instant' });
          if (el.scrollTop !== prevY || el.scrollLeft !== prevX) { scrolled = true; break; }
        }
        el = el.parentElement;
      }
      if (!scrolled) window.scrollBy({ left: dx, top: dy, behavior: 'instant' });
      const doc = document.scrollingElement || document.documentElement;
      return {
        scrollX: window.scrollX, scrollY: window.scrollY,
        scrollW: doc?.scrollWidth ?? innerWidth, scrollH: doc?.scrollHeight ?? innerHeight,
        clientW: doc?.clientWidth || innerWidth, clientH: doc?.clientHeight || innerHeight,
      };
    }, { x, y, dx, dy }).catch(() => null);
    if (metrics) publishScroll(tab, metrics);
    return;
  }
  await mouse.move(x, y);
  if (type === 'mousedown') await mouse.down({ button, clickCount });
  if (type === 'mouseup') await mouse.up({ button, clickCount });
}

async function browserRouter(req, res, path, { send, readBody, accountId } = {}) {
  const safeAcct = safeAccountId(accountId);
  const method = req.method;
  const match = path.match(/^\/api\/browser\/tabs\/([^/]+)(?:\/(nav|resize|input))?$/);
  try {
    if (path === API) {
      if (method === 'GET') {
        return send(res, 200, [...tabs.values()].filter(tab => tab.ready && tab.accountId === safeAcct).map(tab => tab.meta));
      }
      if (method === 'POST') return send(res, 201, await createTab(await jsonBody(req, readBody), safeAcct));
    }
    if (!match) throw httpError(404, '탭을 찾을 수 없습니다');
    const [, id, endpoint] = match;
    const tab = tabs.get(id);
    if (!tab?.ready || tab.accountId !== safeAcct) throw httpError(404, '탭을 찾을 수 없습니다');
    if (!endpoint && method === 'DELETE') {
      await closeTab(tab);
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && ['nav', 'resize', 'input'].includes(endpoint)) {
      const body = await jsonBody(req, readBody);
      if (endpoint === 'nav') return send(res, 200, await navigate(tab, body));
      if (endpoint === 'resize') {
        const size = viewport(body);
        if (tab.sleeping || !tab.page) {
          tab.sleepViewport = size;
          return send(res, 200, size);
        }
        await tab.page.setViewportSize(size);
        if (tab.frame && (tab.frame.readUInt16BE(1) !== size.width || tab.frame.readUInt16BE(3) !== size.height)) tab.frame = undefined;
        await refreshScroll(tab);
        return send(res, 200, size);
      }
      const task = tab.inputTask.then(() => sendInput(tab, body));
      tab.inputTask = task.catch(() => {});
      await task;
      return send(res, 200, { ok: true });
    }
    throw httpError(405, '지원하지 않는 요청');
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    const status = error.status || (error.code === 413 ? 413 : 500);
    if (status === 500 && !shutdownPromise) console.error('Chromium browser request failed', error);
    return send(res, status, { error: status === 500 ? '브라우저 오류' : error.message });
  }
}

async function jsonBody(req, readBody) {
  const buffer = await readBody(req, 256 * 1024);
  try {
    const body = buffer.length ? JSON.parse(buffer.toString('utf8')) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw httpError(400, '잘못된 JSON');
  }
}

function warmBrowser(accountId = 'guest') {
  setTimeout(() => { void getBrowser(accountId).catch(() => {}); }, 1200).unref();
}

module.exports = { browserRouter, closeBrowser, warmBrowser, attachSocket, findSocketTab };
