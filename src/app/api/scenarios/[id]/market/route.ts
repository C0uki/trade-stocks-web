import { requireUserId, route } from "@/lib/api";
import { GameError } from "@/lib/game/errors";
import { marketView } from "@/lib/game/views";

export const GET = route(async (req, ctx: RouteContext<"/api/scenarios/[id]/market">) => {
  const { id } = await ctx.params;
  const page = Number(new URL(req.url).searchParams.get("page") ?? 0);
  if (!Number.isInteger(page) || page < 0) throw new GameError(400, "ページが正しくありません");
  return marketView(id, await requireUserId(), page);
});
