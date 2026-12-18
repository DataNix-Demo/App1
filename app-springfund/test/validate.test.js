const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/validate');

test('campaignInput accepts valid input and converts goal to cents', () => {
  const c = v.campaignInput({ title: ' Help ', category: 'Health', goal: '1500.25' });
  assert.deepEqual(c, { title: 'Help', description: '', category: 'Health', goalCents: 150025 });
});

test('campaignInput defaults category to Other and rejects unknown ones', () => {
  assert.equal(v.campaignInput({ title: 't', goal: 1 }).category, 'Other');
  assert.throws(() => v.campaignInput({ title: 't', goal: 1, category: 'Nope' }), /category must be one of/);
});

test('campaignInput rejects missing title', () => {
  assert.throws(() => v.campaignInput({ goal: 10 }), /title is required/);
});

test('campaignInput rejects non-positive goal', () => {
  assert.throws(() => v.campaignInput({ title: 't', goal: 0 }), /greater than 0/);
});

test('donationInput converts amount and reads anonymous flag', () => {
  const d = v.donationInput({ amount: 20, anonymous: true });
  assert.equal(d.amountCents, 2000);
  assert.equal(d.anonymous, true);
  assert.equal(v.donationInput({ amount: 1, anonymous: 'yes' }).anonymous, false);
});

test('donationInput rejects non-numeric amount', () => {
  assert.throws(() => v.donationInput({ amount: 'abc' }), /must be a number/);
});

test('id rejects non-integers', () => {
  assert.throws(() => v.id('1.5'), /invalid id/);
  assert.throws(() => v.id('-1'), /invalid id/);
  assert.equal(v.id('42'), 42);
});

test('signupInput normalises email and enforces password rules', () => {
  const s = v.signupInput({ name: ' Ada ', email: ' Ada@Example.COM ', password: 'secret123' });
  assert.deepEqual(s, { name: 'Ada', email: 'ada@example.com', password: 'secret123' });
  assert.throws(() => v.signupInput({ name: 'a', email: 'a@b.co', password: 'short1' }), /at least 8/);
  assert.throws(() => v.signupInput({ name: 'a', email: 'a@b.co', password: 'lettersonly' }), /letter and a number/);
  assert.throws(() => v.signupInput({ name: 'a', email: 'not-an-email', password: 'secret123' }), /email is not valid/);
  assert.throws(() => v.signupInput({ email: 'a@b.co', password: 'secret123' }), /name is required/);
});

test('loginInput requires both fields', () => {
  assert.throws(() => v.loginInput({ email: 'a@b.co' }), /required/);
  assert.equal(v.loginInput({ email: 'A@B.co', password: 'x' }).email, 'a@b.co');
});
