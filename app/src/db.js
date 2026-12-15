const { Pool } = require('pg');

// Connection settings come from the standard libpq env vars:
// PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.
const pool = new Pool({
  max: Number(process.env.PG_POOL_MAX || 10),
  connectionTimeoutMillis: 5000,
});

const MIGRATION_LOCK_ID = 727274; // arbitrary, shared by all replicas

const SCHEMA = `
CREATE TABLE IF NOT EXISTS campaigns (
  id           SERIAL PRIMARY KEY,
  title        TEXT        NOT NULL,
  description  TEXT        NOT NULL DEFAULT '',
  organizer    TEXT        NOT NULL,
  goal_cents   BIGINT      NOT NULL CHECK (goal_cents > 0),
  raised_cents BIGINT      NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS donations (
  id           SERIAL PRIMARY KEY,
  campaign_id  INT         NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  donor_name   TEXT        NOT NULL DEFAULT 'Anonymous',
  amount_cents BIGINT      NOT NULL CHECK (amount_cents > 0),
  message      TEXT        NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS donations_campaign_id_idx ON donations (campaign_id);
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
