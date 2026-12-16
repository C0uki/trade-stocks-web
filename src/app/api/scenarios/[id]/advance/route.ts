import { z } from "zod";
import { json, requireUserId, route } from "@/lib/api";
import { resumeBenchmarkIfStalled } from "@/lib/game/finisher";
import { advanceScenario } from "@/lib/game/service";
import { originOf } from "@/lib/mcp/http";

const Body = z.object({ steps: z.number().int().min(1).max(5) });

export const POST = route(async (req, ctx: RouteContext<"/api/scenarios/[id]/advance">) => {
  const { id } = await ctx.params;
  const userId = await requireUserId();
  const { steps } = await json(req, Body);
  const r = await advanceScenario(id, userId, steps, "web");
  // ベンチマークを裏で進める連鎖が止まっていれば投げ直す（終了処理中なら、画面が終了処理を進める）
  if (!r.finishing) await resumeBenchmarkIfStalled(id, userId, originOf(req));
  return r;
});
