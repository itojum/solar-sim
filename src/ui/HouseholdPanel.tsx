import { Expectations } from './Living'
import { livingStandard } from '../sim/living'
import type { Base } from '../sim/types'
import { strata } from '../sim/households'
import { headcount, percentPoints } from './credits'
import { pay, laborMetrics, laborTotals } from './businessData'
const keys = [
  'wages',
  'dividends',
  'benefits',
  'support',
  'spent',
  'savings',
] as const
export function HouseholdPanel({
  bases,
  rate,
}: {
  bases: Base[]
  rate: number
}) {
  const rows = strata.map(() => ({
    population: 0,
    standard: 0,
    wages: 0,
    support: 0,
    dividends: 0,
    benefits: 0,
    spent: 0,
    savings: 0,
    reserve: 0,
    durables: 0,
  }))
  let total = 0,
    poor = 0,
    gini = 0,
    duration = 0
  for (const b of bases) {
    const h = b.households
    if (!h || b.unmanned || b.status === 'abandoned' || !b.population) continue
    const residents = h.groups.reduce((n, g) => n + g.population, 0)
    total += residents
    poor += h.poverty * residents
    gini += h.inequality * residents
    duration += h.duration * (b.labor?.unemployed ?? h.groups[2].population)
    h.groups.forEach((g, i) => {
      const r = rows[i]
      r.population += g.population
      r.reserve += g.reserveTarget ?? 0
      r.durables += g.durables ?? 0
      r.standard += g.population * g.standard
      for (const k of keys) r[k] += g[k]
    })
  }
  if (!total) return null
  const labor = laborTotals(bases)
  const after = labor && laborMetrics(labor)
  return (
    <section className="householdPanel" aria-label="家計の内訳">
      <div className="an-tools">
        <strong>家計の内訳</strong>
        <span>1人あたり・30日間（Cr）</span>
      </div>
      <div className="houseIndicators">
        {after && (
          <span>
            失業者　期首 <b>{headcount(rows[2].population)}</b> → 採用・解雇後{' '}
            <b>{headcount(after.unemployed)}</b>
          </span>
        )}
        <span>
          貧困率 <b>{percentPoints((100 * poor) / total, true)}</b>
        </span>
        <span>
          拠点内ジニ係数 <b>{(gini / total).toFixed(3)}</b>
        </span>
        <span>
          平均失業期間（推計）{' '}
          <b>
            {(after?.unemployed ?? rows[2].population) > 0
              ? (duration / (after?.unemployed ?? rows[2].population)).toFixed(
                  1,
                ) + ' 期'
              : '―'}
          </b>
        </span>
      </div>
      <Expectations needs={livingStandard(bases)?.needs} />
      <p className="an-note">
        基準量を100%とし、技術の進歩と都市化（人口規模・住宅開発）に応じて、衣料品・加工食品・家庭用品・サービスの要求量が最大150%まで増えます。購入量は予算と供給に左右されます。要求量は最新決算の値です。
      </p>
      <p className="an-note">
        家計の区分は給付と購入を決める期首に固定します。採用・解雇後の人数は上の雇用集計に反映し、家計の区分は次の期首に更新します。
      </p>
      <div className="houseScroll">
        <table>
          <thead>
            <tr>
              {[
                '区分',
                '期首人口',
                '手取り賃金',
                '配当',
                '社会給付',
                '家族内移転',
                '税込消費',
                '期末預貯金',
                '予備貯蓄の目標',
                '耐久財／千人',
                '生活水準',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{strata[i]}</td>
                <td title={headcount(r.population, true)}>
                  {headcount(r.population)}
                </td>
                {keys.map((k) => (
                  <td key={k}>
                    {r.population ? pay((r[k] * rate) / r.population) : '―'}
                  </td>
                ))}
                <td>
                  {r.population ? pay((r.reserve * rate) / r.population) : '―'}
                </td>
                <td>
                  {r.population
                    ? ((r.durables * 1000) / r.population).toFixed(2)
                    : '―'}
                </td>
                <td>
                  {r.population ? (r.standard / r.population).toFixed(1) : '―'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        期首の預貯金と給付から必需品を優先して購入します。決算で受け取った賃金と配当は次期から使えます。預貯金は国債を除いた最新残高です。貧困率は物価連動の最低生活費に所得が届かない人の割合で、各層の中の所得のばらつきを仮定した推計値です。ジニ係数は各拠点内の4層の所得格差を人口で加重平均した値です。
      </p>
    </section>
  )
}
