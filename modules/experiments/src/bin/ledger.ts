// Entry point for `pnpm ledger <command>`; run from dist/ after `pnpm build`, from the repository root.
import { runCommand } from "@ecosystem/database";

import { ledgerCommand } from "../commands.js";

process.exitCode = await runCommand(ledgerCommand, {
  env: process.env,
  args: process.argv.slice(2),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
});
