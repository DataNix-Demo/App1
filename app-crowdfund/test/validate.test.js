const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/validate');

test('campaignInput accepts valid input and converts goal to cents', () => {
  const c = v.campaignInput({ title: ' Help ', organizer: 'Sam', goal: '1500.25' });
  assert.deepEqual(c, { title: 'Help', description: '', organizer: 'Sam', goalCents: 150025 });
});

test('campaignInput rejects missing title', () => {
  assert.throws(() => v.campaignInput({ organizer: 'Sam', goal: 10 }), /title is required/);
});

test('campaignInput rejects non-positive goal', () => {
  assert.throws(() => v.campaignInput({ title: 't', organizer: 'o', goal: 0 }), /greater than 0/);
});

test('donationInput defaults donor to Anonymous', () => {
  const d = v.donationInput({ amount: 20 });
  assert.equal(d.donorName, 'Anonymous');
  assert.equal(d.amountCents, 2000);
});

test('donationInput rejects non-numeric amount', () => {
  assert.throws(() => v.donationInput({ amount: 'abc' }), /must be a number/);
});

test('id rejects non-integers', () => {
  assert.throws(() => v.id('1.5'), /invalid id/);
  assert.throws(() => v.id('-1'), /invalid id/);
  assert.equal(v.id('42'), 42);
});
