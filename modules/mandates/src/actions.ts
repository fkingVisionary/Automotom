import { recordAudit } from "@ecosystem/audit";
import {
  mandateActionRequestSchema,
  type MandateActionRequest,
  type MandateStatus,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { and, eq, inArray } from "drizzle-orm";

import { MandateError, refusalOf } from "./errors.js";

// A person's actions on a mandate through the API (M4): pause it, or end it.
// Both only reduce what the loop may do. Resuming a paused mandate grants its
// authority again, so it is the owner's (pnpm mandate resume), as activating
// and every change of a mandate's content are; the database refuses them to
// the API's role whatever this code does (migration 0016).

export interface ActionContext {
  readonly userId: string;
  readonly correlationId: string;
}

/** Applies a person's action to a mandate, with its audit record. */
export async function applyMandateAction(
  database: Database,
  context: ActionContext,
  mandateId: string,
  input: MandateActionRequest,
): Promise<{ id: string; status: MandateStatus }> {
  const request = mandateActionRequestSchema.parse(input);
  const from: MandateStatus[] =
    request.action === "pause" ? ["active"] : ["registered", "active", "paused"];
  const to: MandateStatus = request.action === "pause" ? "paused" : "terminated";
  try {
    return await database.transaction(async (transaction) => {
      const [row] = await transaction
        .update(schema.researchMandates)
        .set({ status: to, endReason: request.reason })
        .where(
          and(
            eq(schema.researchMandates.id, mandateId),
            inArray(schema.researchMandates.status, from),
          ),
        )
        .returning({ id: schema.researchMandates.id, status: schema.researchMandates.status });
      if (row === undefined) {
        const [exists] = await transaction
          .select({ id: schema.researchMandates.id })
          .from(schema.researchMandates)
          .where(eq(schema.researchMandates.id, mandateId));
        throw exists === undefined
          ? new MandateError("not-found", "No mandate has this id.")
          : new MandateError("conflict", "The mandate is not in a state this action applies to.");
      }
      await recordAudit(transaction, {
        actor: { type: "user", id: context.userId },
        action: `mandate.${request.action === "pause" ? "paused" : "terminated"}`,
        resourceType: "mandate",
        resourceId: mandateId,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: { status: row.status },
      });
      return row;
    });
  } catch (error) {
    throw refusalOf(error);
  }
}
