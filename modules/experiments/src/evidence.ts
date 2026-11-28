import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  EVIDENCE_PAGE_LIMIT,
  type EvidencePage,
  type EvidencePageQuery,
  type EvidenceRecord,
  type EvidenceVerification,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { asc, count, eq, gt } from "drizzle-orm";
import { z } from "zod";

import { ExperimentError } from "./errors.js";

// The evidence chain (migration 0008) as the control plane reads it: pages of
// records, a full recomputation of every hash and link, and anchors: the
// chain's head at a moment, committed to git, so that a later rewrite of any
// record up to it, by anyone who holds the database, contradicts git.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const GENESIS = "0".repeat(64);

type EvidenceRow = typeof schema.evidenceRecords.$inferSelect;

function recordOf(row: EvidenceRow): EvidenceRecord {
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload) as unknown;
  } catch {
    payload = row.payload;
  }
  return {
    sequence: row.sequence,
    kind: row.kind,
    experimentId: row.experimentId,
    attemptId: row.attemptId,
    payload,
    payloadHash: row.payloadHash,
    previousHash: row.previousHash,
    recordHash: row.recordHash,
    recordedAt: row.recordedAt.toISOString(),
  };
}

export async function ledgerId(database: Database | DatabaseTransaction): Promise<string> {
  const [row] = await database.select({ id: schema.researchLedger.id }).from(schema.researchLedger);
  if (row === undefined) {
    throw new ExperimentError(
      "not-found",
      "The research ledger has no identity: run the migrations.",
    );
  }
  return row.id;
}

/** A page of evidence records, oldest first, after a sequence number. */
export async function listEvidence(
  database: Database,
  query: EvidencePageQuery,
): Promise<EvidencePage> {
  const limit = Math.min(query.limit, EVIDENCE_PAGE_LIMIT);
  const rows = await database
    .select()
    .from(schema.evidenceRecords)
    .where(gt(schema.evidenceRecords.sequence, query.after ?? 0))
    .orderBy(asc(schema.evidenceRecords.sequence))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    ledgerId: await ledgerId(database),
    records: page.map(recordOf),
    nextAfter: rows.length > limit ? (page.at(-1)?.sequence ?? null) : null,
  };
}

/** The hash a record must have: over the previous hash, its sequence, its kind and its payload's hash. */
export function expectedRecordHash(
  previousHash: string,
  sequence: number,
  kind: string,
  payloadHash: string,
): string {
  return sha256(`${previousHash}:${String(sequence)}:${kind}:${payloadHash}`);
}

const VERIFY_PAGE = 2000;

/**
 * Recomputes every evidence record's hashes and links, in order, outside the
 * database: each payload's hash, each record's hash, each link to the record
 * before, and the sequence without gaps.
 */
export async function verifyEvidence(database: Database): Promise<EvidenceVerification> {
  // One snapshot: records appended while it reads are not part of what it
  // verifies, so concurrent writers never make an intact chain look broken.
  return database.transaction((transaction) => verifyIn(transaction), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
}

async function verifyIn(database: DatabaseTransaction): Promise<EvidenceVerification> {
  let previous = GENESIS;
  let expectedSequence = 1;
  let firstBroken: number | null = null;
  let records = 0;
  for (;;) {
    const rows = await database
      .select()
      .from(schema.evidenceRecords)
      .where(gt(schema.evidenceRecords.sequence, expectedSequence - 1))
      .orderBy(asc(schema.evidenceRecords.sequence))
      .limit(VERIFY_PAGE);
    for (const row of rows) {
      records += 1;
      const intact =
        row.sequence === expectedSequence &&
        row.previousHash === previous &&
        sha256(row.payload) === row.payloadHash &&
        expectedRecordHash(row.previousHash, row.sequence, row.kind, row.payloadHash) ===
          row.recordHash;
      if (!intact && firstBroken === null) {
        firstBroken = Math.min(row.sequence, expectedSequence);
      }
      previous = row.recordHash;
      expectedSequence = row.sequence + 1;
    }
    if (rows.length < VERIFY_PAGE) {
      break;
    }
  }
  const [total] = await database.select({ count: count() }).from(schema.evidenceRecords);
  if (firstBroken === null && (total?.count ?? 0) !== records) {
    firstBroken = expectedSequence;
  }
  return {
    ledgerId: await ledgerId(database),
    records,
    headSequence: expectedSequence - 1,
    headHash: previous,
    intact: firstBroken === null,
    firstBroken,
  };
}

/** An evidence anchor: the chain's head at a moment, for a file committed to git. */
export const evidenceAnchorSchema = z
  .object({
    format: z.literal("ecosystem-evidence-anchor/1"),
    ledgerId: z.uuid(),
    date: z.iso.date(),
    anchoredAt: z.iso.datetime(),
    headSequence: z.number().int().nonnegative(),
    headHash: z.string().regex(/^[0-9a-f]{64}$/),
    records: z.number().int().nonnegative(),
  })
  .strict();

export type EvidenceAnchor = z.infer<typeof evidenceAnchorSchema>;

/** The directory anchors are committed under, from the repository root. */
export const ANCHOR_DIRECTORY = "research/evidence-anchors";

/** An anchor's path in the repository: one file per ledger and day. */
export function anchorPath(anchor: Pick<EvidenceAnchor, "ledgerId" | "date">): string {
  return `${ANCHOR_DIRECTORY}/${anchor.ledgerId}/${anchor.date}.json`;
}

/**
 * Takes an anchor of the chain as it stands, after verifying the whole chain:
 * a broken chain is never anchored.
 */
export async function takeAnchor(
  database: Database,
  now: Date = new Date(),
): Promise<EvidenceAnchor> {
  const verification = await verifyEvidence(database);
  if (!verification.intact) {
    throw new ExperimentError("conflict", "The evidence chain is broken: it is not anchored.");
  }
  return {
    format: "ecosystem-evidence-anchor/1",
    ledgerId: verification.ledgerId,
    date: now.toISOString().slice(0, 10),
    anchoredAt: now.toISOString(),
    headSequence: verification.headSequence,
    headHash: verification.headHash,
    records: verification.records,
  };
}

export type AnchorCheck =
  | { readonly status: "consistent" }
  | { readonly status: "other-ledger" }
  | { readonly status: "contradicted"; readonly reason: "missing-record" | "different-hash" };

/**
 * Checks an anchor against the database: the record at its head must still
 * have its hash. Any change to a record up to the head changes that hash.
 */
export async function checkAnchor(
  database: Database,
  anchor: EvidenceAnchor,
): Promise<AnchorCheck> {
  if (anchor.ledgerId !== (await ledgerId(database))) {
    return { status: "other-ledger" };
  }
  if (anchor.headSequence === 0) {
    return anchor.headHash === GENESIS
      ? { status: "consistent" }
      : { status: "contradicted", reason: "different-hash" };
  }
  const [row] = await database
    .select({ recordHash: schema.evidenceRecords.recordHash })
    .from(schema.evidenceRecords)
    .where(eq(schema.evidenceRecords.sequence, anchor.headSequence));
  if (row === undefined) {
    return { status: "contradicted", reason: "missing-record" };
  }
  return row.recordHash === anchor.headHash
    ? { status: "consistent" }
    : { status: "contradicted", reason: "different-hash" };
}

/**
 * The anchors written for a ledger under a root (a repository checkout), oldest
 * first. A malformed anchor file is refused: it is not silently skipped.
 */
export function anchorsIn(root: string, ledger: string): EvidenceAnchor[] {
  const directory = resolve(root, ANCHOR_DIRECTORY, ledger);
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort()
    .map((name) => {
      const parsed = evidenceAnchorSchema.safeParse(
        JSON.parse(readFileSync(join(directory, name), "utf8")),
      );
      if (!parsed.success) {
        throw new ExperimentError("invalid", "A committed evidence anchor is malformed.");
      }
      // An anchor is filed under its own ledger and day: a moved or renamed file is not one.
      if (`${parsed.data.date}.json` !== name || parsed.data.ledgerId !== ledger) {
        throw new ExperimentError(
          "invalid",
          "A committed evidence anchor is filed under another ledger or day than its own.",
        );
      }
      return parsed.data;
    });
}
