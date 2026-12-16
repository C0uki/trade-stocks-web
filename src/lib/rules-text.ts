import {
  ABANDON_PENALTY_SCORE,
  COSTS,
  FUTURE_COSTS,
  FUTURE_MARGIN,
  FUTURE_SECTORS,
  FX_FEE,
  INITIAL_CASH,
  MARGIN_CARRY,
  MARGIN_TRADING_RATE,
  MIN_SCENARIOS_FOR_RANKING,
  SCENARIO_DAYS,
  TAX_RATE,
} from "@/config/game";
import { EMERGENCY_MARGIN_LEVEL } from "@/lib/engine/engine";
import { yen } from "@/lib/format";
import { ja } from "@/lib/i18n/ja";

/** 率を「0.045%」のように出す */
export const pctText = (n: number) =>
  n < 0.01 ? `${Number((n * 100).toPrecision(2))}%` : `${(n * 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;

/** ルールの各節（ルール画面と MCP の get_rules で共有する） */
export function ruleSections() {
  return ja.rules.sections({
    initialCash: yen(INITIAL_CASH),
    days: SCENARIO_DAYS,
    tax: pctText(TAX_RATE),
    minRanked: MIN_SCENARIOS_FOR_RANKING,
    penalty: ABANDON_PENALTY_SCORE,
    stockMargin: pctText(MARGIN_TRADING_RATE.stock),
    cryptoMargin: pctText(MARGIN_TRADING_RATE.crypto),
    carryLong: pctText(MARGIN_CARRY.long),
    carryShort: pctText(MARGIN_CARRY.short),
    emergency: pctText(EMERGENCY_MARGIN_LEVEL),
  });
}

export function costRows() {
  return (Object.keys(COSTS) as (keyof typeof COSTS)[]).map((k) => ({
    market: ja.market[k],
    commission: pctText(COSTS[k].commission),
    spread: pctText(COSTS[k].spread),
    fx: k === "JP" || k === "CRYPTO" ? "—" : pctText(FX_FEE),
  }));
}

export function futureRows() {
  return FUTURE_SECTORS.map((k) => ({
    sector: k,
    commission: pctText(FUTURE_COSTS[k].commission),
    spread: pctText(FUTURE_COSTS[k].spread),
    margin: pctText(FUTURE_MARGIN[k]),
  }));
}

/** ルールの全文（Markdown）。MCP の get_rules が返す */
export function rulesMarkdown(extra: { heading: string; items: readonly string[] }[] = []): string {
  const r = ja.rules;
  const c = r.costCols;
  const lines: string[] = [`# ${r.title}`];
  for (const s of [...ruleSections(), ...extra]) {
    lines.push("", `## ${s.heading}`, ...s.items.map((i) => `- ${i}`));
  }
  lines.push("", `## ${r.costsHeading}`, `| ${c.market} | ${c.commission} | ${c.spread} | ${c.fx} |`, "|---|---|---|---|");
  for (const x of costRows()) lines.push(`| ${x.market} | ${x.commission} | ${x.spread} | ${x.fx} |`);
  lines.push(
    "",
    `## ${r.futuresHeading}`,
    `| ${r.futuresCols.sector} | ${c.commission} | ${c.spread} | ${r.futuresCols.margin} |`,
    "|---|---|---|---|",
  );
  for (const x of futureRows()) lines.push(`| ${x.sector} | ${x.commission} | ${x.spread} | ${x.margin} |`);
  lines.push("", r.dataNote);
  return lines.join("\n");
}
