// Controlled interleavings: independent connections, and a way to know that one of them is waiting
// for a lock without sleeping and hoping.

import pg from "pg";

export async function connect(url: string, n: number): Promise<pg.Client[]> {
  const out: pg.Client[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = new pg.Client({ connectionString: url, application_name: `model-${String(i)}` });
    await c.connect();
    out.push(c);
  }
  return out;
}

export async function pid(c: pg.Client): Promise<number> {
  const { rows } = await c.query<{ pid: number }>("select pg_backend_pid() as pid");
  return (rows[0] as { pid: number }).pid;
}

/** Resolves once the backend `target` is waiting for a lock; rejects after the timeout. */
export async function waitUntilBlocked(
  admin: pg.Client,
  target: number,
  timeoutMs = 10_000,
): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const { rows } = await admin.query<{ w: string | null }>(
      "select wait_event_type as w from pg_stat_activity where pid = $1",
      [target],
    );
    if (rows[0]?.w === "Lock") return;
    if (Date.now() > until) throw new Error(`backend ${String(target)} never waited for a lock`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** Whether the backend is waiting for a lock right now. */
export async function isBlocked(admin: pg.Client, target: number): Promise<boolean> {
  const { rows } = await admin.query<{ w: string | null }>(
    "select wait_event_type as w from pg_stat_activity where pid = $1",
    [target],
  );
  return rows[0]?.w === "Lock";
}

export async function closeAll(cs: pg.Client[]): Promise<void> {
  await Promise.all(cs.map((c) => c.end().catch(() => undefined)));
}
