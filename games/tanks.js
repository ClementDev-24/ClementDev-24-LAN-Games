/* Tank battle — a top-down arena shooter.
 *
 *  - Three hits destroys a tank; it comes back after a short wait.
 *  - Shells bounce off a wall once. A shell can only hurt its own tank after
 *    it has bounced.
 *  - First to five kills wins, or the most kills when four minutes run out.
 */
'use strict';
const C = require('./common');

const W = 960, H = 600, R = 16, BR = 4;
const TARGET = 5, LIMIT = 240000;
const SPEED = 150, TURN = 2.8, SHELL = 420, RELOAD = 550, DT = 0.05;
const WALLS = [
  [200, 140, 40, 160], [720, 300, 40, 160], [400, 80, 160, 36], [400, 484, 160, 36],
  [440, 250, 80, 100], [140, 420, 140, 36], [680, 144, 140, 36]
];
const SPAWNS = [[80, 80, 0.6], [880, 520, 3.7], [880, 80, 2.5], [80, 520, -0.6], [480, 40, 1.57], [480, 560, -1.57]];

function blocked(x, y, r) {
  if (x < r || y < r || x > W - r || y > H - r) return true;
  return WALLS.some(([wx, wy, ww, wh]) => {
    const cx = Math.max(wx, Math.min(x, wx + ww));
    const cy = Math.max(wy, Math.min(y, wy + wh));
    return (x - cx) * (x - cx) + (y - cy) * (y - cy) < r * r;
  });
}

function spawn(state, tank, now) {
  // come back as far from everyone else as possible
  let best = SPAWNS[tank.seat], bestD = -1;
  SPAWNS.forEach((sp) => {
    let d = Infinity;
    state.tanks.forEach((o) => {
      if (o !== tank && o.alive) d = Math.min(d, Math.hypot(o.x - sp[0], o.y - sp[1]));
    });
    if (d > bestD) { bestD = d; best = sp; }
  });
  Object.assign(tank, { x: best[0], y: best[1], a: best[2], hp: 3, alive: true, shield: now + 1500 });
}

function create(seats) {
  const now = Date.now();
  const state = {
    game: 'tanks', players: C.players(seats), turn: -1,
    tanks: seats.map((s, i) => ({
      seat: i, x: SPAWNS[i][0], y: SPAWNS[i][1], a: SPAWNS[i][2], hp: 3, alive: true,
      shield: 0, reload: 0, back: 0, f: 0, t: 0, fire: false
    })),
    shells: [], phase: 'countdown', until: now + 3000, endAt: 0, log: [], over: false
  };
  return state;
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play'; state.endAt = now + LIMIT; state.until = state.endAt;
    return 'state';
  }
  let big = false;

  state.tanks.forEach((t) => {
    if (!t.alive) {
      if (now >= t.back) spawn(state, t, now);
      return;
    }
    t.a += t.t * TURN * DT;
    const nx = t.x + Math.cos(t.a) * t.f * SPEED * DT;
    const ny = t.y + Math.sin(t.a) * t.f * SPEED * DT;
    if (!blocked(nx, t.y, R)) t.x = nx;
    if (!blocked(t.x, ny, R)) t.y = ny;

    if (t.fire && now >= t.reload &&
        state.shells.filter((s) => s.owner === t.seat).length < 4) {
      t.reload = now + RELOAD;
      state.shells.push({
        x: t.x + Math.cos(t.a) * (R + 6), y: t.y + Math.sin(t.a) * (R + 6),
        vx: Math.cos(t.a) * SHELL, vy: Math.sin(t.a) * SHELL,
        owner: t.seat, bounced: 0, die: now + 2200
      });
    }
  });

  state.shells = state.shells.filter((s) => {
    if (now >= s.die) return false;
    for (let sub = 0; sub < 2; sub++) {
      const h = DT / 2;
      s.x += s.vx * h;
      if (blocked(s.x, s.y, BR)) { s.x -= s.vx * h; s.vx = -s.vx; s.bounced += 1; }
      s.y += s.vy * h;
      if (blocked(s.x, s.y, BR)) { s.y -= s.vy * h; s.vy = -s.vy; s.bounced += 1; }
      if (s.bounced > 1) return false;

      const hit = state.tanks.find((t) => t.alive && (t.seat !== s.owner || s.bounced) &&
        Math.hypot(t.x - s.x, t.y - s.y) < R + BR);
      if (!hit) continue;
      if (now < hit.shield) return false;
      hit.hp -= 1;
      if (hit.hp <= 0) {
        hit.alive = false; hit.back = now + 2500;
        const victim = state.players[hit.seat], killer = state.players[s.owner];
        if (hit.seat === s.owner) {
          C.say(state, `${victim.name} was caught by a rebound.`);
        } else {
          killer.score += 1;
          C.say(state, `${killer.name} destroyed ${victim.name}.`);
        }
        big = true;
      }
      return false;
    }
    return true;
  });

  if (state.players.some((p) => p.score >= TARGET) || now >= state.endAt) {
    state.over = true; state.phase = 'over';
    return 'state';
  }
  return big ? 'state' : 'frame';
}

function input(state, seat, data) {
  const t = state.tanks[seat];
  if (!t || !data) return null;
  const unit = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  t.f = unit(Number(data.f)); t.t = unit(Number(data.t)); t.fire = !!data.fire;
  return null;
}

const act = () => ({ error: 'Drive with W A S D and fire with space.' });

const frame = (state) => {
  const now = Date.now();
  return {
    phase: state.phase, endsIn: C.left(state, now),
    tanks: state.tanks.map((t) => ({
      seat: t.seat, x: Math.round(t.x), y: Math.round(t.y), a: Math.round(t.a * 100) / 100,
      hp: t.hp, alive: t.alive, shield: now < t.shield
    })),
    shells: state.shells.map((s) => [Math.round(s.x), Math.round(s.y)])
  };
};

const view = (state) => Object.assign({
  game: 'tanks', w: W, h: H, r: R, walls: WALLS, target: TARGET, turn: -1,
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'tanks', name: 'Tank Battle', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
