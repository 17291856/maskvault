import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  SESSION_TTL_MS,
  deriveSessionSecret,
  signSessionToken,
  verifySessionToken,
  normalizeEthPrivateKey,
} from '../server/session.mjs';

const secret = deriveSessionSecret('test-agent-key-secret');
const did = 'did:t3n:2d360002cbd3cba0e82a978eac5737d0bdbc055d';

test('sign and verify round-trip for guest and email kinds', () => {
  const now = 1_700_000_000_000;
  for (const kind of ['guest', 'email']) {
    const token = signSessionToken({ did, kind, exp: now + SESSION_TTL_MS }, secret);
    assert.match(token, /^mv1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const verified = verifySessionToken(token, secret, now + 1000);
    assert.deepEqual(verified, { did, kind, exp: now + SESSION_TTL_MS });
  }
});

test('verify rejects tampered, wrong-secret, expired, and malformed tokens', () => {
  const now = 1_700_000_000_000;
  const token = signSessionToken({ did, kind: 'guest', exp: now + 60_000 }, secret);
  const [prefix, payload, sig] = token.split('.');

  // Tampered payload
  const fakePayload = Buffer.from(JSON.stringify({ did, kind: 'email', exp: now + 60_000 })).toString('base64url');
  assert.equal(verifySessionToken(`${prefix}.${fakePayload}.${sig}`, secret, now), null);

  // Tampered signature
  const flipped = (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1);
  assert.equal(verifySessionToken(`${prefix}.${payload}.${flipped}`, secret, now), null);

  // Wrong secret
  assert.equal(verifySessionToken(token, deriveSessionSecret('other-secret'), now), null);

  // Expired
  assert.equal(verifySessionToken(token, secret, now + 60_000), null);
  assert.equal(verifySessionToken(token, secret, now + 61_000), null);

  // Malformed
  assert.equal(verifySessionToken('', secret, now), null);
  assert.equal(verifySessionToken('mv0.abc.def', secret, now), null);
  assert.equal(verifySessionToken(null, secret, now), null);

  // Invalid DID / kind signed with real secret
  const badDid = signSessionToken({ did: 'did:t3n:xyz', kind: 'guest', exp: now + 60_000 }, secret);
  assert.equal(verifySessionToken(badDid, secret, now), null);
  const badKind = signSessionToken({ did, kind: 'admin', exp: now + 60_000 }, secret);
  assert.equal(verifySessionToken(badKind, secret, now), null);
});

test('verify accepts legacy 4-part tokens from v0.2.0 as email kind', () => {
  const now = 1_700_000_000_000;
  const expSec = Math.floor((now + 60_000) / 1000);
  const body = `mv1.${did.replace('did:t3n:', '')}.${expSec}`;
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  assert.deepEqual(verifySessionToken(`${body}.${sig}`, secret, now), {
    did,
    kind: 'email',
    exp: expSec * 1000,
  });
});

test('normalizeEthPrivateKey accepts valid 64-hex keys and rejects invalid ones', () => {
  const hex = 'A1'.repeat(32);
  assert.equal(normalizeEthPrivateKey(hex), `0x${'a1'.repeat(32)}`);
  assert.equal(normalizeEthPrivateKey(`  0x${hex}  `), `0x${'a1'.repeat(32)}`);

  assert.equal(normalizeEthPrivateKey('0x' + '0'.repeat(64)), null);
  assert.equal(normalizeEthPrivateKey('0'.repeat(64)), null);
  assert.equal(normalizeEthPrivateKey('0x1234'), null);
  assert.equal(normalizeEthPrivateKey('0x' + 'g'.repeat(64)), null);
  assert.equal(normalizeEthPrivateKey(null), null);
});
