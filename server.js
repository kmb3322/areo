// Aero Minihompy server — zero dependencies.
// Works behind code-server's /absproxy/<port>/ (prefix kept) and /proxy/<port>/ (prefix stripped).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8090);
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const DATA = path.join(ROOT, 'data');
const MAX_UPLOAD = 25 * 1024 * 1024;

for (const d of [UPLOADS, DATA]) fs.mkdirSync(d, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

// Built-in album: real Windows 7 sample pictures + Win7 theme / Korea theme wallpapers.
const BUILTIN_TITLES = {
  Koala: '코알라', Jellyfish: '해파리', Penguins: '펭귄', Lighthouse: '등대', Tulips: '튤립',
  Hydrangeas: '수국', Chrysanthemum: '국화', Desert: '사막',
  'KR-wp1': '궁궐 처마', 'KR-wp2': '돌하르방', 'KR-wp3': '기암 봉우리', 'KR-wp4': '가을 볏단',
  'KR-wp5': '유채꽃 들판', 'KR-wp6': '연못 정자',
  Img2: '초록 잎', Img7: '붉은 협곡', Img9: '해 질 녘 바다', Img10: '이끼 폭포', Img12: '라벤더 밭',
};

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')); } catch { return fallback; }
}
function writeJSON(file, value) {
  const p = path.join(DATA, file);
  fs.writeFileSync(p + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(p + '.tmp', p);
}

function builtinPhotos() {
  const dir = path.join(PUB, 'img', 'photos');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => IMG_EXT.has(path.extname(f).toLowerCase())).sort(); } catch {}
  return files.map((f, i) => {
    const key = f.replace(/^\d+-/, '').replace(/\.[^.]+$/, '');
    return {
      id: 'builtin-' + key, src: 'img/photos/' + f, thumb: 'img/photos/thumb/' + f,
      title: BUILTIN_TITLES[key] || key, date: new Date(Date.UTC(2009, 9, 22 - i)).toISOString(), builtin: true,
    };
  });
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sniffImage(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.slice(0, 3).toString() === 'GIF') return '.gif';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return '.webp';
  return null;
}

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

async function api(req, res, p) {
  // Photos ---------------------------------------------------------------
  if (p === '/api/photos' && req.method === 'GET') {
    const uploads = readJSON('photos.json', []);
    return send(res, 200, [...uploads.slice().reverse(), ...builtinPhotos()]);
  }
  if (p === '/api/photos' && req.method === 'POST') {
    const buf = await readBody(req, MAX_UPLOAD);
    const ext = sniffImage(buf);
    if (!ext) return send(res, 415, { error: '이미지 파일(JPG/PNG/GIF/WEBP)만 올릴 수 있어요.' });
    const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(path.join(UPLOADS, id + ext), buf);
    let title = 'untitled';
    try { title = decodeURIComponent(req.headers['x-title'] || '') || title; } catch {}
    const entry = { id, src: 'uploads/' + id + ext, title: clean(title, 60) || '새 사진', date: new Date().toISOString() };
    const list = readJSON('photos.json', []); list.push(entry); writeJSON('photos.json', list);
    return send(res, 201, entry);
  }
  const del = p.match(/^\/api\/photos\/([a-z0-9]+)$/);
  if (del && req.method === 'DELETE') {
    const list = readJSON('photos.json', []);
    const hit = list.find(x => x.id === del[1]);
    if (!hit) return send(res, 404, { error: 'not found' });
    try { fs.unlinkSync(path.join(ROOT, hit.src)); } catch {}
    writeJSON('photos.json', list.filter(x => x !== hit));
    return send(res, 200, { ok: true });
  }

  // Guestbook ------------------------------------------------------------
  if (p === '/api/guestbook' && req.method === 'GET') {
    return send(res, 200, readJSON('guestbook.json', seedGuestbook()).slice().reverse());
  }
  if (p === '/api/guestbook' && req.method === 'POST') {
    let body; try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
    const name = clean(body.name, 20), text = clean(body.text, 500);
    if (!name || !text) return send(res, 400, { error: '이름과 내용을 입력해 주세요.' });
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
    if (!name || !text) return send(res, 400, { error: '이름과 내용을 입력해 주세요.' });
    const list = readJSON('ilchon.json', seedIlchon());
    const entry = { id: Date.now().toString(36), name, text, date: new Date().toISOString() };
    list.push(entry); writeJSON('ilchon.json', list.slice(-200));
    return send(res, 201, entry);
  }

  // Visitor counter -----------------------------------------------------
  if (p === '/api/visit' && req.method === 'POST') {
    const v = readJSON('visits.json', { total: 2847, today: 0, day: '' });
    const day = new Date().toISOString().slice(0, 10);
    if (v.day !== day) { v.day = day; v.today = 0; }
    v.today++; v.total++; writeJSON('visits.json', v);
    return send(res, 200, v);
  }
  return send(res, 404, { error: 'unknown api' });
}

function seedIlchon() {
  return [
    { id: 'i1', name: '하늘소', text: '비스타 감성 최고 ✦', date: '2009-10-20T10:00:00Z' },
    { id: 'i2', name: '초록잎', text: '사진 넘기는 거 중독됨 ㅋㅋ', date: '2009-10-21T10:00:00Z' },
    { id: 'i3', name: '물방울', text: '홈피 배경 너무 상쾌해요 💧', date: '2009-10-22T10:00:00Z' },
  ];
}

function seedGuestbook() {
  return [
    { id: 'g1', name: '하늘소', text: '사진첩 넘기는 거 진짜 바람 부는 것 같다 ㅋㅋ 일촌 신청하고 가요~', mood: '☀', date: '2009-10-22T09:12:00Z' },
    { id: 'g2', name: '물방울', text: '배경 완전 비스타 감성… 투명한 창 너무 예쁘다 💧', mood: '💧', date: '2009-10-24T13:40:00Z' },
    { id: 'g3', name: '초록잎', text: '오늘 Today 1등! 다음에 또 놀러올게요 🌿', mood: '🌿', date: '2009-10-25T21:05:00Z' },
  ];
}

function serveFile(res, file, req) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'text/plain');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const etag = `"${st.size}-${st.mtimeMs}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
    const isAsset = /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(file);
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, ETag: etag,
      'Cache-Control': isAsset ? 'public, max-age=86400' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    // Strip /absproxy/<port> or /proxy/<port> prefix if present.
    const m = p.match(/^\/(?:abs)?proxy\/\d+(\/.*)?$/);
    if (m) {
      if (!m[1]) { res.writeHead(301, { Location: url.pathname + '/' + url.search }); return res.end(); }
      p = m[1];
    }
    if (p.startsWith('/api/')) return await api(req, res, p);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    if (p === '/') p = '/index.html';
    const base = p.startsWith('/uploads/') ? ROOT : PUB;
    const file = path.normalize(path.join(base, p));
    if (!file.startsWith(base + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    serveFile(res, file, req);
  } catch (e) {
    send(res, e.code === 413 ? 413 : 500, { error: e.code === 413 ? '파일이 너무 커요 (최대 25MB)' : 'server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`Aero minihompy on :${PORT}`));
