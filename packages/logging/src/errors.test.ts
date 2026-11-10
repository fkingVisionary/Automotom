import { hostile } from "@ecosystem/testing";
import { describe, expect, it } from "vitest";

import {
  classifyError,
  describeError,
  LOG_POLICY,
  serializeError,
  setLogPolicy,
  type SerializedError,
} from "./index.js";

function expectNoSecrets(output: unknown): void {
  const text = typeof output === "string" ? output : JSON.stringify(output);
  for (const secret of hostile.SECRETS) {
    expect(text).not.toContain(secret);
  }
}

describe("serializeError", () => {
  it("never includes an ordinary error's message, custom fields or message lines that look like frames", () => {
    const serialized = serializeError(hostile.messageError());

    expectNoSecrets(serialized);
    expect(serialized).toMatchObject({ type: "Error", category: "internal" });
    expect(serialized.message).toBeUndefined();
    expect(serialized.stack?.length).toBeGreaterThan(0);
    for (const frame of serialized.stack ?? []) {
      expect(frame).toMatch(/^at /);
    }
  });

  it("keeps a database error's SQLSTATE and approved identifiers, never its message, detail, hint, where or query", () => {
    const serialized = serializeError(new hostile.DatabaseError());

    expectNoSecrets(serialized);
    expect(serialized).toEqual({
      type: "DatabaseError",
      category: "database",
      code: "23505",
      details: {
        severity: "ERROR",
        schema: "public",
        table: "users",
        constraint: "users_email_key",
        routine: "_bt_check_unique",
      },
      stack: expect.any(Array) as unknown,
    });
  });

  it("keeps the frames of an error renamed after construction, as pg renames its errors", () => {
    const serialized = serializeError(new hostile.DatabaseError());

    expect(serialized.stack?.length).toBeGreaterThan(0);
    for (const frame of serialized.stack ?? []) {
      expect(frame).toMatch(/^at /);
    }
  });

  it("keeps no frames when the stack does not start with the error's own header", () => {
    const error = new Error("current message");
    error.stack = `Error: an earlier message\n    at ${hostile.SESSION_TOKEN} (file.js:1:1)`;

    const serialized = serializeError(error);

    expectNoSecrets(serialized);
    expect(serialized.stack).toBeUndefined();
  });

  it("keeps only the frames directly after the header, never text appended to the stack", () => {
    const error = new Error("outer");
    error.stack = [
      "Error: outer",
      "    at handler (/app/dist/route.js:10:5)",
      `Caused by: Error: ${hostile.CONNECTION_STRING}`,
      `    at ${hostile.SESSION_TOKEN} (/app/dist/db.js:1:1)`,
    ].join("\n");

    const serialized = serializeError(error);

    expectNoSecrets(serialized);
    expect(serialized.stack).toEqual(["at handler (/app/dist/route.js:10:5)"]);
  });

  it("drops a query wrapper's SQL and parameters, keeping the driver's code through the cause", () => {
    const serialized = serializeError(hostile.queryError());

    expectNoSecrets(serialized);
    expect(serialized).toMatchObject({
      type: "DrizzleQueryError",
      category: "database",
      cause: { type: "DatabaseError", category: "database", code: "23505" },
    });
    expect(serialized.code).toBeUndefined();
    expect(serialized.details).toBeUndefined();
  });

  it("keeps a network error's code, syscall and errno, never its address, port or message", () => {
    const serialized = serializeError(hostile.connectionError());

    expectNoSecrets(serialized);
    expect(serialized).toMatchObject({
      category: "network",
      code: "ECONNREFUSED",
      details: { syscall: "connect", errno: -111 },
    });
    expect(serialized.details).not.toHaveProperty("address");
    expect(serialized.details).not.toHaveProperty("port");
  });

  it("serialises every member of an AggregateError safely", () => {
    const serialized = serializeError(
      new AggregateError(
        [hostile.connectionError(), hostile.queryError()],
        `all failed: ${hostile.SESSION_TOKEN}`,
      ),
    );

    expectNoSecrets(serialized);
    expect(serialized.category).toBe("network");
    expect(serialized.errors?.map((member) => member.category)).toEqual(["network", "database"]);
  });

  it("follows causes safely and stops at cycles and the depth limit", () => {
    const first = new Error(`first ${hostile.SESSION_TOKEN}`);
    const second = new Error(`second ${hostile.SESSION_TOKEN}`, { cause: first });
    (first as { cause?: unknown }).cause = second;
    let deep: Error = hostile.connectionError();
    for (let index = 0; index < 10; index++) {
      deep = new Error(`level ${String(index)} ${hostile.SESSION_TOKEN}`, { cause: deep });
    }

    const cyclic = serializeError(second);
    const nested = serializeError(deep);

    expectNoSecrets([cyclic, nested]);
    expect(cyclic.cause).toBeDefined();
    expect(cyclic.cause?.cause).toBeUndefined();
    let depth = 0;
    for (
      let current: SerializedError | undefined = nested;
      current !== undefined;
      current = current.cause
    ) {
      depth++;
    }
    expect(depth).toBe(5);
  });

  it("records only the kind of a thrown non-error value", () => {
    const nonError = { type: "NonErrorValue", category: "internal" };

    expect(serializeError(`token ${hostile.SESSION_TOKEN}`)).toEqual(nonError);
    expect(serializeError({ message: hostile.SESSION_TOKEN, stack: hostile.PASSWORD })).toEqual(
      nonError,
    );
    expect(serializeError(null)).toEqual(nonError);
    expect(serializeError(undefined)).toEqual(nonError);
  });

  it("drops codes and type names that are not plain identifiers", () => {
    const error = Object.assign(new Error("x"), {
      code: `invalid password ${hostile.SESSION_TOKEN}`,
    });
    error.name = `Bad name ${hostile.SESSION_TOKEN}`;

    const serialized = serializeError(error);

    expectNoSecrets(serialized);
    expect(serialized.code).toBeUndefined();
    expect(serialized.type).toBe("Error");
  });

  it("does not approve database fields that are not plain identifiers", () => {
    const error = Object.assign(new hostile.DatabaseError(), {
      table: `users ${hostile.ROW_VALUE}`,
    });

    const serialized = serializeError(error);

    expectNoSecrets(serialized);
    expect(serialized.details).not.toHaveProperty("table");
    expect(serialized.details).toHaveProperty("constraint", "users_email_key");
  });

  it("keeps the message of errors whose class declares its messages safe, and only those", () => {
    class MigrationFailure extends Error {
      static {
        setLogPolicy(this, { category: "database", safeMessage: true });
      }
    }
    class UnsafeFailure extends Error {
      static {
        setLogPolicy(this, { category: "client", safeMessage: false });
      }
    }

    expect(
      serializeError(new MigrationFailure("Migration 0001_users failed (SQLSTATE 42P01).")),
    ).toMatchObject({
      type: "MigrationFailure",
      category: "database",
      message: "Migration 0001_users failed (SQLSTATE 42P01).",
    });
    const unsafe = serializeError(new UnsafeFailure(hostile.SESSION_TOKEN));
    expectNoSecrets(unsafe);
    expect(unsafe).toMatchObject({ type: "UnsafeFailure", category: "client" });
    expect(unsafe.message).toBeUndefined();
    expect(LOG_POLICY).toBe(Symbol.for("ecosystem.error.log-policy"));
  });

  it("ignores a malformed log policy", () => {
    const error = new Error(hostile.SESSION_TOKEN);
    Object.defineProperty(error, LOG_POLICY, { value: { category: "made-up", safeMessage: true } });

    const serialized = serializeError(error);

    expectNoSecrets(serialized);
    expect(serialized.category).toBe("internal");
  });

  it.each([
    ["throwing getters", hostile.uninspectableError],
    ["a proxy whose traps throw", hostile.proxiedError],
  ])("never throws, and records nothing, for an error with %s", (_case, create) => {
    let serialized: SerializedError | undefined;

    expect(() => (serialized = serializeError(create()))).not.toThrow();
    expect(serialized).toEqual({ type: "UninspectableError", category: "internal" });
    expect(classifyError(create())).toBe("internal");
    expect(describeError(create())).toBe("UninspectableError [internal]");
  });

  it("keeps what it could read when only a cause cannot be inspected", () => {
    const serialized = serializeError(
      Object.assign(new hostile.DatabaseError(), { cause: hostile.uninspectableError() }),
    );

    expectNoSecrets(serialized);
    expect(serialized).toMatchObject({
      code: "23505",
      cause: { type: "UninspectableError", category: "internal" },
    });
  });

  it("passes an already serialised error through unchanged", () => {
    const serialized = serializeError(new hostile.DatabaseError());

    expect(serializeError(serialized)).toBe(serialized);
    expect(Object.isFrozen(serialized)).toBe(true);
  });
});

describe("classifyError", () => {
  it.each<[string, unknown, string]>([
    ["a database error", new hostile.DatabaseError(), "database"],
    ["a query wrapper", hostile.queryError(), "database"],
    ["a refused connection", hostile.connectionError(), "network"],
    [
      "a socket timeout",
      Object.assign(new Error("x"), { code: "ETIMEDOUT", syscall: "connect" }),
      "timeout",
    ],
    ["a TypeError", new TypeError("x"), "programming"],
    [
      "a Node.js argument error",
      Object.assign(new Error("x"), { code: "ERR_INVALID_ARG_TYPE" }),
      "programming",
    ],
    [
      "a Fastify client error",
      Object.assign(new Error("x"), { code: "FST_ERR_CTP_INVALID_JSON_BODY", statusCode: 400 }),
      "client",
    ],
    [
      "a Fastify server error",
      Object.assign(new Error("x"), { code: "FST_ERR_HOOK_TIMEOUT", statusCode: 500 }),
      "internal",
    ],
    [
      "a Fastify validation error",
      Object.assign(new Error("x"), { code: "FST_ERR_VALIDATION", statusCode: 400 }),
      "validation",
    ],
    ["anything else", new Error("x"), "internal"],
    ["a thrown string", "x", "internal"],
  ])("classifies %s", (_case, error, category) => {
    expect(classifyError(error)).toBe(category);
  });
});

describe("describeError", () => {
  it("renders the safe serialisation for operators, cause by cause", () => {
    const text = describeError(hostile.queryError());

    expectNoSecrets(text);
    expect(text).toBe(
      [
        "DrizzleQueryError [database]",
        "  caused by DatabaseError [database 23505] (severity=ERROR, schema=public, table=users, constraint=users_email_key, routine=_bt_check_unique)",
      ].join("\n"),
    );
  });

  it("includes messages declared safe", () => {
    class SafeFailure extends Error {
      static {
        setLogPolicy(this, { category: "configuration", safeMessage: true });
      }
    }

    expect(describeError(new SafeFailure("DATABASE_URL is not set."))).toBe(
      "SafeFailure [configuration]: DATABASE_URL is not set.",
    );
  });
});
