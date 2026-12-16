// Run from any directory using Node 24, npm and Git.
import { spawn, execFileSync } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { createHash } from "node:crypto";
process.umask(0o077);
const rev = "42912ded2542a2ac06adbfc4818b8505dc2302ba";
const home = join(homedir(), ".eae-observations");
const patch = fileURLToPath(new URL("osiris-eae.patch", import.meta.url));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const cwd = join(
  home,
  "osiris-" + rev.slice(0, 10) + "-" + hash(readFileSync(patch)).slice(0, 12),
);
const db = join(home, "study.sqlite");
const run = (bin, args) => execFileSync(bin, args, { cwd, stdio: "inherit" });
mkdirSync(home, { recursive: true });
if (!existsSync(cwd)) {
  const local = fileURLToPath(new URL("pinned.tar.gz", import.meta.url));
  const archive = existsSync(local)
    ? readFileSync(local)
    : await (async () => {
        const r = await fetch(
          "https://codeload.github.com/simplifaisoul/osiris/tar.gz/" + rev,
          { signal: AbortSignal.timeout(120000) },
        );
        if (!r.ok) throw Error("OSIRIS download failed " + r.status);
        return Buffer.from(await r.arrayBuffer());
      })();
  if (
    hash(archive) !==
    "2d4139c4a6b8907252a09c502c74c0284811f3315240753fdbd9bfb330e91e27"
  )
    throw Error("Upstream archive digest mismatch");
  const stage = mkdtempSync(join(home, "setup-"));
  try {
    writeFileSync(join(stage, "source.tgz"), archive);
    execFileSync("tar", ["-xzf", "source.tgz", "--strip-components=1"], {
      cwd: stage,
    });
    rmSync(join(stage, "source.tgz"));
    execFileSync("git", ["apply", "--no-index", patch], { cwd: stage });
    renameSync(stage, cwd);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
run("git", ["apply", "--no-index", "--reverse", "--check", patch]);
if (existsSync(join(cwd,"src/middleware.ts"))) throw Error("Unexpected analytics middleware. Refusing to start.");
const next = join(cwd, "node_modules/next/dist/bin/next");
const ready = join(cwd, ".eae-installed");
if (
  !existsSync(ready) ||
  !existsSync(next) ||
  process.argv.includes("--install")
) {
  rmSync(ready, { force: true });
  const args = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
  if (process.platform === "win32")
    run("cmd.exe", ["/d", "/c", "npm", ...args]);
  else run("npm", args);
  writeFileSync(ready, "ok");
}
const jobs = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const job of jobs) job.kill();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => stop(0));
function launch(args, env) {
  const child = spawn(process.execPath, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  jobs.push(child);
  child.once("exit", (code) => stop(code ?? 1));
}
launch([next, "dev", "--webpack", "-H", "127.0.0.1", "-p", "3060"], {
  NEXT_PUBLIC_EAE_LOCAL: "1",
  EAE_LOCAL_DB: db,
  NEXT_TELEMETRY_DISABLED: "1",
});
launch([fileURLToPath(new URL("monitor.mjs", import.meta.url)), "watch", db], {
  OSIRIS_ORIGIN: "",
});
