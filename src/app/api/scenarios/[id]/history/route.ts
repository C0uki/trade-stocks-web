import { requireUserId, route } from "@/lib/api";
import { scenarioHistory } from "@/lib/game/views";

export const GET = route(async (_req, ctx: RouteContext<"/api/scenarios/[id]/history">) => {
  const { id } = await ctx.params;
  return scenarioHistory(id, await requireUserId());
});
