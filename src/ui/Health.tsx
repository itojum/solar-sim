import type { Base, World } from '../sim/types'
import { healthTech, type HealthTech } from '../sim/healthTech'
import { creditAmount, headcount, percentPoints } from './credits'
import { Part } from './Part'
import './demography.css'

const indicators = [
  ['sanitation', '公衆衛生'],
  ['treatment', '医療水準'],
  ['efficiency', '医療効率'],
  ['longevity', '老化抑制'],
  ['adaptation', '環境適応'],
] as const satisfies readonly [keyof HealthTech, string][]
const percent = (x: number, n: number) =>
  n > 0 ? percentPoints((100 * x) / n) : '―'

export function Health({ bases, w }: { bases: Base[]; w: World }) {
  let need = 0,
    orders = 0,
    served = 0,
    residents = 0,
    covered = 0,
    benefit = 0,
    rate = 0,
    premiums = 0,
    payouts = 0,
    cost = 0,
    workers = 0,
    specialists = 0,
    capacity = 0,
    life = 0,
    healthy = 0,
    observed = 0
  const levels = indicators.map(() => 0)
  for (const b of bases) {
    const m = b.serviceMarket?.医療,
      policy = b.insurance,
      d = b.demography
    if (
      !b.population ||
      b.status === 'abandoned' ||
      b.unmanned ||
      !m?.need ||
      !policy
    )
      continue
    const p = b.population
    residents += p
    need += m.need
    orders += m.orders
    served += m.served
    capacity += m.capacity
    cost += m.served * m.price
    covered += policy.coverage * p
    benefit += policy.benefit * policy.coverage * p
    rate += policy.rate * p
    premiums += policy.premiums
    payouts += policy.payouts
    const facility = b.businesses?.医療
    workers += facility?.workers ?? 0
    specialists += facility?.specialists ?? 0
    if (d?.lifeExpectancy != null && d.healthyLife != null) {
      observed += p
      life += p * d.lifeExpectancy
      healthy += p * d.healthyLife
    }
    const tech = healthTech(b, w.factions[b.ownerId])
    for (let i = 0; i < levels.length; i++)
      levels[i] += tech[indicators[i][0]] * p
  }
  if (!need)
    return (
      <section className="census">
        <header>
          <strong>医療・健康</strong>
        </header>
        <p>居住者のいる拠点で医療保険の決算が完了すると表示します。</p>
      </section>
    )
  const money = (x: number) => creditAmount(x * (w.usdPerCr ?? 1)) + ' Cr'
  const years = (x: number) =>
    observed ? (x / observed).toFixed(1) + ' 歳' : '―'
  const parts = [
    ['医療普及率', served, '#55d9c4'],
    ['費用による未受診', Math.max(0, need - orders), '#eebb72'],
    ['供給不足による未受診', Math.max(0, orders - served), '#ee838b'],
  ] as const
  return (
    <>
      <Part name="医療">
        <section className="census">
          <header>
            <strong>医療・健康</strong>
            <span>最新決算・30日間　居住人口 {headcount(residents)}</span>
          </header>
          <div className="ageStrip" aria-hidden>
            {parts.map(([name, amt, color]) => (
              <i
                key={name}
                style={{ background: color, width: (100 * amt) / need + '%' }}
              />
            ))}
          </div>
          <div className="ageLabels">
            {parts.map(([name, amt, color]) => (
              <div key={name}>
                <span>
                  <i style={{ background: color }} />
                  {name}
                </span>
                <b>{percent(amt, need)}</b>
              </div>
            ))}
          </div>
          <p>
            必要な医療の総量を100%として、利用できた分と受診できなかった分を示します。年齢や生活状況に応じて1人あたりの必要量が変化します。
          </p>
          <div className="censusGrid">
            <div>
              <span>平均寿命</span>
              <b>{years(life)}</b>
              <small>健康寿命　{years(healthy)}</small>
            </div>
            <div>
              <span>医療施設の従業員</span>
              <b>{headcount(workers)}</b>
              <small>うち高度人材　{headcount(specialists)}</small>
            </div>
          </div>
        </section>
      </Part>
      <Part name="医療保険・技術">
        <section className="census">
          <header>
            <strong>医療保険と家計</strong>
            <span>当期の適用条件と実績・30日間</span>
          </header>
          <div className="censusGrid">
            <div>
              <span>保障対象率</span>
              <b>{percent(covered, residents)}</b>
              <small>推定対象人口　{headcount(covered)}</small>
            </div>
            <div>
              <span>医療保障率</span>
              <b>{percent(benefit, covered)}</b>
              <small>対象者が必要とする医療のうち保障する割合</small>
            </div>
            <div>
              <span>医療保険料率</span>
              <b>{percent(rate, residents)}</b>
              <small>給与に対する保険料率</small>
            </div>
          </div>
          <div className="censusGrid">
            <div>
              <span>医療費総額</span>
              <b>{money(cost)}</b>
              <small>自己負担　{money(Math.max(0, cost - payouts))}</small>
            </div>
            <div>
              <span>医療保険給付</span>
              <b>{money(payouts)}</b>
              <small>医療費に占める割合　{percent(payouts, cost)}</small>
            </div>
            <div>
              <span>医療保険料</span>
              <b>{money(premiums)}</b>
              <small>徴収額 − 給付額　{money(premiums - payouts)}</small>
            </div>
          </div>
          <p>
            保険給付は実際の診療分だけ支払い、保険料との差額は国の財政収支に反映されます。医療保障率は対象人口、保険料率は居住人口で加重平均します。
          </p>
        </section>
        <section className="census">
          <header>
            <strong>現地の医療技術</strong>
            <span>初期技術を0、最先端を100とした人口加重平均</span>
          </header>
          <div className="localLevels">
            {indicators.map(([, name], i) => (
              <div key={name}>
                <span>{name}</span>
                <b>{((100 * levels[i]) / residents).toFixed(1)}</b>
                <progress
                  aria-label={name}
                  max={1}
                  value={levels[i] / residents}
                />
              </div>
            ))}
          </div>
          <p>
            研究成果の現地への普及や設備の更新で技術が進みます。高度な治療の効果は医療の利用状況や医薬品の供給にも左右されます。
          </p>
        </section>
      </Part>
    </>
  )
}
