import { describeConnectionRole, runtimeRoleProblems, type Database } from "@ecosystem/database";
import type { Logger } from "@ecosystem/logging";

/**
 * The startup check of a runtime process: in production it must connect as a
 * login of the runtime role (owning nothing, no superuser, no bypass of row
 * security), or it refuses to start. Elsewhere, a connection unfit for
 * production is logged and allowed, for local development.
 */
export async function checkRuntimeRole(
  database: Database,
  logger: Logger,
  production: boolean,
): Promise<boolean> {
  const problems = runtimeRoleProblems(await describeConnectionRole(database));
  if (problems.length === 0) {
    logger.info("connected as a login of the runtime role");
    return true;
  }
  if (production) {
    logger.fatal(
      { problems },
      "refusing to start: in production a runtime process connects as a login of the runtime role",
    );
    return false;
  }
  logger.warn({ problems }, "not connected as a login of the runtime role: unfit for production");
  return true;
}
