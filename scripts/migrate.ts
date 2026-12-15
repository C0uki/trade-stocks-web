/**
 * DB にマイグレーションを流す（DATABASE_URL の DB）。
 * ローカルの Postgres には TCP で、Neon には HTTPS で繋ぐ（src/lib/db と同じ判定）
 */
import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { migrate as migrateHttp } from "drizzle-orm/neon-http/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { isLocalUrl } from "../src/lib/db/url";

const url = process.env.DATABASE_URL!;
if (isLocalUrl(url)) {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
} else {
  await migrateHttp(drizzleHttp(neon(url)), { migrationsFolder: "./drizzle" });
}
console.log("migrated");
