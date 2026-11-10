import { defineConfig } from "drizzle-kit";

// drizzle-kit only generates migrations from the schema (`pnpm db:generate`)
// and checks them (`pnpm db:check`). It never connects to a database, so this
// file holds no credentials. Migrations are applied by runMigrations().
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  breakpoints: true,
  strict: true,
  verbose: true,
});
