/* Small in-memory rate limiter for the sign-in routes.
 *
 * Each key (an IP, or an email address) keeps the times of its recent hits.
 * Once a key has `max` hits inside `windowMs`, it has to wait until the oldest
 * one falls out of the window. This is one process with no shared store, which
 * is enough for a single game server.
 */
'use strict';

const buckets = new Map();   // key -> number[] (timestamps, oldest first)

function prune(key, windowMs, now) {
  const hits = buckets.get(key);
  if (!hits) return [];
  while (hits.length && now - hits[0] >= windowMs) hits.shift();
  if (!hits.length) buckets.delete(key);
  return hits;
}

/** Seconds until `key` may try again, or 0 if it is under the limit. */
function blocked(key, max, windowMs) {
  const now = Date.now();
  const hits = prune(key, windowMs, now);
  if (hits.length < max) return 0;
  return Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
}

/** Count one hit against `key`. */
function hit(key, windowMs) {
  const now = Date.now();
  prune(key, windowMs, now);
  const hits = buckets.get(key) || [];
  hits.push(now);
  buckets.set(key, hits);
}

function clear(key) { buckets.delete(key); }

// Forget idle keys now and then so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, hits] of buckets) {
    if (!hits.length || now - hits[hits.length - 1] > 24 * 3600000) buckets.delete(key);
  }
}, 10 * 60000).unref();

/**
 * Express middleware: at most `max` requests per IP per `windowMs` for the
 * routes it is mounted on.
 */
function perIp(name, max, windowMs) {
  return (req, res, next) => {
    const key = name + ':' + (req.ip || 'unknown');
    const wait = blocked(key, max, windowMs);
    if (wait) {
      res.set('Retry-After', String(wait));
      return res.status(429).json({ error: `Too many attempts. Try again in ${fmt(wait)}.` });
    }
    hit(key, windowMs);
    next();
  };
}

const fmt = (s) => (s < 90 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`);

module.exports = { blocked, hit, clear, perIp, fmt, _buckets: buckets };
