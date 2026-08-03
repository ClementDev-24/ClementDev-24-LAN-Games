/* PostgreSQL access layer: pool, schema migration and the queries the app needs. */
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000
});

pool.on('error', (err) => console.error('[db] idle client error:', err.message));

const query = (text, params) => pool.query(text, params);

// ------------------------------------------------------------------ schema

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT,
  rating        INTEGER NOT NULL DEFAULT 1200,
  settings      JSONB  NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

-- One row per registered passkey. A user may enrol several devices.
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    BYTEA NOT NULL,
  counter       BIGINT NOT NULL DEFAULT 0,
  transports    TEXT[],
  label         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_webauthn_user ON webauthn_credentials(user_id);

-- Session tokens are stored hashed, so a database leak cannot be replayed.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Short-lived WebAuthn challenges, keyed by a browser-held handle.
CREATE TABLE IF NOT EXISTS webauthn_challenges (
  handle     TEXT PRIMARY KEY,
  challenge  TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  id                SERIAL PRIMARY KEY,
  code              TEXT NOT NULL,
  name              TEXT,
  white_user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  black_user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  white_name        TEXT NOT NULL,
  black_name        TEXT NOT NULL,
  result            TEXT,
  reason            TEXT,
  moves             JSONB NOT NULL DEFAULT '[]'::jsonb,
  final_fen         TEXT,
  base_minutes      INTEGER NOT NULL,
  increment_seconds INTEGER NOT NULL,
  white_rating_before INTEGER, white_rating_after INTEGER,
  black_rating_before INTEGER, black_rating_after INTEGER,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_games_white ON games(white_user_id);
CREATE INDEX IF NOT EXISTS idx_games_black ON games(black_user_id);
CREATE INDEX IF NOT EXISTS idx_games_ended ON games(ended_at DESC);

-- Email verification was added after the fact. Accounts that already existed
-- were created before there was anything to verify, so they are grandfathered
-- in — adding the feature must not lock out every existing user. Only the
-- first run takes this branch; new sign-ups start unverified as intended.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'email_verified'
  ) THEN
    ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT false;
    UPDATE users SET email_verified = true;
  END IF;
END $$;

-- Administrators can invite people and approve access requests.
-- is_active lets an admin switch someone off without deleting their history.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Someone who signed up on the create-account page has an account from the
-- start, but cannot sign in until an administrator approves it. Existing rows
-- default to true so nobody already using the server is locked out by this.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_approved BOOLEAN NOT NULL DEFAULT true;

-- Someone with an organisation address asking to be let in.
CREATE TABLE IF NOT EXISTS access_requests (
  id           SERIAL PRIMARY KEY,
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL,
  note         TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  decided_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only one outstanding request per address.
CREATE UNIQUE INDEX IF NOT EXISTS idx_request_pending
  ON access_requests(email) WHERE status = 'pending';

-- An invitation proves the address works, so accepting one skips the OTP step.
CREATE TABLE IF NOT EXISTS invitations (
  id          SERIAL PRIMARY KEY,
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  invited_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_invite_email ON invitations(email);

-- One-time passcodes for sign-up verification and password reset. The code is
-- a credential, so only its SHA-256 is kept, and attempts are counted so a
-- six-digit code cannot be brute forced.
CREATE TABLE IF NOT EXISTS email_otps (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_otp_lookup ON email_otps(user_id, purpose, consumed_at);

-- Password reset tokens. Stored hashed and single-use, like sessions.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id);

-- Person-to-person chat, independent of any game room.
CREATE TABLE IF NOT EXISTS dm_messages (
  id           SERIAL PRIMARY KEY,
  sender_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body         TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_dm_pair ON dm_messages(sender_id, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dm_inbox ON dm_messages(recipient_id, read_at);

-- Results for the non-chess games (uno, ludo, snakes). Chess keeps its own
-- table because it stores colour-specific columns and Elo.
CREATE TABLE IF NOT EXISTS matches (
  id         SERIAL PRIMARY KEY,
  game       TEXT NOT NULL,
  code       TEXT NOT NULL,
  name       TEXT,
  players    JSONB NOT NULL DEFAULT '[]'::jsonb,
  standings  JSONB NOT NULL DEFAULT '[]'::jsonb,
  winner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  turns      INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_matches_game ON matches(game, ended_at DESC);
CREATE INDEX IF NOT EXISTS idx_matches_winner ON matches(winner_user_id);

-- Each game keeps its own board, and an administrator can clear any of them.
-- A reset records a moment rather than deleting anything: the board counts only
-- what was played after it, so match history survives and a reset cannot lose
-- data. One row per game, absent until that board has been reset at least once.
CREATE TABLE IF NOT EXISTS scoreboard_resets (
  game     TEXT PRIMARY KEY,
  reset_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reset_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
`;

async function migrate() {
  await query(SCHEMA);
  // Housekeeping: drop expired sessions and challenges on boot.
  await query('DELETE FROM sessions WHERE expires_at < now()');
  await query('DELETE FROM webauthn_challenges WHERE expires_at < now()');
}

// ------------------------------------------------------------------ users

const publicUser = (row) => row && ({
  id: row.id,
  email: row.email,
  name: row.display_name,
  rating: row.rating,
  verified: row.email_verified === true,
  isAdmin: row.is_admin === true,
  settings: row.settings || {}
});

async function createUser({ email, name, passwordHash, approved = true }) {
  const { rows } = await query(
    `INSERT INTO users (email, display_name, password_hash, is_approved)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [email, name, passwordHash, approved !== false]
  );
  return rows[0];
}

const findUserByEmail = (email) =>
  query('SELECT * FROM users WHERE email = $1', [email]).then((r) => r.rows[0] || null);

const findUserById = (id) =>
  query('SELECT * FROM users WHERE id = $1', [id]).then((r) => r.rows[0] || null);

const touchLogin = (id) =>
  query('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);

const saveSettings = (id, settings) =>
  query('UPDATE users SET settings = $2 WHERE id = $1 RETURNING settings', [id, settings])
    .then((r) => r.rows[0].settings);

// ------------------------------------------------------------------ games

async function recordGame(g) {
  const { rows } = await query(
    `INSERT INTO games (code, name, white_user_id, black_user_id, white_name, black_name,
                        result, reason, moves, final_fen, base_minutes, increment_seconds,
                        white_rating_before, white_rating_after,
                        black_rating_before, black_rating_after, started_at, ended_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
     RETURNING id`,
    [g.code, g.name, g.whiteUserId, g.blackUserId, g.whiteName, g.blackName,
     g.result, g.reason, JSON.stringify(g.moves), g.finalFen, g.baseMinutes, g.incrementSeconds,
     g.whiteRatingBefore, g.whiteRatingAfter, g.blackRatingBefore, g.blackRatingAfter,
     new Date(g.startedAt)]
  );
  return rows[0].id;
}

const setRating = (userId, rating) =>
  query('UPDATE users SET rating = $2 WHERE id = $1', [userId, rating]);

/** Leaderboard: rating plus W/D/L derived from completed games. */
function leaderboard(limit = 50) {
  return query(
    `SELECT u.id, u.display_name AS name, u.email, u.rating,
       COUNT(g.id)                                        AS played,
       COUNT(*) FILTER (WHERE (g.white_user_id = u.id AND g.result = '1-0')
                           OR (g.black_user_id = u.id AND g.result = '0-1')) AS wins,
       COUNT(*) FILTER (WHERE g.result = '1/2-1/2')       AS draws,
       COUNT(*) FILTER (WHERE (g.white_user_id = u.id AND g.result = '0-1')
                           OR (g.black_user_id = u.id AND g.result = '1-0')) AS losses
     FROM users u
     LEFT JOIN games g
       ON (g.white_user_id = u.id OR g.black_user_id = u.id) AND g.result IS NOT NULL
     GROUP BY u.id
     ORDER BY u.rating DESC, wins DESC, u.display_name ASC
     LIMIT $1`,
    [limit]
  ).then((r) => r.rows.map((x) => ({
    id: x.id, name: x.name, rating: x.rating,
    played: Number(x.played), wins: Number(x.wins),
    draws: Number(x.draws), losses: Number(x.losses)
  })));
}

function gameHistory(userId, limit = 30) {
  return query(
    `SELECT id, code, name, white_name, black_name, result, reason,
            base_minutes, increment_seconds, ended_at,
            white_user_id, black_user_id,
            white_rating_after, black_rating_after,
            jsonb_array_length(moves) AS move_count
     FROM games
     WHERE (white_user_id = $1 OR black_user_id = $1) AND result IS NOT NULL
     ORDER BY ended_at DESC LIMIT $2`,
    [userId, limit]
  ).then((r) => r.rows);
}

const recentGames = (limit = 20) =>
  query(
    `SELECT id, code, name, white_name, black_name, result, reason, ended_at,
            jsonb_array_length(moves) AS move_count
     FROM games WHERE result IS NOT NULL ORDER BY ended_at DESC LIMIT $1`,
    [limit]
  ).then((r) => r.rows);

// ------------------------------------------------------ invitations & access

const createInvitation = (email, tokenHash, invitedBy, expiresAt) =>
  query(
    `INSERT INTO invitations (email, token_hash, invited_by, expires_at)
     VALUES ($1,$2,$3,$4) RETURNING id, created_at, expires_at`,
    [email, tokenHash, invitedBy, expiresAt]
  ).then((r) => r.rows[0]);

/** A usable invitation: not accepted, not expired. */
const findInvitation = (tokenHash) =>
  query(
    `SELECT * FROM invitations
     WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()`,
    [tokenHash]
  ).then((r) => r.rows[0] || null);

const acceptInvitation = (id) =>
  query('UPDATE invitations SET accepted_at = now() WHERE id = $1 AND accepted_at IS NULL RETURNING id', [id])
    .then((r) => r.rowCount === 1);

/** Is there an outstanding invitation for this address at all? */
const hasOpenInvitation = (email) =>
  query(
    `SELECT 1 FROM invitations
     WHERE email = $1 AND accepted_at IS NULL AND expires_at > now() LIMIT 1`,
    [email]
  ).then((r) => r.rowCount > 0);

const listInvitations = (limit = 100) =>
  query(
    `SELECT i.id, i.email, i.created_at, i.expires_at, i.accepted_at, u.display_name AS invited_by
     FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
     ORDER BY i.created_at DESC LIMIT $1`,
    [limit]
  ).then((r) => r.rows);

const revokeInvitation = (id) =>
  query('DELETE FROM invitations WHERE id = $1 AND accepted_at IS NULL', [id])
    .then((r) => r.rowCount === 1);

const createAccessRequest = (email, name, note) =>
  query(
    `INSERT INTO access_requests (email, display_name, note) VALUES ($1,$2,$3)
     ON CONFLICT DO NOTHING RETURNING id`,
    [email, name, note]
  ).then((r) => r.rows[0] || null);

const listAccessRequests = (status) =>
  query(
    `SELECT r.*, u.display_name AS decided_by_name
     FROM access_requests r LEFT JOIN users u ON u.id = r.decided_by
     WHERE ($1::text IS NULL OR r.status = $1)
     ORDER BY r.created_at DESC LIMIT 200`,
    [status || null]
  ).then((r) => r.rows);

const findAccessRequest = (id) =>
  query('SELECT * FROM access_requests WHERE id = $1', [id]).then((r) => r.rows[0] || null);

const decideAccessRequest = (id, status, adminId) =>
  query(
    `UPDATE access_requests SET status = $2, decided_by = $3, decided_at = now()
     WHERE id = $1 AND status = 'pending' RETURNING *`,
    [id, status, adminId]
  ).then((r) => r.rows[0] || null);

const approvedRequestFor = (email) =>
  query(
    "SELECT 1 FROM access_requests WHERE email = $1 AND status = 'approved' LIMIT 1",
    [email]
  ).then((r) => r.rowCount > 0);

/* Let a self-registered account in. The administrator's decision stands in for
 * the emailed code, so the address counts as confirmed from here on. */
const approveUser = (userId) =>
  query(
    `UPDATE users SET is_approved = true, email_verified = true
     WHERE id = $1 RETURNING *`,
    [userId]
  ).then((r) => r.rows[0] || null);

/* Turning a request down frees the address again. Only ever removes an account
 * that was never approved, so nothing anyone has actually used can be hit. */
const deletePendingUser = (email) =>
  query('DELETE FROM users WHERE email = $1 AND is_approved = false', [email])
    .then((r) => r.rowCount > 0);

// ------------------------------------------------------------- administration

const listAllUsers = () =>
  query(
    `SELECT id, email, display_name AS name, rating, is_admin, is_active,
            is_approved, email_verified, created_at, last_login_at
     FROM users ORDER BY created_at DESC`
  ).then((r) => r.rows);

const setAdmin = (userId, on) =>
  query('UPDATE users SET is_admin = $2 WHERE id = $1', [userId, !!on]);

const setActive = (userId, on) =>
  query('UPDATE users SET is_active = $2 WHERE id = $1', [userId, !!on]);

const countAdmins = () =>
  query('SELECT COUNT(*)::int AS n FROM users WHERE is_admin AND is_active')
    .then((r) => r.rows[0].n);

// ---------------------------------------------------------- one-time codes

/** Replace any outstanding code for this purpose — only the newest is valid. */
async function issueOtp(userId, purpose, codeHash, expiresAt) {
  await query('DELETE FROM email_otps WHERE user_id = $1 AND purpose = $2', [userId, purpose]);
  const { rows } = await query(
    `INSERT INTO email_otps (user_id, purpose, code_hash, expires_at)
     VALUES ($1,$2,$3,$4) RETURNING id, created_at`,
    [userId, purpose, codeHash, expiresAt]
  );
  return rows[0];
}

const latestOtp = (userId, purpose) =>
  query(
    `SELECT * FROM email_otps
     WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [userId, purpose]
  ).then((r) => r.rows[0] || null);

const bumpOtpAttempts = (id) =>
  query('UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts', [id])
    .then((r) => (r.rows[0] ? r.rows[0].attempts : 0));

const consumeOtp = (id) =>
  query('UPDATE email_otps SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id', [id])
    .then((r) => r.rowCount === 1);

const dropOtp = (id) => query('DELETE FROM email_otps WHERE id = $1', [id]);

const markVerified = (userId) =>
  query('UPDATE users SET email_verified = true WHERE id = $1', [userId]);

// ------------------------------------------------------------ passwords

const setPassword = (userId, hash) =>
  query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, hash]);

const createReset = (userId, tokenHash, expiresAt) =>
  query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2,$3)',
    [userId, tokenHash, expiresAt]);

/** Consume a reset token: valid, unexpired and unused, exactly once. */
const consumeReset = (tokenHash) =>
  query(
    `UPDATE password_resets SET used_at = now()
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
     RETURNING user_id`,
    [tokenHash]
  ).then((r) => (r.rows[0] ? r.rows[0].user_id : null));

// Signing out everywhere is the correct thing to do after a password change.
const dropSessionsFor = (userId) =>
  query('DELETE FROM sessions WHERE user_id = $1', [userId]);

// ------------------------------------------------------------ direct chat

const insertDm = (senderId, recipientId, body) =>
  query(
    `INSERT INTO dm_messages (sender_id, recipient_id, body)
     VALUES ($1,$2,$3) RETURNING id, sender_id, recipient_id, body, created_at, read_at`,
    [senderId, recipientId, body]
  ).then((r) => r.rows[0]);

const conversation = (userId, otherId, limit = 100) =>
  query(
    `SELECT * FROM (
       SELECT id, sender_id, recipient_id, body, created_at, read_at
       FROM dm_messages
       WHERE (sender_id = $1 AND recipient_id = $2)
          OR (sender_id = $2 AND recipient_id = $1)
       ORDER BY created_at DESC LIMIT $3
     ) t ORDER BY created_at ASC`,
    [userId, otherId, limit]
  ).then((r) => r.rows);

const markRead = (userId, otherId) =>
  query(
    `UPDATE dm_messages SET read_at = now()
     WHERE recipient_id = $1 AND sender_id = $2 AND read_at IS NULL`,
    [userId, otherId]
  );

/** Unread counts per sender, for badges in the people list. */
const unreadCounts = (userId) =>
  query(
    `SELECT sender_id, COUNT(*)::int AS n FROM dm_messages
     WHERE recipient_id = $1 AND read_at IS NULL GROUP BY sender_id`,
    [userId]
  ).then((r) => r.rows);

/** Everyone who has an account, so you can message someone who is offline. */
const allUsers = (limit = 500) =>
  query('SELECT id, display_name AS name, email, rating FROM users ORDER BY display_name LIMIT $1', [limit])
    .then((r) => r.rows);

// ----------------------------------------------------------- match results

async function recordMatch(m) {
  const { rows } = await query(
    `INSERT INTO matches (game, code, name, players, standings, winner_user_id, turns, started_at, ended_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now()) RETURNING id`,
    [m.game, m.code, m.name, JSON.stringify(m.players), JSON.stringify(m.standings),
     m.winnerUserId || null, m.turns || 0, new Date(m.startedAt)]
  );
  return rows[0].id;
}

const matchHistory = (userId, limit = 30) =>
  query(
    `SELECT id, game, code, name, players, standings, winner_user_id, turns, ended_at
     FROM matches
     WHERE players @> $2::jsonb
     ORDER BY ended_at DESC LIMIT $3`,
    [userId, JSON.stringify([{ userId }]), limit]
  ).then((r) => r.rows).catch(() => []);

const recentMatches = (limit = 20) =>
  query(
    `SELECT id, game, code, name, players, standings, winner_user_id, turns, ended_at
     FROM matches ORDER BY ended_at DESC LIMIT $1`, [limit]
  ).then((r) => r.rows);

/** Wins per game type, used by the scoreboard. */
const matchLeaderboard = (limit = 50) =>
  query(
    `SELECT u.id, u.display_name AS name,
            COUNT(*) FILTER (WHERE m.game = 'uno')    AS uno_wins,
            COUNT(*) FILTER (WHERE m.game = 'ludo')   AS ludo_wins,
            COUNT(*) FILTER (WHERE m.game = 'snakes') AS snakes_wins,
            COUNT(m.id) AS total_wins
     FROM users u JOIN matches m ON m.winner_user_id = u.id
     GROUP BY u.id ORDER BY total_wins DESC LIMIT $1`,
    [limit]
  ).then((r) => r.rows.map((x) => ({
    id: x.id, name: x.name,
    uno: Number(x.uno_wins), ludo: Number(x.ludo_wins),
    snakes: Number(x.snakes_wins), total: Number(x.total_wins)
  })));

// ------------------------------------------------------- per-game scoreboards

/* Every game that keeps a board of its own. Chess is stored differently from
 * the rest — its own table and a running rating — so it is flagged here. */
const SCORE_GAMES = [
  { game: 'chess',  label: 'Chess',            rated: true },
  { game: 'uno',    label: 'UNO',              rated: false },
  { game: 'ludo',   label: 'Ludo',             rated: false },
  { game: 'snakes', label: 'Snakes & Ladders', rated: false }
];

const DEFAULT_RATING = 1200;

const isScoreGame = (game) => SCORE_GAMES.some((g) => g.game === game);

/** game -> the moment its board was last cleared (absent when never reset). */
const scoreboardResets = () =>
  query('SELECT game, reset_at FROM scoreboard_resets').then((r) => {
    const out = {};
    r.rows.forEach((x) => { out[x.game] = x.reset_at; });
    return out;
  });

/* Chess board. `since` is the last reset, or null to count everything.
 * Everyone who may sign in is listed, so a new player shows up on zero
 * rather than being missing from the board altogether. */
function chessBoard(since, limit = 50) {
  return query(
    `SELECT u.id, u.display_name AS name, u.rating,
       COUNT(g.id) AS played,
       COUNT(*) FILTER (WHERE (g.white_user_id = u.id AND g.result = '1-0')
                           OR (g.black_user_id = u.id AND g.result = '0-1')) AS wins,
       COUNT(*) FILTER (WHERE g.result = '1/2-1/2') AS draws,
       COUNT(*) FILTER (WHERE (g.white_user_id = u.id AND g.result = '0-1')
                           OR (g.black_user_id = u.id AND g.result = '1-0')) AS losses
     FROM users u
     LEFT JOIN games g
       ON (g.white_user_id = u.id OR g.black_user_id = u.id)
      AND g.result IS NOT NULL
      AND ($2::timestamptz IS NULL OR g.ended_at > $2)
     WHERE u.is_active AND u.is_approved
     GROUP BY u.id
     ORDER BY u.rating DESC, wins DESC, u.display_name ASC
     LIMIT $1`,
    [limit, since || null]
  ).then((r) => r.rows.map((x) => ({
    id: x.id, name: x.name, rating: x.rating,
    played: Number(x.played), wins: Number(x.wins),
    draws: Number(x.draws), losses: Number(x.losses),
    // a draw is worth half a win, as it is over the board
    points: Number(x.wins) + Number(x.draws) / 2
  })));
}

/* UNO, Ludo and Snakes all record one `matches` row per finished game, with
 * every participant listed in `players`, so one query serves all three. */
function matchBoard(game, since, limit = 50) {
  return query(
    `SELECT u.id, u.display_name AS name,
       COUNT(m.id) AS played,
       COUNT(*) FILTER (WHERE m.winner_user_id = u.id) AS wins
     FROM users u
     LEFT JOIN matches m
       ON m.game = $2
      AND m.ended_at IS NOT NULL
      AND m.players @> jsonb_build_array(jsonb_build_object('userId', u.id))
      AND ($3::timestamptz IS NULL OR m.ended_at > $3)
     WHERE u.is_active AND u.is_approved
     GROUP BY u.id
     ORDER BY wins DESC, played DESC, u.display_name ASC
     LIMIT $1`,
    [limit, game, since || null]
  ).then((r) => r.rows.map((x) => ({
    id: x.id, name: x.name,
    played: Number(x.played), wins: Number(x.wins),
    losses: Number(x.played) - Number(x.wins),
    points: Number(x.wins)
  })));
}

/* How many finished games the board is actually counting. One per game played,
 * not per participant, so it cannot be derived by summing the rows. */
function boardGameCount(game, since) {
  // Each branch binds exactly the parameters it names — passing a placeholder
  // the statement never references leaves Postgres unable to type it.
  if (game === 'chess') {
    return query(
      `SELECT COUNT(*)::int AS n FROM games
        WHERE result IS NOT NULL
          AND ($1::timestamptz IS NULL OR ended_at > $1)`,
      [since || null]
    ).then((r) => r.rows[0].n);
  }
  return query(
    `SELECT COUNT(*)::int AS n FROM matches
      WHERE game = $1 AND ended_at IS NOT NULL
        AND ($2::timestamptz IS NULL OR ended_at > $2)`,
    [game, since || null]
  ).then((r) => r.rows[0].n);
}

/** Every board, in display order, each already narrowed to its last reset. */
async function allBoards(limit = 50) {
  const resets = await scoreboardResets();
  return Promise.all(SCORE_GAMES.map(async (g) => {
    const since = resets[g.game] || null;
    return {
      game: g.game,
      label: g.label,
      rated: g.rated,
      resetAt: since,
      counted: await boardGameCount(g.game, since),
      rows: g.rated
        ? await chessBoard(since, limit)
        : await matchBoard(g.game, since, limit)
    };
  }));
}

/**
 * Clear one board. Nothing is deleted: the reset point moves to now, so the
 * board starts again from empty while every game played stays on record.
 * Chess ranks on a running rating, so clearing it also returns every rating
 * to the starting value — otherwise the order would survive the reset.
 */
async function resetScoreboard(game, adminId) {
  await query(
    `INSERT INTO scoreboard_resets (game, reset_at, reset_by) VALUES ($1, now(), $2)
     ON CONFLICT (game) DO UPDATE SET reset_at = now(), reset_by = EXCLUDED.reset_by`,
    [game, adminId || null]
  );
  if (game === 'chess') await query('UPDATE users SET rating = $1', [DEFAULT_RATING]);
  const { rows } = await query('SELECT game, reset_at FROM scoreboard_resets WHERE game = $1', [game]);
  return rows[0];
}

module.exports = {
  pool, query, migrate, publicUser,
  createUser, findUserByEmail, findUserById, touchLogin, saveSettings,
  recordGame, setRating, leaderboard, gameHistory, recentGames,
  setPassword, createReset, consumeReset, dropSessionsFor,
  issueOtp, latestOtp, bumpOtpAttempts, consumeOtp, dropOtp, markVerified,
  createInvitation, findInvitation, acceptInvitation, hasOpenInvitation,
  listInvitations, revokeInvitation,
  createAccessRequest, listAccessRequests, findAccessRequest, decideAccessRequest,
  approvedRequestFor, approveUser, deletePendingUser,
  listAllUsers, setAdmin, setActive, countAdmins,
  insertDm, conversation, markRead, unreadCounts, allUsers,
  recordMatch, matchHistory, recentMatches, matchLeaderboard,
  SCORE_GAMES, DEFAULT_RATING, isScoreGame,
  scoreboardResets, chessBoard, matchBoard, boardGameCount, allBoards, resetScoreboard
};
