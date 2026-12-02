import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask } from '../src/mask.js';

// Free-form phrasings people actually type (leak audit 2026-12-02). Every listed value must be masked.
const LEAK_A = [
  // ---------- English, free-form ----------
  ['Hey, can you help me write a reply to my landlord? This is Jessica Alvarez from unit 4B.', ['Jessica Alvarez']],
  ['Draft an email to Michael Thompson asking him to resend the invoice.', ['Michael Thompson']],
  ['Sincerely,\nDavid Kim', ['David Kim']],
  ['Best regards,\nPriya Natarajan\nSenior Analyst', ['Priya Natarajan']],
  ['Thanks, Robert', ['Robert']],
  ['Dear Mrs. Okafor, thank you for your patience.', ['Okafor']],
  ['My son Ethan was born on 03/14/2015 and goes to Lincoln Elementary.', ['Ethan', '03/14/2015']],
  ['Call me at 415.555.0132 or text 415-555-0199 after 6pm.', ['415.555.0132', '415-555-0199']],
  ['You can reach me on (212) 555 0147.', ['(212) 555 0147']],
  ['My number is 4155550132.', ['4155550132']],
  ['Ship it to 1600 Amphitheatre Parkway, Mountain View, CA 94043.', ['1600 Amphitheatre Parkway']],
  ['I live at 221B Baker Street, London NW1 6XE.', ['221B Baker Street', 'NW1 6XE']],
  ['Address: 742 Evergreen Terrace, Springfield', ['742 Evergreen Terrace']],
  ['email me at j.alvarez+rent@gmail.com', ['j.alvarez+rent@gmail.com']],
  ['my ssn is 123 45 6789', ['123 45 6789']],
  ['SSN: 123456789', ['123456789']],
  ['Card number 4111-1111-1111-1111 exp 09/27 cvv 123', ['4111-1111-1111-1111', '09/27', '123']],
  ['Routing number 021000021, account 000123456789 at Chase.', ['021000021', '000123456789']],
  ['IBAN: GB29 NWBK 6016 1331 9268 19', ['GB29 NWBK 6016 1331 9268 19']],
  ['Passport number is X12345678', ['X12345678']],
  ['My DOB is 1990-07-04.', ['1990-07-04']],
  ['I was born July 4, 1990 in Ohio.', ['July 4, 1990']],
  ['My wife Sarah and I are filing jointly.', ['Sarah']],
  ['Patient: Maria Gonzalez, 54F, MRN 00482913, presents with chest pain.', ['Maria Gonzalez', '00482913']],
  ['Hi, I am Tom. I need help.', ['Tom']],
  ['My username is jalvarez91 and password is Hunter2!', ['Hunter2!']],
  ['The API key is sk-proj-abc123def456ghi789jkl012mno345', ['sk-proj-abc123def456ghi789jkl012mno345']],
  ['Login IP was 192.168.10.45 from my home router.', ['192.168.10.45']],
  ['License plate: 7ABC123', ['7ABC123']],

  // ---------- Chinese, free-form ----------
  ['幫我寫一封信給王大明，跟他說下週開會改到週四。', ['王大明']],
  ['我媽媽林秀英最近血壓很高，該怎麼辦？', ['林秀英']],
  ['同事張家豪一直把工作丟給我', ['張家豪']],
  ['陳志偉跟我借了五萬塊還沒還', ['陳志偉']],
  ['我住在台北市大安區復興南路一段390號3樓', ['台北市大安區復興南路一段390號3樓']],
  ['地址是新北市板橋區文化路二段182巷5弄3號', ['新北市板橋區文化路二段182巷5弄3號']],
  ['寄到高雄市前鎮區中山二路5號10樓之2', ['高雄市前鎮區中山二路5號10樓之2']],
  ['我手機0912 345 678，有事打給我', ['0912 345 678']],
  ['電話：02 2345 6789', ['02 2345 6789']],
  ['公司電話 0223456789', ['0223456789']],
  ['身分證字號是a123456789', ['a123456789']],
  ['我的身分證 A123456789，生日 79/5/20', ['A123456789', '79/5/20']],
  ['民國八十年三月五日出生', ['八十年三月五日']],
  ['我生日是1991/3/5', ['1991/3/5']],
  ['email: wang.daming@yahoo.com.tw', ['wang.daming@yahoo.com.tw']],
  ['匯款到 822 中國信託 123-456-789012', ['123-456-789012']],
  ['戶名：林小美 帳號：0123456789012', ['林小美', '0123456789012']],
  ['車牌 ABC-1234', ['ABC-1234']],
  ['我是歐陽娜娜的經紀人', ['歐陽娜娜']],
  ['李先生說他兒子李承恩在台大念書', ['李承恩']],
  ['我老婆叫做黃怡君', ['黃怡君']],
  ['謝謝！\n王小明 敬上', ['王小明']],
  ['學號 B10901234 的同學請到辦公室', ['B10901234']],
  ['統編 12345675', ['12345675']],
];

// Held-out phrasings written after the fixes, to check the rules generalise.
const LEAK_B = [
  ['Can you rewrite this text to my boss Kevin Walsh? I need Friday off.', ['Kevin Walsh']],
  ['Forward this to Linda Park in accounting.', ['Linda Park']],
  ['My daughter Chloe has a fever of 39C.', ['Chloe']],
  ['Hello Daniel, following up on our call.', ['Daniel']],
  ['Cheers,\nMatt', ['Matt']],
  ['My phone: +1 (646) 555-0182', ['(646) 555-0182']],
  ['text me 6465550182', ['6465550182']],
  ['DOB 12/01/1988', ['12/01/1988']],
  ['born 4 March 1985', ['4 March 1985']],
  ['Social Security Number 078 05 1120', ['078 05 1120']],
  ['My password: correcthorsebattery', ['correcthorsebattery']],
  ['token = ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', ['ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']],
  ['server ip 10.0.4.17', ['10.0.4.17']],
  ['我先生陳建宏下個月要出差', ['陳建宏']],
  ['請轉告林佩珊明天不用來', ['林佩珊']],
  ['和吳宗翰約在台北車站', ['吳宗翰']],
  ['我女兒蔡依婷今年上小學', ['蔡依婷']],
  ['郭雅婷說她不想去了', ['郭雅婷']],
  ['手機號碼是0988123456', ['0988123456']],
  ['電話 (04)2234-5678 分機 12', ['(04)2234-5678']],
  ['地址：台中市西屯區台灣大道三段99號', ['台中市西屯區台灣大道三段99號']],
  ['出生日期：1985年12月3日', ['1985年12月3日']],
  ['身分證F223456781', []], // invalid checksum on purpose: should not be required
  ['我的密碼是abc12345', ['abc12345']],
  ['郵局帳號 0001234-0567890', ['0001234-0567890']],
];

// Ordinary text with no personal data: nothing may be masked.
const CLEAN = [
  'Can you explain how photosynthesis works?',
  'Write a Python function that sorts a list of 1000 numbers.',
  'The meeting is at 3:30 PM on Monday in Room 204.',
  'Version 2.10.3 fixed the bug from 1.9.8.',
  'Best practices for React state management in 2024?',
  'Thanks for the help!',
  'I am happy with the results.',
  'Tomorrow I will go to New York tomorrow.',
  'Dear Sir or Madam,',
  'The price went from $10,000 to $12,500 last year.',
  'Order #48213 shipped on 2024-05-01.',
  'He scored 98 out of 100 on the test.',
  '請幫我解釋一下光合作用。',
  '台北市今天下雨，高雄市晴天。',
  '王道是什麼意思？',
  '我跟朋友去吃飯，林子裡有很多鳥。',
  '跟高中同學聚餐',
  '和平東路的那家店很好吃',
  '黃金價格最近一直漲',
  '給我一個學習英文的方法',
  '這本書總共有 350 頁。',
  '請問 iPhone 15 和 16 差在哪？',
];

for (const [name, cases] of [['audit', LEAK_A], ['held-out', LEAK_B]]) {
  test(`no leaks: ${name} phrasings`, () => {
    for (const [text, secrets] of cases) {
      const { masked } = mask(text);
      for (const s of secrets) assert.ok(!masked.includes(s), `"${s}" leaked in: ${masked}`);
    }
  });
}

test('no false positives on ordinary text', () => {
  for (const text of CLEAN) assert.deepEqual(mask(text).entities.map((e) => e.value), [], text);
});

test('dates are masked whole, never half (03/14/2015)', () => {
  assert.equal(mask('born on 03/14/2015.').masked, 'born on [DOB_1].');
});

test('a masked first name does not eat longer words (Tom / Tomorrow)', () => {
  assert.equal(mask("I'm Tom. Tomorrow works.").masked, "I'm [NAME_1]. Tomorrow works.");
});
