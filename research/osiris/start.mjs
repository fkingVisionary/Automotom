import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
process.umask(0o077);
const dir = join(homedir(), ".eae-observations");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = join(dir, "study.sqlite");
const hosted = Boolean(process.env.RAILWAY_SERVICE_ID);
const jobs = new Set();
function launch(script, ...args) {
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL(script, import.meta.url)),
      ...args,
      ...(["./feeds.mjs", "./weather.mjs", "./intelligence.mjs"].includes(
        script,
      )
        ? []
        : [db]),
    ],
    { stdio: hosted ? "ignore" : "inherit" },
  );
  jobs.add(child);
  child.once("exit", (code) => {
    jobs.delete(child);
    if (hosted && !stopping && code !== 0)
      console.error("Worker exited", script, code);
  });
  return child;
}
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const job of jobs) job.kill();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
launch("./intelligence.mjs", "watch").once("exit", (code) => {
  if (!stopping) {
    console.error("Intelligence worker stopped", code);
    if (hosted) stop(1);
  }
});
launch("./weather.mjs", "watch").once("exit", () => stop(1));
launch("./feeds.mjs", "watch").once("exit", () => stop(1));
launch("./monitor.mjs", "once").once("exit", (code) => {
  if (stopping) return;
  if (code !== 0)
    console.warn("Initial cycle incomplete. Retrying in watch mode.");
  launch("./dashboard.mjs").once("exit", () => stop(1));
  launch("./monitor.mjs", "watch").once("exit", () => stop(1));
});
