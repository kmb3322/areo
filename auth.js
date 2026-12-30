const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const util = require('util');
const scryptAsync = util.promisify(crypto.scrypt);

const DATA_DIR = path.join(__dirname, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
// Admin bootstrap: a profile using this password becomes admin (scripts/set-admin-password.js).
const ADMIN_BOOTSTRAP_FILE = path.join(DATA_DIR, 'admin-bootstrap.json');
const COOKIE_NAME = 'aero_sid';
const SESSION_MAX_AGE_SEC = 2592000; // 30 days
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SEC * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });

// Every proxied IE subresource checks the session, so parsed files are cached
// and re-read only when the file changes on disk.
const jsonCache = new Map();
function readJsonFile(filePath, fallback) {
  let stamp;
  try {
    const st = fs.statSync(filePath);
    stamp = st.mtimeMs + ':' + st.size;
  } catch {
    jsonCache.delete(filePath);
    return fallback;
  }
  const hit = jsonCache.get(filePath);
  if (hit && hit.stamp === stamp) return structuredClone(hit.value);
  try {
    const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    jsonCache.set(filePath, { stamp, value });
    return structuredClone(value);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, filePath);
  try {
    const st = fs.statSync(filePath);
    jsonCache.set(filePath, { stamp: st.mtimeMs + ':' + st.size, value: structuredClone(value) });
  } catch {
    jsonCache.delete(filePath);
  }
}

function loadAccounts() {
  const list = readJsonFile(ACCOUNTS_FILE, []);
  return Array.isArray(list) ? list : [];
}

function saveAccounts(accounts) {
  writeJsonAtomic(ACCOUNTS_FILE, accounts);
}

function loadSessions() {
  const map = readJsonFile(SESSIONS_FILE, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

function saveSessions(sessions) {
  writeJsonAtomic(SESSIONS_FILE, sessions);
}

async function hashPassword(password, salt) {
  const buf = await scryptAsync(password, salt, 32);
  return buf.toString('hex');
}

async function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  try {
    const derived = Buffer.from(await hashPassword(password, salt), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function isBootstrapPassword(password) {
  const boot = readJsonFile(ADMIN_BOOTSTRAP_FILE, null);
  return !!boot && await verifyPassword(password, boot.salt, boot.hash);
}

function isAdmin(acc) {
  return !!acc?.admin && isApproved(acc);
}

// New sign-ups wait for an admin; accounts from before approval existed count as approved.
function isApproved(acc) {
  return !!acc && acc.approved !== false;
}

function computeColorIndex(seed) {
  const s = String(seed || '');
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash = Math.imul(hash ^ s.charCodeAt(i), 16777619);
  }
  return ((hash ^ (hash >>> 16)) >>> 0) % 16;
}

function clampInt(v, min, max, fallback = 0) {
  const n = Number(v);
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function sanitizeMii(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return {
    skin: clampInt(raw.skin, 0, 5, 0),
    head: clampInt(raw.head, 0, 3, 0),
    hair: clampInt(raw.hair, 0, 7, 0),
    hairColor: clampInt(raw.hairColor, 0, 7, 0),
    eye: clampInt(raw.eye, 0, 4, 0),
    brow: clampInt(raw.brow, 0, 2, 0),
    nose: clampInt(raw.nose, 0, 2, 0),
    mouth: clampInt(raw.mouth, 0, 4, 0),
    shirt: clampInt(raw.shirt, 0, 11, 5),
    pants: clampInt(raw.pants, 0, 4, 0),
    glasses: !!raw.glasses,
    blush: !!raw.blush,
  };
}

function sanitize(acc) {
  if (!acc) return null;
  return {
    id: acc.id,
    name: acc.name,
    colorIndex: Number.isInteger(acc.colorIndex) ? ((acc.colorIndex % 16) + 16) % 16 : computeColorIndex(acc.name),
    bio: acc.bio || '',
    mood: acc.mood || '',
    avatar: acc.avatar || '',
    mii: acc.mii ? sanitizeMii(acc.mii) : null,
    admin: !!acc.admin,
    approved: isApproved(acc),
    createdAt: acc.createdAt || '',
  };
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildSessionCookie(sid) {
  return `${COOKIE_NAME}=${encodeURIComponent(sid)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}`;
}

function buildClearCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

function createSession(accountId) {
  const sessions = loadSessions();
  const now = Date.now();
  for (const [k, v] of Object.entries(sessions)) {
    if (!v || (v.expiresAt && v.expiresAt <= now)) delete sessions[k];
  }
  const sid = crypto.randomBytes(24).toString('hex');
  sessions[sid] = {
    accountId,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_MAX_AGE_MS,
  };
  saveSessions(sessions);
  return sid;
}

function deleteSession(sid) {
  if (!sid) return;
  const sessions = loadSessions();
  if (Object.prototype.hasOwnProperty.call(sessions, sid)) {
    delete sessions[sid];
    saveSessions(sessions);
  }
}

function getSessionUser(req) {
  const cookies = parseCookies(req.headers?.cookie);
  const sid = cookies[COOKIE_NAME];
  if (!sid) return null;
  const sessions = loadSessions();
  const sess = sessions[sid];
  if (!sess || !sess.accountId) return null;
  if (sess.expiresAt && sess.expiresAt <= Date.now()) {
    delete sessions[sid];
    saveSessions(sessions);
    return null;
  }
  const accounts = loadAccounts();
  const acc = accounts.find(a => a.id === sess.accountId) || null;
  return isApproved(acc) ? acc : null;
}

function requireAuth(req, res, send) {
  const user = getSessionUser(req);
  if (!user) {
    if (typeof send === 'function') {
      send(res, 401, { error: '로그인이 필요합니다', authRequired: true });
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: '로그인이 필요합니다', authRequired: true }));
    }
    return null;
  }
  return user;
}

function getAccounts() {
  return loadAccounts();
}

function getAccountById(id) {
  return loadAccounts().find(a => a.id === id) || null;
}

async function findAccountByPassword(accounts, password, excludeId = null) {
  for (const acc of accounts) {
    if (excludeId && acc.id === excludeId) continue;
    if (await verifyPassword(password, acc.salt, acc.passwordHash)) return acc;
  }
  return null;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

async function parseJsonBody(req, readBody, limit = 64 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const cleanInline = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const cleanMultiline = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

async function authRouter(req, res, pathname, { send, readBody }) {
  // GET /api/auth/me
  if (pathname === '/api/auth/me' && req.method === 'GET') {
    const user = getSessionUser(req);
    sendJson(res, 200, { user: sanitize(user) });
    return true;
  }

  // POST /api/auth/login (password only)
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const body = await parseJsonBody(req, readBody, 16 * 1024);
    if (!body) {
      sendJson(res, 400, { error: '잘못된 JSON입니다' });
      return true;
    }
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      sendJson(res, 401, { error: '비밀번호가 일치하는 계정이 없습니다' });
      return true;
    }
    const accounts = loadAccounts();
    const matched = await findAccountByPassword(accounts, password);
    if (!matched) {
      sendJson(res, 401, { error: '비밀번호가 일치하는 계정이 없습니다' });
      return true;
    }
    if (await isBootstrapPassword(password) && (!matched.admin || !isApproved(matched))) {
      matched.admin = true;
      matched.approved = true;
      saveAccounts(accounts);
    }
    if (!isApproved(matched)) {
      sendJson(res, 403, { error: '관리자 승인을 기다리는 프로필입니다', pending: true });
      return true;
    }
    const sid = createSession(matched.id);
    sendJson(res, 200, { user: sanitize(matched) }, { 'Set-Cookie': buildSessionCookie(sid) });
    return true;
  }

  // POST /api/auth/register
  if (pathname === '/api/auth/register' && req.method === 'POST') {
    const body = await parseJsonBody(req, readBody, 16 * 1024);
    if (!body) {
      sendJson(res, 400, { error: '잘못된 JSON입니다' });
      return true;
    }
    const name = typeof body.name === 'string' ? cleanInline(body.name, 24) : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!name || name.length > 24) {
      sendJson(res, 400, { error: '이름은 1~24자로 입력해 주세요' });
      return true;
    }
    if (!password || password.length > 64) {
      sendJson(res, 400, { error: '비밀번호는 1~64자로 입력해 주세요' });
      return true;
    }
    const accounts = loadAccounts();
    if (await findAccountByPassword(accounts, password)) {
      sendJson(res, 409, { error: '이미 사용 중인 비밀번호입니다' });
      return true;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const [passwordHash, bootAdmin] = await Promise.all([
      hashPassword(password, salt),
      isBootstrapPassword(password),
    ]);
    const account = {
      id: 'u_' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
      name,
      passwordHash,
      salt,
      colorIndex: computeColorIndex(name),
      bio: '',
      mood: '',
      avatar: '',
      admin: bootAdmin,
      approved: bootAdmin,
      createdAt: new Date().toISOString(),
    };
    accounts.push(account);
    saveAccounts(accounts);
    if (!account.approved) {
      sendJson(res, 202, { pending: true, message: '가입 신청이 접수되었습니다. 관리자가 승인하면 로그인할 수 있습니다.' });
      return true;
    }
    const sid = createSession(account.id);
    sendJson(res, 201, { user: sanitize(account) }, { 'Set-Cookie': buildSessionCookie(sid) });
    return true;
  }

  // PUT /api/auth/me
  if (pathname === '/api/auth/me' && req.method === 'PUT') {
    const me = requireAuth(req, res, send);
    if (!me) return true;
    const body = await parseJsonBody(req, readBody, 256 * 1024);
    if (!body) {
      sendJson(res, 400, { error: '잘못된 JSON입니다' });
      return true;
    }
    const accounts = loadAccounts();
    const target = accounts.find(a => a.id === me.id);
    if (!target) {
      sendJson(res, 401, { error: '로그인이 필요합니다', authRequired: true });
      return true;
    }
    if (body.name !== undefined) {
      const nextName = typeof body.name === 'string' ? cleanInline(body.name, 24) : '';
      if (!nextName) {
        sendJson(res, 400, { error: '이름은 1~24자로 입력해 주세요' });
        return true;
      }
      target.name = nextName;
    }
    if (body.password !== undefined && body.password !== '') {
      const nextPassword = typeof body.password === 'string' ? body.password : '';
      if (!nextPassword || nextPassword.length > 64) {
        sendJson(res, 400, { error: '비밀번호는 1~64자로 입력해 주세요' });
        return true;
      }
      if (await findAccountByPassword(accounts, nextPassword, target.id)) {
        sendJson(res, 409, { error: '이미 사용 중인 비밀번호입니다' });
        return true;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      target.salt = salt;
      const [nextHash, bootAdmin] = await Promise.all([
        hashPassword(nextPassword, salt),
        isBootstrapPassword(nextPassword),
      ]);
      target.passwordHash = nextHash;
      if (bootAdmin) {
        target.admin = true;
        target.approved = true;
      }
    }
    if (body.bio !== undefined) {
      target.bio = typeof body.bio === 'string' ? cleanMultiline(body.bio, 240) : '';
    }
    if (body.mood !== undefined) {
      target.mood = typeof body.mood === 'string' ? cleanInline(body.mood, 32) : '';
    }
    if (body.avatar !== undefined) {
      target.avatar = typeof body.avatar === 'string' ? body.avatar.trim().slice(0, 150000) : '';
    }
    if (body.mii !== undefined) {
      target.mii = body.mii ? sanitizeMii(body.mii) : null;
    }
    saveAccounts(accounts);
    sendJson(res, 200, { user: sanitize(target) });
    return true;
  }

  // GET /api/profiles/mii — list of approved profiles & their custom Mii for Mii Plaza (login required).
  if (pathname === '/api/profiles/mii' && req.method === 'GET') {
    if (!getSessionUser(req)) {
      sendJson(res, 401, { error: '프로필 로그인이 필요합니다' });
      return true;
    }
    const profiles = loadAccounts().filter(isApproved).map(acc => {
      const s = sanitize(acc);
      return { id: s.id, name: s.name, bio: s.bio, mood: s.mood, colorIndex: s.colorIndex, mii: s.mii };
    });
    sendJson(res, 200, { profiles });
    return true;
  }

  // POST /api/auth/logout
  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const cookies = parseCookies(req.headers?.cookie);
    deleteSession(cookies[COOKIE_NAME]);
    sendJson(res, 200, { user: null }, { 'Set-Cookie': buildClearCookie() });
    return true;
  }

  // GET /api/admin/accounts — admins only: every profile with its admin flag.
  if (pathname === '/api/admin/accounts' && req.method === 'GET') {
    const me = requireAuth(req, res, send);
    if (!me) return true;
    if (!isAdmin(me)) {
      sendJson(res, 403, { error: '관리자만 볼 수 있습니다' });
      return true;
    }
    sendJson(res, 200, { accounts: loadAccounts().map(sanitize) });
    return true;
  }

  // POST /api/admin/accounts/:id { admin: boolean } — admins grant or revoke admin.
  const adminMatch = pathname.match(/^\/api\/admin\/accounts\/([^/]+)$/);
  if (adminMatch && req.method === 'POST') {
    const me = requireAuth(req, res, send);
    if (!me) return true;
    if (!isAdmin(me)) {
      sendJson(res, 403, { error: '관리자만 권한을 바꿀 수 있습니다' });
      return true;
    }
    const body = await parseJsonBody(req, readBody, 4 * 1024);
    if (!body || (typeof body.admin !== 'boolean' && body.approved !== true)) {
      sendJson(res, 400, { error: 'admin 또는 approved 값이 필요합니다' });
      return true;
    }
    if (adminMatch[1] === me.id) {
      sendJson(res, 400, { error: '자기 자신의 권한은 바꿀 수 없습니다' });
      return true;
    }
    const accounts = loadAccounts();
    const target = accounts.find(a => a.id === adminMatch[1]);
    if (!target) {
      sendJson(res, 404, { error: '계정을 찾을 수 없습니다' });
      return true;
    }
    if (body.approved === true) target.approved = true;
    if (typeof body.admin === 'boolean') {
      if (body.admin && !isApproved(target)) target.approved = true;
      target.admin = body.admin;
    }
    saveAccounts(accounts);
    sendJson(res, 200, { accounts: accounts.map(sanitize) });
    return true;
  }

  // DELETE /api/admin/accounts/:id — admins reject (remove) a sign-up that is still waiting.
  if (adminMatch && req.method === 'DELETE') {
    const me = requireAuth(req, res, send);
    if (!me) return true;
    if (!isAdmin(me)) {
      sendJson(res, 403, { error: '관리자만 할 수 있습니다' });
      return true;
    }
    const accounts = loadAccounts();
    const target = accounts.find(a => a.id === adminMatch[1]);
    if (!target) {
      sendJson(res, 404, { error: '계정을 찾을 수 없습니다' });
      return true;
    }
    if (isApproved(target)) {
      sendJson(res, 400, { error: '승인 대기 중인 프로필만 거절할 수 있습니다' });
      return true;
    }
    const rest = accounts.filter(a => a !== target);
    saveAccounts(rest);
    sendJson(res, 200, { accounts: rest.map(sanitize) });
    return true;
  }

  return false;
}

module.exports = {
  COOKIE_NAME,
  sanitize,
  getSessionUser,
  requireAuth,
  isAdmin,
  getAccounts,
  getAccountById,
  authRouter,
};
