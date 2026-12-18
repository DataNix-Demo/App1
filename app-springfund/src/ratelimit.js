// Small fixed-window rate limiter, kept in memory.
// Each replica counts on its own, which is enough to slow down password
// guessing; use a shared store (e.g. Redis) if you need exact global limits.
function rateLimit({ windowMs, max, key = (req) => req.ip }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs);
  timer.unref();

  return (req, res, next) => {
    const now = Date.now();
    const k = key(req);
    let entry = hits.get(k);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(k, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return res.status(429).json({ error: 'too many attempts, try again later' });
    }
    next();
  };
}

module.exports = { rateLimit };
