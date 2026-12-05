/* Pocket pool — take turns, most balls wins.
 *
 *  - Ten object balls. Each one you pot is a point and earns another shot.
 *  - Potting the cue ball is a foul: you lose a point (never below zero),
 *    anything potted on that shot does not count, and the turn passes.
 *  - The game ends when the table is clear.
 *
 * The server plays out every shot and sends the path the balls took, so
 * every screen shows the same thing.
 */
'use strict';
const C = require('./common');

const W = 800, H = 400, R = 10, POCKET = 21;
const POCKETS = [[2, 2], [W / 2, -3], [W - 2, 2], [2, H - 2], [W / 2, H + 3], [W - 2, H - 2]];
const STEP = 1 / 240, MAX_SPEED = 1400, FRICTION = 300;

function rack() {
  const balls = [{ id: 0, x: 200, y: H / 2, vx: 0, vy: 0, in: false }];
  let id = 1;
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i <= row; i++) {
      balls.push({
        id: id++, x: 570 + row * (R * 1.74 + 0.6), y: H / 2 + (i - row / 2) * (2 * R + 0.6),
        vx: 0, vy: 0, in: false
      });
    }
  }
  return balls;
}

function create(seats) {
  return {
    game: 'pool', players: C.players(seats), turn: 0, balls: rack(),
    shot: null, shots: 0, log: [], over: false
  };
}

function simulate(balls) {
  const frames = [], potted = [];
  const snap = () => frames.push(balls.reduce((out, b) => {
    out.push(b.in ? -1 : Math.round(b.x), b.in ? -1 : Math.round(b.y));
    return out;
  }, []));
  snap();

  for (let n = 1; n <= 240 * 14; n++) {
    let moving = false;
    balls.forEach((b) => {
      if (b.in) return;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < 3) { b.vx = b.vy = 0; return; }
      moving = true;
      const k = Math.max(0, sp - FRICTION * STEP) / sp;
      b.vx *= k; b.vy *= k;
      b.x += b.vx * STEP; b.y += b.vy * STEP;

      if (POCKETS.some((p) => Math.hypot(p[0] - b.x, p[1] - b.y) < POCKET)) {
        b.in = true; b.vx = b.vy = 0; potted.push(b.id);
        return;
      }
      if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx) * 0.8; }
      if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx) * 0.8; }
      if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy) * 0.8; }
      if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy) * 0.8; }
    });

    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.in) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.in) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= 2 * R || d === 0) continue;
        const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel >= 0) continue;
        const imp = rel * 0.98;
        a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
      }
    }

    if (n % 8 === 0) snap();
    if (!moving) break;
  }
  snap();
  return { frames, potted };
}

function respotCue(state) {
  const cue = state.balls[0];
  cue.in = false; cue.vx = cue.vy = 0; cue.y = H / 2;
  for (let x = 200; x > 20; x -= 6) {
    cue.x = x;
    if (!state.balls.some((b) => b !== cue && !b.in && Math.hypot(b.x - cue.x, b.y - cue.y) < 2 * R + 1)) return;
  }
}

/** Actions: { type: 'shoot', angle (radians), power (0..1) } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (!action || action.type !== 'shoot') return { error: 'Unknown action.' };
  const angle = Number(action.angle), power = Math.max(0.05, Math.min(1, Number(action.power)));
  if (!Number.isFinite(angle) || !Number.isFinite(power)) return { error: 'Aim first.' };

  const me = state.players[seat], cue = state.balls[0];
  cue.vx = Math.cos(angle) * power * MAX_SPEED;
  cue.vy = Math.sin(angle) * power * MAX_SPEED;
  const { frames, potted } = simulate(state.balls);
  state.shots += 1;
  state.shot = { n: state.shots, by: seat, frames };

  const scratch = potted.includes(0);
  const made = potted.filter((id) => id !== 0).length;
  let pass = true;
  if (scratch) {
    me.score = Math.max(0, me.score - 1);
    respotCue(state);
    C.say(state, `${me.name} potted the cue ball — foul.`);
  } else if (made) {
    me.score += made;
    pass = false;
    C.say(state, `${me.name} potted ${made === 1 ? 'a ball' : made + ' balls'} and shoots again.`);
  } else {
    C.say(state, `${me.name} missed.`);
  }

  if (!state.balls.some((b) => b.id !== 0 && !b.in)) {
    state.over = true; state.turn = -1;
    return { state };
  }
  if (pass) state.turn = (state.turn + 1) % state.players.length;
  return { state };
}

const view = (state) => ({
  game: 'pool', w: W, h: H, r: R, pockets: POCKETS, pocketR: POCKET, turn: state.turn,
  players: C.publicPlayers(state),
  balls: state.balls.map((b) => ({ id: b.id, x: Math.round(b.x), y: Math.round(b.y), in: b.in })),
  shot: state.shot, left: state.balls.filter((b) => b.id !== 0 && !b.in).length,
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'pool', name: 'Pocket Pool', minPlayers: 2, maxPlayers: 4,
  create, act, view, status: C.status
};
