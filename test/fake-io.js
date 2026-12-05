/* Just enough of socket.io's server API to drive media.js and tables.js in a
 * test: rooms, emit, to(room).emit, acks, and the adapter's delete-room event.
 * Never connects anywhere. */
'use strict';

// Never let a test reach a real database, whatever .env says.
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/none';

class FakeIO {
  constructor() {
    this.sockets = new Map();
    this.rooms = new Map();
    this.adapterHandlers = {};
    const self = this;
    this.sockets_ = { sockets: this.sockets };
    this.ofNs = { adapter: { on(ev, fn) { self.adapterHandlers[ev] = fn; } } };
  }
  of() { return this.ofNs; }
  to(room) {
    return { emit: (ev, data) => this.deliver(room, ev, data, null) };
  }
  deliver(room, ev, data, except) {
    for (const id of this.rooms.get(room) || []) {
      if (id === except) continue;
      const s = this.sockets.get(id);
      if (s) s.received.push([ev, data]);
    }
  }
}

let nextId = 1;
class FakeSocket {
  constructor(io, data) {
    this.io = io;
    this.id = 's' + nextId++;
    this.data = Object.assign({}, data);
    this.connected = true;
    this.handlers = {};
    this.received = [];
    io.sockets.set(this.id, this);
    this.join(this.id);
  }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  emit(ev, data) { this.received.push([ev, data]); }
  join(room) {
    if (!this.io.rooms.has(room)) this.io.rooms.set(room, new Set());
    this.io.rooms.get(room).add(this.id);
  }
  leave(room) {
    const r = this.io.rooms.get(room);
    if (!r) return;
    r.delete(this.id);
    if (!r.size) {
      this.io.rooms.delete(room);
      if (this.io.adapterHandlers['delete-room']) this.io.adapterHandlers['delete-room'](room);
    }
  }
  to(room) { return { emit: (ev, data) => this.io.deliver(room, ev, data, this.id) }; }
  /** Call our handlers for `ev` as if the client sent it; resolves with the ack. */
  fire(ev, payload) {
    return new Promise((resolve) => {
      const fns = this.handlers[ev] || [];
      let acked = false;
      const ack = (r) => { if (!acked) { acked = true; resolve(r); } };
      Promise.all(fns.map((fn) => fn(payload, ack))).then(() => setTimeout(() => ack(undefined), 0));
    });
  }
  disconnect() {
    this.connected = false;
    for (const fn of this.handlers.disconnect || []) fn();
    for (const room of [...this.io.rooms.keys()]) this.leave(room);
  }
  /** The last payload received for `ev`. */
  last(ev) {
    for (let i = this.received.length - 1; i >= 0; i--) if (this.received[i][0] === ev) return this.received[i][1];
    return undefined;
  }
  all(ev) { return this.received.filter((r) => r[0] === ev).map((r) => r[1]); }
}

module.exports = { FakeIO, FakeSocket };
