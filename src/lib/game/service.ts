import "server-only";
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lte, max, min, ne, or, sql } from "drizzle-orm";
import {
  ABANDON_PENALTY_SCORE,
  INITIAL_CASH,
  isExcludedPeriod,
  MARGIN_CARRY,
  marginRateFor,
  PRE_HISTORY_DAYS,
  SCENARIO_DAYS,
  TAX_RATE,
} from "@/config/game";
import { chunk, db, insertRows, query, schema, type Tx } from "@/lib/db";
import type { Dataset } from "@/lib/db/schema";
import { addDays, isWeekday, nextWeekday, parseIso, type IsoDate } from "@/lib/engine/calendar";
import {
  advanceDay,
  liquidationValue,
  markToMarket,
  positionKey,
  type EngineContext,
  type LedgerEvent,
  type PortfolioState,
} from "@/lib/engine/engine";
import type { Order } from "@/lib/engine/orders";
import { addBenchmarkParts, benchmarkFinal, benchmarkPart, excessReturnScore } from "@/lib/engine/score";
import { BENCH_PAGE } from "@/lib/split";
import { GameError } from "./errors";
import { costRates, loadFx, loadScenarioMarket, loadSeries, toDayMarkets, type ScenarioMarket } from "./market";
import { scenarioCalendar } from "./timeline";

type ScenarioRow = typeof schema.scenarios.$inferSelect;

/**
 * 操作の経路。AI のシナリオ（agentName あり）は MCP からだけ、人のシナリオは画面からだけ操作できる
 */
export type Via = "web" | "mcp";

/** AI の名前：前後の空白を除いて 1〜32 文字 */
export function normalizeAgentName(name: string): string {
  const n = name.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (n.length < 1 || n.length > 32) throw new GameError(400, "AI の名前は1〜32文字にしてください");
  return n;
}

/** 直近のデータは未確定のことがあるので、シナリオの終わりはこれより前にする */
const RECENT_MARGIN_DAYS = 30;
/** 開始前チャートの最初の日にデータがない銘柄も、この日数以内に上場していれば採用する */
const LISTING_GRACE_DAYS = 7;

export function engineContext(m: ScenarioMarket): EngineContext {
  const get = (id: number) => {
    const inst = m.instruments.get(id);
    if (!inst) throw new Error(`unknown instrument ${id}`);
    return inst;
  };
  return {
    taxRate: TAX_RATE,
    rates: (id) => costRates(get(id)),
    marginRate: (id) => {
      const inst = get(id);
      return marginRateFor(inst.kind, inst.sector);
    },
    carry: MARGIN_CARRY,
  };
}

/** day0 として選べる範囲（そのデータの全期間から、前後の余白を除いたもの） */
export async function selectableRange(dataset: Dataset): Promise<{ min: IsoDate; max: IsoDate } | null> {
  const [r] = await db
    .select({ first: min(schema.instruments.firstDate), last: max(schema.instruments.lastDate) })
    .from(schema.instruments)
    .where(eq(schema.instruments.dataset, dataset));
  if (!r?.first || !r.last) return null;
  // 平日数を暦日に直すざっくりした換算（7/5 倍）に余裕を足す
  const toCal = (weekdays: number) => Math.ceil((weekdays * 7) / 5) + 7;
  const lo = addDays(r.first, toCal(PRE_HISTORY_DAYS));
  const hi = addDays(r.last, -toCal(SCENARIO_DAYS) - RECENT_MARGIN_DAYS);
  if (lo > hi) return null;
  return { min: isWeekday(lo) ? lo : nextWeekday(lo), max: hi };
}

function randomWeekday(lo: IsoDate, hi: IsoDate): IsoDate {
  const span = (parseIso(hi) - parseIso(lo)) / 86_400_000;
  for (;;) {
    const d = addDays(lo, Math.floor(Math.random() * (span + 1)));
    if (isWeekday(d)) return d;
  }
}

export async function createScenario(
  userId: string,
  input: { mode: "ranked" | "practice"; dataset: Dataset; startDate?: IsoDate; showReal?: boolean; agentName?: string },
): Promise<string> {
  const { dataset } = input;
  const agentName = input.agentName == null ? null : normalizeAgentName(input.agentName);
  if (agentName && dataset !== "synthetic") throw new GameError(400, "AI が遊べるのは架空データだけです");
  if (dataset === "real" && !(await isInsider(userId))) {
    throw new GameError(403, "実データで遊べるのは招待された人だけです");
  }
  if (dataset === "synthetic" && (input.startDate || input.showReal)) {
    throw new GameError(400, "架空データでは期間の指定や実価格の表示はできません");
  }
  const range = await selectableRange(dataset);
  if (!range) throw new GameError(503, "市場データがまだ取り込まれていません");
  let day0: IsoDate;
  if (input.mode === "practice" && input.startDate) {
    if (input.startDate < range.min || input.startDate > range.max) {
      throw new GameError(400, `開始日は ${range.min} 〜 ${range.max} の範囲で選んでください`);
    }
    day0 = isWeekday(input.startDate) ? input.startDate : nextWeekday(input.startDate);
  } else {
    day0 = randomWeekday(range.min, range.max);
  }
  const cal = scenarioCalendar(day0);
  const first = cal[0];
  const last = cal[cal.length - 1];

  // 期間の最初から最後までデータがある銘柄だけを使う
  const candidates = await db
    .select({
      id: schema.instruments.id,
      currency: schema.instruments.currency,
      providerSymbol: schema.instruments.providerSymbol,
    })
    .from(schema.instruments)
    .where(
      and(
        eq(schema.instruments.dataset, dataset),
        lte(schema.instruments.firstDate, addDays(first, LISTING_GRACE_DAYS)),
        gte(schema.instruments.lastDate, last),
      ),
    );
  const eligible = candidates.filter((c) => !isExcludedPeriod(c.providerSymbol, first, last));
  if (eligible.length === 0) throw new GameError(503, "この期間に使える銘柄がありません");

  // 基準値＝開始日の円換算終値（開始日以前で最新の終値）
  const closes = await query<{ instrument_id: number; close: number }>(sql`
    select distinct on (instrument_id) instrument_id, close
    from ${schema.dailyBars}
    where instrument_id in (${sql.join(
      eligible.map((e) => sql`${e.id}`),
      sql`, `,
    )})
      and date <= ${day0} and date > ${addDays(day0, -45)}
    order by instrument_id, date desc
  `);
  const fx = await loadFx([day0], dataset);
  const closeBy = new Map(closes.map((r) => [Number(r.instrument_id), Number(r.close)]));
  const members = eligible.flatMap((e) => {
    const c = closeBy.get(e.id);
    const r = fx[e.currency][0];
    return c && r ? [{ instrumentId: e.id, basePriceJpy: c * r, baseFx: r }] : [];
  });

  return db.transaction(async (tx) => {
    if (input.mode === "ranked") {
      const [active] = await tx
        .select({ id: schema.scenarios.id })
        .from(schema.scenarios)
        .where(
          and(
            eq(schema.scenarios.userId, userId),
            eq(schema.scenarios.dataset, dataset),
            eq(schema.scenarios.mode, "ranked"),
            eq(schema.scenarios.status, "active"),
            agentName ? isNotNull(schema.scenarios.agentName) : isNull(schema.scenarios.agentName),
          ),
        );
      if (active) {
        throw new GameError(
          409,
          agentName
            ? `進行中の AI のランク戦（${active.id}）があります。終えるか放棄してから始めてください`
            : "進行中のランク戦があります。終えるか放棄してから始めてください",
        );
      }
    }
    const [s] = await tx
      .insert(schema.scenarios)
      .values({
        userId,
        mode: input.mode,
        dataset,
        showReal: input.mode === "practice" && !!input.showReal,
        startDate: day0,
        cash: INITIAL_CASH,
        agentName,
      })
      .returning({ id: schema.scenarios.id });
    await insertRows(tx, schema.scenarioInstruments, members.map((m) => ({ scenarioId: s.id, ...m })));
    await tx.insert(schema.equityHistory).values({ scenarioId: s.id, day: 0, equity: INITIAL_CASH });
    return s.id;
  });
}

/** 操作するためにシナリオを読む。持ち主で、経路（画面か MCP か）がシナリオの種類に合うときだけ。via を省くとどちらからでも（終了処理） */
async function lockScenario(tx: Tx, scenarioId: string, userId: string, via?: Via): Promise<ScenarioRow> {
  if (!UUID.test(scenarioId)) throw new GameError(404, "シナリオが見つかりません");
  const [s] = await tx
    .select()
    .from(schema.scenarios)
    .where(and(eq(schema.scenarios.id, scenarioId), eq(schema.scenarios.userId, userId)));
  const row = await checkAccess(s, userId);
  if (via === "web" && row.agentName) throw new GameError(403, "AI のシナリオは画面からは操作できません（観戦だけできます）");
  if (via === "mcp" && !row.agentName) throw new GameError(403, "MCP から操作できるのは AI のシナリオだけです");
  return row;
}

/** 実データのシナリオは、持ち主が今も身内のときだけ触れる（取り消された人には存在しないものとして扱う） */
async function checkAccess(s: ScenarioRow | undefined, userId: string): Promise<ScenarioRow> {
  if (!s || (s.dataset === "real" && !(await isInsider(userId)))) {
    throw new GameError(404, "シナリオが見つかりません");
  }
  return s;
}

export async function isInsider(userId: string): Promise<boolean> {
  const [u] = await db
    .select({ isInsider: schema.users.isInsider })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  return !!u?.isInsider;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 見るためにシナリオを読む。自分のシナリオに加えて、AI のシナリオはログインした人なら誰でも観戦できる */
export async function getScenarioRow(scenarioId: string, userId: string): Promise<ScenarioRow> {
  if (!UUID.test(scenarioId)) throw new GameError(404, "シナリオが見つかりません");
  const [s] = await db
    .select()
    .from(schema.scenarios)
    .where(
      and(
        eq(schema.scenarios.id, scenarioId),
        or(eq(schema.scenarios.userId, userId), isNotNull(schema.scenarios.agentName)),
      ),
    );
  if (s && s.userId !== userId) return s; // AI のシナリオは架空データだけ
  return checkAccess(s, userId);
}

async function loadState(tx: Tx, s: ScenarioRow): Promise<PortfolioState> {
  const [pos, lev, ords] = await Promise.all([
    tx.select().from(schema.positions).where(eq(schema.positions.scenarioId, s.id)),
    tx.select().from(schema.leveragedPositions).where(eq(schema.leveragedPositions.scenarioId, s.id)),
    tx
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.scenarioId, s.id), eq(schema.orders.status, "open")))
      .orderBy(asc(schema.orders.createdAt)),
  ]);
  return {
    cash: s.cash,
    tax: { realized: s.taxRealized, paid: s.taxPaid },
    futuresTax: { realized: s.futuresTaxRealized, paid: s.futuresTaxPaid },
    marginCall: s.marginCall,
    forceClose: s.forceClose,
    positions: Object.fromEntries(pos.map((p) => [p.instrumentId, { qty: p.qty, costBasis: p.costBasis }])),
    leveraged: Object.fromEntries(
      lev.map((p) => [
        positionKey(p.account, p.instrumentId),
        {
          instrumentId: p.instrumentId,
          account: p.account,
          side: p.side,
          qty: p.qty,
          entryPrice: p.entryPrice,
          mark: p.mark,
          accrued: p.accrued,
        },
      ]),
    ),
    orders: ords.map(
      (o): Order => ({
        id: o.id,
        instrumentId: o.instrumentId,
        side: o.side,
        type: o.type,
        limitPrice: o.limitPrice,
        amount: o.amount,
        fraction: o.fraction,
        placedDay: o.placedDay,
        account: o.account,
        action: o.action ?? undefined,
      }),
    ),
  };
}

async function saveState(tx: Tx, s: ScenarioRow, state: PortfolioState, day: number) {
  await tx.delete(schema.positions).where(eq(schema.positions.scenarioId, s.id));
  const pos = Object.entries(state.positions).map(([id, p]) => ({
    scenarioId: s.id,
    instrumentId: Number(id),
    qty: p.qty,
    costBasis: p.costBasis,
  }));
  await insertRows(tx, schema.positions, pos);
  await tx.delete(schema.leveragedPositions).where(eq(schema.leveragedPositions.scenarioId, s.id));
  const lev = Object.values(state.leveraged).map((p) => ({ scenarioId: s.id, ...p }));
  await insertRows(tx, schema.leveragedPositions, lev);
  await tx
    .update(schema.scenarios)
    .set({
      cash: state.cash,
      taxRealized: state.tax.realized,
      taxPaid: state.tax.paid,
      futuresTaxRealized: state.futuresTax.realized,
      futuresTaxPaid: state.futuresTax.paid,
      marginCall: state.marginCall,
      forceClose: state.forceClose,
      currentDay: day,
    })
    .where(eq(schema.scenarios.id, s.id));
}

async function recordEvents(tx: Tx, scenarioId: string, day: number, events: LedgerEvent[]) {
  if (events.length === 0) return;
  const rows = events.map((e) => {
    switch (e.kind) {
      case "trade":
        return {
          scenarioId,
          day,
          kind: e.kind,
          // 強制決済・不足金の穴埋めには注文がない
          orderId: UUID.test(e.orderId) ? e.orderId : null,
          note: UUID.test(e.orderId) ? null : e.orderId,
          instrumentId: e.instrumentId,
          account: e.account,
          action: e.action,
          side: e.side,
          qty: e.qty,
          price: e.price,
          gross: e.gross,
          fees: e.fees,
          realizedPnl: e.realizedPnl,
        };
      case "dividend":
        return { scenarioId, day, kind: e.kind, instrumentId: e.instrumentId, gross: e.gross, tax: e.tax };
      case "tax":
        return { scenarioId, day, kind: e.kind, tax: e.amount, note: e.bucket };
      case "cancel":
        return { scenarioId, day, kind: e.kind, orderId: e.orderId, note: e.reason };
      case "interest":
        return { scenarioId, day, kind: e.kind, instrumentId: e.instrumentId, gross: e.amount };
      case "dividend_adj":
        return { scenarioId, day, kind: e.kind, instrumentId: e.instrumentId, gross: e.amount };
      case "margin_call":
        return { scenarioId, day, kind: e.kind, gross: e.required, price: e.cash, note: e.level };
    }
  });
  await insertRows(tx, schema.ledger, rows);
  const filled = events.flatMap((e) => (e.kind === "trade" && UUID.test(e.orderId) ? [e.orderId] : []));
  const cancelled = events.flatMap((e) => (e.kind === "cancel" ? [e.orderId] : []));
  const closeOrders = (status: "filled" | "cancelled", ids: string[]) =>
    chunk(ids).map((part) =>
      tx.update(schema.orders).set({ status, closedDay: day }).where(inArray(schema.orders.id, part)),
    );
  const updates = [...closeOrders("filled", filled), ...closeOrders("cancelled", cancelled)];
  if (updates.length) await tx.batch(updates as unknown as Parameters<typeof tx.batch>[0]);
}

export async function isFinishing(scenarioId: string): Promise<boolean> {
  const [p] = await db
    .select({ step: schema.finishProgress.step })
    .from(schema.finishProgress)
    .where(eq(schema.finishProgress.scenarioId, scenarioId));
  return !!p;
}

const heldIds = (state: PortfolioState) => [
  ...new Set<number>([
    ...Object.keys(state.positions).map(Number),
    ...Object.values(state.leveraged).map((p) => p.instrumentId),
  ]),
];

/** steps 営業日進める。最終日に達したら終了処理中にする（続きは finishStep） */
export async function advanceScenario(scenarioId: string, userId: string, steps: number, via: Via) {
  return db.transaction(async (tx) => {
    const s = await lockScenario(tx, scenarioId, userId, via);
    if (s.status !== "active" || (await isFinishing(s.id))) throw new GameError(409, "このシナリオは終了しています");
    const toDay = Math.min(s.currentDay + steps, SCENARIO_DAYS);
    if (toDay <= s.currentDay) throw new GameError(409, "これ以上進めません");
    const cal = scenarioCalendar(s.startDate);
    let state = await loadState(tx, s);

    // 必要なのは保有中と注文中の銘柄だけ
    const ids = new Set<number>([...heldIds(state), ...state.orders.map((o) => o.instrumentId)]);
    const m = await loadScenarioMarket(s.id, cal, s.dataset, [...ids]);
    const fromDay = s.currentDay + 1;
    const series = await loadSeries(m, [...ids], fromDay, toDay);
    const days = toDayMarkets(series, toDay - fromDay + 1);
    const ctx = engineContext(m);
    const equity: { scenarioId: string; day: number; equity: number }[] = [];
    for (let i = 0; i < days.length; i++) {
      const day = fromDay + i;
      const res = advanceDay(state, days[i], ctx);
      state = res.state;
      await recordEvents(tx, s.id, day, res.events);
      equity.push({ scenarioId: s.id, day, equity: markToMarket(state, (id) => days[i].get(id)?.bar.close) });
    }
    await insertRows(tx, schema.equityHistory, equity, true);
    await saveState(tx, s, state, toDay);
    const finishing = toDay === SCENARIO_DAYS;
    if (finishing) await tx.insert(schema.finishProgress).values({ scenarioId: s.id, status: "finished" });
    return { currentDay: toDay, finishing };
  });
}

/** 放棄を受け付ける。成績の確定は finishStep で行う */
export async function abandonScenario(scenarioId: string, userId: string, via: Via) {
  const s = await lockScenario(db as unknown as Tx, scenarioId, userId, via);
  if (s.status !== "active") throw new GameError(409, "このシナリオは終了しています");
  await db.insert(schema.finishProgress).values({ scenarioId: s.id, status: "abandoned" }).onConflictDoNothing();
}

type BenchScenario = Pick<typeof schema.scenarios.$inferSelect, "id" | "startDate" | "dataset">;

/**
 * ベンチマーク（先物以外の全銘柄の均等買い持ち）を BENCH_PAGE 銘柄ぶん進める。
 * 売買と関係なく決まるので、シナリオを始めたときから裏で1〜最終日ぶんを計算しておく。
 * worked は、この呼び出しで計算を1回したか（したなら CPU 時間を使ったので、続きは次の呼び出しで）
 */
export async function benchmarkStep(
  s: BenchScenario,
): Promise<{ done: boolean; worked: boolean; step: number; total: number; data: schema.BenchmarkData }> {
  let [p] = await db.select().from(schema.benchmarkProgress).where(eq(schema.benchmarkProgress.scenarioId, s.id));
  if (!p) {
    const spotIds = (
      await db
        .select({ id: schema.scenarioInstruments.instrumentId })
        .from(schema.scenarioInstruments)
        .innerJoin(schema.instruments, eq(schema.instruments.id, schema.scenarioInstruments.instrumentId))
        .where(and(eq(schema.scenarioInstruments.scenarioId, s.id), ne(schema.instruments.kind, "future")))
        .orderBy(asc(schema.scenarioInstruments.instrumentId))
    ).map((r) => r.id);
    await db
      .insert(schema.benchmarkProgress)
      .values({ scenarioId: s.id, data: { spotIds, part: null } })
      .onConflictDoNothing();
    [p] = await db.select().from(schema.benchmarkProgress).where(eq(schema.benchmarkProgress.scenarioId, s.id));
  }
  const data = p.data;
  const total = Math.ceil(data.spotIds.length / BENCH_PAGE);
  if (p.step >= total) return { done: true, worked: false, step: p.step, total, data };

  const ids = data.spotIds.slice(p.step * BENCH_PAGE, (p.step + 1) * BENCH_PAGE);
  const cal = scenarioCalendar(s.startDate);
  const m = await loadScenarioMarket(s.id, cal, s.dataset, ids);
  const days = toDayMarkets(await loadSeries(m, ids, 1, SCENARIO_DAYS), SCENARIO_DAYS);
  const part = benchmarkPart(ids, days, INITIAL_CASH / data.spotIds.length, engineContext(m));
  const next = { ...data, part: addBenchmarkParts(data.part, part) };
  // 同じ回を二重に足さないよう、読んだときの回数のままなら書く
  await db
    .update(schema.benchmarkProgress)
    .set({ step: p.step + 1, data: next, updatedAt: new Date() })
    .where(and(eq(schema.benchmarkProgress.scenarioId, s.id), eq(schema.benchmarkProgress.step, p.step)));
  return { done: p.step + 1 >= total, worked: true, step: p.step + 1, total, data: next };
}

/** ベンチマークを裏で進める連鎖が要るか（進行中で、まだ計算し終えていない） */
export async function benchmarkPending(scenarioId: string): Promise<{ pending: boolean; updatedAt: Date | null }> {
  const [p] = await db.select().from(schema.benchmarkProgress).where(eq(schema.benchmarkProgress.scenarioId, scenarioId));
  if (!p) {
    // まだ1回も進んでいない：始めたばかりなら、始めたときに投げた連鎖を待つ
    const [s] = await db
      .select({ createdAt: schema.scenarios.createdAt })
      .from(schema.scenarios)
      .where(eq(schema.scenarios.id, scenarioId));
    return { pending: !!s, updatedAt: s?.createdAt ?? null };
  }
  return { pending: p.step < Math.ceil(p.data.spotIds.length / BENCH_PAGE), updatedAt: p.updatedAt };
}

/**
 * 終了処理を1回ぶん進める：その日の終値で清算評価し、同じ期間（1日目〜その日）のベンチマークと比べてスコアを確定する。
 * 放棄した場合もその時点の成績で確定する。
 * 順番は 1回目＝自分の清算評価（保有株だけ）、次にベンチマークの残り（遊んでいるあいだに裏で進めてあれば0回）、最後に確定の書き込み。
 */
export async function finishStep(scenarioId: string, userId: string): Promise<{ done: boolean; step: number; total: number }> {
  const s = await lockScenario(db as unknown as Tx, scenarioId, userId);
  if (s.status !== "active") return { done: true, step: 1, total: 1 };
  const [p] = await db.select().from(schema.finishProgress).where(eq(schema.finishProgress.scenarioId, s.id));
  if (!p) throw new GameError(409, "終了処理は始まっていません");
  const end = s.currentDay;
  const touch = () =>
    db.update(schema.finishProgress).set({ updatedAt: new Date() }).where(eq(schema.finishProgress.scenarioId, s.id));

  if (!p.data) {
    let finalValue = INITIAL_CASH;
    if (end > 0) {
      const state = await loadState(db as unknown as Tx, s);
      const ids = heldIds(state);
      const m = await loadScenarioMarket(s.id, scenarioCalendar(s.startDate), s.dataset, ids);
      const series = await loadSeries(m, ids, end, end);
      // 保有銘柄の終値は、その銘柄の最新の足（休場なら据え置き値）を使う
      finalValue = liquidationValue(
        state,
        (id) => series.get(id)?.bars[0]?.close,
        engineContext(m),
        (id) => series.get(id)?.fx[0] ?? 1,
      );
    }
    // 同じ回を二重に書かないよう、読んだときの回数のままなら書く
    await db
      .update(schema.finishProgress)
      .set({ step: p.step + 1, data: { finalValue }, updatedAt: new Date() })
      .where(and(eq(schema.finishProgress.scenarioId, s.id), eq(schema.finishProgress.step, p.step)));
    const b = end > 0 ? await benchmarkPending(s.id) : null;
    return { done: false, step: 1, total: b?.pending ? 3 : 2 };
  }

  // 0日目の放棄はベンチマークも初期資金のまま
  let bench: schema.BenchmarkData["part"] = null;
  let benchSteps = 0;
  if (end > 0) {
    const b = await benchmarkStep(s);
    // この回で計算したなら、確定は次の回にする（1回の CPU 時間を小さく保つ）
    if (b.worked || !b.done) {
      await touch();
      return { done: false, step: 1 + b.step, total: 2 + b.total };
    }
    bench = b.data.part;
    benchSteps = b.total;
  }

  const equity = bench ? bench.equity.slice(0, end) : [];
  const benchmarkValue = bench ? benchmarkFinal(bench, TAX_RATE, end) : INITIAL_CASH;
  const raw = excessReturnScore(p.data.finalValue, benchmarkValue, INITIAL_CASH);
  // ランク戦の放棄で得をしないよう、スコアは ABANDON_PENALTY_SCORE 以下にする（資産額は実際のまま残す）
  const score = p.status === "abandoned" && s.mode === "ranked" ? Math.min(raw, ABANDON_PENALTY_SCORE) : raw;
  await db.batch([
    db
      .update(schema.orders)
      .set({ status: "cancelled", closedDay: end })
      .where(and(eq(schema.orders.scenarioId, s.id), eq(schema.orders.status, "open"))),
    db
      .update(schema.scenarios)
      .set({ status: p.status, finalValue: p.data.finalValue, benchmarkValue, score, finishedAt: new Date() })
      .where(eq(schema.scenarios.id, s.id)),
    // 日ごとの値は JSON で1つにまとめて渡し、1文で書く（日数分の問い合わせを往復させない）
    db
      .update(schema.equityHistory)
      .set({
        benchmarkEquity: sql`((${JSON.stringify(equity)})::jsonb ->> (${schema.equityHistory.day} - 1))::float8`,
      })
      .where(and(eq(schema.equityHistory.scenarioId, s.id), gt(schema.equityHistory.day, 0))),
    db
      .update(schema.equityHistory)
      .set({ benchmarkEquity: INITIAL_CASH })
      .where(and(eq(schema.equityHistory.scenarioId, s.id), eq(schema.equityHistory.day, 0))),
    db.delete(schema.finishProgress).where(eq(schema.finishProgress.scenarioId, s.id)),
    db.delete(schema.benchmarkProgress).where(eq(schema.benchmarkProgress.scenarioId, s.id)),
  ]);
  return { done: true, step: 2 + benchSteps, total: 2 + benchSteps };
}

export type PlaceOrderInput = {
  instrumentId: number;
  side: "buy" | "sell";
  type: "market" | "limit";
  /** 省略時は現物。先物の銘柄は future、信用取引は margin */
  account?: "cash" | "margin" | "future";
  /** 信用・先物の新規か返済か */
  action?: "open" | "close" | null;
  limitPrice?: number | null;
  amount?: number | null;
  fraction?: number | null;
};

export async function placeOrder(scenarioId: string, userId: string, o: PlaceOrderInput, via: Via) {
  return db.transaction(async (tx) => {
    const s = await lockScenario(tx, scenarioId, userId, via);
    if (s.status !== "active" || (await isFinishing(s.id))) throw new GameError(409, "このシナリオは終了しています");
    const [member] = await tx
      .select({ kind: schema.instruments.kind })
      .from(schema.scenarioInstruments)
      .innerJoin(schema.instruments, eq(schema.instruments.id, schema.scenarioInstruments.instrumentId))
      .where(
        and(eq(schema.scenarioInstruments.scenarioId, s.id), eq(schema.scenarioInstruments.instrumentId, o.instrumentId)),
      );
    if (!member) throw new GameError(400, "このシナリオでは取引できない銘柄です");
    const account = o.account ?? "cash";
    if ((member.kind === "future") !== (account === "future")) {
      throw new GameError(400, member.kind === "future" ? "先物は先物取引で注文してください" : "先物取引はできない銘柄です");
    }
    if (o.type === "limit" && !(o.limitPrice && o.limitPrice > 0)) throw new GameError(400, "指値を入力してください");
    const hasFraction = o.fraction != null && o.fraction > 0 && o.fraction <= 1;
    const hasAmount = o.amount != null && o.amount >= 1;
    // 現物は買い＝新規、売り＝返済
    const action = account === "cash" ? (o.side === "buy" ? "open" : "close") : o.action;
    if (!action) throw new GameError(400, "新規か返済かを選んでください");

    if (action === "open") {
      if (!hasAmount) throw new GameError(400, account === "cash" ? "買付金額を入力してください" : "建玉の金額を入力してください");
      if (o.fraction) throw new GameError(400, "新規の注文は金額で指定してください");
      if (account !== "cash") {
        if (s.marginCall || s.forceClose) throw new GameError(409, "追証が出ている間は、信用・先物の新規建てはできません");
        const [opposite] = await tx
          .select({ side: schema.leveragedPositions.side })
          .from(schema.leveragedPositions)
          .where(
            and(
              eq(schema.leveragedPositions.scenarioId, s.id),
              eq(schema.leveragedPositions.account, account),
              eq(schema.leveragedPositions.instrumentId, o.instrumentId),
            ),
          );
        if (opposite && opposite.side !== (o.side === "buy" ? "long" : "short")) {
          throw new GameError(400, "反対向きの建玉があります。先に返済してください");
        }
      }
    } else {
      if (hasFraction === hasAmount) throw new GameError(400, "返済・売却は金額か割合のどちらかで指定してください");
      if (account === "cash") {
        const [pos] = await tx
          .select()
          .from(schema.positions)
          .where(and(eq(schema.positions.scenarioId, s.id), eq(schema.positions.instrumentId, o.instrumentId)));
        if (!pos) throw new GameError(400, "この銘柄は保有していません");
      } else {
        const [pos] = await tx
          .select({ side: schema.leveragedPositions.side })
          .from(schema.leveragedPositions)
          .where(
            and(
              eq(schema.leveragedPositions.scenarioId, s.id),
              eq(schema.leveragedPositions.account, account),
              eq(schema.leveragedPositions.instrumentId, o.instrumentId),
            ),
          );
        // 買い建玉の返済は売り、売り建玉の返済は買い
        if (!pos || (pos.side === "long" ? "sell" : "buy") !== o.side) {
          throw new GameError(400, "返済できる建玉がありません");
        }
      }
    }
    const [row] = await tx
      .insert(schema.orders)
      .values({
        scenarioId: s.id,
        instrumentId: o.instrumentId,
        side: o.side,
        account,
        action: account === "cash" ? null : action,
        type: o.type,
        limitPrice: o.type === "limit" ? o.limitPrice! : null,
        amount: o.amount ?? null,
        fraction: action === "close" ? (o.fraction ?? null) : null,
        placedDay: s.currentDay,
      })
      .returning({ id: schema.orders.id });
    return row.id;
  });
}

export async function cancelOrder(scenarioId: string, userId: string, orderId: string, via: Via) {
  await db.transaction(async (tx) => {
    const s = await lockScenario(tx, scenarioId, userId, via);
    const res = await tx
      .update(schema.orders)
      .set({ status: "cancelled", closedDay: s.currentDay })
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.scenarioId, s.id), eq(schema.orders.status, "open")))
      .returning({ id: schema.orders.id });
    if (res.length === 0) throw new GameError(404, "取り消せる注文がありません");
  });
}

/**
 * 実日付・実価格を出してよいか。実データのランク戦は終了まで出さず、練習モードで表示を選んだ場合と終了後は出す。
 * 架空データには意味のある実日付がないので、終了後も出さない（代わりに架空暦の年を出す）
 */
export function isRevealed(s: Pick<ScenarioRow, "mode" | "showReal" | "status" | "dataset">): boolean {
  if (s.dataset === "synthetic") return false;
  return s.status !== "active" || (s.mode === "practice" && s.showReal);
}

