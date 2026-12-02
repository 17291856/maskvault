// Stateless HMAC-SHA256 session tokens for MaskVault web & Chrome extension.
// Keeps sign-ins valid across Render free-plan restarts without server-side storage.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000; // 30 days
const PREFIX = 'mv1';
const DID_RE = /^did:t3n:[0-9a-f]{40}$/;

export function deriveSessionSecret(rawKey) {
  return createHash('sha256').update(`maskvault-session-v1|${String(rawKey)}`).digest();
}

function hmac(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function signSessionToken({ did, kind, exp }, secret) {
  const payloadB64 = Buffer.from(JSON.stringify({ did, kind, exp }), 'utf8').toString('base64url');
  return `${PREFIX}.${payloadB64}.${hmac(payloadB64, secret)}`;
}

export function verifySessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return null;

  // Legacy 4-part format from v0.2.0: mv1.<40hex>.<expSec>.<sig> (email sign-ins).
  const legacy = token.match(/^mv1\.([0-9a-f]{40})\.(\d{9,11})\.([A-Za-z0-9_-]{43})$/);
  if (legacy) {
    const expected = createHmac('sha256', secret).update(`mv1.${legacy[1]}.${legacy[2]}`).digest();
    const given = Buffer.from(legacy[3], 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const exp = Number(legacy[2]) * 1000;
    if (exp <= now) return null;
    return { did: `did:t3n:${legacy[1]}`, kind: 'email', exp };
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expected = hmac(payloadB64, secret);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const data = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!data || typeof data !== 'object') return null;
    if (typeof data.did !== 'string' || !DID_RE.test(data.did)) return null;
    if (data.kind !== 'guest' && data.kind !== 'email') return null;
    if (typeof data.exp !== 'number' || !Number.isFinite(data.exp) || data.exp <= now) return null;
    return { did: data.did, kind: data.kind, exp: data.exp };
  } catch {
    return null;
  }
}

export function normalizeEthPrivateKey(raw) {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(?:0x)?([0-9a-fA-F]{64})$/);
  if (!m) return null;
  const hex = m[1].toLowerCase();
  if (/^0+$/.test(hex)) return null;
  return `0x${hex}`;
}
