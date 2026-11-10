import { sql, type SQL } from "drizzle-orm";

/**
 * A parenthesised list of string literals for check constraints, from a
 * constant list of identifier-like values (never user input).
 */
export function inList(values: readonly string[]): SQL {
  for (const value of values) {
    if (!/^[a-z][a-z0-9-]*$/.test(value)) {
      throw new TypeError(`Not a valid enumeration value for a check constraint: ${value}`);
    }
  }
  return sql.raw(`(${values.map((value) => `'${value}'`).join(", ")})`);
}
