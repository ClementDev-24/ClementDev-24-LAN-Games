/* Live games survive a restart.
 *
 * Games and tables live in memory. Every few seconds, and once more on a clean
 * shutdown, their state is written to .state/live.json. On boot it is read
 * back, so a deploy or a crash costs players a short reconnect, not the game.
 *
 * Writes go to a temporary file that is then renamed over the old one, so a
 * crash in the middle of a write never leaves a half-written snapshot.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DIR = process.env.STATE_DIR || path.join(__dirname, '.state');
const FILE = path.join(DIR, 'live.json');
const VERSION = 1;

const sources = new Map();      // name -> { dump(): any, restore(data): number }
let timer = null;

/** Register something to persist, e.g. register('chess', { dump, restore }). */
function register(name, source) { sources.set(name, source); }

function saveNow() {
  const out = { version: VERSION, savedAt: Date.now(), parts: {} };
  for (const [name, src] of sources) {
    try { out.parts[name] = src.dump(); }
    catch (err) { console.error(`[snapshot] could not dump ${name}:`, err.message); }
  }
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out));
    fs.renameSync(tmp, FILE);
  } catch (err) {
    console.error('[snapshot] could not write:', err.message);
  }
}

/** Read the last snapshot back into every registered source. */
function restore() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[snapshot] unreadable, starting fresh:', err.message);
    return;
  }
  if (!data || data.version !== VERSION || !data.parts) return;
  // A snapshot from long ago is more confusing than helpful.
  if (Date.now() - data.savedAt > 6 * 3600000) return;
  for (const [name, src] of sources) {
    if (!data.parts[name]) continue;
    try {
      const n = src.restore(data.parts[name]);
      if (n) console.log(`[snapshot] restored ${n} ${name} game${n === 1 ? '' : 's'}`);
    } catch (err) {
      console.error(`[snapshot] could not restore ${name}:`, err.message);
    }
  }
}

/** Save every `ms`, and on SIGINT/SIGTERM before exiting. */
function start(ms = 5000) {
  if (timer) return;
  timer = setInterval(saveNow, ms);
  timer.unref();
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    saveNow();
    console.log(`[snapshot] saved live games on ${signal}`);
    process.exit(0);
  };
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
}

module.exports = { register, restore, start, saveNow, FILE };
