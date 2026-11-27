import { z } from "zod";

import { queryInteger } from "./query.js";

// Audit records (P0-009): who did what to which resource, with what outcome,
// under which request. Append-only in the database.

/** Who acted. `user` records carry the user's id; the others carry none. */
export const AUDIT_ACTOR_TYPES = ["user", "anonymous", "system"] as const;

export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

/** `refused`: the platform declined the action (a failed sign-in, an illegal transition). */
export const AUDIT_OUTCOMES = ["succeeded", "refused"] as const;

export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/** The most records one page returns. */
export const AUDIT_PAGE_LIMIT = 100;

/** Metadata is a small object of identifiers and fixed codes; never a secret or an address. */
export const auditMetadataSchema = z.record(z.string(), z.unknown());

export const auditRecordSchema = z.object({
  id: z.uuid(),
  sequence: z.number().int().positive(),
  actorType: z.enum(AUDIT_ACTOR_TYPES),
  actorId: z.uuid().nullable(),
  action: z.string().min(1),
  resourceType: z.string().min(1),
  resourceId: z.uuid().nullable(),
  outcome: z.enum(AUDIT_OUTCOMES),
  correlationId: z.uuid(),
  metadata: auditMetadataSchema,
  createdAt: z.iso.datetime(),
});

export type AuditRecord = z.infer<typeof auditRecordSchema>;

/** Newest first. `nextBefore` pages further back, or is null at the oldest record. */
export const auditPageSchema = z.object({
  records: z.array(auditRecordSchema),
  nextBefore: z.number().int().positive().nullable(),
});

export type AuditPage = z.infer<typeof auditPageSchema>;

export const auditPageQuerySchema = z.object({
  limit: queryInteger(1, AUDIT_PAGE_LIMIT).default(50),
  /** Return records older than this sequence number. */
  before: queryInteger(1, Number.MAX_SAFE_INTEGER).optional(),
});

export type AuditPageQuery = z.infer<typeof auditPageQuerySchema>;
