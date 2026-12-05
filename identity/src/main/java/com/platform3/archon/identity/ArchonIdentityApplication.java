package com.platform3.archon.identity;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Identity, SSO and persistence for Archon Gaming.
 *
 * <p>This service owns the database. The Node game server holds no connection
 * of its own; it asks this service who a player is and hands results back for
 * storage. Flyway here is the single source of truth for the schema.
 */
@SpringBootApplication
public class ArchonIdentityApplication {

  public static void main(String[] args) {
    SpringApplication.run(ArchonIdentityApplication.class, args);
  }
}
