import { describe, expect, it } from "vitest";
import type { DayMarket } from "./engine";
import { addBenchmarkParts, benchmarkFinal, benchmarkPart, simulateBenchmark } from "./score";

describe("ベンチマークの分割計算", () => {
  const ctx = { taxRate: 0.2, rates: () => ({ commission: 0.001, spread: 0.002, fxFee: 0 }) };
  // 銘柄1は値上がり、2は値下がり（税は通算）、3は配当あり・初日は休場
  const days: DayMarket[] = [0, 1, 2, 3].map(
    (d) =>
      new Map(
        [1, 2, 3].map((id) => {
          const p = 100 + d * (id === 2 ? -5 : 10);
          const bar = { open: p, high: p, low: p, close: p, volume: 1, tradable: !(id === 3 && d === 0) };
          return [id, { bar, dividend: id === 3 && d === 2 ? 2 : 0 }];
        }),
      ),
  );

  it("銘柄を分けて計算して足すと、まとめて計算した結果と同じになる", () => {
    const whole = simulateBenchmark([1, 2, 3], days, 3_000_000, ctx);
    const parts = addBenchmarkParts(benchmarkPart([1], days, 1_000_000, ctx), benchmarkPart([2, 3], days, 1_000_000, ctx));
    expect(benchmarkFinal(parts, ctx.taxRate)).toBeCloseTo(whole.finalValue, 4);
    whole.equity.forEach((v, i) => expect(parts.equity[i]).toBeCloseTo(v, 4));
  });

  it("d 日目の値は、d 日目までだけ計算した結果と同じになる（放棄したときに使う）", () => {
    const full = addBenchmarkParts(benchmarkPart([1], days, 1_000_000, ctx), benchmarkPart([2, 3], days, 1_000_000, ctx));
    for (let d = 1; d <= days.length; d++) {
      const short = simulateBenchmark([1, 2, 3], days.slice(0, d), 3_000_000, ctx);
      expect(benchmarkFinal(full, ctx.taxRate, d)).toBeCloseTo(short.finalValue, 4);
      short.equity.forEach((v, i) => expect(full.equity[i]).toBeCloseTo(v, 4));
    }
  });
});
