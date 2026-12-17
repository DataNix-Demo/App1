const path = require('path');
const express = require('express');
const { pool, migrate } = require('./db');
const { securityHeaders } = require('./security');
const campaigns = require('./routes/campaigns');

const app = express();
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '5m' }));

// Liveness: the process is up. Readiness: it can reach the database.
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'not ready' });
  }
});

app.use('/api/campaigns', campaigns);
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

// Express 5 forwards rejected promises from async handlers here.
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'internal error' : err.message });
});

const port = Number(process.env.PORT || 8080);

migrate()
  .then(() => {
    const server = app.listen(port, () => console.log(`springfund listening on :${port}`));
    const shutdown = () => {
      console.log('shutting down');
      server.close(() => pool.end().finally(() => process.exit(0)));
      setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  })
  .catch((err) => {
    console.error('startup migration failed', err);
    process.exit(1);
  });
