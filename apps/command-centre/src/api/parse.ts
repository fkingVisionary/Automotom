import type { z } from "zod";

// Schemas are never compiled with `new Function` in this bundle (see the file).
import "./no-eval.js";

// The one function through which the bundle validates data.

/** `value` as the schema's output, or `undefined` if it does not match. Never throws. */
export function parse<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
): z.infer<TSchema> | undefined {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}
