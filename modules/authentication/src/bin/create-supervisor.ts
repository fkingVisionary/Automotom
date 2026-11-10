// Entry point for `pnpm auth:create-supervisor`; run from dist/ after `pnpm build`.
import { runCommand } from "@ecosystem/database";

import { createSupervisorCommand } from "../commands.js";

process.exitCode = await runCommand((io) => createSupervisorCommand(io), {
  env: process.env,
  args: process.argv.slice(2),
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
