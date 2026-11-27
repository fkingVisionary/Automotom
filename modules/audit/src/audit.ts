import type { AuditActorType, AuditOutcome, AuditPage, AuditPageQuery } from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { desc, lt } from "drizzle-orm";

/** A database or an open transaction: audit records are written in the caller's transaction. */
export type AuditExecutor = Database | DatabaseTransaction;

/**
 * One audit record. `metadata` holds identifiers and fixed codes only: never
 * a secret, a password, a token or an email address.
 */
export interface AuditEntry {
  readonly actor:
    | { readonly type: Extract<AuditActorType, "user">; readonly id: string }
    | { readonly type: Exclude<AuditActorType, "user"> };
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId?: string;
  readonly outcome: AuditOutcome;
  /** The request id of the API request that caused the record. */
  readonly correlationId: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

/**
 * Records an action. Where the caller makes the change in its own
 * transaction, it calls this inside that transaction, so the record exists
 * exactly when the change does (the registry does). Sign-in and sign-out are
 * audited right after their change instead (apps/api/src/routes/auth.ts).
 * The table is append-only and its constraints check every field.
 */
export async function recordAudit(executor: AuditExecutor, entry: AuditEntry): Promise<void> {
  await executor.insert(schema.auditLogs).values({
    actorType: entry.actor.type,
    actorId: entry.actor.type === "user" ? entry.actor.id : null,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    outcome: entry.outcome,
    correlationId: entry.correlationId,
    metadata: entry.metadata ?? {},
  });
}

/** A page of audit records, newest first. */
export async function listAuditRecords(
  database: Database,
  query: AuditPageQuery,
): Promise<AuditPage> {
  const rows = await database
    .select()
    .from(schema.auditLogs)
    .where(query.before === undefined ? undefined : lt(schema.auditLogs.sequence, query.before))
    .orderBy(desc(schema.auditLogs.sequence))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    records: page.map((row) => ({
      id: row.id,
      sequence: row.sequence,
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      outcome: row.outcome,
      correlationId: row.correlationId,
      metadata: row.metadata as Record<string, unknown>,
      createdAt: row.createdAt.toISOString(),
    })),
    nextBefore: rows.length > query.limit && last !== undefined ? last.sequence : null,
  };
}
