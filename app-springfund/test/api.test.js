// End-to-end API test against a real PostgreSQL.
// Runs only when PGHOST is set (skipped in the plain unit-test job):
//   PGHOST=localhost PGUSER=... PGPASSWORD=... PGDATABASE=... npm test
const test = require('node:test');
const assert = require('node:assert/strict');

const enabled = Boolean(process.env.PGHOST);

test('full flow: sign up, create, pledge, ownership, logout', { skip: !enabled && 'PGHOST not set' }, async (t) => {
  const { app } = require('../src/server');
  const { pool, migrate } = require('../src/db');
  await migrate();
  await migrate(); // idempotent
  const server = app.listen(0);
  t.after(() => new Promise((r) => server.close(() => pool.end().then(r))));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const jar = {};
  async function call(who, path, { method = 'GET', body, headers = {} } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(jar[who] ? { cookie: jar[who] } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) jar[who] = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: set };
  }

  const unique = Date.now();
  const alice = { name: 'Alice Owner', email: `alice${unique}@example.com`, password: 'alicepass1' };
  const bob = { name: 'Bob Backer', email: `bob${unique}@example.com`, password: 'bobpass123' };

  // Not logged in
  assert.equal((await call('anon', '/auth/me')).body, null);
  assert.equal((await call('anon', '/campaigns', { method: 'POST', body: { title: 'x', goal: 1 } })).status, 401);

  // Sign up sets an HttpOnly session cookie
  const su = await call('alice', '/auth/signup', { method: 'POST', body: alice });
  assert.equal(su.status, 201);
  assert.match(su.setCookie, /HttpOnly/);
  assert.match(su.setCookie, /SameSite=Lax/);
  assert.equal((await call('alice', '/auth/me')).body.email, alice.email);

  // Duplicate email (any case) is rejected
  const dup = await call('x', '/auth/signup', { method: 'POST', body: { ...alice, email: alice.email.toUpperCase() } });
  assert.equal(dup.status, 409);

  // Create a campaign: organizer comes from the account, not the request
  const created = await call('alice', '/campaigns', {
    method: 'POST',
    body: { title: 'Library books', goal: 500, category: 'Education', description: 'Books!', organizer: 'Spoofed' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.organizer, 'Alice Owner');
  assert.equal(created.body.isOwner, true);
  const id = created.body.id;

  // Bob signs up and pledges; cannot edit or delete Alice's campaign
  await call('bob', '/auth/signup', { method: 'POST', body: bob });
  const p1 = await call('bob', `/campaigns/${id}/donations`, { method: 'POST', body: { amount: 40, message: 'Go!' } });
  assert.equal(p1.status, 201);
  assert.equal(p1.body.donorName, 'Bob Backer');
  const p2 = await call('bob', `/campaigns/${id}/donations`, { method: 'POST', body: { amount: 10, anonymous: true } });
  assert.equal(p2.body.donorName, 'Anonymous');
  assert.equal((await call('bob', `/campaigns/${id}`, { method: 'PATCH', body: { title: 'hacked', goal: 1 } })).status, 403);
  assert.equal((await call('bob', `/campaigns/${id}`, { method: 'DELETE' })).status, 403);

  const detail = await call('bob', `/campaigns/${id}`);
  assert.equal(detail.body.raised, 50);
  assert.equal(detail.body.donorCount, 2);
  assert.equal(detail.body.isOwner, false);

  // Search and filter
  const found = await call('anon', `/campaigns?q=library&category=Education`);
  assert.ok(found.body.some((c) => c.id === id));
  const notFound = await call('anon', `/campaigns?q=library&category=Health`);
  assert.ok(!notFound.body.some((c) => c.id === id));

  // Dashboards
  const dashA = await call('alice', '/me/dashboard');
  assert.equal(dashA.body.campaigns.length, 1);
  assert.equal(dashA.body.campaigns[0].raised, 50);
  const dashB = await call('bob', '/me/dashboard');
  assert.equal(dashB.body.donations.length, 2);

  // Owner can edit
  const edited = await call('alice', `/campaigns/${id}`, { method: 'PATCH', body: { title: 'Library books 2', goal: 800, category: 'Education' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.goal, 800);

  // CSRF guard
  const cross = await call('alice', '/campaigns', { method: 'POST', body: { title: 'x', goal: 1 }, headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);

  // Wrong password, then login works
  assert.equal((await call('z', '/auth/login', { method: 'POST', body: { email: alice.email, password: 'nope12345' } })).status, 401);
  assert.equal((await call('unknown', '/auth/login', { method: 'POST', body: { email: `nobody${unique}@example.com`, password: 'nope12345' } })).status, 401);
  const li = await call('alice2', '/auth/login', { method: 'POST', body: { email: alice.email.toUpperCase(), password: alice.password } });
  assert.equal(li.status, 200);

  // Logout ends the session server-side
  const before = jar.alice;
  assert.equal((await call('alice', '/auth/logout', { method: 'POST' })).status, 204);
  jar.alice = before; // replay the old cookie
  assert.equal((await call('alice', '/auth/me')).body, null);

  // Owner deletes
  assert.equal((await call('alice2', `/campaigns/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await call('alice2', `/campaigns/${id}`)).status, 404);
});
