// MaskVault web server: static UI + email-OTP sign-in to T3N + vault API.
// Zero framework dependencies (node:http). Request bodies are never logged.
//   node server/server.mjs            (PORT defaults to 5188)
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { connectUserByEmail, connectUserByEthKey, loadConfig, invokeAsAgent, agentKey, ROOT, NETWORK } from './t3.mjs';
import { t3Stats } from './stats-t3.mjs';
import {
  SESSION_TTL_MS,
  deriveSessionSecret,
  signSessionToken,
  verifySessionToken,
  normalizeEthPrivateKey,
} from './session.mjs';

const PORT = Number(process.env.PORT || 5188);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(ROOT, 'public');
const STATS_PATH = path.join(ROOT, 'data', 'stats.json');
const MAX_BODY = 400_000;
const LOGIN_TTL_MS = 10 * 60_000;

const cfg = await loadConfig();
if (!cfg?.contractName || !cfg?.agentDid) {
  console.error('config/t3.json incomplete: run `node scripts/setup.mjs` and `node scripts/agent.mjs` first.');
  process.exit(1);
}

// Sessions are stateless signed tokens, so a restart or a free-plan sleep never signs
// anyone out. Vault calls only need the user's DID (the agent relays for it).
// The signing key is SESSION_SECRET, or derived from the agent key when unset.
const SESSION_KEY = deriveSessionSecret(process.env.SESSION_SECRET || (await agentKey()));

function issueToken(did, kind = 'email') {
  return signSessionToken({ did, kind, exp: Date.now() + SESSION_TTL_MS }, SESSION_KEY);
}

function sessionCookie(token) {
  return `mv_sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${process.env.SECURE_COOKIE ? '; Secure' : ''}`;
}

// ---------- usage stats (pseudonymous: DIDs only, never emails or content) ----------
let stats = { users: {}, calls: {}, firstSeen: null };
try {
  stats = JSON.parse(await readFile(STATS_PATH, 'utf8'));
} catch {
  // fresh
}
let statsDirty = false;
function track(did, op) {
  const day = new Date().toISOString().slice(0, 10);
  stats.firstSeen ??= day;
  const u = (stats.users[did] ??= { first: day, last: day, calls: 0 });
  u.last = day;
  if (op) {
    u.calls++;
    stats.calls[op] = (stats.calls[op] ?? 0) + 1;
  }
  statsDirty = true;
}
setInterval(async () => {
  if (!statsDirty) return;
  statsDirty = false;
  await mkdir(path.dirname(STATS_PATH), { recursive: true });
  await writeFile(STATS_PATH, JSON.stringify(stats, null, 1));
}, 5_000).unref();

function publicStats() {
  const users = Object.values(stats.users);
  const days = {};
  for (const u of users) days[u.first] = (days[u.first] ?? 0) + 1;
  return {
    network: NETWORK,
    contract: cfg.contractName,
    uniqueDids: users.length,
    activeUsers: users.filter((u) => u.calls > 0).length,
    calls: stats.calls,
    totalCalls: Object.values(stats.calls).reduce((a, b) => a + b, 0),
    newUsersByDay: days,
    since: stats.firstSeen,
  };
}

// ---------- sign-in state ----------
const pendingLogins = new Map(); // loginId -> { otp: deferred, done: Promise, created }
const loginAttempts = new Map(); // ip -> [timestamps]
const guestAttempts = new Map(); // ip -> [timestamps]

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

setInterval(() => {
  const now = Date.now();
  for (const [id, p] of pendingLogins) if (now - p.created > LOGIN_TTL_MS) {
    p.otp.reject(new Error('login expired'));
    pendingLogins.delete(id);
  }
}, 60_000).unref();

function rateLimited(map, ip, limit = 8) {
  const now = Date.now();
  const list = (map.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  list.push(now);
  map.set(ip, list);
  return list.length > limit;
}

// ---------- http helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'",
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', ...(isJson ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('request too large'), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid JSON'), { status: 400 });
  }
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter(([k]) => k));
}

function currentSession(req) {
  // Browser extension clients send `Authorization: Bearer <token>`; the web UI uses the cookie.
  const bearer = String(req.headers.authorization ?? '').match(/^Bearer\s+(\S+)$/)?.[1];
  return verifySessionToken(bearer ?? cookies(req).mv_sid, SESSION_KEY);
}

// T3N errors can quote request data; only pass a short, generic message on.
function publicError(e) {
  // InvokeError carries a stable `reason` code and a fixed, secret-free message.
  const msg = `${e?.reason ?? ''} ${String(e?.message ?? e)}`;
  if (/InsufficientCredit/i.test(msg)) return { status: 402, error: 'insufficient_credit', message: 'Out of T3 credits.' };
  if (/no such session/i.test(msg)) return { status: 404, error: 'no_session', message: 'This masking session is not in your vault.' };
  if (/invalid input|too large/i.test(msg)) return { status: 400, error: 'bad_request', message: msg.replace(/^.*?(invalid input|too large)/i, '$1').slice(0, 160) };
  return { status: e?.status ?? 502, error: 'vault_error', message: 'The vault call failed. Try again.' };
}

// ---------- routes ----------
async function api(req, res, url) {
  // Behind a hosting proxy (Render, Fly) every request comes from the proxy; use the client IP it forwards.
  const forwarded = process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
  const ip = forwarded || req.socket.remoteAddress || '?';

  if (url.pathname === '/api/health' && req.method === 'GET') {
    return send(res, 200, { ok: true, contract: cfg.contractName, version: cfg.contractVersion });
  }

  if (url.pathname === '/api/stats' && req.method === 'GET') {
    // Prefer Terminal 3's activity log (survives restarts, checkable on T3N); fall back to local counts.
    try {
      return send(res, 200, await t3Stats(cfg));
    } catch (e) {
      console.warn('[stats] T3 activity log unavailable:', String(e?.message ?? e).slice(0, 120));
      return send(res, 200, { ...publicStats(), source: 'local-memory' });
    }
  }

  if (url.pathname === '/api/me' && req.method === 'GET') {
    const s = currentSession(req);
    return s ? send(res, 200, { did: s.did, kind: s.kind, network: NETWORK, agent: cfg.agentDid }) : send(res, 401, { error: 'signed_out' });
  }

  if (url.pathname === '/api/login/guest' && req.method === 'POST') {
    if (rateLimited(guestAttempts, ip, 10)) return send(res, 429, { error: 'rate_limited', message: 'Too many attempts. Wait a few minutes.' });
    const { privateKey, client } = await readJson(req);
    const key = normalizeEthPrivateKey(privateKey);
    if (!key) return send(res, 400, { error: 'bad_key', message: 'Invalid browser key.' });
    try {
      const { did } = await connectUserByEthKey(key);
      const token = issueToken(did, 'guest');
      track(did);
      if (client === 'extension') return send(res, 200, { did, kind: 'guest', token });
      return send(res, 200, { did, kind: 'guest' }, { 'Set-Cookie': sessionCookie(token) });
    } catch {
      return send(res, 502, { error: 'guest_login_failed', message: 'Could not create browser vault. Try again.' });
    }
  }

  if (url.pathname === '/api/login/start' && req.method === 'POST') {
    if (rateLimited(loginAttempts, ip, 8)) return send(res, 429, { error: 'rate_limited', message: 'Too many attempts. Wait a few minutes.' });
    const { email, locale } = await readJson(req);
    if (typeof email !== 'string' || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) {
      return send(res, 400, { error: 'bad_email', message: 'Enter a valid email address.' });
    }
    const loginId = randomBytes(16).toString('hex');
    const otp = deferred();
    const codeRequested = deferred();
    const done = connectUserByEmail(email.trim().toLowerCase(), () => {
      codeRequested.resolve();
      return otp.promise;
    }, typeof locale === 'string' ? locale.slice(0, 12) : undefined);
    done.catch(() => {}); // surfaced through /verify
    pendingLogins.set(loginId, { otp, done, created: Date.now() });
    // Wait until T3N has emailed the code (or failed).
    try {
      await Promise.race([codeRequested.promise, done.then(() => {})]);
    } catch (e) {
      pendingLogins.delete(loginId);
      return send(res, 502, { error: 'otp_failed', message: 'Could not send the sign-in code. Try again later.' });
    }
    return send(res, 200, { loginId });
  }

  if (url.pathname === '/api/login/verify' && req.method === 'POST') {
    const { loginId, code, client } = await readJson(req);
    const p = pendingLogins.get(loginId);
    if (!p) return send(res, 400, { error: 'no_login', message: 'Sign-in expired. Request a new code.' });
    if (typeof code !== 'string' || !/^\d{4,10}$/.test(code.trim())) return send(res, 400, { error: 'bad_code', message: 'Enter the code from the email.' });
    p.otp.resolve(code.trim());
    try {
      const { did } = await p.done;
      pendingLogins.delete(loginId);
      const token = issueToken(did, 'email');
      track(did);
      // The extension keeps the token as a bearer token instead of a cookie.
      if (client === 'extension') return send(res, 200, { did, kind: 'email', token });
      return send(res, 200, { did, kind: 'email' }, { 'Set-Cookie': sessionCookie(token) });
    } catch {
      pendingLogins.delete(loginId);
      return send(res, 401, { error: 'bad_code', message: 'That code did not work. Request a new one.' });
    }
  }

  if (url.pathname === '/api/logout' && req.method === 'POST') {
    // Stateless tokens: signing out clears the cookie; the extension discards its token.
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'mv_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }

  const vault = url.pathname.match(/^\/api\/vault\/(seal|restore|sessions|forget)$/);
  if (vault) {
    const s = currentSession(req);
    if (!s) return send(res, 401, { error: 'signed_out', message: 'Sign in first.' });
    const op = vault[1];
    try {
      const body = req.method === 'POST' ? await readJson(req) : {};
      const input =
        op === 'seal' ? { session: body.session, label: body.label, tokens: body.tokens } :
        op === 'restore' ? { session: body.session, text: body.text } :
        op === 'forget' ? (body.session ? { session: body.session } : {}) : {};
      const client = /^Bearer\s/.test(String(req.headers.authorization ?? '')) ? 'extension' : 'web';
      const out = await invokeAsAgent(cfg, op, input, s.did, client);
      track(s.did, op);
      return send(res, 200, out);
    } catch (e) {
      const pe = publicError(e);
      console.warn(`[vault] ${op} failed:`, e?.name, e?.status ?? '', e?.reason ?? '', String(e?.message ?? e).slice(0, 200).replace(/\[[A-Z]+_\d+\][^,}]*/g, '[…]'));
      return send(res, pe.status, pe);
    }
  }

  return send(res, 404, { error: 'not_found' });
}

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  if (rel === '/stats') rel = '/stats.html';
  if (rel === '/install') rel = '/install.html';
  if (rel === '/privacy') rel = '/privacy.html';
  // The masking engine is shared with the tests; serve it from src/.
  const file = rel === '/mask.js' ? path.join(ROOT, 'src', 'mask.js') : path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR) && rel !== '/mask.js') return send(res, 403, 'forbidden', { 'Content-Type': 'text/plain' });
  try {
    const body = await readFile(file);
    return send(res, 200, body, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  } catch {
    return send(res, 404, 'not found', { 'Content-Type': 'text/plain' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method_not_allowed' });
    return await serveStatic(req, res, url);
  } catch (e) {
    return send(res, e?.status ?? 500, { error: 'server_error', message: e?.status ? e.message : 'Unexpected error.' });
  }
});

server.listen(PORT, HOST, () => console.log(`MaskVault on http://${HOST}:${PORT}  (T3N ${NETWORK}, ${cfg.contractName}@${cfg.contractVersion})`));
