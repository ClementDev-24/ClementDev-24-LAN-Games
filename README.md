# Archon Gaming

Self-hosted multiplayer game server with accounts: **Chess, UNO, Ludo and Snakes & Ladders**.
Games run in parallel, anyone can watch, everyone online is visible to everyone else with a live
status, and any two people can chat directly from the home page. Results are stored in
PostgreSQL.

## Setup

1. **PostgreSQL** running, with a database:

   ```bash
   psql -U postgres -c "CREATE DATABASE chess"
   ```

2. **Configure `.env`** (copy `.env.example`):

   ```
   DATABASE_URL=postgres://postgres:yourpassword@localhost:5432/chess
   ALLOWED_EMAIL_DOMAINS=platform3solutions.com
   PORT=3000

   # joining needs an invitation or an approved request
   REQUIRE_INVITE=true
   ADMIN_EMAIL=admin@platform3solutions.com
   ADMIN_NAME=Administrator
   ADMIN_PASSWORD=ChangeMe-Archon-2026!

   # Voice chat needs HTTPS off localhost. Serves TLS alongside HTTP.
   ENABLE_HTTPS=true
   HTTPS_PORT=3443

   # optional — without it, password reset links are written to the server log
   SMTP_URL=smtp://user:pass@smtp.example.com:587
   SMTP_FROM=games@platform3solutions.com
   ```

   > Only addresses at the listed domains may register — currently
   > **`@platform3solutions.com`** only. Comma-separate to allow several.
   > Leaving the value empty lets anyone register.

3. **Install and run:**

   ```bash
   npm install
   ```

   ```bash
   npm start
   ```

The schema is created and migrated automatically at boot. Open <http://localhost:3000>.

## Games

| Game | Players | Notes |
| --- | --- | --- |
| **Chess** | 2 | Full rules, server-authoritative clocks, Elo ratings |
| **UNO** | 2–6 | 108-card deck, wilds, draw-2/4, skip, reverse, UNO calls and catches |
| **Ludo** | 2–4 | 52-cell ring, yards and home columns, captures, safe squares |
| **Snakes & Ladders** | 2–4 | 100 squares, 9 ladders, 10 snakes, exact finish |

Chess lives on its own board page. The other three share a generic *table* page — pick a game on
the home page, open a table, and share the `#CODE` link. Anyone joining a table that has already
started, or a full one, watches instead. Every table has its own chat.

**UNO hands are private.** The server sends each seat its own view, so no client ever receives
another player's cards — including spectators.

### Rules worth knowing

- **UNO** — you must call UNO as you play your second-to-last card; if you forget, anyone can
  catch you before the next card is played and you draw two. A reverse acts as a skip in a
  two-player game. When the draw pile empties, the discards are reshuffled back in.
- **Ludo** — a 6 brings a token out. Landing on a lone opponent sends it back to the yard unless
  the square is safe (the four starts and four stars). Home needs an exact count. A 6, a capture
  or getting a token home earns another roll; three sixes in a row forfeits the turn.
- **Snakes & Ladders** — you must land on 100 exactly. A 6 earns another turn; three sixes
  forfeits it.

## Sound

Every game has sound effects — piece moves and captures, check, castling, dice rattles, ladder
climbs and snake slides, card plays, draws, UNO calls, turn prompts, and win/lose fanfares.

They are **synthesised at runtime with the Web Audio API**, so there are no audio files to ship
and nothing to download. Toggle them with the 🔊 button on the board, or in Settings; the
preference is saved to your account. Browsers block audio until you interact with the page, so
the first click also unlocks it.

## Voice chat

Each game and table has a **🎙 Join voice** button. Callers connect peer to peer in a small mesh
(WebRTC); the server only relays the offers, answers and ICE candidates, and never handles audio.
You get per-caller chips that light up while someone is speaking, plus a mute button whose state
everyone sees.

Voice follows the room you are in, and the server refuses to relay signalling between people who
are not in the same call — so nobody can listen in on a game they are not part of.

> **Voice needs HTTPS.** Browsers only expose the microphone in a secure context: HTTPS, or
> `localhost`. On a plain-HTTP LAN address `navigator.mediaDevices` does not exist at all, and
> the UI says so rather than failing quietly.
>
> With `ENABLE_HTTPS=true` the server generates a self-signed certificate on first run (into
> `certs/`, gitignored) covering `localhost` and your LAN addresses, and listens on
> `HTTPS_PORT`. **Players must open the `https://` address** — their browser warns once about
> the self-signed certificate; accepting it makes the origin secure and the microphone work.
> Passkeys start working over that address too. Use a real certificate if this ever faces the
> internet.

## Picture-in-Picture

**🗗 Pop out** on any board opens a small always-on-top window so you can keep playing while you
work in another app. It uses the Document Picture-in-Picture API and *moves the live board into
it* rather than copying a picture of it — so the board stays fully interactive, clocks keep
ticking and every click still works. Closing it puts everything back where it was.

Browsers without that API (Firefox and Safari today) fall back to a small ordinary window
running the same page in compact mode. It cannot float above other windows, but it is small and
independent.

## People, presence and direct chat

The home page lists **everyone with an account**, with a live dot:

- **green** — online and idle
- **yellow** — playing (shows which game)
- **blue** — watching a game
- **grey** — offline

Status updates as people move between games, and is visible to every signed-in user. Click anyone
to open a one-to-one chat. Messages are stored in Postgres, so conversations survive restarts and
reach people who were offline; unread counts show as badges.

## Getting people in

### The default administrator

On first boot, if no administrator exists, one is created from `.env`:

```
ADMIN_EMAIL=admin@platform3solutions.com
ADMIN_NAME=Administrator
ADMIN_PASSWORD=ChangeMe-Archon-2026!
```

**Sign in and change that password** (Settings → Change password). Leave `ADMIN_PASSWORD` out
and a strong one is generated and printed to the log once instead. If the address already has an
account it is promoted rather than duplicated, so you can make your own account the admin.

Admins see an extra **Admin** tab. There is always at least one: the last administrator cannot
be demoted or deactivated, and nobody can deactivate themselves.

### Two ways to join, both ending in an invitation

With `REQUIRE_INVITE=true` (the default) the right email domain is no longer enough.

**An admin invites someone.** Admin → *Invite someone* → enter their work address. They get an
email with a link; opening it lets them pick a display name and password. Because only the
mailbox owner can read that link, the address is already proven — **invited sign-ups skip the
6-digit code entirely**. Invitations last 7 days, are single-use, bound to the one address, and
can be revoked.

**Someone asks to be let in.** The sign-in page has a *Request access* tab: work email, name, and
an optional note. Every admin is emailed, and the request appears on the Admin page to approve or
decline. Approving sends them an invitation; declining emails them politely. Attempting to
create an account without an invitation refuses and drops you onto the request form with your
details already filled in.

Set `REQUIRE_INVITE=false` to let anyone at an allowed domain register directly with the emailed
code and no approval.

### Managing people

The Admin page lists every account with rating, join date and last sign-in, and toggles for
**admin** and **active**. Deactivating someone blocks sign-in *and* tears down their existing
sessions immediately, without deleting their game history.

> Without SMTP configured, invitation links cannot be emailed — so the admin page shows the link
> on screen to pass on by hand. Configure SMTP for this to work properly.

## Accounts and passwords

Registration is restricted to your office email domain. Passwords are hashed with **scrypt**.
Session tokens are stored only as SHA-256 hashes, so a database leak cannot be replayed as a
login. Cookies are `HttpOnly` / `SameSite=Lax`.

**Passkeys** can be enrolled from Settings, several devices per account.

> Passkeys need a secure context: HTTPS, with `localhost` as the browser's one exception. On a
> plain-HTTP LAN address the passkey buttons disable themselves and say so — those players use
> passwords.

### Email verification by one-time code

Signing up **does not** sign you in. The server emails a **6-digit code**; entering it confirms
the address and creates the session. Until then the account cannot be used — trying to sign in
returns a fresh code and jumps straight to the code step.

The same mechanism handles **forgotten passwords**: request one, receive a code, then enter the
code together with the new password.

Codes are held to the same standard as passwords:

- generated with the CSPRNG, never `Math.random`
- stored only as a **SHA-256 hash**, never in the clear
- **single use**, expiring after **10 minutes**
- **5 wrong attempts** invalidates the code, so six digits cannot be brute forced
- comparison is timing-safe, and a code for one purpose cannot be used for the other
- resends are throttled to one per minute
- the code never appears in an HTTP response, and `forgot` answers identically whether or not
  the address exists, so it cannot be used to discover accounts

**Changing your password** (Settings → Change password) requires the current one and signs you
out on every other device.

> **Configure SMTP or codes go to the log.** With no mail settings the server prints codes to
> its own log — fine for testing, useless for real users. Set `SMTP_URL`, or the
> `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS` set, in `.env`. The connection is checked at
> boot and the result printed, so a bad configuration is obvious immediately.

## Scoreboard

Chess results carry **Elo** (K=24, from 1200) with full SAN move lists and final FEN. UNO, Ludo
and Snakes results are stored per match with standings and the winner. The scoreboard shows the
chess leaderboard, a wins table for the other three games, your history, and recent games.

## Layout

| File | Role |
| --- | --- |
| `server.js` | HTTP + Socket.IO, chess rooms, clocks, wiring |
| `db.js` | PostgreSQL pool, schema, queries |
| `auth.js` | Registration, password + passkey login, password reset, settings, scoreboard API |
| `presence.js` | Who is online and what they are doing |
| `dm.js` | Direct messages |
| `tables.js` | Generic seat/turn/chat/persistence manager for the non-chess games |
| `rtc.js` | Voice-call signalling relay (no audio passes through the server) |
| `admin.js` | Default administrator, invitations, access requests, user management |
| `mailer.js` | Sends codes and invitations; falls back to the log without SMTP |
| `public/admin.html` / `admin.js` | Admin page |
| `public/pip.js` | Picture-in-Picture: play in a floating always-on-top window |
| `tls.js` | Optional HTTPS with a self-signed certificate |
| `public/sounds.js` | Web Audio sound effects, synthesised at runtime |
| `public/voice.js` | WebRTC mesh client, mute and speaking indicators |
| `games/uno.js`, `games/ludo.js`, `games/snakes.js` | Rules engines (pure, no I/O) |
| `public/chess-engine.js` | Chess rules, shared by server and browser |
| `public/index.html`, `app.js`, `social.js` | Home page: lobby, people, direct chat, chess board |
| `public/table.html`, `table.js` | UNO / Ludo / Snakes table |
| `public/login.html`, `reset.html`, `settings.html`, `scoreboard.html` | Auth and account pages |

## Architecture notes

The server is authoritative everywhere: clients send *actions*, engines validate them, and
illegal or out-of-turn actions are rejected. Socket.IO handshakes without a valid session cookie
are refused, and seats are bound to account IDs, so nobody can play or chat as someone else.

Chess keeps a separate implementation from the other games because it is two-seat with colours,
clocks and Elo, while `tables.js` is seat-indexed and turn-driven. They share auth, presence,
chat and persistence.

## Security notes

- `.env` is gitignored; never commit it.
- Session cookies carry a random 32-byte token, stored server-side only as a SHA-256 hash. There
  is no signing secret to configure — nothing in the cookie is derived from one.
- Session cookies omit `Secure` so plain-HTTP LAN play works. If you expose this beyond a trusted
  network, serve over HTTPS and set `secure: true` in `auth.js`.
- Registration is domain-locked, but that only applies at sign-up: accounts created earlier under
  a different domain keep working. Remove them from the `users` table if that matters.
