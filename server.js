// Aero Minihompy server.
// Works behind code-server's /absproxy/<port>/ (prefix kept) and /proxy/<port>/ (prefix stripped).
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const crypto = require('crypto');
const zlib = require('zlib');
const dns = require('dns');
const net = require('net');
const { WebSocketServer } = require('ws');
const { browserRouter, closeBrowser, attachSocket, findSocketTab } = require('./browser-engine');
const { authRouter, requireAuth, isAdmin, sanitize, getSessionUser, getAccountById } = require('./auth');
const geoip = require('./geoip');

const PORT = Number(process.env.PORT || 8090);
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const DATA = path.join(ROOT, 'data');
const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_VIDEO_UPLOAD = 60 * 1024 * 1024;

for (const d of [UPLOADS, DATA]) fs.mkdirSync(d, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.md': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogg': 'video/ogg', '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm', '.cjs': 'text/javascript; charset=utf-8', '.dat': 'application/octet-stream',
};
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const VID_EXT = new Set(['.mp4', '.webm', '.ogg']);

// Built-in album: real Windows 7 sample pictures + Win7 theme / Korea theme wallpapers.
const BUILTIN_TITLES = {
  Koala: '코알라', Jellyfish: '해파리', Penguins: '펭귄', Lighthouse: '등대', Tulips: '튤립',
  Hydrangeas: '수국', Chrysanthemum: '국화', Desert: '사막',
  'KR-wp1': '궁궐 처마', 'KR-wp2': '돌하르방', 'KR-wp3': '기암 봉우리', 'KR-wp4': '가을 볏단',
  'KR-wp5': '유채꽃 들판', 'KR-wp6': '연못 정자',
  Img2: '초록 잎', Img7: '붉은 협곡', Img9: '해 질 녘 바다', Img10: '이끼 폭포', Img12: '라벤더 밭',
};

const BUILTIN_VIDEO_TITLES = {
  '01-vista-aurora': { title: 'Windows Vista Aurora (에어로 오로라)', artist: 'Aero Visuals', duration: '0:08', thumb: 'img/wall/t-vista.jpg' },
  '02-betta-aqua': { title: 'Windows 7 Betta Fish Aqua', artist: 'Aero Visuals', duration: '0:08', thumb: 'img/wall/t-7beta-fish.jpg' },
};

const jsonMemCache = new Map();
const jsonWriteQueues = new Map();

// Shared cache entries are read-only. Use readJSON before making changes.
function peekJSON(file, fallback) {
  if (jsonMemCache.has(file)) return jsonMemCache.get(file);
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
    jsonMemCache.set(file, parsed);
    return parsed;
  } catch {
    return fallback;
  }
}
function readJSON(file, fallback) {
  return structuredClone(peekJSON(file, fallback));
}
function writeJSON(file, value) {
  jsonMemCache.set(file, structuredClone(value));
  const p = path.join(DATA, file);
  const payload = JSON.stringify(value);
  const prev = jsonWriteQueues.get(file) || Promise.resolve();
  const next = prev.then(async () => {
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, payload);
    await fsp.rename(tmp, p);
  }).catch(err => {
    console.error(`writeJSON(${file}) failed`, err);
  });
  jsonWriteQueues.set(file, next);
}

function seedPhotoComments() {
  return {};
}

function seedMusic() {
  return [
    { id: 'yt-Cz2YCRmDOFk', videoId: 'Cz2YCRmDOFk', title: "wake up! it's 2000s again - frutiger aero", artist: 'nostalgate', duration: '1:38:16', thumb: 'https://i.ytimg.com/vi/Cz2YCRmDOFk/hqdefault.jpg' },
    { id: 'yt-p10A22MB92A', videoId: 'p10A22MB92A', title: '뇌가 깨끗해지는 프루티거 에어로 플리', artist: 'Frutiger Aero Mix', duration: '52:14', thumb: 'https://i.ytimg.com/vi/p10A22MB92A/hqdefault.jpg' },
    { id: 'yt-x2NzoLMWAwQ', videoId: 'x2NzoLMWAwQ', title: 'Nintendo Wii — Mii Channel Theme', artist: 'Kazumi Totaka', duration: '3:02', thumb: 'https://i.ytimg.com/vi/x2NzoLMWAwQ/hqdefault.jpg' },
    { id: 'yt-lttQ47yZ-5A', videoId: 'lttQ47yZ-5A', title: 'Nintendo DSi Shop Theme (Extended)', artist: 'Nintendo Sound', duration: '30:40', thumb: 'https://i.ytimg.com/vi/lttQ47yZ-5A/hqdefault.jpg' },
    { id: 'yt-6J3kQ2Y5k8c', videoId: '8GW6sLrK40k', title: 'HOME — Resonance (Y2K Synthwave)', artist: 'HOME', duration: '3:32', thumb: 'https://i.ytimg.com/vi/8GW6sLrK40k/hqdefault.jpg' },
    { id: 'yt-rFZHOHl-L8A', videoId: 'rFZHOHl-L8A', title: 'lofi hip hop radio · beats to relax', artist: 'Lofi Girl', duration: 'LIVE', thumb: 'https://i.ytimg.com/vi/rFZHOHl-L8A/hqdefault.jpg' },
  ];
}

function builtinPhotos() {
  const dir = path.join(PUB, 'img', 'photos');
  const deletedIds = new Set(readJSON('deleted-builtin-photos.json', []));
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => IMG_EXT.has(path.extname(f).toLowerCase())).sort(); } catch {}
  return files.map((f, i) => {
    const key = f.replace(/^\d+-/, '').replace(/\.[^.]+$/, '');
    return {
      id: 'builtin-' + key, src: 'img/photos/' + f, thumb: 'img/photos/thumb/' + f,
      title: BUILTIN_TITLES[key] || key,
      caption: '',
      date: new Date(Date.UTC(2009, 9, 22 - i, 12, 30)).toISOString(), builtin: true,
    };
  }).filter(photo => !deletedIds.has(photo.id));
}

function isPhotoPrivate(item, metaMap) {
  if (metaMap && Object.prototype.hasOwnProperty.call(metaMap, item.id) && typeof metaMap[item.id]?.private === 'boolean') {
    return metaMap[item.id].private;
  }
  return !!item?.private;
}

function privatePhotoIdSet() {
  const metaMap = readJSON('photo-meta.json', {});
  const photos = [...readJSON('photos.json', []), ...builtinPhotos()];
  // Deleting a photo leaves its comments behind. Only a listed public photo can expose them.
  const ids = new Set(Object.keys(peekJSON('photo-comments.json', {})));
  for (const item of photos) {
    if (isPhotoPrivate(item, metaMap)) ids.add(item.id);
    else ids.delete(item.id);
  }
  return ids;
}

function builtinVideos() {
  const dir = path.join(PUB, 'videos');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => VID_EXT.has(path.extname(f).toLowerCase())).sort(); } catch {}
  return files.map(f => {
    const key = f.replace(/\.[^.]+$/, '');
    const meta = BUILTIN_VIDEO_TITLES[key] || {};
    return {
      id: 'bvid-' + key,
      src: 'videos/' + f,
      title: meta.title || key,
      artist: meta.artist || 'Aero Project',
      duration: meta.duration || '—',
      thumb: meta.thumb || 'img/wall/t-vista.jpg',
      builtin: true,
    };
  });
}

function requireAdmin(req, res) {
  const user = requireAuth(req, res, send);
  if (!user) return null;
  if (!isAdmin(user)) {
    send(res, 403, { error: '관리자만 할 수 있습니다' });
    return null;
  }
  return user;
}

const presence = new Map();   // accountId → last ping (ms)
const PRESENCE_TTL = 75_000;

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) {
        chunks.length = 0;
        reject(Object.assign(new Error('too large'), { code: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const MAX_PHOTO_BYTES = 1000 * 1000; // strict < 1MB target for stored photos

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout: 25000 }, err => (err ? reject(err) : resolve()));
  });
}

// Convert any uploaded image (JPG/PNG/WEBP/GIF/HEIC/AVIF/BMP/TIFF...) to standard RGB JPEG <= 1MB.
async function normalizePhotoToJpeg(buf) {
  const tmpId = `aero-img-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const inPath = path.join(os.tmpdir(), tmpId + '.in');
  const outPath = path.join(os.tmpdir(), tmpId + '.jpg');
  await fsp.writeFile(inPath, buf);
  try {
    const steps = [
      [2048, 3],
      [2048, 6],
      [1600, 9],
      [1280, 12],
      [1024, 15],
      [800, 20],
    ];
    let best = null;
    for (const [maxDim, q] of steps) {
      await runFfmpeg([
        '-y', '-loglevel', 'error',
        '-i', inPath,
        '-frames:v', '1',
        '-vf', `scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease,format=yuvj420p`,
        '-q:v', String(q),
        outPath,
      ]);
      const out = await fsp.readFile(outPath);
      if (out.length > 0) best = out;
      if (out.length > 0 && out.length <= MAX_PHOTO_BYTES) return out;
    }
    return best;
  } finally {
    await fsp.unlink(inPath).catch(() => {});
    await fsp.unlink(outPath).catch(() => {});
  }
}

function sniffImage(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.slice(0, 3).toString() === 'GIF') return '.gif';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return '.webp';
  return null;
}

function sniffVideo(buf) {
  if (buf.length >= 12 && buf.slice(4, 8).toString() === 'ftyp') return '.mp4';
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return '.webm';
  if (buf.length >= 4 && buf.slice(0, 4).toString() === 'OggS') return '.ogg';
  return null;
}

// Limits count characters (code points), so an emoji at the limit is never cut in half.
const cutChars = (s, n) => Array.from(s).slice(0, n).join('');
const clean = (s, n) => cutChars(String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim(), n);
const cleanMultiline = (s, n) => cutChars(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim(), n);

const PICTOCHAT_FILE = 'pictochat.json';
const MAX_DRAWING = 150000;
const MAX_PICTO_PHOTO = 56000;
// Nintendo DS firmware favorite colors. Keep the palette and hash in sync with pictochat.js.
const DS_COLORS = [
  '#63849c', '#bd4a00', '#ff0018', '#ff8cff', '#ff9400', '#f7e700', '#adff00', '#00ff00',
  '#00a539', '#4ade8c', '#31bdf7', '#005af7', '#000094', '#8c00d6', '#d600ef', '#ff0094',
];

function pictoColor(name) {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return DS_COLORS[(hash ^ (hash >>> 16)) & 15];
}

function isPictoDrawing(drawing) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(drawing);
  if (!match || match[1].length % 4 !== 0) return false;
  const png = Buffer.from(match[1], 'base64');
  return png.length >= 57 && sniffImage(png) === '.png'
    && png.readUInt32BE(8) === 13 && png.toString('ascii', 12, 16) === 'IHDR'
    && png.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'));
}

// PictoChat: one public room plus secret rooms guarded by a 4-digit PIN.
// data/pictochat.json = { version: 2, rooms: { id: room }, messages: { id: [msg] }, watch: { userId: entry } }
const PUBLIC_ROOM = { id: 'public', name: '공개 방', secret: false, createdAt: '2026-12-09T00:00:00.000Z' };
const MAX_ROOMS = 40;
const PIN_RE = /^\d{4}$/;

function readPictoChat({ mutable = false } = {}) {
  const data = mutable ? readJSON(PICTOCHAT_FILE, null) : peekJSON(PICTOCHAT_FILE, null);
  const store = data && data.version === 2 && data.rooms && data.messages
    ? data : { version: 2, rooms: {}, messages: {}, watch: {} };
  const watch = store.watch && typeof store.watch === 'object' && !Array.isArray(store.watch) ? store.watch : {};
  const rooms = store.rooms.public ? store.rooms : { ...store.rooms, public: { ...PUBLIC_ROOM } };
  return { ...store, watch, rooms };
}

function resolveUserWatch(store, user) {
  if (Object.prototype.hasOwnProperty.call(store.watch, user.id)) {
    const entry = store.watch[user.id];
    if (!entry) return null;
    return Object.hasOwn(store.rooms, entry.roomId) && store.rooms[entry.roomId] ? entry : null;
  }

  let latest = null;
  let latestRoomId;
  for (const roomId of Object.keys(store.rooms)) {
    const msgs = store.messages[roomId];
    if (!Array.isArray(msgs)) continue;
    for (const message of msgs) {
      if (message.fromId === user.id && (!latest || message.date > latest.date)) {
        latest = message;
        latestRoomId = roomId;
      }
    }
  }
  return latest ? { roomId: latestRoomId, lastSentId: latest.id, lastSeenId: latest.id, lastSeenAt: latest.date, updatedAt: latest.date } : null;
}

function hashPin(pin, salt) {
  return crypto.scryptSync(pin, salt, 32).toString('hex');
}

// Room tokens let a client poll a secret room without resending the PIN.
// They are bound to the room's PIN hash, so changing the PIN revokes them.
const ROOM_SECRET_FILE = path.join(DATA, 'pictochat-secret.key');
let roomSecret;
try { roomSecret = fs.readFileSync(ROOM_SECRET_FILE); } catch {}
if (!roomSecret || roomSecret.length < 32) {
  roomSecret = crypto.randomBytes(32);
  fs.writeFileSync(ROOM_SECRET_FILE, roomSecret, { mode: 0o600 });
}
function roomToken(room) {
  return crypto.createHmac('sha256', roomSecret).update(room.id + ':' + room.pinHash).digest('base64url');
}
function hasRoomAccess(room, token) {
  if (!room.secret) return true;
  if (typeof token !== 'string' || !token) return false;
  const a = Buffer.from(roomToken(room)), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function roomTokensFromHeader(req) {
  const map = {};
  for (const part of String(req.headers['x-room-tokens'] || '').split(',')) {
    const i = part.indexOf(':');
    if (i > 0) map[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return map;
}

// 4 digits are only 10,000 guesses: throttle wrong PINs per client address and room.
const pinFailures = new Map();
function pinThrottleKey(req, roomId) {
  // The last X-Forwarded-For hop is the one added by our own reverse proxy (clients can forge the rest).
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '';
  return ip + '|' + roomId;
}
function pinLocked(key) {
  const f = pinFailures.get(key);
  if (!f) return 0;
  if (f.until > Date.now()) return Math.ceil((f.until - Date.now()) / 1000);
  if (f.windowEnd < Date.now()) pinFailures.delete(key);
  return 0;
}
function notePinFailure(key) {
  const now = Date.now();
  let f = pinFailures.get(key);
  if (!f || f.windowEnd < now) f = { count: 0, windowEnd: now + 10 * 60_000, until: 0 };
  f.count++;
  if (f.count >= 5) f.until = now + Math.min(15 * 60_000, 30_000 * 2 ** (f.count - 5));
  pinFailures.set(key, f);
  if (pinFailures.size > 5000) pinFailures.delete(pinFailures.keys().next().value);
}

function roomRev(room, msgs) {
  return Number.isInteger(room?.rev) ? room.rev : msgs.length;
}

function publicRoomInfo(room, msgs, withPreview) {
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  const info = {
    id: room.id, name: room.name, secret: !!room.secret, createdAt: room.createdAt,
    count: msgs.length, rev: roomRev(room, msgs), lastDate: last ? last.date : null, lastId: last ? last.id : null,
  };
  if (withPreview && !room.secret && last) {
    info.lastName = last.name;
    info.lastFromId = last.fromId;
    info.lastText = last.text || (last.drawing ? '[그림]' : last.photo ? '[사진]' : '');
  }
  return info;
}

const reservedAddresses = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) reservedAddresses.addSubnet(address, prefix);
reservedAddresses.addSubnet('2001::', 23, 'ipv6');
reservedAddresses.addSubnet('2001:db8::', 32, 'ipv6');
reservedAddresses.addSubnet('2002::', 16, 'ipv6');
const globalIpv6 = new net.BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');

function isPublicAddress(address, family) {
  if (family === 4) return !reservedAddresses.check(address, 'ipv4');
  return family === 6 && globalIpv6.check(address, 'ipv6') && !reservedAddresses.check(address, 'ipv6');
}

function lookupPublic(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const allowed = addresses.filter(({ address, family }) => isPublicAddress(address, family));
    if (!allowed.length) return callback(new Error('blocked host'));
    if (options.all) return callback(null, allowed);
    callback(null, allowed[0].address, allowed[0].family);
  });
}

function fetchRemote(targetUrl, { depth = 0, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (depth > 4) return reject(new Error('too many redirects'));
    let u;
    try { u = new URL(targetUrl); } catch { return reject(new Error('invalid url')); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('invalid protocol'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const family = net.isIP(host);
    if ((family && !isPublicAddress(host, family)) || u.username || u.password) return reject(new Error('blocked host'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, {
      lookup: lookupPublic,
      signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      },
      timeout: 10000,
    }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        try { return resolve(fetchRemote(new URL(r.headers.location, u).href, { depth: depth + 1, signal })); }
        catch (error) { return reject(error); }
      }
      const chunks = []; let total = 0;
      r.on('data', c => {
        total += c.length;
        if (total > 3 * 1024 * 1024) {
          reject(new Error('page is too large'));
          r.destroy();
          return;
        }
        chunks.push(c);
      });
      r.on('error', reject);
      r.on('end', () => resolve({
        status: r.statusCode || 200,
        finalUrl: u.href,
        contentType: r.headers['content-type'] || 'text/html; charset=utf-8',
        body: Buffer.concat(chunks),
      }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function searchYouTube(q) {
  return fetchYouTubeVideos('https://www.youtube.com/results?search_query=' + encodeURIComponent(q));
}

async function fetchYouTubeVideos(url, { channel = false } = {}) {
  const r = await fetchRemote(url);
  const html = r.body.toString('utf8');
  const m = html.match(/\bytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
  if (r.status !== 200 || !m) throw new Error('YouTube did not return video data');
  const data = JSON.parse(m[1]);
  const limit = channel ? 24 : 16;
  const text = field => field?.runs?.map(x => x.text).join('') || field?.simpleText || '';
  const results = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object' || results.length >= limit) return;
    const v = node.videoRenderer || (channel && node.gridVideoRenderer);
    if (v?.videoId) {
      const id = v.videoId;
      const title = text(v.title);
      if (!title || typeof id !== 'string' || !/^[\w-]{11}$/.test(id) || seen.has(id)) return;
      const author = text(v.ownerText) || text(v.shortBylineText) || text(v.longBylineText) || (channel ? 'Minbeom Kim' : '');
      const duration = v.lengthText?.simpleText ||
        v.thumbnailOverlays?.find(o => o.thumbnailOverlayTimeStatusRenderer?.text?.simpleText)
          ?.thumbnailOverlayTimeStatusRenderer.text.simpleText || (channel ? '' : 'LIVE');
      const views = text(v.shortViewCountText) || text(v.viewCountText);
      const thumb = v.thumbnail?.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
      seen.add(id);
      results.push({ id, title, author, duration, views, thumb });
      return;
    }
    if (Array.isArray(node)) { for (const x of node) walk(x); }
    else { for (const k of Object.keys(node)) walk(node[k]); }
  }
  walk(data);
  return results;
}

function parseYouTubeFeed(xml) {
  const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };
  const decode = (s = '') => s.trim().replace(/&(?:amp|lt|gt|quot|#39|apos);/g, entity => entities[entity]);
  const items = [];
  const seen = new Set();
  for (const [, entry] of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1].trim();
    const title = decode(entry.match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1]);
    if (!title || !/^[\w-]{11}$/.test(id || '') || seen.has(id)) continue;
    const author = decode(entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/)?.[1]) || 'Minbeom Kim';
    const thumb = decode(entry.match(/<media:thumbnail\b[^>]*\burl=["']([^"']+)["']/)?.[1]) ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    seen.add(id);
    items.push({ id, title, author, duration: '', views: '', thumb });
    if (items.length >= 24) break;
  }
  if (!items.length && !/<feed\b[^>]*>[\s\S]*<\/feed>/.test(xml)) throw new Error('Invalid YouTube feed');
  return items;
}

let youtubeChannelCache;
async function fetchYouTubeChannel(handle = 'minb__m', fallbackChannelId = 'UCBFTkR7TY8Ej12PblerO74w') {
  const cached = youtubeChannelCache;
  if (cached?.handle === handle && cached.fallbackChannelId === fallbackChannelId && cached.expires > Date.now()) {
    return cached.items;
  }
  let items = [];
  try {
    items = await fetchYouTubeVideos('https://www.youtube.com/@' + handle + '/videos', { channel: true });
  } catch {
    // The Atom feed is also available when YouTube omits or changes the page data.
  }
  if (!items.length) {
    const feed = await fetchRemote('https://www.youtube.com/feeds/videos.xml?channel_id=' + fallbackChannelId);
    if (feed.status !== 200) throw new Error('YouTube feed request failed');
    items = parseYouTubeFeed(feed.body.toString('utf8'));
  }
  youtubeChannelCache = { handle, fallbackChannelId, items, expires: Date.now() + 5 * 60_000 };
  return items;
}

function parseSpotifyInput(input) {
  const s = String(input || '').trim();
  let type = '', id = '';
  const mUrl = s.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|playlist|album|artist|episode|show)\/([a-zA-Z0-9]+)/);
  const mUri = s.match(/spotify:(track|playlist|album|artist|episode|show):([a-zA-Z0-9]+)/);
  if (mUrl) { type = mUrl[1]; id = mUrl[2]; }
  else if (mUri) { type = mUri[1]; id = mUri[2]; }
  if (!type || !id) return null;
  return {
    type, id,
    uri: `spotify:${type}:${id}`,
    embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`,
  };
}

async function api(req, res, p, urlObj) {
  // Auth & Friends -------------------------------------------------------
  if (p.startsWith('/api/auth/') || p.startsWith('/api/admin/') || p === '/api/profiles/mii') {
    if (await authRouter(req, res, p, { send, readBody })) return;
  }

  // Photos ---------------------------------------------------------------
  if (p === '/api/photos' && req.method === 'GET') {
    const me = getSessionUser(req);
    const uploads = readJSON('photos.json', []);
    const metaMap = readJSON('photo-meta.json', {});
    const commentMap = readJSON('photo-comments.json', seedPhotoComments());
    const all = [...uploads.slice().reverse(), ...builtinPhotos()].map(item => {
      const m = metaMap[item.id] || {};
      const comments = commentMap[item.id] || [];
      return {
        ...item,
        title: m.title || item.title,
        caption: m.caption !== undefined ? m.caption : (item.caption || ''),
        private: isPhotoPrivate(item, metaMap),
        commentCount: comments.length,
      };
    });
    return send(res, 200, me ? all : all.filter(item => !item.private));
  }
  if (p === '/api/photos' && req.method === 'POST') {
    const me = requireAuth(req, res, send);
    if (!me) return;
    const buf = await readBody(req, MAX_UPLOAD);
    if (!buf.length) return send(res, 400, { error: '빈 파일입니다' });
    let jpg;
    try {
      jpg = await normalizePhotoToJpeg(buf);
    } catch {
      jpg = null;
    }
    if (!jpg || !jpg.length) return send(res, 415, { error: '변환할 수 없는 이미지 형식입니다' });
    const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(path.join(UPLOADS, id + '.jpg'), jpg);
    let title = '새 사진';
    try { title = decodeURIComponent(req.headers['x-title'] || '') || title; } catch {}
    const isPrivate = !['0', 'false'].includes(req.headers['x-private']);
    const entry = { id, src: 'uploads/' + id + '.jpg', title: clean(title, 60) || '새 사진', caption: '', date: new Date().toISOString(), ownerId: me.id, ownerName: me.name, private: isPrivate };
    const list = readJSON('photos.json', []); list.push(entry); writeJSON('photos.json', list);
    return send(res, 201, entry);
  }
  const photoMetaMatch = p.match(/^\/api\/photos\/([a-zA-Z0-9_-]+)\/meta$/);
  if (photoMetaMatch && (req.method === 'PATCH' || req.method === 'POST')) {
    const me = requireAuth(req, res, send);
    if (!me) return;
    let body; try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const id = photoMetaMatch[1];
    const list = readJSON('photos.json', []);
    const owned = list.find(x => x.id === id);
    if (owned?.ownerId && owned.ownerId !== me.id && !me.admin) return send(res, 403, { error: '내가 올린 사진만 편집할 수 있습니다' });
    const map = readJSON('photo-meta.json', {});
    const cur = Object.hasOwn(map, id) ? map[id] : {};
    if (body.title !== undefined) cur.title = clean(body.title, 60) || cur.title || '새 사진';
    if (body.caption !== undefined) cur.caption = cleanMultiline(body.caption, 400);
    if (typeof body.private === 'boolean') {
      cur.private = body.private;
      if (owned) {
        owned.private = body.private;
        writeJSON('photos.json', list);
      }
    }
    map[id] = cur;
    writeJSON('photo-meta.json', map);
    return send(res, 200, { id, ...cur, private: typeof cur.private === 'boolean' ? cur.private : !!owned?.private });
  }
  if (p === '/api/photo-comments' && req.method === 'GET') {
    const map = readJSON('photo-comments.json', seedPhotoComments());
    const privateIds = getSessionUser(req) ? null : privatePhotoIdSet();
    const comments = Object.entries(map)
      .filter(([photoId]) => !privateIds?.has(photoId))
      .flatMap(([photoId, list]) => list.map(c => ({
        id: c.id, photoId, name: c.name, color: c.color || pictoColor(c.name), text: c.text, date: c.date,
      })));
    comments.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    return send(res, 200, comments.slice(0, 60));
  }
  const photoCommentDel = p.match(/^\/api\/photos\/([a-zA-Z0-9_-]+)\/comments\/([a-zA-Z0-9_-]+)$/);
  if (photoCommentDel && req.method === 'DELETE') {
    if (!requireAdmin(req, res)) return;
    const map = readJSON('photo-comments.json', seedPhotoComments());
    const list = map[photoCommentDel[1]] || [];
    if (!list.some(c => c.id === photoCommentDel[2])) return send(res, 404, { error: '댓글을 찾을 수 없습니다' });
    map[photoCommentDel[1]] = list.filter(c => c.id !== photoCommentDel[2]);
    writeJSON('photo-comments.json', map);
    return send(res, 200, { ok: true });
  }
  const photoCommentsMatch = p.match(/^\/api\/photos\/([a-zA-Z0-9_-]+)\/comments$/);
  if (photoCommentsMatch && (req.method === 'GET' || req.method === 'POST')) {
    const id = photoCommentsMatch[1];
    if (!getSessionUser(req) && privatePhotoIdSet().has(id)) return send(res, 403, { error: '로그인이 필요합니다' });
    if (req.method === 'GET') {
      const map = readJSON('photo-comments.json', seedPhotoComments());
      return send(res, 200, (map[id] || []).map(c => ({ ...c, color: c.color || pictoColor(c.name) })).reverse());
    }
    let body; try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const name = clean(body.name, 20), text = cleanMultiline(body.text, 300);
    if (!name || !text) return send(res, 400, { error: '이름과 댓글 필요' });
    const map = readJSON('photo-comments.json', seedPhotoComments());
    const list = map[id] || [];
    const entry = { id: Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), name, color: pictoColor(name), text, date: new Date().toISOString() };
    list.push(entry);
    map[id] = list.slice(-100);
    writeJSON('photo-comments.json', map);
    return send(res, 201, entry);
  }
  const del = p.match(/^\/api\/photos\/([a-zA-Z0-9_-]+)$/);
  if (del && req.method === 'DELETE') {
    const me = requireAuth(req, res, send);
    if (!me) return;
    const id = del[1];
    const list = readJSON('photos.json', []);
    const hit = list.find(x => x.id === id);
    if (hit) {
      if (hit.ownerId && hit.ownerId !== me.id && !me.admin) return send(res, 403, { error: '내가 올린 사진만 삭제할 수 있습니다' });
      try { fs.unlinkSync(path.join(ROOT, hit.src)); } catch {}
      writeJSON('photos.json', list.filter(x => x !== hit));
      return send(res, 200, { ok: true });
    }

    const builtin = builtinPhotos().find(x => x.id === id);
    if (!builtin) return send(res, 404, { error: 'not found' });
    const deletedIds = new Set(readJSON('deleted-builtin-photos.json', []));
    deletedIds.add(id);
    writeJSON('deleted-builtin-photos.json', [...deletedIds]);
    return send(res, 200, { ok: true });
  }

  // Videos (WMP 11) ------------------------------------------------------
  if (p === '/api/videos' && req.method === 'GET') {
    const uploads = readJSON('videos.json', []);
    return send(res, 200, [...uploads.slice().reverse(), ...builtinVideos()]);
  }
  if (p === '/api/videos' && req.method === 'POST') {
    if (!requireAuth(req, res, send)) return;
    const buf = await readBody(req, MAX_VIDEO_UPLOAD);
    const ext = sniffVideo(buf);
    if (!ext) return send(res, 415, { error: '지원 형식: MP4, WEBM, OGG' });
    const id = 'vid' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    fs.writeFileSync(path.join(UPLOADS, id + ext), buf);
    let title = '새 동영상';
    try { title = decodeURIComponent(req.headers['x-title'] || '') || title; } catch {}
    const entry = { id, src: 'uploads/' + id + ext, title: clean(title, 80) || '새 동영상', artist: '내 영상', duration: '—', thumb: 'img/wall/t-vista.jpg', date: new Date().toISOString() };
    const list = readJSON('videos.json', []); list.push(entry); writeJSON('videos.json', list);
    return send(res, 201, entry);
  }
  const delVid = p.match(/^\/api\/videos\/([a-z0-9]+)$/);
  if (delVid && req.method === 'DELETE') {
    if (!requireAuth(req, res, send)) return;
    const list = readJSON('videos.json', []);
    const hit = list.find(x => x.id === delVid[1]);
    if (!hit) return send(res, 404, { error: 'not found' });
    try { fs.unlinkSync(path.join(ROOT, hit.src)); } catch {}
    writeJSON('videos.json', list.filter(x => x !== hit));
    return send(res, 200, { ok: true });
  }

  // YouTube Channel and Search -------------------------------------------
  if (p === '/api/youtube/channel' && req.method === 'GET') {
    try {
      const items = await fetchYouTubeChannel();
      return send(res, 200, { channel: '@minb__m', items });
    } catch {
      return send(res, 502, { error: 'YouTube channel load failed', items: [] });
    }
  }

  if (p === '/api/youtube/search' && req.method === 'GET') {
    const q = clean(urlObj.searchParams.get('q') || '', 100);
    if (!q) return send(res, 400, { error: '검색어 필요' });
    try {
      const items = await searchYouTube(q);
      return send(res, 200, { q, items });
    } catch {
      return send(res, 502, { error: 'YouTube 검색 실패', items: [] });
    }
  }

  // YouTube Music Library (iOS 6 Music Center) ---------------------------
  if (p === '/api/music' && req.method === 'GET') {
    return send(res, 200, readJSON('music.json', seedMusic()));
  }
  if (p === '/api/music' && req.method === 'POST') {
    if (!requireAuth(req, res, send)) return;
    let body; try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const videoId = String(body?.videoId ?? body?.id ?? '').trim();
    if (!/^[\w-]{11}$/.test(videoId)) return send(res, 400, { error: '잘못된 YouTube 영상 ID' });
    const list = readJSON('music.json', seedMusic());
    const existing = list.find(x => x.videoId === videoId);
    if (existing) return send(res, 200, existing);
    const entry = {
      id: 'yt-' + videoId,
      videoId,
      title: clean(body.title, 90) || 'YouTube Track',
      artist: clean(body.artist, 50) || 'YouTube',
      duration: clean(body.duration, 16) || '—',
      thumb: clean(body.thumb, 300) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      date: new Date().toISOString(),
    };
    list.unshift(entry);
    writeJSON('music.json', list.slice(0, 60));
    return send(res, 201, entry);
  }
  const delMusic = p.match(/^\/api\/music\/([a-zA-Z0-9_-]+)$/);
  if (delMusic && req.method === 'DELETE') {
    if (!requireAuth(req, res, send)) return;
    const list = readJSON('music.json', seedMusic());
    writeJSON('music.json', list.filter(x => x.id !== delMusic[1]));
    return send(res, 200, { ok: true });
  }

  // PictoChat (public room + PIN-locked secret rooms, no login needed) ----
  if (p === '/api/pictochat' || p.startsWith('/api/pictochat/')) {
    const me = getSessionUser(req);

    if (p === '/api/pictochat/rooms' && req.method === 'GET') {
      const store = readPictoChat();
      const tokens = roomTokensFromHeader(req);
      const rooms = Object.values(store.rooms)
        .map(room => {
          const msgs = Array.isArray(store.messages[room.id]) ? store.messages[room.id] : [];
          const info = publicRoomInfo(room, msgs, hasRoomAccess(room, tokens[room.id]));
          if (room.secret) info.unlocked = hasRoomAccess(room, tokens[room.id]);
          return info;
        })
        .sort((a, b) => (a.secret - b.secret) || String(a.createdAt).localeCompare(String(b.createdAt)));
      return send(res, 200, { me: me ? sanitize(me) : null, rooms });
    }

    if (p === '/api/pictochat/rooms' && req.method === 'POST') {
      let body; try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch { return send(res, 400, { error: '잘못된 JSON' }); }
      const pin = String(body?.pin ?? '');
      if (!PIN_RE.test(pin)) return send(res, 400, { error: '비밀번호는 숫자 4자리입니다' });
      const store = readPictoChat({ mutable: true });
      const secretRooms = Object.values(store.rooms).filter(r => r.secret);
      if (secretRooms.length >= MAX_ROOMS) return send(res, 409, { error: '방을 더 만들 수 없습니다' });
      let n = secretRooms.length + 1;
      while (secretRooms.some(r => r.name === '비밀방 ' + n)) n++;
      const name = clean(body?.name, 16) || '비밀방 ' + n;
      const salt = crypto.randomBytes(16).toString('hex');
      const room = {
        id: 's' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        name, secret: true, salt, pinHash: hashPin(pin, salt), createdAt: new Date().toISOString(),
      };
      store.rooms[room.id] = room;
      store.messages[room.id] = [];
      writeJSON(PICTOCHAT_FILE, store);
      return send(res, 201, { room: publicRoomInfo(room, [], true), token: roomToken(room) });
    }

    if (p === '/api/pictochat/last-room-alert' && req.method === 'GET') {
      if (!me) return send(res, 200, { loggedIn: false, room: null, alert: null });
      const store = readPictoChat();
      const entry = resolveUserWatch(store, me);
      const room = entry && store.rooms[entry.roomId];
      if (!room) return send(res, 200, { loggedIn: true, room: null, alert: null });

      const msgs = Array.isArray(store.messages[room.id]) ? store.messages[room.id] : [];
      const last = msgs[msgs.length - 1];
      const isMine = last ? (last.fromId ? last.fromId === me.id : last.name === me.name) : true;
      const hasAlert = !!last && !isMine && last.id !== entry.lastSeenId
        && (!entry.lastSeenAt || String(last.date || '') > String(entry.lastSeenAt));
      const roomSummary = { id: room.id, name: room.name, secret: !!room.secret };
      if (!hasAlert) return send(res, 200, { loggedIn: true, room: roomSummary, alert: null });

      return send(res, 200, {
        loggedIn: true,
        room: roomSummary,
        alert: {
          id: last.id,
          roomId: room.id,
          roomName: room.name,
          secret: !!room.secret,
          date: last.date,
          ...(room.secret ? {} : { name: last.name, text: last.text || '', hasDrawing: !!last.drawing, hasPhoto: !!last.photo }),
        },
      });
    }

    const roomMatch = p.match(/^\/api\/pictochat\/rooms\/([a-z0-9]+)(?:\/(unlock|messages)(?:\/([a-f0-9-]{36}))?)?$/);
    if (!roomMatch) return send(res, 404, { error: 'unknown pictochat endpoint' });
    const [, roomId, action, messageId] = roomMatch;
    const store = readPictoChat();
    const room = store.rooms[roomId];
    if (!room) return send(res, 404, { error: '방을 찾을 수 없습니다' });

    if (!action && req.method === 'DELETE') {
      if (!room.secret) return send(res, 403, { error: '공개 방은 삭제할 수 없습니다' });
      const key = pinThrottleKey(req, room.id);
      const wait = pinLocked(key);
      if (wait) return send(res, 429, { error: `잠시 후 다시 시도하세요 (${wait}초)` });
      let body; try { body = JSON.parse((await readBody(req, 1024)).toString('utf8')); } catch { return send(res, 400, { error: '잘못된 JSON' }); }
      const pin = String(body?.pin ?? '');
      const ok = PIN_RE.test(pin) && crypto.timingSafeEqual(Buffer.from(hashPin(pin, room.salt), 'hex'), Buffer.from(room.pinHash, 'hex'));
      if (!ok) {
        notePinFailure(key);
        return send(res, 403, { error: '비밀번호가 틀렸습니다' });
      }
      pinFailures.delete(key);
      const fresh = readPictoChat({ mutable: true });
      if (!fresh.rooms[room.id]) return send(res, 404, { error: '방을 찾을 수 없습니다' });
      delete fresh.rooms[room.id];
      delete fresh.messages[room.id];
      for (const [userId, entry] of Object.entries(fresh.watch)) {
        if (entry?.roomId === room.id) fresh.watch[userId] = null;
      }
      writeJSON(PICTOCHAT_FILE, fresh);
      return send(res, 200, { ok: true });
    }

    if (action === 'unlock' && req.method === 'POST') {
      if (!room.secret) return send(res, 200, { token: '' });
      const key = pinThrottleKey(req, room.id);
      const wait = pinLocked(key);
      if (wait) return send(res, 429, { error: `잠시 후 다시 시도하세요 (${wait}초)` });
      let body; try { body = JSON.parse((await readBody(req, 1024)).toString('utf8')); } catch { return send(res, 400, { error: '잘못된 JSON' }); }
      const pin = String(body?.pin ?? '');
      const ok = PIN_RE.test(pin) && crypto.timingSafeEqual(Buffer.from(hashPin(pin, room.salt), 'hex'), Buffer.from(room.pinHash, 'hex'));
      if (!ok) {
        notePinFailure(key);
        return send(res, 403, { error: '비밀번호가 틀렸습니다' });
      }
      pinFailures.delete(key);
      return send(res, 200, { token: roomToken(room) });
    }

    if (action !== 'messages') return send(res, 404, { error: 'unknown pictochat endpoint' });
    if (!hasRoomAccess(room, req.headers['x-room-token'])) return send(res, 403, { error: '비밀번호가 필요합니다', locked: true });
    const msgs = Array.isArray(store.messages[room.id]) ? store.messages[room.id] : [];

    // Admins delete messages in rooms they can open (secret rooms still need the PIN).
    if (messageId) {
      if (req.method !== 'DELETE') return send(res, 405, { error: 'method not allowed' });
      if (!requireAdmin(req, res)) return;
      if (!msgs.some(m => m.id === messageId)) return send(res, 404, { error: '메시지를 찾을 수 없습니다' });
      const fresh = readPictoChat({ mutable: true });
      const prev = fresh.messages[room.id];
      fresh.messages[room.id] = prev.filter(m => m.id !== messageId);
      fresh.rooms[room.id].rev = roomRev(fresh.rooms[room.id], prev) + 1;
      writeJSON(PICTOCHAT_FILE, fresh);
      return send(res, 200, { ok: true });
    }

    if (req.method === 'GET') {
      const rawLimit = Number.parseInt(urlObj.searchParams.get('limit'), 10);
      const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 40;
      const before = urlObj.searchParams.get('before') || '';
      const after = urlObj.searchParams.get('after');
      const oldest = urlObj.searchParams.get('oldest') || '';
      const clientRevRaw = urlObj.searchParams.get('rev');

      if (me && msgs.length > 0) {
        const entry = resolveUserWatch(store, me);
        const { id: lastSeenId, date: lastSeenAt } = msgs[msgs.length - 1];
        if (entry && entry.roomId === room.id
            && (store.watch[me.id]?.lastSeenId !== lastSeenId || store.watch[me.id]?.lastSeenAt !== lastSeenAt)) {
          const fresh = readPictoChat({ mutable: true });
          fresh.watch[me.id] = { ...entry, lastSeenId, lastSeenAt };
          writeJSON(PICTOCHAT_FILE, fresh);
        }
      }

      const rev = roomRev(room, msgs);
      const latestId = msgs.length ? msgs[msgs.length - 1].id : null;
      const roomInfo = publicRoomInfo(room, msgs, true);
      const meta = { room: roomInfo, latestId, rev };
      if (before) {
        const idx = msgs.findIndex(m => m.id === before);
        if (idx <= 0) {
          return send(res, 200, { ...meta, messages: [], hasMore: false, oldestId: msgs[0]?.id || null });
        }
        const start = Math.max(0, idx - limit);
        const slice = msgs.slice(start, idx);
        return send(res, 200, { ...meta, messages: slice, hasMore: start > 0, oldestId: slice[0]?.id || null });
      }

      let start = Math.max(0, msgs.length - limit);
      if (after !== null) {
        const clientRev = clientRevRaw !== null && clientRevRaw !== '' ? Number.parseInt(clientRevRaw, 10) : NaN;
        if (Number.isInteger(clientRev)) {
          if (clientRev === rev && after === (latestId || '')) {
            return send(res, 200, { ...meta, unchanged: true });
          }
          // Each append and deletion advances rev. Only appends can account for the entire delta here.
          const afterIdx = after === '' ? -1 : msgs.findIndex(m => m.id === after);
          if ((after === '' || afterIdx !== -1) && rev - clientRev === msgs.length - (afterIdx + 1)) {
            const newMsgs = after === '' ? msgs : msgs.slice(afterIdx + 1);
            return send(res, 200, { ...meta, incremental: true, messages: newMsgs });
          }
        }
        const oldIdx = oldest ? msgs.findIndex(m => m.id === oldest) : -1;
        if (oldIdx >= 0) start = oldIdx;
        meta.sync = true;
      }
      const slice = msgs.slice(start);
      return send(res, 200, { ...meta, messages: slice, hasMore: start > 0, oldestId: slice[0]?.id || null });
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = JSON.parse((await readBody(req, 220 * 1024)).toString('utf8'));
      } catch (error) {
        return error.code === 413
          ? send(res, 413, { error: '전송 용량 초과' })
          : send(res, 400, { error: '잘못된 JSON' });
      }
      const text = typeof body?.text === 'string' ? cleanMultiline(body.text, 180) : '';
      const drawing = body?.drawing ?? '';
      if (typeof drawing !== 'string') return send(res, 400, { error: '잘못된 그림' });
      if (drawing.length > MAX_DRAWING) return send(res, 413, { error: '그림 용량 초과' });
      if (drawing && !isPictoDrawing(drawing)) return send(res, 400, { error: 'PNG 그림 필요' });
      const photo = body?.photo === undefined ? '' : body.photo;
      if (typeof photo !== 'string') return send(res, 400, { error: '잘못된 사진' });
      if (photo.length > MAX_PICTO_PHOTO) return send(res, 413, { error: '사진 용량 초과' });
      if (photo && !/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
        return send(res, 400, { error: 'WebP 또는 JPEG 사진 필요' });
      }
      if (!text && !drawing && !photo) return send(res, 400, { error: '메시지, 그림 또는 사진 필요' });
      let author;
      if (me) {
        const colorIndex = Number.isInteger(me.colorIndex) ? ((me.colorIndex % 16) + 16) % 16 : 0;
        // Any display name is allowed; an empty one falls back to the profile name.
        author = { fromId: me.id, name: clean(body?.name, 10) || me.name, colorIndex, color: DS_COLORS[colorIndex] };
      } else {
        const name = clean(body?.name, 10);
        if (!name) return send(res, 400, { error: '닉네임을 입력하세요' });
        const guestId = String(body?.clientId || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
        const color = pictoColor(name);
        author = { fromId: guestId ? 'g_' + guestId : '', name, colorIndex: DS_COLORS.indexOf(color), color };
      }
      const message = { id: crypto.randomUUID(), room: room.id, ...author, text, drawing, photo, date: new Date().toISOString() };
      const fresh = readPictoChat({ mutable: true });
      if (!fresh.rooms[room.id]) return send(res, 404, { error: '방을 찾을 수 없습니다' });
      const prev = Array.isArray(fresh.messages[room.id]) ? fresh.messages[room.id] : [];
      fresh.messages[room.id] = [...prev, message];
      fresh.rooms[room.id].rev = roomRev(fresh.rooms[room.id], prev) + 1;
      if (me) {
        fresh.watch[me.id] = { roomId: room.id, lastSentId: message.id, lastSeenId: message.id, lastSeenAt: message.date, updatedAt: message.date };
      }
      writeJSON(PICTOCHAT_FILE, fresh);
      return send(res, 201, { message, watchedRoomId: me ? room.id : null, rev: fresh.rooms[room.id].rev });
    }
    return send(res, 405, { error: 'method not allowed' });
  }

  // Only public messages belong in Plaza. Never expose room tokens or guest IDs.
  if (p === '/api/pictochat-feed' && req.method === 'GET') {
    const msgs = readPictoChat().messages.public || [];
    return send(res, 200, msgs.slice(-24).map(({ name, color, text, date, drawing, photo }) =>
      ({ name, color, text, date, drawing: drawing || undefined, photo: photo || undefined })));
  }

  // Guestbook ------------------------------------------------------------
  if (p === '/api/guestbook' && req.method === 'GET') {
    return send(res, 200, readJSON('guestbook.json', seedGuestbook()).slice().reverse());
  }
  const gbDel = p.match(/^\/api\/guestbook\/([a-zA-Z0-9_-]+)$/);
  if (gbDel && req.method === 'DELETE') {
    if (!requireAdmin(req, res)) return;
    const list = readJSON('guestbook.json', seedGuestbook());
    if (!list.some(g => g.id === gbDel[1])) return send(res, 404, { error: '글을 찾을 수 없습니다' });
    writeJSON('guestbook.json', list.filter(g => g.id !== gbDel[1]));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/guestbook' && req.method === 'POST') {
    let body; try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const name = clean(body.name, 20), text = cleanMultiline(body.text, 500);
    if (!name || !text) return send(res, 400, { error: '이름과 내용 필요' });
    const list = readJSON('guestbook.json', seedGuestbook());
    const entry = { id: Date.now().toString(36), name, text, mood: clean(body.mood, 4) || '☁', date: new Date().toISOString() };
    list.push(entry); writeJSON('guestbook.json', list);
    return send(res, 201, entry);
  }

  // One-line comments (일촌평) -------------------------------------------
  if (p === '/api/ilchon' && req.method === 'GET') {
    return send(res, 200, readJSON('ilchon.json', seedIlchon()).slice(-12).reverse());
  }
  if (p === '/api/ilchon' && req.method === 'POST') {
    let body; try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const name = clean(body.name, 12), text = clean(body.text, 60);
    if (!name || !text) return send(res, 400, { error: '이름과 내용 필요' });
    const list = readJSON('ilchon.json', seedIlchon());
    const entry = { id: Date.now().toString(36), name, text, date: new Date().toISOString() };
    list.push(entry); writeJSON('ilchon.json', list.slice(-200));
    return send(res, 201, entry);
  }

  // Visitor counter -----------------------------------------------------
  // "접속 중" gadget: logged-in profiles with the site open. Clients ping every 30 s; a profile
  // drops off 75 s after its last ping (closed tab, sleeping phone) or at once on logout.
  if (p === '/api/presence') {
    const me = getSessionUser(req);
    const now = Date.now();
    if (me && req.method === 'POST') presence.set(me.id, now);
    if (me && req.method === 'DELETE') presence.delete(me.id);
    for (const [id, seen] of presence) if (now - seen > PRESENCE_TTL) presence.delete(id);
    const online = [...presence.keys()].map(getAccountById).filter(Boolean)
      .map(a => { const { id, name, colorIndex } = sanitize(a); return { id, name, colorIndex }; })
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    return send(res, 200, { online });
  }

  if (p === '/api/visit' && req.method === 'POST') {
    return await recordVisit(req, res);
  }
  if (p === '/api/visit/ping' && req.method === 'POST') {
    return await recordVisitPing(req, res);
  }
  if (p === '/api/admin/visits' && req.method === 'GET') {
    if (!requireAdmin(req, res)) return;
    return send(res, 200, visitStats(urlObj.searchParams.get('days')));
  }
  return send(res, 404, { error: 'unknown api' });
}

function seedIlchon() {
  return [];
}

function seedGuestbook() {
  return [];
}

const COMPRESSIBLE_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml']);
const compressedCache = new Map();
const MAX_COMPRESSED_CACHE = 64;

function chooseEncoding(req) {
  const ae = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/i.test(ae)) return 'br';
  if (/\bgzip\b/i.test(ae)) return 'gzip';
  return '';
}

function cacheCompressed(key, buf) {
  if (compressedCache.size >= MAX_COMPRESSED_CACHE) {
    const firstKey = compressedCache.keys().next().value;
    compressedCache.delete(firstKey);
  }
  compressedCache.set(key, buf);
}

function serveFile(res, file, req, albumPhoto = false) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'text/plain');
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const etag = `"${st.size}-${st.mtimeMs}"`;

    // Support HTTP Range for video/audio streaming (chunk open-ended video ranges & abort cleanly on seek)
    const range = req.headers.range;
    const isMedia = ext === '.mp4' || ext === '.webm' || ext === '.ogg' || ext === '.mp3';
    if (range && isMedia) {
      const m = range.match(/^bytes=(\d*)-(\d*)$/);
      if (m && (m[1] || m[2])) {
        const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
        const maxChunk = 4 * 1024 * 1024;
        const end = m[1] && m[2]
          ? Math.min(Number(m[2]), st.size - 1)
          : Math.min(start + maxChunk - 1, st.size - 1);
        if (start > end || start >= st.size) {
          res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
          return res.end();
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': type,
          ETag: etag,
          'Cache-Control': 'public, max-age=86400',
        });
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(file, { start, end });
        res.on('close', () => stream.destroy());
        stream.on('error', () => { if (!res.writableEnded) res.end(); });
        return stream.pipe(res);
      }
    }

    if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
    const isAsset = /\.(jpg|jpeg|png|gif|webp|svg|mp4|webm|ogg|woff2?|ttf|wasm|dat)$/i.test(file);
    const cacheControl = albumPhoto ? 'private, no-store' : isAsset ? 'public, max-age=86400' : 'no-cache';

    // Compress text assets (HTML/JS/CSS/SVG/JSON) with br/gzip + bounded in-memory cache.
    const enc = COMPRESSIBLE_EXT.has(ext) && st.size >= 1024 && st.size <= 2 * 1024 * 1024 ? chooseEncoding(req) : '';
    if (enc) {
      const cacheKey = `${file}|${etag}|${enc}`;
      const hit = compressedCache.get(cacheKey);
      const writeCompressed = compressed => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Encoding': enc,
          'Content-Length': compressed.length,
          Vary: 'Accept-Encoding',
          ETag: etag,
          'Cache-Control': cacheControl,
        });
        if (req.method === 'HEAD') return res.end();
        res.end(compressed);
      };
      if (hit) return writeCompressed(hit);
      fsp.readFile(file).then(raw => {
        const cb = (zErr, out) => {
          if (zErr || !out) {
            if (res.writableEnded || res.destroyed) return;
            res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, ETag: etag, 'Cache-Control': cacheControl });
            if (req.method === 'HEAD') return res.end();
            return res.end(raw);
          }
          cacheCompressed(cacheKey, out);
          writeCompressed(out);
        };
        if (enc === 'br') zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, cb);
        else zlib.gzip(raw, { level: 6 }, cb);
      }).catch(() => {
        if (!res.headersSent) send(res, 404, 'Not found', 'text/plain');
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Cache-Control': cacheControl,
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file);
    res.on('close', () => stream.destroy());
    stream.on('error', () => { if (!res.writableEnded) res.end(); });
    stream.pipe(res);
  });
}

// ---- crawlers -------------------------------------------------------------------
// Private hobby site: no search indexing anywhere, and AI scrapers are refused outright
// (robots.txt asks politely; the User-Agent check stops the ones that ignore it).
const AI_BOTS = [
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai',
  'Claude-Web', 'Google-Extended', 'Google-CloudVertexBot', 'GoogleOther', 'CCBot', 'PerplexityBot',
  'Perplexity-User', 'Bytespider', 'Applebot-Extended', 'meta-externalagent', 'meta-externalfetcher',
  'FacebookBot', 'Amazonbot', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot', 'ImagesiftBot',
  'Omgilibot', 'Omgili', 'YouBot', 'AI2Bot', 'Ai2Bot-Dolma', 'DuckAssistBot', 'MistralAI-User',
  'PetalBot', 'Timpibot', 'VelenPublicWebCrawler', 'Webzio-Extended', 'Kangaroo Bot', 'img2dataset',
  'Scrapy', 'TikTokSpider', 'PanguBot', 'SemrushBot-OCOB', 'Brightbot', 'QualifiedBot', 'iaskspider',
  'MistralAI-Bot', 'GrokBot', 'Grok-User', 'DeepSeekBot', 'PhindBot', 'KagiBot', 'Firecrawl', 'Crawl4AI',
];
const AI_BOT_RE = new RegExp(AI_BOTS.map(b => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
const SCANNER_UA_RE = /\b(?:zgrab2?|CensysInspect|Shodan|Nuclei|Nikto|Masscan|sqlmap|Nmap)\b/i;
const BOT_UA_RE = new RegExp([
  'Googlebot|Google-InspectionTool|AdsBot-Google|Mediapartners-Google|Bingbot|BingPreview|msnbot',
  String.raw`Yandex|Baiduspider|DuckDuckBot|Yeti|\b(?:Naver(?:Bot)?|Daum(?:oa|Bot)?)\b|Applebot|Slurp|Sogou|Exabot|SeznamBot|archive\.org_bot|ia_archiver`,
  'AhrefsBot|SemrushBot|MJ12bot|DotBot|BLEXBot|Screaming[ -]?Frog|DataForSeoBot|SerpstatBot',
  'HeadlessChrome|Playwright|Puppeteer|Selenium|PhantomJS|Cypress|Chrome-Lighthouse|HtmlUnit',
  String.raw`\b(?:curl|wget|Java|Line)/|python-requests|python-urllib|Go-http-client|axios|aiohttp|okhttp|libwww-perl|node-fetch|undici|PostmanRuntime|^node$`,
  SCANNER_UA_RE.source,
  'Expander|Netcraft|Dataprovider|UptimeRobot|Pingdom|StatusCake|Site24x7|Better Uptime|Checkly',
  'facebookexternalhit|Twitterbot|Discordbot|Slackbot|TelegramBot|WhatsApp|LinkedInBot|KakaoTalk-Scrap',
  'SkypeUriPreview|Pinterestbot|redditbot|Quora Link Preview|Iframely|Embedly|MicrosoftPreview',
  String.raw`\b(?:bot|crawler|spider|scraper|headless)\b`,
].join('|'), 'i');
const ROBOTS_TXT = AI_BOTS.map(b => `User-agent: ${b}\nDisallow: /\n`).join('\n')
  // Search engines may fetch pages only to read the noindex header; nothing gets listed.
  + '\nUser-agent: *\nAllow: /\n';

const VISIT_LOG = path.join(DATA, 'visit-log.jsonl');
const KST_OFFSET = 9 * 3600_000;
const COOKIELESS_WINDOW = 10 * 60_000;
const VISITOR_DOMAIN = 'withoutuitsawasteoftime.com';
const cookielessVisits = new Map();
const blockedVisitIps = new Set();
let blockedVisitMinute = -1;
let visitLogWrites = 0;

const VISIT_BROWSERS = [
  ['Samsung', /SamsungBrowser/i],
  ['Whale', /Whale\//i],
  ['Edge', /Edg(?:e|A|iOS)?\//i],
  ['Opera', /(?:OPR|OPiOS|Opera)\//i],
  ['Firefox', /(?:Firefox|FxiOS)\//i],
  ['Chrome', /(?:Chrome|Chromium|CriOS)\//i],
  ['Safari', /Safari\//i],
];
const VISIT_SYSTEMS = [
  ['Windows', /Windows/i],
  ['iOS', /iPhone|iPad|iPod/i],
  ['Android', /Android/i],
  ['macOS', /Macintosh|Mac OS X/i],
  ['Linux', /Linux/i],
];

setInterval(() => {
  const cutoff = Date.now() - COOKIELESS_WINDOW;
  for (const [ip, hits] of cookielessVisits) {
    if (hits.at(-1) <= cutoff) cookielessVisits.delete(ip);
  }
}, COOKIELESS_WINDOW).unref();

function clientIp(req) {
  const forwarded = (req.headers['x-forwarded-for'] || '').split(',', 1)[0].trim().replace(/^::ffff:/i, '');
  if (net.isIP(forwarded)) return forwarded;
  return (req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
}

function visitId(req) {
  return /(?:^|;\s*)aero_vid=([a-f0-9]{32})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
}

function botVisitor(botReason) {
  return { bot: true, botReason, browser: 'Bot', os: 'Bot', device: 'bot' };
}

function isCookielessBurst(ip) {
  const ts = Date.now();
  const hits = (cookielessVisits.get(ip) || []).filter(hit => ts - hit < COOKIELESS_WINDOW);
  hits.push(ts);
  cookielessVisits.set(ip, hits.slice(-3));
  return hits.length >= 3;
}

// Called for POST /api/visit after the path has been normalized by the HTTP handler.
function classifyVisitor(req, hasCookie, ip) {
  const ua = (req.headers['user-agent'] || '').trim();
  const burst = !hasCookie && isCookielessBurst(ip);
  if (!ua) return botVisitor('no-ua');
  if (AI_BOT_RE.test(ua)) return botVisitor('ai-bot');
  if (BOT_UA_RE.test(ua)) return botVisitor('bot-ua');
  if (/HeadlessChrome/i.test(req.headers['sec-ch-ua'] || '')) return botVisitor('headless');
  if (!req.headers['accept-language']?.trim()) return botVisitor('no-lang');
  if (req.headers['sec-fetch-site']?.toLowerCase() === 'cross-site') return botVisitor('cross-site');
  if (burst) return botVisitor('cookieless-burst');

  const browser = VISIT_BROWSERS.find(([, pattern]) => pattern.test(ua))?.[0] || 'Other';
  const os = VISIT_SYSTEMS.find(([, pattern]) => pattern.test(ua))?.[0] || 'Other';
  const device = os === 'iOS' || os === 'Android' || /Mobile|Tablet/i.test(ua) ? 'mobile' : 'desktop';
  return { bot: false, botReason: null, browser, os, device };
}

function sanitizedReferer(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return (url.origin + url.pathname).slice(0, 200);
  } catch {}
  return '';
}

function logVisit(req, { ts, ip, visitor, isNew, counted, blocked, sid = null, client = null, vh = null }) {
  try {
    const kst = new Date(ts + KST_OFFSET);
    const entry = {
      ts, day: kst.toISOString().slice(0, 10), hour: kst.getUTCHours(), ip,
      ua: (req.headers['user-agent'] || '').slice(0, 240),
      ...visitor,
      // POST /api/visit의 Referer는 항상 이 사이트 자신이라, 실제 유입 경로는 클라이언트가 보낸 document.referrer를 씁니다.
      referer: client?.ref || sanitizedReferer(req.headers.referer),
      host: (req.headers.host || '').slice(0, 255),
      user: getSessionUser(req)?.name || null,
      isNew, counted, blocked,
      lang: acceptLang(req),
      geo: geoip.lookup(ip),
      ...(sid ? { sid } : {}),
      ...(vh ? { vh } : {}),
      ...(client ? { client } : {}),
    };
    const line = JSON.stringify(entry) + '\n';
    const shouldRotate = visitLogWrites++ % 50 === 0;
    void fsp.appendFile(VISIT_LOG, line, { mode: 0o600 }).then(async () => {
      if (!shouldRotate) return;
      const log = await fsp.readFile(VISIT_LOG);
      const lines = log.toString('utf8').trimEnd().split('\n');
      if (log.length > 2 * 1024 * 1024 || lines.length > 5000) {
        const tmp = `${VISIT_LOG}.${process.pid}.tmp`;
        await fsp.writeFile(tmp, lines.slice(-3000).join('\n') + '\n', { mode: 0o600 });
        await fsp.rename(tmp, VISIT_LOG);
      }
    }).catch(error => {
      console.error('Visit log write failed', error);
    });
  } catch (error) {
    console.error('Visit log write failed', error);
  }
}

function logBlockedVisit(req, reason) {
  const ts = Date.now();
  const minute = Math.floor(ts / 60_000);
  if (minute !== blockedVisitMinute) {
    blockedVisitMinute = minute;
    blockedVisitIps.clear();
  }
  const ip = clientIp(req);
  if (blockedVisitIps.has(ip) || blockedVisitIps.size >= 300) return;
  blockedVisitIps.add(ip);
  logVisit(req, { ts, ip, visitor: botVisitor(reason), isNew: !visitId(req), counted: false, blocked: true });
}

function visitCounter(day) {
  const v = readJSON('visits.json', { total: 0, today: 0, day: '' });
  if (v.day !== day) {
    v.day = day;
    v.today = 0;
    v.seen = [];
    v.seenIpUa = [];
  }
  if (!Array.isArray(v.seen)) v.seen = [];
  if (!Array.isArray(v.seenIpUa)) v.seenIpUa = [];
  return v;
}

function visitHash(value) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function setVisitCookie(req, res, vid) {
  const host = (req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const domain = host === VISITOR_DOMAIN || host.endsWith('.' + VISITOR_DOMAIN) ? '; Domain=' + VISITOR_DOMAIN : '';
  const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `aero_vid=${vid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}${domain}`);
}

// --- 방문 세션 (탭 하나 = 세션 하나): 체류 시간·활동·열어 본 창 -----------------------------
// 클라이언트가 sessionStorage에 sid를 만들고, 첫 방문 POST /api/visit에 기기 정보를 함께 보낸 뒤
// 30초마다·탭을 숨길 때 POST /api/visit/ping으로 누적 시간을 보냅니다. 값은 항상 최댓값으로만 갱신.
const VISIT_SESSIONS_FILE = path.join(DATA, 'visit-sessions.json');
const VISIT_SESSION_KEEP = 30 * 86_400_000;
const VISIT_SESSION_MAX = 4000;
const SID_RE = /^[a-z0-9]{16,40}$/;
const APP_RE = /^[a-z0-9_-]{1,24}$/i;
const visitSessions = new Map();
let visitSessionsDirty = false;
try {
  for (const s of JSON.parse(fs.readFileSync(VISIT_SESSIONS_FILE, 'utf8'))) if (s?.sid) visitSessions.set(s.sid, s);
} catch {}

function saveVisitSessions(sync = false) {
  if (!visitSessionsDirty) return;
  visitSessionsDirty = false;
  const cutoff = Date.now() - VISIT_SESSION_KEEP;
  for (const [sid, s] of visitSessions) if (s.last < cutoff) visitSessions.delete(sid);
  const list = [...visitSessions.values()].sort((a, b) => a.last - b.last).slice(-VISIT_SESSION_MAX);
  if (list.length < visitSessions.size) {
    visitSessions.clear();
    for (const s of list) visitSessions.set(s.sid, s);
  }
  const payload = JSON.stringify(list);
  const tmp = `${VISIT_SESSIONS_FILE}.${process.pid}.tmp`;
  if (sync) {
    try { fs.writeFileSync(tmp, payload, { mode: 0o600 }); fs.renameSync(tmp, VISIT_SESSIONS_FILE); } catch {}
    return;
  }
  fsp.writeFile(tmp, payload, { mode: 0o600 }).then(() => fsp.rename(tmp, VISIT_SESSIONS_FILE))
    .catch(error => console.error('Visit session write failed', error));
}
setInterval(saveVisitSessions, 15_000).unref();

const clip = (value, limit) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ').trim().slice(0, limit) || null
  : null;
const finiteIn = (value, min, max) => (Number.isFinite(value) && value >= min && value <= max ? value : null);

function acceptLang(req) {
  return clip(String(req.headers['accept-language'] || '').split(',', 1)[0], 24);
}

// 클라이언트가 보낸 기기·브라우저 정보. 모르는 키는 버리고 길이·범위를 제한합니다.
function sanitizeClient(body) {
  if (!body || typeof body !== 'object') return null;
  const ref = sanitizedReferer(body.ref);
  const out = {
    lang: clip(body.lang, 24), langs: clip(body.langs, 80), tz: clip(body.tz, 48),
    screen: clip(body.screen, 24), vp: clip(body.vp, 24), dpr: finiteIn(body.dpr, 0.1, 10),
    cores: finiteIn(body.cores, 1, 512), mem: finiteIn(body.mem, 0.1, 1024), touch: finiteIn(body.touch, 0, 64),
    platform: clip(body.platform, 40), model: clip(body.model, 60), osVer: clip(body.osVer, 24),
    gpu: clip(body.gpu, 120), net: clip(body.net, 12), downlink: finiteIn(body.downlink, 0, 10_000),
    rtt: finiteIn(body.rtt, 0, 60_000), saveData: body.saveData === true || null,
    dark: typeof body.dark === 'boolean' ? body.dark : null, pwa: body.pwa === true || null,
    ref: ref && !/^https?:\/\/(?:www\.)?withoutuitsawasteoftime\.com\//i.test(ref) ? ref : null,
    landing: clip(body.landing, 200),
  };
  for (const k of Object.keys(out)) if (out[k] === null) delete out[k];
  return Object.keys(out).length ? out : null;
}

async function readSmallJson(req) {
  try {
    const buf = await readBody(req, 4096);
    return buf.length ? JSON.parse(buf.toString('utf8')) : null;
  } catch { return null; }
}

function touchVisitSession(req, sid, ip, ts) {
  let s = visitSessions.get(sid);
  if (!s) {
    s = { sid, ip, ips: [ip], start: ts, last: ts, active: 0, open: 0, busy: 0, acts: 0, loads: 0, apps: [], ua: (req.headers['user-agent'] || '').slice(0, 240) };
    visitSessions.set(sid, s);
  }
  s.last = ts;
  if (ip && !s.ips.includes(ip) && s.ips.length < 8) s.ips.push(ip); // 모바일이 Wi-Fi↔LTE를 오가면 IP가 바뀜
  s.ip = ip || s.ip;
  const user = getSessionUser(req)?.name;
  if (user) s.user = user;
  visitSessionsDirty = true;
  return s;
}

async function recordVisitPing(req, res) {
  const body = await readSmallJson(req);
  const ua = req.headers['user-agent'] || '';
  const sid = typeof body?.sid === 'string' ? body.sid : '';
  if (!SID_RE.test(sid) || !ua || BOT_UA_RE.test(ua) || AI_BOT_RE.test(ua)) return send(res, 204, '');
  const ts = Date.now();
  const s = touchVisitSession(req, sid, clientIp(req), ts);
  // 누적값은 클라이언트가 탭 단위로 유지 → 서버는 더 큰 값만 받습니다(같은 핑이 두 번 와도 안전).
  for (const key of ['active', 'open', 'busy']) {
    const v = finiteIn(body[key], 0, 7 * 86_400_000);
    if (v !== null) s[key] = Math.max(s[key] || 0, Math.round(v));
  }
  const acts = finiteIn(body.acts, 0, 1e7);
  if (acts !== null) s.acts = Math.max(s.acts || 0, Math.round(acts));
  const loads = finiteIn(body.loads, 0, 1e5);
  if (loads !== null) s.loads = Math.max(s.loads || 0, Math.round(loads));
  if (Array.isArray(body.apps)) {
    for (const app of body.apps.slice(0, 40)) {
      if (typeof app === 'string' && APP_RE.test(app) && !s.apps.includes(app) && s.apps.length < 24) s.apps.push(app);
    }
  }
  if (!s.client) {
    const client = sanitizeClient(body.client);
    if (client) s.client = client;
  }
  if (body.end === true) s.ended = ts;
  return send(res, 204, '');
}

async function recordVisit(req, res) {
  const body = await readSmallJson(req); // 먼저 읽어 둠: 아래 카운터 갱신 사이에 await가 끼지 않게
  const sid = typeof body?.sid === 'string' && SID_RE.test(body.sid) ? body.sid : null;
  const client = sanitizeClient(body);
  const ts = Date.now();
  const day = new Date(ts + KST_OFFSET).toISOString().slice(0, 10);
  const v = visitCounter(day);
  const ip = clientIp(req);
  let vid = visitId(req);
  const isNew = !vid;
  const visitor = classifyVisitor(req, !isNew, ip);
  let counted = false;

  if (!visitor.bot) {
    if (isNew) vid = crypto.randomBytes(16).toString('hex');
    const cookieKey = visitHash(vid);
    const ipUaKey = visitHash(ip + '|' + (req.headers['user-agent'] || ''));
    const seenCookie = v.seen.includes(cookieKey);
    const seenIpUa = v.seenIpUa.includes(ipUaKey);
    counted = !seenCookie && !seenIpUa;
    if (counted) {
      v.today++;
      v.total++;
    }
    // Remember both identities even when one of them already prevented a count.
    if (!seenCookie) v.seen.push(cookieKey);
    if (!seenIpUa) v.seenIpUa.push(ipUaKey);
    if (!seenCookie || !seenIpUa) writeJSON('visits.json', v);
    if (isNew) setVisitCookie(req, res, vid);
  }

  const vh = vid ? visitHash(vid) : null; // 같은 브라우저(쿠키)를 세션끼리 잇는 용도. 원래 값은 남기지 않음
  if (!visitor.bot && sid) {
    const s = touchVisitSession(req, sid, ip, ts);
    if (client) s.client = { ...s.client, ...client };
    if (vh) s.vh = vh;
    s.isNew = s.isNew ?? isNew;
  }
  logVisit(req, { ts, ip, visitor, isNew, counted, blocked: false, sid: visitor.bot ? null : sid, client: visitor.bot ? null : client, vh });
  return send(res, 200, { total: v.total, today: v.today, day: v.day });
}

function readVisitLog() {
  let log;
  try {
    log = fs.readFileSync(VISIT_LOG, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = [];
  for (const line of log.trim().split('\n')) {
    if (!line) continue;
    try {
      const entry = JSON.parse(line);
      if (Number.isFinite(entry?.ts) && typeof entry.day === 'string' && typeof entry.bot === 'boolean'
          && Number.isInteger(entry.hour) && entry.hour >= 0 && entry.hour < 24) entries.push(entry);
    } catch {} // A partial line should not hide the rest of the log.
  }
  return entries;
}

function topVisitCounts(counts, field) {
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key, count]) => ({ [field]: key, count }));
}

// UA에서 더 뽑을 수 있는 것: OS·브라우저 버전, 앱 내 브라우저(카카오톡 등), 안드로이드 기종 코드.
const IN_APP_BROWSERS = [
  ['카카오톡', /KAKAOTALK/i], ['인스타그램', /Instagram/i], ['페이스북', /FBAN|FBAV|FB_IAB/i],
  ['네이버', /NAVER\(inapp|NAVER\//i], ['라인', /\bLine\//i], ['에브리타임', /everytime/i],
  ['디스코드', /Discord/i], ['텔레그램', /Telegram/i], ['X(트위터)', /Twitter/i], ['당근', /daangn/i],
  ['밴드', /BAND\//i], ['틱톡', /musical_ly|TikTok|BytedanceWebview/i], ['슬랙', /Slack/i],
];
function uaDetail(ua = '') {
  const pick = re => re.exec(ua)?.[1]?.replace(/_/g, '.') || null;
  const osVer = pick(/iPhone OS ([\d_]+)/) || pick(/CPU OS ([\d_]+)/) || pick(/Android ([\d.]+)/)
    || pick(/Mac OS X ([\d_.]+)/) || pick(/CrOS \S+ ([\d.]+)/)
    || ({ '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7' })[pick(/Windows NT ([\d.]+)/)] || null;
  const browserVer = pick(/(?:SamsungBrowser|Whale|Edg[AeiOS]*|OPR|Firefox|FxiOS|CriOS)\/([\d]+)/)
    || pick(/Chrome\/(\d+)/) || pick(/Version\/([\d.]+).*Safari/);
  const app = IN_APP_BROWSERS.find(([, re]) => re.test(ua))?.[0] || null;
  let model = /Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?[;)]/i.exec(ua)?.[1]?.trim() || null;
  if (model === 'K' || /^wv$/i.test(model || '')) model = null; // UA 축소(Chrome 110+)로 가려진 기종
  if (!model && /iPad/.test(ua)) model = 'iPad';
  else if (!model && /iPhone/.test(ua)) model = 'iPhone';
  return { osVer, browserVer, app, model };
}

// 한국 통신사 ASN → 알기 쉬운 이름과 망 종류. 모바일망이면 LTE/5G로 접속한 것.
const KR_CARRIERS = {
  9644: ['SKT', 'mobile'], 17853: ['LG U+', 'mobile'], 4766: ['KT', 'mixed'], 9318: ['SK브로드밴드', 'wired'],
  17858: ['LG U+', 'wired'], 3786: ['LG U+(데이콤)', 'wired'], 9286: ['KT', 'wired'], 10036: ['딜라이브', 'wired'],
  38091: ['LG헬로비전', 'wired'], 17839: ['LG헬로비전', 'wired'], 9848: ['세종텔레콤', 'wired'], 9457: ['딜라이브', 'wired'],
  4670: ['신세계아이앤씨', 'wired'], 9768: ['KT', 'wired'], 23574: ['KT', 'wired'], 17840: ['티브로드', 'wired'],
  1237: ['KREONET(연구망)', 'research'], 17579: ['KREONET(연구망)', 'research'], 9270: ['KOREN(연구망)', 'research'],
};
const CLOUD_ASNS = new Set([14618, 16509, 396982, 15169, 8075, 14061, 393406, 24940, 16276, 20473, 63949, 20940,
  31898, 45102, 132203, 13335, 54113, 12876, 16265, 28753, 30633, 7203, 36351, 51167, 9009, 33425, 37963, 38365]);
const CLOUD_ORG_RE = /\b(?:aws|amazon|google cloud|azure|microsoft|oracle|alibaba|aliyun|tencent|digital\s?ocean|hetzner|ovh|vultr|choopa|linode|akamai|cloudflare|fastly|scaleway|leaseweb|contabo|m247|coreweave|data ?cent(?:er|re)|hosting|servers?\b|cloud)\b/i;
function networkInfo(geo) {
  if (!geo?.asn && !geo?.org) return null;
  const [name, kind] = KR_CARRIERS[geo.asn] || [geo.org, null];
  const cloud = CLOUD_ASNS.has(geo.asn) || (!KR_CARRIERS[geo.asn] && CLOUD_ORG_RE.test(geo.org || ''));
  return { name, kind: kind || (cloud ? 'cloud' : null) };
}

const selfReferer = ref => !ref || /^https?:\/\/(?:www\.)?withoutuitsawasteoftime\.com\//i.test(ref)
  || /^https?:\/\/(?:localhost|127\.0\.0\.1|172\.19\.0\.2|217\.142\.252\.226)(?::\d+)?\//.test(ref);

function addCount(map, key, n = 1) { if (key) map.set(key, (map.get(key) || 0) + n); }
const countList = (map, limit = 8) => [...map].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, count]) => ({ name, count }));

function sessionView(s) {
  return {
    sid: s.sid, start: s.start, last: s.last, ended: s.ended || null, ip: s.ip, ips: s.ips?.length > 1 ? s.ips : undefined,
    active: s.active || 0, open: s.open || 0, busy: s.busy || 0, acts: s.acts || 0, loads: s.loads || 0,
    apps: s.apps || [], user: s.user || null, isNew: s.isNew ?? null, client: s.client || null, vh: s.vh || null,
  };
}

// IP별 방문자 묶음: 방문 기록(로그) + 세션(체류 시간) + 위치·통신사 + 기기 정보.
function visitorsByIp(entries, sessions, fromTs) {
  const byIp = new Map();
  const get = ip => {
    let g = byIp.get(ip);
    if (!g) {
      g = { ip, first: Infinity, last: 0, visits: 0, counted: 0, botHits: 0, blocked: 0, users: new Set(), browsers: new Set(),
        clients: new Map(), referers: new Map(), botReasons: new Map(), hours: new Map(), days: new Set(), sessions: [], hosts: new Set(), langs: new Set() };
      byIp.set(ip, g);
    }
    return g;
  };
  for (const e of entries) {
    if (e.ts < fromTs || !e.ip) continue;
    const g = get(e.ip);
    g.first = Math.min(g.first, e.ts);
    g.last = Math.max(g.last, e.ts);
    g.days.add(e.day);
    if (e.bot) {
      g.botHits++;
      if (e.blocked) g.blocked++;
      addCount(g.botReasons, e.botReason);
      if (!g.lastBotUa && e.ua) g.lastBotUa = e.ua;
      continue;
    }
    g.visits++;
    if (e.counted) g.counted++;
    if (e.user) g.users.add(e.user);
    if (e.vh) g.browsers.add(e.vh);
    if (e.lang) g.langs.add(e.lang);
    if (e.host) g.hosts.add(e.host);
    addCount(g.hours, e.hour);
    const d = uaDetail(e.ua);
    const label = [d.model && d.model !== 'iPhone' && d.model !== 'iPad' ? d.model : (d.model || null),
      [e.os, d.osVer].filter(Boolean).join(' '), [e.browser, d.browserVer].filter(Boolean).join(' '), d.app && `${d.app} 앱`]
      .filter(Boolean).join(' · ');
    addCount(g.clients, label || e.ua?.slice(0, 60) || '알 수 없음');
    const ref = selfReferer(e.referer) ? null : e.referer;
    addCount(g.referers, ref || '직접 접속');
    if (!g.ua || e.ts >= g.uaTs) { g.ua = e.ua; g.uaTs = e.ts; g.device = e.device; }
  }
  for (const s of sessions) {
    if (s.last < fromTs) continue;
    for (const ip of s.ips?.length ? s.ips : [s.ip]) {
      if (!ip) continue;
      const g = get(ip);
      g.sessions.push(s);
      g.first = Math.min(g.first, s.start);
      g.last = Math.max(g.last, s.last);
      if (s.user) g.users.add(s.user);
      if (s.vh) g.browsers.add(s.vh);
      if (!g.ua && s.ua) { g.ua = s.ua; g.uaTs = s.start; }
    }
  }
  return [...byIp.values()].map(g => {
    const geo = geoip.lookup(g.ip);
    const sess = g.sessions.sort((a, b) => b.start - a.start);
    const active = sess.reduce((n, s) => n + (s.active || 0), 0);
    const open = sess.reduce((n, s) => n + (s.open || 0), 0);
    const busy = sess.reduce((n, s) => n + (s.busy || 0), 0);
    const apps = new Map();
    for (const s of sess) for (const a of s.apps || []) addCount(apps, a);
    const client = sess.find(s => s.client)?.client || null;
    const human = g.visits > 0 || sess.length > 0;
    return {
      ip: g.ip, kind: human ? 'human' : g.blocked ? 'blocked' : 'bot', geo, network: networkInfo(geo),
      first: g.first === Infinity ? null : g.first, last: g.last, days: g.days.size,
      visits: g.visits, counted: g.counted, botHits: g.botHits, blocked: g.blocked,
      users: [...g.users], browsers: g.browsers.size, langs: [...g.langs], hosts: [...g.hosts],
      clients: countList(g.clients, 5), referers: countList(g.referers, 5), botReasons: countList(g.botReasons, 5),
      hours: [...g.hours].sort((a, b) => a[0] - b[0]).map(([hour, count]) => ({ hour, count })),
      apps: countList(apps, 12), active, open, busy, sessionCount: sess.length,
      acts: sess.reduce((n, s) => n + (s.acts || 0), 0),
      ua: g.ua || g.lastBotUa || null, uaDetail: uaDetail(g.ua || ''), device: g.device || null, client,
      sessions: sess.slice(0, 15).map(sessionView),
    };
  }).sort((a, b) => (b.kind === 'human') - (a.kind === 'human') || b.last - a.last);
}

function visitStats(daysParam) {
  const requestedDays = Number(daysParam?.trim() || 7);
  const days = Number.isFinite(requestedDays) ? Math.max(1, Math.min(30, Math.trunc(requestedDays))) : 7;
  const kst = Date.now() + KST_OFFSET;
  const daily = Array.from({ length: days }, (_, index) => ({
    day: new Date(kst - (days - index - 1) * 86_400_000).toISOString().slice(0, 10), human: 0, bot: 0, blocked: 0,
  }));
  const today = daily.at(-1);
  const v = visitCounter(today.day);
  const byDay = new Map(daily.map(entry => [entry.day, entry]));
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, human: 0, bot: 0 }));
  const devices = { desktop: 0, mobile: 0, bot: 0 };
  const humanIps = new Set();
  const referers = new Map();
  const bots = new Map();
  const countries = new Map();
  const networks = new Map();
  const cities = new Map();
  const entries = readVisitLog();
  // 기간 시작 = 첫 날 KST 00:00
  const fromTs = Date.parse(daily[0].day + 'T00:00:00Z') - KST_OFFSET;
  const todayTs = Date.parse(today.day + 'T00:00:00Z') - KST_OFFSET;

  for (const entry of entries) {
    const day = byDay.get(entry.day);
    if (!day) continue;
    if (entry.bot) {
      day.bot++;
      if (entry.blocked) day.blocked++;
      devices.bot++;
      bots.set(entry.botReason, (bots.get(entry.botReason) || 0) + 1);
      if (day === today) hourly[entry.hour].bot++;
    } else {
      day.human++;
      if (entry.device === 'desktop' || entry.device === 'mobile') devices[entry.device]++;
      const referer = selfReferer(entry.referer) ? '직접 접속' : entry.referer;
      referers.set(referer, (referers.get(referer) || 0) + 1);
      const geo = entry.geo || geoip.lookup(entry.ip);
      addCount(countries, geo?.country);
      addCount(cities, geo?.city && [geo.city, geo.region].filter(Boolean).join(', '));
      addCount(networks, networkInfo(geo)?.name);
      if (day === today) {
        hourly[entry.hour].human++;
        if (entry.ip) humanIps.add(entry.ip);
      }
    }
  }

  const sessions = [...visitSessions.values()].filter(s => s.last >= fromTs);
  const todaySessions = sessions.filter(s => s.last >= todayTs && (s.active || 0) > 0);
  const avg = list => (list.length ? Math.round(list.reduce((n, s) => n + (s.active || 0), 0) / list.length) : 0);
  const apps = new Map();
  for (const s of sessions) for (const a of s.apps || []) addCount(apps, a);

  return {
    today: {
      day: today.day, counterToday: v.today, counterTotal: v.total, humanVisits: today.human,
      uniqueHumanIps: humanIps.size, botHits: today.bot, blockedHits: today.blocked,
      sessions: todaySessions.length, avgActive: avg(todaySessions),
      maxActive: todaySessions.reduce((n, s) => Math.max(n, s.active || 0), 0),
    },
    period: { days, sessions: sessions.length, avgActive: avg(sessions.filter(s => s.active > 0)) },
    daily,
    hourly,
    devices,
    topReferers: topVisitCounts(referers, 'name'),
    topBots: topVisitCounts(bots, 'reason'),
    topCountries: countList(countries, 6),
    topCities: countList(cities, 6),
    topNetworks: countList(networks, 6),
    topApps: countList(apps, 10),
    visitors: visitorsByIp(entries, sessions, fromTs).slice(0, 150),
    geoSource: geoip.source,
    recent: entries.reverse().sort((a, b) => b.ts - a.ts).slice(0, 80).map(e => {
      const geo = e.geo || geoip.lookup(e.ip);
      return { ...e, geo, network: networkInfo(geo), referer: selfReferer(e.referer) ? '' : e.referer };
    }),
  };
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex, noai, noimageai');
  try {
    const ua = req.headers['user-agent'] || '';
    if (SCANNER_UA_RE.test(ua)) {
      logBlockedVisit(req, 'scanner');
      return send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
    }
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    // Strip /absproxy/<port> or /proxy/<port> prefix if present.
    const m = p.match(/^\/(?:abs)?proxy\/\d+(\/.*)?$/);
    if (m?.[1]) p = m[1];
    if (p !== '/robots.txt' && AI_BOT_RE.test(ua)) {
      logBlockedVisit(req, 'ai-bot');
      return send(res, 403, 'AI crawlers are not allowed on this site.', 'text/plain; charset=utf-8');
    }
    if (m && !m[1]) { res.writeHead(301, { Location: url.pathname + '/' + url.search }); return res.end(); }
    if (p === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return res.end(ROBOTS_TXT);
    }
    // Internet Explorer (remote Chromium on this server) needs an approved profile.
    if (p === '/api/browser' || p.startsWith('/api/browser/')) {
      const user = requireAuth(req, res, send);
      if (!user) return;
      return await browserRouter(req, res, p, { send, readBody, accountId: user.id });
    }
    if (p === '/api/health') return send(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
    if (p.startsWith('/api/')) return await api(req, res, p, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    if (p === '/happynewyear/') {
      res.writeHead(301, { Location: url.pathname.replace(/\/+$/, '') + url.search });
      return res.end();
    }
    if (p === '/' || p === '/happynewyear') p = '/index.html';
    // Check the same normalized path we serve, including repeated or encoded slashes.
    p = path.posix.normalize(p);
    const upload = p.startsWith('/uploads/');
    const base = upload ? UPLOADS : PUB;
    const file = path.join(base, upload ? p.slice('/uploads/'.length) : p);
    if (!file.startsWith(base + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    let photo;
    if (upload) {
      photo = readJSON('photos.json', []).find(item => '/' + item.src === p);
    } else if (p.startsWith('/img/photos/')) {
      photo = builtinPhotos().find(item => '/' + item.src === p || '/' + item.thumb === p);
    }
    if (photo && isPhotoPrivate(photo, readJSON('photo-meta.json', {})) && !getSessionUser(req)) {
      return send(res, 403, 'Forbidden', 'text/plain');
    }
    serveFile(res, file, req, !!photo);
  } catch (e) {
    send(res, e.code === 413 ? 413 : 500, { error: e.code === 413 ? '파일 용량 초과' : '서버 오류' });
  }
});

// Long-lived service: keep idle keep-alive sockets short and log instead of dying on stray rejections.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;
server.requestTimeout = 0; // SSE streams (IE compatibility mode) stay open
process.on('unhandledRejection', error => console.error(new Date().toISOString(), 'unhandledRejection', error));

// IE screen/input channel: /api/browser/tabs/<id>/ws (also behind /absproxy/<port>/).
const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 512 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const reject = (code, text) => {
    socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const m = p.match(/^\/(?:abs)?proxy\/\d+(\/.*)?$/);
    if (m) p = m[1] || '/';
    const match = p.match(/^\/api\/browser\/tabs\/([^/]+)\/ws$/);
    if (!match) return reject(404, 'Not Found');
    const user = getSessionUser(req);
    if (!user) return reject(401, 'Unauthorized');
    const tab = findSocketTab(match[1], user.id);
    if (!tab) return reject(404, 'Not Found');
    wss.handleUpgrade(req, socket, head, ws => attachSocket(tab, ws));
  } catch {
    reject(400, 'Bad Request');
  }
});

server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  console.log(`Aero minihompy on :${PORT}`);
});

server.once('close', () => {
  void closeBrowser().catch(error => console.error('Chromium shutdown failed', error));
});
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => {
    saveVisitSessions(true);
    server.close();
    void closeBrowser().catch(error => console.error('Chromium shutdown failed', error))
      .finally(() => process.exit(code));
  });
}
