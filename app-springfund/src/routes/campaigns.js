const express = require('express');
const { pool } = require('../db');
const v = require('../validate');
const { requireUser } = require('../auth');

const router = express.Router();

const CAMPAIGN_COLUMNS = `
  c.id, c.title, c.description, c.organizer, c.category, c.owner_id,
  c.goal_cents, c.raised_cents, c.created_at,
  (SELECT count(*) FROM donations d WHERE d.campaign_id = c.id) AS donor_count`;

function toCampaign(row, user) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    organizer: row.organizer,
    category: row.category,
    goal: Number(row.goal_cents) / 100,
    raised: Number(row.raised_cents) / 100,
    donorCount: Number(row.donor_count || 0),
    isOwner: Boolean(user && row.owner_id === user.id),
    createdAt: row.created_at,
  };
}

function toDonation(row) {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    donorName: row.donor_name,
    amount: Number(row.amount_cents) / 100,
    message: row.message,
    createdAt: row.created_at,
  };
}

async function loadOwned(id, user) {
  const { rows } = await pool.query('SELECT id, owner_id FROM campaigns WHERE id = $1', [id]);
  if (!rows.length) return { status: 404, error: 'campaign not found' };
  if (rows[0].owner_id !== user.id) return { status: 403, error: 'only the organizer can change this campaign' };
  return null;
}

// GET /api/campaigns?q=&category=&sort=new|popular|ending
router.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const category = typeof req.query.category === 'string' && v.CATEGORIES.includes(req.query.category)
    ? req.query.category : null;
  const order = req.query.sort === 'popular'
    ? 'c.raised_cents DESC, c.created_at DESC'
    : req.query.sort === 'close'
      ? '(c.raised_cents::float / c.goal_cents) DESC, c.created_at DESC'
      : 'c.created_at DESC';

  const where = [];
  const params = [];
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`);
    where.push(`(c.title ILIKE $${params.length} OR c.description ILIKE $${params.length})`);
  }
  if (category) {
    params.push(category);
    where.push(`c.category = $${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY ${order} LIMIT 100`,
    params
  );
  res.json(rows.map((r) => toCampaign(r, req.user)));
});

// GET /api/campaigns/stats -> totals for the home page
router.get('/stats', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT (SELECT count(*) FROM campaigns) AS campaigns,
            (SELECT coalesce(sum(amount_cents), 0) FROM donations) AS raised_cents,
            (SELECT count(*) FROM donations) AS donations`
  );
  const r = rows[0];
  res.json({
    campaigns: Number(r.campaigns),
    raised: Number(r.raised_cents) / 100,
    donations: Number(r.donations),
  });
});

// GET /api/campaigns/categories
router.get('/categories', (req, res) => res.json(v.CATEGORIES));

// POST /api/campaigns  (logged in)
router.post('/', requireUser, async (req, res) => {
  const c = v.campaignInput(req.body);
  const { rows } = await pool.query(
    `INSERT INTO campaigns (title, description, organizer, category, goal_cents, owner_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [c.title, c.description, req.user.name, c.category, c.goalCents, req.user.id]
  );
  const created = await pool.query(`SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c WHERE c.id = $1`, [rows[0].id]);
  res.status(201).json(toCampaign(created.rows[0], req.user));
});

// GET /api/campaigns/:id
router.get('/:id', async (req, res) => {
  const id = v.id(req.params.id);
  const { rows } = await pool.query(`SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c WHERE c.id = $1`, [id]);
  if (!rows.length) return res.status(404).json({ error: 'campaign not found' });
  const donations = await pool.query(
    `SELECT id, campaign_id, donor_name, amount_cents, message, created_at
     FROM donations WHERE campaign_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [id]
  );
  res.json({ ...toCampaign(rows[0], req.user), donations: donations.rows.map(toDonation) });
});

// PATCH /api/campaigns/:id  (organizer only)
router.patch('/:id', requireUser, async (req, res) => {
  const id = v.id(req.params.id);
  const denied = await loadOwned(id, req.user);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const c = v.campaignInput(req.body);
  await pool.query(
    `UPDATE campaigns SET title = $2, description = $3, category = $4, goal_cents = $5 WHERE id = $1`,
    [id, c.title, c.description, c.category, c.goalCents]
  );
  const { rows } = await pool.query(`SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c WHERE c.id = $1`, [id]);
  res.json(toCampaign(rows[0], req.user));
});

// DELETE /api/campaigns/:id  (organizer only)
router.delete('/:id', requireUser, async (req, res) => {
  const id = v.id(req.params.id);
  const denied = await loadOwned(id, req.user);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  await pool.query('DELETE FROM campaigns WHERE id = $1', [id]);
  res.status(204).end();
});

// POST /api/campaigns/:id/donations  (logged in)
// NOTE: this records a pledge only. Wire in a payment provider (e.g. Stripe
// Checkout + webhook) before taking real money, and update raised_cents from
// the provider's confirmation instead of here.
router.post('/:id/donations', requireUser, async (req, res) => {
  const id = v.id(req.params.id);
  const d = v.donationInput(req.body);
  const donorName = d.anonymous ? 'Anonymous' : req.user.name;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE campaigns SET raised_cents = raised_cents + $2 WHERE id = $1 RETURNING id`,
      [id, d.amountCents]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'campaign not found' });
    }
    const { rows } = await client.query(
      `INSERT INTO donations (campaign_id, user_id, donor_name, amount_cents, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, campaign_id, donor_name, amount_cents, message, created_at`,
      [id, req.user.id, donorName, d.amountCents, d.message]
    );
    await client.query('COMMIT');
    res.status(201).json(toDonation(rows[0]));
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

module.exports = router;
