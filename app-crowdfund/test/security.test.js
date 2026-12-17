const test = require('node:test');
const assert = require('node:assert/strict');
const { securityHeaders } = require('../src/security');

function run(path, headers = {}) {
  const set = {};
  const req = { path, get: (h) => headers[h.toLowerCase()] };
  const res = { setHeader: (k, v) => { set[k] = v; } };
  let called = false;
  securityHeaders(req, res, () => { called = true; });
  assert.ok(called, 'next() must be called');
  return set;
}

test('sets CSP that forbids inline scripts and framing', () => {
  const h = run('/');
  assert.match(h['Content-Security-Policy'], /script-src 'self'(;|$)/);
  assert.match(h['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
});

test('HSTS only behind HTTPS', () => {
  assert.equal(run('/')['Strict-Transport-Security'], undefined);
  assert.ok(run('/', { 'x-forwarded-proto': 'https' })['Strict-Transport-Security']);
});

test('API responses are not cached', () => {
  assert.equal(run('/api/campaigns')['Cache-Control'], 'no-store');
  assert.equal(run('/index.html')['Cache-Control'], undefined);
});
