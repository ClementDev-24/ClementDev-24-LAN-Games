# Running Archon

Everything runs natively. **Docker is never required** — it is one of two ways to
run the same thing, and the native path is the one used day to day.

## What is where

```
identity/        Java (Spring Boot 4.1, Java 21) - owns the database and, from
                 Phase 1, all authentication. Flyway lives here.
server.js + …    The Node game server, still at the repository root.
                 Phase 2 moves it to game-server/ as TypeScript.
web/             Angular 22 app. Replaces public/ page by page in Phase 3.
packages/        Shared TypeScript: game rules and the socket protocol (Phase 2).
deploy/          Caddyfile, Dockerfiles, Compose - production and CI only.
.run/            Committed IntelliJ run configurations.
```

## Prerequisites

| Need | Version on this machine | Notes |
|---|---|---|
| JDK | **21** at `/usr/lib/jvm/java-21-openjdk-amd64` | See the warning below |
| Maven | wrapper (`identity/mvnw`) | The system Maven is 3.6.3, too old for Spring Boot 4. Always use `./mvnw`. |
| Node | 22.23.1 | `.nvmrc` pins 22 |
| PostgreSQL | 14.2, database `chess` | Already holds the live accounts |
| Redis | 7.0.5 installed | **Optional** |
| Keycloak | not installed | **Optional**, only to test SAML |

> **The JDK trap.** `java` on `PATH` is 17 while `javac` is 21. Anything that
> picks up the default `java` will target the wrong release. `.run/Identity.run.xml`
> pins the 21 path explicitly; from a terminal, export it:
>
> ```bash
> export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
> ```

## First run

The database credentials are not committed. Create the local Spring profile:

```bash
cp identity/src/main/resources/application-local.yml.example \
   identity/src/main/resources/application-local.yml
# then fill in url / username / password
```

That file is gitignored. It is given as three separate values rather than one
URL because the project's existing `DATABASE_URL` contains an `@` in the
password, which silently breaks URL parsing.

## From IntelliJ

Open the repository root. IntelliJ detects the Maven module in `identity/` and
the npm projects in `web/` and the root, and picks up the committed run
configurations:

| Configuration | What it starts |
|---|---|
| **Identity** | Spring Boot on `:8080`, profile `local` |
| **Game Server** | `node server.js` on `:3000` (and `:3443` TLS) |
| **Web** | `ng serve` on `:4200` |
| **Archon (all)** | all three together |

Then open **http://localhost:4200**. The Angular dev server proxies `/api` and
`/socket.io` onward, so the browser sees one origin and no reverse proxy is
needed. Set the project SDK to 21 under *File → Project Structure*.

## From a terminal

```bash
# identity
cd identity && JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 \
  SPRING_PROFILES_ACTIVE=local ./mvnw spring-boot:run

# game server
node server.js

# web
cd web && npm start
```

## Optional services

**Redis** buys two things, and nothing else: more than one game-server process,
and Redis-backed state snapshots instead of file-backed ones. Without it the
game server runs single-process with the file snapshot store, which still
survives a restart.

```bash
export REDIS_URL=redis://localhost:6379   # omit to run without it
```

**Keycloak** is only needed to exercise SAML. Without `SAML_IDP_METADATA` the
SAML filter chain is never installed and password login is unaffected.

```bash
kc.sh start-dev --http-port=8081
export SAML_IDP_METADATA=http://localhost:8081/realms/archon/protocol/saml/descriptor
```

## Database migrations

**Flyway owns the schema.** `db.js` no longer creates tables; it checks that the
ones it needs exist and fails with a clear message if not.

Add a change as a new file in `identity/src/main/resources/db/migration`:

```
V3__add_something.sql
```

It applies on the next identity start. Never edit an applied migration — Flyway
checksums them and will refuse to start.

The existing database was adopted rather than rebuilt: `V1__baseline.sql` is
recorded as the baseline and was never executed against it, so the live data was
untouched. On an empty database V1 runs normally and produces the same schema.

## The Compose alternative

```bash
docker compose -f deploy/docker-compose.yml up --build
```

Used by CI and for a production-shaped run on one machine. It is not a
prerequisite for anything, and no code path checks for a container.

## Troubleshooting

**Migrations silently do not run.** Spring Boot 4 moved auto-configuration out
of `spring-boot-autoconfigure` into per-technology modules, so `flyway-core`
alone is inert — nothing wires it and the app starts happily with an unmigrated
database. The fix is the `spring-boot-starter-flyway` dependency, which is what
brings `FlywayAutoConfiguration`. If migrations appear to do nothing, check that
starter is still present before looking anywhere else.

**`release version 21 not supported`.** `JAVA_HOME` is pointing at JDK 17. See
the JDK trap above.

**Angular proxy returns 504.** The service behind it is not running. `/api` goes
to `:3000` and `/actuator`, `/saml2` to `:8080`.
