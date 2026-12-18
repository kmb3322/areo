'use strict';
// IP → 위치·통신사 조회 (DB-IP Lite, CC BY 4.0, https://db-ip.com).
// 도메인이 Cloudflare 프록시(주황 구름)를 거치지 않아 cf 헤더가 없으므로, 무료 오프라인 DB를 씁니다.
// 파일(도시 ~125MB)을 메모리에 올리지 않고 조회마다 필요한 바이트만 읽는 작은 MMDB 리더입니다.
// DB는 data/geoip/에 두고, 달이 바뀌면 다음 조회 때 백그라운드로 새 달 파일을 받습니다.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const https = require('https');
const zlib = require('zlib');
const net = require('net');

const DIR = path.join(__dirname, 'data', 'geoip');
const KINDS = { city: 'dbip-city-lite', asn: 'dbip-asn-lite' };
const META_MARKER = Buffer.from('\xab\xcd\xefMaxMind.com', 'latin1');

class MMDB {
  constructor(file) {
    this.fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(this.fd).size;
    const tailLen = Math.min(size, 128 * 1024);
    const tail = this.read(size - tailLen, tailLen);
    const at = tail.lastIndexOf(META_MARKER);
    if (at < 0) throw new Error('not an MMDB file: ' + file);
    this.meta = this.decodeIn(tail, at + META_MARKER.length)[0];
    const { node_count: nodes, record_size: bits, ip_version: v } = this.meta;
    this.nodes = nodes;
    this.recordBits = bits;
    this.nodeBytes = bits / 4;
    this.treeSize = nodes * this.nodeBytes;
    this.dataStart = this.treeSize + 16;
    this.ipv4Start = 0;
    if (v === 6) { // IPv4는 ::/96 아래에 있음: 미리 96비트 내려가 둠
      let node = 0;
      for (let i = 0; i < 96 && node < nodes; i++) node = this.record(node, 0);
      this.ipv4Start = node;
    }
  }

  read(pos, len) {
    const buf = Buffer.allocUnsafe(len);
    const n = fs.readSync(this.fd, buf, 0, len, pos);
    return n === len ? buf : buf.subarray(0, n);
  }

  record(node, bit) {
    const b = this.read(node * this.nodeBytes, this.nodeBytes);
    switch (this.recordBits) {
      case 24: return bit ? b.readUIntBE(3, 3) : b.readUIntBE(0, 3);
      case 28: return bit ? ((b[3] & 0x0f) << 24 | b.readUIntBE(4, 3)) >>> 0 : ((b[3] & 0xf0) << 20 | b.readUIntBE(0, 3)) >>> 0;
      case 32: return b.readUInt32BE(bit * 4);
      default: throw new Error('record size ' + this.recordBits);
    }
  }

  lookup(ip) {
    const kind = net.isIP(ip);
    if (!kind) return null;
    const bytes = kind === 4 ? ip.split('.').map(Number) : ipv6Bytes(ip);
    if (kind === 6 && bytes.slice(0, 10).every(x => !x) && bytes[10] === 0xff && bytes[11] === 0xff) {
      return this.lookup(bytes.slice(12).join('.')); // ::ffff:a.b.c.d
    }
    let node = kind === 4 ? this.ipv4Start : 0;
    for (let i = 0; i < bytes.length * 8 && node < this.nodes; i++) {
      node = this.record(node, (bytes[i >> 3] >> (7 - (i & 7))) & 1);
    }
    if (node <= this.nodes) return null; // == nodes: 없음
    const offset = node - this.nodes - 16 + this.treeSize + 16;
    return this.decodeAt(offset);
  }

  // 데이터 섹션 디코더. 레코드 하나는 수백 바이트이므로 4KB 창을 읽어 그 안에서 풀고, 넘치면 다시 읽습니다.
  decodeAt(pos) {
    const win = this.read(pos, 4096);
    try {
      return this.decodeIn(win, 0)[0];
    } catch (error) {
      if (error !== OUT) throw error;
      return this.decodeIn(this.read(pos, 65536), 0)[0];
    }
  }

  // buf[i]에서 값 하나를 풀어 [값, 다음 위치]를 돌려줍니다. 포인터는 데이터 섹션 기준으로 따로 읽습니다.
  decodeIn(buf, i) {
    const need = n => { if (i + n > buf.length) throw OUT; };
    need(1);
    const ctrl = buf[i++];
    let type = ctrl >> 5;
    if (type === 0) { need(1); type = 7 + buf[i++]; }
    if (type === 1) { // pointer
      const ss = (ctrl >> 3) & 3, v = ctrl & 7;
      need(ss + 1);
      let p;
      if (ss === 0) p = v << 8 | buf[i];
      else if (ss === 1) p = (v << 16 | buf[i] << 8 | buf[i + 1]) + 2048;
      else if (ss === 2) p = (v << 24 | buf[i] << 16 | buf[i + 1] << 8 | buf[i + 2]) + 526336;
      else p = buf.readUInt32BE(i);
      i += ss + 1;
      return [this.decodeAt(this.dataStart + p), i];
    }
    let size = ctrl & 31;
    if (size >= 29) {
      const extra = size - 28;
      need(extra);
      size = extra === 1 ? 29 + buf[i] : extra === 2 ? 285 + buf.readUInt16BE(i) : 65821 + buf.readUIntBE(i, 3);
      i += extra;
    }
    switch (type) {
      case 2: need(size); return [buf.toString('utf8', i, i + size), i + size];
      case 3: need(8); return [buf.readDoubleBE(i), i + 8];
      case 4: need(size); return [Buffer.from(buf.subarray(i, i + size)), i + size];
      case 5: case 6: case 9: case 10: {
        need(size);
        let n = 0;
        for (let k = 0; k < size; k++) n = n * 256 + buf[i + k];
        return [n, i + size];
      }
      case 8: { need(size); let n = 0; for (let k = 0; k < size; k++) n = (n << 8) | buf[i + k]; return [n | 0, i + size]; }
      case 7: {
        const obj = {};
        for (let k = 0; k < size; k++) {
          let key, val;
          [key, i] = this.decodeIn(buf, i);
          [val, i] = this.decodeIn(buf, i);
          obj[key] = val;
        }
        return [obj, i];
      }
      case 11: {
        const arr = [];
        for (let k = 0; k < size; k++) { let val; [val, i] = this.decodeIn(buf, i); arr.push(val); }
        return [arr, i];
      }
      case 14: return [size !== 0, i];
      case 15: need(4); return [buf.readFloatBE(i), i + 4];
      default: return [null, i];
    }
  }

  close() { try { fs.closeSync(this.fd); } catch {} }
}
const OUT = new Error('window');

function ipv6Bytes(ip) {
  let s = ip.split('%')[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const p = v4[1].split('.').map(Number);
    s = s.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16);
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const groups = tail !== undefined ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  const out = [];
  for (const g of groups) { const n = parseInt(g || '0', 16); out.push(n >> 8, n & 255); }
  return out;
}

// --- 파일 관리 ---------------------------------------------------------------
const monthTag = (d = new Date()) => d.toISOString().slice(0, 7);
const dbs = { city: null, asn: null };
const loadedTag = { city: '', asn: '' };
let updating = null;
let lastUpdateTry = 0;

function currentFile(kind) {
  try {
    const files = fs.readdirSync(DIR).filter(f => f.startsWith(KINDS[kind] + '-') && f.endsWith('.mmdb')).sort();
    return files.at(-1) || null;
  } catch { return null; }
}

function open(kind) {
  const file = currentFile(kind);
  if (!file) return null;
  if (dbs[kind] && loadedTag[kind] === file) return dbs[kind];
  try {
    const db = new MMDB(path.join(DIR, file));
    dbs[kind]?.close();
    dbs[kind] = db;
    loadedTag[kind] = file;
    return db;
  } catch (error) {
    console.error('GeoIP open failed', file, error.message);
    return dbs[kind];
  }
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'aero-geoip/1' } }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} ${url}`)); }
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.pipe(zlib.createGunzip()).on('error', reject).pipe(out).on('error', reject);
      out.on('finish', () => fsp.rename(tmp, dest).then(resolve, reject));
    }).on('error', reject);
  });
}

async function update(force = false) {
  const tag = monthTag();
  await fsp.mkdir(DIR, { recursive: true });
  for (const [kind, prefix] of Object.entries(KINDS)) {
    const want = `${prefix}-${tag}.mmdb`;
    if (!force && currentFile(kind) === want) continue;
    try {
      await download(`https://download.db-ip.com/free/${prefix}-${tag}.mmdb.gz`, path.join(DIR, want));
    } catch (error) {
      // 새 달 파일이 아직 안 올라왔을 수 있음: 기존 파일을 계속 씀
      console.error('GeoIP download failed', error.message);
      continue;
    }
    for (const f of fs.readdirSync(DIR)) {
      if (f.startsWith(prefix + '-') && f !== want) await fsp.rm(path.join(DIR, f), { force: true });
    }
  }
}

function maybeUpdate() {
  const now = Date.now();
  if (updating || now - lastUpdateTry < 6 * 3600_000) return;
  const tag = monthTag();
  if (Object.entries(KINDS).every(([kind, prefix]) => currentFile(kind) === `${prefix}-${tag}.mmdb`)) return;
  lastUpdateTry = now;
  updating = update().catch(error => console.error('GeoIP update failed', error.message)).finally(() => { updating = null; });
}

const cache = new Map();
const nameOf = names => names?.ko || names?.en || null;
// DB-IP는 한국 시·도를 영어로만 줌
const KR_REGIONS = {
  Seoul: '서울', Busan: '부산', Daegu: '대구', Incheon: '인천', Gwangju: '광주', Daejeon: '대전', Ulsan: '울산',
  Sejong: '세종', 'Sejong-si': '세종', 'Gyeonggi-do': '경기', 'Gangwon-do': '강원', 'Gangwon State': '강원',
  'Chungcheongbuk-do': '충북', 'North Chungcheong': '충북', 'Chungcheongnam-do': '충남', 'South Chungcheong': '충남',
  'Jeollabuk-do': '전북', 'North Jeolla': '전북', 'Jeonbuk State': '전북', 'Jeollanam-do': '전남', 'South Jeolla': '전남',
  'Gyeongsangbuk-do': '경북', 'North Gyeongsang': '경북', 'Gyeongsangnam-do': '경남', 'South Gyeongsang': '경남',
  'Jeju-do': '제주', Jeju: '제주', 'Jeju-teukbyeoljachido': '제주',
};

// { cc, country, region, city, lat, lon, asn, org } 또는 null(사설 IP·DB 없음)
function lookup(ip) {
  if (!ip || !net.isIP(ip)) return null;
  if (cache.has(ip)) return cache.get(ip);
  maybeUpdate();
  let out = null;
  try {
    const c = open('city')?.lookup(ip);
    const a = open('asn')?.lookup(ip);
    if (c || a) {
      out = {
        cc: c?.country?.iso_code || null,
        country: nameOf(c?.country?.names),
        region: (c?.country?.iso_code === 'KR' && KR_REGIONS[c?.subdivisions?.[0]?.names?.en]) || nameOf(c?.subdivisions?.[0]?.names),
        // "Yongsan-dong (Hangang-daero)"처럼 붙는 도로명 괄호는 뺌
        city: nameOf(c?.city?.names)?.replace(/\s*\(.*\)$/, '') || null,
        lat: c?.location?.latitude ?? null,
        lon: c?.location?.longitude ?? null,
        asn: a?.autonomous_system_number ?? null,
        org: a?.autonomous_system_organization || null,
      };
    }
  } catch (error) {
    console.error('GeoIP lookup failed', ip, error.message);
  }
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  cache.set(ip, out);
  return out;
}

module.exports = { lookup, update, MMDB, source: 'DB-IP Lite (CC BY 4.0)' };

if (require.main === module) {
  // node geoip.js            → 이번 달 DB 받기
  // node geoip.js 1.2.3.4    → 조회 테스트
  const ips = process.argv.slice(2);
  if (!ips.length) update(true).then(() => console.log('GeoIP updated in', DIR), e => { console.error(e); process.exit(1); });
  else for (const ip of ips) console.log(ip, lookup(ip));
}
