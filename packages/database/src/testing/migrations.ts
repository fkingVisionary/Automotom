import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Test-only: writes migration folders in drizzle-kit's format.

export interface FixtureMigration {
  readonly tag: string;
  /** The journal's "when" (milliseconds). */
  readonly when: number;
  /** SQL statements, joined with drizzle-kit's statement breakpoints. */
  readonly statements: readonly string[];
}

export function writeMigrations(folder: string, migrations: readonly FixtureMigration[]): string {
  mkdirSync(join(folder, "meta"), { recursive: true });
  const entries = migrations.map((migration, idx) => ({
    idx,
    version: "7",
    when: migration.when,
    tag: migration.tag,
    breakpoints: true,
  }));
  writeFileSync(
    join(folder, "meta", "_journal.json"),
    JSON.stringify({ version: "7", dialect: "postgresql", entries }, null, 2),
  );
  for (const migration of migrations) {
    writeFileSync(
      join(folder, `${migration.tag}.sql`),
      migration.statements.join("\n--> statement-breakpoint\n"),
    );
  }
  return folder;
}

/**
 * Copies a migrations folder verbatim into `folder` (so hashes are unchanged)
 * and adds `extra` migrations after the copied ones.
 */
export function extendMigrations(
  from: string,
  folder: string,
  extra: readonly FixtureMigration[],
): string {
  cpSync(from, folder, { recursive: true });
  const journalFile = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8")) as {
    entries: Record<string, unknown>[];
  };
  for (const migration of extra) {
    journal.entries.push({
      idx: journal.entries.length,
      version: "7",
      when: migration.when,
      tag: migration.tag,
      breakpoints: true,
    });
    writeFileSync(
      join(folder, `${migration.tag}.sql`),
      migration.statements.join("\n--> statement-breakpoint\n"),
    );
  }
  writeFileSync(journalFile, JSON.stringify(journal, null, 2));
  return folder;
}

export interface TemporaryDirectories {
  create(): string;
  removeAll(): void;
}

export function temporaryDirectories(prefix: string): TemporaryDirectories {
  const created: string[] = [];
  return {
    create: () => {
      const directory = mkdtempSync(join(tmpdir(), prefix));
      created.push(directory);
      return directory;
    },
    removeAll: () => {
      for (const directory of created.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  };
}
