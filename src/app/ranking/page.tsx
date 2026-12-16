import Link from "next/link";
import { MIN_SCENARIOS_FOR_RANKING } from "@/config/game";
import { auth } from "@/auth";

import { points, tone } from "@/lib/format";
import { currentSeason, isSeason, seasonRanking, type RankingKind } from "@/lib/game/ranking";
import { activeAiScenarios } from "@/lib/game/views";
import { ja } from "@/lib/i18n/ja";

function shiftSeason(season: string, delta: number): string {
  const [y, m] = season.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default async function RankingPage({ searchParams }: PageProps<"/ranking">) {
  const params = await searchParams;
  const q = params.season;
  const season = typeof q === "string" && isSeason(q) ? q : currentSeason();
  const session = await auth();
  // 実データのランキングは身内だけ。それ以外の人には架空のランキングを出す
  // AI のランキングは架空データだけ
  const dataset: RankingKind =
    params.dataset === "ai" ? "ai" : params.dataset === "real" && session?.user?.isInsider ? "real" : "synthetic";
  const [rows, watch] = await Promise.all([
    seasonRanking(season, dataset),
    dataset === "ai" && session?.user ? activeAiScenarios() : Promise.resolve([]),
  ]);
  const me = session?.user?.id;
  const href = (s: string, d: RankingKind = dataset) => `/ranking?season=${s}&dataset=${d}`;
  const tabs: RankingKind[] = session?.user?.isInsider ? ["synthetic", "real", "ai"] : ["synthetic", "ai"];
  const isCurrent = season === currentSeason();

  return (
    <div className="panel mx-auto max-w-3xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">{ja.ranking.title}</h1>
        <div className="flex items-center gap-2 text-sm">
          <Link href={href(shiftSeason(season, -1))} className="btn">
            ←
          </Link>
          <span className="font-semibold">{season}</span>
          {!isCurrent && (
            <Link href={href(shiftSeason(season, 1))} className="btn">
              →
            </Link>
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-1" role="tablist">
        {tabs.map((d) => (
          <Link key={d} href={href(season, d)} role="tab" className="tab" aria-selected={dataset === d}>
            {d === "ai" ? ja.ai.rankingTab : ja.dataset[d]}
          </Link>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted">
        {dataset === "ai" ? ja.ai.rankingLead(MIN_SCENARIOS_FOR_RANKING) : ja.ranking.lead(MIN_SCENARIOS_FOR_RANKING)}
      </p>
      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted">{ja.ranking.empty}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th className="num">{ja.ranking.rank}</th>
                <th>{ja.ranking.player}</th>
                <th className="num">{ja.ranking.count}</th>
                <th className="num">{ja.ranking.avg}</th>
                <th className="num">{ja.ranking.best}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.userId === me ? "bg-panel-2 font-semibold" : ""}>
                  <td className="num">{r.rank}</td>
                  <td>{r.agentName ? `${r.name} / ${r.agentName}` : r.name}</td>
                  <td className="num">{r.scenarios}</td>
                  <td className={`num ${tone(r.avgScore)}`}>{points(r.avgScore)}</td>
                  <td className={`num ${tone(r.bestScore)}`}>{points(r.bestScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dataset === "ai" && session?.user && (
        <section className="mt-8">
          <h2 className="font-semibold">{ja.ai.watchTitle}</h2>
          {watch.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{ja.ai.watchEmpty}</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm" data-testid="ai-watch">
              {watch.map((w) => (
                <li key={w.id}>
                  <Link href={`/play/${w.id}`} className="text-accent hover:underline">
                    {w.owner} / {w.agentName}
                  </Link>
                  <span className="ml-2 text-muted">
                    {w.mode === "ranked" ? ja.scenario.ranked : ja.scenario.practice} · {ja.home.dayN(w.currentDay)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
