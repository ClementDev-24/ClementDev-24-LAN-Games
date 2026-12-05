/* Global presence: who is online, and what they are doing.
 *
 * A user is online while they hold at least one socket. Status is derived from
 * the room they are in, so it updates itself as people move between games.
 */
'use strict';

const db = require('./db');

const ONLINE_ROOM = 'presence';

/** userId -> { user, sockets:Set<socketId>, status, detail, since } */
const online = new Map();

let io = null;
let flushTimer = null;

function init(server) { io = server; }

/** Coalesce bursts (a page load touches presence several times). */
function schedule() {
  if (!io || flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    io.to(ONLINE_ROOM).emit('presence:list', list());
  }, 120);
}

function list() {
  return [...online.values()]
    .map((e) => ({
      id: e.user.id,
      name: e.user.display_name,
      rating: e.user.rating,
      status: e.status,
      detail: e.detail || null,
      since: e.since
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function connect(socket) {
  const user = socket.data.user;
  if (!user) return;
  socket.join(ONLINE_ROOM);

  let entry = online.get(user.id);
  if (!entry) {
    entry = { user, sockets: new Set(), status: 'idle', detail: null, since: Date.now() };
    online.set(user.id, entry);
  }
  entry.user = user;
  entry.sockets.add(socket.id);
  schedule();
}

function disconnect(socket) {
  const user = socket.data.user;
  if (!user) return;
  const entry = online.get(user.id);
  if (!entry) return;
  entry.sockets.delete(socket.id);
  if (entry.sockets.size === 0) {
    online.delete(user.id);
    db.touchLastSeen(user.id).catch((err) => console.error('[presence] touchLastSeen:', err.message));
  } else if (entry.status !== 'idle') {
    // their remaining tab may not be in that game; the next set() corrects it
    entry.status = 'idle';
    entry.detail = null;
  }
  schedule();
}

/** status: 'idle' | 'playing' | 'watching' */
function set(userId, status, detail) {
  const entry = online.get(userId);
  if (!entry) return;
  if (entry.status === status && entry.detail === detail) return;
  entry.status = status;
  entry.detail = detail || null;
  entry.since = Date.now();
  schedule();
}

const isOnline = (userId) => online.has(userId);

/** Push an event to every socket a user currently holds (all their tabs). */
function emitTo(userId, event, payload) {
  const entry = online.get(userId);
  if (!entry || !io) return false;
  entry.sockets.forEach((sid) => io.to(sid).emit(event, payload));
  return true;
}

module.exports = { init, connect, disconnect, set, list, isOnline, emitTo, ONLINE_ROOM };
