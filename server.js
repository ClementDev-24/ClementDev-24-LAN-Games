/*
 * Archon Gaming — multiplayer game server.
 * - Any number of games run in parallel, each in its own Socket.IO room.
 * - The server is authoritative: it owns the position and the clocks.
 *   Clients only ever request a move; illegal ones are rejected.
 * - Anyone can watch a game in progress, and everyone in a room can chat.
 */
require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const Engine = require('./public/chess-engine.js');
const db = require('./db');
const auth = require('./auth');
const presence = require('./presence');
const dm = require('./dm');
const tables = require('./tables');
const rtc = require('./rtc');
const media = require('./media');
const snapshot = require('./snapshot');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingTimeout: 20000 });

// Which proxies may tell us the client's address and scheme (X-Forwarded-*).
// Rate limits key on req.ip and secure cookies on req.secure, so this matters
// as soon as a reverse proxy sits in front.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');

app.use(express.json({ limit: '64kb' }));

/* Send plain HTTP over to HTTPS.
 *
 * The microphone (and passkeys) only work in a secure context, and on the LAN
 * that means TLS — someone who reaches the server on http://<ip>:3000 would
 * silently lose voice calls. localhost is already a secure context, so it is
 * left alone and local development keeps working over plain HTTP.
 */
if (String(process.env.FORCE_HTTPS || '').toLowerCase() === 'true'
    && String(process.env.ENABLE_HTTPS || '').toLowerCase() === 'true') {
  const httpsPort = Number(process.env.HTTPS_PORT) || 3443;
  app.use((req, res, next) => {
    if (req.secure || req.socket.encrypted) return next();
    const host = String(req.headers.host || '').split(':')[0];
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return next();
    return res.redirect(308, `https://${host}:${httpsPort}${req.originalUrl}`);
  });
}

// Everything except the sign-in page requires an account.
app.get('/', (req, res, next) => {
  auth.userFromCookieHeader(req.headers.cookie)
    .then((user) => (user ? next() : res.redirect('/login.html')))
    .catch(next);
});

auth.mount(app);
require('./admin').mount(app, { requireUser: auth.requireUser });

app.use(express.static(path.join(__dirname, 'public')));

// Serve the passkey browser helper straight from node_modules. The package does
// not expose the UMD build via "exports", so reference the file by path.
app.get('/vendor/simplewebauthn-browser.js', (req, res) => {
  res.type('application/javascript');
  res.sendFile(path.join(
    __dirname, 'node_modules', '@simplewebauthn', 'browser', 'dist', 'bundle', 'index.umd.min.js'
  ));
});

// ------------------------------------------------------------------ helpers

// Keep printable characters only; spaces inside names and chat messages must survive.
const clean = (s, max) => {
  const str = String(s == null ? '' : s);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 32 && c !== 127) out += str[i];
  }
  return out.trim().slice(0, max);
};
const clampInt = (v, lo, hi, dflt) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const newId = () => Math.random().toString(36).slice(2, 8).toUpperCase();

// A player gone this long can be ruled to have abandoned the game.
const ABANDON_MS = 60000;
// Before the game starts, an empty seat is held this long for a refresh.
const SEAT_HOLD_MS = 20000;

// ------------------------------------------------------------------ games

/** @type {Map<string, object>} */
const games = new Map();

function createGame(opts) {
  let id;
  do { id = newId(); } while (games.has(id));

  const game = {
    id,
    name: clean(opts.name, 40) || `Game ${id}`,
    // Time control, configured by the creator before the game starts.
    // base = 0 means untimed.
    tc: { base: clampInt(opts.baseMinutes, 0, 180, 5), inc: clampInt(opts.incrementSeconds, 0, 60, 3) },
    state: Engine.newGame(),
    phase: 'waiting',              // waiting | active | over
    result: null,                  // '1-0' | '0-1' | '1/2-1/2'
    reason: null,
    seats: { w: null, b: null },   // { uid, name, sockets:Set, connected }
    spectators: new Map(),         // uid -> { name, sockets:Set }
    history: [],                   // { san, from, to, colour }
    lastMove: null,
    chat: [],
    drawOffer: null,               // 'w' | 'b'
    rematch: { w: false, b: false },
    clock: { w: 0, b: 0 },         // ms remaining, banked (excludes running time)
    turnStart: null,               // ms timestamp the side to move started thinking
    createdAt: Date.now()
  };
  game.clock.w = game.clock.b = game.tc.base * 60000;
  games.set(id, game);
  return game;
}

const isTimed = (g) => g.tc.base > 0;

/** Remaining ms for a colour, including time ticking away right now. */
function remaining(game, colour) {
  if (!isTimed(game)) return null;
  let ms = game.clock[colour];
  if (game.phase === 'active' && game.state.turn === colour && game.turnStart != null) {
    ms -= Date.now() - game.turnStart;
  }
  return Math.max(0, ms);
}

/** Can `colour` still mate with the material left? Used for flag-fall rulings. */
function canMate(game, colour) {
  let minors = 0, others = 0;
  for (const p of game.state.board) {
    if (!p || p[0] !== colour || p[1] === 'k') continue;
    if (p[1] === 'n' || p[1] === 'b') minors++;
    else others++;
  }
  return others > 0 || minors >= 2;
}

function startClocks(game) {
  game.phase = 'active';
  game.turnStart = Date.now();
  game.startedAt = Date.now();
}

// ---------------------------------------------------------------- ratings

const K_FACTOR = 24;

/** Standard Elo. `score` is 1 win / 0.5 draw / 0 loss from `rating`'s point of view. */
function elo(rating, opponentRating, score) {
  const expected = 1 / (1 + Math.pow(10, (opponentRating - rating) / 400));
  return Math.round(rating + K_FACTOR * (score - expected));
}

/* Rating updates read both ratings and then write them back. Two games
 * finishing at once for the same player would otherwise each start from the
 * old rating, and one result would be lost. One process, so a queue is enough. */
let ratingQueue = Promise.resolve();
function persistGame(game) {
  const run = ratingQueue.then(() => persistGameNow(game));
  ratingQueue = run.catch(() => {});
  return run;
}

/** Write a finished game to Postgres and update both players' ratings. */
async function persistGameNow(game) {
  const w = game.seats.w, b = game.seats.b;
  if (!w || !b || !game.result) return;

  const scoreW = game.result === '1-0' ? 1 : game.result === '0-1' ? 0 : 0.5;
  let wAfter = null, bAfter = null;

  // Only rate games between two signed-in accounts.
  if (w.userId && b.userId) {
    const [wu, bu] = await Promise.all([db.findUserById(w.userId), db.findUserById(b.userId)]);
    if (wu && bu) {
      wAfter = elo(wu.rating, bu.rating, scoreW);
      bAfter = elo(bu.rating, wu.rating, 1 - scoreW);
      await Promise.all([db.setRating(wu.id, wAfter), db.setRating(bu.id, bAfter)]);
      w.ratingBefore = wu.rating;
      b.ratingBefore = bu.rating;
    }
  }

  await db.recordGame({
    code: game.id,
    name: game.name,
    whiteUserId: w.userId || null,
    blackUserId: b.userId || null,
    whiteName: w.name,
    blackName: b.name,
    result: game.result,
    reason: game.reason,
    moves: game.history,
    finalFen: Engine.fen(game.state),
    baseMinutes: game.tc.base,
    incrementSeconds: game.tc.inc,
    whiteRatingBefore: w.ratingBefore ?? null,
    whiteRatingAfter: wAfter,
    blackRatingBefore: b.ratingBefore ?? null,
    blackRatingAfter: bAfter,
    startedAt: game.startedAt || game.createdAt
  });

  game.ratingChange = (wAfter != null && bAfter != null)
    ? { w: wAfter - w.ratingBefore, b: bAfter - b.ratingBefore }
    : null;
}

function endGame(game, result, reason) {
  if (game.phase === 'over') return;
  // bank whatever is left on the running clock so the display freezes correctly
  if (isTimed(game) && game.turnStart != null) {
    game.clock[game.state.turn] = remaining(game, game.state.turn);
  }
  game.phase = 'over';
  game.result = result;
  game.reason = reason;
  game.turnStart = null;
  game.drawOffer = null;

  ['w', 'b'].forEach((c) => game.seats[c] && presence.set(game.seats[c].userId, 'idle', null));

  // Save the result, then re-broadcast so clients pick up the rating change.
  persistGame(game)
    .then(() => broadcastGame(game))
    .catch((err) => console.error('[db] could not record game:', err.message));

  broadcastGame(game);
  broadcastLobby();
}

/** Both seats filled and nobody has left -> start. */
function maybeStart(game) {
  if (game.phase === 'waiting' && game.seats.w && game.seats.b) {
    startClocks(game);
    pushSystem(game, `Game started — ${describeTC(game)}.`);
    ['w', 'b'].forEach((c) => presence.set(game.seats[c].userId, 'playing', 'Chess'));
    broadcastLobby();
  }
}

const describeTC = (g) => isTimed(g)
  ? `${g.tc.base} min + ${g.tc.inc} sec increment`
  : 'no time limit';

// ------------------------------------------------------------------ views

function seatView(seat) {
  if (!seat) return null;
  return {
    name: seat.name, connected: seat.connected, userId: seat.userId,
    // how long they have been gone, so the opponent can be offered the win
    awayFor: !seat.connected && seat.goneAt ? Date.now() - seat.goneAt : null
  };
}

function gameView(game) {
  const st = Engine.status(game.state);
  return {
    id: game.id,
    name: game.name,
    tc: game.tc,
    phase: game.phase,
    result: game.result,
    reason: game.reason,
    players: { w: seatView(game.seats.w), b: seatView(game.seats.b) },
    spectators: [...game.spectators.values()].map((s) => s.name),
    board: game.state.board,
    turn: game.state.turn,
    fen: Engine.fen(game.state),
    moveMap: game.phase === 'active' ? Engine.moveMap(game.state) : {},
    check: st.check,
    history: game.history,
    lastMove: game.lastMove,
    clock: { w: remaining(game, 'w'), b: remaining(game, 'b') },
    drawOffer: game.drawOffer,
    rematch: game.rematch,
    ratingChange: game.ratingChange || null,
    abandonMs: ABANDON_MS,
    chat: game.chat.slice(-100)
  };
}

function lobbyView() {
  return [...games.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 100)
    .map((g) => ({
      id: g.id,
      name: g.name,
      tc: g.tc,
      phase: g.phase,
      result: g.result,
      players: { w: seatView(g.seats.w), b: seatView(g.seats.b) },
      spectators: g.spectators.size,
      moves: g.history.length
    }));
}

const broadcastGame = (game) => io.to(game.id).emit('game:state', gameView(game));

/** Re-sync each seated socket's cached colour — seats move when a rematch swaps sides. */
function syncRoles(game) {
  for (const colour of ['w', 'b']) {
    const seat = game.seats[colour];
    if (!seat) continue;
    for (const sid of seat.sockets) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      sock.data.role = colour;
      sock.emit('game:role', colour);
    }
  }
}
const broadcastLobby = () => io.to('lobby').emit('lobby:list', lobbyView());

function pushSystem(game, text) {
  game.chat.push({ system: true, text, at: Date.now() });
  if (game.chat.length > 300) game.chat = game.chat.slice(-200);
  broadcastGame(game);
}

// ------------------------------------------------------------------ clocks

// One timer drives every game; flag-falls are detected here, not on the client.
setInterval(() => {
  let lobbyDirty = false;
  for (const game of games.values()) {
    if (game.phase !== 'active' || !isTimed(game)) continue;
    const colour = game.state.turn;
    if (remaining(game, colour) <= 0) {
      game.clock[colour] = 0;
      const winner = Engine.other(colour);
      if (canMate(game, winner)) {
        endGame(game, winner === 'w' ? '1-0' : '0-1', 'time out');
      } else {
        endGame(game, '1/2-1/2', 'time out vs insufficient material');
      }
      lobbyDirty = true;
    }
  }
  if (lobbyDirty) broadcastLobby();

  // lightweight clock pulse so every viewer stays in sync with the server
  for (const game of games.values()) {
    if (game.phase !== 'active' || !isTimed(game)) continue;
    io.to(game.id).emit('game:clock', { w: remaining(game, 'w'), b: remaining(game, 'b'), turn: game.state.turn });
  }
}, 250);

// Drop finished/abandoned games so memory does not grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [id, g] of games) {
    const viewers = (g.seats.w?.sockets.size || 0) + (g.seats.b?.sockets.size || 0) +
      [...g.spectators.values()].reduce((n, s) => n + s.sockets.size, 0);
    const idleFor = now - (g.lastActivity || g.createdAt);
    if (viewers === 0 && idleFor > 30 * 60000) {
      games.delete(id);
      broadcastLobby();
    }
  }
}, 60000);

// ------------------------------------------------------------------ sockets

// Only signed-in accounts may connect. Identity comes from the session cookie,
// never from the client, so nobody can play as someone else.
io.use(async (socket, next) => {
  try {
    const user = await auth.userFromCookieHeader(socket.handshake.headers.cookie);
    if (!user) return next(new Error('unauthorised'));
    socket.data.user = user;
    socket.data.userId = user.id;
    socket.data.uid = 'user:' + user.id;      // seat identity, survives reconnects
    socket.data.name = user.display_name;
    next();
  } catch (err) {
    next(new Error('unauthorised'));
  }
});

presence.init(io);
tables.init(io);
rtc.init(io);
media.init(io);

// "Ann started a video" goes into the room's own chat.
media.setAnnouncer((room, text) => {
  if (room.indexOf('table:') === 0) return tables.announce(room.slice(6), text);
  const game = games.get(room);
  if (game) pushSystem(game, text);
});

io.on('connection', (socket) => {
  socket.data.gameId = null;
  socket.data.tableId = null;

  presence.connect(socket);
  dm.attach(io, socket);
  tables.attach(io, socket);
  rtc.attach(io, socket);
  media.attach(io, socket);

  socket.on('hello', () => {
    socket.join('lobby');
    socket.emit('auth:me', db.publicUser(socket.data.user));
    socket.emit('lobby:list', lobbyView());
    socket.emit('tables:list', tables.lobbyView());
    socket.emit('presence:list', presence.list());
  });

  socket.on('presence:refresh', () => socket.emit('presence:list', presence.list()));

  socket.on('disconnect', () => presence.disconnect(socket));

  socket.on('lobby:refresh', () => socket.emit('lobby:list', lobbyView()));

  // Invite someone else online to the game or table the sender is currently in.
  socket.on('game:invite', ({ toUserId } = {}, ack) => {
    const target = Number(toUserId);
    if (!target || target === socket.data.userId) {
      return ack && ack({ ok: false, error: 'Pick someone else.' });
    }
    if (!presence.isOnline(target)) {
      return ack && ack({ ok: false, error: 'That player is offline.' });
    }

    let invite = null;
    const game = games.get(socket.data.gameId);
    if (game) {
      invite = { kind: 'chess', id: game.id, name: game.name, link: '/#/g/' + game.id };
    } else {
      const table = tables.summary(socket.data.tableId);
      if (table) invite = { kind: table.game, id: table.id, name: table.name, link: '/table.html#/t/' + table.id };
    }
    if (!invite) return ack && ack({ ok: false, error: 'Join or create a game first.' });

    const delivered = presence.emitTo(target, 'game:invite', {
      from: socket.data.userId, fromName: socket.data.name, ...invite
    });
    if (!delivered) return ack && ack({ ok: false, error: 'That player is offline.' });
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game:create', (opts = {}, ack) => {
    const game = createGame({
      name: opts.name,
      baseMinutes: opts.baseMinutes,
      incrementSeconds: opts.incrementSeconds
    });
    let colour = opts.colour;
    if (colour !== 'w' && colour !== 'b') colour = Math.random() < 0.5 ? 'w' : 'b';
    game.seats[colour] = {
      uid: socket.data.uid, userId: socket.data.userId,
      name: socket.data.name, sockets: new Set(), connected: false
    };
    game.lastActivity = Date.now();
    pushSystem(game, `${socket.data.name} created the game (${describeTC(game)}).`);
    broadcastLobby();
    if (typeof ack === 'function') ack({ ok: true, id: game.id });
  });

  socket.on('game:join', ({ gameId, asSpectator } = {}, ack) => {
    const game = games.get(clean(gameId, 10).toUpperCase());
    if (!game) {
      if (typeof ack === 'function') ack({ ok: false, error: 'No such game.' });
      return;
    }
    const uid = socket.data.uid;

    // leave a previous room first
    if (socket.data.gameId && socket.data.gameId !== game.id) detach(socket);

    socket.join(game.id);
    socket.data.gameId = game.id;

    let role = 'spectator';
    for (const c of ['w', 'b']) {
      if (game.seats[c] && game.seats[c].uid === uid) role = c;   // reclaiming a seat
    }
    if (role === 'spectator' && !asSpectator) {
      const free = !game.seats.w ? 'w' : (!game.seats.b ? 'b' : null);
      if (free) {
        game.seats[free] = {
          uid, userId: socket.data.userId,
          name: socket.data.name, sockets: new Set(), connected: false
        };
        role = free;
        pushSystem(game, `${socket.data.name} joined as ${free === 'w' ? 'White' : 'Black'}.`);
      }
    }

    if (role === 'w' || role === 'b') {
      const seat = game.seats[role];
      const wasDisconnected = !seat.connected;
      if (seat.releaseTimer) { clearTimeout(seat.releaseTimer); seat.releaseTimer = null; }
      seat.goneAt = null;
      seat.sockets.add(socket.id);
      seat.connected = true;
      seat.name = socket.data.name || seat.name;
      if (wasDisconnected && game.phase === 'active') pushSystem(game, `${seat.name} reconnected.`);
    } else {
      let spec = game.spectators.get(uid);
      if (!spec) {
        spec = { name: socket.data.name, sockets: new Set() };
        game.spectators.set(uid, spec);
      }
      spec.sockets.add(socket.id);
    }

    socket.data.role = role;
    game.lastActivity = Date.now();
    if (role === 'w' || role === 'b') {
      presence.set(socket.data.userId, game.phase === 'active' ? 'playing' : 'idle',
        game.phase === 'active' ? 'Chess' : null);
    } else {
      presence.set(socket.data.userId, 'watching', 'Chess');
    }
    if (typeof ack === 'function') ack({ ok: true, role });
    media.joinRoom(socket, game.id);
    maybeStart(game);
    broadcastGame(game);
    broadcastLobby();
  });

  socket.on('game:move', ({ from, to, promotion } = {}) => {
    const game = games.get(socket.data.gameId);
    if (!game || game.phase !== 'active') return;
    const colour = socket.data.role;
    if (colour !== 'w' && colour !== 'b') return socket.emit('game:error', 'Spectators cannot move.');
    if (game.seats[colour]?.uid !== socket.data.uid) return;
    if (game.state.turn !== colour) return socket.emit('game:error', 'Not your turn.');

    const result = Engine.move(game.state, clean(from, 2), clean(to, 2), clean(promotion, 1) || 'q');
    if (!result) return socket.emit('game:error', 'Illegal move.');

    // clock accounting happens against the move that was actually accepted
    if (isTimed(game)) {
      const spent = Date.now() - game.turnStart;
      game.clock[colour] = Math.max(0, game.clock[colour] - spent) + game.tc.inc * 1000;
      game.turnStart = Date.now();
    }

    game.state = result.state;
    game.history.push({
      san: result.san, from: result.from, to: result.to, colour,
      board: result.state.board.slice()   // snapshot so clients can browse past positions
    });
    game.lastMove = { from: result.from, to: result.to };
    game.drawOffer = null;
    game.lastActivity = Date.now();

    const st = Engine.status(game.state);
    if (st.over) endGame(game, st.result, st.reason);
    else broadcastGame(game);
    broadcastLobby();
  });

  socket.on('game:resign', () => {
    const game = games.get(socket.data.gameId);
    const colour = socket.data.role;
    if (!game || game.phase !== 'active' || (colour !== 'w' && colour !== 'b')) return;
    pushSystem(game, `${game.seats[colour].name} resigned.`);
    endGame(game, colour === 'w' ? '0-1' : '1-0', 'resignation');
  });

  socket.on('game:draw', ({ action } = {}) => {
    const game = games.get(socket.data.gameId);
    const colour = socket.data.role;
    if (!game || game.phase !== 'active' || (colour !== 'w' && colour !== 'b')) return;

    if (action === 'offer') {
      if (game.drawOffer === colour) return;
      game.drawOffer = colour;
      pushSystem(game, `${game.seats[colour].name} offers a draw.`);
    } else if (action === 'accept') {
      if (!game.drawOffer || game.drawOffer === colour) return;
      pushSystem(game, `${game.seats[colour].name} accepted the draw.`);
      endGame(game, '1/2-1/2', 'agreement');
    } else if (action === 'decline') {
      if (!game.drawOffer || game.drawOffer === colour) return;
      game.drawOffer = null;
      pushSystem(game, `${game.seats[colour].name} declined the draw.`);
    }
  });

  // The opponent has been gone for a while: the player still here may take
  // the win instead of waiting forever (an untimed game never flags).
  socket.on('game:claim', (_p, ack) => {
    const game = games.get(socket.data.gameId);
    const colour = socket.data.role;
    const reply = (r) => typeof ack === 'function' && ack(r);
    if (!game || game.phase !== 'active' || (colour !== 'w' && colour !== 'b')) {
      return reply({ ok: false, error: 'Nothing to claim.' });
    }
    const opp = game.seats[Engine.other(colour)];
    if (!opp || opp.connected || !opp.goneAt || Date.now() - opp.goneAt < ABANDON_MS) {
      return reply({ ok: false, error: 'Your opponent is still here, or only just left.' });
    }
    pushSystem(game, `${game.seats[colour].name} claimed the win: ${opp.name} left the game.`);
    endGame(game, colour === 'w' ? '1-0' : '0-1', 'abandonment');
    reply({ ok: true });
  });

  socket.on('game:rematch', () => {
    const game = games.get(socket.data.gameId);
    const colour = socket.data.role;
    if (!game || game.phase !== 'over' || (colour !== 'w' && colour !== 'b')) return;
    game.rematch[colour] = true;
    if (game.rematch.w && game.rematch.b) {
      // fresh position, colours swapped, clocks reset to the configured control
      const w = game.seats.w, b = game.seats.b;
      game.seats.w = b; game.seats.b = w;
      game.state = Engine.newGame();
      game.history = [];
      game.lastMove = null;
      game.result = game.reason = null;
      game.rematch = { w: false, b: false };
      game.clock.w = game.clock.b = game.tc.base * 60000;
      startClocks(game);
      syncRoles(game);
      pushSystem(game, 'Rematch — colours swapped.');
      broadcastLobby();
    } else {
      pushSystem(game, `${game.seats[colour].name} wants a rematch.`);
    }
  });

  socket.on('chat:send', ({ text } = {}) => {
    const game = games.get(socket.data.gameId);
    if (!game) return;
    const body = clean(text, 400);
    if (!body) return;
    const now = Date.now();
    if (now - (socket.data.lastChat || 0) < 350) return;   // basic flood guard
    socket.data.lastChat = now;

    const role = socket.data.role;
    game.chat.push({
      system: false,
      name: socket.data.name,
      role: role === 'w' ? 'White' : role === 'b' ? 'Black' : 'Spectator',
      colour: role === 'w' || role === 'b' ? role : null,
      text: body,
      at: now
    });
    if (game.chat.length > 300) game.chat = game.chat.slice(-200);
    game.lastActivity = now;
    io.to(game.id).emit('game:chat', game.chat[game.chat.length - 1]);
  });

  // The shared YouTube player lives in media.js; joinRoom/leaveRoom keep it
  // pointed at whichever game this socket is in.

  socket.on('game:leave', () => {
    detach(socket);
    socket.join('lobby');
    socket.emit('lobby:list', lobbyView());
  });

  socket.on('disconnect', () => detach(socket));

  function detach(sock) {
    const game = games.get(sock.data.gameId);
    sock.data.gameId = null;
    if (!game) return;
    sock.leave(game.id);
    media.leaveRoom(sock, game.id);

    const role = sock.data.role;
    if (role === 'w' || role === 'b') {
      const seat = game.seats[role];
      if (seat) {
        seat.sockets.delete(sock.id);
        if (seat.sockets.size === 0) {
          seat.connected = false;
          seat.goneAt = Date.now();
          // Before the game starts an empty seat is released so someone else
          // can take it, but not at once: a refresh should not cost the
          // creator their colour.
          if (game.phase === 'waiting') {
            if (seat.releaseTimer) clearTimeout(seat.releaseTimer);
            seat.releaseTimer = setTimeout(() => {
              seat.releaseTimer = null;
              if (game.seats[role] === seat && seat.sockets.size === 0 && game.phase === 'waiting') {
                game.seats[role] = null;
                broadcastGame(game);
                broadcastLobby();
              }
            }, SEAT_HOLD_MS);
          } else if (game.phase === 'active') {
            pushSystem(game, isTimed(game)
              ? `${seat.name} disconnected. Their clock keeps running.`
              : `${seat.name} disconnected. If they are not back within ${ABANDON_MS / 1000} seconds you can claim the win.`);
          }
        }
      }
    } else {
      const spec = game.spectators.get(sock.data.uid);
      if (spec) {
        spec.sockets.delete(sock.id);
        if (spec.sockets.size === 0) game.spectators.delete(sock.data.uid);
      }
    }
    sock.data.role = null;
    presence.set(sock.data.userId, 'idle', null);
    broadcastGame(game);
    broadcastLobby();
  }
});

// ---------------------------------------------------------------- snapshot

/* Chess games are written to disk every few seconds (snapshot.js) and read
 * back on boot. Sockets, timers and spectators are not kept: everyone simply
 * reconnects. A running clock is banked at save time and restarts on boot, so
 * the downtime is not charged to whoever was to move. */
snapshot.register('chess', {
  dump() {
    const seat = (s) => s && { uid: s.uid, userId: s.userId, name: s.name, ratingBefore: s.ratingBefore };
    return [...games.values()].map((g) => ({
      id: g.id, name: g.name, tc: g.tc, state: g.state, phase: g.phase,
      result: g.result, reason: g.reason,
      seats: { w: seat(g.seats.w), b: seat(g.seats.b) },
      history: g.history, lastMove: g.lastMove, chat: g.chat.slice(-100),
      drawOffer: g.drawOffer, rematch: g.rematch, ratingChange: g.ratingChange || null,
      clock: { w: remaining(g, 'w') ?? g.clock.w, b: remaining(g, 'b') ?? g.clock.b },
      createdAt: g.createdAt, startedAt: g.startedAt || null, lastActivity: g.lastActivity || g.createdAt
    }));
  },
  restore(list) {
    let n = 0;
    const now = Date.now();
    for (const d of list || []) {
      if (!d || !d.id || games.has(d.id) || !d.state) continue;
      const seat = (s) => s && Object.assign({}, s, { sockets: new Set(), connected: false, goneAt: now });
      const g = Object.assign({}, d, {
        seats: { w: seat(d.seats.w), b: seat(d.seats.b) },
        spectators: new Map(),
        turnStart: d.phase === 'active' ? now : null,
        lastActivity: now
      });
      g.chat.push({ system: true, text: 'The server restarted. The game carries on from here.', at: now });
      games.set(g.id, g);
      n++;
    }
    return n;
  }
});
tables.registerSnapshot(snapshot);
snapshot.restore();
snapshot.start(5000);

// Bring the schema up to date before accepting traffic — a bad DATABASE_URL
// should fail loudly at boot rather than on someone's first sign-in.
db.migrate()
  // There must always be a way in, so ensure an administrator exists.
  .then(() => require('./admin').ensureDefaultAdmin(auth.hashPassword))
  .then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Archon Gaming listening on http://localhost:${PORT}`);
      if (!auth.ALLOWED_DOMAINS.length) {
        console.warn('[config] ALLOWED_EMAIL_DOMAINS is empty — anyone can register.');
      } else {
        console.log(`[config] registration limited to: ${auth.ALLOWED_DOMAINS.join(', ')}`);
      }
      console.log(auth.REQUIRE_INVITE
        ? '[config] joining is by invitation or approved request'
        : '[config] anyone at an allowed domain may register without an invitation');
      // Surface a broken mail setup at boot, not on someone's first sign-up.
      require('./mailer').verify();
    });

    // Voice chat and passkeys need a secure context, which over a network means
    // HTTPS. Serve TLS alongside HTTP when it is switched on.
    if (String(process.env.ENABLE_HTTPS || '').toLowerCase() === 'true') {
      const https = require('https');
      const tls = require('./tls');
      const httpsPort = Number(process.env.HTTPS_PORT) || 3443;
      tls.credentials()
        .then((creds) => {
          const secure = https.createServer(creds, app);
          io.attach(secure);                     // same rooms over either transport
          secure.listen(httpsPort, HOST, () => {
            console.log(`[tls] HTTPS on https://localhost:${httpsPort}`);
            tls.localAddresses().forEach((ip) => console.log(`[tls]   LAN: https://${ip}:${httpsPort}`));
            console.log('[tls] a self-signed certificate warns once per browser; accept it to enable the microphone.');
          });
        })
        .catch((err) => console.error('[tls] could not start HTTPS:', err.message));
    } else {
      console.log('[config] HTTPS disabled — voice chat will only work on localhost. Set ENABLE_HTTPS=true to change that.');
    }
  })
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    console.error('Check DATABASE_URL in .env and that PostgreSQL is running.');
    process.exit(1);
  });
