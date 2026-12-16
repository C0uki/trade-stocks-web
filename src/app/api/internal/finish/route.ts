import { originOf } from "@/lib/mcp/http";
import { finishSignature, kickFinish, markChainPaused, MAX_CHAIN_DEPTH } from "@/lib/game/finisher";
import { finishStep } from "@/lib/game/service";

/** 終了処理を1回進めて、終わっていなければ次を投げる（Worker が自分自身から呼ぶ。外からは署名がないと使えない） */
export async function POST(req: Request) {
  let body: { scenarioId?: unknown; userId?: unknown; depth?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  const { scenarioId, userId } = body;
  const depth = typeof body.depth === "number" ? body.depth : 0;
  if (typeof scenarioId !== "string" || typeof userId !== "string") return new Response("Bad Request", { status: 400 });
  const sig = req.headers.get("x-finish-signature") ?? "";
  const expected = await finishSignature(scenarioId, userId);
  let diff = sig.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= (sig.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  if (diff !== 0) return new Response("Forbidden", { status: 403 });

  try {
    const r = await finishStep(scenarioId, userId);
    if (!r.done) {
      if (depth + 1 >= MAX_CHAIN_DEPTH) await markChainPaused(scenarioId);
      else await kickFinish(scenarioId, userId, originOf(req), depth + 1);
    }
    return Response.json(r);
  } catch (e) {
    console.error(e);
    return new Response("Error", { status: 500 });
  }
}
