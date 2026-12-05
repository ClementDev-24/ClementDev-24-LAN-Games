package com.platform3.archon.identity;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Guards the two promises Phase 0 makes about the schema.
 *
 * <p>The first promise is that the migrations actually run. That sounds too
 * obvious to test, but it is exactly what failed when this was built: Spring
 * Boot 4 moved auto-configuration into per-technology modules, so {@code
 * flyway-core} on its own was inert. The application started, reported healthy,
 * and migrated nothing at all. A test that asserts on the resulting version
 * catches that; a test that merely loads the context does not.
 *
 * <p>The second promise is that adopting the existing database does not touch
 * the data in it — nine real accounts were riding on that.
 */
@Testcontainers
class FlywayMigrationTest {

  @Container
  static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:14");

  private static DataSource dataSource() {
    PGSimpleDataSource ds = new PGSimpleDataSource();
    ds.setUrl(POSTGRES.getJdbcUrl());
    ds.setUser(POSTGRES.getUsername());
    ds.setPassword(POSTGRES.getPassword());
    return ds;
  }

  private static Flyway flyway(String schema, boolean baselineOnMigrate) {
    return Flyway.configure()
        .dataSource(dataSource())
        .schemas(schema)
        .defaultSchema(schema)
        .locations("classpath:db/migration")
        .baselineOnMigrate(baselineOnMigrate)
        .baselineVersion("1")
        .load();
  }

  private static void exec(String schema, String... statements) throws Exception {
    try (Connection c = dataSource().getConnection(); Statement s = c.createStatement()) {
      s.execute("CREATE SCHEMA IF NOT EXISTS " + schema);
      s.execute("SET search_path TO " + schema);
      for (String sql : statements) {
        s.execute(sql);
      }
    }
  }

  private static boolean tableExists(String schema, String table) throws Exception {
    try (Connection c = dataSource().getConnection(); Statement s = c.createStatement()) {
      ResultSet rs =
          s.executeQuery(
              "SELECT count(*) FROM information_schema.tables WHERE table_schema = '"
                  + schema
                  + "' AND table_name = '"
                  + table
                  + "'");
      rs.next();
      return rs.getInt(1) > 0;
    }
  }

  private static int count(String schema, String table) throws Exception {
    try (Connection c = dataSource().getConnection(); Statement s = c.createStatement()) {
      ResultSet rs = s.executeQuery("SELECT count(*) FROM " + schema + "." + table);
      rs.next();
      return rs.getInt(1);
    }
  }

  @Test
  void migratesAnEmptyDatabaseToTheLatestVersion() throws Exception {
    Flyway flyway = flyway("fresh", false);

    var result = flyway.migrate();

    assertThat(result.success).isTrue();
    assertThat(result.migrationsExecuted).isEqualTo(2);
    assertThat(flyway.info().current().getVersion()).hasToString("2");

    // The schema the application expects must all be there.
    for (String table :
        new String[] {
          "users", "sessions", "webauthn_credentials", "webauthn_challenges",
          "games", "matches", "dm_messages", "access_requests", "invitations",
          "email_otps", "scoreboard_resets"
        }) {
      assertThat(tableExists("fresh", table)).as(table).isTrue();
    }

    // V2 drops it, so a fresh database must not end up with it either.
    assertThat(tableExists("fresh", "password_resets")).isFalse();
  }

  @Test
  void adoptsAnExistingDatabaseWithoutTouchingItsData() throws Exception {
    // Stand in for the live database: the pre-Flyway schema, already populated.
    exec(
        "legacy",
        "CREATE TABLE users ("
            + " id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE,"
            + " display_name TEXT NOT NULL, password_hash TEXT,"
            + " rating INTEGER NOT NULL DEFAULT 1200,"
            + " settings JSONB NOT NULL DEFAULT '{}'::jsonb,"
            + " created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_login_at TIMESTAMPTZ)",
        "CREATE TABLE password_resets ("
            + " token_hash TEXT PRIMARY KEY,"
            + " user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
            + " created_at TIMESTAMPTZ NOT NULL DEFAULT now(),"
            + " expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ)",
        "INSERT INTO users (email, display_name, password_hash)"
            + " VALUES ('someone@platform3solutions.com', 'Someone', 'scrypt$16384$8$1$c2FsdA==$aGFzaA==')");

    assertThat(count("legacy", "users")).isEqualTo(1);

    var result = flyway("legacy", true).migrate();

    // V1 is recorded as the baseline, not run, so only V2 is applied.
    assertThat(result.success).isTrue();
    assertThat(result.migrationsExecuted).isEqualTo(1);
    assertThat(flyway("legacy", true).info().current().getVersion()).hasToString("2");

    // The account survived, password hash and all.
    assertThat(count("legacy", "users")).isEqualTo(1);
    try (Connection c = dataSource().getConnection(); Statement s = c.createStatement()) {
      ResultSet rs = s.executeQuery("SELECT email, password_hash FROM legacy.users");
      rs.next();
      assertThat(rs.getString("email")).isEqualTo("someone@platform3solutions.com");
      assertThat(rs.getString("password_hash")).startsWith("scrypt$16384$8$1$");
    }

    // And the dead table is gone.
    assertThat(tableExists("legacy", "password_resets")).isFalse();
  }
}
