import { randomBytes } from "node:crypto";

import { Secret } from "@ecosystem/config";

import { closeDatabase, createDatabase, type Database } from "../client.js";
import { createRuntimeLogin, type RuntimeKind } from "../runtime-role.js";

// Test-only: a login of a runtime role (migrations 0008, 0010 and 0012) on a
// test database, to run code or SQL with exactly the API's, a worker's or the
// evaluation service's privileges.

export interface RuntimeConnection {
  readonly role: string;
  readonly url: Secret;
  readonly database: Database;
  /** Closes the connection and drops the login. */
  readonly close: () => Promise<void>;
}

let logins = 0;

export async function connectAsRuntime(
  admin: Database,
  adminUrl: Secret,
  kind: RuntimeKind = "api",
): Promise<RuntimeConnection> {
  logins += 1;
  const role = `test_runtime_${String(process.pid)}_${String(logins)}_${randomBytes(3).toString("hex")}`;
  const password = randomBytes(24).toString("base64url");
  await createRuntimeLogin(admin, role, password, kind);
  const url = new URL(adminUrl.reveal());
  url.username = role;
  url.password = password;
  const secret = new Secret(url.toString());
  const database = createDatabase({ url: secret, applicationName: "ecosystem-runtime-test" });
  return {
    role,
    url: secret,
    database,
    close: async () => {
      await closeDatabase(database);
      await admin.$client.query(`DROP ROLE IF EXISTS "${role}"`);
    },
  };
}
