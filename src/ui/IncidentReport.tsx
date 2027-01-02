import { infamyAt } from '../sim/diplomaticIncidents'
import { interestRegions } from '../sim/interestRegions'
import type { World } from '../sim/types'
import { names, date } from './common'

const labels = {
  capital: '首都',
  inhabited: '有人拠点',
  unoccupiedBase: '無人基地',
  subjectSettlement: '属国の有人拠点',
  jointDefence: '共同防衛',
  approvedColony: '入植船',
  trade: '貿易額の10%以上',
  guarantee: '保証',
}

export function IncidentReport({ w, id }: { w: World; id: string }) {
  const ledger = w.incidents
  if (!ledger) return null
  const value = infamyAt(ledger, id, w.day)
  const interests = interestRegions(w, id)
  const recent = ledger.recent
    .filter((r) => r.actor === id || r.reactions.some((e) => e.country === id))
    .slice(-5)
    .reverse()
  const level = ['通常', '警戒', '危険', '悪名高い', '国際社会の脅威'][
    Math.min(4, Math.floor(value / 25))
  ]
  return (
    <section className="ctBox">
      <h3>
        悪名と関心地域{' '}
        <span>
          悪名 {value.toFixed(1)}　{level}
        </span>
      </h3>
      <p>
        悪名は全国家に共通の評価で、10年で半減します。関心度は地域ごとに最も強い理由で決まります。
      </p>
      <dl>
        {Array.from(interests, ([region, countries]) => {
          const interest = countries.get(id)!
          return (
            <div key={region}>
              <dt>
                {region === 'earth' ? '地球軌道' : (names[region] ?? region)}　
                {interest.score}
              </dt>
              <dd>{interest.reasons.map((r) => labels[r]).join('・')}</dd>
            </div>
          )
        })}
      </dl>
      {recent.length > 0 && (
        <>
          <h3>最近の外交事件</h3>
          <dl>
            {recent.map((r) => {
              const reaction = r.reactions.find(
                (e) => e.country === (r.actor === id ? r.victim : id),
              )!
              const adopted = r.votes.filter((v) => v.adopted)
              return (
                <div key={r.actionId}>
                  <dt>{date(r.day)}</dt>
                  <dd>
                    {w.factions[r.actor].name}が{w.factions[r.victim].name}
                    を攻撃（{names[r.regions[0]] ?? r.regions[0]}） 行為国の悪名
                    +{r.points} ／ {r.actor === id ? '被害国' : '行為国'}
                    との友好度 {(reaction.after - reaction.before).toFixed(1)}
                    {reaction.guaranteed && '（防衛義務）'}
                    {adopted.length > 0 &&
                      ' ／ 通商優遇停止を可決 ' +
                        adopted.map((v) => v.union).join('・')}
                  </dd>
                </div>
              )
            })}
          </dl>
        </>
      )}
    </section>
  )
}
