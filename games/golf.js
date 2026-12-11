/* Mini Golf — six holes, everyone putting at once, fewest strokes wins.
 *
 *  - All players play the same hole at the same time. Balls pass through each
 *    other, so nobody waits for a turn.
 *  - Water sends you back to where you played from, with a penalty stroke.
 *    Sand slows the ball hard. Slopes bend its path. Bumpers kick it back.
 *  - Seven strokes and you pick up: that hole scores 8. When the hole's clock
 *    runs out, anyone still out takes two more strokes (8 at most).
 *
 * The server plays out every shot and sends the path, like Pocket Pool, so
 * every screen shows the same roll.
 */
'use strict';
const C = require('./common');

const W = 800, H = 500, R = 7, CUP = 11;
const STEP = 1 / 240, MAX_SPEED = 900, ROLL = 150, DRAG = 0.42, SAND = 5.5;
const SINK_SPEED = 430, CUP_PULL = 2300, WALL_BOUNCE = 0.78, BUMPER_BOUNCE = 1.12;
const FPS = 30, MAX_SIM_S = 16;
const MAX_STROKES = 7, PICK_UP = 8, HOLE_MS = 90000, BREAK_MS = 6000, COUNT_MS = 2500;

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** The course. Polygons are lists of [x, y]; `walls` are solid blocks inside it. */
const HOLES = [
  {
    name: 'First Tee', par: 2, tee: [110, 250], cup: [688, 250],
    course: [[50, 130], [690, 130], [750, 190], [750, 310], [690, 370], [50, 370]],
    bumpers: [[400, 250, 24], [560, 178, 12], [560, 322, 12]]
  },
  {
    name: 'Dogleg', par: 3, tee: [190, 118], cup: [688, 398],
    course: [[50, 60], [330, 60], [330, 330], [750, 330], [750, 460], [50, 460]],
    sand: [[[56, 352], [176, 352], [176, 454], [56, 454]]],
    bumpers: [[330, 330, 14]]
  },
  {
    name: 'The Moat', par: 3, tee: [128, 382], cup: [664, 118],
    course: rect(60, 60, 740, 440),
    water: [rect(330, 60, 470, 214), rect(330, 286, 470, 440)],
    bumpers: [[560, 250, 18]]
  },
  {
    name: 'Sand Bowl', par: 3, tee: [110, 250], cup: [600, 250],
    course: [[120, 50], [680, 50], [760, 130], [760, 370], [680, 450], [120, 450], [40, 370], [40, 130]],
    sand: [[[470, 168], [512, 150], [522, 350], [470, 332]], [[640, 120], [700, 150], [700, 350], [640, 380], [676, 250]]],
    slopes: [{ box: [200, 50, 420, 450], ax: 0, ay: 85 }]
  },
  {
    name: 'Pinball', par: 3, tee: [110, 250], cup: [684, 250],
    course: rect(60, 70, 740, 430),
    bumpers: [[250, 165, 22], [250, 335, 22], [400, 250, 28], [550, 160, 22], [550, 340, 22], [400, 112, 16], [400, 388, 16], [610, 250, 12]]
  },
  {
    name: 'Switchback', par: 4, tee: [160, 110], cup: [650, 392],
    course: rect(50, 50, 750, 450),
    walls: [rect(280, 50, 300, 330), rect(500, 170, 520, 450)],
    slopes: [{ box: [300, 50, 500, 450], ax: 0, ay: -70 }],
    water: [rect(600, 220, 700, 300)],
    bumpers: [[400, 250, 14]]
  }
];

// ------------------------------------------------------------ geometry
function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function edges(poly) {
  return poly.map((p, i) => [p[0], p[1], poly[(i + 1) % poly.length][0], poly[(i + 1) % poly.length][1]]);
}
/** Every wall the ball can touch, as segments. */
function segmentsOf(hole) {
  if (!hole._segs) {
    hole._segs = edges(hole.course).concat(...(hole.walls || []).map(edges));
  }
  return hole._segs;
}

/** Push the ball out of a segment and bounce it. Returns true on contact. */
function bounceOff(b, s) {
  const [x0, y0, x1, y1] = s;
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((b.x - x0) * dx + (b.y - y0) * dy) / l2)) : 0;
  const qx = x0 + dx * t, qy = y0 + dy * t;
  const ex = b.x - qx, ey = b.y - qy, d = Math.hypot(ex, ey);
  if (d >= R || d === 0) return false;
  const nx = ex / d, ny = ey / d;
  b.x = qx + nx * R; b.y = qy + ny * R;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) { b.vx -= (1 + WALL_BOUNCE) * vn * nx; b.vy -= (1 + WALL_BOUNCE) * vn * ny; }
  return vn < -40;
}

/**
 * Play one shot to the end. Returns the path at FPS frames a second and the
 * moments worth a sound or a splash.
 */
function simulate(hole, from, angle, power) {
  const b = { x: from[0], y: from[1], vx: Math.cos(angle) * power * MAX_SPEED, vy: Math.sin(angle) * power * MAX_SPEED };
  const frames = [[Math.round(b.x), Math.round(b.y)]], events = [];
  const segs = segmentsOf(hole), per = Math.round(1 / STEP / FPS);
  let result = 'rest', lastSafe = [b.x, b.y], inSand = false;
  const note = (type) => { const f = frames.length; if (!events.some((e) => e.f === f && e.type === type)) events.push({ type, f }); };

  for (let n = 1; n <= MAX_SIM_S / STEP; n++) {
    const sand = (hole.sand || []).some((p) => inside(p, b.x, b.y));
    if (sand && !inSand) note('sand');
    inSand = sand;
    (hole.slopes || []).forEach((s) => {
      const [x0, y0, x1, y1] = s.box;
      if (b.x >= x0 && b.x <= x1 && b.y >= y0 && b.y <= y1) { b.vx += s.ax * STEP; b.vy += s.ay * STEP; }
    });
    let sp = Math.hypot(b.vx, b.vy);
    const slow = (ROLL + DRAG * sp) * (sand ? SAND : 1) * STEP;
    const k = sp > 0 ? Math.max(0, sp - slow) / sp : 0;
    b.vx *= k; b.vy *= k;
    b.x += b.vx * STEP; b.y += b.vy * STEP;

    segs.forEach((s) => { if (bounceOff(b, s)) note('wall'); });
    (hole.bumpers || []).forEach(([cx, cy, cr]) => {
      const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
      if (d >= cr + R || d === 0) return;
      const nx = dx / d, ny = dy / d;
      b.x = cx + nx * (cr + R); b.y = cy + ny * (cr + R);
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= (1 + BUMPER_BOUNCE) * vn * nx; b.vy -= (1 + BUMPER_BOUNCE) * vn * ny;
        const s2 = Math.hypot(b.vx, b.vy);
        if (s2 > MAX_SPEED) { b.vx *= MAX_SPEED / s2; b.vy *= MAX_SPEED / s2; }
        note('bump');
      }
    });

    // tunnelled out of the course somehow: put it back where it last was safe
    if (!inside(hole.course, b.x, b.y)) { b.x = lastSafe[0]; b.y = lastSafe[1]; b.vx *= -0.5; b.vy *= -0.5; }
    else lastSafe = [b.x, b.y];

    if ((hole.water || []).some((p) => inside(p, b.x, b.y))) {
      result = 'water';
      frames.push([Math.round(b.x), Math.round(b.y)]);
      note('splash');
      break;
    }

    const cx = hole.cup[0] - b.x, cy = hole.cup[1] - b.y, cd = Math.hypot(cx, cy);
    sp = Math.hypot(b.vx, b.vy);
    if (cd < CUP) {
      if (sp < SINK_SPEED) {
        result = 'holed';
        frames.push([Math.round(b.x), Math.round(b.y)]);
        frames.push(hole.cup.slice());
        note('cup');
        break;
      }
      b.vx += cx / (cd || 1) * CUP_PULL * STEP; b.vy += cy / (cd || 1) * CUP_PULL * STEP;
    }

    if (n % per === 0) frames.push([Math.round(b.x), Math.round(b.y)]);
    if (sp < 5) { b.vx = b.vy = 0; break; }
  }
  const last = frames[frames.length - 1];
  if (last[0] !== Math.round(b.x) || last[1] !== Math.round(b.y)) {
    if (result !== 'holed') frames.push([Math.round(b.x), Math.round(b.y)]);
  }
  return { frames, events, result, x: b.x, y: b.y };
}

// ------------------------------------------------------------ the round
function startHole(state, now) {
  const hole = HOLES[state.hole];
  state.balls = state.players.map((p) => ({
    seat: p.seat, x: hole.tee[0], y: hole.tee[1], strokes: 0, done: false, holed: false,
    shot: null, busyUntil: 0
  }));
  state.phase = 'countdown';
  state.until = now + COUNT_MS;
  C.say(state, `Hole ${state.hole + 1}: ${hole.name}, par ${hole.par}.`);
}

function create(seats) {
  const state = {
    game: 'golf', players: C.players(seats), turn: -1, hole: 0, balls: [], shots: 0,
    phase: 'countdown', until: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.cards = []; p.score = 0; });
  startHole(state, Date.now());
  return state;
}

function finishHole(state, now) {
  const hole = HOLES[state.hole];
  state.balls.forEach((b) => {
    if (b.done) return;
    b.strokes = Math.min(PICK_UP, b.strokes + 2);
    b.done = true;
    C.say(state, `${state.players[b.seat].name} runs out of time: ${b.strokes} on this hole.`);
  });
  state.balls.forEach((b) => {
    const p = state.players[b.seat];
    p.cards[state.hole] = b.strokes;
    p.score = p.cards.reduce((a, n) => a + n, 0);
  });
  const best = Math.min(...state.balls.map((b) => b.strokes));
  const who = state.balls.filter((b) => b.strokes === best).map((b) => state.players[b.seat].name);
  C.say(state, `${who.join(' and ')} ${who.length > 1 ? 'share' : 'takes'} the hole with ${best} (par ${hole.par}).`);
  if (state.hole >= HOLES.length - 1) {
    state.over = true; state.phase = 'over'; state.until = 0;
    return 'state';
  }
  state.phase = 'holeEnd';
  state.until = now + BREAK_MS;
  return 'state';
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.until = now + HOLE_MS;
    return 'state';
  }
  if (state.phase === 'holeEnd') {
    if (now < state.until) return null;
    state.hole += 1;
    startHole(state, now);
    return 'state';
  }
  const rolling = state.balls.some((b) => now < b.busyUntil);
  if (state.balls.every((b) => b.done) && !rolling) return finishHole(state, now);
  if (now >= state.until && !rolling) return finishHole(state, now);
  return null;
}

const SCORE_NAMES = { [-3]: 'an albatross', [-2]: 'an eagle', [-1]: 'a birdie', 0: 'par', 1: 'a bogey', 2: 'a double bogey' };
const scoreName = (strokes, par) => (strokes === 1 ? 'a hole in one' : SCORE_NAMES[strokes - par] || `${strokes}`);

/** Actions: { type: 'shoot', angle (radians), power (0..1) } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (!action || action.type !== 'shoot') return { error: 'Unknown action.' };
  if (state.phase !== 'play') return { error: 'Wait for the hole to start.' };
  const b = state.balls[seat];
  if (!b) return { error: 'You are watching this one.' };
  if (b.done) return { error: 'You have finished this hole.' };
  const now = Date.now();
  if (now < b.busyUntil) return { error: 'Your ball is still rolling.' };
  const angle = Number(action.angle), power = Math.max(0.03, Math.min(1, Number(action.power)));
  if (!Number.isFinite(angle) || !Number.isFinite(power)) return { error: 'Aim first.' };

  const hole = HOLES[state.hole], me = state.players[seat];
  const from = [b.x, b.y];
  const shot = simulate(hole, from, angle, power);
  state.shots += 1;
  b.strokes += 1;
  b.shot = { n: state.shots, from: [Math.round(from[0]), Math.round(from[1])], frames: shot.frames, events: shot.events, result: shot.result };
  b.busyUntil = now + shot.frames.length * 1000 / FPS + 250;

  if (shot.result === 'water') {
    b.strokes += 1;
    C.say(state, `${me.name} finds the water — penalty stroke.`);
  } else {
    b.x = shot.x; b.y = shot.y;
  }
  if (shot.result === 'holed') {
    b.x = hole.cup[0]; b.y = hole.cup[1];
    b.done = true; b.holed = true;
    C.say(state, `${me.name} holes out in ${b.strokes} — ${scoreName(b.strokes, hole.par)}.`);
  } else if (b.strokes >= MAX_STROKES) {
    b.done = true;
    b.strokes = PICK_UP;
    C.say(state, `${me.name} picks up: ${PICK_UP} on this hole.`);
  }
  return { state };
}

/** Fewest strokes first; equal totals share a place. */
function status(state) {
  const sorted = [...state.players].sort((a, b) => (a.score - b.score) || (a.seat - b.seat));
  let place = 0, last = null;
  const standings = sorted.map((p, i) => {
    if (p.score !== last) { place = i + 1; last = p.score; }
    return { seat: p.seat, name: p.name, userId: p.userId, place, score: p.score };
  });
  return { over: state.over, standings, winnerSeat: state.over && standings.length ? standings[0].seat : null };
}

const view = (state) => {
  const now = Date.now();
  const hole = HOLES[state.hole];
  return {
    game: 'golf', turn: -1, phase: state.phase, endsIn: C.left(state, now),
    w: W, h: H, r: R, cupR: CUP, fps: FPS, maxStrokes: MAX_STROKES,
    hole: state.hole, holes: HOLES.length,
    course: {
      name: hole.name, par: hole.par, tee: hole.tee, cup: hole.cup, course: hole.course,
      walls: hole.walls || [], water: hole.water || [], sand: hole.sand || [],
      slopes: hole.slopes || [], bumpers: hole.bumpers || []
    },
    pars: HOLES.map((h) => h.par),
    balls: state.balls.map((b) => ({
      seat: b.seat, x: Math.round(b.x), y: Math.round(b.y), strokes: b.strokes, done: b.done, holed: b.holed,
      shot: b.shot && now < b.busyUntil + 1500 ? b.shot : null,
      busyFor: Math.max(0, b.busyUntil - now)
    })),
    players: C.publicPlayers(state, (p) => ({ cards: p.cards })),
    log: state.log.slice(-12), over: state.over
  };
};

module.exports = {
  id: 'golf', name: 'Mini Golf', minPlayers: 2, maxPlayers: 8,
  tickMs: 250, create, act, tick, view, status,
  HOLES, simulate, inside
};
