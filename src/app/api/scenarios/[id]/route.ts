import { requireUserId, route } from "@/lib/api";
import { resumeFinishIfStalled } from "@/lib/game/finisher";
import { getScenarioRow } from "@/lib/game/service";
import { scenarioView } from "@/lib/game/views";
import { originOf } from "@/lib/mcp/http";

export const GET = route(async (req, ctx: RouteContext<"/api/scenarios/[id]">) => {
  const { id } = await ctx.params;
  const userId = await requireUserId();
  // AI のシナリオの成績計算が止まっていたら、観戦している画面の読み込みで再開する
  const s = await getScenarioRow(id, userId);
  if (s.agentName && s.status === "active") await resumeFinishIfStalled(s.id, s.userId, originOf(req));
  return scenarioView(id, userId);
});
