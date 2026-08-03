/* Generic multiplayer table manager for the turn-based games (uno, ludo,
 * snakes). Chess keeps its own implementation because it is two-seat with
 * colours and clocks; everything here is seat-indexed and turn-driven.
 *
 * The server owns the state. Clients send actions; the engine validates them.
 */
'use strict';

const db = require('./db');
const presence = require('./presence');

const ENGINES = {
  uno: require('./games/uno.js'),
  ludo: require('./games/ludo.js'),
  snakes: require('./games/snakes.js')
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
      seat: i, name: s.name, userId: s.userId, connected: s.sockets.size > 0
    })),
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

function say(table, text) {
  table.chat.push({ system: true, text, at: Date.now() });
  if (table.chat.length > 200) table.chat = table.chat.slice(-120);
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
  table.state = engine.create(table.seats.map((s) => ({ name: s.name, userId: s.userId })));
  table.phase = 'active';
  table.startedAt = Date.now();
  say(table, 'Game started.');
  table.seats.forEach((s) => presence.set(s.userId, 'playing', engine.name));
  return { ok: true };
}

async function finishTable(table) {
  const engine = ENGINES[table.game];
  const st = engine.status(table.state);
  table.phase = 'over';
  table.result = st;

  const winner = st.standings[0];
  say(table, winner ? `${winner.name} wins!` : 'Game over.');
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

    const index = seatIndexOf(table);
    if (index >= 0) {
      const seat = table.seats[index];
      seat.sockets.delete(socket.id);
      // Before the game starts an empty seat is released for someone else.
      if (seat.sockets.size === 0 && table.phase === 'waiting') {
        table.seats.splice(index, 1);
        say(table, `${seat.name} left.`);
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

  socket.on('table:create', ({ game, name } = {}, ack) => {
    const table = createTable(String(game || ''), { name }, me);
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
    broadcast(table);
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
    const result = engine.act(table.state, index, action || {});
    if (result.error) return socket.emit('table:error', result.error);

    table.state = result.state;
    table.lastActivity = Date.now();

    if (engine.status(table.state).over) {
      await finishTable(table);
    }
    broadcast(table);
    broadcastLobby();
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
      tables.delete(id);
      broadcastLobby();
    }
  }
}, 60000);

module.exports = { init, attach, lobbyView, ENGINES };
