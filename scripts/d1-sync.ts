/**
 * Neon（PostgreSQL）から D1 へデータを写す。何度でも続きから再実行できる。
 *
 *   npm run d1:sync
 *
 * 前提: .env に DATABASE_URL（Neon の接続文字列）があり、`wrangler login` 済みであること。
 * D1 の無料プランは書き込みが1日10万行までなので、上限に当たったら止まる。翌日（UTC 0時以降）に同じコマンドを再実行すると続きから写す。
 * 日足（daily_bars）は行数が圧倒的に多いので最後に写す。ほかの表は初回にまとめて写る。
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import postgres from "postgres";
import * as schema from "../src/lib/db/schema";

const DATABASE = "trade-stocks-web";
const ROWS_PER_STATEMENT = 100; // 1文は100KBまで。メモ付きの行が多い表でも収まる大きさ
const STATEMENTS_PER_FILE = 50; // 1ファイル5,000行
// 外部キーの親が先になる順。ログイン用の sessions / verificationTokens は JWT 運用で使わないので写さない
const ORDER = [
  schema.users,
  schema.inviteCodes,
  schema.accounts,
  schema.instruments,
  schema.indexMemberships,
  schema.fxRates,
  schema.dividends,
  schema.splits,
  schema.fundamentals,
  schema.scenarios,
  schema.scenarioInstruments,
  schema.positions,
  schema.leveragedPositions,
  schema.orders,
  schema.ledger,
  schema.equityHistory,
  schema.dailyBars,
] as SQLiteTable[];

if (!process.env.DATABASE_URL) throw new Error(".env に DATABASE_URL がありません");
const pg = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const wranglerBin = createRequire(import.meta.url).resolve("wrangler/bin/wrangler.js");
const work = mkdtempSync(join(tmpdir(), "d1-sync-"));

function wrangler(args: string[]): string {
  return execFileSync(process.execPath, [wranglerBin, "d1", "execute", DATABASE, "--remote", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function d1Query<T>(sqlText: string): T[] {
  const out = wrangler(["--json", "--command", sqlText]);
  return JSON.parse(out.slice(out.indexOf("[")))[0].results as T[];
}

const literal = (v: unknown): string =>
  v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

/** D1 の列の型に合わせて、Neon 側で値を変換して取り出す */
function selectExpr(col: { name: string; columnType: string }): string {
  const q = `"${col.name}"`;
  if (col.columnType === "SQLiteTimestamp") return `(extract(epoch from ${q}) * 1000)::float8 as ${q}`;
  if (col.columnType === "SQLiteBoolean") return `${q}::int::float8 as ${q}`;
  if (col.columnType === "SQLiteReal" || col.columnType === "SQLiteInteger") return `${q}::float8 as ${q}`;
  return `${q}::text as ${q}`;
}

async function copy(table: SQLiteTable): Promise<boolean> {
  const { name, columns } = getTableConfig(table);
  const names = columns.map((c) => c.name);
  const exprs = columns.map(selectExpr).join(", ");
  const isBars = name === "daily_bars";

  const [{ n: total }] = await pg<{ n: number }[]>`select count(*)::int as n from ${pg(name)}`;
  const [{ n: have }] = d1Query<{ n: number }>(`select count(*) as n from "${name}"`);
  console.log(`${name}: Neon ${total} 行 / D1 ${have} 行`);
  if (have >= total) return true;

  // 日足は主キー順に、D1 にある最後の行より後ろだけを写す。ほかの表は INSERT OR IGNORE で全部流す
  let after: { instrument_id: number; date: string } | undefined;
  if (isBars && have > 0) {
    [after] = d1Query<{ instrument_id: number; date: string }>(
      `select instrument_id, date from daily_bars order by instrument_id desc, date desc limit 1`,
    );
  }

  const batchRows = ROWS_PER_STATEMENT * STATEMENTS_PER_FILE;
  let copied = 0;
  for (let cursor = after; ; ) {
    const rows = isBars
      ? await pg.unsafe(
          `select ${exprs} from daily_bars ${cursor ? `where (instrument_id, date) > (${cursor.instrument_id}, '${cursor.date}')` : ""} order by instrument_id, date limit ${batchRows}`,
        )
      : await pg.unsafe(`select ${exprs} from "${name}" order by ctid offset ${copied} limit ${batchRows}`);
    if (rows.length === 0) break;

    const statements: string[] = [];
    for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
      const values = rows
        .slice(i, i + ROWS_PER_STATEMENT)
        .map((r) => `(${names.map((c) => literal(r[c])).join(",")})`)
        .join(",\n");
      statements.push(`INSERT OR IGNORE INTO "${name}" (${names.map((c) => `"${c}"`).join(",")}) VALUES\n${values};`);
    }
    const file = join(work, `${name}-${copied}.sql`);
    writeFileSync(file, statements.join("\n"));
    try {
      wrangler(["--file", file]);
    } catch (e) {
      console.error(`書き込みに失敗しました（無料枠の上限かもしれません）。翌日にもう一度実行してください。\n${(e as Error).message.split("\n")[0]}`);
      return false;
    }
    copied += rows.length;
    if (isBars) {
      const last = rows[rows.length - 1];
      cursor = { instrument_id: Number(last.instrument_id), date: String(last.date) };
    }
    console.log(`  ${name}: ${copied} 行を書き込み`);
    if (rows.length < batchRows) break;
  }
  return true;
}

for (const table of ORDER) {
  if (!(await copy(table))) {
    await pg.end();
    process.exit(2);
  }
}
console.log("すべての表を写し終えました");
await pg.end();
