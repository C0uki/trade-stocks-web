import {
  advanceDay,
  initialState,
  liquidationValue,
  markToMarket,
  type DayMarket,
  type EngineContext,
} from "./engine";
import type { Order } from "./orders";
import { emptyTax, settleRealized } from "./tax";

/**
 * ベンチマークの一部の銘柄ぶん。買って持つだけなので銘柄ごとに独立していて、足し合わせられる。
 * 値はどれも日ごと（[i] は i+1 日目の終値で評価した値）。買って持つだけなので、d 日目で終えた結果は [d-1] の値と同じ。
 * 税は全銘柄の損益を通算するので、足し合わせたあとに benchmarkFinal でかける
 */
export type BenchmarkPart = {
  /** 時価評価 */
  equity: number[];
  /** 現金（配当で増える） */
  cash: number[];
  /** 税をかける前の清算額（売却コストは引く） */
  preTax: number[];
  /** 保有分の取得原価 */
  cost: number[];
};

export function benchmarkPart(
  instrumentIds: readonly number[],
  days: readonly DayMarket[],
  each: number,
  ctx: EngineContext,
): BenchmarkPart {
  let state = initialState(each * instrumentIds.length);
  state.orders = instrumentIds.map(
    (id): Order => ({
      id: `bench-${id}`,
      instrumentId: id,
      side: "buy",
      type: "market",
      limitPrice: null,
      amount: each,
      fraction: null,
      placedDay: 0,
    }),
  );
  const noTax = { ...ctx, taxRate: 0 };
  const out: BenchmarkPart = { equity: [], cash: [], preTax: [], cost: [] };
  for (const day of days) {
    state = advanceDay(state, day, ctx).state;
    const close = (id: number) => day.get(id)?.bar.close;
    out.equity.push(markToMarket(state, close));
    out.cash.push(state.cash);
    out.preTax.push(liquidationValue(state, close, noTax));
    out.cost.push(Object.values(state.positions).reduce((a, p) => a + p.costBasis, 0));
  }
  return out;
}

export function addBenchmarkParts(a: BenchmarkPart | null, b: BenchmarkPart): BenchmarkPart {
  if (!a) return b;
  const add = (x: number[], y: number[]) => x.map((v, i) => v + y[i]);
  return { equity: add(a.equity, b.equity), cash: add(a.cash, b.cash), preTax: add(a.preTax, b.preTax), cost: add(a.cost, b.cost) };
}

/** day 日目（1始まり）で終えたときの、税引き後の清算額。省略すると最後の日 */
export function benchmarkFinal(p: BenchmarkPart, taxRate: number, day = p.preTax.length): number {
  const i = day - 1;
  return p.preTax[i] - settleRealized(emptyTax(), p.preTax[i] - p.cash[i] - p.cost[i], taxRate).delta;
}

/**
 * ベンチマーク：開始日に全収録資産へ均等に成行買いを出し、最後まで持ち続ける。
 * プレイヤーと同じエンジン（コスト・配当・税・休場）で計算するので条件は完全に同じ。
 * days[0] が1営業日目（最初の約定日）。equity[i] は days[i] の終値での時価評価。
 */
export function simulateBenchmark(
  instrumentIds: readonly number[],
  days: readonly DayMarket[],
  initialCash: number,
  ctx: EngineContext,
): { finalValue: number; equity: number[] } {
  if (days.length === 0 || instrumentIds.length === 0) return { finalValue: initialCash, equity: [] };
  const part = benchmarkPart(instrumentIds, days, initialCash / instrumentIds.length, ctx);
  return { finalValue: benchmarkFinal(part, ctx.taxRate), equity: part.equity };
}

export function returnRate(finalValue: number, initialCash: number): number {
  return finalValue / initialCash - 1;
}

/** スコア＝ベンチマーク超過リターン（%ポイント） */
export function excessReturnScore(playerFinal: number, benchmarkFinal: number, initialCash: number): number {
  return (returnRate(playerFinal, initialCash) - returnRate(benchmarkFinal, initialCash)) * 100;
}
