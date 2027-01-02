import type { World } from '../sim/types'
import { date, names } from './common'

const reasons = {
  demand: '従属・割譲要求',
  sanctions: '制裁主導',
  autonomy: '自治権縮小案',
}

export function Armament({ w, country }: { w: World; country: string }) {
  const book = w.armament
  if (!book) return null
  const rows = Object.entries(book.reviews[country] ?? {})
    .filter(([, r]) => r.threat.score || r.policy.reinforcing)
    .sort(([, a], [, b]) => b.threat.score - a.threat.score)
  const order = book.decisions[country]
  const name = (id: string) => w.factions[id]?.name ?? id
  return (
    <section className="ctBox">
      <h3>
        脅威度と軍備 <span>{date(book.day)} 審査</span>
      </h3>
      <p>
        相手ごとに最も強い圧力を表示します。軍事が主因で65以上が3期続けば増備を検討し、45未満が12期続けば方針を戻します。
      </p>
      {order && (
        <p>
          {date(order.day)}　対{name(order.target)}の防衛　{order.result}
        </p>
      )}
      {!rows.length && <p>現在、脅威の報告はありません。</p>}
      <dl>
        {rows.map(([id, r]) => (
          <div key={id}>
            <dt>
              {name(id)}　{r.threat.score.toFixed(1)}
            </dt>
            <dd>
              {r.threat.reasons
                .map((reason) => {
                  const title =
                    reason.kind === 'deployment'
                      ? (names[reason.theatre] ?? reason.theatre) + 'の配備'
                      : reason.kind === 'supply'
                        ? reason.good + 'の輸入依存'
                        : reasons[reason.kind]
                  return title + ' ' + reason.points.toFixed(1)
                })
                .join(' ／ ')}
              {r.policy.reinforcing ? '　防衛強化中' : ''}
            </dd>
          </div>
        ))}
        {book.counters
          .filter((a) => a.parties.includes(country))
          .map((a) => (
            <div key={[a.union, a.purpose, a.region, a.target].join('/')}>
              <dt>{name(a.target)}への対抗</dt>
              <dd>
                {a.purpose}・{names[a.region] ?? a.region}　
                {a.defence ? '限定共同防衛' : '軍事義務なし'}　次回審査{' '}
                {date(a.review)}
              </dd>
            </div>
          ))}
      </dl>
      {book.controls
        .filter((a) => a.members.includes(country))
        .map((a) => (
          <div key={a.id}>
            <h3>
              軍備管理協定 <span>満了 {date(a.until)}</span>
            </h3>
            {a.zone && (
              <p>
                非武装区域　{names[a.zone] ?? a.zone}　退去期限{' '}
                {date(a.since + 90)}
              </p>
            )}
            {a.inspection !== undefined && (
              <p>共同査察　{date(a.inspection)}</p>
            )}
            <dl>
              {Object.entries(a.reports).map(([id, r]) => (
                <div key={id}>
                  <dt>{name(id)}</dt>
                  <dd>
                    保有戦力 {r.strength.toFixed(1)}（建造中{' '}
                    {r.building.toFixed(1)}）　
                    {Object.entries(r.deployed)
                      .map(
                        ([body, strength]) =>
                          (names[body] ?? body) + ' ' + strength.toFixed(1),
                      )
                      .join('・')}
                    {a.limits[id] < a.baseline[id] &&
                      '　削減目標 ' + a.limits[id].toFixed(1)}
                    {a.dispute[id] && '　是正協議中'}
                    {a.differences?.[id] &&
                      '　報告差 ' + date(a.differences[id])}
                    {a.refused?.[id] && '　是正拒否 ' + date(a.refused[id])}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
    </section>
  )
}
