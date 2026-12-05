-- Baseline: the schema as it stood when it was brought under version control.
--
-- Transcribed verbatim from the SCHEMA template in db.js (lines 17-204) so that
-- a fresh database ends up identical to the one that has been running in
-- production. Every statement is idempotent, exactly as it was when it ran on
-- every boot, which is what makes it safe as a baseline in either direction.
--
-- On the existing database this migration is NOT executed: Flyway is configured
-- with baseline-on-migrate, so it records version 1 as already present and
-- starts work at V2. On an empty database it runs normally.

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

-- Tracks when someone was last seen with an open socket, so their profile can
-- show "last online" once they disconnect. Null until they first go offline.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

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

-- Results for the non-chess games (uno, ludo, snakes, monopoly). Chess keeps
-- its own table because it stores colour-specific columns and Elo.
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
