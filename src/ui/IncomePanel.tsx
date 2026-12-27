import { incomeBands, incomeSummary } from '../sim/incomeAssets'
import type { Base } from '../sim/types'
import { creditAmount, headcount, percentPoints } from './credits'
import { Note } from './Note'

export function IncomePanel({ bases, rate }: { bases: Base[]; rate: number }) {
  const rows = incomeSummary(bases)
  if (!rows) return <p>所得階層と資産は次の家計決算で集計します。</p>
  const total = rows.reduce((n, r) => n + r.population, 0)
  return (
    <section className="householdPanel" aria-label="所得階層と資産">
      <div className="an-tools">
        <strong>所得階層と資産</strong>
        <span>最新決算・1人あたり（Cr）</span>
      </div>
      <div className="houseScroll">
        <table>
          <thead>
            <tr>
              {[
                '所得階層',
                '人口推計',
                '構成比',
                '可処分所得／30日',
                '純資産',
                '預貯金',
                '国債',
                '銀行持分',
                '企業出資',
                '住宅',
                '住宅ローン',
              ].map((title) => (
                <th scope="col" key={title}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const net =
                r.savings + r.shares + r.stakes + r.property + r.bonds - r.debt
              return (
                <tr key={incomeBands[i]}>
                  <td>{incomeBands[i]}</td>
                  <td title={headcount(r.population, true)}>
                    {headcount(r.population)}
                  </td>
                  <td>{percentPoints((100 * r.population) / total)}</td>
                  {[
                    r.disposable,
                    net,
                    r.savings,
                    r.bonds,
                    r.shares,
                    r.stakes,
                    r.property,
                    r.debt,
                  ].map((v, j) => (
                    <td key={j}>
                      {r.population > 0
                        ? creditAmount((rate * v) / r.population)
                        : '―'}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Note title="所得階層と純資産の読み方">
        生活費に対する1人あたりの可処分所得で、1倍未満、1～2倍未満、2～4倍未満、4～8倍未満、8倍以上の5層に分けます。構成比は3期ごとに家計区分内の所得のばらつきから推計します。純資産は預貯金、国債、銀行持分、企業出資、増設住宅の合計から住宅ローンを引いた額です。持分の元本の払い戻しは所得に含めません。
      </Note>
    </section>
  )
}
