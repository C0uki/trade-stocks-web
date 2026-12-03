import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

/** D1 に繋いだ drizzle の実体。transaction の中で受け取る tx も同じもの */
export type Tx = ReturnType<typeof drizzle<typeof schema>>;
export type Db = Omit<Tx, "transaction"> & { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> };

// D1 はリクエストごとの binding から開く。import されるだけのビルド時には触らないよう、アクセスのたびに開く
export const openDb = (): Tx => {
  const { env } = getCloudflareContext();
  return drizzle((env as unknown as { DB: Parameters<typeof drizzle>[0] }).DB, { schema });
};

export const db: Db = new Proxy({} as Db, {
  get(_target, prop) {
    const d = openDb();
    // ponytail: D1 にはトランザクションもロックもないので、transaction は中身をそのまま実行する。
    // 同じ人の二度押しなどで状態が食い違うのは承知の上（まとめて書く所は insertRows の batch で原子的）
    if (prop === "transaction") return (fn: (tx: Tx) => unknown) => fn(d);
    const v = Reflect.get(d, prop);
    return typeof v === "function" ? v.bind(d) : v;
  },
});

/** D1 は1文に束縛できる値が100個まで。in (...) などで分けて使う */
export const chunk = <T>(items: readonly T[], size = 80): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

type Batch = Parameters<Tx["batch"]>[0];

/** 行数×列数が100を超えないよう分け、1回の batch（1回の問い合わせ・原子的）でまとめて挿入する */
export async function insertRows<T extends SQLiteTable>(
  d: Tx,
  table: T,
  rows: T["$inferInsert"][],
  ignoreConflicts = false,
): Promise<void> {
  if (rows.length === 0) return;
  const perStatement = Math.max(1, Math.floor(90 / Object.keys(getTableColumns(table)).length));
  const statements = chunk(rows, perStatement).map((part) => {
    const q = d.insert(table).values(part);
    return ignoreConflicts ? q.onConflictDoNothing() : q;
  });
  await d.batch(statements as unknown as Batch);
}

export { schema };
