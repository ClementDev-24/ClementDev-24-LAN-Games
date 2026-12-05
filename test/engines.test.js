'use strict';
/* Every engine must shrug off malformed input: a thrown error inside a socket
 * handler used to be able to take the whole server down. */
const test = require('node:test');
const assert = require('node:assert/strict');
require('./fake-io');                 // keeps db.js away from any real database
const { ENGINES } = require('../tables');
const Chess = require('../public/chess-engine.js');

const JUNK = [null, 'x', 42, [], {}, { type: null }, { type: {} }, { type: 'play', card: {} },
  { type: 'move', piece: '__proto__' }, { type: 'buy', index: 1e9 }, { type: 'guess', letter: null },
  { type: 'answer', choice: 'constructor' }, { type: 'shoot', angle: NaN, power: Infinity }];

for (const [id, engine] of Object.entries(ENGINES)) {
  test(`${id}: junk actions never throw, and state survives JSON`, () => {
    const seats = [{ name: 'a', userId: 1 }, { name: 'b', userId: 2 }];
    let st = engine.options ? engine.create(seats, engine.options({})) : engine.create(seats);
    for (const a of JUNK) {
      for (const seat of [0, 1, 7, -1]) {
        const r = engine.act(st, seat, a);
        if (r && r.state) st = r.state;
        if (engine.input) engine.input(st, seat, a);
      }
    }
    engine.view(st, 0);
    engine.view(st, undefined);
    const status = engine.status(st);
    assert.ok(Array.isArray(status.standings));
    if (!engine.tick) {
      const copy = JSON.parse(JSON.stringify(st));
      engine.view(copy, 0);
    }
  });
}

test('chess state survives JSON and keeps playing', () => {
  const s = Chess.newGame();
  const r = Chess.move(s, 'e2', 'e4', 'q');
  const copy = JSON.parse(JSON.stringify(r.state));
  assert.ok(Chess.move(copy, 'e7', 'e5', 'q'));
});
