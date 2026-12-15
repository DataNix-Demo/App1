const express = require('express');
const { pool } = require('../db');
const v = require('../validate');

const router = express.Router();

const CAMPAIGN_COLUMNS =
  'id, title, description, organizer, goal_cents, raised_cents, created_at';

function toCampaign(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    organizer: row.organizer,
    goal: Number(row.goal_cents) / 100,
    raised: Number(row.raised_cents) / 100,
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

// GET /api/campaigns
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns ORDER BY created_at DESC LIMIT 100`
  );
  res.json(rows.map(toCampaign));
});

// POST /api/campaigns
router.post('/', async (req, res) => {
  const c = v.campaignInput(req.body);
  const { rows } = await pool.query(
    `INSERT INTO campaigns (title, description, organizer, goal_cents)
     VALUES ($1, $2, $3, $4) RETURNING ${CAMPAIGN_COLUMNS}`,
    [c.title, c.description, c.organizer, c.goalCents]
  );
  res.status(201).json(toCampaign(rows[0]));
});

// GET /api/campaigns/:id
router.get('/:id', async (req, res) => {
  const id = v.id(req.params.id);
  const { rows } = await pool.query(
    `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns WHERE id = $1`,
    [id]
  );
  if (!rows.length) return res.status(404).json({ error: 'campaign not found' });
  const donations = await pool.query(
    `SELECT id, campaign_id, donor_name, amount_cents, message, created_at
     FROM donations WHERE campaign_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [id]
  );
  res.json({ ...toCampaign(rows[0]), donations: donations.rows.map(toDonation) });
});

// POST /api/campaigns/:id/donations
// NOTE: this records a pledge only. Wire in a payment provider (e.g. Stripe
// Checkout + webhook) before taking real money, and update raised_cents from
// the provider's confirmation instead of here.
router.post('/:id/donations', async (req, res) => {
  const id = v.id(req.params.id);
  const d = v.donationInput(req.body);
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
      `INSERT INTO donations (campaign_id, donor_name, amount_cents, message)
       VALUES ($1, $2, $3, $4)
       RETURNING id, campaign_id, donor_name, amount_cents, message, created_at`,
      [id, d.donorName, d.amountCents, d.message]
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
