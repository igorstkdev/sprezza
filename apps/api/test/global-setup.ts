// Sobe um PostgreSQL 16 real (Testcontainers) e aplica as migrações.
import type { TestProject } from "vitest/node";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runMigrations } from "../src/db/migrate.js";

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject) {
  container = await new PostgreSqlContainer("postgres:16-alpine")
    .withDatabase("sprezza_test")
    .withUsername("sprezza_owner")
    .withPassword("owner_test")
    .start();
  const ownerUrl = container.getConnectionUri();
  const app = new URL(ownerUrl);
  app.username = "sprezza_app";
  app.password = "app_test";
  await runMigrations(ownerUrl, app.toString());
  project.provide("dbOwnerUrl", ownerUrl);
  project.provide("dbAppUrl", app.toString());
}

export async function teardown() {
  await container?.stop();
}

declare module "vitest" {
  export interface ProvidedContext {
    dbOwnerUrl: string;
    dbAppUrl: string;
  }
}
