import { z } from "zod";
import { json, requireUserId, route } from "@/lib/api";
import { issuePersonalToken, listConnections, PERSONAL_EXPIRY_DAYS, type PersonalExpiry } from "@/lib/mcp/tokens";

const Body = z.object({
  name: z.string().min(1).max(40),
  expiry: z.enum(Object.keys(PERSONAL_EXPIRY_DAYS) as [PersonalExpiry, ...PersonalExpiry[]]).default("90"),
});

export const GET = route(async () => listConnections(await requireUserId()));

export const POST = route(async (req) => {
  const userId = await requireUserId();
  const { name, expiry } = await json(req, Body);
  return { token: await issuePersonalToken(userId, name, expiry) };
});
