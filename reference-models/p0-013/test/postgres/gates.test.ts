// D10: every gate transition follows one protocol. The two attacks that the findings name, an
// objection committed between the check and the commit (F-08) and a hold on a referenced source
// committed in the same window (H2, F-11), run against T6, T8, T10 and T11.

import type pg from "pg";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  GATES,
  naive,
  placeHold,
  raiseObjection,
  REFERENCE_PROTOCOL,
  startVenture,
} from "../../src/postgres/protocol.ts";
import type { Gate, Outcome, ProtocolOptions } from "../../src/postgres/protocol.ts";
import { count, database, startsOverObjections, useServer } from "./harness.ts";

type C = pg.Client;
const server = useServer();

const attacks = [
  [
    "an objection",
    naive({ checkBeforeLock: true }),
    (c: C, o: ProtocolOptions) => raiseObjection(c, o, "O1", "blocking-challenge", "V1"),
  ],
  [
    "a hold on a referenced source",
    naive({ sharedLocks: false }),
    (c: C, o: ProtocolOptions) => placeHold(c, o, "source", "S1"),
  ],
] as const;

for (const gate of Object.keys(GATES) as Gate[]) {
  describe(`${gate} (${GATES[gate].from} to ${GATES[gate].to})`, () => {
    for (const [what, weak, act] of attacks) {
      it(`naive: ${what} committed between the check and the commit is passed over`, async () => {
        const db = await database(server(), "reference", 2);
        await db.admin.query("update opportunities set status = $1 where id = 'O1'", [
          GATES[gate].from,
        ]);
        const [a, b] = db.clients as [C, C];
        const r = await startVenture(
          a,
          weak,
          { gate, opportunity: "O1", pool: "internal", amount: 20, caller: "s", key: "k" },
          { afterCheck: async () => assert.equal((await act(b, weak)).kind, "committed") },
        );
        assert.deepEqual(r, { kind: "committed" });
        assert.equal((await startsOverObjections(db.admin)).length, 1);
        await db.close();
      });

      it(`reference: ${what} either is seen and refuses the transition, or waits and is ordered after it`, async () => {
        for (const when of ["afterFirstRead", "afterCheck"] as const) {
          const db = await database(server(), "reference", 2);
          await db.admin.query("update opportunities set status = $1 where id = 'O1'", [
            GATES[gate].from,
          ]);
          const [a, b] = db.clients as [C, C];
          let pending: Promise<Outcome> | undefined;
          const r = await startVenture(
            a,
            REFERENCE_PROTOCOL,
            { gate, opportunity: "O1", pool: "internal", amount: 20, caller: "s", key: "k" },
            {
              [when]: async () => {
                pending = act(b, REFERENCE_PROTOCOL);
                if (when === "afterCheck") await waitUntilBlocked(db.admin, db.pids[1] as number);
                else assert.equal((await pending).kind, "committed");
              },
            },
          );
          assert.equal(r.kind, when === "afterFirstRead" ? "refused" : "committed", when);
          assert.equal((await pending)?.kind, "committed");
          assert.deepEqual(await startsOverObjections(db.admin), [], when);
          assert.equal(
            await count(db.admin, "select 1 from reservations"),
            r.kind === "committed" && GATES[gate].reserves ? 1 : 0,
          );
          await db.close();
        }
      });
    }
  });
}
