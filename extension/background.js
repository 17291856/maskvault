// MaskVault extension service worker: manages guest/email T3 sessions, holds
// the in-memory vault, and talks to the MaskVault server (which relays to T3N).
// The local vault lives in chrome.storage.session: memory only, gone when the browser closes.

const DEFAULT_SERVER = 'https://maskvault.onrender.com';
const SESSION_ID = 'browser-extension';

const local = chrome.storage.local;
const mem = chrome.storage.session;

async function settings() {
  const s = await local.get({
    server: DEFAULT_SERVER,
    token: null,
    did: null,
    authKind: null,
    guestKey: null,
    autoRestore: true,
    reviewBeforeMask: true,
    customTerms: '',
    signedOutAt: null,
  });
  if (s.did && !s.authKind) s.authKind = 'email';
  return s;
}

function generateHexKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

let guestInflight = null;
async function ensureGuestSession() {
  guestInflight ??= (async () => {
    const s = await settings();
    let guestKey = s.guestKey;
    if (typeof guestKey !== 'string' || !/^(?:0x)?[0-9a-fA-F]{64}$/.test(guestKey)) {
      guestKey = generateHexKey();
      await local.set({ guestKey });
    }
    const res = await fetch(`${s.server.replace(/\/+$/, '')}/api/login/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ privateKey: guestKey, client: 'extension' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Server error ${res.status}`);
    await local.set({ token: data.token, did: data.did, authKind: 'guest', signedOutAt: null });
    await mem.remove('counters');
    return { ...s, token: data.token, did: data.did, authKind: 'guest', guestKey, signedOutAt: null };
  })().finally(() => {
    guestInflight = null;
  });
  return guestInflight;
}

async function api(path, body, retry = true) {
  const s = await settings();
  const { server, token, authKind, guestKey } = s;
  const res = await fetch(`${server.replace(/\/+$/, '')}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    if (authKind === 'guest' && guestKey && retry) {
      await local.set({ token: null, did: null });
      await ensureGuestSession();
      return api(path, body, false);
    }
    await local.set({ token: null, did: null, authKind: null, signedOutAt: Date.now() });
  }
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
    return {
      server: s.server,
      did: s.did,
      authKind: s.did ? s.authKind : null,
      autoRestore: s.autoRestore,
      reviewBeforeMask: s.reviewBeforeMask,
      customTerms: s.customTerms,
      localCount: Object.keys(vault.tokens).length,
      pendingEmail,
      signedOut: Boolean(s.signedOutAt) && !s.did,
    };
  },
  async setSettings({ server, autoRestore, reviewBeforeMask, customTerms }) {
    const patch = {};
    if (typeof reviewBeforeMask === 'boolean') patch.reviewBeforeMask = reviewBeforeMask;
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
      await local.set({ token: r.token, did: r.did, authKind: 'email', signedOutAt: null });
      await mem.remove(['counters', 'pendingLogin', 'sealed']);
      return { did: r.did, authKind: 'email' };
    } catch (e) {
      await mem.remove('pendingLogin'); // the server drops a login after a wrong code
      throw e;
    }
  },
  async logout() {
    await api('/api/logout', {}).catch(() => {});
    // Keep guestKey so the browser does not mint a second guest DID on future use.
    await local.set({ token: null, did: null, authKind: null, signedOutAt: null });
    await mem.clear();
    return { ok: true };
  },
  async maskContext() {
    const { vault } = await getVault();
    const { customTerms } = await settings();
    return { vault, startAfter: await remoteCounters(), customTerms };
  },
  // Store new pairs locally; lazily create a guest DID if needed, then seal into T3.
  async commit({ tokens }) {
    const { vault, sealed } = await getVault();
    Object.assign(vault.tokens, tokens);
    await mem.set({ vault });

    let s = await settings();
    try {
      if (!s.did || !s.token) {
        s = await ensureGuestSession();
      }
      const fresh = Object.fromEntries(Object.entries(tokens).filter(([t]) => !sealed.includes(t)));
      if (!Object.keys(fresh).length) {
        return { sealed: 0, signedIn: true, did: s.did, authKind: s.authKind };
      }
      await api('/api/vault/seal', { session: SESSION_ID, label: 'Browser extension', tokens: fresh });
      await mem.set({ sealed: [...sealed, ...Object.keys(fresh)] });
      return { sealed: Object.keys(fresh).length, signedIn: true, did: s.did, authKind: s.authKind };
    } catch (e) {
      const after = await settings();
      return {
        sealed: 0,
        signedIn: false,
        signedOut: Boolean(after.signedOutAt) && !after.did,
        error: String(e?.message ?? e),
      };
    }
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
  // Delete every map this browser's DID sealed in the TEE, and the in-memory copy.
  async forgetAll() {
    const { did } = await settings();
    if (did) await api('/api/vault/forget', {});
    await mem.remove(['vault', 'sealed', 'counters']);
    return { ok: true, remote: Boolean(did) };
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

// Right-click → "Always mask": add selected text the detector missed to the custom terms.
async function addCustomTerm(term) {
  const value = String(term ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (value.length < 2) return { added: false, value };
  const { customTerms } = await settings();
  const list = customTerms.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean);
  if (list.some((x) => x.toLowerCase() === value.toLowerCase())) return { added: false, value };
  list.push(value);
  await local.set({ customTerms: list.join(', ').slice(0, 2000) });
  return { added: true, value };
}
handlers.addCustomTerm = ({ term }) => addCustomTerm(term);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'mv-always-mask',
    title: 'MaskVault: always mask "%s"',
    contexts: ['selection', 'editable'],
    documentUrlPatterns: ['https://chatgpt.com/*', 'https://claude.ai/*', 'https://gemini.google.com/*'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'mv-always-mask' || !info.selectionText) return;
  const r = await addCustomTerm(info.selectionText);
  const text = r.added
    ? `"${r.value}" will always be masked. Click Mask to apply it to this message.`
    : `"${r.value}" is already on your always-mask list.`;
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'toast', text, kind: 'ok', refresh: true }).catch(() => {});
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'mask-composer') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'mask-now' }).catch(() => {});
});
