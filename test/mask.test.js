import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask, restore, isValidTaiwanId, luhnValid, createVault } from '../src/mask.js';

const types = (r) => r.entities.map((e) => e.type);

test('Taiwan ID checksum', () => {
  assert.equal(isValidTaiwanId('A123456789'), true);
  assert.equal(isValidTaiwanId('a123456789'), true);
  assert.equal(isValidTaiwanId('A123456788'), false);
  assert.equal(isValidTaiwanId('A323456789'), false); // second digit must be 1/2/8/9
});

test('Luhn', () => {
  assert.equal(luhnValid('4111 1111 1111 1111'), true);
  assert.equal(luhnValid('4111 1111 1111 1112'), false);
  assert.equal(luhnValid('0000000000000000'), false);
});

test('masks a typical Taiwanese contract snippet', () => {
  const text =
    '立約人：王小明，身分證字號 A123456789，手機 0912-345-678，' +
    '住址：臺北市大安區忠孝東路四段100巷5弄12號3樓，Email: ming.wang@example.com。';
  const r = mask(text);
  assert.ok(!r.masked.includes('王小明'));
  assert.ok(!r.masked.includes('A123456789'));
  assert.ok(!r.masked.includes('0912-345-678'));
  assert.ok(!r.masked.includes('忠孝東路'));
  assert.ok(!r.masked.includes('ming.wang@example.com'));
  assert.deepEqual(new Set(types(r)), new Set(['NAME', 'ID', 'PHONE', 'ADDRESS', 'EMAIL']));
  assert.match(r.masked, /\[NAME_1\]/);
});

test('same value gets the same token; other occurrences are masked too', () => {
  const r = mask('姓名：陳美麗\n請陳美麗於明日回診，陳美麗的電話是 (02)2345-6789。');
  assert.equal(r.masked.match(/\[NAME_1\]/g).length, 3);
  assert.match(r.masked, /\[PHONE_1\]/);
  assert.equal(r.vault.tokens['[NAME_1]'], '陳美麗');
});

test('honorific surname and English labels', () => {
  const r = mask('林先生 asked us. Name: John Smith, DOB: 1990-05-17, Passport No. 312345678');
  assert.ok(!r.masked.includes('John Smith'));
  assert.ok(!r.masked.includes('1990-05-17'));
  assert.ok(!r.masked.includes('312345678'));
  assert.match(r.masked, /^\[NAME_\d\]先生/);
});

test('surname + honorific inside running Chinese text', () => {
  const r = mask('並寫一封回信給房東陳美麗小姐，副本給林先生。');
  assert.equal(r.masked, '並寫一封回信給房東[NAME_1]小姐，副本給[NAME_2]先生。');
});

test('self-introduced names', () => {
  const r = mask('我是王小明，手機 0912-345-678。我是學生，我叫陳美麗。');
  assert.equal(r.masked, '我是[NAME_1]，手機 [PHONE_1]。我是學生，我叫[NAME_2]。');
});

test('English personal data', () => {
  const text =
    "Hi, I'm John Smith (SSN 123-45-6789, phone +1 415-555-0132, john.smith@example.com). " +
    'I live at 221B Baker Street, Apt 4. Please email my landlord Ms. Emily Chen at (415) 555-0199.';
  const r = mask(text);
  for (const v of ['John Smith', '123-45-6789', '+1 415-555-0132', 'john.smith@example.com', '221B Baker Street, Apt 4', 'Emily Chen', '(415) 555-0199']) {
    assert.ok(!r.masked.includes(v), `${v} should be masked: ${r.masked}`);
  }
  assert.equal(new Set(r.entities.map((e) => e.token)).size, 7);
});

test('English application paragraph with written DOB, full US address, company, employee ID, and SSN last-4', () => {
  const text =
    'Hi, my name is Sarah Jenkins, and I was born on October 12, 1991. ' +
    'I currently live at 418 Maple Avenue, Suite 302, Austin, TX 78701, and I work as a Senior Product Designer at Globex Corporation. ' +
    'If you need to reach me regarding my recent application, you can call my mobile at +1 (512) 555-0194 or send an email to s.jenkins.design@example.com. ' +
    'For verification purposes, my employee ID is EMP-84920 and the last four digits of my SSN are 0000.';
  const r = mask(text);
  for (const v of [
    'Sarah Jenkins',
    'October 12, 1991',
    '418 Maple Avenue, Suite 302, Austin, TX 78701',
    'Globex Corporation',
    '+1 (512) 555-0194',
    's.jenkins.design@example.com',
    'EMP-84920',
    '0000',
  ]) {
    assert.ok(!r.masked.includes(v), `${v} should be masked: ${r.masked}`);
  }
  assert.ok(r.masked.includes('Senior Product Designer'), 'generic job title stays readable');
  assert.ok(r.masked.includes('at [CUSTOM_1]. If you need'), 'company match stops before sentence period');
  assert.equal(restore(r.masked, r.vault).restored, text);
});

test('short numeric IDs (SSN last-4) do not propagate into unrelated amounts', () => {
  const text = 'The last four digits of my SSN are 0000 and my budget is 10,000 USD (or 3,000,000 JPY).';
  const r = mask(text);
  assert.equal(r.masked, 'The last four digits of my SSN are [ID_1] and my budget is 10,000 USD (or 3,000,000 JPY).');
});

test('Customer Inquiry Log masks Terrace address and #ACC account ID', () => {
  const text =
    'Customer Inquiry Log\n' +
    'Name: Eleanor Vance\n' +
    'Date of Birth: October 14, 1988\n' +
    'Phone Number: (555) 019-2834\n' +
    'Email Address: eleanor.vance.test@example.com\n' +
    'Mailing Address: 742 Evergreen Terrace, Apt 4B, Springfield, OR 97477\n' +
    'Account ID: #ACC-884920-TEST\n' +
    'Message:\nHello, please reach me between 9:00 AM and 5:00 PM PST.';
  const r = mask(text);
  for (const v of [
    'Eleanor Vance',
    'October 14, 1988',
    '(555) 019-2834',
    'eleanor.vance.test@example.com',
    '742 Evergreen Terrace, Apt 4B, Springfield, OR 97477',
    '#ACC-884920-TEST',
  ]) {
    assert.ok(!r.masked.includes(v), `${v} should be masked: ${r.masked}`);
  }
  assert.equal(restore(r.masked, r.vault).restored, text);
});

test('Customer Profile masks DOB "is" phrasing and emergency contact relationship names', () => {
  const text =
    'Customer Profile & Contact Details\n\n' +
    'My name is Jordan Vance, and I currently reside at 742 Evergreen Terrace, Apt 4B, Springfield, OR 97477. ' +
    'For any account inquiries or shipping updates, you can reach me on my mobile phone at (555) 019-2834 or via email at jordan.vance.test@example.com. ' +
    'My date of birth is August 14, 1988, and my registered customer ID is CUST-9084-7721. ' +
    'Please note that my emergency contact is my sister, Elena Vance, who can be reached at (555) 014-8829.';
  const r = mask(text);
  for (const v of [
    'Jordan Vance',
    '742 Evergreen Terrace, Apt 4B, Springfield, OR 97477',
    '(555) 019-2834',
    'jordan.vance.test@example.com',
    'August 14, 1988',
    'CUST-9084-7721',
    'Elena Vance',
    '(555) 014-8829',
  ]) {
    assert.ok(!r.masked.includes(v), `${v} should be masked: ${r.masked}`);
  }
  assert.equal(restore(r.masked, r.vault).restored, text);
});

test("labelled driver's license and 9xx SSN/ITIN are masked", () => {
  const text = "Driver's License: TX-84920154, 駕照號碼\tTX-84920154, SSN: 900-45-6789, 社會安全碼：900-45-6789";
  const r = mask(text);
  assert.equal(r.masked, "Driver's License: [ID_1], 駕照號碼\t[ID_1], SSN: [ID_2], 社會安全碼：[ID_2]");
  assert.equal(restore(r.masked, r.vault).restored, text);
});

test('does not mask ordinary English text', () => {
  const text = "I'm happy to help. I'm writing software today. Meeting at 10:30 in Room 204, version 2.3.1, total 1,250 USD on 2026-12-02.";
  assert.equal(mask(text).masked, text);
});

test('does not mask ordinary text', () => {
  const text = '請填寫姓名與電話。會議在 2025 年舉行，共 120 人參加，預算 3,000,000 元。';
  const r = mask(text);
  assert.equal(r.masked, text);
  assert.equal(r.entities.length, 0);
});

test('payment card and bank account', () => {
  const r = mask('卡號 4111-1111-1111-1111，匯款帳號：(812) 0012-3456-7890');
  assert.ok(types(r).includes('CARD'));
  assert.ok(types(r).includes('ACCOUNT'));
  assert.ok(!r.masked.includes('4111'));
});

test('card last-4, expiry date, and CVV are masked without corrupting unrelated numbers', () => {
  const en = 'My credit card ending in 1111 (exp 08/29, CVV 742) was charged in Room 742.';
  const rEn = mask(en);
  assert.equal(rEn.masked, 'My credit card ending in [CARD_1] (exp [CARD_2], CVV [CARD_3]) was charged in Room 742.');
  assert.equal(restore(rEn.masked, rEn.vault).restored, en);

  const zh = '信用卡末四碼 1111，到期日：08/29，安全碼：742。';
  const rZh = mask(zh);
  assert.equal(rZh.masked, '信用卡末四碼 [CARD_1]，到期日：[CARD_2]，安全碼：[CARD_3]。');
  assert.equal(restore(rZh.masked, rZh.vault).restored, zh);
});

test('custom terms win and are masked everywhere', () => {
  const r = mask('我在晨光科技上班，晨光科技的專案代號是 Bluefin。', { customTerms: ['晨光科技', 'Bluefin'] });
  assert.equal(r.masked, '我在[CUSTOM_1]上班，[CUSTOM_1]的專案代號是 [CUSTOM_2]。');
});

test('disabled types are left alone', () => {
  const r = mask('Email: a@b.co 手機 0912345678', { disabledTypes: ['EMAIL'] });
  assert.ok(r.masked.includes('a@b.co'));
  assert.ok(!r.masked.includes('0912345678'));
});

test('a vault keeps tokens stable across several pastes', () => {
  const first = mask('甲方：王小明，手機 0912-345-678');
  const second = mask('王小明的新手機是 0987-654-321', { vault: first.vault });
  assert.match(second.masked, /^\[NAME_1\]的新手機是 \[PHONE_2\]$/);
  assert.equal(Object.keys(second.vault.tokens).length, 3);
  // the input vault is not mutated
  assert.equal(Object.keys(first.vault.tokens).length, 2);
});

test('startAfter continues numbering for a resumed remote session', () => {
  const r = mask('姓名：陳美麗，手機 0912-345-678', { startAfter: { NAME: 4 } });
  assert.equal(r.masked, '姓名：[NAME_5]，手機 [PHONE_1]');
});

test('numbers already used in the text are skipped even without a vault', () => {
  const r = mask('請回信給[NAME_1]小姐。我是王小明，手機 0912-345-678，舊號碼 [PHONE_2]');
  assert.equal(r.masked, '請回信給[NAME_1]小姐。我是[NAME_2]，手機 [PHONE_3]，舊號碼 [PHONE_2]');
});

test('existing tokens in the text are not re-masked', () => {
  const r = mask('[NAME_1] 的電話 0912-345-678', { vault: { tokens: { '[NAME_1]': '王小明' } } });
  assert.equal(r.masked, '[NAME_1] 的電話 [PHONE_1]');
});

test('restore round-trips and tolerates mangled tokens', () => {
  const { masked, vault } = mask('立約人：王小明，手機 0912-345-678');
  assert.equal(restore(masked, vault).restored, '立約人：王小明，手機 0912-345-678');

  const reply = '親愛的【NAME_1】您好，我們會打 [PHONE 1] 聯絡您。NAME_1 請放心。[NAME_9] 不存在。';
  const r = restore(reply, vault);
  assert.equal(r.restored, '親愛的王小明您好，我們會打 0912-345-678 聯絡您。王小明 請放心。[NAME_9] 不存在。');
  assert.equal(r.restoredCount, 3);
  assert.deepEqual(r.missing, []);
});

test('restore does not confuse NAME_1 with NAME_10', () => {
  const vault = createVault();
  vault.tokens['[NAME_1]'] = '甲';
  vault.tokens['[NAME_10]'] = '乙';
  assert.equal(restore('[NAME_10] 和 [NAME_1]', vault).restored, '乙 和 甲');
});

test('skipValues leaves the values a user unticked unmasked, everywhere they appear', () => {
  const text = '姓名：王小明，手機 0912-345-678。王小明的 Email: ming@example.com';
  const all = mask(text);
  assert.ok(!all.masked.includes('王小明'));
  const r = mask(text, { skipValues: ['王小明'] });
  assert.ok(r.masked.includes('王小明'));
  assert.equal(r.masked.match(/王小明/g).length, 2);
  assert.ok(!r.masked.includes('0912-345-678'));
  assert.ok(!r.entities.some((e) => e.value === '王小明'));
});
