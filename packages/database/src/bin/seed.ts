// Entry point for `pnpm db:seed`; run from dist/ after `pnpm build`.
import { seedCommand } from "../commands.js";

await seedCommand({ env: process.env, stdout: process.stdout });
