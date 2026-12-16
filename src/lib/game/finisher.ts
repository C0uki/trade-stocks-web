import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sha256Hex } from "@/lib/mcp/tokens";
import { benchmarkPending, benchmarkStep, finishStep } from "./service";

/**
 * 重い計算を、サーバーが裏で1回分ずつ進める：
 * - ベンチマーク：シナリオを始めたときから（売買と関係なく決まるので、遊んでいるあいだに計算しておく）
 * - AI のシナリオの終了処理
 * Workers 無料プランは1リクエストの CPU 時間が10ミリ秒までなので、finishStep を1回ずつ別のリクエストで進める：
 * Worker が自分自身（WORKER_SELF_REFERENCE）に /api/internal/finish を投げ、そこで1回進めて、終わっていなければ次を投げる。
 * 手元の開発サーバー（Cloudflare の外）では、その場で最後まで進める
 */

export const FINISH_PATH = "/api/internal/finish";
/** これより長く進んでいなければ、連鎖が止まったとみなして投げ直す */
const STALL_MS = 20_000;
/**
 * Worker が自分を呼ぶ連鎖には深さの上限がある。この回数で連鎖をいったん止め、
 * 次の読み込み（MCP の get_scenario や観戦画面）ですぐ投げ直せるよう印を付ける
 */
export const MAX_CHAIN_DEPTH = 10;

/** 内部リクエストの署名。AUTH_SECRET を知らない人は作れない */
export async function finishSignature(scenarioId: string, userId: string): Promise<string> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET がありません");
  return sha256Hex(`finish:${secret}:${scenarioId}:${userId}`);
}

function cloudflare() {
  try {
    const c = getCloudflareContext();
    return c.env.WORKER_SELF_REFERENCE ? { self: c.env.WORKER_SELF_REFERENCE, ctx: c.ctx } : null;
  } catch {
    return null;
  }
}

/** 次の1回を裏で投げる（このリクエストの応答は待たせない）。Cloudflare の外では false */
function kick(scenarioId: string, userId: string, origin: string, depth: number): boolean {
  const cf = cloudflare();
  if (!cf) return false;
  cf.ctx.waitUntil(
    finishSignature(scenarioId, userId)
      .then((sig) =>
        cf.self.fetch(`${origin}${FINISH_PATH}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Finish-Signature": sig },
          body: JSON.stringify({ scenarioId, userId, depth }),
        }),
      )
      .then((r: Response) => {
        if (!r.ok) console.error(`裏の計算の内部リクエストが失敗しました (${r.status})`);
      })
      .catch((e: unknown) => console.error(e)),
  );
  return true;
}

/** 終了処理の次の1回を、裏で投げる */
export async function kickFinish(scenarioId: string, userId: string, origin: string, depth = 0): Promise<void> {
  if (kick(scenarioId, userId, origin, depth)) return;
  // 開発サーバー：CPU 時間の上限がないので、その場で最後まで進める
  for (let i = 0; i < 1000; i++) if ((await finishStep(scenarioId, userId)).done) return;
}

/** ベンチマークの計算を裏で始める。開発サーバーでは何もしない（終了処理がその場でベンチマークまで進める） */
export function kickBenchmark(scenarioId: string, userId: string, origin: string): void {
  kick(scenarioId, userId, origin, 0);
}

/**
 * 内部 API の1回分：終了処理中なら終了処理を、そうでなくベンチマークが途中ならベンチマークを進める。
 * 続きがあるかを返す
 */
export async function backgroundStep(scenarioId: string, userId: string): Promise<{ more: boolean }> {
  const [f] = await db
    .select({ id: schema.finishProgress.scenarioId })
    .from(schema.finishProgress)
    .where(eq(schema.finishProgress.scenarioId, scenarioId));
  if (f) return { more: !(await finishStep(scenarioId, userId)).done };
  const [s] = await db
    .select({ id: schema.scenarios.id, startDate: schema.scenarios.startDate, dataset: schema.scenarios.dataset, status: schema.scenarios.status })
    .from(schema.scenarios)
    .where(and(eq(schema.scenarios.id, scenarioId), eq(schema.scenarios.userId, userId)));
  if (!s || s.status !== "active") return { more: false };
  return { more: !(await benchmarkStep(s)).done };
}

/** 遊んでいるあいだに、ベンチマークの連鎖が止まっていれば投げ直す（開発サーバーでは何もしない） */
export async function resumeBenchmarkIfStalled(scenarioId: string, userId: string, origin: string): Promise<void> {
  if (!cloudflare()) return;
  const b = await benchmarkPending(scenarioId);
  if (!b.pending) return;
  if (b.updatedAt && Date.now() - b.updatedAt.getTime() <= STALL_MS) return;
  // 投げ直したことを先に記録して、同時に何本も走らせない（行がまだなければ、最初の1回が作る）
  await db
    .update(schema.benchmarkProgress)
    .set({ updatedAt: new Date() })
    .where(eq(schema.benchmarkProgress.scenarioId, scenarioId));
  kick(scenarioId, userId, origin, 0);
}

/**
 * 終了処理中なら、この読み込みでも1回分進める（裏の連鎖が動いていなくても、読むたびに必ず進む）。
 * さらに連鎖が止まっていれば投げ直す。終了処理中かどうかを返す
 */
export async function resumeFinishIfStalled(scenarioId: string, userId: string, origin: string): Promise<boolean> {
  const [p] = await db
    .select({ updatedAt: schema.finishProgress.updatedAt })
    .from(schema.finishProgress)
    .where(eq(schema.finishProgress.scenarioId, scenarioId));
  if (!p) return false;
  if ((await finishStep(scenarioId, userId)).done) return false;
  if (Date.now() - p.updatedAt.getTime() > STALL_MS) {
    // 投げ直したことを先に記録して、同時に何本も走らせない
    await db
      .update(schema.finishProgress)
      .set({ updatedAt: new Date() })
      .where(eq(schema.finishProgress.scenarioId, scenarioId));
    await kickFinish(scenarioId, userId, origin);
  }
  return true;
}

/** 連鎖を深さの上限で止めたときの印：次の読み込みですぐ投げ直す */
export async function markChainPaused(scenarioId: string): Promise<void> {
  await db.batch([
    db.update(schema.finishProgress).set({ updatedAt: new Date(0) }).where(eq(schema.finishProgress.scenarioId, scenarioId)),
    db
      .update(schema.benchmarkProgress)
      .set({ updatedAt: new Date(0) })
      .where(eq(schema.benchmarkProgress.scenarioId, scenarioId)),
  ]);
}
