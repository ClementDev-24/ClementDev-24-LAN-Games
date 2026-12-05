/* Circuit racing — top-down, real time. This file builds two games from the
 * same rules: Circuit Race (cars) and Bike Race (motorbikes), which differ
 * only in how the machine handles.
 *
 *  - The host picks a circuit when opening the table, or leaves it to chance.
 *  - Machines slide: turn in too fast and you drift wide. Bikes are quicker
 *    off the line and turn sharper, but have less grip.
 *  - Leaving the tarmac slows you to a crawl.
 *  - Nitro (space) gives a burst of speed; the tank refills on its own.
 *  - Machines bump each other. There are no walls.
 *  - Progress is counted along the centre line a little at a time, so cutting
 *    across the infield earns nothing.
 *  - Once the first machine finishes, the rest have 25 seconds to get home.
 */
'use strict';
const C = require('./common');
const { TRACKS, IDS, pick } = require('./tracks');

const W = 1000, H = 640, DT = 0.05;

const VEHICLES = {
  car: { accel: 310, top: 350, brake: 480, steer: 2.7, grip: 7.5, radius: 12, drag: 0.7 },
  bike: { accel: 400, top: 375, brake: 420, steer: 3.4, grip: 4.6, radius: 9, drag: 0.75 }
};
const NITRO = { accel: 380, top: 120, burn: 0.5, refill: 0.085 };   // tank empties in 2s, refills in ~12s

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || Math.floor(n / 10) === 1 ? 0 : n % 10]);

function build(id, name, kind) {
  const V = VEHICLES[kind];

  /** Sanitise what the lobby sent: a known circuit id, or a random one. */
  const options = (raw) => ({ track: raw && TRACKS[raw.track] ? raw.track : pick().id });

  function create(seats, opts) {
    const track = TRACKS[(opts && opts.track) || 'lakeside'], line = track.line, N = line.length;
    const at = (i) => line[((i % N) + N) % N];
    const now = Date.now();
    return {
      game: id, players: C.players(seats), turn: -1, track: track.id,
      cars: seats.map((s, i) => {
        const idx = N - 3 - 3 * Math.floor(i / 2);
        const p = at(idx), q = at(idx + 1), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
        const side = (i % 2 ? 1 : -1) * track.width * 0.22;
        return {
          seat: i, x: p[0] - Math.sin(a) * side, y: p[1] + Math.cos(a) * side, a, vx: 0, vy: 0,
          prog: idx - N, off: false, skid: false, place: null, time: null,
          lapAt: 0, lastLap: null, bestLap: null, boost: 1, burning: false, u: 0, s: 0, b: false
        };
      }),
      phase: 'countdown', until: now + 3500, startAt: 0, finished: 0, log: [], over: false
    };
  }

  function finishRace(state) {
    // anyone still out is ranked by how far round they got
    state.cars.filter((c) => !c.place).sort((a, b) => b.prog - a.prog)
      .forEach((c) => { state.finished += 1; c.place = state.finished; });
    state.cars.forEach((c) => { state.players[c.seat].score = state.cars.length - c.place + 1; });
    state.over = true; state.phase = 'over';
  }

  function drive(state, c, track, now) {
    const line = track.line, N = line.length;
    const fx = Math.cos(c.a), fy = Math.sin(c.a);
    let fwd = c.vx * fx + c.vy * fy;            // speed along the nose
    let lat = -c.vx * fy + c.vy * fx;           // sideways slide

    if (c.place) {                              // over the line: roll to a stop
      fwd *= 0.9; lat *= 0.7;
    } else {
      c.burning = c.b && c.boost > 0.02 && c.u >= 0;
      c.boost = c.burning ? Math.max(0, c.boost - NITRO.burn * DT) : Math.min(1, c.boost + NITRO.refill * DT);

      if (c.u > 0 || c.burning) fwd += (V.accel + (c.burning ? NITRO.accel : 0)) * DT;
      else if (c.u < 0) fwd -= (fwd > 0 ? V.brake : 200) * DT;
      fwd *= 1 - V.drag * DT;
      const top = V.top + (c.burning ? NITRO.top : 0);
      fwd = Math.max(-90, Math.min(fwd, top));
      if (c.off && Math.abs(fwd) > 110) fwd -= Math.sign(fwd) * 750 * DT;

      c.a += c.s * V.steer * DT * Math.max(-1, Math.min(1, fwd / 130));
      lat *= Math.exp(-(c.off ? V.grip * 0.5 : V.grip) * DT);
    }
    c.skid = Math.abs(lat) > 55 && !c.off;

    const nx = Math.cos(c.a), ny = Math.sin(c.a);
    // turning swings the nose, not the momentum: what was forward speed becomes part slide
    const keptF = fwd * (fx * nx + fy * ny) + lat * (-fy * nx + fx * ny);
    const keptL = fwd * (-fx * ny + fy * nx) + lat * (fy * ny + fx * nx);
    c.vx = nx * keptF - ny * keptL;
    c.vy = ny * keptF + nx * keptL;
    c.x = Math.max(8, Math.min(W - 8, c.x + c.vx * DT));
    c.y = Math.max(8, Math.min(H - 8, c.y + c.vy * DT));
    if (c.place) return false;

    let near = Infinity;
    for (let i = 0; i < N; i++) near = Math.min(near, Math.hypot(line[i][0] - c.x, line[i][1] - c.y));
    c.off = near > track.width / 2;

    let bestJ = 0, bestD = Infinity;
    for (let j = -4; j <= 14; j++) {
      const p = line[(((c.prog + j) % N) + N) % N], d = Math.hypot(p[0] - c.x, p[1] - c.y);
      if (d < bestD) { bestD = d; bestJ = j; }
    }
    const before = Math.floor(c.prog / N);
    if (bestD < track.width * 0.75) c.prog += bestJ;

    const lapsDone = Math.floor(c.prog / N);
    if (lapsDone > before && lapsDone >= 1) {
      c.lastLap = now - c.lapAt; c.lapAt = now;
      if (c.bestLap === null || c.lastLap < c.bestLap) c.bestLap = c.lastLap;
    }
    if (c.prog < track.laps * N) return false;

    state.finished += 1;
    c.place = state.finished; c.time = now - state.startAt; c.burning = false;
    C.say(state, `${state.players[c.seat].name} finished ${ordinal(c.place)} in ${(c.time / 1000).toFixed(1)}s.`);
    if (c.place === 1) state.until = now + 25000;
    return true;
  }

  function bump(state) {
    const cars = state.cars, min = 2 * V.radius;
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= min || d === 0) continue;
        const nx = dx / d, ny = dy / d, push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel >= 0) continue;
        const imp = rel * 0.8;
        a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
      }
    }
  }

  function tick(state, now) {
    if (state.over) return null;
    if (state.phase === 'countdown') {
      if (now < state.until) return null;
      state.phase = 'race'; state.startAt = now; state.until = 0;
      state.cars.forEach((c) => { c.lapAt = now; });
      return 'state';
    }
    const track = TRACKS[state.track];
    let big = false;
    state.cars.forEach((c) => { if (drive(state, c, track, now)) big = true; });
    bump(state);

    // five minutes is far more than a race needs; it only stops an abandoned one
    if (state.cars.every((c) => c.place) || (state.until && now >= state.until) ||
        now - state.startAt > 300000) {
      finishRace(state);
      return 'state';
    }
    return big ? 'state' : 'frame';
  }

  function input(state, seat, data) {
    const c = state.cars[seat];
    if (!c || !data) return null;
    const unit = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
    c.u = unit(Number(data.u)); c.s = unit(Number(data.s)); c.b = !!data.b;
    return null;
  }

  const act = () => ({ error: 'Drive with the arrow keys.' });

  const frame = (state) => {
    const track = TRACKS[state.track], N = track.line.length, now = Date.now();
    return {
      phase: state.phase, endsIn: C.left(state, now),
      raceMs: state.startAt ? now - state.startAt : 0,
      cars: state.cars.map((c) => ({
        seat: c.seat, x: Math.round(c.x), y: Math.round(c.y), a: Math.round(c.a * 100) / 100,
        lap: Math.max(1, Math.min(track.laps, Math.floor(c.prog / N) + 1)), prog: c.prog,
        place: c.place, off: c.off, skid: c.skid, burn: c.burning,
        boost: Math.round(c.boost * 100), lapMs: c.place || !state.startAt ? 0 : now - c.lapAt,
        last: c.lastLap, best: c.bestLap, time: c.time
      }))
    };
  };

  const view = (state) => {
    const track = TRACKS[state.track];
    return Object.assign({
      game: id, kind, w: W, h: H, width: track.width, laps: track.laps, turn: -1,
      trackId: track.id, trackName: track.name,
      track: track.line.map((p) => [Math.round(p[0]), Math.round(p[1])]),
      players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
    }, frame(state));
  };

  return {
    id, name, minPlayers: 2, maxPlayers: 6, tickMs: 50,
    options, create, act, input, tick, frame, view, status: C.status
  };
}

module.exports = build('race', 'Circuit Race', 'car');
module.exports.bike = build('bike', 'Bike Race', 'bike');
module.exports.TRACK_IDS = IDS;
