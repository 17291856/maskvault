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

// Two-character surnames (歐陽娜娜, 張簡..., 司馬...).
const COMPOUND_SURNAMES = '歐陽|司馬|上官|諸葛|張簡|范姜|東方|皇甫|司徒|公孫|夏侯|尉遲|長孫|慕容|令狐';
const CN_SURNAME = `(?:${COMPOUND_SURNAMES}|[${SURNAME_CHARS}])`;
// Characters that almost never appear inside a given name; a candidate containing one is
// really "surname + grammar" (王先生, 林的, 陳說) rather than a person.
const NOT_IN_NAME = /[的了是在有和跟與說要會把被到給我你他她們這那也都就很太師市縣區鄉鎮路街號樓公司裡同]/;
// "王先生" is surname + title; the honorific detector masks just 王.
const HONORIFIC_IN = /先生|小姐|女士|太太|醫生|經理|教授|同學|^先|^小姐/;
const COMPOUND_RE = new RegExp(`^(?:${COMPOUND_SURNAMES})`);
const cnName = (v) => {
  const given = COMPOUND_RE.test(v) ? v.slice(2) : v.slice(1);
  return given.length >= 1 && !NOT_IN_NAME.test(given) && !HONORIFIC_IN.test(given);
};
// Who someone is to the writer: 媽媽林秀英, 同事張家豪, 寫信給王大明.
const CN_RELATION =
  '媽媽|爸爸|母親|父親|老媽|老爸|老婆|老公|太太|妻子|丈夫|先生|兒子|女兒|哥哥|姊姊|姐姐|弟弟|妹妹|爺爺|奶奶|外婆|外公|阿姨|叔叔|舅舅|伯伯|' +
  '同事|同學|朋友|主管|老闆|上司|室友|男友|女友|男朋友|女朋友|未婚夫|未婚妻|客戶|房東|房客|鄰居|學生|老師|教授|醫生|醫師|律師|' +
  '給|跟|和|與|找|問|叫|幫|陪|告訴|轉告|告知|提醒|通知|聯絡|拜託|叫做|名叫|收件人|寄件人|聯絡人';
// Verbs/adverbs that commonly follow a name at the start of a clause: 陳志偉跟我借錢.
const CN_AFTER_NAME = '跟|和|說|是|在|要|把|叫|也|都|會|有|很|一直|最近|今天|昨天|明天|已經|還|又|的|今年|去年|上週|下週|昨晚|剛剛|突然|竟然|好像|每天|常常|總是|從來|不|沒|想|打|問|借|欠|告|罵|請|找|幫';

// Common English given names, used only to recognise "Firstname Lastname" or a lone
// first name in a clear context (my wife Sarah, I'm Tom, Thanks, Robert).
const FIRST_NAMES = new Set(
  (
    'James John Robert Michael William David Richard Joseph Thomas Charles Christopher Daniel Matthew Anthony Mark Donald Steven Paul Andrew Joshua ' +
    'Kenneth Kevin Brian George Timothy Ronald Edward Jason Jeffrey Ryan Jacob Gary Nicholas Eric Jonathan Stephen Larry Justin Scott Brandon Benjamin ' +
    'Samuel Gregory Alexander Frank Patrick Raymond Jack Dennis Jerry Tyler Aaron Jose Adam Nathan Henry Douglas Zachary Peter Kyle Ethan Walter Noah ' +
    'Jeremy Christian Keith Roger Terry Gerald Harold Sean Austin Carl Arthur Lawrence Dylan Jesse Jordan Bryan Billy Joe Bruce Gabriel Logan Albert ' +
    'Willie Alan Juan Wayne Elijah Randy Roy Vincent Ralph Eugene Russell Bobby Mason Philip Louis Liam Lucas Oliver Leo Owen Luke Isaac Caleb Hunter ' +
    'Tom Tim Jim Mike Dave Dan Matt Chris Nick Alex Sam Ben Max Jake Josh Andy Tony Steve Rob Bob Ken Jeff Greg Pete Ted Ray Will ' +
    'Mary Patricia Jennifer Linda Elizabeth Barbara Susan Jessica Sarah Karen Lisa Nancy Betty Margaret Sandra Ashley Kimberly Emily Donna Michelle ' +
    'Carol Amanda Dorothy Melissa Deborah Stephanie Rebecca Sharon Laura Cynthia Kathleen Amy Angela Shirley Anna Brenda Pamela Emma Nicole Helen ' +
    'Samantha Katherine Christine Debra Rachel Carolyn Janet Catherine Maria Heather Diane Ruth Julie Olivia Joyce Virginia Victoria Kelly Lauren ' +
    'Christina Joan Evelyn Judith Megan Andrea Cheryl Hannah Jacqueline Martha Gloria Teresa Ann Sara Madison Frances Kathryn Janice Jean Abigail ' +
    'Alice Julia Judy Sophia Grace Denise Amber Doris Marilyn Danielle Beverly Isabella Theresa Diana Natalie Brittany Charlotte Marie Kayla Alexis ' +
    'Lori Ava Mia Chloe Zoe Lily Ella Sophie Lucy Kate Katie Jenny Jen Liz Beth Meg Becky Annie Ellie Priya Aisha Fatima Mohammed Muhammad Ahmed Ali ' +
    'Wei Jun Hao Ming Mei Yuki Kenji Hiroshi Raj Arjun Rahul Anil Sunil Ivan Dmitri Sergei Olga Elena Carlos Luis Miguel Diego Sofia Lucia Carmen'
  ).split(/\s+/),
);
const isFirstName = (v) => FIRST_NAMES.has(v.split(/[\s-]/)[0]);
// Capitalised words that start sentences or headings, never a surname.
const NOT_SURNAME = new Set(
  'The A An And Or But If So To Of In On At For From With By As Is Are Was Were Be Been Has Have Had Do Does Did Can Could Will Would Should May Might Must I We You He She They It This That These Those My Our Your His Her Their Its Please Thanks Thank Hi Hello Dear Yes No Not Street Avenue Road Lane Drive Boulevard Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June July August September October November December'.split(
    ' ',
  ),
);
const englishName = (v) => {
  const parts = v.split(/[\s-]+/);
  return parts.slice(1).every((p) => !NOT_SURNAME.has(p));
};
const CAP = "[A-Z][a-z]+(?:'[A-Z]?[a-z]+)?";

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
      `(?:姓名|名字|聯絡人|負責人|申請人|病患|患者|委託人|被保險人|要保人|立書人|立約人|承租人|出租人|甲方|乙方|收件人|寄件人|戶名)${NAME_SEP}([${CJK}]{2,4})(?![${CJK}])`,
      'g',
      TYPES.NAME,
      1,
    ),
  (t) =>
    collectGroup(
      t,
      `(?:姓名|名字|聯絡人|負責人|申請人|病患|患者|委託人|被保險人|要保人|立書人|立約人|承租人|出租人|甲方|乙方|收件人|寄件人|戶名)${NAME_SEP}([${CJK}]{2,3})(?=[\\s,，、。;；()（）]|先生|小姐|女士|$)`,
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
      `(?:我是|我叫|本人|名叫|叫做|敝人)\\s?(${CN_SURNAME}[${CJK}]{1,2})(?=[，,。、；;！!？?\\s(（的]|$)`,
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
      `(?:出生日期|出生年月日|生日|出生|DOB|Date of birth|Birthday|born(?:\\s+on)?)(?:\\s*[:：]\\s*|\\s+(?:is\\s+)?)((?:民國\\s?\\d{2,3}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日)|(?:\\d{4}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日)|(?:\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})|(?:\\d{2,4}[/.-]\\d{1,2}[/.-]\\d{1,2})(?![\\d/-])(?!\\.\\d)|(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})|(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?,?\\s+\\d{4}))`,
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

  // ---- Free-form names ----

  // "Michael Thompson", "Jessica Alvarez": a known given name followed by 1-2 capitalised words.
  (t) =>
    collect(t, new RegExp(`\\b${CAP}(?:[ -]${CAP}){1,2}\\b`, 'g'), TYPES.NAME, {
      validate: (v) => isFirstName(v) && englishName(v),
    }),
  // A lone given name in a clear context: "my wife Sarah", "I'm Tom", "Hi Emma,", "Thanks, Robert".
  (t) =>
    collectGroup(
      t,
      `\\b(?:(?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Yy]our|[Tt]heir)\\s+(?:wife|husband|son|daughter|sister|brother|mom|mother|dad|father|partner|boyfriend|girlfriend|fianc[eé]e?|friend|boss|manager|coworker|colleague|roommate|neighbou?r|kid|child|baby|grandma|grandpa|aunt|uncle|cousin|niece|nephew|tenant|landlord|client|student|teacher|doctor|lawyer)|I am|I'm|I’m|[Mm]y name is|[Cc]all me|[Tt]his is|[Hh]i|[Hh]ello|[Hh]ey|[Dd]ear)[,]?\\s+(${CAP})\\b`,
      'g',
      TYPES.NAME,
      1,
      (v) => isFirstName(v),
    ),
  // Letter sign-offs: "Sincerely,\nDavid Kim", "Thanks, Robert" (name must end the line).
  (t) =>
    collectGroup(
      t,
      `\\b(?:Sincerely|Best regards|Kind regards|Warm regards|Regards|Best wishes|Best|Thanks|Thank you|Many thanks|Cheers|Warmly|Respectfully|Yours truly|Yours sincerely|Love)\\s*[,!]?\\s*\\n?\\s*(${CAP}(?:[ -]${CAP}){0,2})[ \\t]*(?=\\n|$)`,
      'gm',
      TYPES.NAME,
      1,
      englishName,
    ),
  // "Dear Mrs. Okafor" is covered by honorifics; "Dear Priya Natarajan," by this:
  (t) =>
    collectGroup(t, `\\b(?:Dear|Attn:?|Attention:?)\\s+(${CAP}(?:[ -]${CAP}){1,2})\\b`, 'g', TYPES.NAME, 1, englishName),

  // Chinese: a relation word right before a surname-led name: 媽媽林秀英, 寫信給王大明.
  (t) =>
    // Greedy: takes surname + 2 (the usual Taiwanese name); cnName rejects "林的" style grammar.
    collectGroup(t, `(?:${CN_RELATION})\\s?(${CN_SURNAME}[${CJK}]{2})`, 'g', TYPES.NAME, 1, cnName),
  // Chinese: name opening a clause, followed by a verb/adverb: 陳志偉跟我借了錢.
  (t) =>
    collectGroup(
      t,
      `(?:^|[。！？!?\\n，,；;：:「『（(\\s])(${CN_SURNAME}[${CJK}]{2})(?=${CN_AFTER_NAME})`,
      'gm',
      TYPES.NAME,
      1,
      cnName,
    ),
  // Chinese sign-off: 王小明 敬上.
  (t) => collectGroup(t, `(${CN_SURNAME}[${CJK}]{1,2})\\s*(?:敬上|謹上|拜上|謹啟|敬啟|上$)`, 'gm', TYPES.NAME, 1, cnName),

  // ---- Numbers written without separators or with a softer label ----

  // Phones identified by a label: "my number is 4155550132", "公司電話 0223456789", "call 415 555 0132".
  (t) =>
    collectGroup(
      t,
      `(?:\\b(?:phone|mobile|cell|tel|telephone|number|call|text|whatsapp|line)\\b|電話|手機|市話|聯絡電話|專線|撥打|打給)(?:\\s*(?:number|no\\.?|#))?(?:\\s+(?:me|us|him|her))?\\s*(?:[:：]|is|at|on|是|為)?\\s*(\\+?\\d[\\d\\s().-]{7,16}\\d)(?![\\d-])`,
      'gi',
      TYPES.PHONE,
      1,
      (v) => {
        const d = v.replace(/\D/g, '');
        return d.length >= 8 && d.length <= 15;
      },
    ),
  // Labelled SSN written with spaces or no separators.
  (t) =>
    collectGroup(
      t,
      `\\b(?:SSN|Social\\s+Security(?:\\s+(?:Number|No\\.?))?|ITIN)\\s*(?:[:：]|is|#)?\\s*(\\d{3}[\\s.]?\\d{2}[\\s.]?\\d{4})(?![\\d-])`,
      'gi',
      TYPES.ID,
      1,
    ),
  // Medical record / routing / IBAN / plates / Taiwan business ID.
  (t) =>
    collectGroup(t, `\\b(?:MRN|medical\\s+record(?:\\s+(?:number|no\\.?))?|chart\\s+(?:number|no\\.?))\\s*(?:[:：#]|is)?\\s*([A-Za-z0-9-]{4,20})(?![A-Za-z0-9-])`, 'gi', TYPES.ID, 1, (v) => /\d/.test(v)),
  (t) => collectGroup(t, `\\b(?:routing|ABA|sort\\s+code|SWIFT|BIC)(?:\\s+(?:number|no\\.?|code))?\\s*(?:[:：#]|is)?\\s*([A-Za-z0-9-]{6,11})(?![A-Za-z0-9-])`, 'gi', TYPES.ACCOUNT, 1, (v) => /\d/.test(v)),
  (t) => collect(t, /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/g, TYPES.ACCOUNT, { validate: (v) => v.replace(/\s/g, '').length >= 15 }),
  (t) => collectGroup(t, `(?:\\b(?:license|licence|number)\\s+plate|\\bplate(?:\\s+(?:number|no\\.?))?|\\bvehicle\\s+reg(?:istration)?|車牌(?:號碼)?)\\s*(?:[:：#]|is|是)?\\s*([A-Za-z0-9][A-Za-z0-9-]{3,9})(?![A-Za-z0-9-])`, 'gi', TYPES.ID, 1, (v) => /\d/.test(v)),
  (t) => collectGroup(t, `(?:統編|統一編號|公司統編)${LABEL_SEP}(\\d{8})(?!\\d)`, 'g', TYPES.ID, 1),
  // Bank account right after a bank name or transfer verb: 匯款到 822 中國信託 123-456-789012.
  (t) => collectGroup(t, `(?:銀行|信託|郵局|農會|信合社|匯款|轉帳|戶頭|bank|Bank)\\D{0,10}?(\\d[\\d-]{8,20}\\d)(?!\\d)`, 'g', TYPES.ACCOUNT, 1),
  // Passport written as "passport number is X12345678".
  (t) => collectGroup(t, `\\b(?:passport)(?:\\s+(?:number|no\\.?|#))?\\s+(?:is|[:：])\\s*([A-Z0-9]{7,9})(?![A-Z0-9])`, 'gi', TYPES.PASSPORT, 1, (v) => /\d/.test(v)),
  // UK postcode (SW1A 1AA, NW1 6XE).
  (t) => collect(t, /\b(?:[A-Z]{1,2}\d[A-Z\d]?|GIR)\s\d[ABD-HJLNP-UW-Z]{2}\b/g, TYPES.ADDRESS),

  // ---- Dates of birth in more phrasings ----
  // "我生日是1991/3/5", "birthday is 3/5/1991", "生日為..."
  (t) =>
    collectGroup(
      t,
      `(?:出生日期|生日|DOB|date of birth|birthday|born(?:\\s+on)?)\\s*(?:是|為|[:：]|is)?\\s*(\\d{1,4}[/.-]\\d{1,2}[/.-]\\d{1,4}|\\d{4}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日|民國\\s?\\d{2,3}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日)(?![\\d/-])(?!\\.\\d)`,
      'gi',
      TYPES.DOB,
      1,
    ),
  // Date followed by 出生 / 生: 民國八十年三月五日出生, 1991年3月5日生.
  (t) =>
    collectGroup(
      t,
      `((?:民國\\s?)?(?:\\d{2,4}|[〇零一二三四五六七八九十百]{2,4})\\s?年\\s?(?:\\d{1,2}|[一二三四五六七八九十]{1,3})\\s?月\\s?(?:\\d{1,2}|[一二三四五六七八九十]{1,3})\\s?[日號])\\s?(?:出生|生)`,
      'g',
      TYPES.DOB,
      1,
    ),

  // ---- Secrets (not personal data, but nothing an AI should ever see) ----
  (t) =>
    collectGroup(t, `(?:\\b(?:password|passcode|passwd|pwd|PIN|passphrase)\\b|密碼|通關密語)\\s*(?:[:：=]|is|是|為)\\s*(\\S{3,64})`, 'gi', TYPES.CUSTOM, 1),
  (t) =>
    collect(
      t,
      /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abposr]-[A-Za-z0-9-]{10,}|glpat-[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g,
      TYPES.CUSTOM,
    ),
  (t) =>
    collectGroup(t, `\\b(?:api[_ -]?key|secret|token|access[_ -]?key|private[_ -]?key|client[_ -]?secret)\\s*(?:[:：=]|is)\\s*["']?([A-Za-z0-9_\\-./+=]{16,})`, 'gi', TYPES.CUSTOM, 1),
  // IPv4 addresses (octets 0-255).
  (t) =>
    collect(t, /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, TYPES.CUSTOM, {
      validate: (v) => !/^(?:0\.0\.0\.0|127\.0\.0\.1|255\.255\.255\.\d+)$/.test(v),
    }),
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
    // Latin values must stand alone, so "Tom" never masks the start of "Tomorrow".
    const wordy = /^[A-Za-z0-9]/.test(value) || /[A-Za-z0-9]$/.test(value);
    while ((idx = text.indexOf(value, from)) !== -1) {
      const end = idx + value.length;
      const glued = wordy && (/[A-Za-z0-9]/.test(text[idx - 1] ?? '') || /[A-Za-z0-9]/.test(text[end] ?? ''));
      if (!glued) out.push({ start: idx, end, value, type });
      from = end;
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
