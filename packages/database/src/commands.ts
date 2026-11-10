import { baseEnv, defineEnv, loadConfig, type EnvSource } from "@ecosystem/config";

import { closeDatabase, createDatabase } from "./client.js";
import { databaseEnv } from "./env.js";
import { runMigrations, type RunMigrationsOptions } from "./migrations.js";

/** Configuration for the database maintenance commands. */
export const maintenanceEnv = defineEnv({ ...baseEnv, ...databaseEnv });

export interface CommandIo {
  readonly env: EnvSource;
  readonly stdout: { write(text: string): unknown };
}

/**
 * `pnpm db:migrate`: applies pending migrations. Throws (and the process exits
 * non-zero) on invalid configuration or a refused or failed run; neither error
 * contains configuration values.
 */
export async function migrateCommand(
  io: CommandIo,
  options: RunMigrationsOptions = {},
): Promise<void> {
  const config = loadConfig(maintenanceEnv, io.env);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-migrate",
  });
  try {
    const result = await runMigrations(database, options);
    const summary = `Database schema is up to date (${count(result.total, "migration")}).`;
    io.stdout.write(
      result.applied.length === 0
        ? `${summary}\n`
        : `Applied ${count(result.applied.length, "migration")}: ${result.applied.join(", ")}. ${summary}\n`,
    );
  } finally {
    await closeDatabase(database);
  }
}

function count(amount: number, noun: string): string {
  return `${String(amount)} ${noun}${amount === 1 ? "" : "s"}`;
}
