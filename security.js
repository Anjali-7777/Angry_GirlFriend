const crypto = require('node:crypto');

const buckets = new Map();
function clientKey(req) { return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown'; }
function rateLimit(req, limit = 120, windowMs = 60000) {
  if (process.env.LOVELEDGER_TEST === '1') return true;
  const key = `${clientKey(req)}:${Math.floor(Date.now() / windowMs)}`;
  const count = (buckets.get(key) || 0) + 1; buckets.set(key, count);
  if (buckets.size > 5000) for (const [name] of buckets) if (!name.endsWith(String(Math.floor(Date.now() / windowMs)))) buckets.delete(name);
  return count <= limit;
}
function securityHeaders() { return { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' }; }
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const expected = process.env.TRUSTED_ORIGIN || `http://${req.headers.host}`;
  return origin === expected;
}
function resetToken() { return crypto.randomBytes(32).toString('base64url'); }
module.exports = { rateLimit, securityHeaders, sameOrigin, resetToken };
