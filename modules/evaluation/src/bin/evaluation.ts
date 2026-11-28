// Entry point for `pnpm evaluation <command>`; run from dist/ after `pnpm build`, from the repository root.
import { runCommand } from "@ecosystem/database";

import { evaluationCommand } from "../commands.js";

process.exitCode = await runCommand(evaluationCommand, {
  env: process.env,
  args: process.argv.slice(2),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
});
