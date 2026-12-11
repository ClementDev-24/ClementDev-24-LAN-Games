/* Blob Arena — eat, grow, don't get eaten. Three minutes; heaviest at the bell wins.
 *
 *  - Steer with the mouse (or the arrow keys). Bigger blobs are slower.
 *  - Eat food to grow. Swallow a blob a fifth smaller than you by covering it.
 *  - Space dashes: a burst of speed that costs a tenth of your mass, dropped
 *    behind you for anyone to eat.
 *  - Spiky mines burst big blobs (they lose almost half) but small ones can
 *    hide underneath.
 *  - Eaten? You come back small three seconds later, with a moment of cover.
 *
 * Food sits in numbered slots whose positions come from a shared hash, so a
 * frame only has to say which version of each slot is out (one character).
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const START_MASS = 20, MIN_MASS = 12, EAT_RATIO = 1.2, EAT_KEEP = 0.85;
const DASH_MS = 320, DASH_COOL = 2000, DASH_COST = 0.1, DASH_BOOST = 2.6;
const MINE_R = 34, MINE_MASS = 140, MINE_LOSS = 0.45;
const RESPAWN_MS = 3000, SHIELD_MS = 2500, DECAY = 0.0045, DECAY_FROM = 80;
const ROUND_MS = 180000, COUNT_MS = 3000, CRUMB_MS = 40000, MAX_CRUMBS = 90;
const SLOT_GENS = 36;

const radius = (m) => 5 * Math.sqrt(m);
const topSpeed = (m) => 560 * Math.pow(m, -0.3);

/** The same tiny hash runs on every screen, so slot i, version g lands in the same place everywhere. */
function hash(seed, i, g) {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(g + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
function foodAt(seed, size, i, g) {
  const a = hash(seed, i, g), b = hash(seed ^ 0x5bd1e995, i, g);
  return [20 + (a % 100000) / 100000 * (size - 40), 20 + (b % 100000) / 100000 * (size - 40)];
}

function spotFor(state, avoid) {
  let best = null, bestGap = -Infinity;
  for (let n = 0; n < 24; n++) {
    const x = P.rand(80, state.size - 80), y = P.rand(80, state.size - 80);
    let gap = Infinity;
    state.blobs.forEach((b) => { if (b.alive && b !== avoid) gap = Math.min(gap, P.len(b.x - x, b.y - y) - b.r * 2); });
    state.mines.forEach((m) => { gap = Math.min(gap, P.len(m.x - x, m.y - y) - MINE_R * 2); });
    if (gap > bestGap) { bestGap = gap; best = [x, y]; }
  }
  return best;
}

function spawn(state, b, now) {
  const [x, y] = spotFor(state, b);
  Object.assign(b, {
    x, y, vx: 0, vy: 0, m: START_MASS, r: radius(START_MASS), alive: true,
    dashUntil: 0, dashCool: 0, shieldUntil: now + SHIELD_MS, respawnAt: 0
  });
}

function create(seats) {
  const n = seats.length;
  const size = 1800 + 150 * n;
  const state = {
    game: 'blobs', players: C.players(seats), turn: -1, size, seed: (Math.random() * 2 ** 31) >>> 0,
    slots: 220 + 30 * n, gens: [], food: [], crumbs: [], mines: [], blobs: [],
    phase: 'countdown', until: Date.now() + COUNT_MS, dirty: { food: true, crumbs: true, mines: true },
    log: [], over: false
  };
  for (let i = 0; i < state.slots; i++) {
    state.gens.push(Math.floor(Math.random() * SLOT_GENS));
    state.food.push(foodAt(state.seed, size, i, state.gens[i]));
  }
  const mines = 4 + Math.ceil(n / 2);
  for (let i = 0; i < mines; i++) state.mines.push({ x: P.rand(150, size - 150), y: P.rand(150, size - 150) });
  const now = Date.now();
  state.players.forEach((p) => { p.eats = 0; p.best = START_MASS; });
  state.blobs = state.players.map((p) => ({ seat: p.seat, in: { ax: 0, ay: 0, fire: false }, alive: false }));
  state.blobs.forEach((b) => spawn(state, b, now));
  return state;
}

function respawnFood(state, i) {
  state.gens[i] = (state.gens[i] + 1) % SLOT_GENS;
  state.food[i] = foodAt(state.seed, state.size, i, state.gens[i]);
  state.dirty.food = true;
}

function drop(state, x, y, m, now) {
  state.crumbs.push({ x: P.clamp(x, 10, state.size - 10), y: P.clamp(y, 10, state.size - 10), m, until: now + CRUMB_MS });
  if (state.crumbs.length > MAX_CRUMBS) state.crumbs.shift();
  state.dirty.crumbs = true;
}

function setMass(state, b, m) {
  b.m = Math.max(MIN_MASS, m);
  b.r = radius(b.m);
  const p = state.players[b.seat];
  p.best = Math.max(p.best, Math.round(b.m));
}

function step(state, now, dt) {
  const live = state.blobs.filter((b) => b.alive);
  live.forEach((b) => {
    const k = Math.min(1, P.len(b.in.ax, b.in.ay));
    const dx = k ? b.in.ax / P.len(b.in.ax, b.in.ay) : 0, dy = k ? b.in.ay / P.len(b.in.ax, b.in.ay) : 0;
    const top = topSpeed(b.m);
    if (b.in.fire && now >= b.dashCool && b.m >= START_MASS * 1.5 && k > 0.1) {
      const cost = b.m * DASH_COST;
      setMass(state, b, b.m - cost);
      b.dashUntil = now + DASH_MS;
      b.dashCool = now + DASH_COOL;
      b.vx = dx * top * DASH_BOOST; b.vy = dy * top * DASH_BOOST;
      drop(state, b.x - dx * b.r * 1.3, b.y - dy * b.r * 1.3, cost / 2, now);
      drop(state, b.x - dx * b.r * 1.3 + dy * b.r * 0.6, b.y - dy * b.r * 1.3 - dx * b.r * 0.6, cost / 2, now);
      b.in.fire = false;
    }
    if (now >= b.dashUntil) {
      const ease = Math.min(1, 7 * dt);
      b.vx += (dx * top * k - b.vx) * ease;
      b.vy += (dy * top * k - b.vy) * ease;
    }
    b.x = P.clamp(b.x + b.vx * dt, b.r * 0.85, state.size - b.r * 0.85);   // a little squash against the wall, never the face
    b.y = P.clamp(b.y + b.vy * dt, b.r * 0.85, state.size - b.r * 0.85);
    if (b.m > DECAY_FROM) setMass(state, b, b.m - b.m * DECAY * dt);
  });

  // food and crumbs
  live.forEach((b) => {
    const reach = b.r;
    for (let i = 0; i < state.slots; i++) {
      const f = state.food[i];
      if (Math.abs(f[0] - b.x) < reach && Math.abs(f[1] - b.y) < reach && P.len(f[0] - b.x, f[1] - b.y) < reach) {
        setMass(state, b, b.m + 1);
        respawnFood(state, i);
      }
    }
    for (let i = state.crumbs.length - 1; i >= 0; i--) {
      const f = state.crumbs[i];
      if (P.len(f.x - b.x, f.y - b.y) < reach) {
        setMass(state, b, b.m + f.m);
        state.crumbs.splice(i, 1);
        state.dirty.crumbs = true;
      }
    }
  });
  if (state.crumbs.length && state.crumbs[0].until < now) {
    state.crumbs = state.crumbs.filter((f) => f.until >= now);
    state.dirty.crumbs = true;
  }

  // mines burst big blobs
  live.forEach((b) => {
    if (b.m < MINE_MASS || now < b.shieldUntil) return;
    state.mines.forEach((mine) => {
      if (P.len(mine.x - b.x, mine.y - b.y) >= b.r) return;
      const lost = b.m * MINE_LOSS;
      setMass(state, b, b.m - lost);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        drop(state, b.x + Math.cos(a) * (b.r + 30), b.y + Math.sin(a) * (b.r + 30), lost / 6, now);
      }
      const [x, y] = spotFor(state, null);
      mine.x = x; mine.y = y;
      state.dirty.mines = true;
      C.say(state, `${state.players[b.seat].name} hits a mine and bursts.`);
    });
  });

  // the big eat the small
  let changed = false;
  live.forEach((a) => live.forEach((b) => {
    if (a === b || !a.alive || !b.alive || now < b.shieldUntil || now < a.shieldUntil) return;
    if (a.m < b.m * EAT_RATIO) return;
    if (P.len(a.x - b.x, a.y - b.y) > a.r - b.r * 0.35) return;
    setMass(state, a, a.m + b.m * EAT_KEEP);
    b.alive = false;
    b.respawnAt = now + RESPAWN_MS;
    state.players[a.seat].eats += 1;
    C.say(state, `${state.players[a.seat].name} swallows ${state.players[b.seat].name}.`);
    changed = true;
  }));

  state.blobs.forEach((b) => { if (!b.alive && b.respawnAt && now >= b.respawnAt) { spawn(state, b, now); changed = true; } });
  state.players.forEach((p) => { const b = state.blobs[p.seat]; p.score = b.alive ? Math.round(b.m) : 0; });
  return changed;
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.until = now + ROUND_MS;
    return 'state';
  }
  const changed = step(state, now, 0.05);
  if (now >= state.until) {
    state.over = true; state.phase = 'over'; state.until = 0;
    const top = [...state.players].sort((a, b) => b.score - a.score)[0];
    C.say(state, `Time! ${top.name} is the heaviest at ${top.score}.`);
    return 'state';
  }
  return changed ? 'state' : 'frame';
}

function input(state, seat, data) {
  const b = state.blobs[seat];
  if (!b || !data) return null;
  const ax = Number(data.ax), ay = Number(data.ay);
  b.in.ax = Number.isFinite(ax) ? P.clamp(ax, -1, 1) : 0;
  b.in.ay = Number.isFinite(ay) ? P.clamp(ay, -1, 1) : 0;
  if (data.fire) b.in.fire = true;          // a press is kept until the next step uses it
  return null;
}

const act = () => ({ error: 'Steer with the mouse or the arrow keys; space dashes.' });

const blobList = (state, now) => state.blobs.map((b) => [
  b.seat, Math.round(b.x), Math.round(b.y), Math.round(b.m * 10) / 10, b.alive ? 1 : 0,
  now < (b.dashUntil || 0) ? 1 : 0, b.alive && now < (b.shieldUntil || 0) ? 1 : 0,
  b.alive ? 0 : Math.max(0, (b.respawnAt || 0) - now)
]);
const foodText = (state) => state.gens.map((g) => g.toString(36)).join('');
const crumbList = (state) => state.crumbs.reduce((out, f) => { out.push(Math.round(f.x), Math.round(f.y), Math.round(f.m * 10) / 10); return out; }, []);
const mineList = (state) => state.mines.reduce((out, m) => { out.push(Math.round(m.x), Math.round(m.y)); return out; }, []);

/** Only the parts that changed since the last frame, beyond the blobs themselves. */
function frame(state) {
  const now = Date.now();
  const out = { phase: state.phase, endsIn: C.left(state, now), blobs: blobList(state, now) };
  if (state.dirty.food) out.food = foodText(state);
  if (state.dirty.crumbs) out.crumbs = crumbList(state);
  if (state.dirty.mines) out.mines = mineList(state);
  state.dirty = { food: false, crumbs: false, mines: false };
  return out;
}

const view = (state) => {
  const now = Date.now();
  return {
    game: 'blobs', turn: -1, size: state.size, seed: state.seed, slots: state.slots, gens: SLOT_GENS,
    mineR: MINE_R, mineMass: MINE_MASS, eatRatio: EAT_RATIO, phase: state.phase, endsIn: C.left(state, now),
    blobs: blobList(state, now), food: foodText(state), crumbs: crumbList(state), mines: mineList(state),
    players: C.publicPlayers(state, (p) => ({ eats: p.eats, best: p.best })),
    log: state.log.slice(-12), over: state.over
  };
};

module.exports = {
  id: 'blobs', name: 'Blob Arena', minPlayers: 2, maxPlayers: 8,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status,
  hash, foodAt, radius, topSpeed
};
