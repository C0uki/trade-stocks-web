import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sha256Hex } from "@/lib/mcp/tokens";
import { finishStep } from "./service";

/**
 * AI のシナリオの終了処理を、サーバーが裏で進める。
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

/** 終了処理の次の1回を、裏で投げる（このリクエストの応答は待たせない） */
export async function kickFinish(scenarioId: string, userId: string, origin: string, depth = 0): Promise<void> {
  const cf = cloudflare();
  if (!cf) {
    // 開発サーバー：CPU 時間の上限がないので、その場で最後まで進める
    for (let i = 0; i < 1000; i++) if ((await finishStep(scenarioId, userId)).done) return;
    return;
  }
  const sig = await finishSignature(scenarioId, userId);
  cf.ctx.waitUntil(
    cf.self
      .fetch(`${origin}${FINISH_PATH}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Finish-Signature": sig },
        body: JSON.stringify({ scenarioId, userId, depth }),
      })
      .then((r: Response) => {
        if (!r.ok) console.error(`終了処理の内部リクエストが失敗しました (${r.status})`);
      })
      .catch((e: unknown) => console.error(e)),
  );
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
  await db
    .update(schema.finishProgress)
    .set({ updatedAt: new Date(0) })
    .where(eq(schema.finishProgress.scenarioId, scenarioId));
}
