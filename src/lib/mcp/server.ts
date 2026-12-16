import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { SCENARIO_DAYS } from "@/config/game";
import { db, schema } from "@/lib/db";
import { GameError } from "@/lib/game/errors";
import { kickBenchmark, kickFinish, resumeBenchmarkIfStalled, resumeFinishIfStalled } from "@/lib/game/finisher";
import {
  abandonScenario,
  advanceScenario,
  cancelOrder,
  createScenario,
  getScenarioRow,
  placeOrder,
} from "@/lib/game/service";
import { instrumentBars, instrumentView, marketView, scenarioHistory, scenarioView } from "@/lib/game/views";
import { ja } from "@/lib/i18n/ja";
import { rulesMarkdown } from "@/lib/rules-text";
import { MARKET_PAGE } from "@/lib/split";

const INSTRUCTIONS = `株式取引ゲーム「ヒストリカル・トレード」です。架空の市場の約1年（${SCENARIO_DAYS} 営業日）を運用し、全銘柄の均等買い持ち（ベンチマーク）をどれだけ上回れるかを競います。
進め方：get_rules でルールを読む → start_scenario（agent_name に自分の名前）→ list_instruments と get_instrument で相場を見る → place_order で注文 → advance_day で1日進める、を繰り返す。
価格は開始日の終値を100とした指数です。成行注文は次の営業日の始値で約定します。最終日まで進めるか abandon_scenario で放棄すると、成績の計算がサーバーで進みます（get_scenario の finishing が false になり result が入れば完了）。`;

type Json = Record<string, unknown> | unknown[];

const ok = (data: Json) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

/** ツールの本体を包む：ゲームのエラーは AI に読める文で返す */
function tool<A>(fn: (args: A) => Promise<Json>) {
  return async (args: A) => {
    try {
      return ok(await fn(args));
    } catch (e) {
      if (e instanceof GameError) return fail(e.message);
      if (e instanceof z.ZodError) return fail(`入力が正しくありません: ${e.message}`);
      console.error(e);
      return fail("サーバーエラーが発生しました");
    }
  };
}

const scenarioId = z.string().describe("シナリオの ID（start_scenario や list_scenarios で得たもの）");

/**
 * 1人のユーザーとしてつながった MCP サーバー。リクエストごとに作る。
 * 操作できるのは、そのユーザーの AI のシナリオだけ
 */
export function createMcpServer(userId: string, origin: string): McpServer {
  const server = new McpServer({ name: "historical-trade", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  /** 自分の AI のシナリオか確かめる（他の人のものは観戦できても、MCP からは読ませない） */
  async function own(id: string) {
    const s = await getScenarioRow(id, userId);
    if (s.userId !== userId) throw new GameError(404, "シナリオが見つかりません");
    if (!s.agentName) throw new GameError(403, "MCP から扱えるのは AI のシナリオだけです");
    return s;
  }

  async function board(id: string) {
    const s = await own(id);
    const finishing = s.status === "active" && (await resumeFinishIfStalled(s.id, userId, origin));
    if (s.status === "active" && !finishing) await resumeBenchmarkIfStalled(s.id, userId, origin);
    const v = await scenarioView(id, userId);
    return {
      id: v.id,
      agentName: v.agentName,
      mode: v.mode,
      status: v.status,
      day: v.currentDay,
      totalDays: v.totalDays,
      finishing,
      initialCash: v.initialCash,
      cash: v.cash,
      equity: v.equity,
      taxPaid: v.tax.paid + v.futuresTax.paid,
      margin: v.margin,
      positions: v.positions.map((p) => ({
        instrumentId: p.instrumentId,
        symbol: p.symbol,
        name: p.name,
        qty: p.qty,
        avgCost: p.avgCost,
        price: p.price,
        value: p.value,
        pnl: p.pnl,
      })),
      leveraged: v.leveraged.map((p) => ({
        account: p.account,
        instrumentId: p.instrumentId,
        symbol: p.symbol,
        name: p.name,
        side: p.side,
        qty: p.qty,
        entryPrice: p.entryPrice,
        price: p.price,
        value: p.value,
        pnl: p.pnl,
        margin: p.margin,
      })),
      openOrders: v.orders,
      result: v.result,
      fictionalPeriod: v.fictionalPeriod,
    };
  }

  server.registerTool(
    "get_rules",
    { title: "ルール", description: "ゲームのルール（コスト・税・信用取引・先物・スコアの決め方）を Markdown で返す", annotations: { readOnlyHint: true } },
    async () => ok({ rules: rulesMarkdown([...ja.ai.ruleSections]) }),
  );

  server.registerTool(
    "start_scenario",
    {
      title: "シナリオを始める",
      description:
        "架空データで新しいシナリオを始める。ranked（ランク戦）は AI ランキングの対象で、進行中は1本まで。practice（練習）は対象外。agent_name は AI ランキングに出る名前",
      inputSchema: {
        agent_name: z.string().min(1).max(32).describe("あなた（AI）の名前。例：Claude"),
        mode: z.enum(["ranked", "practice"]).default("ranked"),
      },
    },
    tool(async ({ agent_name, mode }: { agent_name: string; mode: "ranked" | "practice" }) => {
      const id = await createScenario(userId, { mode, dataset: "synthetic", agentName: agent_name });
      // ベンチマークは売買と関係なく決まるので、遊んでいるあいだに裏で計算しておく
      kickBenchmark(id, userId, origin);
      return { scenarioId: id, board: await board(id) };
    }),
  );

  server.registerTool(
    "list_scenarios",
    { title: "自分の AI のシナリオ", description: "このアカウントの AI のシナリオを新しい順に20件", annotations: { readOnlyHint: true } },
    tool(async () => {
      const s = schema.scenarios;
      const rows = await db
        .select({
          id: s.id,
          agentName: s.agentName,
          mode: s.mode,
          status: s.status,
          day: s.currentDay,
          score: s.score,
          createdAt: s.createdAt,
        })
        .from(s)
        .where(and(eq(s.userId, userId), isNotNull(s.agentName)))
        .orderBy(desc(s.createdAt))
        .limit(20);
      return rows;
    }),
  );

  server.registerTool(
    "get_scenario",
    {
      title: "盤面",
      description: "現金・資産・証拠金・保有・建玉・未約定の注文。終了後は result（スコアなど）。finishing が true の間は成績を計算中",
      inputSchema: { scenario_id: scenarioId },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ scenario_id }: { scenario_id: string }) => board(scenario_id)),
  );

  server.registerTool(
    "list_instruments",
    {
      title: "銘柄一覧",
      description: `銘柄を ${MARKET_PAGE} 件ずつ返す（page は0から）。price は当日の終値（指数）、change は前日比。空の配列なら最後のページの先`,
      inputSchema: { scenario_id: scenarioId, page: z.number().int().min(0).default(0) },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ scenario_id, page }: { scenario_id: string; page: number }) => {
      await own(scenario_id);
      const rows = await marketView(scenario_id, userId, page);
      return rows.map((r) => ({
        id: r.id,
        symbol: r.symbol,
        name: r.name,
        kind: r.kind,
        market: r.market,
        sector: r.sector,
        price: r.price,
        change: r.change,
        tradable: r.tradable,
      }));
    }),
  );

  server.registerTool(
    "get_instrument",
    {
      title: "銘柄の詳細と日足",
      description:
        "銘柄の日足（最大126日分。bars の各要素は [日, 始値, 高値, 安値, 終値, 出来高, 売買可]）、配当利回り・PER・PBR、取引コスト、証拠金率。before_day を渡すとその日以前の古い日足を返す（開始前の日はマイナス）",
      inputSchema: {
        scenario_id: scenarioId,
        instrument_id: z.number().int(),
        before_day: z.number().int().optional().describe("この日までの古い日足が欲しいとき（earlier の値を渡す）"),
      },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ scenario_id, instrument_id, before_day }: { scenario_id: string; instrument_id: number; before_day?: number }) => {
      await own(scenario_id);
      type Bar = { day: number; open: number; high: number; low: number; close: number; volume: number | null; tradable: boolean };
      const compact = (bars: Bar[]) => bars.map((b) => [b.day, b.open, b.high, b.low, b.close, b.volume, b.tradable]);
      if (before_day != null) {
        const { bars } = await instrumentBars(scenario_id, userId, instrument_id, before_day);
        return { bars: compact(bars), earlier: bars.length ? bars[0].day - 1 : null };
      }
      const v = await instrumentView(scenario_id, userId, instrument_id);
      return {
        id: v.id,
        symbol: v.symbol,
        name: v.name,
        kind: v.kind,
        market: v.market,
        currency: v.currency,
        sector: v.sector,
        costs: v.costs,
        marginRate: v.marginRate,
        tradableToday: v.tradableToday,
        fundamentals: v.fundamentals,
        bars: compact(v.bars),
        earlier: v.earlier,
      };
    }),
  );

  server.registerTool(
    "place_order",
    {
      title: "注文",
      description:
        "注文を出す。成行は次の営業日の始値で約定、指値（limit_price は指数）は届いたら約定し取り消すまで有効。買いと新規建ては amount（円）、売りと返済は fraction（保有の割合 0〜1）か amount。信用は account=margin、先物は account=future で action（open／close）を付ける",
      inputSchema: {
        scenario_id: scenarioId,
        instrument_id: z.number().int(),
        side: z.enum(["buy", "sell"]),
        type: z.enum(["market", "limit"]).default("market"),
        account: z.enum(["cash", "margin", "future"]).default("cash"),
        action: z.enum(["open", "close"]).optional().describe("信用・先物の新規（open）か返済（close）"),
        limit_price: z.number().positive().optional(),
        amount: z.number().positive().optional().describe("金額（円）"),
        fraction: z.number().gt(0).lte(1).optional().describe("保有のうち売る・返済する割合"),
      },
    },
    tool(
      async (a: {
        scenario_id: string;
        instrument_id: number;
        side: "buy" | "sell";
        type: "market" | "limit";
        account: "cash" | "margin" | "future";
        action?: "open" | "close";
        limit_price?: number;
        amount?: number;
        fraction?: number;
      }) => {
        const orderId = await placeOrder(
          a.scenario_id,
          userId,
          {
            instrumentId: a.instrument_id,
            side: a.side,
            type: a.type,
            account: a.account,
            action: a.action ?? null,
            limitPrice: a.limit_price ?? null,
            amount: a.amount ?? null,
            fraction: a.fraction ?? null,
          },
          "mcp",
        );
        return { orderId };
      },
    ),
  );

  server.registerTool(
    "cancel_order",
    {
      title: "注文の取り消し",
      description: "未約定の注文を取り消す",
      inputSchema: { scenario_id: scenarioId, order_id: z.string() },
    },
    tool(async ({ scenario_id, order_id }: { scenario_id: string; order_id: string }) => {
      await cancelOrder(scenario_id, userId, order_id, "mcp");
      return { cancelled: order_id };
    }),
  );

  server.registerTool(
    "advance_day",
    {
      title: "1日進める",
      description:
        "1営業日進める。その日に約定した注文・配当・税・金利・追証などの記録（events）と、進めたあとの盤面を返す。最終日に達すると成績の計算が始まる",
      inputSchema: { scenario_id: scenarioId },
    },
    tool(async ({ scenario_id }: { scenario_id: string }) => {
      const r = await advanceScenario(scenario_id, userId, 1, "mcp");
      if (r.finishing) await kickFinish(scenario_id, userId, origin);
      const { ledger } = await scenarioHistory(scenario_id, userId);
      const events = ledger
        .filter((l) => l.day === r.currentDay)
        .map((l) => ({
          kind: l.kind,
          account: l.account,
          action: l.action,
          instrumentId: l.instrumentId,
          symbol: l.symbol,
          side: l.side,
          qty: l.qty,
          price: l.price,
          gross: l.gross,
          fees: l.fees,
          tax: l.tax,
          realizedPnl: l.realizedPnl,
          note: l.note,
        }));
      return { day: r.currentDay, events, board: await board(scenario_id) };
    }),
  );

  server.registerTool(
    "abandon_scenario",
    {
      title: "放棄",
      description: "シナリオを放棄する。その時点の成績で確定する（ランク戦はスコアに上限がかかる）。成績の計算はサーバーで進む",
      inputSchema: { scenario_id: scenarioId },
      annotations: { destructiveHint: true },
    },
    tool(async ({ scenario_id }: { scenario_id: string }) => {
      await abandonScenario(scenario_id, userId, "mcp");
      await kickFinish(scenario_id, userId, origin);
      return board(scenario_id);
    }),
  );

  server.registerTool(
    "get_history",
    {
      title: "取引の履歴と資産の推移",
      description: "直近100件の取引などの記録と、日ごとの資産（終了後はベンチマークも）",
      inputSchema: { scenario_id: scenarioId },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ scenario_id }: { scenario_id: string }) => {
      await own(scenario_id);
      const h = await scenarioHistory(scenario_id, userId);
      return {
        ledger: h.ledger.map((l) => ({
          day: l.day,
          kind: l.kind,
          account: l.account,
          action: l.action,
          symbol: l.symbol,
          side: l.side,
          qty: l.qty,
          price: l.price,
          gross: l.gross,
          fees: l.fees,
          tax: l.tax,
          realizedPnl: l.realizedPnl,
          note: l.note,
        })),
        equity: h.equityHistory.map((e) => [e.day, e.equity, e.benchmark]),
      };
    }),
  );

  return server;
}
