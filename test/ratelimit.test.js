'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const limit = require('../ratelimit');

test('blocks after max hits and reports a wait', () => {
  const key = 'k:' + Math.random();
  for (let i = 0; i < 3; i++) {
    assert.equal(limit.blocked(key, 3, 60000), 0);
    limit.hit(key, 60000);
  }
  const wait = limit.blocked(key, 3, 60000);
  assert.ok(wait > 0 && wait <= 60);
  limit.clear(key);
  assert.equal(limit.blocked(key, 3, 60000), 0);
});

test('hits age out of the window', async () => {
  const key = 'k:' + Math.random();
  limit.hit(key, 50);
  limit.hit(key, 50);
  assert.ok(limit.blocked(key, 2, 50) > 0);
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(limit.blocked(key, 2, 50), 0);
});

test('perIp middleware answers 429 once the ceiling is reached', () => {
  const mw = limit.perIp('t' + Math.random(), 2, 60000);
  const req = { ip: '10.0.0.9' };
  let passed = 0, status = null, headers = {};
  const res = {
    set(k, v) { headers[k] = v; return this; },
    status(c) { status = c; return this; },
    json() { return this; }
  };
  for (let i = 0; i < 3; i++) mw(req, res, () => passed++);
  assert.equal(passed, 2);
  assert.equal(status, 429);
  assert.ok(Number(headers['Retry-After']) > 0);
});
