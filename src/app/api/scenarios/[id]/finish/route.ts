import { requireUserId, route } from "@/lib/api";
import { finishStep } from "@/lib/game/service";

export const POST = route(async (_req, ctx: RouteContext<"/api/scenarios/[id]/finish">) => {
  const { id } = await ctx.params;
  return finishStep(id, await requireUserId());
});
