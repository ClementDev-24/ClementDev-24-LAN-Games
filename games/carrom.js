/* Carrom — flick the striker from your side of the board to pocket the coins.
 *
 *  - Nine white coins, nine black and a red queen start in the centre.
 *    Black is worth 1, white 2, the queen 5.
 *  - Pocket any coin and you shoot again.
 *  - The queen must be covered: pocket another coin on the same shot or your
 *    very next one, or she goes back to the centre.
 *  - Pocketing the striker is a foul: you lose a point (never below zero),
 *    coins pocketed on that shot come back, and the turn passes.
 *  - The game ends when the board is clear; the highest score wins.
 *
 * Two players sit opposite each other; three or four go round the board.
 * As in pool, the server plays the shot out and sends the paths.
 */
'use strict';
const C = require('./common');

const SIZE = 600, CR = 11, SR = 15, POCKET = 25, EDGE = 110;
const POCKETS = [[20, 20], [SIZE - 20, 20], [20, SIZE - 20], [SIZE - 20, SIZE - 20]];
const STEP = 1 / 240, MAX_SPEED = 1500, FRICTION = 430;
const VALUE = { b: 1, w: 2, q: 5 };
const NAME = { b: 'a black coin', w: 'a white coin', q: 'the queen' };

/* A baseline per side, as [x1, y1, x2, y2]. */
const LINES = {
  bottom: [140, SIZE - EDGE, SIZE - 140, SIZE - EDGE],
  top: [SIZE - 140, EDGE, 140, EDGE],
  left: [EDGE, 140, EDGE, SIZE - 140],
  right: [SIZE - EDGE, SIZE - 140, SIZE - EDGE, 140]
};
const sidesFor = (n) => (n === 2 ? ['bottom', 'top'] : ['bottom', 'left', 'top', 'right']);

function layout() {
  const mid = SIZE / 2, coins = [{ id: 0, kind: 'q', x: mid, y: mid, in: false }];
  const d = 2 * CR + 0.6;
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3;
    coins.push({ id: coins.length, kind: k % 2 ? 'b' : 'w', x: mid + Math.cos(a) * d, y: mid + Math.sin(a) * d, in: false });
  }
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI / 6, r = k % 2 ? d * Math.sqrt(3) : d * 2;
    coins.push({ id: coins.length, kind: k % 2 ? 'b' : 'w', x: mid + Math.cos(a) * r, y: mid + Math.sin(a) * r, in: false });
  }
  return coins;
}

function create(seats) {
  const sides = sidesFor(seats.length);
  return {
    game: 'carrom', players: C.players(seats, (i) => ({ side: sides[i] })), turn: 0,
    coins: layout(), queenWith: null, shot: null, shots: 0, log: [], over: false
  };
}

function strikerAt(side, pos) {
  const [x1, y1, x2, y2] = LINES[side], t = Math.max(0, Math.min(1, pos));
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
}

/** bodies[0] is the striker, the rest are the coins. */
function simulate(bodies) {
  const frames = [], potted = [];
  const snap = () => frames.push(bodies.reduce((out, b) => {
    out.push(b.in ? -1 : Math.round(b.x), b.in ? -1 : Math.round(b.y));
    return out;
  }, []));
  snap();

  for (let n = 1; n <= 240 * 12; n++) {
    let moving = false;
    bodies.forEach((b) => {
      if (b.in) return;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < 3) { b.vx = b.vy = 0; return; }
      moving = true;
      const k = Math.max(0, sp - FRICTION * STEP) / sp;
      b.vx *= k; b.vy *= k;
      b.x += b.vx * STEP; b.y += b.vy * STEP;
      if (POCKETS.some((p) => Math.hypot(p[0] - b.x, p[1] - b.y) < POCKET)) {
        b.in = true; b.vx = b.vy = 0; potted.push(b);
        return;
      }
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.75; }
      if (b.x > SIZE - b.r) { b.x = SIZE - b.r; b.vx = -Math.abs(b.vx) * 0.75; }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.75; }
      if (b.y > SIZE - b.r) { b.y = SIZE - b.r; b.vy = -Math.abs(b.vy) * 0.75; }
    });

    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.in) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.in) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
        if (d >= min || d === 0) continue;
        const nx = dx / d, ny = dy / d, total = a.m + b.m, over = min - d;
        a.x -= nx * over * b.m / total; a.y -= ny * over * b.m / total;
        b.x += nx * over * a.m / total; b.y += ny * over * a.m / total;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel >= 0) continue;
        const imp = -1.95 * rel / (1 / a.m + 1 / b.m);
        a.vx -= imp / a.m * nx; a.vy -= imp / a.m * ny;
        b.vx += imp / b.m * nx; b.vy += imp / b.m * ny;
      }
    }
    if (n % 8 === 0) snap();
    if (!moving) break;
  }
  snap();
  return { frames, potted };
}

/** Put a coin back as near the centre as there is room. */
function respot(state, coin) {
  const mid = SIZE / 2;
  coin.in = false;
  for (let ring = 0; ring < 12; ring++) {
    for (let k = 0; k < Math.max(1, ring * 6); k++) {
      const a = k * 2 * Math.PI / Math.max(1, ring * 6);
      coin.x = mid + Math.cos(a) * ring * (CR + 1);
      coin.y = mid + Math.sin(a) * ring * (CR + 1);
      const free = !state.coins.some((o) => o !== coin && !o.in &&
        Math.hypot(o.x - coin.x, o.y - coin.y) < 2 * CR + 0.5);
      if (free) return;
    }
  }
}

/** Actions: { type: 'shoot', pos (0..1 along your line), angle (radians), power (0..1) } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (!action || action.type !== 'shoot') return { error: 'Unknown action.' };
  const pos = Number(action.pos), angle = Number(action.angle);
  const power = Math.max(0.05, Math.min(1, Number(action.power)));
  if (![pos, angle, power].every(Number.isFinite)) return { error: 'Aim first.' };

  const me = state.players[seat], from = strikerAt(me.side, pos);
  if (state.coins.some((c) => !c.in && Math.hypot(c.x - from.x, c.y - from.y) < SR + CR + 0.5)) {
    return { error: 'The striker is touching a coin — slide it along the line.' };
  }

  const striker = {
    striker: true, r: SR, m: 2, x: from.x, y: from.y, in: false,
    vx: Math.cos(angle) * power * MAX_SPEED, vy: Math.sin(angle) * power * MAX_SPEED
  };
  const bodies = [striker].concat(state.coins.map((c) => Object.assign(c, { r: CR, m: 1, vx: 0, vy: 0 })));
  const { frames, potted } = simulate(bodies);
  state.coins.forEach((c) => { delete c.r; delete c.m; delete c.vx; delete c.vy; });
  state.shots += 1;
  state.shot = { n: state.shots, by: seat, frames };

  const foul = potted.includes(striker);
  const coins = potted.filter((b) => !b.striker);
  const others = coins.filter((c) => c.kind !== 'q');
  const queen = coins.find((c) => c.kind === 'q');
  const hadQueen = state.queenWith === seat;
  const backQueen = () => { respot(state, state.coins[0]); state.queenWith = null; };
  let pass = true;

  if (foul) {
    coins.forEach((c) => respot(state, c));
    if (hadQueen) backQueen();
    me.score = Math.max(0, me.score - 1);
    C.say(state, `${me.name} pocketed the striker — foul.`);
  } else {
    others.forEach((c) => { me.score += VALUE[c.kind]; });
    if (others.length) {
      C.say(state, `${me.name} pocketed ${others.length === 1 ? NAME[others[0].kind] : others.length + ' coins'}.`);
    }
    if (queen || hadQueen) {
      if (others.length) {
        me.score += VALUE.q; state.queenWith = null;
        C.say(state, `${me.name} covered the queen (+${VALUE.q}).`);
      } else if (queen) {
        state.queenWith = seat;
        C.say(state, `${me.name} pocketed the queen — it needs covering.`);
      } else {
        backQueen();
        C.say(state, `${me.name} did not cover the queen; it returns to the centre.`);
      }
    }
    if (coins.length) pass = false;
    else if (!hadQueen) C.say(state, `${me.name} missed.`);
  }

  if (!state.coins.some((c) => !c.in)) {
    // the queen went down last, with nothing left to cover it with
    if (state.queenWith !== null) { state.players[state.queenWith].score += VALUE.q; state.queenWith = null; }
    state.over = true; state.turn = -1;
    return { state };
  }
  if (pass) state.turn = (state.turn + 1) % state.players.length;
  return { state };
}

const view = (state) => ({
  game: 'carrom', size: SIZE, coinR: CR, strikerR: SR, pockets: POCKETS, pocketR: POCKET,
  turn: state.turn, queenWith: state.queenWith,
  players: C.publicPlayers(state, (p) => ({ side: p.side, line: LINES[p.side] })),
  coins: state.coins.map((c) => ({ id: c.id, kind: c.kind, x: Math.round(c.x), y: Math.round(c.y), in: c.in })),
  shot: state.shot, left: state.coins.filter((c) => !c.in).length,
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'carrom', name: 'Carrom', minPlayers: 2, maxPlayers: 4,
  create, act, view, status: C.status
};
