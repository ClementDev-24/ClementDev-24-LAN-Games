# Archon Gaming

Self-hosted multiplayer game server with accounts: **Chess, UNO, Ludo, Snakes & Ladders, Monopoly**,
eight arcade games (**Snake Arena, Tank Battle, Circuit Race, Bike Race, Drag Race, Trail Bikes, Pocket Pool, Carrom**), four
party games (**Draw & Guess, Quiz, Anagram Race, Hangman**), and thirty more board, card, dice, arena
and party games listed under [Games](#games).
Games run in parallel, anyone can watch, everyone online is visible to everyone else with a live
status, and any two people can chat directly from the home page. Results are stored in
PostgreSQL.

## Repository layout

This is a polyglot monorepo. **Docker is not required** — see
[docs/runbook.md](docs/runbook.md) for how to run everything natively, from
IntelliJ or a terminal.

| Path | What |
|---|---|
| `identity/` | Java 21 / Spring Boot 4. Owns the database; Flyway owns the schema. From Phase 1, owns authentication and SAML SSO too. |
| `server.js`, `games/`, `public/` | The Node game server, still at the root. Phase 2 moves it to `game-server/` as TypeScript. |
| `web/` | Angular 22 app. Replaces `public/` page by page in Phase 3. |
| `packages/` | Shared TypeScript: game rules and the socket protocol (Phase 2). |
| `deploy/` | Caddyfile, Dockerfiles, Compose — production and CI only. |
| `.run/` | Committed IntelliJ run configurations, including **Archon (all)**. |

> **The schema is no longer created by `db.js`.** Flyway owns it, under
> `identity/src/main/resources/db/migration`. `db.js` now checks that the tables
> it needs exist and fails with a clear message if the database has not been
> migrated. Add changes as new `V<n>__*.sql` files.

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
   ADMIN_PASSWORD=<pick-a-long-unique-password>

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
| **Monopoly** | 2–6 | Streets, colour groups, building; ends at round 60 |
| **Snake Arena** | 2–6 | Real time. Last snake moving takes the round; first to three rounds |
| **Tank Battle** | 2–6 | Real time. Three hits a tank, shells bounce once; first to five kills |
| **Circuit Race** | 2–6 | Real time. Four circuits to pick from; cars slide, bump each other and carry nitro |
| **Bike Race** | 2–6 | The same circuits on motorbikes: quicker and sharper, with less grip |
| **Drag Race** | 2–6 | Three quarter-mile heats on one button: launch on green, change up in the green band |
| **Trail Bikes** | 2–6 | Real time. Every bike leaves a wall behind it; last one running takes the round |
| **Pocket Pool** | 2–4 | Turn-based with simulated physics. A point a ball; potting the cue ball costs one |
| **Carrom** | 2–4 | Turn-based with simulated physics. Black 1, white 2, queen 5 once covered; pocketing the striker costs a point |
| **Draw & Guess** | 2–10 | One player draws a word, the rest type guesses against the clock |
| **Quiz** | 2–12 | Ten questions, 15 seconds each, everyone answers at once |
| **Anagram Race** | 2–10 | Eight scrambled words; first to solve each scores most |
| **Hangman** | 2–8 | Take turns guessing letters; five words, six wrong guesses each |
| **Draughts** | 2 | English rules: taking is compulsory, chains must continue, the far row crowns |
| **Reversi** | 2 | Trap a run and flip it; no legal move skips your turn, the most discs wins |
| **Connect Four** | 2 | Seven columns, four in a line |
| **Dots & Boxes** | 2–4 | Six by six boxes; closing one scores and you go again |
| **Mancala** | 2 | Six pits a side; land in your store to go again, land in an empty pit of yours to capture |
| **Nine Men's Morris** | 2 | Place nine, then slide; a mill takes one of theirs, two men left loses |
| **Battleship** | 2 | Five ships hidden on a ten by ten sea; a hit fires again |
| **Dice Royale** | 2–6 | Five dice, three rolls, thirteen boxes, a 35 bonus for 63 up top |
| **Hearts** | 3–4 | Trick-taking: hearts 1, the queen of spades 13, shooting the moon gives everyone else 26 |
| **Bluff** | 3–6 | Face-down cards and a claimed rank; call a liar and someone picks the pile up |
| **Memory Pairs** | 2–6 | Eighteen pairs face down; a match scores and you go again |
| **Air Hockey** | 2 | Real time. Mallets stay in their own half; first to seven |
| **Car Football** | 2–6 | Real time, red against blue. Drive the ball in; space boosts |
| **Sumo Push** | 2–6 | Real time. Shove the rest off a shrinking platform; first to three rounds |
| **Paddle Battle** | 2–4 | Real time pong, one side each. Five lives; the paddles shrink as it goes on |
| **Space Dogfight** | 2–6 | Real time. Thrust, turn, shoot, and mind the rocks; first to seven kills |
| **Bomb Arena** | 2–4 | Real time. Blow up crates for pick-ups; last one alive takes the round |
| **Paint Splat** | 2–6 | Real time. Ninety seconds to cover the most floor in your colour |
| **Hill Climb** | 2–6 | Real time. A side-on scramble to a flag at 1800 m; land on your wheels |
| **Bingo** | 2–12 | Numbers called on a clock; lines score ten, a full card fifty and ends it |
| **Crazy Eights** | 2–6 | Match suit or rank; eights are wild and name the suit. Go out to score the others' cards; first to 100 |
| **Spades** | 4 | Partners opposite, spades trump. Bid tricks; nil is ±100, every tenth bag −100; first pair to 300 |
| **Texas Hold'em** | 2–8 | No limit, 1000 chips each, blinds double every ten hands. Side pots; a short all-in does not reopen raising |
| **Gomoku** | 2 | Fifteen by fifteen; five or more in a line wins |
| **Backgammon** | 2 | Both dice must be used if they can be, the larger if only one fits. Gammon 2, backgammon 3 |
| **Liar's Dice** | 2–6 | Five hidden dice each, ones wild. Raise the bid or call it; whoever is wrong loses a die |
| **Farkle** | 2–6 | Keep scoring dice and bank or roll on; nothing to keep loses the turn. First to 5000 sets the finish |
| **Typing Race** | 2–10 | Real time. Five sentences typed at once; only the correct part counts |
| **Odd One Out** | 3–10 | Everyone knows the word but one. A clue each, then a vote; caught, they can still guess the word |
| **Falling Blocks** | 2–4 | Real time. Your own well, the same pieces; clearing several rows sends rubbish across. First to two rounds |
| **Mini Golf** | 2–8 | Everyone plays the same hole at once: drag back and let go. Six holes with water (one stroke and replay), sand, slopes and bumpers; fewest strokes wins |
| **Curling** | 2–4 | Two teams, three ends of four stones a team. Place the broom, pick a turn and a weight, then hold space to sweep. Stones nearer the button than any of theirs score |
| **Blob Arena** | 2–8 | Real time, three minutes. Eat food and anything a fifth smaller than you; dash costs mass; mines burst big blobs. Heaviest at the bell wins |
| **Go** | 2 | Nine by nine, area scoring, 6.5 komi to white. No suicide, no repeated positions; two passes end it |

Chess lives on its own board page. All the others share a generic *table* page — pick a game on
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

## How the interface is built

The interface is drawn like the parts of a boxed board game: flat pieces of
card with an inked outline, each sitting a fixed height above the page and
casting a hard, unblurred shadow. Nothing is textured, which is what lets the
whole look be re-inked.

### Colour themes

A colour theme is one block of tokens in `public/style.css`, switched by the
`data-ui-theme` attribute on `<html>`. Seven ship: Midnight, Chalk, Forest,
Oak, Candy, Arcade and Contrast. A player picks one under **Settings → Colour
theme**; it is saved to their account (`settings.uiTheme`) and mirrored in
`localStorage`, and with nothing chosen the page follows the device's
light/dark preference.

`public/ui-theme.js` is loaded synchronously in `<head>` on every page so the
theme is applied before first paint. It owns the list of themes; `auth.js`
only checks that a saved value is a short lowercase id.

| Token | What it is |
|---|---|
| `--page` | the table everything sits on |
| `--surface`, `--raised`, `--well` | a panel, a card lying on a panel, a recess (fields, logs) |
| `--ink`, `--muted` | text and secondary text |
| `--edge`, `--shadow` | the outline pen and the hard drop shadow |
| `--primary` / `--on-primary` | the one thing to press, and whatever is current |
| `--accent`, `--good`, `--warn`, `--danger`, `--link` | second colour and states |
| `--frame`, `--stage-bg`, `--stage-base`, `--stage-light` | a board's rim, and the 3D scene's backdrop, slab and sky light |

To add a theme: copy a `[data-ui-theme="…"]` block in `style.css`, add a line
to `THEMES` in `ui-theme.js`, and check text contrast (every text-on-surface
pair in the shipped themes is 4.5:1 or better). No rule outside those blocks
should name an interface colour directly, or it will not follow the theme.

### What does not follow the theme

The games keep their own colours in every theme: UNO's four suits, each
player's token colour, Monopoly's eight property groups, and the pale printed
card the table-game boards sit on (`--card` in `tables.css`). The chessboard's
squares and piece set are separate choices on the same settings page
(`data-board-theme` / `data-piece-theme` on `<body>`, in `themes.css`).

### Game artwork

There are no image files and no web fonts, so everything works on a LAN with
no internet.

- **Chess pieces** are SVG shapes defined in `themes.js` (`SHAPES`), not font
  glyphs. A piece set is three CSS variables: fill, line and line weight.
  `chess3d.js` has a matching pair of materials per set (`PIECE_SETS`).
- **UNO cards** have corner indices and a centre oval; skip, reverse and wild
  are drawn symbols, in both `table.js` and the 3D card textures.
- **Ludo** shows a yard per player in the middle of the ring with all four of
  that player's tokens, including those on the home column and home.
- **Snakes & Ladders** draws each snake and ladder as an SVG overlay from one
  square's centre to the other's.
- **Dice** are CSS-grid cubes with real pips.

`chess3d.js` reads `--light-sq` / `--dark-sq` off `<body>`, and the 3D scenes
read `--stage-base` / `--stage-light`; renaming any of them silently leaves
the 3D view on its fallback colours.

Stylesheets load in this order, later ones winning ties: `style.css`,
`themes.css`, `tables.css`, `pip.css`.

## 3D boards

Every board can be played in 3D. The button beside **Flip board** (chess) or
**Pop out** (the table games) switches between the 3D board and the original
flat one, and the choice is remembered per browser.

The 3D views are a rendering layer only. They read exactly the same state the
flat boards read and call the same handlers, so no rule, socket event or server
route changed — switching mid-game is safe, and the flat board remains a
complete fallback.

| File | What it does |
|---|---|
| `public/three-stage.js` | Shared scene, camera, lighting, picking and render loop |
| `public/chess3d.js` | The chess board and its pieces |
| `public/table3d.js` | UNO, Ludo, Snakes & Ladders and Monopoly |
| `public/vendor/three*.js` | three.js, vendored so the app works offline on a LAN |

Pieces, boards, dice and cards are all generated in code — there are no model
or texture files to download.

**It degrades rather than failing.** Where WebGL is missing the button is
hidden and the flat board is used. The stage also draws its first frame plainly
and only turns on shadows, a higher pixel ratio and image-based lighting once a
frame has proved fast enough, because on a machine with no GPU a full-quality
first frame can take tens of seconds and freeze the tab. It drops back if
frames later turn slow, and it only redraws when something actually changes.

Picture-in-Picture keeps using the flat board: a WebGL canvas cannot survive
being moved into another document.

To update three.js, bump it in `devDependencies` and copy `build/three.module.js`,
`build/three.core.js`, `examples/jsm/controls/OrbitControls.js` and
`examples/jsm/environments/RoomEnvironment.js` into `public/vendor/`, rewriting
the bare `from 'three'` imports in the latter two to `'./three.module.js'`.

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

## Watching together, reactions and leaving mid-game

**▶ Music & video.** In a game or at a table the YouTube box is shared (`media.js`,
`public/ytbox.js`). **Play now** plays a link for everyone in the room. **Queue** lines it up after
the current video. Play, pause, seek and skip from anyone reach every screen, and someone who
joins late starts where the others are. Each screen checks itself against the room once a second
and seeks back if it drifts more than two seconds. The title of whatever starts is posted in the
room's chat. Volume and mute are per person, and **✕** closes it for you only. In the lobby the
box is yours alone.

**Reactions.** The emoji row above each chat floats a reaction up everyone's screen in that room.

**Someone left.** If a player is disconnected for a minute during a game, the others are offered
**Claim win** (chess) or **End game** (tables). Those who left finish last; one remaining player
wins, several share first place. An untimed game can therefore no longer stall for ever.

**Play again.** After a table game, **Play again** starts a new one with the same people once
everyone still there agrees. Empty seats are freed.

**Restarts.** Live chess games and turn-based tables are saved to `.state/live.json` every five
seconds and on shutdown, and restored on boot (`snapshot.js`). Running clocks restart on boot, so
downtime is not charged to anyone. Real-time arcade games are not restored.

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
ADMIN_PASSWORD=<pick-a-long-unique-password>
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

## Arcade and party games

Everything except chess runs on the same table manager — thirty-six games at the last count —
through four optional hooks on an engine (`tables.js` documents them at the top):

| Hook | Used by | What it does |
| --- | --- | --- |
| `tickMs` + `tick(state, now)` | snake, tanks, race, bike, drag, trails, draw, quiz, anagram, memory, air, football, sumo, paddle, dogfight, bomb, splat, hill, bingo | The table runs a clock while the game is live. `tick` returns `'state'` to send every seat its full view, `'frame'` to send only the moving part (`engine.frame`), or nothing. |
| `input(state, seat, data)` | snake, tanks, race, bike, drag, trails, draw, air, football, sumo, paddle, dogfight, bomb, splat, hill | High-rate input (steering, pen strokes) on the `table:input` event. Nothing is broadcast back; it can return `{ relay }` to pass data straight to the other screens. |
| `sync(state)` | draw | Sent to a screen as it opens the table, so a late arrival gets the picture so far. |
| `options(raw)` | race, bike | Vets what the host chose when opening the table (the circuit) and the result is handed to `create(seats, options)`. |

- **The server simulates everything.** Snake steps 8 times a second, tanks and racing 20. Browsers
  send only key state and draw what they are told, smoothing between the last two frames. A pool or carrom
  shot is played out on the server in one go and the recorded ball paths are sent for every
  screen to replay.
- **Hidden information stays on the server.** The word being drawn, quiz answers and anagram
  solutions are only put in a seat's view once that seat is allowed to see them. The same goes
  for hold'em hole cards and liar's dice cups (shown only at a showdown or a call), and for the
  odd-one-out word, which neither the odd one out nor anyone watching receives before the reveal.
- **Words and questions** are plain lists in `games/words.js`. Add to them freely.
- **Screens** live in six files: `public/arcade.js` (the first batch, plus the shared kit),
  `public/arcade-board.js` (draughts through memory pairs), `public/arcade-action.js` (the
  arenas and bingo), `public/arcade-tabletop.js` (crazy eights through farkle),
  `public/arcade-live.js` (typing race, odd one out, falling blocks) and
  `public/arcade-sport.js` (mini golf, curling, blob arena, Go), with `public/arcade.css`
  for all of them. The `arcade-sport.js` screens paint their static layers (turf, ice, wood)
  once into offscreen canvases and stop decorative motion under reduced motion. All but the first register themselves
  with `Arcade.add(id, screen)` and are built from `Arcade.kit`. `table.js` hands
  the stage over whenever `Arcade.has(game)`. A screen is built once and updated in place, so a
  text box keeps what is being typed while scores change around it. There is no 3D view for
  these games.
- **Controls:** arrow keys or W A S D, space to fire. On touch screens an on-screen pad appears.
- **Circuits** are in `games/tracks.js`: a list of control points, a tarmac width and a lap count
  each. Add one there and add an `<option>` to `#trackPick` in `public/index.html`. Circuit Race
  and Bike Race are one engine (`games/race.js`) built twice with different handling numbers.
- **Shared parts:** `games/physics.js` holds the discs-in-a-box collisions behind air hockey,
  car football, sumo and the dogfight; `games/cards.js` is a plain 52-card pack for hearts and
  bluff; `games/common.js` has colours, standings and the rest.
- **Team games** (car football, curling) say so themselves: the engine's `status` sets `tied`, so a
  winning pair sharing first place is a win rather than a draw.
- **Limits worth knowing:** tanks do not collide with each other; circuits have no walls, only
  grass that slows you; a game in
  progress is lost if the server restarts (true of every table game); nobody can join a party
  game after it starts, only watch.

To add a game: write `games/<id>.js` exporting `id`, `name`, `minPlayers`, `maxPlayers`, `create`,
`act`, `view`, `status` (plus any hooks above), register it in `ENGINES` in `tables.js` and in
`SCORE_GAMES` in `db.js`, add a tab in `public/index.html` and a blurb in `public/social.js`, and
add a renderer — `Arcade.add('<id>', { build, update, draw, key, banner, note })` in
`public/arcade-board.js`, `public/arcade-action.js`, `public/arcade-tabletop.js`,
`public/arcade-live.js` or `public/arcade-sport.js` (include a new file in `public/table.html`),
or straight into `G` in `arcade.js`. Rules worth pinning down go in
`test/rules.test.js`.

## Scoreboard

Chess results carry **Elo** (K=24, from 1200) with full SAN move lists and final FEN. Every other
game stores one row per match with standings and the winner. The scoreboard shows the chess
leaderboard, a wins table for each other game that has been played, your history, and recent games.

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
| `games/uno.js`, `ludo.js`, `snakes.js`, `monopoly.js` | Board and card rules engines (pure, no I/O) |
| `games/snake.js`, `tanks.js`, `race.js`, `drag.js`, `trails.js`, `pool.js`, `carrom.js` | Arcade engines: server-side simulation |
| `games/tracks.js` | Racing circuits |
| `games/draw.js`, `quiz.js`, `anagram.js`, `hangman.js` | Party game engines |
| `games/common.js`, `games/words.js` | Shared scoring helpers; word and question lists |
| `public/arcade.js`, `arcade.css` | Screens for the arcade and party games |
| `public/chess-engine.js` | Chess rules, shared by server and browser |
| `public/index.html`, `app.js`, `social.js` | Home page: lobby, people, direct chat, chess board |
| `public/table.html`, `table.js` | The table page for every game except chess |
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
- Session cookies are marked `Secure` whenever the sign-in arrived over HTTPS, so plain-HTTP LAN
  play still works. Behind a reverse proxy set `TRUST_PROXY` (see `.env.example`) so the server can
  tell; `COOKIE_SECURE=true` forces it.
- Wrong passwords are rate-limited per address (8 per 15 minutes) and per IP (30), and the routes
  that send codes or check secrets have a per-IP ceiling (`ratelimit.js`). Password hashing runs off
  the main thread, so sign-ins never stall live games.
- A generated first administrator password is written to `.admin-password` (mode 600), not to the
  log. Delete that file once you have changed the password.
- `npm test` runs the test suite (engines, shared video, tables, rate limits). It uses fake sockets
  and never touches the database.
- Registration is domain-locked, but that only applies at sign-up: accounts created earlier under
  a different domain keep working. Remove them from the `users` table if that matters.
