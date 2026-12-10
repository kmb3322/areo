#!/usr/bin/env node
// Aero always-on supervisor.
//   node scripts/service.js start    start in the background (survives closing the terminal)
//   node scripts/service.js stop     graceful stop
//   node scripts/service.js restart  stop, then start
//   node scripts/service.js status   running state, port, log path
//   node scripts/service.js logs     last 60 log lines (tunnel-logs: Cloudflare tunnel)
// The supervisor restarts the server when it exits or fails 3 health checks in a row,
// and keeps logs bounded (5 MB current + 1 previous).
// If ~/.cloudflared/aero.token (dashboard tunnel token) or ~/.cloudflared/aero.yml exists,
// it also keeps the Cloudflare tunnel (public domain) up.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const RUN = path.join(ROOT, 'run');
const PID_FILE = path.join(RUN, 'supervisor.pid');
const LOG_FILE = path.join(RUN, 'server.log');
const TUNNEL_LOG = path.join(RUN, 'tunnel.log');
const HOME = process.env.HOME || require('node:os').homedir();
const TUNNEL_CONFIG = process.env.AERO_TUNNEL_CONFIG || path.join(HOME, '.cloudflared', 'aero.yml');
const TUNNEL_TOKEN = process.env.AERO_TUNNEL_TOKEN_FILE || path.join(HOME, '.cloudflared', 'aero.token');
// Dashboard-managed tunnel (token) wins; a local config file is the fallback.
function tunnelArgs() {
  if (fs.existsSync(TUNNEL_TOKEN)) return ['--no-autoupdate', 'tunnel', 'run', '--token-file', TUNNEL_TOKEN];
  if (fs.existsSync(TUNNEL_CONFIG)) return ['--no-autoupdate', 'tunnel', '--config', TUNNEL_CONFIG, 'run'];
  return null;
}
const CLOUDFLARED = process.env.CLOUDFLARED || [path.join(HOME, '.local', 'bin', 'cloudflared'), '/usr/local/bin/cloudflared', '/usr/bin/cloudflared']
  .find(file => fs.existsSync(file));
const PORT = Number(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0';
const SELF = __filename;

fs.mkdirSync(RUN, { recursive: true });

function runningPid() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
    process.kill(pid, 0);
    if (process.platform === 'linux' && !fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(SELF)) return null;
    return pid;
  } catch {
    return null;
  }
}

function log(text, file = LOG_FILE) {
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 5 * 1024 * 1024) {
      fs.renameSync(file, file + '.1');
    }
    fs.appendFileSync(file, text);
  } catch {}
}

async function health() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(10_000) });
    return r.ok;
  } catch {
    return false;
  }
}

function supervise() {
  if (runningPid()) throw new Error('Supervisor already running');
  fs.writeFileSync(PID_FILE, String(process.pid));
  let child = null;
  let stopping = false;
  let restarts = 0;
  let failures = 0;
  let launchedAt = 0;
  let restartTimer = null;
  let killTimer = null;
  const HEALTH_GRACE_MS = 25_000;
  const stamp = () => new Date().toISOString();

  function launch() {
    if (stopping) return;
    failures = 0;
    launchedAt = Date.now();
    child = spawn(process.execPath, ['--max-old-space-size=768', 'server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT), HOST, NODE_ENV: 'production' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    log(`[${stamp()}] start server pid=${child.pid} port=${PORT}\n`);
    child.stdout.on('data', d => log(d));
    child.stderr.on('data', d => log(d));
    child.on('error', e => log(`[${stamp()}] spawn error ${e.message}\n`));
    child.on('exit', (code, signal) => {
      clearTimeout(killTimer);
      log(`[${stamp()}] server exited ${code ?? signal}\n`);
      child = null;
      if (stopping) return finish();
      restarts++;
      const delay = Math.min(30_000, 1000 * restarts);
      restartTimer = setTimeout(launch, delay);
    });
  }

  // Cloudflare tunnel: public HTTPS address without touching the host's nginx.
  let tunnel = null;
  let tunnelRestarts = 0;
  let tunnelTimer = null;
  function launchTunnel() {
    const args = tunnelArgs();
    if (stopping || !CLOUDFLARED || !args) return;
    tunnel = spawn(CLOUDFLARED, args, {
      cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    log(`[${stamp()}] start tunnel pid=${tunnel.pid}\n`, TUNNEL_LOG);
    tunnel.stdout.on('data', d => log(d, TUNNEL_LOG));
    tunnel.stderr.on('data', d => log(d, TUNNEL_LOG));
    tunnel.on('error', e => log(`[${stamp()}] tunnel spawn error ${e.message}\n`, TUNNEL_LOG));
    const started = Date.now();
    tunnel.on('exit', (code, signal) => {
      log(`[${stamp()}] tunnel exited ${code ?? signal}\n`, TUNNEL_LOG);
      tunnel = null;
      if (stopping) return finish();
      tunnelRestarts = Date.now() - started > 60_000 ? 1 : tunnelRestarts + 1;
      tunnelTimer = setTimeout(launchTunnel, Math.min(60_000, 2000 * tunnelRestarts));
    });
  }

  const healthTimer = setInterval(async () => {
    if (stopping || !child) return;
    if (Date.now() - launchedAt < HEALTH_GRACE_MS) return;
    if (await health()) {
      failures = 0;
      restarts = 0;
      return;
    }
    log(`[${stamp()}] health check failed (${failures + 1})\n`);
    if (++failures >= 3 && child) {
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child?.kill('SIGKILL'), 15_000);
    }
  }, 30_000);

  function finish() {
    if (child || tunnel) return;   // wait until both children are gone
    clearInterval(healthTimer);
    try { fs.unlinkSync(PID_FILE); } catch {}
    log(`[${stamp()}] supervisor stopped\n`);
    process.exit(0);
  }

  function stop() {
    if (stopping) return;
    stopping = true;
    clearTimeout(restartTimer);
    clearTimeout(tunnelTimer);
    tunnel?.kill('SIGTERM');
    if (child) {
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child?.kill('SIGKILL'), 15_000);
    }
    setTimeout(() => { tunnel?.kill('SIGKILL'); }, 10_000).unref();
    finish();
  }

  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('SIGHUP', () => {}); // terminal closed: keep running
  log(`[${stamp()}] supervisor ${process.pid} started\n`);
  launch();
  launchTunnel();
}

async function main() {
  const command = process.argv[2] || 'status';
  if (command === '--run') return supervise();

  if (command === 'start') {
    const pid = runningPid();
    if (pid) return console.log(`이미 실행 중입니다 (supervisor pid ${pid}, port ${PORT})`);
    const out = fs.openSync(path.join(RUN, 'supervisor.out'), 'a');
    const child = spawn(process.execPath, [SELF, '--run'], {
      cwd: ROOT, env: process.env, detached: true, stdio: ['ignore', out, out],
    });
    child.unref();
    fs.closeSync(out);
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 250));
      if (await health()) return console.log(`시작됨: http://127.0.0.1:${PORT}/ (supervisor pid ${child.pid})`);
    }
    console.log(`supervisor ${child.pid} 시작됨. 서버 응답 대기 중 — 로그: ${LOG_FILE}`);
    return;
  }

  if (command === 'stop' || command === 'restart') {
    const pid = runningPid();
    if (pid) {
      process.kill(pid, 'SIGTERM');
      for (let i = 0; i < 80 && runningPid(); i++) await new Promise(r => setTimeout(r, 250));
      console.log(runningPid() ? '종료 대기 중…' : '중지됨');
    } else console.log('실행 중이 아닙니다');
    if (command === 'restart') {
      process.argv[2] = 'start';
      return main();
    }
    return;
  }

  if (command === 'status') {
    const pid = runningPid();
    const ok = await health();
    const args = tunnelArgs();
    const tunnel = !args ? '설정 안 됨' : !CLOUDFLARED ? 'cloudflared 없음' : args.includes('--token-file') ? 'token' : TUNNEL_CONFIG;
    console.log(JSON.stringify({ supervisor: pid ? 'running' : 'stopped', pid, port: PORT, healthy: ok, log: LOG_FILE, tunnel }, null, 2));
    return;
  }

  if (command === 'logs' || command === 'tunnel-logs') {
    try {
      const lines = fs.readFileSync(command === 'logs' ? LOG_FILE : TUNNEL_LOG, 'utf8').trimEnd().split('\n');
      console.log(lines.slice(-60).join('\n'));
    } catch { console.log('로그가 없습니다'); }
    return;
  }

  console.log('사용법: node scripts/service.js start|stop|restart|status|logs|tunnel-logs');
  process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
