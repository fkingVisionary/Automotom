// Entry point for `pnpm db:migrate`; run from dist/ after `pnpm build`.
import { migrateCommand } from "../commands.js";

await migrateCommand({ env: process.env, stdout: process.stdout });
