import { setLogPolicy } from "@ecosystem/logging";
import { drizzle } from "drizzle-orm/node-postgres";

import type { Database, DatabaseTransaction } from "./client.js";
import { errorCode } from "./errors.js";
import {
  compareMigrations,
  DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
  readAppliedMigrations,
  readMigrations,
  withMigrationLock,
  type MigrationStatus,
} from "./migrations.js";
import * as schema from "./schema/index.js";

/**
 * Reference or configuration data loaded into the database, such as the
 * founding agents (P1-012).
 */
export interface Seed {
  /** Unique, stable name, e.g. "founding-agents". */
  readonly name: string;
  /**
   * Writes the data. Must be idempotent (for example insert ... on conflict
   * do nothing): running it again leaves the database unchanged.
   */
  run(transaction: DatabaseTransaction): Promise<void>;
}

export interface RunSeedsOptions {
  /** Migrations the schema must match before seeding. Default: the shipped migrations. */
  readonly migrationsFolder?: string;
  /** How long to wait for the database maintenance lock. Default 30 seconds. */
  readonly lockTimeoutMs?: number;
}

export type SeedFailure =
  | { readonly kind: "duplicate-name"; readonly name: string }
  | {
      readonly kind: "schema-not-current";
      readonly state: MigrationStatus["state"];
      readonly pending: number;
    }
  | { readonly kind: "failed"; readonly name: string; readonly code: string };

/** A seed run was refused or failed. Nothing from the run was written. */
export class SeedError extends Error {
  static {
    this.prototype.name = "SeedError";
    // Messages contain seed names, SQLSTATEs and migration states only.
    setLogPolicy(this, { category: "database", safeMessage: true });
  }

  readonly failure: SeedFailure;

  constructor(failure: SeedFailure, options?: ErrorOptions) {
    super(describeSeedFailure(failure), options);
    this.failure = failure;
  }
}

export function describeSeedFailure(failure: SeedFailure): string {
  switch (failure.kind) {
    case "duplicate-name":
      return `More than one seed is named "${failure.name}". Seed names must be unique.`;
    case "schema-not-current":
      return `Seeds only run against a schema that is exactly up to date, but migrations are ${failure.state}${failure.state === "pending" ? ` (${String(failure.pending)} pending)` : ""}. Run pnpm db:migrate first.`;
    case "failed":
      return `Seed "${failure.name}" failed (SQLSTATE ${failure.code}). The whole run was rolled back, so nothing from it was written.`;
  }
}

/**
 * Runs seeds in order, in one transaction, while holding the database
 * maintenance lock (so it never overlaps a migration run). Refuses unless the
 * schema is exactly up to date. With idempotent seeds, safe to run repeatedly.
 */
export async function runSeeds(
  database: Database,
  seeds: readonly Seed[],
  options: RunSeedsOptions = {},
): Promise<{ readonly seeds: readonly string[] }> {
  const names = new Set<string>();
  for (const seed of seeds) {
    if (names.has(seed.name)) {
      throw new SeedError({ kind: "duplicate-name", name: seed.name });
    }
    names.add(seed.name);
  }
  const files = readMigrations(options.migrationsFolder);

  return withMigrationLock(
    database,
    options.lockTimeoutMs ?? DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
    async (client) => {
      const status = compareMigrations(files, await readAppliedMigrations(client));
      if (status.state !== "up-to-date") {
        throw new SeedError({
          kind: "schema-not-current",
          state: status.state,
          pending: status.pending.length,
        });
      }
      await drizzle({ client, schema }).transaction(async (transaction) => {
        for (const seed of seeds) {
          try {
            await seed.run(transaction);
          } catch (error) {
            throw new SeedError(
              { kind: "failed", name: seed.name, code: errorCode(error) },
              { cause: error },
            );
          }
        }
      });
      return { seeds: seeds.map((seed) => seed.name) };
    },
  );
}
