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

  let dead = false;
  let loopId = null;
  let scanTimer = null;
  let observer = null;
  const contextAlive = () => {
    try {
      return !dead && Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };
  function onInvalidated() {
    if (dead) return;
    dead = true;
    clearInterval(loopId);
    clearTimeout(scanTimer);
    observer?.disconnect();
  }

  let engine;
  const load = async () => {
    if (!contextAlive()) {
      onInvalidated();
      throw new Error('MaskVault was updated. Refresh this tab to reconnect.');
    }
    try {
      return (engine ??= await import(chrome.runtime.getURL('mask.js')));
    } catch (e) {
      if (/invalidated/i.test(String(e?.message ?? e))) onInvalidated();
      throw new Error('MaskVault was updated. Refresh this tab to reconnect.');
    }
  };
  async function call(type, extra = {}) {
    if (!contextAlive()) {
      onInvalidated();
      throw new Error('MaskVault was updated. Refresh this tab to reconnect.');
    }
    let r;
    try {
      r = await chrome.runtime.sendMessage({ type, ...extra });
    } catch (e) {
      if (/invalidated/i.test(String(e?.message ?? e)) || !contextAlive()) {
        onInvalidated();
        throw new Error('MaskVault was updated. Refresh this tab to reconnect.');
      }
      throw e;
    }
    if (!r?.ok) throw new Error(r?.error || 'MaskVault error');
    return r.data;
  }

  let state = { did: null, authKind: null, autoRestore: true, reviewBeforeMask: true };
  const refreshState = () => {
    if (!contextAlive()) return Promise.resolve();
    return call('state').then((s) => (state = s)).catch(() => {});
  };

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
      '#prompt-textarea[contenteditable]:not([contenteditable="false"]), div.ProseMirror[contenteditable]:not([contenteditable="false"]), div.ql-editor[contenteditable]:not([contenteditable="false"]), ' +
        // Logged-out ChatGPT uses a plain <textarea> instead of the ProseMirror editor.
        'textarea#prompt-textarea, textarea#mobile-composer-prompt, textarea[name="prompt"]',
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
    if (!contextAlive()) return;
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

  loopId = setInterval(() => {
    if (!contextAlive()) {
      onInvalidated();
      return;
    }
    place();
    placePills();
    updateCount().catch(() => {});
  }, 400);
  window.addEventListener('resize', place);

  // ---------- masking ----------
  const isField = (el) => el instanceof HTMLTextAreaElement;
  const readText = (el) => (isField(el) ? el.value : el.innerText.replace(/\n\n/g, '\n')).replace(/\n+$/, '');

  function writeText(el, text) {
    el.focus();
    if (isField(el)) {
      // execCommand keeps the edit in the page's undo stack and fires a real input event,
      // so React-controlled textareas pick up the new value.
      el.select();
      if (!document.execCommand('insertText', false, text)) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, text);
  }

  // ---------- review panel: untick anything that should stay as is ----------
  const panel = document.createElement('div');
  panel.className = 'mv-review';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Choose what to mask');
  root.append(panel);
  const TYPE_LABEL = { NAME: 'Name', ID: 'ID number', PHONE: 'Phone', EMAIL: 'Email', CARD: 'Card', ADDRESS: 'Address', DOB: 'Birth date', PASSPORT: 'Passport', NHI: 'NHI card', ACCOUNT: 'Account', CUSTOM: 'Custom term' };
  const closePanel = () => {
    panel.classList.remove('show');
    panel.replaceChildren();
  };

  // Live preview of the whole message: masked parts show their token, unticked parts stay as typed.
  function renderPreview(box, text, all, remask, skip, toggle) {
    const kept = all.filter((e) => skip.has(e.value)).map((e) => ({ ...e, kept: true }));
    const masked = remask([...skip]).entities.map((e) => ({ ...e, kept: false }));
    const spans = [...kept, ...masked].sort((a, b) => a.start - b.start);
    const parts = [];
    let at = 0;
    for (const s of spans) {
      if (s.start < at) continue;
      if (s.start > at) parts.push(document.createTextNode(text.slice(at, s.start)));
      const m = document.createElement('span');
      m.className = s.kept ? 'mv-pv-kept' : 'mv-pv-mask';
      m.textContent = s.kept ? s.value : s.token;
      m.title = s.kept ? 'Kept as is. Click to mask.' : `${s.value} · click to keep as is`;
      m.addEventListener('click', (e) => { e.preventDefault(); toggle(s.value); });
      parts.push(m);
      at = s.end;
    }
    if (at < text.length) parts.push(document.createTextNode(text.slice(at)));
    box.replaceChildren(...parts);
  }

  function openPanel(items, onConfirm, preview) {
    const el = composer();
    const r = el?.getBoundingClientRect();
    panel.replaceChildren();
    const head = document.createElement('div');
    head.className = 'mv-review-head';
    head.textContent = `Found ${items.length} personal detail${items.length === 1 ? '' : 's'}. Untick anything to keep as is.`;
    const list = document.createElement('div');
    list.className = 'mv-review-list';
    const boxes = items.map((it) => {
      const row = document.createElement('label');
      row.className = 'mv-review-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      const val = document.createElement('span');
      val.className = 'mv-review-val';
      val.textContent = it.value.length > 60 ? `${it.value.slice(0, 57)}…` : it.value;
      val.title = it.value;
      const tag = document.createElement('span');
      tag.className = 'mv-review-tag';
      tag.textContent = TYPE_LABEL[it.type] ?? it.type;
      const stateEl = document.createElement('span');
      stateEl.className = 'mv-review-state';
      row.append(cb, val, tag, stateEl);
      list.append(row);
      return { cb, it, row, stateEl };
    });
    const pvLabel = document.createElement('div');
    pvLabel.className = 'mv-review-sub';
    pvLabel.innerHTML = 'What the AI will see <span class="mv-key mv-pv-mask">masked</span> <span class="mv-key mv-pv-kept">kept</span>';
    const pv = document.createElement('div');
    pv.className = 'mv-review-preview';
    const hint = document.createElement('div');
    hint.className = 'mv-review-hint';
    hint.textContent = 'Missed something? Select it, right-click → "MaskVault: always mask".';
    const actions = document.createElement('div');
    actions.className = 'mv-review-actions';
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'mv-review-ok';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'mv-review-cancel';
    cancel.textContent = 'Cancel';
    const refresh = () => {
      const n = boxes.filter((b) => b.cb.checked).length;
      ok.textContent = n ? `Mask ${n}` : 'Mask none';
      ok.disabled = n === 0;
      for (const b of boxes) {
        b.row.classList.toggle('mv-off', !b.cb.checked);
        b.stateEl.textContent = b.cb.checked ? 'masked' : 'kept';
      }
      if (preview) {
        const skip = new Set(boxes.filter((b) => !b.cb.checked).map((b) => b.it.value));
        renderPreview(pv, preview.text, preview.all, preview.remask, skip, (value) => {
          const b = boxes.find((x) => x.it.value === value);
          if (b) { b.cb.checked = !b.cb.checked; refresh(); }
        });
      }
    };
    boxes.forEach((b) => b.cb.addEventListener('change', refresh));
    refresh();
    for (const b of [ok, cancel]) b.addEventListener('mousedown', (e) => e.preventDefault());
    ok.addEventListener('click', () => {
      const skip = boxes.filter((b) => !b.cb.checked).map((b) => b.it.value);
      closePanel();
      onConfirm(skip);
    });
    cancel.addEventListener('click', closePanel);
    actions.append(cancel, ok);
    panel.append(head, list, ...(preview ? [pvLabel, pv] : []), hint, actions);
    panel.classList.add('show');
    if (r) {
      panel.style.left = `${Math.max(8, Math.min(window.innerWidth - 380, r.right - 372))}px`;
      // Above the chat box when there is room (it usually sits at the bottom), else below it.
      const h = panel.offsetHeight;
      if (r.top - 46 - h >= 8) {
        panel.style.top = `${r.top - 46 - h}px`;
      } else {
        panel.style.top = `${Math.min(window.innerHeight - h - 8, r.bottom + 8)}px`;
      }
      panel.style.bottom = 'auto';
    }
    ok.focus();
  }

  async function maskNow({ review } = {}) {
    const el = composer();
    if (!el) return say('Click into the chat box first.', 'err');
    const text = readText(el);
    if (!text.trim()) return say('Type or paste your message first.');
    try {
      const { mask } = await load();
      const ctx = await call('maskContext');
      const customTerms = ctx.customTerms.split(/[,，、\n]/).map((s) => s.trim()).filter((s) => s.length >= 2);
      const opts = { vault: ctx.vault, startAfter: ctx.startAfter, customTerms };
      const preview = mask(text, opts);
      if (!preview.entities.length) {
        return say(
          HAS_TOKEN.test(text)
            ? 'Already masked. Send it, or add more text.'
            : 'No personal data found. Select anything sensitive and right-click → "MaskVault: always mask".',
        );
      }
      const wantReview = review ?? state.reviewBeforeMask !== false;
      if (wantReview) {
        const seen = new Map();
        for (const e of preview.entities) if (!seen.has(e.value)) seen.set(e.value, e);
        return openPanel([...seen.values()], (skip) => applyMask(el, text, { ...opts, skipValues: skip }), {
          text,
          all: preview.entities,
          remask: (skip) => mask(text, { ...opts, skipValues: skip }),
        });
      }
      return applyMask(el, text, opts);
    } catch (e) {
      say(`MaskVault: ${e.message}`, 'err');
    }
  }

  async function applyMask(el, text, opts) {
    try {
      const { mask } = await load();
      const r = mask(text, opts);
      const found = new Set(r.entities.map((e) => e.token)).size;
      if (!found) return say('Nothing masked. The message is unchanged.');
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
      if (res.signedIn) {
        state.did = res.did ?? state.did;
        state.authKind = res.authKind ?? state.authKind;
      }
      say(
        res.signedIn
          ? res.authKind === 'guest'
            ? `Masked ${found} detail${found === 1 ? '' : 's'} · sealed in this browser's guest T3 vault`
            : `Masked ${found} detail${found === 1 ? '' : 's'} · sealed in your T3 vault`
          : res.signedOut
            ? `Masked ${found} detail${found === 1 ? '' : 's'} · you were signed out of your T3 vault, so the map stays in this browser. Click the MaskVault icon to sign in again.`
            : `Masked ${found} detail${found === 1 ? '' : 's'} · map kept in this browser only${res.error ? ` (${res.error})` : ''}`,
        res.signedIn ? 'ok' : 'err',
      );
    } catch (e) {
      say(`MaskVault: ${e.message}`, 'err');
    }
  }

  btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the chat box selection
  btn.addEventListener('click', () => maskNow());
  if (contextAlive()) {
    chrome.runtime.onMessage.addListener((msg) => {
      // Alt+M is the quick path: mask everything detected without the review list.
      if (msg?.type === 'mask-now') maskNow({ review: false });
      if (msg?.type === 'toast') {
        say(msg.text, msg.kind || 'ok');
        if (msg.refresh) {
          lastText = null;
          customCache.at = 0;
        }
      }
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('show')) closePanel();
  });

  // ---------- restoring on screen ----------
  let vaultCache = null;
  let vaultAt = 0;
  const triedRemote = new Set();
  const canon = (m) => `[${m[1] ?? m[3]}_${m[2] ?? m[4]}]`;

  async function scan() {
    if (!contextAlive() || !state.autoRestore) return;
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

  const schedule = () => {
    if (!contextAlive()) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      if (contextAlive()) scan().catch(() => {});
    }, 350);
  };
  observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  refreshState().then(schedule);
  window.addEventListener('focus', () => {
    if (contextAlive()) refreshState().then(schedule);
  });
})();
