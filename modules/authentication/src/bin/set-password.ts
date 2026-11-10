// Entry point for `pnpm auth:set-password`; run from dist/ after `pnpm build`.
import { runCommand } from "@ecosystem/database";

import { setPasswordCommand } from "../commands.js";

process.exitCode = await runCommand((io) => setPasswordCommand(io), {
  env: process.env,
  args: process.argv.slice(2),
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
