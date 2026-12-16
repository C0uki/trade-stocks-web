import { z } from "zod";
import { json, requireUserId, route } from "@/lib/api";
import { DATASETS } from "@/lib/db/schema";
import { kickBenchmark } from "@/lib/game/finisher";
import { createScenario } from "@/lib/game/service";
import { originOf } from "@/lib/mcp/http";
import { myScenarios } from "@/lib/game/views";

const CreateBody = z.object({
  mode: z.enum(["ranked", "practice"]),
  dataset: z.enum(DATASETS).default("synthetic"),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  showReal: z.boolean().optional(),
});

export const GET = route(async () => myScenarios(await requireUserId()));

export const POST = route(async (req) => {
  const userId = await requireUserId();
  const body = await json(req, CreateBody);
  const id = await createScenario(userId, body);
  // ベンチマークは売買と関係なく決まるので、遊んでいるあいだに裏で計算しておく
  kickBenchmark(id, userId, originOf(req));
  return { id };
});
