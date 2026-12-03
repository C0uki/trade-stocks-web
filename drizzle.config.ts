import { defineConfig } from "drizzle-kit";

// マイグレーションは wrangler d1 migrations apply で D1 に流す（wrangler.jsonc の migrations_dir）
export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
});
