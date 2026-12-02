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
