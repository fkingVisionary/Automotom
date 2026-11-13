// Translates the identifiers named by the recorded RV3 acts (review/round3/rv3-occurrences.json),
// which are those of round 2's model, to the identifiers the model under test gives the same records.
// Every record shares one sequence of identifiers, so one record more or less (for instance a
// contradiction that round 4 raises) shifts every identifier after it. The recording lists, for each
// act, the records round 2's model created, by collection, in order; the replay pairs them with the
// records the model under test creates for the same act, collection by collection, in order.

export type Created = Record<string, string[]>;

/** The records an act created, by collection, in the order of their identifiers. */
export function createdBy(before: object, after: object): Created {
  const out: Created = {};
  for (const [col, value] of Object.entries(after)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const was = ((before as Record<string, unknown>)[col] ?? {}) as Record<string, unknown>;
    const ids = Object.keys(value as Record<string, unknown>).filter((id) => !(id in was));
    if (ids.length > 0)
      out[col] = ids.sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")));
  }
  return out;
}

/** Replaces every identifier the map knows in a recorded act. */
export function translate<T>(act: T, map: Map<string, string>): T {
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return map.get(x) ?? x;
    if (Array.isArray(x)) return x.map(walk);
    if (x !== null && typeof x === "object")
      return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return walk(act) as T;
}

/** Pairs what round 2's model created with what the model under test created, collection by collection. */
export function pair(map: Map<string, string>, recorded: Created, now: Created): void {
  for (const [col, ids] of Object.entries(recorded)) {
    const mine = now[col] ?? [];
    ids.forEach((id, i) => {
      // A record the model under test did not create maps to an identifier that names nothing, so
      // that a later act naming it is refused rather than applied to an unrelated record.
      map.set(id, mine[i] ?? `${id}-not-created`);
    });
  }
}
