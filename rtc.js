/* Voice-chat signalling for in-game calls.
 *
 * The server never touches audio — it only relays WebRTC offers, answers and
 * ICE candidates between players who are provably in the same game room. Media
 * flows peer to peer in a small mesh, which is fine for the table sizes here
 * (2 for chess, up to 6 for UNO).
 *
 * A socket's voice room is derived from the room it is already playing in, so
 * nobody can talk their way into a call they are not part of.
 */
'use strict';

const crypto = require('crypto');
const presence = require('./presence');

/** roomKey -> Map<socketId, { userId, name, muted }> */
const calls = new Map();

/* Calls started from a direct message rather than a game. The room exists as
 * soon as somebody rings, and only the people who were invited may accept, so
 * a room id on its own is not enough to get into a conversation. */
const invites = new Map();   // roomId -> { from, fromName, invited:Set<userId>, at }

const MAX_PARTY = 8;         // the mesh stays comfortable up to about this many
const RING_TIMEOUT = 60000;  // unanswered invitations expire

const newRoomId = () => 'call:' + crypto.randomBytes(9).toString('base64url');

let io = null;
const init = (server) => { io = server; };

/** An invited call wins; otherwise voice follows the game the socket is in. */
function roomKeyFor(socket) {
  if (socket.data.callRoom) return socket.data.callRoom;
  if (socket.data.gameId) return 'game:' + socket.data.gameId;
  if (socket.data.tableId) return 'table:' + socket.data.tableId;
  return null;
}

/** Drop invitations nobody ever answered, so the map cannot grow forever. */
function sweepInvites() {
  const cutoff = Date.now() - RING_TIMEOUT;
  invites.forEach((inv, id) => {
    if (inv.at < cutoff && !calls.has(id)) invites.delete(id);
  });
}

const rosterOf = (key) => {
  const room = calls.get(key);
  if (!room) return [];
  return [...room.entries()].map(([id, p]) => ({ id, userId: p.userId, name: p.name, muted: p.muted }));
};

/** Tell everyone in the game room (callers and non-callers) who is on the call. */
function broadcastRoster(key) {
  if (!io) return;
  const roster = rosterOf(key);

  // An invited call has no socket.io room behind it, so tell its members directly.
  if (key.startsWith('call:')) {
    const room = calls.get(key);
    if (room) room.forEach((_p, id) => io.to(id).emit('rtc:roster', { roster, roomId: key }));
    return;
  }
  const gameRoom = key.startsWith('game:') ? key.slice(5) : key;
  io.to(gameRoom).emit('rtc:roster', { roster });
}

function leave(socket, silent) {
  const key = socket.data.voiceRoom;
  socket.data.callRoom = null;          // an invited call ends when you leave it
  if (!key) return;
  const room = calls.get(key);
  socket.data.voiceRoom = null;
  if (!room) return;

  room.delete(socket.id);
  if (room.size === 0) {
    calls.delete(key);
    invites.delete(key);                // last one out closes the invitation
  }

  if (!silent && io) {
    room.forEach((_p, id) => io.to(id).emit('rtc:peer-left', { id: socket.id }));
  }
  broadcastRoster(key);
}

function attach(server, socket) {
  const user = socket.data.user;

  socket.on('rtc:join', (_payload, ack) => {
    const key = roomKeyFor(socket);
    if (!key) return ack && ack({ ok: false, error: 'Join a game before starting a call.' });

    if (socket.data.voiceRoom && socket.data.voiceRoom !== key) leave(socket);

    let room = calls.get(key);
    if (!room) { room = new Map(); calls.set(key, room); }

    // Existing peers, handed to the newcomer so it can send them offers.
    const peers = [...room.entries()].map(([id, p]) => ({ id, userId: p.userId, name: p.name, muted: p.muted }));

    room.set(socket.id, { userId: user.id, name: user.display_name, muted: false });
    socket.data.voiceRoom = key;

    // Only the newcomer initiates, which avoids two peers offering at once.
    peers.forEach((p) => {
      io.to(p.id).emit('rtc:peer-joined', { id: socket.id, userId: user.id, name: user.display_name });
    });

    if (typeof ack === 'function') ack({ ok: true, peers, self: socket.id });
    broadcastRoster(key);
  });

  socket.on('rtc:signal', ({ to, data } = {}) => {
    const key = socket.data.voiceRoom;
    if (!key || !to || !data) return;
    const room = calls.get(key);
    // Refuse to relay to anyone who is not in this same call.
    if (!room || !room.has(to) || !room.has(socket.id)) return;
    io.to(to).emit('rtc:signal', { from: socket.id, data });
  });

  socket.on('rtc:state', ({ muted } = {}) => {
    const key = socket.data.voiceRoom;
    if (!key) return;
    const room = calls.get(key);
    const me = room && room.get(socket.id);
    if (!me) return;
    me.muted = !!muted;
    broadcastRoster(key);
  });

  socket.on('rtc:leave', () => leave(socket));
  socket.on('disconnect', () => {
    // ringing somebody and then closing the tab must not leave them ringing
    invites.forEach((inv, roomId) => {
      if (inv.from !== user.id || calls.has(roomId)) return;
      inv.invited.forEach((id) => presence.emitTo(id, 'call:cancelled', { roomId }));
      invites.delete(roomId);
    });
    leave(socket);
  });

  // ------------------------------------------------ calls started from a DM

  /* Ring one person for a voice call, or several for a group call. The caller
   * is put in the room straight away so the first person to accept has someone
   * to connect to. */
  socket.on('call:start', ({ to } = {}, ack) => {
    sweepInvites();
    const ids = (Array.isArray(to) ? to : [to])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0 && n !== user.id);
    const unique = [...new Set(ids)];

    if (!unique.length) return ack && ack({ ok: false, error: 'Nobody to call.' });
    if (unique.length + 1 > MAX_PARTY) {
      return ack && ack({ ok: false, error: `A call holds up to ${MAX_PARTY} people.` });
    }

    const roomId = newRoomId();
    invites.set(roomId, {
      from: user.id, fromName: user.display_name,
      invited: new Set(unique), at: Date.now()
    });
    socket.data.callRoom = roomId;

    const reached = unique.filter((id) => presence.emitTo(id, 'call:incoming', {
      roomId,
      from: user.id,
      fromName: user.display_name,
      group: unique.length > 1,
      party: unique.length + 1
    }));

    if (typeof ack === 'function') {
      ack({ ok: true, roomId, ringing: reached.length, offline: unique.length - reached.length });
    }
  });

  socket.on('call:accept', ({ roomId } = {}, ack) => {
    const inv = invites.get(roomId);
    if (!inv || !inv.invited.has(user.id)) {
      return ack && ack({ ok: false, error: 'That call has already ended.' });
    }
    socket.data.callRoom = roomId;
    presence.emitTo(inv.from, 'call:accepted', {
      roomId, userId: user.id, name: user.display_name
    });
    // everyone else who was rung can stop ringing for a one-to-one call
    if (inv.invited.size === 1) {
      inv.invited.forEach((id) => {
        if (id !== user.id) presence.emitTo(id, 'call:cancelled', { roomId });
      });
    }
    if (typeof ack === 'function') ack({ ok: true, roomId });
  });

  socket.on('call:decline', ({ roomId } = {}) => {
    const inv = invites.get(roomId);
    if (!inv || !inv.invited.has(user.id)) return;
    presence.emitTo(inv.from, 'call:declined', {
      roomId, userId: user.id, name: user.display_name
    });
  });

  /** The caller giving up before anyone answered. */
  socket.on('call:cancel', ({ roomId } = {}) => {
    const inv = invites.get(roomId);
    if (!inv || inv.from !== user.id) return;
    inv.invited.forEach((id) => presence.emitTo(id, 'call:cancelled', { roomId }));
    invites.delete(roomId);
    if (socket.data.callRoom === roomId) leave(socket);
  });

  /** Pull more people into a call that is already running. */
  socket.on('call:invite', ({ roomId, to } = {}, ack) => {
    const inv = invites.get(roomId);
    const room = calls.get(roomId);
    if (!inv || !room || !room.has(socket.id)) {
      return ack && ack({ ok: false, error: 'You are not on that call.' });
    }
    const ids = (Array.isArray(to) ? to : [to])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0 && n !== user.id && !inv.invited.has(n));

    if (room.size + ids.length > MAX_PARTY) {
      return ack && ack({ ok: false, error: `A call holds up to ${MAX_PARTY} people.` });
    }
    ids.forEach((id) => {
      inv.invited.add(id);
      presence.emitTo(id, 'call:incoming', {
        roomId, from: user.id, fromName: user.display_name, group: true, party: room.size + 1
      });
    });
    if (typeof ack === 'function') ack({ ok: true, ringing: ids.length });
  });
}

module.exports = { init, attach, rosterOf };
