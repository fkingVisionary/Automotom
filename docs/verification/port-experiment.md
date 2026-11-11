# The experiment behind `freePort()`

`port-experiment.mjs` shows, under load, why test servers take ports from a range of their own (`packages/testing/src/ports.ts`) and not ports that the system picks. It needs nothing but Node.js.

## `port-experiment.mjs`

```js
// Shows why test servers no longer take a port picked by the system
// (freePort() in packages/testing/src/ports.ts).
// `node port-experiment.mjs` runs both ways of choosing a port under the same
// load: 40 processes each choose two ports, wait 1.5 s (as a test harness does
// while it starts other things) and then listen on them, while this process
// keeps starting other servers on ports the system picks, as many tests do
// (`node port-experiment.mjs connections`: outgoing connections instead).
import { fork } from "node:child_process";
import { connect, createServer } from "node:net";
import { fileURLToPath } from "node:url";

const FIRST = 20_000,
  PER_PROCESS = 8,
  PARTS = 1_500;

function listen(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (error) => resolve({ ok: false, code: error.code }));
    server.listen(port, "127.0.0.1", () =>
      resolve({ ok: true, server, port: server.address().port }),
    );
  });
}
const close = (server) => new Promise((resolve) => server.close(resolve));

async function systemPort() {
  const probe = await listen(0);
  await close(probe.server);
  return probe.port;
}
let drawn = 0;
async function ownPort() {
  const own = FIRST + (process.pid % PARTS) * PER_PROCESS;
  for (let attempt = 0; attempt < PER_PROCESS; attempt += 1) {
    const port = own + (drawn++ % PER_PROCESS);
    const probe = await listen(port);
    if (probe.ok) {
      await close(probe.server);
      return port;
    }
  }
  throw new Error("none free");
}

if (process.argv[2] === "child") {
  const choose = process.argv[3] === "system" ? systemPort : ownPort;
  const ports = [await choose(), await choose()];
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const results = await Promise.all(ports.map(listen));
  process.send(results.map((result) => (result.ok ? "ok" : result.code)));
  await new Promise((resolve) => setTimeout(resolve, 300));
  process.exit(0);
}

// The load: other servers that ask the system for a port (as many tests do), each kept for two seconds.
const LOAD = process.argv[2] === "connections" ? "connections" : "servers";
const sink = await listen(0);
sink.server.on("connection", (socket) => socket.on("error", () => {}));
let opened = 0;
const churn = setInterval(() => {
  for (let count = 0; count < 15; count += 1) {
    if (LOAD === "connections") {
      const socket = connect(sink.port, "127.0.0.1");
      socket.on("error", () => {});
      setTimeout(() => socket.destroy(), 2_000);
    } else {
      void listen(0).then((other) => {
        if (other.ok) setTimeout(() => other.server.close(), 2_000);
      });
    }
    opened += 1;
  }
}, 50);

for (const mode of ["system", "own"]) {
  const before = opened;
  const outcomes = await Promise.all(
    Array.from(
      { length: 40 },
      () =>
        new Promise((resolve) => {
          const child = fork(fileURLToPath(import.meta.url), ["child", mode]);
          child.once("message", resolve);
        }),
    ),
  );
  const all = outcomes.flat();
  const failed = all.filter((outcome) => outcome !== "ok");
  console.log(
    `${mode === "system" ? "a port the system picked" : "a port of the process's own, under the system's range"}: ` +
      `${failed.length} of ${all.length} servers could not listen` +
      (failed.length > 0 ? ` (${[...new Set(failed)].join(", ")})` : "") +
      `, with ${opened - before} ${LOAD === "connections" ? "outgoing connections" : "other servers on system-picked ports"} opened meanwhile`,
  );
}
clearInterval(churn);
await new Promise((resolve) => setTimeout(resolve, 2_200));
await close(sink.server);
```
