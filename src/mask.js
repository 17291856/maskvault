// MaskVault masking engine.
// Pure ES module with no dependencies: runs in the browser and in Node.
//
// mask(text, { vault, customTerms }) -> { masked, entities, vault }
// restore(text, vault)               -> { restored, restoredCount, missing }
//
// A "vault" is the re-identification map: { tokens: { "[NAME_1]": "王小明", ... } }.
// The same real value always gets the same token inside one vault, so several
// pastes in one conversation stay consistent.

export const TYPES = Object.freeze({
  NAME: 'NAME',
  ID: 'ID', // Taiwan national ID / resident certificate
  PHONE: 'PHONE',
  EMAIL: 'EMAIL',
  CARD: 'CARD', // payment card (Luhn-checked)
  ADDRESS: 'ADDRESS',
  DOB: 'DOB',
  PASSPORT: 'PASSPORT',
  NHI: 'NHI', // Taiwan National Health Insurance card number
  ACCOUNT: 'ACCOUNT', // bank account
  CUSTOM: 'CUSTOM', // user-defined sensitive terms
});

const TYPE_LIST = Object.values(TYPES);

// Higher wins when two detections overlap with the same length.
const PRIORITY = {
  CUSTOM: 100, EMAIL: 90, ID: 85, CARD: 80, NHI: 75, PASSPORT: 75, ACCOUNT: 70,
  PHONE: 65, DOB: 60, ADDRESS: 55, NAME: 50,
};

// ---------- validators ----------

const TW_ID_LETTER = {
  A: 10, B: 11, C: 12, D: 13, E: 14, F: 15, G: 16, H: 17, I: 34, J: 18, K: 19, L: 20, M: 21,
  N: 22, O: 35, P: 23, Q: 24, R: 25, S: 26, T: 27, U: 28, V: 29, W: 32, X: 30, Y: 31, Z: 33,
};

/** Taiwan national ID (A123456789), new resident cert (A800000014) and old resident cert (AB12345678). */
export function isValidTaiwanId(raw) {
  const id = String(raw).toUpperCase();
  if (!/^[A-Z][A-D0-9]\d{8}$/.test(id)) return false;
  const first = TW_ID_LETTER[id[0]];
  let second;
  if (/[A-D]/.test(id[1])) {
    second = TW_ID_LETTER[id[1]] % 10; // old-style resident certificate
  } else {
    if (!'1289'.includes(id[1])) return false;
    second = Number(id[1]);
  }
  const digits = [Math.floor(first / 10), first % 10, second, ...id.slice(2).split('').map(Number)];
  const weights = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  const sum = digits.reduce((acc, d, i) => acc + d * weights[i], 0);
  return sum % 10 === 0;
}

export function luhnValid(raw) {
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

// ---------- detectors ----------
// Each detector returns [{ start, end, value, type }].

const CJK = '\\u4e00-\\u9fff';
const LABEL_SEP = '\\s*[:：]?\\s*';
// Names need a real separator, otherwise "請填寫姓名與電話" would mask "與電話".
const NAME_SEP = '(?:\\s*[:：]\\s*|\\s+)';

// Whole-match detector.
function collect(text, regex, type, { validate } = {}) {
  const out = [];
  regex.lastIndex = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    if (m[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    const value = m[0];
    if (validate && !validate(value)) continue;
    out.push({ start: m.index, end: m.index + value.length, value, type });
  }
  return out;
}

// Finds the captured group's real offset with the `d` (indices) flag.
function collectGroup(text, source, flags, type, group, validate) {
  const regex = new RegExp(source, flags.includes('d') ? flags : flags + 'd');
  const out = [];
  let m;
  while ((m = regex.exec(text)) !== null) {
    if (m[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    const value = m[group];
    if (!value || !m.indices[group]) continue;
    if (validate && !validate(value)) continue;
    const [start, end] = m.indices[group];
    out.push({ start, end, value, type });
  }
  return out;
}

// The 100 most common Taiwanese surnames (single character).
const SURNAME_CHARS = '陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴周徐蘇葉莊呂江何蕭羅高簡潘朱鍾彭游詹胡施沈余趙盧梁顏柯孫魏翁戴范宋方鄧杜傅侯曹溫薛丁馬蔣唐卓藍馮姚石董紀歐程連古汪湯姜田康鄒白涂尤巫韓龔嚴袁鐘黎金阮陸倪夏童邵柳錢';

const DETECTORS = [
  // Email
  (t) => collect(t, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, TYPES.EMAIL),

  // Taiwan national ID / resident certificate, checksum validated
  (t) => collect(t, /(?<![A-Za-z0-9])[A-Za-z][A-Da-d0-9]\d{8}(?![A-Za-z0-9])/g, TYPES.ID, {
    validate: isValidTaiwanId,
  }),

  // Payment card, Luhn validated
  (t) => collect(t, /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, TYPES.CARD, { validate: luhnValid }),

  // Card last-4 digits (English & Chinese)
  (t) =>
    collectGroup(
      t,
      `\\b(?:last\\s+(?:four|4)\\s+digits\\s+of\\s+(?:my\\s+|your\\s+|the\\s+)?(?:credit\\s+|debit\\s+|payment\\s+)?card|(?:credit\\s+|debit\\s+|payment\\s+)?card\\s+(?:ending\\s+in|last\\s+(?:four|4)(?:\\s+digits)?))\\s*(?:are|is|[:：])?\\s*(\\d{4})\\b`,
      'gi',
      TYPES.CARD,
      1,
    ),
  (t) => collectGroup(t, `(?:信用卡|卡號|卡片)(?:末四碼|後四碼|末4碼|後4碼)${LABEL_SEP}(\\d{4})(?!\\d)`, 'g', TYPES.CARD, 1),

  // Card expiry date (labelled MM/YY or MM/YYYY)
  (t) =>
    collectGroup(
      t,
      `(?:\\b(?:exp(?:iry|iration)?(?:\\s+date)?|expires|valid\\s+thru)|有效期限|有效期|到期日)\\s*(?:[:：]|is|on)?\\s*((?:0[1-9]|1[0-2])\\s?[/\\-]\\s?(?:\\d{2}|\\d{4}))(?!\\d)`,
      'gi',
      TYPES.CARD,
      1,
    ),

  // Card CVV / CVC / security code (strictly labelled, 3-4 digits)
  (t) =>
    collectGroup(
      t,
      `(?:\\b(?:CVV2?|CVC2?|security\\s+code)|卡片安全碼|信用卡安全碼|安全碼)\\s*(?:[:：]|is)?\\s*(\\d{3,4})(?!\\d)`,
      'gi',
      TYPES.CARD,
      1,
    ),

  // Mobile: 0912-345-678, 0912345678, +886 912 345 678
  (t) => collect(t, /(?<![\d+])(?:\+886[-\s]?|0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/g, TYPES.PHONE),

  // Landline: (02)2345-6789, 02-2345-6789, +886-2-2345-6789 (needs a separator or brackets)
  (t) =>
    collect(
      t,
      /(?<![\d+])(?:\+886[-\s]?\d{1,2}[-\s]|\(0\d{1,2}\)\s?|0\d{1,2}-)\d{3,4}-?\d{4}(?:\s?(?:#|ext\.?|分機)\s?\d{1,5})?(?!\d)/gi,
      TYPES.PHONE,
    ),

  // Taiwan street address, must end with 號 (optionally floor)
  (t) =>
    collect(
      t,
      new RegExp(
        `(?:[${CJK}]{1,3}[市縣])?(?:[${CJK}]{1,3}[區鄉鎮市])?(?:[${CJK}]{1,3}[村里])?(?:\\d{1,3}鄰)?` +
          `[${CJK}0-9０-９]{1,6}(?:路|街|大道)(?:[一二三四五六七八九十0-9]{1,2}段)?` +
          `(?:\\d{1,4}巷)?(?:\\d{1,4}弄)?\\d{1,5}(?:之\\d{1,3})?號(?:\\s?\\d{1,3}樓(?:之\\d{1,3})?)?`,
        'g',
      ),
      TYPES.ADDRESS,
    ),

  // Labelled fields: value follows a label such as 姓名：
  (t) =>
    collectGroup(
      t,
      `(?:姓名|名字|聯絡人|負責人|申請人|病患|患者|委託人|被保險人|要保人|立書人|立約人|承租人|出租人|甲方|乙方|收件人)${NAME_SEP}([${CJK}]{2,4})(?![${CJK}])`,
      'g',
      TYPES.NAME,
      1,
    ),
  (t) =>
    collectGroup(
      t,
      `(?:姓名|名字|聯絡人|負責人|申請人|病患|患者|委託人|被保險人|要保人|立書人|立約人|承租人|出租人|甲方|乙方|收件人)${NAME_SEP}([${CJK}]{2,3})(?=[\\s,，、。;；()（）]|先生|小姐|女士|$)`,
      'gm',
      TYPES.NAME,
      1,
    ),
  (t) =>
    collectGroup(
      t,
      `(?:Name|Full name|Patient|Applicant|Tenant|Landlord|Contact)\\s*[:：]\\s*([A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,3})`,
      'g',
      TYPES.NAME,
      1,
    ),

  // Surname + honorific: 王先生, 房東陳美麗小姐, 林醫師 -> mask the name part.
  // Must start with a common surname; the name may be glued to preceding text.
  (t) =>
    collectGroup(
      t,
      `([${SURNAME_CHARS}][${CJK}]{0,2}?)(?=先生|小姐|女士|太太|醫師|醫生|律師|會計師|老師|教授|經理)`,
      'g',
      TYPES.NAME,
      1,
    ),

  // Self-introductions: 我是王小明, 我叫陳美麗, 本人林志明 (surname-led, 2-3 chars)
  (t) =>
    collectGroup(
      t,
      `(?:我是|我叫|本人|名叫|叫做|敝人)\\s?([${SURNAME_CHARS}][${CJK}]{1,2})(?=[，,。、；;！!？?\\s(（]|$)`,
      'gm',
      TYPES.NAME,
      1,
    ),

  // English self-introductions: "I'm John Smith", "My name is Emily Chen", "my name is Sarah Jenkins" (2-3 capitalised words)
  (t) =>
    collectGroup(t, `\\b(?:I am|I'm|I’m|[Mm]y (?:full )?name is)\\s+([A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,2})\\b`, 'g', TYPES.NAME, 1),

  // English honorifics: "Ms. Emily Chen", "Mr Smith", "Dr. Jane Doe"
  (t) => collectGroup(t, `\\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\\.?\\s+([A-Z][a-z]+(?:[ -][A-Z][a-z]+){0,2})\\b`, 'g', TYPES.NAME, 1),

  // English contact / relationship phrases: "my sister, Elena Vance", "emergency contact is Elena Vance"
  (t) =>
    collectGroup(
      t,
      `\\b(?:[Ee]mergency\\s+contact|[Cc]ontact|[Ss]ister|[Bb]rother|[Ww]ife|[Hh]usband|[Ss]pouse|[Pp]artner|[Mm]other|[Ff]ather|[Mm]om|[Dd]ad|[Dd]aughter|[Ss]on|[Pp]arent|[Ff]riend|[Mm]anager|[Ll]andlord|[Tt]enant|[Ll]awyer|[Aa]ttorney|[Dd]octor|[Cc]olleague|[Cc]oworker|[Ss]upervisor|[Aa]ssistant)(?:\\s+is|,)?\\s+([A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,2})\\b`,
      'g',
      TYPES.NAME,
      1,
    ),

  // US Social Security number (unlabelled: rejects 000/666/9xx areas, 00 groups, 0000 serials)
  (t) => collect(t, /(?<![\d-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\d-])/g, TYPES.ID),

  // Labelled SSN / ITIN (allows 9xx ITIN / synthetic test numbers when explicitly labelled)
  (t) =>
    collectGroup(
      t,
      `(?:\\b(?:SSN|Social\\s+Security(?:\\s+(?:Number|No\\.?))?|ITIN)|社會安全碼|社保號碼)\\s*(?:[:：]|is|#)?\\s*(\\d{3}-\\d{2}-\\d{4})(?![\\d-])`,
      'gi',
      TYPES.ID,
      1,
    ),

  // Partial / last-4 SSN: "last four digits of my SSN are 0000", "SSN ending in 1234"
  (t) =>
    collectGroup(
      t,
      `\\b(?:last\\s+(?:four|4)\\s+digits\\s+of\\s+(?:my\\s+|your\\s+|their\\s+|his\\s+|her\\s+)?(?:SSN|Social Security(?:\\s+Number)?)|(?:SSN|Social Security(?:\\s+Number)?)\\s+(?:ending\\s+in|last\\s+(?:four|4)(?:\\s+digits)?))\\s*(?:are|is|[:：])?\\s*(\\d{4})\\b`,
      'gi',
      TYPES.ID,
      1,
    ),

  // Labelled employee / member / customer / student / patient / account IDs & Driver's License / Tax ID
  (t) =>
    collectGroup(
      t,
      `\\b(?:employee|staff|member|customer|student|patient|badge|user|account|client|case|policy|claim|reference|ref)\\s*(?:ID|number|no\\.?)\\s*(?:[:：]|is)\\s*(#?[A-Za-z0-9][A-Za-z0-9-]{2,24})(?![A-Za-z0-9-])`,
      'gi',
      TYPES.ID,
      1,
      (v) => /\d/.test(v),
    ),
  (t) =>
    collectGroup(
      t,
      `\\b(?:driver'?s?\\s*licen[sc]e|DL|state\\s+ID|tax\\s+ID|TIN)(?:\\s*(?:ID|number|no\\.?|#))?\\s*(?:[:：]|is)?\\s*(#?[A-Za-z0-9][A-Za-z0-9-]{3,20})(?![A-Za-z0-9-])`,
      'gi',
      TYPES.ID,
      1,
      (v) => /\d/.test(v),
    ),
  (t) =>
    collectGroup(
      t,
      `(?:員工編號|工號|學號|病歷號|會員編號|統一編號|駕照號碼|駕照字號|駕照|駕駛執照|稅籍編號|稅號)${LABEL_SEP}(#?[A-Za-z0-9][A-Za-z0-9-]{3,20})(?![A-Za-z0-9-])`,
      'g',
      TYPES.ID,
      1,
      (v) => /\d/.test(v),
    ),

  // International / North American phones: +1 415-555-0132, (415) 555-0132, +44 20 7946 0958
  (t) => collect(t, /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?![\w-])/g, TYPES.PHONE),

  // English street addresses, optionally with unit and City, ST ZIP
  (t) =>
    collect(
      t,
      /\b\d{1,6}[A-Z]?\s+(?:[A-Z][a-z]+\s){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct|Place|Pl|Terrace|Ter|Trail|Trl|Circle|Cir|Parkway|Pkwy|Square|Sq|Loop|Highway|Hwy|Plaza|Crescent|Cres)\b\.?(?:,?\s*(?:Apt|Suite|Ste|Unit|Floor|Fl|#)\.?\s*[A-Za-z0-9-]+)?(?:,\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2},\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)?/g,
      TYPES.ADDRESS,
    ),

  // Date of birth (labelled, numeric or written English months)
  (t) =>
    collectGroup(
      t,
      `(?:出生日期|出生年月日|生日|出生|DOB|Date of birth|Birthday|born(?:\\s+on)?)(?:\\s*[:：]\\s*|\\s+(?:is\\s+)?)((?:民國\\s?\\d{2,3}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日)|(?:\\d{4}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日)|(?:\\d{2,4}[/.-]\\d{1,2}[/.-]\\d{1,2})|(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})|(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?,?\\s+\\d{4}))`,
      'gi',
      TYPES.DOB,
      1,
    ),

  // Company / organisation names with legal suffixes or after "work ... at"
  (t) =>
    collect(
      t,
      /\b[A-Z][A-Za-z0-9&'-]*(?:\.[A-Za-z0-9&'-]+)*(?:\s+[A-Z][A-Za-z0-9&'-]*(?:\.[A-Za-z0-9&'-]+)*){0,4},?\s+(?:Corporation|Corp\.?|Incorporated|Inc\.?|L\.?L\.?C\.?|Ltd\.?|Limited|LLP|PLC|GmbH|Pte\.?\s*Ltd\.?|Co\.,?\s*Ltd\.?)(?=\s|$|[.,;:!?)}\]])/g,
      TYPES.CUSTOM,
    ),
  (t) =>
    collectGroup(
      t,
      `\\b(?:work(?:ing|ed|s)?|employed)\\s+(?:as\\s+(?:an?\\s+)?[^,.;\\n]{2,50}?\\s+)?at\\s+([A-Z][A-Za-z0-9&'-]*(?:\\.[A-Za-z0-9&'-]+)*(?:\\s+[A-Z][A-Za-z0-9&'-]*(?:\\.[A-Za-z0-9&'-]+)*){0,3})(?=\\s|$|[.,;:!?)\\]])`,
      'g',
      TYPES.CUSTOM,
      1,
    ),

  // Passport number (labelled)
  (t) =>
    collectGroup(t, `(?:護照號碼|護照號|護照|Passport(?:\\s*No\\.?|\\s*number)?)${LABEL_SEP}([A-Z0-9]{8,9})(?![A-Z0-9])`, 'gi', TYPES.PASSPORT, 1),

  // NHI card number (labelled, 12 digits)
  (t) => collectGroup(t, `(?:健保卡號|健保卡號碼|健保卡)${LABEL_SEP}(\\d{4}\\s?\\d{4}\\s?\\d{4})(?!\\d)`, 'g', TYPES.NHI, 1),

  // Bank account (labelled)
  (t) =>
    collectGroup(
      t,
      `(?:銀行帳號|帳戶號碼|匯款帳號|帳號|帳戶|Account(?:\\s*No\\.?|\\s*number)?)${LABEL_SEP}((?:\\(\\d{3}\\)\\s?)?\\d[\\d-]{6,20}\\d)(?!\\d)`,
      'gi',
      TYPES.ACCOUNT,
      1,
    ),
];


function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectCustom(text, customTerms) {
  const out = [];
  for (const term of customTerms) {
    const value = typeof term === 'string' ? term : term?.value;
    const type = (typeof term === 'object' && TYPE_LIST.includes(term?.type) && term.type) || TYPES.CUSTOM;
    if (!value || value.trim().length < 2) continue;
    const re = new RegExp(escapeRegExp(value.trim()), 'g');
    let m;
    while ((m = re.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length, value: m[0], type });
  }
  return out;
}

// Once a value is known to be sensitive, mask every other occurrence of it too.
// Skip short pure-digit values (e.g. SSN last-4 "0000") so they never corrupt numbers like "$10,000".
function propagate(text, spans) {
  const seen = new Map();
  for (const s of spans) if (s.value.length >= 2 && !/^\d{1,5}$/.test(s.value) && !seen.has(s.value)) seen.set(s.value, s.type);
  const out = [];
  for (const [value, type] of seen) {
    let from = 0;
    let idx;
    while ((idx = text.indexOf(value, from)) !== -1) {
      out.push({ start: idx, end: idx + value.length, value, type });
      from = idx + value.length;
    }
  }
  return out;
}

const TOKEN_RE = new RegExp(`\\[(?:${TYPE_LIST.join('|')})_\\d+\\]`, 'g');

function resolveOverlaps(spans, protectedRanges) {
  const sorted = [...spans].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || (PRIORITY[b.type] ?? 0) - (PRIORITY[a.type] ?? 0) || a.start - b.start,
  );
  const taken = [...protectedRanges];
  const kept = [];
  for (const s of sorted) {
    if (taken.some((r) => s.start < r.end && r.start < s.end)) continue;
    taken.push(s);
    kept.push(s);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function createVault() {
  return { version: 1, tokens: {} };
}

/**
 * Mask personal data in `text`.
 * @param {string} text
 * @param {{ vault?: {tokens: Record<string,string>}, customTerms?: Array<string|{value:string,type?:string}>, disabledTypes?: string[], skipValues?: Iterable<string> }} [opts]
 *   skipValues: exact values the user chose to leave unmasked (e.g. unticked in a review list).
 */
export function mask(text, opts = {}) {
  const vault = opts.vault ? structuredClone(opts.vault) : createVault();
  vault.tokens ??= {};
  const disabled = new Set(opts.disabledTypes ?? []);
  const skip = new Set([...(opts.skipValues ?? [])].map((v) => String(v)));
  const input = String(text ?? '');

  // Never re-mask tokens that are already in the text.
  const protectedRanges = [...input.matchAll(TOKEN_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length }));

  let spans = [...detectCustom(input, opts.customTerms ?? []), ...DETECTORS.flatMap((d) => d(input))];
  // Values already in this vault are sensitive by definition.
  const known = Object.entries(vault.tokens).map(([token, value]) => ({ value, type: token.slice(1, token.lastIndexOf('_')) }));
  spans = spans.filter((s) => !disabled.has(s.type));
  spans = [...spans, ...propagate(input, [...spans, ...known.filter((k) => !disabled.has(k.type))])];
  if (skip.size) spans = spans.filter((s) => !skip.has(s.value));
  spans = resolveOverlaps(spans, protectedRanges);

  const valueToToken = new Map(Object.entries(vault.tokens).map(([token, value]) => [`${token.slice(1, token.lastIndexOf('_'))}\u0000${value}`, token]));
  // `startAfter` ({ NAME: 3, ... }) continues numbering for a session whose values
  // live only in the remote vault, so new tokens never collide with sealed ones.
  const counters = { ...(opts.startAfter ?? {}) };
  // Tokens already in the text (e.g. a draft masked earlier) are taken even if this vault
  // does not know them, so a new value never reuses their number.
  const inText = [...input.matchAll(TOKEN_RE)].map((m) => m[0]);
  for (const token of [...Object.keys(vault.tokens), ...inText]) {
    const type = token.slice(1, token.lastIndexOf('_'));
    const n = Number(token.slice(token.lastIndexOf('_') + 1, -1));
    counters[type] = Math.max(counters[type] ?? 0, n);
  }

  const entities = [];
  let masked = '';
  let cursor = 0;
  for (const s of spans) {
    const key = `${s.type}\u0000${s.value}`;
    let token = valueToToken.get(key);
    if (!token) {
      counters[s.type] = (counters[s.type] ?? 0) + 1;
      token = `[${s.type}_${counters[s.type]}]`;
      valueToToken.set(key, token);
      vault.tokens[token] = s.value;
    }
    masked += input.slice(cursor, s.start) + token;
    cursor = s.end;
    entities.push({ token, type: s.type, value: s.value, start: s.start, end: s.end });
  }
  masked += input.slice(cursor);

  return { masked, entities, vault };
}

/**
 * Put real values back into an AI reply. Tolerates the ways models tend to mangle
 * tokens: 【NAME_1】, [NAME 1], [ NAME-1 ], or a bare NAME_1.
 */
export function restore(text, vault) {
  const tokens = vault?.tokens ?? {};
  const types = TYPE_LIST.join('|');
  const re = new RegExp(`[\\[【]\\s*(${types})[ _-]?(\\d+)\\s*[\\]】]|(?<![A-Za-z0-9_])(${types})_(\\d+)(?![A-Za-z0-9_])`, 'g');
  let restoredCount = 0;
  const used = new Set();
  const restored = String(text ?? '').replace(re, (match, t1, n1, t2, n2) => {
    const token = `[${t1 ?? t2}_${n1 ?? n2}]`;
    if (!(token in tokens)) return match;
    restoredCount++;
    used.add(token);
    return tokens[token];
  });
  const missing = Object.keys(tokens).filter((t) => !used.has(t));
  return { restored, restoredCount, missing };
}
