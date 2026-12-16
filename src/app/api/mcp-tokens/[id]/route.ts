import { requireUserId, route } from "@/lib/api";
import { GameError } from "@/lib/game/errors";
import { revokeConnection } from "@/lib/mcp/tokens";

export const DELETE = route(async (_req, ctx: RouteContext<"/api/mcp-tokens/[id]">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new GameError(404, "見つかりません");
  await revokeConnection(await requireUserId(), id);
});
