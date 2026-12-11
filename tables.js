/* Generic multiplayer table manager for every game except chess, which keeps
 * its own implementation because it is two-seat with colours and clocks.
 *
 * The server owns the state. Clients send actions; the engine validates them.
 *
 * An engine is turn-based by default (create / act / view / status). Three
 * optional hooks cover the arcade and party games:
 *
 *   tickMs + tick(state, now)  the table runs a clock while the game is live.
 *                              tick returns 'state' (send everyone their full
 *                              view), 'frame' (send the small moving part,
 *                              from engine.frame) or nothing.
 *   input(state, seat, data)   high-rate input — steering, pen strokes. No
 *                              broadcast follows; it may return { relay } to
 *                              pass something straight to the other screens.
 *   sync(state)                sent to a screen when it opens the table.
 */
'use strict';

const db = require('./db');
const presence = require('./presence');
const media = require('./media');

const ENGINES = {
  uno: require('./games/uno.js'),
  ludo: require('./games/ludo.js'),
  snakes: require('./games/snakes.js'),
  monopoly: require('./games/monopoly.js'),
  snake: require('./games/snake.js'),
  tanks: require('./games/tanks.js'),
  race: require('./games/race.js'),
  bike: require('./games/race.js').bike,
  drag: require('./games/drag.js'),
  trails: require('./games/trails.js'),
  pool: require('./games/pool.js'),
  carrom: require('./games/carrom.js'),
  draw: require('./games/draw.js'),
  quiz: require('./games/quiz.js'),
  anagram: require('./games/anagram.js'),
  hangman: require('./games/hangman.js'),
  checkers: require('./games/checkers.js'),
  reversi: require('./games/reversi.js'),
  connect4: require('./games/connect4.js'),
  dots: require('./games/dots.js'),
  mancala: require('./games/mancala.js'),
  morris: require('./games/morris.js'),
  battleship: require('./games/battleship.js'),
  yahtzee: require('./games/yahtzee.js'),
  hearts: require('./games/hearts.js'),
  bluff: require('./games/bluff.js'),
  memory: require('./games/memory.js'),
  air: require('./games/air.js'),
  football: require('./games/football.js'),
  sumo: require('./games/sumo.js'),
  paddle: require('./games/paddle.js'),
  dogfight: require('./games/dogfight.js'),
  bomb: require('./games/bomb.js'),
  splat: require('./games/splat.js'),
  hill: require('./games/hill.js'),
  bingo: require('./games/bingo.js'),
  crazy8: require('./games/crazy8.js'),
  spades: require('./games/spades.js'),
  holdem: require('./games/holdem.js'),
  gomoku: require('./games/gomoku.js'),
  backgammon: require('./games/backgammon.js'),
  liars: require('./games/liars.js'),
  farkle: require('./games/farkle.js'),
  typing: require('./games/typing.js'),
  oddone: require('./games/oddone.js'),
  blocks: require('./games/blocks.js'),
  golf: require('./games/golf.js'),
  curling: require('./games/curling.js'),
  blobs: require('./games/blobs.js'),
  go: require('./games/go.js')
};

const clean = (s, max) => {
  const str = String(s == null ? '' : s);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 32 && c !== 127) out += str[i];
  }
  return out.trim().slice(0, max);
};

const newId = () => Math.random().toString(36).slice(2, 8).toUpperCase();

// Someone gone this long can be ruled to have left, so the rest can finish.
const ABANDON_MS = 60000;

/** @type {Map<string, object>} */
const tables = new Map();
let io = null;

const init = (server) => { io = server; };

const roomOf = (table) => 'table:' + table.id;

// ------------------------------------------------------------------ views

function tableView(table, seatIndex) {
  const engine = ENGINES[table.game];
  return {
    id: table.id,
    game: table.game,
    gameName: engine.name,
    name: table.name,
    phase: table.phase,
    hostUserId: table.hostUserId,
    minPlayers: engine.minPlayers,
    maxPlayers: engine.maxPlayers,
    seats: table.seats.map((s, i) => ({
      seat: i, name: s.name, userId: s.userId, connected: s.sockets.size > 0,
      awayFor: s.sockets.size === 0 && s.goneAt ? Date.now() - s.goneAt : null
    })),
    abandonMs: ABANDON_MS,
    again: table.again ? [...table.again] : [],
    yourSeat: seatIndex === undefined ? null : seatIndex,
    spectators: [...table.spectators.values()].map((s) => s.name),
    state: table.phase === 'waiting' ? null : engine.view(table.state, seatIndex),
    result: table.result || null,
    chat: table.chat.slice(-80)
  };
}

/** Each seat gets its own view because Uno hands are private. */
function broadcast(table) {
  if (!io) return;
  table.seats.forEach((seat, index) => {
    seat.sockets.forEach((sid) => {
      io.to(sid).emit('table:state', tableView(table, index));
    });
  });
  table.spectators.forEach((spec) => {
    spec.sockets.forEach((sid) => {
      io.to(sid).emit('table:state', tableView(table, undefined));
    });
  });
}

function lobbyView() {
  return [...tables.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 100)
    .map((t) => ({
      id: t.id,
      game: t.game,
      gameName: ENGINES[t.game].name,
      name: t.name,
      phase: t.phase,
      players: t.seats.map((s) => s.name),
      seatsTaken: t.seats.length,
      maxPlayers: ENGINES[t.game].maxPlayers,
      minPlayers: ENGINES[t.game].minPlayers,
      spectators: t.spectators.size
    }));
}

const broadcastLobby = () => io && io.to('lobby').emit('tables:list', lobbyView());

/** Enough about a table to word an invite — name and which game it is. */
function summary(id) {
  const t = tables.get(id);
  if (!t) return null;
  return { id: t.id, name: t.name, game: t.game, gameName: ENGINES[t.game].name };
}

function say(table, text) {
  table.chat.push({ system: true, text, at: Date.now() });
  if (table.chat.length > 200) table.chat = table.chat.slice(-120);
}

/** A line from elsewhere (the shared video, say) into a table's chat. */
function announce(id, text) {
  const table = tables.get(id);
  if (!table) return;
  say(table, text);
  if (io) io.to(roomOf(table)).emit('table:chat', table.chat[table.chat.length - 1]);
}

// ------------------------------------------------------------- lifecycle

function createTable(gameId, opts, user) {
  const engine = ENGINES[gameId];
  if (!engine) return null;
  let id;
  do { id = newId(); } while (tables.has(id));

  const table = {
    id,
    game: gameId,
    name: clean(opts.name, 40) || `${engine.name} ${id}`,
    hostUserId: user.id,
    // what the host chose when opening the table (a circuit, say); the engine vets it
    options: engine.options ? engine.options(opts.options) : null,
    phase: 'waiting',
    seats: [],
    spectators: new Map(),
    state: null,
    result: null,
    chat: [],
    createdAt: Date.now(),
    startedAt: null,
    lastActivity: Date.now()
  };
  tables.set(id, table);
  return table;
}

function startTable(table) {
  const engine = ENGINES[table.game];
  if (table.phase !== 'waiting') return { error: 'Already started.' };
  if (table.seats.length < engine.minPlayers) {
    return { error: `Needs at least ${engine.minPlayers} players.` };
  }
  const seated = table.seats.map((s) => ({ name: s.name, userId: s.userId }));
  table.state = engine.options ? engine.create(seated, table.options) : engine.create(seated);
  table.phase = 'active';
  table.startedAt = Date.now();
  say(table, 'Game started.');
  table.seats.forEach((s) => presence.set(s.userId, 'playing', engine.name));
  startClock(table);
  return { ok: true };
}

// ------------------------------------------------------------------ clock

function stopClock(table) {
  if (table.timer) clearInterval(table.timer);
  table.timer = null;
}

/** Runs an engine's tick for as long as its game is live. */
function startClock(table) {
  const engine = ENGINES[table.game];
  if (!engine.tick || table.timer) return;
  table.timer = setInterval(() => {
    if (table.phase !== 'active') return stopClock(table);
    let changed;
    try {
      changed = engine.tick(table.state, Date.now());
    } catch (err) {
      console.error(`[tables] ${table.game} tick failed:`, err);
      return;
    }
    if (!changed) return;
    if (table.state.over) {
      finishTable(table).then(() => { broadcast(table); broadcastLobby(); });
    } else if (changed === 'frame' && engine.frame) {
      if (io) io.to(roomOf(table)).emit('table:frame', engine.frame(table.state));
    } else {
      broadcast(table);
    }
  }, engine.tickMs);
}

/** End the game. `override` replaces the engine's standings (someone left). */
async function finishTable(table, override) {
  const engine = ENGINES[table.game];
  const st = override || engine.status(table.state);
  stopClock(table);
  table.phase = 'over';
  table.result = st;
  table.again = null;

  // Two players level on points at the top is a draw: nobody is credited with
  // the win. A team game says so itself — a winning pair shares first place
  // without that being a draw.
  const [first, second] = st.standings;
  const shared = !!(first && second && first.place != null && first.place === second.place);
  const tied = st.tied === undefined ? shared : !!st.tied;
  const winner = tied ? null : first;
  st.tied = tied;
  say(table, st.text || (tied ? 'It is a draw.' : winner ? `${winner.name} wins!` : 'Game over.'));
  table.seats.forEach((s) => presence.set(s.userId, 'idle', null));

  try {
    await db.recordMatch({
      game: table.game,
      code: table.id,
      name: table.name,
      players: table.seats.map((s, i) => ({ seat: i, userId: s.userId, name: s.name })),
      standings: st.standings,
      winnerUserId: winner ? winner.userId : null,
      turns: (table.state.log || []).length,
      startedAt: table.startedAt || table.createdAt
    });
  } catch (err) {
    console.error('[tables] could not record match:', err.message);
  }
}

// --------------------------------------------------------------- sockets

function attach(server, socket) {
  const me = socket.data.user;

  const seatIndexOf = (table) => table.seats.findIndex((s) => s.userId === me.id);

  function detach() {
    const table = tables.get(socket.data.tableId);
    socket.data.tableId = null;
    if (!table) return;
    socket.leave(roomOf(table));
    media.leaveRoom(socket, roomOf(table));

    const index = seatIndexOf(table);
    if (index >= 0) {
      const seat = table.seats[index];
      seat.sockets.delete(socket.id);
      // Before the game starts an empty seat is released for someone else.
      if (seat.sockets.size === 0 && table.phase === 'waiting') {
        table.seats.splice(index, 1);
        say(table, `${seat.name} left.`);
      } else if (seat.sockets.size === 0 && table.phase === 'active') {
        seat.goneAt = Date.now();
        say(table, `${seat.name} disconnected. If they are not back within ${ABANDON_MS / 1000} seconds the others can end the game.`);
      }
    } else {
      const spec = table.spectators.get(me.id);
      if (spec) {
        spec.sockets.delete(socket.id);
        if (spec.sockets.size === 0) table.spectators.delete(me.id);
      }
    }
    presence.set(me.id, 'idle', null);
    broadcast(table);
    broadcastLobby();
  }

  socket.on('tables:list', (_p, ack) => {
    if (typeof ack === 'function') ack({ ok: true, tables: lobbyView() });
    else socket.emit('tables:list', lobbyView());
  });

  socket.on('table:create', ({ game, name, options } = {}, ack) => {
    const table = createTable(String(game || ''), { name, options }, me);
    if (!table) return ack && ack({ ok: false, error: 'Unknown game.' });
    say(table, `${me.display_name} opened the table.`);
    broadcastLobby();
    if (typeof ack === 'function') ack({ ok: true, id: table.id, game: table.game });
  });

  socket.on('table:join', ({ tableId } = {}, ack) => {
    const table = tables.get(clean(tableId, 10).toUpperCase());
    if (!table) return ack && ack({ ok: false, error: 'No such table.' });
    const engine = ENGINES[table.game];

    if (socket.data.tableId && socket.data.tableId !== table.id) detach();
    socket.join(roomOf(table));
    socket.data.tableId = table.id;

    let index = seatIndexOf(table);
    if (index < 0 && table.phase === 'waiting' && table.seats.length < engine.maxPlayers) {
      table.seats.push({ userId: me.id, name: me.display_name, sockets: new Set() });
      index = table.seats.length - 1;
      say(table, `${me.display_name} sat down.`);
    }

    if (index >= 0) {
      if (table.seats[index].goneAt && table.phase === 'active') say(table, `${me.display_name} is back.`);
      table.seats[index].goneAt = null;
      table.seats[index].sockets.add(socket.id);
      presence.set(me.id, table.phase === 'active' ? 'playing' : 'idle',
        table.phase === 'active' ? engine.name : null);
    } else {
      let spec = table.spectators.get(me.id);
      if (!spec) { spec = { name: me.display_name, sockets: new Set() }; table.spectators.set(me.id, spec); }
      spec.sockets.add(socket.id);
      presence.set(me.id, 'watching', engine.name);
    }

    table.lastActivity = Date.now();
    if (typeof ack === 'function') ack({ ok: true, seat: index >= 0 ? index : null, game: table.game });
    media.joinRoom(socket, roomOf(table));
    broadcast(table);
    if (table.phase === 'active' && engine.sync) socket.emit('table:relay', engine.sync(table.state));
    broadcastLobby();
  });

  socket.on('table:start', () => {
    const table = tables.get(socket.data.tableId);
    if (!table) return;
    if (table.hostUserId !== me.id && seatIndexOf(table) !== 0) {
      return socket.emit('table:error', 'Only the host can start the game.');
    }
    const r = startTable(table);
    if (r.error) return socket.emit('table:error', r.error);
    broadcast(table);
    broadcastLobby();
  });

  socket.on('table:action', async ({ action } = {}) => {
    const table = tables.get(socket.data.tableId);
    if (!table || table.phase !== 'active') return;
    const index = seatIndexOf(table);
    if (index < 0) return socket.emit('table:error', 'Spectators cannot play.');

    const engine = ENGINES[table.game];
    // One bad move must not take the whole server (and every game) down.
    let result;
    try {
      result = engine.act(table.state, index, action || {});
    } catch (err) {
      console.error(`[tables] ${table.game} act failed:`, err);
      return socket.emit('table:error', 'That move could not be made.');
    }
    if (!result || result.error) return socket.emit('table:error', (result && result.error) || 'That move could not be made.');

    table.state = result.state;
    table.lastActivity = Date.now();
    if (result.relay) io.to(roomOf(table)).emit('table:relay', result.relay);

    if (engine.status(table.state).over) {
      await finishTable(table);
    }
    broadcast(table);
    broadcastLobby();
  });

  // Steering and pen strokes: many a second, so nothing is broadcast back.
  socket.on('table:input', ({ data } = {}) => {
    const table = tables.get(socket.data.tableId);
    if (!table || table.phase !== 'active') return;
    const engine = ENGINES[table.game];
    if (!engine.input) return;
    const index = seatIndexOf(table);
    if (index < 0) return;
    let result;
    try {
      result = engine.input(table.state, index, data);
    } catch (err) {
      return;
    }
    table.lastActivity = Date.now();
    if (result && result.relay) socket.to(roomOf(table)).emit('table:relay', result.relay);
  });

  socket.on('table:chat', ({ text } = {}) => {
    const table = tables.get(socket.data.tableId);
    if (!table) return;
    const body = clean(text, 400);
    if (!body) return;
    const now = Date.now();
    if (now - (socket.data.lastTableChat || 0) < 300) return;
    socket.data.lastTableChat = now;

    const index = seatIndexOf(table);
    table.chat.push({
      system: false,
      name: me.display_name,
      role: index >= 0 ? 'Player' : 'Spectator',
      text: body,
      at: now
    });
    if (table.chat.length > 200) table.chat = table.chat.slice(-120);
    io.to(roomOf(table)).emit('table:chat', table.chat[table.chat.length - 1]);
  });

  // Somebody has been gone for a while: the players still here may end the
  // game instead of waiting on a turn that will never come. Those who left
  // finish last. If one player remains they win; several share first place.
  socket.on('table:claim', async (_p, ack) => {
    const reply = (r) => typeof ack === 'function' && ack(r);
    const table = tables.get(socket.data.tableId);
    if (!table || table.phase !== 'active') return reply({ ok: false, error: 'Nothing to end.' });
    const index = seatIndexOf(table);
    if (index < 0) return reply({ ok: false, error: 'Only players can end the game.' });

    const now = Date.now();
    const gone = table.seats.filter((s) => s.sockets.size === 0 && s.goneAt && now - s.goneAt >= ABANDON_MS);
    if (!gone.length) return reply({ ok: false, error: 'Everyone is still here, or only just left.' });

    const goneIds = new Set(gone.map((s) => s.userId));
    const engine = ENGINES[table.game];
    let base;
    try { base = engine.status(table.state).standings; } catch (err) { base = []; }
    if (!base || !base.length) {
      base = table.seats.map((s, i) => ({ seat: i, name: s.name, userId: s.userId }));
    }
    // Anyone who already finished (a Ludo or UNO winner) keeps their place.
    // Everyone else still here shares the next one; those who left come last.
    const hasPlace = (p) => p.place != null && p.place > 0 && !p.score && p.score !== 0;
    const present = base.filter((p) => !goneIds.has(p.userId));
    const finished = present.filter(hasPlace).sort((a, b) => a.place - b.place);
    const playing = present.filter((p) => !hasPlace(p));
    const standings = []
      .concat(finished.map((p, i) => Object.assign({}, p, { place: i + 1 })))
      .concat(playing.map((p) => Object.assign({}, p, { place: finished.length + 1 })))
      .concat(base.filter((p) => goneIds.has(p.userId))
        .map((p) => Object.assign({}, p, { place: present.length + 1, left: true })));
    const names = gone.map((s) => s.name).join(', ');
    const top = standings.filter((p) => p.place === 1);
    const text = top.length === 1
      ? `${top[0].name} wins: ${names} left the game.`
      : `Game ended early: ${names} left the game.`;

    await finishTable(table, { over: true, standings, reason: 'abandonment', text });
    broadcast(table);
    broadcastLobby();
    reply({ ok: true });
  });

  // Same table, same people, new game. Everyone still here has to agree;
  // seats nobody is in are freed. Too few left and it waits for more.
  socket.on('table:again', (_p, ack) => {
    const reply = (r) => typeof ack === 'function' && ack(r);
    const table = tables.get(socket.data.tableId);
    if (!table || table.phase !== 'over') return reply({ ok: false, error: 'The game is not over.' });
    if (seatIndexOf(table) < 0) return reply({ ok: false, error: 'Only players can start another game.' });

    table.again = table.again || new Set();
    if (table.again.has(me.id)) return reply({ ok: true });
    table.again.add(me.id);
    table.lastActivity = Date.now();

    const present = table.seats.filter((s) => s.sockets.size > 0);
    if (!present.every((s) => table.again.has(s.userId))) {
      say(table, `${me.display_name} wants to play again.`);
    } else {
      table.seats = present;
      table.seats.forEach((s) => { s.goneAt = null; });
      table.again = null;
      table.result = null;
      table.state = null;
      table.phase = 'waiting';
      const engine = ENGINES[table.game];
      if (table.seats.length >= engine.minPlayers) {
        startTable(table);
      } else {
        say(table, `Back to the waiting room: ${engine.name} needs at least ${engine.minPlayers} players.`);
      }
    }
    broadcast(table);
    broadcastLobby();
    reply({ ok: true });
  });

  socket.on('table:leave', () => detach());
  socket.on('disconnect', () => detach());
}

// Drop stale tables so memory does not grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [id, t] of tables) {
    const viewers = t.seats.reduce((n, s) => n + s.sockets.size, 0) +
      [...t.spectators.values()].reduce((n, s) => n + s.sockets.size, 0);
    if (viewers === 0 && now - t.lastActivity > 30 * 60000) {
      stopClock(t);
      tables.delete(id);
      broadcastLobby();
    }
  }
}, 60000);

// ---------------------------------------------------------------- snapshot

/* Turn-based tables are saved to disk and restored on boot (snapshot.js).
 * Real-time games are not: their state is tied to a running clock, and a race
 * resumed minutes later is no race. */
function registerSnapshot(snapshot) {
  snapshot.register('tables', {
    dump() {
      return [...tables.values()]
        .filter((t) => !ENGINES[t.game].tick)
        .map((t) => ({
          id: t.id, game: t.game, name: t.name, hostUserId: t.hostUserId, options: t.options,
          phase: t.phase, seats: t.seats.map((s) => ({ userId: s.userId, name: s.name })),
          state: t.state, result: t.result, chat: t.chat.slice(-80),
          createdAt: t.createdAt, startedAt: t.startedAt
        }));
    },
    restore(list) {
      let n = 0;
      const now = Date.now();
      for (const d of list || []) {
        if (!d || !d.id || tables.has(d.id) || !ENGINES[d.game] || ENGINES[d.game].tick) continue;
        const t = Object.assign({}, d, {
          // a waiting room refills itself as people come back
          seats: d.phase === 'waiting' ? []
            : d.seats.map((s) => ({ userId: s.userId, name: s.name, sockets: new Set(), goneAt: now })),
          spectators: new Map(),
          again: null,
          timer: null,
          lastActivity: now
        });
        t.chat.push({ system: true, text: 'The server restarted. The game carries on from here.', at: now });
        tables.set(t.id, t);
        n++;
      }
      return n;
    }
  });
}

module.exports = { init, attach, lobbyView, summary, announce, registerSnapshot, ENGINES };
