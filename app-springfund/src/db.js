const { Pool } = require('pg');

// Connection settings come from the standard libpq env vars:
// PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.
const pool = new Pool({
  max: Number(process.env.PG_POOL_MAX || 10),
  connectionTimeoutMillis: 5000,
});

const MIGRATION_LOCK_ID = 727274; // arbitrary, shared by all replicas

// Idempotent: safe on a fresh database and on one created by an older version
// (the ALTER TABLE ... IF NOT EXISTS lines upgrade v0.1 tables in place).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT        NOT NULL,
  name          TEXT        NOT NULL,
  password_hash TEXT        NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

-- Only a SHA-256 hash of the session token is stored, so a database leak does
-- not hand out live sessions.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT        PRIMARY KEY,
  user_id     INT         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id           SERIAL PRIMARY KEY,
  title        TEXT        NOT NULL,
  description  TEXT        NOT NULL DEFAULT '',
  organizer    TEXT        NOT NULL,
  goal_cents   BIGINT      NOT NULL CHECK (goal_cents > 0),
  raised_cents BIGINT      NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS owner_id INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Other';
CREATE INDEX IF NOT EXISTS campaigns_owner_id_idx ON campaigns (owner_id);

CREATE TABLE IF NOT EXISTS donations (
  id           SERIAL PRIMARY KEY,
  campaign_id  INT         NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  donor_name   TEXT        NOT NULL DEFAULT 'Anonymous',
  amount_cents BIGINT      NOT NULL CHECK (amount_cents > 0),
  message      TEXT        NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE donations ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS donations_campaign_id_idx ON donations (campaign_id);
CREATE INDEX IF NOT EXISTS donations_user_id_idx ON donations (user_id);
`;

// Runs on startup. The advisory lock keeps replicas that start together from
// racing on CREATE TABLE.
async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(SCHEMA);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
    client.release();
  }
}

module.exports = { pool, migrate };
