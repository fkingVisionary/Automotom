// Entry point for `pnpm research:*`; run from dist/ after `pnpm build`, from the repository root.
// It reads no environment: no database credential or network setting ever reaches it.
import { runResearchCommand } from "../commands.js";

process.exitCode = await runResearchCommand(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
});
