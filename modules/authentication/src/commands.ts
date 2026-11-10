import { parseArgs } from "node:util";

import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import { closeDatabase, createDatabase, databaseEnv, type CliIo } from "@ecosystem/database";

import {
  createPasswordHasher,
  passwordProblem,
  withoutLastCharacter,
  type PasswordHasherOptions,
} from "./passwords.js";
import {
  AccountError,
  createUser,
  displayNameProblem,
  emailProblem,
  normalizeEmail,
  setPassword,
} from "./users.js";

// Account commands for operators: `pnpm auth:create-supervisor` bootstraps the
// first supervisor, and `pnpm auth:set-password` sets a forgotten password
// (ending every session of that account). Passwords are read only from
// standard input: hidden and confirmed on a terminal, or the first line of
// piped input. They are never accepted as arguments or environment variables,
// which leak into shell history and process listings.

export const accountCommandEnv = defineEnv({ ...baseEnv, ...databaseEnv });

/** Standard input as the commands need it: a terminal (raw mode) or a stream. */
export interface CommandInput extends AsyncIterable<string | Buffer> {
  readonly isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
  setEncoding?(encoding: BufferEncoding): unknown;
  on?(event: "data", listener: (chunk: string | Buffer) => void): unknown;
  off?(event: "data", listener: (chunk: string | Buffer) => void): unknown;
  resume?(): unknown;
  pause?(): unknown;
}

export interface AccountCommandIo extends CliIo {
  readonly args: readonly string[];
  readonly stdin: CommandInput;
}

/** Reads one line from a terminal without echoing it. */
function promptHidden(io: AccountCommandIo, prompt: string): Promise<string> {
  const { stdin } = io;
  if (stdin.setRawMode === undefined || stdin.on === undefined || stdin.off === undefined) {
    throw new AccountError("The terminal does not support hidden input; pipe the password in.");
  }
  io.stderr.write(prompt);
  stdin.setRawMode(true);
  stdin.setEncoding?.("utf8");
  stdin.resume?.();
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (outcome: () => void) => {
      stdin.off?.("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause?.();
      io.stderr.write("\n");
      outcome();
    };
    const onData = (chunk: string | Buffer) => {
      for (const character of String(chunk)) {
        if (character === "\r" || character === "\n") {
          finish(() => {
            resolve(value);
          });
          return;
        }
        if (character === "\u0003" || character === "\u0004") {
          finish(() => {
            reject(new AccountError("Cancelled; nothing was changed."));
          });
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = withoutLastCharacter(value);
        } else {
          value += character;
        }
      }
    };
    stdin.on?.("data", onData);
  });
}

/** Reads the first line of piped standard input. */
async function readFirstLine(stdin: CommandInput): Promise<string> {
  let text = "";
  for await (const chunk of stdin) {
    text += String(chunk);
    if (text.includes("\n")) {
      break;
    }
  }
  return text.split(/\r?\n/, 1)[0] ?? "";
}

/** Reads a new password from standard input and checks it against the policy. */
async function readNewPassword(io: AccountCommandIo): Promise<string> {
  let password: string;
  if (io.stdin.isTTY === true) {
    password = await promptHidden(io, "New password (hidden): ");
    const problem = passwordProblem(password);
    if (problem !== undefined) {
      throw new AccountError(problem);
    }
    if ((await promptHidden(io, "Repeat the password: ")) !== password) {
      throw new AccountError("The passwords do not match; nothing was changed.");
    }
  } else {
    password = await readFirstLine(io.stdin);
  }
  const problem = passwordProblem(password);
  if (problem !== undefined) {
    throw new AccountError(problem);
  }
  return password;
}

function parse(io: AccountCommandIo, usage: string, names: readonly string[]) {
  try {
    const { values } = parseArgs({
      args: [...io.args],
      options: Object.fromEntries(names.map((name) => [name, { type: "string" }] as const)),
      strict: true,
      allowPositionals: false,
    });
    const missing = names.filter((name) => typeof values[name] !== "string");
    if (missing.length > 0) {
      throw new AccountError(usage);
    }
    return values as Record<string, string>;
  } catch (error) {
    if (error instanceof AccountError) {
      throw error;
    }
    throw new AccountError(usage, { cause: error });
  }
}

function problemCheck(problem: string | undefined): void {
  if (problem !== undefined) {
    throw new AccountError(problem);
  }
}

/** `pnpm auth:create-supervisor --email <address> --name <display name>` */
export async function createSupervisorCommand(
  io: AccountCommandIo,
  hasherOptions?: PasswordHasherOptions,
): Promise<void> {
  const values = parse(
    io,
    "Usage: pnpm auth:create-supervisor --email <address> --name <display name>. The password is read from standard input.",
    ["email", "name"],
  );
  const email = values["email"] ?? "";
  const name = values["name"] ?? "";
  problemCheck(emailProblem(email));
  problemCheck(displayNameProblem(name));
  const config = loadConfig(accountCommandEnv, io.env);
  const password = await readNewPassword(io);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-create-supervisor",
  });
  try {
    const user = await createUser(database, createPasswordHasher(hasherOptions), {
      email,
      displayName: name,
      role: "supervisor",
      password,
    });
    io.stdout.write(`Created supervisor ${user.email} (id ${user.id}). They can now sign in.\n`);
  } finally {
    await closeDatabase(database);
  }
}

/** `pnpm auth:set-password --email <address>` */
export async function setPasswordCommand(
  io: AccountCommandIo,
  hasherOptions?: PasswordHasherOptions,
): Promise<void> {
  const values = parse(
    io,
    "Usage: pnpm auth:set-password --email <address>. The new password is read from standard input.",
    ["email"],
  );
  const email = normalizeEmail(values["email"] ?? "");
  problemCheck(emailProblem(email));
  const config = loadConfig(accountCommandEnv, io.env);
  const password = await readNewPassword(io);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-set-password",
  });
  try {
    const ended = await setPassword(database, createPasswordHasher(hasherOptions), email, password);
    io.stdout.write(
      `Password set for ${email}; ${String(ended)} session${ended === 1 ? "" : "s"} ended.\n`,
    );
  } finally {
    await closeDatabase(database);
  }
}
