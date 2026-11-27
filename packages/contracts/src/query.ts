import { z } from "zod";

// Integers in a query string: plain decimal digits only (no sign, spaces,
// exponent, hexadecimal or empty value), within the range of the column they
// are compared with, so that PostgreSQL never sees a value it cannot hold.

/** The largest value of a PostgreSQL `integer`. */
export const POSTGRES_INTEGER_MAX = 2_147_483_647;

/** A query-string integer from `min` to `max` (at most Number.MAX_SAFE_INTEGER). */
export function queryInteger(min: number, max: number) {
  return z
    .string()
    .regex(/^(0|[1-9][0-9]{0,15})$/, { message: "Use a whole number in decimal digits." })
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
}
