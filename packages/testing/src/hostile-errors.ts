// Errors deliberately constructed to carry credentials, SQL
// parameters, connection strings, session tokens and row values, shaped like
// the errors real drivers and libraries throw.

export const PASSWORD = "sentinel-password-9f3a";
export const CONNECTION_STRING = `postgres://ecosystem:${PASSWORD}@db.internal.example:5432/ecosystem`;
export const SQL_PARAMETER = "sentinel-sql-parameter-41c7";
export const SESSION_TOKEN = "sentinel-session-token-7d2e";
export const ROW_VALUE = "sentinel-row-value@example.test";
export const INTERNAL_HOST = "10.20.30.40";

/** Strings that must never appear in any log line or operator output. */
export const SECRETS = [
  PASSWORD,
  CONNECTION_STRING,
  "postgres://",
  SQL_PARAMETER,
  SESSION_TOKEN,
  ROW_VALUE,
  INTERNAL_HOST,
  "db.internal.example",
];

/** Shaped like pg-protocol's DatabaseError: server fields as own properties. */
export class DatabaseError extends Error {
  readonly length = 164;
  readonly severity = "ERROR";
  readonly code = "23505";
  readonly detail = `Key (email)=(${ROW_VALUE}) already exists.`;
  readonly hint = `Compare with ${SQL_PARAMETER}`;
  readonly position = "57";
  readonly internalQuery = `insert into users (email) values ('${ROW_VALUE}')`;
  readonly where = `SQL statement "select '${SQL_PARAMETER}'"`;
  readonly schema = "public";
  readonly table = "users";
  readonly constraint = "users_email_key";
  readonly file = "nbtinsert.c";
  readonly line = "666";
  readonly routine = "_bt_check_unique";

  constructor() {
    super(`duplicate key value violates unique constraint "users_email_key" (${ROW_VALUE})`);
    // pg sets the name after construction, as here.
    this.name = "error";
  }
}

/** Shaped like drizzle-orm's DrizzleQueryError: query, params and the driver error. */
export class DrizzleQueryError extends Error {
  readonly query: string;
  readonly params: unknown[];

  constructor(query: string, params: unknown[], cause: unknown) {
    super(`Failed query: ${query}\nparams: ${params.map(String).join(",")}`);
    this.query = query;
    this.params = params;
    this.cause = cause;
  }
}

export function queryError(): DrizzleQueryError {
  return new DrizzleQueryError(
    `select * from sessions where token_hash = $1 and note = '${CONNECTION_STRING}'`,
    [SQL_PARAMETER, SESSION_TOKEN],
    new DatabaseError(),
  );
}

/** Shaped like a Node.js connection error. */
export function connectionError(): Error {
  return Object.assign(
    new Error(`connect ECONNREFUSED ${INTERNAL_HOST}:5432 while using ${CONNECTION_STRING}`),
    { code: "ECONNREFUSED", errno: -111, syscall: "connect", address: INTERNAL_HOST, port: 5432 },
  );
}

/** An ordinary error whose message embeds secrets, over several lines that imitate frames. */
export function messageError(): Error {
  const error = new Error(
    `failed with ${CONNECTION_STRING}\n    at ${SESSION_TOKEN} (${SQL_PARAMETER}:1:1)\nsession=${SESSION_TOKEN}`,
  );
  Object.assign(error, {
    config: { password: PASSWORD, url: CONNECTION_STRING },
    headers: { cookie: `session=${SESSION_TOKEN}` },
  });
  return error;
}

function hostileRead(): never {
  throw new Error(`property read failed: ${PASSWORD}`);
}

/** An error whose properties throw when read, as lazy or hostile getters can. */
export function uninspectableError(): Error {
  const error = new Error(`uninspectable ${SESSION_TOKEN}`);
  for (const key of ["message", "name", "code", "stack", "cause", "statusCode", "constructor"]) {
    Object.defineProperty(error, key, { get: hostileRead });
  }
  return error;
}

/** An error behind a proxy whose every trap throws. */
export function proxiedError(): Error {
  return new Proxy(new Error(`proxied ${SESSION_TOKEN}`), {
    get: hostileRead,
    has: hostileRead,
    ownKeys: hostileRead,
    getPrototypeOf: hostileRead,
    getOwnPropertyDescriptor: hostileRead,
  });
}
