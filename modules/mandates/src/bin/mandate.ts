// Entry point for `pnpm mandate <command>`; run from dist/ after `pnpm build`, from the repository root.
import { runCommand } from "@ecosystem/database";

import { mandateCommand } from "../commands.js";

process.exitCode = await runCommand(mandateCommand, {
  env: process.env,
  args: process.argv.slice(2),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
});
