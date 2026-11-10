import { EventEmitter } from "node:events";
import { Readable } from "node:stream";

import { runCommand } from "@ecosystem/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createSupervisorCommand,
  setPasswordCommand,
  type AccountCommandIo,
  type CommandInput,
} from "./commands.js";
import { createSession, validateSession } from "./sessions.js";
import {
  migratedDatabase,
  supervisor,
  TEST_SCRYPT_PARAMETERS,
  testHasher,
  uniqueEmail,
  type MigratedDatabase,
} from "./testing/database.js";
import { findUserByEmail } from "./users.js";

let db: MigratedDatabase;

beforeAll(async () => {
  db = await migratedDatabase();
});

afterAll(async () => {
  await db.close();
});

const PASSWORD = "sentinel command passphrase 42";
const HASHER = { parameters: TEST_SCRYPT_PARAMETERS };

function output(): { write(text: string): void; text(): string } {
  const chunks: string[] = [];
  return {
    write: (text) => {
      chunks.push(text);
    },
    text: () => chunks.join(""),
  };
}

/** Runs a command as its bin entry point does. */
async function run(
  command: (io: AccountCommandIo) => Promise<void>,
  args: string[],
  stdin: CommandInput,
  env: Record<string, string> = { NODE_ENV: "test", DATABASE_URL: db.url },
) {
  const stdout = output();
  const stderr = output();
  const exitCode = await runCommand(command, { env, args, stdin, stdout, stderr });
  return { exitCode, stdout: stdout.text(), stderr: stderr.text() };
}

const create = (io: AccountCommandIo) => createSupervisorCommand(io, HASHER);
const reset = (io: AccountCommandIo) => setPasswordCommand(io, HASHER);

/** A terminal that types `lines` when prompted, recording whether raw mode was used. */
function terminal(lines: string[]): CommandInput & { rawModes: boolean[] } {
  const events = new EventEmitter();
  const rawModes: boolean[] = [];
  return {
    isTTY: true,
    rawModes,
    setRawMode(mode: boolean) {
      rawModes.push(mode);
      if (mode) {
        const line = lines.shift();
        if (line !== undefined) {
          setImmediate(() => {
            // Typed one character at a time, as a terminal in raw mode sends them.
            for (const character of line) {
              events.emit("data", character);
            }
          });
        }
      }
    },
    setEncoding: () => undefined,
    resume: () => undefined,
    pause: () => undefined,
    on: (event, listener) => events.on(event, listener),
    off: (event, listener) => events.off(event, listener),
    [Symbol.asyncIterator]: () => Readable.from([])[Symbol.asyncIterator](),
  };
}

describe("pnpm auth:create-supervisor", () => {
  it("creates a supervisor, reading the password from piped standard input", async () => {
    const email = uniqueEmail();

    const result = await run(
      create,
      ["--email", email, "--name", "Ada Supervisor"],
      Readable.from([`${PASSWORD}\n`]),
    );

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toMatch(
      new RegExp(`^Created supervisor ${email} \\(id [0-9a-f-]{36}\\)`),
    );
    const user = await findUserByEmail(db.database, email);
    expect(user).toMatchObject({
      role: "supervisor",
      status: "active",
      displayName: "Ada Supervisor",
    });
    expect(await testHasher().verify(PASSWORD, user?.passwordHash ?? "")).toBe(true);
  });

  it("prompts on a terminal without echoing, and asks for the password twice", async () => {
    const email = uniqueEmail();
    const stdin = terminal([`${PASSWORD}\r`, `${PASSWORD}\r`]);

    const result = await run(create, ["--email", email, "--name", "Ada"], stdin);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("New password (hidden): \nRepeat the password: \n");
    expect(stdin.rawModes).toEqual([true, false, true, false]);
    expect(await findUserByEmail(db.database, email)).toBeDefined();
  });

  it.each([
    ["the passwords do not match", [`${PASSWORD}\r`, `${PASSWORD}x\r`], /do not match/],
    ["the user cancels", [`${PASSWORD.slice(0, 5)}\u0003`], /Cancelled/],
    ["the password is too short", ["short\r"], /at least 15 characters/],
  ])("changes nothing when %s on a terminal", async (_case, lines, message) => {
    const email = uniqueEmail();

    const result = await run(create, ["--email", email, "--name", "Ada"], terminal(lines));

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(message);
    expect(result.stderr).not.toContain(PASSWORD.slice(0, 5));
    expect(await findUserByEmail(db.database, email)).toBeUndefined();
  });

  it.each([
    ["no arguments", []],
    ["a missing display name", ["--email", "a@example.test"]],
    [
      "a password on the command line",
      ["--email", "a@example.test", "--name", "Ada", "--password", "sentinel-argv-secret"],
    ],
    [
      "an extra positional argument",
      ["--email", "a@example.test", "--name", "Ada", "sentinel-argv-secret"],
    ],
  ])("refuses %s with the usage, never echoing arguments", async (_case, args) => {
    const result = await run(create, args, Readable.from([`${PASSWORD}\n`]));

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(
      /^AccountError \[validation\]: Usage: pnpm auth:create-supervisor --email <address> --name <display name>/,
    );
    expect(result.stderr).not.toContain("sentinel-argv-secret");
  });

  it("refuses a weak piped password, an invalid address and a duplicate account", async () => {
    const existing = await supervisor(db.database);

    const weak = await run(
      create,
      ["--email", uniqueEmail(), "--name", "Ada"],
      Readable.from(["sentinel-weak\n"]),
    );
    const invalid = await run(
      create,
      ["--email", "not-an-address", "--name", "Ada"],
      Readable.from([`${PASSWORD}\n`]),
    );
    const duplicate = await run(
      create,
      ["--email", existing.email, "--name", "Ada"],
      Readable.from([`${PASSWORD}\n`]),
    );

    expect(weak).toMatchObject({ exitCode: 1, stdout: "" });
    expect(weak.stderr).toMatch(/at least 15 characters/);
    expect(weak.stderr).not.toContain("sentinel-weak");
    expect(invalid.stderr).toMatch(/email address must be/);
    expect(duplicate.stderr).toMatch(/already exists/);
    expect(`${weak.stderr}${invalid.stderr}${duplicate.stderr}`).not.toContain(PASSWORD);
  });

  it("refuses invalid configuration before asking for a password", async () => {
    const stdin = terminal([`${PASSWORD}\r`, `${PASSWORD}\r`]);

    const result = await run(create, ["--email", uniqueEmail(), "--name", "Ada"], stdin, {
      NODE_ENV: "test",
      DATABASE_URL: "mysql://admin:sentinel-db-password@db.internal/x",
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^ConfigError \[configuration\]/);
    expect(result.stderr).not.toContain("sentinel-db-password");
    expect(stdin.rawModes).toEqual([]);
  });
});

describe("pnpm auth:set-password", () => {
  it("sets the password and ends every session of the account", async () => {
    const user = await supervisor(db.database);
    const { token } = await createSession(db.database, user, ["password"]);

    const result = await run(
      reset,
      ["--email", user.email.toUpperCase()],
      Readable.from([`${PASSWORD}\n`]),
    );

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toBe(`Password set for ${user.email}; 1 session ended.\n`);
    expect(await validateSession(db.database, token)).toBeUndefined();
    const updated = await findUserByEmail(db.database, user.email);
    expect(await testHasher().verify(PASSWORD, updated?.passwordHash ?? "")).toBe(true);
  });

  it("refuses an unknown account", async () => {
    const result = await run(reset, ["--email", uniqueEmail()], Readable.from([`${PASSWORD}\n`]));

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/No user has this email address/);
  });
});
