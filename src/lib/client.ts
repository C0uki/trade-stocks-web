import { BARS_PAGE, MARKET_ORDER, MARKET_PAGE } from "@/lib/split";
import type { InstrumentView, MarketRow, ScenarioView } from "@/lib/game/views";
import { FIRST_DAY } from "@/lib/game/timeline";

/** ブラウザから API を呼ぶ。エラー時はサーバーのメッセージで例外にする */
export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `エラー (${res.status})`);
  return data as T;
}

// 以下は、サーバーで小分けにした読み込みを、画面側でまとめ直すもの

export async function fetchView(id: string): Promise<ScenarioView> {
  const [view, history] = await Promise.all([
    api<Omit<ScenarioView, "ledger" | "equityHistory">>(`/api/scenarios/${id}`),
    api<Pick<ScenarioView, "ledger" | "equityHistory">>(`/api/scenarios/${id}/history`),
  ]);
  return { ...view, ...history };
}

export async function fetchMarket(id: string, count: number): Promise<MarketRow[]> {
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(count / MARKET_PAGE) }, (_, page) =>
      api<MarketRow[]>(`/api/scenarios/${id}/market?page=${page}`),
    ),
  );
  return pages
    .flat()
    .sort((a, b) => MARKET_ORDER.indexOf(a.market) - MARKET_ORDER.indexOf(b.market) || a.symbol.localeCompare(b.symbol));
}

export async function fetchInstrument(id: string, instrumentId: number): Promise<InstrumentView> {
  const path = `/api/scenarios/${id}/instruments/${instrumentId}`;
  const latest = await api<InstrumentView>(path);
  const befores: number[] = [];
  for (let b = latest.earlier; b !== null && b >= FIRST_DAY; b -= BARS_PAGE) befores.unshift(b);
  const older = await Promise.all(befores.map((b) => api<Pick<InstrumentView, "bars">>(`${path}?before=${b}`)));
  return { ...latest, bars: [...older.flatMap((o) => o.bars), ...latest.bars] };
}

/** 終了処理を最後まで進める。progress には 済んだ回数 / 全体の回数 が来る */
export async function finishScenario(id: string, progress: (step: number, total: number) => void): Promise<void> {
  for (;;) {
    const r = await api<{ done: boolean; step: number; total: number }>(`/api/scenarios/${id}/finish`, { method: "POST" });
    if (r.done) return;
    progress(r.step, r.total);
  }
}
