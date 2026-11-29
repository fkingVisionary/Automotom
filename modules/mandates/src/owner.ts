import { createHash } from "node:crypto";

import {
  canonicalJson,
  anyMandateContentSchema,
  type AnyMandateContent,
  type MandateStatus,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { and, eq } from "drizzle-orm";

import { MandateError, refusalOf } from "./errors.js";

// The owner's mandate operations (M4): register a mandate, declared by the
// SHA-256 of its canonical JSON; activate it, which starts its clock; resume
// a paused one; end one. Only the tables' owner may register, activate or
// resume: the database refuses anyone else (migration 0016), whatever this
// code does. Content is immutable: a change is a new version that names the
// one it supersedes.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** A mandate's content, checked: every limit, question and method it states. */
export function parseMandate(value: unknown): AnyMandateContent {
  const parsed = anyMandateContentSchema.safeParse(value);
  if (!parsed.success) {
    throw new MandateError("invalid", "The mandate is not one the platform can run.");
  }
  return parsed.data;
}

/** The SHA-256 of a mandate's canonical JSON: what declares it. */
export function mandateHash(content: AnyMandateContent): string {
  return sha256(canonicalJson(content));
}

export interface RegisteredMandate {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly contentHash: string;
  readonly status: MandateStatus;
}

async function translated<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw refusalOf(error);
  }
}

/**
 * Registers a mandate the owner declared by its hash, acting for a
 * supervisor account (what its loop creates is attributed to them). A new
 * version names the mandate it supersedes.
 */
export async function registerMandate(
  database: Database,
  value: unknown,
  declaredHash: string,
  supervisorEmail: string,
  supersedes?: string,
): Promise<RegisteredMandate> {
  const content = parseMandate(value);
  // A hypothesis mandate registered since V17 declares its forward eligibility and selection
  // rules; one registered before keeps the procedure it was registered with. The database
  // refuses the same (migration 0020). Only a hypothesis mandate has a kind.
  if (
    "kind" in content &&
    (content.testing.forward.eligibility !== "known-rest-v1" ||
      content.testing.forward.selection !== "distinct-patterns-v1")
  ) {
    throw new MandateError(
      "invalid",
      "A hypothesis mandate declares its forward eligibility and selection rules.",
    );
  }
  const text = canonicalJson(content);
  const contentHash = sha256(text);
  if (contentHash !== declaredHash) {
    throw new MandateError("invalid", "The mandate's SHA-256 is not the declared one.");
  }
  const [supervisor] = await database
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, supervisorEmail.trim().toLowerCase()));
  if (supervisor === undefined) {
    throw new MandateError("not-found", "No supervisor account has this address.");
  }
  let supersededId: string | null = null;
  if (supersedes !== undefined) {
    const [previous] = await database
      .select({ id: schema.researchMandates.id })
      .from(schema.researchMandates)
      .where(eq(schema.researchMandates.name, supersedes));
    if (previous === undefined) {
      throw new MandateError("not-found", "No mandate has the name it supersedes.");
    }
    supersededId = previous.id;
  }
  const version = Number(/-v([0-9]+)$/.exec(content.name)?.[1]);
  const [row] = await translated(() =>
    database
      .insert(schema.researchMandates)
      .values({
        name: content.name,
        version,
        supersedes: supersededId,
        content: text,
        contentHash,
        status: "registered",
        supervisorId: supervisor.id,
        // The database records who registered it.
        registeredBy: "",
      })
      .returning(),
  );
  if (row === undefined) {
    throw new Error("The mandate was not registered.");
  }
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    contentHash: row.contentHash,
    status: row.status,
  };
}

async function setStatus(
  database: Database,
  name: string,
  from: MandateStatus,
  to: MandateStatus,
  reason: string | null,
): Promise<RegisteredMandate> {
  const [row] = await translated(() =>
    database
      .update(schema.researchMandates)
      .set({ status: to, endReason: reason })
      .where(and(eq(schema.researchMandates.name, name), eq(schema.researchMandates.status, from)))
      .returning(),
  );
  if (row === undefined) {
    throw new MandateError("conflict", "No mandate of this name is in the state this needs.");
  }
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    contentHash: row.contentHash,
    status: row.status,
  };
}

/** Activates a registered mandate: its clock starts, and its loop may act within it. */
export function activateMandate(database: Database, name: string): Promise<RegisteredMandate> {
  return setStatus(database, name, "registered", "active", null);
}

/** Resumes a paused mandate (the owner only: resuming grants authority again). */
export function resumeMandate(database: Database, name: string): Promise<RegisteredMandate> {
  return setStatus(database, name, "paused", "active", null);
}

/** Terminates a mandate, for a stated reason. Its records are kept. */
export async function terminateMandate(
  database: Database,
  name: string,
  reason: string,
): Promise<RegisteredMandate> {
  const [row] = await database
    .select({ status: schema.researchMandates.status })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.name, name));
  if (row === undefined) {
    throw new MandateError("not-found", "No mandate has this name.");
  }
  return setStatus(database, name, row.status, "terminated", reason);
}
