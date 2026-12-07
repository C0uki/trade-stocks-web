import { requireUserId, route } from "@/lib/api";
import { GameError } from "@/lib/game/errors";
import { instrumentBars, instrumentView } from "@/lib/game/views";

export const GET = route(async (req, ctx: RouteContext<"/api/scenarios/[id]/instruments/[instrumentId]">) => {
  const { id, instrumentId } = await ctx.params;
  const iid = Number(instrumentId);
  if (!Number.isInteger(iid)) throw new GameError(400, "銘柄IDが正しくありません");
  const before = new URL(req.url).searchParams.get("before");
  if (before === null) return instrumentView(id, await requireUserId(), iid);
  if (!Number.isInteger(Number(before))) throw new GameError(400, "日の指定が正しくありません");
  return instrumentBars(id, await requireUserId(), iid, Number(before));
});
