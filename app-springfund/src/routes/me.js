const express = require('express');
const { pool } = require('../db');
const { requireUser } = require('../auth');

const router = express.Router();

// GET /api/me/dashboard -> the user's campaigns and pledges
router.get('/dashboard', requireUser, async (req, res) => {
  const campaigns = await pool.query(
    `SELECT c.id, c.title, c.category, c.goal_cents, c.raised_cents, c.created_at,
            (SELECT count(*) FROM donations d WHERE d.campaign_id = c.id) AS donor_count
     FROM campaigns c WHERE c.owner_id = $1 ORDER BY c.created_at DESC`,
    [req.user.id]
  );
  const donations = await pool.query(
    `SELECT d.id, d.campaign_id, c.title AS campaign_title, d.amount_cents, d.message, d.created_at
     FROM donations d JOIN campaigns c ON c.id = d.campaign_id
     WHERE d.user_id = $1 ORDER BY d.created_at DESC LIMIT 100`,
    [req.user.id]
  );
  res.json({
    user: { id: req.user.id, name: req.user.name, email: req.user.email },
    campaigns: campaigns.rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      goal: Number(r.goal_cents) / 100,
      raised: Number(r.raised_cents) / 100,
      donorCount: Number(r.donor_count),
      createdAt: r.created_at,
    })),
    donations: donations.rows.map((r) => ({
      id: r.id,
      campaignId: r.campaign_id,
      campaignTitle: r.campaign_title,
      amount: Number(r.amount_cents) / 100,
      message: r.message,
      createdAt: r.created_at,
    })),
  });
});

module.exports = router;
