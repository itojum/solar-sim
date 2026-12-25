import { influence, movement } from '../sim/observation'
import { YEAR } from '../sim/core'
import type { Base, World, Faction, Person } from '../sim/types'
import { date, FlagName } from './common'
import './observation.css'

export function Priorities({ f }: { f: Faction }) {
  const m = f.monitor
  if (!m || f.mergedInto) return null
  const rows = m.issues.slice(0, 3)
  return (
    <section className="watchPanel" aria-label="経済の優先課題">
      <h3>
        経済の優先課題 <small>{date(m.day)} 決算時点</small>
      </h3>
      {rows.length ? (
        <div className="watchGrid">
          {rows.map((issue) => (
            <div
              key={issue.key}
              className={issue.score >= 1.3 ? 'warning' : ''}
            >
              <strong>{issue.title}</strong>
              <p>{issue.detail}</p>
            </div>
          ))}
        </div>
      ) : (
        <p>
          {m.rows.length < 12
            ? '観測中。12期で貿易動向、24期で成長率と物価の比較が揃います。'
            : '判定できる指標に警戒水準のものはありません。'}
        </p>
      )}
      {m.rows.length >= 12 && (
        <small>
          {!m.issues.some((i) => i.key === 'debt')
            ? '債務と利払いは警戒水準内。 '
            : ''}
          {!m.issues.some((i) => i.key === 'trade')
            ? '大幅な貿易赤字の長期化は見られません。 '
            : ''}
          {m.rows.length < 24 ? '成長・物価は24期で判定。' : ''}
        </small>
      )}
    </section>
  )
}
export function Movement({ w, b }: { w: World; b: Base }) {
  const state = movement(w, b, w.factions[b.ownerId])
  if (!state) return null
  return (
    <section className="watchPanel flareStage">
      <strong>{state[0]}</strong>
      <p>{state[1]}</p>
    </section>
  )
}
export function Biography({
  w,
  p,
  back,
}: {
  w: World
  p: Person
  back: () => void
}) {
  const entries = []
  for (let i = w.chronicle.length - 1; i >= 0 && entries.length < 5; i--) {
    const e = w.chronicle[i]
    if (e.actors.includes(p.id)) entries.push(e)
  }
  const complete =
    p.role === '発明家' &&
    Object.values(w.factions[p.factionId].tech).every((n) => n === 5)
  const retired = entries.some((e) => e.text.includes('引退'))
  return (
    <section className="watchPanel bio">
      <button className="ctLink" onClick={back}>
        ← 戻る
      </button>
      <h3>
        {p.name}{' '}
        <small>
          {p.role} ・ {Math.floor(((p.died ?? w.day) - p.born) / YEAR)}歳
        </small>
      </h3>
      <FlagName f={w.factions[p.factionId]} />
      <p>
        {date(p.born)} 生まれ　
        {p.died ? date(p.died) + (retired ? ' 引退' : ' 死去') : '現役'}
      </p>
      <strong>{p.died ? '在任時の影響（終了）' : '現在の影響'}</strong>
      <p>
        {influence[p.role]}。
        {!p.died && complete
          ? '全分野の研究が完了しているため、現在は加速する研究課題がありません。'
          : ''}
      </p>
      <h3>人物の記録</h3>
      {entries.length ? (
        entries.map((e, i) => (
          <p key={i}>
            <time>{date(e.day)}</time>　{e.text}
          </p>
        ))
      ) : (
        <p>個別の出来事はまだ記録されていません。</p>
      )}
    </section>
  )
}
