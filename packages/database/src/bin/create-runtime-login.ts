// Entry point for `pnpm db:create-runtime-login`; run from dist/ after `pnpm build`.
import { runCommand } from "../commands.js";
import { createRuntimeLoginCommand } from "../runtime-role.js";

process.exitCode = await runCommand(createRuntimeLoginCommand, {
  env: process.env,
  args: process.argv.slice(2),
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
