import { ja } from "@/lib/i18n/ja";
import { costRows, futureRows, ruleSections } from "@/lib/rules-text";

export default function RulesPage() {
  const r = ja.rules;
  return (
    <article className="panel mx-auto max-w-3xl space-y-6 p-6 text-sm leading-relaxed">
      <h1 className="text-xl font-bold">{r.title}</h1>
      {[...ruleSections(), ...ja.ai.ruleSections].map((s) => (
        <section key={s.heading}>
          <h2 className="mb-1.5 text-base font-semibold">{s.heading}</h2>
          <ul className="list-disc space-y-1 pl-5">
            {s.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      ))}
      <section>
        <h2 className="mb-1.5 text-base font-semibold">{r.costsHeading}</h2>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>{r.costCols.market}</th>
                <th className="num">{r.costCols.commission}</th>
                <th className="num">{r.costCols.spread}</th>
                <th className="num">{r.costCols.fx}</th>
              </tr>
            </thead>
            <tbody>
              {costRows().map((x) => (
                <tr key={x.market}>
                  <td>{x.market}</td>
                  <td className="num">{x.commission}</td>
                  <td className="num">{x.spread}</td>
                  <td className="num">{x.fx}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h2 className="mb-1.5 text-base font-semibold">{r.futuresHeading}</h2>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>{r.futuresCols.sector}</th>
                <th className="num">{r.costCols.commission}</th>
                <th className="num">{r.costCols.spread}</th>
                <th className="num">{r.futuresCols.margin}</th>
              </tr>
            </thead>
            <tbody>
              {futureRows().map((x) => (
                <tr key={x.sector}>
                  <td>{x.sector}</td>
                  <td className="num">{x.commission}</td>
                  <td className="num">{x.spread}</td>
                  <td className="num">{x.margin}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-muted">{r.dataNote}</p>
    </article>
  );
}
