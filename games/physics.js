/* Circles in a box: the bit shared by air hockey, car football, sumo push,
 * paddle battle and the space dogfight.
 *
 * Everything is a disc with a position, a velocity, a radius and a mass.
 * Collisions are elastic and resolved pairwise, which is plenty for an arena
 * of six players and a ball — and it keeps the whole simulation a pure
 * function of the state, so the server stays the only authority. */
'use strict';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len = (x, y) => Math.sqrt(x * x + y * y);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Shorten a vector to at most `max`, keeping its direction. */
function cap(body, max) {
  const s = len(body.vx, body.vy);
  if (s > max) { body.vx = body.vx / s * max; body.vy = body.vy / s * max; }
  return body;
}

function move(body, dt) {
  body.x += body.vx * dt;
  body.y += body.vy * dt;
}

/** Slow a body down over time. `per` is the fraction kept each second. */
function friction(body, per, dt) {
  const k = Math.pow(per, dt);
  body.vx *= k; body.vy *= k;
}

/** Bounce off the four sides of a w by h box. Returns the walls touched. */
function walls(body, w, h, bounce = 0.9) {
  const r = body.r, hit = [];
  if (body.x < r) { body.x = r; body.vx = Math.abs(body.vx) * bounce; hit.push('l'); }
  if (body.x > w - r) { body.x = w - r; body.vx = -Math.abs(body.vx) * bounce; hit.push('r'); }
  if (body.y < r) { body.y = r; body.vy = Math.abs(body.vy) * bounce; hit.push('t'); }
  if (body.y > h - r) { body.y = h - r; body.vy = -Math.abs(body.vy) * bounce; hit.push('b'); }
  return hit;
}

/** Keep a body inside a circular ring. Returns true if it was pushed back. */
function ring(body, cx, cy, radius, bounce = 0.6) {
  const dx = body.x - cx, dy = body.y - cy, d = len(dx, dy);
  const max = radius - body.r;
  if (d <= max || d === 0) return false;
  const nx = dx / d, ny = dy / d;
  body.x = cx + nx * max; body.y = cy + ny * max;
  const into = body.vx * nx + body.vy * ny;
  body.vx -= (1 + bounce) * into * nx;
  body.vy -= (1 + bounce) * into * ny;
  return true;
}

/** Elastic collision between two discs. Returns the impact speed, or 0. */
function hit(a, b, bounce = 0.95) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = len(dx, dy), min = a.r + b.r;
  if (d >= min || d === 0) return 0;
  const nx = dx / d, ny = dy / d;
  const ma = a.m || 1, mb = b.m || 1, total = ma + mb;

  // separate them first, heavier bodies giving less ground
  const push = min - d;
  a.x -= nx * push * (mb / total); a.y -= ny * push * (mb / total);
  b.x += nx * push * (ma / total); b.y += ny * push * (ma / total);

  const into = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (into > 0) return 0;                      // already moving apart
  const j = -(1 + bounce) * into / (1 / ma + 1 / mb);
  a.vx -= j / ma * nx; a.vy -= j / ma * ny;
  b.vx += j / mb * nx; b.vy += j / mb * ny;
  return Math.abs(into);
}

/** Every pair once. `onHit(a, b, speed)` is called for each real collision. */
function collide(bodies, bounce, onHit) {
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const speed = hit(bodies[i], bodies[j], bounce);
      if (speed && onHit) onHit(bodies[i], bodies[j], speed);
    }
  }
}

/** Positions on a circle, so players start evenly spread around an arena. */
function around(n, cx, cy, radius, offset = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = offset + i / n * Math.PI * 2;
    out.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, a + Math.PI]);
  }
  return out;
}

const round1 = (v) => Math.round(v * 10) / 10;

module.exports = { clamp, len, rand, pick, cap, move, friction, walls, ring, hit, collide, around, round1 };
