// Entry point for `pnpm db:migrate`; run from dist/ after `pnpm build`.
import { migrateCommand, runCommand } from "../commands.js";

process.exitCode = await runCommand(migrateCommand, {
  env: process.env,
  stdout: process.stdout,
  stderr: process.stderr,
});
