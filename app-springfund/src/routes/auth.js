const express = require('express');
const { pool } = require('../db');
const v = require('../validate');
const auth = require('../auth');
const { rateLimit } = require('../ratelimit');

const router = express.Router();

// 10 attempts per 15 minutes per IP for login and sign-up.
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email };
}

// POST /api/auth/signup  { name, email, password }
router.post('/signup', limiter, async (req, res) => {
  const input = v.signupInput(req.body);
  const hash = await auth.hashPassword(input.password);
  let user;
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       RETURNING id, email, name`,
      [input.email, input.name, hash]
    );
    user = rows[0];
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'an account with this email already exists' });
    }
    throw err;
  }
  await auth.startSession(req, res, user.id);
  res.status(201).json(publicUser(user));
});

// POST /api/auth/login  { email, password }
router.post('/login', limiter, async (req, res) => {
  const input = v.loginInput(req.body);
  const { rows } = await pool.query(
    'SELECT id, email, name, password_hash FROM users WHERE lower(email) = $1',
    [input.email]
  );
  const user = rows[0];
  if (!user) {
    await auth.burnTime(input.password);
    return res.status(401).json({ error: 'wrong email or password' });
  }
  if (!(await auth.verifyPassword(input.password, user.password_hash))) {
    return res.status(401).json({ error: 'wrong email or password' });
  }
  await auth.startSession(req, res, user.id);
  res.json(publicUser(user));
});

// POST /api/auth/logout
router.post('/logout', async (req, res) => {
  await auth.endSession(req, res);
  res.status(204).end();
});

// GET /api/auth/me -> the logged-in user, or null
router.get('/me', (req, res) => {
  res.json(req.user ? publicUser(req.user) : null);
});

module.exports = router;
