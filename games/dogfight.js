/* Space Dogfight — thrust, turn, shoot. The field wraps at every edge.
 *
 *  - Left and right turn, up thrusts, space fires. There is no brake: you
 *    turn around and thrust the other way, like any proper spaceship.
 *  - One hit destroys a ship. You come back after a few seconds with a shield
 *    that lasts until you fire.
 *  - Drifting rocks will wreck you too, and they take no notice of shields.
 *  - First to seven kills, or the most after three minutes.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const W = 940, H = 620;
const TARGET = 7, LIMIT = 180000;
const SHIP = 13, TURN = 3.4, THRUST = 320, TOP = 390, DRAG = 0.55;
const SHOT_SPEED = 520, SHOT_MS = 1400, RELOAD_MS = 320, SHOT_R = 3;
const DEAD_MS = 2600, SHIELD_MS = 2500;
const ROCKS = 4, ROCK_R = 26;

const wrap = (body) => {
  if (body.x < 0) body.x += W; else if (body.x > W) body.x -= W;
  if (body.y < 0) body.y += H; else if (body.y > H) body.y -= H;
};

function spawn(state, ship, now) {
  // somewhere clear of everyone else
  let best = null, bestGap = -1;
  for (let i = 0; i < 24; i++) {
    const x = P.rand(60, W - 60), y = P.rand(60, H - 60);
    const gap = Math.min(...state.ships.filter((s) => s !== ship && s.alive)
      .map((s) => P.len(s.x - x, s.y - y)).concat([9999]));
    if (gap > bestGap) { bestGap = gap; best = [x, y]; }
  }
  ship.x = best[0]; ship.y = best[1];
  ship.vx = 0; ship.vy = 0;
  ship.a = P.rand(0, Math.PI * 2);
  ship.alive = true;
  ship.shield = now + SHIELD_MS;
  ship.deadUntil = 0;
}

function create(seats) {
  const now = Date.now();
  const state = {
    game: 'dogfight', players: C.players(seats), turn: -1,
    phase: 'countdown', until: now + 3000, endAt: 0,
    ships: [], shots: [], rocks: [], boom: [], log: [], over: false
  };
  state.players.forEach((p) => { p.kills = 0; p.deaths = 0; });
  state.ships = state.players.map((p) => ({
    seat: p.seat, x: 0, y: 0, vx: 0, vy: 0, a: 0, r: SHIP, m: 1,
    alive: true, shield: now + SHIELD_MS, deadUntil: 0, reload: 0,
    in: { u: 0, l: 0, r: 0, fire: 0 }
  }));
  state.ships.forEach((s) => spawn(state, s, now));
  for (let i = 0; i < ROCKS; i++) {
    state.rocks.push({
      x: P.rand(0, W), y: P.rand(0, H), vx: P.rand(-40, 40), vy: P.rand(-40, 40),
      r: ROCK_R, spin: P.rand(-1, 1), a: P.rand(0, 6.3)
    });
  }
  return state;
}

function destroy(state, ship, by, now) {
  ship.alive = false;
  ship.deadUntil = now + DEAD_MS;
  state.boom.push({ x: P.round1(ship.x), y: P.round1(ship.y) });
  const me = state.players[ship.seat];
  me.deaths += 1;
  if (by === null) {
    C.say(state, `${me.name} flew into a rock.`);
  } else if (by === ship.seat) {
    C.say(state, `${me.name} shot themselves down.`);
  } else {
    const killer = state.players[by];
    killer.kills += 1;
    killer.score = killer.kills;
    C.say(state, `${killer.name} shot down ${me.name}.`);
    if (killer.kills >= TARGET) { state.over = true; state.phase = 'over'; }
  }
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.endAt = now + LIMIT;
    state.until = state.endAt;
    return 'state';
  }
  const dt = 0.05;
  let loud = false;
  state.boom = [];

  state.rocks.forEach((rock) => { P.move(rock, dt); rock.a += rock.spin * dt; wrap(rock); });

  state.ships.forEach((ship) => {
    if (!ship.alive) {
      if (now >= ship.deadUntil) { spawn(state, ship, now); loud = true; }
      return;
    }
    ship.a += ((ship.in.r ? 1 : 0) - (ship.in.l ? 1 : 0)) * TURN * dt;
    if (ship.in.u) {
      ship.vx += Math.cos(ship.a) * THRUST * dt;
      ship.vy += Math.sin(ship.a) * THRUST * dt;
    }
    P.friction(ship, DRAG, dt);
    P.cap(ship, TOP);
    P.move(ship, dt);
    wrap(ship);

    if (ship.reload > 0) ship.reload -= dt * 1000;
    if (ship.in.fire && ship.reload <= 0) {
      ship.reload = RELOAD_MS;
      ship.shield = 0;                              // shooting drops the shield
      state.shots.push({
        seat: ship.seat, x: ship.x + Math.cos(ship.a) * (SHIP + 4), y: ship.y + Math.sin(ship.a) * (SHIP + 4),
        vx: ship.vx + Math.cos(ship.a) * SHOT_SPEED, vy: ship.vy + Math.sin(ship.a) * SHOT_SPEED,
        until: now + SHOT_MS, r: SHOT_R
      });
    }
  });

  state.shots = state.shots.filter((shot) => {
    if (now >= shot.until) return false;
    P.move(shot, dt);
    wrap(shot);
    for (const rock of state.rocks) {
      if (P.len(rock.x - shot.x, rock.y - shot.y) < rock.r) return false;
    }
    for (const ship of state.ships) {
      if (!ship.alive || now < ship.shield) continue;
      if (ship.seat === shot.seat && now - (shot.until - SHOT_MS) < 120) continue;  // not your own muzzle
      if (P.len(ship.x - shot.x, ship.y - shot.y) < ship.r + shot.r) {
        destroy(state, ship, shot.seat, now);
        loud = true;
        return false;
      }
    }
    return true;
  });

  state.ships.forEach((ship) => {
    if (!ship.alive) return;
    for (const rock of state.rocks) {
      if (P.len(rock.x - ship.x, rock.y - ship.y) < rock.r + ship.r) {
        destroy(state, ship, null, now);
        loud = true;
        return;
      }
    }
  });

  if (!state.over && now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Time.');
    return 'state';
  }
  return loud || state.over ? 'state' : 'frame';
}

function input(state, seat, data) {
  const ship = state.ships[seat];
  if (!ship || !data) return null;
  ship.in = { u: !!data.u, l: !!data.l, r: !!data.r, fire: !!data.fire };
  return null;
}

const act = () => ({ error: 'Fly with the arrow keys and fire with space.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), boom: state.boom,
  ships: state.ships.map((s) => ({
    seat: s.seat, x: P.round1(s.x), y: P.round1(s.y), a: P.round1(s.a),
    alive: s.alive, thrust: !!s.in.u, shield: s.alive && Date.now() < s.shield
  })),
  shots: state.shots.map((s) => ({ seat: s.seat, x: P.round1(s.x), y: P.round1(s.y) })),
  rocks: state.rocks.map((r) => ({ x: P.round1(r.x), y: P.round1(r.y), r: r.r, a: P.round1(r.a) })),
  kills: state.players.map((p) => p.kills)
});

const view = (state) => Object.assign({
  game: 'dogfight', w: W, h: H, ship: SHIP, target: TARGET, turn: -1,
  players: C.publicPlayers(state, (p) => ({ kills: p.kills, deaths: p.deaths })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'dogfight', name: 'Space Dogfight', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
