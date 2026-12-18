// Security headers for every response. Kept dependency-free; the page has no
// inline scripts, so the CSP only allows scripts served from this origin.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Only sent over HTTPS (the ingress sets X-Forwarded-Proto), so sandbox over
  // plain HTTP is unaffected.
  if (req.get('x-forwarded-proto') === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api') || req.path === '/health' || req.path === '/ready') {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

// CSRF protection for the cookie session, on top of SameSite=Lax:
// a request that changes data must come from this site (Origin matches the
// Host), and if it has a body, the body must be JSON, which a plain HTML form
// on another site cannot send.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      host = null;
    }
    if (host !== req.get('host')) return res.status(403).json({ error: 'cross-site request blocked' });
  }
  const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding');
  if (hasBody && !req.is('application/json')) {
    return res.status(415).json({ error: 'send JSON' });
  }
  next();
}

module.exports = { securityHeaders, sameOrigin, CSP };
