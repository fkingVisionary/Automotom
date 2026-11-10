import { baseEnv, defineEnv, loadConfig, type EnvSource } from "@ecosystem/config";
import { describeError } from "@ecosystem/logging";

import { closeDatabase, createDatabase } from "./client.js";
import { databaseEnv } from "./env.js";
import { runMigrations, type RunMigrationsOptions } from "./migrations.js";
import { runSeeds, type RunSeedsOptions, type Seed } from "./seeding.js";
import { seeds as shippedSeeds } from "./seeds/index.js";

/** Configuration for the database maintenance commands. */
export const maintenanceEnv = defineEnv({ ...baseEnv, ...databaseEnv });

export interface CommandIo {
  readonly env: EnvSource;
  readonly stdout: { write(text: string): unknown };
}

export interface CliIo extends CommandIo {
  readonly stderr: { write(text: string): unknown };
}

/**
 * Runs a command for a bin entry point and returns its exit code. Failures
 * are reported through describeError: safe messages, categories and codes,
 * never raw driver errors, SQL parameters or connection strings.
 */
export async function runCommand<TIo extends CliIo>(
  command: (io: TIo) => Promise<void>,
  io: TIo,
): Promise<number> {
  try {
    await command(io);
    return 0;
  } catch (error) {
    io.stderr.write(`${describeError(error)}\n`);
    return 1;
  }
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

/**
 * `pnpm db:seed`: runs the shipped seeds (src/seeds/) in one transaction.
 * Refuses unless the schema is exactly up to date.
 */
export async function seedCommand(
  io: CommandIo,
  options: RunSeedsOptions = {},
  seeds: readonly Seed[] = shippedSeeds,
): Promise<void> {
  const config = loadConfig(maintenanceEnv, io.env);
  const database = createDatabase({ url: config.DATABASE_URL, applicationName: "ecosystem-seed" });
  try {
    const result = await runSeeds(database, seeds, options);
    io.stdout.write(
      result.seeds.length === 0
        ? "No seeds to run.\n"
        : `Ran ${count(result.seeds.length, "seed")}: ${result.seeds.join(", ")}.\n`,
    );
  } finally {
    await closeDatabase(database);
  }
}

function count(amount: number, noun: string): string {
  return `${String(amount)} ${noun}${amount === 1 ? "" : "s"}`;
}
