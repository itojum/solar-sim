import { CultureHistory } from './CultureHistory'
import { CultureTree } from './CultureTree'
import type { Base, World } from '../sim/types'
import { amount } from './common'
import { creditAmount, headcount, percentPoints } from './credits'
import { recruitment } from '../sim/immigration'
import { Term } from './Research'
import { FareShares } from './FareShares'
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
// Passenger lines whose home port is in view, and people waiting for a bed.
function passengerLines(bases: Base[], w: World, ids: Set<string>) {
  const sailing = new Map<string, number>()
  let aboard = 0
  for (const id in w.ships) {
    const s = w.ships[id]
    if (s.berths === undefined || !s.originId || !ids.has(s.originId)) continue
    aboard += s.passengers
    sailing.set(s.originId, (sailing.get(s.originId) ?? 0) + s.berths)
  }
  let seats = 0,
    ports = 0,
    waiting = 0
  for (const b of bases) {
    waiting += b.waiting ?? 0
    if (!b.liners) continue
    const fleet = b.liners.away.reduce(
      (n, a) => n + a.seats,
      b.liners.seats + (sailing.get(b.id) ?? 0),
    )
    if (fleet >= 1) ports++
    seats += fleet
  }
  return { seats, ports, waiting, aboard }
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
  const lines = passengerLines(bases, w, ids)
  const { aboard } = lines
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
  let claim = 0,
    paid = 0
  for (const b of bases) {
    if (!b.demography?.pensionClaim || b.status === 'abandoned') continue
    claim += b.demography.pensionClaim
    paid += (b.pension ?? 0) + (b.demography.pensionSupport ?? 0)
  }
  const money = (n: number) => creditAmount(n * (w.usdPerCr ?? 1)) + ' Cr'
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
      {claim > 0 && (
        <div className="censusGrid">
          <div>
            <Term
              name="年金受給目標"
              tip="65歳以上の住民が働いた年数から求める直近30日分の額です。移住後も働いた国が負担します。"
            />
            <b>{money(claim)}</b>
            <small>居住者の直近30日分</small>
          </div>
          <div>
            年金支給決定額<b>{money(paid)}</b>
            <small>機関投資家と社会保障からの合計</small>
          </div>
          <div>
            年金の充足率<b>{((100 * paid) / claim).toFixed(1)}%</b>
            <small>受給目標に対する支給決定額</small>
          </div>
        </div>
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
      {(lines.seats >= 1 || aboard > 0 || lines.waiting >= 1) && (
        <div className="censusGrid">
          <div>
            <Term
              name="移民航路の座席"
              tip="ほかの天体へ移住者を運ぶ民間の客船の定員です。船は投資家の出資で造り、繰り返し使います。建造中、出航待ち、航行中、帰路の船を含み、消耗分を差し引きます。"
            />
            <b>{amount(lines.seats)}席</b>
            <small>{lines.ports}か所の港の合計</small>
          </div>
          <div>
            乗船中の移住者 <b>{count(aboard)}</b>
            <small>選択範囲の港から他の天体へ。出航待ちを含む</small>
          </div>
          <div>
            <Term
              name="住居待ち"
              tip="受け入れ先に仕事はあっても、住居の空きがないために出発を見合わせた移住希望者です。住宅工事の規模を決める材料になります。"
            />
            <b>{count(lines.waiting)}</b>
            <small>選択範囲への移住希望者。約1年で減衰</small>
          </div>
        </div>
      )}
      {bases.every((b) => b.ownerId === bases[0].ownerId) && (
        <FareShares f={w.factions[bases[0].ownerId]} />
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
      {bases.some((b) => b.cultures) && (
        <>
          <CultureHistory w={w} bases={bases} />
          <CultureTree
            derived={w.culturalEvolution?.nodes}
            sites={bases.flatMap((b) =>
              b.status !== 'abandoned' && b.cultures ? [b.cultures.people] : [],
            )}
          />
        </>
      )}
    </section>
  )
}
