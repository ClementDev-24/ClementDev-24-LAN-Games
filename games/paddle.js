/* Paddle Battle — pong for up to four, each guarding one side of the square.
 *
 *  - You are given a side: left, right, top or bottom. Sides nobody is on are
 *    boarded up and simply bounce.
 *  - Let the ball past you and you lose a life. Five lives each.
 *  - The ball speeds up every time it is hit, and the paddles shrink as the
 *    game goes on, so rallies get frantic and nothing lasts for ever.
 *  - Last player with a life wins; after four minutes, the most lives does.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const S = 640;                                     // a square arena
const SIDES = ['l', 'r', 't', 'b'];
const PAD_LEN = 120, PAD_THICK = 14, EDGE = 26;
const LIVES = 5, BALL = 11;
const SPEED = 300, SPEED_UP = 1.035, SPEED_MAX = 820, PAD_SPEED = 520;
const PAD_MIN = 62, SHRINK_EVERY = 30000, SHRINK_BY = 14, LIMIT = 240000;

const horizontal = (side) => side === 't' || side === 'b';

function serve(state, now) {
  const a = P.rand(0, Math.PI * 2);
  state.ball = { x: S / 2, y: S / 2, vx: Math.cos(a) * SPEED, vy: Math.sin(a) * SPEED, r: BALL };
  state.speed = SPEED;
  state.phase = 'countdown';
  state.until = now + 2000;
}

function create(seats) {
  const state = {
    game: 'paddle', players: C.players(seats, (i) => ({ side: SIDES[i] })), turn: -1,
    paddles: [], ball: null, speed: SPEED, padLen: PAD_LEN,
    phase: 'countdown', until: 0, playStart: 0, endAt: 0,
    hit: null, log: [], over: false
  };
  state.players.forEach((p) => { p.lives = LIVES; p.saves = 0; p.out = false; });
  state.paddles = state.players.map((p, i) => ({
    seat: i, side: SIDES[i], at: S / 2, in: { lo: 0, hi: 0 }
  }));
  serve(state, Date.now());
  return state;
}

/** The ball got past a paddle, or hit an unmanned board. */
function concede(state, seat, now) {
  const p = state.players[seat];
  p.lives -= 1;
  p.score = p.lives;
  if (p.lives <= 0 && !p.out) {
    p.out = true;
    C.say(state, `${p.name} is out.`);
  } else {
    C.say(state, `${p.name} concedes — ${p.lives} live${p.lives === 1 ? '' : 's'} left.`);
  }
  const left = state.players.filter((q) => !q.out);
  if (left.length <= 1) {
    state.over = true;
    state.phase = 'over';
    if (left.length === 1) C.say(state, `${left[0].name} is the last one standing.`);
    return;
  }
  serve(state, now);
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    if (!state.playStart) { state.playStart = now; state.endAt = now + LIMIT; }
    state.until = state.endAt;
    return 'state';
  }
  const dt = 0.05;

  // paddles narrow as the game goes on, so even a stalemate has an end
  const shrunk = Math.max(PAD_MIN, PAD_LEN - Math.floor((now - state.playStart) / SHRINK_EVERY) * SHRINK_BY);
  if (shrunk !== state.padLen) state.padLen = shrunk;

  if (now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Time — the most lives left wins.');
    return 'state';
  }

  state.paddles.forEach((pad) => {
    if (state.players[pad.seat].out) return;
    const dir = (pad.in.hi ? 1 : 0) - (pad.in.lo ? 1 : 0);
    pad.at = P.clamp(pad.at + dir * PAD_SPEED * dt, state.padLen / 2 + 6, S - state.padLen / 2 - 6);
  });

  const ball = state.ball;
  P.move(ball, dt);
  state.hit = null;

  SIDES.forEach((side) => {
    const player = state.players.find((p) => p.side === side);
    const manned = player && !player.out;
    const along = horizontal(side) ? ball.x : ball.y;
    const across = horizontal(side) ? ball.y : ball.x;
    const near = side === 'l' || side === 't' ? across < EDGE + ball.r : across > S - EDGE - ball.r;
    const coming = side === 'l' ? ball.vx < 0 : side === 'r' ? ball.vx > 0 : side === 't' ? ball.vy < 0 : ball.vy > 0;
    if (!near || !coming) return;

    const pad = manned ? state.paddles.find((q) => q.side === side) : null;
    const covered = pad && Math.abs(along - pad.at) <= state.padLen / 2 + ball.r;
    if (manned && !covered) return;                 // sails past: dealt with below

    // bounce, and angle the ball by where on the paddle it struck
    state.speed = Math.min(SPEED_MAX, state.speed * SPEED_UP);
    const off = pad ? P.clamp((along - pad.at) / (state.padLen / 2), -1, 1) : 0;
    const spin = off * 0.8;
    if (horizontal(side)) {
      ball.vy = (side === 't' ? 1 : -1) * Math.abs(ball.vy);
      ball.vx += spin * 180;
      ball.y = side === 't' ? EDGE + ball.r : S - EDGE - ball.r;
    } else {
      ball.vx = (side === 'l' ? 1 : -1) * Math.abs(ball.vx);
      ball.vy += spin * 180;
      ball.x = side === 'l' ? EDGE + ball.r : S - EDGE - ball.r;
    }
    const speed = P.len(ball.vx, ball.vy) || 1;
    ball.vx = ball.vx / speed * state.speed;
    ball.vy = ball.vy / speed * state.speed;
    if (pad) {
      state.players[pad.seat].saves += 1;
      state.hit = { seat: pad.seat, x: ball.x, y: ball.y };
    } else {
      state.hit = { seat: null, x: ball.x, y: ball.y };
    }
  });

  // right off the edge: whoever owns that side has conceded
  const outs = [];
  if (ball.x < -ball.r * 2) outs.push('l');
  if (ball.x > S + ball.r * 2) outs.push('r');
  if (ball.y < -ball.r * 2) outs.push('t');
  if (ball.y > S + ball.r * 2) outs.push('b');
  if (outs.length) {
    const player = state.players.find((p) => p.side === outs[0] && !p.out);
    if (player) { concede(state, player.seat, now); return 'state'; }
    serve(state, now);                              // nobody's side: just reset
    return 'state';
  }
  return 'frame';
}

function input(state, seat, data) {
  const pad = state.paddles[seat];
  if (!pad || !data) return null;
  // on a left or right side "up" moves along the wall; on top or bottom it is left and right
  pad.in = horizontal(pad.side)
    ? { lo: !!data.l, hi: !!data.r }
    : { lo: !!data.u, hi: !!data.d };
  return null;
}

const act = () => ({ error: 'Move your paddle with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), hit: state.hit,
  ball: { x: P.round1(state.ball.x), y: P.round1(state.ball.y) },
  padLen: state.padLen,
  paddles: state.paddles.map((p) => ({ seat: p.seat, side: p.side, at: P.round1(p.at) })),
  lives: state.players.map((p) => p.lives)
});

const view = (state) => Object.assign({
  game: 'paddle', s: S, edge: EDGE, padLen0: PAD_LEN, padThick: PAD_THICK, ballR: BALL,
  lives0: LIVES, sides: SIDES, turn: -1,
  players: C.publicPlayers(state, (p) => ({ side: p.side, lives: p.lives, saves: p.saves, out: p.out })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'paddle', name: 'Paddle Battle', minPlayers: 2, maxPlayers: 4,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
