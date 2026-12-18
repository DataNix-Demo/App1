// Accounts and sessions, using only Node's built-in crypto.
//
// Passwords: scrypt with a random 16-byte salt per user.
// Sessions:  a random 32-byte token in an HttpOnly cookie; the database keeps
//            only its SHA-256 hash.
const crypto = require('crypto');
const { promisify } = require('util');
const { pool } = require('./db');

const scrypt = promisify(crypto.scrypt);

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const COOKIE = 'sf_session';
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 7);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024,
  });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(key, expected);
}

// Spent on unknown emails too, so response time does not reveal which
// emails have accounts.
let dummyHash;
async function burnTime(password) {
  dummyHash = dummyHash || (await hashPassword('not-a-real-password'));
  await verifyPassword(password, dummyHash);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Secure cookies when the request came in over HTTPS (ingress sets
// X-Forwarded-Proto), or always when COOKIE_SECURE=true.
function cookieFlags(req, maxAgeSeconds) {
  const secure = process.env.COOKIE_SECURE === 'true' || req.secure;
  return [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'Secure' : '',
  ].filter(Boolean).join('; ');
}

async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = SESSION_DAYS * 24 * 3600;
  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [sha256(token), userId, maxAge]
  );
  // Housekeeping: drop this user's expired sessions.
  await pool.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()', [userId]);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; ${cookieFlags(req, maxAge)}`);
}

async function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; ${cookieFlags(req, 0)}`);
}

// Sets req.user = { id, email, name } when the cookie holds a live session.
async function loadUser(req, res, next) {
  req.user = null;
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token && token.length <= 100) {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.name
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha256(token)]
    );
    req.user = rows[0] || null;
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'please log in' });
  next();
}

module.exports = {
  hashPassword, verifyPassword, burnTime,
  startSession, endSession, loadUser, requireUser,
  parseCookies, COOKIE,
};
