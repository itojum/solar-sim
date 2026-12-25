import type { Base, World } from '../sim/types'
import { headcount, percentPoints } from './credits'
import { recruitment } from '../sim/immigration'
import { Term } from './Research'
import './demography.css'

export function populationTotals(bases: Base[]) {
  const ages = [0, 0, 0, 0],
    flow = [0, 0, 0, 0, 0, 0]
  let population = 0,
    periods = 0
  for (const b of bases) {
    const d = b.demography
    if (!d || !b.population || b.status === 'abandoned') continue
    population += b.population
    periods = Math.max(periods, d.recent.length)
    ages[0] += b.population * d.young
    ages[1] += b.population * d.adult
    ages[2] += b.population * d.mature
    ages[3] += b.population * d.elder
    for (let i = 0; i < 6; i++) flow[i] += d.trend[i] ?? 0
  }
  return {
    ages: ages.map((n) => (population ? n / population : 0)),
    flow,
    periods,
    population,
  }
}
export function Demography({ bases, w }: { bases: Base[]; w: World }) {
  const { ages, flow, periods, population } = populationTotals(bases)
  if (!population) return null
  const [births, deaths, war, crisis, incoming, outgoing] = flow
  const natural = births - deaths - war - crisis
  const net = incoming - outgoing
  const count = (n: number) => headcount(Math.round(n))
  const signed = (n: number) => (Math.round(n) > 0 ? '+' : '') + count(n)
  const ids = new Set(bases.map((b) => b.id))
  const paths = Object.values(w.bases)
    .flatMap((from) => {
      const m = from.demography?.groundMove
      if (!m || (!ids.has(from.id) && !ids.has(m.to)) || !w.bases[m.to])
        return []
      return [
        { from, to: w.bases[m.to], ...{ people: m.people, cause: m.cause } },
      ]
    })
    .sort((a, b) => b.people - a.people)
  const city = (b: Base) => w.factions[b.ownerId].name + '・' + b.name
  const cohorts = Array<number>(21).fill(0)
  let life = 0,
    healthy = 0,
    standard = 0,
    senior = 0,
    invitation = 0,
    force = 0,
    total = 0
  for (const b of bases) {
    const d = b.demography
    if (
      !b.population ||
      b.status === 'abandoned' ||
      !d?.ages ||
      d.lifeExpectancy == null ||
      d.healthyLife == null ||
      d.standardMortality == null
    )
      continue
    total += b.population
    senior += (d.seniorParticipation ?? 0) * b.population
    invitation += recruitment(w, b) * b.population
    force += b.labor?.force ?? 0
    for (let i = 0; i < 21; i++) cohorts[i] += b.population * d.ages[i]
    life += d.lifeExpectancy * b.population
    healthy += d.healthyLife * b.population
    standard += d.standardMortality * b.population
  }
  const peak = Math.max(1, ...cohorts)
  const labels = ['0〜19歳', '20〜39歳', '40〜64歳', '65歳以上']
  const colors = ['#4fdbc6', '#49b6ef', '#7f90e7', '#f1bd75']
  return (
    <section className="census">
      <header>
        <strong>人口動態</strong>
        <span>
          {periods ? '直近' + periods * 30 + '日間の実数' : '初回決算前'}
        </span>
      </header>
      <div className="ageStrip" aria-hidden>
        {ages.map((q, i) => (
          <i key={i} style={{ width: q * 100 + '%', background: colors[i] }} />
        ))}
      </div>
      <div className="ageLabels">
        {ages.map((q, i) => (
          <span key={i}>
            <i style={{ background: colors[i] }} />
            {labels[i]} <b>{(q * 100).toFixed(1)}%</b>
          </span>
        ))}
      </div>
      {total > 0 && (
        <>
          <div className="fiveYear">
            {cohorts.map((n, i) => {
              const label =
                (i === 20 ? '100歳以上' : i * 5 + '〜' + (i * 5 + 4) + '歳') +
                '　' +
                count(n) +
                '人　' +
                ((100 * n) / total).toFixed(2) +
                '%'
              return (
                <span key={i} title={label} aria-label={label} tabIndex={0}>
                  <i
                    style={{
                      height: (n / peak) * 76 + 'px',
                      background:
                        colors[i < 4 ? 0 : i < 8 ? 1 : i < 13 ? 2 : 3],
                    }}
                  />
                  {i % 2 ? '' : i * 5}
                </span>
              )
            })}
          </div>
          <div className="censusGrid">
            <div>
              平均寿命<b>{(life / total).toFixed(1)} 年</b>
              <small>現在の死亡率に基づく出生時の余命</small>
            </div>
            <div>
              健康寿命<b>{(healthy / total).toFixed(1)} 年</b>
              <small>健康に過ごせる期間の推計</small>
            </div>
            <div>
              年齢調整死亡率<b>{((standard * 1000) / total).toFixed(2)} ‰</b>
              <small>2026年の基準年齢構成を用いた年率</small>
            </div>
          </div>
        </>
      )}
      {periods > 0 && (
        <div className="censusGrid">
          <div>
            自然増減 <b data-negative={natural < 0}>{signed(natural)}</b>
            <small>
              出生 {count(births)}　死亡 {count(deaths + war + crisis)}
            </small>
          </div>
          <div>
            移動による増減 <b data-negative={net < 0}>{signed(net)}</b>
            <small>
              転入 {count(incoming)}　転出 {count(outgoing)}
            </small>
          </div>
          <div>
            戦争・欠乏による死亡 <b>{count(war + crisis)}</b>
            <small>
              封鎖 {count(war)}　物資不足 {count(crisis)}
            </small>
          </div>
        </div>
      )}
      {periods > 0 && total > 0 && (
        <div className="censusGrid">
          <div>
            <Term
              name="労働人口"
              tip="直近の就業者と求職中の失業者の合計です。"
            />
            <b>{count(force)}</b>
            <small>居住人口の {percentPoints((100 * force) / total)}</small>
          </div>
          <div>
            <Term
              name="高齢者の追加参加"
              tip="65〜79歳のうち、健康寿命の伸びと求人状況に応じて引退を遅らせ、労働市場に参加する人数の推計です。"
            />
            <b>{count(senior)}</b>
            <small>通常の労働参加に対する上乗せ分</small>
          </div>
          <div>
            <Term
              name="移住者の募集"
              tip="人手不足が続くほど移住者を募ります。国内の失業や不満が多いと募集を抑えます。実際の移住には空き住居と物資、他国からは外交関係も必要です。"
            />
            <b>{((100 * invitation) / total).toFixed(1)} / 100</b>
            <small>現地の募集の強さを人口で加重平均</small>
          </div>
        </div>
      )}
      {paths.length > 0 && (
        <div className="censusRoutes">
          <strong>主な地上移住経路　直近30日</strong>
          {paths.slice(0, 5).map(({ from, to, people, cause }) => (
            <div key={from.id}>
              <span>
                {city(from)} → {city(to)}
              </span>
              <small>{cause}</small>
              <b>{count(people)}</b>
            </div>
          ))}
        </div>
      )}
      <p>
        年齢構成は推計。転出は出発時、転入は到着時に計上します。移動には入植と避難を含み、観光・直接介入は除きます。
      </p>
    </section>
  )
}
