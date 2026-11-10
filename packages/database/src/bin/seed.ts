// Entry point for `pnpm db:seed`; run from dist/ after `pnpm build`.
import { seedCommand, runCommand } from "../commands.js";

process.exitCode = await runCommand(seedCommand, {
  env: process.env,
  stdout: process.stdout,
  stderr: process.stderr,
});
