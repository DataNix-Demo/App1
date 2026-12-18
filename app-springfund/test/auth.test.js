const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../src/auth');
const { sameOrigin } = require('../src/security');

test('password hash verifies the right password only', async () => {
  const hash = await auth.hashPassword('correct horse 1');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await auth.verifyPassword('correct horse 1', hash), true);
  assert.equal(await auth.verifyPassword('wrong horse 1', hash), false);
  assert.equal(await auth.verifyPassword('x', 'garbage'), false);
});

test('same password gives different hashes (random salt)', async () => {
  assert.notEqual(await auth.hashPassword('abc12345'), await auth.hashPassword('abc12345'));
});

test('parseCookies reads cookie header', () => {
  assert.deepEqual(auth.parseCookies('a=1; sf_session=tok%2B; b'), { a: '1', sf_session: 'tok+' });
  assert.deepEqual(auth.parseCookies(undefined), {});
});

function runSameOrigin({ method = 'POST', headers = {} }) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const req = {
    method,
    get: (h) => lower[h.toLowerCase()],
    is: (t) => (lower['content-type'] || '').includes(t.split('/')[1]),
  };
  let status = null;
  let nextCalled = false;
  const res = { status: (s) => { status = s; return { json: () => {} }; } };
  sameOrigin(req, res, () => { nextCalled = true; });
  return { status, nextCalled };
}

test('sameOrigin allows same-site JSON and safe methods', () => {
  assert.ok(runSameOrigin({ method: 'GET', headers: { origin: 'https://evil.example', host: 'a' } }).nextCalled);
  assert.ok(runSameOrigin({ headers: { origin: 'http://app.local', host: 'app.local', 'content-length': '5', 'content-type': 'application/json' } }).nextCalled);
  assert.ok(runSameOrigin({ headers: { host: 'app.local' } }).nextCalled);
});

test('sameOrigin blocks cross-site requests and form posts', () => {
  assert.equal(runSameOrigin({ headers: { origin: 'https://evil.example', host: 'app.local' } }).status, 403);
  assert.equal(runSameOrigin({ headers: { origin: 'null', host: 'app.local' } }).status, 403);
  assert.equal(runSameOrigin({ headers: { host: 'app.local', 'content-length': '5', 'content-type': 'application/x-www-form-urlencoded' } }).status, 415);
});
