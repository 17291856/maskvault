import { mask, restore, TYPES } from '/mask.js';

// ---------- i18n ----------
const I18N = {
  zh: {
    badge: 'T3N 測試網', signIn: '登入', signOut: '登出', getExt: '安裝擴充功能',
    heroExt: '安裝免費的瀏覽器擴充功能：在 ChatGPT、Claude、Gemini 一鍵遮罩 →',
    heroTitle: '把個資遮好，再問 AI。',
    heroSub: '貼上合約、病歷、履歷或客訴信，MaskVault 會在你的瀏覽器裡把姓名、身分證、電話、地址換成代號。AI 回答後，再一鍵換回真實資料。對照表封存在 Terminal 3 的 TEE 保險庫，我們的中繼伺服器不儲存、不記錄。',
    s1Title: '貼上原文', sample: '放範例', s1Ph: '在這裡貼上要問 AI 的文字……', options: '遮罩設定',
    customLabel: '也要遮的詞（用逗號分隔，例如公司名、專案代號）', customPh: '晨光科技, Bluefin', customHint: '這些詞只存在你這台瀏覽器。',
    maskedTitle: '遮罩後（可以安心貼給 AI）', copyMasked: '複製遮罩後文字',
    chipHint: '點一下可以取消或恢復遮罩這一項。', addSel: '把選取的文字加入遮罩',
    addSelNone: '先在上面的框框裡選取要遮的文字', addSelDone: (v) => `「${v}」已加入遮罩詞，以後都會遮`, keep: '保留',
    s2Title: '貼上 AI 的回答', s2Ph: '把 ChatGPT、Claude、Gemini 的回答貼回來……', restore: '還原真實資料', copyRestored: '複製還原結果',
    vaultTitle: '我的 T3 保險庫', newSession: '開新對話',
    vaultPitch: '打開就能用，免註冊：第一次複製遮罩後文字時，MaskVault 會在背景為這台瀏覽器建立一個訪客 Terminal 3 DID，把對照表封存在 TEE 保險庫。想換電腦還原，再隨時用 Email 登入即可。',
    signInVault: '用 Email 登入（選填）', yourDid: '你的 DID：', forgetAll: '刪除全部紀錄',
    guestBadge: '訪客 DID（這台瀏覽器）', emailBadge: 'Email DID（可跨裝置）',
    guestPrefix: '訪客 · ', upgradeEmail: '用 Email 登入以跨裝置還原',
    creatingGuest: '建立這台瀏覽器的訪客保險庫並封存中……',
    sealedGuest: (n) => `已封存 ${n} 組對照到這台瀏覽器的訪客 T3 保險庫`,
    howTitle: '怎麼保護你',
    how1: '遮罩在你的瀏覽器裡完成，原文不會送到任何 AI。',
    how2: '對照表（例如 [NAME_1] → 王小明）封存在 Terminal 3 的可信執行環境（TEE）。保險庫合約沒有對外連網的能力，資料出不去。',
    how3: '還原在 TEE 裡做完才回傳結果，對照表本身從不離開保險庫，每一次存取都留下不可竄改的紀錄。',
    how4: '隨時可以一鍵刪除你的全部紀錄。',
    how5: '老實說明：新的 Terminal 3 帳號沒有 credits，無法自己呼叫保險庫，所以目前由 MaskVault 伺服器代為轉送。伺服器只在記憶體中轉交、不寫入硬碟、不記錄內容；合約只接受 MaskVault 代理代他人操作。等 Terminal 3 開放免 credits 授權，就會改成由你自己的身分直接呼叫。',
    how6: '訪客 DID 透明揭露：若尚未用 Email 登入，第一次實際遮罩個資時，瀏覽器會在本地產生一把專屬金鑰並登入一個訪客 T3 DID（就像錢包自動產生地址）。純瀏覽不按遮罩不會建立任何假 DID，T3 紀錄上的每一次呼叫都來自真實使用。',
    footer: 'MaskVault · 建構於 Terminal 3 T3N', statsLink: '公開使用數據', privacyLink: '隱私權政策',
    loginTitle: '登入 T3 保險庫', loginSub: 'Terminal 3 會寄一組驗證碼到你的信箱，登入後你會有自己的去中心化身分（DID）。',
    sendCode: '寄驗證碼', codeLabel: '驗證碼', verify: '登入', cancel: '取消',
    found: (n) => `找到 ${n} 處個資`, none: '沒有找到個資', maskedEmpty: '遮罩結果會出現在這裡', restoredEmpty: '還原結果會出現在這裡',
    copied: '已複製，可以貼給 AI 了', sealing: '封存到 T3 保險庫中……', sealed: (n) => `已封存 ${n} 組對照到 T3 保險庫`,
    localOnly: '已複製。對照表只存在這個分頁（登入可封存到 T3）',
    restoring: '在 T3 保險庫裡還原中……', restoredN: (n) => `還原了 ${n} 處`, restoredLocal: (n) => `在這個分頁還原了 ${n} 處`,
    nothingToRestore: '先貼上 AI 的回答', noVault: '這個對話還沒有對照表：先在步驟 1 複製遮罩後文字',
    sending: '寄送中……', codeSent: (e) => `驗證碼已寄到 ${e}`, verifying: '驗證中……', signedIn: '登入成功',
    sessionsEmpty: '還沒有紀錄。複製遮罩後文字時會自動封存。', items: (n) => `${n} 組對照`, current: '目前對話', resume: '接續', del: '刪除',
    confirmAll: '確定要刪除保險庫裡的全部紀錄嗎？刪除後無法還原。', confirmOne: '確定刪除這筆紀錄？',
    sessionLabel: (d) => `對話 ${d}`, err: '發生錯誤', copyFail: '無法存取剪貼簿，請手動複製',
    typeNames: { NAME: '姓名', ID: '身分證', PHONE: '電話', EMAIL: 'Email', CARD: '信用卡', ADDRESS: '地址', DOB: '生日', PASSPORT: '護照', NHI: '健保卡', ACCOUNT: '帳號', CUSTOM: '自訂' },
    sampleText: '立約人：王小明（以下簡稱甲方），身分證字號 A123456789，\n手機 0912-345-678，Email: ming.wang@example.com，\n住址：臺北市大安區忠孝東路四段100巷5弄12號3樓。\n甲方於晨光科技任職，薪資轉帳帳號：(812) 0012-3456-7890。\n\n請幫我檢查這份租屋合約有沒有對王小明不利的條款，並寫一封回信給房東陳美麗小姐。',
  },
  en: {
    badge: 'T3N testnet', signIn: 'Sign in', signOut: 'Sign out', getExt: 'Get the extension',
    heroExt: 'Install the free browser extension: one click to mask in ChatGPT, Claude and Gemini →',
    heroTitle: 'Mask it first. Then ask the AI.',
    heroSub: 'Paste a contract, a medical note, a CV or a customer email. MaskVault swaps names, ID numbers, phones and addresses for tokens right in your browser. When the AI answers, restore the real values in one click. The mapping is sealed in a Terminal 3 TEE vault; our relay server never stores or logs it.',
    s1Title: 'Paste your text', sample: 'Try a sample', s1Ph: 'Paste what you want to ask the AI…', options: 'Masking options',
    customLabel: 'Extra terms to mask (comma-separated, e.g. company or project names)', customPh: 'Acme Corp, Bluefin', customHint: 'These terms stay in this browser only.',
    maskedTitle: 'Masked (safe to paste into any AI)', copyMasked: 'Copy masked text',
    chipHint: 'Click an item to keep it as is, click again to mask it.', addSel: 'Mask selected text',
    addSelNone: 'Select the text to mask in the box above first', addSelDone: (v) => `"${v}" added to your mask terms`, keep: 'kept',
    s2Title: 'Paste the AI reply', s2Ph: 'Paste the reply from ChatGPT, Claude or Gemini…', restore: 'Restore real values', copyRestored: 'Copy restored text',
    vaultTitle: 'My T3 vault', newSession: 'New conversation',
    vaultPitch: 'Ready right away — the first time you mask personal data here, MaskVault automatically creates a guest Terminal 3 DID for this browser and seals your mapping in a TEE vault. Sign in with email anytime to sync and restore across devices.',
    signInVault: 'Sign in with email (optional)', yourDid: 'Your DID: ', forgetAll: 'Delete everything',
    guestBadge: 'Guest DID (this browser)', emailBadge: 'Email DID (cross-device)',
    guestPrefix: 'Guest · ', upgradeEmail: 'Sign in with email to sync across devices',
    creatingGuest: 'Creating browser guest vault & sealing…',
    sealedGuest: (n) => `Sealed ${n} pair${n === 1 ? '' : 's'} into this browser's guest T3 vault`,
    howTitle: 'How it protects you',
    how1: 'Masking happens in your browser. The original text is never sent to any AI.',
    how2: 'The mapping (e.g. [NAME_1] → Jane Doe) is sealed in a Terminal 3 trusted execution environment. The vault contract has no network access, so the data cannot leave.',
    how3: 'Restoring runs inside the TEE and returns only the result. The mapping itself never leaves the vault, and every access is written to a tamper-evident log.',
    how4: 'Delete all of your records at any time.',
    how5: 'Honest note: new Terminal 3 accounts have no credits to call the vault themselves, so the MaskVault server relays your calls today. It passes data through memory only, writes nothing to disk and logs no content, and the contract accepts a named user only from the MaskVault agent. Once T3 supports zero-credit delegation, calls will go straight from your own identity.',
    how6: 'Guest DID disclosure: if you haven\'t signed in with email, your first real mask generates one browser-local key and authenticates a single guest DID for this browser on Terminal 3. Idle visitors never create a DID, and every recorded T3 call comes from real masking or restore usage.',
    footer: 'MaskVault · built on Terminal 3 T3N', statsLink: 'Public usage stats', privacyLink: 'Privacy',
    loginTitle: 'Sign in to your T3 vault', loginSub: 'Terminal 3 emails you a code. Signing in gives you your own decentralised identity (DID).',
    sendCode: 'Email me a code', codeLabel: 'Code', verify: 'Sign in', cancel: 'Cancel',
    found: (n) => `${n} personal detail${n === 1 ? '' : 's'} found`, none: 'No personal data found', maskedEmpty: 'The masked text appears here', restoredEmpty: 'The restored text appears here',
    copied: 'Copied. Paste it into your AI.', sealing: 'Sealing into your T3 vault…', sealed: (n) => `Sealed ${n} pair${n === 1 ? '' : 's'} into your T3 vault`,
    localOnly: 'Copied. The mapping lives in this tab only (sign in to seal it in T3).',
    restoring: 'Restoring inside your T3 vault…', restoredN: (n) => `Restored ${n}`, restoredLocal: (n) => `Restored ${n} in this tab`,
    nothingToRestore: 'Paste the AI reply first', noVault: 'No mapping for this conversation yet: copy the masked text in step 1 first',
    sending: 'Sending…', codeSent: (e) => `Code sent to ${e}`, verifying: 'Checking…', signedIn: 'Signed in',
    sessionsEmpty: 'Nothing yet. Copying masked text seals it automatically.', items: (n) => `${n} pair${n === 1 ? '' : 's'}`, current: 'current', resume: 'Resume', del: 'Delete',
    confirmAll: 'Delete every record in your vault? This cannot be undone.', confirmOne: 'Delete this record?',
    sessionLabel: (d) => `Conversation ${d}`, err: 'Something went wrong', copyFail: 'Clipboard unavailable, copy it manually',
    typeNames: { NAME: 'Name', ID: 'National ID', PHONE: 'Phone', EMAIL: 'Email', CARD: 'Card', ADDRESS: 'Address', DOB: 'Birth date', PASSPORT: 'Passport', NHI: 'NHI card', ACCOUNT: 'Bank account', CUSTOM: 'Custom' },
    sampleText: "Hi, I'm John Smith (SSN 123-45-6789, phone +1 415-555-0132, email john.smith@example.com).\nI live at 221B Baker Street, Apt 4. DOB: 1990-05-17, Passport No. 312345678, card 4111 1111 1111 1111.\n\nPlease check my lease for unfair clauses and draft a reply to my landlord Ms. Emily Chen.",
  },
};

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`mv:${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`mv:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

// English by default (international audience); 中文 stays one click away and is remembered.
let lang = store.get('lang', 'en');
const t = (key, ...args) => { const v = I18N[lang][key]; return typeof v === 'function' ? v(...args) : v; };

const $ = (id) => document.getElementById(id);
const els = Object.fromEntries([
  'input', 'masked', 'maskCount', 'copyMasked', 'sealStatus', 'reply', 'restoreBtn', 'restoreStatus', 'restored', 'copyRestored',
  'customTerms', 'typeToggles', 'sampleBtn', 'langBtn', 'signInBtn', 'signInBtn2', 'signOutBtn', 'who', 'netBadge',
  'vaultSignedOut', 'vaultSignedIn', 'vaultKind', 'didText', 'sessionList', 'newSession', 'upgradeEmailBtn', 'forgetAll',
  'loginDialog', 'loginForm', 'emailStep', 'codeStep', 'emailInput', 'codeInput', 'sendCode', 'verifyCode', 'loginStatus', 'closeLogin',
].map((id) => [id, $(id)]));

// ---------- state ----------
const state = {
  did: null,
  authKind: null, // null | 'guest' | 'email'
  disabled: new Set(store.get('disabled', [])),
  skip: new Set(), // values the user clicked to keep unmasked
  session: null, // { id, label, vault: {tokens}, sealed: Set, startAfter: {}, remoteCount }
  sessions: [],
  lastMask: null,
};

function newSession() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
  const d = new Date();
  const label = t('sessionLabel', `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  state.session = { id, label, vault: { version: 1, tokens: {} }, sealed: new Set(), startAfter: {}, remoteCount: 0 };
}
newSession();

// ---------- rendering ----------
function applyI18n() {
  document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  els.langBtn.textContent = lang === 'zh' ? 'EN' : '中文';
  els.masked.dataset.empty = t('maskedEmpty');
  els.restored.dataset.empty = t('restoredEmpty');
  els.sessionList.dataset.empty = t('sessionsEmpty');
  renderTypeToggles();
  renderMask();
  renderSessions();
}

function renderTypeToggles() {
  els.typeToggles.replaceChildren(...Object.values(TYPES).filter((ty) => ty !== 'CUSTOM').map((ty) => {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !state.disabled.has(ty);
    box.addEventListener('change', () => {
      box.checked ? state.disabled.delete(ty) : state.disabled.add(ty);
      store.set('disabled', [...state.disabled]);
      renderMask();
    });
    label.append(box, t('typeNames')[ty]);
    return label;
  }));
}

const TOKEN_SPLIT = /(\[(?:NAME|ID|PHONE|EMAIL|CARD|ADDRESS|DOB|PASSPORT|NHI|ACCOUNT|CUSTOM)_\d+\])/;
function renderTokens(el, text) {
  el.replaceChildren(...text.split(TOKEN_SPLIT).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const m = document.createElement('mark');
    m.textContent = part;
    return m;
  }));
}

function customTerms() {
  return els.customTerms.value.split(/[,，、\n]/).map((s) => s.trim()).filter((s) => s.length >= 2);
}

function renderMask() {
  const text = els.input.value;
  if (!text.trim()) {
    state.lastMask = null;
    els.masked.replaceChildren();
    els.maskCount.textContent = '';
    return;
  }
  const opts = {
    vault: state.session.vault,
    customTerms: customTerms(),
    disabledTypes: [...state.disabled],
    startAfter: state.session.startAfter,
  };
  const all = mask(text, opts);
  const r = state.skip.size ? mask(text, { ...opts, skipValues: [...state.skip] }) : all;
  state.lastMask = r;
  renderTokens(els.masked, r.masked);
  const unique = new Set(r.entities.map((e) => e.token)).size;
  els.maskCount.textContent = unique ? t('found', unique) : t('none');
  renderEntities(all.entities);
}

// One chip per detected value: click to keep it as is (or mask it again).
function renderEntities(entities) {
  const list = document.getElementById('entityList');
  const hint = document.getElementById('chipHint');
  const seen = new Map();
  for (const e of entities) if (!seen.has(e.value)) seen.set(e.value, e);
  list.replaceChildren(...[...seen.values()].map((e) => {
    const kept = state.skip.has(e.value);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip${kept ? ' kept' : ''}`;
    b.setAttribute('aria-pressed', String(!kept));
    const v = document.createElement('span');
    v.className = 'chip-val';
    v.textContent = e.value.length > 40 ? `${e.value.slice(0, 37)}…` : e.value;
    const tag = document.createElement('span');
    tag.className = 'chip-tag';
    tag.textContent = kept ? t('keep') : (t('typeNames')[e.type] ?? e.type);
    b.append(v, tag);
    b.title = e.value;
    b.addEventListener('click', () => {
      kept ? state.skip.delete(e.value) : state.skip.add(e.value);
      renderMask();
    });
    return b;
  }));
  hint.hidden = seen.size === 0;
  hint.textContent = t('chipHint');
}

function addSelectionToTerms() {
  const el = els.input;
  const sel = el.value.slice(el.selectionStart, el.selectionEnd).replace(/\s+/g, ' ').trim();
  const status = document.getElementById('addSelStatus');
  if (sel.length < 2) {
    status.textContent = t('addSelNone');
    status.className = 'status err';
    return;
  }
  const terms = els.customTerms.value.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean);
  if (!terms.some((x) => x.toLowerCase() === sel.toLowerCase())) terms.push(sel);
  els.customTerms.value = terms.join(', ');
  store.set('customTerms', els.customTerms.value);
  state.skip.delete(sel);
  status.textContent = t('addSelDone', sel.length > 30 ? `${sel.slice(0, 27)}…` : sel);
  status.className = 'status ok';
  renderMask();
}

function setStatus(el, msg, kind = '') {
  el.textContent = msg ?? '';
  el.className = `status ${kind}`;
}

function renderSessions() {
  const hasVault = Boolean(state.did);
  const isEmail = state.authKind === 'email';
  els.vaultSignedOut.hidden = hasVault;
  els.vaultSignedIn.hidden = !hasVault;
  els.signInBtn.hidden = isEmail;
  els.signOutBtn.hidden = !isEmail;
  els.upgradeEmailBtn.hidden = !hasVault || isEmail;
  els.who.hidden = !hasVault;
  if (hasVault) {
    const shortDid = `${state.did.slice(0, 14)}…${state.did.slice(-4)}`;
    els.who.textContent = isEmail ? shortDid : `${t('guestPrefix')}${shortDid}`;
    els.vaultKind.textContent = t(isEmail ? 'emailBadge' : 'guestBadge');
    els.didText.textContent = state.did;
  }
  els.sessionList.replaceChildren(...state.sessions.map((s) => {
    const li = document.createElement('li');
    if (s.session === state.session.id) li.classList.add('active');
    const grow = document.createElement('div');
    grow.className = 'grow';
    const title = document.createElement('div');
    title.textContent = s.label || s.session;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const types = Object.entries(s.types).map(([ty, n]) => `${t('typeNames')[ty] ?? ty}×${n}`).join(' · ');
    meta.textContent = `${t('items', s.count)} · ${types}${s.session === state.session.id ? ` · ${t('current')}` : ''}`;
    grow.append(title, meta);
    const resume = button(t('resume'), () => resumeSession(s));
    const del = button(t('del'), () => forget(s.session), 'danger');
    li.append(grow, resume, del);
    return li;
  }));
}

function button(label, onClick, extra = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `ghost small ${extra}`;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

// ---------- api ----------
async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.did) { state.did = null; state.authKind = null; renderSessions(); }
    throw Object.assign(new Error(data.message || t('err')), { status: res.status, data });
  }
  return data;
}

function getOrCreateGuestKey() {
  let key = store.get('guestKey', null);
  if (typeof key === 'string' && /^(?:0x)?[0-9a-fA-F]{64}$/.test(key)) return key;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  key = `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  store.set('guestKey', key);
  return key;
}

let guestInflight = null;
async function ensureGuestSession() {
  if (state.did) return;
  guestInflight ??= api('/api/login/guest', { privateKey: getOrCreateGuestKey(), client: 'web' })
    .then((r) => {
      state.did = r.did;
      state.authKind = r.kind || 'guest';
      renderSessions();
    })
    .finally(() => { guestInflight = null; });
  return guestInflight;
}

async function refreshSessions() {
  if (!state.did) return;
  try {
    state.sessions = (await api('/api/vault/sessions')).sessions ?? [];
  } catch { /* shown elsewhere */ }
  renderSessions();
}

async function checkMe() {
  try {
    const me = await api('/api/me');
    state.did = me.did;
    state.authKind = me.kind ?? 'email';
    renderSessions();
    await refreshSessions();
  } catch {
    state.did = null;
    state.authKind = null;
    renderSessions();
  }
}

// ---------- actions ----------
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function onCopyMasked() {
  renderMask();
  const r = state.lastMask;
  if (!r) return;
  state.session.vault = r.vault;
  const ok = await copyText(r.masked);
  if (!ok) setStatus(els.sealStatus, t('copyFail'), 'err');
  const fresh = Object.fromEntries(Object.entries(r.vault.tokens).filter(([tok]) => !state.session.sealed.has(tok)));
  if (!Object.keys(fresh).length) {
    if (ok) setStatus(els.sealStatus, t('copied'), 'ok');
    return;
  }
  els.copyMasked.disabled = true;
  try {
    if (!state.did) {
      setStatus(els.sealStatus, t('creatingGuest'));
      await ensureGuestSession();
    }
    setStatus(els.sealStatus, t('sealing'));
    await api('/api/vault/seal', { session: state.session.id, label: state.session.label, tokens: fresh });
    Object.keys(fresh).forEach((tok) => state.session.sealed.add(tok));
    const sealedMsg = t(state.authKind === 'guest' ? 'sealedGuest' : 'sealed', Object.keys(fresh).length);
    setStatus(els.sealStatus, `${ok ? t('copied') + ' · ' : ''}${sealedMsg}`, 'ok');
    refreshSessions();
  } catch (e) {
    setStatus(els.sealStatus, `${ok ? t('localOnly') + ' · ' : ''}${e.message}`, 'err');
  } finally {
    els.copyMasked.disabled = false;
  }
}

async function onRestore() {
  const text = els.reply.value;
  if (!text.trim()) return setStatus(els.restoreStatus, t('nothingToRestore'), 'err');
  const s = state.session;
  const remote = state.did && (s.sealed.size > 0 || s.remoteCount > 0);
  if (!remote && !Object.keys(s.vault.tokens).length) return setStatus(els.restoreStatus, t('noVault'), 'err');
  els.restoreBtn.disabled = true;
  try {
    let out;
    if (remote) {
      setStatus(els.restoreStatus, t('restoring'));
      const r = await api('/api/vault/restore', { session: s.id, text });
      out = r.text;
      setStatus(els.restoreStatus, t('restoredN', r.restored), 'ok');
    } else {
      const r = restore(text, s.vault);
      out = r.restored;
      setStatus(els.restoreStatus, t('restoredLocal', r.restoredCount), 'ok');
    }
    els.restored.textContent = out;
    els.copyRestored.hidden = false;
  } catch (e) {
    setStatus(els.restoreStatus, e.message, 'err');
  } finally {
    els.restoreBtn.disabled = false;
  }
}

function resumeSession(s) {
  state.session = {
    id: s.session,
    label: s.label,
    vault: { version: 1, tokens: {} },
    sealed: new Set(),
    startAfter: { ...(s.max ?? s.types) }, // highest number used (contract >= 0.4), else counts
    remoteCount: s.count,
  };
  els.input.value = '';
  els.reply.value = '';
  els.restored.textContent = '';
  els.copyRestored.hidden = true;
  setStatus(els.sealStatus, '');
  setStatus(els.restoreStatus, '');
  renderMask();
  renderSessions();
  els.reply.focus();
}

async function forget(session) {
  if (!confirm(session ? t('confirmOne') : t('confirmAll'))) return;
  try {
    await api('/api/vault/forget', session ? { session } : {});
    if (!session || session === state.session.id) newSession();
    await refreshSessions();
  } catch (e) {
    alert(e.message);
  }
}

// ---------- sign-in ----------
let loginId = null;
function openLogin() {
  loginId = null;
  els.emailStep.hidden = false;
  els.codeStep.hidden = true;
  setStatus(els.loginStatus, '');
  els.loginDialog.showModal();
  els.emailInput.focus();
}

els.loginForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!els.codeStep.hidden) return verify();
  const email = els.emailInput.value.trim();
  if (!email) return;
  els.sendCode.disabled = true;
  setStatus(els.loginStatus, t('sending'));
  try {
    loginId = (await api('/api/login/start', { email, locale: lang === 'zh' ? 'zh-TW' : 'en' })).loginId;
    els.emailStep.hidden = true;
    els.codeStep.hidden = false;
    setStatus(els.loginStatus, t('codeSent', email), 'ok');
    els.codeInput.focus();
  } catch (e) {
    setStatus(els.loginStatus, e.message, 'err');
  } finally {
    els.sendCode.disabled = false;
  }
});

async function verify() {
  const code = els.codeInput.value.trim();
  if (!code || !loginId) return;
  els.verifyCode.disabled = true;
  setStatus(els.loginStatus, t('verifying'));
  try {
    const r = await api('/api/login/verify', { loginId, code });
    if (state.did !== r.did) {
      state.session.sealed.clear();
      state.session.remoteCount = 0;
    }
    state.did = r.did;
    state.authKind = r.kind || 'email';
    setStatus(els.loginStatus, t('signedIn'), 'ok');
    els.loginDialog.close();
    els.codeInput.value = '';
    renderSessions();
    await refreshSessions();
  } catch (e) {
    setStatus(els.loginStatus, e.message, 'err');
    if (e.data?.error === 'no_login' || e.data?.error === 'bad_code') {
      els.emailStep.hidden = false;
      els.codeStep.hidden = true;
    }
  } finally {
    els.verifyCode.disabled = false;
  }
}

// ---------- wiring ----------
let timer;
els.input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(renderMask, 120); });
els.customTerms.value = store.get('customTerms', '');
els.customTerms.addEventListener('input', () => { store.set('customTerms', els.customTerms.value); renderMask(); });
els.copyMasked.addEventListener('click', onCopyMasked);
document.getElementById('addSel').addEventListener('mousedown', (e) => e.preventDefault());
document.getElementById('addSel').addEventListener('click', addSelectionToTerms);
els.restoreBtn.addEventListener('click', onRestore);
els.copyRestored.addEventListener('click', () => copyText(els.restored.textContent));
els.sampleBtn.addEventListener('click', () => { els.input.value = t('sampleText'); renderMask(); });
els.langBtn.addEventListener('click', () => { lang = lang === 'zh' ? 'en' : 'zh'; store.set('lang', lang); applyI18n(); });
els.signInBtn.addEventListener('click', openLogin);
els.signInBtn2.addEventListener('click', openLogin);
els.upgradeEmailBtn.addEventListener('click', openLogin);
els.closeLogin.addEventListener('click', () => els.loginDialog.close());
els.verifyCode.addEventListener('click', verify);
els.signOutBtn.addEventListener('click', async () => {
  await api('/api/logout', {}).catch(() => {});
  state.did = null;
  state.authKind = null;
  state.sessions = [];
  newSession();
  renderSessions();
});
els.newSession.addEventListener('click', () => {
  newSession();
  els.input.value = '';
  els.reply.value = '';
  els.restored.textContent = '';
  els.copyRestored.hidden = true;
  setStatus(els.sealStatus, '');
  setStatus(els.restoreStatus, '');
  renderMask();
  renderSessions();
});
els.forgetAll.addEventListener('click', () => forget(null));

applyI18n();
checkMe();
