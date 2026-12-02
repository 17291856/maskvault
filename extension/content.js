// MaskVault content script for ChatGPT, Claude and Gemini.
// - A "Mask" button (and Alt+M) replaces personal data in the chat box with tokens.
// - Tokens in the page are restored on screen only; the AI never sees real values.
(() => {
  if (window.__maskvault) return;
  window.__maskvault = true;

  const TYPES = 'NAME|ID|PHONE|EMAIL|CARD|ADDRESS|DOB|PASSPORT|NHI|ACCOUNT|CUSTOM';
  // Same tolerance as restore(): [NAME_1], 【NAME_1】, [NAME 1], [ NAME-1 ], bare NAME_1.
  const LOOSE = new RegExp(`[\\[【]\\s*(${TYPES})[ _-]?(\\d+)\\s*[\\]】]|(?<![A-Za-z0-9_])(${TYPES})_(\\d+)(?![A-Za-z0-9_])`, 'g');
  const HAS_TOKEN = new RegExp(LOOSE.source);

  let engine;
  const load = async () => (engine ??= await import(chrome.runtime.getURL('mask.js')));
  const call = (type, extra = {}) =>
    chrome.runtime.sendMessage({ type, ...extra }).then((r) => {
      if (!r?.ok) throw new Error(r?.error || 'MaskVault error');
      return r.data;
    });

  let state = { did: null, autoRestore: true };
  const refreshState = () => call('state').then((s) => (state = s)).catch(() => {});

  // ---------- UI ----------
  const root = document.createElement('div');
  root.id = 'mv-root';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mv-btn';
  btn.title = 'Mask personal data in this message (Alt+M)';
  // Build with DOM APIs: Gemini enforces Trusted Types, so innerHTML is refused.
  const NS = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(NS, 'svg');
  icon.setAttribute('viewBox', '0 0 32 32');
  icon.setAttribute('aria-hidden', 'true');
  for (const [x, w, op] of [[7, 7, '1'], [17, 8, '.6']]) {
    const r = document.createElementNS(NS, 'rect');
    Object.entries({ x, y: 13, width: w, height: 6, rx: 2, fill: 'currentColor', opacity: op }).forEach(([k, v]) => r.setAttribute(k, String(v)));
    icon.append(r);
  }
  const label = document.createElement('span');
  label.textContent = 'Mask';
  btn.append(icon, label);
  const toast = document.createElement('div');
  toast.className = 'mv-toast';
  toast.setAttribute('role', 'status');
  root.append(btn, toast);
  document.documentElement.append(root);

  let toastTimer;
  function say(msg, kind = '') {
    toast.textContent = msg;
    toast.className = `mv-toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.className = 'mv-toast'), 5000);
  }

  function composer() {
    const list = document.querySelectorAll(
      '#prompt-textarea[contenteditable]:not([contenteditable="false"]), div.ProseMirror[contenteditable]:not([contenteditable="false"]), div.ql-editor[contenteditable]:not([contenteditable="false"])',
    );
    // The chat box is the lowest editor on screen; AI-generated cards (e.g. ChatGPT's
    // email card) also use ProseMirror but sit above it.
    let best = null;
    let bestBottom = -Infinity;
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (r.width > 200 && r.height > 0 && el.offsetParent !== null && r.bottom > bestBottom) {
        best = el;
        bestBottom = r.bottom;
      }
    }
    return best;
  }

  function place() {
    const el = composer();
    if (!el) {
      btn.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    btn.style.display = 'flex';
    btn.style.top = `${Math.max(8, r.top - 40)}px`;
    btn.style.left = `${Math.min(window.innerWidth - 96, r.right - 84)}px`;
    toast.style.top = `${Math.max(8, r.top - 84)}px`;
    toast.style.left = `${Math.max(8, Math.min(window.innerWidth - 340, r.right - 330))}px`;
  }
  // Editable AI cards (ChatGPT email / message drafts) are never rewritten, because the
  // site could sync that text back to the AI. The whole card keeps its tokens (so it never
  // shows a mix of real and masked text) and gets a "Copy restored" pill instead.
  function cardOf(editable) {
    const box = composer();
    let el = editable;
    for (let i = 0; i < 8 && el.parentElement; i++) {
      const parent = el.parentElement;
      if (box && parent.contains(box)) break;
      el = parent;
      const cs = getComputedStyle(el);
      const rounded = parseFloat(cs.borderTopLeftRadius) >= 8;
      const framed = parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none';
      if (rounded && framed) return el;
    }
    return editable.parentElement?.parentElement ?? editable;
  }

  function editableCards() {
    const box = composer();
    const cards = new Set();
    for (const el of document.querySelectorAll('[contenteditable]:not([contenteditable="false"])')) {
      if (el === box || el.closest('#mv-root') || (box && el.contains(box))) continue;
      cards.add(cardOf(el));
    }
    return [...cards];
  }

  const pills = new Map(); // card element -> pill button
  function placePills() {
    const seen = new Set();
    for (const el of editableCards()) {
      if (!HAS_TOKEN.test(el.textContent)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 16 || r.bottom < 0 || r.top > innerHeight) continue;
      if ([...seen].some((o) => o.contains(el))) continue;
      seen.add(el);
      let pill = pills.get(el);
      if (!pill) {
        pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'mv-pill';
        pill.textContent = 'Copy restored';
        pill.title = 'Copy this card with the real data put back (the card itself is not changed)';
        pill.addEventListener('mousedown', (e) => e.preventDefault());
        pill.addEventListener('click', () => copyRestored(el));
        root.append(pill);
        pills.set(el, pill);
      }
      // Sit just above the card's top-right corner so it never covers the card's text or icons.
      pill.style.top = `${Math.max(8, r.top - 32)}px`;
      pill.style.left = `${Math.max(8, r.right - 132)}px`;
      pill.style.display = 'block';
    }
    for (const [el, pill] of pills) {
      if (!seen.has(el)) {
        pill.style.display = 'none';
        if (!el.isConnected) {
          pill.remove();
          pills.delete(el);
        }
      }
    }
  }

  // The card's own text fields only (subject, body), not its button labels.
  function cardText(card) {
    const fields = [...card.querySelectorAll('[contenteditable]:not([contenteditable="false"])')];
    const outer = fields.filter((f) => !fields.some((o) => o !== f && o.contains(f)));
    const text = outer.map((f) => f.innerText.trim()).filter(Boolean).join('\n\n');
    return text || card.innerText;
  }

  async function copyRestored(el) {
    try {
      const { restore } = await load();
      if (!vaultCache) vaultCache = await call('localVault').catch(() => ({ tokens: {} }));
      const source = cardText(el);
      let r = restore(source, vaultCache);
      const missing = [...new Set([...r.restored.matchAll(LOOSE)].map(canon))];
      if (missing.length && state.did) {
        const { values } = await call('restoreRemote', { tokens: missing });
        Object.assign(vaultCache.tokens, values);
        r = restore(source, vaultCache);
      }
      await navigator.clipboard.writeText(r.restored);
      const left = [...r.restored.matchAll(LOOSE)].length;
      say(left ? `Copied. ${left} token(s) could not be restored.` : 'Copied with the real data. Paste it into LINE, email or wherever you need.', left ? 'err' : 'ok');
    } catch (e) {
      say(`MaskVault: ${e.message}`, 'err');
    }
  }

  // Live count: "Mask (3)" while the chat box holds unmasked personal data.
  let lastText = null;
  let customCache = { at: 0, terms: [] };
  async function updateCount() {
    const el = composer();
    const text = el ? readText(el) : '';
    if (text === lastText) return;
    lastText = text;
    if (!engine || !text.trim()) {
      label.textContent = 'Mask';
      btn.classList.remove('mv-has');
      return;
    }
    if (Date.now() - customCache.at > 15_000) {
      const ctx = await call('maskContext').catch(() => null);
      customCache = { at: Date.now(), terms: (ctx?.customTerms ?? '').split(/[,，、\n]/).map((x) => x.trim()).filter((x) => x.length >= 2) };
    }
    const n = new Set(engine.mask(text, { customTerms: customCache.terms }).entities.map((e) => e.value)).size;
    label.textContent = n ? `Mask (${n})` : 'Mask';
    btn.classList.toggle('mv-has', n > 0);
    btn.title = n ? `${n} personal detail${n === 1 ? '' : 's'} found. Click to mask before you send (Alt+M)` : 'Mask personal data in this message (Alt+M)';
  }
  load().catch(() => {});

  setInterval(() => {
    place();
    placePills();
    updateCount().catch(() => {});
  }, 400);
  window.addEventListener('resize', place);

  // ---------- masking ----------
  const readText = (el) => el.innerText.replace(/\n\n/g, '\n').replace(/\n+$/, '');

  function writeText(el, text) {
    el.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, text);
  }

  async function maskNow() {
    const el = composer();
    if (!el) return say('Click into the chat box first.', 'err');
    const text = readText(el);
    if (!text.trim()) return say('Type or paste your message first.');
    try {
      const { mask } = await load();
      const ctx = await call('maskContext');
      const customTerms = ctx.customTerms.split(/[,，、\n]/).map((s) => s.trim()).filter((s) => s.length >= 2);
      const r = mask(text, { vault: ctx.vault, startAfter: ctx.startAfter, customTerms });
      const found = new Set(r.entities.map((e) => e.token)).size;
      if (!found) {
        return say(
          HAS_TOKEN.test(text)
            ? 'Already masked. Send it, or add more text.'
            : 'No personal data found. Add extra terms in the MaskVault popup if needed.',
        );
      }
      writeText(el, r.masked);
      const firstToken = r.entities[0].token;
      if (!readText(el).includes(firstToken)) {
        await navigator.clipboard.writeText(r.masked).catch(() => {});
        say('Could not edit the chat box here. The masked text is copied: select all and paste (Ctrl+V).', 'err');
      }
      const newPairs = Object.fromEntries(r.entities.map((e) => [e.token, e.value]));
      const res = await call('commit', { tokens: newPairs });
      vaultCache = null;
      lastText = null;
      say(
        res.signedIn
          ? `Masked ${found} detail${found === 1 ? '' : 's'} · sealed in your T3 vault`
          : res.signedOut
            ? `Masked ${found} detail${found === 1 ? '' : 's'} · you were signed out of your T3 vault, so the map stays in this browser. Click the MaskVault icon to sign in again.`
            : `Masked ${found} detail${found === 1 ? '' : 's'} · map kept in this browser only (sign in to seal it in T3)`,
        res.signedOut ? 'err' : 'ok',
      );
    } catch (e) {
      say(`MaskVault: ${e.message}`, 'err');
    }
  }

  btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the chat box selection
  btn.addEventListener('click', maskNow);
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'mask-now') maskNow();
  });

  // ---------- restoring on screen ----------
  let vaultCache = null;
  let vaultAt = 0;
  const triedRemote = new Set();
  const canon = (m) => `[${m[1] ?? m[3]}_${m[2] ?? m[4]}]`;

  async function scan() {
    if (!state.autoRestore) return;
    if (!vaultCache || Date.now() - vaultAt > 10_000) {
      vaultCache = await call('localVault').catch(() => ({ tokens: {} }));
      vaultAt = Date.now();
    }
    // Streaming renderers (ChatGPT) can split "[NAME_1]" across several text nodes, so
    // tokens are matched per block of text. Only nodeValue is edited, never the DOM
    // structure, so the page's own renderer keeps working.
    const SKIP = '[contenteditable]:not([contenteditable="false"]), textarea, input, script, style, #mv-root';
    const BLOCK = 'p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, dd, dt, figcaption, div';
    const blocks = new Set();
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/[\[【_]/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    while (tw.nextNode()) {
      const p = tw.currentNode.parentElement;
      const block = p?.closest(BLOCK);
      if (block && !p.closest(SKIP)) blocks.add(block);
    }
    const cards = editableCards();
    const unknown = new Set();
    for (const block of blocks) {
      if (!HAS_TOKEN.test(block.textContent)) continue;
      if (cards.some((c) => c.contains(block))) continue; // cards stay fully masked
      const nodes = [];
      const starts = [];
      let text = '';
      const inner = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (inner.nextNode()) {
        const n = inner.currentNode;
        if (n.parentElement?.closest(SKIP)) continue;
        nodes.push(n);
        starts.push(text.length);
        text += n.nodeValue;
      }
      const matches = [...text.matchAll(LOOSE)].reverse(); // right to left keeps earlier offsets valid
      let changed = false;
      for (const m of matches) {
        const token = canon(m);
        const value = vaultCache.tokens[token];
        if (value === undefined) {
          if (!triedRemote.has(token)) unknown.add(token);
          continue;
        }
        const s0 = m.index;
        const e0 = m.index + m[0].length;
        let placed = false;
        for (let i = 0; i < nodes.length; i++) {
          const st = starts[i];
          const v = nodes[i].nodeValue;
          const en = st + v.length;
          if (en <= s0 || st >= e0) continue;
          const keepHead = placed ? '' : v.slice(0, Math.max(0, s0 - st));
          const keepTail = e0 < en ? v.slice(e0 - st) : '';
          nodes[i].nodeValue = keepHead + (placed ? '' : value) + keepTail;
          placed = true;
        }
        changed = true;
      }
      if (changed) {
        block.dataset.mvRestored = '1';
        block.title = 'Restored on your screen by MaskVault. The AI only saw tokens.';
      }
    }
    if (unknown.size && state.did) {
      unknown.forEach((t) => triedRemote.add(t));
      try {
        const { values } = await call('restoreRemote', { tokens: [...unknown] });
        if (Object.keys(values).length) {
          Object.assign(vaultCache.tokens, values);
          schedule();
        }
      } catch {
        // signed out or vault unavailable: leave tokens visible
      }
    }
  }

  let scanTimer;
  const schedule = () => {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => scan().catch(() => {}), 350);
  };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });

  refreshState().then(schedule);
  window.addEventListener('focus', () => refreshState().then(schedule));
})();
