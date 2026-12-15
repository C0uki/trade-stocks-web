import { neon } from "@neondatabase/serverless";
import { getTableColumns, type SQL } from "drizzle-orm";
import { drizzle as drizzleHttp, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import type { PgTable } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { isLocalUrl } from "./url";

/**
 * Neon（Postgres）に繋いだ drizzle。本番（Cloudflare Workers）では HTTPS のドライバー（neon-http）を使い、
 * ローカルの Postgres（開発・E2E）には postgres.js で繋ぐ。transaction の中で受け取る tx も同じもの
 */
export type Tx = NeonHttpDatabase<typeof schema>;
export type Db = Omit<Tx, "transaction"> & { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> };

const g = globalThis as unknown as { __db?: { url: string; db: Tx } };

// Workers では DATABASE_URL はシークレットとして process.env に入る。import されるだけのビルド時には触らないよう、使うときに開く
export const openDb = (): Tx => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL が設定されていません");
  if (g.__db?.url === url) return g.__db.db;
  let d: Tx;
  if (isLocalUrl(url)) {
    const pg = drizzlePg(postgres(url, { max: 10, onnotice: () => {} }), { schema });
    // postgres.js の drizzle には batch がないので、順に実行して同じ形で返す
    const batch = async (qs: readonly PromiseLike<unknown>[]) => {
      const out: unknown[] = [];
      for (const q of qs) out.push(await q);
      return out;
    };
    d = Object.assign(pg, { batch }) as unknown as Tx;
  } else {
    // neon-http はリクエストごとの fetch なので、使い回しても接続は残らない
    d = drizzleHttp(neon(url), { schema });
  }
  g.__db = { url, db: d };
  return d;
};

export const db: Db = new Proxy({} as Db, {
  get(_target, prop) {
    const d = openDb();
    // ponytail: HTTPS のドライバーには対話的なトランザクションがないので、transaction は中身をそのまま実行する。
    // 同じ人の二度押しなどで状態が食い違うのは承知の上（まとめて書く所は insertRows の batch で原子的）
    if (prop === "transaction") return (fn: (tx: Tx) => unknown) => fn(d);
    const v = Reflect.get(d, prop);
    return typeof v === "function" ? v.bind(d) : v;
  },
});

/** 生の SQL を流して行を返す（neon-http は { rows }、postgres.js は配列で返すのをそろえる） */
export async function query<T>(q: SQL): Promise<T[]> {
  const r = (await openDb().execute(q)) as unknown as T[] | { rows: T[] };
  return Array.isArray(r) ? r : r.rows;
}

/** in (...) に渡す値を分ける（1文が大きくなりすぎないように） */
export const chunk = <T>(items: readonly T[], size = 500): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

type Batch = Parameters<Tx["batch"]>[0];

/** Postgres の1文の束縛値の上限（65535）を超えないよう分け、1回の batch（原子的）でまとめて挿入する */
export async function insertRows<T extends PgTable>(
  d: Tx,
  table: T,
  rows: T["$inferInsert"][],
  ignoreConflicts = false,
): Promise<void> {
  if (rows.length === 0) return;
  const perStatement = Math.max(1, Math.min(2000, Math.floor(30000 / Object.keys(getTableColumns(table)).length)));
  const statements = chunk(rows, perStatement).map((part) => {
    const q = d.insert(table).values(part);
    return ignoreConflicts ? q.onConflictDoNothing() : q;
  });
  await d.batch(statements as unknown as Batch);
}

export { schema };
