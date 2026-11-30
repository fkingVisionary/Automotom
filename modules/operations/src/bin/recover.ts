// Entry point for `pnpm recover`; run from dist/ after `pnpm build`, from the repository root.
import { runCommand } from "@ecosystem/database";

import { recoverCommand } from "../commands.js";

process.exitCode = await runCommand(recoverCommand, {
  env: process.env,
  args: process.argv.slice(2),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
});
