// MaskVault extension service worker: holds the sign-in token and the in-memory
// vault, and talks to the MaskVault server (which relays to the T3N TEE vault).
// The local vault lives in chrome.storage.session: memory only, gone when the browser closes.

const DEFAULT_SERVER = 'https://maskvault.onrender.com';
const SESSION_ID = 'browser-extension';

const local = chrome.storage.local;
const mem = chrome.storage.session;

async function settings() {
  const s = await local.get({ server: DEFAULT_SERVER, token: null, did: null, autoRestore: true, customTerms: '', signedOutAt: null });
  return s;
}

async function api(path, body) {
  const { server, token } = await settings();
  const res = await fetch(`${server.replace(/\/+$/, '')}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  // Tell the user instead of silently falling back to browser-only mode.
  if (res.status === 401 && token) await local.set({ token: null, did: null, signedOutAt: Date.now() });
  if (!res.ok) throw new Error(data.message || `Server error ${res.status}`);
  return data;
}

async function getVault() {
  const { vault, sealed } = await mem.get({ vault: { version: 1, tokens: {} }, sealed: [] });
  return { vault, sealed };
}

// How far each token type has been numbered in the remote session, so a fresh
// browser never reuses a number that already means someone else in the vault.
async function remoteCounters() {
  const { did } = await settings();
  if (!did) return {};
  const cached = await mem.get({ counters: null });
  if (cached.counters) return cached.counters;
  try {
    const { sessions = [] } = await api('/api/vault/sessions');
    // Prefer the highest number used per type (contract >= 0.4 reports it); fall back to counts.
    const row = sessions.find((s) => s.session === SESSION_ID);
    const counters = row?.max ?? row?.types ?? {};
    await mem.set({ counters });
    return counters;
  } catch {
    return {};
  }
}

const handlers = {
  async state() {
    const s = await settings();
    const { vault } = await getVault();
    // The popup closes as soon as the user switches to their inbox, so a pending
    // sign-in is kept here and the popup reopens on the code step.
    const { pendingLogin } = await mem.get({ pendingLogin: null });
    const pendingEmail = pendingLogin && Date.now() - pendingLogin.at < 9 * 60_000 ? pendingLogin.email : null;
    return { server: s.server, did: s.did, autoRestore: s.autoRestore, customTerms: s.customTerms, localCount: Object.keys(vault.tokens).length, pendingEmail, signedOut: Boolean(s.signedOutAt) && !s.did };
  },
  async setSettings({ server, autoRestore, customTerms }) {
    const patch = {};
    if (typeof server === 'string' && /^https?:\/\//.test(server)) patch.server = server.trim();
    if (typeof autoRestore === 'boolean') patch.autoRestore = autoRestore;
    if (typeof customTerms === 'string') patch.customTerms = customTerms.slice(0, 2000);
    await local.set(patch);
    return handlers.state();
  },
  async loginStart({ email }) {
    const r = await api('/api/login/start', { email, locale: 'en' });
    await mem.set({ pendingLogin: { loginId: r.loginId, email, at: Date.now() } });
    return { email };
  },
  async loginCancel() {
    await mem.remove('pendingLogin');
    return { ok: true };
  },
  async loginVerify({ code }) {
    const { pendingLogin } = await mem.get({ pendingLogin: null });
    if (!pendingLogin) throw new Error('Sign-in expired. Request a new code.');
    try {
      const r = await api('/api/login/verify', { loginId: pendingLogin.loginId, code, client: 'extension' });
      await local.set({ token: r.token, did: r.did, signedOutAt: null });
      await mem.remove(['counters', 'pendingLogin']);
      return { did: r.did };
    } catch (e) {
      await mem.remove('pendingLogin'); // the server drops a login after a wrong code
      throw e;
    }
  },
  async logout() {
    await api('/api/logout', {}).catch(() => {});
    await local.set({ token: null, did: null, signedOutAt: null });
    await mem.clear();
    return { ok: true };
  },
  async maskContext() {
    const { vault } = await getVault();
    const { customTerms } = await settings();
    return { vault, startAfter: await remoteCounters(), customTerms };
  },
  // Store new pairs locally; seal the ones the vault does not have yet.
  async commit({ tokens }) {
    const { vault, sealed } = await getVault();
    Object.assign(vault.tokens, tokens);
    await mem.set({ vault });
    const { did, signedOutAt } = await settings();
    if (!did) return { sealed: 0, signedIn: false, signedOut: Boolean(signedOutAt) };
    const fresh = Object.fromEntries(Object.entries(tokens).filter(([t]) => !sealed.includes(t)));
    if (!Object.keys(fresh).length) return { sealed: 0, signedIn: true };
    await api('/api/vault/seal', { session: SESSION_ID, label: 'Browser extension', tokens: fresh });
    await mem.set({ sealed: [...sealed, ...Object.keys(fresh)] });
    return { sealed: Object.keys(fresh).length, signedIn: true };
  },
  // Restore tokens this browser does not hold, inside the TEE, in one call.
  async restoreRemote({ tokens }) {
    const { did } = await settings();
    if (!did || !tokens?.length) return { values: {} };
    const list = [...new Set(tokens)].slice(0, 200);
    const sep = '\n⁣\n';
    const r = await api('/api/vault/restore', { session: SESSION_ID, text: list.join(sep) });
    const parts = String(r.text ?? '').split(sep);
    const values = {};
    list.forEach((t, i) => {
      if (parts[i] !== undefined && parts[i] !== t) values[t] = parts[i];
    });
    // Cache in memory so the page can be re-rendered without another TEE call.
    const { vault } = await getVault();
    Object.assign(vault.tokens, values);
    await mem.set({ vault });
    return { values };
  },
  async localVault() {
    return (await getVault()).vault;
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const fn = handlers[msg?.type];
  if (!fn) return false;
  fn(msg)
    .then((data) => reply({ ok: true, data }))
    .catch((e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'mask-composer') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'mask-now' }).catch(() => {});
});
